import { describe, expect, it, vi } from 'vitest';

import { Logger } from 'ag-charts-core';

import { flowNodeDatumIndex } from './flowDatumIndex';
import { computeNodeGraph } from './flowProportionUtil';

interface TestNode {
    id: string;
    datumIndex: ReturnType<typeof flowNodeDatumIndex>;
}

interface TestLink {
    fromNode: TestNode;
    toNode: TestNode;
}

function buildGraph(edges: [string, string][]) {
    const nodesById = new Map<string, TestNode>();
    let offset = 0;
    const nodeFor = (id: string) => {
        let node = nodesById.get(id);
        if (node == null) {
            node = { id, datumIndex: flowNodeDatumIndex(offset++) };
            nodesById.set(id, node);
        }
        return node;
    };
    const links: TestLink[] = edges.map(([from, to]) => ({ fromNode: nodeFor(from), toNode: nodeFor(to) }));
    return { nodes: [...nodesById.values()], links };
}

function survivingEdges(edges: [string, string][], logger: Logger = new Logger()) {
    const { nodes, links } = buildGraph(edges);
    const result = computeNodeGraph(nodes, links, false, logger);
    return result.links.map(({ fromNode, toNode }) => `${fromNode.id}->${toNode.id}`);
}

function ladder(n: number, closeCycle: boolean): [string, string][] {
    const edges: [string, string][] = [];
    for (let i = 0; i < n - 2; i += 1) {
        edges.push([`n${i}`, `n${i + 1}`], [`n${i}`, `n${i + 2}`]);
    }
    edges.push([`n${n - 2}`, `n${n - 1}`]);
    if (closeCycle) {
        edges.push([`n${n - 1}`, 'n0']);
    }
    return edges;
}

describe('flowProportionUtil circular-link removal', () => {
    describe('semantic equivalence', () => {
        it.each<[string, [string, string][], string[]]>([
            [
                'acyclic chain',
                [
                    ['A', 'B'],
                    ['B', 'C'],
                ],
                ['A->B', 'B->C'],
            ],
            [
                'diamond DAG',
                [
                    ['A', 'B'],
                    ['A', 'C'],
                    ['B', 'D'],
                    ['C', 'D'],
                ],
                ['A->B', 'A->C', 'B->D', 'C->D'],
            ],
            ['self-loop', [['A', 'A']], []],
            [
                '2-cycle',
                [
                    ['A', 'B'],
                    ['B', 'A'],
                ],
                [],
            ],
            [
                '3-cycle',
                [
                    ['A', 'B'],
                    ['B', 'C'],
                    ['C', 'A'],
                ],
                [],
            ],
            [
                'intra-SCC chord',
                [
                    ['A', 'B'],
                    ['B', 'C'],
                    ['C', 'A'],
                    ['A', 'C'],
                ],
                [],
            ],
            [
                'parallel links on a cycle',
                [
                    ['A', 'B'],
                    ['A', 'B'],
                    ['B', 'A'],
                ],
                [],
            ],
            [
                'disjoint cycles with an acyclic link',
                [
                    ['A', 'B'],
                    ['B', 'A'],
                    ['C', 'D'],
                    ['D', 'C'],
                    ['E', 'F'],
                ],
                ['E->F'],
            ],
            [
                'acyclic link leaving a cycle',
                [
                    ['A', 'B'],
                    ['B', 'A'],
                    ['B', 'C'],
                ],
                ['B->C'],
            ],
        ])('keeps the non-circular links of a %s', (_name, edges, expected) => {
            expect(survivingEdges(edges)).toEqual(expected);
        });
    });

    describe('circular-reference warning', () => {
        it('warns once when at least one link is removed', () => {
            const logger = new Logger();
            const warnOnce = vi.spyOn(logger, 'warnOnce').mockImplementation(() => {});

            survivingEdges(
                [
                    ['A', 'B'],
                    ['B', 'A'],
                ],
                logger
            );

            expect(warnOnce).toHaveBeenCalledWith(
                'Some links formed circular references. These will be removed from the output.'
            );
        });

        it('does not warn when nothing is removed', () => {
            const logger = new Logger();
            const warnOnce = vi.spyOn(logger, 'warnOnce').mockImplementation(() => {});

            survivingEdges(
                [
                    ['A', 'B'],
                    ['B', 'C'],
                ],
                logger
            );

            expect(warnOnce).not.toHaveBeenCalled();
        });
    });

    describe('pathological inputs complete in linear time', () => {
        it('leaves a large acyclic ladder untouched', () => {
            const edges = ladder(150, false);
            expect(survivingEdges(edges)).toHaveLength(edges.length);
        });

        it('removes every link of a large single cycle without overflowing the stack', () => {
            const n = 10_000;
            const edges: [string, string][] = [];
            for (let i = 0; i < n; i += 1) {
                edges.push([`n${i}`, `n${(i + 1) % n}`]);
            }

            expect(survivingEdges(edges)).toEqual([]);
        });

        it('removes every link of a large cyclic ladder', () => {
            expect(survivingEdges(ladder(2_000, true))).toEqual([]);
        });
    });

    it('throws once its render deadline has passed', () => {
        const { nodes, links } = buildGraph([['A', 'B']]);
        expect(() => computeNodeGraph(nodes, links, false, new Logger(), { deadline: performance.now() })).toThrow(
            'Render deadline exceeded'
        );
    });
});
