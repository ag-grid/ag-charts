import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { AgMarkerShape, AgMarkerShapeFn, AgMarkerShapeFnParams } from 'ag-charts-types';

import { ExtendedPath2D } from '../scene/extendedPath2D';
import { stubPath2D } from '../test/stubPath2D';
import { clearMarkerPathCache, getSharedMarkerPath } from './markerPathCache';
import { MARKER_SHAPES, traceMarkerShape } from './markerShapes';

beforeAll(stubPath2D);

describe('markerPathCache', () => {
    it('returns the same ExtendedPath2D for the same (shape, size)', () => {
        clearMarkerPathCache();
        const a = getSharedMarkerPath('circle', 12);
        const b = getSharedMarkerPath('circle', 12);
        expect(a).toBe(b);
        expect(a.getPath2D()).toBe(b.getPath2D());
    });

    it('throws for a name with no built-in shape', () => {
        clearMarkerPathCache();
        expect(() => getSharedMarkerPath('no-such-shape' as AgMarkerShape, 12)).toThrow(TypeError);
    });

    it('returns distinct paths for different sizes', () => {
        clearMarkerPathCache();
        const small = getSharedMarkerPath('circle', 8);
        const large = getSharedMarkerPath('circle', 16);
        expect(small).not.toBe(large);
    });

    it('returns distinct paths for different shapes', () => {
        clearMarkerPathCache();
        const circle = getSharedMarkerPath('circle', 12);
        const square = getSharedMarkerPath('square', 12);
        expect(circle).not.toBe(square);
    });

    it('caches custom shape functions by identity and size', () => {
        clearMarkerPathCache();
        const customA: AgMarkerShapeFn = ({ path, size }: AgMarkerShapeFnParams) => {
            const r = size / 2;
            path.arc(0, 0, r, 0, Math.PI * 2);
            path.closePath();
        };
        const customB: AgMarkerShapeFn = ({ path, size }: AgMarkerShapeFnParams) => {
            path.moveTo(0, 0);
            path.lineTo(size, size);
            path.closePath();
        };

        const a1 = getSharedMarkerPath(customA, 10);
        const a2 = getSharedMarkerPath(customA, 10);
        const a3 = getSharedMarkerPath(customA, 20);
        const b1 = getSharedMarkerPath(customB, 10);

        expect(a1).toBe(a2);
        expect(a1).not.toBe(a3);
        expect(a1).not.toBe(b1);
    });

    it('serves a held custom path again after more sizes than the cache holds', () => {
        let traces = 0;
        const shape: AgMarkerShapeFn = ({ path, size }: AgMarkerShapeFnParams) => {
            traces++;
            path.rect(-size / 2, -size / 2, size, size);
        };
        const held = Array.from({ length: 3000 }, (_, size) => getSharedMarkerPath(shape, size + 1));
        expect(held.map((path, size) => getSharedMarkerPath(shape, size + 1) === path)).not.toContain(false);
        expect(traces).toBe(held.length);
    });

    it('authors square geometry at origin (no pixelRatio dependence)', () => {
        clearMarkerPathCache();
        const path = getSharedMarkerPath('square', 10);
        const bb = path.computeBBox();
        // Square of size 10 centred at origin spans (-5, -5) to (5, 5).
        expect(bb.x).toBeCloseTo(-5);
        expect(bb.y).toBeCloseTo(-5);
        expect(bb.width).toBeCloseTo(10);
        expect(bb.height).toBeCloseTo(10);
    });

    describe('stroke curvature', () => {
        afterEach(() => {
            vi.restoreAllMocks();
        });

        const isUnflattened = (path: ExtendedPath2D, lineWidth: number) =>
            path.getStrokePath2D(lineWidth, 1) === path.getPath2D();

        /** The line width at which `path` starts to stroke flattened, found by bisection rather than from the margin. */
        const flattenThreshold = (path: ExtendedPath2D) => {
            let lo = 0;
            let hi = 2 * path.minCurveRadius();
            if (!Number.isFinite(hi)) return hi;
            while (isUnflattened(path, hi)) {
                lo = hi;
                hi *= 2;
            }
            while (hi - lo > hi * 1e-12) {
                const mid = (lo + hi) / 2;
                if (isUnflattened(path, mid)) lo = mid;
                else hi = mid;
            }
            return hi;
        };

        it.each(Object.keys(MARKER_SHAPES) as Array<keyof typeof MARKER_SHAPES>)(
            'strokes %s as a freshly traced path does, either side of its tightest bend',
            (shape) => {
                clearMarkerPathCache();
                for (const size of [1, 1.37, 4, 7.3, 12, 33.3, 100, 517.7]) {
                    const threshold = flattenThreshold(traceMarkerShape(shape, size));
                    const widths = [0.5, 1, 2, 8, threshold * (1 - 1e-9), threshold * (1 + 1e-9)];
                    for (const lineWidth of widths.filter(Number.isFinite)) {
                        expect(isUnflattened(getSharedMarkerPath(shape, size), lineWidth)).toBe(
                            isUnflattened(traceMarkerShape(shape, size), lineWidth)
                        );
                    }
                }
            }
        );

        it('does not sample curvature to stroke a built-in shape thinner than its bends', () => {
            clearMarkerPathCache();
            const path = getSharedMarkerPath('circle', 13.7);
            const sample = vi.spyOn(ExtendedPath2D.prototype, 'minCurveRadius');

            expect(isUnflattened(path, 1)).toBe(true);
            expect(sample).not.toHaveBeenCalled();
        });

        it('samples curvature for a custom shape', () => {
            const shape: AgMarkerShapeFn = ({ path, size }: AgMarkerShapeFnParams) => {
                path.arc(0, 0, size / 2, 0, Math.PI * 2);
            };
            const path = getSharedMarkerPath(shape, 13.7);
            const sample = vi.spyOn(ExtendedPath2D.prototype, 'minCurveRadius');

            expect(isUnflattened(path, 1)).toBe(true);
            expect(sample).toHaveBeenCalled();
        });

        it('samples curvature for a built-in shape smaller than size 1', () => {
            clearMarkerPathCache();
            const path = getSharedMarkerPath('heart', 0.5);
            const sample = vi.spyOn(ExtendedPath2D.prototype, 'minCurveRadius');

            isUnflattened(path, 0.01);
            expect(sample).toHaveBeenCalled();
        });
    });
});
