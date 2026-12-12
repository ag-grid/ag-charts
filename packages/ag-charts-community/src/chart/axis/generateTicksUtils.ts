import {
    type AxisPrimaryTickCount,
    BandScale,
    DiscreteTimeScale,
    EllipsisChar,
    type FontOptions,
    type ITextMeasurer,
    type LabelFit,
    type LabelFitCache,
    type NormalisedTextOrSegments,
    OrdinalTimeScale,
    type OverflowStrategy,
    type ResolvedTextAlign,
    type Scale,
    ScaleAlignment,
    type ScaleTickParams,
    TimeScale,
    UnitTimeScale,
    type WrapOptions,
    buildDateFormatter,
    cachedTextMeasurer,
    compareDates,
    countLines,
    createIdsGenerator,
    drawnLineHeight,
    dropFirstWhile,
    dropLastWhile,
    fitLabelText,
    fitLabelTextAutoSize,
    fontWithSize,
    getMaxInnerRectSize,
    hasRealChars,
    intervalCeil,
    intervalExtent,
    intervalFloor,
    intervalHierarchy,
    intervalMilliseconds,
    intervalNext,
    intervalPrevious,
    intervalRange,
    intervalUnit,
    isArray,
    isPlainObject,
    isSegmentTruncated,
    isTextTruncated,
    measureLabelText,
    normalizeAngle360FromDegrees,
    toPlainText,
    toRadians,
    toTextString,
    toTimeInterval,
    wrapTextOrSegments,
} from 'ag-charts-core';
import type { AgTimeInterval, AgTimeIntervalUnit, DateFormatterStyle, TextWrap, VerticalAlign } from 'ag-charts-types';

import type { ChartAxisLabel, ChartAxisLabelFlipFlag } from '../chartAxis';
import { expandLabelBoxExtent } from '../label';
import type { TickInterval } from './axisTick';
import { NiceMode, type TickDatum } from './axisUtil';

export type AnyTimeInterval = AgTimeInterval | AgTimeIntervalUnit;

interface AxisIntervalOptions<S> {
    step?: TickInterval<S>;
    values?: any[];
    minSpacing?: number;
    maxSpacing?: number;
}

export interface GenerateTicksOptions<TScale extends Scale<TDatum, number, TickInterval<TScale>>, TDatum> {
    label: ChartAxisLabel;
    /** Whether labels render parallel to the axis line. Internal axis state — see I2. */
    parallel?: boolean;
    scale: TScale;
    domain: TDatum[];
    range: [number, number];
    visibleRange: [number, number];
    niceMode: NiceMode[];
    reverse: boolean;
    primaryTickCount: AxisPrimaryTickCount | undefined;
    defaultTickMinSpacing: number;
    axisRotation: number;
    labelOffset: number;
    sideFlag: ChartAxisLabelFlipFlag;
    primaryLabel?: ChartAxisLabel;
    interval: AxisIntervalOptions<TScale> | undefined;
    minimumTimeGranularity?: AgTimeIntervalUnit;
    sizeLimit?: number;
    /** Room across the axis for labels, net of ticks and scrollbars. */
    labelRoom?: number;
    /** The axis's fits of its labels, which it refits for every tick candidate and rotation on each layout. */
    labelFitCache?: LabelFitCache;
    /** The chart's extent along the axis, which fitted labels are kept within. */
    alongBounds?: [number, number];
    /** Slide labels running across the axis inside `alongBounds` too, rather than only those running along it. */
    slideAcrossLabels?: boolean;
    /** Label options with the `itemStyler` overrides for one label, or `undefined` when it overrides nothing. */
    labelStyle?: (tick: unknown, formattedValue: NormalisedTextOrSegments) => ChartAxisLabel | undefined;
    isVertical?: boolean;
    inRange?: (value: number) => boolean;
    /**
     * A configured `label.verticalAlign`, replacing the computed baseline the labels would otherwise
     * hang from. Collision avoidance measures each label's box from that baseline, so on a vertical
     * axis - where the baseline acts along the axis - neighbours of differing height are checked
     * where they will actually render.
     */
    labelBaseline?: VerticalAlign;
    /** A configured `label.textAlign`, which fitting and collision checks measure labels at, as they render. */
    labelTextAlign?: ResolvedTextAlign;
    /** How far along the axis a configured alignment moves each label's anchor from its tick, to the band edge. */
    labelAnchorOffset?: number;
    /**
     * Per-label displacement, outward along the label offset, that `CartesianAxis.alignLabelBands` will apply once
     * the ticks are laid out (a configured `label.verticalAlign` flush, or a rotated label's box
     * pinned to its anchor). Collision avoidance runs before that move, so without this the labels it
     * approved can still be moved into each other. Returns `undefined` when nothing will move.
     */
    labelBandOffsets?: (
        this: void,
        ticks: TickDatum[],
        rotation: number,
        textAlign: ResolvedTextAlign,
        textBaseline: VerticalAlign
    ) => number[] | undefined;

    tickFormatter(
        this: void,
        domain: TDatum[],
        ticks: TDatum[],
        primary: boolean,
        fractionDigits: number | undefined,
        timeInterval: AnyTimeInterval | undefined,
        dateStyle: DateFormatterStyle
    ): (value: any, index: number) => NormalisedTextOrSegments | undefined;
}

