import type { ImageSegment, TextWrap } from 'ag-charts-types';

import { findMaxValue } from '../data/binarySearch';
import { countLines } from '../data/strings';
import { isArray, isFiniteNumber } from '../data/typeGuards';
import { toRadians } from '../geometry/angle';
import { type FitRegion, regionWidthAt } from '../geometry/fitRegion';
import type {
    NormalisedContentSegment,
    NormalisedTextOrSegments,
    NormalisedTextSegment,
} from '../options/normalised/normalisedCommonOptions';
import {
    BLOCK_IMAGE_SPACING,
    blockStripWidth,
    cachedTextMeasurer,
    imageSegmentBox,
    isBlockBoundary,
    measureLabelText,
    measureTextSegments,
} from '../rendering/textMeasurer';
import type {
    ITextMeasurer,
    MeasuredImageSegment,
    MeasuredSegment,
    MeasuredTextSegment,
    SegmentsLineMetrics,
} from '../types/text';
import {
    EllipsisChar,
    type FontOptions,
    LineSplitter,
    TrimEdgeGuard,
    appendEllipsis,
    graphemeSegments,
    guardTextEdges,
    indexOfBreakSpace,
    isBreakSpace,
    isTextTruncated,
    lineHeightAtSize,
    preserveArabicJoining,
    toTextString,
    trimBreakSpacesEnd,
    trimBreakSpacesStart,
    unguardTextEdges,
} from './textUtil';

/** Whether a label that does not fit is truncated with an ellipsis or hidden. */
export type OverflowStrategy = 'ellipsis' | 'hide';

/**
 * How a label's text adapts to the region produced by its placement. `maxWidth`/`maxHeight` bound the
 * region explicitly; when omitted the fit step derives a budget from the series or an estimate.
 */
export interface LabelFit {
    readonly maxWidth?: number;
    readonly maxHeight?: number;
    readonly wrapping?: TextWrap;
    readonly overflowStrategy?: OverflowStrategy;
    /**
     * Smallest font size the label may shrink to so its text fits the region. Shrinking is tried before
     * {@link overflowStrategy} applies, which it does only once the minimum size still does not fit.
     */
    readonly minimumFontSize?: number;
    /**
     * The shape the label sits in, when it is not a rectangle. Each line is then wrapped to the width the
     * shape offers where that line lands, instead of every line sharing one inscribed rectangle's width.
     * Set by the series from its own geometry; `maxWidth`/`maxHeight` still cap the result.
     */
    readonly region?: FitRegion;
    /**
     * Where the block of text sits against the anchor when a {@link region} bounds it: `'center'` for a
     * label centred on its anchor, `'start'` for one drawn downwards from it, `'end'` for one drawn up to
     * it. The shape offers different room at different heights, so this decides which room the text gets.
     */
    readonly regionAlign?: RegionAlign;
    /**
     * The label draws one rectangle round the whole block, so every line is held to the narrowest band
     * the block spans rather than to the room its own row offers.
     */
    readonly boxed?: boolean;
    /** `'never'` text keeps the explicit lines that fit `maxHeight`, ellipsising the last, rather than overflowing it. */
    readonly clipLineBreaks?: boolean;
    /** Hide a label whose ellipsis is wider than `maxWidth`, rather than drawing that ellipsis alone. */
    readonly hideOverflowingEllipsis?: boolean;
    /** The label is drawn turned, and its turned extent must stay inside a box; see {@link TurnedBounds}. */
    readonly rotated?: TurnedBounds;
}

/**
 * The box a label drawn turned by `rotation` degrees must stay inside, measured after turning it. A turned
 * label trades width for height, so no single rectangle in its own frame holds every shape that fits: each
 * candidate is held to the width its own height leaves. `maxWidth`/`maxHeight` still bound it unturned.
 */
export interface TurnedBounds {
    readonly rotation: number;
    readonly width: number;
    readonly height: number;
}

/** Where a region-bounded block of text sits against its anchor; see {@link LabelFit.regionAlign}. */
export type RegionAlign = 'start' | 'center' | 'end';

/** A region-fitted label: the text, and where it has to be drawn to sit in the room it was fitted to. */
export interface FittedRegionText {
    text: NormalisedTextOrSegments;
    /** Horizontal offset from the anchor, for a shape with more room on one side of it than the other. */
    offsetX: number;
    /**
     * Vertical offset of the block's centre from the anchor. A block taller than the room above or below
     * the anchor is fitted where the shape can hold it rather than centred on it, so a caller drawing the
     * text centred on the anchor would put it in bands it was never wrapped to.
     */
    offsetY: number;
}

/**
 * Where a preserved block that loses text to its shape is laid out past it: centred where it is drawn, hung
 * from the shape's top, or `'none'` to keep the layout that lost the text.
 */
export type OverflowPlacement = 'centre' | 'hang' | 'none';

/** `'preserve'` is engine-internal: text still wraps to `maxWidth`, but nothing is ever dropped or ellipsised. */
export type WrapOverflow = OverflowStrategy | 'preserve';

export interface WrapOptions {
    font: FontOptions;
    maxWidth: number;
    maxHeight?: number;
    lineHeight?: number;
    textWrap?: TextWrap;
    overflow?: WrapOverflow;
    avoidOrphans?: boolean;
    /**
     * Width available to the line spanning `[top, bottom]` of the text block, for a label bounded by a
     * shape rather than a box. Never wider than {@link maxWidth}, which still caps every line. Unset
     * keeps every line on `maxWidth`, so a box-bounded label is unaffected.
     */
    maxWidthAt?: (top: number, bottom: number) => number;
    /** A label fit drops a `'never'` line taller than `maxHeight`; other callers clip or keep it themselves. */
    rejectTallFirstLine?: boolean;
    /** See {@link LabelFit.clipLineBreaks}. */
    clipLineBreaks?: boolean;
    /** Ellipsise the last line when a {@link maxWidthAt} band too narrow for any text dropped some unmarked. */
    markLostText?: boolean;
    /** The caller avoids the orphan once its whole block is laid out; ellipses are judged as if moved here. */
    orphansByBlock?: boolean;
}

/** Width the line spanning `[top, bottom]` of the block may use, capped by the label's own `maxWidth`. */
function lineMaxWidth(options: WrapOptions, top: number, bottom: number) {
    if (options.maxWidthAt == null) return options.maxWidth;
    return Math.min(options.maxWidth, options.maxWidthAt(top, bottom));
}

/**
 * Whether a `'hide'` label lost any of `source`. A shape can narrow a band to nothing and the wrap then
 * drops the word that landed there without an ellipsis, so loss is counted rather than read off the marker.
 */
function shouldHideOverflow(clippedResult: string[], options: WrapOptions, source: string, ellipsisSplit = -1) {
    if (options.overflow !== 'hide') return false;
    if (firstTruncatedLine(clippedResult, ellipsisSplit) !== -1) return true;
    return keptCharacterCount(clippedResult.join('')) < keptCharacterCount(source);
}

function firstLineOverflows(lines: string[], measurer: ITextMeasurer, options: WrapOptions) {
    if (!options.rejectTallFirstLine || lines.length === 0 || !isFiniteNumber(options.maxHeight)) return false;
    const lineHeight = options.lineHeight ?? measurer.measureLines(lines[0]).lineMetrics[0].height;
    return lineHeight > options.maxHeight;
}

function keptCharacterCount(text: string) {
    return survivingCharacters(unguardTextEdges(text));
}

function preservesText(options: WrapOptions) {
    return options.overflow === 'preserve';
}

export function wrapTextOrSegments(text: string, options: WrapOptions): string;
export function wrapTextOrSegments(segments: NormalisedContentSegment[], options: WrapOptions): MeasuredSegment[];
export function wrapTextOrSegments(input: NormalisedTextOrSegments, options: WrapOptions): string | MeasuredSegment[];
export function wrapTextOrSegments(input: NormalisedTextOrSegments, options: WrapOptions) {
    return isArray(input) ? wrapTextSegments(input, options) : wrapLines(toTextString(input), options).join('\n');
}

export function wrapText(text: string, options: WrapOptions) {
    return wrapLines(text, options).join('\n');
}

/**
 * Adapts a label's text to its fit policy (wrap/truncate), mirroring how the caption fits its own text.
 * Returns the input unchanged when the policy sets no width or height bound, so an unset policy is a
 * no-op and callers can apply it unconditionally.
 */
export function fitLabelText(
    text: NormalisedTextOrSegments,
    fit: LabelFit | undefined,
    font: FontOptions
): NormalisedTextOrSegments {
    if (fit == null) return text;
    const { maxWidth, maxHeight, wrapping, overflowStrategy, region, rotated } = fit;
    if (maxWidth == null && maxHeight == null && region == null && rotated == null) return text;
    const overflow = overflowStrategy ?? 'preserve';
    const options: WrapOptions = {
        font,
        maxWidth: maxWidth ?? Infinity,
        // A height bound can only be honoured by dropping lines, which 'preserve' forbids.
        maxHeight: overflow === 'preserve' ? undefined : maxHeight,
        lineHeight: font.lineHeight,
        textWrap: wrapping,
        overflow,
        rejectTallFirstLine: true,
        clipLineBreaks: fit.clipLineBreaks,
    };
    // This caller writes the text where it already is, so the fit has to be the one the anchor can draw:
    // an offset chosen to exploit an asymmetric shape would be discarded here and the text overflow it.
    // A caller that can move the label as well calls {@link fitLabelTextToRegion} instead.
    if (region != null) {
        const prepared = prepareRegionWrap(text, options, region, fit.regionAlign ?? 'center', true, fit.boxed);
        return placePreparedText(prepared, 'centre').text;
    }
    return rotated == null ? fitTextToBox(text, fit, options) : fitTurnedText(text, fit, options, rotated);
}

function fitTextToBox(text: NormalisedTextOrSegments, fit: LabelFit, options: WrapOptions) {
    const fitted = wrapTextOrSegments(text, options);
    if (!fit.hideOverflowingEllipsis || !ellipsisOverflows(fitted, options)) return fitted;
    return isArray(fitted) ? [] : '';
}

// Below this a turn is taken as square to the box, where floating point leaves residues such as cos(π/2).
const SQUARE_TURN_EPSILON = 1e-10;
// Rounding in the turned extent must not reject a candidate that fits exactly.
const TURNED_EXTENT_EPSILON = 1e-6;
// How far below a wrap's widest line the next wrap is tried, to force a new break.
const WRAP_STEP = 1e-6;

/**
 * Fits text drawn turned inside `bounds`: the widest wrap of the whole text whose turned extent fits wins.
 * Failing that, each step wraps at the width the room leaves beside one more of the text's measured lines,
 * which always fits, and the step keeping most text under the overflow strategy wins.
 */
function fitTurnedText(
    text: NormalisedTextOrSegments,
    fit: LabelFit,
    options: WrapOptions,
    bounds: TurnedBounds
): NormalisedTextOrSegments {
    const angle = toRadians(bounds.rotation);
    const sin = Math.abs(Math.sin(angle));
    const cos = Math.abs(Math.cos(angle));
    const boxed = (width: number, height: number): WrapOptions => {
        const maxHeight = Math.min(options.maxHeight ?? Infinity, height);
        return {
            ...options,
            maxWidth: Math.min(options.maxWidth, width),
            maxHeight: preservesText(options) || !Number.isFinite(maxHeight) ? undefined : maxHeight,
        };
    };
    if (sin < SQUARE_TURN_EPSILON) return fitTextToBox(text, fit, boxed(bounds.width, bounds.height));
    if (cos < SQUARE_TURN_EPSILON) return fitTextToBox(text, fit, boxed(bounds.height, bounds.width));

    if (!Number.isFinite(bounds.width) && !Number.isFinite(bounds.height)) return fitTextToBox(text, fit, options);

    const widthAt = (height: number) =>
        Math.min(options.maxWidth, (bounds.width - height * sin) / cos, (bounds.height - height * cos) / sin);
    const extentFits = (width: number, height: number) =>
        width * cos + height * sin <= bounds.width + TURNED_EXTENT_EPSILON &&
        width * sin + height * cos <= bounds.height + TURNED_EXTENT_EPSILON;
    const fitsTurned = (fitted: NormalisedTextOrSegments) => {
        const { width, height } = measureLabelText(fitted, options.font);
        return extentFits(width, height);
    };
    const maxHeight = options.maxHeight ?? Infinity;

    // Every distinct wrap of the whole text is tried, widest first. Greedy wrapping lays the text out the same
    // at any width down to its widest line, so the next distinct wrap is the one just narrower than that.
    let previousWidth = Infinity;
    for (let maxWidth = widthAt(0); maxWidth > 0;) {
        const whole = fitTextToBox(text, fit, { ...options, maxWidth, maxHeight: undefined, overflow: 'hide' });
        if (isErased(whole)) break;
        const { width, height } = measureLabelText(whole, options.font);
        if (width >= previousWidth) break;
        if (height <= maxHeight + TURNED_EXTENT_EPSILON && extentFits(width, height)) return whole;
        // Plain text keeps one line height, so a narrower wrap is never shorter; rich text can reflow shorter.
        if (!isArray(text) && height > maxHeight + TURNED_EXTENT_EPSILON) break;
        previousWidth = width;
        maxWidth = (isArray(text) ? width : Math.min(width, widthAt(height))) - WRAP_STEP;
    }

    const wrapAt = (maxWidth: number) =>
        lineBottoms(
            wrapTextOrSegments(text, { ...options, maxWidth, maxHeight: undefined, overflow: 'ellipsis' }),
            options.font
        );
    // 'preserve' never drops text: failing a whole fit, it keeps one line as wide as the room allows.
    if (preservesText(options)) {
        return fitTextToBox(text, fit, { ...options, maxWidth: widthAt(wrapAt(widthAt(0))[0]) });
    }
    if (options.overflow === 'hide') return isArray(text) ? [] : '';

    let best: NormalisedTextOrSegments | undefined;
    let bestKept = 0;
    // The height of the lines the next step keeps, measured off the text as wrapped at the previous step.
    let height = 0;
    for (let lines = 0; ; lines++) {
        const maxWidth = widthAt(height);
        if (maxWidth <= 0) break;
        if (lines > 0) {
            // No wider than the room beside `height` and no taller than it, so the turned extent holds.
            const partial = fitTextToBox(text, fit, { ...options, maxWidth, maxHeight: height });
            const kept = keptCharacters(partial);
            if (kept > bestKept && fitsTurned(partial)) {
                best = partial;
                bestKept = kept;
            }
        }
        const bottoms = wrapAt(maxWidth);
        // The text breaks into no more lines at this width, so a further step cannot keep more of it.
        if (lines >= bottoms.length || bottoms[lines] > maxHeight + TURNED_EXTENT_EPSILON) break;
        height = bottoms[lines];
    }
    return best ?? (isArray(text) ? [] : '');
}

/** `bounds` grown to hold a `width` by `height` box drawn turned, plus the margin the fit's inverse rounds away. */
export function turnedBoundsHolding(bounds: TurnedBounds, width: number, height: number): TurnedBounds {
    const angle = toRadians(bounds.rotation);
    const sin = Math.abs(Math.sin(angle));
    const cos = Math.abs(Math.cos(angle));
    return {
        rotation: bounds.rotation,
        width: Math.max(bounds.width, width * cos + height * sin + TURNED_EXTENT_EPSILON),
        height: Math.max(bounds.height, width * sin + height * cos + TURNED_EXTENT_EPSILON),
    };
}

