import { describe, expect, it } from 'vitest';

import { type Position, segmentIntersection } from 'ag-charts-core';

import {
    type Ring,
    chamferedCorner,
    circle,
    coastArm,
    collinearBorder,
    discWithNeedle,
    fullyNeighbouredChamfer,
    microBorder,
    mirrorRing,
    narrowCoastTip,
    nearCollinearCoast,
    pinnedEnclave,
    rampBetweenBorders,
    rect,
    region,
    reverseRing,
    rotateRing,
    scaleRing,
    sideBySide,
    splitByBorder,
    thinNotch,
    tooth,
    tripoint,
} from '../map-test/gapSyntheticRings';
import {
    type GapTopology,
    SWEEP_TOPOLOGIES,
    bounds,
    createScene,
    reverseTopology,
    rotateTopology,
} from '../map-test/gapTestUtil';
import indonesiaTimorTopology from '../map-test/indonesiaTimorTopology.json';
import southernAfricaItalyTopology from '../map-test/southernAfricaItalyTopology.json';
import usTopology from '../map-test/usTopology.json';
import worldTopology from '../map-test/worldTopology.json';
import { lineStringDistance, segmentDistanceToPointSquared } from './lineStringUtil';
import { MapShapeGapIndex } from './mapShapeGapIndex';
import { MercatorScale } from './mercatorScale';
import {
    type GapInsetEdge,
    type GapInsetTrace,
    type Join,
    buildEdges,
    insetGapRing,
    insetPolygonRings,
    joinEdges,
    simplifyGapRing,
} from './polygonGapInset';

function indexOf(...regions: [boolean, Ring[]][]): MapShapeGapIndex {
    const index = new MapShapeGapIndex();
    index.build(regions.map(([hasGap, polygon]) => region(hasGap, polygon)));
    return index;
}

function indexRegions(...regions: ReturnType<typeof region>[]): MapShapeGapIndex {
    const index = new MapShapeGapIndex();
    index.build(regions);
    return index;
}

function indexRings(...rings: Ring[]): MapShapeGapIndex {
    return indexOf(...rings.map((ring): [boolean, Ring[]] => [true, [ring]]));
}

/** Insets a polygon whose rings were indexed as they are, after scaling them by `scale` into screen space. */
function inset(index: MapShapeGapIndex, polygon: Ring[], d: number, scale = 1): Position[][] | undefined {
    const screen = polygon.map((ring) => scaleRing(ring, scale));
    return insetPolygonRings(screen, index.getPolygonRingInfo(polygon) ?? [], d);
}

function exterior(index: MapShapeGapIndex, ring: Ring, d: number, scale = 1): Position[] | undefined {
    return inset(index, [ring], d, scale)?.[0];
}

function round(value: number): number {
    return Math.round(value * 1000) / 1000;
}

/** The distinct vertices of a closed ring, rounded and rotated to start at the lowest, to compare rings by shape. */
function vertices(ring: readonly Position[] | undefined): Position[] {
    expect(ring).toBeDefined();
    const open = ring!.slice(0, -1).map(([x, y]): Position => [round(x), round(y)]);
    let first = 0;
    for (const [i, [x, y]] of open.entries()) {
        if (x < open[first][0] || (x === open[first][0] && y < open[first][1])) first = i;
    }
    return [...open.slice(first), ...open.slice(0, first)];
}

function expectRing(actual: readonly Position[] | undefined, expected: Position[]): void {
    expect(vertices(actual)).toEqual(vertices([...expected, expected[0]]));
}

/** Like `expectRing` for a ring wound clockwise, whatever vertex it starts at. */
function expectReversedRing(actual: readonly Position[] | undefined, expected: Position[]): void {
    expect(actual).toBeDefined();
    expectRing(reverseRing([...actual!]), expected);
}

function signedArea(ring: readonly Position[]): number {
    let area = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
        area += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    }
    return area / 2;
}

/** The winding number of `rings` around a point: what nonzero fill goes by. */
function windingNumber(rings: readonly Position[][], [px, py]: Position): number {
    let winding = 0;
    for (const ring of rings) {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
            const [x0, y0] = ring[j];
            const [x1, y1] = ring[i];
            const side = (x1 - x0) * (py - y0) - (px - x0) * (y1 - y0);
            if (y0 <= py) {
                if (y1 > py && side > 0) winding += 1;
            } else if (y1 <= py && side < 0) {
                winding -= 1;
            }
        }
    }
    return winding;
}

/** Rotates an open ring, as `insetGapRing` takes it, to start `shift` vertices on. */
function rotateOpen(points: readonly Position[], shift: number): Position[] {
    return rotateRing([...points, points[0]], shift).slice(0, -1);
}

function keyOf([x, y]: Position): string {
    return `${x},${y}`;
}

