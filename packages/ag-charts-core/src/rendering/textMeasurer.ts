import type { ImageSegment, Padding, PaddingOptions } from 'ag-charts-types';

import { isArray } from '../data/typeGuards';
import type { NormalisedContentSegment, NormalisedTextOrSegments } from '../options/normalised/normalisedCommonOptions';
import { LRUCache } from '../structures/lruCache';
import { lineHeightAtSize, toDrawnLines, toFontString, toTextString } from '../text/textUtil';
import {
    type FontOptions,
    type ITextMeasurer,
    type LegacyTextMetrics,
    LineSplitter,
    type MeasuredImageSegment,
    type MultilineSegmentsMetricsBox,
    type MultilineTextMetricsBox,
    type SegmentsLineMetrics,
    type TextMetricsBox,
} from '../types/text';
import { createCanvasContext } from './canvasUtil';

const MAX_CACHED_WIDTHS = 10_000;

export class TextMeasurer implements ITextMeasurer {
    private readonly baselineMap = new Map<string, number>();
    private readonly charMap = new Map<string, number>();
    private readonly widthMap = new Map<string, number>();
    private lineHeightCache: number | null = null;
    private capHeightCache: number | null = null;

    constructor(
        private readonly ctx: CanvasRenderingContext2D,
        private readonly measureTextCached?: (text: string, useCache?: boolean) => LegacyTextMetrics
    ) {}

    baselineDistance(textBaseline: CanvasTextBaseline): number {
        if (textBaseline === 'alphabetic') return 0;
        if (this.baselineMap.has(textBaseline)) {
            return this.baselineMap.get(textBaseline)!;
        }
        this.ctx.textBaseline = textBaseline;
        const { alphabeticBaseline } = this.ctx.measureText('');
        this.baselineMap.set(textBaseline, alphabeticBaseline);
        this.ctx.textBaseline = 'alphabetic';
        return alphabeticBaseline; // Distance from the alphabetic baseline to the specified baseline.
    }

    lineHeight() {
        this.lineHeightCache ??= this.measureText('').height;
        return this.lineHeightCache;
    }

    /** The height of a capital letter's ink above the alphabetic baseline. */
    capHeight() {
        this.capHeightCache ??= this.ctx.measureText('H').actualBoundingBoxAscent;
        return this.capHeightCache;
    }

    measureText(text: string): TextMetricsBox {
        const m = this.measureTextCached?.(text) ?? this.ctx.measureText(text);
        const {
            width,
            // Apply fallbacks for environments like `node-canvas` where some metrics may be missing.
            fontBoundingBoxAscent: ascent = m.emHeightAscent,
            fontBoundingBoxDescent: descent = m.emHeightDescent,
        } = m;
        const height = ascent + descent;
        return { width, height, ascent, descent };
    }

    measureLines(text: string | string[]): MultilineTextMetricsBox {
        const lines = typeof text === 'string' ? toDrawnLines(text) : text;
        let width = 0;
        let height = 0;
        const lineMetrics = lines.map((line) => {
            const b = this.measureText(line);
            if (width < b.width) {
                width = b.width;
            }
            height += b.height;
            return { text: line, ...b };
        });
        return { width, height, lineMetrics };
    }

    textWidth(text: string): number {
        if (text.length > 1) {
            return this.widthMap.get(text) ?? this.stringWidth(text);
        }
        return this.charMap.get(text) ?? this.charWidth(text);
    }

    // OPTIMIZATION: a plain Map cleared when full costs one lookup per hit, where an LRU refresh costs four.
    private stringWidth(text: string) {
        if (this.widthMap.size >= MAX_CACHED_WIDTHS) this.widthMap.clear();
        const { width } = this.ctx.measureText(text);
        this.widthMap.set(text, width);
        return width;
    }

    private charWidth(char: string) {
        const { width } = this.ctx.measureText(char);
        this.charMap.set(char, width);
        return width;
    }
}

const instanceMap = new LRUCache<TextMeasurer>(50);
// OPTIMIZATION: the font last asked for by its options, so a run of asks for one font skips building its string.
const lastFont: Omit<FontOptions, 'lineHeight'> & { measurer?: TextMeasurer } = {
    fontSize: 0,
    fontStyle: 'normal',
    fontWeight: 'normal',
    fontFamily: '',
};