/** Where each line of wrapped text ends, measured from its top, by the heights its own content gives it. */
function lineBottoms(wrapped: string | MeasuredSegment[], font: FontOptions): number[] {
    if (!isArray(wrapped)) {
        const lineCount = wrapped.split('\n').length;
        const lineHeight = measureLabelText(wrapped, font).height / lineCount;
        return Array.from({ length: lineCount }, (_, index) => (index + 1) * lineHeight);
    }
    const { height, lineMetrics } = measureTextSegments(wrapped, font);
    // A block row's lines share its height rather than adding to it, so the block is only taken whole.
    if (lineMetrics.some((line) => line.blockRowSpan != null)) return [height];
    let bottom = 0;
    return lineMetrics.map((line) => (bottom += line.height));
}

/** A width narrower than the ellipsis still gets one, so a fit that needs it is drawn wider than its bound. */
function ellipsisOverflows(fitted: string | MeasuredSegment[], options: WrapOptions) {
    const { font, maxWidth } = options;
    if (!isArray(fitted))
        return fitted.includes(EllipsisChar) && cachedTextMeasurer(font).textWidth(EllipsisChar) > maxWidth;
    return (
        fitted.some((segment) => segment.type !== 'image' && segment.text.includes(EllipsisChar)) &&
        measureTextSegments(fitted, font).width > maxWidth
    );
}

/**
 * {@link fitLabelText} for a caller that can place the label as well as write it: a shape with more room
 * on one side of the anchor than the other is only worth fitting to if the text is drawn where that room
 * is, so the offset it was fitted at comes back with the text. `anchored` is for a caller that has settled
 * on the anchor for this label after all: the fit then takes no horizontal offset it would have to discard.
 * `overflowPlacement` places a preserved block that loses text to the shape; see {@link OverflowPlacement}.
 */
export function fitLabelTextToRegion(
    text: NormalisedTextOrSegments,
    fit: LabelFit | undefined,
    font: FontOptions,
    anchored = false,
    overflowPlacement: OverflowPlacement = 'centre'
): FittedRegionText {
    if (fit?.region == null) return { text: fitLabelText(text, fit, font), offsetX: 0, offsetY: 0 };
    return placePreparedText(prepareTextToRegion(text, fit, fit.region, font, anchored), overflowPlacement);
}

/**
 * {@link fitLabelTextToRegion} short of placing a block that loses text, for a caller placing one fit more than
 * one way: {@link placePreparedText} finishes it, and `region` must answer then as it does now.
 */
export function prepareTextToRegion(
    text: NormalisedTextOrSegments,
    fit: LabelFit,
    region: FitRegion,
    font: FontOptions,
    anchored = false
): PreparedRegionWrap {
    const overflow = fit.overflowStrategy ?? 'preserve';
    return prepareRegionWrap(
        text,
        {
            font,
            maxWidth: fit.maxWidth ?? Infinity,
            maxHeight: overflow === 'preserve' ? undefined : fit.maxHeight,
            lineHeight: font.lineHeight,
            textWrap: fit.wrapping,
            overflow,
            rejectTallFirstLine: true,
        },
        region,
        fit.regionAlign ?? 'center',
        anchored,
        fit.boxed
    );
}

/** Places a prepared wrap: a preserved block that lost text to the shape is laid out past it, per `overflowPlacement`. */
export function placePreparedText(
    prepared: PreparedRegionWrap,
    overflowPlacement: OverflowPlacement
): FittedRegionText {
    if (prepared.kind === 'segments') return placeSegmentsInRegion(prepared, overflowPlacement);
    const { options, region, align, boxed, fitted, source, lineHeight } = prepared;
    if (overflowPlacement === 'none' || source == null) return fitted;
    const { offsetX } = fitted;
    const overflow = wrapOverflowingBlock(
        region,
        align,
        overflowPlacement === 'hang',
        boxed,
        offsetX,
        lineHeight,
        lineHeight,
        (drawn, held) => rowHeightsBetween(held.length, drawn, lineHeight),
        (maxWidthAt) => wrapTextOrSegments(source, { ...options, lineHeight, maxHeight: undefined, maxWidthAt }),
        (wrapped) => countLines(wrapped) * lineHeight
    );
    return { text: overflow.text, offsetX, offsetY: overflow.offsetY };
}

// A pass over a narrowing shape discovers at most one more line than the last one, so a segmented block's
// fixed point takes as many passes as it ends with lines. This caps a shape that oscillates instead.
const MAX_REGION_REFINEMENTS = 12;

function measureText(text: NormalisedTextOrSegments, font: FontOptions) {
    return isArray(text) ? measureTextSegments(text, font) : cachedTextMeasurer(font).measureLines(toTextString(text));
}

/** Characters of the source that survived a fit, ignoring the layout and the ellipsis marking the loss. */
function survivingCharacters(text: string) {
    // OPTIMIZATION: counted in place rather than by stripping copies, as the region fit scores every candidate.
    let kept = 0;
    for (let i = 0; i < text.length; i += 1) {
        if (!isDroppedCharCode(text.codePointAt(i)!)) kept += 1;
    }
    return kept;
}

const ELLIPSIS_CODE = EllipsisChar.codePointAt(0)!;

/** The ellipsis, a zero-width space, or a code unit the regular expression `\s` matches. */
function isDroppedCharCode(code: number) {
    if (code <= 0x20) return code === 0x20 || (code >= 0x09 && code <= 0x0d);
    if (code < 0xa0) return false;
    return (
        code === ELLIPSIS_CODE ||
        code === 0xa0 ||
        code === 0x1680 ||
        (code >= 0x2000 && code <= 0x200b) ||
        code === 0x2028 ||
        code === 0x2029 ||
        code === 0x202f ||
        code === 0x205f ||
        code === 0x3000 ||
        code === 0xfeff
    );
}

/** Where the top of a block of `height` sits against the anchor, kept inside the room the shape has. */
function blockTopFor(align: RegionAlign, height: number, region: FitRegion) {
    if (height >= region.extentAbove + region.extentBelow) return -region.extentAbove;
    let top = -height / 2;
    if (align === 'start') {
        top = 0;
    } else if (align === 'end') {
        top = -height;
    }
    return Math.min(Math.max(top, -region.extentAbove), region.extentBelow - height);
}

/**
 * Where to centre the block so its lines get the most room. Centred text only reaches half as far as its
 * nearer edge allows, so the offset that suits the block is not the anchor unless the shape is symmetric
 * about it. Each band's own centre is a candidate, and the one giving the most width across the block wins.
 */
function blockOffsetX(
    region: FitRegion,
    blockTop: number,
    height: number,
    lineHeight: number,
    lines: number,
    boxed: boolean
) {
    const count = boxed ? 1 : lines;
    if (bandSpans.length < 2 * count) bandSpans = new Float64Array(2 * count);
    const spans = bandSpans;
    for (let i = 0; i < count; i += 1) {
        const [left, right] = boxed
            ? region.spanAt(blockTop, blockTop + height)
            : region.spanAt(blockTop + i * lineHeight, blockTop + (i + 1) * lineHeight);
        spans[2 * i] = left;
        spans[2 * i + 1] = right;
    }
    let best = 0;
    let bestTotal = -1;
    // The anchor first, then each band's own centre.
    for (let c = -1; c < count; c += 1) {
        // An empty band offers no centre.
        const isCandidate = c < 0 || spans[2 * c] < spans[2 * c + 1];
        const offset = c < 0 ? 0 : (spans[2 * c] + spans[2 * c + 1]) / 2;
        let total = 0;
        for (let i = 0; isCandidate && i < count; i += 1) {
            total += Math.max(0, 2 * Math.min(offset - spans[2 * i], spans[2 * i + 1] - offset));
        }
        if (isCandidate && total > bestTotal) {
            bestTotal = total;
            best = offset;
        }
    }
    return best;
}

// OPTIMIZATION: scratch for blockOffsetX's band spans, as left/right pairs, refilled by each call.
let bandSpans = new Float64Array(16);

/** One candidate layout: the text wrapped into a block of `lines`, and how much of the source it kept. */
function wrapBlockToRegion(
    text: string,
    options: WrapOptions,
    region: FitRegion,
    align: RegionAlign,
    limit: number,
    lineHeight: number,
    lines: number,
    anchored: boolean,
    boxed: boolean
) {
    const height = Math.min(lines * lineHeight, limit);
    const blockTop = blockTopFor(align, height, region);
    const offsetX = anchored ? 0 : blockOffsetX(region, blockTop, height, lineHeight, lines, boxed);
    const widthAt = boxed
        ? () => regionWidthAt(region, blockTop, blockTop + height, offsetX)
        : (top: number, bottom: number) => regionWidthAt(region, blockTop + top, blockTop + bottom, offsetX);
    const wrapped = wrapText(text, {
        ...options,
        // The band a line occupies must be the one it will be drawn in, so the width the shape offers is
        // asked for the same rows the renderer will fill; the font's own line height is shorter.
        lineHeight,
        // The shape's own room bounds the block, so a caller need not restate it as maxHeight.
        maxHeight: height,
        maxWidthAt: widthAt,
        markLostText: true,
    });
    const drawnLines = wrapped.split('\n').length;
    // A block shorter than it was measured for fills the top bands of the taller one: a movable label is drawn
    // there, while an anchored one would land in bands it was never fitted to, so it only stands provisionally.
    const shorter = !anchored && wrapped !== '' && drawnLines < lines;
    const drawnHeight = shorter ? drawnLines * lineHeight : height;
    return {
        text: wrapped,
        offsetX,
        offsetY: blockTop + drawnHeight / 2,
        consistent: (shorter || drawnLines === lines) && linesFitBands(wrapped, options, widthAt, lineHeight),
    };
}

/** A forced ellipsis can land on a band too narrow for it, so a truncated block checks each line against its band. */
function linesFitBands(
    text: string,
    options: WrapOptions,
    widthAt: (top: number, bottom: number) => number,
    lineHeight: number
) {
    if (options.overflow !== 'ellipsis') return true;
    const measurer = cachedTextMeasurer(options.font);
    return text
        .split('\n')
        .every((line, i) => measurer.textWidth(line) <= widthAt(i * lineHeight, (i + 1) * lineHeight));
}

/**
 * A shape can narrow a band to nothing, and the wrap simply stops there. Text lost that way has to be
 * marked like any other overflow, or the label reads as the whole value when it is only the start of it.
 */
function markLostText(
    lines: string[],
    source: string,
    measurer: ITextMeasurer,
    options: WrapOptions,
    blockTop: number,
    lineHeight: number
) {
    const { maxWidthAt } = options;
    if (!options.markLostText || maxWidthAt == null || options.overflow !== 'ellipsis') return;
    const last = lines.length - 1;
    // Nothing placed at all is not overflow but erasure: the caller decides whether to drop the label or
    // let it overflow, and an ellipsis conjured here would rob it of that choice.
    if (last < 0 || (last === 0 && lines[0] === '') || isTextTruncated(lines[last])) return;
    if (survivingCharacters(lines.join('')) >= survivingCharacters(source)) return;
    const top = blockTop + last * lineHeight;
    lines[last] = truncateLine(lines[last], measurer, maxWidthAt(top, top + lineHeight), true);
}

/** A region wrap short of placing a block that lost text; see {@link prepareTextToRegion}. */
export type PreparedRegionWrap = PreparedPlainWrap | PreparedSegmentWrap;

interface PreparedPlainWrap {
    readonly kind: 'plain';
    readonly options: WrapOptions;
    readonly region: FitRegion;
    readonly align: RegionAlign;
    readonly boxed: boolean;
    /** The layout keeping the most text, which stands wherever nothing is laid out past the shape. */
    readonly fitted: FittedRegionText;
    /** The source, set only when a preserved best layout lost some of it and so overflows the shape. */
    readonly source?: string;
    readonly lineHeight: number;
}

interface PreparedSegmentWrap {
    readonly kind: 'segments';
    readonly text: NormalisedContentSegment[];
    readonly options: WrapOptions;
    readonly passOptions: WrapOptions;
    readonly region: FitRegion;
    readonly align: RegionAlign;
    readonly boxed: boolean;
    readonly sourceHeight: number;
    readonly fitted: FittedRegionText;
    /** Whether the fit dropped an image to the shape's height, worked out once for every placement that asks. */
    lostImage?: boolean;
}

/**
 * Wraps `text` to the room `region` offers. The block's height decides which bands its lines land in, and
 * those bands decide how the text wraps, so the two are settled by trying each line count the shape has
 * room for and keeping the layout that loses the least text — fewest lines first, so a block that fits
 * whole never spreads itself out.
 */
function prepareRegionWrap(
    text: NormalisedTextOrSegments,
    options: WrapOptions,
    region: FitRegion,
    align: RegionAlign,
    anchored = false,
    boxed = false
): PreparedRegionWrap {
    const limit = Math.min(options.maxHeight ?? Infinity, region.extentAbove + region.extentBelow);
    if (isArray(text)) {
        return refineSegmentsToRegion(text, options, region, align, limit, boxed);
    }

    // One line's height, not the measured block's: a source carrying its own line breaks would otherwise
    // size every band to the whole block and wrap each line against a row it never occupies.
    const lineHeight = options.lineHeight ?? cachedTextMeasurer(options.font).lineHeight();
    const source = toTextString(text);
    const wanted = survivingCharacters(source);
    // A line holds at least one character, so more lines than the source has cannot keep more of it —
    // and that also bounds the search when a region reports an unbounded extent.
    const roomForLines = Math.floor(limit / Math.max(1, lineHeight));
    const maxLines = Math.max(1, Math.min(roomForLines, source.length));
    let best: { text: string; offsetX: number; offsetY: number; consistent: boolean } | undefined;
    let bestKept = 0;
    for (let lines = 1; lines <= maxLines; lines += 1) {
        const candidate = wrapBlockToRegion(source, options, region, align, limit, lineHeight, lines, anchored, boxed);
        const kept = survivingCharacters(candidate.text);
        if (isBetterCandidate(candidate.consistent, kept, best?.consistent, bestKept)) {
            bestKept = kept;
            best = candidate;
        }
        if (bestKept >= wanted && best?.consistent === true) break;
    }
    const fitted =
        best == null
            ? { text, offsetX: 0, offsetY: 0 }
            : { text: best.text, offsetX: best.offsetX, offsetY: best.offsetY };
    // A best that lost text is consistent, and only a preserved one is laid out past the shape.
    const overflows = best != null && preservesText(options) && bestKept < wanted;
    return { kind: 'plain', options, region, align, boxed, fitted, source: overflows ? source : undefined, lineHeight };
}

/** Holds each row of a preserved block to its room in every held block height, until the wrap draws one of them. */
function wrapOverflowingBlock<T>(
    region: FitRegion,
    align: RegionAlign,
    hangsOverflow: boolean,
    boxed: boolean,
    offsetX: number,
    rowHeight: number,
    startHeight: number,
    nextHeights: (drawn: number, held: readonly number[]) => readonly number[],
    wrapAt: (maxWidthAt: (top: number, bottom: number) => number) => T,
    heightOf: (wrapped: T) => number
) {
    const widths = overflowWidths(region, rowHeight, offsetX);
    const topFor = (height: number) =>
        hangsOverflow ? blockTopFor(align, height, region) : alignedBlockTop(align, height);
    const held = [startHeight];
    const maxWidthAt = (top: number, bottom: number) => {
        let width = Infinity;
        for (const height of held) {
            const blockTop = topFor(height);
            const room = boxed
                ? widths.box(blockTop, blockTop + height)
                : widths.row(blockTop + top, blockTop + bottom);
            width = Math.min(width, room);
        }
        return width;
    };
    let wrapped = wrapAt(maxWidthAt);
    let drawn = heightOf(wrapped);
    // Capped like the refinement it extends, for a shape whose drawn height keeps moving.
    for (let i = 0; i < MAX_REGION_REFINEMENTS && !holdsHeight(held, drawn); i += 1) {
        held.push(...nextHeights(drawn, held));
        wrapped = wrapAt(maxWidthAt);
        drawn = heightOf(wrapped);
    }
    return { text: wrapped, offsetY: topFor(drawn) + drawn / 2 };
}

