import type {
    DeepPartial,
    DomainWithMetadata,
    DynamicContext,
    InternalAgColorType,
    NormalisedAreaSeriesOptions,
    NormalisedAreaSeriesOwnOptions,
    NormalisedAreaSeriesStylerResult,
    NormalisedColorType,
    NormalisedSeriesMarkerStyle,
    PlainObject,
    Point,
    RequireOptional,
    RestingItemStyles,
    SegmentedPath,
    Selection,
    Writeable,
    ZIndex,
} from 'ag-charts-core';
import {
    AGGREGATION_INDEX_Y_MAX,
    BBox,
    ChartAxisDirection,
    DEFAULT_MARKERLESS_LABEL_GAP,
    Group,
    HIDDEN_MARKER_STYLE,
    Path,
    PointerEvents,
    SeriesContentZIndexMap,
    SeriesZIndexMap,
    clipSpanX,
    extent,
    isContinuous,
    isDefined,
    markerRebuildNeeded,
    maxValue,
    mergeDefaults,
    minValue,
    placedLabelFit,
    spanRange,
    toNumber,
} from 'ag-charts-core';
import {
    type AgAreaSeriesLabelFormatterParams,
    type AgAreaSeriesStylerParams,
    type AgDrawingMode,
    type AgNumericValue,
    type NormalisedCallbackParams,
} from 'ag-charts-types';

import type { ChartRegistry } from '../../../module/moduleContext';
import { fromToMotion } from '../../../motion/fromToMotion';
import { pathMotion } from '../../../motion/pathMotion';
import { resetMotion } from '../../../motion/resetMotion';
import type { ChartAxis } from '../../chartAxis';
import { addAccumulated } from '../../data/aggregateFunctions';
import type { DataController } from '../../data/dataController';
import type { DatumPropertyDefinition, ProcessedData } from '../../data/dataModel';
import { extendDomainToZero, fixNumericExtent } from '../../data/dataModel';
import type { PropertyDefinition } from '../../data/dataModelTypes';
import { animationValidation, keyProperty, valueProperty } from '../../data/processors';
import type { CategoryLegendDatum, ChartLegendType } from '../../legend/legendDatum';
import type { LegendSymbolOptions } from '../../legend/legendSymbol';
import { Marker } from '../../marker/marker';
import { type TooltipContent } from '../../tooltip/tooltip';
import { AggregationManager } from '../aggregationManager';
import { type BucketLookupFeature, BucketLookupManager } from '../bucketLookupFeature';
import type { PickFocusInputs } from '../pickTypes';
import { SeriesNodePickMode } from '../pickTypes';
import { resetLabelFn, seriesLabelFadeInAnimation } from '../seriesLabelUtil';
import { toHighlightString, toSelectionString } from '../seriesProperties';
import { HighlightState, SelectionState } from '../seriesTypes';
import { visibleRangeIndices } from '../util';
import {
    type AreaSeriesDataAggregationFilter,
    aggregateAreaDataFromDataModel,
    aggregateAreaDataFromDataModelPartial,
} from './areaAggregation';
import {
    type AreaSeriesNodeDataContext,
    type LabelSelectionDatum,
    type MarkerSelectionDatum,
    plotAreaPathFill,
    prepareAreaPathAnimation,
} from './areaUtil';
import {
    DEFAULT_CARTESIAN_DIRECTION_KEYS,
    DEFAULT_CARTESIAN_DIRECTION_NAMES,
    RENDER_TO_OFFSCREEN_CANVAS_THRESHOLD,
} from './cartesianSeries';
import type { CartesianAnimationDataOf, CartesianMarkerLikeContext } from './cartesianSeriesTypes';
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
import { type LinePathSpan, type LineSpanPointDatum, interpolatePoints, plotLinePathStroke } from './lineUtil';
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
import { buildResetPathFn, pathFadeInAnimation, pathSwipeInAnimation, updateClipPath } from './pathUtil';
import {
    PlacedLabelCartesianSeries,
    type PlacedLabelContext,
    type PlacedLabelSeriesTypes,
} from './placedLabelCartesianSeries';
import { calculateSegments } from './util';

type AreaAnimationData = CartesianAnimationDataOf<AreaSeriesTypes>;

type AreaStylerResult = NormalisedAreaSeriesStylerResult & { marker?: { enabled?: boolean } };

interface StackRange {
    // Kept raw (possibly bigint) so a stack beyond Number.MAX_VALUE positions proportionally via yScale.convert().
    leading: AgNumericValue;
    trailing: AgNumericValue;
    dataValid: boolean;
    breakBefore: boolean;
}

interface AreaSeriesStackContext {
    stack: StackRange[];
    fillSpans: LinePathSpan[];
    strokeSpans: LinePathSpan[];
}

/** Context object caching expensive lookups for createNodeData(). */
interface AreaSeriesCreateNodeDatumContext
    extends CartesianMarkerLikeContext<MarkerSelectionDatum>, PlacedLabelContext {
    // Override yKey to be required (base interface has it optional)
    readonly yKey: string;

    // Additional data arrays specific to area series
    readonly yRawValues: AgNumericValue[];
    readonly yCumulativeValues: AgNumericValue[];
    readonly crossFilterSelectedValues: boolean[] | undefined;
    readonly invalidData: boolean[] | undefined;

    // Aggregation
    readonly indices: Uint32Array | undefined;

    // Pre-computed flags
    readonly isContinuousY: boolean;
    readonly labelsEnabled: boolean;
    readonly normalizedTo: number | undefined;

    // Property caches (in addition to base xKey, yKey, xName, yName)
    readonly legendItemName: string | undefined;
    readonly markerSize: number;
    /** Marker size the label solver avoids: zero when markers are not drawn. */
    readonly labelMarkerSize: number;
    readonly markerFill: InternalAgColorType | undefined;
    readonly markerStroke: string | undefined;
    readonly markerStrokeWidth: number;
    readonly yDomain: any[];

    // Mutable state (in addition to nodes, nodeIndex from base)
    labelData: LabelSelectionDatum[];
}

/**
 * Scratch object for marker/label datum creation.
 * Pre-allocated once and mutated in loops to avoid GC pressure.
 */
interface AreaNodeDatumScratch {
    datum: any;
    xDatum: any;
    yDatum: any;
    yCumulative: AgNumericValue;
    crossFilterSelected: boolean | undefined;
    x: number;
    y: number;
    validPoint: boolean;
}

/**
 * Consolidated type interface for AreaSeries.
 * Defines all type parameters in one place for the series.
 */
interface AreaSeriesTypes extends PlacedLabelSeriesTypes {
    readonly node: Marker<MarkerSelectionDatum>;
    readonly options: NormalisedAreaSeriesOwnOptions;
    readonly datum: MarkerSelectionDatum;
    readonly label: LabelSelectionDatum;
    readonly labelParams: AgAreaSeriesLabelFormatterParams;
    readonly context: AreaSeriesNodeDataContext;
    readonly stackContext: AreaSeriesStackContext;
    readonly createNodeDataContext: AreaSeriesCreateNodeDatumContext;
}

/** The rows of one aggregated draw, and what converts them to points. Created once per draw, not per bucket. */
interface AggregatedRows {
    invalidData: ReadonlyArray<boolean> | undefined;
    xValues: any[];
    yValues: any[];
    indices: Uint32Array;
    xScale: ChartAxis['scale'];
    yScale: ChartAxis['scale'];
    xOffset: number;
}

function createRowPoint(rows: AggregatedRows, datumIndex: number): Point {
    return {
        x: rows.xScale.convert(rows.xValues[datumIndex]) + rows.xOffset,
        y: rows.yScale.convert(rows.yValues[datumIndex]),
    };
}

