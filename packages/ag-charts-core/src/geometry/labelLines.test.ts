import { describe, expect, it, vi } from 'vitest';

import { fixedWidthCanvasUtil } from '../test/fixedWidthCanvas';
import {
    type LabelLineAlign,
    labelLineRects,
    lineRectBoundsInto,
    lineRectOverlapsBox,
    lineRectsOverlap,
    writeLabelLineExtents,
} from './labelLines';
import { type OrientedRect, writeOrientedRect } from './orientedRect';

vi.mock('../rendering/canvasUtil', (importOriginal) => fixedWidthCanvasUtil(importOriginal));

const font = { fontSize: 12, fontFamily: 'sans-serif' };

function extents(text: Parameters<typeof writeLabelLineExtents>[1], align: LabelLineAlign = 'center') {
    const out: number[] = [];
    const count = writeLabelLineExtents(out, text, font, align);
    return { count, out };
}

describe('writeLabelLineExtents', () => {
    it('leaves a single line to its box', () => {
        expect(extents('one line')).toEqual({ count: 0, out: [] });
    });

    it.each([
        ['left', [0, -10, 30, 10, -20, 10, 10, 10]],
        ['center', [0, -10, 30, 10, 0, 10, 10, 10]],
        ['right', [0, -10, 30, 10, 20, 10, 10, 10]],
    ] as const)('stacks the lines top to bottom, aligned %s', (align, expected) => {
        expect(extents('abcdef\nab', align)).toEqual({ count: 2, out: expected });
    });

    it('measures each line of rich text', () => {
        const { count, out } = extents([{ text: 'abcd\nab' }]);
        expect(count).toBe(2);
        expect(out.filter((_, i) => i % 4 === 2)).toEqual([20, 10]);
    });

    it('writes a line per row of a blank line too', () => {
        expect(extents('ab\n\nab').count).toBe(3);
    });
});

describe('labelLineRects', () => {
    it('places each line around the label centre', () => {
        const { out } = extents('abcdef\nab', 'left');
        expect(labelLineRects(out, 100, 50)).toEqual([
            { cx: 100, cy: 40, halfWidth: 30, halfHeight: 10, cos: 1, sin: 0 },
            { cx: 80, cy: 60, halfWidth: 10, halfHeight: 10, cos: 1, sin: 0 },
        ]);
    });

    it('turns the lines about the label centre', () => {
        const { out } = extents('abcdef\nab', 'left');
        const [, second] = labelLineRects(out, 100, 50, Math.PI / 2);
        expect(second.cx).toBeCloseTo(90);
        expect(second.cy).toBeCloseTo(30);
        expect(lineRectBoundsInto({ x: 0, y: 0, width: 0, height: 0 }, second)).toMatchObject({
            width: expect.closeTo(20),
            height: expect.closeTo(20),
        });
    });
});

describe('line rect overlap', () => {
    const rect = (cx: number, cy: number, width: number, height: number, rotation = 0): OrientedRect =>
        writeOrientedRect(
            { cx: 0, cy: 0, halfWidth: 0, halfHeight: 0, cos: 1, sin: 0 },
            cx,
            cy,
            width,
            height,
            rotation
        );

    it('overlaps a box it shares area with, not one it only touches', () => {
        const line = rect(10, 10, 20, 20);
        expect(lineRectOverlapsBox(line, { x: 15, y: 15, width: 10, height: 10 })).toBe(true);
        expect(lineRectOverlapsBox(line, { x: 20, y: 0, width: 10, height: 10 })).toBe(false);
    });

    it('tests turned lines by their rotated shape', () => {
        // A square turned 45° leaves its bounding box's corners empty.
        const line = rect(0, 0, 20, 20, 45);
        expect(lineRectOverlapsBox(line, { x: 10, y: 10, width: 4, height: 4 })).toBe(false);
        expect(lineRectOverlapsBox(line, { x: 0, y: 0, width: 4, height: 4 })).toBe(true);
    });

    it('overlaps another line it shares area with', () => {
        expect(lineRectsOverlap(rect(0, 0, 20, 20), rect(15, 0, 20, 20))).toBe(true);
        expect(lineRectsOverlap(rect(0, 0, 20, 20), rect(20, 0, 20, 20))).toBe(false);
        expect(lineRectsOverlap(rect(0, 0, 20, 20, 45), rect(19, 19, 10, 10))).toBe(false);
    });
});