export interface TickData<D = any> {
    niceDomain: D[];
    tickDomain: D[];
    rawTicks: D[];
    rawTickCount: number | undefined;
    fractionDigits: number;
    ticks: TickDatum[];
    timeInterval: AnyTimeInterval | undefined;
    // Absolute index of the first generated tick. TickDatum.index is offset by this (non-zero on
    // reversed/zoomed axes), so subtract it to recover the 0-based index the label formatter reports.
    rawFirstTickIndex: number;
}

enum ParentLevelMode {
    ContinuousTimeScaleTicks,
    UnitTimeScaleTicks,
    OrdinalTimeStepTicks,
    OrdinalTimeScaleTicks,
}

const DENSE_TICK_COUNT = 18;
const TICK_STEP_VALUES = [1, 2, 3, 4, 6, 8, 9, 10, 12]; // Multiples of 2 & 3

function createTimeScaleTicks(
    interval: AnyTimeInterval | number,
    domain: [Date, Date],
    visibleRange?: [number, number],
    extend?: boolean
): Date[] {
    if (interval == null) {
        return domain;
    }

    if (typeof interval !== 'number') {
        const alignedInterval: AgTimeInterval = { ...toTimeInterval(interval), epoch: domain[0] };
        return intervalRange(alignedInterval, domain[0], domain[1], { visibleRange, extend });
    }

    const ticks: Date[] = [];
    const d0 = domain[0].valueOf();
    const d1 = domain[1].valueOf();
    for (let intervalTickTime = d0; intervalTickTime <= d1; intervalTickTime += interval) {
        ticks.push(new Date(intervalTickTime));
    }

    return ticks;
}

export function ticksEqual(a: unknown[], b: unknown[]) {
    if (a.length !== b.length) {
        return false;
    }
    for (let i = 0; i < a.length; i += 1) {
        if (a[i]?.valueOf() !== b[i]?.valueOf()) {
            return false;
        }
    }
    return true;
}

export function ticksSpacing(ticks: TickDatum[]) {
    if (ticks.length < 2) return Infinity;

    let spacing = 0;
    let y0 = ticks[0].translation;
    for (let i = 1; i < ticks.length; i++) {
        const y1 = ticks[i].translation;
        const delta = Math.abs(y1 - y0);
        spacing = Math.max(spacing, delta);
        y0 = y1;
    }
    return spacing;
}

