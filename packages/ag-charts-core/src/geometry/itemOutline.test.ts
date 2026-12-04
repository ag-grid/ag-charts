import { describe, expect, it, vi } from 'vitest';

import { ExtendedPath2D } from '../scene/extendedPath2D';
import { RadialColumnShape } from '../scene/shape/radialColumnShape';
import { Sector } from '../scene/shape/sector';
import { seedRandom } from '../test/random';
import { stubPath2D } from '../test/stubPath2D';
import type { BoxBounds } from './boxBounds';
import {
    ColumnOutline,
    type ItemOutline,
    OutlineFitRegion,
    SectorOutline,
    forEachOutlineBlock,
    forEachOutlinePoint,
    forEachOutlineSpot,
} from './itemOutline';
import { PolygonOutline } from './polygonOutline';

stubPath2D();

type Inside = (x: number, y: number) => boolean;

/** Hit-tests the path a shape draws, as its SVG gives it. */
function drawnPath(svg: string, dx = 0, dy = 0): Inside {
    const path = new ExtendedPath2D();
    path.appendSvg(svg);
    path.closePath();
    return (x, y) => path.isPointInPath(x - dx, y - dy);
}

interface Case {
    readonly name: string;
    readonly outline: ItemOutline;
    readonly drawn: Inside;
}

function sectorCase(
    name: string,
    cx: number,
    cy: number,
    startAngle: number,
    endAngle: number,
    innerRadius: number,
    outerRadius: number,
    radialEdgeInset = 0
): Case {
    const sector = new Sector();
    Object.assign(sector, {
        centerX: cx,
        centerY: cy,
        startAngle,
        endAngle,
        innerRadius,
        outerRadius,
        radialEdgeInset,
    });
    const outline = new SectorOutline().set(cx, cy, {
        startAngle,
        endAngle,
        innerRadius,
        outerRadius,
        radialEdgeInset,
    });
    return { name, outline, drawn: drawnPath(sector.svgPathData()) };
}

function columnCase(
    name: string,
    cx: number,
    cy: number,
    startAngle: number,
    endAngle: number,
    columnWidth: number,
    innerRadius: number,
    outerRadius: number,
    axisInnerRadius: number,
    axisOuterRadius: number
): Case {
    const column = new RadialColumnShape();
    Object.assign(column, {
        startAngle,
        endAngle,
        columnWidth,
        innerRadius,
        outerRadius,
        axisInnerRadius,
        axisOuterRadius,
    });
    const outline = new ColumnOutline().set(
        cx,
        cy,
        startAngle,
        endAngle,
        columnWidth,
        innerRadius,
        outerRadius,
        axisInnerRadius,
        axisOuterRadius
    );
    // The column is drawn about the origin, and translated to the series centre by its group.
    return { name, outline, drawn: drawnPath(column.svgPathData(), cx, cy) };
}

/** Rings wound so the holes run against the outer rings, which fills them alike by either fill rule. */
function polygonCase(name: string, rings: [number, number][][]): Case {
    const svg = rings.map((ring) => 'M' + ring.map((point) => point.join(',')).join('L') + 'Z').join('');
    return { name, outline: new PolygonOutline().set(rings), drawn: drawnPath(svg) };
}

const CASES: readonly Case[] = [
    sectorCase('a pie slice', 200, 150, 0.3, 1.4, 0, 120),
    sectorCase('a donut sector', 200, 150, -2.6, -1.2, 50, 120),
    sectorCase('a donut sector with gaps', 200, 150, 1.1, 2.9, 40, 110, 3),
    sectorCase('a donut sector over half a turn', 200, 150, 0.4, 4.9, 45, 120),
    sectorCase('a pie slice over half a turn with gaps', 200, 150, -1, 3.6, 0, 120, 4),
    sectorCase('a donut sector over half a turn with gaps', 200, 150, 2, 6.9, 60, 120, 5),
    sectorCase('a nightingale wedge', 160, 160, 4.5, 5.2, 20, 90),
    columnCase('a square radial column', 200, 200, 0.2, 0.9, 30, 60, 110, 20, 150),
    columnCase('a column on the inner circle', 200, 200, 1.2, 1.8, 40, 50, 120, 50, 150),
    columnCase('a column reaching the outer circle', 200, 200, 2.5, 3.1, 50, 70, 150, 20, 150),
    columnCase('a column whose corners breach the axis', 200, 200, 4, 4.6, 60, 60, 145, 20, 150),
    columnCase('a column wider than the inner circle', 200, 200, 5, 5.9, 90, 30, 120, 30, 150),
    polygonCase('a concave polygon', [
        [
            [40, 30],
            [220, 50],
            [180, 110],
            [110, 100],
            [130, 210],
            [50, 190],
        ],
    ]),
    polygonCase('a polygon with a hole', [
        [
            [30, 30],
            [250, 40],
            [240, 200],
            [40, 220],
        ],
        [
            [100, 90],
            [110, 160],
            [180, 150],
            [170, 80],
        ],
    ]),
    polygonCase('two islands', [
        [
            [20, 20],
            [120, 30],
            [90, 140],
        ],
        [
            [150, 60],
            [260, 70],
            [240, 180],
            [160, 170],
        ],
    ]),
];

