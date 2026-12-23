import {
    type AgDrawingMode,
    type AgItemShadowStyle,
    type AgRangeBarSeriesItemStylerParams,
    type AgRangeBarSeriesLabelFormatterParams,
    type AgRangeBarSeriesStyle,
    type AgRangeBarSeriesStylerParams,
    _ModuleSupport,
} from 'ag-charts-community';
import {
    AGGREGATION_INDEX_X_MAX,
    AGGREGATION_INDEX_X_MIN,
    AGGREGATION_INDEX_Y_MAX,
    AGGREGATION_INDEX_Y_MIN,
    AGGREGATION_SPAN,
    type BoxBounds,
    type CallbackParamRules,
    ChartAxisDirection,
    DebugMetrics,
    type DomainWithMetadata,
    type DynamicContext,
    type FillStrokeMorph,
    type LabelFit,
    type Mutable,
    type Normalised,
    type NormalisedRangeBarSeriesOwnOptions,
    type NormalisedTextOrSegments,
    type PlacedLabel,
    type Point,
    type PointLabelDatum,
    PointerEvents,
    type PositionedCandidateResolver,
    Rect,
    type RequireOptional,
    applyBarLabelOrientation,
    applyPlacedBarLabelVisibility,
    areScalingEqual,
    barLabelOrientation,
    barLabelPropsRouteThroughEngine,
    barLabelResolvesOrientation,
    barLabelRotation,
    barLabelRoutesThroughEngine,
    barLabelUsesPositionedCandidates,
    buildBarLabelData,
    buildBarPositionedLabelDatum,
    findMinMax,
    fontWithSize,
    insetItemRect,
    insideBarContainer,
    isContinuous,
    labelBoxCentreOffset,
    measureLabelText,
    resolveLabelFit,
    rotatedLabelInset,
    toArray,
    toNumber,
    upsertNodeDatum,
    withoutCasts,
} from 'ag-charts-core';
import type { BBox, NormalisedLineDash, RestingItemStyles, Selection, Text } from 'ag-charts-core';
import type { AgNumericValue, PaddingOptions } from 'ag-charts-types';

import {
    type CrosshairSnapConfig,
    collectCrosshairSnapValues,
    resolveCrosshairSnapConfig,
} from '../../utils/crosshairSnap';
import {
    type RangeBarSeriesDataAggregationFilter,
    aggregateRangeBarDataFromDataModel,
    aggregateRangeBarDataFromDataModelPartial,
} from './rangeBarAggregation';

const RANGE_BAR_VALUE_KEYS = ['yLowKey', 'yHighKey'] as const;

const RANGE_BAR_STYLE_KEYS = [
    'cornerRadius',
    'fill',
    'fillOpacity',
    'lineDash',
    'lineDashOffset',
    'stroke',
    'strokeOpacity',
    'strokeWidth',
] as const;

const {
    barLabelObstaclesFor,
    barLabelDataContext,
    SeriesNodePickMode,
    valueProperty,
    keyProperty,
    checkCrisp,
    fitLabelToContainerAutoSize,
    buildBarLabelCandidates,
    createBarCandidateStyleResolver,
    createBarPositionedCandidateResolver,
    styledBarLabelBox,
    toResolvedPlacement,
    updateLabelNode,
    pickPlacementStyle,
    expandPlacementLabelBoxExtent,
    resolvePlacementLabelBoxExtent,
    SMALLEST_KEY_INTERVAL,
    LARGEST_KEY_INTERVAL,
    diff,
    prepareBarAnimationFunctions,
    midpointStartingBarPosition,
    resetBarSelectionsFn,
    resetBarSelectionsDirect,
    fixNumericExtent,
    seriesLabelFadeInAnimation,
    resetLabelFn,
    animationValidation,
    computeBarFocusBounds,
    visibleRangeIndices,
    createDatumId,
    motion,
    processedDataIsAnimatable,
    getItemStyles,
    calculateSegments,
    toHighlightString,
    toSelectionString,
    HighlightState,
    AggregationManager,
} = _ModuleSupport;

interface RangeBarNodeLabelDatum extends Readonly<Point> {
    datumIndex: number;
    text: NormalisedTextOrSegments;
    /** Reduced font size the text was fitted at; `undefined` when it renders at the configured size. */
    fittedFontSize?: number;
    textAlign: CanvasTextAlign;
    textBaseline: CanvasTextBaseline;
    rotation: number;
    region?: BoxBounds;
    /** Flush offset written by the placement engine to keep a rotated label inside its region. */
    offsetX?: number;
    offsetY?: number;
    /** Granular resolved placement, coarsened via {@link toResolvedPlacement} to select placement styles. */
    placement?: _ModuleSupport.BarLabelPlacement;
    /** Pre-positioned cascade candidates, present only when the label routes through the engine. */
    candidates?: readonly _ModuleSupport.BarPositionedCandidate[];
    /** Own bar rect, so a positioned candidate avoids neighbouring bars but never its own. */
    ownBox?: BoxBounds;
    /** Engine-routed label the placement engine dropped (no candidate fit); rendered invisible. */
    hidden?: boolean;
    datum: any;
    /** The bar the label belongs to, whose drawn style a stroke re-fit reads. */
    bar: RangeBarNodeDatum;
    itemType: 'high' | 'low';
    series: _ModuleSupport.CartesianSeriesNodeDatum['series'];
}

type RangeBarItemId = `${string}-${string}`;

type NormalisedRangeBarSeriesStyle = Normalised<AgRangeBarSeriesStyle, never, FillStrokeMorph & NormalisedLineDash>;

/**
 * Shared context for creating/updating RangeBarNodeDatum instances.
 * Instantiated once per createNodeData() call and reused across all datum operations
 * to minimize memory allocations. Only contains values that are expensive to compute
 * or resolve - cheap property lookups use `this` directly in methods.
 */
interface RangeBarSeriesNodeDatumContext extends _ModuleSupport.CartesianCreateNodeDataContext<RangeBarNodeDatum> {
    readonly yLowValues: AgNumericValue[];
    readonly yHighValues: AgNumericValue[];

    readonly barWidth: number;
    readonly groupOffset: number;
    readonly barOffset: number;

    readonly barAlongX: boolean;
    // Value axis reversed: low then sits at the rect's far edge, so the low/high labels swap ends.
    readonly yReversed: boolean;
    readonly crisp: boolean;

    readonly yLowKey: string;
    readonly yHighKey: string;

    readonly labelEnabled: boolean;
    readonly labelPlacement: 'inside' | 'outside';
    // Signed anchor offsets per role: yLow and yHigh face opposite edges, so each folds in its own facing padding.
    // Valid only for unrotated labels; a rotated label's reach is per-datum (see labelBoxPadding et al.).
    readonly yLowPadding: number;
    readonly yHighPadding: number;
    // Pieces to recompute a rotated label's per-datum reach: reach folds in the box's cross-axis extent.
    readonly labelSpacing: number;
    readonly labelSign: number;
    readonly labelBoxPadding: Required<PaddingOptions>;
    readonly yLowFacing: keyof Required<PaddingOptions>;
    readonly yHighFacing: keyof Required<PaddingOptions>;
    // Pulls the anchor back so the drawn box, not the glyph, centres on the bar's cross axis.
    readonly labelCrossOffset: number;
    // Orientation derived once (series-constant) to keep the per-datum label build allocation-free.
    readonly labelRotation: number;
    readonly labelResolvesOrientation: boolean;
    readonly labelRoutesThroughEngine: boolean;
    readonly labelFit: LabelFit | undefined;

    readonly dataAggregationFilter: RangeBarSeriesDataAggregationFilter | undefined;
    readonly xPosition: (index: number) => number;
}

/**
 * Prepared state for node datum creation/update.
 * Reused as scratch object to avoid allocations in tight loops.
 */
interface PreparedRangeBarNodeDatumState {
    datum: any;
    xValue: any;
    yLowValue: AgNumericValue;
    yHighValue: AgNumericValue;
    rawLowValue: AgNumericValue;
    rawHighValue: AgNumericValue;
}

/**
 * Parameters for node datum creation/update.
 * Reused as scratch object to avoid allocations in tight loops.
 */
interface NodeDatumParams {
    nodeDatumScratch: PreparedRangeBarNodeDatumState;
    labelParamsScratch: LabelUpdateParams;
    datumIndex: number;
    x: number;
    width: number;
    // bigint-capable so yScale.convert() keeps full precision; x/width are pixel-space.
    yLow: AgNumericValue;
    yHigh: AgNumericValue;
    crisp: boolean;
}

/**
 * Scratch object for label update parameters.
 * Reused to avoid allocations in tight loops.
 */
interface LabelUpdateParams {
    labels: RangeBarNodeLabelDatum[];
    datumIndex: number;
    rectX: number;
    rectY: number;
    rectWidth: number;
    rectHeight: number;
    yLowValue: AgNumericValue;
    yHighValue: AgNumericValue;
    datum: any;
}