/** Every block height from `held + 1` rows up to `drawn`, so one pass holds all the heights the wrap grew past. */
function rowHeightsBetween(held: number, drawn: number, lineHeight: number) {
    const heights: number[] = [];
    for (let rows = held + 1; rows * lineHeight <= drawn + OVERFLOW_EPSILON; rows += 1) heights.push(rows * lineHeight);
    return heights;
}

function holdsHeight(held: readonly number[], height: number) {
    for (const candidate of held) {
        if (Math.abs(candidate - height) <= OVERFLOW_EPSILON) return true;
    }
    return false;
}

// Rounding in a measured block's height must not count as a row it does not have.
const OVERFLOW_EPSILON = 1e-6;

/** Where the top of a block of `height` is drawn against the anchor, wherever that leaves it in the shape. */
function alignedBlockTop(align: RegionAlign, height: number) {
    if (align === 'start') return 0;
    return align === 'end' ? -height : -height / 2;
}

/** Room for an overflowing block's rows, a row past the first or last row with any width held to that row. */
function overflowWidths(region: FitRegion, rowHeight: number, offsetX: number) {
    const { extentAbove, extentBelow } = region;
    const openTop = openEdge(region, rowHeight, offsetX, -extentAbove, rowHeight);
    const openBottom = openEdge(region, rowHeight, offsetX, extentBelow, -rowHeight);
    const topWidth = edgeRowWidth(region, openTop, openTop + rowHeight, offsetX);
    const bottomWidth = edgeRowWidth(region, openBottom - rowHeight, openBottom, offsetX);
    return {
        row(top: number, bottom: number) {
            if (top < openTop) return topWidth;
            if (bottom > openBottom) return bottomWidth;
            return regionWidthAt(region, top, bottom, offsetX);
        },
        // A box spans the whole block, so it is held to the narrowest open band the block reaches.
        box: (top: number, bottom: number) =>
            regionWidthAt(region, Math.max(top, openTop), Math.min(bottom, openBottom), offsetX),
    };
}

/** The edge of the first row with any width, stepping a row at a time from the shape's `edge` by `step`. */
function openEdge(region: FitRegion, rowHeight: number, offsetX: number, edge: number, step: number) {
    if (!Number.isFinite(edge) || rowHeight <= 0) return edge;
    const span = region.extentAbove + region.extentBelow;
    const rows = Number.isFinite(span) ? Math.ceil(span / rowHeight) : 1;
    for (let i = 0; i < rows; i += 1) {
        const from = edge + i * step;
        if (edgeRowWidth(region, Math.min(from, from + step), Math.max(from, from + step), offsetX) > 0) return from;
    }
    return edge;
}

/** Width of the row `[top, bottom]`, cut to the shape. */
function edgeRowWidth(region: FitRegion, top: number, bottom: number, offsetX: number) {
    if (!Number.isFinite(top) || !Number.isFinite(bottom)) return 0;
    return regionWidthAt(region, Math.max(top, -region.extentAbove), Math.min(bottom, region.extentBelow), offsetX);
}

/**
 * Whether a candidate layout beats the one held. A candidate whose text did not wrap into the line count
 * it was measured for was fitted to bands its lines do not land in, so the shape it was fitted to can
 * reject it once drawn and the label is then lost whole: a self-consistent layout wins however much less
 * of the text it keeps, and an inconsistent one stands only until the first consistent one arrives.
 */
function isBetterCandidate(consistent: boolean, kept: number, bestConsistent: boolean | undefined, bestKept: number) {
    if (bestConsistent == null) return true;
    if (consistent !== bestConsistent) return consistent;
    return kept > bestKept;
}

/**
 * The segmented path, where a line's height is the tallest segment on it and cannot be predicted from the
 * block's line count. It converges on the block's height instead, one line per pass.
 */
function refineSegmentsToRegion(
    text: NormalisedContentSegment[],
    options: WrapOptions,
    region: FitRegion,
    align: RegionAlign,
    limit: number,
    boxed: boolean
): PreparedSegmentWrap {
    const sourceHeight = measureText(text, options.font).height;
    let height = sourceHeight;
    let lines = 1;
    let result: NormalisedTextOrSegments = text;
    let blockTop = 0;
    let passOptions = options;
    for (let i = 0; i < MAX_REGION_REFINEMENTS; i += 1) {
        const blockHeight = Math.min(height, limit);
        blockTop = blockTopFor(align, blockHeight, region);
        passOptions = {
            ...options,
            lineHeight: height / lines,
            maxHeight: limit,
            maxWidthAt: boxed
                ? () => regionWidthAt(region, blockTop, blockTop + blockHeight)
                : (top, bottom) => regionWidthAt(region, blockTop + top, blockTop + bottom),
        };
        result = wrapTextOrSegments(text, passOptions);
        const next = measureText(result, options.font).height;
        lines = Math.max(1, Math.round(next / (height / lines)));
        if (next === height) break;
        height = next;
    }
    // Segments are centred on the anchor's column, so the block only moves along the bands it was fitted to.
    const fitted = { text: result, offsetX: 0, offsetY: blockTop + Math.min(height, limit) / 2 };
    return { kind: 'segments', text, options, passOptions, region, align, boxed, sourceHeight, fitted };
}

function placeSegmentsInRegion(prepared: PreparedSegmentWrap, overflowPlacement: OverflowPlacement) {
    const { text, options, passOptions, region, align, boxed, sourceHeight, fitted } = prepared;
    if (overflowPlacement === 'none' || !preservesText(options)) return fitted;
    prepared.lostImage ??= lostImageToHeight(text, fitted.text, passOptions);
    // Preserved segments keep their text past the shape as before, so only one that lost an image is laid out past it.
    if (prepared.lostImage) {
        const overflow = wrapOverflowingBlock(
            region,
            align,
            overflowPlacement === 'hang',
            boxed,
            0,
            options.lineHeight ?? cachedTextMeasurer(options.font).lineHeight(),
            sourceHeight,
            (drawn) => [drawn],
            (maxWidthAt) => wrapTextOrSegments(text, { ...options, maxHeight: undefined, maxWidthAt }),
            (wrapped) => measureText(wrapped, options.font).height
        );
        return { text: overflow.text, offsetX: 0, offsetY: overflow.offsetY };
    }
    return fitted;
}

/** Whether `result` dropped an image the same wrap keeps without its height bound; a text-only source is one scan. */
function lostImageToHeight(source: NormalisedContentSegment[], result: NormalisedTextOrSegments, options: WrapOptions) {
    const sourceImages = countImages(source);
    if (sourceImages === 0 || countImages(result) === sourceImages) return false;
    return countImages(wrapTextOrSegments(source, { ...options, maxHeight: undefined })) > countImages(result);
}

function countImages(segments: NormalisedTextOrSegments) {
    if (!isArray(segments)) return 0;
    let count = 0;
    for (const segment of segments) {
        if (segment.type === 'image') count += 1;
    }
    return count;
}

/** Attaches the shape a label is bounded by to its fit policy; see {@link LabelFit.region}. */
export function withFitRegion(fit: LabelFit | undefined, region: FitRegion | undefined): LabelFit | undefined {
    if (fit == null || region == null) return fit;
    return { ...fit, region };
}

/** A fit can bound the text away to nothing, which the placement engine treats as no label at all. */
export function isErased(text: NormalisedTextOrSegments): boolean {
    return isArray(text) ? text.length === 0 : String(text).length === 0;
}

/** Whether `fitted` dropped text or an image of `source`, ignoring the layout and any ellipsis. */
export function lostContent(source: NormalisedTextOrSegments, fitted: NormalisedTextOrSegments) {
    return keptCharacters(fitted) < keptCharacters(source) || countImages(fitted) < countImages(source);
}

/** Characters of `text` that survived a fit, ignoring the layout and the ellipsis marking the loss. */
export function keptCharacters(text: NormalisedTextOrSegments): number {
    if (!isArray(text)) return survivingCharacters(toTextString(text));
    let kept = 0;
    for (const segment of text) {
        if (segment.type !== 'image') kept += survivingCharacters(toTextString(segment.text));
    }
    return kept;
}

/** {@link keptCharacters} plus one per image, so an image-only label scores as content. */
export function keptContent(text: NormalisedTextOrSegments): number {
    if (!isArray(text)) return keptCharacters(text);
    let kept = 0;
    for (const segment of text) {
        kept += segment.type === 'image' ? 1 : survivingCharacters(toTextString(segment.text));
    }
    return kept;
}

/**
 * Whether a fitted label still shows a character, ignoring the ellipsis and whitespace it can be reduced
 * to. A budget too narrow for any real character leaves a bare `…`, which reads as an artefact rather than
 * a label, so callers shrinking a budget treat that as erased.
 */
export function hasRealChars(text: NormalisedTextOrSegments): boolean {
    if (!isArray(text)) return survivingCharacters(toTextString(text)) > 0;
    for (const segment of text) {
        if (segment.type !== 'image' && survivingCharacters(toTextString(segment.text)) > 0) return true;
    }
    return false;
}

/** Whether a fitted label still shows a character or an image; see {@link hasRealChars}. */
export function showsContent(text: NormalisedTextOrSegments): boolean {
    if (!isArray(text)) return survivingCharacters(toTextString(text)) > 0;
    for (const segment of text) {
        if (segment.type === 'image' || survivingCharacters(toTextString(segment.text)) > 0) return true;
    }
    return false;
}

/**
 * Fits `text` to `fit`, falling back to `fitOverflow` when that leaves nothing to draw. An erased label is
 * dropped by the placement engine, so one that must always show overflows its bound rather than vanishing.
 */
export function fitLabelTextOrOverflow(
    text: NormalisedTextOrSegments,
    fit: LabelFit | undefined,
    fitOverflow: LabelFit | undefined,
    font: FontOptions
): NormalisedTextOrSegments {
    const fitted = fitLabelText(text, fit, font);
    if (fitOverflow == null || !isErased(fitted) || isErased(text)) return fitted;
    return fitLabelText(text, fitOverflow, font);
}

/** A label's fitted text, with the reduced font size it was fitted at when {@link LabelFit.minimumFontSize} applied. */
export interface AutoSizedLabelText {
    readonly text: NormalisedTextOrSegments;
    /** Reduced font size the text fits at; `undefined` when the configured size was kept. */
    readonly fontSize?: number;
}

/** `font` at `fontSize`, or `font` itself when the size is unchanged. A `lineHeight` keeps its proportion to the size. */
export function fontWithSize(font: FontOptions, fontSize: number | undefined): FontOptions {
    if (fontSize == null || fontSize === font.fontSize) return font;
    const { fontStyle, fontWeight, fontFamily } = font;
    const sized: FontOptions = { fontSize, fontStyle, fontWeight, fontFamily };
    const lineHeight = lineHeightAtSize(font, fontSize);
    if (lineHeight != null) sized.lineHeight = lineHeight;
    return sized;
}

/** The line height `font` is drawn at, as passed to an `itemStyler`. */
export function drawnLineHeight(font: FontOptions): number {
    return font.lineHeight ?? cachedTextMeasurer(font).lineHeight();
}

/**
 * Reconciles an `itemStyler` result with `font`: a natural line height echoed back stays unset, and a restyled
 * `fontSize` without a `lineHeight` of its own (unset or echoed) keeps a set line height in proportion.
 */
export function stylerLineHeightOverrides<T extends { fontSize?: number; lineHeight?: number }>(
    result: T,
    font: FontOptions,
    paramLineHeight: number
): T {
    if (font.lineHeight == null) {
        return result.lineHeight === paramLineHeight ? { ...result, lineHeight: undefined } : result;
    }
    const echoed = result.lineHeight == null || result.lineHeight === paramLineHeight;
    if (echoed && result.fontSize != null) {
        return { ...result, lineHeight: lineHeightAtSize(font, result.fontSize) };
    }
    return result;
}

/**
 * The size an auto-sizing search may shrink to. Validation rejects a minimum above the configured
 * size, but an `itemStyler` resolves its size per datum, downstream of that check.
 */
export function resolveMinimumFontSize(minimumFontSize: number | undefined, fontSize: number): number {
    return minimumFontSize == null ? fontSize : Math.min(minimumFontSize, fontSize);
}

/**
 * Largest of `steps` candidates that `probe` accepts, smallest-first so index `0` is the floor.
 * Bisects, so a candidate that fits must imply every smaller one does.
 */
export function findLargestFittingStep<T>(steps: number, probe: (index: number) => T | undefined): T | undefined {
    const top = steps - 1;
    if (top < 0) return undefined;
    // Most labels need no reduction at all, so the configured size earns a probe before the bisection.
    return probe(top) ?? findMaxValue(0, top - 1, probe);
}

/**
 * The size ladder between two bounds, smallest-first so index `0` is the floor: both bounds exactly, and
 * every whole size strictly between them. Returns the step count and the size at each index.
 */
function fontSizeLadder(minimumFontSize: number, fontSize: number) {
    // First whole size strictly inside the range at either end, so neither bound is probed twice.
    const lowest = Math.floor(minimumFontSize) === minimumFontSize ? minimumFontSize + 1 : Math.ceil(minimumFontSize);
    const highest = Math.ceil(fontSize) === fontSize ? fontSize - 1 : Math.floor(fontSize);
    const steps = 2 + Math.max(0, highest - lowest + 1);
    const sizeAt = (index: number) => {
        if (index === 0) return minimumFontSize;
        return index === steps - 1 ? fontSize : lowest + index - 1;
    };
    return { steps, sizeAt };
}

/**
 * Largest font size between `minimumFontSize` and `fontSize` that `probe` accepts. Only the minimum
 * is probed with `atFloor` set, so a label shrinks as far as it can before its overflow strategy may
 * truncate or hide it. Sizes between the bounds are whole, but both bounds are probed exactly.
 */
export function findLargestFittingFontSize<T>(
    minimumFontSize: number,
    fontSize: number,
    probe: (fontSize: number, atFloor: boolean) => T | undefined
): T | undefined {
    if (minimumFontSize >= fontSize) return probe(fontSize, true);
    const { steps, sizeAt } = fontSizeLadder(minimumFontSize, fontSize);
    return findLargestFittingStep(steps, (index) => probe(sizeAt(index), index === 0));
}

/**
 * {@link findLargestFittingFontSize} over the same ladder, but scanning down from `fontSize` instead of
 * bisecting. For a predicate that is not monotonic in the font size — collision clearance, where a smaller
 * size can reflow the text into a box wider than the one it replaces — a bisection can step past the
 * largest accepted size, so the scan is the only search that honours the contract.
 */
export function findLargestFontSizeDescending<T>(
    minimumFontSize: number,
    fontSize: number,
    probe: (fontSize: number, atFloor: boolean) => T | undefined
): T | undefined {
    if (minimumFontSize >= fontSize) return probe(fontSize, true);
    const { steps, sizeAt } = fontSizeLadder(minimumFontSize, fontSize);
    for (let index = steps - 1; index >= 0; index--) {
        const found = probe(sizeAt(index), index === 0);
        if (found !== undefined) return found;
    }
    return undefined;
}

