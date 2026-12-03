import { describe, expect, test, vi } from 'vitest';

import {
    type FitRegion,
    type FitRegionMask,
    InsetMaskFitRegion,
    ReusableInsetRegion,
    insetFitRegion,
    orientedRectFitRegion,
    probedFitRegion,
    regionTextCapacity,
    regionWidthAt,
    trapezoidFitRegion,
} from './fitRegion';
import type { TrapezoidBounds } from './trapezoid';

// A stage narrowing towards its apex, anchored at its middle: 40px across at the apex end, 200px at the
// base, so a band's width depends only on how far up the stage it sits.
const stage = (overrides: Partial<TrapezoidBounds> = {}): TrapezoidBounds => ({
    spanLo: 0,
    spanHi: 100,
    extentLo: 40,
    extentHi: 200,
    crossCentre: 0,
    vertical: true,
    ...overrides,
});

const inCircle = (radius: number) => (x: number, y: number) => x * x + y * y <= radius * radius;

/** A region of constant width, split evenly about the anchor: the trivial case every other one relaxes. */
const rect = (width: number, height: number): FitRegion => {
    const half = height / 2;
    const span = [-width / 2, width / 2] as const;
    return { spanAt: () => span, extentAbove: half, extentBelow: half };
};

describe('a constant-width region', () => {
    test('answers the same width for every band, and splits its height about the anchor', () => {
        const region = rect(120, 40);
        expect(regionWidthAt(region, -20, 0)).toBe(120);
        expect(regionWidthAt(region, 0, 20)).toBe(120);
        expect(region.extentAbove).toBe(20);
        expect(region.extentBelow).toBe(20);
    });
});

describe('trapezoidFitRegion', () => {
    test('narrows a band towards the apex and keeps the whole stage in reach', () => {
        const region = trapezoidFitRegion(stage(), 50);
        expect(regionWidthAt(region, 0, 0)).toBe(120);
        expect(regionWidthAt(region, -50, -25)).toBe(40);
        expect(regionWidthAt(region, 25, 50)).toBe(160);
        expect(region.extentAbove).toBe(50);
        expect(region.extentBelow).toBe(50);
    });

    test('measures a band by its narrow end, which is the part the text has to pass through', () => {
        const region = trapezoidFitRegion(stage(), 50);
        expect(regionWidthAt(region, -50, 50)).toBe(regionWidthAt(region, -50, -50));
    });
});

describe('orientedRectFitRegion', () => {
    test('spans the rect along its length when it lies flat, and across its width when it stands up', () => {
        const flat = orientedRectFitRegion(50, 10, 0);
        expect(regionWidthAt(flat, -10, 10)).toBeCloseTo(100);
        expect(flat.extentAbove).toBeCloseTo(10);
        const upright = orientedRectFitRegion(50, 10, Math.PI / 2);
        expect(regionWidthAt(upright, -50, 50)).toBeCloseTo(20);
        expect(upright.extentBelow).toBeCloseTo(50);
    });

    test('measures a rect whose centre sits off the anchor along its length', () => {
        // Flat, 100px long and centred 30px right of the anchor: it reaches 20px left of it and 80px right.
        const offset = orientedRectFitRegion(50, 10, 0, 30);
        expect(offset.spanAt(-10, 10)).toEqual([-20, 80]);
        // Upright, the same offset moves its room below the anchor.
        const upright = orientedRectFitRegion(50, 10, Math.PI / 2, 30);
        expect([upright.extentAbove, upright.extentBelow]).toEqual([20, 80]);
    });

    test('measures a band of a turned rect by its narrow end', () => {
        // A square turned 45 degrees is a diamond 20√2 across at its middle, narrowing by 2px per px off it.
        const diamond = orientedRectFitRegion(10, 10, Math.PI / 4);
        expect(diamond.extentAbove).toBeCloseTo(10 * Math.SQRT2);
        expect(regionWidthAt(diamond, 0, 0)).toBeCloseTo(20 * Math.SQRT2);
        expect(regionWidthAt(diamond, -5, 5)).toBeCloseTo(20 * Math.SQRT2 - 10);
    });

    test('has no room in a band beyond the rect', () => {
        expect(regionWidthAt(orientedRectFitRegion(50, 10, 0), 5, 15)).toBe(0);
    });
});