describe('insetPolygonRings', () => {
    describe('shared borders', () => {
        it('moves a border back by d on both sides and leaves the coast alone', () => {
            const { a, b } = sideBySide();
            const index = indexRings(a, b);

            expectRing(exterior(index, a, 2), [
                [0, 0],
                [8, 0],
                [8, 10],
                [0, 10],
            ]);
            expectRing(exterior(index, b, 2), [
                [12, 0],
                [20, 0],
                [20, 10],
                [12, 10],
            ]);
        });

        it('moves a border by the same number of pixels at any scale', () => {
            const { a, b } = sideBySide();
            const index = indexRings(a, b);

            for (const scale of [1, 8, 64]) {
                const drawn = exterior(index, a, 2.5, scale)!;
                expect(Math.max(...drawn.map(([x]) => x))).toBeCloseTo(10 * scale - 2.5, 9);
                expect(Math.min(...drawn.map(([x]) => x))).toBe(0);
            }
        });

        it('moves a border that only one of the regions has a gap on', () => {
            const { a, b } = sideBySide();
            const index = indexOf([true, [a]], [false, [b]]);

            expect(exterior(index, a, 2)).toBeDefined();
            expect(Math.max(...exterior(index, a, 2)!.map(([x]) => x))).toBe(8);
        });

        it('keeps the vertices of a collinear border and moves them with it (parallel mitre)', () => {
            const { a, b } = collinearBorder();
            const index = indexRings(a, b);

            expectRing(exterior(index, a, 2), [
                [0, 0],
                [8, 0],
                [8, 5],
                [8, 10],
                [0, 10],
            ]);
            expectRing(exterior(index, b, 2), [
                [12, 0],
                [20, 0],
                [20, 10],
                [12, 10],
                [12, 5],
            ]);
        });

        it('insets every part of a multi-part region and the neighbour between them', () => {
            const left = rect(0, 0, 10, 10);
            const middle = rect(10, 0, 20, 10);
            const right = rect(20, 0, 30, 10);
            const index = indexOf([true, [left]], [true, [middle]], [true, [right]]);

            expectRing(exterior(index, left, 2), [
                [0, 0],
                [8, 0],
                [8, 10],
                [0, 10],
            ]);
            expectRing(exterior(index, middle, 2), [
                [12, 0],
                [18, 0],
                [18, 10],
                [12, 10],
            ]);
            expectRing(exterior(index, right, 2), [
                [22, 0],
                [30, 0],
                [30, 10],
                [22, 10],
            ]);
        });

        it('draws separate copies of the same region identically and leaves their coast alone', () => {
            const { a, b } = sideBySide();
            const copy = scaleRing(a, 1);
            const index = indexOf([true, [a]], [true, [copy]], [true, [b]]);

            expect(exterior(index, copy, 2)).toEqual(exterior(index, a, 2));
            expect(Math.min(...exterior(index, copy, 2)!.map(([x]) => x))).toBe(0);
        });
    });

    describe('tripoints', () => {
        it('meets three regions at mitred corners', () => {
            const { r1, r2, r3 } = tripoint();
            const index = indexRings(r1, r2, r3);

            expectRing(exterior(index, r1, 2), [
                [10, 2],
                [10, 10],
                [2, 10],
                [2, 2],
            ]);
            expectRing(exterior(index, r2, 2), [
                [-2, 10],
                [-10, 10],
                [-10, 2],
                [-2, 2],
            ]);
            expectRing(exterior(index, r3, 2), [
                [-10, -2],
                [-10, -10],
                [10, -10],
                [10, -2],
                [0, -2],
            ]);
        });
    });

    describe('coast junctions', () => {
        it('slides a border end along the coast it meets', () => {
            const { a, b } = sideBySide();
            const index = indexRings(a, b);

            expect(exterior(index, a, 2)).toContainEqual([8, 0]);
            expect(exterior(index, a, 2)).toContainEqual([8, 10]);
        });

        it('steps square to a coast too shallow to slide along', () => {
            const { a, b } = nearCollinearCoast();
            const index = indexRings(a, b);

            expectRing(exterior(index, a, 2), [
                [0, 0],
                [8, 0],
                [8, 5],
                [10, 5],
                [10.2, 10],
                [0, 10],
            ]);
        });

        it('never draws the ramp between two borders backwards, whatever slides both ends ask for', () => {
            const { a, b, c } = rampBetweenBorders();
            const index = indexRings(a, b, c);
            const info = index.getRingInfo(a)!;
            const simplified = simplifyGapRing(a, info)!;
            const ramp = simplified.points.findIndex(([x, y]) => x === 10.5 && y === 11);
            expect(ramp).toBeGreaterThanOrEqual(0);

            for (const d of [0.2, 0.5, 1, 2, 3]) {
                const edges: GapInsetEdge[] = [];
                expect(insetGapRing(simplified.points, simplified.moved, d, true, { edges, joins: 0 })).toBeDefined();
                const edge = edges.find((e) => e.edge === ramp);
                expect(edge).toBeDefined();
                const dot = (edge!.x1 - edge!.x0) * -1 + (edge!.y1 - edge!.y0) * -1;
                expect(dot).toBeGreaterThanOrEqual(0);
            }
        });

        it('slides both ends of a ramp that is long enough for them, and keeps its length', () => {
            const { a, b, c } = rampBetweenBorders();
            const index = indexRings(a, b, c);

            expectRing(exterior(index, a, 0.2), [
                [0, 0],
                [20, 0],
                [20, 10.8],
                [10.3, 10.8],
                [9.3, 9.8],
                [0, 9.8],
            ]);
        });
    });

    describe('two slides on one short coast edge (DR2-1)', () => {
        it('never lets the slides at both ends of a 1-long coast tip add up to more than the tip', () => {
            const { a, b, c } = narrowCoastTip();
            const index = indexRings(a, b, c);
            const simplified = simplifyGapRing(a, index.getRingInfo(a)!)!;
            const tip = simplified.points.findIndex(([x, y]) => x === 14 && y === 4);
            expect(simplified.moved[tip]).toBe(0);

            for (const d of [0.75, 1, 2]) {
                const edges: GapInsetEdge[] = [];
                expect(insetGapRing(simplified.points, simplified.moved, d, true, { edges, joins: 0 })).toBeDefined();
                const drawn = edges.find((e) => e.edge === tip)!;
                // The tip runs from (14, 4) up to (14, 5): it is never drawn downwards, whatever the two ends ask for.
                expect(drawn.y1 - drawn.y0).toBeGreaterThanOrEqual(0);
                // Past the cap the slides give way to a step at the tip's own end: the top side starts from (14, 5).
                expect(drawn.x0).toBe(14);
                expect(drawn.x1).toBe(14);
                expect(drawn.y1).toBe(5);
            }
        });

        it('slides both ends of the tip when it is long enough for them', () => {
            const { a, b, c } = narrowCoastTip();
            const index = indexRings(a, b, c);
            const simplified = simplifyGapRing(a, index.getRingInfo(a)!)!;
            const tip = simplified.points.findIndex(([x, y]) => x === 14 && y === 4);
            const edges: GapInsetEdge[] = [];

            insetGapRing(simplified.points, simplified.moved, 0.25, true, { edges, joins: 0 });
            const drawn = edges.find((e) => e.edge === tip)!;
            expect([drawn.y0, drawn.y1]).toEqual([4.25, 4.75]);
        });
    });

    describe('joins', () => {
        it('mitres the convex tip of a thin tooth', () => {
            const { a, b } = thinNotch();
            const index = indexRings(a, b);
            const d = 0.5;
            const tip = exterior(index, b, d)!.filter(([, y]) => y < 35);

            expect(tip).toHaveLength(1);
            expect(tip[0][0]).toBeCloseTo(20, 2);
            expect(tip[0][1]).toBeCloseTo(20 + d * Math.hypot(20, 1), 2);
        });

        it('bevels the reflex tip of a thin notch instead of mitring far outside the region', () => {
            const { a, b } = thinNotch();
            const index = indexRings(a, b);
            const drawn = exterior(index, a, 2)!;
            const tip = drawn.slice(0, -1).filter(([, y]) => y > 5 && y < 25);

            expect(tip).toHaveLength(2);
            expect(round(tip[0][0] + tip[1][0])).toBe(40);
            expect(Math.min(...drawn.map(([, y]) => y))).toBeGreaterThanOrEqual(0);
        });

        it('removes a moved edge that reverses once its neighbours are offset', () => {
            const { a, right, top, corner } = chamferedCorner();
            const index = indexRings(a, right, top, corner);

            expectRing(exterior(index, a, 2), [
                [0, 0],
                [8, 0],
                [8, 8],
                [0, 8],
            ]);
        });

        it('keeps the chamfer while it survives the offset', () => {
            const { a, right, top, corner } = chamferedCorner();
            const index = indexRings(a, right, top, corner);

            expect(vertices(exterior(index, a, 0.2))).toHaveLength(5);
        });
    });

    describe('start vertex', () => {
        const starts = [0, 1, 2, 3, 4];

        it.each([0.2, 2, 4])(
            'draws a ring whose every edge is shared as the same ring from every start vertex, at d = %d',
            (d) => {
                const { a, neighbours } = fullyNeighbouredChamfer();
                const drawn = starts.map((shift) => {
                    const rotated = rotateRing(a, shift);
                    return exterior(indexRings(rotated, ...neighbours), rotated, d);
                });

                for (const ring of drawn) {
                    expect(vertices(ring)).toEqual(vertices(drawn[0]));
                }
                // The chamfer is shorter than the offset at d = 2 and longer at d = 0.2.
                expect(vertices(drawn[0])).toHaveLength(d === 0.2 ? 5 : 4);
            }
        );

        it.each([
            {
                name: 'a spike on a pentagon',
                d: 0.5,
                ring: [
                    [7, 6],
                    [2, 0],
                    [4, 2],
                    [5, 2],
                    [7, 2],
                ],
            },
            {
                name: 'a notch on a hexagon',
                d: 0.5,
                ring: [
                    [1, 1],
                    [3, 3],
                    [2, 2],
                    [4, 4],
                    [7, 2],
                    [1, 7],
                ],
            },
        ])('removes the reversed edges of $name the same whichever edge the ring starts at (D-14)', ({ ring, d }) => {
            const points = ring as Position[];
            const moved = new Uint8Array(points.length).fill(1);
            const drawn = starts.slice(0, points.length).map((shift) => {
                return insetGapRing(rotateOpen(points, shift), moved, d, true);
            });

            expect(drawn[0]).toBeDefined();
            for (const result of drawn) {
                expect(vertices(result)).toEqual(vertices(drawn[0]));
            }
            // The same ring wound the other way round, which the removal pass walks as the same edges.
            for (const shift of starts.slice(0, points.length)) {
                const reversed = insetGapRing(rotateOpen(points, shift).reverse(), moved, d, false);
                expect(vertices(reverseRing(reversed!))).toEqual(vertices(drawn[0]));
            }
        });

        it.each([2.5, 4, 5])(
            'draws a closed enclave and the hole it fills the same from every start vertex, at d = %d',
            (d) => {
                const enclave = rect(10, 10, 20, 20);
                const results = starts.map((shift) => {
                    const rotated = rotateRing(enclave, shift);
                    const host = [rect(0, 0, 30, 30), reverseRing(rotateRing(enclave, (shift + 2) % 4))];
                    const index = indexOf([true, host], [true, [rotated]]);
                    const drawn = exterior(index, rotated, d);
                    return {
                        enclave: drawn && vertices(drawn),
                        host: inset(index, host, d)?.map((ring) => vertices(ring)),
                    };
                });

                for (const result of results) {
                    expect(result).toEqual(results[0]);
                }
            }
        );
    });

    describe('unmoved edges between moved ones (D-10, DR2-1)', () => {
        // Rings of moved and unmoved edges, each one built so that a join in `joinEdges` is asked for a slide that is
        // past the cap or, with the slide at the other end of the edge, past the edge. Wherever it lands, the edge has
        // to be kept, drawn the way it runs, and moved no further than twice the distance at either end.
        const cases: { name: string; points: Position[]; moved: number[]; d: number; edges?: number }[] = [
            {
                name: 'a join in the walk, at the start of the second edge',
                points: [
                    [0, 4],
                    [8, 7],
                    [8, 6],
                    [10, 8],
                    [7, 8],
                ],
                moved: [1, 0, 1, 0, 0],
                d: 2,
            },
            {
                name: 'the closing join, with a slide at the start of the first edge',
                points: [
                    [1, 4],
                    [7, 1],
                    [5, 2],
                    [8, 0],
                    [9, 4],
                ],
                moved: [1, 0, 1, 0, 1],
                d: 2,
            },
            {
                name: 'the closing join, with a slide at the end of the first edge',
                points: [
                    [1, 5],
                    [9, -2],
                    [4, 4],
                    [4, 6],
                ],
                moved: [1, 0, 1, 0],
                d: 2,
            },
            {
                name: 'the closing join, with a slide at the end of the edge it closes on',
                points: [
                    [7, 8],
                    [5, 4],
                    [6, 4],
                    [8, 0],
                ],
                moved: [0, 1, 0, 1],
                d: 2,
            },
            {
                name: 'the closing join of a moved edge and an unmoved one',
                points: [
                    [4, 6],
                    [3, 1],
                    [3, -2],
                    [5, 1],
                ],
                moved: [0, 1, 0, 1],
                d: 2,
                // No edge of this ring reverses at d = 2, so none may be removed (D-14).
                edges: 4,
            },
            {
                name: 'a slide past twice the distance at the end of the first edge',
                points: [
                    [1, 9],
                    [-1, 1],
                    [2, 7],
                    [2, 3],
                    [3, 5],
                ],
                moved: [1, 1, 0, 0, 0],
                d: 1,
            },
            {
                name: 'a slide past twice the distance at the start of the second edge',
                points: [
                    [8, 6],
                    [5, 6],
                    [1, 9],
                    [1, 8],
                    [6, 4],
                ],
                moved: [0, 1, 1, 0, 1],
                d: 1.5,
            },
        ];

        it.each(cases)('keeps every unmoved edge, drawn forwards and within twice the distance: $name', (c) => {
            const flags = Uint8Array.from(c.moved);
            const points = c.points;
            const trace: GapInsetTrace = { edges: [], joins: 0 };

            expect(insetGapRing(points, flags, c.d, true, trace)).toBeDefined();
            if (c.edges != null) expect(trace.edges).toHaveLength(c.edges);
            const unmoved = c.moved.flatMap((flag, edge) => (flag === 0 ? [edge] : []));
            expect(
                trace.edges
                    .filter((e) => flags[e.edge] === 0)
                    .map((e) => e.edge)
                    .sort((a, b) => a - b)
            ).toEqual(unmoved);
            for (const e of trace.edges.filter((edge) => flags[edge.edge] === 0)) {
                const [x0, y0] = points[e.edge];
                const [x1, y1] = points[(e.edge + 1) % points.length];
                expect((e.x1 - e.x0) * (x1 - x0) + (e.y1 - e.y0) * (y1 - y0)).toBeGreaterThanOrEqual(0);
                expect(Math.hypot(e.x0 - x0, e.y0 - y0)).toBeLessThanOrEqual(2 * c.d + 1e-9);
                expect(Math.hypot(e.x1 - x1, e.y1 - y1)).toBeLessThanOrEqual(2 * c.d + 1e-9);
            }
        });
    });

    describe('joining edges (D-10, D-12, DR2-1)', () => {
        const d = 2;
        const cap = 2 * d;
        type Role = 'start of b' | 'end of a';

        // Joins two edges so that an unmoved edge `len` long takes `slide`, its far end already slid by `other`.
        // Positive trims the edge at a convex corner and negative extends it at a reflex one (fill on the left).
        function joinWithSlide(kind: 'a moved' | 'b moved' | 'neither moved', role: Role, c: SlideCase): Join {
            const { slide, other, len } = c;
            let points: Position[];
            let moved: number[];
            const b = kind === 'neither moved' ? 2 : 1;
            if (kind === 'a moved') {
                const theta = Math.asin(d / slide);
                points = [
                    [-10, 0],
                    [0, 0],
                    [len * Math.cos(theta), len * Math.sin(theta)],
                ];
                moved = [1, 0, 0];
            } else if (kind === 'b moved') {
                const phi = Math.asin(-d / slide);
                points = [
                    [-len * Math.cos(phi), -len * Math.sin(phi)],
                    [0, 0],
                    [10, 0],
                ];
                moved = [0, 1, 0];
            } else {
                // The moved edge between them is gone: `a` ends at the origin, `b` is vertical and meets `a`'s line
                // `end` along it, `start` along `b`.
                const [end, start] = role === 'end of a' ? [slide, 0] : [0, slide];
                const [lenA, lenB] = role === 'end of a' ? [len, 10] : [10, len];
                points = [
                    [-lenA, 0],
                    [0, 0],
                    [-end, -start],
                    [-end, -start + lenB],
                ];
                moved = [0, 1, 0, 0];
            }
            const g = buildEdges(points, Uint8Array.from(moved), true);
            return role === 'end of a' ? joinEdges(g, 0, b, other, 0, d) : joinEdges(g, 0, b, 0, other, d);
        }

        interface SlideCase {
            name: string;
            slide: number;
            other: number;
            len: number;
            fits: boolean;
        }

        // Each D-10 limit, just inside and just outside. The edge's length doesn't limit a reflex slide.
        const slideCases: SlideCase[] = [
            {
                name: 'a forward slide just inside twice the distance',
                slide: cap - 0.01,
                other: 0,
                len: 100,
                fits: true,
            },
            {
                name: 'a forward slide just past twice the distance',
                slide: cap + 0.01,
                other: 0,
                len: 100,
                fits: false,
            },
            {
                name: 'a reflex slide just inside twice the distance',
                slide: -(cap - 0.01),
                other: 0,
                len: 100,
                fits: true,
            },
            {
                name: 'a reflex slide just past twice the distance',
                slide: -(cap + 0.01),
                other: 0,
                len: 100,
                fits: false,
            },
            { name: 'a forward slide just inside the edge', slide: 2.99, other: 0, len: 3, fits: true },
            { name: 'a forward slide just past the edge', slide: 3.01, other: 0, len: 3, fits: false },
            { name: 'a reflex slide on an edge shorter than it', slide: -3, other: 0, len: 0.5, fits: true },
            { name: 'two forward slides just inside the edge', slide: 2.99, other: 1.5, len: 4.5, fits: true },
            { name: 'two forward slides just past the edge', slide: 3.01, other: 1.5, len: 4.5, fits: false },
            {
                name: 'a forward slide past the edge, the other end extended to make room',
                slide: 3.5,
                other: -3,
                len: 1,
                fits: true,
            },
            {
                name: 'a forward slide past the edge and the room the other end made',
                slide: 3.5,
                other: -3,
                len: 0.4,
                fits: false,
            },
        ];

        const joins = [
            ['a moved', 'start of b'],
            ['b moved', 'end of a'],
            ['neither moved', 'end of a'],
            ['neither moved', 'start of b'],
        ] as const;
        const table = joins.flatMap(([kind, role]) => slideCases.map((c) => ({ kind, role, c, name: c.name })));

        // A slide of exactly twice the distance, or one that leaves the edge no length, still fits.
        const exact: SlideCase[] = [
            { name: 'a forward slide of exactly twice the distance', slide: cap, other: 0, len: 100, fits: true },
            { name: 'a reflex slide of exactly twice the distance', slide: -cap, other: 0, len: 100, fits: true },
            { name: 'two slides that use the whole edge', slide: 3, other: 1, len: 4, fits: true },
        ];
        const tableExact = (['end of a', 'start of b'] as const).flatMap((role) =>
            exact.map((c) => ({ kind: 'neither moved' as const, role, c, name: c.name }))
        );

        it.each([...table, ...tableExact])('$kind, slide at the $role: $name', ({ kind, role, c }) => {
            const join = joinWithSlide(kind, role, c);

            if (c.fits) {
                expect(join.points).toHaveLength(2);
                expect(role === 'end of a' ? join.endSlide : join.startSlide).toBeCloseTo(c.slide, 9);
                expect(role === 'end of a' ? join.startSlide : join.endSlide).toBe(0);
            } else {
                // Past a limit the corner is a square step at the original vertex.
                expect(join.points).toHaveLength(4);
                expect([join.endSlide, join.startSlide]).toEqual([0, 0]);
            }
        });

        describe('a reflex corner between moved edges, after the edges between them were removed', () => {
            // `a` ends at (0, 0) and `b` starts at (6, 0): the edge between them is gone. The two offset lines meet
            // 6.4 from `a`'s end but 2.53 from the segment between the ends.
            function reflexJoin(angle: number): Join {
                const tip: Position = [6 + 10 * Math.cos(angle), 10 * Math.sin(angle)];
                const points: Position[] = [[-10, 0], [0, 0], [6, 0], tip];
                return joinEdges(buildEdges(points, Uint8Array.from([1, 1, 1, 0]), true), 0, 2, 0, 0, 2.5);
            }

            it('measures how far the mitre is from the original vertices from the segment between them (D-12)', () => {
                const join = reflexJoin(-0.3);

                expect(join.points).toHaveLength(2);
                expect(join.points[0]).toBeCloseTo(6.378, 2);
                expect(join.points[1]).toBeCloseTo(2.5, 9);
            });

            it('bevels the corner when the mitre is more than twice the distance from that segment (D-12)', () => {
                expect(reflexJoin(-2.8).points).toHaveLength(4);
            });

            it('measures from the segment, not from the end of `b`, when the mitre is near `a`', () => {
                // `a` rises to (0, 0), and `b` starts at (6, 0): the mitre is at (-0.38, 2.5), 2.53 from the segment
                // but 6.4 from `b`'s start.
                const rise = 0.3;
                const points: Position[] = [
                    [-10 * Math.cos(rise), -10 * Math.sin(rise)],
                    [0, 0],
                    [6, 0],
                    [16, 0],
                ];
                const g = buildEdges(points, Uint8Array.from([1, 1, 1, 0]), true);
                const join = joinEdges(g, 0, 2, 0, 0, 2.5);

                expect(join.points).toHaveLength(2);
                expect(join.points[0]).toBeCloseTo(-0.378, 2);
            });
        });

        describe('a convex corner between moved edges, after the edges between them were removed (D-12, D-14)', () => {
            // `a` ends at (0, 0), `b` starts at `vb`, and fill is to the left of both. `b` turns left from `a` by
            // `turn`, so the offset lines are y = 2.5 and `b`'s line 2.5 to its left.
            function convexJoin(turn: number, vb: Position): Join {
                const tip: Position = [vb[0] + 10 * Math.cos(turn), vb[1] + 10 * Math.sin(turn)];
                const points: Position[] = [[-10, 0], [0, 0], vb, tip];
                return joinEdges(buildEdges(points, Uint8Array.from([1, 1, 1, 0]), true), 0, 2, 0, 0, 2.5);
            }

            it.each<{ past: string; turn: number; vb: Position }>([
                // The offset lines meet near (35.8, 2.5), (89.8, 2.5) and (-44, 2.5) in turn.
                { past: 'both edge ends', turn: Math.PI - 0.1, vb: [6, 8] },
                { past: 'the end of `a`', turn: 0.1, vb: [60, -3] },
                { past: 'the start of `b`', turn: 0.1, vb: [6, 5] },
            ])('bevels at the two moved edge ends when a far mitre runs past $past', ({ turn, vb }) => {
                const join = convexJoin(turn, vb);

                // Each end is its vertex plus 2.5 along its edge's left normal.
                expect(join.points).toHaveLength(4);
                expect(join.points[0]).toBeCloseTo(0, 9);
                expect(join.points[1]).toBeCloseTo(2.5, 9);
                expect(join.points[2]).toBeCloseTo(vb[0] - 2.5 * Math.sin(turn), 9);
                expect(join.points[3]).toBeCloseTo(vb[1] + 2.5 * Math.cos(turn), 9);
                expect([join.endSlide, join.startSlide]).toEqual([0, 0]);
            });

            it('keeps a far mitre that trims both edges, which is where their offsets cross', () => {
                // `b` comes back over `a`, so the offset lines meet behind the end of `a` and ahead of the start of `b`.
                const turn = Math.PI - 0.1;
                const join = convexJoin(turn, [6, 0]);
                const along = (2.5 - 2.5 * Math.cos(turn)) / Math.sin(turn);

                expect(join.points).toHaveLength(2);
                expect(join.points[0]).toBeCloseTo(6 - 2.5 * Math.sin(turn) + along * Math.cos(turn), 9);
                expect(join.points[1]).toBeCloseTo(2.5, 9);
            });

            it('mitres when the mitre is within twice the distance from that segment', () => {
                // `b` points straight up: the offset lines meet at (3.5, 2.5), 2.5 from the segment.
                const join = convexJoin(Math.PI / 2, [6, 0]);

                expect(join.points).toHaveLength(2);
                expect(join.points[0]).toBeCloseTo(3.5, 9);
                expect(join.points[1]).toBeCloseTo(2.5, 9);
            });

            it('keeps an uncapped mitre between edges that were neighbours in the source ring (D-12)', () => {
                const turn = Math.PI - 0.1;
                const points: Position[] = [
                    [-10, 0],
                    [0, 0],
                    [10 * Math.cos(turn), 10 * Math.sin(turn)],
                    [-5, -20],
                ];
                const g = buildEdges(points, Uint8Array.from([1, 1, 0, 0]), true);
                const join = joinEdges(g, 0, 1, 0, 0, 2.5);

                expect(join.points).toHaveLength(2);
                expect(Math.hypot(join.points[0], join.points[1])).toBeGreaterThan(5);
            });
        });

        describe('moved edges that meet head on or run parallel', () => {
            const along = (from: Position, to: Position) => [from, to] as const;
            const join = (a: readonly [Position, Position], b: readonly [Position, Position]): Join =>
                joinEdges(buildEdges([a[0], a[1], b[0], b[1]], Uint8Array.from([1, 1, 1, 0]), true), 0, 2, 0, 0, 2);

            it('offsets the shared vertex along the normal when the edges continue in line (D-12)', () => {
                expect(join(along([-5, 0], [0, 0]), along([0, 0], [5, 0])).points).toEqual([0, 2]);
            });

            it('bevels a spike that doubles back on itself (D-12)', () => {
                expect(join(along([-5, 0], [0, 0]), along([0, 0], [-5, 0])).points).toHaveLength(4);
            });

            it('bevels parallel edges that do not share a vertex (D-12)', () => {
                expect(join(along([-5, 0], [0, 0]), along([3, 0], [8, 0])).points).toHaveLength(4);
            });

            it('bevels the corner when the two offset lines meet beyond the range of a number', () => {
                // Nearly parallel edges, one of them starting 1e308 away: the mitre isn't finite.
                const points: Position[] = [
                    [-1e-4, -10],
                    [0, 0],
                    [1e308, 0],
                    [1e308, 10],
                ];
                const edges = buildEdges(points, Uint8Array.from([1, 1, 1, 0]), true);

                expect(joinEdges(edges, 0, 2, 0, 0, 2).points).toHaveLength(4);
            });
        });
    });

    describe('removal pass', () => {
        // Every edge of the ring is moved, and the needle's edges, which include the one the ring is anchored on,
        // reverse one after another from its tip.
        const needles = [400, 2000].flatMap((count) => [2.5, 4].map((d) => ({ count, d })));

        it.each(needles)(
            'walks a fully moved ring once, however many edges reverse (count $count, d = $d)',
            ({ count, d }) => {
                const ring = discWithNeedle(count);
                const trace: GapInsetTrace = { edges: [], joins: 0 };

                const drawn = insetGapRing(ring, new Uint8Array(ring.length).fill(1), d, true, trace);
                expect(drawn).toBeDefined();
                // The needle's tip is gone, and with it the edges that reversed.
                expect(trace.edges.length).toBeLessThan(ring.length - 5);
                // One join per edge, one per edge popped, and the closing joins: never a second walk.
                expect(trace.joins).toBeLessThanOrEqual(2 * ring.length);
            }
        );

        it.each([2.5, 4])(
            'draws the disc with a needle the same from every start vertex and either winding (d = %d)',
            (d) => {
                const ring = discWithNeedle(60);
                const moved = new Uint8Array(ring.length).fill(1);
                const expected = vertices([...insetGapRing(ring, moved, d, true)!]);

                for (const shift of [1, 17, 40, ring.length - 1]) {
                    const rotated = rotateOpen(ring, shift);
                    expect(vertices(insetGapRing(rotated, moved, d, true))).toEqual(expected);
                    expect(vertices(reverseRing(insetGapRing([...rotated].reverse(), moved, d, false)!))).toEqual(
                        expected
                    );
                }
            }
        );

        it('removes every moved edge of a tongue narrower than d, whose offsets cross past its root (D-14)', () => {
            // A tongue 1 to 2 wide sticks out of a block, narrower than d = 2.5: `a` runs along its bottom to (0, 0), the
            // tip edge reverses and is removed, and `b` comes back along its top from (1, 1).
            const ring: Position[] = [
                [-60, -30],
                [-20, -30],
                [-20, 0],
                [0, 0],
                [1, 1],
                [-20, 2],
                [-20, 30],
                [-60, 30],
            ];
            const moved = Uint8Array.from([0, 0, 1, 1, 1, 0, 0, 0]);

            // The offsets of `a` and `b` cross left of x = -20, so both reverse too: the unmoved edges are left, joined
            // across the root of the tongue.
            expectRing(insetGapRing(ring, moved, 2.5, true), [
                [-60, -30],
                [-20, -30],
                [-20, 0],
                [-20, 2],
                [-20, 30],
                [-60, 30],
            ]);
        });

        // A tongue whose tip edge reverses, leaving `a` along y = 0 and `b` back along (-20, 11) from (0, 1). Their
        // offsets at d = 2.5 cross inside both edges, over 2d from the removed tip: a bevel there would draw a loop.
        const bLength = Math.hypot(20, 11);
        const [qx, qy] = [(-2.5 * 11) / bLength, 1 - (2.5 * 20) / bLength];
        const bOffsetY = (x: number) => qy - ((x - qx) * 11) / 20;
        const crossingX = qx - ((2.5 - qy) * 20) / 11;
        const tongue: Position[] = [
            [-60, -30],
            [-20, -30],
            [-20, 0],
            [0, 0],
            [0, 1],
            [-20, 12],
            [-20, 30],
            [-60, 30],
        ];

        it.each<{ join: string; ring: Position[]; moved: number[]; expected: Position[] }>([
            {
                join: 'mid-walk',
                ring: tongue,
                moved: [0, 0, 1, 1, 1, 0, 0, 0],
                expected: [
                    [-60, -30],
                    [-20, -30],
                    [-20, 2.5],
                    [crossingX, 2.5],
                    [-20, bOffsetY(-20)],
                    [-20, 30],
                    [-60, 30],
                ],
            },
            {
                // Turned half way round with every edge moved, the walk starts on `b`, so the join is made last.
                join: 'closing',
                ring: tongue.map(([x, y]): Position => [-x, -y]),
                moved: [1, 1, 1, 1, 1, 1, 1, 1],
                expected: [
                    [-crossingX, -2.5],
                    [22.5, -bOffsetY(-22.5)],
                    [22.5, -27.5],
                    [57.5, -27.5],
                    [57.5, 27.5],
                    [22.5, 27.5],
                    [22.5, -2.5],
                ],
            },
        ])('mitres where the offsets cross after a removed edge, at the $join join', ({ ring, moved, expected }) => {
            expectRing(insetGapRing(ring, Uint8Array.from(moved), 2.5, true), expected);
        });
    });

    describe('enclaves and holes', () => {
        it('insets an enclave and grows the hole it fills in its host', () => {
            const enclave = rect(10, 10, 20, 20);
            const host = [rect(0, 0, 30, 30), reverseRing(enclave)];
            const index = indexOf([true, host], [true, [enclave]]);

            const drawnHost = inset(index, host, 2)!;
            expect(drawnHost).toHaveLength(2);
            expectRing(reverseRing(drawnHost[1]), [
                [8, 8],
                [22, 8],
                [22, 22],
                [8, 22],
            ]);
            expectRing(exterior(index, enclave, 2), [
                [12, 12],
                [18, 12],
                [18, 18],
                [12, 18],
            ]);
        });

        it('opens a gap box around an enclave too small to inset, wound like the hole', () => {
            const enclave = rect(10, 10, 10.2, 10.2);
            const host = [rect(0, 0, 30, 30), reverseRing(enclave)];
            const index = indexOf([true, host], [true, [enclave]]);

            expect(inset(index, [enclave], 2)).toBeUndefined();
            const drawn = inset(index, host, 2)!;
            expect(drawn).toHaveLength(2);
            expectRing(reverseRing(drawn[1]), [
                [8, 8],
                [12, 8],
                [12, 12],
                [8, 12],
            ]);
            expect(signedArea(drawn[1])).toBeCloseTo(-16, 9);
        });

        it('draws the grown box for a hole whose inset ring has fewer than 3 distinct vertices (D-15)', () => {
            // A self-crossing hole: its one shared edge, (0, 0) to (0, 1), is offset by 2 to the opposite side of the
            // lobe that wins on net winding, and the surviving edges only ever visit 2 distinct points.
            const hole: Ring = [
                [1, 2],
                [0, 0],
                [0, 1],
                [3, 4],
                [1, 2],
            ];
            const host = [rect(-50, -50, 50, 50), hole];
            const neighbour = rect(-5, 0, 0, 1);
            const index = indexOf([true, host], [true, [neighbour]]);

            const drawn = inset(index, host, 2)!;
            expect(drawn).toHaveLength(2);
            expect(index.getRingInfo(hole)).toMatchObject({ hole: true, orientation: -1 });
            expectRing(reverseRing(drawn[1]), [
                [-2, -2],
                [5, -2],
                [5, 6],
                [-2, 6],
            ]);
            expect(signedArea(drawn[1])).toBeCloseTo(-56, 9);
        });

        it('draws a grown box wound like a hole that winds the other way round, and leaves it empty', () => {
            // A clockwise exterior with a counter-clockwise hole, the other way round to the usual rings.
            const hole = rect(10, 10, 10.2, 10.2);
            const host = [reverseRing(rect(0, 0, 30, 30)), hole];
            const index = indexOf([true, host], [true, [reverseRing(hole)]]);

            const drawn = inset(index, host, 2)!;
            expect(index.getRingInfo(hole)).toMatchObject({ hole: true, orientation: 1 });
            expect(drawn).toHaveLength(2);
            expectRing(drawn[1], [
                [8, 8],
                [12, 8],
                [12, 12],
                [8, 12],
            ]);
            expect(signedArea(drawn[1])).toBeCloseTo(16, 9);
            expect(windingNumber(drawn, [10.1, 10.1])).toBe(0);
            expect(windingNumber(drawn, [3, 3])).not.toBe(0);
        });

        it('leaves a grown box empty under nonzero fill when its hole is wound as usual', () => {
            const enclave = rect(10, 10, 10.2, 10.2);
            const host = [rect(0, 0, 30, 30), reverseRing(enclave)];
            const index = indexOf([true, host], [true, [enclave]]);
            const drawn = inset(index, host, 2)!;

            expect(windingNumber(drawn, [10.1, 10.1])).toBe(0);
            expect(windingNumber(drawn, [3, 3])).not.toBe(0);
        });

        it('counts grown boxes in the holes that fill a host (D-15)', () => {
            // The host is not moved at all; only the box of its one tiny hole, 5.2 by 5.2 at d = 2.6, outgrows it.
            const enclave = rect(2.4, 2.4, 2.6, 2.6);
            const host = [rect(0, 0, 5, 5), reverseRing(enclave)];
            const index = indexOf([true, host], [true, [enclave]]);

            expect(inset(index, host, 2)).toBeDefined();
            expect(inset(index, host, 2.4)).toBeDefined();
            expect(inset(index, host, 2.6)).toBeUndefined();
        });

        it('collapses a host whose holes grow to fill it', () => {
            const enclave = rect(10, 10, 20, 20);
            const host = [rect(0, 0, 30, 30), reverseRing(enclave)];
            const index = indexOf([true, host], [true, [enclave]]);

            expect(inset(index, host, 9)).toBeDefined();
            expect(inset(index, host, 10)).toBeUndefined();
        });
    });

    describe('unchanged polygons', () => {
        it('returns the same rings when d is not positive', () => {
            const { a, b } = sideBySide();
            const index = indexRings(a, b);
            const polygon = [scaleRing(a, 1)];
            const infos = index.getPolygonRingInfo([a])!;

            expect(insetPolygonRings(polygon, infos, 0)).toBe(polygon);
            expect(insetPolygonRings(polygon, infos, -1)).toBe(polygon);
            expect(insetPolygonRings(polygon, infos, Number.NaN)).toBe(polygon);
        });

        it('returns the same array for a polygon with no moved edge, however small', () => {
            const { a, b } = sideBySide();
            const island = [rect(100, 100, 100.1, 100.1)];
            const index = indexOf([true, [a]], [true, [b]], [true, island]);

            expect(index.getPolygonRingInfo(island)).toBeUndefined();
            expect(insetPolygonRings(island, [], 4)).toBe(island);
        });

        it('returns the unmoved rings of a polygon as the same arrays', () => {
            const enclave = rect(10, 10, 20, 20);
            const host = [rect(0, 0, 30, 30), reverseRing(enclave)];
            const index = indexOf([true, host], [true, [enclave]]);
            const drawn = insetPolygonRings(host, index.getPolygonRingInfo(host)!, 2)!;

            expect(drawn[0]).toBe(host[0]);
        });
    });

    describe('collapse', () => {
        function narrow(width: number): { index: MapShapeGapIndex; a: Ring } {
            const a = rect(0, 0, width, 3);
            const b = rect(width, 0, width + 10, 3);
            return { index: indexRings(a, b), a };
        }

        it('collapses a polygon narrower than the inset', () => {
            const { index, a } = narrow(3);

            expect(exterior(index, a, 2)).toBeDefined();
            expect(exterior(index, a, 3)).toBeUndefined();
            expect(exterior(index, a, 4)).toBeUndefined();
        });

        it('collapses a polygon whose drawn area is under half a pixel', () => {
            const { index, a } = narrow(3);

            expect(exterior(index, a, 2.8)).toBeDefined();
            expect(exterior(index, a, 2.9)).toBeUndefined();
        });

        it('draws a polygon down to a drawn area of exactly half a pixel and no less (D-15)', () => {
            // One shared side, 4 tall and 3 wide: the drawn area is 4 × (3 − d).
            const a = rect(0, 0, 3, 4);
            const index = indexRings(a, rect(3, 0, 13, 4));

            expect(exterior(index, a, 2.8625)).toBeDefined(); // 0.55
            expect(exterior(index, a, 2.875)).toBeDefined(); // 0.5
            expect(exterior(index, a, 2.8875)).toBeUndefined(); // 0.45
        });

        it('collapses a polygon whose exterior has fewer than 3 distinct vertices (D-15)', () => {
            // At d = 3 the drawn ring is a zero-width strip: 4 vertices, only 2 of them distinct.
            const { index, a } = narrow(3);

            expect(exterior(index, a, 3)).toBeUndefined();
        });

        it('collapses a polygon whose signed area has flipped sign (D-15)', () => {
            const { index, a } = narrow(3);

            expect(exterior(index, a, 3.5)).toBeUndefined();
        });

        it('does not throw for a screen ring whose points all coincide, and for non-finite inputs', () => {
            const { a, b } = sideBySide();
            const index = indexRings(a, b);

            expect(() => inset(index, [a], 2, 0)).not.toThrow();
            expect(inset(index, [a], 2, 0)).toBeUndefined();
            expect(() => inset(index, [a], Number.POSITIVE_INFINITY)).not.toThrow();
            const withNaN = scaleRing(a, 1).map(([x, y]): Position => [x, y]);
            withNaN[1] = [Number.NaN, Number.NaN];
            expect(() => insetPolygonRings([withNaN], index.getPolygonRingInfo([a])!, 2)).not.toThrow();
        });

        it('collapses a polygon with a coordinate that is not finite', () => {
            const { a, b } = sideBySide();
            const index = indexRings(a, b);
            const screen = scaleRing(a, 1);
            screen[2] = [Number.NaN, 10];

            expect(insetPolygonRings([screen], index.getPolygonRingInfo([a])!, 2)).toBeUndefined();
        });
    });

    describe('sub-pixel vertices', () => {
        const kept = (index: MapShapeGapIndex, ring: Ring, scale: number): Set<string> => {
            const simplified = simplifyGapRing(scaleRing(ring, scale), index.getRingInfo(ring)!)!;
            const keys = new Set<string>();
            for (const [x, y] of simplified.points) {
                if (x / scale > 9.9 && x / scale < 10.1) keys.add(keyOf([round(x / scale), round(y / scale)]));
            }
            return keys;
        };

        it('drops the same vertices from both rings of a border at every zoom', () => {
            const { a, b } = microBorder();
            const index = indexRings(a, b);

            const sizes: number[] = [];
            for (const scale of [1, 5, 20]) {
                const onA = kept(index, a, scale);
                const onB = kept(index, b, scale);
                expect(onB).toEqual(onA);
                sizes.push(onA.size);
            }
            expect(sizes[0]).toBeLessThan(sizes[1]);
            expect(sizes[1]).toBeLessThanOrEqual(sizes[2]);
            expect(sizes[2]).toBe(32);
        });

        it('drops the same vertices from both rings of an enclave', () => {
            const enclave = circle(80, 5);
            const hole = reverseRing(circle(80, 5, 17));
            const host = [rect(-20, -20, 20, 20), hole];
            const index = indexOf([true, host], [true, [enclave]]);

            const sizes: number[] = [];
            for (const scale of [1, 1.25, 4]) {
                const onEnclave = simplifyGapRing(scaleRing(enclave, scale), index.getRingInfo(enclave)!)!;
                const onHole = simplifyGapRing(scaleRing(hole, scale), index.getRingInfo(hole)!)!;
                const a = new Set(onEnclave.points.map(([x, y]) => keyOf([round(x / scale), round(y / scale)])));
                const b = new Set(onHole.points.map(([x, y]) => keyOf([round(x / scale), round(y / scale)])));
                expect(b).toEqual(a);
                sizes.push(a.size);
            }
            expect(sizes[0]).toBeLessThan(80);
            expect(sizes[2]).toBe(80);
        });

        it('drops the same vertices from both rings of an enclave pinned at one vertex by a third ring', () => {
            const { enclave, host, touching, pin } = pinnedEnclave();
            const hole = host[1];
            const index = indexOf([true, host], [true, [enclave]], [true, [touching]]);

            for (const ring of [enclave, hole]) {
                const info = index.getRingInfo(ring)!;
                expect(info.runs).toHaveLength(1);
                expect(info.runs[0].length).toBe(info.vertexCount);
                expect(ring[info.runs[0].start]).toEqual(pin);
            }

            const sizes: number[] = [];
            for (const scale of [1, 1.25, 4]) {
                const onEnclave = simplifyGapRing(scaleRing(enclave, scale), index.getRingInfo(enclave)!)!;
                const onHole = simplifyGapRing(scaleRing(hole, scale), index.getRingInfo(hole)!)!;
                const a = new Set(onEnclave.points.map(([x, y]) => keyOf([round(x / scale), round(y / scale)])));
                const b = new Set(onHole.points.map(([x, y]) => keyOf([round(x / scale), round(y / scale)])));
                expect(b).toEqual(a);
                expect(a.has(keyOf(pin))).toBe(true);
                sizes.push(a.size);
            }
            expect(sizes[0]).toBeLessThan(80);
            expect(sizes[2]).toBe(80);
        });

        it('drops a vertex 0.49px from the previous kept one and keeps one 0.51px from it, on both rings', () => {
            const { a, b } = splitByBorder([
                [10, 0],
                [10, 3],
                [10, 3.49],
                [10, 3.51],
                [10, 10],
            ]);
            const index = indexRings(a, b);

            for (const ring of [a, b]) {
                const { points } = simplifyGapRing(ring, index.getRingInfo(ring)!)!;
                const onBorder = points.filter(([x]) => x === 10).map(([, y]) => y);
                expect(new Set(onBorder)).toEqual(new Set([0, 3, 3.51, 10]));
            }
        });

        it('keeps a vertex exactly 0.5px from the previous kept one, on both rings', () => {
            const { a, b } = splitByBorder([
                [10, 0],
                [10, 3],
                [10, 3.5],
                [10, 10],
            ]);
            const index = indexRings(a, b);

            for (const ring of [a, b]) {
                const { points } = simplifyGapRing(ring, index.getRingInfo(ring)!)!;
                const onBorder = points.filter(([x]) => x === 10).map(([, y]) => y);
                expect(new Set(onBorder)).toEqual(new Set([0, 3, 3.5, 10]));
            }
        });

        it('never drops a tripoint or the end of a run', () => {
            const { r1, r2, r3 } = tripoint();
            const index = indexRings(r1, r2, r3);
            const info = index.getRingInfo(r1)!;
            const simplified = simplifyGapRing(scaleRing(r1, 0.01), info)!;

            expect(simplified.points).toHaveLength(4);
        });
    });

    describe('corridors', () => {
        it('paints at most the corridor deficit past the far edge of a strip between two shared edges', () => {
            const { a, b, width } = tooth();
            const index = indexRings(a, b);
            const d = 2;
            const reach = d - width;

            const drawnA = exterior(index, a, d)!.filter(([x, y]) => x > 5 && y > 0 && y < 10);
            expect(drawnA.length).toBeGreaterThan(0);
            expect(Math.min(...drawnA.map(([, y]) => y))).toBeGreaterThanOrEqual(4 - reach - 1e-9);
            expect(Math.max(...drawnA.map(([, y]) => y))).toBeLessThanOrEqual(5 + reach + 1e-9);
        });

        it('keeps the paint inside the neighbour gap when both sides have the same inset', () => {
            const { a, b } = tooth();
            const index = indexRings(a, b);
            const d = 2;

            const drawnA = exterior(index, a, d)!.filter(([x, y]) => x > 5 && y > 0 && y < 10);
            const drawnB = exterior(index, b, d)!.filter(([x, y]) => x > 10 && y > 0 && y < 10);
            expect(Math.min(...drawnA.map(([, y]) => y))).toBeGreaterThan(Math.min(...drawnB.map(([, y]) => y)));
            expect(Math.max(...drawnA.map(([, y]) => y))).toBeLessThan(Math.max(...drawnB.map(([, y]) => y)));
        });

        it('reaches into an ungapped neighbour by the deficit and no further', () => {
            const { a, b, width } = tooth();
            const index = indexOf([true, [a]], [false, [b]]);
            const d = 2;

            expect(inset(index, [b], 0)).toEqual([b]);
            const drawnA = exterior(index, a, d)!.filter(([x, y]) => x > 5 && y > 0 && y < 10);
            expect(Math.max(...drawnA.map(([, y]) => y)) - 5).toBeLessThanOrEqual(d - width + 1e-9);
            expect(4 - Math.min(...drawnA.map(([, y]) => y))).toBeLessThanOrEqual(d - width + 1e-9);
        });

        it.each([2.5, 4])(
            'reaches into a neighbour with a smaller inset by at most d - w - dN, at d = %s (V9)',
            (d) => {
                const { a, b, width } = tooth();
                const index = indexRings(a, b);
                const dN = 0.5;

                const paintA = exterior(index, a, d)!.filter(([x, y]) => x > 5 && y > 0 && y < 10);
                const boundaryB = exterior(index, b, dN)!.filter(([x, y]) => x > 11 && y > 0 && y < 10);
                const [bLow, bHigh] = [
                    Math.min(...boundaryB.map(([, y]) => y)),
                    Math.max(...boundaryB.map(([, y]) => y)),
                ];
                expect([bLow, bHigh].map(round)).toEqual([4 - dN, 5 + dN]);

                const allowed = Math.max(0, d - width - dN);
                expect(bLow - Math.min(...paintA.map(([, y]) => y))).toBeLessThanOrEqual(allowed + 1e-9);
                expect(Math.max(...paintA.map(([, y]) => y)) - bHigh).toBeLessThanOrEqual(allowed + 1e-9);
            }
        );

        it('stays out of the neighbour entirely when both sides inset by the same distance', () => {
            const { a, b } = tooth();
            const index = indexRings(a, b);
            const d = 2.5;

            const paintA = exterior(index, a, d)!.filter(([x, y]) => x > 5 && y > 0 && y < 10);
            const boundaryB = exterior(index, b, d)!.filter(([x, y]) => x > 11 && y > 0 && y < 10);
            expect(Math.min(...paintA.map(([, y]) => y))).toBeGreaterThanOrEqual(
                Math.min(...boundaryB.map(([, y]) => y))
            );
            expect(Math.max(...paintA.map(([, y]) => y))).toBeLessThanOrEqual(Math.max(...boundaryB.map(([, y]) => y)));
        });

        it('draws a strip wider than the inset as a thinner strip', () => {
            const { a, b } = tooth();
            const index = indexRings(a, b);

            expectRing(exterior(index, a, 0.3), [
                [0, 0],
                [9.7, 0],
                [9.7, 4.3],
                [13.7, 4.3],
                [13.7, 4.7],
                [9.7, 4.7],
                [9.7, 10],
                [0, 10],
            ]);
        });

        it('paints at most the corridor deficit into the sea past a coast', () => {
            const { a, b, width } = coastArm();
            const index = indexRings(a, b);
            const d = 2;

            const arm = exterior(index, a, d)!.filter(([x, y]) => x > 5 && y > 0 && y < 10);
            expect(arm.length).toBeGreaterThan(0);
            expect(Math.min(...arm.map(([, y]) => y))).toBeGreaterThanOrEqual(4 - (d - width) - 1e-9);
        });
    });

    describe('distances', () => {
        it('moves each side of a border by its own distance (D-8: a gap 0 neighbour still moves by its stroke half)', () => {
            const { a, b } = sideBySide();
            const index = indexOf([true, [a]], [false, [b]]);

            expectRing(exterior(index, a, 2.5), [
                [0, 0],
                [7.5, 0],
                [7.5, 10],
                [0, 10],
            ]);
            expectRing(exterior(index, b, 0.5), [
                [10.5, 0],
                [20, 0],
                [20, 10],
                [10.5, 10],
            ]);
        });

        it('draws the same shape whatever the winding of the rings', () => {
            const { a, b } = sideBySide();
            const cwA = reverseRing(a);
            const cwB = reverseRing(b);
            const index = indexRings(cwA, cwB);

            expect(index.getRingInfo(cwA)).toMatchObject({ orientation: -1, hole: false });
            expectReversedRing(exterior(index, cwA, 2), [
                [0, 0],
                [8, 0],
                [8, 10],
                [0, 10],
            ]);
            expectReversedRing(exterior(index, cwB, 2), [
                [12, 0],
                [20, 0],
                [20, 10],
                [12, 10],
            ]);
        });

        it('grows the hole of a host whose rings are wound the other way', () => {
            const enclave = reverseRing(rect(10, 10, 20, 20));
            const host = [reverseRing(rect(0, 0, 30, 30)), reverseRing(enclave)];
            const index = indexOf([true, host], [true, [enclave]]);

            const drawnHost = inset(index, host, 2)!;
            expectRing(drawnHost[1], [
                [8, 8],
                [22, 8],
                [22, 22],
                [8, 22],
            ]);
            expectReversedRing(exterior(index, enclave, 2), [
                [12, 12],
                [18, 12],
                [18, 18],
                [12, 18],
            ]);
        });

        it('moves a border by the same number of pixels wherever the chart is panned to', () => {
            const { a, b } = sideBySide();
            const index = indexRings(a, b);
            const pan = 123456;
            const panned = [scaleRing(a, 1).map(([x, y]): Position => [x + pan, y - pan])];
            const drawn = insetPolygonRings(panned, index.getPolygonRingInfo([a])!, 2.5)!;

            expect(Math.max(...drawn[0].map(([x]) => x))).toBeCloseTo(pan + 7.5, 6);
            expect(Math.min(...drawn[0].map(([x]) => x))).toBe(pan);
        });

        it('does not change the rings it is given', () => {
            const enclave = rect(10, 10, 20, 20);
            const host = [rect(0, 0, 30, 30), reverseRing(enclave)];
            const index = indexOf([true, host], [true, [enclave]]);
            const screen = host.map((ring) => scaleRing(ring, 3));
            const before = JSON.parse(JSON.stringify(screen));

            insetPolygonRings(screen, index.getPolygonRingInfo(host)!, 2);
            expect(screen).toEqual(before);
        });
    });

    describe('multi-part regions', () => {
        it('collapses one polygon without touching the other polygons of its region', () => {
            const { a, b } = sideBySide();
            const sliver = rect(0, 20, 3, 23);
            const sliverNeighbour = rect(3, 20, 13, 23);
            const index = indexRegions(region(true, [a], [sliver]), region(true, [b], [sliverNeighbour]));

            expect(inset(index, [sliver], 3)).toBeUndefined();
            expect(inset(index, [a], 3)).toBeDefined();
            expect(inset(index, [sliverNeighbour], 3)).toBeDefined();
            expectRing(exterior(index, a, 3), [
                [0, 0],
                [7, 0],
                [7, 10],
                [0, 10],
            ]);
            expect(inset(index, [sliver], 3)).toBeUndefined();
        });

        it('keeps an island of a region that has a neighbour as the same object', () => {
            const { a, b } = sideBySide();
            const island = [rect(100, 100, 100.1, 100.1)];
            const index = indexRegions(region(true, [a], island), region(true, [b]));

            expect(inset(index, [a], 2)).toBeDefined();
            expect(insetPolygonRings(island, index.getPolygonRingInfo(island) ?? [], 4)).toBe(island);
        });
    });

    describe('slides', () => {
        it('slides a border end along the coast edge it meets, and steps square when the edge is shorter', () => {
            const neighbour = rect(10, 0, 20, 10);
            // The coast leaves the end of the border up and to the left at 45 degrees: the end slides along it by d.
            const long: Ring = [
                [0, 0],
                [10, 0],
                [10, 10],
                [0, 20],
                [0, 0],
            ];
            const slid = exterior(indexRings(long, neighbour), long, 2)!;
            expect(slid.some(([x, y]) => Math.abs(x - 8) < 1e-9 && Math.abs(y - 12) < 1e-9)).toBe(true);

            // The same corner with a 0.7-long coast edge: the 2.8-long slide is past the edge, so the corner steps.
            const short: Ring = [
                [0, 0],
                [10, 0],
                [10, 10],
                [9.5, 10.5],
                [0, 10.5],
                [0, 0],
            ];
            const stepped = exterior(indexRings(short, neighbour), short, 2)!;
            expect(stepped).toContainEqual([8, 10]);
            expect(stepped).toContainEqual([10, 10]);
        });
    });

    describe('slides along a coast', () => {
        const d = 2;
        const neighbour = rect(10, 0, 20, 10);
        const unitCoast = (tx: number): Position => [tx, Math.sqrt(1 - tx * tx)];
        const has = (ring: Position[], [px, py]: Position) =>
            ring.some(([x, y]) => Math.abs(x - px) < 1e-9 && Math.abs(y - py) < 1e-9);

        /** What `ring` draws next to `neighbour`, mirrored when `mirrored` so the coast comes before the border. */
        function drawnPoints(ring: Ring, mirrored: boolean): (point: Position) => boolean {
            const [r, other] = mirrored ? [mirrorRing(ring), mirrorRing(neighbour)] : [ring, neighbour];
            const drawn = exterior(indexRings(r, other), r, d)!;
            expect(drawn).toBeDefined();
            return ([x, y]) => has(drawn, mirrored ? [-x, y] : [x, y]);
        }

        // The border runs up x = 10 and the coast leaves its end. In the walk with the fill on the left, the border
        // comes first in the plain ring and second in the mirrored one, which covers both of `joinEdges`' slides.
        const sides = [
            { side: 'coast edge second', mirrored: false },
            { side: 'coast edge first', mirrored: true },
        ];

        describe('reflex corner: back past the vertex', () => {
            // The coast leaves to the right, a reflex corner for the fill: the moved border meets the coast behind
            // the original vertex, so the slide is negative.
            function reflexRing(tx: number, length: number): Ring {
                const [ux, uy] = unitCoast(tx);
                return [
                    [0, 0],
                    [10, 0],
                    [10, 10],
                    [10 + ux * length, 10 + uy * length],
                    [0, 10 + uy * length],
                    [0, 0],
                ];
            }

            const cases = [
                { name: 'a coast edge shorter than the slide', tx: Math.SQRT1_2, length: 0.7, slides: true },
                { name: 'a coast edge longer than the slide', tx: 0.6, length: 20, slides: true },
                { name: 'a slide past twice the distance', tx: 0.4, length: 20, slides: false },
            ].flatMap((c) => sides.map((s) => ({ ...c, ...s })));

            it.each(cases)(
                'slides back past the corner only within twice the distance, with $name ($side)',
                ({ tx, length, slides, mirrored }) => {
                    const [ux, uy] = unitCoast(tx);
                    const drawn = drawnPoints(reflexRing(tx, length), mirrored);

                    expect(drawn([10 - d, 10 - (d * uy) / ux])).toBe(slides);
                    expect(drawn([10 - d, 10])).toBe(!slides);
                }
            );
        });

        describe('convex corner: forward along the coast (D-10)', () => {
            // The coast leaves up and to the left, a convex corner: the moved border meets the coast ahead of the
            // original vertex, at `d / tx` along it. Beyond `2d`, or beyond the coast edge, the corner steps square.
            function convexRing(tx: number, length: number): Ring {
                const [ux, uy] = unitCoast(tx);
                const y = 10 + uy * length;
                return [
                    [0, 0],
                    [10, 0],
                    [10, 10],
                    [10 - ux * length, y],
                    [0, y],
                    [0, 0],
                ];
            }

            const cases = [
                { name: 'a slide of 2.5 along a long coast edge', tx: 0.8, length: 8, slides: true },
                { name: 'a slide just inside twice the distance', tx: 0.52, length: 10, slides: true },
                {
                    name: 'a slide of 5, past twice the distance, along a longer coast edge',
                    tx: 0.4,
                    length: 20,
                    slides: false,
                },
                { name: 'a coast edge shorter than the slide', tx: 0.8, length: 2, slides: false },
            ].flatMap((c) => sides.map((s) => ({ ...c, ...s })));

            it.each(cases)('slides along the coast only within twice the distance, with $name ($side)', (c) => {
                const [ux, uy] = unitCoast(c.tx);
                const drawn = drawnPoints(convexRing(c.tx, c.length), c.mirrored);

                expect(drawn([10 - d, 10 + (d * uy) / ux])).toBe(c.slides);
                expect(drawn([10 - d, 10])).toBe(!c.slides);
                expect(drawn([10, 10])).toBe(!c.slides);
            });
        });
    });

    describe('near-parallel joins', () => {
        it('offsets a vertex whose two moved edges are parallel within 1e-6 rad along the shared normal', () => {
            const a: Ring = [
                [0, 0],
                [10, 0],
                [10, 5],
                [10 + 5e-8, 10],
                [0, 10],
                [0, 0],
            ];
            const b: Ring = [
                [10, 0],
                [20, 0],
                [20, 10],
                [10 + 5e-8, 10],
                [10, 5],
                [10, 0],
            ];
            const index = indexRings(a, b);
            const drawn = exterior(index, a, 2)!;

            expect(drawn.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))).toBe(true);
            expect(drawn.some(([x, y]) => Math.abs(x - 8) < 1e-6 && Math.abs(y - 5) < 1e-6)).toBe(true);
            expect(Math.max(...drawn.map(([x]) => x))).toBeLessThan(8 + 1e-6);
        });
    });

    describe('the parallel threshold (D-12)', () => {
        /** A moved ring with a vertex at (10, 0) where the walk turns left by `asin(sine)`; returns its drawn point. */
        function cornerAt(sine: number): Position {
            const cos = Math.sqrt(1 - sine * sine);
            const ring: Position[] = [
                [0, 0],
                [10, 0],
                [10 + 10 * cos, 10 * sine],
                [10 + 10 * cos, 40],
                [0, 40],
            ];
            const drawn = insetGapRing(ring, new Uint8Array(ring.length).fill(1), 2, true)!;
            const distance = ([x, y]: Position) => Math.hypot(x - 10, y - 2);
            return drawn.reduce((best, p) => (distance(p) < distance(best) ? p : best), drawn[0]);
        }

        it('offsets along the shared normal when the two edges are parallel within 1e-6', () => {
            const [x, y] = cornerAt(5e-7);

            expect(x).toBeCloseTo(10, 9);
            expect(y).toBeCloseTo(2, 9);
        });

        it('mitres when they are not', () => {
            const [x, y] = cornerAt(5e-6);

            expect(Math.hypot(x - 10, y - 2)).toBeGreaterThan(1e-6);
            expect(Math.hypot(x - 10, y - 2)).toBeLessThan(1e-4);
        });
    });
});