interface RangeBarNodeDatum extends Omit<_ModuleSupport.CartesianSeriesNodeDatum, 'yKey' | 'yValue'>, Readonly<Point> {
    readonly index: number;
    readonly yLowKey: string;
    readonly yHighKey: string;
    readonly yLowValue: AgNumericValue;
    readonly yHighValue: AgNumericValue;
    readonly width: number;
    readonly height: number;
    readonly labels: RangeBarNodeLabelDatum[];
    readonly crisp: boolean;

    readonly clipBBox?: BBox;
    readonly opacity?: number;
    style?: Required<NormalisedRangeBarSeriesStyle> & AgItemShadowStyle;
}

function isRangeBarNodeDatum(nodeDatum: _ModuleSupport.SeriesNodeDatum): nodeDatum is RangeBarNodeDatum {
    return 'yLowValue' in nodeDatum && 'yHighValue' in nodeDatum;
}

type RangeBarAnimationData = _ModuleSupport.AbstractBarSeriesAnimationData<RangeBarSeriesTypes>;

interface RangeBarSeriesNodeDataContext extends _ModuleSupport.AbstractBarSeriesNodeDataContext<
    RangeBarNodeDatum,
    RangeBarNodeLabelDatum
> {
    itemId: RangeBarItemId;
    styles: _ModuleSupport.SeriesNodeStyleContext<NormalisedRangeBarSeriesStyle>;
}

/**
 * Consolidated type interface for RangeBarSeries.
 * Defines all type parameters in one place for the series.
 */
interface RangeBarSeriesTypes extends _ModuleSupport.AbstractBarSeriesTypes {
    readonly node: Rect<RangeBarNodeDatum>;
    readonly options: NormalisedRangeBarSeriesOwnOptions;
    readonly datum: RangeBarNodeDatum;
    readonly label: RangeBarNodeLabelDatum;
    readonly context: RangeBarSeriesNodeDataContext;
    readonly stackContext: never;
    readonly createNodeDataContext: RangeBarSeriesNodeDatumContext;
}

/**
 * Bakes a cascade candidate list onto a label, adopting the first candidate's anchor/region/placement as
 * the backward-safe default the engine overwrites once it picks a fitting candidate. Rotation is left as
 * the baked first-orientation value.
 */
function bakeFirstCandidate(
    labelDatum: Mutable<RangeBarNodeLabelDatum>,
    candidates: _ModuleSupport.BarPositionedCandidate[]
): void {
    const [first] = candidates;
    labelDatum.x = first.anchor.x;
    labelDatum.y = first.anchor.y;
    labelDatum.textAlign = first.anchor.textAlign;
    labelDatum.textBaseline = first.anchor.textBaseline;
    labelDatum.region = first.region;
    labelDatum.offsetX = 0;
    labelDatum.offsetY = 0;
    labelDatum.placement = first.placement;
    labelDatum.candidates = candidates;
}

export class RangeBarSeries extends _ModuleSupport.AbstractBarSeries<RangeBarSeriesTypes> {
    static override readonly className = 'RangeBarSeries';
    static readonly type = 'range-bar' as const;

    private readonly aggregationManager = new AggregationManager<RangeBarSeriesDataAggregationFilter>();
    private nodeDatumContext?: RangeBarSeriesNodeDatumContext;

    override createNodeParams(datum: RangeBarNodeDatum) {
        return {
            ...super.createNodeParams(datum),
            xKey: this.options.xKey,
            yLowKey: this.options.yLowKey,
            yHighKey: this.options.yHighKey,
        };
    }

    getCrosshairSnapConfig(): CrosshairSnapConfig {
        return resolveCrosshairSnapConfig(this.options, RANGE_BAR_VALUE_KEYS);
    }

    getCrosshairSnapValues(nodeDatum: _ModuleSupport.SeriesNodeDatum): Partial<Record<string, unknown>> {
        if (!isRangeBarNodeDatum(nodeDatum)) return {};

        let { yLowValue, yHighValue } = nodeDatum;
        const ctx = this.nodeDatumContext;
        const filter = ctx?.dataAggregationFilter;
        const bucketIndex = filter == null ? undefined : this.bucketLookup?.getBucketIndex(nodeDatum.datumIndex);
        if (ctx != null && filter != null && bucketIndex != null && bucketIndex < filter.maxRange) {
            const aggIndex = bucketIndex * AGGREGATION_SPAN;
            yLowValue = ctx.yLowValues[filter.indexData[aggIndex + AGGREGATION_INDEX_Y_MIN]];
            yHighValue = ctx.yHighValues[filter.indexData[aggIndex + AGGREGATION_INDEX_Y_MAX]];
        }

        return collectCrosshairSnapValues([
            ['yLowKey', yLowValue],
            ['yHighKey', yHighValue],
        ]);
    }

    constructor(moduleCtx: DynamicContext<_ModuleSupport.ChartRegistry>) {
        super({
            moduleCtx,
            pickModes: [SeriesNodePickMode.AXIS_ALIGNED, SeriesNodePickMode.EXACT_SHAPE_MATCH],
            propertyKeys: {
                x: ['xKey'],
                y: ['yLowKey', 'yHighKey'],
            },
            propertyNames: {
                x: ['xName'],
                y: ['yLowName', 'yHighName', 'yName'],
            },
            categoryKey: 'xValue',
            datumSelectionGarbageCollection: false,
            animationResetFns: {
                datum: resetBarSelectionsFn,
                label: resetLabelFn,
            },
        });
    }

    override async processData(dataController: _ModuleSupport.DataController) {
        const { xKey, yLowKey, yHighKey } = this.options;

        const xScale = this.getCategoryAxis()?.scale;
        const yScale = this.getValueAxis()?.scale;
        const { isContinuousX, xScaleType, yScaleType } = this.getScaleInformation({ xScale, yScale });

        const extraProps = [];
        if (this.needsDataModelDiff() && this.processedData) {
            extraProps.push(diff(this.id, this.processedData));
        }
        if (!this.ctx.animationManager.isSkipped()) {
            extraProps.push(animationValidation());
        }

        const visibleProps = this.visible ? {} : { forceValue: Number.NaN };
        const allowNullKey = this.options.allowNullKeys ?? false;
        const { dataModel, processedData } = await this.requestDataModel(dataController, this.data, {
            props: [
                keyProperty(xKey, xScaleType, { id: 'xValue', allowNullKey }),
                valueProperty(yLowKey, yScaleType, { id: `yLowValue`, invalidValue: null, ...visibleProps }),
                valueProperty(yHighKey, yScaleType, { id: `yHighValue`, invalidValue: null, ...visibleProps }),
                ...(isContinuousX ? [SMALLEST_KEY_INTERVAL, LARGEST_KEY_INTERVAL] : []),
                ...extraProps,
            ],
            groupByKeys: false,
        });

        this.smallestDataInterval = processedData.reduced?.smallestKeyInterval;
        this.largestDataInterval = processedData.reduced?.largestKeyInterval;

        this.aggregateData(dataModel, processedData);

        this.animationState.transition('updateData');
    }

    private aggregateData(
        dataModel: _ModuleSupport.DataModel<any, any, any>,
        processedData: _ModuleSupport.ProcessedData<any>
    ) {
        this.aggregationManager.markStale(processedData.input.count);

        if (processedData.type !== 'ungrouped') return;
        if (processedDataIsAnimatable(processedData)) return;

        const xAxis = this.getCategoryAxis();
        if (xAxis == null) return;

        const targetRange = this.estimateTargetRange();

        this.aggregationManager.aggregate({
            computePartial: (existingFilters) =>
                aggregateRangeBarDataFromDataModelPartial(
                    xAxis.scale.type,
                    dataModel,
                    processedData,
                    this,
                    targetRange,
                    existingFilters
                ),
            computeFull: (existingFilters) =>
                aggregateRangeBarDataFromDataModel(xAxis.scale.type, dataModel, processedData, this, existingFilters),
            targetRange,
        });

        const filters = this.aggregationManager.filters;
        if (filters && filters.length > 0) {
            DebugMetrics.record(
                `${this.type}:aggregation`,
                filters.map((f) => f.maxRange)
            );
        }
    }

    /** How far `bar`'s labels are held in from its edges, against the stroke it is drawn with at rest. */
    private labelItemInset(bar: RangeBarNodeDatum) {
        const { itemPadding, stroke, strokeWidth } = this.options;
        return this.restingStyles.labelInset(bar, itemPadding, stroke, strokeWidth);
    }

    // Picked datumIndex is the bucket's midpoint (not an extrema); the helper re-derives
    // the bucket from its xValue, which still falls within the bucket's x-range.
    protected override createBucketLookupFeature(): _ModuleSupport.BucketLookupFeature {
        return new _ModuleSupport.BucketLookupManager({
            series: this,
            getXAxis: () => this.getCategoryAxis(),
            getDataModel: () => this.dataModel,
            getProcessedData: () => this.processedData,
            aggregationManager: this.aggregationManager,
            dataSelectionService: this.ctx.dataSelectionService,
            domainKey: 'key',
        });
    }