export function formatTicks<S extends Scale<D, number, TickInterval<S>>, D>(
    options: GenerateTicksOptions<S, D>,
    {
        niceDomain,
        rawTicks,
        rawFirstTickIndex = 0,
        generatePrimaryTicks,
        primaryTicksIndices,
        alignment,
        fractionDigits,
        timeInterval,
    }: {
        niceDomain: D[];
        rawTicks: any[];
        rawFirstTickIndex: number | undefined;
        generatePrimaryTicks: boolean;
        primaryTicksIndices: Set<number> | undefined;
        alignment: ScaleAlignment | undefined;
        fractionDigits: number;
        timeInterval: AnyTimeInterval | undefined;
    }
): TickDatum[] {
    const { scale, label, tickFormatter, inRange, isVertical, sizeLimit = Infinity } = options;
    const rotations = axisLabelRotations(label.rotation);
    const firstRotation = rotations[0];
    const isContinuous = TimeScale.is(scale) || DiscreteTimeScale.is(scale);
    const measurer = cachedTextMeasurer(label);
    const ticks: TickDatum[] = [];

    withTemporaryDomain(scale, niceDomain, () => {
        const convertOptions = { alignment };
        const bandwidth = BandScale.is(scale) ? labelBandwidth(scale, rawTicks, convertOptions) : 0;
        const maxBandwidth = bandwidth === 0 ? Infinity : bandwidth;
        const halfBandwidth = (scale.bandwidth ?? 0) / 2;
        const axisFormatter = axisTickFormatter(
            label.enabled,
            generatePrimaryTicks,
            niceDomain,
            rawTicks,
            fractionDigits,
            timeInterval,
            tickFormatter
        );

        const room = options.labelRoom ?? sizeLimit;
        let maxWidth = isVertical ? room : maxBandwidth;
        let maxHeight = isVertical ? maxBandwidth : room;

        if (firstRotation !== 0) {
            const innerRect = getMaxInnerRectSize(firstRotation, maxWidth, maxHeight);
            maxWidth = innerRect.width;
            maxHeight = innerRect.height;
        }

        const wrapOptions: WrapOptions = {
            font: label,
            maxWidth,
            maxHeight,
            lineHeight: label.lineHeight,
            overflow: 'hide',
            textWrap: label.wrapping ?? 'never',
        };

        const fitBounds = (fitLabel: ChartAxisLabel) => {
            const wrapping = fitLabel.wrapping ?? 'never';
            return {
                banded: axisLabelFit(fitLabel, isVertical, room, maxBandwidth, firstRotation, wrapping),
                unbanded: axisLabelFit(fitLabel, isVertical, room, Infinity, firstRotation, wrapping),
            };
        };
        const fitOptions = isLabelFitEnabled(label) ? fitBounds(label) : undefined;
        const finiteRoomExceeded = (wrapLabel: ChartAxisLabel) =>
            Number.isFinite(room) ? roomExceeded(wrapLabel, isVertical, room, firstRotation) : undefined;
        const axisRoomExceeded = finiteRoomExceeded(label);
        const labelRoomExceeded = (wrapLabel: ChartAxisLabel) =>
            wrapLabel === label ? axisRoomExceeded : finiteRoomExceeded(wrapLabel);
        const wrapBounds = (wrapLabel: ChartAxisLabel, wrap: WrapOptions) => {
            // Wrapped labels too big for the room are fitted to it instead, truncating if need be.
            const roomFit =
                fitOptions == null && wrapLabel.truncate === true && Number.isFinite(room)
                    ? axisLabelFit(wrapLabel, isVertical, room, Infinity, firstRotation, wrapLabel.wrapping ?? 'never')
                    : undefined;
            return {
                wrap,
                roomFit,
                exceedsRoom: roomFit == null ? undefined : labelRoomExceeded(wrapLabel),
                // A label the wrap cannot fit to its band is drawn on one line, so it still has to stop at the room.
                oneLineFit: Number.isFinite(room)
                    ? axisLabelFit(wrapLabel, isVertical, room, Infinity, firstRotation, 'never')
                    : undefined,
            };
        };
        const axisWrapBounds = wrapBounds(label, wrapOptions);
        // Always-shown labels are never thinned, so they keep their lines, a long word overhanging the band.
        const keepsWrap = label.collision.alwaysShow;
        // The kept lines may overhang the band, but not the room or the label's own size caps.
        const keptWithinLimits = (text: NormalisedTextOrSegments | null, font: ChartAxisLabel, fontSize?: number) => {
            if (text == null) return null;
            const size = measureFittedLabel(text, font, fontSize, font === label ? measurer : undefined);
            const overCap = size.width > (font.maxWidth ?? Infinity) || size.height > (font.maxHeight ?? Infinity);
            return overCap || labelRoomExceeded(font)?.(size) ? null : text;
        };
        const keptBandFit = (text: NormalisedTextOrSegments, banded: LabelFit, fitLabel: ChartAxisLabel) => {
            const kept = fitAxisLabel(options, text, { ...banded, overflowStrategy: undefined }, fitLabel);
            const keptText = keptWithinLimits(toWrappedLabel(kept.text), fitLabel, kept.fontSize);
            return keptText == null ? undefined : { text: keptText, fontSize: kept.fontSize };
        };

        let wrapGaveUp = false;
        let wrappedAny = false;
        let tickWrapped = false;
        const formatTick = (i: number, oneLine: boolean): TickDatum | undefined => {
            const tick = rawTicks[i];
            const translation = scale.convert(tick, convertOptions) + halfBandwidth;

            if (inRange && !inRange(translation)) return;

            let gaveUp = false;
            let wrapped = false;

            const isPrimary = primaryTicksIndices?.has(i) ?? false;
            const inputText = axisFormatter(isPrimary, tick, i);

            let wrappedLabel: NormalisedTextOrSegments | null = null;
            let fontSize: number | undefined;
            const labelStyle = isPrimary ? undefined : options.labelStyle?.(tick, inputText);
            const fitLabel = labelStyle ?? label;
            const labelMeasurer = labelStyle == null ? measurer : undefined;
            if (fitOptions != null && !isPrimary) {
                const bounds = labelStyle == null ? fitOptions : fitBounds(labelStyle);
                let fitted = fitAxisLabel(options, inputText, bounds.banded, fitLabel);
                // Labels overflowing their band even at `minimumFontSize` stay full width unless always shown, so
                // they still drive rotation and thinning; truncation only ever fits a label to the room.
                const fitsBand =
                    maxBandwidth === Infinity || (hasRealChars(fitted.text) && !isLabelTruncated(fitted.text));
                if (!fitsBand) {
                    fitted =
                        (keepsWrap ? keptBandFit(inputText, bounds.banded, fitLabel) : undefined) ??
                        fitAxisLabel(options, inputText, bounds.unbanded, fitLabel);
                }
                ({ text: wrappedLabel, fontSize } = fitted);
            } else {
                const { wrap, roomFit, exceedsRoom, oneLineFit } =
                    labelStyle == null
                        ? axisWrapBounds
                        : wrapBounds(labelStyle, {
                              ...wrapOptions,
                              font: labelStyle,
                              lineHeight: labelStyle.lineHeight,
                          });
                const lineWrap: WrapOptions = oneLine ? { ...wrap, textWrap: 'never' } : wrap;
                wrappedLabel = toWrappedLabel(wrapTextOrSegments(inputText, lineWrap));
                wrapped ||= isWrapped(wrappedLabel, inputText);
                if (
                    roomFit != null &&
                    exceedsRoom?.(measureFittedLabel(wrappedLabel ?? inputText, fitLabel, undefined, labelMeasurer))
                ) {
                    gaveUp ||= wrappedLabel == null && hasRealChars(inputText);
                    ({ text: wrappedLabel, fontSize } = fitAxisLabel(options, inputText, roomFit, fitLabel));
                } else if (wrappedLabel == null) {
                    if (keepsWrap) {
                        const preserveWrap: WrapOptions = {
                            ...lineWrap,
                            maxHeight: undefined,
                            overflow: 'preserve',
                        };
                        wrappedLabel = keptWithinLimits(
                            toWrappedLabel(wrapTextOrSegments(inputText, preserveWrap)),
                            fitLabel
                        );
                        wrapped ||= isWrapped(wrappedLabel, inputText);
                    }
                    gaveUp ||= wrappedLabel == null && hasRealChars(inputText);
                    if (wrappedLabel == null && oneLineFit != null) {
                        wrappedLabel = toWrappedLabel(fitLabelText(inputText, oneLineFit, fitLabel));
                    }
                }
            }

            const tickLabel = wrappedLabel ?? inputText;
            const isTruncated = tickLabel !== inputText && isLabelTruncated(tickLabel);

            wrapGaveUp ||= gaveUp;
            wrappedAny ||= wrapped;
            tickWrapped = wrapped;
            return {
                tick,
                tickId: '',
                tickLabel,
                isPrimary,
                index: i + rawFirstTickIndex,
                textUntruncated: isTruncated ? toPlainText(inputText) : undefined,
                fitSource: tickLabel === inputText ? undefined : inputText,
                fontSize,
                labelStyle,
                textMetrics: measureFittedLabel(tickLabel, fitLabel, fontSize, labelMeasurer),
                translation: BandScale.is(scale) ? translation : Math.floor(translation),
            };
        };

        // Positions in `ticks` of the labels that wrapped.
        const wrappedPositions: number[] = [];
        for (let i = 0; i < rawTicks.length; i++) {
            const datum = formatTick(i, false);
            if (datum == null) continue;
            if (tickWrapped) wrappedPositions.push(ticks.length);
            ticks.push(datum);
        }
        // Labels wrap together or not at all: once one cannot wrap to its band, the wrapped ones go back to one line.
        if (wrapGaveUp && wrappedAny) {
            for (const position of wrappedPositions) {
                ticks[position] = formatTick(ticks[position].index - rawFirstTickIndex, true)!;
            }
        }

        const idGenerator = createIdsGenerator();
        for (const datum of ticks) {
            const { tick, tickLabel } = datum;
            let tickId: string | undefined;
            if (isContinuous) {
                const tickValue = tick?.valueOf();
                if (Number.isFinite(tickValue)) {
                    tickId = idGenerator(`v:${tickValue}`);
                }
            }
            datum.tickId = tickId ?? idGenerator(`l:${isArray(tickLabel) ? toPlainText(tickLabel.flat()) : tickLabel}`);
        }
    });

    return ticks;
}

