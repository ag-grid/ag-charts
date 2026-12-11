import type {
    BBox,
    BoxBounds,
    CallbackParamRules,
    DomainWithMetadata,
    DynamicContext,
    LabelFit,
    Mutable,
    NormalisedHistogramSeriesOptions,
    NormalisedHistogramSeriesOwnOptions,
    NormalisedHistogramSeriesStyle,
    NormalisedTextOrSegments,
    PlacedLabel,
    Point,
    PointLabelDatum,
    PositionedCandidateResolver,
    QuadtreeNearest,
    RequireOptional,
    RestingItemStyles,
    Selection,
    Text,
} from 'ag-charts-core';
import {
    ChartAxisDirection,
    Group,
    PointerEvents,
    Rect,
    addValues,
    applyBarLabelOrientation,
    applyPlacedBarLabelVisibility,
    barLabelOrientation,
    barLabelPropsRouteThroughEngine,
    barLabelPropsUsePositionedCandidates,
    barLabelResolvesOrientation,
    barLabelRotation,
    barLabelUsesPositionedCandidates,
    buildBarLabelData,
    buildBarPositionedLabelDatum,
    clamp,
    createBigIntBins,
    createBigIntTickBins,
    createTicks,
    deepClone,
    findMinMax,
    fontWithSize,
    insideAnchorSpacing,
    isBigInt,
    isDate,
    isNumber,
    isNumericValue,
    itemLabelInset,
    maxValue,
    measureLabelText,
    mergeDefaults,
    resolveLabelFit,
    tickStep,
    toArray,
    toNumber,
    upsertNodeDatum,
    withoutCasts,
} from 'ag-charts-core';
import type {
    AgDrawingMode,
    AgHistogramSeriesBinParams,
    AgHistogramSeriesItemStylerParams,
    AgHistogramSeriesLabelFormatterParams,
    AgHistogramSeriesStylerParams,
    AgItemShadowStyle,
    AgNumericValue,
} from 'ag-charts-types';

import type { ChartRegistry } from '../../../module/moduleContext';
import { fromToMotion } from '../../../motion/fromToMotion';
import type { ChartAxis } from '../../chartAxis';
import { addAccumulated, area, groupAverage, groupCount, groupSum } from '../../data/aggregateFunctions';
import type { DataController } from '../../data/dataController';
import type {
    AggregatePropertyDefinition,
    DataGroup,
    GroupByFn,
    GroupedData,
    ProcessedOutputDiff,
} from '../../data/dataModel';
import { fixNumericExtent } from '../../data/dataModel';
import type { PropertyDefinition } from '../../data/dataModelTypes';
import {
    SORT_DOMAIN_GROUPS,
    createDatumId,
    keyProperty,
    processedDataIsAnimatable,
    rowCountProperty,
    valueProperty,
} from '../../data/processors';
import { expandPlacementLabelBoxExtent, resolvePlacementLabelBoxExtent } from '../../label';
import {
    adjustLabelPlacement,
    barLabelDataContext,
    barLabelObstaclesFor,
    buildBarLabelCandidates,
    createBarCandidateStyleResolver,
    createBarPositionedCandidateResolver,
    fitLabelToContainerAutoSize,
    insideBarLabelBounds,
    pickPlacementStyle,
    styledBarLabelBox,
    toResolvedPlacement,
    updateLabelNode,
} from '../../labelUtil';
import type { BarLabelPlacement, BarPositionedCandidate } from '../../labelUtil';
import type { CategoryLegendDatum, ChartLegendType } from '../../legend/legendDatum';
import type { LegendSymbolOptions } from '../../legend/legendSymbol';
import { type TooltipContent, type TooltipContentDataRow } from '../../tooltip/tooltip';
import type { PickFocusInputs, SeriesNodePickMatch } from '../pickTypes';
import { SeriesNodePickMode } from '../pickTypes';
import type { SeriesNodeStyleContext } from '../series';
import { resetLabelFn, seriesLabelFadeInAnimation } from '../seriesLabelUtil';
import { toHighlightString } from '../seriesProperties';
import { HighlightState } from '../seriesTypes';
import { getItemStyles } from '../util';
import {
    collapsedStartingBarPosition,
    computeBarFocusBounds,
    prepareBarAnimationFunctions,
    resetBarSelectionsDirect,
    resetBarSelectionsFn,
} from './barUtil';
import {
    CartesianSeries,
    DEFAULT_CARTESIAN_DIRECTION_KEYS,
    DEFAULT_CARTESIAN_DIRECTION_NAMES,
} from './cartesianSeries';
import type {
    CartesianAnimationDataOf,
    CartesianCreateNodeDataContext,
    CartesianSeriesNodeDataContext,
    CartesianSeriesNodeDatum,
    CartesianSeriesTypes,
} from './cartesianSeriesTypes';
import { addHitTestersToQuadtree, findQuadtreeMatch } from './quadtreeUtil';

const defaultBinCount = 10;

/** True when a value can be converted to a BigInt without throwing — a bigint, or an integral number. */
function isBigIntConvertible(value: AgNumericValue): boolean {
    return typeof value === 'bigint' || Number.isInteger(value);
}

type HistogramAnimationData = CartesianAnimationDataOf<HistogramSeriesTypes>;

/** Bin boundaries are `bigint` for a BigInt x-column and `number` otherwise. */
type BinDomain = [AgNumericValue, AgNumericValue];

interface CalculatedBin {
    domain: BinDomain;
    /** Zero-based positional index of the bin within the series; defined for every bin, including empty ones. */
    binIndex: number;
    datum: any[];
    frequency: number;
    /** Bar height value; area-adjusted when areaPlot is enabled. Kept exact (bigint) for a summed bigint yKey column. */
    total: AgNumericValue;
    /** Raw aggregated yKey value, independent of areaPlot. */
    aggregatedValue: AgNumericValue;
}

interface HistogramSeriesNodeDataContext extends CartesianSeriesNodeDataContext<HistogramNodeDatum> {
    styles: SeriesNodeStyleContext<NormalisedHistogramSeriesStyle>;
}