/** The sizes a label's text can be drawn between: its configured size, down to the size it may shrink to. */
interface FontSizeRange {
    readonly min: number;
    readonly max: number;
}

function fontSizeRange(fontSize: number, minimumFontSize: number | undefined): FontSizeRange {
    return { min: resolveMinimumFontSize(minimumFontSize, fontSize), max: fontSize };
}

function sizeAtRatio(range: FontSizeRange, ratio: number): number {
    return ratio === 1 ? range.max : range.min + (range.max - range.min) * ratio;
}

/** A segment's own range, falling back to the label's size and minimum as any other font option does. */
function segmentFontSizeRange(
    segment: NormalisedTextSegment,
    minimumFontSize: number | undefined,
    font: FontOptions
): FontSizeRange {
    return fontSizeRange(segment.fontSize ?? font.fontSize, segment.minimumFontSize ?? minimumFontSize);
}

function hasOwnMinimumFontSize(segment: NormalisedContentSegment): boolean {
    return segment.type !== 'image' && segment.minimumFontSize != null;
}

/**
 * The range the auto-size search steps through, or `undefined` when nothing in the label can shrink. The
 * search steps in whole sizes, so the widest-shrinking range drives it and gives it the most steps to fit on.
 */
function autoSizeDriver(text: NormalisedTextOrSegments, fit: LabelFit, font: FontOptions): FontSizeRange | undefined {
    const { minimumFontSize, maxWidth, maxHeight, region, rotated } = fit;
    if (maxWidth == null && maxHeight == null && region == null && rotated == null) return undefined;
    if (minimumFontSize == null && !(isArray(text) && text.some(hasOwnMinimumFontSize))) return undefined;

    let driver = fontSizeRange(font.fontSize, minimumFontSize);
    if (isArray(text)) {
        for (const segment of text) {
            if (segment.type === 'image') continue;
            const range = segmentFontSizeRange(segment, minimumFontSize, font);
            if (range.max - range.min > driver.max - driver.min) driver = range;
        }
    }
    return driver.max > driver.min ? driver : undefined;
}

/**
 * `text` and its base font size at `ratio` of the way from every minimum font size to every configured one, so
 * a segment holds its place in the label's hierarchy at every step of a shrink. Image boxes keep their pixel
 * size — an overflowing image is dropped by its own overflow strategy, not shrunk.
 */
export function labelTextAtShrinkRatio(
    text: NormalisedTextOrSegments,
    minimumFontSize: number | undefined,
    font: FontOptions,
    ratio: number
): { text: NormalisedTextOrSegments; fontSize: number } {
    const fontSize = sizeAtRatio(fontSizeRange(font.fontSize, minimumFontSize), ratio);
    if (!isArray(text)) return { text, fontSize };

    const sized = text.map((segment) => {
        if (segment.type === 'image') return segment;
        // A segment that overrides neither bound is drawn at the base size, which is already at `ratio`.
        if (segment.fontSize == null && segment.minimumFontSize == null) {
            if (segment.lineHeight == null) return segment;
            return { ...segment, lineHeight: (segment.lineHeight * fontSize) / font.fontSize };
        }
        const range = segmentFontSizeRange(segment, minimumFontSize, font);
        const segmentSize = sizeAtRatio(range, ratio);
        return {
            ...segment,
            fontSize: segmentSize,
            lineHeight: segment.lineHeight == null ? undefined : (segment.lineHeight * segmentSize) / range.max,
        };
    });
    return { text: sized, fontSize };
}

/**
 * Fits a label's text at the largest size between {@link LabelFit.minimumFontSize} and `font.fontSize` that
 * holds it whole; only at the minimum may the configured overflow strategy truncate or hide, so a label
 * always shrinks before it ellipsises or vanishes.
 */
export function fitLabelTextAutoSize(
    text: NormalisedTextOrSegments,
    fit: LabelFit | undefined,
    font: FontOptions
): AutoSizedLabelText {
    const { text: fitted, fontSize } = fitLabelTextToRegionAutoSize(text, fit, font, true);
    return { text: fitted, fontSize };
}

/**
 * {@link fitLabelTextAutoSize} for a caller that refits the same plain-text labels over its lifetime, as an axis
 * does for each tick candidate and rotation on every layout. Region fits and rich text are not cached.
 */
export class LabelFitCache {
    // Kept per measurer, so a font load that replaces the measurers drops the fits made with the old ones.
    private readonly fitsByMeasurer = new WeakMap<object, Map<string, AutoSizedLabelText>>();

    fit(text: NormalisedTextOrSegments, fit: LabelFit | undefined, font: FontOptions): AutoSizedLabelText {
        if (typeof text !== 'string' || fit == null || fit.region != null) return fitLabelTextAutoSize(text, fit, font);
        const measurer = cachedTextMeasurer(font);
        let fits = this.fitsByMeasurer.get(measurer);
        if (fits == null) {
            fits = new Map();
            this.fitsByMeasurer.set(measurer, fits);
        }
        const key = labelFitKey(text, fit, font.lineHeight);
        let fitted = fits.get(key);
        if (fitted == null) {
            if (fits.size >= MAX_CACHED_FITS) fits.clear();
            fitted = fitLabelTextAutoSize(text, fit, font);
            fits.set(key, fitted);
        }
        return fitted;
    }
}

const MAX_CACHED_FITS = 5_000;

// Every `LabelFit` and `TurnedBounds` field must be in the key below or excluded here, or `labelFitKey` fails
// to compile. `region` fits are not cached, and `regionAlign` is read only with a region.
type UnkeyedFitField = Exclude<keyof LabelFit, KeyedFitField | 'region' | 'regionAlign'>;
type UnkeyedTurnedField = Exclude<keyof TurnedBounds, 'rotation' | 'width' | 'height'>;
type KeyedFitField =
    | 'maxWidth'
    | 'maxHeight'
    | 'wrapping'
    | 'overflowStrategy'
    | 'minimumFontSize'
    | 'boxed'
    | 'clipLineBreaks'
    | 'hideOverflowingEllipsis'
    | 'rotated';

function labelFitKey(
    text: string,
    fit: [UnkeyedFitField, UnkeyedTurnedField] extends [never, never] ? LabelFit : never,
    lineHeight: number | undefined
) {
    const { rotated } = fit;
    return `${lineHeight}|${fit.maxWidth}|${fit.maxHeight}|${fit.wrapping}|${fit.overflowStrategy}|${fit.minimumFontSize}|${fit.boxed}|${fit.clipLineBreaks}|${fit.hideOverflowingEllipsis}|${rotated?.rotation}|${rotated?.width}|${rotated?.height}|${text}`;
}

/** A region-fitted label that may also have shrunk: {@link FittedRegionText} with {@link AutoSizedLabelText.fontSize}. */
export interface AutoSizedRegionText extends FittedRegionText {
    readonly fontSize?: number;
}

/**
 * {@link fitLabelTextAutoSize} for a caller that can place the label as well as write it, as
 * {@link fitLabelTextToRegion} is to {@link fitLabelText}: the offset each candidate size was fitted at
 * comes back with the text that fits.
 */
export function fitLabelTextToRegionAutoSize(
    text: NormalisedTextOrSegments,
    fit: LabelFit | undefined,
    font: FontOptions,
    anchored = false
): AutoSizedRegionText {
    const driver = fit == null ? undefined : autoSizeDriver(text, fit, font);
    if (fit == null || driver == null) return fitLabelTextToRegion(text, fit, font, anchored);
    const { minimumFontSize } = fit;
    // Above the floor the text must fit whole; 'hide' erases it otherwise so the search steps down.
    const wholeTextFit: LabelFit = { ...fit, overflowStrategy: 'hide' };
    const found = findLargestFittingFontSize<AutoSizedRegionText>(driver.min, driver.max, (driverSize, atFloor) => {
        const ratio = (driverSize - driver.min) / (driver.max - driver.min);
        const sized = labelTextAtShrinkRatio(text, minimumFontSize, font, ratio);
        const fitted = fitLabelTextToRegion(
            sized.text,
            atFloor ? fit : wholeTextFit,
            fontWithSize(font, sized.fontSize),
            anchored
        );
        if (isErased(fitted.text)) return undefined;
        return { ...fitted, fontSize: sized.fontSize === font.fontSize ? undefined : sized.fontSize };
    });
    // Not even the floor holds anything, so the label is whatever its overflow strategy leaves: nothing.
    if (found) return found;
    const floor = labelTextAtShrinkRatio(text, minimumFontSize, font, 0);
    return fitLabelTextToRegion(floor.text, fit, fontWithSize(font, floor.fontSize), anchored);
}

/** {@link fitLabelTextAutoSize} with the never-erase fallback of {@link fitLabelTextOrOverflow}. */
export function fitLabelTextOrOverflowAutoSize(
    text: NormalisedTextOrSegments,
    fit: LabelFit | undefined,
    fitOverflow: LabelFit | undefined,
    font: FontOptions
): AutoSizedLabelText {
    const fitted = fitLabelTextAutoSize(text, fit, font);
    if (fitOverflow == null || !isErased(fitted.text) || isErased(text)) return fitted;
    return fitLabelTextAutoSize(text, fitOverflow, font);
}

export function wrapLines(text: string, options: WrapOptions) {
    return textWrap(text, options);
}

/**
 * How many leading `graphemes` fit `maxWidth` once `draw` turns them into the string that is drawn. Summed
 * grapheme widths only guess the count; measuring the drawn string decides it.
 */
function fittingGraphemeCount(
    graphemes: readonly string[],
    measurer: ITextMeasurer,
    maxWidth: number,
    draw?: (prefix: string) => string,
    // OPTIMIZATION: the row is fitted from `start` without slicing the remainder, so the walk stays O(row).
    start = 0
): number {
    // OPTIMIZATION: cached grapheme widths land the guess within a step or two of the measured answer.
    let count = 0;
    let estimate = draw ? measurer.textWidth(draw('')) : 0;
    for (let i = start; i < graphemes.length; i++) {
        estimate += measurer.textWidth(graphemes[i]);
        if (estimate > maxWidth) break;
        count += 1;
    }
    const fits = (n: number) => {
        if (n === 0) return true;
        const prefix = graphemes.slice(start, start + n).join('');
        return measurer.textWidth(draw ? draw(prefix) : prefix) <= maxWidth;
    };
    return largestFitting(count, graphemes.length - start, fits);
}

/**
 * The largest count up to `max` that `fits`, which must hold for 0 and stop holding past some count. Searching
 * away from `guess` in doubling strides, then bisecting, costs O(log n) probes however far off the guess is.
 */
function largestFitting(guess: number, max: number, fits: (count: number) => boolean): number {
    let fit = guess;
    let miss = guess;
    let step = 1;
    if (guess < max && fits(guess + 1)) {
        fit = guess + 1;
        miss = max + 1;
        while (fit < max) {
            const probe = Math.min(fit + step, max);
            if (!fits(probe)) {
                miss = probe;
                break;
            }
            fit = probe;
            step *= 2;
        }
    } else {
        while (!fits(fit)) {
            miss = fit;
            fit = Math.max(fit - step, 0);
            step *= 2;
        }
    }
    while (miss - fit > 1) {
        const mid = (fit + miss) >> 1;
        if (fits(mid)) fit = mid;
        else miss = mid;
    }
    return fit;
}

export function truncateLine(text: string, measurer: ITextMeasurer, maxWidth: number, ellipsisForce?: boolean) {
    if (text === '') return ellipsisForce ? EllipsisChar : text;
    const whole = ellipsisForce ? appendEllipsis(text) : text;
    if (measurer.textWidth(whole) <= maxWidth) return whole;

    const graphemes = graphemeSegments(text);
    const drawTruncated = (prefix: string) => appendEllipsis(prefix.trimEnd());
    const count = fittingGraphemeCount(graphemes, measurer, maxWidth, drawTruncated);
    return drawTruncated(graphemes.slice(0, count).join(''));
}