function isInvalidDatum(invalidData: ReadonlyArray<boolean> | undefined, yValues: any[], datumIndex: number): boolean {
    // isContinuous accepts any bigint; Number.isFinite rejects every bigint (it never coerces them).
    return invalidData?.[datumIndex] === true || !isContinuous(yValues[datumIndex]);
}

function pushSpanPoints(points: Point[], span: LinePathSpan['span']): void {
    const [start, end] = spanRange(span);
    points.push(start);
    if (span.type === 'multi-line') points.push(...span.midPoints);
    points.push(end);
}

/**
 * Joins pieces of a bucket into one span that follows `base` wherever there is no piece, so that nothing is filled
 * there. A stacked series above uses it as its own base, which needs exactly one span per bucket.
 */
function joinPiecesAlongBase(pieces: LinePathSpan[], base: LinePathSpan): LinePathSpan {
    const [baseStart, baseEnd] = spanRange(base.span);
    const midPoints: Point[] = [];

    let x = baseStart.x;
    for (const { span } of pieces) {
        const [start, end] = spanRange(span);
        pushSpanPoints(midPoints, clipSpanX(base.span, x, start.x));
        pushSpanPoints(midPoints, span);
        x = end.x;
    }
    pushSpanPoints(midPoints, clipSpanX(base.span, x, baseEnd.x));

    return {
        ...base,
        span: {
            type: 'multi-line',
            moveTo: false,
            x0: baseStart.x,
            y0: baseStart.y,
            x1: baseEnd.x,
            y1: baseEnd.y,
            midPoints,
        },
    };
}

export class AreaSeries extends PlacedLabelCartesianSeries<AreaSeriesTypes> {
    static override readonly className = 'AreaSeries';
    static readonly type = 'area' as const;

    private markerDirty = true;

    protected override syncOptionDerivedState(optionsDiff: DeepPartial<NormalisedAreaSeriesOptions> | undefined) {
        if (optionsDiff == null || markerRebuildNeeded(optionsDiff.marker)) {
            this.markerDirty = true;
        }
    }

    override createNodeParams(datum: MarkerSelectionDatum) {
        return {
            ...super.createNodeParams(datum),
            xKey: this.options.xKey,
            yKey: this.options.yKey,
        };
    }

    override connectsToYAxis = true;

    private readonly aggregationManager = new AggregationManager<AreaSeriesDataAggregationFilter>();
    public nodeDatumContext: AreaSeriesCreateNodeDatumContext | undefined = undefined;
    private markerDrawMode: MarkerDrawMode = { needsNodeData: false, hideWithSize0: false };
    private markerNodesPickable = true;

    protected override hasPickableNodeShapes(): boolean {
        return this.markerNodesPickable;
    }

    readonly backgroundGroup = new Group({
        name: `${this.id}-background`,
        zIndex: SeriesZIndexMap.BACKGROUND,
        batchShadows: 'shared',
    });

    override get pickModeAxis() {
        return 'main' as const;
    }

    constructor(moduleCtx: DynamicContext<ChartRegistry>) {
        super({
            moduleCtx,
            propertyKeys: DEFAULT_CARTESIAN_DIRECTION_KEYS,
            propertyNames: DEFAULT_CARTESIAN_DIRECTION_NAMES,
            categoryKey: 'xValue',
            pathsPerSeries: ['fill', 'stroke'],
            pathsZIndexSubOrderOffset: [0, 1000],
            datumSelectionGarbageCollection: false,
            segmentedDataNodes: false,
            usesPlacedLabels: true,
            pickModes: [SeriesNodePickMode.AXIS_ALIGNED, SeriesNodePickMode.EXACT_SHAPE_MATCH],
            animationResetFns: {
                path: buildResetPathFn({ getVisible: () => this.visible, getOpacity: () => this.getOpacity() }),
                label: resetLabelFn,
                datum: (node, datum) => ({ ...resetMarkerFn(node), ...resetMarkerPositionFn(node, datum) }),
            },
            clipFocusBox: false,
        });
    }

    override renderToOffscreenCanvas(): boolean {
        const hasMarkers = (this.contextNodeData?.nodeData?.length ?? 0) > 0;
        return (
            super.renderToOffscreenCanvas() ||
            (hasMarkers && this.getDrawingMode(false) === 'cutout') ||
            (this.contextNodeData != null &&
                (this.contextNodeData.fillData.spans.length > RENDER_TO_OFFSCREEN_CANVAS_THRESHOLD ||
                    this.contextNodeData.strokeData.spans.length > RENDER_TO_OFFSCREEN_CANVAS_THRESHOLD))
        );
    }

    override attachSeries(seriesContentNode: Group, seriesNode: Group, annotationNode: Group | undefined): void {
        super.attachSeries(seriesContentNode, seriesNode, annotationNode);

        seriesContentNode.appendChild(this.backgroundGroup);
    }

    override getRenderGroups() {
        return [...super.getRenderGroups(), this.backgroundGroup];
    }

    override detachSeries(
        seriesContentNode: Group | undefined,
        seriesNode: Group,
        annotationNode: Group | undefined
    ): void {
        super.detachSeries(seriesContentNode, seriesNode, annotationNode);

        this.backgroundGroup.remove();
    }

    protected override attachPaths([fill, stroke]: Path[]) {
        this.backgroundGroup.appendChild(fill);

        this.contentGroup.appendChild(stroke);
        stroke.zIndex = -1;
    }

    protected override detachPaths([fill, stroke]: Path[]) {
        fill.remove();

        stroke.remove();
    }

    private isStacked() {
        const stackCount = this.seriesGrouping?.stackCount ?? 1;
        return stackCount > 1;
    }

    private isNormalized() {
        return this.options.normalizedTo != null;
    }

    private _isStacked: boolean | undefined = undefined;
    override setSeriesIndex(index: number) {
        const isStacked = this.isStacked();
        const isStackedChanged = isStacked === this._isStacked;
        this._isStacked = isStackedChanged;

        return super.setSeriesIndex(index, isStackedChanged);
    }

    protected override contentZIndex(zIndex: number): ZIndex {
        if (this.isStacked()) return [SeriesZIndexMap.ANY_CONTENT, zIndex, SeriesContentZIndexMap.FOREGROUND];
        return [SeriesZIndexMap.ANY_CONTENT, zIndex, SeriesContentZIndexMap.FOREGROUND, 1];
    }

    override setZIndex(zIndex: number) {
        super.setZIndex(zIndex);

        if (this.isStacked()) {
            this.backgroundGroup.zIndex = [SeriesZIndexMap.BACKGROUND, zIndex];
        } else {
            this.backgroundGroup.zIndex = [SeriesZIndexMap.ANY_CONTENT, zIndex, SeriesContentZIndexMap.FOREGROUND, 0];
        }
    }