interface SweepResult {
    problems: string[];
    moved: number;
    collapsed: number;
    untouched: number;
}

/** Insets every polygon of a scene and checks what must hold for any topology. */
function sweep(topology: GapTopology, zoom: number, d: number): SweepResult {
    const { index, fixed, screen } = createScene(topology, zoom);
    const result: SweepResult = { problems: [], moved: 0, collapsed: 0, untouched: 0 };
    const report = (p: number, message: string) => {
        if (result.problems.length < 20) result.problems.push(`polygon ${p}: ${message}`);
    };

    for (let p = 0; p < fixed.length; p += 1) {
        const polygon = screen[p];
        const infos = index.getPolygonRingInfo(fixed[p]);
        const drawn = insetPolygonRings(polygon, infos ?? [], d);

        if (infos == null) {
            result.untouched += 1;
            if (drawn !== polygon) report(p, 'a polygon with no moved edge was not returned as the same object');
            continue;
        }
        result.moved += 1;
        if (drawn == null) {
            result.collapsed += 1;
            continue;
        }

        const drawnKeys = new Set<string>();
        for (const ring of drawn) {
            for (const point of ring) {
                if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) report(p, 'not finite');
                drawnKeys.add(keyOf(point));
            }
        }
        if (drawn.length !== polygon.length) report(p, 'a hole was dropped');
        if (Math.abs(signedArea(drawn[0])) > Math.abs(signedArea(polygon[0])) + 1e-6) report(p, 'the area grew');
        if (signedArea(drawn[0]) * signedArea(polygon[0]) <= 0) report(p, 'the exterior ring flipped');
        // DR2-7: the polygon's signed area, exterior plus holes (holes wind the other way), never grows.
        const total = (rings: readonly Position[][]) => rings.reduce((sum, ring) => sum + signedArea(ring), 0);
        if (Math.abs(total(drawn)) > Math.abs(total(polygon)) + 1e-6) report(p, 'the polygon area grew');
        for (let r = 0; r < polygon.length; r += 1) {
            if (infos[r] == null && !drawn.includes(polygon[r])) report(p, `unmoved ring ${r} was not kept as it was`);
        }

        for (let r = 0; r < polygon.length; r += 1) {
            const info = infos[r];
            if (info == null) continue;
            const simplified = simplifyGapRing(polygon[r], info)!;
            const { points, moved } = simplified;
            const m = points.length;
            const fillLeft = info.orientation > 0 !== info.hole;

            for (let k = 0; k < m; k += 1) {
                if (moved[k] === 0 && moved[(k + m - 1) % m] === 0 && !drawnKeys.has(keyOf(points[k]))) {
                    report(p, `ring ${r} vertex ${k} between unmoved edges was moved or lost`);
                }
            }

            const trace: GapInsetTrace = { edges: [], joins: 0 };
            if (insetGapRing(points, moved, d, fillLeft, trace) == null) continue;
            for (const e of trace.edges) {
                const [x0, y0] = points[e.edge];
                const [x1, y1] = points[(e.edge + 1) % m];
                const length = Math.hypot(x1 - x0, y1 - y0);
                const tx = (x1 - x0) / length;
                const ty = (y1 - y0) / length;
                if ((e.x1 - e.x0) * tx + (e.y1 - e.y0) * ty < -1e-6)
                    report(p, `ring ${r} edge ${e.edge} drawn backwards`);
                if (moved[e.edge] === 0) continue;

                const side = fillLeft ? 1 : -1;
                for (const [x, y] of [
                    [e.x0, e.y0],
                    [e.x1, e.y1],
                ]) {
                    const offset = side * ((x - x0) * -ty + (y - y0) * tx);
                    if (Math.abs(offset - d) > 0.01)
                        report(p, `ring ${r} edge ${e.edge} drawn ${round(offset)} from its edge`);
                }
            }
        }
    }
    return result;
}

