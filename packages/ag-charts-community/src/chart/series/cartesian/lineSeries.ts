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
    HIDDEN_MARKER_STYLE,
    PointerEvents,
    extent,
    markerRebuildNeeded,
    mergeDefaults,
    placedLabelFit,
    toNumber,
} from 'ag-charts-core';
import {
    type AgDrawingMode,
    type AgLineSeriesLabelFormatterParams,
    type AgLineSeriesStylerParams,
} from 'ag-charts-types';

import type { ChartRegistry } from '../../../module/moduleContext';
import { fromToMotion, staticFromToMotion } from '../../../motion/fromToMotion';
import { pathMotion } from '../../../motion/pathMotion';
import { resetMotion } from '../../../motion/resetMotion';
import type { ChartAxis } from '../../chartAxis';
import type { DataController } from '../../data/dataController';
import type { DataModelOptions, DatumPropertyDefinition, ProcessedData } from '../../data/dataModel';
import { extendDomainToZero, fixNumericExtent } from '../../data/dataModel';
import { animationValidation, diff, keyProperty, valueProperty } from '../../data/processors';
import { withOverlayLabelObstacles } from '../../labelUtil';
import type { CategoryLegendDatum, ChartLegendType } from '../../legend/legendDatum';
import { type LegendSymbolOptions } from '../../legend/legendSymbol';
import { Marker } from '../../marker/marker';
import { type TooltipContent } from '../../tooltip/tooltip';
import { AggregationManager } from '../aggregationManager';
import { type BucketLookupFeature, BucketLookupManager } from '../bucketLookupFeature';
import type { PickFocusInputs } from '../pickTypes';
import { SeriesNodePickMode } from '../pickTypes';
import { resetLabelFn, seriesLabelFadeInAnimation } from '../seriesLabelUtil';
import { markerDiameter } from '../seriesMarker';
import { toHighlightString, toSelectionString } from '../seriesProperties';
import { HighlightState, SelectionState } from '../seriesTypes';
import { DEFAULT_CARTESIAN_DIRECTION_KEYS, DEFAULT_CARTESIAN_DIRECTION_NAMES } from './cartesianSeries';
import type { CartesianAnimationDataOf } from './cartesianSeriesTypes';
import {
    type LineSeriesDataAggregationFilter,
    aggregateLineDataFromDataModel,
    aggregateLineDataFromDataModelPartial,
} from './lineAggregation';
import { aggregateSeriesData } from './lineAreaAggregation';
import {
    createLineAreaMarkerView,
    itemStylerParams,
    lineAreaLegendData,
    lineAreaMarkerPass,
    lineAreaTooltipContent,
    markerCoordinateRange,
    resolveItemStylerInputs,
    stackedValueProperties,
    updateLineAreaMarkerSelection,
} from './lineAreaSeriesUtil';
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

export class LineSeries extends PlacedLabelCartesianSeries<LineSeriesTypes> {
    static override readonly className = 'LineSeries';
    static readonly type = 'line' as const;

    protected override readonly extendsRangeOnAppend = true;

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

        props.push(...stackedValueProperties(groupIndex, yKey, yScaleType, common, stacked, normalizedTo));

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

        this.aggregationManager.markStale(processedData.input.count);
        if (processedData.type === 'ungrouped') {
            aggregateSeriesData(
                this,
                this.aggregationManager,
                aggregateLineDataFromDataModel,
                aggregateLineDataFromDataModelPartial,
                this.axes[ChartAxisDirection.X],
                dataModel,
                processedData,
                this.yCumulativeKey(processedData)
            );
        }