    private estimateTargetRange(): number {
        const xAxis = this.getCategoryAxis();
        if (xAxis?.scale == null) return 0;

        const [r0, r1] = xAxis.scale.range;
        return Math.abs(r1 - r0);
    }

    override getSeriesDomain(direction: ChartAxisDirection): DomainWithMetadata<any> {
        const { processedData, dataModel } = this;
        if (!processedData || !dataModel) return { domain: [] };

        const {
            keys: [keys],
        } = processedData.domain;

        if (direction === this.getCategoryDirection()) {
            const keyDef = dataModel.resolveProcessedDataDefById(this, `xValue`);
            if (keyDef?.def.type === 'key' && keyDef?.def.valueType === 'category') {
                const sortMetadata = dataModel.getKeySortMetadata(this, 'xValue', processedData);
                return { domain: keys, sortMetadata };
            }
            return { domain: this.padBandExtent(keys) };
        } else {
            const yExtent = this.domainForClippedRange(direction, ['yHighValue', 'yLowValue'], 'xValue');
            const fixedYExtent = findMinMax(yExtent);
            return { domain: fixNumericExtent(fixedYExtent) };
        }
    }

    override getSeriesRange(_direction: ChartAxisDirection, visibleRange: [number, number]): [number, number] {
        // domainForVisibleRange may yield a bigint; narrow once for this number-typed range contract.
        const [y0, y1] = this.domainForVisibleRange(
            ChartAxisDirection.Y,
            ['yHighValue', 'yLowValue'],
            'xValue',
            visibleRange
        );
        return [toNumber(y0), toNumber(y1)];
    }

    /**
     * Creates shared context for node datum creation/update operations.
     * This context is instantiated once and reused across all datum operations
     * to minimize memory allocations. Only caches values that are expensive to
     * compute - cheap property lookups use `this` directly.
     */
    protected override createNodeDatumContext(
        xAxis: _ModuleSupport.ChartAxis,
        yAxis: _ModuleSupport.ChartAxis
    ): RangeBarSeriesNodeDatumContext | undefined {
        this.nodeDatumContext = undefined;
        const { dataModel, processedData } = this;
        if (!dataModel || !processedData) return undefined;

        const rawData = processedData.dataSources?.get(this.id)?.data;
        if (rawData == null) return undefined;

        const xScale = xAxis.scale;
        const yScale = yAxis.scale;

        const barAlongX = this.getBarDirection() === ChartAxisDirection.X;
        const crisp = checkCrisp(
            xAxis?.scale,
            xAxis?.visibleRange,
            this.smallestDataInterval,
            this.largestDataInterval
        );

        const [r0, r1] = xScale.range;
        const range = Math.abs(r1 - r0);

        this.aggregationManager.ensureLevelForRange(range);

        const dataAggregationFilter = this.aggregationManager.getFilterForRange(range);
        this.ensureBucketLookupFeature()?.setActiveFilter(processedData, dataAggregationFilter);
        const animationEnabled = !this.ctx.animationManager.isSkipped();

        const canIncrementallyUpdate =
            this.contextNodeData?.nodeData != null &&
            (processedData.changeDescription != null ||
                !processedDataIsAnimatable(processedData) ||
                dataAggregationFilter != null);

        const { groupOffset, barOffset, barWidth } = this.getBarDimensions();

        // Array placement is accepted, but only its first candidate is honoured here.
        const labelPlacement = toArray(this.options.label.placement)[0];
        const labelProps = this.options.label;
        const placementStyle = labelPlacement === 'outside' ? labelProps.outsideStyle : labelProps.insideStyle;
        const boxPadding = resolvePlacementLabelBoxExtent(labelProps, placementStyle);
        const boxOffset = labelBoxCentreOffset(boxPadding);
        const isOutside = labelPlacement === 'outside';
        const sign = isOutside ? 1 : -1;
        // yLow and yHigh sit on opposite edges of the same axis, so one's outer side is the other's inner side.
        const [lowOuter, lowInner] = barAlongX ? (['right', 'left'] as const) : (['top', 'bottom'] as const);
        const yLowFacing = isOutside ? lowOuter : lowInner;
        const yHighFacing = isOutside ? lowInner : lowOuter;
        const labelRotation = barLabelRotation(toArray(this.options.label.orientation)[0]);
        const labelFit = resolveLabelFit(labelProps, !labelProps.collision.alwaysShow);

        this.nodeDatumContext = {
            xAxis,
            yAxis,
            rawData,
            xValues: dataModel.resolveKeysById(this, `xValue`, processedData),
            yLowValues: dataModel.resolveColumnById(this, `yLowValue`, processedData, 'mixed-numeric'),
            yHighValues: dataModel.resolveColumnById(this, `yHighValue`, processedData, 'mixed-numeric'),
            xScale,
            yScale,
            groupOffset,
            barOffset,
            barWidth,
            barAlongX,
            yReversed: yAxis.isReversed(),
            crisp,
            dataAggregationFilter,
            animationEnabled,
            xKey: this.options.xKey,
            yLowKey: this.options.yLowKey,
            yHighKey: this.options.yHighKey,
            labelEnabled: this.options.label.enabled,
            labelPlacement,
            labelRotation,
            labelResolvesOrientation: barLabelResolvesOrientation(this.options.label.orientation),
            labelRoutesThroughEngine: barLabelRoutesThroughEngine(
                this.options.label.orientation,
                this.options.label.placement,
                this.options.label.collision.alwaysShow,
                labelFit
            ),
            labelFit,
            yLowPadding: (labelProps.spacing + boxPadding[yLowFacing]) * sign,
            yHighPadding: (labelProps.spacing + boxPadding[yHighFacing]) * sign,
            labelSpacing: labelProps.spacing,
            labelSign: sign,
            labelBoxPadding: boxPadding,
            yLowFacing,
            yHighFacing,
            labelCrossOffset: barAlongX ? boxOffset.y : boxOffset.x,
            canIncrementallyUpdate,
            nodes: canIncrementallyUpdate ? this.contextNodeData.nodeData : [],
            nodeIndex: 0,
            xPosition(datumIndex: number): number {
                const x = this.xScale.convert(this.xValues[datumIndex]);
                if (!Number.isFinite(x)) return Number.NaN;
                return x + this.groupOffset + this.barOffset;
            },
        };
        return this.nodeDatumContext;
    }

    /**
     * Validates and prepares state needed for node creation/update.
     * Returns undefined if datum should be skipped.
     */
    private prepareNodeDatumState(
        ctx: RangeBarSeriesNodeDatumContext,
        scratch: PreparedRangeBarNodeDatumState,
        datumIndex: number
    ): PreparedRangeBarNodeDatumState | undefined {
        const datum = ctx.rawData[datumIndex];
        const xValue = ctx.xValues[datumIndex];
        if (xValue === undefined && !this.options.allowNullKeys) return undefined;

        const rawLowValue = ctx.yLowValues[datumIndex];
        const rawHighValue = ctx.yHighValues[datumIndex];

        // isContinuous accepts any bigint; Number.isFinite rejects every bigint (it never coerces them).
        if (!isContinuous(rawLowValue) || !isContinuous(rawHighValue)) return undefined;

        const [yLowValue, yHighValue] =
            rawLowValue < rawHighValue ? [rawLowValue, rawHighValue] : [rawHighValue, rawLowValue];

        scratch.datum = datum;
        scratch.xValue = xValue;
        scratch.yLowValue = yLowValue;
        scratch.yHighValue = yHighValue;
        scratch.rawLowValue = rawLowValue;
        scratch.rawHighValue = rawHighValue;

        return scratch;
    }

    private prepareNodeDatum(ctx: RangeBarSeriesNodeDatumContext, scratch: NodeDatumParams, datumIndex: number) {
        scratch.datumIndex = datumIndex;
        scratch.x = ctx.xPosition(datumIndex);
        scratch.width = ctx.barWidth;
        scratch.yLow = ctx.yLowValues[datumIndex];
        scratch.yHigh = ctx.yHighValues[datumIndex];
        scratch.crisp = ctx.crisp;
    }

    /**
     * Picks the row that stands for a bucket: its middle row or, when that row has missing values, its highest or
     * lowest row. Returns -1 when none of them has both values.
     */
    private getBucketDatumIndex(
        ctx: RangeBarSeriesNodeDatumContext,
        bucketIndex: number,
        midDatumIndex: number,
        indexData: Uint32Array
    ): number {
        if (this.hasValues(ctx, midDatumIndex)) return midDatumIndex;

        const aggIndex = bucketIndex * AGGREGATION_SPAN;
        const yMaxIndex = indexData[aggIndex + AGGREGATION_INDEX_Y_MAX];
        if (this.hasValues(ctx, yMaxIndex)) return yMaxIndex;

        const yMinIndex = indexData[aggIndex + AGGREGATION_INDEX_Y_MIN];
        return this.hasValues(ctx, yMinIndex) ? yMinIndex : -1;
    }