/** Whether wrapping split a label over more lines than it was formatted with. */
function isWrapped(text: NormalisedTextOrSegments | null, inputText: NormalisedTextOrSegments) {
    return text != null && text !== inputText && countLines(toPlainText(text)) > countLines(toPlainText(inputText));
}

/** A label's band widened by the unlabelled bands up to its nearest neighbour, so thinned labels wrap to their room. */
function labelBandwidth(
    scale: BandScale<unknown>,
    rawTicks: unknown[],
    convertOptions: { alignment: ScaleAlignment | undefined }
) {
    const { bandwidth, step } = scale;
    const positions = rawTicks.map((tick) => scale.convert(tick, convertOptions)).sort((a, b) => a - b);
    let gap = Infinity;
    for (let i = 1; i < positions.length; i++) {
        gap = Math.min(gap, positions[i] - positions[i - 1]);
    }
    return Number.isFinite(gap) && gap > step ? bandwidth + gap - step : bandwidth;
}

function toWrappedLabel(text: NormalisedTextOrSegments): NormalisedTextOrSegments | null {
    return isEmptyWrap(text) || text === EllipsisChar ? null : text;
}

export function isLabelFitEnabled(label: { maxWidth?: number; maxHeight?: number; minimumFontSize?: number }) {
    return label.maxWidth != null || label.maxHeight != null || label.minimumFontSize != null;
}

/** Truncating a label to fewer characters than this leaves it unreadable. */
export const MIN_TRUNCATED_CHARS = 3;

/** The characters a label keeps, ignoring the ellipsis and whitespace. */
export function keptChars(text: NormalisedTextOrSegments | undefined) {
    return toPlainText(text).replaceAll(EllipsisChar, '').replaceAll(/\s/g, '').length;
}

/** Whether wrapping gave up on a label: plain text comes back empty, rich text with no segments. */
export function isEmptyWrap(wrapped: NormalisedTextOrSegments) {
    return isArray(wrapped) ? wrapped.length === 0 : wrapped === '';
}

/** Whether labels are fitted to the room and caps at each rotation, rather than drawn as formatted. */
export function labelFitsRoom(label: {
    maxWidth?: number;
    maxHeight?: number;
    minimumFontSize?: number;
    truncate?: boolean;
}) {
    return isLabelFitEnabled(label) || label.truncate === true;
}

/** A cheap check, before fitting, for a label whose padded box at `rotation` degrees may not fit across the room. */
function roomExceeded(label: ChartAxisLabel, isVertical: boolean | undefined, room: number, rotation: number) {
    const { left, right, top, bottom } = expandLabelBoxExtent(label);
    const limit = room - (left + right + top + bottom);
    const angle = toRadians(rotation);
    const sin = Math.abs(Math.sin(angle));
    const cos = Math.abs(Math.cos(angle));
    return ({ width, height }: { width: number; height: number }) =>
        (isVertical ? width * cos + height * sin : width * sin + height * cos) > limit;
}

/** Characters truncation dropped from the labels, counting a hidden label as every character dropped. */
export function droppedLabelChars(ticks: TickDatum[]): number {
    let dropped = 0;
    for (const { tickLabel, fitSource, textUntruncated } of ticks) {
        if (fitSource == null) continue;
        const text = toPlainText(tickLabel);
        if (text === '') {
            dropped += toPlainText(fitSource).length;
        } else if (textUntruncated != null) {
            dropped += Math.max(1, textUntruncated.length - text.length + 1);
        }
    }
    return dropped;
}