/** What a topology draws, per polygon: `null` for a collapsed one, else the signed area of each drawn ring. */
function outlines(topology: GapTopology, zoom: number, d: number): (number[] | null)[] {
    const { index, fixed, screen } = createScene(topology, zoom);
    return screen.map((polygon, p) => {
        const drawn = insetPolygonRings(polygon, index.getPolygonRingInfo(fixed[p]) ?? [], d);
        return drawn == null ? null : drawn.map((ring) => signedArea(ring));
    });
}

/** Differences between what two draws of one topology give per polygon, as readable lines. */
function differences(expected: (number[] | null)[], actual: (number[] | null)[], label: string): string[] {
    const differing: string[] = [];
    for (const [p, areas] of expected.entries()) {
        const other = actual[p];
        const same =
            areas == null || other == null
                ? areas === other
                : areas.length === other.length &&
                  areas.every((area, r) => Math.abs(area - other[r]) <= 1e-6 * Math.max(1, Math.abs(area)));
        if (!same) differing.push(`polygon ${p} ${label}: ${JSON.stringify(areas)} vs ${JSON.stringify(other)}`);
    }
    return differing;
}

const SWEEP_CASES = SWEEP_TOPOLOGIES.flatMap(([name, topology]) =>
    [1, 16].flatMap((zoom) => [2.5, 4].map((d) => ({ name, topology, zoom, d })))
);