    private hasValues(ctx: RangeBarSeriesNodeDatumContext, datumIndex: number): boolean {
        return isContinuous(ctx.yLowValues[datumIndex]) && isContinuous(ctx.yHighValues[datumIndex]);
    }

    private prepareAggregatedNodeDatum(
        ctx: RangeBarSeriesNodeDatumContext,
        scratch: NodeDatumParams,
        datumIndex: number,
        bucketIndex: number,
        indexData: Uint32Array
    ) {
        const aggIndex = bucketIndex * AGGREGATION_SPAN;
        const xMinIndex = indexData[aggIndex + AGGREGATION_INDEX_X_MIN];
        const xMaxIndex = indexData[aggIndex + AGGREGATION_INDEX_X_MAX];
        const yMinIndex = indexData[aggIndex + AGGREGATION_INDEX_Y_MIN];
        const yMaxIndex = indexData[aggIndex + AGGREGATION_INDEX_Y_MAX];

        const xMin = ctx.xPosition(xMinIndex);
        const xMax = ctx.xPosition(xMaxIndex);

        scratch.datumIndex = datumIndex;
        scratch.x = Math.min(xMin, xMax);
        scratch.width = Math.abs(xMax - xMin) + ctx.barWidth;
        scratch.yLow = ctx.yLowValues[yMinIndex];
        scratch.yHigh = ctx.yHighValues[yMaxIndex];
        scratch.crisp = ctx.crisp;
    }

    /**
     * Creates a minimal skeleton node - actual values set by updateNodeDatum.
     */
    private createSkeletonNodeDatum(ctx: RangeBarSeriesNodeDatumContext, params: NodeDatumParams): RangeBarNodeDatum {
        const scratch = params.nodeDatumScratch;
        return {
            index: 0,
            series: this,
            datum: scratch.datum,
            datumIndex: params.datumIndex,
            xValue: scratch.xValue,
            yLowValue: 0,
            yHighValue: 0,
            yLowKey: ctx.yLowKey,
            yHighKey: ctx.yHighKey,
            xKey: ctx.xKey,
            x: 0,
            y: 0,
            width: 0,
            height: 0,
            midPoint: { x: 0, y: 0 },
            crisp: params.crisp,
            labels: [],
        };
    }

    private createNodeDatumScratch(): NodeDatumParams {
        return {
            nodeDatumScratch: {
                datum: undefined,
                xValue: undefined,
                yLowValue: 0,
                yHighValue: 0,
                rawLowValue: 0,
                rawHighValue: 0,
            },
            labelParamsScratch: {
                labels: [],
                datumIndex: 0,
                rectX: 0,
                rectY: 0,
                rectWidth: 0,
                rectHeight: 0,
                yLowValue: 0,
                yHighValue: 0,
                datum: undefined,
            },
            datumIndex: 0,
            x: 0,
            width: 0,
            yLow: 0,
            yHigh: 0,
            crisp: false,
        };
    }

    /**
     * Creates a new node: skeleton + update.
     */
    private createNodeDatum(
        ctx: RangeBarSeriesNodeDatumContext,
        params: NodeDatumParams
    ): RangeBarNodeDatum | undefined {
        const prepared = this.prepareNodeDatumState(ctx, params.nodeDatumScratch, params.datumIndex);
        if (!prepared) return undefined;

        const nodeData = this.createSkeletonNodeDatum(ctx, params);
        this.updateNodeDatum(ctx, nodeData, params, prepared);

        return nodeData;
    }

    /**
     * Updates node properties in-place.
     * Shared by both create (skeleton + update) and incremental update paths.
     */
    private updateNodeDatum(
        ctx: RangeBarSeriesNodeDatumContext,
        node: RangeBarNodeDatum,
        params: NodeDatumParams,
        prepared?: PreparedRangeBarNodeDatumState
    ): void {
        prepared ??= this.prepareNodeDatumState(ctx, params.nodeDatumScratch, params.datumIndex);
        if (!prepared) return;

        const mutableNode = node as Mutable<RangeBarNodeDatum>;

        mutableNode.datum = prepared.datum;
        mutableNode.datumIndex = params.datumIndex;
        mutableNode.xValue = prepared.xValue;
        mutableNode.yLowValue = prepared.rawLowValue;
        mutableNode.yHighValue = prepared.rawHighValue;
        mutableNode.crisp = params.crisp;

        const y = Math.round(ctx.yScale.convert(params.yHigh));
        const bottomY = Math.round(ctx.yScale.convert(params.yLow));
        const height = Math.max(this.options.strokeWidth, Math.abs(bottomY - y));

        const rect = {
            x: ctx.barAlongX ? Math.min(y, bottomY) : params.x,
            y: ctx.barAlongX ? params.x : Math.min(y, bottomY),
            width: ctx.barAlongX ? height : params.width,
            height: ctx.barAlongX ? params.width : height,
        };

        mutableNode.x = rect.x;
        mutableNode.y = rect.y;
        mutableNode.width = rect.width;
        mutableNode.height = rect.height;

        const mutableMidPoint = mutableNode.midPoint as Mutable<Point>;
        mutableMidPoint.x = rect.x + rect.width / 2;
        mutableMidPoint.y = rect.y + rect.height / 2;

        const existingClipBBox = mutableNode.clipBBox;
        if (existingClipBBox) {
            existingClipBBox.x = rect.x;
            existingClipBBox.y = rect.y;
            existingClipBBox.width = rect.width;
            existingClipBBox.height = rect.height;
        }
        // Note: clipBBox is not created for RangeBarSeries as it's not used for rendering

        // Update labels in place to avoid array allocations
        // Only compute label text if labels are enabled (expensive getLabelText calls)
        const labelParams = params.labelParamsScratch;
        labelParams.labels = mutableNode.labels as RangeBarNodeLabelDatum[];
        labelParams.datumIndex = params.datumIndex;
        labelParams.rectX = rect.x;
        labelParams.rectY = rect.y;
        labelParams.rectWidth = rect.width;
        labelParams.rectHeight = rect.height;
        labelParams.yLowValue = prepared.yLowValue;
        labelParams.yHighValue = prepared.yHighValue;
        labelParams.datum = prepared.datum;
        this.updateLabelData(ctx, labelParams, node);
    }

    /**
     * Creates node data using aggregation filters for large datasets.
     */
    private createNodeDataWithAggregation(
        ctx: RangeBarSeriesNodeDatumContext,
        nodeDatumParamsScratch: NodeDatumParams,
        dataAggregationFilter: RangeBarSeriesDataAggregationFilter
    ): void {
        const { maxRange, indexData, midpointIndices } = dataAggregationFilter;
        const [start, end] = visibleRangeIndices(1, maxRange, ctx.xAxis.range, (index) => {
            const aggIndex = index * AGGREGATION_SPAN;
            if (midpointIndices[index] === -1) return;
            const xMin = ctx.xPosition(indexData[aggIndex + AGGREGATION_INDEX_X_MIN]);
            const xMax = ctx.xPosition(indexData[aggIndex + AGGREGATION_INDEX_X_MAX]);
            return [Math.min(xMin, xMax), Math.max(xMin, xMax) + ctx.barWidth];
        });

        for (let i = start; i < end; i += 1) {
            const midDatumIndex = midpointIndices[i];
            if (midDatumIndex === -1) continue;

            const datumIndex = this.getBucketDatumIndex(ctx, i, midDatumIndex, indexData);
            if (datumIndex === -1) continue;

            const xValue = ctx.xValues[datumIndex];
            if (xValue === undefined && !this.options.allowNullKeys) continue;

            this.prepareAggregatedNodeDatum(ctx, nodeDatumParamsScratch, datumIndex, i, indexData);
            upsertNodeDatum(
                ctx,
                nodeDatumParamsScratch,
                (c, p) => this.createNodeDatum(c, p),
                (c, n, p) => this.updateNodeDatum(c, n, p)
            );
        }
    }

    /**
     * Creates node data without aggregation.
     */
    private createNodeDataSimple(
        ctx: RangeBarSeriesNodeDatumContext,
        nodeDatumParamsScratch: NodeDatumParams,
        processedData: _ModuleSupport.ProcessedData<any>
    ): void {
        const invalidData = processedData.invalidData?.get(this.id);
        let [start, end] = this.visibleRangeIndices('xValue', ctx.xAxis.range);
        // @todo(AG-13575) Remove this if block
        if (processedData.input.count < 1e3) {
            start = 0;
            end = processedData.input.count;
        }

        for (let datumIndex = start; datumIndex < end; datumIndex += 1) {
            if (invalidData?.[datumIndex] === true) continue;

            this.prepareNodeDatum(ctx, nodeDatumParamsScratch, datumIndex);
            upsertNodeDatum(
                ctx,
                nodeDatumParamsScratch,
                (c, p) => this.createNodeDatum(c, p),
                (c, n, p) => this.updateNodeDatum(c, n, p)
            );
        }
    }