describe('probedFitRegion', () => {
    test('gives a band the chord of its furthest edge, symmetric about the anchor', () => {
        const region = probedFitRegion({ x: 0, y: 0 }, inCircle(100), 200);
        // The band [0, 60] is bounded by the chord at y = 60, half of which is sqrt(100^2 - 60^2) = 80.
        expect(regionWidthAt(region, 0, 60)).toBeCloseTo(160, 3);
        expect(regionWidthAt(region, -60, 0)).toBeCloseTo(160, 3);
        expect(regionWidthAt(region, 0, 0)).toBeCloseTo(200, 3);
    });

    test('reports the vertical room either side of an off-centre anchor', () => {
        const region = probedFitRegion({ x: 0, y: 40 }, inCircle(100), 200);
        expect(region.extentAbove).toBeCloseTo(140, 3);
        expect(region.extentBelow).toBeCloseTo(60, 3);
    });

    test('bounds a band by the narrower side when the anchor is off-centre horizontally', () => {
        const region = probedFitRegion({ x: 60, y: 0 }, inCircle(100), 200);
        // 40px of room to the right, 160 to the left; only the smaller half is usable symmetrically.
        expect(regionWidthAt(region, 0, 0)).toBeCloseTo(80, 3);
    });

    test('answers a repeated band without probing the shape again', () => {
        const contains = vi.fn(inCircle(100));
        const region = probedFitRegion({ x: 0, y: 0 }, contains, 200);
        regionWidthAt(region, 0, 20);
        const probes = contains.mock.calls.length;
        expect(probes).toBeGreaterThan(0);
        regionWidthAt(region, 0, 20);
        expect(contains).toHaveBeenCalledTimes(probes);
        regionWidthAt(region, 0, 40);
        expect(contains.mock.calls.length).toBeGreaterThan(probes);
    });
});

describe('probedFitRegion over a shape with a hole', () => {
    // A donut wedge is an annulus sector, so it is not convex: a band straddling the centre line comes
    // closest to the hole between its edges, and testing only the edges lets the reach dip into it.
    const annulus = (inner: number, outer: number) => (x: number, y: number) => {
        const r2 = x * x + y * y;
        return r2 >= inner * inner && r2 <= outer * outer;
    };

    test('stops at the near edge of the hole rather than crossing to the band beyond it', () => {
        // A single-slice donut: the wedge spans the whole circle, so the ray leftward out of the ring
        // re-enters it past the hole. The room to the left of the anchor is 60 - 20, not the far rim.
        const region = probedFitRegion({ x: 60, y: 0 }, annulus(20, 100), 200);
        const [left] = region.spanAt(-7, 7);
        expect(left).toBeCloseTo(-40, 1);
    });

    test("does not reach into the hole between a band's edges", () => {
        const region = probedFitRegion({ x: 100, y: 0 }, annulus(50, 200), 200);
        // The band spans y in [-10, 10], so it is closest to the origin at y = 0: the reach inward has to
        // stop at the hole's radius, not at where the band's own edges clear it.
        const [left] = region.spanAt(-10, 10);
        expect(left).toBeCloseTo(-50, 1);
    });

    test('reports the same spans for fewer containment tests when the shape vouches for its columns', () => {
        const probe = (holdsColumn?: () => boolean) => {
            const contains = vi.fn(inCircle(100));
            const region = probedFitRegion({ x: 20, y: 10 }, contains, 200, holdsColumn);
            return { span: region.spanAt(-15, 25), calls: contains.mock.calls.length };
        };
        const sampled = probe();
        const vouched = probe(() => true);
        expect(vouched.span).toEqual(sampled.span);
        expect(vouched.calls).toBeLessThan(sampled.calls);
    });

    test('stops at the hole rather than reporting the room beyond it', () => {
        // Anchored on the left arm, the reach to the right leaves the annulus at the hole and enters it
        // again 100px further on: the room reported is the near arm's, not the far one's.
        const region = probedFitRegion({ x: -100, y: 0 }, annulus(50, 200), 400);
        const [, right] = region.spanAt(0, 0);
        expect(right).toBeCloseTo(50, 1);
    });
});

describe('regionTextCapacity', () => {
    test('stacks whole lines of the widest bands, and reports nothing for a region too short for one', () => {
        const region = rect(120, 40);
        expect(regionTextCapacity(region, 20)).toBe(240);
        expect(regionTextCapacity(region, 40)).toBe(120);
        expect(regionTextCapacity(region, 41)).toBe(0);
    });

    test('bounds a tapering region by its widest bands, not the one the anchor sits in', () => {
        const region = trapezoidFitRegion(stage(), 50);
        // Two 25px lines of the 100px stage, taken from the base end where it is 160px and 200px across.
        expect(regionTextCapacity(region, 25)).toBeGreaterThanOrEqual(2 * regionWidthAt(region, 25, 50));
        expect(regionTextCapacity(region, 25)).toBeGreaterThan(regionTextCapacity(region, 50));
    });
});

describe('insetFitRegion', () => {
    test('holds the text clear of the edge on both axes', () => {
        const region = insetFitRegion(rect(120, 40), 10, 5);
        expect(regionWidthAt(region, 0, 10)).toBe(100);
        expect(region.extentAbove).toBe(15);
        expect(region.extentBelow).toBe(15);
    });

    test('charges the vertical inset to the band, not just to the block', () => {
        const region = insetFitRegion(trapezoidFitRegion(stage(), 50), 0, 10);
        // The band [0, 10] is measured as [-10, 20], so it pays the narrower width 10px further up.
        expect(regionWidthAt(region, 0, 10)).toBe(regionWidthAt(trapezoidFitRegion(stage(), 50), -10, 20));
    });

    test('a reusable inset answers like insetFitRegion and forgets its bands once released', () => {
        const base = rect(120, 40);
        const spanAt = vi.spyOn(base, 'spanAt');
        const reusable = new ReusableInsetRegion().reset(base, 10, 5);
        expect(reusable.spanAt(-3, 8)).toEqual(insetFitRegion(base, 10, 5).spanAt(-3, 8));
        expect([reusable.extentAbove, reusable.extentBelow]).toEqual([15, 15]);
        spanAt.mockClear();
        reusable.spanAt(-3, 8);
        expect(spanAt).not.toHaveBeenCalled();
        reusable.release();
        reusable.reset(base, 10, 5).spanAt(-3, 8);
        expect(spanAt).toHaveBeenCalledTimes(1);
    });

    test('bottoms out at nothing rather than going negative', () => {
        const region = insetFitRegion(rect(10, 10), 20, 20);
        expect(regionWidthAt(region, 0, 1)).toBe(0);
        expect(region.extentAbove).toBe(0);
        expect(region.extentBelow).toBe(0);
    });
});