export interface HistogramNodeDatum extends CartesianSeriesNodeDatum {
    // Bins aggregate many datums, so they carry an explicit stable id rather than the 1:1-series datumIndex match.
    readonly itemId: string;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly topLeftCornerRadius: boolean;
    readonly topRightCornerRadius: boolean;
    readonly bottomRightCornerRadius: boolean;
    readonly bottomLeftCornerRadius: boolean;
    readonly clipBBox?: BBox;
    readonly binIndex: number;
    readonly binRange: [AgNumericValue, AgNumericValue];
    readonly aggregatedValue: AgNumericValue;
    // Plotted bar height the crosshair snaps to (area-adjusted); the raw value is `aggregatedValue`.
    readonly cumulativeValue: number;
    readonly frequency: number;
    readonly label?: {
        readonly text: NormalisedTextOrSegments;
        /** Reduced font size the text was fitted at; `undefined` when it renders at the configured size. */
        fittedFontSize?: number;
        // Mutable so the placement engine can retarget the label to a chosen candidate's anchor.
        x: number;
        y: number;
        textAlign: CanvasTextAlign;
        textBaseline: CanvasTextBaseline;
        rotation: number;
        /** Bar rect an orientation candidate must fit within; unset for outside placements. */
        readonly region?: BoxBounds;
        /** Flush offset written by the placement engine to keep a rotated label inside its region. */
        offsetX?: number;
        offsetY?: number;
        /** Granular resolved placement, coarsened to select placement styles. */
        placement?: BarLabelPlacement;
        /** Pre-positioned cascade candidates, present only when the label routes through the engine. */
        candidates?: BarPositionedCandidate[];
        /** Engine-routed label the placement engine dropped (no candidate fit); rendered invisible. */
        hidden?: boolean;
    };
    // Required for types
    readonly crisp: boolean;
    readonly opacity?: number;
    style?: RequireOptional<NormalisedHistogramSeriesStyle>;
}

/**
 * Consolidated type interface for HistogramSeries.
 * Defines all type parameters in one place for the series.
 */
interface HistogramSeriesTypes extends CartesianSeriesTypes {
    readonly node: Rect<HistogramNodeDatum>;
    readonly options: NormalisedHistogramSeriesOwnOptions;
    readonly datum: HistogramNodeDatum;
    readonly label: HistogramNodeDatum;
    readonly context: HistogramSeriesNodeDataContext;
    readonly stackContext: never;
    readonly createNodeDataContext: HistogramSeriesNodeDatumContext;
}

/** Context object caching expensive lookups for createNodeData(). */
interface HistogramSeriesNodeDatumContext extends CartesianCreateNodeDataContext<HistogramNodeDatum> {
    // Pre-computed values specific to histogram
    readonly yAxisReversed: boolean;

    // Histogram-specific property lookups
    readonly label: NormalisedHistogramSeriesOptions['label'];
    readonly labelFit: LabelFit | undefined;
    /** The inset labels keep inside a bin drawn with the series stroke. */
    readonly itemPadding: number;
    /** Whether an item styler can draw a bin with its own stroke, so its label keeps that bin's inset instead. */
    readonly restingLabelStyles: boolean;
}

export class HistogramSeries extends CartesianSeries<HistogramSeriesTypes> {
    static override readonly className = 'HistogramSeries';
    static readonly type = 'histogram' as const;

    /** The series-level style before any styler, highlight or selection overrides. */
    private baseStyle(): RequireOptional<NormalisedHistogramSeriesStyle> & { opacity: number } {
        const { fill, fillOpacity, stroke, strokeWidth, strokeOpacity, lineDash, lineDashOffset, cornerRadius } =
            this.options;
        return {
            fill,
            fillOpacity,
            stroke,
            strokeWidth,
            strokeOpacity,
            lineDash,
            lineDashOffset,
            cornerRadius,
            opacity: 1,
        };
    }

    override createNodeParams(datum: HistogramNodeDatum) {
        return {
            ...super.createNodeParams(datum),
            xKey: this.options.xKey,
            yKey: this.options.yKey,
            binIndex: datum.binIndex,
            binRange: datum.binRange,
            aggregatedValue: datum.aggregatedValue,
            frequency: datum.frequency,
        };
    }

    constructor(moduleCtx: DynamicContext<ChartRegistry>) {
        super({
            moduleCtx,
            propertyKeys: DEFAULT_CARTESIAN_DIRECTION_KEYS,
            propertyNames: DEFAULT_CARTESIAN_DIRECTION_NAMES,
            categoryKey: undefined,
            pickModes: [SeriesNodePickMode.NEAREST_NODE, SeriesNodePickMode.EXACT_SHAPE_MATCH],
            datumSelectionGarbageCollection: true,
            animationAlwaysPopulateNodeData: true,
            alwaysClip: true,
            animationResetFns: {
                datum: resetBarSelectionsFn,
                label: resetLabelFn,
            },
        });
    }

    calculatedBins: CalculatedBin[] = [];

    override get hasData(): boolean {
        return this.calculatedBins.length > 0;
    }

    private computeBins(xExtent: AgNumericValue[]): BinDomain[] {
        const x0 = xExtent[0];
        const x1 = xExtent[1];
        // BigInt boundaries need both endpoints integral, else BigInt() throws — fall back to the Number path.
        const bigIntExtent = (isBigInt(x0) || isBigInt(x1)) && isBigIntConvertible(x0) && isBigIntConvertible(x1);

        if (isNumber(this.options.binCount)) {
            return bigIntExtent
                ? createBigIntBins(BigInt(x0), BigInt(x1), this.options.binCount)
                : this.calculateNiceBins([Number(x0), Number(x1)], this.options.binCount);
        }

        return (
            this.options.bins ??
            (bigIntExtent
                ? createBigIntTickBins(BigInt(x0), BigInt(x1), defaultBinCount)
                : this.deriveBins([Number(x0), Number(x1)]))
        );
    }

    // Unifies the ways the user can specify bins, as [[min1, max1], [min2, max2], ...].
    private deriveBins(xDomain: [number, number]): [number, number][] {
        const binStarts = createTicks(xDomain[0], xDomain[1], defaultBinCount).ticks;
        const binSize = tickStep(xDomain[0], xDomain[1], defaultBinCount);
        const [firstBinEnd] = binStarts;

        const expandStartToBin = (n: number): [number, number] => [n, n + binSize];
        return [[firstBinEnd - binSize, firstBinEnd], ...binStarts.map(expandStartToBin)];
    }

    private calculateNiceBins(domain: number[], binCount: number): [number, number][] {
        const startGuess = Math.floor(domain[0]);
        const stop = domain[1];

        const segments = binCount === 0 ? 1 : binCount;
        const { start, binSize } = this.calculateNiceStart(startGuess, stop, segments);

        return this.getBins(start, stop, binSize, segments);
    }

    private getBins(start: number, stop: number, step: number, count: number): [number, number][] {
        const bins: [number, number][] = [];
        const precision = this.calculatePrecision(step);

        for (let i = 0; i < count; i++) {
            const a = Math.round((start + i * step) * precision) / precision;
            let b = Math.round((start + (i + 1) * step) * precision) / precision;
            if (i === count - 1) {
                b = Math.max(b, stop);
            }

            bins[i] = [a, b];
        }

        return bins;
    }

