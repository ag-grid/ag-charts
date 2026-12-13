import type { PaddingOptions } from 'ag-charts-types';

import { isArray } from '../data/typeGuards';
import type { NormalisedTextOrSegments } from '../options/normalised/normalisedCommonOptions';
import { cachedTextMeasurer, measureTextSegments } from '../rendering/textMeasurer';
import type { Text } from '../scene/shape/text';
import { resolveTextAlign } from '../text/textUtil';
import { drawnLineHeight } from '../text/textWrapper';
import type { FontOptions } from '../types/text';
import { LineSplitter } from '../types/text';
import { type BoxBounds, boxCollides } from './boxBounds';
import { type OrientedRect, orientedRectOverlapsBox, orientedRectsOverlap } from './orientedRect';

/** How a label's lines line up against one another; `start`/`end` are resolved to a side for the text direction. */
export type LabelLineAlign = 'left' | 'center' | 'right';

/**
 * How a label draws its lines, so a multi-line label collides by each line rather than by the box around them all.
 * Set only for a label drawn without a border or fill: one drawn with them collides by that box.
 */
export interface LabelLineLayout {
    /** Font of a label the engine does not fit; a fitted label's lines are measured in the font it was fitted in. */
    readonly font?: FontOptions;
    /** Defaults to the `textAlign` of the candidate's fit anchor; a label with neither collides by its box. */
    readonly align?: LabelLineAlign;
    /**
     * Rotation in degrees the lines are drawn at, for a label whose box is already the rotated footprint and so
     * carries no rotation of its own. Defaults to the label's rotation.
     */
    readonly rotation?: number;
}

/**
 * Each line of a multi-line label as four numbers, `dx, dy, halfWidth, halfHeight`: the line's centre offset from the
 * label's centre and its half size, all in the label's unrotated frame.
 */
export type LabelLineExtents = readonly number[];

/** The side a label's lines line up on when drawn with `textAlign`. */
export function labelLineAlign(textAlign: CanvasTextAlign, isRtl?: boolean): LabelLineAlign {
    return resolveTextAlign(textAlign, isRtl);
}

/** Values per line in {@link LabelLineExtents}. */
export const LABEL_LINE_STRIDE = 4;

/** Whether a label is drawn in a box, which it then collides by. */
export function hasBoxPadding(padding: Required<PaddingOptions> | undefined): boolean {
    return padding != null && padding.left + padding.right + padding.top + padding.bottom > 0;
}

/** Lines measured and lined up per candidate: from the font it was fitted in and its anchor, or its own `lines`. */
export const CANDIDATE_LINE_LAYOUT: LabelLineLayout = {};

/**
 * Writes the lines of `text` drawn in `font` into `out`, aligned by `align` about the label's centre. Returns the line
 * count, or `0` (leaving `out` empty) when the box around the text is already its shape: a single line, or rich text
 * whose block images span several lines.
 */
export function writeLabelLineExtents(
    out: number[],
    text: NormalisedTextOrSegments,
    font: FontOptions,
    align: LabelLineAlign
): number {
    out.length = 0;
    return isArray(text) ? writeSegmentLines(out, text, font, align) : writeTextLines(out, String(text), font, align);
}

function writeTextLines(out: number[], text: string, font: FontOptions, align: LabelLineAlign): number {
    if (!text.includes('\n')) return 0;
    const measurer = cachedTextMeasurer(font);
    const lines = text.split(LineSplitter);
    const lineHeight = drawnLineHeight(font);
    let blockWidth = 0;
    for (const line of lines) {
        const width = measurer.textWidth(line);
        out.push(0, 0, width / 2, lineHeight / 2);
        blockWidth = Math.max(blockWidth, width);
    }
    alignLines(out, lines.length, align, blockWidth, lines.length * lineHeight);
    return lines.length;
}

function writeSegmentLines(
    out: number[],
    segments: Parameters<typeof measureTextSegments>[0],
    font: FontOptions,
    align: LabelLineAlign
): number {
    const { width, height, lineMetrics } = measureTextSegments(segments, font);
    if (lineMetrics.length < 2) return 0;
    for (const line of lineMetrics) {
        if (line.blockImages != null && line.blockImages.length > 0) return 0;
        out.push(0, 0, line.width / 2, line.height / 2);
    }
    alignLines(out, lineMetrics.length, align, width, height);
    return lineMetrics.length;
}