        this.animationState.transition('updateData');
    }

    private yValueKey() {
        return this.isNormalized() ? 'yValue' : 'yValueRaw';
    }

    private yCumulativeKey(processData: ProcessedData<any>) {
        return processData.type === 'grouped' ? 'yValueCumulative' : this.yValueKey();
    }

    override xCoordinateRange(xValue: any, pixelSize: number): [number, number] {
        const x = this.axes[ChartAxisDirection.X]!.scale.convert(xValue);
        return markerCoordinateRange(this.options.marker, x, pixelSize);
    }

    override yCoordinateRange(yValues: any[], pixelSize: number): [number, number] {
        const y = this.axes[ChartAxisDirection.Y]!.scale.convert(yValues[0]);
        return markerCoordinateRange(this.options.marker, y, pixelSize);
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
            ...labelContext,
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
            styles: getMarkerStyles(this, this.markerView),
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
        // Under `selectedOnly` only the cross-filter-selected datums have a full-size marker, so the rest fall back to markerless picking.
        this.markerNodesPickable =
            markerDrawMode.needsNodeData && !markerDrawMode.hideWithSize0 && !markerDrawMode.selectedOnly;
    }

    protected override updateDatumSelection(opts: {
        nodeData: LineNodeDatum[];
        datumSelection: Selection<LineNodeDatum, Marker<LineNodeDatum>>;
    }) {
        const { datumSelection, nodeData } = opts;
        const { markerDrawMode, markerDirty } = this;
        return updateLineAreaMarkerSelection(
            datumSelection,
            nodeData,
            markerDrawMode,
            markerDirty,
            this.processedData!
        );
    }

    private itemStylerInputs() {
        const { dataModel, processedData } = this;
        if (!dataModel || !processedData) return;
        return resolveItemStylerInputs(this, 'value', this.yCumulativeKey(processedData), dataModel, processedData);
    }

    private markerPass() {
        const { marker } = this.options;
        const inputs = marker.itemStyler == null ? undefined : this.itemStylerInputs();
        return lineAreaMarkerPass(marker, this.markerView, this.markerDrawMode, inputs);
    }

    declare protected readonly restingStyles: RestingItemStyles<LineNodeDatum, NormalisedSeriesMarkerStyle>;

    protected override updateDatumStyles(opts: {
        datumSelection: Selection<LineNodeDatum, Marker<LineNodeDatum>>;
        isHighlight: boolean;
    }) {
        const { datumSelection, isHighlight } = opts;
        const { ctx, opts: passOpts } = this.markerPass();
        const atRest = this.drawsAtRest(isHighlight) ? this.restingStyles : undefined;
        this.runMarkerStylePass(datumSelection, isHighlight, ctx, passOpts, atRest);
    }

    protected override itemStyleResolver() {
        const { ctx, opts } = this.markerPass();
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
        const { contextNodeData } = this;
        if (!contextNodeData) {
            return;
        }
        const { hideWithSize0, selectedOnly = false } = this.markerDrawMode;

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
            marker: this.ownMarkerStyle(undefined, undefined, marker),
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

    protected override makeLabelFormatterParams(): AgLineSeriesLabelFormatterParams {
        const { xKey, xName, yKey, yName, legendItemName } = this.options;
        return { xKey, xName, yKey, yName, legendItemName } satisfies RequireOptional<AgLineSeriesLabelFormatterParams>;
    }

    override getTooltipContent(datumIndex: number): TooltipContent | undefined {
        const inputs = this.itemStylerInputs();
        if (!inputs) return;

        const datum = this.processedData?.dataSources.get(this.id)?.data?.[datumIndex];
        return lineAreaTooltipContent(this, inputs, datum, datumIndex, {
            fallbackLabel: this.keyName(this.options.yKey),
            axisText: (axis, value, key, allowNull) =>
                this.getAxisValueText(axis, 'tooltip', value, datum, key, this.options.legendItemName, allowNull),
            format: (content, params) => this.formatTooltipWithContext(this.options.tooltip, content, params),
            symbol: () => this.legendItemSymbol(),
            itemStyle: (params) =>
                this.markerItemStyle(this.markerView, this.options.marker, datumIndex, datum, false, params),
            moduleParams: () => this.getModuleTooltipParams(),
        });
    }

    private legendItemSymbol(): LegendSymbolOptions {
        const { stroke, strokeOpacity, strokeWidth, lineDash, marker } = this.getStyle(undefined);

        return {
            marker: {
                ...marker,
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
        const { yKey, yName, title, legendItemName } = this.options;
        const text = legendItemName ?? title ?? yName ?? this.keyName(yKey);
        return lineAreaLegendData(this, legendType, text, () => this.legendItemSymbol());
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

    public getStyle(
        highlightState: HighlightState | undefined,
        dependents?: PlainObject
    ): Required<NormalisedLineSeriesStylerResult> & { marker: Required<NormalisedSeriesMarkerStyle> } {
        const { marker, lineDash, lineDashOffset, stroke, strokeOpacity, strokeWidth } = this.options;
        const sources = this.markerView.styler(
            highlightState ?? HighlightState.None,
            this.getDataSelectionState(undefined),
            this.getDataCandidacyState(undefined)
        );
        const stylerResult: NormalisedLineSeriesStylerResult = sources?.result ?? {};
        return {
            lineDash: stylerResult.lineDash ?? lineDash,
            lineDashOffset: stylerResult.lineDashOffset ?? lineDashOffset,
            stroke: stylerResult.stroke ?? stroke,
            strokeOpacity: stylerResult.strokeOpacity ?? strokeOpacity,
            strokeWidth: stylerResult.strokeWidth ?? strokeWidth,
            marker: this.ownMarkerStyle(sources, dependents, marker),
        } satisfies RequireOptional<NormalisedLineSeriesStylerResult>;
    }

    private readonly markerView = createLineAreaMarkerView(this);

    public getFormattedMarkerStyle(datum: LineNodeDatum) {
        const params = itemStylerParams(this, this.itemStylerInputs()!, datum.datumIndex);
        return this.markerItemStyle(this.markerView, this.options.marker, datum.datumIndex, datum.datum, true, params, {
            size: datum.point.size,
        });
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