    protected override populateNodeData(ctx: RangeBarSeriesNodeDatumContext): void {
        const { processedData } = this;
        if (!processedData) return;

        // Scratch object for node datum parameters - avoid memory churn whilst minimizing parameter sprawl.
        const nodeDatumParamsScratch: NodeDatumParams = this.createNodeDatumScratch();

        if (ctx.dataAggregationFilter == null) {
            this.createNodeDataSimple(ctx, nodeDatumParamsScratch, processedData);
        } else {
            this.createNodeDataWithAggregation(ctx, nodeDatumParamsScratch, ctx.dataAggregationFilter);
        }
    }

    protected override finalizeNodeData(ctx: RangeBarSeriesNodeDatumContext): void {
        if (ctx.canIncrementallyUpdate && ctx.nodeIndex < ctx.nodes.length) {
            ctx.nodes.length = ctx.nodeIndex;
        }
    }

    protected override initializeResult(ctx: RangeBarSeriesNodeDatumContext): RangeBarSeriesNodeDataContext {
        const { yLowKey, yHighKey } = this.options;
        const itemId = `${yLowKey}-${yHighKey}` as const;

        const xAxis = this.getCategoryAxis();
        const yAxis = this.getValueAxis();
        const segments =
            xAxis && yAxis && this.chart?.seriesRect
                ? calculateSegments(this.options.segmentation, xAxis, yAxis, this.chart.seriesRect, this.ctx.scene)
                : undefined;

        return {
            itemId,
            nodeData: ctx.nodes,
            labelData: [],
            scales: this.calculateScaling(),
            groupScale: this.getScaling(this.ctx.seriesStateManager.getGroupScale(this)!),
            visible: this.visible,
            styles: getItemStyles(this.getItemStyle.bind(this)),
            segments,
        };
    }

    protected override assembleResult(
        ctx: RangeBarSeriesNodeDatumContext,
        result: RangeBarSeriesNodeDataContext
    ): RangeBarSeriesNodeDataContext {
        for (const node of ctx.nodes) {
            result.labelData.push(...node.labels);
        }
        return result;
    }

    /**
     * Updates existing label data in place or creates new labels if needed.
     * This avoids array allocations during incremental updates.
     * Uses positional params (no destructuring) for performance in hot path.
     */
    private updateLabelData(
        ctx: RangeBarSeriesNodeDatumContext,
        params: LabelUpdateParams,
        bar: RangeBarNodeDatum
    ): void {
        const labels = params.labels;

        // Skip all label computation if labels are disabled - getLabelText is expensive
        // Only clear if labels exist (avoid array operation when already empty)
        if (!ctx.labelEnabled) {
            if (labels.length > 0) {
                labels.length = 0;
            }
            return;
        }
        const itemInset = this.labelItemInset(bar);

        const { xKey, yLowKey, yHighKey, xName, yLowName, yHighName, yName, legendItemName, label } = this.options;
        const barAlongX = ctx.barAlongX;
        const placement = ctx.labelPlacement;
        // The first orientation is baked into `rotation`; an array resolves against the bar rect for inside placement only.
        const rotation = ctx.labelRotation;

        const rectX = params.rectX;
        const rectY = params.rectY;
        const rectWidth = params.rectWidth;
        const rectHeight = params.rectHeight;

        const rect = { x: rectX, y: rectY, width: rectWidth, height: rectHeight };
        // Inside labels fit within the bar rect (each end reserves the one-sided spacing and drawn box);
        // outside labels sit beside it, so leave them unbound.
        const isInside = placement === 'inside';
        // A range bar carries a label at each value end (low and high), so the region reserves the
        // `spacing` gap on both value ends.
        const barRegion =
            isInside && (ctx.labelFit != null || ctx.labelResolvesOrientation)
                ? insetItemRect(rect, itemInset, label.spacing, label.spacing, !barAlongX)
                : undefined;
        // Bind to the bar only when `inside` is the sole placement; a cascade's non-inside fallback
        // can still place a label that fails the inside fit.
        const insideOnly = toArray(label.placement).every((p) => p === 'inside');
        const container =
            barRegion && insideOnly ? insideBarContainer(barRegion, expandPlacementLabelBoxExtent(label)) : undefined;
        // Orientation resolution flushes/contains an inside label against the same region.
        const region = ctx.labelResolvesOrientation ? barRegion : undefined;

        const datum = params.datum;
        const yLowValue = params.yLowValue;
        const yHighValue = params.yHighValue;
        const datumIndex = params.datumIndex;

        const labelTextParams = { datum, xKey, yLowKey, yHighKey, xName, yLowName, yHighName, yName, legendItemName };
        const yDomain = this.getSeriesDomain(ChartAxisDirection.Y).domain;

        // The engine refits a routed label per candidate; fitting here would bind every candidate to
        // the first placement's upright budget (see barSeries).
        const fitText = (text: NormalisedTextOrSegments) =>
            ctx.labelRoutesThroughEngine
                ? { text, fontSize: undefined }
                : fitLabelToContainerAutoSize(text, ctx.labelFit, label, container);

        const { text: yLowText, fontSize: yLowFontSize } = fitText(
            this.getLabelText<AgRangeBarSeriesLabelFormatterParams>(
                yLowValue,
                datum,
                yLowKey,
                'y',
                yDomain,
                this.options.label,
                {
                    itemType: 'low',
                    value: yLowValue,
                    ...labelTextParams,
                }
            )
        );

        const { text: yHighText, fontSize: yHighFontSize } = fitText(
            this.getLabelText<AgRangeBarSeriesLabelFormatterParams>(
                yHighValue,
                datum,
                yHighKey,
                'y',
                yDomain,
                this.options.label,
                {
                    itemType: 'high',
                    value: yHighValue,
                    ...labelTextParams,
                }
            )
        );

        // Reach from the bar edge to the anchor: series-constant when unrotated, per-datum (box cross-axis
        // extent) when rotated.
        let yLowPadding = ctx.yLowPadding;
        let yHighPadding = ctx.yHighPadding;
        const crossOffset = ctx.labelCrossOffset;
        if (rotation !== 0) {
            const low = measureLabelText(yLowText, fontWithSize(label, yLowFontSize));
            const high = measureLabelText(yHighText, fontWithSize(label, yHighFontSize));
            const { labelSpacing, labelSign, labelBoxPadding, yLowFacing, yHighFacing } = ctx;
            yLowPadding =
                (labelSpacing + rotatedLabelInset(yLowFacing, rotation, low.width, low.height, labelBoxPadding)) *
                labelSign;
            yHighPadding =
                (labelSpacing + rotatedLabelInset(yHighFacing, rotation, high.width, high.height, labelBoxPadding)) *
                labelSign;
        }

        const yLowX = rectX + (barAlongX ? -yLowPadding : rectWidth / 2 - crossOffset);
        const yLowY = rectY + (barAlongX ? rectHeight / 2 - crossOffset : rectHeight + yLowPadding);

        let yLowTextAlign: CanvasTextAlign;
        if (placement === 'outside') {
            yLowTextAlign = barAlongX ? 'right' : 'center';
        } else {
            yLowTextAlign = barAlongX ? 'left' : 'center';
        }

        let yLowTextBaseline: CanvasTextBaseline;
        if (placement === 'outside') {
            yLowTextBaseline = barAlongX ? 'middle' : 'top';
        } else {
            yLowTextBaseline = barAlongX ? 'middle' : 'bottom';
        }

        const yHighX = rectX + (barAlongX ? rectWidth + yHighPadding : rectWidth / 2 - crossOffset);
        const yHighY = rectY + (barAlongX ? rectHeight / 2 - crossOffset : -yHighPadding);

        let yHighTextAlign: CanvasTextAlign;
        if (placement === 'outside') {
            yHighTextAlign = barAlongX ? 'left' : 'center';
        } else {
            yHighTextAlign = barAlongX ? 'right' : 'center';
        }

        let yHighTextBaseline: CanvasTextBaseline;
        if (placement === 'outside') {
            yHighTextBaseline = barAlongX ? 'middle' : 'bottom';
        } else {
            yHighTextBaseline = barAlongX ? 'middle' : 'top';
        }

        if (labels.length > 0 && labels[0].itemType === 'low') {
            const yLowLabel = labels[0] as Mutable<RangeBarNodeLabelDatum>;
            yLowLabel.datumIndex = datumIndex;
            yLowLabel.x = yLowX;
            yLowLabel.y = yLowY;
            yLowLabel.textAlign = yLowTextAlign;
            yLowLabel.textBaseline = yLowTextBaseline;
            yLowLabel.rotation = rotation;
            yLowLabel.region = region;
            yLowLabel.offsetX = 0;
            yLowLabel.offsetY = 0;
            yLowLabel.text = yLowText;
            yLowLabel.fittedFontSize = yLowFontSize;
            yLowLabel.datum = datum;
            labels[0].bar = bar;
        } else {
            labels[0] = {
                datumIndex,
                x: yLowX,
                y: yLowY,
                textAlign: yLowTextAlign,
                textBaseline: yLowTextBaseline,
                rotation,
                region,
                offsetX: 0,
                offsetY: 0,
                text: yLowText,
                fittedFontSize: yLowFontSize,
                itemType: 'low',
                datum,
                bar,
                series: this,
            };
        }

        if (labels.length > 1 && labels[1].itemType === 'high') {
            const yHighLabel = labels[1] as Mutable<RangeBarNodeLabelDatum>;
            yHighLabel.datumIndex = datumIndex;
            yHighLabel.x = yHighX;
            yHighLabel.y = yHighY;
            yHighLabel.textAlign = yHighTextAlign;
            yHighLabel.textBaseline = yHighTextBaseline;
            yHighLabel.rotation = rotation;
            yHighLabel.region = region;
            yHighLabel.offsetX = 0;
            yHighLabel.offsetY = 0;
            yHighLabel.text = yHighText;
            yHighLabel.fittedFontSize = yHighFontSize;
            yHighLabel.datum = datum;
            labels[1].bar = bar;
        } else {
            labels[1] = {
                datumIndex,
                x: yHighX,
                y: yHighY,
                textAlign: yHighTextAlign,
                textBaseline: yHighTextBaseline,
                rotation,
                region,
                offsetX: 0,
                offsetY: 0,
                text: yHighText,
                fittedFontSize: yHighFontSize,
                itemType: 'high',
                datum,
                bar,
                series: this,
            };
        }

        labels.length = 2;

        const low = labels[0] as Mutable<RangeBarNodeLabelDatum>;
        const high = labels[1] as Mutable<RangeBarNodeLabelDatum>;
        // A reversed value axis puts each baked anchor at the other label's edge, so swap positions
        // (text stays put). Only affects the direct path; the cascade below re-bakes reversed-aware.
        if (ctx.yReversed) {
            [low.x, high.x] = [high.x, low.x];
            [low.y, high.y] = [high.y, low.y];
            [low.textAlign, high.textAlign] = [high.textAlign, low.textAlign];
            [low.textBaseline, high.textBaseline] = [high.textBaseline, low.textBaseline];
        }
        const rectBox = { x: rectX, y: rectY, width: rectWidth, height: rectHeight };
        // yLow and yHigh share the bar rect, so each ignores its own bar when avoiding series items.
        low.ownBox = rectBox;
        high.ownBox = rectBox;

        // yLow anchors at the value-axis start end, yHigh at the end end, so each maps its coarse
        // inside/outside to the granular start/end placement at its own end.
        const coarse = placement ?? 'inside';
        // A placement array cascades through the engine; a hideable or fitted label routes even for a
        // single placement so a no-fit label can be dropped or shrunk into the room an obstacle leaves.
        if (
            barLabelUsesPositionedCandidates(
                label.orientation,
                label.placement,
                label.collision.alwaysShow,
                ctx.labelFit
            )
        ) {
            const coarseList = toArray(label.placement);
            if (coarseList.length === 0) coarseList.push('inside');
            const orientations = toArray(label.orientation);
            if (orientations.length === 0) orientations.push('horizontal');
            const plotRegion = this.resolveLabelPlotRegion(label.collision);
            const buildCandidates = (text: NormalisedTextOrSegments, end: 'start' | 'end') => {
                const size = measureLabelText(text, label);
                return buildBarLabelCandidates({
                    // A reversed value axis flips which rect edge the start/end candidates anchor to.
                    isUpward: !ctx.yReversed,
                    isVertical: !barAlongX,
                    placements: coarseList.map((c): _ModuleSupport.BarLabelPlacement => `${c}-${end}`),
                    orientations,
                    spacing: label.spacing,
                    label,
                    textWidth: size.width,
                    textHeight: size.height,
                    rect: rectBox,
                    plotRegion,
                    fitted: ctx.labelFit != null,
                    text,
                    itemPadding: itemInset,
                });
            };
            bakeFirstCandidate(low, buildCandidates(yLowText, 'start'));
            bakeFirstCandidate(high, buildCandidates(yHighText, 'end'));
        } else {
            low.candidates = undefined;
            high.candidates = undefined;
            low.placement = `${coarse}-start`;
            high.placement = `${coarse}-end`;
        }
        low.hidden = false;
        high.hidden = false;
    }