    private calculatePrecision(step: number): number {
        let precision = 10;
        if (Number.isFinite(step) && step > 0) {
            while (step < 1) {
                precision *= 10;
                step *= 10;
            }
        }
        return precision;
    }

    private calculateNiceStart(a: number, b: number, segments: number): { start: number; binSize: number } {
        const binSize = Math.abs(b - a) / segments;
        const order = Math.floor(Math.log10(binSize));
        const magnitude = Math.pow(10, order);

        const start = Math.floor(a / magnitude) * magnitude;

        return {
            start,
            binSize,
        };
    }

    override async processData(dataController: DataController) {
        const { visible } = this;
        const { xKey, yKey, areaPlot, aggregation } = this.options;

        const xScale = this.axes[ChartAxisDirection.X]?.scale;
        const yScale = this.axes[ChartAxisDirection.Y]?.scale;
        const { xScaleType, yScaleType } = this.getScaleInformation({ yScale, xScale });

        const visibleProps = visible ? {} : { forceValue: 0 };

        const props: PropertyDefinition<any>[] = [keyProperty(xKey, xScaleType), SORT_DOMAIN_GROUPS];

        const makeAggregate = (id: string): AggregatePropertyDefinition<any, any, any> => {
            if (yKey != null && aggregation === 'sum') return groupSum(id, { visible });
            if (yKey != null && aggregation === 'mean') return groupAverage(id, { visible });
            return groupCount(id, { visible });
        };

        if (yKey == null) {
            // Special property - data model needs at least one value property to perform grouping.
            props.push(rowCountProperty('count'));
        } else {
            props.push(valueProperty(yKey, yScaleType, { invalidValue: undefined, ...visibleProps }));
        }

        // `groupAgg` drives the bar height and the y-axis domain; it is area-adjusted when areaPlot is on.
        const heightAgg = makeAggregate('groupAgg');
        props.push(areaPlot ? area('groupAgg', heightAgg) : heightAgg);
        if (areaPlot) {
            // areaPlot only affects rendering, so `aggregatedValue` uses un-adjusted `rawAgg`, not area-divided `groupAgg`.
            props.push(makeAggregate('rawAgg'));
        }

        let calculatedBinDomains: BinDomain[] = [];
        const groupByFn: GroupByFn = (dataSet) => {
            const xExtent = fixNumericExtent(dataSet.domain.keys[0]);
            if (xExtent.length === 0) {
                // No buckets can be calculated.
                dataSet.domain.groups = [];
                return () => [];
            }

            const bins = this.computeBins(xExtent);
            const binCount = bins.length;
            calculatedBinDomains = [...bins];

            return (keys) => {
                let xValue = keys[0];
                if (isDate(xValue)) {
                    xValue = xValue.getTime();
                }
                if (!isNumericValue(xValue)) return [];

                for (let i = 0; i < binCount; i++) {
                    const nextBin = bins[i];
                    if (xValue >= nextBin[0] && xValue < nextBin[1]) {
                        return nextBin;
                    }
                    if (i === binCount - 1 && xValue <= nextBin[1]) {
                        // Handle edge case of a value being at the maximum extent, and the
                        // final bin aligning with it.
                        return nextBin;
                    }
                }

                return [];
            };
        };

        const { dataModel, processedData: p } = await this.requestDataModel<any, any, true>(dataController, this.data, {
            props,
            groupByFn,
        });
        const processedData = p as any as GroupedData<any>;

        const groups = new Map<string, { group: DataGroup; groupIndex: number }>();
        for (const [groupIndex, group] of processedData.groups.entries()) {
            const domain = group.keys;
            groups.set(createDatumId(...domain), { group, groupIndex });
        }

        this.calculatedBins = calculatedBinDomains.map((domain, binIndex): CalculatedBin => {
            const g = groups.get(createDatumId(...domain));

            if (g) {
                const { group, groupIndex } = g;
                const [groupAgg = [0, 0], rawAgg] = group.aggregation;
                const datum = [...dataModel.forEachDatum(this, processedData, group, groupIndex)];
                const frequency = this.frequency(group);
                // addAccumulated keeps bigint sums exact and tolerates a Number-seeded unused-sign accumulator.
                const total = addAccumulated(groupAgg[0], groupAgg[1]);
                // `aggregatedValue` ignores areaPlot's width-division (see `rawAgg` in processData).
                const aggregatedValue = rawAgg == null ? total : addAccumulated(rawAgg[0], rawAgg[1]);
                return { domain, datum, binIndex, frequency, total, aggregatedValue };
            } else {
                return { domain, datum: [], binIndex, frequency: 0, total: 0, aggregatedValue: 0 };
            }
        });

        this.animationState.transition('updateData');
    }

    override xCoordinateRange(): [number, number] {
        return [Number.NaN, Number.NaN];
    }

    override yCoordinateRange(): [number, number] {
        return [Number.NaN, Number.NaN];
    }

    override getSeriesDomain(direction: ChartAxisDirection): DomainWithMetadata<any> {
        const { processedData, dataModel } = this;

        if (!processedData || !dataModel || this.calculatedBins.length === 0) return { domain: [] };

        const yDomain = dataModel.getDomain(this, `groupAgg`, 'aggregate', processedData).domain;
        const xDomainMin = this.calculatedBins[0].domain[0];
        const xDomainMax = this.calculatedBins[(this.calculatedBins?.length ?? 0) - 1].domain[1];
        if (direction === ChartAxisDirection.X) {
            return { domain: fixNumericExtent([xDomainMin, xDomainMax]) };
        }

        return { domain: fixNumericExtent(yDomain) };
    }

    override getSeriesRange(_direction: ChartAxisDirection, [r0, r1]: [any, any]): [number, number] {
        const { dataModel, processedData } = this;
        if (!dataModel || processedData?.type !== 'grouped') return [Number.NaN, Number.NaN];

        const xScale = this.axes[ChartAxisDirection.X]!.scale;

        const yMin = 0;
        let yMax: AgNumericValue = -Infinity;
        for (const { keys, aggregation } of processedData.groups) {
            const [[negativeAgg, positiveAgg] = [0, 0]] = aggregation;
            const [xDomainMin, xDomainMax] = keys;

            const [x0, x1] = findMinMax([xScale.convert(xDomainMin), xScale.convert(xDomainMax)]);

            if (x1 >= r0 && x0 <= r1) {
                // Sum exactly (operands may be bigint); toNumber narrows the number-typed return once below.
                yMax = maxValue(yMax, addValues(negativeAgg, positiveAgg));
            }
        }

        if (yMin > yMax) return [Number.NaN, Number.NaN];

        return [yMin, toNumber(yMax)];
    }

    private frequency(group: DataGroup) {
        return group.datumIndices.reduce((acc, datumIndices) => acc + datumIndices.length, 0);
    }