/** Whether fitting hid every label, leaving the axis with nothing to show. */
export function fitHidesEveryLabel(ticks: TickDatum[]): boolean {
    let hidden = false;
    for (const { tickLabel, fitSource } of ticks) {
        if (toPlainText(tickLabel) !== '') return false;
        hidden ||= fitSource != null && toPlainText(fitSource) !== '';
    }
    return hidden;
}

/** The label engine's fit policy for an axis label bounded to `maxWidth` by `maxHeight`. */
function labelFitPolicy(
    label: { wrapping?: TextWrap; truncate?: boolean; minimumFontSize?: number },
    maxWidth: number,
    maxHeight: number,
    wrapping: TextWrap | undefined
): LabelFit {
    return {
        maxWidth,
        maxHeight,
        wrapping,
        overflowStrategy: labelFitOverflow(label),
        minimumFontSize: label.minimumFontSize,
        clipLineBreaks: true,
        hideOverflowingEllipsis: true,
    };
}

/** Fit options an axis label carries, at its axis or at one depth of a grouped axis. */
type AxisLabelFitOptions = Parameters<typeof expandLabelBoxExtent>[0] &
    FontOptions & {
        maxWidth?: number;
        maxHeight?: number;
        minimumFontSize?: number;
        truncate?: boolean;
    };

/**
 * The fit policy for a label turned by `rotation` degrees whose padded box, once turned, has `across` the
 * axis and `along` it to stay within. Every axis label is fitted through this, so the room is read one way.
 */
export function axisLabelFit(
    label: AxisLabelFitOptions,
    isVertical: boolean | undefined,
    across: number,
    along: number,
    rotation: number,
    wrapping: TextWrap | undefined
): LabelFit {
    const { left, right, top, bottom } = expandLabelBoxExtent(label);
    const angle = toRadians(rotation);
    const sin = Math.abs(Math.sin(angle));
    const cos = Math.abs(Math.cos(angle));
    // Wrapping and truncation cannot take a label below one line, so the room across never falls short of it.
    const lineHeight = drawnLineHeight(fontWithSize(label, label.minimumFontSize));
    const oneLine = isVertical
        ? lineHeight * sin + (left + right) * cos + (top + bottom) * sin
        : lineHeight * cos + (left + right) * sin + (top + bottom) * cos;
    const room = Math.max(across, oneLine);
    // Padding turns with the text, so its turned extent comes off each side of the room.
    const width = Math.max(0, (isVertical ? room : along) - (left + right) * cos - (top + bottom) * sin);
    const height = Math.max(0, (isVertical ? along : room) - (left + right) * sin - (top + bottom) * cos);
    const maxWidth = label.maxWidth ?? Infinity;
    const maxHeight = label.maxHeight ?? Infinity;
    if (rotation === 0) return labelFitPolicy(label, Math.min(width, maxWidth), Math.min(height, maxHeight), wrapping);
    return { ...labelFitPolicy(label, maxWidth, maxHeight, wrapping), rotated: { rotation, width, height } };
}

function measureFittedLabel(
    text: NormalisedTextOrSegments,
    label: ChartAxisLabel,
    fontSize: number | undefined,
    measurer?: ITextMeasurer
) {
    return fontSize == null
        ? measureLabelText(text, label, measurer)
        : measureLabelText(text, fontWithSize(label, fontSize));
}

function isLabelTruncated(text: NormalisedTextOrSegments) {
    return isArray(text) ? isSegmentTruncated(text.at(-1)) : isTextTruncated(toTextString(text));
}

function labelFitOverflow(label: { truncate?: boolean }): OverflowStrategy {
    return label.truncate === false ? 'hide' : 'ellipsis';
}

function fitAxisLabel(
    { labelFitCache }: { labelFitCache?: LabelFitCache },
    text: NormalisedTextOrSegments,
    fit: LabelFit | undefined,
    font: ChartAxisLabel
) {
    return labelFitCache?.fit(text, fit, font) ?? fitLabelTextAutoSize(text, fit, font);
}

/** The rotations a label tries in order, in degrees; a single rotation is a list of one. */
export function axisLabelRotations(rotation: number | number[] | undefined): number[] {
    if (rotation == null) return [0];
    return isArray(rotation) ? rotation : [rotation];
}

/**
 * Fits every label again from its formatted text to the room and caps, for drawing at `rotation` degrees, so the
 * collision check sees each label exactly as it will be drawn.
 */
export function fitTicksAtRotation<S extends Scale<D, number, TickInterval<S>>, D>(
    options: GenerateTicksOptions<S, D>,
    ticks: TickDatum[],
    rotation: number
): TickDatum[] {
    const axisFit = { fit: axisLabelFitAt(options, options.label, rotation, Infinity) };
    return ticks.map((tick) => {
        if (tick.isPrimary || tick.tickLabel == null) return tick;
        return fitTickAtRotation(options, tick, rotation, Infinity, tick.labelStyle == null ? axisFit : undefined);
    });
}

function axisLabelFitAt<S extends Scale<D, number, TickInterval<S>>, D>(
    options: GenerateTicksOptions<S, D>,
    label: ChartAxisLabel,
    rotation: number,
    along: number,
    wrapping = label.wrapping ?? 'never'
) {
    const room = options.labelRoom ?? options.sizeLimit ?? Infinity;
    return axisLabelFit(label, options.isVertical, room, along, rotation, wrapping);
}

/**
 * Fits one label again from its formatted text, at `rotation` degrees, to the room, `along` the axis and `maxWidth`,
 * wrapping as the label does unless `wrapping` says otherwise.
 */
