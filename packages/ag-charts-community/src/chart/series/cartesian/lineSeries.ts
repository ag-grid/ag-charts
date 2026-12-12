import type {
    BBox,
    CallbackParamRules,
    DeepPartial,
    DomainWithMetadata,
    DynamicContext,
    NormalisedLineSeriesOptions,
    NormalisedLineSeriesOwnOptions,
    NormalisedLineSeriesStylerResult,
    NormalisedSeriesMarkerStyle,
    Path,
    PlainObject,
    Point,
    RequireOptional,
    RestingItemStyles,
    SegmentedPath,
    Selection,
    Writeable,
} from 'ag-charts-core';
import {
    AGGREGATION_INDEX_Y_MAX,
    ChartAxisDirection,
    DEFAULT_MARKERLESS_LABEL_GAP,
    DebugMetrics,
    HIDDEN_MARKER_STYLE,
    PointerEvents,
    extent,
    isDefined,
    isPlainObject,
    markerRebuildNeeded,
    mergeDefaults,
    placedLabelFit,
    toNumber,
    withoutCasts,
} from 'ag-charts-core';
import {
    type AgDrawingMode,
    type AgErrorBoundSeriesTooltipRendererParams,
    type AgLineSeriesLabelFormatterParams,
    type AgLineSeriesMarkerItemStylerParams,
    type AgLineSeriesStylerParams,
} from 'ag-charts-types';

import type { ChartRegistry } from '../../../module/moduleContext';
import { fromToMotion, staticFromToMotion } from '../../../motion/fromToMotion';
import { pathMotion } from '../../../motion/pathMotion';
import { resetMotion } from '../../../motion/resetMotion';
import type { ChartAxis } from '../../chartAxis';
import type { DataController } from '../../data/dataController';
import type { DataModel, DataModelOptions, DatumPropertyDefinition, ProcessedData } from '../../data/dataModel';
import { extendDomainToZero, fixNumericExtent } from '../../data/dataModel';
import {
    animationValidation,
    createDatumId,
    diff,
    groupAccumulativeValueProperty,
    keyProperty,
    normaliseGroupTo,
    processedDataIsAnimatable,
    valueProperty,
} from '../../data/processors';
import { withOverlayLabelObstacles } from '../../labelUtil';
import type { CategoryLegendDatum, ChartLegendType } from '../../legend/legendDatum';
import { type LegendSymbolOptions } from '../../legend/legendSymbol';
import { Marker } from '../../marker/marker';
import { type TooltipContent, isTooltipValueMissing } from '../../tooltip/tooltip';
import { AggregationManager } from '../aggregationManager';
import { type BucketLookupFeature, BucketLookupManager } from '../bucketLookupFeature';
import type { PickFocusInputs } from '../pickTypes';
import { SeriesNodePickMode } from '../pickTypes';
import type { MarkerStyleApply, MarkerStyleCompute, MarkerStylePassOptions } from '../series';
import { Series } from '../series';
import { resetLabelFn, seriesLabelFadeInAnimation } from '../seriesLabelUtil';
import { MARKER_STYLE_KEYS, markerDiameter, mergeMarkerLayers } from '../seriesMarker';
import { isUnselected, stagedSelectionState, toHighlightString, toSelectionString } from '../seriesProperties';
import { HighlightState, SelectionState } from '../seriesTypes';
import { type ItemOverrides, STYLE_STATE_COUNT, splitItemResult, styleStateIndex } from '../styleView';
import { datumStylerProperties } from '../util';
import { DEFAULT_CARTESIAN_DIRECTION_KEYS, DEFAULT_CARTESIAN_DIRECTION_NAMES } from './cartesianSeries';
import type { CartesianAnimationDataOf } from './cartesianSeriesTypes';
import {
    type LineSeriesDataAggregationFilter,
    aggregateLineDataFromDataModel,
    aggregateLineDataFromDataModelPartial,
} from './lineAggregation';
import {
    type LineNodeDatum,
    type LineNodeDatumScratch,
    type LinePathSpan,
    type LineSeriesDatumContext,
    type LineSeriesNodeDataContext,
    type LineSpanPointDatum,
    interpolatePoints,
    plotLinePathStroke,
    prepareLinePathAnimation,
} from './lineUtil';
import {
    type MarkerDrawMode,
    cartesianMarkerDrawMode,
    computeLineAreaFocusBounds,
    crossFilterHiddenKey,
    filterMarkerNodeData,
    getMarkerStyles,
    hideMarkerWithSize0,
    markerFadeInAnimation,
    markerSwipeScaleInAnimation,
    maxMarkerStrokePickInflation,
    moveNodePoints,
    resetMarkerFn,
    resetMarkerPositionFn,
    resetMarkerSelectionsDirect,
} from './markerUtil';
import { buildResetPathFn, pathSwipeInAnimation, updateClipPath } from './pathUtil';
import { PlacedLabelCartesianSeries, type PlacedLabelSeriesTypes } from './placedLabelCartesianSeries';
import { calculateSegments } from './util';

/**
 * Consolidated type interface for LineSeries.
 * Defines all type parameters in one place for the series.
 */
interface LineSeriesTypes extends PlacedLabelSeriesTypes {
    readonly node: Marker<LineNodeDatum>;
    readonly options: NormalisedLineSeriesOwnOptions;
    readonly datum: LineNodeDatum;
    readonly label: LineNodeDatum;
    readonly labelParams: AgLineSeriesLabelFormatterParams;
    readonly context: LineSeriesNodeDataContext;
    readonly stackContext: never;
    readonly createNodeDataContext: LineSeriesDatumContext;
}

type LineAnimationData = CartesianAnimationDataOf<LineSeriesTypes>;

type LineMarkerStyle = ReturnType<typeof mergeMarkerLayers>;

/** Per-pass context shared by both marker-style passes. */
interface LineMarkerPassCtx {
    marker: NormalisedLineSeriesOptions['marker'];
    hideWithSize0: boolean;
    isHighlight: boolean;
}

/** Per-pass context for the no-itemStyler marker-style pass. */
interface LineNoStylerPassCtx extends LineMarkerPassCtx {
    // An `itemStyler` is not kept while markers are disabled, so only this pass can run with `selectedOnly`.
    selectedOnly: boolean;
}

/** Per-pass context for the itemStyler marker-style pass. */
interface LineStylerPassCtx extends LineMarkerPassCtx {
    xColumn: any[];
    yColumn: any[];
    xDomain: any[];
    yDomain: any[];
    xKey: string;
    yKey: string;
}

type LineNoStylerCompute = MarkerStyleCompute<
    LineSeries,
    LineNoStylerPassCtx,
    LineNodeDatum,
    NormalisedSeriesMarkerStyle
>;
type LineStylerCompute = MarkerStyleCompute<
    LineSeries,
    LineStylerPassCtx,
    LineNodeDatum,
    ReturnType<LineSeries['getStyle']>
>;
type LineStylerApply = MarkerStyleApply<
    LineSeries,
    LineStylerPassCtx,
    LineNodeDatum,
    ReturnType<LineSeries['getStyle']>
>;

type LineNoStylerPass = MarkerStylePassOptions<
    LineSeries,
    LineNoStylerPassCtx,
    LineNodeDatum,
    NormalisedSeriesMarkerStyle
>;
type LineStylerPass = MarkerStylePassOptions<
    LineSeries,
    LineStylerPassCtx,
    LineNodeDatum,
    ReturnType<LineSeries['getStyle']>
>;

/** A series styler result, and the marker keys it returned and derived. */
interface LineStylerSources {
    readonly result: NormalisedLineSeriesStylerResult;
    readonly marker: ItemOverrides;
}