/** Whether the drawn shape holds every point of a grid laid over `box`. */
function drawnHolds(drawn: Inside, box: BoxBounds, steps = 6): boolean {
    for (let i = 0; i <= steps; i++) {
        for (let j = 0; j <= steps; j++) {
            if (!drawn(box.x + (box.width * i) / steps, box.y + (box.height * j) / steps)) return false;
        }
    }
    return true;
}

/** Whether the drawn shape holds any point of a grid laid over `box`. */
function drawnTouches(drawn: Inside, box: BoxBounds, steps = 12): boolean {
    for (let i = 0; i <= steps; i++) {
        for (let j = 0; j <= steps; j++) {
            if (drawn(box.x + (box.width * i) / steps, box.y + (box.height * j) / steps)) return true;
        }
    }
    return false;
}

function grow(box: BoxBounds, by: number): BoxBounds {
    return { x: box.x - by, y: box.y - by, width: box.width + 2 * by, height: box.height + 2 * by };
}

function randomBoxes(outline: ItemOutline, count: number, seed: number): BoxBounds[] {
    const random = seedRandom(seed);
    const { bounds } = outline;
    const boxes: BoxBounds[] = [];
    for (let i = 0; i < count; i++) {
        const width = 2 + random() * 40;
        const height = 2 + random() * 20;
        boxes.push({
            x: bounds.x - 20 + random() * (bounds.width + 40) - width / 2,
            y: bounds.y - 20 + random() * (bounds.height + 40) - height / 2,
            width,
            height,
        });
    }
    return boxes;
}