describe('InsetMaskFitRegion', () => {
    // Three rows of a shape pinching in the middle, sampled over a unit shape anchored at its centre.
    const mask: FitRegionMask = {
        rows: [
            [-0.5, 0.5],
            [-0.1, 0.1],
            [-0.5, 0.5],
        ],
        top: -0.5,
        rowHeight: 1 / 3,
    };
    const region = () => new InsetMaskFitRegion().set(mask, 30, 0, 0, 0, 0);

    test('scales the unit mask onto the drawn shape', () => {
        expect(region().extentAbove).toBe(15);
        expect(region().extentBelow).toBe(15);
    });

    test('bounds a band by the narrowest row it covers', () => {
        // The middle row pinches to 0.1 of the shape either side of the anchor: 6px across at scale 30.
        expect(regionWidthAt(region(), -1, 1)).toBe(6);
    });

    test('treats a band as reaching the rows either side, since a row is sampled at its centre line', () => {
        // A band sitting inside the top row still pays the pinch below it: half a row of taper lies
        // between the sample and the row's edge, and nothing in the mask says where it starts.
        expect(regionWidthAt(region(), -12, -8)).toBe(6);
    });

    test('measures a band at its middle when a negative vertical inset is deeper than half the band', () => {
        const spilling = new InsetMaskFitRegion().set(mask, 30, 0, 0, 0, -12);
        expect(regionWidthAt(spilling, -1, 1)).toBe(6);
    });

    test('nets a negative inset over an inset mask before measuring the band', () => {
        const relaxed = insetFitRegion(new InsetMaskFitRegion().set(mask, 30, 0, 0, 0, 4), 0, -6);
        const direct = new InsetMaskFitRegion().set(mask, 30, 0, 0, 0, -2);
        for (const [top, bottom] of [
            [-1, 1],
            [-12, -8],
            [4, 11],
        ]) {
            expect(relaxed.spanAt(top, bottom)).toEqual(direct.spanAt(top, bottom));
        }
    });

    test('offers nothing where the shape has no row', () => {
        const empty = new InsetMaskFitRegion().set(
            { rows: [undefined, [-0.5, 0.5]], top: -0.5, rowHeight: 0.5 },
            30,
            0,
            0,
            0,
            0
        );
        expect(regionWidthAt(empty, -15, -10)).toBe(0);
    });

    test('insets each axis exactly as insetFitRegion does', () => {
        const composed = insetFitRegion(new InsetMaskFitRegion().set(mask, 30, 2, -3, 0, 0), 1.5, 2.5);
        const reused = new InsetMaskFitRegion().set(mask, 30, 2, -3, 1.5, 2.5);
        expect([reused.extentAbove, reused.extentBelow]).toEqual([composed.extentAbove, composed.extentBelow]);
        for (const [top, bottom] of [
            [-12, -8],
            [-1, 1],
            [4, 11],
            [-20, 20],
        ]) {
            expect(reused.spanAt(top, bottom)).toEqual(composed.spanAt(top, bottom));
        }
    });
});

describe('an asymmetric region', () => {
    test('reports each side of the anchor separately', () => {
        const region = probedFitRegion({ x: 60, y: 0 }, inCircle(100), 200);
        const [left, right] = region.spanAt(0, 0);
        expect(left).toBeCloseTo(-160, 3);
        expect(right).toBeCloseTo(40, 3);
    });

    test('offers a line centred off the anchor more room than one centred on it', () => {
        const region = probedFitRegion({ x: 60, y: 0 }, inCircle(100), 200);
        // Centred on the anchor a line can only use twice the 40px on its right; centred 60px to the left,
        // where the circle actually is, it can use the full 200px chord.
        expect(regionWidthAt(region, 0, 0)).toBeCloseTo(80, 3);
        expect(regionWidthAt(region, 0, 0, -60)).toBeCloseTo(200, 3);
    });

    test('keeps an inset inside the span rather than crossing it over', () => {
        const region = insetFitRegion(rect(10, 40), 20, 0);
        const [left, right] = region.spanAt(0, 0);
        expect(left).toBeLessThanOrEqual(right);
        expect(regionWidthAt(region, 0, 0)).toBe(0);
    });
});