    override async processData(dataController: DataController) {
        if (this.data == null) return;

        const { data, visible, seriesGrouping: { groupIndex = this.id, stackCount = 1 } = {} } = this;
        const { xKey, yKey, selectedKey, connectMissingData, normalizedTo } = this.options;
        const animationEnabled = !this.ctx.animationManager.isSkipped();

        const xScale = this.axes[ChartAxisDirection.X]?.scale;
        const yScale = this.axes[ChartAxisDirection.Y]?.scale;
        const { xScaleType, yScaleType } = this.getScaleInformation({ xScale, yScale });
        const stacked = stackCount > 1 || normalizedTo != null;

        const common: Partial<DatumPropertyDefinition<unknown>> = { invalidValue: null };
        if ((isDefined(normalizedTo) || connectMissingData) && stackCount > 1) {
            common.invalidValue = 0;
        }
        if (!visible) {
            common.forceValue = 0;
        }

        const allowNullKey = this.options.allowNullKeys ?? false;
        const props: PropertyDefinition<any, any>[] = [
            keyProperty(xKey, xScaleType, { id: 'xValue', allowNullKey }),
            valueProperty(yKey, yScaleType, { id: `yValueRaw`, ...common }),
            ...(selectedKey == null ? [] : [valueProperty(selectedKey, 'category', { id: 'selectedRaw' })]),
        ];

        props.push(...stackedValueProperties(groupIndex, yKey, yScaleType, common, stacked, normalizedTo));
        if (animationEnabled) {
            props.push(animationValidation());
        }

        const { dataModel, processedData } = await this.requestDataModel<any>(dataController, data, {
            props,
            groupByKeys: stacked,
            groupByData: !stacked,
        });

        this.aggregationManager.markStale(processedData.input.count);
        aggregateSeriesData(
            this,
            this.aggregationManager,
            aggregateAreaDataFromDataModel,
            aggregateAreaDataFromDataModelPartial,
            this.axes[ChartAxisDirection.X],
            dataModel,
            processedData,
            this.yCumulativeKey(processedData)
        );

        this.animationState.transition('updateData');
    }

    override xCoordinateRange(xValue: any, pixelSize: number): [number, number] {
        const x = this.axes[ChartAxisDirection.X]!.scale.convert(xValue);
        return markerCoordinateRange(this.options.marker, x, pixelSize);
    }

    override yCoordinateRange(yValues: any[], pixelSize: number): [number, number] {
        const y = this.axes[ChartAxisDirection.Y]!.scale.convert(yValues[0]);
        return markerCoordinateRange(this.options.marker, y, pixelSize);
    }

    private yValueKey() {
        return this.isNormalized() ? 'yValue' : 'yValueRaw';
    }

    private yCumulativeKey(processData: ProcessedData<any>) {
        return processData.type === 'grouped' ? 'yValueCumulative' : this.yValueKey();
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
            const keyDef = dataModel.resolveProcessedDataDefById(this, `xValue`);
            const keys = dataModel.getDomain(this, `xValue`, 'key', processedData);
            if (keyDef?.def.type === 'key' && keyDef.def.valueType === 'category') {
                return keys;
            }

            return { domain: fixNumericExtent(extent(keys.domain)) };
        }

        const yExtent = this.domainForClippedRange(
            ChartAxisDirection.Y,
            [this.yCumulativeKey(processedData)],
            'xValue'
        );