/** Stacks the sized lines in `out` top to bottom, each lined up against the widest by `align`. */
function alignLines(out: number[], count: number, align: LabelLineAlign, blockWidth: number, blockHeight: number) {
    let top = -blockHeight / 2;
    for (let i = 0; i < count; i++) {
        const at = i * LABEL_LINE_STRIDE;
        const halfWidth = out[at + 2];
        const halfHeight = out[at + 3];
        let dx = 0;
        if (align === 'left') dx = halfWidth - blockWidth / 2;
        else if (align === 'right') dx = blockWidth / 2 - halfWidth;
        out[at] = dx;
        out[at + 1] = top + halfHeight;
        top += 2 * halfHeight;
    }
}

/**
 * Writes line `index` of `lines`, placed on a label centred at `cx`, `cy` and turned by the unit vector `cos`, `sin`,
 * into `out`, grown on every side by `inflate`. Returns `false` when a negative `inflate` shrinks the line away.
 */
export function writeLabelLineRect(
    out: OrientedRect,
    lines: LabelLineExtents,
    index: number,
    cx: number,
    cy: number,
    cos: number,
    sin: number,
    inflate: number
): boolean {
    const at = index * LABEL_LINE_STRIDE;
    const halfWidth = lines[at + 2] + inflate;
    const halfHeight = lines[at + 3] + inflate;
    if (halfWidth <= 0 || halfHeight <= 0) return false;
    const dx = lines[at];
    const dy = lines[at + 1];
    out.cx = cx + cos * dx - sin * dy;
    out.cy = cy + sin * dx + cos * dy;
    out.halfWidth = halfWidth;
    out.halfHeight = halfHeight;
    out.cos = cos;
    out.sin = sin;
    return true;
}

/** Whether `rect` has no turn, so it can be tested as an axis-aligned box. */
export function isAxisAlignedRect(rect: OrientedRect): boolean {
    return rect.sin === 0;
}

/** Whether `rect` shares any area with `box`; rectangles that only touch do not. */
export function lineRectOverlapsBox(rect: OrientedRect, box: BoxBounds): boolean {
    if (!isAxisAlignedRect(rect)) return orientedRectOverlapsBox(rect, box);
    const { cx, cy, halfWidth, halfHeight } = rect;
    return boxCollides(box, cx - halfWidth, cy - halfHeight, 2 * halfWidth, 2 * halfHeight);
}

/** Whether two line rects share any area; rectangles that only touch do not. */
export function lineRectsOverlap(a: OrientedRect, b: OrientedRect): boolean {
    if (isAxisAlignedRect(a) && isAxisAlignedRect(b)) {
        return Math.abs(a.cx - b.cx) < a.halfWidth + b.halfWidth && Math.abs(a.cy - b.cy) < a.halfHeight + b.halfHeight;
    }
    return orientedRectsOverlap(a, b);
}

/** Writes the axis-aligned box around `rect` into `out`. */
export function lineRectBoundsInto(out: BoxBounds, rect: OrientedRect): BoxBounds {
    const extentX = Math.abs(rect.cos) * rect.halfWidth + Math.abs(rect.sin) * rect.halfHeight;
    const extentY = Math.abs(rect.sin) * rect.halfWidth + Math.abs(rect.cos) * rect.halfHeight;
    out.x = rect.cx - extentX;
    out.y = rect.cy - extentY;
    out.width = 2 * extentX;
    out.height = 2 * extentY;
    return out;
}

/**
 * Each line of a label as a rect in place: centred at `cx`, `cy` and turned by `rotation` radians. For a caller handing the
 * lines to a later solve or to another collision test; the solve itself writes them into scratch.
 */
export function labelLineRects(lines: LabelLineExtents, cx: number, cy: number, rotation = 0): OrientedRect[] {
    const cos = rotation === 0 ? 1 : Math.cos(rotation);
    const sin = rotation === 0 ? 0 : Math.sin(rotation);
    const rects: OrientedRect[] = [];
    for (let i = 0, n = lines.length / LABEL_LINE_STRIDE; i < n; i++) {
        const rect = { cx: 0, cy: 0, halfWidth: 0, halfHeight: 0, cos, sin };
        if (writeLabelLineRect(rect, lines, i, cx, cy, cos, sin, 0)) rects.push(rect);
    }
    return rects;
}

const nodeLineExtents: number[] = [];

/** The lines of a multi-line `node` drawn without a box, placed on its drawn `box`; `undefined` for any other. */
export function textNodeLineRects(
    node: Text & { readonly rotation: number },
    box: BoxBounds
): OrientedRect[] | undefined {
    const { text } = node;
    if (text == null || node.hasBoxing()) return;
    const align = labelLineAlign(node.textAlign);
    if (writeLabelLineExtents(nodeLineExtents, text, node, align) === 0) return;
    return labelLineRects(nodeLineExtents, box.x + box.width / 2, box.y + box.height / 2, node.rotation);
}