/** `breaksOut`, when given, receives the break spaces consumed ahead of each line; see `breaksBefore`. */
function textWrap(text: string, options: WrapOptions, widthOffset = 0, blockTop = 0, breaksOut?: string[]) {
    const lines: string[] = text.split(LineSplitter);
    const measurer = cachedTextMeasurer(options.font);
    const result: string[] = [];
    const preserveText = preservesText(options);
    // A shape-bounded label narrows per line, so every width test below asks for the line being built.
    // Lines are uniform height here: one font per call, with segments driving their own offset in.
    const lineHeight = options.maxWidthAt == null ? 0 : (options.lineHeight ?? measurer.lineHeight());
    // OPTIMIZATION: a row's width is asked for several times while it is built, and a shape answers it the same.
    let widthRow = -1;
    let rowWidth = 0;
    const maxWidth = () => {
        if (result.length !== widthRow) {
            const top = blockTop + result.length * lineHeight;
            rowWidth = lineMaxWidth(options, top, top + lineHeight);
            widthRow = result.length;
        }
        return rowWidth;
    };

    if (options.textWrap === 'never') {
        if (preserveText) {
            return lines.map(trimBreakSpacesEnd);
        }
        for (const line of lines) {
            const truncatedLine = truncateLine(
                trimBreakSpacesEnd(line),
                measurer,
                Math.max(0, maxWidth() - widthOffset)
            );
            if (truncatedLine === '') break;
            result.push(truncatedLine);
            widthOffset = 0;
        }
        if (firstLineOverflows(result, measurer, options)) return [];
        const clipped = options.clipLineBreaks ? clipLines(result, measurer, options) : result;
        markLostText(clipped, text, measurer, options, blockTop, lineHeight);
        return shouldHideOverflow(clipped, options, text) ? [] : clipped;
    }

    const wrapHyphenate = options.textWrap === 'hyphenate';
    const wrapOnSpace = options.textWrap == null || options.textWrap === 'on-space';
    // The break spaces consumed ahead of each line, which moving an orphan back onto it restores.
    const breaksBefore = breaksOut ?? [];

    for (const untrimmedLine of lines) {
        // A separator left by a continuation the wrap dropped must not attach to this source line's first row.
        breaksBefore.length = result.length;
        let line = trimBreakSpacesEnd(untrimmedLine);

        if (line === '') {
            result.push(line);
            continue;
        }

        const breakAtSpace = (breakIndex: number) => {
            const head = line.slice(0, breakIndex);
            const tail = line.slice(breakIndex);
            const kept = trimBreakSpacesEnd(head);
            line = trimBreakSpacesStart(tail);
            result.push(kept);
            breaksBefore[result.length] = head.slice(kept.length) + tail.slice(0, tail.length - line.length);
        };

        // Only the whole line is measured: what remains after a break is fitted by prefix, never measured whole.
        const fitsWhole = measurer.textWidth(line) <= maxWidth() - (result.length === 0 ? widthOffset : 0);
        // OPTIMIZATION: segment this source line once and walk a cursor, not re-segment the remainder per row.
        // `line` stays a suffix of `segBase`, so the consumed count is a subtraction; a mid-grapheme cut rebases.
        let segs: string[] | undefined;
        let segBase = line;
        let segStart = 0;
        let segStartCode = 0;
        while (line !== '' && !fitsWhole) {
            const offset = result.length === 0 ? widthOffset : 0;
            const consumed = segBase.length - line.length;
            while (segs != null && segStartCode < consumed && segStart < segs.length)
                segStartCode += segs[segStart++].length;
            if (segs != null && segStartCode > consumed) {
                // A code-unit trim landed mid-cluster (a combining mark orphaned when its base space was trimmed):
                // re-slice just the split cell so a run of such cuts can't re-segment the whole remainder per row.
                const head = line.slice(0, segStartCode - consumed);
                if (graphemeSegments(head).length === 1) {
                    segs[--segStart] = head;
                    segStartCode = consumed;
                }
            }
            if (segs == null || segStartCode !== consumed) {
                segs = graphemeSegments(line);
                segBase = line;
                segStart = 0;
                segStartCode = 0;
            }
            const graphemes = segs;
            const fitted = fittingGraphemeCount(graphemes, measurer, maxWidth() - offset, undefined, segStart);
            if (segStart + fitted === graphemes.length) break;

            // The first grapheme that does not fit, and the last space at or before it.
            let charOffset = 0;
            let lastSpaceIndex = 0;
            for (let g = 0; g <= fitted; g++) {
                if (isBreakSpace(graphemes[segStart + g])) lastSpaceIndex = charOffset;
                if (g < fitted) charOffset += graphemes[segStart + g].length;
            }

            if (fitted === 0) {
                if (!preserveText) {
                    line = '';
                }
                break;
            }

            if (preserveText && wrapOnSpace) {
                // A word with no space to break at overhangs whole rather than being cut short.
                const breakIndex = lastSpaceIndex === 0 ? indexOfBreakSpace(line, 1) : lastSpaceIndex;
                if (breakIndex < 1) break;
                breakAtSpace(breakIndex);
                continue;
            }

            if (lastSpaceIndex !== 0) {
                const nextWord = getWordAt(line, lastSpaceIndex + 1);
                const textWidth = measurer.textWidth(nextWord);

                if (textWidth <= maxWidth()) {
                    breakAtSpace(lastSpaceIndex);
                    continue;
                } else if (wrapOnSpace) {
                    // The word that did not fit lands on the line below, whose width a shape-bounded
                    // label narrows band by band, so that is the width it answers to.
                    breakAtSpace(lastSpaceIndex);
                    const remainderWidth = maxWidth();
                    result.push(
                        measurer.textWidth(line) <= remainderWidth
                            ? line
                            : truncateLine(line, measurer, remainderWidth, true)
                    );
                }
            } else if (wrapOnSpace) {
                const newLine = truncateLine(line, measurer, maxWidth() - offset, true);
                if (newLine !== '') {
                    result.push(newLine);
                }
            }

            if (wrapOnSpace) {
                line = '';
                break;
            }

            const postfix = wrapHyphenate ? '-' : '';
            const fittedText = trimBreakSpacesEnd(line.slice(0, charOffset));
            const headText = trimBreakSpacesStart(fittedText);
            const head = graphemeSegments(headText);
            const drawBroken = (prefix: string) => preserveArabicJoining(trimBreakSpacesEnd(prefix)) + postfix;
            const kept = fittingGraphemeCount(head, measurer, maxWidth() - offset, drawBroken);
            const newLine = trimBreakSpacesEnd(head.slice(0, kept).join(''));

            if (newLine !== '' && newLine !== TrimEdgeGuard) {
                result.push(drawBroken(newLine));
            } else {
                if (!preserveText) {
                    line = '';
                }
                break;
            }

            line = trimBreakSpacesStart(line.slice(fittedText.length - headText.length + newLine.length));
        }

        if (line !== '') {
            result.push(line);
        }
    }

    const clippedResult = clipLines(result, measurer, options, breaksBefore);
    markLostText(clippedResult, text, measurer, options, blockTop, lineHeight);
    return settleOrphan(clippedResult, breaksBefore, measurer, options, text, clippedResult !== result);
}

/** The drawn `lines` once their orphan is settled, or none when `'hide'` drops the label. */
function settleOrphan(
    lines: string[],
    breaksBefore: string[],
    measurer: ITextMeasurer,
    options: WrapOptions,
    text: string,
    clipped: boolean
) {
    if (options.orphansByBlock) {
        const split = ellipsisOrphanSplit(lines, breaksBefore, measurer, options);
        return shouldHideOverflow(lines, options, text, split) ? [] : lines;
    }
    // After every cut, so the lines it balances are the ones drawn, ellipsis included.
    avoidOrphans(lines, breaksBefore, measurer, options, clipped);
    return shouldHideOverflow(lines, options, text) ? [] : lines;
}

function getWordAt(text: string, position: number) {
    const nextSpaceIndex = indexOfBreakSpace(text, position);
    return nextSpaceIndex === -1 ? text.slice(position) : text.slice(position, nextSpaceIndex);
}

const NO_SOFT_BREAKS: readonly (string | undefined)[] = [];

/** `breaksBefore[i]` is the break space wrapping consumed ahead of line `i`, unset after an explicit or mid-word break. */
export function clipLines(
    lines: string[],
    measurer: ITextMeasurer,
    options: WrapOptions,
    breaksBefore: readonly (string | undefined)[] = NO_SOFT_BREAKS
) {
    if (!isFiniteNumber(options.maxHeight)) {
        return lines;
    }

    // OPTIMIZATION: an explicit line height is the spacing the text is drawn with, so it fits unmeasured.
    const measured = options.lineHeight == null ? measurer.measureLines(lines) : undefined;
    const totalHeight = measured?.height ?? lines.length * options.lineHeight!;
    if (totalHeight <= options.maxHeight) {
        return lines;
    }

    const lineHeightAt = (i: number) => options.lineHeight ?? measured!.lineMetrics[i].height;

    for (let i = 0, cumulativeHeight = 0; i < lines.length; i++) {
        const lineTop = cumulativeHeight;
        cumulativeHeight += lineHeightAt(i);
        if (cumulativeHeight > options.maxHeight) {
            if (options.overflow === 'hide' || i === 0) return [];
            const clippedResults = lines.slice(0, i);
            const lastLine = clippedResults.pop()!;
            const maxWidth = lineMaxWidth(options, lineTop - lineHeightAt(i - 1), lineTop);
            if (isTextTruncated(lastLine)) return clippedResults.concat(lastLine);
            // OPTIMIZATION: unmeasured lines are measured only as the refill reaches them, bounded by maxWidth.
            let refilled = lastLine;
            let width = measured?.lineMetrics[i - 1].width ?? measurer.textWidth(lastLine);
            for (let j = i; j < lines.length && width <= maxWidth && rejoinsBreak(breaksBefore[j]); j++) {
                // A line the wrap ellipsised for a narrower band ends the refill, its ellipsis redrawn once.
                if (isTextTruncated(lines[j])) {
                    refilled += breaksBefore[j] + lines[j].slice(0, -EllipsisChar.length);
                    break;
                }
                refilled += breaksBefore[j] + lines[j];
                width += measured?.lineMetrics[j].width ?? measurer.textWidth(lines[j]);
            }
            return clippedResults.concat(truncateLine(refilled, measurer, maxWidth, true));
        }
    }

    return lines;
}

/** Width the last of `lines` may use, its top found by stacking the heights of those above it. */
function lastLineBandWidth(options: WrapOptions, lines: { height: number }[], lineHeight?: number) {
    let top = 0;
    for (let i = 0; i < lines.length - 1; i += 1) {
        top += lineHeight ?? lines[i].height;
    }
    return lineMaxWidth(options, top, top + (lineHeight ?? lines.at(-1)!.height));
}

function lastLineMaxWidth(lines: string[], measurer: ITextMeasurer, options: WrapOptions) {
    return lastLineBandWidth(options, measurer.measureLines(lines).lineMetrics, options.lineHeight);
}

const PREV_LINE = 0;
const LAST_LINE = 1;
type OrphanLine = typeof PREV_LINE | typeof LAST_LINE;

/** The second-last and last lines the orphan rule reads, whether held as strings or as segments. */
interface OrphanLines {
    /** Offset of the first, or `fromEnd` the last, break space in `[lo, hi)` of `line`, or -1. */
    findBreak(line: OrphanLine, lo: number, hi: number, fromEnd: boolean): number;
    graphemes(line: OrphanLine, lo: number, hi: number): number;
}

/**
 * Where `[0, prevTo)` of the second-last line breaks before the word that a one-word `[lastFrom, lastTo)` last
 * line takes from it, or -1 when it takes none. Each side's `edges` count as graphemes of that line.
 */
function orphanWordSplit(
    lines: OrphanLines,
    prevTo: number,
    lastFrom: number,
    lastTo: number,
    prevEdges: number,
    lastEdges: number
) {
    if (lines.findBreak(LAST_LINE, lastFrom, lastTo, false) !== -1) return -1;
    const split = lines.findBreak(PREV_LINE, 0, prevTo, true);
    // With a single break space, moving the second word would leave the first alone above.
    if (split === -1 || split === lines.findBreak(PREV_LINE, 0, prevTo, false)) return -1;
    const prevGraphemes = lines.graphemes(PREV_LINE, 0, prevTo) + prevEdges;
    return prevGraphemes < lines.graphemes(LAST_LINE, lastFrom, lastTo) + lastEdges ? -1 : split;
}

const stringOrphanLines = {
    prev: '',
    last: '',
    findBreak(line: OrphanLine, lo: number, hi: number, fromEnd: boolean) {
        const text = line === PREV_LINE ? this.prev : this.last;
        if (fromEnd) {
            for (let i = hi - 1; i >= lo; i--) {
                if (isBreakSpace(text[i])) return i;
            }
            return -1;
        }
        for (let i = lo; i < hi; i++) {
            if (isBreakSpace(text[i])) return i;
        }
        return -1;
    },
    graphemes(line: OrphanLine, lo: number, hi: number) {
        const text = line === PREV_LINE ? this.prev : this.last;
        return graphemeSegments(lo === 0 && hi === text.length ? text : text.slice(lo, hi)).length;
    },
};

/** {@link orphanWordSplit} for whole string lines. */
function orphanSplit(prev: string, last: string) {
    stringOrphanLines.prev = prev;
    stringOrphanLines.last = last;
    const split = orphanWordSplit(stringOrphanLines, prev.length, 0, last.length, 0, 0);
    stringOrphanLines.prev = '';
    stringOrphanLines.last = '';
    return split;
}

/** {@link orphanSplit} for the last two `lines`, when the wrap broke them at a space and the last line still fits. */
function orphanMoveSplit(lines: string[], breaksBefore: string[], measurer: ITextMeasurer, options: WrapOptions) {
    if (options.avoidOrphans === false || lines.length < 2 || breaksBefore[lines.length - 1] == null) return -1;
    const split = orphanSplit(lines.at(-2)!, lines.at(-1)!);
    if (split === -1) return -1;
    const maxWidth = options.maxWidthAt == null ? options.maxWidth : lastLineMaxWidth(lines, measurer, options);
    // Measured as it will be drawn, joining space included: a line that reads as fitting without it
    // overruns its width by a space, which a shape-bounded label pays for by being hidden whole.
    return measurer.textWidth(joinOrphan(lines, breaksBefore, split)) <= maxWidth ? split : -1;
}

function joinOrphan(lines: string[], breaksBefore: string[], split: number) {
    const { length } = lines;
    return lines[length - 2].slice(split + 1) + breaksBefore[length - 1] + lines[length - 1];
}

/** `clipped` when the block was cut: a last line the cut left as a bare ellipsis carries no word to keep company. */
function avoidOrphans(
    lines: string[],
    breaksBefore: string[],
    measurer: ITextMeasurer,
    options: WrapOptions,
    clipped = false
) {
    if (clipped && lines.at(-1) === EllipsisChar) return;
    const split = orphanMoveSplit(lines, breaksBefore, measurer, options);
    if (split === -1) return;
    const { length } = lines;
    lines[length - 1] = joinOrphan(lines, breaksBefore, split);
    lines[length - 2] = trimBreakSpacesEnd(lines[length - 2].slice(0, split));
}

/** Index of the first of `lines` ending in an ellipsis, the second-last judged as a move at `split` leaves it. */
function firstTruncatedLine(lines: string[], split: number) {
    const moved = split === -1 ? -1 : lines.length - 2;
    for (let i = 0; i < lines.length; i++) {
        if (isTextTruncated(i === moved ? trimBreakSpacesEnd(lines[i].slice(0, split)) : lines[i])) return i;
    }
    return -1;
}

/** {@link orphanMoveSplit} where moving the orphan can change which line ends in an ellipsis, else -1. */
function ellipsisOrphanSplit(lines: string[], breaksBefore: string[], measurer: ITextMeasurer, options: WrapOptions) {
    if (options.textWrap === 'never' || lines.length < 2 || !lines.at(-2)!.includes(EllipsisChar)) return -1;
    return orphanMoveSplit(lines, breaksBefore, measurer, options);
}

/** The lines a segment's fit drew, recorded as it fits them for the block's orphan pass to read. */
interface FitLines {
    /** By line index, the break a line follows: consumed spaces, EXPLICIT_BREAK, EDGE_BREAK, or unset mid-word. */
    breaks: (string | undefined)[];
    /** The fit's measured lines, when its measuring left them. */
    metrics: SegmentsLineMetrics[] | undefined;
    /** Whether the fit cut the text short. */
    clipped: boolean;
}

const EXPLICIT_BREAK = '\n';
const EDGE_BREAK = '';
// Reused by every wrapTextSegments call, which passes them down explicitly: one per group, one for the last run.
const groupFitLines: FitLines = { breaks: [], metrics: undefined, clipped: false };
const runFitLines: FitLines = { breaks: [], metrics: undefined, clipped: false };
const segmentWrapBreaks: string[] = [];
const TRUNCATED_LINE_END = `${EllipsisChar}\n`;

/** Drops a segment's `lines`, wrapped at `breaks`, after the first ending in an ellipsis; returns whether one does. */
function cutAtDrawnEllipsis(lines: string[], breaks: string[], measurer: ITextMeasurer, options: WrapOptions) {
    const split = ellipsisOrphanSplit(lines, breaks, measurer, options);
    const index = firstTruncatedLine(lines, split);
    if (index === -1) return false;
    // Cut where the ellipsis is drawn: on the second-last line, that is with its orphan moved off it.
    if (index === lines.length - 2 && split !== -1) lines[index] = trimBreakSpacesEnd(lines[index].slice(0, split));
    lines.length = index + 1;
    return true;
}

function resetFitLines(lines: FitLines) {
    // Index 0 stands for the first line, which follows no break.
    lines.breaks.length = 1;
    lines.breaks[0] = undefined;
    lines.metrics = undefined;
    lines.clipped = false;
}

function breakFitLineAfterLast(lines: FitLines, result: MeasuredSegment[], font: FontOptions, kind: string) {
    if (appendLineBreak(result, font)) lines.breaks.push(kind);
}

/** Whether a `'hide'` run from `start` has a wrapped line, or an `orphanEllipsis` one, ending in an ellipsis. */
function hidesWrappedEllipsis(
    segments: MeasuredSegment[],
    start: number,
    options: WrapOptions,
    lines: FitLines,
    orphanEllipsis: boolean
) {
    if (options.overflow !== 'hide') return false;
    // A move that ends a line in an ellipsis hides the label, as plain text does.
    if (orphanEllipsis) return true;
    for (let i = start, line = 0; i < segments.length; i++) {
        const segment = segments[i];
        if (!endsLine(segment)) continue;
        const kind = lines.breaks[++line];
        if (kind !== EXPLICIT_BREAK && kind !== EDGE_BREAK && segment.text.endsWith(TRUNCATED_LINE_END)) return true;
    }
    return false;
}