    protected override nodeFactory() {
        return new Rect<RangeBarNodeDatum>();
    }

    private getStyle(
        ignoreStylerCallback: boolean,
        highlightState: _ModuleSupport.HighlightState | undefined,
        selectionState: _ModuleSupport.SelectionState | undefined,
        candidateState: _ModuleSupport.SelectionState | undefined
    ) {
        return this.styleView.seriesStyle(
            highlightState ?? HighlightState.None,
            selectionState,
            candidateState,
            !ignoreStylerCallback
        );
    }

    private makeStylerParams(
        highlightStateEnum: _ModuleSupport.HighlightState | undefined,
        selectionStateEnum: _ModuleSupport.SelectionState | undefined,
        candidateStateEnum: _ModuleSupport.SelectionState | undefined
    ): AgRangeBarSeriesStylerParams<unknown, unknown> {
        const { id: seriesId } = this;
        const {
            cornerRadius,
            fill,
            fillOpacity,
            lineDash,
            lineDashOffset,
            stroke,
            strokeOpacity,
            strokeWidth,
            xKey,
            yLowKey,
            yHighKey,
        } = this.options;
        const highlightState = toHighlightString(highlightStateEnum ?? HighlightState.None);
        const selectionState = toSelectionString(selectionStateEnum);
        const candidateState = toSelectionString(candidateStateEnum);

        return {
            cornerRadius,
            fill,
            fillOpacity,
            highlightState,
            selectionState,
            candidateState,
            lineDash,
            lineDashOffset,
            seriesId,
            stroke,
            strokeOpacity,
            strokeWidth,
            xKey,
            yLowKey,
            yHighKey,
        } satisfies CallbackParamRules<AgRangeBarSeriesStylerParams<unknown, unknown>>;
    }

    protected override updateDatumSelection(opts: {
        nodeData: RangeBarNodeDatum[];
        datumSelection: Selection<RangeBarNodeDatum, Rect<RangeBarNodeDatum>>;
    }) {
        const { nodeData, datumSelection } = opts;
        const data = nodeData ?? [];
        if (!processedDataIsAnimatable(this.processedData!)) {
            // Optimised update path, no need to ensure we match up nodes by id.
            return datumSelection.update(data);
        }
        return datumSelection.update(data, undefined, (datum) => this.getDatumId(datum));
    }

    private getItemStyle(
        datumIndex: number | undefined,
        isHighlight: boolean,
        highlightState: _ModuleSupport.HighlightState | undefined,
        selectionState: _ModuleSupport.SelectionState | undefined,
        candidateState: _ModuleSupport.SelectionState | undefined
    ): Required<NormalisedRangeBarSeriesStyle> & AgItemShadowStyle {
        const { options, dataModel, processedData, styleView } = this;
        const { itemStyler } = options;

        const states = this.lookUpItemStates(datumIndex, isHighlight, highlightState, selectionState, candidateState);
        if (!itemStyler || dataModel == null || processedData == null || datumIndex == null) {
            return styleView.itemStyle(states);
        }

        const xValue = dataModel.resolveKeysById(this, `xValue`, processedData)[datumIndex];
        return styleView.styledItem(
            itemStyler,
            createDatumId(this.getDatumId({ xValue }), isHighlight ? 'highlight' : 'node'),
            (layered) => this.makeItemStylerParams(datumIndex, isHighlight, layered),
            states
        );
    }

    private readonly styleView = this.createStyleView();

    private createStyleView() {
        const series = this;
        return this.createSeriesStyleView<Required<NormalisedRangeBarSeriesStyle> & { opacity: number }>({
            styleKeys: RANGE_BAR_STYLE_KEYS,
            styleDefaults: { opacity: 1 },
            stylerParams: (highlightState, selectionState, candidateState) =>
                series.makeStylerParams(highlightState, selectionState, candidateState),
        });
    }