export function cachedTextMeasurer(font: string | FontOptions): TextMeasurer {
    if (typeof font === 'object') {
        if (
            lastFont.measurer != null &&
            font.fontSize === lastFont.fontSize &&
            font.fontStyle === lastFont.fontStyle &&
            font.fontWeight === lastFont.fontWeight &&
            font.fontFamily === lastFont.fontFamily
        ) {
            return lastFont.measurer;
        }
        const measurer = cachedTextMeasurer(toFontString(font));
        lastFont.fontSize = font.fontSize;
        lastFont.fontStyle = font.fontStyle;
        lastFont.fontWeight = font.fontWeight;
        lastFont.fontFamily = font.fontFamily;
        lastFont.measurer = measurer;
        return measurer;
    }

    let cachedMeasurer = instanceMap.get(font);
    if (cachedMeasurer) return cachedMeasurer;

    const cachedTextMetrics = new Map<string, LegacyTextMetrics>();
    const ctx = createCanvasContext();
    ctx.font = font;

    cachedMeasurer = new TextMeasurer(ctx, (text) => {
        let textMetrics = cachedTextMetrics.get(text);
        if (textMetrics) return textMetrics;
        if (cachedTextMetrics.size >= MAX_CACHED_WIDTHS) cachedTextMetrics.clear();
        textMetrics = ctx.measureText(text);
        cachedTextMetrics.set(text, textMetrics);
        return textMetrics;
    });
    instanceMap.set(font, cachedMeasurer);
    return cachedMeasurer;
}

cachedTextMeasurer.clear = () => {
    instanceMap.clear();
    lastFont.measurer = undefined;
};

export function resolvePadding(padding: Padding | undefined): Required<PaddingOptions> {
    if (padding == null) return { top: 0, right: 0, bottom: 0, left: 0 };
    if (typeof padding === 'number') return { top: padding, right: padding, bottom: padding, left: padding };
    return {
        top: padding.top ?? 0,
        right: padding.right ?? 0,
        bottom: padding.bottom ?? 0,
        left: padding.left ?? 0,
    };
}

export function imageSegmentBox(segment: ImageSegment): TextMetricsBox {
    const pad = resolvePadding(segment.padding);
    const width = segment.width + pad.left + pad.right;
    const height = segment.height + pad.top + pad.bottom;
    return { width, height, ascent: height, descent: 0 };
}

/**
 * Vertical alignment accepted on text and image segments. `'baseline'` is the public spelling of
 * the canvas `'alphabetic'` baseline; the other values map 1:1 onto `CanvasTextBaseline`.
 */
export type SegmentVerticalAlign = 'baseline' | 'top' | 'middle' | 'bottom';

/** Translates a public segment `verticalAlign` to the canvas `textBaseline` used internally. */
export function toCanvasTextBaseline(verticalAlign: SegmentVerticalAlign | undefined): CanvasTextBaseline | undefined {
    return verticalAlign === 'baseline' ? 'alphabetic' : verticalAlign;
}

/**
 * Vertical extent of an inline image box of `boxHeight`, positioned relative to the text baseline
 * per `verticalAlign`. The text stays fixed; the image moves. `above`/`below` are the distances the
 * box extends above and below the baseline (`above + below === boxHeight`), so the line can grow to
 * contain it. `textAscent`/`textDescent` are the line's text-only metrics; on a text-less line both
 * are 0 and the box resolves to `[baseline, baseline + boxHeight]` for every alignment.
 *
 * - `top`: image top at the text top (image extends below the text).
 * - `middle`: image centre at the text midline.
 * - `bottom`: image bottom at the descender line (image extends above the text).
 * - `baseline` (and the unspecified default): image bottom on the baseline, like a text glyph.
 */
export function imageBoxAroundBaseline(
    verticalAlign: CanvasTextBaseline | undefined,
    boxHeight: number,
    textAscent: number,
    textDescent: number
): { above: number; below: number } {
    switch (verticalAlign) {
        case 'top':
        case 'hanging': {
            return { above: textAscent, below: boxHeight - textAscent };
        }
        case 'bottom':
        case 'ideographic': {
            return { above: boxHeight - textDescent, below: textDescent };
        }
        case 'middle': {
            const above = (textAscent - textDescent) / 2 + boxHeight / 2;
            return { above, below: boxHeight - above };
        }
        case 'alphabetic':
        default: {
            return { above: boxHeight, below: 0 };
        }
    }
}

/** Horizontal gap between a block-leading image and the text column to its right, and between
 * adjacent images in a leading block-image strip. */
export const BLOCK_IMAGE_SPACING = 4;

/** Total width of a leading block-image strip, including inter-image spacing. */
export function blockStripWidth(images: { textMetrics: TextMetricsBox }[]): number {
    if (images.length === 0) return 0;
    let total = 0;
    for (let i = 0; i < images.length; i++) {
        total += images[i].textMetrics.width;
        if (i > 0) total += BLOCK_IMAGE_SPACING;
    }
    return total;
}

/** Maximum height across a leading block-image strip. */
export function blockStripHeight(images: { textMetrics: TextMetricsBox }[]): number {
    let max = 0;
    for (const img of images) max = Math.max(max, img.textMetrics.height);
    return max;
}