/** The orphan move under consideration, as offsets into the second-last line's text from `wordStart`. */
const orphanMove = {
    wordStart: 0,
    lastStart: 0,
    keptEnd: 0,
    movedFrom: 0,
    movedEnd: 0,
    joiner: '',
    /** Whether the moved word's last piece joins the last line's first segment, as one segment wraps. */
    merges: false,
    built: false,
};
const keptPieces: MeasuredSegment[] = [];
const movedPieces: MeasuredSegment[] = [];

/** {@link avoidOrphans} for the run of segments from `start`; returns whether the line left ends in an ellipsis. */
function avoidSegmentOrphans(segments: MeasuredSegment[], start: number, options: WrapOptions, lines: FitLines) {
    if (options.avoidOrphans === false || options.textWrap === 'never') return false;
    const end = segments.length;
    if (end <= start || endsLine(segments[end - 1])) return false;
    const lastStart = lineStartBefore(segments, start, end);
    if (lastStart === start) return false;
    const lastLine = lineBreakCount(segments, start, lastStart);
    const kind = lines.breaks[lastLine];
    // Only a break the wrap made is undone: the source's own line breaks stand.
    if (kind == null || kind === EXPLICIT_BREAK || afterLastImage(segments, lastStart, end) !== lastStart) return false;
    const prevStart = lineStartBefore(segments, start, lastStart);
    // Text that starts a segment carried an edge into the rule as one more grapheme.
    const prevKind = lastLine > 1 ? lines.breaks[lastLine - 1] : EDGE_BREAK;
    const prevOpens = prevKind === EDGE_BREAK || prevKind === EXPLICIT_BREAK;
    if (!planOrphanMove(segments, prevStart, lastStart, end, kind, prevOpens, lines.clipped)) return false;

    orphanMove.built = false;
    const fits = orphanMoveFits(segments, start, prevStart, options, lines.metrics);
    if (fits && !orphanMove.built) buildOrphanPieces(segments);
    let endsTruncated = false;
    if (fits) {
        const keptLast = keptPieces.at(-1) as MeasuredTextSegment;
        endsTruncated = keptLast.text.endsWith(TRUNCATED_LINE_END);
        const { wordStart, merges } = orphanMove;
        segments.splice(wordStart, lastStart - wordStart + (merges ? 1 : 0), ...keptPieces, ...movedPieces);
    }
    keptPieces.length = 0;
    movedPieces.length = 0;
    return endsTruncated;
}

/** Sets `orphanMove` to the word that the one-word last line, after a `kind` break, takes; false when it takes none. */
function planOrphanMove(
    segments: MeasuredSegment[],
    prevStart: number,
    lastStart: number,
    end: number,
    kind: string,
    prevOpens: boolean,
    clipped: boolean
) {
    const lastLength = lineRangeLength(segments, lastStart, end);
    // Space opening the last line is a segment's edge, so the gap it wrapped at.
    const lastFrom = findInLine(segments, lastStart, end, 0, lastLength, false);
    if (lastFrom === -1) return false;
    if (clipped && lastLength - lastFrom === 1 && lineCharAt(segments, lastStart, lastFrom) === EllipsisChar) {
        return false;
    }

    // Words after an inline image are a line of their own for the rule.
    const wordStart = afterLastImage(segments, prevStart, lastStart);
    const prevLength = lineRangeLength(segments, wordStart, lastStart);
    const prevTo = findLastInLine(segments, wordStart, lastStart, 0, prevLength, false) + 1;
    if (kind === EDGE_BREAK && lastFrom === 0 && prevTo === prevLength) return false;
    segmentOrphanLines.segments = segments;
    segmentOrphanLines.prevStart = wordStart;
    segmentOrphanLines.lastStart = lastStart;
    segmentOrphanLines.end = end;
    const opens = prevOpens || wordStart > prevStart ? 1 : 0;
    const split = orphanWordSplit(segmentOrphanLines, prevTo, lastFrom, lastLength, opens, 1);
    segmentOrphanLines.segments = NO_SEGMENTS;
    if (split === -1) return false;

    orphanMove.wordStart = wordStart;
    orphanMove.lastStart = lastStart;
    orphanMove.keptEnd = findLastInLine(segments, wordStart, lastStart, 0, split, false) + 1;
    orphanMove.movedFrom = split + 1;
    // A gap at the end of the line above goes with the word unless the last line opens with its own.
    orphanMove.movedEnd = kind === EDGE_BREAK && lastFrom === 0 ? prevLength : prevTo;
    orphanMove.joiner = kind;
    const lastMoved = segments[lineSegmentAt(segments, wordStart, lastStart, orphanMove.movedEnd - 1)];
    const lastFirst = segments[lastStart];
    orphanMove.merges = lastFirst.type !== 'image' && lastMoved.type !== 'image' && sameStyle(lastMoved, lastFirst);
    return true;
}

const NO_SEGMENTS: MeasuredSegment[] = [];

/** The second-last line as segments `[prevStart, lastStart)` and the last as `[lastStart, end)`. */
const segmentOrphanLines = {
    segments: NO_SEGMENTS,
    prevStart: 0,
    lastStart: 0,
    end: 0,
    findBreak(line: OrphanLine, lo: number, hi: number, fromEnd: boolean) {
        const from = line === PREV_LINE ? this.prevStart : this.lastStart;
        const to = line === PREV_LINE ? this.lastStart : this.end;
        return (fromEnd ? findLastInLine : findInLine)(this.segments, from, to, lo, hi, true);
    },
    graphemes(line: OrphanLine, lo: number, hi: number) {
        const from = line === PREV_LINE ? this.prevStart : this.lastStart;
        const to = line === PREV_LINE ? this.lastStart : this.end;
        return lineGraphemeCount(this.segments, from, to, lo, hi);
    },
};

/** Whether two text segments differ only in their text. */
function sameStyle(a: MeasuredTextSegment, b: MeasuredTextSegment) {
    for (const key in a) {
        if (key !== 'text' && key !== 'textMetrics' && a[key as keyof typeof a] !== b[key as keyof typeof b]) {
            return false;
        }
    }
    for (const key in b) {
        if (!(key in a)) return false;
    }
    return true;
}

/** Whether the run still fits with the word moved, judged from the fitted metrics when no line height changes. */
function orphanMoveFits(
    segments: MeasuredSegment[],
    start: number,
    prevStart: number,
    options: WrapOptions,
    metrics: SegmentsLineMetrics[] | undefined
) {
    if (keepsLineHeights(segments, prevStart)) {
        const width = linesWidth(segments, orphanMove.lastStart, segments.length) + movedWidth(segments);
        if (width > options.maxWidth) return false;
        if (options.maxWidthAt == null) return true;
        metrics ??= measureTextSegments(start === 0 ? segments : segments.slice(start), options.font).lineMetrics;
        return width <= lastLineBandWidth(options, metrics);
    }
    buildOrphanPieces(segments);
    const candidate = segments
        .slice(start, orphanMove.wordStart)
        .concat(keptPieces, movedPieces, segments.slice(orphanMove.lastStart + (orphanMove.merges ? 1 : 0)));
    const { height, lineMetrics } = measureTextSegments(candidate, options.font);
    if (height > (options.maxHeight ?? Infinity)) return false;
    return lineMetrics.at(-1)!.width <= lastLineBandWidth(options, lineMetrics);
}

/** Whether every segment the word comes from matches a segment left on its line and one on the last line. */
function keepsLineHeights(segments: MeasuredSegment[], prevStart: number) {
    const { wordStart, lastStart, movedFrom, movedEnd } = orphanMove;
    for (let i = wordStart, offset = 0; i < lastStart; i++) {
        const segment = segments[i] as MeasuredTextSegment;
        const from = offset;
        offset += lineLength(segment);
        if (offset <= movedFrom || from >= movedEnd) continue;
        if (!keepsOnLineAbove(segments, prevStart, segment)) return false;
        if (!hasSameHeights(segments, lastStart, segments.length, segment)) return false;
    }
    return true;
}

function keepsOnLineAbove(segments: MeasuredSegment[], prevStart: number, like: MeasuredTextSegment) {
    const { wordStart, lastStart, keptEnd } = orphanMove;
    if (hasSameHeights(segments, prevStart, wordStart, like)) return true;
    for (let i = wordStart, offset = 0; i < lastStart && offset < keptEnd; i++) {
        const segment = segments[i] as MeasuredTextSegment;
        const length = lineLength(segment);
        if (length > 0 && sameHeights(segment, like)) return true;
        offset += length;
    }
    return false;
}

function hasSameHeights(segments: MeasuredSegment[], from: number, to: number, like: MeasuredTextSegment) {
    for (let i = from; i < to; i++) {
        const segment = segments[i];
        if (segment.type !== 'image' && lineLength(segment) > 0 && sameHeights(segment, like)) return true;
    }
    return false;
}

function sameHeights(a: MeasuredTextSegment, b: MeasuredTextSegment) {
    const { textMetrics: am } = a;
    const { textMetrics: bm } = b;
    return (
        a.lineHeight === b.lineHeight && am.ascent === bm.ascent && am.descent === bm.descent && am.height === bm.height
    );
}

function linesWidth(segments: MeasuredSegment[], from: number, to: number) {
    let width = 0;
    for (let i = from; i < to; i++) width += segments[i].textMetrics.width;
    return width;
}

/** Width the moved word adds to the last line, measured piece by piece as it will be drawn. */
function movedWidth(segments: MeasuredSegment[]) {
    const { wordStart, lastStart, movedFrom, movedEnd } = orphanMove;
    let width = 0;
    for (let i = wordStart, offset = 0; i < lastStart; i++) {
        const segment = segments[i] as MeasuredTextSegment;
        const length = lineLength(segment);
        const from = Math.max(movedFrom - offset, 0);
        const to = Math.min(movedEnd - offset, length);
        if (from < to) {
            const isLast = to === movedEnd - offset;
            width += cachedTextMeasurer(segment).textWidth(movedText(segments, segment, from, to, isLast));
            if (isLast && orphanMove.merges) width -= segments[lastStart].textMetrics.width;
        }
        offset += length;
    }
    return width;
}

/** The text of a moved piece: its last carries the joining space and, when merging, the last line's first segment. */
function movedText(
    segments: MeasuredSegment[],
    segment: MeasuredTextSegment,
    from: number,
    to: number,
    isLast: boolean
) {
    const text = segment.text.slice(from, to);
    if (!isLast) return text;
    const { joiner, merges, lastStart } = orphanMove;
    return text + joiner + (merges ? (segments[lastStart] as MeasuredTextSegment).text : '');
}

/** Fills `keptPieces`, ending the line, and `movedPieces`, reusing segments that stay whole. */
function buildOrphanPieces(segments: MeasuredSegment[]) {
    const { wordStart, lastStart, keptEnd, movedFrom, movedEnd } = orphanMove;
    orphanMove.built = true;
    keptPieces.length = 0;
    movedPieces.length = 0;
    for (let i = wordStart, offset = 0; i < lastStart; i++) {
        const segment = segments[i] as MeasuredTextSegment;
        const length = lineLength(segment);
        if (offset + length < keptEnd) {
            keptPieces.push(segment);
        } else if (offset < keptEnd) {
            keptPieces.push(textPiece(segment, segment.text.slice(0, keptEnd - offset)));
        }
        const from = Math.max(movedFrom - offset, 0);
        const to = Math.min(movedEnd - offset, length);
        if (from < to) {
            movedPieces.push(textPiece(segment, movedText(segments, segment, from, to, to === movedEnd - offset)));
        }
        offset += length;
    }
    // A line with nothing left of it still ends, in the style of its first segment.
    if (keptPieces.length === 0) keptPieces.push(textPiece(segments[wordStart] as MeasuredTextSegment, ''));
    (keptPieces.at(-1) as MeasuredTextSegment).text += '\n';
}

function textPiece(segment: MeasuredTextSegment, text: string): MeasuredTextSegment {
    return { ...segment, text, textMetrics: cachedTextMeasurer(segment).measureText(text) };
}

function endsLine(segment: MeasuredSegment): segment is MeasuredTextSegment {
    return segment.type !== 'image' && segment.text.endsWith('\n');
}

/** Length of a text segment's text on its line, its line break left out. */
function lineLength(segment: MeasuredTextSegment) {
    return segment.text.length - (segment.text.endsWith('\n') ? 1 : 0);
}

function lineRangeLength(segments: MeasuredSegment[], from: number, to: number) {
    let length = 0;
    for (let i = from; i < to; i++) length += lineLength(segments[i] as MeasuredTextSegment);
    return length;
}

/** Index of the segment in `[from, to)` holding line offset `at`. */
function lineSegmentAt(segments: MeasuredSegment[], from: number, to: number, at: number) {
    for (let i = from, offset = 0; i < to; i++) {
        offset += lineLength(segments[i] as MeasuredTextSegment);
        if (at < offset) return i;
    }
    return to - 1;
}

function lineCharAt(segments: MeasuredSegment[], from: number, at: number) {
    for (let i = from, offset = 0; ; i++) {
        const segment = segments[i] as MeasuredTextSegment;
        const length = lineLength(segment);
        if (at < offset + length) return segment.text[at - offset];
        offset += length;
    }
}

/** Line offset of the first character in `[lo, hi)` of segments `[from, to)` that is or is not a break space, or -1. */
function findInLine(
    segments: MeasuredSegment[],
    from: number,
    to: number,
    lo: number,
    hi: number,
    breakSpace: boolean
) {
    for (let i = from, offset = 0; i < to; i++) {
        const segment = segments[i] as MeasuredTextSegment;
        const length = lineLength(segment);
        const stop = Math.min(hi - offset, length);
        for (let j = Math.max(lo - offset, 0); j < stop; j++) {
            if (isBreakSpace(segment.text[j]) === breakSpace) return offset + j;
        }
        offset += length;
    }
    return -1;
}

/** {@link findInLine} for the last such character. */
function findLastInLine(
    segments: MeasuredSegment[],
    from: number,
    to: number,
    lo: number,
    hi: number,
    breakSpace: boolean
) {
    let offset = lineRangeLength(segments, from, to);
    for (let i = to - 1; i >= from; i--) {
        const segment = segments[i] as MeasuredTextSegment;
        const length = lineLength(segment);
        offset -= length;
        const stop = Math.max(lo - offset, 0);
        for (let j = Math.min(hi - offset, length) - 1; j >= stop; j--) {
            if (isBreakSpace(segment.text[j]) === breakSpace) return offset + j;
        }
    }
    return -1;
}

/** Graphemes in `[lo, hi)` of the line held by segments `[from, to)`, sliced out only when not one per code unit. */
function lineGraphemeCount(segments: MeasuredSegment[], from: number, to: number, lo: number, hi: number) {
    let count = 0;
    for (let i = from, offset = 0; i < to; i++) {
        const segment = segments[i] as MeasuredTextSegment;
        const length = lineLength(segment);
        const stop = Math.min(hi - offset, length);
        for (let j = Math.max(lo - offset, 0); j < stop; j++) {
            const code = segment.text.codePointAt(j)!;
            // Below the combining marks every code unit but a CR, which joins a following LF, is its own grapheme.
            if (code >= 0x0300 || code === 0x0d) return graphemeSegments(lineSlice(segments, from, to, lo, hi)).length;
            count++;
        }
        offset += length;
    }
    return count;
}