describe('gap sweep', () => {
    it.each(SWEEP_CASES)('$name at zoom $zoom with d = $d draws a consistent outline', ({ topology, zoom, d }) => {
        const first = sweep(topology, zoom, d);

        expect(first.problems).toEqual([]);
        expect(first.moved).toBeGreaterThan(0);
        expect(first.moved - first.collapsed).toBeGreaterThan(0);
        expect(sweep(topology, zoom, d)).toEqual(first);
    });

    it.each(SWEEP_CASES)(
        '$name at zoom $zoom with d = $d draws the same whichever vertex every ring starts at and whichever way it is wound',
        ({ topology, zoom, d }) => {
            const expected = outlines(topology, zoom, d);
            expect(expected.some((areas) => areas != null)).toBe(true);

            const differing = [1, 3].flatMap((shift) =>
                differences(expected, outlines(rotateTopology(topology, shift), zoom, d), `shift ${shift}`)
            );
            // Reversing a ring flips the sign of its signed area.
            const reversed = outlines(reverseTopology(topology), zoom, d).map((areas) => areas?.map((a) => -a) ?? null);
            differing.push(...differences(expected, reversed, 'reversed'));
            expect(differing.slice(0, 5)).toEqual([]);
        }
    );
});

/** How far `point` lies outside `ring`: 0 inside it, else the distance to its nearest edge. */
function distanceOutside(ring: readonly Position[], [px, py]: Position, limit: number): number {
    let nearest = Infinity;
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
        const [x0, y0] = ring[j];
        const [x1, y1] = ring[i];
        if (y0 > py !== y1 > py && px < ((x1 - x0) * (py - y0)) / (y1 - y0) + x0) inside = !inside;
        // Edges whose box is further than `limit` can't be the nearest one that matters.
        if (
            px < Math.min(x0, x1) - limit ||
            px > Math.max(x0, x1) + limit ||
            py < Math.min(y0, y1) - limit ||
            py > Math.max(y0, y1) + limit
        ) {
            continue;
        }
        nearest = Math.min(nearest, Math.sqrt(segmentDistanceToPointSquared(x0, y0, x1, y1, px, py)));
    }
    return inside ? 0 : nearest;
}