export function fitTickAtRotation<S extends Scale<D, number, TickInterval<S>>, D>(
    options: GenerateTicksOptions<S, D>,
    tick: TickDatum,
    rotation: number,
    along: number,
    { fit, maxWidth = Infinity, wrapping }: { fit?: LabelFit; maxWidth?: number; wrapping?: TextWrap } = {}
): TickDatum {
    const label = tick.labelStyle ?? options.label;
    const source = tick.fitSource ?? tick.tickLabel!;
    const capped = maxWidth < (label.maxWidth ?? Infinity) ? { ...label, maxWidth } : label;
    const { text, fontSize } = fitAxisLabel(
        options,
        source,
        fit ?? axisLabelFitAt(options, capped, rotation, along, wrapping),
        label
    );
    return withFittedText(tick, label, source, text, fontSize);
}

/** The label truncated to a bare ellipsis, which the label engine never fits to on its own. */
export function ellipsisTick<S extends Scale<D, number, TickInterval<S>>, D>(
    options: GenerateTicksOptions<S, D>,
    tick: TickDatum
): TickDatum {
    const label = tick.labelStyle ?? options.label;
    return withFittedText(tick, label, tick.fitSource ?? tick.tickLabel!, EllipsisChar, tick.fontSize);
}

function withFittedText(
    tick: TickDatum,
    label: ChartAxisLabel,
    source: NormalisedTextOrSegments,
    text: NormalisedTextOrSegments,
    fontSize: number | undefined
): TickDatum {
    return {
        ...tick,
        tickLabel: text,
        fitSource: source,
        fontSize,
        textUntruncated: isLabelTruncated(text) ? toPlainText(source) : undefined,
        textMetrics: measureFittedLabel(text, label, fontSize),
    };
}

export function withTemporaryDomain<S extends Scale<D, number, TickInterval<S>>, D>(
    scale: S,
    temporaryDomain: D[],
    callback: () => void
): void {
    const originalDomain = scale.snapshotDomain();
    try {
        scale.domain = temporaryDomain;
        callback();
    } finally {
        scale.restoreDomain(originalDomain);
    }
}

function axisTickFormatter<S extends Scale<D, number, TickInterval<S>>, D>(
    labelEnabled: boolean,
    generatePrimaryTicks: boolean,
    niceDomain: D[],
    rawTicks: any[],
    fractionDigits: number,
    timeInterval: AnyTimeInterval | undefined,
    tickFormatter: GenerateTicksOptions<S, D>['tickFormatter']
) {
    const dateStyle: DateFormatterStyle = generatePrimaryTicks ? 'component' : 'long';
    const parentInterval = generatePrimaryTicks && timeInterval != null ? intervalHierarchy(timeInterval) : undefined;

    const primaryFormatter = generatePrimaryTicks
        ? tickFormatter(niceDomain, rawTicks, true, fractionDigits, parentInterval, dateStyle)
        : null;

    const defaultFormatter = labelEnabled
        ? tickFormatter(niceDomain, rawTicks, false, fractionDigits, timeInterval, dateStyle)
        : null;

    return (isPrimary: boolean, tick: D, index: number) => {
        if (isPrimary) {
            return primaryFormatter?.(tick, index) ?? String(tick);
        }
        // A disabled base tier yields a null defaultFormatter; emit empty text so the base labels stay
        // hidden while an enabled parent (primary) tier still renders.
        return defaultFormatter == null ? '' : (defaultFormatter(tick, index) ?? String(tick));
    };
}