function lineSlice(segments: MeasuredSegment[], from: number, to: number, lo: number, hi: number) {
    let text = '';
    for (let i = from, offset = 0; i < to; i++) {
        const segment = segments[i] as MeasuredTextSegment;
        const length = lineLength(segment);
        text += segment.text.slice(Math.max(lo - offset, 0), Math.max(Math.min(hi - offset, length), 0));
        offset += length;
    }
    return text;
}

/** Index of the first segment of the line whose segments end at `end`, no earlier than `start`. */
function lineStartBefore(segments: MeasuredSegment[], start: number, end: number) {
    for (let i = end - 2; i >= start; i--) {
        if (endsLine(segments[i])) return i + 1;
    }
    return start;
}

function lineBreakCount(segments: MeasuredSegment[], from: number, to: number) {
    let count = 0;
    for (let i = from; i < to; i++) {
        if (endsLine(segments[i])) count++;
    }
    return count;
}

function afterLastImage(segments: MeasuredSegment[], from: number, to: number) {
    for (let i = to - 1; i >= from; i--) {
        if (segments[i].type === 'image') return i + 1;
    }
    return from;
}

interface SegmentGroup {
    /** Leading block-image strip for the row. Multiple images render side-by-side at the left. */
    blockImages: ImageSegment[];
    segments: NormalisedContentSegment[];
}

function splitIntoBlockGroups(textSegments: NormalisedContentSegment[]): SegmentGroup[] {
    const groups: SegmentGroup[] = [];
    let current: SegmentGroup | null = null;
    for (let i = 0; i < textSegments.length; i++) {
        const seg = textSegments[i];
        if (isBlockBoundary(textSegments, i)) {
            // Consecutive block images belong to the same leading strip; otherwise a new row opens.
            const extendsStrip =
                i > 0 && textSegments[i - 1].type === 'image' && (textSegments[i - 1] as ImageSegment).block === true;
            if (extendsStrip && current) {
                current.blockImages.push(seg as ImageSegment);
            } else {
                if (current) groups.push(current);
                current = { blockImages: [seg as ImageSegment], segments: [] };
            }
        } else {
            current ??= { blockImages: [], segments: [] };
            current.segments.push(seg);
        }
    }
    if (current) groups.push(current);
    return groups;
}

export function wrapTextSegments(textSegments: NormalisedContentSegment[], options: WrapOptions): MeasuredSegment[] {
    try {
        return wrapSegmentGroups(textSegments, options);
    } finally {
        releaseWrapReferences();
    }
}

/** Drops the module scratch's hold on the last wrap's segments, so none outlives the call. */
function releaseWrapReferences() {
    groupFitLines.metrics = undefined;
    runFitLines.metrics = undefined;
    keptPieces.length = 0;
    movedPieces.length = 0;
    segmentOrphanLines.segments = NO_SEGMENTS;
}

function wrapSegmentGroups(textSegments: NormalisedContentSegment[], options: WrapOptions): MeasuredSegment[] {
    const groups = splitIntoBlockGroups(textSegments);
    if (groups.length === 0) return [];

    // Fast path: single inline group with no images.
    if (
        groups.length === 1 &&
        groups[0].blockImages.length === 0 &&
        !groups[0].segments.some((s) => s.type === 'image')
    ) {
        const fitted = fitMeasuredSegments(groups[0].segments, options, groupFitLines);
        const orphanEllipsis = avoidSegmentOrphans(fitted, 0, options, groupFitLines);
        const hides =
            hidesWrappedEllipsis(fitted, 0, options, groupFitLines, orphanEllipsis) ||
            hidesOverflow(groups[0].segments, fitted, options);
        return hides ? [] : fitted;
    }

    let remainingMaxHeight = options.maxHeight ?? Infinity;
    const result: MeasuredSegment[] = [];
    // The text run the block ends with holds its last line.
    let lastStart = 0;
    let lastOptions = options;
    const run: TextRun = { start: 0, options };
    // Runs before the last are judged as fitted; the last only once its orphan has moved.
    let earlierEllipsis = false;
    let runEllipsis = false;
    let groupLines = groupFitLines;
    let runLines = runFitLines;

    for (const group of groups) {
        if (remainingMaxHeight <= 0) break;
        const groupOptions = Number.isFinite(remainingMaxHeight)
            ? { ...options, maxHeight: remainingMaxHeight }
            : options;
        run.start = 0;
        run.options = groupOptions;
        const groupResult = wrapGroup(group, groupOptions, run, groupLines);
        if (groupResult.length === 0) continue;

        lastStart = result.length + run.start;
        lastOptions = run.options;
        earlierEllipsis ||= runEllipsis;
        runEllipsis = hidesWrappedEllipsis(groupResult, run.start, options, groupLines, false);
        // This group's lines become the run's, and the run's buffer is free for the next group.
        const kept = runLines;
        runLines = groupLines;
        groupLines = kept;
        result.push(...groupResult);

        if (Number.isFinite(remainingMaxHeight)) {
            remainingMaxHeight -= measureTextSegments(groupResult, options.font).height;
        }
    }

    const orphanEllipsis = avoidSegmentOrphans(result, lastStart, lastOptions, runLines);
    const hides =
        earlierEllipsis ||
        hidesWrappedEllipsis(result, lastStart, options, runLines, orphanEllipsis) ||
        hidesOverflow(textSegments, result, options);
    return hides ? [] : result;
}

/** Where a group's text starts in its fitted segments, and the options that text was wrapped to. */
interface TextRun {
    start: number;
    options: WrapOptions;
}

/**
 * Whether a `'hide'` fit lost content, which erases the whole label as it does for a plain string: an
 * ellipsis left behind would tell an auto-size search the text fits, and it would never shrink.
 */
function hidesOverflow(input: NormalisedContentSegment[], output: MeasuredSegment[], options: WrapOptions): boolean {
    if (options.overflow !== 'hide') return false;
    if (hasTruncatedText(output)) return true;
    // Wrapping only adds line breaks, so output at least as long as the input dropped nothing.
    if (rawLength(output) >= rawLength(input)) return false;
    return contentLength(output) < contentLength(input);
}

function rawLength(segments: NormalisedContentSegment[]): number {
    return segments.reduce((n, s) => (s.type === 'image' ? n : n + toTextString(s.text).length), 0);
}

/** Characters of a segment list that carry content, ignoring layout whitespace and any ellipsis. */
function contentLength(segments: NormalisedContentSegment[]): number {
    return segments.reduce((n, s) => (s.type === 'image' ? n : n + survivingCharacters(toTextString(s.text))), 0);
}

function wrapGroup(group: SegmentGroup, options: WrapOptions, run: TextRun, lines: FitLines): MeasuredSegment[] {
    if (group.blockImages.length === 0) {
        return wrapInlineSegments(group.segments, options, lines);
    }
    return wrapBlockGroup(group.blockImages, group.segments, options, run, lines);
}

function wrapInlineSegments(
    segments: NormalisedContentSegment[],
    options: WrapOptions,
    lines: FitLines
): MeasuredSegment[] {
    if (segments.length === 0) return [];
    if (!segments.some((s) => s.type === 'image')) {
        return fitMeasuredSegments(segments, options, lines);
    }
    return wrapInlineSegmentsWithOverflow(segments, options, lines);
}

function wrapInlineSegmentsWithOverflow(
    segments: NormalisedContentSegment[],
    options: WrapOptions,
    lines: FitLines
): MeasuredSegment[] {
    const maxHeight = options.maxHeight ?? Infinity;
    // Drop any image that exceeds the width or height budget on its own; no strategy can keep it.
    // Build a single working array we mutate in place to avoid allocating a fresh array per drop.
    const working: NormalisedContentSegment[] = [];
    for (const s of segments) {
        if (s.type === 'image') {
            const box = imageSegmentBox(s);
            if (box.width > options.maxWidth || box.height > maxHeight) continue;
        }
        working.push(s);
    }

    let result = fitMeasuredSegments(working, options, lines);
    // 'hide' images yield to text first.
    result = dropUntilFits(working, options, lines, result, () =>
        dropLastMatching(working, isImageWithStrategy('hide'))
    );
    // 'keep' images take priority over text: drop trailing text rightmost-first.
    result = dropUntilFits(working, options, lines, result, () => {
        return hasImageWithStrategy(working, 'keep') && dropLastMatching(working, isText);
    });
    // Last resort: drop 'keep' images that still can't fit alongside anything.
    result = dropUntilFits(working, options, lines, result, () =>
        dropLastMatching(working, isImageWithStrategy('keep'))
    );
    return result;
}

// Re-fit after each successful drop until either everything fits or `drop` has nothing left to
// remove. `drop` mutates `working` in place and returns whether it removed a segment.
function dropUntilFits(
    working: NormalisedContentSegment[],
    options: WrapOptions,
    lines: FitLines,
    result: MeasuredSegment[],
    drop: () => boolean
): MeasuredSegment[] {
    while (!resultFitsAllSegments(working, result) && drop()) {
        result = fitMeasuredSegments(working, options, lines);
    }
    return result;
}

function wrapBlockGroup(
    blockImages: ImageSegment[],
    segments: NormalisedContentSegment[],
    options: WrapOptions,
    run: TextRun,
    lines: FitLines
): MeasuredSegment[] {
    const maxHeight = options.maxHeight ?? Infinity;

    const strip = buildBlockStrip(blockImages, options);
    if (strip.length === 0) {
        // No images survived — re-wrap text full-width as if no block strip was requested.
        return wrapInlineSegments(segments, options, lines);
    }

    // The text column is `keep` only when every surviving image is `keep` — otherwise text
    // truncation is allowed (the looser of the strategies governs the column).
    const allKeep = strip.every((img) => (img.overflowStrategy ?? 'hide') === 'keep');
    const stripWidth = blockStripWidth(strip);

    if (segments.length === 0) {
        run.start = strip.length;
        return strip;
    }

    const innerMaxWidth = options.maxWidth - stripWidth - BLOCK_IMAGE_SPACING;
    if (innerMaxWidth <= 0) {
        // No room for a text column to the right. Under 'hide' prefer dropping the strip so text
        // gets the full width; under 'keep' preserve the strip alone.
        if (!allKeep) return wrapInlineSegments(segments, options, lines);
        run.start = strip.length;
        return strip;
    }

    // Row height is max(stripHeight, textColumnHeight); strip images are already filtered to maxHeight.
    const innerOptions = { ...options, maxWidth: innerMaxWidth, maxHeight: Math.max(0, maxHeight) };
    const innerResult = wrapBlockTextColumn(segments, innerOptions, allKeep, lines);
    if (
        Number.isFinite(maxHeight) &&
        segments.some(isBlockImage) &&
        measureTextSegments([...strip, ...innerResult], options.font).height > maxHeight
    ) {
        const refit = refitWithoutHoistedOverflow(blockImages, segments, options, run, lines);
        if (refit) return refit;
    }

    // A sub-character `innerMaxWidth` can emit an orphan wider than the column, pushing the strip past the tile edge.
    if (
        !preservesText(options) &&
        innerResult.length > 0 &&
        measureTextSegments(innerResult, options.font).width > innerMaxWidth
    ) {
        run.start = strip.length;
        return strip;
    }
    run.start = strip.length;
    run.options = innerOptions;
    return [...strip, ...innerResult];
}

/**
 * A block image the column wraps to a line start opens a row of its own below the strip, which the column's own
 * height does not count, so content drops right-to-left until the whole row fits `maxHeight`: 'hide' block images,
 * then trailing text while a 'keep' block image remains and the text is not preserved, then 'keep' block images.
 */
function refitWithoutHoistedOverflow(
    blockImages: ImageSegment[],
    segments: NormalisedContentSegment[],
    options: WrapOptions,
    run: TextRun,
    lines: FitLines
): MeasuredSegment[] | undefined {
    const working = segments.slice();
    const dropped =
        dropLastMatching(working, isBlockImageWithStrategy('hide')) ||
        (!preservesText(options) &&
            working.some(isBlockImageWithStrategy('keep')) &&
            dropLastMatching(working, isText)) ||
        dropLastMatching(working, isBlockImageWithStrategy('keep'));
    if (!dropped) return undefined;
    // Block images left leading the column once the text before them drops join the strip.
    let joining = 0;
    while (joining < working.length && isBlockImage(working[joining])) joining++;
    const strip = [...blockImages, ...(working.splice(0, joining) as ImageSegment[])];
    return wrapBlockGroup(strip, working, options, run, lines);
}

const isBlockImage = (s: NormalisedContentSegment): boolean => s.type === 'image' && s.block === true;

function isBlockImageWithStrategy(strategy: 'hide' | 'keep') {
    const matches = isImageWithStrategy(strategy);
    return (s: NormalisedContentSegment): boolean => isBlockImage(s) && matches(s);
}

// Drops block-leading images right-to-left ('hide' first, then 'keep') until the strip fits `maxWidth`.
function buildBlockStrip(blockImages: ImageSegment[], options: WrapOptions): MeasuredImageSegment[] {
    const maxHeight = options.maxHeight ?? Infinity;
    const strip: MeasuredImageSegment[] = [];
    for (const img of blockImages) {
        const textMetrics = imageSegmentBox(img);
        if (textMetrics.width > options.maxWidth || textMetrics.height > maxHeight) continue;
        strip.push({ ...img, textMetrics });
    }

    const stripFitsWidth = () => blockStripWidth(strip) <= options.maxWidth;
    while (!stripFitsWidth() && dropLastMatching(strip, isImageWithStrategy('hide'))) {
        // keep dropping 'hide' images until the strip fits
    }
    while (!stripFitsWidth() && dropLastMatching(strip, isImageWithStrategy('keep'))) {
        // last-resort: drop 'keep' images
    }
    return strip;
}

// Wraps the column right of a block-image strip: 'hide' may truncate, all-'keep' drops trailing text instead.
function wrapBlockTextColumn(
    segments: NormalisedContentSegment[],
    innerOptions: WrapOptions,
    allKeep: boolean,
    lines: FitLines
): MeasuredSegment[] {
    if (!allKeep) {
        return wrapInlineSegments(segments, innerOptions, lines);
    }
    const working = segments.slice();
    let result = wrapInlineSegments(working, innerOptions, lines);
    while ((hasTruncatedText(result) || lostTextSegments(working, result)) && dropLastMatching(working, isText)) {
        result = wrapInlineSegments(working, innerOptions, lines);
    }
    return result;
}

// Remove the last item matching `predicate` (right-to-left), mutating `arr` in place. Returns
// whether an item was removed.
function dropLastMatching<T>(arr: T[], predicate: (item: T) => boolean): boolean {
    for (let i = arr.length - 1; i >= 0; i--) {
        if (predicate(arr[i])) {
            arr.splice(i, 1);
            return true;
        }
    }
    return false;
}

const isText = (s: NormalisedContentSegment): boolean => s.type !== 'image';

function isImageWithStrategy(strategy: 'hide' | 'keep') {
    return (s: NormalisedContentSegment): boolean => s.type === 'image' && (s.overflowStrategy ?? 'hide') === strategy;
}

function resultFitsAllSegments(input: NormalisedContentSegment[], output: MeasuredSegment[]): boolean {
    // Result is "fit" when no text segment was ellipsis-truncated AND every image in input
    // is present in the output.
    if (hasTruncatedText(output)) return false;
    const inputImageCount = input.reduce((n, s) => n + (s.type === 'image' ? 1 : 0), 0);
    const outputImageCount = output.reduce((n, s) => n + (s.type === 'image' ? 1 : 0), 0);
    return outputImageCount >= inputImageCount;
}