    /**
     * Creates the shared context for datum creation.
     * Caches expensive lookups and computations that are constant across all datums.
     *
     * Note: rawData and xValues are empty arrays because HistogramSeries
     * iterates over calculatedBins rather than raw data.
     */
    protected override createNodeDatumContext(
        xAxis: ChartAxis,
        yAxis: ChartAxis
    ): HistogramSeriesNodeDatumContext | undefined {
        const { xKey, yKey, xName, yName, label } = this.options;
        const { contextNodeData, processedData } = this;

        const canIncrementallyUpdate = contextNodeData?.nodeData != null && processedData?.changeDescription != null;

        return {
            // Axes (from template method parameters)
            xAxis,
            yAxis,

            // Scales
            xScale: xAxis.scale,
            yScale: yAxis.scale,
            yAxisReversed: yAxis.isReversed(),

            // Data source (empty arrays - histogram uses calculatedBins instead)
            rawData: [],
            xValues: [],

            // Property lookups
            xKey,
            yKey,
            xName,
            yName,
            label,
            labelFit: resolveLabelFit(label, !label.collision.alwaysShow),
            itemPadding: itemLabelInset(this.options.itemPadding, this.options.stroke, this.options.strokeWidth),
            restingLabelStyles: this.restingStyles.enabled,

            // Animation flag
            animationEnabled: !this.ctx.animationManager.isSkipped(),

            // Incremental update support
            canIncrementallyUpdate,
            nodes: canIncrementallyUpdate ? contextNodeData.nodeData : [],
            nodeIndex: 0,
        };
    }

    /** The standardised bin metadata passed to every histogram callback. */
    private binParams(bin: CalculatedBin): AgHistogramSeriesBinParams<any> {
        const { datum, binIndex, domain: binRange, aggregatedValue, frequency } = bin;
        return { datum: undefined, datums: datum, binIndex, binRange, aggregatedValue, frequency };
    }

    /**
     * Creates label data for a histogram bin if labels are enabled.
     */
    private createLabelData(
        ctx: HistogramSeriesNodeDatumContext,
        node: HistogramNodeDatum,
        bin: CalculatedBin,
        x: number,
        y: number,
        w: number,
        h: number,
        isUpward: boolean
    ): HistogramNodeDatum['label'] {
        const { label, labelFit, yKey, xKey, xName, yName } = ctx;
        const { total, datum } = bin;

        // Number() coercion: a bigint `0n` total is an empty bin too, but `0n === 0` is false.
        if (!label.enabled || Number(total) === 0) {
            return undefined;
        }
        const { itemPadding: padding, stroke, strokeWidth } = this.options;
        const itemPadding = ctx.restingLabelStyles
            ? this.restingStyles.labelInset(node, padding, stroke, strokeWidth)
            : ctx.itemPadding;

        // Array placement is accepted, but only its first candidate is honoured.
        const placement = toArray(label.placement)[0] ?? 'inside-center';
        const isInside = placement.startsWith('inside');
        const placementStyle = isInside ? label.insideStyle : label.outsideStyle;
        // The baked orientation rotates the box, so the edge facing the bar moves with it (see barSeries).
        const rotation = barLabelRotation(toArray(label.orientation)[0]);
        const resolvesOrientation = barLabelResolvesOrientation(label.orientation);
        const rect = { x, y, width: w, height: h };
        // Only bind the text to the bar when `inside` is the sole placement: a cascade needs full
        // text so a label that cannot fit inside can escape to its fallback intact.
        const insideOnly = toArray(label.placement).every((p) => p.startsWith('inside'));
        // Region reserves the anchored-side spacing gap (nothing when centred); container is region minus
        // the drawn box. Outside labels float free of the bar (no container/region).
        const bounds = insideOnly
            ? insideBarLabelBounds(
                  rect,
                  placement,
                  isUpward,
                  true,
                  label.spacing,
                  expandPlacementLabelBoxExtent(label),
                  itemPadding
              )
            : undefined;
        const labelParams = { ...this.binParams(bin), value: total, xKey, yKey, xName, yName };
        const sourceText = this.getLabelText<AgHistogramSeriesLabelFormatterParams>(
            total,
            datum,
            yKey!,
            'y',
            [],
            this.options.label,
            labelParams
        );
        // A placement array, a hideable label or a fit policy needs a candidate per placement ×
        // orientation for the engine to cascade through; a single fixed placement bakes directly.
        if (
            barLabelUsesPositionedCandidates(label.orientation, label.placement, label.collision.alwaysShow, labelFit)
        ) {
            const measured = measureLabelText(sourceText, label);
            const placements = toArray(label.placement);
            if (placements.length === 0) placements.push('inside-center');
            const orientations = toArray(label.orientation);
            if (orientations.length === 0) orientations.push('horizontal');
            const plotRegion = this.resolveLabelPlotRegion(label.collision);
            const candidates = buildBarLabelCandidates({
                isUpward,
                isVertical: true,
                placements,
                orientations,
                spacing: label.spacing,
                label,
                textWidth: measured.width,
                textHeight: measured.height,
                rect,
                plotRegion,
                fitted: labelFit != null,
                text: sourceText,
                itemPadding,
            });
            // The engine picks the first candidate that fits; the first is baked as a backward-safe default
            // until the engine writes the chosen one back.
            const { anchor, region, placement: granular } = candidates[0];
            return {
                x: anchor.x,
                y: anchor.y,
                textAlign: anchor.textAlign,
                textBaseline: anchor.textBaseline,
                placement: granular,
                rotation,
                offsetX: 0,
                offsetY: 0,
                region,
                text: sourceText,
                candidates,
            };
        }

        // The engine refits per orientation against the correct axis; fitting here would bind every
        // orientation to the upright budget (see barSeries).
        const { text, fontSize: fittedFontSize } = resolvesOrientation
            ? { text: sourceText, fontSize: undefined }
            : fitLabelToContainerAutoSize(sourceText, labelFit, label, bounds?.container);
        // A rotated label's gap to the bar depends on its box size; measure only when it rotates.
        const { width: labelWidth, height: labelHeight } =
            rotation === 0 ? { width: 0, height: 0 } : measureLabelText(text, fontWithSize(label, fittedFontSize));
        const {
            x: lx,
            y: ly,
            textAlign,
            textBaseline,
        } = adjustLabelPlacement({
            isUpward,
            isVertical: true,
            placement,
            spacing: insideAnchorSpacing(placement, label.spacing, itemPadding),
            boxPadding: resolvePlacementLabelBoxExtent(label, placementStyle),
            rect,
            rotation,
            labelWidth,
            labelHeight,
        });

        return {
            x: lx,
            y: ly,
            textAlign,
            textBaseline,
            placement,
            rotation,
            offsetX: 0,
            offsetY: 0,
            // An orientation array resolves against the bar region for inside placements only; outside
            // labels fall back to the plot bounds via no region (see barSeries).
            region: resolvesOrientation ? bounds?.region : undefined,
            text,
            fittedFontSize,
        };
    }

