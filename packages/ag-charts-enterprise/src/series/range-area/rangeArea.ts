import {
    type AgDrawingMode,
    type AgRangeAreaSeriesItemType,
    type AgRangeAreaSeriesLabelFormatterParams,
    type AgRangeAreaSeriesLabelPlacement,
    type AgRangeAreaSeriesLineStyle,
    type AgRangeAreaSeriesStyle,
    type AgRangeAreaSeriesStylerParams,
    type AgSeriesMarkerStyle,
    _ModuleSupport,
} from 'ag-charts-community';
import {
    AGGREGATION_INDEX_UNSET,
    AGGREGATION_INDEX_X_MAX,
    AGGREGATION_INDEX_X_MIN,
    AGGREGATION_INDEX_Y_MAX,
    AGGREGATION_INDEX_Y_MIN,
    AGGREGATION_SPAN,
    BBox,
    type CallbackParamRules,
    type CandidateStyleResolver,
    ChartAxisDirection,
    DEFAULT_MARKERLESS_LABEL_GAP,
    DebugMetrics,
    type DeepPartial,
    type DeepRequired,
    type DomainWithMetadata,
    type DynamicContext,
    HIDDEN_MARKER_STYLE,
    type LabelMeasureContext,
    type LabelPlacement,
    type Normalised,
    type NormalisedColorType,
    type NormalisedRangeAreaSeriesMarkerOptions,
    type NormalisedRangeAreaSeriesOptions,
    type NormalisedRangeAreaSeriesOwnOptions,
    type NormalisedSeriesMarkerStyle,
    type PlacedLabel,
    type Point,
    PointerEvents,
    type RequireOptional,
    type SeriesLabelDefaults,
    type SizedPoint,
    type Writeable,
    cachedTextMeasurer,
    drawnStrokeWidth,
    extent,
    findMinMax,
    isContinuous,
    labelMarkers,
    markerRebuildNeeded,
    measurePlacedLabel,
    mergeDefaults,
    placedLabelFit,
    resolveLabelFit,
    resolveSeriesLabelDefaults,
    stampRestingMarker,
    toArray,
    toNumber,
    withoutCasts,
} from 'ag-charts-core';
import type {
    BoxBounds,
    LabelMarkerStyle,
    LabelMarkers,
    NormalisedLineDash,
    Path,
    PlainObject,
    RestingItemStyles,
    Segment,
    SegmentedPath,
    Selection,
    Text,
} from 'ag-charts-core';
import type { AgMarkerShape, AgNumericValue, CssColor } from 'ag-charts-types';

import {
    type CrosshairSnapConfig,
    collectCrosshairSnapValues,
    resolveCrosshairSnapConfig,
} from '../../utils/crosshairSnap';
import {
    type RangeAreaSeriesDataAggregationFilter,
    aggregateRangeAreaDataFromDataModel,
    aggregateRangeAreaDataFromDataModelPartial,
} from './rangeAreaAggregation';
import { calculateIntersectionSegments, findRangeAreaIntersections } from './rangeAreaIntersection';
import {
    type RangeAreaContext,
    type RangeAreaItemId,
    type RangeAreaLabelDatum,
    type RangeAreaMarkerDatum,
    type RangeAreaSeriesParams,
    prepareRangeAreaPathAnimation,
} from './rangeAreaUtil';

// Semantic constants for Range Area data access
const X_MIN = AGGREGATION_INDEX_X_MIN;
const X_MAX = AGGREGATION_INDEX_X_MAX;
const HIGH = AGGREGATION_INDEX_Y_MAX;
const LOW = AGGREGATION_INDEX_Y_MIN;
const SPAN = AGGREGATION_SPAN;

const {
    valueProperty,
    keyProperty,
    updateLabelNode,
    createCandidateStyleResolver,
    expandPlacementLabelBoxExtent,
    placementLabelHasBox,
    placedLabelTextOffset,
    pickPlacementStyle,
    fixNumericExtent,
    buildResetPathFn,
    resetLabelFn,
    resetMarkerFn,
    resetMarkerPositionFn,
    pathSwipeInAnimation,
    resetMotion,
    markerSwipeScaleInAnimation,
    maxMarkerStrokePickInflation,
    seriesLabelFadeInAnimation,
    animationValidation,
    diff,
    updateClipPath,
    computeMarkerFocusBoundsOfNodeDatum,
    plotAreaPathFill,
    plotLinePathStroke,
    interpolatePoints,
    pathFadeInAnimation,
    markerFadeInAnimation,
    fromToMotion,
    pathMotion,
    Marker,
    processedDataIsAnimatable,
    cartesianMarkerDrawMode,
    getMarkerStyles,
    calculateSegments,
    toHighlightString,
    toSelectionString,
    HighlightState,
    AggregationManager,
    resetMarkerSelectionsDirect,
    createDatumId,
    visibleRangeIndices,
} = _ModuleSupport;

type ResolvedLineStyleMixin = {
    marker?: {
        enabled?: boolean;
    };
};
type ResolvedStyleMixin = {
    item?: {
        low?: ResolvedLineStyleMixin;
        high?: ResolvedLineStyleMixin;
    };
};
/** Range-area line style after theme-merge: colour refs are resolved before reaching this point. */
type NormalisedRangeAreaSeriesLineStyle = Normalised<
    AgRangeAreaSeriesLineStyle,
    never,
    { stroke?: CssColor; marker?: NormalisedSeriesMarkerStyle } & NormalisedLineDash
>;
/** Range-area style after theme-merge: fill (and nested item styles) are resolved colours. */
type NormalisedRangeAreaSeriesStyle = Normalised<
    AgRangeAreaSeriesStyle,
    never,
    {
        fill?: NormalisedColorType;
        item?: { low?: NormalisedRangeAreaSeriesLineStyle; high?: NormalisedRangeAreaSeriesLineStyle };
    }
>;
type PartialStylerResult = NormalisedRangeAreaSeriesStyle & { opacity?: number };
type StylerResult = DeepRequired<PartialStylerResult, 'fill'> & {
    topLevel: Required<NormalisedRangeAreaSeriesLineStyle>;
};
type StylerMarkerOptionsResult = DeepRequired<ResolvedStyleMixin>;

/**
 * Context object for efficient node datum creation.
 * Caches expensive-to-compute values that are reused across all datum iterations.
 */
interface RangeAreaSeriesNodeDatumContext
    extends _ModuleSupport.CartesianCreateNodeDataContext<RangeAreaMarkerDatum>, LabelMeasureContext {
    // Data arrays (from dataModel - cache once)
    readonly yHighValues: AgNumericValue[];
    readonly yLowValues: AgNumericValue[];

    // Pre-computed offsets
    readonly xOffset: number;

    // Axis range for visible range filtering
    readonly xAxisRange: [number, number];

    // Aggregation (using shared ExtremesAggregationFilter)
    readonly dataAggregationFilter: RangeAreaSeriesDataAggregationFilter | undefined;
    readonly range: number;

    // Pre-computed flags
    readonly labelsEnabled: boolean;

    // Keyed by band side: low and high carry independent markers and face opposite directions.
    readonly labelPlacements: Record<AgRangeAreaSeriesItemType, readonly LabelPlacement[]>;
    readonly labelMarkerSize: Record<AgRangeAreaSeriesItemType, number>;
    readonly labelAnchor: Record<AgRangeAreaSeriesItemType, Point | undefined>;
    readonly labelMarkerShape: Record<AgRangeAreaSeriesItemType, AgMarkerShape | undefined>;
    readonly labelMarkerStrokeWidth: Record<AgRangeAreaSeriesItemType, number>;
    readonly labelRegion: BoxBounds | undefined;

    // Property caches
    readonly yLowKey: string;
    readonly yHighKey: string;
    readonly item: NormalisedRangeAreaSeriesOwnOptions['item'];
    readonly yDomain: any[];
    readonly connectMissingData: boolean;
    readonly interpolation: NormalisedRangeAreaSeriesOwnOptions['interpolation'];

    // Mutable state for building node data
    labelData: RangeAreaLabelDatum[];
    spanPoints: Array<RangeAreaSpanPointDatum[] | { skip: number }>;

    readonly xPosition: (index: number) => number;
}

/** `high` faces up when placed outside the band and down when inside; `low` mirrors it. */
function enginePlacement(coarse: AgRangeAreaSeriesLabelPlacement, side: AgRangeAreaSeriesItemType): LabelPlacement {
    return (coarse === 'outside') === (side === 'high') ? 'top' : 'bottom';
}

/** Inverse of {@link enginePlacement}; range-area only ever offers the two vertical candidates. */
function coarsePlacement(
    placement: LabelPlacement | undefined,
    side: AgRangeAreaSeriesItemType
): AgRangeAreaSeriesLabelPlacement {
    return (placement === 'top') === (side === 'high') ? 'outside' : 'inside';
}

/**
 * A band label's placement reads as the inside/outside side of the band it sits on, which depends on
 * whether it labels the low or the high edge — so both the style and the reported placement are coarsened.
 */
const bandCandidatePlacement: _ModuleSupport.CandidatePlacementMapper = (placement, datum) => {
    const coarse = coarsePlacement(placement, (datum as RangeAreaLabelDatum).valueSide);
    return { style: coarse, reported: coarse };
};

/**
 * Scratch object for per-datum processing to avoid allocations per iteration.
 */
interface RangeAreaNodeDatumScratch {
    datum: any;
    xValue: any;
    // bigint-capable so yScale.convert() keeps full precision; the *Coordinate fields are pixel positions.
    yHighValue: AgNumericValue;
    yLowValue: AgNumericValue;
    x: number;
    yHighCoordinate: number;
    yLowCoordinate: number;
    inverted: boolean;
}

interface RangeAreaSpanPointDatum {
    high: _ModuleSupport.LineSpanPointDatum;
    low: _ModuleSupport.LineSpanPointDatum;
}

/**
 * Consolidated type interface for RangeAreaSeries.
 */
interface RangeAreaSeriesTypes extends _ModuleSupport.CartesianSeriesTypes {
    readonly node: _ModuleSupport.Marker<RangeAreaMarkerDatum>;
    readonly options: NormalisedRangeAreaSeriesOwnOptions;
    readonly datum: RangeAreaMarkerDatum;
    readonly label: RangeAreaLabelDatum;
    readonly context: RangeAreaContext;
    readonly stackContext: never;
    readonly createNodeDataContext: RangeAreaSeriesNodeDatumContext;
}

