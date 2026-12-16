import { beforeAll, describe, expect, it, vi } from 'vitest';

import { RotatableGroup } from '../scene/group';
import { RotatableText } from '../scene/shape/text';
import { stubPath2D } from '../test/stubPath2D';
import {
    type LabelLineAlign,
    lineRectBoundsInto,
    lineRectOverlapsBox,
    lineRectsOverlap,
    textNodeLineRects,
    writeLabelLineExtents,
} from './labelLines';
import { type OrientedRect, writeOrientedRect } from './orientedRect';

vi.mock('../rendering/canvasUtil', async (importOriginal) =>
    (await import('../test/fixedWidthCanvas')).fixedWidthCanvasUtil(importOriginal)
);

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

    it('measures each line trimmed, as it is drawn', () => {
        expect(extents('  abcdef  \n   ab', 'left')).toEqual(extents('abcdef\nab', 'left'));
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

describe('textNodeLineRects', () => {
    beforeAll(stubPath2D);
    const box = { x: 70, y: 30, width: 60, height: 40 };
    const node = (text: string, rotation = 0) => {
        const n = new RotatableText();
        n.setAlign({ textAlign: 'left', textBaseline: 'middle' });
        n.setFont(font);
        n.text = text;
        n.rotation = rotation;
        return n;
    };

    it('places each line around the drawn box centre', () => {
        expect(textNodeLineRects(node('abcdef\nab'), box)).toEqual([
            { cx: 100, cy: 40, halfWidth: 30, halfHeight: 10, cos: 1, sin: 0 },
            { cx: 80, cy: 60, halfWidth: 10, halfHeight: 10, cos: 1, sin: 0 },
        ]);
    });

    it('turns the lines by the node rotation', () => {
        const [, second] = textNodeLineRects(node('abcdef\nab', Math.PI / 2), box)!;
        expect(second.cx).toBeCloseTo(90);
        expect(second.cy).toBeCloseTo(30);
        expect(lineRectBoundsInto({ x: 0, y: 0, width: 0, height: 0 }, second)).toMatchObject({
            width: expect.closeTo(20),
            height: expect.closeTo(20),
        });
    });

    it('turns the lines by the rotation they are drawn at, a rotated parent included', () => {
        const parent = new RotatableGroup();
        parent.rotation = Math.PI / 4;
        const child = parent.appendChild(node('abcdef\nab', Math.PI / 4));
        expect(textNodeLineRects(child, box)).toEqual(
            textNodeLineRects(node('abcdef\nab', Math.PI / 2), box)!.map((rect) => ({
                cx: expect.closeTo(rect.cx),
                cy: expect.closeTo(rect.cy),
                halfWidth: rect.halfWidth,
                halfHeight: rect.halfHeight,
                cos: expect.closeTo(rect.cos),
                sin: expect.closeTo(rect.sin),
            }))
        );
    });

    it('leaves a single-line or boxed node to its box', () => {
        expect(textNodeLineRects(node('abcdef'), box)).toBeUndefined();
        const boxed = node('abcdef\nab');
        boxed.setBoxing({ fill: 'grey' });
        expect(textNodeLineRects(boxed, box)).toBeUndefined();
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