describe('gap sweep: no spike past the original outline (D-22, DR2-7)', () => {
    const cases = SWEEP_TOPOLOGIES.flatMap(([name, topology]) =>
        [0.75, 1, 1.5, 2, 2.5, 16].flatMap((zoom) => [2.5, 4].map((d) => ({ name, topology, zoom, d })))
    );

    it.each(cases)(
        '$name at zoom $zoom with d = $d draws no exterior vertex more than 2d outside its original ring',
        ({ topology, zoom, d }) => {
            const { index, fixed, screen } = createScene(topology, zoom);
            const spikes: string[] = [];
            let checked = 0;

            for (let p = 0; p < fixed.length; p += 1) {
                const drawn = insetPolygonRings(screen[p], index.getPolygonRingInfo(fixed[p]) ?? [], d);
                if (drawn == null || drawn[0] === screen[p][0]) continue;
                checked += 1;
                for (const vertex of drawn[0]) {
                    // Nothing within 2d of an edge can exceed 2d, so edges further than that are skipped.
                    const outside = distanceOutside(screen[p][0], vertex, 2 * d + 1);
                    if (outside > 2 * d) spikes.push(`polygon ${p}: ${round(outside)} px outside at ${vertex}`);
                }
            }

            // A case that draws nothing, such as one projected out of range, would pass without checking anything.
            expect(checked).toBeGreaterThan(0);
            expect(spikes.slice(0, 5)).toEqual([]);
        }
    );
});