    /**
     * Creates a skeleton HistogramNodeDatum with minimal required fields.
     * The node will be populated by updateNodeDatum.
     */
    private createSkeletonNodeDatum(ctx: HistogramSeriesNodeDatumContext, bin: CalculatedBin): HistogramNodeDatum {
        const { xKey, yKey } = ctx;
        const { domain: binRange, datum, binIndex, frequency, total, aggregatedValue } = bin;
        const [binStart, binEnd] = binRange;
        const { getItemId } = this.options;
        const customId =
            getItemId == null
                ? undefined
                : this.cachedCallWithContext(getItemId, this.binParams(bin), `${this.id}:${binStart},${binEnd}`);
        const itemId = customId ?? `bin:${binStart},${binEnd}`;

        return {
            series: this,
            itemId,
            datumIndex: binIndex,
            datum: undefined,
            datums: datum,
            binIndex,
            binRange,
            aggregatedValue,
            // cumulativeValue is the plotted bar height (crosshair geometry); narrow to Number like other series.
            cumulativeValue: Number(total),
            cumulativeValueExact: total,
            frequency,
            yKey,
            xKey,
            x: 0,
            y: 0,
            xValue: 0,
            yValue: 0,
            width: 0,
            height: 0,
            midPoint: { x: 0, y: 0 },
            topLeftCornerRadius: false,
            topRightCornerRadius: false,
            bottomRightCornerRadius: false,
            bottomLeftCornerRadius: false,
            label: undefined,
            crisp: true,
        };
    }

    /**
     * Updates an existing HistogramNodeDatum in-place.
     * This is more efficient than recreating the entire node when only data values change.
     */
    private updateNodeDatum(ctx: HistogramSeriesNodeDatumContext, node: HistogramNodeDatum, bin: CalculatedBin): void {
        const { xScale, yScale, yAxisReversed } = ctx;
        const { domain: binRange, datum, binIndex, frequency, total, aggregatedValue } = bin;
        const mutableNode = node as Mutable<HistogramNodeDatum>;

        const [xDomainMin, xDomainMax] = binRange;
        const xMinPx = xScale.convert(xDomainMin);
        const xMaxPx = xScale.convert(xDomainMax);

        const yZeroPx = yScale.convert(0);
        const yMaxPx = yScale.convert(total);
        const w = Math.abs(xMaxPx - xMinPx);
        const h = Math.abs(yMaxPx - yZeroPx);

        const x = Math.min(xMinPx, xMaxPx);
        const y = Math.min(yZeroPx, yMaxPx);
        // The bar grows upward when its top edge sits at or above the zero line in screen space;
        // derived from pixels so it stays correct for negative aggregates and a reversed y-axis.
        const isUpward = yMaxPx <= yZeroPx;

        // Update properties
        mutableNode.datumIndex = binIndex;
        mutableNode.datum = undefined;
        mutableNode.datums = datum;
        mutableNode.binIndex = binIndex;
        mutableNode.aggregatedValue = aggregatedValue;
        mutableNode.cumulativeValue = Number(total);
        mutableNode.cumulativeValueExact = total;
        mutableNode.frequency = frequency;
        mutableNode.binRange = binRange;
        mutableNode.x = x;
        mutableNode.y = y;
        mutableNode.xValue = xMinPx;
        mutableNode.yValue = yMaxPx;
        mutableNode.width = w;
        mutableNode.height = h;

        // Update midPoint in place
        if (mutableNode.midPoint) {
            mutableNode.midPoint.x = x + w / 2;
            mutableNode.midPoint.y = y + h / 2;
        } else {
            mutableNode.midPoint = { x: x + w / 2, y: y + h / 2 };
        }

        // Update corner radius flags
        mutableNode.topLeftCornerRadius = !yAxisReversed;
        mutableNode.topRightCornerRadius = !yAxisReversed;
        mutableNode.bottomRightCornerRadius = yAxisReversed;
        mutableNode.bottomLeftCornerRadius = yAxisReversed;

        // Update label
        mutableNode.label = this.createLabelData(ctx, node, bin, x, y, w, h, isUpward);
    }

    /**
     * Creates a HistogramNodeDatum for a single bin.
     * Creates a skeleton node and uses updateNodeDatum to populate it.
     */
    private createNodeDatum(ctx: HistogramSeriesNodeDatumContext, bin: CalculatedBin): HistogramNodeDatum {
        const node = this.createSkeletonNodeDatum(ctx, bin);
        this.updateNodeDatum(ctx, node, bin);
        return node;
    }

    /**
     * Template method hook: Iterates over calculated bins and creates/updates node datums.
     */
    protected override populateNodeData(ctx: HistogramSeriesNodeDatumContext): void {
        const { processedData } = this;

        if (processedData?.type !== 'grouped') {
            return;
        }

        // Main iteration loop - uses shared upsertNodeDatum utility
        for (const bin of this.calculatedBins) {
            upsertNodeDatum(
                ctx,
                bin,
                (c, b) => this.createNodeDatum(c, b),
                (c, n, b) => this.updateNodeDatum(c, n, b)
            );
        }
    }

    /**
     * Template method hook: Creates the result object shell.
     */
    protected override initializeResult(ctx: HistogramSeriesNodeDatumContext): HistogramSeriesNodeDataContext {
        return {
            itemId: this.options.yKey ?? this.id,
            nodeData: ctx.nodes,
            labelData: ctx.nodes,
            scales: this.calculateScaling(),
            animationValid: true,
            visible: this.visible || ctx.animationEnabled,
            styles: getItemStyles(this.getItemStyle.bind(this)),
        };
    }

    /**
     * Template method hook: Trims arrays and sorts nodes for keyboard navigation.
     */
    protected override finalizeNodeData(ctx: HistogramSeriesNodeDatumContext): void {
        super.finalizeNodeData(ctx);

        // Sort bins left-to-right for intuitive keyboard navigation.
        ctx.nodes.sort((a, b) => a.x - b.x);
    }

    protected override nodeFactory() {
        return new Rect<HistogramNodeDatum>();
    }

    protected override updateDatumSelection(opts: {
        nodeData: HistogramNodeDatum[];
        datumSelection: Selection<HistogramNodeDatum, Rect<HistogramNodeDatum>>;
    }) {
        const { nodeData, datumSelection } = opts;

        if (!processedDataIsAnimatable(this.processedData!)) {
            // Optimised update path, no need to match nodes by id.
            return datumSelection.update(nodeData);
        }

        return datumSelection.update(nodeData, undefined, (datum: HistogramNodeDatum) =>
            createDatumId(...datum.binRange)
        );
    }