describe.each(CASES)('the outline of $name', ({ outline, drawn }) => {
    const boxes = randomBoxes(outline, 400, 7);

    it('holds a box only where the drawn shape does', () => {
        let held = 0;
        for (const box of boxes) {
            if (outline.contains(box, 0)) {
                held++;
                expect(drawnHolds(drawn, grow(box, -0.01))).toBe(true);
            } else {
                expect(drawnHolds(drawn, grow(box, 0.25))).toBe(false);
            }
        }
        expect(held).toBeGreaterThan(0);
    });

    it('turned about a point, holds a box only where the drawn shape holds it turned back', () => {
        const angle = 0.7;
        const px = outline.bounds.x + 13;
        const py = outline.bounds.y - 9;
        const turned = outline.turned(px, py, angle);
        const turnedBack: Inside = (x, y) => {
            const dx = x - px;
            const dy = y - py;
            return drawn(
                px + Math.cos(angle) * dx + Math.sin(angle) * dy,
                py - Math.sin(angle) * dx + Math.cos(angle) * dy
            );
        };
        let held = 0;
        for (const box of randomBoxes(turned, 400, 13)) {
            if (turned.contains(box, 0)) {
                held++;
                expect(drawnHolds(turnedBack, grow(box, -0.01))).toBe(true);
            } else {
                expect(drawnHolds(turnedBack, grow(box, 0.25))).toBe(false);
            }
        }
        expect(held).toBeGreaterThan(0);
    });

    it('overlaps a box only where the drawn shape reaches it', () => {
        let overlapping = 0;
        for (const box of boxes) {
            if (outline.overlaps(box)) {
                overlapping++;
                expect(drawnTouches(drawn, grow(box, 0.25), Math.ceil(Math.max(box.width, box.height) * 2))).toBe(true);
            } else {
                expect(drawnTouches(drawn, grow(box, -0.25))).toBe(false);
            }
        }
        expect(overlapping).toBeGreaterThan(0);
        expect(overlapping).toBeLessThan(boxes.length);
    });

    it('holds an inset box clear of the drawn edge by the inset', () => {
        const inset = 6;
        const ring = 16;
        for (const box of boxes) {
            if (!outline.contains(box, inset)) continue;
            for (let k = 0; k < ring; k++) {
                const angle = (2 * Math.PI * k) / ring;
                const offset = { ...box, x: box.x + inset * Math.cos(angle), y: box.y + inset * Math.sin(angle) };
                expect(drawnHolds(drawn, grow(offset, -0.01))).toBe(true);
            }
        }
    });

    it('holds an inset box wherever the box grown square by the inset fits', () => {
        for (const box of boxes) {
            if (outline.contains(grow(box, 6), 0)) expect(outline.contains(box, 6)).toBe(true);
        }
    });

    it('spans a band exactly as far as the drawn shape reaches across it', () => {
        const span: [number, number] = [0, 0];
        const { bounds } = outline;
        for (let top = bounds.y; top < bounds.y + bounds.height - 4; top += 7) {
            const nearX = bounds.x + bounds.width / 2;
            // A band through a corner narrows to a point, too fine for the grid to sample.
            if (!outline.spanAcross(top, top + 4, nearX, 0, span) || span[1] - span[0] < 1) continue;
            const [left, right] = span;
            expect(drawnHolds(drawn, { x: left + 0.01, y: top + 0.01, width: right - left - 0.02, height: 3.98 })).toBe(
                true
            );
            expect(drawnHolds(drawn, { x: left - 0.3, y: top, width: right - left + 0.6, height: 4 })).toBe(false);
        }
    });

    it('has bounds holding the whole drawn shape', () => {
        const { bounds } = outline;
        const random = seedRandom(11);
        for (let i = 0; i < 2000; i++) {
            const x = bounds.x - 30 + random() * (bounds.width + 60);
            const y = bounds.y - 30 + random() * (bounds.height + 60);
            const within =
                x >= bounds.x - 1e-6 &&
                x <= bounds.x + bounds.width + 1e-6 &&
                y >= bounds.y - 1e-6 &&
                y <= bounds.y + bounds.height + 1e-6;
            if (!within) expect(drawn(x, y)).toBe(false);
        }
    });
});

describe('an outline split by its hole', () => {
    const donut = new SectorOutline().set(0, 0, {
        startAngle: 0.2,
        endAngle: Math.PI - 0.2,
        innerRadius: 40,
        outerRadius: 100,
    });

    it('offers the piece of a band nearest the point asked about', () => {
        const span: [number, number] = [0, 0];
        expect(donut.spanAcross(10, 20, -50, 0, span)).toBe(true);
        expect(span[1]).toBeLessThan(0);
        expect(donut.spanAcross(10, 20, 50, 0, span)).toBe(true);
        expect(span[0]).toBeGreaterThan(0);
    });
});

describe('a polygon holding a box flush with its edges', () => {
    const rect = new PolygonOutline().set([
        [
            [20, 40],
            [80, 40],
            [80, 60],
            [20, 60],
        ],
    ]);

    it('offers the whole width across a band its top and bottom edges bound', () => {
        const span: [number, number] = [0, 0];
        expect(rect.spanAcross(40, 60, 50, 0, span)).toBe(true);
        expect(span).toEqual([20, 80]);
    });

    it('contains a box the size of the polygon', () => {
        expect(rect.contains({ x: 20, y: 40, width: 60, height: 20 }, 0)).toBe(true);
    });
});

describe('forEachOutlineSpot', () => {
    const sector = new SectorOutline().set(0, 0, { startAngle: 0.3, endAngle: 1.6, innerRadius: 30, outerRadius: 140 });

    it('visits spots that hold the box, nearest the anchor first', () => {
        const spots: [number, number][] = [];
        forEachOutlineSpot(sector, 40, 14, 60, 60, 2, (x, y) => {
            spots.push([x, y]);
            return false;
        });
        expect(spots.length).toBeGreaterThan(3);
        const distances = spots.map(([x, y]) => Math.hypot(x - 60, y - 60));
        expect(distances).toEqual([...distances].sort((a, b) => a - b));
        for (const [x, y] of spots) {
            expect(sector.contains({ x: x - 20, y: y - 7, width: 40, height: 14 }, 2)).toBe(true);
        }
    });

    it('stops at the first spot the visitor accepts', () => {
        let visits = 0;
        const found = forEachOutlineSpot(sector, 40, 14, 60, 60, 2, () => ++visits === 3);
        expect(found).toBe(true);
        expect(visits).toBe(3);
    });

    it('keeps the anchor when the box already fits there', () => {
        const visit = vi.fn(() => true);
        forEachOutlineSpot(sector, 20, 10, 70, 60, 0, visit);
        expect(visit).toHaveBeenCalledWith(70, 60, Infinity);
    });

    it('finds nothing for a box too big for the outline', () => {
        expect(forEachOutlineSpot(sector, 400, 14, 60, 60, 0, () => true)).toBe(false);
    });
});