describe('gap sweep: no loop at the time-zone slivers (TC1, V2)', () => {
    const d = 2.5;

    /** Every US exterior ring as the four time-zone series draw it at 800 by 600: 760 wide, `gap: 4`, a 1px stroke. */
    function drawTimeZones() {
        const topology = usTopology as GapTopology;
        const { lon0, lat0, lon1, lat1 } = bounds(topology);
        const shape = MercatorScale.bounds([
            [lon0, lat0],
            [lon1, lat1],
        ]);
        const { index, fixed, screen, features } = createScene(topology, 1, {
            width: 760,
            height: (760 * shape.height) / shape.width,
        });
        const rings = screen.map((polygon, p) => {
            return insetPolygonRings(polygon, index.getPolygonRingInfo(fixed[p]) ?? [], d)?.[0];
        });
        return { rings, features };
    }

    /** Whether edge `i` of `a` meets edge `j` of `b`. */
    const edgesMeet = (a: readonly Position[], i: number, b: readonly Position[], j: number) =>
        segmentIntersection(...a[i], ...a[i + 1], ...b[j], ...b[j + 1]) === 1;

    it.each(['Georgia', 'Nevada'])('draws %s with an exterior that does not cross itself', (name) => {
        const { rings, features } = drawTimeZones();
        const ring = rings[features.find((f) => f.name === name)!.first]!;
        const edges = ring.length - 1;
        const meeting: string[] = [];

        for (let i = 0; i < edges; i += 1) {
            // Neighbouring edges share a vertex, the last and the first included.
            for (let j = i + 2; j < edges - (i === 0 ? 1 : 0); j += 1) {
                if (edgesMeet(ring, i, ring, j)) meeting.push(`edges ${i} and ${j} at ${ring[i]}`);
            }
        }

        expect(meeting).toEqual([]);
    });

    it.each(['Georgia', 'Nevada'])('draws %s overlapping no other state and keeping the gap to each', (name) => {
        const { rings, features } = drawTimeZones();
        const own = features.find((f) => f.name === name)!.first;
        const ring = rings[own]!;
        const close: string[] = [];

        for (const [p, other] of rings.entries()) {
            if (p === own || other == null) continue;
            const crosses = ring.slice(1).some((_, i) => other.slice(1).some((__, j) => edgesMeet(ring, i, other, j)));
            // With no edges meeting, the closest approach is at a vertex, and a vertex inside the other ring is at 0.
            const clearance = Math.min(
                ...ring.map((vertex) => distanceOutside(other, vertex, 2 * d)),
                ...other.map((vertex) => distanceOutside(ring, vertex, 2 * d))
            );
            // Two neighbours' moved edges are 2d apart, the gap plus half of each stroke, give or take 0.5 px (D-8).
            if (crosses || clearance < 2 * d - 0.5) close.push(`polygon ${p}: ${round(clearance)} px`);
        }

        expect(rings.length).toBeGreaterThan(1);
        expect(close).toEqual([]);
    });
});