    // The theme resolves fill/stroke before any styler runs, so the style fields exposed to styler
    // callbacks are always present even though they are statically optional on the options.
    private resolvedStyle(
        style: RequireOptional<NormalisedHistogramSeriesStyle>
    ): Required<NormalisedHistogramSeriesStyle> {
        const { fill, fillOpacity, stroke, strokeWidth, strokeOpacity, lineDash, lineDashOffset, cornerRadius } = style;
        return {
            fill,
            fillOpacity,
            stroke,
            strokeWidth,
            strokeOpacity,
            lineDash,
            lineDashOffset,
            cornerRadius,
        } as Required<NormalisedHistogramSeriesStyle>;
    }

    private makeStylerParams(
        highlightState: HighlightState | undefined
    ): AgHistogramSeriesStylerParams<unknown, unknown> {
        const { id: seriesId } = this;
        const { xKey, yKey } = this.options;

        return {
            seriesId,
            xKey,
            yKey,
            ...this.resolvedStyle(this.baseStyle()),
            highlightState: toHighlightString(highlightState ?? HighlightState.None),
            selectionState: this.getSelectionStateString(undefined),
            candidateState: this.getCandidateStateString(undefined),
        } satisfies CallbackParamRules<AgHistogramSeriesStylerParams<unknown, unknown>>;
    }

    private makeItemStylerParams(
        bin: CalculatedBin,
        isHighlight: boolean,
        style: RequireOptional<NormalisedHistogramSeriesStyle>
    ): AgHistogramSeriesItemStylerParams<unknown, unknown> {
        const { id: seriesId } = this;
        const { xKey, yKey } = this.options;
        const activeHighlight = this.ctx.highlightManager?.getActiveHighlight();
        const castState = this.getHighlightState(activeHighlight, isHighlight, bin.binIndex);
        const { shadow, glow } = this.options;

        return {
            seriesId,
            xKey,
            yKey,
            ...this.binParams(bin),
            shadow: this.getStylerShadow(shadow, castState),
            glow: this.getStylerGlow(glow, castState),
            highlightState: toHighlightString(castState),
            selectionState: this.getSelectionStateString(bin.binIndex),
            candidateState: this.getCandidateStateString(bin.binIndex),
            ...this.resolvedStyle(style),
        } satisfies CallbackParamRules<AgHistogramSeriesItemStylerParams<unknown, unknown>>;
    }

    private getStyle(
        ignoreStylerCallback: boolean,
        isHighlight: boolean,
        datumIndex: number | undefined,
        highlightState: HighlightState | undefined
    ): RequireOptional<NormalisedHistogramSeriesStyle> {
        const highlightStyle = this.getHighlightStyle(isHighlight, datumIndex, highlightState);

        let base: RequireOptional<NormalisedHistogramSeriesStyle> = this.baseStyle();
        const { styler } = this.options;
        if (!ignoreStylerCallback && styler != null) {
            const stylerResult = (this.ctx.optionsGraphService.resolvePartial(
                ['series', `${this.declarationOrder}`],
                this.cachedCallWithContext(styler, this.makeStylerParams(highlightState)) ?? {},
                { pick: false }
            ) ?? {}) as RequireOptional<NormalisedHistogramSeriesStyle>;
            base = mergeDefaults(stylerResult, base);
        }

        return mergeDefaults(highlightStyle, base);
    }

    private getItemStyle(
        datumIndex: number | undefined,
        isHighlight: boolean,
        highlightState?: HighlightState
    ): RequireOptional<NormalisedHistogramSeriesStyle> & AgItemShadowStyle {
        let style = this.getStyle(datumIndex === undefined, isHighlight, datumIndex, highlightState);

        const { itemStyler } = this.options;
        if (itemStyler != null && datumIndex != null) {
            const bin = this.calculatedBins[datumIndex];
            if (bin != null) {
                const overrides = this.cachedDatumCallback(
                    createDatumId(...bin.domain, isHighlight ? 'highlight' : 'node'),
                    () =>
                        this.ctx.optionsGraphService.resolvePartial(
                            ['series', `${this.declarationOrder}`],
                            this.callWithContext(itemStyler, this.makeItemStylerParams(bin, isHighlight, style))
                        )
                );
                if (overrides) {
                    style = mergeDefaults(overrides as RequireOptional<NormalisedHistogramSeriesStyle>, style);
                }
            }
        }

        return style;
    }

    protected override itemStyleResolver() {
        const series = this;
        return function histogramStyleAtRest({ datumIndex }: HistogramNodeDatum) {
            return series.getItemStyle(datumIndex, false);
        };
    }

    declare protected readonly restingStyles: RestingItemStyles<
        HistogramNodeDatum,
        RequireOptional<NormalisedHistogramSeriesStyle>
    >;

    protected override updateDatumStyles(opts: {
        datumSelection: Selection<HistogramNodeDatum, Rect<HistogramNodeDatum>>;
        isHighlight: boolean;
    }) {
        const { datumSelection, isHighlight } = opts;
        const atRest = this.drawsAtRest(isHighlight) ? this.restingStyles : undefined;
        datumSelection.each((node, datum) => {
            if (!datumSelection.isGarbage(node)) {
                datum.style = atRest?.of(datum) ?? this.getItemStyle(datum.datumIndex, isHighlight);
            }
        });
    }

    protected override updateDatumNodes(opts: {
        datumSelection: Selection<HistogramNodeDatum, Rect<HistogramNodeDatum>>;
        isHighlight: boolean;
        drawingMode: AgDrawingMode;
    }) {
        const { contextNodeData } = this;
        if (!contextNodeData) {
            return;
        }
        const highlightedDatum = this.ctx.highlightManager.getActiveHighlight();

        const { shadow, glow } = this.options;
        const fillBBox = this.getShapeFillBBox();

        opts.datumSelection.each((rect, datum) => {
            const highlightState = this.getHighlightState(highlightedDatum, opts.isHighlight, datum.datumIndex);
            const style = datum.style ?? contextNodeData.styles[highlightState];
            const { cornerRadius = 0 } = style;
            const { topLeftCornerRadius, topRightCornerRadius, bottomRightCornerRadius, bottomLeftCornerRadius } =
                datum;

            rect.setStyleProperties(style, fillBBox);
            rect.drawingMode = opts.drawingMode;
            rect.topLeftCornerRadius = topLeftCornerRadius ? cornerRadius : 0;
            rect.topRightCornerRadius = topRightCornerRadius ? cornerRadius : 0;
            rect.bottomRightCornerRadius = bottomRightCornerRadius ? cornerRadius : 0;
            rect.bottomLeftCornerRadius = bottomLeftCornerRadius ? cornerRadius : 0;
            rect.crisp = datum.crisp;
            const { shadow: itemShadow, glow: itemGlow } = style as AgItemShadowStyle;
            rect.fillShadow = this.resolveItemShadow(
                shadow,
                opts.isHighlight,
                datum.datumIndex,
                highlightState,
                undefined,
                this.isHoveredInPlace(datum.datumIndex, highlightState)
                    ? this.getItemStyle(datum.datumIndex, true, HighlightState.Item).shadow
                    : itemShadow
            );
            rect.fillGlow = this.resolveItemGlow(
                glow,
                opts.isHighlight,
                datum.datumIndex,
                highlightState,
                undefined,
                itemGlow
            );
        });
    }