        if (yAxis?.scale.type === 'number') {
            return { domain: fixNumericExtent(extendDomainToZero(yExtent)) };
        } else {
            return { domain: fixNumericExtent(yExtent) };
        }
    }

    override getSeriesRange(_direction: ChartAxisDirection, visibleRange: [any, any]): [number, number] {
        const [y0, y1] = this.domainForVisibleRange(
            ChartAxisDirection.Y,
            [this.yCumulativeKey(this.processedData!)],
            'xValue',
            visibleRange
        );
        // domainForVisibleRange may yield a bigint; minValue/maxValue avoid the Math.min/max throw, toNumber narrows once.
        return [toNumber(minValue(y0, 0)), toNumber(maxValue(y1, 0))];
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
            domainKey: 'key',
            canonicalExtremaSlots: [AGGREGATION_INDEX_Y_MAX],
        });
    }

    private fillSpans: LinePathSpan[] = [];
    private phantomSpans: LinePathSpan[] = [];
    private strokeSpans: LinePathSpan[] = [];

    private stackAggregatedData(aggregation: AreaSeriesDataAggregationFilter): AreaSeriesStackContext | undefined {
        const { indices, metaIndices } = aggregation;
        const { visible, axes, dataModel, processedData, seriesBelowStackContext } = this;
        const xAxis = axes[ChartAxisDirection.X];
        const yAxis = axes[ChartAxisDirection.Y];

        if (!visible) {
            // The aggregation won't have valid indices, so we can't work out these spans
            // But setting these spans is only useful for animation - which is disabled anyway
            this.phantomSpans = [];
            this.fillSpans = [];
            this.strokeSpans = [];
            return seriesBelowStackContext;
        }

        if (xAxis == null || yAxis == null || dataModel == null || processedData == null) return;

        const { scale: xScale } = xAxis;
        const { scale: yScale } = yAxis;

        const xOffset = (xScale.bandwidth ?? 0) / 2;
        const connectMissingData = !this.isStacked() && this.options.connectMissingData;
        const invalidData = processedData.invalidData?.get(this.id);

        const xValues = dataModel.resolveKeysById(this, 'xValue', processedData);
        const yValues = dataModel.resolveColumnById(
            this,
            this.yCumulativeKey(processedData),
            processedData,
            'mixed-numeric'
        );

        let [m0, m1] = visibleRangeIndices(1, metaIndices.length - 1, xAxis.range, (metaIndex) => {
            const startIndex = metaIndices[metaIndex];
            const endIndex = metaIndices[metaIndex + 1];

            const startDatumIndex = indices[startIndex];
            const endDatumIndex = indices[endIndex];

            const xValue0 = xValues[startDatumIndex];
            const xValue1 = xValues[endDatumIndex];

            const { 0: x0 } = this.xCoordinateRange(xValue0, 0);
            const { 1: x1 } = this.xCoordinateRange(xValue1, 0);

            return [x0, x1];
        });
        m0 = Math.max(m0 - 1, 0);
        m1 = Math.min(m1 + 1, metaIndices.length - 1);

        let phantomSpans: LinePathSpan[] = [];
        if (seriesBelowStackContext?.fillSpans) {
            phantomSpans = seriesBelowStackContext?.fillSpans;
        } else {
            const baselineY = yScale.convert(0);
            // Each bucket ends on the datum that starts the next, so its x is carried over rather than converted twice.
            let nextX0 = 0;
            for (let metaIndex = m0; metaIndex < m1; metaIndex += 1) {
                const startIndex = metaIndices[metaIndex];
                const endIndex = metaIndices[metaIndex + 1];

                const startDatumIndex = indices[startIndex];
                const endDatumIndex = indices[endIndex];

                const xValue0 = xValues[startDatumIndex];
                const xValue1 = xValues[endDatumIndex];

                const x0 = metaIndex === m0 ? xScale.convert(xValue0) + xOffset : nextX0;
                nextX0 = xScale.convert(xValue1) + xOffset;

                const span: LinePathSpan['span'] = {
                    type: 'linear',
                    moveTo: false,
                    x0,
                    y0: baselineY,
                    x1: nextX0,
                    y1: baselineY,
                };

                phantomSpans.push({
                    span,
                    xValue0,
                    xValue1,
                    yValue0: 0,
                    yValue1: 0,
                });
            }
        }
        this.phantomSpans = phantomSpans;

        const fillSpans: LinePathSpan[] = [];
        const strokeSpans: LinePathSpan[] = [];
        const rows: AggregatedRows = { invalidData, xValues, yValues, indices, xScale, yScale, xOffset };
        // Neighbouring rows are neighbours on the chart when they are sorted, or on a category axis, which keeps row order.
        const canSplit = xScale.type === 'category' || this.sortOrder('xValue') != null;
        let phantomIndex = 0;
        // The last datum of a bucket is also the first of the next, so keep its converted position to use it twice.
        let carriedDatumIndex = -1;
        let carriedX = 0;
        let carriedY = 0;
        for (let metaIndex = m0; metaIndex < m1; metaIndex += 1) {
            const startIndex = metaIndices[metaIndex];
            const endIndex = metaIndices[metaIndex + 1];

            const startDatumIndex = indices[startIndex];
            const endDatumIndex = indices[endIndex];

            const spanInvalid =
                !connectMissingData &&
                this.hasInvalidDatumsInRange(invalidData, yValues, startDatumIndex, endDatumIndex);

            const phantomSpanDatum = phantomSpans[phantomIndex++];
            if (spanInvalid) {
                const pieces = canSplit ? this.createUnbrokenPieces(rows, startIndex, endIndex) : undefined;
                if (pieces == null || pieces.length === 0) {
                    fillSpans.push(phantomSpanDatum);
                    strokeSpans.push(phantomSpanDatum);
                } else {
                    fillSpans.push(joinPiecesAlongBase(pieces, phantomSpanDatum));
                    strokeSpans.push(...pieces);
                }
                continue;
            }

            // Only the end points and the interior points are needed, so track the end points in locals
            // and emit each interior point as it is passed rather than staging a wrapper per point.
            let validCount = 0;
            let xDatum0: any;
            let yDatum0: any;
            let x0 = 0;
            let y0 = 0;
            let xDatum1: any;
            let yDatum1: any;
            let x1 = 0;
            let y1 = 0;
            let datumIndex1 = -1;
            let midPoints: Point[] | undefined;
            for (let i = startIndex; i <= endIndex; i++) {
                const datumIndex = indices[i];
                if (invalidData?.[datumIndex]) continue;

                const yValue = yValues[datumIndex];
                // isContinuous accepts any bigint; Number.isFinite rejects every bigint (it never coerces them).
                if (!isContinuous(yValue)) continue;

                const xDatum = xValues[datumIndex];
                let x: number;
                let y: number;
                if (datumIndex === carriedDatumIndex) {
                    x = carriedX;
                    y = carriedY;
                } else {
                    x = xScale.convert(xDatum) + xOffset;
                    y = yScale.convert(yValue);
                }

                if (validCount === 0) {
                    xDatum0 = xDatum;
                    yDatum0 = yValue;
                    x0 = x;
                    y0 = y;
                } else if (validCount === 1) {
                    midPoints = [];
                } else {
                    // The previous end point turned out to be an interior point.
                    midPoints!.push({ x: x1, y: y1 });
                }
                xDatum1 = xDatum;
                yDatum1 = yValue;
                x1 = x;
                y1 = y;
                datumIndex1 = datumIndex;
                validCount++;
            }

            carriedDatumIndex = datumIndex1;
            carriedX = x1;
            carriedY = y1;

            if (validCount < 2) {
                fillSpans.push(phantomSpanDatum);
                strokeSpans.push(phantomSpanDatum);
                continue;
            }

            const span: LinePathSpan['span'] = {
                type: 'multi-line',
                moveTo: false,
                x0,
                y0,
                x1,
                y1,
                midPoints: midPoints!,
            };
            const spanDatum: LinePathSpan = {
                span,
                xValue0: xDatum0,
                xValue1: xDatum1,
                yValue0: yDatum0,
                yValue1: yDatum1,
            };

            fillSpans.push(spanDatum);
            strokeSpans.push(spanDatum);
        }

        this.fillSpans = fillSpans;
        this.strokeSpans = strokeSpans;

        return {
            stack: [],
            fillSpans,
            strokeSpans,
        };
    }

    /**
     * Creates the unbroken pieces that hold the highest and lowest values of a bucket with missing values, in row
     * order. A value with a missing one on both sides has no piece, as it has no line or area without aggregation.
     */
    private createUnbrokenPieces(rows: AggregatedRows, startIndex: number, endIndex: number): LinePathSpan[] {
        const { invalidData, xValues, yValues, indices } = rows;
        let highIndex = -1;
        let lowIndex = -1;
        for (let i = startIndex; i <= endIndex; i++) {
            const datumIndex = indices[i];
            if (isInvalidDatum(invalidData, yValues, datumIndex)) continue;
            if (highIndex === -1 || yValues[datumIndex] > yValues[highIndex]) highIndex = datumIndex;
            if (lowIndex === -1 || yValues[datumIndex] < yValues[lowIndex]) lowIndex = datumIndex;
        }

        const pieces: LinePathSpan[] = [];
        if (highIndex === -1) return pieces;

        const firstIndex = indices[startIndex];
        const lastIndex = indices[endIndex];
        let pieceEnd = -1;
        for (let pass = 0; pass < 2; pass++) {
            const datumIndex = pass === 0 ? Math.min(highIndex, lowIndex) : Math.max(highIndex, lowIndex);
            if (datumIndex <= pieceEnd) continue;

            let pieceStart = datumIndex;
            while (pieceStart > firstIndex && !isInvalidDatum(invalidData, yValues, pieceStart - 1)) pieceStart--;
            pieceEnd = datumIndex;
            while (pieceEnd < lastIndex && !isInvalidDatum(invalidData, yValues, pieceEnd + 1)) pieceEnd++;
            if (pieceStart === pieceEnd) continue;

            const start = createRowPoint(rows, pieceStart);
            const end = createRowPoint(rows, pieceEnd);
            const midPoints: Point[] = [];
            for (let i = startIndex; i <= endIndex; i++) {
                const index = indices[i];
                if (index > pieceStart && index < pieceEnd) midPoints.push(createRowPoint(rows, index));
            }
            pieces.push({
                span: { type: 'multi-line', moveTo: false, x0: start.x, y0: start.y, x1: end.x, y1: end.y, midPoints },
                xValue0: xValues[pieceStart],
                xValue1: xValues[pieceEnd],
                yValue0: yValues[pieceStart],
                yValue1: yValues[pieceEnd],
            });
        }
        return pieces;
    }

    private hasInvalidDatumsInRange(
        invalidData: ReadonlyArray<boolean> | undefined,
        yValues: any[],
        startIndex: number,
        endIndex: number
    ): boolean {
        const rangeStart = Math.min(startIndex, endIndex);
        const rangeEnd = Math.max(startIndex, endIndex);

        for (let datumIndex = rangeStart; datumIndex <= rangeEnd; datumIndex++) {
            if (isInvalidDatum(invalidData, yValues, datumIndex)) return true;
        }

        return false;
    }

    private stackYValueData(): AreaSeriesStackContext | undefined {
        const { visible, axes, dataModel, processedData, seriesBelowStackContext, options } = this;
        const xAxis = axes[ChartAxisDirection.X];
        const yAxis = axes[ChartAxisDirection.Y];

        if (xAxis == null || yAxis == null || dataModel == null || processedData == null) return;
        const { interpolation } = options;
        const { scale: xScale } = xAxis;
        const { scale: yScale } = yAxis;

        const xOffset = (xScale.bandwidth ?? 0) / 2;

        let xValues = dataModel.resolveKeysById(this, 'xValue', processedData);
        let yValues = dataModel.resolveColumnById(this, this.yValueKey(), processedData, 'mixed-numeric');

        const connectMissingData = !this.isStacked() && this.options.connectMissingData;

        const invalidKeys = processedData.invalidKeys?.get(this.id);
        const invalidData = connectMissingData ? processedData.invalidData?.get(this.id) : undefined;

        const indexFilter = invalidData ?? invalidKeys;
        if (indexFilter != null) {
            xValues = xValues.filter((_, datumIndex) => indexFilter[datumIndex] === false);
            yValues = yValues.filter((_, datumIndex) => indexFilter[datumIndex] === false);
        }

        let [startIndex, endIndex] = visibleRangeIndices(1, xValues.length, xAxis.range, (datumIndex) =>
            this.xCoordinateRange(xValues[datumIndex], 0)
        );
        startIndex = Math.max(startIndex - 2, 0);
        endIndex = Math.min(endIndex + 2, xValues.length);

        let phantomSpans: LinePathSpan[];
        if (seriesBelowStackContext?.fillSpans) {
            phantomSpans = seriesBelowStackContext?.fillSpans;
        } else {
            const phantomSpanPoints: LineSpanPointDatum[] = [];
            for (let datumIndex = startIndex; datumIndex < endIndex; datumIndex += 1) {
                const xDatum = xValues[datumIndex];
                phantomSpanPoints.push({
                    point: {
                        x: xScale.convert(xDatum) + xOffset,
                        y: yScale.convert(0),
                    },
                    xDatum,
                    yDatum: 0,
                });
            }

            phantomSpans = interpolatePoints(phantomSpanPoints, { type: 'linear' } as any);
        }
        this.phantomSpans = phantomSpans;

        if (!visible) {
            this.fillSpans = phantomSpans;
            this.strokeSpans = [];
            return seriesBelowStackContext;
        }

        let bottomStack = seriesBelowStackContext?.stack;
        if (bottomStack == null) {
            bottomStack = [];
            for (let datumIndex = startIndex; datumIndex < endIndex - 1; datumIndex += 1) {
                bottomStack.push({ leading: 0, trailing: 0, dataValid: true, breakBefore: false });
            }
        }

        const topStack = bottomStack.slice();
        let trackingValidData = false;
        for (let stackIndex = 0; stackIndex < topStack.length; stackIndex += 1) {
            const leadingIndex = startIndex + stackIndex;
            const trailingIndex = startIndex + stackIndex + 1;

            let { leading, trailing, breakBefore } = bottomStack[stackIndex];

            const leadingValue = yValues[leadingIndex];
            const trailingValue = yValues[trailingIndex];
            // addAccumulated below promotes the numeric baseline to bigint so a stack beyond Number.MAX_VALUE
            // accumulates exactly (number + bigint would otherwise throw).
            const missingLeading = !isContinuous(leadingValue);
            const missingTrailing = !isContinuous(trailingValue);
            const dataValid = !missingLeading && !missingTrailing;

            if (dataValid) {
                leading = addAccumulated(leading, leadingValue);
                trailing = addAccumulated(trailing, trailingValue);
            }

            if (stackIndex !== 0 && dataValid !== trackingValidData) {
                breakBefore = true;
            }

            trackingValidData = dataValid;

            topStack[stackIndex] = { leading, trailing, dataValid, breakBefore };
        }

        const fillSpans: LinePathSpan[] = [];
        const strokeSpans: LinePathSpan[] = [];
        const topSpanPoints: LineSpanPointDatum[] = [];
        for (let stackIndex = 0; stackIndex < topStack.length; stackIndex += 1) {
            const { leading, dataValid, breakBefore } = topStack[stackIndex];
            const leadingIndex = startIndex + stackIndex;

            if (breakBefore) {
                if (topSpanPoints.length !== 0) {
                    const previousStack = topStack[stackIndex - 1];
                    const previousPoint: LineSpanPointDatum = {
                        point: {
                            x: xScale.convert(xValues[leadingIndex]) + xOffset,
                            y: yScale.convert(previousStack.trailing),
                        },
                        xDatum: xValues[leadingIndex],
                        yDatum: previousStack.trailing,
                    };
                    topSpanPoints.push(previousPoint);

                    const spans = interpolatePoints(topSpanPoints, interpolation);
                    fillSpans.push(...spans);
                    strokeSpans.push(...spans);
                }

                topSpanPoints.length = 0;
            }

            if (dataValid) {
                const leadingPoint: LineSpanPointDatum = {
                    point: {
                        x: xScale.convert(xValues[leadingIndex]) + xOffset,
                        y: yScale.convert(leading),
                    },
                    xDatum: xValues[leadingIndex],
                    yDatum: leading,
                };
                topSpanPoints.push(leadingPoint);
            } else {
                fillSpans.push(phantomSpans[stackIndex]);
            }
        }

        if (topSpanPoints.length !== 0) {
            const previousStack = topStack.at(-1)!;
            const trailingIndex = startIndex + topStack.length;
            const trailingPoint: LineSpanPointDatum = {
                point: {
                    x: xScale.convert(xValues[trailingIndex]) + xOffset,
                    y: yScale.convert(previousStack.trailing),
                },
                xDatum: xValues[trailingIndex],
                yDatum: previousStack.trailing,
            };
            topSpanPoints.push(trailingPoint);

            const spans = interpolatePoints(topSpanPoints, interpolation);
            fillSpans.push(...spans);
            strokeSpans.push(...spans);

            topSpanPoints.length = 0;
        }

        this.fillSpans = fillSpans;
        this.strokeSpans = strokeSpans;

        return {
            stack: topStack,
            fillSpans,
            strokeSpans,
        };
    }

    override createStackContext(): AreaSeriesStackContext | undefined {
        const xAxis = this.axes[ChartAxisDirection.X];
        if (xAxis == null) return;

        const { scale: xScale } = xAxis;

        const [r0, r1] = xScale.range;
        const range = Math.abs(r1 - r0);

        // Ensure we have the aggregation level needed for the current range
        this.aggregationManager.ensureLevelForRange(range);

        const dataAggregationFilter = this.aggregationManager.getFilterForRange(range);
        const { processedData } = this;
        if (processedData) {
            this.ensureBucketLookupFeature()?.setActiveFilter(processedData, dataAggregationFilter);
        }

        if (dataAggregationFilter) {
            return this.stackAggregatedData(dataAggregationFilter);
        } else {
            return this.stackYValueData();
        }
    }

    /**
     * Creates the context object with cached lookups for createNodeData().
     * All expensive operations (data resolution, scale lookups) are performed once here.
     */
    protected override createNodeDatumContext(
        xAxis: ChartAxis,
        yAxis: ChartAxis
    ): AreaSeriesCreateNodeDatumContext | undefined {
        this.nodeDatumContext = undefined;

        const { dataModel, processedData } = this;
        if (!dataModel || !processedData) return undefined;

        const {
            xKey,
            xName,
            selectedKey,
            yKey,
            yName,
            legendItemName,
            marker,
            fill: seriesFill,
            stroke: seriesStroke,
            normalizedTo,
        } = this.options;

        const xScale = xAxis.scale;
        const yScale = yAxis.scale;
        const { isContinuousY } = this.getScaleInformation({ xScale, yScale });

        const stacked = processedData.type === 'grouped';

        const [r0, r1] = xScale.range;
        const range = Math.abs(r1 - r0);

        // Ensure we have the aggregation level needed for the current range
        this.aggregationManager.ensureLevelForRange(range);

        const dataAggregationFilter = this.aggregationManager.getFilterForRange(range);
        this.ensureBucketLookupFeature()?.setActiveFilter(processedData, dataAggregationFilter);

        const existingNodeData = this.contextNodeData?.nodeData;
        const canIncrementallyUpdate =
            existingNodeData != null && this.canIncrementallyUpdateNodes(dataAggregationFilter != null);

        const markerSize = marker.enabled ? marker.size : 0;
        const labelContext = this.resolveLabelContext(marker, markerSize, this.options.itemPadding);

        this.nodeDatumContext = {
            // Axes (from template method parameters)
            xAxis,
            yAxis,

            // Data arrays (resolved once)
            rawData: processedData.dataSources.get(this.id)?.data ?? [],
            xValues: dataModel.resolveKeysById(this, 'xValue', processedData),
            yRawValues: dataModel.resolveColumnById(this, 'yValueRaw', processedData, 'mixed-numeric'),
            yCumulativeValues: stacked
                ? dataModel.resolveColumnById(this, 'yValueCumulative', processedData, 'mixed-numeric')
                : dataModel.resolveColumnById(this, 'yValueRaw', processedData, 'mixed-numeric'),
            crossFilterSelectedValues:
                selectedKey == null
                    ? undefined
                    : dataModel.resolveColumnById(this, 'selectedRaw', processedData, 'boolean'),
            invalidData: processedData.invalidData?.get(this.id),

            // Scales (cached)
            xScale,
            yScale,
            xOffset: (xScale.bandwidth ?? 0) / 2,
            yOffset: 0,

            // Aggregation
            indices: dataAggregationFilter?.indices,

            // Pre-computed flags
            isContinuousY,
            ...labelContext,
            normalizedTo,
            canIncrementallyUpdate,
            animationEnabled: !this.ctx.animationManager.isSkipped(),

            // Property caches
            xKey,
            yKey,
            xName,
            yName,
            legendItemName,
            markerSize: marker.size,
            labelMarkerSize: markerSize,
            markerFill: marker.fill ?? seriesFill,
            markerStroke: marker.stroke ?? seriesStroke,
            markerStrokeWidth: marker.strokeWidth ?? this.options.strokeWidth,
            yDomain: this.getSeriesDomain(ChartAxisDirection.Y).domain,

            // Mutable state (nodes instead of markerData to match base interface)
            nodes: canIncrementallyUpdate ? existingNodeData : [],
            labelData: [],
            nodeIndex: 0,
        };
        return this.nodeDatumContext;
    }

    /**
     * Computes the marker coordinate for a datum.
     * Uses cached context values to avoid repeated lookups.
     */
    private computeMarkerCoordinate(ctx: AreaSeriesCreateNodeDatumContext, scratch: AreaNodeDatumScratch): void {
        let currY: AgNumericValue | undefined;

        // Normalisation turns invalid points into 0 rather than `undefined`, so validity must be
        // judged from the unprocessed datum.
        if (
            isDefined(ctx.normalizedTo)
                ? ctx.isContinuousY && isContinuous(scratch.yDatum)
                : !Number.isNaN(scratch.yDatum)
        ) {
            currY = scratch.yCumulative;
        }

        scratch.x = ctx.xScale.convert(scratch.xDatum) + ctx.xOffset;
        scratch.y = ctx.yScale.convert(currY);

        if (!Number.isFinite(scratch.x)) {
            scratch.validPoint = false;
        }
    }

    /**
     * Processes a single datum and updates the context's marker/label data.
     * Uses scratch object to avoid allocations in tight loops.
     */
    public handleDatum(
        ctx: AreaSeriesCreateNodeDatumContext,
        scratch: AreaNodeDatumScratch,
        datumIndex: number,
        dst: Writeable<AreaSeriesTypes['datum']> | undefined
    ): void {
        // Populate scratch from context arrays
        scratch.xDatum = ctx.xValues[datumIndex];
        if (scratch.xDatum === undefined && !this.options.allowNullKeys) return;

        scratch.datum = ctx.rawData[datumIndex];
        scratch.yDatum = ctx.yRawValues[datumIndex];
        // Keep raw (possibly bigint) so yScale.convert() positions values beyond Number.MAX_VALUE proportionally.
        scratch.yCumulative = ctx.yCumulativeValues[datumIndex];
        scratch.validPoint = isContinuous(scratch.yDatum) && ctx.invalidData?.[datumIndex] !== true;

        // Compute marker coordinates
        this.computeMarkerCoordinate(ctx, scratch);

        scratch.crossFilterSelected = ctx.crossFilterSelectedValues?.[datumIndex];

        // Marker data (using ctx.nodes to match base interface)
        let markerDatum: MarkerSelectionDatum | undefined;
        if (scratch.validPoint) {
            const existingNode: typeof dst =
                dst === undefined && ctx.canIncrementallyUpdate && ctx.nodeIndex < ctx.nodes.length
                    ? ctx.nodes[ctx.nodeIndex]
                    : dst;

            if (existingNode) {
                // Update existing node in place
                existingNode.datum = scratch.datum;
                existingNode.datumIndex = datumIndex;
                // Metadata only (tooltips/error-bars); position already used the exact bigint, so narrowing here is fine.
                existingNode.cumulativeValue = Number(scratch.yCumulative);
                existingNode.cumulativeValueExact = scratch.yCumulative;
                existingNode.yValue = scratch.yDatum;
                existingNode.xValue = scratch.xDatum;
                existingNode.crossFilterSelected = scratch.crossFilterSelected;

                moveNodePoints(existingNode, scratch.x, scratch.y, ctx.markerSize);
                markerDatum = existingNode;
            } else {
                markerDatum = {
                    series: this,
                    datum: scratch.datum,
                    datumIndex,
                    midPoint: { x: scratch.x, y: scratch.y },
                    cumulativeValue: Number(scratch.yCumulative),
                    cumulativeValueExact: scratch.yCumulative,
                    yValue: scratch.yDatum,
                    xValue: scratch.xDatum,
                    yKey: ctx.yKey,
                    xKey: ctx.xKey,
                    point: { x: scratch.x, y: scratch.y, size: ctx.markerSize },
                    fill: ctx.markerFill,
                    stroke: ctx.markerStroke,
                    strokeWidth: ctx.markerStrokeWidth,
                    crossFilterSelected: scratch.crossFilterSelected,
                };
                ctx.nodes.push(markerDatum);
            }
            if (dst === undefined) {
                ctx.nodeIndex++;
            }
        }

        // Label data (only if enabled - skip expensive getLabelText when disabled)
        if (ctx.labelsEnabled && scratch.validPoint) {
            const labelText = this.getLabelText<AgAreaSeriesLabelFormatterParams>(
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
            );

            ctx.labelData.push({
                series: this,
                datum: scratch.datum,
                datumIndex,
                x: scratch.x,
                y: scratch.y,
                labelText,
                point: { x: scratch.x, y: scratch.y, size: ctx.labelMarkerSize },
                label: this.measureLabel(ctx, labelText),
                fit: placedLabelFit(labelText, this.options.label, ctx),
                anchor: ctx.labelAnchor,
                markerShape: ctx.labelMarkerShape,
                markerStrokeWidth: ctx.labelMarkerStrokeWidth,
                markerDatum,
                insideOffset: ctx.labelInsideOffset,
                insideSize: ctx.labelInsideSize,
                insidePadding: ctx.labelInsidePadding,
                region: ctx.labelRegion,
                placement: 'top',
                // Markerless points still nudge their label clear of the area with a small fixed gap.
                gap: ctx.labelMarkerSize > 0 ? ctx.labelMarkerSize / 2 : DEFAULT_MARKERLESS_LABEL_GAP,
            });
        }
    }

    public allocDatumScratch(): AreaNodeDatumScratch {
        return {
            datum: undefined,
            xDatum: undefined,
            yDatum: undefined,
            yCumulative: 0,
            crossFilterSelected: undefined,
            x: 0,
            y: 0,
            validPoint: false,
        };
    }

    public allocDatumWriteable(ctx: AreaSeriesCreateNodeDatumContext): Writeable<AreaSeriesTypes['datum']> {
        return {
            series: this,
            datum: undefined,
            datumIndex: Number.NaN,
            xKey: ctx.xKey,
            xValue: undefined,
            yKey: ctx.yKey,
            yValue: undefined,
            point: { x: Number.NaN, y: Number.NaN, size: Number.NaN },
            strokeWidth: Number.NaN,
            cumulativeValue: 0,
            crossFilterSelected: undefined,
        };
    }

    // Template Method Hooks

    /**
     * Populates the node data array by iterating over visible data.
     */
    protected override populateNodeData(ctx: AreaSeriesCreateNodeDatumContext): void {
        // Pre-allocate scratch object for mutations
        const scratch: AreaNodeDatumScratch = this.allocDatumScratch();

        // Calculate visible range
        let [startIndex, endIndex] = this.visibleRangeIndices('xValue', ctx.xAxis.range, ctx.indices);
        startIndex = Math.max(startIndex - 2, 0);
        endIndex = Math.min(endIndex + 2, ctx.indices?.length ?? ctx.xValues.length);
        // @todo(AG-13575) Remove this if block
        if (this.processedData!.input.count < 1e3) {
            startIndex = 0;
            endIndex = this.processedData!.input.count;
        }

        // Process visible datums
        for (let i = startIndex; i < endIndex; i += 1) {
            const datumIndex = ctx.indices?.[i] ?? i;
            this.handleDatum(ctx, scratch, datumIndex, undefined);
        }
    }

    /**
     * Initializes the result context object with default values.
     * Called before populate phase to allow early return for invisible series.
     *
     * Note: We use the actual fillSpans/strokeSpans/phantomSpans because createStackContext()
     * runs BEFORE createNodeData() and populates these instance fields. They are valid
     * even in the early return case when !visible.
     */
    protected override initializeResult(ctx: AreaSeriesCreateNodeDatumContext): AreaSeriesNodeDataContext {
        const { visibleSameStackCount } = this.ctx.seriesStateManager.getVisiblePeerGroupIndex(this);

        return {
            itemId: ctx.yKey,
            // Use actual spans from createStackContext() - valid even for early return
            fillData: { spans: this.fillSpans, phantomSpans: this.phantomSpans },
            strokeData: { spans: this.strokeSpans },
            labelData: ctx.labelData,
            nodeData: ctx.nodes,
            scales: this.calculateScaling(),
            visible: this.visible,
            stackVisible: visibleSameStackCount > 0,
            crossFiltering: this.options.selectedKey != null,
            styles: getMarkerStyles(this, this.markerView),
            segments: undefined,
        };
    }

    /**
     * Assembles the final result with computed fields.
     * Note: fillData/strokeData are already set in initializeResult() from instance fields.
     */
    protected override assembleResult(
        ctx: AreaSeriesCreateNodeDatumContext,
        result: AreaSeriesNodeDataContext
    ): AreaSeriesNodeDataContext {
        const seriesRect = this.chart?.seriesRect;
        if (seriesRect == null) return result;

        // Calculate segments (only computed field needed beyond what initializeResult provides)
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
            paths: [fillPaths, strokePaths],
            visible,
            animationEnabled,
        } = opts;
        const segments = this.contextNodeData?.segments;

        const highlightStyle = this.getHighlightStyle();
        const selectionStyle = this.getSelectionStyle();
        const seriesStyle = this.getStyle(undefined);
        const merged = mergeDefaults(selectionStyle, highlightStyle, seriesStyle);
        const { strokeWidth, stroke, strokeOpacity, lineDash, lineDashOffset, fill, fillOpacity, opacity } = merged;

        strokePaths.setProperties({
            segments,
            fill: undefined,
            lineCap: 'round',
            lineJoin: 'round',
            pointerEvents: PointerEvents.None,
            stroke,
            strokeWidth,
            strokeOpacity,
            lineDash,
            lineDashOffset,
            opacity,
            visible: visible || animationEnabled,
        });
        strokePaths.datum = segments;

        fillPaths.setStyleProperties({ fill, stroke: undefined, fillOpacity }, this.getShapeFillBBox());

        fillPaths.setProperties({
            segments,
            lineJoin: 'round',
            pointerEvents: PointerEvents.None,
            fillShadow: this.options.shadow,
            opacity,
            visible: visible || animationEnabled,
        });
        fillPaths.datum = segments;

        updateClipPath(this, strokePaths);
        updateClipPath(this, fillPaths);
    }

    protected override updatePaths(opts: { contextData: AreaSeriesNodeDataContext; paths: Path[] }) {
        this.updateAreaPaths(opts.paths, opts.contextData);
    }

    private updateAreaPaths(paths: Path[], contextData: AreaSeriesNodeDataContext) {
        for (const path of paths) {
            path.visible = contextData.visible;
        }

        if (contextData.visible) {
            this.updateFillPath(paths, contextData);
            this.updateStrokePath(paths, contextData);
        } else {
            for (const path of paths) {
                path.path.clear();
                path.markDirty('AreaSeries');
            }
        }
    }

    private updateFillPath(paths: Path[], contextData: AreaSeriesNodeDataContext) {
        const [fill] = paths;

        fill.path.clear();
        plotAreaPathFill(fill, contextData.fillData);
        fill.markDirty('AreaSeries');
    }

    private updateStrokePath(paths: Path[], contextData: AreaSeriesNodeDataContext) {
        const { spans } = contextData.strokeData;
        const [, stroke] = paths;

        stroke.path.clear();
        plotLinePathStroke(stroke, spans);
        stroke.markDirty('AreaSeries');
    }

    protected override updateMarkerDrawMode() {
        const { contextNodeData, processedData, axes, options } = this;
        const { marker, styler } = options;

        const markerDrawMode = cartesianMarkerDrawMode(
            options,
            contextNodeData,
            processedData!,
            axes,
            marker,
            styler ? this.getStyle(undefined).marker : undefined,
            this.chart?.isMiniChart
        );
        this.markerDrawMode = markerDrawMode;
        // Under `selectedOnly` only the cross-filter-selected datums have a full-size marker, so the rest fall back to markerless picking.
        this.markerNodesPickable =
            markerDrawMode.needsNodeData && !markerDrawMode.hideWithSize0 && !markerDrawMode.selectedOnly;
    }

    protected override updateDatumSelection(opts: {
        nodeData: MarkerSelectionDatum[];
        datumSelection: Selection<MarkerSelectionDatum, Marker<MarkerSelectionDatum>>;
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
        return resolveItemStylerInputs(this, 'key', this.yCumulativeKey(processedData), dataModel, processedData);
    }

    private markerPass() {
        const { marker } = this.options;
        const inputs = marker.itemStyler == null ? undefined : this.itemStylerInputs();
        return lineAreaMarkerPass(marker, this.markerView, this.markerDrawMode, inputs);
    }

    declare protected readonly restingStyles: RestingItemStyles<MarkerSelectionDatum, NormalisedSeriesMarkerStyle>;

    protected override updateDatumStyles(opts: {
        datumSelection: Selection<MarkerSelectionDatum, Marker<MarkerSelectionDatum>>;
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
        datumSelection: Selection<MarkerSelectionDatum, Marker<MarkerSelectionDatum>>;
        isHighlight: boolean;
        drawingMode: AgDrawingMode;
    }) {
        const { contextNodeData } = this;
        if (!contextNodeData) {
            return;
        }
        const { hideWithSize0, selectedOnly = false } = this.markerDrawMode;

        const { datumSelection, isHighlight } = opts;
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

        datumSelection.each((node, datum) => {
            const state = this.getHighlightState(highlightedDatum, isHighlight, datum.datumIndex);
            const style = datum.style ?? contextNodeData.styles[state];
            const hidden = this.applyMarkerStyle(style, node, datum.point, fillBBox, {
                crossFilterSelected: datum.crossFilterSelected,
                hideWithSize0: hideMarkerWithSize0(hideWithSize0, selectedOnly, datum),
                pickInflation,
                shadow,
                glow,
                isHighlight,
                datumIndex: datum.datumIndex,
                highlightState: state,
                inPlaceHide,
            });
            const nextDrawingMode = hidden
                ? 'overlay'
                : (constantDrawingMode ?? this.resolveMarkerDrawingModeForState(drawingMode, style));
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

    protected override get labelMarker() {
        return this.options.marker;
    }

    protected override labelMarkerStyle(datum: LabelSelectionDatum) {
        const style = datum.markerDatum == null ? undefined : this.restingStyles.of(datum.markerDatum);
        // Labels keep the configured marker while it is hidden until selected.
        return style === HIDDEN_MARKER_STYLE ? undefined : style;
    }

    protected override writeLabelPoint(datum: LabelSelectionDatum, x: number, y: number): LabelSelectionDatum {
        return { ...datum, x, y };
    }

    protected override get labelItemPadding() {
        return this.options.itemPadding;
    }

    protected override readLabelPoint(datum: LabelSelectionDatum): Point {
        return datum;
    }

    makeStylerParams(
        highlightStateEnum: HighlightState | undefined,
        selectionStateEnum: SelectionState | undefined,
        candidateStateEnum: SelectionState | undefined
    ): AgAreaSeriesStylerParams<unknown, unknown> {
        const { id: seriesId } = this;
        const { marker, fill, fillOpacity, lineDash, lineDashOffset, stroke, strokeOpacity, strokeWidth, xKey, yKey } =
            this.options;
        const highlightState = toHighlightString(highlightStateEnum ?? HighlightState.None);
        const selectionState = toSelectionString(selectionStateEnum);
        const candidateState = toSelectionString(candidateStateEnum);

        type MarkerRules = { marker: RequireOptional<NormalisedSeriesMarkerStyle> };
        type ResultRules = NormalisedCallbackParams<
            AgAreaSeriesStylerParams<unknown, unknown> & MarkerRules,
            { fill?: NormalisedColorType }
        >;
        return {
            marker: this.ownMarkerStyle(undefined, undefined, marker),
            highlightState,
            selectionState,
            candidateState,
            fill,
            fillOpacity,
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

    protected override makeLabelFormatterParams(): AgAreaSeriesLabelFormatterParams {
        const { xKey, xName, yKey, yName, legendItemName } = this.options;
        return { xKey, xName, yKey, yName, legendItemName } satisfies RequireOptional<AgAreaSeriesLabelFormatterParams>;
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

    legendItemSymbol(): LegendSymbolOptions {
        const { fill, stroke, fillOpacity, strokeOpacity, strokeWidth, lineDash, marker } = this.getStyle(undefined);
        const useAreaFill = !marker.enabled || marker.fill == null;
        const legendMarkerFill = useAreaFill ? fill : marker.fill;

        return {
            marker: {
                ...marker,
                fill: legendMarkerFill,
                fillOpacity: useAreaFill ? fillOpacity : marker.fillOpacity,
                enabled: marker.enabled || strokeWidth <= 0,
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
        const { yKey, yName, legendItemName } = this.options;
        const text = legendItemName ?? yName ?? this.keyName(yKey);
        return lineAreaLegendData(this, legendType, text, () => this.legendItemSymbol());
    }

    protected override resetDatumAnimation(data: AreaAnimationData): void {
        // Use direct reset for datum selection to bypass resetMotion callback overhead
        resetMarkerSelectionsDirect([data.datumSelection]);
    }

    override animateEmptyUpdateReady(animationData: AreaAnimationData) {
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
        seriesLabelFadeInAnimation(this, 'labels', animationManager, labelSelection);
    }

    protected override animateReadyResize(animationData: AreaAnimationData): void {
        const { contextData, paths } = animationData;
        this.updateAreaPaths(paths, contextData);

        super.animateReadyResize(animationData);
    }

    override animateWaitingUpdateReady(animationData: AreaAnimationData) {
        const { animationManager } = this.ctx;
        const { datumSelection, labelSelection, contextData, paths, previousContextData } = animationData;
        const [fill, stroke] = paths;

        if (contextData.visible === false && previousContextData?.visible === false) return;

        // Handling initially hidden series case gracefully.
        if (fill == null && stroke == null) return;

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
            pathFadeInAnimation(this, 'stroke_path_properties', animationManager, 'add', stroke);
            seriesLabelFadeInAnimation(this, 'labels', animationManager, labelSelection);
            return;
        }

        if (contextData.crossFiltering !== previousContextData.crossFiltering) {
            skip();
            return;
        }

        const fns = prepareAreaPathAnimation(contextData, previousContextData);
        if (fns === undefined) {
            // Un-animatable - skip all animations.
            skip();
            return;
        } else if (fns.status === 'no-op') {
            return;
        }

        markerFadeInAnimation(this, animationManager, undefined, this.getAnimationDrawingModes(), datumSelection);

        fromToMotion(this.id, 'fill_path_properties', animationManager, [fill], fns.fill.pathProperties);
        pathMotion(this.id, 'fill_path_update', animationManager, [fill], fns.fill.path);

        fromToMotion(this.id, 'stroke_path_properties', animationManager, [stroke], fns.stroke.pathProperties);
        pathMotion(this.id, 'stroke_path_update', animationManager, [stroke], fns.stroke.path);

        seriesLabelFadeInAnimation(this, 'labels', animationManager, labelSelection);

        // Smooth interpolation clips bezier spans approximately, so re-draw un-animated to clear
        // the artefacts left on the final frame.
        this.ctx.animationManager.animate({
            id: this.id,
            groupId: 'reset_after_animation',
            phase: 'trailing',
            from: {},
            to: {},
            onComplete: () => this.updateAreaPaths(paths, contextData),
        });
    }

    protected isLabelEnabled() {
        return this.options.label.enabled;
    }

    protected nodeFactory() {
        return new Marker<MarkerSelectionDatum>();
    }

    public getStyle(
        highlightState: HighlightState | undefined,
        dependents?: PlainObject
    ): Required<NormalisedAreaSeriesStylerResult> & {
        marker: Required<NormalisedSeriesMarkerStyle> & { enabled: boolean };
    } {
        const { marker, fill, fillOpacity, lineDash, lineDashOffset, stroke, strokeOpacity, strokeWidth } =
            this.options;
        const sources = this.markerView.styler(
            highlightState ?? HighlightState.None,
            this.getDataSelectionState(undefined),
            this.getDataCandidacyState(undefined)
        );
        const stylerResult: AreaStylerResult = sources?.result ?? {};
        return {
            fill: stylerResult.fill ?? fill,
            fillOpacity: stylerResult.fillOpacity ?? fillOpacity,
            lineDash: stylerResult.lineDash ?? lineDash,
            lineDashOffset: stylerResult.lineDashOffset ?? lineDashOffset,
            stroke: stylerResult.stroke ?? stroke,
            strokeOpacity: stylerResult.strokeOpacity ?? strokeOpacity,
            strokeWidth: stylerResult.strokeWidth ?? strokeWidth,
            marker: {
                enabled: stylerResult.marker?.enabled ?? marker.enabled,
                ...this.ownMarkerStyle(sources, dependents, marker),
            } satisfies RequireOptional<NormalisedSeriesMarkerStyle> & { enabled: boolean },
        } satisfies RequireOptional<NormalisedAreaSeriesStylerResult> & { marker: { enabled: boolean } };
    }

    private readonly markerView = createLineAreaMarkerView(this);

    public getFormattedMarkerStyle(datum: MarkerSelectionDatum) {
        const params = itemStylerParams(this, this.itemStylerInputs()!, datum.datumIndex);
        return this.markerItemStyle(this.markerView, this.options.marker, datum.datumIndex, datum.datum, true, params, {
            size: datum.point.size,
        });
    }

    protected override isPointInFill(x: number, y: number): boolean {
        let fillPath: Path | undefined;
        for (const child of this.backgroundGroup.children()) {
            if (child instanceof Path) {
                fillPath = child;
                break;
            }
        }

        if (!fillPath?.getBBox().containsPoint(x, y)) {
            return false;
        }

        return fillPath.isPointInPath(x, y);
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