/**
 * Returns true when the segment at `i` is a `block: true` image that opens, or extends, a leading
 * block-image strip on the current row. A new row opens at index 0 or when the immediately
 * preceding text segment ends with `\n`. Once a row is open, subsequent `block: true` images
 * adjacent to the strip (with no intervening text or inline image) are appended to the strip;
 * the text column flows to the right of the entire strip. Block images sitting mid-line
 * (preceded by inline content with no `\n`) keep the inline-image behaviour.
 */
export function isBlockBoundary(segments: NormalisedContentSegment[], i: number): boolean {
    const seg = segments[i];
    if (seg?.type !== 'image' || seg.block !== true) return false;
    // Walk back over the contiguous run of block images this segment belongs to: the run is a leading strip
    // only if it starts at index 0 or right after a `\n`, otherwise the image sits mid-line and stays inline.
    let j = i;
    while (j > 0) {
        const prev = segments[j - 1];
        if (prev.type !== 'image') {
            return toTextString(prev.text).endsWith('\n');
        }
        if (prev.block !== true) return false;
        j--;
    }
    return true;
}

function emptyLine(): SegmentsLineMetrics {
    return { segments: [], width: 0, height: 0, ascent: 0, descent: 0, textAscent: 0, textDescent: 0 };
}

/** Measured size of a label's text or rich-text segments under the given font; `measurer` must be `font`'s. */
export function measureLabelText(
    text: NormalisedTextOrSegments,
    font: FontOptions,
    measurer?: ITextMeasurer
): { width: number; height: number } {
    if (isArray(text)) return measureTextSegments(text, font);
    const size = (measurer ?? cachedTextMeasurer(font)).measureLines(String(text));
    const { lineHeight } = font;
    return lineHeight == null ? size : { width: size.width, height: lineHeight * size.lineMetrics.length };
}