/** Per-pass context shared by the range-area marker-style passes. */
interface RangeAreaPassCtx {
    hideWithSize0: boolean;
    isHighlight: boolean;
}

type RangeAreaNoStylerCompute = _ModuleSupport.MarkerStyleCompute<
    RangeAreaSeries,
    RangeAreaPassCtx,
    RangeAreaMarkerDatum,
    AgSeriesMarkerStyle
>;
type RangeAreaStylerCompute = _ModuleSupport.MarkerStyleCompute<
    RangeAreaSeries,
    RangeAreaPassCtx,
    RangeAreaMarkerDatum,
    StylerResult
>;
type RangeAreaStylerApply = _ModuleSupport.MarkerStyleApply<
    RangeAreaSeries,
    RangeAreaPassCtx,
    RangeAreaMarkerDatum,
    StylerResult
>;

const RANGE_AREA_VALUE_KEYS = ['yLowKey', 'yHighKey'] as const;

function labelMarkerStyle(marker: {
    readonly enabled: boolean;
    readonly shape: AgMarkerShape;
    readonly stroke?: unknown;
    readonly strokeWidth?: number;
}): LabelMarkerStyle | undefined {
    if (!marker.enabled) return;
    return { shape: marker.shape, strokeWidth: drawnStrokeWidth(marker.stroke, marker.strokeWidth) };
}

function isRangeAreaMarkerDatum(nodeDatum: _ModuleSupport.SeriesNodeDatum): nodeDatum is RangeAreaMarkerDatum {
    return 'yLowValue' in nodeDatum && 'yHighValue' in nodeDatum;
}

export class RangeAreaSeries extends _ModuleSupport.CartesianSeries<RangeAreaSeriesTypes> {
    static override readonly className = 'RangeAreaSeries';
    static readonly type = 'range-area' as const;

    private markerDirty = true;
    /** Item markers with the series-level `marker.itemStyler` folded in; the item level has no such key. */
    private itemMarkers!: Record<AgRangeAreaSeriesItemType, NormalisedRangeAreaSeriesMarkerOptions>;

    protected override syncOptionDerivedState(optionsDiff: DeepPartial<NormalisedRangeAreaSeriesOptions> | undefined) {
        const { item, marker } = this.options;
        this.itemMarkers = {
            low: { ...item.low.marker, itemStyler: marker.itemStyler },
            high: { ...item.high.marker, itemStyler: marker.itemStyler },
        };
        if (
            optionsDiff == null ||
            markerRebuildNeeded(optionsDiff.marker) ||
            markerRebuildNeeded(optionsDiff.item?.low?.marker) ||
            markerRebuildNeeded(optionsDiff.item?.high?.marker)
        ) {
            this.markerDirty = true;
        }
    }

    override createNodeParams(datum: RangeAreaMarkerDatum) {
        return {
            ...super.createNodeParams(datum),
            xKey: this.options.xKey,
            yLowKey: this.options.yLowKey,
            yHighKey: this.options.yHighKey,
        };
    }

    getCrosshairSnapConfig(): CrosshairSnapConfig {
        return resolveCrosshairSnapConfig(this.options, RANGE_AREA_VALUE_KEYS);
    }

    getCrosshairSnapValues(nodeDatum: _ModuleSupport.SeriesNodeDatum): Partial<Record<string, unknown>> {
        if (!isRangeAreaMarkerDatum(nodeDatum)) return {};
        return collectCrosshairSnapValues([
            ['yLowKey', nodeDatum.yLowValue],
            ['yHighKey', nodeDatum.yHighValue],
        ]);
    }

    private readonly aggregationManager = new AggregationManager<RangeAreaSeriesDataAggregationFilter>();
    private nodeDatumContext?: RangeAreaSeriesNodeDatumContext;
    private markerDrawMode: _ModuleSupport.MarkerDrawMode = { needsNodeData: false, hideWithSize0: false };
    private markersEnabled = { low: false, high: false };
    private hideWithSize0 = false;
    private markerNodesPickable = true;

    protected override hasPickableNodeShapes(): boolean {
        return this.markerNodesPickable;
    }
    private placedLabelData: PlacedLabel<RangeAreaLabelDatum>[] = [];

    constructor(moduleCtx: DynamicContext<_ModuleSupport.ChartRegistry>) {
        super({
            moduleCtx,
            pathsPerSeries: ['fill', 'lowStroke', 'highStroke'],
            pickModes: [_ModuleSupport.SeriesNodePickMode.AXIS_ALIGNED],
            propertyKeys: {
                [ChartAxisDirection.X]: ['xKey'],
                [ChartAxisDirection.Y]: ['yLowKey', 'yHighKey'],
            },
            propertyNames: {
                [ChartAxisDirection.X]: ['xName'],
                [ChartAxisDirection.Y]: ['yLowName', 'yHighName', 'yName'],
            },
            categoryKey: 'xValue',
            animationResetFns: {
                path: buildResetPathFn({ getVisible: () => this.visible, getOpacity: () => this.getOpacity() }),
                label: resetLabelFn,
                datum: (node, datum) => ({ ...resetMarkerFn(node), ...resetMarkerPositionFn(node, datum) }),
            },
            clipFocusBox: false,
            usesPlacedLabels: true,
        });
        // The fill is the only caster among the paths, so the group casts it through the chart-wide shadow root.
        this.contentGroup.batchShadows = 'shared';
    }

    override renderToOffscreenCanvas(): boolean {
        const hasMarkers = (this.contextNodeData?.nodeData?.length ?? 0) > 0;
        return (hasMarkers && this.getDrawingMode(false) === 'cutout') || super.renderToOffscreenCanvas();
    }

    override async processData(dataController: _ModuleSupport.DataController) {
        const { xKey, yLowKey, yHighKey } = this.options;
        const xScale = this.axes[ChartAxisDirection.X]?.scale;
        const yScale = this.axes[ChartAxisDirection.Y]?.scale;
        const { xScaleType, yScaleType } = this.getScaleInformation({ xScale, yScale });

        const extraProps = [];
        const animationEnabled = !this.ctx.animationManager.isSkipped();
        if (this.needsDataModelDiff() && this.processedData) {
            extraProps.push(diff(this.id, this.processedData));
        }
        if (animationEnabled) {
            extraProps.push(animationValidation());
        }

        const allowNullKey = this.options.allowNullKeys ?? false;
        const { dataModel, processedData } = await this.requestDataModel<any, any, true>(dataController, this.data, {
            props: [
                keyProperty(xKey, xScaleType, { id: `xValue`, allowNullKey }),
                valueProperty(yLowKey, yScaleType, { id: `yLowValue`, invalidValue: undefined }),
                valueProperty(yHighKey, yScaleType, { id: `yHighValue`, invalidValue: undefined }),
                ...extraProps,
            ],
        });

        this.aggregateData(dataModel, processedData);

        this.animationState.transition('updateData');
    }

