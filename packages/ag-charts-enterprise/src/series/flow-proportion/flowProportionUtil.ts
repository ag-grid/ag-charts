import type { _ModuleSupport } from 'ag-charts-community';
import { type Logger, type RenderDeadline, checkRenderDeadline } from 'ag-charts-core';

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
    logger: Logger,
    renderDeadline?: RenderDeadline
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
            computePathLength(nodeGraph, links, node, id, -1, [], renderDeadline) +
                computePathLength(nodeGraph, links, node, id, 1, [], renderDeadline) +
                1
        );
    }

    return { links, nodeGraph, maxPathLength };
}

const UNVISITED = -1;

interface LinkCsr {
    idToIndex: Map<string, number>;
    nodeCount: number;
    /** Successors of node `v` are `targets[offsets[v] .. offsets[v + 1]]`. */
    offsets: Int32Array;
    targets: Int32Array;
}

/** Dense-index the link endpoints and store the adjacency as a flat compressed-sparse-row graph. */
function buildLinkCsr(links: readonly Link<Node>[]): LinkCsr {
    const idToIndex = new Map<string, number>();
    const indexOf = (id: string) => {
        let i = idToIndex.get(id);
        if (i === undefined) {
            i = idToIndex.size;
            idToIndex.set(id, i);
        }
        return i;
    };
    const edgeFrom: number[] = [];
    const edgeTo: number[] = [];
    for (const { fromNode, toNode } of links) {
        edgeFrom.push(indexOf(fromNode.id));
        edgeTo.push(indexOf(toNode.id));
    }
    const nodeCount = idToIndex.size;
    const edgeCount = edgeFrom.length;

    const offsets = new Int32Array(nodeCount + 1);
    for (let e = 0; e < edgeCount; e += 1) offsets[edgeFrom[e] + 1] += 1;
    for (let v = 0; v < nodeCount; v += 1) offsets[v + 1] += offsets[v];

    const targets = new Int32Array(edgeCount);
    const cursor = offsets.slice(0, nodeCount);
    for (let e = 0; e < edgeCount; e += 1) targets[cursor[edgeFrom[e]]++] = edgeTo[e];

    return { idToIndex, nodeCount, offsets, targets };
}

/**
 * Iterative Tarjan strongly-connected-components; two nodes share the returned SCC id iff they lie
 * on a common directed cycle. Traversal state is held in reusable index-keyed typed arrays (one DFS
 * stack shared across roots) to avoid per-node allocation on each Sankey node-data refresh.
 */
function computeStronglyConnectedComponents(links: readonly Link<Node>[]) {
    const { idToIndex, nodeCount, offsets, targets } = buildLinkCsr(links);

    const nodeIndex = new Int32Array(nodeCount).fill(UNVISITED);
    const lowLink = new Int32Array(nodeCount);
    const onStack = new Uint8Array(nodeCount);
    const sccIds = new Int32Array(nodeCount).fill(UNVISITED);

    const componentStack = new Int32Array(nodeCount);
    let componentTop = 0;
    let nextIndex = 0;
    let nextSccId = 0;
    const closeComponent = (root: number) => {
        let member: number;
        do {
            member = componentStack[--componentTop];
            onStack[member] = 0;
            sccIds[member] = nextSccId;
        } while (member !== root);
        nextSccId += 1;
    };

    // DFS frames as parallel arrays (node + next-successor cursor), the stack reused across roots.
    const frameNode = new Int32Array(nodeCount);
    const frameNext = new Int32Array(nodeCount);

    for (let root = 0; root < nodeCount; root += 1) {
        if (nodeIndex[root] !== UNVISITED) continue;

        frameNode[0] = root;
        frameNext[0] = 0;
        let stackTop = 1;

        while (stackTop > 0) {
            const v = frameNode[stackTop - 1];
            let next = frameNext[stackTop - 1];

            if (next === 0) {
                nodeIndex[v] = nextIndex;
                lowLink[v] = nextIndex;
                nextIndex += 1;
                componentStack[componentTop++] = v;
                onStack[v] = 1;
            }

            const end = offsets[v + 1];
            let descended = false;
            for (let edge = offsets[v] + next; edge < end; edge += 1) {
                const w = targets[edge];
                next += 1;
                if (nodeIndex[w] === UNVISITED) {
                    frameNext[stackTop - 1] = next;
                    frameNode[stackTop] = w;
                    frameNext[stackTop] = 0;
                    stackTop += 1;
                    descended = true;
                    break;
                } else if (onStack[w] === 1 && nodeIndex[w] < lowLink[v]) {
                    lowLink[v] = nodeIndex[w];
                }
            }
            if (descended) continue;

            if (lowLink[v] === nodeIndex[v]) closeComponent(v);

            stackTop -= 1;
            if (stackTop > 0) {
                const parent = frameNode[stackTop - 1];
                if (lowLink[v] < lowLink[parent]) lowLink[parent] = lowLink[v];
            }
        }
    }

    return (id: string) => sccIds[idToIndex.get(id)!];
}

function removeCircularLinks<N extends Node, L extends Link<N>>(links: L[], logger: Logger) {
    const sccIdOf = computeStronglyConnectedComponents(links);
    const isCircular = (link: L) => sccIdOf(link.fromNode.id) === sccIdOf(link.toNode.id);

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
    stack: string[],
    renderDeadline: RenderDeadline | undefined
) {
    if (stack.includes(id)) {
        return Infinity;
    }

    let maxPathLength = direction === -1 ? node.maxPathLengthBefore : node.maxPathLengthAfter;
    if (maxPathLength === -1) {
        checkRenderDeadline(renderDeadline);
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
                computePathLength(nodeGraph, links, nextNode, nextNodeId, direction, stack, renderDeadline) + 1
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