describe('gap sweep: both sides of a border', () => {
    const edgeKey = ([x0, y0]: Position, [x1, y1]: Position): string =>
        x0 < x1 || (x0 === x1 && y0 < y1) ? `${x0},${y0}|${x1},${y1}` : `${x1},${y1}|${x0},${y0}`;

    const topologies = SWEEP_TOPOLOGIES;
    const cases = topologies.flatMap(([name, topology]) => [1, 4, 16].map((zoom) => ({ name, topology, zoom })));

    it.each(cases)('$name at zoom $zoom: both rings of a border keep the same edges (D-13)', ({ topology, zoom }) => {
        const { index, fixed, screen } = createScene(topology, zoom);
        const owners = new Map<string, number>();

        for (let p = 0; p < fixed.length; p += 1) {
            for (let r = 0; r < fixed[p].length; r += 1) {
                const info = index.getRingInfo(fixed[p][r]);
                if (info == null) continue;
                const simplified = simplifyGapRing(screen[p][r], info)!;
                const { points, moved } = simplified;
                const keys = new Set<string>();
                for (let k = 0; k < points.length; k += 1) {
                    if (moved[k] === 1) keys.add(edgeKey(points[k], points[(k + 1) % points.length]));
                }
                for (const key of keys) owners.set(key, (owners.get(key) ?? 0) + 1);
            }
        }

        expect(owners.size).toBeGreaterThan(0);
        const unmatched = [...owners].filter(([, count]) => count !== 2).map(([key]) => key);
        expect(unmatched.slice(0, 5)).toEqual([]);
    });

    it.each(topologies)(
        '%s drawn twice from separate copies draws each copy exactly as one copy (V17)',
        (_name, topology) => {
            const single = createScene(topology, 1);
            const doubled = createScene({ features: [...topology.features, ...topology.features] }, 1);
            const half = doubled.fixed.length / 2;
            expect(half).toBe(single.fixed.length);

            const drawn = (scene: typeof single, p: number) =>
                insetPolygonRings(scene.screen[p], scene.index.getPolygonRingInfo(scene.fixed[p]) ?? [], 2.5);
            expect(doubled.index.stats.sharedEdges).toBe(single.index.stats.sharedEdges);
            expect(doubled.index.stats.rings).toBe(single.index.stats.rings);
            for (let p = 0; p < half; p += 1) {
                const expected = drawn(single, p);
                expect(drawn(doubled, p)).toEqual(expected);
                expect(drawn(doubled, p + half)).toEqual(expected);
            }
        }
    );
});

describe('gap on real topologies', () => {
    it('separates Lesotho from South Africa on every side and keeps the host hole open', () => {
        const topology = southernAfricaItalyTopology as GapTopology;
        const { index, fixed, screen, features } = createScene(topology, 1);
        const byName = (name: string) => features.find((f) => f.name === name)!;

        const lesotho = byName('Lesotho');
        const southAfrica = byName('South Africa');
        const lesothoPolygon = lesotho.first;
        const drawnLesotho = insetPolygonRings(
            screen[lesothoPolygon],
            index.getPolygonRingInfo(fixed[lesothoPolygon])!,
            4
        )!;
        expect(drawnLesotho).toBeDefined();
        expect(Math.abs(signedArea(drawnLesotho[0]))).toBeLessThan(Math.abs(signedArea(screen[lesothoPolygon][0])));

        const hostPolygon = Array.from({ length: southAfrica.count }, (_, i) => southAfrica.first + i).find(
            (p) => screen[p].length > 1
        )!;
        const drawnHost = insetPolygonRings(screen[hostPolygon], index.getPolygonRingInfo(fixed[hostPolygon])!, 4)!;
        expect(drawnHost).toHaveLength(screen[hostPolygon].length);
        expect(Math.abs(signedArea(drawnHost[1]))).toBeGreaterThan(Math.abs(signedArea(screen[hostPolygon][1])));
    });

    it.each([
        [4, 2.5],
        [4, 4],
        [16, 4],
    ])('keeps Lesotho 2d from its host on every side at zoom %d with d = %d (V7)', (zoom, d) => {
        const { index, fixed, screen, features } = createScene(southernAfricaItalyTopology as GapTopology, zoom);
        const lesotho = features.find((f) => f.name === 'Lesotho')!.first;
        const southAfrica = features.find((f) => f.name === 'South Africa')!;
        const host = Array.from({ length: southAfrica.count }, (_, i) => southAfrica.first + i).find(
            (p) => screen[p].length > 1
        )!;

        const drawnLesotho = insetPolygonRings(screen[lesotho], index.getPolygonRingInfo(fixed[lesotho])!, d)!;
        const drawnHost = insetPolygonRings(screen[host], index.getPolygonRingInfo(fixed[host])!, d)!;
        const hole = drawnHost[1];

        const separation = Math.min(
            ...drawnLesotho[0].map((point) => lineStringDistance(hole, point[0], point[1])),
            ...hole.map((point) => lineStringDistance(drawnLesotho[0], point[0], point[1]))
        );
        expect(separation).toBeGreaterThanOrEqual(2 * d - 1e-6);
    });

    it('does not draw microstates narrower than their share of the gap, and still draws their host', () => {
        const topology = southernAfricaItalyTopology as GapTopology;
        const { index, fixed, screen, features } = createScene(topology, 1);

        for (const name of ['Vatican City', 'San Marino']) {
            const { first } = features.find((f) => f.name === name)!;
            expect(index.getPolygonRingInfo(fixed[first])).toBeDefined();
            expect(insetPolygonRings(screen[first], index.getPolygonRingInfo(fixed[first])!, 4)).toBeUndefined();
        }

        const italy = features.find((f) => f.name === 'Italy')!;
        const mainland = Array.from({ length: italy.count }, (_, i) => italy.first + i).find(
            (p) => screen[p].length > 1
        )!;
        const holes = screen[mainland].slice(1);
        const drawn = insetPolygonRings(screen[mainland], index.getPolygonRingInfo(fixed[mainland])!, 4)!;

        // Each hole is drawn grown, wound like the original, even where its enclave is not drawn.
        expect(drawn).toHaveLength(screen[mainland].length);
        for (const [i, hole] of holes.entries()) {
            expect(signedArea(drawn[i + 1]) * signedArea(hole)).toBeGreaterThan(0);
            expect(Math.abs(signedArea(drawn[i + 1]))).toBeGreaterThan(Math.abs(signedArea(hole)));
        }
    });

    it('insets the borders of Indonesia, Timor-Leste and Papua New Guinea and not their other coasts', () => {
        const { index, fixed, screen, features } = createScene(indonesiaTimorTopology as GapTopology, 1);

        for (const name of ['Indonesia', 'Timor-Leste', 'Papua New Guinea']) {
            const { first, count } = features.find((f) => f.name === name)!;
            const polygons = Array.from({ length: count }, (_, i) => first + i);
            const insets = polygons
                .filter((p) => index.getPolygonRingInfo(fixed[p]) != null)
                .map((p) => ({ p, drawn: insetPolygonRings(screen[p], index.getPolygonRingInfo(fixed[p])!, 3) }));
            const survivors = insets.filter(({ drawn }) => drawn != null);

            expect(survivors.length).toBeGreaterThan(0);
            expect(
                survivors.every(({ p, drawn }) => Math.abs(signedArea(drawn![0])) < Math.abs(signedArea(screen[p][0])))
            ).toBe(true);
            const others = polygons.filter((p) => index.getPolygonRingInfo(fixed[p]) == null);
            expect(others.every((p) => insetPolygonRings(screen[p], [], 3) === screen[p])).toBe(true);
        }
    });

    it('does not draw a Timor-Leste enclave narrower than its share of the gap', () => {
        const { index, fixed, screen, features } = createScene(indonesiaTimorTopology as GapTopology, 1);
        const { first, count } = features.find((f) => f.name === 'Timor-Leste')!;
        const drawn = Array.from({ length: count }, (_, i) => first + i).map((p) =>
            insetPolygonRings(screen[p], index.getPolygonRingInfo(fixed[p]) ?? [], 3)
        );

        expect(drawn.filter((polygon) => polygon != null)).toHaveLength(1);
    });

    it.each([1, 16])('draws islands that share no edge exactly as they were at zoom %d', (zoom) => {
        const { index, fixed, screen, features } = createScene(worldTopology as GapTopology, zoom);

        for (const name of ['Malta', 'Faroes', 'Mauritius']) {
            const { first, count } = features.find((f) => f.name === name)!;
            for (let p = first; p < first + count; p += 1) {
                expect(index.getPolygonRingInfo(fixed[p])).toBeUndefined();
                expect(insetPolygonRings(screen[p], [], 4)).toBe(screen[p]);
            }
        }
    });
});