    getLabelObstacles() {
        return barLabelObstaclesFor(
            this.options.label,
            this.contextNodeData?.nodeData,
            this.contextNodeData?.labelData,
            this.isLabelEnabled() && !this.usesPlacedLabels,
            (node) => node.label,
            this.id
        );
    }

    protected override updateLabelSelection(opts: {
        labelData: HistogramNodeDatum[];
        labelSelection: Selection<HistogramNodeDatum, Text<HistogramNodeDatum>>;
    }) {
        const { labelData, labelSelection } = opts;

        return labelSelection.update(labelData, (text) => {
            text.pointerEvents = PointerEvents.None;
        });
    }

    /**
     * The styler params for one bin's label. Bin-specific, so they are built per datum rather than
     * hoisted; the placement pass and the render pass must produce identical params for the styler
     * result to be shared between them.
     */
    private makeLabelStylerParams(datum: HistogramNodeDatum): AgHistogramSeriesLabelFormatterParams {
        const { xKey, yKey, xName, yName } = this.options;
        return {
            datum: undefined,
            datums: datum.datums as any[],
            binIndex: datum.binIndex,
            binRange: datum.binRange,
            aggregatedValue: datum.aggregatedValue,
            frequency: datum.frequency,
            value: datum.cumulativeValue,
            xKey,
            yKey,
            xName,
            yName,
        };
    }

    protected updateLabelNodes(opts: {
        labelSelection: Selection<HistogramNodeDatum, Text<HistogramNodeDatum>>;
        isHighlight?: boolean;
    }) {
        const { isHighlight = false } = opts;
        const activeHighlight = this.ctx.highlightManager?.getActiveHighlight();
        const { label } = this.options;
        // Only the first placement is honoured; it is bin-invariant, so the granular value is shared.
        const granularPlacement = toArray(label.placement)[0] ?? 'inside-center';
        opts.labelSelection.each((text, datum) => {
            if (datum.label?.hidden) {
                text.visible = false;
                return;
            }
            const params = this.makeLabelStylerParams(datum);
            // Disabled labels carry no per-datum placement, so fall back to the authored default.
            const placement = datum.label?.placement ?? granularPlacement;
            const placementStyle = pickPlacementStyle(label, toResolvedPlacement(placement));
            text.fillOpacity = this.getHighlightStyle(isHighlight, datum.datumIndex).opacity ?? 1;
            updateLabelNode(
                this,
                text,
                params,
                label,
                datum.label,
                { isHighlight, activeHighlight },
                undefined,
                placementStyle,
                { placement, orientation: barLabelOrientation(datum.label?.rotation ?? 0) }
            );
        });
    }

    protected override resolveUsesPlacedLabels(): boolean {
        return barLabelPropsRouteThroughEngine(this.options.label);
    }

    override getLabelData(): PointLabelDatum[] {
        if (!this.usesPlacedLabels || !this.isLabelEnabled()) return [];
        const { label } = this.options;
        const { alwaysShow, avoid, threshold, measureBox, fitFor } = barLabelDataContext(label);
        // The positioned path serves hideable, fitted and placement-cascading labels; an orientation-only
        // array stays on the baked path below, which resolves orientation against the bar region.
        if (barLabelPropsUsePositionedCandidates(label)) {
            const data: PointLabelDatum[] = [];
            for (const node of this.contextNodeData?.labelData ?? []) {
                const nodeLabel = node.label;
                if (nodeLabel?.candidates == null || nodeLabel.text === '') continue;
                const { width, height } = measureBox(nodeLabel.text);
                // Own bin rect so a positioned candidate avoids neighbouring bins but never its own.
                const ownBox = { x: node.x, y: node.y, width: node.width, height: node.height };
                data.push(
                    buildBarPositionedLabelDatum(
                        nodeLabel.text,
                        width,
                        height,
                        nodeLabel.candidates,
                        nodeLabel,
                        ownBox,
                        alwaysShow,
                        avoid,
                        threshold,
                        fitFor(nodeLabel.text),
                        node,
                        node.datumIndex
                    )
                );
            }
            return data;
        }
        // Orientation-only route: the placement is baked, so the styled geometry is resolved against it.
        const firstOrientation = toArray(label.orientation)[0] ?? 'horizontal';
        const bakedPlacement = toArray(label.placement)[0] ?? 'inside-center';
        const isStyled = label.itemStyler != null;
        return buildBarLabelData(this.contextNodeData?.labelData, (node) => {
            const nodeLabel = node.label;
            const hasText = nodeLabel != null && nodeLabel.text !== '';
            const styledBox =
                hasText && isStyled
                    ? styledBarLabelBox(
                          createBarCandidateStyleResolver(this, label, this.makeLabelStylerParams(node)),
                          node,
                          nodeLabel.placement ?? bakedPlacement,
                          firstOrientation,
                          nodeLabel.text
                      )
                    : undefined;
            // A label its styler disabled reserves nothing and blocks no neighbour.
            if (styledBox?.hidden === true) return undefined;
            const fit = nodeLabel == null ? undefined : fitFor(nodeLabel.text);
            return {
                label: nodeLabel,
                config: label,
                size: styledBox?.size ?? (hasText ? measureBox(nodeLabel.text) : undefined),
                avoid,
                threshold,
                fit:
                    fit == null || styledBox == null
                        ? fit
                        : { ...fit, font: styledBox.font, boxPadding: styledBox.boxPadding },
                entityIndex: node.datumIndex,
            };
        });
    }

    override getLabelCandidateResolver(): PositionedCandidateResolver | undefined {
        return createBarPositionedCandidateResolver(this, this.options.label, (node) =>
            this.makeLabelStylerParams(node as HistogramNodeDatum)
        );
    }