export function measureTextSegments(
    textSegments: NormalisedContentSegment[],
    defaultFont: FontOptions
): MultilineSegmentsMetricsBox {
    let currentLine = emptyLine();
    const lineMetrics: SegmentsLineMetrics[] = [currentLine];
    // Largest `lineHeight` declared on each line, indexed alongside `lineMetrics`.
    const lineHeights: Array<number | undefined> = [];
    // Tallest natural height among each line's segments without a `lineHeight`.
    const naturalHeights: Array<number | undefined> = [];
    // Largest `lineHeight` among segments that only contribute an empty line, for lines left without content.
    const blankLineHeights: Array<number | undefined> = [];
    let currentLineUncommitted = false;

    // Tracks the currently-open block row. `startLineIndex` is the index of the marker line in
    // `lineMetrics`. The block row's text column wraps within the inner lines that follow.
    let blockStartIndex: number | null = null;

    function finalizeBlock() {
        if (blockStartIndex === null) return;
        let endIndex = lineMetrics.length;
        // Exclude a trailing line opened by `\n` that never had content written to it — that empty line
        // belongs outside the block row.
        if (currentLineUncommitted && endIndex > blockStartIndex + 1) {
            endIndex -= 1;
        }
        lineMetrics[blockStartIndex].blockRowSpan = endIndex - blockStartIndex;
        blockStartIndex = null;
    }

    function openNewLine() {
        currentLine = emptyLine();
        lineMetrics.push(currentLine);
        currentLineUncommitted = true;
    }

    for (let i = 0; i < textSegments.length; i++) {
        const segment = textSegments[i];

        if (isBlockBoundary(textSegments, i)) {
            // A block image either opens a new row (at index 0 / after \n) or extends the leading strip on
            // the row already open, depending on whether the previous segment is itself a block image.
            const extendsStrip =
                i > 0 && textSegments[i - 1].type === 'image' && (textSegments[i - 1] as ImageSegment).block === true;
            if (!extendsStrip) {
                finalizeBlock();
                // Start a new line for the block marker unless we are already on a fresh empty one
                // (which happens when the previous text segment ended with `\n`).
                if (currentLine.segments.length > 0 || currentLine.blockImages) {
                    openNewLine();
                }
            }
            const blockMetrics = imageSegmentBox(segment as ImageSegment);
            const measured: MeasuredImageSegment = { ...(segment as ImageSegment), textMetrics: blockMetrics };
            currentLine.blockImages ??= [];
            currentLine.blockImages.push(measured);
            if (!extendsStrip) {
                blockStartIndex = lineMetrics.length - 1;
            }
            currentLineUncommitted = false;
            continue;
        }

        if (segment.type === 'image') {
            // Inline image: it does not contribute to the line's ascent/descent here — the box is grown to
            // fit during finalisation below, once the line's text metrics are known.
            const textMetrics = imageSegmentBox(segment);
            currentLine.width += textMetrics.width;
            currentLine.segments.push({ ...segment, textMetrics });
            currentLineUncommitted = false;
            continue;
        }

        const {
            text,
            fontSize = defaultFont.fontSize,
            fontStyle = defaultFont.fontStyle,
            fontWeight = defaultFont.fontWeight,
            fontFamily = defaultFont.fontFamily,
            lineHeight = lineHeightAtSize(defaultFont, fontSize),
            // Consumed by the auto-size search before measuring; a measured segment is spread onto a scene
            // node, which would take it as a property of its own.
            minimumFontSize: _minimumFontSize,
            ...rest
        } = segment;

        const font = { fontSize, fontStyle, fontWeight, fontFamily };
        const measurer = cachedTextMeasurer(font);
        const textLines = toTextString(text).split(LineSplitter);

        for (let j = 0; j < textLines.length; j++) {
            const textLine = textLines[j];
            const textMetrics = measurer.measureText(textLine);
            if (j > 0) {
                openNewLine();
            }
            if (textLine !== '') {
                currentLine.width += textMetrics.width;
                currentLine.ascent = Math.max(currentLine.ascent, textMetrics.ascent);
                currentLine.descent = Math.max(currentLine.descent, textMetrics.descent);
                currentLine.height = Math.max(currentLine.height, currentLine.ascent + currentLine.descent);
                const index = lineMetrics.length - 1;
                if (lineHeight == null) {
                    naturalHeights[index] = Math.max(naturalHeights[index] ?? 0, textMetrics.height);
                } else {
                    lineHeights[index] = Math.max(lineHeights[index] ?? 0, lineHeight);
                }
                currentLine.segments.push({ ...font, ...rest, lineHeight, text: textLine, textMetrics });
                currentLineUncommitted = false;
            } else if (lineHeight != null && (j < textLines.length - 1 || i === textSegments.length - 1)) {
                // An empty line takes its height from the segment whose line break ends it.
                const index = lineMetrics.length - 1;
                blankLineHeights[index] = Math.max(blankLineHeights[index] ?? 0, lineHeight);
            }
        }
    }

    finalizeBlock();

    // Grow each line to contain its inline images: the text-only ascent/descent are captured first, then
    // each image box is placed per its verticalAlign and the line's ascent/descent expanded to fit.
    for (const [index, line] of lineMetrics.entries()) {
        const isBlank = line.segments.length === 0 && (line.blockImages?.length ?? 0) === 0;
        const override = isBlank ? blankLineHeights[index] : lineHeights[index];
        if (override != null) {
            const lineHeight = Math.max(override, naturalHeights[index] ?? 0);
            // Extra space goes to descent so the baseline-anchored renderer spaces following lines by the override.
            line.descent = lineHeight - line.ascent;
            line.height = lineHeight;
            line.lineHeight = lineHeight;
        }
        line.textAscent = line.ascent;
        line.textDescent = line.descent;
        for (const seg of line.segments) {
            if (seg.type !== 'image') continue;
            const { above, below } = imageBoxAroundBaseline(
                toCanvasTextBaseline(seg.verticalAlign),
                seg.textMetrics.height,
                line.textAscent,
                line.textDescent
            );
            line.ascent = Math.max(line.ascent, above);
            line.descent = Math.max(line.descent, below);
        }
        line.height = Math.max(line.height, line.ascent + line.descent);
    }

    let maxWidth = 0;
    let totalHeight = 0;
    for (let i = 0; i < lineMetrics.length;) {
        const line = lineMetrics[i];
        if (line.blockImages != null && line.blockImages.length > 0) {
            const span = line.blockRowSpan ?? 1;
            const stripWidth = blockStripWidth(line.blockImages);
            const stripHeight = blockStripHeight(line.blockImages);
            let innerColWidth = 0;
            let innerColHeight = 0;
            for (let k = 0; k < span; k++) {
                const inner = lineMetrics[i + k];
                innerColWidth = Math.max(innerColWidth, inner.width);
                innerColHeight += inner.height;
            }
            const rowWidth = stripWidth + (innerColWidth > 0 ? BLOCK_IMAGE_SPACING + innerColWidth : 0);
            const rowHeight = Math.max(stripHeight, innerColHeight);
            maxWidth = Math.max(maxWidth, rowWidth);
            totalHeight += rowHeight;
            i += span;
        } else {
            maxWidth = Math.max(maxWidth, line.width);
            totalHeight += line.height;
            i += 1;
        }
    }

    return { width: maxWidth, height: totalHeight, lineMetrics };
}

export type {
    ITextMeasurer,
    LineMetricsBox,
    MeasuredSegment,
    MultilineSegmentsMetricsBox,
    MultilineTextMetricsBox,
    SegmentsLineMetrics,
    TextMetricsBox,
} from '../types/text';