export function getTimeIntervalTicks<S extends Scale<D, number, TickInterval<S>>, D>(
    scale: S,
    visibleRange: [number, number],
    tickCount: number,
    maxTickCount: number,
    tickParams: Readonly<ScaleTickParams<any>>,
    timeInterval: AnyTimeInterval,
    reverse: boolean,
    minimumTimeGranularity?: AgTimeIntervalUnit
) {
    if (!TimeScale.is(scale) && !DiscreteTimeScale.is(scale)) return;

    const parentInterval = intervalHierarchy(timeInterval);

    if (parentInterval == null) return;
    if (reverse) {
        visibleRange = [1 - visibleRange[1], 1 - visibleRange[0]];
    }

    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
    const dv0 = Math.min(scale.domain[0].valueOf() as number, scale.domain.at(-1)!.valueOf() as number);
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
    const dv1 = Math.max(scale.domain[0].valueOf() as number, scale.domain.at(-1)!.valueOf() as number);
    const domainReversed = dv0 !== scale.domain[0].valueOf();

    // Generate at least one tick outside the range on each side
    let [dp0, dp1] = intervalExtent(new Date(dv0), new Date(dv1), visibleRange);
    dp0 = intervalFloor(parentInterval, dp0);
    if (dp0.valueOf() >= dv0) {
        dp0 = intervalPrevious(parentInterval, dp0);
    }
    dp1 = intervalCeil(parentInterval, dp1);
    if (dp1.valueOf() <= dv1) {
        dp1 = intervalNext(parentInterval, dp1);
    }

    const primaryTicks = intervalRange(parentInterval, dp0, dp1);
    const milliseconds = intervalMilliseconds(timeInterval);
    const skipFirstPrimaryTick = OrdinalTimeScale.is(scale);
    const intervalTickParams = { ...tickParams, interval: timeInterval };
    const ticks = [];

    let primaryTicksIndices: Set<number> | undefined;
    let parentLevelMode: ParentLevelMode;
    let alignment: ScaleAlignment | undefined;
    let ordinalTickStep = 0;
    let interiorPeriods = 0;
    let interiorStepTicks = false;

    if (OrdinalTimeScale.is(scale)) {
        const timeIntervalGranularity = intervalUnit(timeInterval);
        parentLevelMode =
            minimumTimeGranularity != null &&
            intervalMilliseconds(minimumTimeGranularity) >= intervalMilliseconds(timeIntervalGranularity)
                ? ParentLevelMode.OrdinalTimeStepTicks
                : ParentLevelMode.OrdinalTimeScaleTicks;
        alignment = ScaleAlignment.Trailing;

        // The tick algorithm will try lower tick counts when labels don't fit
        // The tick count doesn't match exactly what we do here - so we just use it as a guideline
        const tickDensity = tickCount / maxTickCount;
        const baseTickStep = scale.bandCount(visibleRange) / (tickDensity * DENSE_TICK_COUNT);
        ordinalTickStep = TICK_STEP_VALUES.findLast((t) => baseTickStep >= t) ?? 1;
    } else if (
        UnitTimeScale.is(scale) &&
        (scale.interval == null || intervalMilliseconds(scale.interval) >= milliseconds)
    ) {
        parentLevelMode = ParentLevelMode.UnitTimeScaleTicks;
    } else {
        // Can be a unit time scale where the current interval is greater than the unit interval
        parentLevelMode = ParentLevelMode.ContinuousTimeScaleTicks;
        alignment = ScaleAlignment.Interpolate;
    }

    for (let i = 0; i < primaryTicks.length - 1; i++) {
        const p0 = primaryTicks[i];
        const p1 = primaryTicks[i + 1];

        const first = i === 0;
        const last = i === primaryTicks.length - 2;

        const dp = p1.valueOf() - p0.valueOf();
        const pVisibleRange: [number, number] = [
            Math.max((dv0 - p0.valueOf()) / dp, 0),
            Math.min((dv1 - p0.valueOf()) / dp, 1),
        ];

        let intervalTicks: Date[];
        switch (parentLevelMode) {
            case ParentLevelMode.ContinuousTimeScaleTicks:
                intervalTicks = createTimeScaleTicks(intervalTickParams.interval, [p0, p1], pVisibleRange, true);
                break;
            case ParentLevelMode.UnitTimeScaleTicks: {
                const scaleTicks = scale.ticks(intervalTickParams, [p0, p1], pVisibleRange);
                intervalTicks = scaleTicks?.ticks ?? [];
                break;
            }
            case ParentLevelMode.OrdinalTimeScaleTicks: {
                // ticks() flips the visible range of a reversed domain, but this one is already in date order.
                const ordinalTicks = (scale as unknown as OrdinalTimeScale).ticks(
                    intervalTickParams,
                    [p0, p1],
                    domainReversed ? [1 - pVisibleRange[1], 1 - pVisibleRange[0]] : pVisibleRange,
                    { extend: true, dropInitial: true }
                );
                intervalTicks = ordinalTicks?.ticks ?? [];
                break;
            }
            case ParentLevelMode.OrdinalTimeStepTicks:
                intervalTicks = (scale as unknown as OrdinalTimeScale).stepTicks(
                    ordinalTickStep,
                    [p0, p1],
                    undefined,
                    !last
                );
                break;
        }

        dropFirstWhile(intervalTicks, (firstTick) => firstTick.valueOf() < p0.valueOf());

        if (!last) {
            dropLastWhile(intervalTicks, (lastTick) => {
                switch (parentLevelMode) {
                    case ParentLevelMode.ContinuousTimeScaleTicks:
                    case ParentLevelMode.OrdinalTimeScaleTicks:
                        return lastTick.valueOf() + milliseconds > p1.valueOf();
                    case ParentLevelMode.UnitTimeScaleTicks:
                    case ParentLevelMode.OrdinalTimeStepTicks:
                        return lastTick.valueOf() >= p1.valueOf();
                }
            });
        }

        if (intervalTicks.length === 0) continue;

        if (!first && !last) {
            interiorPeriods++;
            interiorStepTicks ||= intervalTicks.length > 1;
        }

        const firstTick = intervalTicks[0];
        const firstTickDiff = compareDates(firstTick, p0);
        const firstPrimary =
            parentLevelMode === ParentLevelMode.ContinuousTimeScaleTicks
                ? firstTickDiff === 0
                : firstTickDiff <= milliseconds;

        if (firstPrimary && (!skipFirstPrimaryTick || !first)) {
            primaryTicksIndices ??= new Set();
            primaryTicksIndices.add(ticks.length);
        }

        ticks.push(...intervalTicks);
    }

    // If there's only one primary tick, and it's the first tick, don't show primary ticks
    if (primaryTicksIndices?.size === 1 && primaryTicksIndices.has(0)) {
        primaryTicksIndices = undefined;
    }

    // Step ticks that only mark each whole period's start are the parent interval's ticks, labelled one level too fine.
    const collapsedToParent =
        parentLevelMode === ParentLevelMode.OrdinalTimeStepTicks && interiorPeriods > 0 && !interiorStepTicks;
    const promotedInterval =
        collapsedToParent && intervalHierarchy(parentInterval) != null ? parentInterval : undefined;

    return { ticks, primaryTicksIndices, alignment, promotedInterval };
}