    private aggregateData(
        dataModel: _ModuleSupport.DataModel<any, any, any>,
        processedData: _ModuleSupport.ProcessedData<any>
    ): void {
        this.aggregationManager.markStale(processedData.input.count);

        if (processedData.type !== 'ungrouped') return;
        if (processedDataIsAnimatable(processedData)) return;

        const xAxis = this.axes[ChartAxisDirection.X];
        if (xAxis == null) return;

        const targetRange = this.estimateTargetRange();

        this.aggregationManager.aggregate({
            computePartial: (existingFilters) =>
                aggregateRangeAreaDataFromDataModelPartial(
                    xAxis.scale.type,
                    dataModel,
                    processedData,
                    this,
                    targetRange,
                    existingFilters
                ),
            computeFull: (existingFilters) =>
                aggregateRangeAreaDataFromDataModel(xAxis.scale.type, dataModel, processedData, this, existingFilters),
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

    protected override createBucketLookupFeature(): _ModuleSupport.BucketLookupFeature {
        return new _ModuleSupport.BucketLookupManager({
            series: this,
            getXAxis: () => this.axes[ChartAxisDirection.X],
            getDataModel: () => this.dataModel,
            getProcessedData: () => this.processedData,
            aggregationManager: this.aggregationManager,
            dataSelectionService: this.ctx.dataSelectionService,
            domainKey: 'key',
            canonicalExtremaSlots: [AGGREGATION_INDEX_Y_MAX, AGGREGATION_INDEX_Y_MIN],
        });
    }

    private estimateTargetRange(): number {
        const xAxis = this.axes[ChartAxisDirection.X];
        if (xAxis?.scale?.range) {
            const [r0, r1] = xAxis.scale.range;
            return Math.abs(r1 - r0);
        }
        return this.ctx.scene?.canvas?.width ?? 800;
    }

    /**
     * Creates the context object for efficient node datum creation.
     * Caches expensive-to-compute values that are reused across all datum iterations.
     */
    protected override createNodeDatumContext(
        xAxis: _ModuleSupport.ChartAxis,
        yAxis: _ModuleSupport.ChartAxis
    ): RangeAreaSeriesNodeDatumContext | undefined {
        this.nodeDatumContext = undefined;
        const { dataModel, processedData } = this;
        if (!dataModel || !processedData) return undefined;

        const rawData = processedData.dataSources.get(this.id)?.data ?? [];
        const xScale = xAxis.scale;
        const yScale = yAxis.scale;
        const xAxisRange = xAxis.range;

        const [r0, r1] = xScale.range;
        const range = Math.abs(r1 - r0);

        // Ensure we have the aggregation level needed for the current range
        this.aggregationManager.ensureLevelForRange(range);

        const dataAggregationFilter = this.aggregationManager.getFilterForRange(range);
        this.ensureBucketLookupFeature()?.setActiveFilter(processedData, dataAggregationFilter);
        const existingNodes = this.contextNodeData?.nodeData;
        const animationEnabled = !this.ctx.animationManager.isSkipped();
        const canIncrementallyUpdate =
            existingNodes != null &&
            (processedData.changeDescription != null ||
                !processedDataIsAnimatable(processedData) ||
                dataAggregationFilter != null);

        const { item, label } = this.options;
        const configuredPlacements = toArray(label.placement);
        // An explicitly empty list would yield zero candidates and drop every label.
        const coarsePlacements = configuredPlacements.length > 0 ? configuredPlacements : (['outside'] as const);
        const markerSizeOf = (side: AgRangeAreaSeriesItemType) => {
            const { marker } = item[side];
            return marker.enabled ? marker.size : 0;
        };

        this.nodeDatumContext = {
            xAxis,
            yAxis,
            rawData,
            xValues: dataModel.resolveKeysById(this, 'xValue', processedData),
            yHighValues: dataModel.resolveColumnById(this, 'yHighValue', processedData, 'mixed-numeric'),
            yLowValues: dataModel.resolveColumnById(this, 'yLowValue', processedData, 'mixed-numeric'),
            xScale,
            yScale,
            xAxisRange,
            xOffset: (xScale.bandwidth ?? 0) / 2,
            dataAggregationFilter,
            range,
            labelsEnabled: label.enabled,
            labelFit: resolveLabelFit(label, !label.collision.alwaysShow),
            labelStyled: label.itemStyler != null,
            labelPadding: expandPlacementLabelBoxExtent(label),
            labelBoxed: placementLabelHasBox(label),
            labelTextMeasurer: cachedTextMeasurer(label),
            labelPlacements: {
                low: coarsePlacements.map((coarse) => enginePlacement(coarse, 'low')),
                high: coarsePlacements.map((coarse) => enginePlacement(coarse, 'high')),
            },
            labelMarkerSize: { low: markerSizeOf('low'), high: markerSizeOf('high') },
            labelAnchor: { low: Marker.anchor(item.low.marker.shape), high: Marker.anchor(item.high.marker.shape) },
            labelMarkerShape: { low: item.low.marker.shape, high: item.high.marker.shape },
            labelMarkerStrokeWidth: {
                low: drawnStrokeWidth(item.low.marker.stroke, item.low.marker.strokeWidth),
                high: drawnStrokeWidth(item.high.marker.stroke, item.high.marker.strokeWidth),
            },
            labelRegion: label.enabled ? this.resolveLabelPlotRegion(label.collision) : undefined,
            animationEnabled,
            canIncrementallyUpdate,
            xKey: this.options.xKey,
            yLowKey: this.options.yLowKey,
            yHighKey: this.options.yHighKey,
            item: this.options.item,
            yDomain: this.getSeriesDomain(ChartAxisDirection.Y).domain,
            connectMissingData: this.options.connectMissingData,
            interpolation: this.options.interpolation,
            nodes: canIncrementallyUpdate ? existingNodes : [],
            labelData: [],
            spanPoints: [],
            nodeIndex: 0,
            xPosition(index: number): number {
                return this.xScale.convert(this.xValues[index]) + this.xOffset;
            },
        };
        return this.nodeDatumContext;
    }

    override xCoordinateRange(xValue: any): [number, number] {
        const x = this.axes[ChartAxisDirection.X]!.scale.convert(xValue);
        return [x, x];
    }

    override yCoordinateRange(yValues: any[]): [number, number] {
        const y = this.axes[ChartAxisDirection.Y]!.scale.convert(yValues[0]);
        return [y, y];
    }

    override getSeriesDomain(direction: ChartAxisDirection): DomainWithMetadata<any> {
        const { processedData, dataModel } = this;
        if (!(processedData && dataModel)) return { domain: [] };

        const {
            domain: {
                keys: [keys],
            },
        } = processedData;

        if (direction === ChartAxisDirection.X) {
            const keyDef = dataModel.resolveProcessedDataDefById(this, `xValue`);
            if (keyDef?.def.type === 'key' && keyDef.def.valueType === 'category') {
                const sortMetadata = dataModel.getKeySortMetadata(this, 'xValue', processedData);
                return { domain: keys, sortMetadata };
            }
            return { domain: fixNumericExtent(extent(keys)) };
        } else {
            const yExtent = this.domainForClippedRange(ChartAxisDirection.Y, ['yHighValue', 'yLowValue'], 'xValue');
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

    private createNodeDatumScratch(): RangeAreaNodeDatumScratch {
        return {
            datum: undefined,
            xValue: undefined,
            yHighValue: 0,
            yLowValue: 0,
            x: 0,
            yHighCoordinate: 0,
            yLowCoordinate: 0,
            inverted: false,
        };
    }

    private createSkeletonNodeDatum(
        ctx: RangeAreaSeriesNodeDatumContext,
        scratch: RangeAreaNodeDatumScratch
    ): RangeAreaMarkerDatum {
        return {
            index: Number.NaN,
            series: this,
            itemType: undefined as unknown as 'high' | 'low',
            datum: scratch.datum,
            datumIndex: Number.NaN,
            midPoint: undefined,
            yHighValue: scratch.yHighValue,
            yLowValue: scratch.yLowValue,
            xValue: scratch.xValue,
            xKey: ctx.xKey,
            yLowKey: ctx.yLowKey,
            yHighKey: ctx.yHighKey,
            point: undefined as unknown as Readonly<SizedPoint>,
            enabled: true,
        };
    }

    /**
     * Processes a single datum and updates the context's marker, label, and span arrays.
     * Uses the scratch object to avoid per-iteration allocations.
     *
     * @param yHighValueOverride - Optional override for yHighValue, used in aggregation mode
     *                             when the extreme values come from different data points
     * @param yLowValueOverride - Optional override for yLowValue, used in aggregation mode
     */
    private handleDatumPoint(
        ctx: RangeAreaSeriesNodeDatumContext,
        scratch: RangeAreaNodeDatumScratch,
        datumIndex: number,
        hDst: Writeable<RangeAreaMarkerDatum> | undefined,
        lDst: Writeable<RangeAreaMarkerDatum> | undefined,
        yHighValueOverride?: AgNumericValue,
        yLowValueOverride?: AgNumericValue
    ): void {
        scratch.xValue = ctx.xValues[datumIndex];
        if (scratch.xValue === undefined && !this.options.allowNullKeys) return;

        scratch.datum = ctx.rawData[datumIndex];
        scratch.yHighValue = yHighValueOverride ?? ctx.yHighValues[datumIndex];
        scratch.yLowValue = yLowValueOverride ?? ctx.yLowValues[datumIndex];

        const currentSpanPoints = ctx.spanPoints.at(-1);

        // isContinuous accepts any bigint; Number.isFinite rejects every bigint (it never coerces them).
        if (isContinuous(scratch.yHighValue) && isContinuous(scratch.yLowValue)) {
            scratch.inverted = scratch.yLowValue > scratch.yHighValue;
            scratch.x = ctx.xScale.convert(scratch.xValue) + ctx.xOffset;
            if (!Number.isFinite(scratch.x)) return;

            scratch.yHighCoordinate = ctx.yScale.convert(scratch.yHighValue);
            scratch.yLowCoordinate = ctx.yScale.convert(scratch.yLowValue);

            // Create/update marker and label data for high boundary
            this.upsertMarkerDatum(ctx, scratch, datumIndex, 'high', scratch.yHighValue, scratch.yHighCoordinate, hDst);
            // Create/update marker and label data for low boundary
            this.upsertMarkerDatum(ctx, scratch, datumIndex, 'low', scratch.yLowValue, scratch.yLowCoordinate, lDst);
            // Do not mutate render-data when called from computeFocusBounds
            if (hDst || lDst) return;

            // Update span points for path rendering
            const spanPoint: RangeAreaSpanPointDatum = {
                high: {
                    point: { x: scratch.x, y: scratch.yHighCoordinate },
                    xDatum: scratch.xValue,
                    yDatum: scratch.yHighValue,
                },
                low: {
                    point: { x: scratch.x, y: scratch.yLowCoordinate },
                    xDatum: scratch.xValue,
                    yDatum: scratch.yLowValue,
                },
            };

            if (Array.isArray(currentSpanPoints)) {
                currentSpanPoints.push(spanPoint);
            } else if (currentSpanPoints == null) {
                ctx.spanPoints.push([spanPoint]);
            } else {
                currentSpanPoints.skip += 1;
                ctx.spanPoints.push([spanPoint]);
            }
        } else if (!ctx.connectMissingData) {
            if (hDst || lDst) return;
            if (Array.isArray(currentSpanPoints) || currentSpanPoints == null) {
                ctx.spanPoints.push({ skip: 0 });
            } else {
                currentSpanPoints.skip += 1;
            }
        }
    }

    /**
     * Replaces a bucket's point that has a gap on both sides, and so would draw nothing, with the unbroken pieces
     * that hold the bucket's highest and lowest values.
     */
    private expandLonePoint(ctx: RangeAreaSeriesNodeDatumContext, bucketIndex: number, indexData: Uint32Array): void {
        const { spanPoints } = ctx;
        const lonePoint = spanPoints.at(-1);
        if (bucketIndex === -1 || !Array.isArray(lonePoint) || lonePoint.length !== 1) return;
        // Neighbouring rows are neighbours on the chart when they are sorted, or on a category axis, which keeps row order.
        if (ctx.xScale.type !== 'category' && this.sortOrder('xValue') == null) return;

        const aggIndex = bucketIndex * SPAN;
        const highIndex = indexData[aggIndex + HIGH];
        const lowIndex = indexData[aggIndex + LOW];
        const extreme0 = Math.min(highIndex, lowIndex);
        const extreme1 = Math.max(highIndex, lowIndex);
        const firstIndex = Math.min(indexData[aggIndex + X_MIN], indexData[aggIndex + X_MAX]);
        // The next bucket's first row is included, so that a piece reaching the end of this one joins up with it.
        const lastIndex = Math.max(indexData[aggIndex + X_MIN], indexData[aggIndex + X_MAX]) + 1;

        let pieceEnd = -1;
        let isFirst = true;
        for (let pass = 0; pass < 2; pass++) {
            const datumIndex = pass === 0 ? extreme0 : extreme1;
            if (datumIndex <= pieceEnd || !this.hasValues(ctx, datumIndex)) continue;

            let pieceStart = datumIndex;
            while (pieceStart > firstIndex && this.hasValues(ctx, pieceStart - 1)) pieceStart--;
            pieceEnd = datumIndex;
            while (pieceEnd < lastIndex && this.hasValues(ctx, pieceEnd + 1)) pieceEnd++;
            if (pieceStart === pieceEnd) continue;

            const piece = [this.createSpanPoint(ctx, pieceStart)];
            if (extreme0 > pieceStart && extreme0 < pieceEnd) piece.push(this.createSpanPoint(ctx, extreme0));
            if (extreme1 > extreme0 && extreme1 > pieceStart && extreme1 < pieceEnd) {
                piece.push(this.createSpanPoint(ctx, extreme1));
            }
            piece.push(this.createSpanPoint(ctx, pieceEnd));
            if (isFirst) {
                spanPoints.pop();
                isFirst = false;
            } else {
                spanPoints.push({ skip: 0 });
            }
            spanPoints.push(piece);
        }
    }

    private hasValues(ctx: RangeAreaSeriesNodeDatumContext, datumIndex: number): boolean {
        return (
            ctx.xValues[datumIndex] !== undefined &&
            isContinuous(ctx.yHighValues[datumIndex]) &&
            isContinuous(ctx.yLowValues[datumIndex])
        );
    }

    private createSpanPoint(ctx: RangeAreaSeriesNodeDatumContext, datumIndex: number): RangeAreaSpanPointDatum {
        const xDatum = ctx.xValues[datumIndex];
        const x = ctx.xScale.convert(xDatum) + ctx.xOffset;
        const high = ctx.yHighValues[datumIndex];
        const low = ctx.yLowValues[datumIndex];
        return {
            high: { point: { x, y: ctx.yScale.convert(high) }, xDatum, yDatum: high },
            low: { point: { x, y: ctx.yScale.convert(low) }, xDatum, yDatum: low },
        };
    }

    private pushGapMarker(ctx: RangeAreaSeriesNodeDatumContext): void {
        const currentSpanPoints = ctx.spanPoints.at(-1);
        if (Array.isArray(currentSpanPoints) || currentSpanPoints == null) {
            ctx.spanPoints.push({ skip: 0 });
        } else {
            currentSpanPoints.skip += 1;
        }
    }

    private hasInvalidDatumsInRange(
        yHighValues: AgNumericValue[],
        yLowValues: AgNumericValue[],
        startIndex: number,
        endIndex: number
    ): boolean {
        for (let i = startIndex; i <= endIndex; i++) {
            // isContinuous accepts any bigint; Number.isFinite rejects every bigint (it never coerces them).
            if (!isContinuous(yHighValues[i]) || !isContinuous(yLowValues[i])) {
                return true;
            }
        }
        return false;
    }

    /**
     * Creates or updates marker datum for a single boundary (high or low).
     * Supports incremental updates by reusing existing marker data objects when possible.
     */
    private upsertMarkerDatum(
        ctx: RangeAreaSeriesNodeDatumContext,
        scratch: RangeAreaNodeDatumScratch,
        datumIndex: number,
        itemType: 'high' | 'low',
        yValue: AgNumericValue,
        y: number,
        dst: Writeable<RangeAreaMarkerDatum> | undefined
    ): void {
        const { size } = ctx.item[itemType].marker;
        const existingNode: typeof dst =
            dst === undefined && ctx.canIncrementallyUpdate && ctx.nodeIndex < ctx.nodes.length
                ? ctx.nodes[ctx.nodeIndex]
                : dst;

        let markerDatum: RangeAreaMarkerDatum;
        if (existingNode) {
            // Update existing marker datum in place to avoid allocation
            existingNode.index = datumIndex;
            existingNode.itemType = itemType;
            existingNode.datum = scratch.datum;
            existingNode.datumIndex = datumIndex;
            existingNode.midPoint = { x: scratch.x, y };
            existingNode.yHighValue = scratch.yHighValue;
            existingNode.yLowValue = scratch.yLowValue;
            existingNode.xValue = scratch.xValue;
            existingNode.point = { x: scratch.x, y, size };
            markerDatum = existingNode;
        } else {
            markerDatum = {
                index: datumIndex,
                series: this,
                itemType,
                datum: scratch.datum,
                datumIndex,
                midPoint: { x: scratch.x, y },
                yHighValue: scratch.yHighValue,
                yLowValue: scratch.yLowValue,
                xValue: scratch.xValue,
                xKey: ctx.xKey,
                yLowKey: ctx.yLowKey,
                yHighKey: ctx.yHighKey,
                point: { x: scratch.x, y, size },
                enabled: true,
            };
            ctx.nodes.push(markerDatum);
        }
        // Do not mutate render-data when called from computeFocusBounds
        if (dst !== undefined) return;

        ctx.nodeIndex++;

        // Skip label creation if labels are disabled
        if (ctx.labelsEnabled) {
            ctx.labelData.push(
                this.createLabelData(ctx, {
                    datumIndex,
                    point: { x: scratch.x, y },
                    value: yValue,
                    itemType,
                    inverted: scratch.inverted,
                    datum: scratch.datum,
                    markerDatum,
                })
            );
        }
    }

    protected override populateNodeData(ctx: RangeAreaSeriesNodeDatumContext): void {
        const { processedData } = this;
        if (!processedData) return;

        // Reusable scratch object to avoid per-datum allocations
        const scratch: RangeAreaNodeDatumScratch = this.createNodeDatumScratch();

        // @todo(AG-13575) Remove this if block
        if (processedData.input.count < 1e3 || ctx.dataAggregationFilter == null) {
            // No aggregation - iterate only visible data points
            let [start, end] = visibleRangeIndices(1, ctx.xValues.length, ctx.xAxisRange, (index) => {
                const x = ctx.xPosition(index);
                return [x, x];
            });
            // @todo(AG-13575) Remove this if block
            if (processedData.input.count < 1e3) {
                start = 0;
                end = processedData.input.count;
            }
            // Expand range by 1 on each side to ensure line continuity at edges
            start = Math.max(start - 1, 0);
            end = Math.min(end + 1, ctx.xValues.length);

            for (let datumIndex = start; datumIndex < end; datumIndex += 1) {
                this.handleDatumPoint(ctx, scratch, datumIndex, undefined, undefined);
            }
        } else {
            // With aggregation - iterate only visible buckets
            const { maxRange, indexData, midpointIndices } = ctx.dataAggregationFilter;

            const [start, end] = visibleRangeIndices(1, maxRange, ctx.xAxisRange, (index) => {
                const midDatumIndex = midpointIndices[index];
                if (midDatumIndex === AGGREGATION_INDEX_UNSET) return;
                return [ctx.xPosition(midDatumIndex), ctx.xPosition(midDatumIndex)];
            });

            let prevEndDatumIndex = -1;
            let pointBucketIndex = -1;

            for (let bucketIndex = start; bucketIndex < end; bucketIndex += 1) {
                const midIndex = midpointIndices[bucketIndex];
                if (midIndex === AGGREGATION_INDEX_UNSET) continue; // Empty bucket

                const aggIndex = bucketIndex * SPAN;
                const xMaxDatumIndex = indexData[aggIndex + X_MAX];
                const yHighDatumIndex = indexData[aggIndex + HIGH];
                const yLowDatumIndex = indexData[aggIndex + LOW];

                if (yHighDatumIndex === AGGREGATION_INDEX_UNSET || yLowDatumIndex === AGGREGATION_INDEX_UNSET) {
                    // Bucket has valid x-values but all-null y-values
                    if (!ctx.connectMissingData) {
                        this.expandLonePoint(ctx, pointBucketIndex, indexData);
                        this.pushGapMarker(ctx);
                    }
                    prevEndDatumIndex = xMaxDatumIndex;
                    continue;
                }

                if (
                    !ctx.connectMissingData &&
                    this.hasInvalidDatumsInRange(ctx.yHighValues, ctx.yLowValues, prevEndDatumIndex + 1, xMaxDatumIndex)
                ) {
                    this.expandLonePoint(ctx, pointBucketIndex, indexData);
                    this.pushGapMarker(ctx);
                }

                this.handleDatumPoint(
                    ctx,
                    scratch,
                    yHighDatumIndex,
                    undefined,
                    undefined,
                    ctx.yHighValues[yHighDatumIndex],
                    ctx.yLowValues[yLowDatumIndex]
                );

                prevEndDatumIndex = xMaxDatumIndex;
                pointBucketIndex = bucketIndex;
            }
            if (!ctx.connectMissingData) {
                this.expandLonePoint(ctx, pointBucketIndex, indexData);
            }
        }
    }

    protected override finalizeNodeData(ctx: RangeAreaSeriesNodeDatumContext): void {
        // Cleanup incremental updates - trim nodes if fewer than before
        if (ctx.canIncrementallyUpdate && ctx.nodeIndex < ctx.nodes.length) {
            ctx.nodes.length = ctx.nodeIndex;
        }
    }

    protected override initializeResult(ctx: RangeAreaSeriesNodeDatumContext): RangeAreaContext {
        return {
            itemId: `${ctx.yLowKey}-${ctx.yHighKey}`,
            labelData: ctx.labelData,
            nodeData: ctx.nodes,
            fillData: { itemType: 'high', spans: [], phantomSpans: [] },
            highStrokeData: { itemType: 'high', spans: [] },
            lowStrokeData: { itemType: 'low', spans: [] },
            scales: this.calculateScaling(),
            visible: this.visible,
            styles: {
                low: getMarkerStyles(this, this.markerViews.low),
                high: getMarkerStyles(this, this.markerViews.high),
            },
            segments: undefined,
            intersectionSegments: undefined,
        };
    }

    protected override assembleResult(
        ctx: RangeAreaSeriesNodeDatumContext,
        result: RangeAreaContext
    ): RangeAreaContext {
        const xAxis = this.axes[ChartAxisDirection.X];
        const yAxis = this.axes[ChartAxisDirection.Y];
        if (!xAxis || !yAxis || !this.chart?.seriesRect) return result;

        // Build path spans from span points
        const highSpans = ctx.spanPoints.flatMap((p): _ModuleSupport.LinePathSpan[] => {
            if (!Array.isArray(p)) return [];
            const highPoints = p.map((d) => d.high);
            return interpolatePoints(highPoints, ctx.interpolation);
        });
        const lowSpans = ctx.spanPoints.flatMap((p): _ModuleSupport.LinePathSpan[] => {
            if (!Array.isArray(p)) return [];
            const lowPoints = p.map((d) => d.low);
            return interpolatePoints(lowPoints, ctx.interpolation);
        });

        const segments = calculateSegments(
            this.options.segmentation,
            xAxis,
            yAxis,
            this.chart.seriesRect,
            this.ctx.scene,
            false
        );

        let intersectionSegments: Segment[] | undefined = undefined;
        if (this.options.invertedStyle.enabled) {
            const startsInverted = ctx.yHighValues[0] < ctx.yLowValues[0];
            const intersectionXValues = findRangeAreaIntersections(
                highSpans,
                lowSpans,
                ctx.xScale.range[0],
                ctx.xScale.range[1],
                startsInverted
            );
            intersectionSegments = calculateIntersectionSegments(
                intersectionXValues,
                this.chart.seriesRect,
                this.ctx.scene,
                startsInverted,
                this.options.invertedStyle
            );
        }

        // Update the result with computed spans and segments
        result.fillData = { itemType: 'high', spans: highSpans, phantomSpans: lowSpans };
        result.highStrokeData = { itemType: 'high', spans: highSpans };
        result.lowStrokeData = { itemType: 'low', spans: lowSpans };
        result.segments = segments;
        result.intersectionSegments = intersectionSegments;

        return result;
    }

    private createLabelData(
        ctx: RangeAreaSeriesNodeDatumContext,
        {
            datumIndex,
            point,
            value,
            itemType,
            inverted,
            datum,
            markerDatum,
        }: {
            datumIndex: number;
            point: Point;
            value: any;
            itemType: AgRangeAreaSeriesItemType;
            inverted: boolean;
            datum: any;
            markerDatum: RangeAreaMarkerDatum;
        }
    ): RangeAreaLabelDatum {
        const { xKey, yLowKey, yHighKey, xName, yName, yLowName, yHighName, legendItemName, label } = this.options;
        // An inverted datum draws the low value above the high value, flipping which side each label faces.
        let valueSide = itemType;
        if (inverted) {
            valueSide = itemType === 'low' ? 'high' : 'low';
        }
        const markerSize = ctx.labelMarkerSize[itemType];

        const labelText = this.getLabelText<AgRangeAreaSeriesLabelFormatterParams>(
            value,
            datum,
            itemType === 'high' ? yHighKey : yLowKey,
            'y',
            ctx.yDomain,
            label,
            {
                value,
                datum,
                itemType,
                xKey,
                yLowKey,
                yHighKey,
                xName,
                yLowName,
                yHighName,
                yName,
                legendItemName,
            }
        );
        const measuredLabel = measurePlacedLabel(labelText, label, ctx);

        return {
            // Provisional anchor; {@link placedLabelDatum} replaces it with the engine's resolved box.
            x: point.x,
            y: point.y,
            point: { x: point.x, y: point.y, size: markerSize },
            label: measuredLabel,
            fit: placedLabelFit(labelText, label, ctx),
            text: measuredLabel.text,
            anchor: ctx.labelAnchor[itemType],
            markerShape: ctx.labelMarkerShape[itemType],
            markerStrokeWidth: ctx.labelMarkerStrokeWidth[itemType],
            markerDatum,
            region: ctx.labelRegion,
            placements: ctx.labelPlacements[valueSide],
            placement: undefined,
            // Markerless vertices still nudge their label clear of the stroke with a small fixed gap.
            gap: markerSize > 0 ? markerSize / 2 : DEFAULT_MARKERLESS_LABEL_GAP,
            valueSide,
            series: this,
            itemType,
            datum,
            datumIndex,
            // `textAlign` also justifies a wrapped label's lines against each other, so it stays centred.
            textAlign: 'center',
            textBaseline: 'top',
            rotation: 0,
        };
    }

    protected override isPathOrSelectionDirty(): boolean {
        return this.markerDirty;
    }

    protected override strokewidthChange() {
        const itemStrokeWidthChange = (lowOrHigh: AgRangeAreaSeriesItemType): boolean => {
            const { item, highlight } = this.options;
            const unhighlightedStrokeWidth = item[lowOrHigh].strokeWidth;
            const highlightedSeriesStrokeWidth =
                highlight?.highlightedSeries?.item?.[lowOrHigh]?.strokeWidth ?? unhighlightedStrokeWidth;
            const highlightedItemStrokeWidth =
                highlight?.highlightedItem?.item?.[lowOrHigh]?.strokeWidth ?? unhighlightedStrokeWidth;
            return (
                unhighlightedStrokeWidth > highlightedItemStrokeWidth ||
                highlightedSeriesStrokeWidth > highlightedItemStrokeWidth
            );
        };

        return itemStrokeWidthChange('low') || itemStrokeWidthChange('high');
    }

    protected override updatePathNodes(opts: { paths: SegmentedPath[]; visible: boolean; animationEnabled: boolean }) {
        const { visible } = opts;
        const [fillPath, lowStrokePath, highStrokePath] = opts.paths;

        const segments = this.contextNodeData?.segments;

        const highlightDatum = this.ctx.highlightManager?.getActiveHighlight();
        const highlightState = this.getHighlightState(highlightDatum, false);
        const highlightStyle = this.getHighlightStyle();
        const selectionStyle = this.getSelectionStyle();
        const seriesStyle = this.getStyle(highlightState);

        const { item, stroke, strokeWidth, strokeOpacity, fill, fillOpacity, opacity } = mergeDefaults(
            selectionStyle,
            highlightStyle,
            seriesStyle
        );

        lowStrokePath.setProperties({
            datum: segments,
            segments,
            fill: undefined,
            lineCap: 'round',
            lineJoin: 'round',
            pointerEvents: PointerEvents.None,
            stroke: stroke ?? item.low.stroke,
            strokeWidth: strokeWidth ?? item.low.strokeWidth,
            strokeOpacity: strokeOpacity ?? item.low.strokeOpacity,
            lineDash: item.low.lineDash,
            lineDashOffset: item.low.lineDashOffset,
            opacity,
            visible,
        });
        highStrokePath.setProperties({
            segments,
            fill: undefined,
            lineCap: 'round',
            lineJoin: 'round',
            pointerEvents: PointerEvents.None,
            stroke: stroke ?? item.high.stroke,
            strokeWidth: strokeWidth ?? item.high.strokeWidth,
            strokeOpacity: strokeOpacity ?? item.high.strokeOpacity,
            lineDash: item.high.lineDash,
            lineDashOffset: item.high.lineDashOffset,
            opacity,
            visible,
        });

        const fillBBox = this.getShapeFillBBox();
        fillPath.setFillProperties(fill, fillBBox);
        fillPath.setStyleProperties({ stroke: undefined, fill, fillOpacity, opacity }, fillBBox);

        const fillSegments = this.contextNodeData?.intersectionSegments ?? segments;
        fillPath.setProperties({
            segments: fillSegments,
            pointerEvents: PointerEvents.None,
            lineJoin: 'round',
            fillShadow: this.options.shadow,
            opacity,
            visible,
        });

        fillPath.datum = fillSegments;

        updateClipPath(this, fillPath);
        updateClipPath(this, lowStrokePath);
        updateClipPath(this, highStrokePath);
    }

    protected override updatePaths(opts: { contextData: RangeAreaContext; paths: Path[] }) {
        this.updateAreaPaths(opts.paths, opts.contextData);
    }

    private updateAreaPaths(paths: Path[], contextData: RangeAreaContext) {
        for (const path of paths) {
            path.visible = contextData.visible;
        }

        if (contextData.visible) {
            this.updateFillPath(paths, contextData);
            this.updateStrokePath(paths, contextData);
        } else {
            for (const path of paths) {
                path.path.clear();
                path.markDirty('RangeArea');
            }
        }
    }

    private updateFillPath(paths: Path[], contextData: RangeAreaContext) {
        const [fill] = paths;
        fill.path.clear();
        plotAreaPathFill(fill, contextData.fillData);
        fill.markDirty('RangeArea');
    }

    private updateStrokePath(paths: Path[], contextData: RangeAreaContext) {
        const [, lowStroke, highStroke] = paths;
        lowStroke.path.clear();
        highStroke.path.clear();
        plotLinePathStroke(lowStroke, contextData.lowStrokeData.spans);
        plotLinePathStroke(highStroke, contextData.highStrokeData.spans);
        lowStroke.markDirty('RangeArea');
        highStroke.markDirty('RangeArea');
    }

    protected override resetDatumAnimation(
        data: _ModuleSupport.CartesianAnimationData<
            RangeAreaMarkerDatum,
            _ModuleSupport.Marker<RangeAreaMarkerDatum>,
            RangeAreaLabelDatum,
            RangeAreaContext
        >
    ): void {
        // Use direct reset for datum selection to bypass resetMotion callback overhead
        resetMarkerSelectionsDirect([data.datumSelection]);
    }

    protected override updateMarkerDrawMode() {
        const { processedData, axes, options } = this;

        type LowHighRules = { [K in 'low' | 'high']: { marker: { enabled: boolean } } };
        const rules: LowHighRules = options.styler ? this.getStylerMarkerOptions().item : options.item;
        const { low, high } = rules;

        const markerDrawMode = cartesianMarkerDrawMode(
            options,
            undefined,
            processedData!,
            axes,
            { enabled: low.marker.enabled || high.marker.enabled },
            undefined,
            this.chart?.isMiniChart
        );
        this.markerDrawMode = markerDrawMode;
        this.markersEnabled = { low: low.marker.enabled, high: high.marker.enabled };
        this.hideWithSize0 = markerDrawMode.hideWithSize0;
        // A disabled side's datums are filtered out of `resolvedNodeData`, so both must be drawn.
        this.markerNodesPickable =
            markerDrawMode.needsNodeData && !markerDrawMode.hideWithSize0 && low.marker.enabled && high.marker.enabled;
    }

    protected override updateDatumSelection(opts: {
        nodeData: RangeAreaMarkerDatum[];
        datumSelection: Selection<RangeAreaMarkerDatum, _ModuleSupport.Marker<RangeAreaMarkerDatum>>;
    }) {
        const { nodeData, datumSelection } = opts;
        const { markerDrawMode, markersEnabled } = this;

        if (this.markerDirty) {
            datumSelection.clear();
            datumSelection.cleanup();
        }

        let resolvedNodeData: typeof nodeData;
        if (markerDrawMode.needsNodeData) {
            if (markerDrawMode.hideWithSize0 || (markersEnabled.low && markersEnabled.high)) {
                // All marker enables
                resolvedNodeData = nodeData;
            } else {
                // Markers only on 1 line (filter out the nodeDatums that we need).
                resolvedNodeData = [];
                for (const datum of nodeData) {
                    if (markersEnabled[datum.itemType]) {
                        resolvedNodeData.push(datum);
                    }
                }
            }
        } else {
            // No marker whatsoever.
            resolvedNodeData = [];
        }

        if (!processedDataIsAnimatable(this.processedData!)) {
            // Optimised update path, no need to match nodes by id
            return datumSelection.update(resolvedNodeData);
        }
        // Use xValue + itemType as unique ID since there are two markers per data point
        return datumSelection.update(resolvedNodeData, undefined, (datum) =>
            createDatumId(datum.xValue, datum.itemType)
        );
    }

    private static readonly keyByItemType = (datum: RangeAreaMarkerDatum): string => datum.itemType;

    private static readonly computeNoStylerMarkerStyle: RangeAreaNoStylerCompute = (
        series,
        ctx,
        highlightState,
        selectionState,
        datum
    ) => {
        const candidateState = series.getDataCandidacyState(datum.datumIndex);
        if (ctx.hideWithSize0 && series.isUnselectedItem(selectionState, candidateState)) {
            return HIDDEN_MARKER_STYLE;
        }
        return series.markerViews[datum.itemType].get(highlightState, selectionState, candidateState);
    };

    private static readonly computeStylerStyle: RangeAreaStylerCompute = (series, _ctx, highlightState) => {
        return series.getStyle(highlightState);
    };

    private static readonly applyStylerDatum: RangeAreaStylerApply = (
        series,
        ctx,
        datum,
        highlightState,
        selectionState
    ) => {
        const { itemType } = datum;
        const candidateState = series.getDataCandidacyState(datum.datumIndex);
        if (ctx.hideWithSize0 && series.isUnselectedItem(selectionState, candidateState)) {
            return HIDDEN_MARKER_STYLE;
        }
        const markerView = series.markerViews[itemType];
        const states = series.itemStates(highlightState, selectionState, candidateState);
        const layered = markerView.itemLayered(states);
        const marker = series.itemMarkers[itemType];
        const result = series.cachedCallWithContext(marker.itemStyler!, {
            seriesId: series.id,
            ...layered,
            fill: series.filterItemStylerFillParams(layered.fill),
            ...series.makeItemStylerParams(itemType),
            shadow: series.getStylerShadow(marker.shadow, highlightState),
            glow: series.getStylerGlow(marker.glow, highlightState),
            highlightState: toHighlightString(highlightState),
            selectionState: selectionState === undefined ? undefined : toSelectionString(selectionState),
            candidateState: candidateState === undefined ? undefined : toSelectionString(candidateState),
            datum: datum.datum,
        });
        const item = markerView.itemResult(result);
        return markerView.layerItem(item, layered, states);
    };

    // No itemStyler: style is a pure function of (highlightState, selectionState, itemType).
    private static readonly noStylerPass = {
        keyExtra: RangeAreaSeries.keyByItemType,
        compute: RangeAreaSeries.computeNoStylerMarkerStyle,
        apply: _ModuleSupport.Series.cachedStyle,
    };

    // No itemType in the cache key: getStyle() is item-type-agnostic; sub-styles are extracted per datum.
    private static readonly stylerPass = {
        hoveredItemShadow: true,
        compute: RangeAreaSeries.computeStylerStyle,
        apply: RangeAreaSeries.applyStylerDatum,
    };

    declare protected readonly restingStyles: RestingItemStyles<RangeAreaMarkerDatum, AgSeriesMarkerStyle>;

    /** The high and low markers of a datum are styled apart. */
    protected override restingStyleKey({ datumIndex, itemType }: RangeAreaMarkerDatum): number {
        return datumIndex * 2 + (itemType === 'low' ? 1 : 0);
    }

    protected override updateDatumStyles({
        datumSelection,
        isHighlight,
    }: {
        datumSelection: Selection<RangeAreaMarkerDatum, _ModuleSupport.Marker<RangeAreaMarkerDatum>>;
        isHighlight: boolean;
    }) {
        const ctx: RangeAreaPassCtx = { hideWithSize0: this.hideWithSize0, isHighlight };
        const atRest = this.drawsAtRest(isHighlight) ? this.restingStyles : undefined;
        if (this.options.marker.itemStyler == null) {
            this.runMarkerStylePass(datumSelection, isHighlight, ctx, RangeAreaSeries.noStylerPass, atRest);
        } else {
            this.runMarkerStylePass(datumSelection, isHighlight, ctx, RangeAreaSeries.stylerPass, atRest);
        }
    }

    protected override itemStyleResolver() {
        const ctx: RangeAreaPassCtx = { hideWithSize0: this.hideWithSize0, isHighlight: false };
        return this.options.marker.itemStyler == null
            ? this.markerPassResolver(ctx, RangeAreaSeries.noStylerPass)
            : this.markerPassResolver(ctx, RangeAreaSeries.stylerPass);
    }

    protected override getSeriesGlows() {
        const { low, high } = this.itemMarkers;
        return [low.glow, high.glow];
    }

    protected override updateDatumNodes(opts: {
        datumSelection: Selection<RangeAreaMarkerDatum, _ModuleSupport.Marker<RangeAreaMarkerDatum>>;
        isHighlight: boolean;
        drawingMode: AgDrawingMode;
    }) {
        const { contextNodeData, hideWithSize0 } = this;
        if (!contextNodeData) {
            return;
        }

        const { datumSelection, isHighlight } = opts;
        const fillBBox = this.getShapeFillBBox();

        const highlightedDatum = this.ctx.highlightManager.getActiveHighlight();

        const drawingMode = this.getDrawingMode(isHighlight, opts.drawingMode);

        // AG-8173 — hoisted out of the per-datum loop; see `maxMarkerStrokePickInflation`.
        const pickInflation = Math.max(
            maxMarkerStrokePickInflation(contextNodeData.styles.low),
            maxMarkerStrokePickInflation(contextNodeData.styles.high)
        );
        const shadows = { low: this.itemMarkers.low.shadow, high: this.itemMarkers.high.shadow };
        const glows = { low: this.itemMarkers.low.glow, high: this.itemMarkers.high.glow };
        const inPlaceHide = this.getInPlaceHide(isHighlight);

        datumSelection.each((node, datum) => {
            const { itemType } = datum;
            const highlightState = this.getHighlightState(highlightedDatum, isHighlight, datum.datumIndex);
            const style = datum.style ?? contextNodeData.styles[itemType][highlightState];
            // Style colours are resolved at runtime before reaching the scene node.
            const hidden = this.applyMarkerStyle(style as NormalisedSeriesMarkerStyle, node, datum.point, fillBBox, {
                hideWithSize0,
                pickInflation,
                shadow: shadows[itemType],
                glow: glows[itemType],
                isHighlight,
                datumIndex: datum.datumIndex,
                highlightState,
                inPlaceHide,
            });
            node.drawingMode = hidden ? 'overlay' : drawingMode;
        });

        if (!isHighlight) {
            this.markerDirty = false;
        }
    }

    protected override updateLabelSelection(opts: {
        labelData: RangeAreaLabelDatum[];
        labelSelection: Selection<RangeAreaLabelDatum, Text<RangeAreaLabelDatum>>;
    }) {
        const { labelData, labelSelection } = opts;

        return labelSelection.update(labelData, (text) => {
            text.pointerEvents = PointerEvents.None;
        });
    }

    /**
     * The styler params for every label of this series. The placement pass and the render pass must
     * produce identical params for the styler result to be shared between them.
     */
    private makeLabelStylerParams(): RequireOptional<AgRangeAreaSeriesLabelFormatterParams> {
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

    override getLabelCandidateStyler(): CandidateStyleResolver | undefined {
        return createCandidateStyleResolver(
            this,
            this.options.label,
            this.makeLabelStylerParams(),
            bandCandidatePlacement
        );
    }

    protected updateLabelNodes(opts: {
        labelSelection: Selection<RangeAreaLabelDatum, Text<RangeAreaLabelDatum>>;
        isHighlight?: boolean;
    }) {
        const params = this.makeLabelStylerParams();
        const activeHighlight = this.ctx.highlightManager?.getActiveHighlight();
        const { isHighlight = false, labelSelection } = opts;
        const { label } = this.options;
        labelSelection.each((textNode, datum) => {
            textNode.fillOpacity = this.getHighlightStyle(isHighlight, datum.datumIndex).opacity ?? 1;
            const placement = coarsePlacement(datum.placement, datum.valueSide);
            updateLabelNode(
                this,
                textNode,
                params,
                label,
                datum,
                { isHighlight, activeHighlight },
                undefined,
                pickPlacementStyle(label, placement),
                { placement }
            );
        });
    }

    override getLabelData(): RangeAreaLabelDatum[] {
        if (!this.isLabelEnabled()) return [];
        return this.contextNodeData?.labelData ?? [];
    }

    protected override hasLabelMarkers(): boolean {
        const { high, low } = this.options.item;
        return high.marker.enabled || low.marker.enabled;
    }

    getLabelMarkers(): LabelMarkers<RangeAreaMarkerDatum> | undefined {
        const datums = this.contextNodeData?.nodeData;
        if (this.isLabelEnabled() || datums == null) return;
        const { high, low } = this.options.item;
        const highStyle = labelMarkerStyle(high.marker);
        const lowStyle = labelMarkerStyle(low.marker);
        const { restingStyles } = this;
        return labelMarkers(
            datums,
            (datum) => (datum.itemType === 'high' ? highStyle : lowStyle),
            restingStyles.enabled ? (datum) => restingStyles.of(datum) : undefined,
            this.options.marker.itemStyler != null
        );
    }

    protected override stampLabelMarkers(): void {
        const { restingStyles } = this;
        if (!this.isLabelEnabled() || !restingStyles.enabled) return;
        const { item } = this.options;
        const itemStyled = this.options.marker.itemStyler != null;
        for (const datum of this.contextNodeData?.labelData ?? []) {
            const { marker } = item[datum.itemType];
            if (!marker.enabled) continue;
            const style = restingStyles.of(datum.markerDatum);
            // Labels keep the configured marker while it is hidden until selected.
            stampRestingMarker(datum, style === HIDDEN_MARKER_STYLE ? undefined : style, marker.shape, itemStyled);
        }
    }

    override getLabelDefaults(): SeriesLabelDefaults {
        const { label } = this.options;
        // Placements are supplied per datum, so a series-level list would never be consulted.
        const defaults = resolveSeriesLabelDefaults(label.collision, undefined, label.spacing);
        // A styler resolves the box per candidate, so it may draw unboxed lines the engine needs a layout for.
        return label.itemStyler == null && placementLabelHasBox(label)
            ? defaults
            : { ...defaults, lineLayout: { font: label, align: 'center' } };
    }

    override updatePlacedLabelData(labelData: PlacedLabel<RangeAreaLabelDatum>[]) {
        this.placedLabelData = labelData;
        this.labelSelection = this.updateLabelSelection({
            labelData: labelData.map(this.placedLabelMapper()),
            labelSelection: this.labelSelection,
        });
        this.updateLabelNodes({ labelSelection: this.labelSelection });
        this.updateHighlightLabelSelection();
    }

    /**
     * Maps the engine's label box onto the render anchor: horizontal centre for the centred text, top
     * edge inset for the `top` baseline so the drawn box sits centred within the reserved box. Both
     * placement offsets are invariant across the labels, so they are resolved once per pass.
     */
    private placedLabelMapper(): (placed: PlacedLabel<RangeAreaLabelDatum>) => RangeAreaLabelDatum {
        const { label } = this.options;
        const insideOffset = placedLabelTextOffset(label, pickPlacementStyle(label, 'inside'));
        const outsideOffset = placedLabelTextOffset(label, pickPlacementStyle(label, 'outside'));
        // A styled label's reservation was sized from the style resolved at its winning candidate, so the
        // drawn box fills it exactly; the same resolver (a cache hit) yields that box's extent here.
        const resolveStyle = this.getLabelCandidateStyler();
        return function placedLabelDatum(placed) {
            const { datum } = placed;
            const placement = placed.placement ?? datum.placement;
            const isInside = coarsePlacement(placement, datum.valueSide) === 'inside';
            const styled = resolveStyle?.(datum, placement, undefined);
            const offsetY = styled?.boxPadding.top ?? (isInside ? insideOffset : outsideOffset).y;
            return {
                ...datum,
                x: placed.x + placed.width / 2,
                y: placed.y + offsetY,
                placement,
                text: placed.text,
                fittedFontSize: placed.fontSize,
            };
        };
    }

    protected override getHighlightLabelData(
        _labelData: RangeAreaLabelDatum[],
        highlightedItem: RangeAreaMarkerDatum
    ): RangeAreaLabelDatum[] | undefined {
        // Source from the placed positions so hover cannot resurface a label the collision pass dropped.
        // Both band labels share one datumIndex, so this still returns the low/high pair.
        const items = this.placedLabelData
            .filter((placed) => placed.datum.datumIndex === highlightedItem.datumIndex)
            .map(this.placedLabelMapper());
        return items.length === 0 ? undefined : items;
    }

    protected override getHighlightData(
        nodeData: RangeAreaMarkerDatum[],
        highlightedItem: RangeAreaMarkerDatum
    ): RangeAreaMarkerDatum[] | undefined {
        const highlightItems = nodeData
            .filter((nodeDatum) => nodeDatum.datum === highlightedItem.datum)
            .map((nodeDatum) => ({ ...nodeDatum }));
        return highlightItems.length > 0 ? highlightItems : undefined;
    }

    private getStyle(highlightState: _ModuleSupport.HighlightState | undefined): StylerResult {
        return this.getStylerCouple(highlightState)[0];
    }

    private getStylerMarkerOptions(): StylerMarkerOptionsResult {
        return this.getStylerCouple(undefined)[1];
    }

    private getStylerCouple(
        highlightState: _ModuleSupport.HighlightState | undefined
    ): [StylerResult, StylerMarkerOptionsResult] {
        const { fill, fillOpacity, item } = this.options;
        // Each marker view resolves the series styler result once per state; either holds the whole result.
        const stylerResult: NormalisedRangeAreaSeriesStyle & ResolvedStyleMixin =
            this.stylerSources('low', highlightState)?.result ?? {};

        const markerOpts: StylerMarkerOptionsResult = {
            item: { low: { marker: { enabled: false } }, high: { marker: { enabled: false } } },
        };

        const makeItemResult = (lowOrHigh: 'low' | 'high'): StylerResult['item'][typeof lowOrHigh] => {
            const stylerItem = stylerResult.item?.[lowOrHigh];
            const { lineDash, lineDashOffset, marker, stroke, strokeOpacity, strokeWidth } = item[lowOrHigh];
            markerOpts.item[lowOrHigh].marker.enabled = stylerItem?.marker?.enabled ?? marker.enabled;
            return {
                marker: {
                    fill: stylerItem?.marker?.fill ?? marker.fill ?? fill,
                    fillOpacity: stylerItem?.marker?.fillOpacity ?? marker.fillOpacity,
                    shape: stylerItem?.marker?.shape ?? marker.shape,
                    size: stylerItem?.marker?.size ?? marker.size,
                    lineDash: stylerItem?.marker?.lineDash ?? marker.lineDash,
                    lineDashOffset: stylerItem?.marker?.lineDashOffset ?? marker.lineDashOffset,
                    stroke: stylerItem?.marker?.stroke ?? marker.stroke ?? stroke,
                    strokeOpacity: stylerItem?.marker?.strokeOpacity ?? marker.strokeOpacity,
                    strokeWidth: stylerItem?.marker?.strokeWidth ?? marker.strokeWidth,
                },
                lineDash: stylerItem?.lineDash ?? lineDash,
                lineDashOffset: stylerItem?.lineDashOffset ?? lineDashOffset,
                stroke: stylerItem?.stroke ?? stroke,
                strokeOpacity: stylerItem?.strokeOpacity ?? strokeOpacity,
                strokeWidth: stylerItem?.strokeWidth ?? strokeWidth,
            };
        };
        const style: StylerResult = {
            fill: stylerResult.fill ?? fill,
            fillOpacity: stylerResult.fillOpacity ?? fillOpacity,
            opacity: 1,
            topLevel: {
                lineDash: this.options.lineDash,
                lineDashOffset: this.options.lineDashOffset,
                marker: this.options.marker,
                stroke: this.options.stroke,
                strokeOpacity: this.options.strokeOpacity,
                strokeWidth: this.options.strokeWidth,
            },
            item: {
                low: makeItemResult('low'),
                high: makeItemResult('high'),
            },
        };
        return [style, markerOpts];
    }

    private stylerSources(
        itemType: AgRangeAreaSeriesItemType,
        highlightState: _ModuleSupport.HighlightState | undefined
    ) {
        return this.markerViews[itemType].styler(
            highlightState ?? HighlightState.None,
            this.getDataSelectionState(undefined),
            this.getDataCandidacyState(undefined)
        );
    }

    /** The style of the `itemType` markers in a state, before state styles. */
    private itemMarkerStyle(
        itemType: AgRangeAreaSeriesItemType,
        highlightState: _ModuleSupport.HighlightState | undefined,
        dependents: PlainObject | undefined
    ): Required<NormalisedSeriesMarkerStyle> {
        const sources = this.stylerSources(itemType, highlightState);
        return this.ownMarkerStyle(sources, dependents, this.options.item[itemType].marker);
    }

    private readonly markerViews = {
        low: this.createMarkerView('low'),
        high: this.createMarkerView('high'),
    };

    private createMarkerView(itemType: AgRangeAreaSeriesItemType) {
        const series = this;
        return this.createSeriesMarkerView({
            path: ['item', itemType, 'marker'],
            stylerPath: ['item', itemType, 'marker'],
            baseStyle: (highlightState, _selectionState, _candidateState, _applyStyler, dependents) =>
                series.itemMarkerStyle(itemType, highlightState, dependents),
            stylerParams: (highlightState, selectionState, candidateState) =>
                series.makeStylerParams(highlightState, selectionState, candidateState),
        });
    }

    private makeStylerParams(
        highlightStateEnum: _ModuleSupport.HighlightState | undefined,
        selectionStateEnum: _ModuleSupport.SelectionState | undefined,
        candidateStateEnum: _ModuleSupport.SelectionState | undefined
    ): AgRangeAreaSeriesStylerParams<unknown, unknown> {
        const { id: seriesId } = this;
        const { fill, fillOpacity, item, xKey, yHighKey, yLowKey } = this.options;
        const highlightState = toHighlightString(highlightStateEnum ?? HighlightState.None);
        const selectionState = toSelectionString(selectionStateEnum);
        const candidateState = toSelectionString(candidateStateEnum);

        type T = AgRangeAreaSeriesStylerParams<unknown, unknown>;
        type OptionalKey = 'selectionState' | 'candidateState';
        type ParamsRules = DeepRequired<Omit<T, OptionalKey>, 'fill'> & Pick<RequireOptional<T>, OptionalKey>;
        type ResultRules = CallbackParamRules<ParamsRules>;

        const makeItemParam = (lowOrHigh: 'low' | 'high'): ResultRules['item'][typeof lowOrHigh] => {
            const { lineDash, lineDashOffset, marker, stroke, strokeOpacity, strokeWidth } = item[lowOrHigh];
            return {
                marker: {
                    fill: marker.fill ?? fill,
                    fillOpacity: marker.fillOpacity,
                    size: marker.size,
                    shape: marker.shape,
                    stroke: marker.stroke ?? stroke,
                    strokeOpacity: marker.strokeOpacity,
                    strokeWidth: marker.strokeWidth,
                    lineDash: marker.lineDash,
                    lineDashOffset: marker.lineDashOffset,
                },
                lineDash,
                lineDashOffset,
                stroke,
                strokeOpacity,
                strokeWidth,
            };
        };
        return {
            item: {
                low: makeItemParam('low'),
                high: makeItemParam('high'),
            },
            fill,
            fillOpacity,
            highlightState,
            selectionState,
            candidateState,
            seriesId,
            xKey,
            yLowKey,
            yHighKey,
        } satisfies ResultRules;
    }

    private makeItemStylerParams(itemType: AgRangeAreaSeriesItemType): RangeAreaSeriesParams {
        const { xKey, yLowKey, yHighKey } = this.options;
        return { xKey, yLowKey, yHighKey, itemType };
    }

    override getTooltipContent(
        datumIndex: number,
        removeThisDatum: RangeAreaMarkerDatum | undefined
    ): _ModuleSupport.TooltipContent | undefined {
        const itemType: AgRangeAreaSeriesItemType = removeThisDatum?.itemType ?? 'high';

        const { id: seriesId, dataModel, processedData, axes, options } = this;
        const { xName, yName, yLowKey, yLowName, xKey, yHighKey, yHighName, tooltip, legendItemName } = options;
        const xAxis = axes[ChartAxisDirection.X];
        const yAxis = axes[ChartAxisDirection.Y];

        if (!dataModel || !processedData || !xAxis || !yAxis) return;

        const datum = processedData.dataSources.get(this.id)?.data[datumIndex];
        const xValue = dataModel.resolveKeysById(this, `xValue`, processedData)[datumIndex];
        const yHighValue = dataModel.resolveColumnById(this, `yHighValue`, processedData, 'mixed-numeric')[datumIndex];
        const yLowValue = dataModel.resolveColumnById(this, `yLowValue`, processedData, 'mixed-numeric')[datumIndex];

        // sonarjs/different-types-comparison: array access can return undefined if index is out of bounds
        const allowNullKeys = this.options.allowNullKeys ?? false;
        if (xValue === undefined && !allowNullKeys) return; // eslint-disable-line sonarjs/different-types-comparison

        const format = this.markerItemStyle(
            this.markerViews[itemType],
            this.itemMarkers[itemType],
            datumIndex,
            datum,
            false,
            this.makeItemStylerParams(itemType)
        );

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
                itemType,
                xName,
                yName,
                yLowKey,
                yLowName,
                xKey,
                yHighKey,
                yHighName,
                legendItemName,
                ...withoutCasts(format),
            }
        );
    }

    private legendItemSymbol(): _ModuleSupport.LegendSymbolOptions {
        const { fill, topLevel } = this.getStyle(undefined);
        const { stroke, strokeWidth, strokeOpacity, lineDash, marker } = topLevel;

        const markerStyle = {
            shape: marker.shape,
            fill: marker.fill ?? fill,
            stroke: marker.stroke ?? stroke,
            fillOpacity: marker.fillOpacity,
            strokeOpacity: marker.strokeOpacity,
            strokeWidth: marker.strokeWidth,
            lineDash: marker.lineDash,
            lineDashOffset: marker.lineDashOffset,
        };

        return {
            marker: markerStyle,
            line: {
                enabled: true,
                stroke,
                strokeOpacity,
                strokeWidth,
                lineDash,
            },
        };
    }

    getLegendData(legendType: _ModuleSupport.ChartLegendType): _ModuleSupport.CategoryLegendDatum[] {
        if (legendType !== 'category') {
            return [];
        }

        const { id: seriesId, visible } = this;

        const { yLowKey, yHighKey, yName, yLowName, yHighName, legendItemName, showInLegend } = this.options;
        const legendItemText =
            legendItemName ?? yName ?? `${yLowName ?? this.keyName(yLowKey)} - ${yHighName ?? this.keyName(yHighKey)}`;
        const itemId: RangeAreaItemId = `${yLowKey}-${yHighKey}`;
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

    protected isLabelEnabled() {
        return this.options.label.enabled;
    }

    protected nodeFactory() {
        return new Marker<RangeAreaMarkerDatum>();
    }

    override animateEmptyUpdateReady(
        animationData: _ModuleSupport.CartesianAnimationData<
            RangeAreaMarkerDatum,
            _ModuleSupport.Marker<RangeAreaMarkerDatum>,
            RangeAreaLabelDatum,
            RangeAreaContext
        >
    ) {
        const { datumSelection, labelSelection, contextData, paths } = animationData;
        const { animationManager } = this.ctx;

        this.updateAreaPaths(paths, contextData);
        pathSwipeInAnimation(this, animationManager, ...paths);
        resetMotion([datumSelection], resetMarkerPositionFn);
        markerSwipeScaleInAnimation(
            this,
            animationManager,
            { ...this.getAnimationDrawingModes(), phase: 'initial' },
            datumSelection
        );
        seriesLabelFadeInAnimation(this, 'labels', animationManager, labelSelection, this.highlightLabelSelection);
    }

    protected override animateReadyResize(
        animationData: _ModuleSupport.CartesianAnimationData<
            RangeAreaMarkerDatum,
            _ModuleSupport.Marker<RangeAreaMarkerDatum>,
            RangeAreaLabelDatum,
            RangeAreaContext
        >
    ): void {
        const { contextData, paths } = animationData;
        this.updateAreaPaths(paths, contextData);

        super.animateReadyResize(animationData);
    }

    override animateWaitingUpdateReady(
        animationData: _ModuleSupport.CartesianAnimationData<
            RangeAreaMarkerDatum,
            _ModuleSupport.Marker<RangeAreaMarkerDatum>,
            RangeAreaLabelDatum,
            RangeAreaContext
        >
    ) {
        const { animationManager } = this.ctx;
        const { datumSelection, labelSelection, contextData, paths, previousContextData } = animationData;
        const [fill, lowStroke, highStroke] = paths;

        // Handling initially hidden series case gracefully.
        if (fill == null && lowStroke == null && highStroke == null) return;

        this.resetDatumAnimation(animationData);
        this.resetLabelAnimation(animationData);

        const update = () => {
            this.resetPathAnimation(animationData);
            this.updateAreaPaths(paths, contextData);
        };
        const skip = () => {
            animationManager.skipCurrentBatch();
            update();
        };

        if (contextData == null || previousContextData == null) {
            // Added series to existing chart case - fade in series.
            update();

            markerFadeInAnimation(this, animationManager, 'added', this.getAnimationDrawingModes(), datumSelection);
            pathFadeInAnimation(this, 'fill_path_properties', animationManager, 'add', fill);
            pathFadeInAnimation(this, 'low_stroke_path_properties', animationManager, 'add', lowStroke);
            pathFadeInAnimation(this, 'high_stroke_path_properties', animationManager, 'add', highStroke);
            seriesLabelFadeInAnimation(this, 'labels', animationManager, labelSelection, this.highlightLabelSelection);
            return;
        }

        const fns = prepareRangeAreaPathAnimation(
            contextData,
            previousContextData,
            this.processedData?.reduced?.diff?.[this.id]
        );
        if (fns === undefined) {
            // Un-animatable - skip all animations.
            skip();
            return;
        } else if (fns.status === 'no-op') {
            return;
        }

        fromToMotion(this.id, 'fill_path_properties', animationManager, [fill], fns.fill.pathProperties);
        fromToMotion(this.id, 'low_stroke_path_properties', animationManager, [lowStroke], fns.stroke.pathProperties);
        fromToMotion(this.id, 'high_stroke_path_properties', animationManager, [highStroke], fns.stroke.pathProperties);

        if (fns.status === 'added') {
            this.updateAreaPaths(paths, contextData);
        } else if (fns.status === 'removed') {
            this.updateAreaPaths(paths, previousContextData);
        } else {
            pathMotion(this.id, 'fill_path_update', animationManager, [fill], fns.fill.path);
            pathMotion(this.id, 'low_stroke_path_update', animationManager, [lowStroke], fns.stroke.path);
            pathMotion(this.id, 'high_stroke_path_update', animationManager, [highStroke], fns.stroke.path);
        }

        if (fns.hasMotion) {
            markerFadeInAnimation(this, animationManager, undefined, this.getAnimationDrawingModes(), datumSelection);
            seriesLabelFadeInAnimation(this, 'labels', animationManager, labelSelection, this.highlightLabelSelection);
        }

        // The animation may clip spans
        // When using smooth interpolation, the bezier spans are clipped using an approximation
        // This can result in artefacting, which may be present on the final frame
        // To remove this on the final frame, re-draw the series without animations
        this.ctx.animationManager.animate({
            id: this.id,
            groupId: 'reset_after_animation',
            phase: 'trailing',
            from: {},
            to: {},
            onComplete: () => this.updateAreaPaths(paths, contextData),
        });
    }

    public getFormattedMarkerStyle(datum: RangeAreaMarkerDatum) {
        const { itemType } = datum;
        return this.markerItemStyle(
            this.markerViews[itemType],
            this.itemMarkers[itemType],
            datum.datumIndex,
            datum.datum,
            true,
            this.makeItemStylerParams(itemType),
            { size: datum.point.size }
        );
    }

    protected override computeFocusBounds(opts: _ModuleSupport.PickFocusInputs): BBox | undefined {
        const ctx = this.nodeDatumContext;
        if (!ctx) return undefined;

        const scratch = this.createNodeDatumScratch();
        const hiNode: RangeAreaMarkerDatum = this.createSkeletonNodeDatum(ctx, scratch);
        const loNode: RangeAreaMarkerDatum = this.createSkeletonNodeDatum(ctx, scratch);

        const filter = ctx.dataAggregationFilter;
        if (filter == null) {
            this.handleDatumPoint(ctx, scratch, opts.datumIndex, hiNode, loNode);
        } else {
            const bucketIndex = this.bucketLookup?.getBucketIndex(opts.datumIndex);
            if (bucketIndex === undefined) return undefined;

            const midDatumIndex = filter.midpointIndices[bucketIndex];
            const hiIndex = filter.indexData[bucketIndex * SPAN + HIGH];
            const loIndex = filter.indexData[bucketIndex * SPAN + LOW];
            const hiOverride: AgNumericValue | undefined = ctx.yHighValues[hiIndex];
            const loOverride: AgNumericValue | undefined = ctx.yLowValues[loIndex];

            if (midDatumIndex !== AGGREGATION_INDEX_UNSET && hiOverride !== undefined && loOverride !== undefined) {
                this.handleDatumPoint(ctx, scratch, hiIndex, hiNode, loNode, hiOverride, loOverride);
            }
        }

        const hiBox = computeMarkerFocusBoundsOfNodeDatum(this, hiNode);
        const loBox = computeMarkerFocusBoundsOfNodeDatum(this, loNode);
        if (hiBox && loBox) {
            return BBox.merge([hiBox, loBox]);
        }
        return undefined;
    }

    protected override isDatumEnabled(nodeData: RangeAreaMarkerDatum[], nodeDatumIndex: number): boolean {
        return nodeDatumIndex % 2 === 0 && super.isDatumEnabled(nodeData, nodeDatumIndex);
    }

    protected override hasItemStylers(): boolean {
        return (
            this.isSelectionEnabled() ||
            this.options.styler != null ||
            this.options.marker.itemStyler != null ||
            this.options.label.itemStyler != null
        );
    }
}