describe('forEachOutlineBlock', () => {
    const sector = new SectorOutline().set(0, 0, { startAngle: 0.3, endAngle: 1.6, innerRadius: 30, outerRadius: 140 });

    it('visits one room the outline holds for each block height, with how far it reaches', () => {
        const rooms: [number, number, number][] = [];
        forEachOutlineBlock(sector, 14, 0, 60, 60, 2, (x, y, reach) => {
            rooms.push([x, y, reach]);
            return false;
        });
        const reaches = rooms.map(([, , reach]) => reach).sort((a, b) => a - b);
        expect(reaches.length).toBeGreaterThan(3);
        expect(reaches).toEqual(reaches.map((_, i) => 7 * (i + 1)));
        for (const [x, y, reach] of rooms) {
            expect(sector.contains({ x: x - 0.5, y: y - reach, width: 1, height: 2 * reach }, 2)).toBe(true);
        }
    });

    it.each([0, Number.NaN])('visits nothing for a line height of %s', (lineHeight) => {
        const away = new SectorOutline().set(0, 0, {
            startAngle: 0.3,
            endAngle: 0.31,
            innerRadius: 30,
            outerRadius: 31,
        });
        expect(forEachOutlineBlock(away, lineHeight, 0, 60, 60, 2, () => true)).toBe(false);
    });
});

describe('an outline of a datum with no angle', () => {
    it.each([
        {
            name: 'sector',
            outline: new SectorOutline().set(0, 0, {
                startAngle: Number.NaN,
                endAngle: Number.NaN,
                innerRadius: 30,
                outerRadius: 140,
            }),
        },
        { name: 'column', outline: new ColumnOutline().set(0, 0, Number.NaN, Number.NaN, 40, 50, 150, 20, 200) },
    ])('holds nothing and gives every search nothing to visit, for a $name', ({ outline }) => {
        expect(outline.contains({ x: 0, y: 0, width: 1, height: 1 }, 0)).toBe(false);
        expect(forEachOutlineSpot(outline, 1, 1, 0, 0, 0, () => true)).toBe(false);
        expect(forEachOutlinePoint(outline, 14, 0, 0, 0, () => true)).toBe(false);
        expect(forEachOutlineBlock(outline, 14, 0, 0, 0, 0, () => true)).toBe(false);
    });
});

describe('OutlineFitRegion', () => {
    const column = new ColumnOutline().set(0, 0, -Math.PI / 2 - 0.1, -Math.PI / 2 + 0.1, 40, 50, 150, 20, 200);

    it('reports the room about its anchor held clear of the edge by the padding', () => {
        // Pointing straight up, the column is 40px across and runs from 50px to 150px above the centre.
        const region = new OutlineFitRegion().set(column, 0, -100, 3, 2, 1);
        expect(region.extentAbove).toBeCloseTo(50 - 2 - 1);
        expect(region.extentBelow).toBeCloseTo(50 - 2 - 1);
        const [left, right] = region.spanAt(-5, 5);
        expect(left).toBeCloseTo(-20 + 3 + 1);
        expect(right).toBeCloseTo(20 - 3 - 1);
    });

    it('offers no more room above and below than its reach', () => {
        const region = new OutlineFitRegion().set(column, 0, -100, 3, 2, 1, true, 10);
        expect(region.extentAbove).toBeCloseTo(10);
        expect(region.extentBelow).toBeCloseTo(10);
    });

    it('offers no width across a band outside the outline', () => {
        const region = new OutlineFitRegion().set(column, 0, -100, 0, 0, 0);
        const [left, right] = region.spanAt(60, 70);
        expect(right - left).toBe(0);
    });
});