    private makeItemStylerParams(
        datumIndex: number,
        isHighlight: boolean,
        style: Required<NormalisedRangeBarSeriesStyle>
    ) {
        const { id: seriesId, options, processedData } = this;
        const { xKey, yHighKey, yLowKey } = options;

        const datum = processedData!.dataSources.get(seriesId)?.data[datumIndex];
        const activeHighlight = this.ctx.highlightManager?.getActiveHighlight();
        const castState = this.getHighlightState(activeHighlight, isHighlight, datumIndex);
        const highlightStateString = _ModuleSupport.toHighlightString(castState);
        const selectionStateString = this.getSelectionStateString(datumIndex);
        const candidateStateString = this.getCandidateStateString(datumIndex);
        const fill = this.filterItemStylerFillParams(style.fill) ?? style.fill;

        return {
            seriesId,
            datum,
            xKey,
            yHighKey,
            yLowKey,
            shadow: this.getStylerShadow(this.options.shadow, castState),
            glow: this.getStylerGlow(this.options.glow, castState),
            highlightState: highlightStateString,
            selectionState: selectionStateString,
            candidateState: candidateStateString,
            ...style,
            fill,
        } satisfies CallbackParamRules<AgRangeBarSeriesItemStylerParams>;
    }

    protected override itemStyleResolver() {
        const series = this;
        return function rangeBarStyleAtRest({ datumIndex }: RangeBarNodeDatum) {
            return series.datumStyle(datumIndex, false, undefined);
        };
    }

    /** The style a bar is drawn with in the state the series' lookups answer. */
    private datumStyle(
        datumIndex: number,
        isHighlight: boolean,
        highlightedDatum: _ModuleSupport.HighlightNodeDatum | undefined
    ) {
        return this.getItemStyle(
            datumIndex,
            isHighlight,
            this.getHighlightState(highlightedDatum, isHighlight, datumIndex),
            this.getDataSelectionState(datumIndex),
            this.getDataCandidacyState(datumIndex)
        );
    }

    declare protected readonly restingStyles: RestingItemStyles<
        RangeBarNodeDatum,
        Required<NormalisedRangeBarSeriesStyle> & AgItemShadowStyle
    >;

    protected override updateDatumStyles(opts: {
        datumSelection: Selection<RangeBarNodeDatum, Rect<RangeBarNodeDatum>>;
        isHighlight: boolean;
    }) {
        const highlightedDatum = this.ctx.highlightManager.getActiveHighlight();
        const atRest = this.drawsAtRest(opts.isHighlight) ? this.restingStyles : undefined;
        opts.datumSelection.each((node, datum) => {
            if (!opts.datumSelection.isGarbage(node)) {
                datum.style =
                    atRest?.of(datum) ?? this.datumStyle(datum.datumIndex, opts.isHighlight, highlightedDatum);
            }
        });
    }

    protected override updateDatumNodes({
        datumSelection,
        isHighlight,
        drawingMode,
    }: {
        datumSelection: Selection<RangeBarNodeDatum, Rect<RangeBarNodeDatum>>;
        isHighlight: boolean;
        drawingMode: AgDrawingMode;
    }) {
        const { contextNodeData } = this;
        if (!contextNodeData) {
            return;
        }
        const highlightedDatum = this.ctx.highlightManager.getActiveHighlight();

        const categoryAlongX = this.getCategoryDirection() === ChartAxisDirection.X;
        const crispCentreDirection = this.getCategoryCrispDirection();

        const fillBBox = this.getShapeFillBBox();
        const { shadow, glow } = this.options;

        const series = this;
        datumSelection.each(function updateRangeBarNode(rect, datum) {
            const highlightState = series.getHighlightState(highlightedDatum, isHighlight, datum.datumIndex);
            const style = datum.style ?? contextNodeData.styles[highlightState];
            rect.setStyleProperties(style, fillBBox);

            // Batched static property updates - write directly to backing fields to reduce markDirty() calls
            rect.setStaticProperties(
                drawingMode,
                style.cornerRadius ?? 0,
                style.cornerRadius ?? 0,
                style.cornerRadius ?? 0,
                style.cornerRadius ?? 0,
                categoryAlongX ? datum.width > 0 : datum.height > 0,
                datum.crisp,
                series.resolveItemShadow(
                    shadow,
                    isHighlight,
                    datum.datumIndex,
                    highlightState,
                    undefined,
                    !isHighlight && series.isHoveredInPlace(datum.datumIndex, highlightState)
                        ? series.getHoveredItemShadow(datum.datumIndex, (...args) => series.getItemStyle(...args))
                        : datum.style?.shadow
                ),
                series.resolveItemGlow(
                    glow,
                    isHighlight,
                    datum.datumIndex,
                    highlightState,
                    undefined,
                    datum.style?.glow
                )
            );
            rect.crispCentreDirection = crispCentreDirection;
        });
    }

    getLabelObstacles() {
        // labelData is the flattened low+high labels, so each element is itself a baked label.
        return barLabelObstaclesFor(
            this.options.label,
            this.contextNodeData?.nodeData,
            this.contextNodeData?.labelData,
            this.isLabelEnabled() && !this.usesPlacedLabels,
            (labelDatum) => labelDatum,
            this.id
        );
    }

    override getLabelData(): PointLabelDatum[] {
        if (!this.usesPlacedLabels || !this.options.label.enabled) return [];
        const { label } = this.options;
        const { alwaysShow, avoid, threshold, measureBox, fitFor } = barLabelDataContext(label);
        const resolveStyle =
            label.itemStyler == null
                ? undefined
                : createBarCandidateStyleResolver(this, label, this.makeLabelStylerParams());
        const firstOrientation = toArray(label.orientation)[0] ?? 'horizontal';
        const data: PointLabelDatum[] = [];
        for (const labelDatum of this.contextNodeData?.labelData ?? []) {
            if (labelDatum.text === '') {
                data.push(
                    ...buildBarLabelData([labelDatum], () => ({
                        label: labelDatum,
                        config: label,
                        avoid,
                        threshold,
                    }))
                );
                continue;
            }
            const configuredFit = fitFor(labelDatum.text);
            // A cascading label carries pre-positioned candidates; an orientation-only array resolves its
            // orientation against the bar region via the baked path.
            if (labelDatum.candidates == null) {
                // A styler resolves the box per placement × orientation; on this route the placement is
                // baked, so the styled geometry is resolved at the first orientation.
                const styled = styledBarLabelBox(
                    resolveStyle,
                    labelDatum,
                    labelDatum.placement ?? `inside-${labelDatum.itemType === 'low' ? 'start' : 'end'}`,
                    firstOrientation,
                    labelDatum.text
                );
                // A label its styler disabled reserves nothing and blocks no neighbour. Only the baked
                // route needs this; the engine skips hidden candidates on the cascading one itself.
                if (styled?.hidden === true) continue;
                data.push(
                    ...buildBarLabelData([labelDatum], () => ({
                        label: labelDatum,
                        config: label,
                        size: styled?.size ?? measureBox(labelDatum.text),
                        avoid,
                        threshold,
                        fit:
                            configuredFit == null || styled == null
                                ? configuredFit
                                : { ...configuredFit, font: styled.font, boxPadding: styled.boxPadding },
                        entityIndex: labelDatum.datumIndex,
                    }))
                );
            } else {
                // Each candidate carries the box its own style resolves.
                const size = measureBox(labelDatum.text);
                const ownBox = labelDatum.ownBox ?? { x: labelDatum.x, y: labelDatum.y, width: 0, height: 0 };
                data.push(
                    buildBarPositionedLabelDatum(
                        labelDatum.text,
                        size.width,
                        size.height,
                        labelDatum.candidates,
                        labelDatum,
                        ownBox,
                        alwaysShow,
                        avoid,
                        threshold,
                        configuredFit,
                        labelDatum,
                        labelDatum.datumIndex
                    )
                );
            }
        }
        return data;
    }

    override getLabelCandidateResolver(): PositionedCandidateResolver | undefined {
        const params = this.makeLabelStylerParams();
        return createBarPositionedCandidateResolver(this, this.options.label, () => params);
    }

    override updatePlacedLabelData(placed: PlacedLabel<RangeBarNodeLabelDatum>[]) {
        applyBarLabelOrientation(placed);
        // yLow and yHigh route independently, so only the colliding end is hidden.
        applyPlacedBarLabelVisibility(
            this.contextNodeData?.labelData,
            placed,
            (labelDatum) => labelDatum as Mutable<RangeBarNodeLabelDatum>
        );
        this.refreshPlacedLabelNodes();
    }

    protected override resolveUsesPlacedLabels(): boolean {
        return barLabelPropsRouteThroughEngine(this.options.label);
    }

    protected override updateLabelSelection(opts: {
        labelData: RangeBarNodeLabelDatum[];
        labelSelection: RangeBarAnimationData['labelSelection'];
    }) {
        const labelData = this.options.label.enabled ? opts.labelData : [];
        return opts.labelSelection.update(labelData, (text) => {
            text.pointerEvents = PointerEvents.None;
        });
    }

    /**
     * The styler params for every label of this series. The placement pass and the render pass must
     * produce identical params for the styler result to be shared between them.
     */
    private makeLabelStylerParams(): RequireOptional<AgRangeBarSeriesLabelFormatterParams> {
        const { xKey, xName, yName, yLowKey, yLowName, yHighKey, yHighName, legendItemName } = this.options;
        return {
            xKey,
            xName: xName ?? this.keyName(xKey),
            yName,
            yLowKey,
            yLowName: yLowName ?? this.keyName(yLowKey),
            yHighKey,
            yHighName: yHighName ?? this.keyName(yHighKey),
            legendItemName,
        };
    }