    override updatePlacedLabelData(placed: PlacedLabel<HistogramNodeDatum>[]) {
        applyBarLabelOrientation(placed);
        applyPlacedBarLabelVisibility(this.contextNodeData?.labelData, placed, (node) => node.label);
        this.refreshPlacedLabelNodes();
    }

    protected override initQuadTree(quadtree: QuadtreeNearest<HistogramNodeDatum>) {
        const { value: childNode } = this.contentGroup.children().next();
        if (childNode instanceof Group) {
            addHitTestersToQuadtree(
                quadtree,
                childNode.children() as Iterable<Rect<HistogramNodeDatum>>,
                this.ctx.logger
            );
        }
    }

    protected override pickNodeClosestDatum(point: Point): SeriesNodePickMatch | undefined {
        return findQuadtreeMatch(this, point);
    }

    override getTooltipContent(datumIndex: number): TooltipContent | undefined {
        const {
            id: seriesId,
            dataModel,
            processedData,
            axes,
            options,
            ctx: { localeManager },
        } = this;
        const { xKey, xName, yKey, yName, tooltip, legendItemName } = options;
        const xAxis = axes[ChartAxisDirection.X];
        const yAxis = axes[ChartAxisDirection.Y];

        if (!dataModel || processedData?.type !== 'grouped' || !xAxis || !yAxis) {
            return;
        }

        const bin = this.calculatedBins[datumIndex];
        if (bin == null) {
            return;
        }
        const { frequency, aggregatedValue, datum } = bin;
        const binRange = bin.domain;
        const [rangeMin, rangeMax]: AgNumericValue[] = binRange;

        const data: TooltipContentDataRow[] = [
            {
                label: xName,
                fallbackLabel: this.keyName(xKey),
                value: `${this.getAxisValueText(xAxis, 'tooltip', rangeMin, datum, xKey, legendItemName)} - ${this.getAxisValueText(xAxis, 'tooltip', rangeMax, datum, xKey, legendItemName)}`,
            },
            {
                label: localeManager.t('seriesHistogramTooltipFrequency'),
                value: this.getAxisValueText(yAxis, 'tooltip', frequency, datum, yKey!, legendItemName),
            },
        ];

        if (yKey != null) {
            let label: string;
            switch (options.aggregation) {
                case 'sum':
                    label = localeManager.t('seriesHistogramTooltipSum', { yName: yName ?? this.keyName(yKey) });
                    break;
                case 'mean':
                    label = localeManager.t('seriesHistogramTooltipMean', { yName: yName ?? this.keyName(yKey) });
                    break;
                case 'count':
                    label = localeManager.t('seriesHistogramTooltipCount', { yName: yName ?? this.keyName(yKey) });
                    break;
            }

            data.push({
                label,
                value: this.getAxisValueText(yAxis, 'tooltip', aggregatedValue, datum, yKey, legendItemName),
            });
        }

        return this.formatTooltipWithContext(
            tooltip,
            {
                symbol: this.legendItemSymbol(),
                data,
            },
            {
                seriesId,
                title: yName,
                xKey: xKey as any, // HistogramSeries is an outlier since it's callbacks don't use TDatum.
                xName,
                yKey: yKey as any, // HistogramSeries is an outlier since it's callbacks don't use TDatum.
                yName,
                ...this.binParams(bin),
                ...withoutCasts(this.getItemStyle(datumIndex, false)),
            }
        );
    }

    private legendItemSymbol(): LegendSymbolOptions {
        const { fill, fillOpacity, stroke, strokeWidth, strokeOpacity, lineDash, lineDashOffset } = this.options;

        return {
            marker: {
                fill: deepClone(fill) ?? 'rgba(0, 0, 0, 0)',
                stroke: stroke ?? 'rgba(0, 0, 0, 0)',
                fillOpacity: fillOpacity,
                strokeOpacity: strokeOpacity,
                strokeWidth,
                lineDash,
                lineDashOffset,
            },
        };
    }

    getLegendData(legendType: ChartLegendType): CategoryLegendDatum[] {
        if (legendType !== 'category') {
            return [];
        }

        const {
            id: seriesId,
            ctx: { legendManager },
            visible,
        } = this;

        const { xKey: itemId, yName, showInLegend } = this.options;

        return [
            {
                legendType: 'category',
                id: seriesId,
                itemId,
                seriesId,
                enabled: visible && (legendManager?.getItemEnabled({ seriesId, itemId }) ?? true),
                label: {
                    text: yName ?? (itemId == null ? undefined : this.keyName(itemId)) ?? 'Frequency',
                },
                symbol: this.legendItemSymbol(),
                hideInLegend: showInLegend === false,
            },
        ];
    }

    protected override resetDatumAnimation(data: HistogramAnimationData): void {
        // Use direct reset to bypass resetMotion callback overhead
        resetBarSelectionsDirect([data.datumSelection]);
    }

    override animateEmptyUpdateReady({ datumSelection, labelSelection }: HistogramAnimationData) {
        const fns = prepareBarAnimationFunctions(collapsedStartingBarPosition(true, this.axes, 'normal'), 'unknown');
        fromToMotion(this.id, 'datums', this.ctx.animationManager, [datumSelection], fns);

        seriesLabelFadeInAnimation(this, 'labels', this.ctx.animationManager, labelSelection);
    }

    override animateWaitingUpdateReady(data: HistogramAnimationData) {
        const fns = prepareBarAnimationFunctions(collapsedStartingBarPosition(true, this.axes, 'normal'), 'added');

        const dataDiff: ProcessedOutputDiff = {
            changed: true,
            added: new Set(),
            updated: new Set(),
            removed: new Set(),
            moved: new Set(),
        };

        fromToMotion(
            this.id,
            'datums',
            this.ctx.animationManager,
            [data.datumSelection],
            fns,
            (node) => createDatumId(...node.unsafeDatum.binRange),
            dataDiff
        );

        if (dataDiff?.changed) {
            seriesLabelFadeInAnimation(this, 'labels', this.ctx.animationManager, data.labelSelection);
        }
    }

    protected isLabelEnabled() {
        return this.options.label.enabled;
    }

    // Each node's datumIndex is its bin index rather than a data-row index, so clamp to the number of bins: the
    // default clamp to dataCount() would stop keyboard navigation early when there are more bins than rows.
    protected override clampDatumIndex(datumIndex: number): number {
        return clamp(0, datumIndex, this.calculatedBins.length - 1);
    }

    protected computeFocusBounds({ datumIndex }: PickFocusInputs): BBox | undefined {
        return computeBarFocusBounds(this, this.contextNodeData?.nodeData[datumIndex]);
    }

    protected override hasItemStylers(): boolean {
        return (
            this.options.styler != null ||
            this.options.itemStyler != null ||
            this.options.label.itemStyler != null ||
            this.isSelectionEnabled()
        );
    }
}