export class LineSeries extends PlacedLabelCartesianSeries<LineSeriesTypes> {
    static override readonly className = 'LineSeries';
    static readonly type = 'line' as const;

    private markerDirty = true;

    protected override syncOptionDerivedState(optionsDiff: DeepPartial<NormalisedLineSeriesOptions> | undefined) {
        if (optionsDiff == null || markerRebuildNeeded(optionsDiff.marker)) {
            this.markerDirty = true;
        }
    }

    override createNodeParams(datum: LineNodeDatum) {
        return {
            ...super.createNodeParams(datum),
            xKey: this.options.xKey,
            yKey: this.options.yKey,
        };
    }

    private readonly aggregationManager = new AggregationManager<LineSeriesDataAggregationFilter>();
    public nodeDatumContext: LineSeriesDatumContext | undefined = undefined;

    /**
     * Span points are consumed by `interpolatePoints()` at the end of each `createNodeData()` pass, which copies
     * their coordinates into spans, so the objects are recycled between passes rather than reallocated per datum.
     */
    private readonly spanPointPool: LineSpanPointDatum[] = [];
    private spanPointCount = 0;
    private markerDrawMode: MarkerDrawMode = { needsNodeData: false, hideWithSize0: false };
    private hideWithSize0 = false;
    private selectedOnly = false;
    private markerNodesPickable = true;

    protected override hasPickableNodeShapes(): boolean {
        return this.markerNodesPickable;
    }

    override get pickModeAxis() {
        return this.options.sparklineMode ? 'main' : 'main-category';
    }

    constructor(moduleCtx: DynamicContext<ChartRegistry>) {
        super({
            moduleCtx,
            propertyKeys: DEFAULT_CARTESIAN_DIRECTION_KEYS,
            propertyNames: DEFAULT_CARTESIAN_DIRECTION_NAMES,
            categoryKey: 'xValue',
            pickModes: [
                SeriesNodePickMode.AXIS_ALIGNED,
                SeriesNodePickMode.NEAREST_NODE,
                SeriesNodePickMode.EXACT_SHAPE_MATCH,
            ],
            datumSelectionGarbageCollection: false,
            segmentedDataNodes: false,
            usesPlacedLabels: true,
            animationResetFns: {
                path: buildResetPathFn({ getVisible: () => this.visible, getOpacity: () => this.getOpacity() }),
                label: resetLabelFn,
                datum: (node, datum) => ({ ...resetMarkerFn(node), ...resetMarkerPositionFn(node, datum) }),
            },
            clipFocusBox: false,
        });
    }

    private isNormalized() {
        return this.options.normalizedTo != null;
    }

    override renderToOffscreenCanvas(): boolean {
        const hasMarkers = (this.contextNodeData?.nodeData?.length ?? 0) > 0;
        return (hasMarkers && this.getDrawingMode(false) === 'cutout') || super.renderToOffscreenCanvas();
    }

    override async processData(dataController: DataController) {
        if (this.data == null) return;

        const { data, visible, seriesGrouping: { groupIndex = this.id, stackCount = 0 } = {} } = this;
        const { xKey, yKey, selectedKey, connectMissingData, normalizedTo } = this.options;

        const xScale = this.axes[ChartAxisDirection.X]?.scale;
        const yScale = this.axes[ChartAxisDirection.Y]?.scale;
        const { isContinuousX, xScaleType, yScaleType } = this.getScaleInformation({ xScale, yScale });
        const stacked = stackCount > 1 || normalizedTo != null;

        const common: Partial<DatumPropertyDefinition<unknown>> = { invalidValue: null };
        if (connectMissingData && stacked) {
            common.invalidValue = 0;
        }
        if (stacked && !visible) {
            common.forceValue = 0;
        }

        const idMap = {
            value: `area-stack-${groupIndex}-yValue`,
            marker: `area-stack-${groupIndex}-yValues-marker`,
        };

        const props: DataModelOptions<any, false, false>['props'] = [];
        const allowNullKey = this.options.allowNullKeys ?? false;

        // If two or more datum share an x-value, i.e. lined up vertically, they will have the same datum id.
        // They must be identified this way when animated to ensure they can be tracked when their y-value
        // is updated. If this is a static chart, we can instead not bother with identifying datum and
        // automatically garbage collect the marker selection.
        if (!isContinuousX || stacked) {
            props.push(keyProperty(xKey, xScaleType, { id: 'xKey', allowNullKey }));
        }

        props.push(
            valueProperty(xKey, xScaleType, { id: 'xValue', allowNullKey }),
            valueProperty(yKey, yScaleType, {
                id: `yValueRaw`,
                ...common,
                invalidValue: undefined,
            })
        );

        if (selectedKey != null) {
            props.push(valueProperty(selectedKey, 'category', { id: 'selectedRaw' }));
        }

        if (stacked) {
            props.push(
                ...groupAccumulativeValueProperty(
                    yKey,
                    'normal',
                    { id: `yValueCumulative`, ...common, groupId: idMap.marker },
                    yScaleType
                )
            );
        }

        if (isDefined(normalizedTo)) {
            props.push(
                valueProperty(yKey, yScaleType, { id: `yValue`, ...common, groupId: idMap.value }),
                normaliseGroupTo(Object.values(idMap), normalizedTo)
            );
        }

        if (this.needsDataModelDiff()) {
            props.push(animationValidation(isContinuousX ? ['xValue'] : undefined));
            if (this.processedData) {
                props.push(diff(this.id, this.processedData));
            }
        }

        const { dataModel, processedData } = await this.requestDataModel<any>(dataController, data, {
            props,
            groupByKeys: stacked,
            groupByData: !stacked,
        });

        this.aggregateData(dataModel, processedData);

        this.animationState.transition('updateData');
    }

    private yValueKey() {
        return this.isNormalized() ? 'yValue' : 'yValueRaw';
    }

    private yCumulativeKey(processData: ProcessedData<any>) {
        return processData.type === 'grouped' ? 'yValueCumulative' : this.yValueKey();
    }

    override xCoordinateRange(xValue: any, pixelSize: number): [number, number] {
        const { marker } = this.options;
        const x = this.axes[ChartAxisDirection.X]!.scale.convert(xValue);
        const r = marker.enabled ? 0.5 * marker.size * pixelSize : 0;
        return [x - r, x + r];
    }

    override yCoordinateRange(yValues: any[], pixelSize: number): [number, number] {
        const { marker } = this.options;
        const y = this.axes[ChartAxisDirection.Y]!.scale.convert(yValues[0]);
        const r = marker.enabled ? 0.5 * marker.size * pixelSize : 0;
        return [y - r, y + r];
    }

    protected override gapValueColumn() {
        const { dataModel, processedData } = this;
        if (dataModel == null || processedData == null) return;
        return dataModel.resolveColumnById(this, 'yValueRaw', processedData, 'mixed-numeric');
    }

    override getSeriesDomain(direction: ChartAxisDirection): DomainWithMetadata<any> {
        const { dataModel, processedData, axes } = this;
        if (!dataModel || !processedData) return { domain: [] };

        const yAxis = axes[ChartAxisDirection.Y];

        if (direction === ChartAxisDirection.X) {
            const xDef = dataModel.resolveProcessedDataDefById(this, `xValue`);
            const xDomain = dataModel.getDomain(this, `xValue`, 'value', processedData);
            if (xDef?.def.type === 'value' && xDef.def.valueType === 'category') {
                // Attach sort metadata for discrete domains to enable scale optimization
                const sortMetadata = dataModel.getKeySortMetadata(this, 'xValue', processedData);
                return { domain: xDomain.domain, sortMetadata };
            }

            return { domain: fixNumericExtent(extent(xDomain.domain)) };
        }

        const yExtent = this.domainForClippedRange(
            ChartAxisDirection.Y,
            [this.yCumulativeKey(processedData)],
            'xValue'
        );

        if (this.isNormalized() && yAxis?.scale.type === 'number') {
            return { domain: fixNumericExtent(extendDomainToZero(yExtent)) };
        } else {
            return { domain: fixNumericExtent(yExtent) };
        }
    }