export function timeIntervalMaxLabelSize(
    label: ChartAxisLabel,
    primaryLabel: ChartAxisLabel | undefined,
    domain: Date[],
    timeInterval: AgTimeInterval | AgTimeIntervalUnit,
    fitOptions?: LabelFit
) {
    const specifier = labelSpecifier(label.format, timeInterval);

    if (specifier == null) {
        return { width: 0, height: 0 };
    }

    const labelFormatter = buildDateFormatter(specifier);
    const hierarchy = timeInterval == null ? undefined : intervalHierarchy(timeInterval);
    const primarySpecifier = labelSpecifier(primaryLabel?.format, hierarchy);
    const primaryLabelFormatter = primarySpecifier == null ? labelFormatter : buildDateFormatter(primarySpecifier);

    const d0 = new Date(domain[0]);
    const d1 = new Date(domain.at(-1)!);

    const hierarchyRange =
        hierarchy == null
            ? undefined
            : intervalRange(hierarchy, new Date(domain[0]), new Date(domain.at(-1)!), { extend: true });

    const measurer = cachedTextMeasurer(label);
    // Without primary labels, the labels at hierarchy boundaries are secondary labels, fitted as the rest.
    const primaryFitOptions = primaryLabel?.enabled === true ? undefined : fitOptions;
    const measureFitted = (text: string, font: ChartAxisLabel, fit: LabelFit | undefined) => {
        if (fit == null) return measureLabelText(text, font, measurer);
        const fitted = fitLabelTextAutoSize(text, fit, label);
        return measureFittedLabel(fitted.text, font, fitted.fontSize);
    };

    let maxWidth = 0;
    let maxHeight = 0;
    if (labelFormatter != null) {
        const padding = expandLabelBoxExtent(label);
        const xPadding = padding.left + padding.right;
        const yPadding = padding.top + padding.bottom;
        let l0: Date;
        let l1: Date;
        if (hierarchyRange != null && hierarchyRange.length > 1) {
            l0 = hierarchyRange[0];
            l1 = hierarchyRange[1];
        } else {
            l0 = d0;
            l1 = d1;
        }
        const labelRange = intervalRange(timeInterval, l0, l1, { limit: 50 });
        for (const date of labelRange) {
            const { width, height } = measureFitted(labelFormatter(date), label, fitOptions);
            maxWidth = Math.max(maxWidth, width + xPadding);
            maxHeight = Math.max(maxHeight, height + yPadding);
        }
    }

    if (primaryLabelFormatter != null && hierarchyRange != null) {
        const padding = expandLabelBoxExtent(primaryLabel);
        const xPadding = padding.left + padding.right;
        const yPadding = padding.top + padding.bottom;
        // The estimate uses the axis label's font, at the parent level's line height.
        const lineHeight = primaryLabel?.lineHeight ?? label.lineHeight;
        const primaryFont = lineHeight === label.lineHeight ? label : { ...label, lineHeight };
        for (const date of hierarchyRange) {
            const { width, height } = measureFitted(primaryLabelFormatter(date), primaryFont, primaryFitOptions);

            maxWidth = Math.max(maxWidth, width + xPadding);
            maxHeight = Math.max(maxHeight, height + yPadding);
        }
    }

    return {
        width: Math.ceil(maxWidth),
        height: Math.ceil(maxHeight),
    };
}

export function getTextBaseline(
    parallel: boolean,
    labelRotation: number,
    sideFlag: ChartAxisLabelFlipFlag,
    parallelFlipFlag: ChartAxisLabelFlipFlag
): VerticalAlign {
    if (parallel && labelRotation === 0) {
        return sideFlag * parallelFlipFlag === -1 ? 'top' : 'bottom';
    }
    return 'middle';
}

export function getTextAlign(
    parallel: boolean,
    labelRotation: number,
    sideFlag: ChartAxisLabelFlipFlag,
    regularFlipFlag: ChartAxisLabelFlipFlag
): ResolvedTextAlign {
    const alignFlag = labelRotation > 0 && labelRotation <= Math.PI ? -1 : 1;

    if (parallel) {
        if (labelRotation === 0) {
            return 'center';
        }
        if (sideFlag * alignFlag === -1) {
            return 'right';
        }
    } else if (sideFlag * regularFlipFlag === -1) {
        return 'right';
    }

    return 'left';
}

function labelSpecifier(
    format: ChartAxisLabel['format'] | undefined,
    timeInterval: AgTimeInterval | AgTimeIntervalUnit | undefined
): string | undefined {
    if (format == null) return;
    if (typeof format === 'string') {
        return format;
    } else if (isPlainObject(format) && timeInterval != null) {
        return (format as Record<string, string>)[intervalUnit(timeInterval)];
    }
}

export function calculateLabelRotation(
    rotation?: number,
    parallel?: boolean,
    axisRotation: number = 0
): {
    configuredRotation: number;
    defaultRotation: number;
    parallelFlipFlag: ChartAxisLabelFlipFlag;
    regularFlipFlag: ChartAxisLabelFlipFlag;
} {
    const configuredRotation = normalizeAngle360FromDegrees(rotation);
    const parallelFlipFlag = configuredRotation === 0 && axisRotation >= 0 && axisRotation <= Math.PI ? -1 : 1;
    const regularFlipFlag =
        configuredRotation === 0 && axisRotation - Math.PI / 2 >= 0 && axisRotation - Math.PI / 2 <= Math.PI ? -1 : 1;
    const defaultRotation = parallel ? parallelFlipFlag * (Math.PI / 2) : 0;

    return { configuredRotation, defaultRotation, parallelFlipFlag, regularFlipFlag };
}