    protected updateLabelNodes(opts: {
        labelSelection: Selection<RangeBarNodeLabelDatum, Text<RangeBarNodeLabelDatum>>;
        isHighlight?: boolean;
    }) {
        const { isHighlight = false } = opts;
        const params = this.makeLabelStylerParams();
        const activeHighlight = this.ctx.highlightManager?.getActiveHighlight();
        const { label } = this.options;
        opts.labelSelection.each((textNode, datum) => {
            if (datum.hidden) {
                textNode.visible = false;
                return;
            }
            textNode.fillOpacity = this.getHighlightStyle(isHighlight, datum?.datumIndex).opacity ?? 1;
            const placementStyle = pickPlacementStyle(
                label,
                datum.placement == null ? undefined : toResolvedPlacement(datum.placement)
            );
            updateLabelNode(
                this,
                textNode,
                params,
                label,
                datum,
                { isHighlight, activeHighlight },
                undefined,
                placementStyle,
                { placement: datum.placement, orientation: barLabelOrientation(datum.rotation) }
            );
        });
    }

    protected override getHighlightLabelData(labelData: RangeBarNodeLabelDatum[], highlightedItem: RangeBarNodeDatum) {
        if (highlightedItem.labels != null && highlightedItem.labels.length > 0) {
            return highlightedItem.labels;
        }

        return super.getHighlightLabelData(labelData, highlightedItem);
    }

    override getTooltipContent(datumIndex: number): _ModuleSupport.TooltipContent | undefined {
        const { id: seriesId, dataModel, processedData, options } = this;
        const { xKey, xName, yName, yLowKey, yHighKey, yLowName, yHighName, tooltip, legendItemName } = options;
        const xAxis = this.getCategoryAxis();
        const yAxis = this.getValueAxis();

        if (!dataModel || !processedData || !xAxis || !yAxis) return;

        const datum = processedData.dataSources.get(this.id)?.data[datumIndex];
        const xValue = dataModel.resolveKeysById(this, `xValue`, processedData)[datumIndex];
        const yHighValue = dataModel.resolveColumnById(this, `yHighValue`, processedData, 'mixed-numeric')[datumIndex];
        const yLowValue = dataModel.resolveColumnById(this, `yLowValue`, processedData, 'mixed-numeric')[datumIndex];

        // sonarjs/different-types-comparison: array access can return undefined if index is out of bounds
        const allowNullKeys = this.options.allowNullKeys ?? false;
        if (xValue === undefined && !allowNullKeys) return; // eslint-disable-line sonarjs/different-types-comparison

        const format = this.getItemStyle(datumIndex, false, undefined, undefined, undefined);
        const value = `${this.getAxisValueText(yAxis, 'tooltip', yLowValue, datum, yLowKey, legendItemName)} - ${this.getAxisValueText(yAxis, 'tooltip', yHighValue, datum, yHighKey, legendItemName)}`;
        return this.formatTooltipWithContext(
            tooltip,
            {
                heading: this.getAxisValueText(xAxis, 'tooltip', xValue, datum, xKey, legendItemName),
                symbol: this.legendItemSymbol(),
                data: [
                    {
                        label: yName,
                        fallbackLabel: `${yLowName ?? this.keyName(yLowKey)} - ${yHighName ?? this.keyName(yHighKey)}`,
                        value,
                        missing:
                            _ModuleSupport.isTooltipValueMissing(yHighValue) &&
                            _ModuleSupport.isTooltipValueMissing(yLowValue),
                    },
                ],
            },
            {
                seriesId,
                datum,
                title: yName,
                xKey,
                xName,
                yName,
                yLowKey,
                yHighKey,
                yLowName,
                yHighName,
                legendItemName,
                ...withoutCasts(format),
            }
        );
    }

    private legendItemSymbol(): _ModuleSupport.LegendSymbolOptions {
        const { fill, stroke, strokeWidth, fillOpacity, strokeOpacity, lineDash, lineDashOffset } = this.getStyle(
            false,
            HighlightState.None,
            undefined,
            undefined
        );
        return {
            marker: {
                fill,
                stroke,
                fillOpacity,
                strokeOpacity,
                strokeWidth,
                lineDash,
                lineDashOffset,
            },
        };
    }

    getLegendData(legendType: _ModuleSupport.ChartLegendType): _ModuleSupport.CategoryLegendDatum[] {
        if (legendType !== 'category') {
            return [];
        }

        const { id: seriesId, visible } = this;

        const { yName, yLowName, yHighName, yLowKey, yHighKey, legendItemName, showInLegend } = this.options;
        const legendItemText =
            legendItemName ?? yName ?? `${yLowName ?? this.keyName(yLowKey)} - ${yHighName ?? this.keyName(yHighKey)}`;
        const itemId = `${yLowKey}-${yHighKey}`;

        return [
            {
                legendType: 'category',
                id: seriesId,
                itemId,
                seriesId,
                enabled: visible,
                label: { text: `${legendItemText}` },
                symbol: this.legendItemSymbol(),
                legendItemName,
                hideInLegend: showInLegend === false,
            },
        ];
    }

    protected override resetDatumAnimation(data: RangeBarAnimationData) {
        // Use direct reset to bypass resetMotion callback overhead
        resetBarSelectionsDirect([data.datumSelection]);
    }

    override animateEmptyUpdateReady({ datumSelection, labelSelection }: RangeBarAnimationData) {
        const fns = prepareBarAnimationFunctions(midpointStartingBarPosition(this.isVertical(), 'normal'), 'unknown');
        motion.fromToMotion(this.id, 'datums', this.ctx.animationManager, [datumSelection], fns);
        seriesLabelFadeInAnimation(
            this,
            'labels',
            this.ctx.animationManager,
            labelSelection,
            this.highlightLabelSelection
        );
    }

    override animateWaitingUpdateReady(data: RangeBarAnimationData) {
        const { datumSelection: datumSelections, labelSelection, contextData, previousContextData } = data;
        const dataDiff = _ModuleSupport.calculateDataDiff(
            this.id,
            datumSelections,
            this.getDatumId.bind(this),
            contextData,
            previousContextData,
            this.processedData,
            this.processedDataUpdated
        );

        this.ctx.animationManager.stopByAnimationGroupId(this.id);

        const mode = previousContextData == null ? 'fade' : 'normal';
        const fns = prepareBarAnimationFunctions(midpointStartingBarPosition(this.isVertical(), mode), 'added');
        motion.fromToMotion(
            this.id,
            'datums',
            this.ctx.animationManager,
            [datumSelections],
            fns,
            // eslint-disable-next-line sonarjs/deprecation
            (node) => this.getDatumId(node.unsafeDatum),
            dataDiff
        );

        if (dataDiff?.changed || !areScalingEqual(contextData.groupScale, previousContextData?.groupScale)) {
            seriesLabelFadeInAnimation(
                this,
                'labels',
                this.ctx.animationManager,
                labelSelection,
                this.highlightLabelSelection
            );
        }
    }

    private getDatumId(datum: Pick<RangeBarNodeDatum, 'xValue'>) {
        return `${datum.xValue}`;
    }

    protected isLabelEnabled() {
        return this.options.label.enabled;
    }

    override computeFocusBounds(opts: _ModuleSupport.PickFocusInputs): BBox | undefined {
        const { datumIndex } = opts;
        const ctx = this.nodeDatumContext;
        if (!ctx) return undefined;

        const scratch = this.createNodeDatumScratch();

        let nodeDatum: RangeBarNodeDatum | undefined;
        const filter = ctx.dataAggregationFilter;
        if (filter == null) {
            this.prepareNodeDatum(ctx, scratch, datumIndex);
            nodeDatum = this.createNodeDatum(ctx, scratch);
        } else {
            const bucketIndex = this.bucketLookup?.getBucketIndex(datumIndex);
            if (bucketIndex == null || bucketIndex >= filter.maxRange) return undefined;

            const midDatumIndex = filter.midpointIndices[bucketIndex];
            if (midDatumIndex === -1) return undefined;

            const nodeDatumIndex = this.getBucketDatumIndex(ctx, bucketIndex, midDatumIndex, filter.indexData);
            if (nodeDatumIndex === -1) return undefined;

            this.prepareAggregatedNodeDatum(ctx, scratch, nodeDatumIndex, bucketIndex, filter.indexData);

            nodeDatum = this.createNodeDatum(ctx, scratch);
        }

        return computeBarFocusBounds(this, nodeDatum);
    }

    protected override hasItemStylers(): boolean {
        return (
            this.isSelectionEnabled() ||
            this.options.styler != null ||
            this.options.itemStyler != null ||
            this.options.label.itemStyler != null
        );
    }
}