function hasTruncatedText(output: MeasuredSegment[]): boolean {
    return output.some((s) => s.type !== 'image' && isTextTruncated(s.text));
}

function lostTextSegments(input: NormalisedContentSegment[], output: MeasuredSegment[]): boolean {
    const inputText = input.reduce((n, s) => (s.type === 'image' ? n : n + 1), 0);
    const outputText = output.reduce((n, s) => (s.type === 'image' ? n : n + 1), 0);
    return outputText < inputText;
}

function hasImageWithStrategy(segments: NormalisedContentSegment[], strategy: 'hide' | 'keep'): boolean {
    return segments.some(isImageWithStrategy(strategy));
}

/**
 * Fits the segments in two steps: wrapping estimates each row's band to break the text to its width, then
 * the renderer's own measurement of the result decides what fits, trimming it to the bands and `maxHeight`.
 * The fit's lines are recorded into `lines`.
 */
function fitMeasuredSegments(
    textSegments: NormalisedContentSegment[],
    options: WrapOptions,
    lines: FitLines
): MeasuredSegment[] {
    const { result, reshaped, height, lineMetrics } = wrapMeasuredSegments(textSegments, options, lines);
    // Lines passed through whole are the ones measured.
    if (!reshaped) lines.metrics = lineMetrics;
    if (preservesText(options)) return result;
    // OPTIMIZATION: lines passed through unchanged were measured in their bands already.
    if (!reshaped && height <= (options.maxHeight ?? Infinity)) return result;
    return trimToMeasuredFit(result, options, lines);
}

function wrapMeasuredSegments(textSegments: NormalisedContentSegment[], options: WrapOptions, lines: FitLines) {
    const preserveText = preservesText(options);
    const result: MeasuredSegment[] = [];

    let reshaped = false;
    resetFitLines(lines);
    let lineWidth = 0;
    let totalHeight = 0;
    // The empty line a segment's trailing whitespace broke onto, kept only if a later segment fills it.
    let trailingWsLine: MeasuredTextSegment | undefined;
    const maxWidth = (height = 0) => lineMaxWidth(options, totalHeight, totalHeight + height);

    function truncateLastSegment() {
        const lastSegment = result.pop();
        if (!lastSegment) return;
        // Images cannot be truncated with an ellipsis; drop them entirely.
        if (lastSegment.type === 'image') return;
        const measurer = cachedTextMeasurer(lastSegment);
        const truncatedText = truncateLine(lastSegment.text, measurer, maxWidth(), true);
        lines.clipped = true;
        const textMetrics = measurer.measureText(truncatedText);
        result.push({ ...lastSegment, text: truncatedText, textMetrics });
    }

    // Wrap a text segment that overflows the current line into sub-segments, advancing
    // lineWidth/totalHeight. Returns true when the label is full and the line should stop.
    function wrapOverflowingTextSegment(segment: MeasuredTextSegment): boolean {
        const measurer = cachedTextMeasurer(segment);
        const guardedText = guardTextEdges(segment.text);
        const lineHeight = segment.lineHeight ?? options.lineHeight;
        // The block's own orphan pass runs once it is whole; a segment's last line need not be the block's.
        const wrapOptions = { ...options, font: segment, lineHeight, maxHeight: undefined, orphansByBlock: true };

        let wrappedLines = textWrap(
            guardedText,
            { ...wrapOptions, overflow: 'hide' },
            lineWidth,
            totalHeight,
            segmentWrapBreaks
        );
        if (wrappedLines.length === 0) {
            if (options.textWrap === 'never') {
                wrappedLines = textWrap(guardedText, wrapOptions, lineWidth, totalHeight, segmentWrapBreaks);
            } else {
                wrappedLines = textWrap(guardedText, wrapOptions, 0, totalHeight, segmentWrapBreaks);
                const lastSegment = result.at(-1);
                if (wrappedLines.length > 0 && lineWidth > 0 && lastSegment && lastSegment.type !== 'image') {
                    lastSegment.text += '\n';
                    lines.breaks.push(EDGE_BREAK);
                    lineWidth = 0;
                }
            }
        }

        if (wrappedLines.length === 0) {
            truncateLastSegment();
            return true;
        }

        // Under 'preserve' a trailing ellipsis can only be the author's own text ("Loading…"), so acting
        // on it here would drop the lines and segments that follow it.
        const truncated = !preserveText && cutAtDrawnEllipsis(wrappedLines, segmentWrapBreaks, measurer, wrapOptions);

        // A text segment's edge whitespace is the gap to an adjacent image (e.g. flag then " Germany ").
        // A wrap break can trim it, so restore it onto the first/last content line of the output.
        const leadingWs = segment.text.slice(0, segment.text.length - segment.text.trimStart().length);
        const trailingWs = segment.text.slice(segment.text.trimEnd().length);
        const cleanLines = wrappedLines.map(unguardTextEdges);
        const firstContentIndex = cleanLines.findIndex((line) => line.trim() !== '');
        const lastContentIndex = cleanLines.findLastIndex((line) => line.trim() !== '');
        // A break inside the trailing whitespace ends the line at the last word, where the space draws nothing.
        const brokeInTrailingWs = lastContentIndex !== -1 && lastContentIndex < cleanLines.length - 1;

        const lastIndex = cleanLines.length - 1;
        for (let i = 0; i < cleanLines.length; i++) {
            let cleanLine = cleanLines[i];
            if (leadingWs !== '' && i === firstContentIndex) {
                cleanLine = leadingWs + cleanLine.trimStart();
            }
            if (trailingWs !== '' && i === lastContentIndex && !brokeInTrailingWs) {
                cleanLine = cleanLine.trimEnd() + trailingWs;
            }
            const textMetrics = measurer.measureText(cleanLine);
            const subSegment = { ...segment, text: cleanLine, textMetrics };
            if (i === lastIndex) {
                lineWidth += textMetrics.width;
                if (brokeInTrailingWs) trailingWsLine = subSegment;
            } else {
                subSegment.text += '\n';
                // Before its first word the break is the segment's edge, whose gap the next line takes back.
                lines.breaks.push(i < firstContentIndex ? EDGE_BREAK : segmentWrapBreaks[i + 1]);
                lineWidth = 0;
            }
            totalHeight += lineHeight ?? textMetrics.height;
            result.push(subSegment);
        }

        return truncated;
    }

    // Returns false once nothing more can be placed.
    function wrapLine({ width, height, segments }: SegmentsLineMetrics): boolean {
        if (lineWidth + width <= maxWidth(height)) {
            lineWidth += width;
            totalHeight += height;
            result.push(...segments);
            if (segments.length === 0 && height > 0) {
                // An empty line's height belongs to the segment whose break ends it, which the break
                // appended to the line above would otherwise take over.
                const measurer = cachedTextMeasurer(options.font);
                result.push({ ...options.font, text: '', lineHeight: height, textMetrics: measurer.measureText('') });
            }
            return true;
        }

        reshaped = true;
        // Only the image-wrap path below leaves a line unaccounted for in totalHeight.
        let lineHeight = 0;
        for (const segment of segments) {
            if (lineWidth + segment.textMetrics.width <= maxWidth(segment.textMetrics.height)) {
                lineWidth += segment.textMetrics.width;
                lineHeight = Math.max(lineHeight, segment.textMetrics.height);
                result.push(segment);
                continue;
            }

            if (segment.type === 'image') {
                const imageWidth = segment.textMetrics.width;
                const imageHeight = segment.textMetrics.height;
                // Wrap the overflowing image to its own line rather than drop it (keeps width-shrinking monotonic).
                if (options.textWrap !== 'never' && lineWidth > 0 && imageWidth <= maxWidth(imageHeight)) {
                    breakFitLineAfterLast(lines, result, options.font, EDGE_BREAK);
                    lineWidth = imageWidth;
                    totalHeight += lineHeight + imageHeight;
                    lineHeight = 0;
                    result.push(segment);
                    continue;
                }

                if (preserveText) {
                    lineWidth += imageWidth;
                    lineHeight = Math.max(lineHeight, imageHeight);
                    result.push(segment);
                    continue;
                }

                // No line to wrap to and images can't be subdivided, so stop fitting. The caller
                // (wrapInlineSegmentsWithOverflow) handles overflow-strategy-based dropping.
                truncateLastSegment();
                return false;
            }

            if (wrapOverflowingTextSegment(segment)) return true;
            lineHeight = 0;
        }
        return true;
    }

    // Drops the trailing-whitespace line when nothing followed onto it, leaving the break before it in place.
    function dropEmptyTrailingWsLine() {
        if (trailingWsLine == null || result.at(-1) !== trailingWsLine || trailingWsLine.text !== '') return false;
        result.pop();
        totalHeight -= trailingWsLine.lineHeight ?? trailingWsLine.textMetrics.height;
        trailingWsLine = undefined;
        return true;
    }

    const { lineMetrics } = measureTextSegments(textSegments, options.font);
    for (let i = 0; i < lineMetrics.length; i++) {
        if (i > 0) {
            if (dropEmptyTrailingWsLine()) {
                // The break left in place now stands for the source's own.
                lines.breaks[lines.breaks.length - 1] = EXPLICIT_BREAK;
            } else {
                breakFitLineAfterLast(lines, result, options.font, EXPLICIT_BREAK);
            }
            lineWidth = 0;
        }
        if (!wrapLine(lineMetrics[i])) break;
    }
    if (dropEmptyTrailingWsLine()) {
        const last = result.at(-1);
        if (last != null && last.type !== 'image') last.text = last.text.replace(/\n$/, '');
    }

    return { result, reshaped, height: totalHeight, lineMetrics };
}

/**
 * Measures `segments` as the renderer lays them out and, while a line falls outside its band or the block
 * outgrows `maxHeight`, cuts the block after the last line that fits and ellipsises it.
 */
function trimToMeasuredFit(segments: MeasuredSegment[], options: WrapOptions, lines: FitLines): MeasuredSegment[] {
    const { maxHeight = Infinity } = options;
    const lineMaxWidths: number[] = [];
    let top = 0;
    let fits = true;
    let cutByHeight = false;
    const { lineMetrics } = measureTextSegments(segments, options.font);
    for (const { width, height } of lineMetrics) {
        const bottom = top + height;
        if (bottom > maxHeight) {
            fits = false;
            cutByHeight = true;
            break;
        }
        const maxWidth = lineMaxWidth(options, top, bottom);
        lineMaxWidths.push(maxWidth);
        if (width > maxWidth) {
            fits = false;
            break;
        }
        top = bottom;
    }
    if (fits) {
        lines.metrics = lineMetrics;
        return segments;
    }

    lines.clipped = true;
    for (let line = lineMaxWidths.length - 1; line >= 0; line--) {
        const refills = cutByHeight && line === lineMaxWidths.length - 1;
        const through = refills ? refillThrough(lineMetrics, line, lineMaxWidths[line], lines.breaks) : line;
        const { before, row } = splitAtLine(segments, line, through, lines.breaks);
        const ellipsised = ellipsiseRow(row, lineMaxWidths[line]);
        if (ellipsised != null) return trimToMeasuredFit([...before, ...ellipsised], options, lines);
    }
    return [];
}

/**
 * The last line the wrapped `line` is refilled through before its ellipsis: lines after breaks wrapping made,
 * no taller than `line`, are rejoined only until their measured widths pass `maxWidth`.
 */
function refillThrough(
    lineMetrics: readonly { width: number; height: number }[],
    line: number,
    maxWidth: number,
    breaks: readonly (string | undefined)[]
) {
    let through = line;
    let width = lineMetrics[line].width;
    while (
        through + 1 < lineMetrics.length &&
        width <= maxWidth &&
        rejoinsBreak(breaks[through + 1]) &&
        lineMetrics[through + 1].height <= lineMetrics[line].height
    ) {
        through += 1;
        width += lineMetrics[through].width;
    }
    return through;
}

/** Whether wrapping made the break, at a space or a segment's edge, rather than the source or a cut word. */
function rejoinsBreak(kind: string | undefined) {
    return kind != null && kind !== EXPLICIT_BREAK;
}

/**
 * The segments of the lines above `line` with their breaks, and those on `line` through `through` without
 * them, each break between those rejoined by the spaces it consumed.
 */
function splitAtLine(
    segments: MeasuredSegment[],
    line: number,
    through: number,
    breaks: readonly (string | undefined)[]
) {
    const before: MeasuredSegment[] = [];
    const row: MeasuredSegment[] = [];
    let current = 0;
    let startsLine = false;
    for (const segment of segments) {
        if (current > through) break;
        if (segment.type === 'image') {
            (current < line ? before : row).push(segment);
            startsLine = false;
            continue;
        }
        current = splitSegmentAtLine(segment, current, startsLine, line, through, breaks, before, row);
        startsLine = segment.text.endsWith('\n');
    }
    return { before, row };
}

/**
 * {@link splitAtLine} for one text segment whose first line is `current`, and which `startsLine` when the
 * segment before it broke the line; returns the line it ends on.
 */
function splitSegmentAtLine(
    segment: MeasuredTextSegment,
    current: number,
    startsLine: boolean,
    line: number,
    through: number,
    breaks: readonly (string | undefined)[],
    before: MeasuredSegment[],
    row: MeasuredSegment[]
) {
    const parts = segment.text.split(LineSplitter);
    const measurer = cachedTextMeasurer(segment);
    let text = '';
    for (let i = 0; i < parts.length && current <= through; i++) {
        const part = parts[i];
        const breaksLine = i < parts.length - 1;
        if (current < line) {
            before.push({ ...segment, text: breaksLine ? `${part}\n` : part, textMetrics: measurer.measureText(part) });
        } else if (part !== '') {
            // The spaces a rejoined break consumed open its line, so an ellipsis that drops the line drops them too.
            if (current > line && (i > 0 || startsLine)) text += breaks[current] ?? '';
            // A line the wrap ellipsised for a narrower band ends the refill, its ellipsis redrawn once.
            if (current > line && isTextTruncated(part)) {
                text += part.slice(0, -EllipsisChar.length);
                current = through + 1;
                break;
            }
            text += part;
        }
        if (breaksLine) current++;
    }
    if (text !== '') row.push({ ...segment, text, textMetrics: measurer.measureText(text) });
    return current;
}

/**
 * `row` ending in an ellipsis within `maxWidth`, giving up trailing segments until one with text to show
 * leaves room for it; unset when none does.
 */
function ellipsiseRow(row: MeasuredSegment[], maxWidth: number): MeasuredSegment[] | undefined {
    let available = maxWidth;
    for (const segment of row) available -= segment.textMetrics.width;
    while (row.length > 0) {
        const last = row.pop()!;
        available += last.textMetrics.width;
        if (last.type === 'image' || survivingCharacters(last.text) === 0) continue;
        const measurer = cachedTextMeasurer(last);
        const text = truncateLine(last.text, measurer, available, true);
        const textMetrics = measurer.measureText(text);
        if (textMetrics.width <= available) return [...row, { ...last, text, textMetrics }];
    }
    return undefined;
}

// The renderer only reads a trailing \n on a text segment, so a break after an image needs a synthetic one.
function appendLineBreak(result: MeasuredSegment[], font: FontOptions): boolean {
    const last = result.at(-1);
    if (last && last.type !== 'image') {
        last.text += '\n';
    } else if (last) {
        const measurer = cachedTextMeasurer(font);
        result.push({ ...font, text: '\n', textMetrics: measurer.measureText('') });
    }
    return last != null;
}