    override getSeriesRange(_direction: ChartAxisDirection, visibleRange: [number, number]): [number, number] {
        // domainForVisibleRange may yield a bigint; narrow once for this number-typed range contract.
        const [y0, y1] = this.domainForVisibleRange(
            ChartAxisDirection.Y,
            [this.yCumulativeKey(this.processedData!)],
            'xValue',
            visibleRange
        );
        return [toNumber(y0), toNumber(y1)];
    }

    override getZoomRangeFittingItems(
        xVisibleRange: [number, number],
        yVisibleRange: [number, number] | undefined,
        minVisibleItems: number
    ): { x: [number, number]; y: [number, number] | undefined } | undefined {
        return this.zoomFittingVisibleItems(
            'xValue',
            [this.yCumulativeKey(this.processedData!)],
            xVisibleRange,
            yVisibleRange,
            minVisibleItems
        );
    }

    override getVisibleItems(
        xVisibleRange: [number, number],
        yVisibleRange: [number, number] | undefined,
        minVisibleItems: number
    ): number {
        return this.countVisibleItems(
            'xValue',
            [this.yCumulativeKey(this.processedData!)],
            xVisibleRange,
            yVisibleRange,
            minVisibleItems
        );
    }

    private aggregateData(dataModel: DataModel<any, any>, processedData: ProcessedData<any>): void {
        this.aggregationManager.markStale(processedData.input.count);

        if (processedData.type !== 'ungrouped') return;
        if (processedDataIsAnimatable(processedData)) return;

        const xAxis = this.axes[ChartAxisDirection.X];
        if (xAxis == null) return;

        const targetRange = this.estimateTargetRange();

        this.aggregationManager.aggregate({
            computePartial: (existingFilters) =>
                aggregateLineDataFromDataModelPartial(
                    xAxis.scale.type,
                    dataModel,
                    processedData,
                    this.yCumulativeKey(processedData),
                    this,
                    targetRange,
                    existingFilters
                ),
            computeFull: (existingFilters) =>
                aggregateLineDataFromDataModel(
                    xAxis.scale.type,
                    dataModel,
                    processedData,
                    this.yCumulativeKey(processedData),
                    this,
                    existingFilters
                ),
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

    protected override createBucketLookupFeature(): BucketLookupFeature {
        return new BucketLookupManager({
            series: this,
            getXAxis: () => this.axes[ChartAxisDirection.X],
            getDataModel: () => this.dataModel,
            getProcessedData: () => this.processedData,
            aggregationManager: this.aggregationManager,
            dataSelectionService: this.ctx.dataSelectionService,
            domainKey: 'value',
            canonicalExtremaSlots: [AGGREGATION_INDEX_Y_MAX],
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
     * Caches expensive-to-compute values that are reused across all datum iterations
     * to minimize memory allocations. Only caches values that are expensive to
     * compute - cheap property lookups use `this` directly.
     */
    protected override createNodeDatumContext(xAxis: ChartAxis, yAxis: ChartAxis): LineSeriesDatumContext | undefined {
        this.nodeDatumContext = undefined;
        this.spanPointCount = 0;

        const { dataModel, processedData } = this;
        if (!dataModel || !processedData) return undefined;

        const xScale = xAxis.scale;
        const yScale = yAxis.scale;
        const rawData = processedData.dataSources.get(this.id)?.data ?? [];

        const [r0, r1] = xScale.range;
        const range = Math.abs(r1 - r0);

        // Ensure we have the aggregation level needed for the current range
        this.aggregationManager.ensureLevelForRange(range);

        const dataAggregationFilter = this.aggregationManager.getFilterForRange(range);
        this.ensureBucketLookupFeature()?.setActiveFilter(processedData, dataAggregationFilter);
        const canIncrementallyUpdate = this.canIncrementallyUpdateNodes(dataAggregationFilter != null);

        const { marker } = this.options;
        const markerSize = marker.enabled ? marker.size : 0;
        const labelContext = this.resolveLabelContext(marker, markerSize, this.options.itemPadding);

        this.nodeDatumContext = {
            xAxis,
            yAxis,
            rawData,
            xValues: dataModel.resolveColumnById(this, 'xValue', processedData, 'object'),
            yRawValues: dataModel.resolveColumnById(this, 'yValueRaw', processedData, 'mixed-numeric'),
            yCumulativeValues: dataModel.resolveColumnById(
                this,
                this.yCumulativeKey(processedData),
                processedData,
                'mixed-numeric'
            ),
            crossFilterSelectionValues:
                this.options.selectedKey == null
                    ? undefined
                    : dataModel.resolveColumnById(this, 'selectedRaw', processedData, 'boolean'),
            xScale,
            yScale,
            xOffset: (xScale.bandwidth ?? 0) / 2,
            yOffset: (yScale.bandwidth ?? 0) / 2,
            size: markerSize,
            yDomain: this.getSeriesDomain(ChartAxisDirection.Y).domain,
            labelsEnabled: labelContext.labelsEnabled,
            labelPadding: labelContext.labelPadding,
            labelTextMeasurer: labelContext.labelTextMeasurer,
            labelFit: labelContext.labelFit,
            labelFitOverflow: labelContext.labelFitOverflow,
            labelInsideMarkerFit: labelContext.labelInsideMarkerFit,
            labelStyled: labelContext.labelStyled,
            labelInsideOffset: labelContext.labelInsideOffset,
            labelInsideSize: labelContext.labelInsideSize,
            labelInsidePadding: labelContext.labelInsidePadding,
            labelAnchor: labelContext.labelAnchor,
            labelMarkerShape: labelContext.labelMarkerShape,
            labelMarkerStrokeWidth: labelContext.labelMarkerStrokeWidth,
            labelRegion: labelContext.labelRegion,
            emptyLabel: { text: '', width: 0, height: 0 },
            animationEnabled: !this.ctx.animationManager.isSkipped(),
            canIncrementallyUpdate,
            dataAggregationFilter,
            range,
            xKey: this.options.xKey,
            yKey: this.options.yKey,
            xName: this.options.xName,
            yName: this.options.yName,
            legendItemName: this.options.legendItemName,
            connectMissingData: this.options.connectMissingData,
            capDefaults: {
                lengthRatioMultiplier: markerDiameter(this.options.marker),
                lengthMax: Infinity,
            },
            nodes: canIncrementallyUpdate ? this.contextNodeData!.nodeData : [],
            spanPoints: [],
            nodeIndex: 0,
        };
        return this.nodeDatumContext;
    }

    /**
     * Processes a single datum and updates the context's nodes and spanPoints arrays.
     * Uses the scratch object to avoid per-iteration allocations.
     */
    public handleDatum(
        ctx: LineSeriesDatumContext,
        scratch: LineNodeDatumScratch,
        datumIndex: number,
        dst: Writeable<LineNodeDatum> | undefined
    ): void {
        // Populate scratch from context arrays
        scratch.datum = ctx.rawData[datumIndex];
        scratch.xDatum = ctx.xValues[datumIndex];
        scratch.yDatum = ctx.yRawValues[datumIndex];
        scratch.yCumulative = ctx.yCumulativeValues[datumIndex];
        scratch.crossFilterSelected = ctx.crossFilterSelectionValues?.[datumIndex];

        scratch.x = ctx.xScale.convert(scratch.xDatum) + ctx.xOffset;
        scratch.y = ctx.yScale.convert(scratch.yCumulative) + ctx.yOffset;

        if (!Number.isFinite(scratch.x)) return;

        if (scratch.yDatum != null) {
            const labelText = ctx.labelsEnabled
                ? this.getLabelText<AgLineSeriesLabelFormatterParams>(
                      scratch.yDatum,
                      scratch.datum,
                      ctx.yKey,
                      'y',
                      ctx.yDomain,
                      this.options.label,
                      {
                          value: scratch.yDatum,
                          datum: scratch.datum,
                          xKey: ctx.xKey,
                          yKey: ctx.yKey,
                          xName: ctx.xName,
                          yName: ctx.yName,
                          legendItemName: ctx.legendItemName,
                      }
                  )
                : undefined;

            const label = ctx.labelsEnabled ? this.measureLabel(ctx, labelText) : ctx.emptyLabel;
            const fit = ctx.labelsEnabled ? placedLabelFit(labelText, this.options.label, ctx) : undefined;
            // Markerless vertices still nudge their label clear of the line with a small fixed gap.
            const gap = ctx.size > 0 ? ctx.size / 2 : DEFAULT_MARKERLESS_LABEL_GAP;

            const existingNode: typeof dst =
                dst === undefined && ctx.canIncrementallyUpdate && ctx.nodeIndex < ctx.nodes.length
                    ? ctx.nodes[ctx.nodeIndex]
                    : dst;

            if (existingNode) {
                // Update existing node datum in place
                existingNode.datum = scratch.datum;
                existingNode.datumIndex = datumIndex;
                moveNodePoints(existingNode, scratch.x, scratch.y, ctx.size);
                // Metadata only; position already used the exact bigint, so narrowing here is fine.
                existingNode.cumulativeValue = Number(scratch.yCumulative);
                existingNode.cumulativeValueExact = scratch.yCumulative;
                existingNode.yValue = scratch.yDatum;
                existingNode.xValue = scratch.xDatum;
                existingNode.labelText = labelText;
                existingNode.label = label;
                existingNode.fit = fit;
                existingNode.gap = gap;
                existingNode.region = ctx.labelRegion;
                // Back to the series marker: a styler stamps its own on afterwards, and a removed one must not linger.
                existingNode.anchor = ctx.labelAnchor;
                existingNode.markerShape = ctx.labelMarkerShape;
                existingNode.markerStrokeWidth = ctx.labelMarkerStrokeWidth;
                existingNode.markerSize = undefined;
                existingNode.markerRestyled = undefined;
                existingNode.styledMarkerStrokeWidth = undefined;
                existingNode.crossFilterSelected = scratch.crossFilterSelected;
            } else {
                ctx.nodes.push({
                    series: this,
                    datum: scratch.datum,
                    datumIndex,
                    yKey: ctx.yKey,
                    xKey: ctx.xKey,
                    point: { x: scratch.x, y: scratch.y, size: ctx.size },
                    midPoint: { x: scratch.x, y: scratch.y },
                    cumulativeValue: Number(scratch.yCumulative),
                    cumulativeValueExact: scratch.yCumulative,
                    yValue: scratch.yDatum,
                    xValue: scratch.xDatum,
                    capDefaults: ctx.capDefaults,
                    labelText,
                    label,
                    fit,
                    anchor: ctx.labelAnchor,
                    insideOffset: ctx.labelInsideOffset,
                    insideSize: ctx.labelInsideSize,
                    insidePadding: ctx.labelInsidePadding,
                    markerShape: ctx.labelMarkerShape,
                    markerStrokeWidth: ctx.labelMarkerStrokeWidth,
                    region: ctx.labelRegion,
                    placement: 'top',
                    gap,
                    crossFilterSelected: scratch.crossFilterSelected,
                });
            }
            if (dst === undefined) {
                ctx.nodeIndex++;
            }
        }

        // Update span points for path rendering (a focus-bounds lookup writes to `dst` and has no path to render)
        if (dst === undefined) {
            this.updateSpanPoints(ctx, scratch);
        }
    }

    private acquireSpanPoint(scratch: LineNodeDatumScratch): LineSpanPointDatum {
        const { spanPointPool } = this;
        const poolIndex = this.spanPointCount++;
        if (poolIndex < spanPointPool.length) {
            const spanPoint = spanPointPool[poolIndex];
            spanPoint.point.x = scratch.x;
            spanPoint.point.y = scratch.y;
            spanPoint.xDatum = scratch.xDatum;
            spanPoint.yDatum = scratch.yCumulative;
            return spanPoint;
        }

        const spanPoint: LineSpanPointDatum = {
            point: { x: scratch.x, y: scratch.y },
            xDatum: scratch.xDatum,
            yDatum: scratch.yCumulative,
        };
        spanPointPool.push(spanPoint);
        return spanPoint;
    }

    /**
     * Updates span points array based on current scratch values.
     */
    private updateSpanPoints(ctx: LineSeriesDatumContext, scratch: LineNodeDatumScratch): void {
        const currentSpanPoints: LineSpanPointDatum[] | { skip: number } | undefined = ctx.spanPoints.at(-1);

        if (scratch.yDatum != null) {
            const spanPoint = this.acquireSpanPoint(scratch);

            if (Array.isArray(currentSpanPoints)) {
                currentSpanPoints.push(spanPoint);
            } else if (currentSpanPoints == null) {
                ctx.spanPoints.push([spanPoint]);
            } else {
                currentSpanPoints.skip += 1;
                ctx.spanPoints.push([spanPoint]);
            }
        } else if (!ctx.connectMissingData) {
            if (Array.isArray(currentSpanPoints) || currentSpanPoints == null) {
                ctx.spanPoints.push({ skip: 0 });
            } else {
                currentSpanPoints.skip += 1;
            }
        }
    }

    public allocDatumScratch(): LineNodeDatumScratch {
        return {
            datum: undefined,
            xDatum: undefined,
            yDatum: undefined,
            yCumulative: 0,
            crossFilterSelected: undefined,
            x: 0,
            y: 0,
        };
    }

    public allocDatumWriteable(ctx: LineSeriesDatumContext): Writeable<LineNodeDatum> {
        return {
            series: this,
            datum: undefined,
            datumIndex: Number.NaN,
            xKey: ctx.xKey,
            xValue: undefined,
            yKey: ctx.yKey,
            yValue: undefined,
            point: { x: Number.NaN, y: Number.NaN, size: Number.NaN },
            capDefaults: ctx.capDefaults,
            label: ctx.emptyLabel,
            anchor: ctx.labelAnchor,
            insideOffset: ctx.labelInsideOffset,
            insideSize: ctx.labelInsideSize,
            insidePadding: ctx.labelInsidePadding,
            markerShape: ctx.labelMarkerShape,
            markerStrokeWidth: ctx.labelMarkerStrokeWidth,
            region: ctx.labelRegion,
            placement: 'top',
            crossFilterSelected: undefined,
        };
    }

    /**
     * Populates node data by iterating over the visible range.
     */
    protected override populateNodeData(ctx: LineSeriesDatumContext): void {
        // Reusable scratch object to avoid per-datum allocations
        const scratch: LineNodeDatumScratch = this.allocDatumScratch();

        // Compute visible range and iterate
        const indices = ctx.dataAggregationFilter?.indices;
        let [start, end] = this.visibleRangeIndices('xValue', ctx.xAxis.range, indices);
        start = Math.max(start - 1, 0);
        end = Math.min(end + 1, indices?.length ?? ctx.xValues.length);

        // @todo(AG-13575) Remove this if block
        if (this.processedData!.input.count < 1e3) {
            start = 0;
            end = this.processedData!.input.count;
        }

        for (let i = start; i < end; i += 1) {
            this.handleDatum(ctx, scratch, indices?.[i] ?? i, undefined);
        }
    }

    /**
     * Creates the initial result context object.
     * Note: strokeData and segments are computed in assembleResult, but we need valid defaults
     * for the early return case (when !this.visible).
     */
    protected override initializeResult(ctx: LineSeriesDatumContext): LineSeriesNodeDataContext {
        return {
            itemId: ctx.yKey,
            nodeData: ctx.nodes,
            labelData: ctx.labelsEnabled ? ctx.nodes : [],
            strokeData: { itemId: ctx.yKey, spans: [] }, // Default for early return
            scales: this.calculateScaling(),
            visible: this.visible,
            crossFiltering: false,
            styles: getMarkerStyles(this, this.options, this.options.marker),
            segments: undefined,
        };
    }

    /**
     * Assembles the final result by computing strokeData, crossFiltering, and segments.
     */
    protected override assembleResult(
        ctx: LineSeriesDatumContext,
        result: LineSeriesNodeDataContext
    ): LineSeriesNodeDataContext {
        // Build stroke data from span points
        const strokeSpans = ctx.spanPoints.flatMap((p): LinePathSpan[] => {
            return Array.isArray(p) ? interpolatePoints(p, this.options.interpolation) : [];
        });
        result.strokeData = { itemId: ctx.yKey, spans: strokeSpans };

        // Keep the pool no larger than the nodes, so that it does not hold on to memory after zooming back in.
        const { spanPointPool, spanPointCount } = this;
        if (spanPointPool.length > spanPointCount) {
            spanPointPool.length = spanPointCount;
        }

        result.crossFiltering = this.options.selectedKey != null;

        const seriesRect = this.chart?.seriesRect;
        if (seriesRect == null) return result;

        result.segments = calculateSegments(
            this.options.segmentation,
            ctx.xAxis,
            ctx.yAxis,
            seriesRect,
            this.ctx.scene,
            false
        );

        return result;
    }

    protected override isPathOrSelectionDirty(): boolean {
        return this.markerDirty;
    }

    protected override updatePathNodes(opts: { paths: SegmentedPath[]; visible: boolean; animationEnabled: boolean }) {
        const {
            paths: [lineNode],
            visible,
            animationEnabled,
        } = opts;

        const highlightStyle = this.getHighlightStyle();
        const selectionStyle = this.getSelectionStyle();
        const seriesStyle = this.getStyle(undefined);
        const merged = mergeDefaults(selectionStyle, highlightStyle, seriesStyle);
        const { strokeWidth, stroke, strokeOpacity, lineDash, lineDashOffset, opacity } = merged;

        const segments = this.contextNodeData?.segments;

        lineNode.setProperties({
            segments,
            fill: undefined,
            lineJoin: 'round',
            pointerEvents: PointerEvents.None,
            opacity,
            stroke,
            strokeWidth,
            strokeOpacity,
            lineDash,
            lineDashOffset,
        });

        lineNode.datum = segments;

        if (!animationEnabled) {
            lineNode.visible = visible;
        }

        updateClipPath(this, lineNode);
    }

    protected override updateMarkerDrawMode() {
        const { contextNodeData, processedData, axes, options } = this;
        const { marker } = options;

        const markerDrawMode = cartesianMarkerDrawMode(
            options,
            contextNodeData,
            processedData!,
            axes,
            marker,
            marker,
            this.chart?.isMiniChart
        );
        this.markerDrawMode = markerDrawMode;
        this.hideWithSize0 = markerDrawMode.hideWithSize0;
        this.selectedOnly = markerDrawMode.selectedOnly === true;
        // Under `selectedOnly` only the cross-filter-selected datums have a full-size marker, so the rest fall back to markerless picking.
        this.markerNodesPickable = markerDrawMode.needsNodeData && !markerDrawMode.hideWithSize0 && !this.selectedOnly;
    }

    protected override updateDatumSelection(opts: {
        nodeData: LineNodeDatum[];
        datumSelection: Selection<LineNodeDatum, Marker<LineNodeDatum>>;
    }) {
        const { datumSelection } = opts;
        const nodeData = filterMarkerNodeData(opts.nodeData, this.markerDrawMode);

        if (this.markerDirty) {
            datumSelection.clear();
            datumSelection.cleanup();
        }

        if (!processedDataIsAnimatable(this.processedData!)) {
            // Optimised update path, no need to match nodes by id
            return datumSelection.update(nodeData);
        }
        return datumSelection.update(nodeData, undefined, (datum) => createDatumId(datum.xValue));
    }

    private static readonly computeNoStylerMarkerStyle: LineNoStylerCompute = (
        series,
        ctx,
        highlightState,
        selectionState,
        datum
    ) => {
        const candidateState = series.getDataCandidacyState(datum.datumIndex);
        if (
            hideMarkerWithSize0(ctx.hideWithSize0, ctx.selectedOnly, datum) &&
            isUnselected(stagedSelectionState(selectionState, candidateState))
        ) {
            return HIDDEN_MARKER_STYLE;
        }
        return series.markerView.get(highlightState, selectionState, candidateState);
    };

    private static readonly computeStylerStyle: LineStylerCompute = (series, _ctx, highlightState) => {
        return series.getStyle(highlightState);
    };

    private static readonly applyStylerDatum: LineStylerApply = (
        series,
        ctx,
        datum,
        highlightState,
        selectionState,
        stylerStyle
    ) => {
        const { datumIndex } = datum;
        const candidateState = series.getDataCandidacyState(datumIndex);
        if (ctx.hideWithSize0 && isUnselected(stagedSelectionState(selectionState, candidateState))) {
            return HIDDEN_MARKER_STYLE;
        }
        const { markerView } = series;
        const layered = markerView.layered(highlightState, selectionState, candidateState);
        const markerStyle = stylerStyle.marker;
        const xValue = ctx.xColumn[datumIndex];
        const yValue = ctx.yColumn[datumIndex];
        // An item styler sees the series' own marker style in its params, over the style of the item's state.
        const result = series.cachedCallWithContext(ctx.marker.itemStyler!, {
            seriesId: series.id,
            ...layered,
            ...datumStylerProperties(xValue, yValue, ctx.xKey, ctx.yKey, ctx.xDomain, ctx.yDomain),
            xValue,
            yValue,
            ...markerStyle,
            fill: series.filterItemStylerFillParams(markerStyle.fill) ?? markerStyle.fill,
            shadow: series.getStylerShadow(ctx.marker.shadow, highlightState),
            glow: series.getStylerGlow(ctx.marker.glow, highlightState),
            highlightState: toHighlightString(highlightState),
            selectionState: selectionState === undefined ? undefined : toSelectionString(selectionState),
            candidateState: candidateState === undefined ? undefined : toSelectionString(candidateState),
            datum: datum.datum,
        });
        const item = markerView.itemResult(result);
        const style =
            item?.dependents == null
                ? layered
                : markerView.layer(highlightState, selectionState, candidateState, item.dependents);
        return markerView.withItem(item, style);
    };

    /** How each marker is styled per state, without an itemStyler. */
    private noStylerMarkerPass(isHighlight: boolean): { ctx: LineNoStylerPassCtx; opts: LineNoStylerPass } {
        const { hideWithSize0, selectedOnly } = this;
        const { marker } = this.options;
        return {
            ctx: { marker, hideWithSize0, selectedOnly, isHighlight },
            opts: {
                compute: LineSeries.computeNoStylerMarkerStyle,
                apply: Series.cachedStyle,
                // The style differs between the datums cross-filtering hides and shows only for this combination.
                keyExtra: hideWithSize0 && selectedOnly ? crossFilterHiddenKey : undefined,
            },
        };
    }

    /** How each marker is styled per datum under an itemStyler. */
    private stylerMarkerPass(isHighlight: boolean): { ctx: LineStylerPassCtx; opts: LineStylerPass } {
        const { hideWithSize0 } = this;
        const { marker } = this.options;
        // Hoist resolveColumnById/getDomain out of the per-datum loop — they don't depend on datumIndex.
        const dataModel = this.dataModel!;
        const processedData = this.processedData!;
        const { xKey, yKey } = this.options;
        return {
            ctx: {
                marker,
                hideWithSize0,
                isHighlight,
                xColumn: dataModel.resolveColumnById(this, 'xValue', processedData, 'object'),
                yColumn: dataModel.resolveColumnById(this, 'yValueRaw', processedData, 'mixed-numeric'),
                xDomain: dataModel.getDomain(this, 'xValue', 'key', processedData).domain,
                yDomain: dataModel.getDomain(this, this.yCumulativeKey(processedData), 'value', processedData).domain,
                xKey,
                yKey,
            },
            opts: LineSeries.stylerPass,
        };
    }

    private static readonly stylerPass: LineStylerPass = {
        hoveredItemShadow: true,
        compute: LineSeries.computeStylerStyle,
        apply: LineSeries.applyStylerDatum,
    };

    declare protected readonly restingStyles: RestingItemStyles<LineNodeDatum, NormalisedSeriesMarkerStyle>;

    protected override updateDatumStyles(opts: {
        datumSelection: Selection<LineNodeDatum, Marker<LineNodeDatum>>;
        isHighlight: boolean;
    }) {
        const { datumSelection, isHighlight } = opts;
        const atRest = this.drawsAtRest(isHighlight) ? this.restingStyles : undefined;
        if (this.options.marker.itemStyler == null) {
            const { ctx, opts: passOpts } = this.noStylerMarkerPass(isHighlight);
            this.runMarkerStylePass(datumSelection, isHighlight, ctx, passOpts, atRest);
        } else {
            const { ctx, opts: passOpts } = this.stylerMarkerPass(isHighlight);
            this.runMarkerStylePass(datumSelection, isHighlight, ctx, passOpts, atRest);
        }
    }

    protected override itemStyleResolver() {
        if (this.options.marker.itemStyler == null) {
            const { ctx, opts } = this.noStylerMarkerPass(false);
            return this.markerPassResolver(ctx, opts);
        }
        const { ctx, opts } = this.stylerMarkerPass(false);
        return this.markerPassResolver(ctx, opts);
    }

    protected override getSeriesGlows() {
        return [this.options.marker.glow];
    }

    protected override updateDatumNodes(opts: {
        datumSelection: Selection<LineNodeDatum, Marker<LineNodeDatum>>;
        isHighlight: boolean;
        drawingMode: AgDrawingMode;
    }) {
        const { contextNodeData, hideWithSize0, selectedOnly } = this;
        if (!contextNodeData) {
            return;
        }

        const { datumSelection, isHighlight } = opts;

        const applyPosition = this.ctx.animationManager.isSkipped();
        const fillBBox = this.getShapeFillBBox();

        const highlightedDatum = this.ctx.highlightManager.getActiveHighlight();

        const drawingMode = this.getDrawingMode(isHighlight, opts.drawingMode);
        // resolveMarkerDrawingMode only inspects `style` when the base mode is 'cutout'; for every
        // other mode it returns the input unchanged. Hoist that constant out of the per-marker loop.
        const constantDrawingMode = drawingMode === 'cutout' ? undefined : drawingMode;

        // AG-8173 — hoisted out of the per-datum loop; see `maxMarkerStrokePickInflation`.
        const pickInflation = maxMarkerStrokePickInflation(contextNodeData.styles);
        const { shadow, glow } = this.options.marker;
        const inPlaceHide = this.getInPlaceHide(isHighlight);

        const thisSeries = this;
        datumSelection.each(function datumSelectionUpdate(node, datum) {
            // updateDatumStyles populates datum.style for non-garbage nodes; the fallback below is rare.
            const highlightState = thisSeries.getHighlightState(highlightedDatum, isHighlight, datum.datumIndex);
            const style = datum.style ?? contextNodeData.styles[highlightState];
            const hidden = thisSeries.applyMarkerStyle(style, node, datum.point, fillBBox, {
                applyPosition,
                crossFilterSelected: datum.crossFilterSelected,
                hideWithSize0: hideMarkerWithSize0(hideWithSize0, selectedOnly, datum),
                pickInflation,
                shadow,
                glow,
                isHighlight,
                datumIndex: datum.datumIndex,
                highlightState,
                inPlaceHide,
            });
            const nextDrawingMode = hidden
                ? 'overlay'
                : (constantDrawingMode ?? thisSeries.resolveMarkerDrawingModeForState(drawingMode, style));
            // Short-circuit the change-detection setter when the value already matches — avoids
            // the accessor call + dirty mark across every marker on every re-render.
            if (node.__drawingMode !== nextDrawingMode) {
                node.drawingMode = nextDrawingMode;
            }
        });

        if (!isHighlight) {
            this.markerDirty = false;
        }
    }

    protected override get labelProperty() {
        return this.options.label;
    }

    getLabelObstacles() {
        return withOverlayLabelObstacles(undefined, this.contextNodeData?.nodeData);
    }

    protected override get labelMarker() {
        return this.options.marker;
    }

    protected override labelMarkerStyle(datum: LineNodeDatum) {
        const style = this.restingStyles.of(datum.markerDatum ?? datum);
        // Labels keep the configured marker while it is hidden until selected, unless an itemStyler sized it.
        return style === HIDDEN_MARKER_STYLE && this.options.marker.itemStyler == null ? undefined : style;
    }

    protected override writeLabelPoint(datum: LineNodeDatum, x: number, y: number): LineNodeDatum {
        return { ...datum, point: { ...datum.point, x, y }, markerDatum: datum.markerDatum ?? datum };
    }

    protected override get labelItemPadding() {
        return this.options.itemPadding;
    }

    protected override readLabelPoint(datum: LineNodeDatum): Point {
        return datum.point;
    }

    makeStylerParams(
        highlightStateEnum: HighlightState | undefined,
        selectionStateEnum: SelectionState | undefined,
        candidateStateEnum: SelectionState | undefined
    ): AgLineSeriesStylerParams<unknown, unknown> {
        const { id: seriesId } = this;
        const { marker, lineDash, lineDashOffset, stroke, strokeOpacity, strokeWidth, xKey, yKey } = this.options;
        const highlightState = toHighlightString(highlightStateEnum ?? HighlightState.None);
        const selectionState = toSelectionString(selectionStateEnum);
        const candidateState = toSelectionString(candidateStateEnum);

        type MarkerRules = { marker: RequireOptional<NormalisedSeriesMarkerStyle> };
        type ResultRules = CallbackParamRules<AgLineSeriesStylerParams<unknown, unknown> & MarkerRules>;
        return {
            marker: {
                fill: marker.fill,
                fillOpacity: marker.fillOpacity,
                size: marker.size,
                shape: marker.shape,
                stroke: marker.stroke,
                strokeOpacity: marker.strokeOpacity,
                strokeWidth: marker.strokeWidth,
                lineDash: marker.lineDash,
                lineDashOffset: marker.lineDashOffset,
            },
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
            yKey,
        } satisfies ResultRules;
    }

    private makeItemStylerParams(
        dataModel: NonNullable<typeof this.dataModel>,
        processedData: NonNullable<typeof this.processedData>,
        datumIndex: number,
        style: Required<NormalisedSeriesMarkerStyle>
    ): AgLineSeriesMarkerItemStylerParams<unknown, unknown> {
        const { xKey, yKey } = this.options;

        const xValue = dataModel.resolveColumnById(this, `xValue`, processedData, 'object')[datumIndex];
        const yValue = dataModel.resolveColumnById(this, `yValueRaw`, processedData, 'mixed-numeric')[datumIndex];
        const xDomain = dataModel.getDomain(this, `xValue`, 'key', processedData).domain;
        const yDomain = dataModel.getDomain(this, this.yCumulativeKey(processedData), 'value', processedData).domain;
        const fill = this.filterItemStylerFillParams(style.fill) ?? style.fill;

        return {
            ...datumStylerProperties(xValue, yValue, xKey, yKey, xDomain, yDomain),
            xValue,
            yValue,
            ...style,
            fill,
        } satisfies CallbackParamRules<AgLineSeriesMarkerItemStylerParams<unknown, unknown>>;
    }

    protected override makeLabelFormatterParams(): AgLineSeriesLabelFormatterParams {
        const { xKey, xName, yKey, yName, legendItemName } = this.options;
        return { xKey, xName, yKey, yName, legendItemName } satisfies RequireOptional<AgLineSeriesLabelFormatterParams>;
    }

    override getTooltipContent(datumIndex: number): TooltipContent | undefined {
        const { id: seriesId, dataModel, processedData, axes, options } = this;
        const { xKey, xName, yKey, yName, tooltip, legendItemName } = options;
        const allowNullKeys = options.allowNullKeys ?? false;
        const xAxis = axes[ChartAxisDirection.X];
        const yAxis = axes[ChartAxisDirection.Y];

        if (!dataModel || !processedData || !xAxis || !yAxis) return;

        const datum = processedData.dataSources.get(this.id)?.data?.[datumIndex];
        const xValue = dataModel.resolveColumnById(this, `xValue`, processedData, 'object')[datumIndex];
        const yValue = dataModel.resolveColumnById(this, `yValueRaw`, processedData, 'mixed-numeric')[datumIndex];

        if (xValue === undefined && !allowNullKeys) return;

        const stylerStyle = this.getStyle(undefined);
        const params = this.makeItemStylerParams(dataModel, processedData, datumIndex, stylerStyle.marker);

        const format = this.getMarkerStyle(
            this.options.marker,
            { datumIndex, datum },
            params,
            { isHighlight: false },
            stylerStyle.marker
        ) as RequireOptional<NormalisedSeriesMarkerStyle>;

        return this.formatTooltipWithContext(
            tooltip,
            {
                heading: this.getAxisValueText(xAxis, 'tooltip', xValue, datum, xKey, legendItemName, allowNullKeys),
                symbol: this.legendItemSymbol(),
                data: [
                    {
                        label: yName,
                        fallbackLabel: this.keyName(yKey),
                        value: this.getAxisValueText(yAxis, 'tooltip', yValue, datum, yKey, legendItemName),
                        missing: isTooltipValueMissing(yValue),
                    },
                ],
            },
            {
                seriesId,
                datum,
                title: yName,
                xKey,
                xName,
                yKey,
                yName,
                ...withoutCasts(format),
                ...(this.getModuleTooltipParams() as RequireOptional<AgErrorBoundSeriesTooltipRendererParams>),
            }
        );
    }

    private legendItemSymbol(): LegendSymbolOptions {
        const { stroke, strokeOpacity, strokeWidth, lineDash, marker } = this.getStyle(undefined);

        const markerStyle = this.getMarkerStyle(
            this.options.marker,
            {},
            undefined,
            {
                isHighlight: false,
                checkForHighlight: false,
            },
            {
                size: marker.size,
                shape: marker.shape,
                fill: marker.fill,
                fillOpacity: marker.fillOpacity,
                stroke: marker.stroke,
                strokeOpacity: marker.strokeOpacity,
                strokeWidth: marker.strokeWidth,
                lineDash: marker.lineDash,
                lineDashOffset: marker.lineDashOffset,
            } satisfies RequireOptional<NormalisedSeriesMarkerStyle>
        );

        return {
            marker: {
                ...markerStyle,
                enabled: this.options.marker.enabled,
            },
            line: {
                enabled: true,
                stroke,
                strokeOpacity,
                strokeWidth,
                lineDash,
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

        const { yKey: itemId, yName, title, legendItemName, showInLegend } = this.options;

        return [
            {
                legendType,
                id: seriesId,
                itemId,
                legendItemName,
                seriesId,
                enabled: visible && (legendManager?.getItemEnabled({ seriesId, itemId }) ?? true),
                label: {
                    text: legendItemName ?? title ?? yName ?? this.keyName(itemId),
                },
                symbol: this.legendItemSymbol(),
                hideInLegend: showInLegend === false,
            },
        ];
    }

    protected override updatePaths(opts: { contextData: LineSeriesNodeDataContext; paths: Path[] }) {
        this.updateLinePaths(opts.paths, opts.contextData);
    }

    private updateLinePaths(paths: Path[], contextData: LineSeriesNodeDataContext) {
        const spans = contextData.strokeData.spans;
        const [lineNode] = paths;

        lineNode.path.clear();
        plotLinePathStroke(lineNode, spans);
        lineNode.markDirty('LineSeries');
    }

    protected override resetDatumAnimation(data: LineAnimationData): void {
        // Use direct reset for datum selection to bypass resetMotion callback overhead
        resetMarkerSelectionsDirect([data.datumSelection]);
    }

    protected override animateEmptyUpdateReady(animationData: LineAnimationData) {
        const { datumSelection, labelSelection, annotationSelections, contextData, paths } = animationData;
        const { animationManager } = this.ctx;

        this.updateLinePaths(paths, contextData);
        pathSwipeInAnimation(this, animationManager, ...paths);
        resetMotion([datumSelection], resetMarkerPositionFn);
        markerSwipeScaleInAnimation(
            this,
            animationManager,
            { ...this.getAnimationDrawingModes(), phase: 'initial' },
            datumSelection
        );
        seriesLabelFadeInAnimation(this, 'labels', animationManager, labelSelection);
        seriesLabelFadeInAnimation(this, 'annotations', animationManager, ...annotationSelections);
    }

    protected override animateReadyResize(animationData: LineAnimationData): void {
        const { contextData, paths } = animationData;
        this.updateLinePaths(paths, contextData);

        super.animateReadyResize(animationData);
    }

    protected override animateWaitingUpdateReady(animationData: LineAnimationData) {
        const { animationManager } = this.ctx;
        const {
            datumSelection,
            labelSelection: labelSelections,
            annotationSelections,
            contextData,
            paths,
            previousContextData,
        } = animationData;
        const [path] = paths;

        if (contextData.visible === false && previousContextData?.visible === false) return;

        this.resetDatumAnimation(animationData);
        this.resetLabelAnimation(animationData);

        const update = () => {
            this.resetPathAnimation(animationData);
            this.updateLinePaths(paths, contextData);
        };
        const skip = () => {
            animationManager.skipCurrentBatch();
            update();
        };

        if (contextData == null || previousContextData == null) {
            // Added series to existing chart case - fade in series.
            update();

            markerFadeInAnimation(this, animationManager, 'added', this.getAnimationDrawingModes(), datumSelection);
            staticFromToMotion(
                this.id,
                'path_properties',
                animationManager,
                [path],
                { opacity: 0 },
                { opacity: this.getOpacity() },
                { phase: 'add' }
            );
            seriesLabelFadeInAnimation(this, 'labels', animationManager, labelSelections);
            seriesLabelFadeInAnimation(this, 'annotations', animationManager, ...annotationSelections);
            return;
        }

        if (contextData.crossFiltering !== previousContextData.crossFiltering) {
            skip();
            return;
        }

        const fns = prepareLinePathAnimation(
            contextData,
            previousContextData,
            this.processedData?.reduced?.diff?.[this.id],
            this.getOpacity()
        );

        if (fns === undefined) {
            skip();
            return;
        } else if (fns.status === 'no-op') {
            return;
        }

        fromToMotion(this.id, 'path_properties', animationManager, [path], fns.stroke.pathProperties);

        if (fns.status === 'added') {
            this.updateLinePaths(paths, contextData);
        } else if (fns.status === 'removed') {
            this.updateLinePaths(paths, previousContextData);
        } else {
            pathMotion(this.id, 'path_update', animationManager, [path], fns.stroke.path);
        }

        if (fns.hasMotion) {
            markerFadeInAnimation(this, animationManager, undefined, this.getAnimationDrawingModes(), datumSelection);
            seriesLabelFadeInAnimation(this, 'labels', animationManager, labelSelections);
            seriesLabelFadeInAnimation(this, 'annotations', animationManager, ...annotationSelections);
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
            onComplete: () => this.updateLinePaths(paths, contextData),
        });
    }

    protected isLabelEnabled() {
        return this.options.label.enabled;
    }

    override getBandScalePadding() {
        return { inner: 1, outer: 0.1 };
    }

    protected nodeFactory() {
        return new Marker<LineNodeDatum>();
    }

    private stylerSourceCache: Array<LineStylerSources | undefined> = new Array(STYLE_STATE_COUNT);
    private stylerSourceGeneration = -1;
    private stylerSourceOptions: unknown;

    /**
     * The series styler result in a state, and the marker keys it returned and derived, so that its other resolved
     * defaults stay below what an item derives. Each state resolves once, until the options or callback results change.
     */
    private stylerSources(highlightState: HighlightState | undefined): LineStylerSources | undefined {
        const { options } = this;
        const { styler } = options;
        if (styler == null) return;
        const { viewGeneration } = this.ctx.optionsGraphService;
        if (this.stylerSourceGeneration !== viewGeneration || this.stylerSourceOptions !== options) {
            this.stylerSourceCache = new Array(STYLE_STATE_COUNT);
            this.stylerSourceGeneration = viewGeneration;
            this.stylerSourceOptions = options;
        }
        const selectionState = this.getDataSelectionState(undefined);
        const candidateState = this.getDataCandidacyState(undefined);
        const key = styleStateIndex(highlightState ?? HighlightState.None, selectionState, candidateState);
        let sources = this.stylerSourceCache[key];
        if (sources === undefined) {
            const stylerParams = this.makeStylerParams(highlightState, selectionState, candidateState);
            const cbResult = this.cachedCallWithContext(styler, stylerParams) ?? {};
            // resolvePartial has already resolved any colour refs returned by the styler.
            const result: NormalisedLineSeriesStylerResult | undefined = this.ctx.optionsGraphService.resolvePartial(
                ['series', `${this.declarationOrder}`],
                cbResult,
                { pick: false }
            );
            const returnedMarker = isPlainObject(cbResult.marker) ? cbResult.marker : {};
            sources = {
                result: result ?? {},
                marker: splitItemResult(returnedMarker, result?.marker ?? {}, MARKER_STYLE_KEYS, options.marker),
            };
            this.stylerSourceCache[key] = sources;
        }
        return sources;
    }

    public getStyle(
        highlightState: HighlightState | undefined,
        dependents?: PlainObject
    ): Required<NormalisedLineSeriesStylerResult> & { marker: Required<NormalisedSeriesMarkerStyle> } {
        const { marker, lineDash, lineDashOffset, stroke, strokeOpacity, strokeWidth } = this.options;
        const { size, shape, fill = 'transparent', fillOpacity } = marker;
        const sources = this.stylerSources(highlightState);
        const stylerResult: NormalisedLineSeriesStylerResult = sources?.result ?? {};
        const styled: Partial<NormalisedSeriesMarkerStyle> = sources?.marker?.overrides ?? {};
        const derived: Partial<NormalisedSeriesMarkerStyle> | undefined = sources?.marker?.dependents;
        return {
            lineDash: stylerResult.lineDash ?? lineDash,
            lineDashOffset: stylerResult.lineDashOffset ?? lineDashOffset,
            stroke: stylerResult.stroke ?? stroke,
            strokeOpacity: stylerResult.strokeOpacity ?? strokeOpacity,
            strokeWidth: stylerResult.strokeWidth ?? strokeWidth,
            marker: {
                fill: styled.fill ?? dependents?.fill ?? derived?.fill ?? fill,
                fillOpacity: styled.fillOpacity ?? dependents?.fillOpacity ?? derived?.fillOpacity ?? fillOpacity,
                shape: styled.shape ?? dependents?.shape ?? derived?.shape ?? shape,
                size: styled.size ?? dependents?.size ?? derived?.size ?? size,
                lineDash: styled.lineDash ?? dependents?.lineDash ?? derived?.lineDash ?? marker.lineDash ?? lineDash,
                lineDashOffset:
                    styled.lineDashOffset ??
                    dependents?.lineDashOffset ??
                    derived?.lineDashOffset ??
                    marker.lineDashOffset ??
                    lineDashOffset,
                stroke: styled.stroke ?? dependents?.stroke ?? derived?.stroke ?? marker.stroke ?? stroke,
                strokeOpacity:
                    styled.strokeOpacity ??
                    dependents?.strokeOpacity ??
                    derived?.strokeOpacity ??
                    marker.strokeOpacity ??
                    strokeOpacity,
                strokeWidth:
                    styled.strokeWidth ??
                    dependents?.strokeWidth ??
                    derived?.strokeWidth ??
                    marker.strokeWidth ??
                    strokeWidth,
            } satisfies RequireOptional<NormalisedSeriesMarkerStyle>,
        } satisfies RequireOptional<NormalisedLineSeriesStylerResult>;
    }

    private readonly markerView = this.createMarkerView();

    private createMarkerView() {
        const series = this;
        return this.ctx.optionsGraphService.styleView<LineMarkerStyle>({
            get options() {
                return series.options;
            },
            get optionsPath() {
                return ['series', `${series.declarationOrder}`, 'marker'];
            },
            get styleOptions() {
                return series.options.marker as PlainObject;
            },
            styleKeys: MARKER_STYLE_KEYS,
            baseStyle: (highlightState, _selectionState, _candidateState, _applyStyler, dependents) =>
                series.getStyle(highlightState, dependents).marker,
            merge: mergeMarkerLayers,
            stylerParams: (highlightState, selectionState, candidateState) =>
                series.makeStylerParams(highlightState, selectionState, candidateState),
            series,
        });
    }

    public getFormattedMarkerStyle(datum: LineNodeDatum) {
        const stylerStyle = this.getStyle(undefined);
        const params = this.makeItemStylerParams(
            this.dataModel!,
            this.processedData!,
            datum.datumIndex,
            stylerStyle.marker
        );

        return this.getMarkerStyle(this.options.marker, datum, params, { isHighlight: true }, undefined, stylerStyle);
    }

    protected computeFocusBounds(opts: PickFocusInputs): BBox | undefined {
        return computeLineAreaFocusBounds(this, opts);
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
