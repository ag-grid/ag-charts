import type { _ModuleSupport } from 'ag-charts-community';
import type { Logger } from 'ag-charts-core';

export type FlowPart = 'node' | 'link';

/** The keys of a node or link style its options give; `fill` and `stroke` fall back to the palette. */
export const FLOW_PART_STYLE_KEYS = [
    'fillOpacity',
    'strokeWidth',
    'strokeOpacity',
    'lineDash',
    'lineDashOffset',
] as const;

interface Node {
    id: string;
    datumIndex: _ModuleSupport.DatumIndex;
}

interface Link<N extends Node> {
    fromNode: N;
    toNode: N;
}

interface LinkedNode<N extends Node, L extends Link<N>> {
    node: NodeGraphEntry<N, L>;
    link: L;
}

export interface NodeGraphEntry<N extends Node, L extends Link<N>> {
    datum: N;
    linksBefore: LinkedNode<N, L>[];
    linksAfter: LinkedNode<N, L>[];
    maxPathLengthBefore: number;
    maxPathLengthAfter: number;
}

export function computeNodeGraph<N extends Node, L extends Link<N>>(
    nodes: Iterable<N>,
    links: L[],
    includeCircularReferences: boolean,
    logger: Logger
) {
    if (!includeCircularReferences) {
        links = removeCircularLinks(links, logger);
    }

    const nodeGraph = new Map<string, NodeGraphEntry<N, L>>();
    for (const datum of nodes) {
        nodeGraph.set(datum.id, {
            datum,
            linksBefore: [],
            linksAfter: [],
            maxPathLengthBefore: -1,
            maxPathLengthAfter: -1,
        });
    }

    let maxPathLength = 0;
    for (const [id, node] of nodeGraph.entries()) {
        maxPathLength = Math.max(
            maxPathLength,
            computePathLength(nodeGraph, links, node, id, -1, []) +
                computePathLength(nodeGraph, links, node, id, 1, []) +
                1
        );
    }

    return { links, nodeGraph, maxPathLength };
}

interface SccFrame {
    id: string;
    next: number;
}

function computeStronglyConnectedComponents(links: readonly Link<Node>[]) {
    const adjacency = new Map<string, string[]>();
    const ensure = (id: string) => {
        let successors = adjacency.get(id);
        if (successors == null) {
            successors = [];
            adjacency.set(id, successors);
        }
        return successors;
    };
    for (const { fromNode, toNode } of links) {
        ensure(toNode.id);
        ensure(fromNode.id).push(toNode.id);
    }

    const sccIds = new Map<string, number>();
    const index = new Map<string, number>();
    const lowLink = new Map<string, number>();
    const onStack = new Set<string>();
    const componentStack: string[] = [];
    let nextIndex = 0;
    let nextSccId = 0;

    const enter = (id: string) => {
        index.set(id, nextIndex);
        lowLink.set(id, nextIndex);
        nextIndex += 1;
        componentStack.push(id);
        onStack.add(id);
    };
    const relaxLowLink = (id: string, candidate: number) => {
        lowLink.set(id, Math.min(lowLink.get(id)!, candidate));
    };
    const closeComponent = (id: string) => {
        let member: string;
        do {
            member = componentStack.pop()!;
            onStack.delete(member);
            sccIds.set(member, nextSccId);
        } while (member !== id);
        nextSccId += 1;
    };

    const visitFrame = (workStack: SccFrame[], frame: SccFrame) => {
        if (frame.next === 0) {
            enter(frame.id);
        }

        const successors = adjacency.get(frame.id)!;
        if (frame.next < successors.length) {
            const successor = successors[frame.next];
            frame.next += 1;
            if (!index.has(successor)) {
                workStack.push({ id: successor, next: 0 });
            } else if (onStack.has(successor)) {
                relaxLowLink(frame.id, index.get(successor)!);
            }
            return true;
        }

        if (lowLink.get(frame.id) === index.get(frame.id)) {
            closeComponent(frame.id);
        }
        return false;
    };

    for (const root of adjacency.keys()) {
        if (index.has(root)) continue;

        const workStack: SccFrame[] = [{ id: root, next: 0 }];
        while (workStack.length > 0) {
            const frame = workStack.at(-1)!;
            if (visitFrame(workStack, frame)) continue;

            workStack.pop();
            const parent = workStack.at(-1);
            if (parent != null) {
                relaxLowLink(parent.id, lowLink.get(frame.id)!);
            }
        }
    }

    return sccIds;
}

function removeCircularLinks<N extends Node, L extends Link<N>>(links: L[], logger: Logger) {
    const sccIds = computeStronglyConnectedComponents(links);
    const isCircular = (link: L) => sccIds.get(link.fromNode.id) === sccIds.get(link.toNode.id);

    if (!links.some(isCircular)) {
        return links;
    }

    logger.warnOnce('Some links formed circular references. These will be removed from the output.');
    return links.filter((link) => !isCircular(link));
}

function computePathLength<N extends Node, L extends Link<N>>(
    nodeGraph: Map<string, NodeGraphEntry<N, L>>,
    links: L[],
    node: NodeGraphEntry<N, L>,
    id: string,
    direction: -1 | 1,
    stack: string[]
) {
    if (stack.includes(id)) {
        return Infinity;
    }

    let maxPathLength = direction === -1 ? node.maxPathLengthBefore : node.maxPathLengthAfter;
    if (maxPathLength === -1) {
        maxPathLength = 0;
        const connectedLinks = direction === -1 ? node.linksBefore : node.linksAfter;
        for (const link of links) {
            const { fromNode, toNode } = link;
            const linkId = direction === -1 ? toNode.id : fromNode.id;
            const nextNodeId = direction === -1 ? fromNode.id : toNode.id;
            const nextNode = id === linkId ? nodeGraph.get(nextNodeId) : undefined;
            if (nextNode == null) continue;

            connectedLinks.push({ node: nextNode, link });

            stack?.push(id);
            maxPathLength = Math.max(
                maxPathLength,
                computePathLength(nodeGraph, links, nextNode, nextNodeId, direction, stack) + 1
            );
            stack?.pop();
        }

        if (direction === -1) {
            node.maxPathLengthBefore = maxPathLength;
        } else {
            node.maxPathLengthAfter = maxPathLength;
        }
    }

    return maxPathLength;
}
