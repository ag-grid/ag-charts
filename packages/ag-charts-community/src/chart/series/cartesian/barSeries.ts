import type {
    BoxBounds,
    CallbackParamRules,
    DomainWithMetadata,
    DynamicContext,
    GapSpan,
    LabelFit,
    Mutable,
    NormalisedBarSeriesOptions,
    NormalisedBarSeriesOwnOptions,
    NormalisedBarSeriesStyle,
    NormalisedTextOrSegments,
    PlacedLabel,
    PlainObject,
    Point,
    PointLabelDatum,
    PositionedCandidateResolver,
    QuadtreeNearest,
    RequireOptional,
    RestingItemStyles,
    Scale,
    Segment,
    SeriesPluginModuleInstance,
    Text,
} from 'ag-charts-core';
import {
    AGGREGATION_INDEX_UNSET,
    AGGREGATION_INDEX_X_MAX,
    AGGREGATION_INDEX_X_MIN,
    AGGREGATION_INDEX_Y_MAX,
    AGGREGATION_INDEX_Y_MIN,
    AGGREGATION_SPAN,
    BBox,
    BandScale,
    BarShape,
    ChartAxisDirection,
    DebugMetrics,
    Group,
    PointerEvents,
    Selection,
    applyBarLabelOrientation,
    applyPlacedBarLabelVisibility,
    areScalingEqual,
    barLabelOrientation,
    barLabelPropsRouteThroughEngine,
    barLabelPropsUsePositionedCandidates,
    barLabelResolvesOrientation,
    barLabelRotation,
    barLabelUsesPositionedCandidates,
    buildBarLabelData,
    buildBarPositionedLabelDatum,
    fontWithSize,
    insetGapSpan,
    insideAnchorSpacing,
    isContinuous,
    isFiniteNumber,
    itemLabelInset,
    maxValue,
    measureLabelText,
    mergeDefaults,
    minValue,
    resolveLabelFit,
    toArray,
    toNumber,
    withoutCasts,
    zeroLike,
} from 'ag-charts-core';
import type {
    AgBarSeriesItemStylerParams,
    AgBarSeriesLabelFormatterParams,
    AgBarSeriesLabelPlacement,
    AgBarSeriesStylerParams,
    AgErrorBoundSeriesTooltipRendererParams,
    AgItemShadowStyle,
    AgNumericValue,
    PaddingOptions,
} from 'ag-charts-types';

import type { HighlightNodeDatum } from '../../../core/eventsHub';
import type { ChartRegistry } from '../../../module/moduleContext';
import { fromToMotion } from '../../../motion/fromToMotion';
import type { ChartAxis } from '../../chartAxis';
import type { DataController } from '../../data/dataController';
import { DataModel, type ProcessedData, extendDomainToZero, fixNumericExtent } from '../../data/dataModel';
import type { GroupedData, PropertyDefinition } from '../../data/dataModelTypes';
import {
    LARGEST_KEY_INTERVAL,
    SMALLEST_KEY_INTERVAL,
    animationValidation,
    createDatumId,
    diff,
    filterValidation,
    groupAccumulativeValueProperty,
    keyProperty,
    normaliseGroupTo,
    processedDataIsAnimatable,
    valueProperty,
} from '../../data/processors';
import { expandPlacementLabelBoxExtent, resolvePlacementLabelBoxExtent } from '../../label';
import type { BarEndOverhang, BarLabelPlacement, BarPositionedCandidate } from '../../labelUtil';
import {
    adjustLabelPlacement,
    barEndOverhang,
    barLabelDataContext,
    barLabelObstaclesFor,
    barPlacementSpacing,
    buildBarLabelCandidates,
    createBarCandidateStyleResolver,
    createBarPositionedCandidateResolver,
    fitLabelToContainerAutoSize,
    insideBarLabelBounds,
    pickPlacementStyle,
    styledBarLabelBox,
    toResolvedPlacement,
    updateLabelNode,
    withOverlayLabelObstacles,
} from '../../labelUtil';
import type { CategoryLegendDatum, ChartLegendType } from '../../legend/legendDatum';
import type { LegendSymbolOptions } from '../../legend/legendSymbol';
import { type TooltipContent, isTooltipValueMissing } from '../../tooltip/tooltip';
import { AggregationManager } from '../aggregationManager';
import { type BucketLookupFeature, SplitBucketLookupManager } from '../bucketLookupFeature';
import { type PickFocusInputs, type SeriesNodePickMatch, SeriesNodePickMode } from '../pickTypes';
import type { SeriesNodeStyleContext } from '../series';
import { resetLabelFn, seriesLabelFadeInAnimation } from '../seriesLabelUtil';
import { toHighlightString, toSelectionString } from '../seriesProperties';
import { type ErrorBoundSeriesNodeDatum, HighlightState, SelectionState } from '../seriesTypes';
import { datumStylerProperties, getItemStyles, visibleRangeIndices } from '../util';
import {
    AbstractBarSeries,
    type AbstractBarSeriesAnimationData,
    type AbstractBarSeriesNodeDataContext,
} from './abstractBarSeries';
import {
    type BarSeriesDataAggregationFilter,
    aggregateBarDataFromDataModel,
    aggregateBarDataFromDataModelPartial,
} from './barAggregation';
import { barGapEdges } from './barGap';
import {
    checkCrisp,
    collapsedStartingBarPosition,
    computeBarFocusBounds,
    prepareBarAnimationFunctions,
    resetBarSelectionsDirect,
    resetBarSelectionsFn,
} from './barUtil';
import {
    type CartesianAnimationData,
    DEFAULT_CARTESIAN_DIRECTION_KEYS,
    DEFAULT_CARTESIAN_DIRECTION_NAMES,
} from './cartesianSeries';
import type { CartesianSeriesNodeDatum } from './cartesianSeriesTypes';
import { calculateDataDiff } from './diffUtil';
import { type GapPickDatum, addGapPickBoxesToQuadtree, pickGapStrip } from './quadtreeUtil';
import { calculateSegments } from './util';

interface BarNodeLabelDatum {
    readonly text: NormalisedTextOrSegments;
    /** Text the placement engine fitted to its chosen candidate; rendered in place of `text` when set. */
    fittedText?: NormalisedTextOrSegments;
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
    /** Granular resolved placement, surfaced to `itemStyler` and coarsened to select placement styles. */
    placement?: BarLabelPlacement;
    /** Pre-positioned cascade candidates, present only when `placement` resolves an array (>1 entry). */
    candidates?: readonly BarPositionedCandidate[];
    /** Engine-routed label the placement engine dropped (no candidate fit); rendered invisible. */
    hidden?: boolean;
}

/**
 * Shared context for creating/updating BarNodeDatum instances.
 * Instantiated once per createNodeData() call and reused across all datum operations
 * to minimize memory allocations. Only contains values that are expensive to compute
 * or resolve - cheap property lookups use `this` directly in methods.
 */
interface BarSeriesNodeDatumContext {
    // Data source (resolved from processedData)
    readonly dataSource: { data: any[] } | undefined;
    // rawData conforms to CartesianCreateNodeDataContext - populated from dataSource.data
    readonly rawData: any[];
    readonly xValues: any[];
    readonly yRawValues: any[];
    readonly yFilterValues: any[] | undefined;
    readonly yFilterStartValues: any[] | undefined;
    readonly yFilterEndValues: any[] | undefined;
    readonly yStartValues: any[] | undefined;
    readonly yEndValues: any[] | undefined;

    // Scales (axis lookups - worth caching)
    readonly xScale: Scale<any, any>;
    readonly yScale: Scale<any, any>;

    // Axes (for range calculations and other operations)
    readonly xAxis: ChartAxis;
    readonly yAxis: ChartAxis;

    // Computed positioning (involves scale conversions - worth caching)
    readonly groupOffset: number;
    readonly barOffset: number;
    readonly barWidth: number;
    readonly bandwidth: number;
    /** Set for a profile on a log axis, whose levels each scale the shared band to their own. */
    readonly logProfileStep: number | undefined;
    readonly range: number;

    // Pre-computed values (scale conversions or computed - worth caching)
    readonly yReversed: boolean;
    /** Cross (category) axis reversal; flips the physical side of `beside-*` label placements. */
    readonly crossReversed: boolean;
    /** True when a stacked series sits toward the value-origin side, so `outside-start` would point into it. */
    readonly stackedTowardStart: boolean;
    /** True when a stacked series sits toward the far side, so `outside-end` would point into it. */
    readonly stackedTowardEnd: boolean;
    /**
     * Series padded rect (plot rect grown by `seriesArea.padding`) in plot-local coordinates — the
     * collision boundary for cascade outside/beside labels. `undefined` during early-layout races.
     */
    readonly plotRegion: { x: number; y: number; width: number; height: number } | undefined;
    readonly bboxBottom: number;
    readonly boxPadding: Required<PaddingOptions>;
    /** Per-side extent of the label's drawn box (padding + border stroke) folded into the collision footprint. */
    readonly labelBoxExtent: Required<PaddingOptions>;
    /** The inset labels keep inside a bar drawn with the series stroke. */
    readonly itemPadding: number;
    /** Whether an item styler can draw a bar with its own stroke, so its label keeps that bar's inset instead. */
    readonly restingLabelStyles: boolean;
    readonly crisp: boolean;
    /** Half of `gap` when the series is stacked, else 0; every gap computation is behind a `> 0` check on this. */
    readonly halfGap: number;
    readonly isStacked: boolean;
    readonly filteredValueExceedUnfiltered: boolean;
    readonly animationEnabled: boolean;
    readonly dataAggregationFilter: BarSeriesDataAggregationFilter | undefined;
    readonly canIncrementallyUpdate: boolean;

    // Mutable working state (arrays and counters that change during node creation)
    phantomNodes: BarNodeDatum[];
    nodes: BarNodeDatum[];
    labels: BarNodeDatum[];
    nodeIndex: number;
    phantomIndex: number;

    // Property lookups (constant across all datums - worth caching)
    readonly barAlongX: boolean;
    readonly shouldFlipXY: boolean;
    readonly xKey: string;
    readonly yKey: string;
    readonly xName: string | undefined;
    readonly yName: string | undefined;
    readonly legendItemName: string | undefined;
    readonly label: NormalisedBarSeriesOptions['label'];
    // Label orientation/placement derived once here (series-constant) so the per-datum node build
    // pays no allocation or trig for the common no-orientation case.
    readonly labelPlacement: AgBarSeriesLabelPlacement;
    // Full ordered placement list; drives the placement-cascade path.
    readonly labelPlacements: AgBarSeriesLabelPlacement[];
    // Whether the label builds positioned candidates for the engine rather than baking one placement.
    readonly labelUsesCandidates: boolean;
    // Hideable labels (`collision.alwaysShow: false`) route even single placements through the engine
    // so a no-fit label is dropped and hidden, rather than baked unconditionally by the fast path.
    readonly labelHideable: boolean;
    readonly labelRotation: number;
    readonly labelResolvesOrientation: boolean;
    readonly labelFit: LabelFit | undefined;
    /** Plugins drawing over each bar (error bars), whose geometry an end-anchored label must clear. */
    readonly overlayPlugins: readonly SeriesPluginModuleInstance[];
    readonly yDomain: any[];
}

/** Result of creating node datum(s) for a single data point */
interface CreateNodeDatumResult {
    nodeData: BarNodeDatum | undefined;
    phantomNodeData: BarNodeDatum | undefined;
}

interface PreparedBarNodeDatumState {
    datum: any;
    xValue: any;
    yRawValue: number;
    yFilterValue?: number;
    yFilterStackValue?: number;
    labelText?: NormalisedTextOrSegments;
    inset: boolean;
    isPositive: boolean;
    precomputedBottomY?: number;
    precomputedIsUpward?: boolean;
}

/** How many skews each side of the last one `createStackTotalLookup` tries before it reads the datum-to-group index. */
const GROUP_SKEW_PROBES = 8;
/** The largest group `createStackTotalLookup` searches for a datum; a larger one is left to the datum-to-group index. */
const GROUP_SEARCH_LIMIT = 4;

/** Scratch for `insetGapSpan`; always written before it is read. */
const gapSpan: GapSpan = { start: 0, length: 0 };

interface NodeDatumParams {
    nodeDatumScratch: PreparedBarNodeDatumState;
    datumIndex: number;
    x: number;
    width: number;
    // Kept raw (possibly bigint) so yScale.convert() positions values beyond Number.MAX_VALUE proportionally.
    yStart: AgNumericValue;
    yEnd: AgNumericValue;
    yRange: AgNumericValue;
    featherRatio: number;
    opacity: number;
}

interface BarNodeDatum extends CartesianSeriesNodeDatum, ErrorBoundSeriesNodeDatum, GapPickDatum, Readonly<Point> {
    readonly xValue: string | number;
    readonly yValue: string | number;
    readonly cumulativeValue: number;
    readonly phantom: boolean;
    readonly width: number;
    readonly height: number;
    readonly opacity: number | undefined;
    readonly topLeftCornerRadius: boolean;
    readonly topRightCornerRadius: boolean;
    readonly bottomRightCornerRadius: boolean;
    readonly bottomLeftCornerRadius: boolean;
    readonly featherRatio: number;
    readonly clipBBox: BBox | undefined;
    readonly crisp: boolean;
    readonly label?: BarNodeLabelDatum;
    style?: Required<NormalisedBarSeriesStyle> & AgItemShadowStyle;
}

const drawnBarBounds = (datum: BarNodeDatum) => datum.clipBBox;

interface BarSeriesNodeDataContext extends AbstractBarSeriesNodeDataContext<BarNodeDatum> {
    phantomNodeData: BarNodeDatum[];
    styles: SeriesNodeStyleContext<NormalisedBarSeriesStyle>;
    segments?: Segment[];
}

/**
 * Consolidated type interface for BarSeries.
 * Defines all type parameters in one place for the series.
 */
interface BarSeriesTypes {
    readonly node: BarShape<BarNodeDatum>;
    readonly options: NormalisedBarSeriesOwnOptions;
    readonly datum: BarNodeDatum;
    readonly label: BarNodeDatum;
    readonly context: BarSeriesNodeDataContext;
    readonly stackContext: never;
    readonly createNodeDataContext: BarSeriesNodeDatumContext;
}

type BarAnimationData = AbstractBarSeriesAnimationData<BarSeriesTypes>;

const BAR_STYLE_KEYS = [
    'cornerRadius',
    'fill',
    'fillOpacity',
    'lineDash',
    'lineDashOffset',
    'stroke',
    'strokeOpacity',
    'strokeWidth',
] as const;

export class BarSeries extends AbstractBarSeries<BarSeriesTypes> {
    static override readonly className = 'BarSeries';
    static readonly type = 'bar' as const;

    override createNodeParams(datum: BarNodeDatum) {
        return {
            ...super.createNodeParams(datum),
            xKey: this.options.xKey,
            yKey: this.options.yKey,
        };
    }

    protected override getUnsetHighlightOpacity() {
        return 1;
    }

    override connectsToYAxis = true;

    private readonly aggregationManager = new AggregationManager<BarSeriesDataAggregationFilter>();

    private nodeDatumContext: BarSeriesNodeDatumContext | undefined = undefined;
    private datumGroupIndexCache: { source: GroupedData<any>; index: Int32Array } | undefined;

    override get pickModeAxis() {
        return this.options.sparklineMode ? 'main' : undefined;
    }

    protected phantomGroup = this.contentGroup.appendChild(new Group({ name: 'phantom', zIndex: -1 }));
    private phantomSelection: Selection<BarNodeDatum, BarShape<BarNodeDatum>> = Selection.select(
        this.phantomGroup,
        () => this.nodeFactory(),
        false
    );

    readonly phantomHighlightGroup = this.highlightGroup.appendChild(
        new Group({ name: `${this.internalId}-highlight-node` })
    );
    private phantomHighlightSelection: Selection<BarNodeDatum, BarShape<BarNodeDatum>> = Selection.select(
        this.phantomHighlightGroup,
        () => this.nodeFactory(),
        false
    );

    constructor(moduleCtx: DynamicContext<ChartRegistry>) {
        super({
            moduleCtx,
            propertyKeys: DEFAULT_CARTESIAN_DIRECTION_KEYS,
            propertyNames: DEFAULT_CARTESIAN_DIRECTION_NAMES,
            categoryKey: 'xValue',
            pickModes: [
                SeriesNodePickMode.AXIS_ALIGNED, // Only used in sparklineMode
                SeriesNodePickMode.NEAREST_NODE,
                SeriesNodePickMode.EXACT_SHAPE_MATCH,
            ],
            pathsPerSeries: [],
            datumSelectionGarbageCollection: false,
            animationAlwaysUpdateSelections: true,
            animationResetFns: {
                datum: resetBarSelectionsFn,
                label: resetLabelFn,
            },
        });

        this.phantomGroup.opacity = 0.2;
        this.phantomHighlightGroup.opacity = 0.2;
    }

    private usesGap(): boolean {
        return this.nodeDatumContext != null && this.nodeDatumContext.halfGap > 0;
    }

    protected override initQuadTree(quadtree: QuadtreeNearest<BarNodeDatum>) {
        if (this.usesGap()) {
            const nodeData = this.contextNodeData?.nodeData ?? [];
            addGapPickBoxesToQuadtree(quadtree, nodeData, this.nodeDatumContext!.barAlongX, drawnBarBounds);
        } else {
            super.initQuadTree(quadtree);
        }
    }

    protected override pickNodesExactShape(point: Point): SeriesNodePickMatch[] {
        const picks = super.pickNodesExactShape(point);
        if (picks.length !== 0 || !this.usesGap()) return picks;
        return pickGapStrip(this, point, drawnBarBounds);
    }

    override async processData(dataController: DataController) {
        this.datumGroupIndexCache = undefined;
        if (!this.data) return;

        const { xKey, yKey, yFilterKey, normalizedTo } = this.options;
        const { seriesGrouping: { groupIndex = this.id } = {}, data } = this;
        const stackCount = this.seriesGrouping?.stackCount ?? 0;
        const stacked = stackCount > 1 || normalizedTo != null;
        const grouped = stacked;

        const animationEnabled = !this.ctx.animationManager.isSkipped();

        const xScale = this.getCategoryAxis()?.scale;
        const yScale = this.getValueAxis()?.scale;

        const { isContinuousX, xScaleType, yScaleType } = this.getScaleInformation({ xScale, yScale });

        const visibleProps = this.visible ? {} : { forceValue: 0 };
        const allowNullKey = this.options.allowNullKeys ?? false;
        const props: PropertyDefinition<any>[] = [
            keyProperty(xKey, xScaleType, { id: 'xValue', allowNullKey }),
            valueProperty(yKey, yScaleType, { id: 'yValue-raw', invalidValue: null, ...visibleProps }),
        ];
        const normalizeGroups: string[] = [];

        if (stacked) {
            const stackGroupName = `bar-stack-${groupIndex}-yValues`;
            const stackGroupTrailingName = `${stackGroupName}-trailing`;
            normalizeGroups.push(stackGroupName, stackGroupTrailingName);

            props.push(
                ...groupAccumulativeValueProperty(
                    yKey,
                    'normal',
                    {
                        id: 'yValue-end',
                        rangeId: 'yValue-range',
                        invalidValue: null,
                        missingValue: 0,
                        groupId: stackGroupName,
                        separateNegative: true,
                        ...visibleProps,
                    },
                    yScaleType
                ),
                ...groupAccumulativeValueProperty(
                    yKey,
                    'trailing',
                    {
                        id: 'yValue-start',
                        invalidValue: null,
                        missingValue: 0,
                        groupId: stackGroupTrailingName,
                        separateNegative: true,
                        ...visibleProps,
                    },
                    yScaleType
                )
            );
        }

        if (yFilterKey != null) {
            props.push(
                valueProperty(yFilterKey, yScaleType, {
                    id: 'yFilterValue-raw',
                    invalidValue: null,
                    ...visibleProps,
                })
            );

            if (stacked) {
                const filterStackGroupName = `bar-stack-${groupIndex}-yFilterValues`;
                const filterStackGroupTrailingName = `${filterStackGroupName}-trailing`;
                normalizeGroups.push(filterStackGroupName, filterStackGroupTrailingName);

                props.push(
                    ...groupAccumulativeValueProperty(
                        yFilterKey,
                        'normal',
                        {
                            id: 'yFilterValue-end',
                            rangeId: 'yFilterValue-range',
                            invalidValue: null,
                            missingValue: 0,
                            groupId: filterStackGroupName,
                            separateNegative: true,
                            ...visibleProps,
                        },
                        yScaleType
                    ),
                    ...groupAccumulativeValueProperty(
                        yFilterKey,
                        'trailing',
                        {
                            id: 'yFilterValue-start',
                            invalidValue: null,
                            missingValue: 0,
                            groupId: filterStackGroupTrailingName,
                            separateNegative: true,
                            ...visibleProps,
                        },
                        yScaleType
                    ),
                    filterValidation(this.id, 'yValue-raw', 'yFilterValue-raw')
                );
            }
        }

        if (isContinuousX) {
            props.push(SMALLEST_KEY_INTERVAL, LARGEST_KEY_INTERVAL);
        }

        if (isFiniteNumber(normalizedTo)) {
            props.push(normaliseGroupTo(normalizeGroups, Math.abs(normalizedTo)));
        }
        if (this.needsDataModelDiff() && this.processedData) {
            props.push(diff(this.id, this.processedData));
        }
        if (animationEnabled || !grouped) {
            props.push(animationValidation());
        }

        const { dataModel, processedData } = await this.requestDataModel<any, any, true>(dataController, data, {
            props,
            groupByKeys: grouped,
            groupByData: !grouped,
        });

        this.aggregateData(dataModel, processedData);

        this.smallestDataInterval = processedData.reduced?.smallestKeyInterval;
        this.largestDataInterval = processedData.reduced?.largestKeyInterval;

        this.updateDatumValidKeys();

        this.animationState.transition('updateData');
    }

    private yCumulativeKey(dataModel: DataModel<any, any>) {
        return dataModel.hasColumnById(this, 'yValue-end') ? 'yValue-end' : 'yValue-raw';
    }

    protected override gapValueColumn() {
        const { dataModel, processedData } = this;
        if (dataModel == null || processedData == null) return;
        return dataModel.resolveColumnById(this, 'yValue-raw', processedData, 'mixed-numeric');
    }

    override getSeriesDomain(direction: ChartAxisDirection): DomainWithMetadata<any> {
        const { processedData, dataModel } = this;

        if (dataModel == null || processedData == null) return { domain: [] };

        if (direction === this.getCategoryDirection()) {
            if (this.describesOtherSeries()) return { domain: [] };

            const keyDef = dataModel.resolveProcessedDataDefById(this, 'xValue');
            const keys = dataModel.getDomain(this, 'xValue', 'key', processedData);
            if (keyDef?.def.type === 'key' && keyDef.def.valueType === 'category') {
                return keys;
            }
            return { domain: this.padBandExtent(keys.domain) };
        }

        let yExtent: any[];
        if (processedData.reduced?.filteredValueExceedUnfiltered === true) {
            yExtent = this.domainForClippedRange(direction, ['yFilterValue-end'], 'xValue');
        } else {
            const yKey = this.yCumulativeKey(dataModel);
            yExtent = this.domainForClippedRange(direction, [yKey], 'xValue');

            // The stacked filter columns are normalised alongside the base ones; the raw column never is,
            // so unioning it into a normalised extent stretches the axis to raw magnitudes.
            const filterKey = dataModel.hasColumnById(this, 'yFilterValue-end')
                ? 'yFilterValue-end'
                : 'yFilterValue-raw';
            const yFilterExtent = dataModel.hasColumnById(this, filterKey)
                ? dataModel.getDomain(this, filterKey, 'value', processedData).domain
                : undefined;
            if (yFilterExtent != null) {
                // minValue/maxValue (not Math.min/max, which throw on bigint) preserve exact bigint endpoints.
                yExtent = [minValue(yExtent[0], yFilterExtent[0]), maxValue(yExtent[1], yFilterExtent[1])];
            }
        }

        const yAxis = this.getValueAxis();
        if (yAxis?.scale.type === 'number') {
            return { domain: fixNumericExtent(extendDomainToZero(yExtent)) };
        } else {
            return { domain: fixNumericExtent(yExtent) };
        }
    }

    override getSeriesRange(direction: ChartAxisDirection, visibleRange: [number, number]): [number, number] | [] {
        const selfDirection = this.options.direction === 'horizontal' ? ChartAxisDirection.X : ChartAxisDirection.Y;
        if (selfDirection !== direction) return [];
        const yKey = this.yCumulativeKey(this.dataModel!);
        const [y0, y1] = this.domainForVisibleRange(ChartAxisDirection.Y, [yKey], 'xValue', visibleRange);
        // domainForVisibleRange may yield a bigint; minValue/maxValue avoid the Math.min/max throw, toNumber narrows once.
        return [toNumber(minValue(y0, 0)), toNumber(maxValue(y1, 0))];
    }

    override getZoomRangeFittingItems(
        xVisibleRange: [number, number],
        yVisibleRange: [number, number] | undefined,
        minVisibleItems: number
    ): { x: [number, number]; y: [number, number] | undefined } | undefined {
        const yKey = this.yCumulativeKey(this.dataModel!);
        return this.zoomFittingVisibleItems('xValue', [yKey], xVisibleRange, yVisibleRange, minVisibleItems);
    }

    override getVisibleItems(
        xVisibleRange: [number, number],
        yVisibleRange: [number, number] | undefined,
        minVisibleItems: number
    ): number {
        const yKey = this.yCumulativeKey(this.dataModel!);
        return this.countVisibleItems('xValue', [yKey], xVisibleRange, yVisibleRange, minVisibleItems);
    }

    protected override createBucketLookupFeature(): BucketLookupFeature {
        return new SplitBucketLookupManager({
            series: this,
            getXAxis: () => this.getCategoryAxis(),
            getDataModel: () => this.dataModel,
            getProcessedData: () => this.processedData,
            aggregationManager: this.aggregationManager,
            dataSelectionService: this.ctx.dataSelectionService,
            domainKey: 'key',
            getYColumnId: (dataModel) => this.yCumulativeKey(dataModel),
            canonicalExtremaSlots: [AGGREGATION_INDEX_Y_MAX],
        });
    }

    private aggregateData(dataModel: DataModel<any, any, any>, processedData: ProcessedData<any>) {
        this.aggregationManager.markStale(processedData.input.count);

        if (processedDataIsAnimatable(processedData)) return;

        const xAxis = this.getCategoryAxis();
        if (xAxis == null) return;

        const targetRange = this.estimateTargetRange();

        this.aggregationManager.aggregate({
            computePartial: (existingFilters) =>
                aggregateBarDataFromDataModelPartial(
                    xAxis.scale.type,
                    dataModel,
                    processedData,
                    this,
                    targetRange,
                    existingFilters
                ),
            computeFull: (existingFilters) =>
                aggregateBarDataFromDataModel(xAxis.scale.type, dataModel, processedData, this, existingFilters),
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

    private estimateTargetRange(): number {
        const xAxis = this.getCategoryAxis();
        if (xAxis?.scale?.range) {
            const [r0, r1] = xAxis.scale.range;
            return Math.abs(r1 - r0);
        }
        // Fallback: estimate from chart dimensions
        return this.ctx.scene?.canvas?.width ?? 800;
    }

    /**
     * Creates shared context for node datum creation/update operations.
     * This context is instantiated once and reused across all datum operations
     * to minimize memory allocations. Only caches values that are expensive to
     * compute - cheap property lookups use `this` directly.
     */
    protected override createNodeDatumContext(
        xAxis: ChartAxis,
        yAxis: ChartAxis
    ): BarSeriesNodeDatumContext | undefined {
        this.nodeDatumContext = undefined;

        const { dataModel, processedData } = this;
        if (!dataModel || !processedData) return undefined;

        const rawData = processedData.dataSources?.get(this.id);
        if (rawData == null) return undefined;

        const xScale = xAxis.scale;
        const yScale = yAxis.scale;
        const range = Math.abs(xScale.range[1] - xScale.range[0]);

        // Ensure we have the aggregation level needed for the current range
        // This will force-compute deferred levels if necessary
        this.aggregationManager.ensureLevelForRange(range);

        const dataAggregationFilter = this.aggregationManager.getFilterForRange(range);
        this.ensureBucketLookupFeature()?.setActiveFilter(processedData, dataAggregationFilter);
        const filteredValueExceedUnfiltered = processedData.reduced?.filteredValueExceedUnfiltered ?? false;
        const isStacked = dataModel.hasColumnById(this, 'yValue-start');
        // A legend-hidden neighbour contributes no segment, so it must not block a label's outside placement.
        const stackNeighbours = this.ctx.seriesStateManager.getVisibleStackNeighbours(this);
        const { label } = this.options;
        // OPTIMIZATION: every consumer of the geometry below sits behind a `label.enabled` check on the
        // per-datum path, so a disabled label must not resolve any of it.
        const labelsEnabled = label.enabled;
        const labelPlacements = toArray(label.placement);
        if (labelPlacements.length === 0) labelPlacements.push('inside-center');
        const labelPlacement = labelPlacements[0];
        const placementStyle = labelPlacement?.startsWith('inside') ? label.insideStyle : label.outsideStyle;
        const plotRegion = labelsEnabled ? this.resolveLabelPlotRegion(label.collision) : undefined;
        // Full drawn-box extent (padding + border half-stroke) facing the bar, so the anchor keeps the
        // box's outer edge — not just its padding boundary — `spacing` from the bar.
        const boxPadding = labelsEnabled
            ? resolvePlacementLabelBoxExtent(label, placementStyle)
            : { bottom: 0, left: 0, right: 0, top: 0 };
        const alwaysShow = label.collision.alwaysShow;
        const labelFit = labelsEnabled ? resolveLabelFit(label, !alwaysShow) : undefined;
        const canIncrementallyUpdate = this.canIncrementallyUpdateNodes(dataAggregationFilter != null);

        const { groupOffset, barOffset, barWidth, bandwidth } = this.getBarDimensions();

        let yStartValues: AgNumericValue[] | undefined;
        let yEndValues: AgNumericValue[] | undefined;
        let yFilterValues: AgNumericValue[] | undefined;
        let yFilterStartValues: AgNumericValue[] | undefined;
        let yFilterEndValues: AgNumericValue[] | undefined;
        if (filteredValueExceedUnfiltered) {
            yStartValues = dataModel.resolveColumnById(this, 'yFilterValue-start', processedData, 'mixed-numeric');
            yEndValues = dataModel.resolveColumnById(this, 'yFilterValue-end', processedData, 'mixed-numeric');
            yFilterValues = undefined;
        } else {
            const isCrossFilteringEnabled = dataModel.hasColumnById(this, 'yFilterValue-raw');

            yStartValues = isStacked
                ? dataModel.resolveColumnById(this, 'yValue-start', processedData, 'mixed-numeric')
                : undefined;
            yEndValues = isStacked
                ? dataModel.resolveColumnById(this, 'yValue-end', processedData, 'mixed-numeric')
                : undefined;
            yFilterValues = isCrossFilteringEnabled
                ? dataModel.resolveColumnById(this, 'yFilterValue-raw', processedData, 'mixed-numeric')
                : undefined;
            if (isCrossFilteringEnabled && dataModel.hasColumnById(this, 'yFilterValue-end')) {
                yFilterStartValues = dataModel.resolveColumnById(
                    this,
                    'yFilterValue-start',
                    processedData,
                    'mixed-numeric'
                );
                yFilterEndValues = dataModel.resolveColumnById(
                    this,
                    'yFilterValue-end',
                    processedData,
                    'mixed-numeric'
                );
            }
        }

        this.nodeDatumContext = {
            dataSource: rawData,
            rawData: rawData.data,
            xValues: dataModel.resolveKeysById(this, 'xValue', processedData),
            yRawValues: dataModel.resolveColumnById(this, 'yValue-raw', processedData, 'mixed-numeric'),
            yStartValues,
            yEndValues,
            yFilterValues,
            yFilterStartValues,
            yFilterEndValues,
            xScale,
            yScale,
            xAxis,
            yAxis,
            groupOffset,
            barOffset,
            barWidth,
            bandwidth,
            logProfileStep: this.logProfileStep(xAxis),
            range,
            yReversed: yAxis.isReversed(),
            crossReversed: this.getCategoryAxis()?.isReversed() ?? false,
            stackedTowardStart: isStacked && stackNeighbours.before,
            stackedTowardEnd: isStacked && stackNeighbours.after,
            plotRegion,
            // 0n keeps a bigint y-domain on the full-precision convert() path (a numeric 0 narrows to Number).
            bboxBottom: yScale.convert(0n),
            boxPadding,
            labelBoxExtent: expandPlacementLabelBoxExtent(label),
            itemPadding: itemLabelInset(this.options.itemPadding, this.options.stroke, this.options.strokeWidth),
            restingLabelStyles: this.restingStyles.enabled,
            crisp:
                dataAggregationFilter == null &&
                (this.options.crisp ??
                    // Profile bars tile fractional steps, which snapped edges would break into uneven gaps.
                    (!this.isProfile() &&
                        checkCrisp(
                            xAxis?.scale,
                            xAxis?.visibleRange,
                            this.smallestDataInterval,
                            this.largestDataInterval
                        ))),
            halfGap: isStacked ? (this.options.gap ?? 0) / 2 : 0,
            isStacked,
            filteredValueExceedUnfiltered,
            animationEnabled: !this.ctx.animationManager.isSkipped(),
            dataAggregationFilter,
            canIncrementallyUpdate,
            phantomNodes: canIncrementallyUpdate ? (this.contextNodeData!.phantomNodeData ?? []) : [],
            nodes: canIncrementallyUpdate ? this.contextNodeData!.nodeData : [],
            labels: canIncrementallyUpdate ? this.contextNodeData!.labelData : [],
            nodeIndex: 0,
            phantomIndex: 0,
            barAlongX: this.getBarDirection() === ChartAxisDirection.X,
            shouldFlipXY: this.shouldFlipXY(),
            xKey: this.options.xKey,
            yKey: this.options.yKey,
            xName: this.options.xName,
            yName: this.options.yName,
            legendItemName: this.options.legendItemName,
            label,
            labelPlacement,
            labelPlacements,
            labelUsesCandidates: barLabelUsesPositionedCandidates(
                label.orientation,
                label.placement,
                alwaysShow,
                labelFit
            ),
            labelHideable: !alwaysShow,
            labelRotation: barLabelRotation(toArray(label.orientation)[0]),
            labelResolvesOrientation: barLabelResolvesOrientation(label.orientation),
            labelFit,
            overlayPlugins: labelsEnabled ? this.overlayPlugins() : [],
            yDomain: this.getSeriesDomain(ChartAxisDirection.Y).domain,
        };
        return this.nodeDatumContext;
    }

    /**
     * Computes the x position for a datum at the given index.
     */
    private computeXPosition(ctx: BarSeriesNodeDatumContext, datumIndex: number): number {
        const xValue = ctx.xValues[datumIndex];
        const { logProfileStep } = ctx;
        if (logProfileStep != null) {
            const start = this.logProfileLevelStart(ctx.xScale, xValue, logProfileStep);
            const offset = ctx.groupOffset + ctx.barOffset + ctx.bandwidth / 2;
            return start + offset * this.logProfileLevelRatio(ctx, xValue, logProfileStep);
        }
        const x = ctx.xScale.convert(xValue);
        if (!Number.isFinite(x)) return Number.NaN;
        return x + ctx.groupOffset + ctx.barOffset + this.getDatumOffset(xValue);
    }

    private computeBarWidth(ctx: BarSeriesNodeDatumContext, datumIndex: number): number {
        const { logProfileStep } = ctx;
        if (logProfileStep == null) return ctx.barWidth;
        return ctx.barWidth * this.logProfileLevelRatio(ctx, ctx.xValues[datumIndex], logProfileStep);
    }

    private logProfileLevelRatio(ctx: BarSeriesNodeDatumContext, xValue: unknown, step: number) {
        return this.logProfileLevelWidth(ctx.xScale, xValue, step) / ctx.bandwidth;
    }

    private resolveFilterStackValue(
        ctx: BarSeriesNodeDatumContext,
        datumIndex: number,
        yFilterValue: number | undefined
    ): number | undefined {
        const { yFilterStartValues, yFilterEndValues } = ctx;
        if (yFilterValue == null || yFilterStartValues == null || yFilterEndValues == null) return yFilterValue;
        // A null filter value is skipped by the stack accumulator and normalises to undefined; fall back to the
        // raw value so such a datum keeps drawing a zero-height overlay rather than NaN geometry.
        const delta = Number(yFilterEndValues[datumIndex]) - Number(yFilterStartValues[datumIndex]);
        return Number.isFinite(delta) ? delta : yFilterValue;
    }

    private prepareNodeDatumState(
        ctx: BarSeriesNodeDatumContext,
        nodeDatumScratch: PreparedBarNodeDatumState,
        datumIndex: number,
        yStart: AgNumericValue,
        yEnd: AgNumericValue
    ): PreparedBarNodeDatumState | undefined {
        // isContinuous accepts any bigint; Number.isFinite rejects every bigint (it never coerces them).
        if (!isContinuous(yEnd)) {
            return undefined;
        }

        const xValue = ctx.xValues[datumIndex];
        if (xValue === undefined && !this.options.allowNullKeys) {
            return undefined;
        }

        const datum = ctx.dataSource?.data[datumIndex];
        const yRawValue = ctx.yRawValues[datumIndex];
        const yFilterValue = ctx.yFilterValues == null ? undefined : Number(ctx.yFilterValues[datumIndex]);
        if (yFilterValue != null && !Number.isFinite(yFilterValue)) {
            return undefined;
        }

        const labelText =
            ctx.label.enabled && yRawValue != null
                ? this.getLabelText<AgBarSeriesLabelFormatterParams>(
                      yFilterValue ?? yRawValue,
                      datum,
                      ctx.yKey,
                      'y',
                      ctx.yDomain,
                      this.options.label,
                      {
                          datum,
                          value: yFilterValue ?? yRawValue,
                          xKey: ctx.xKey,
                          yKey: ctx.yKey,
                          xName: ctx.xName,
                          yName: ctx.yName,
                          legendItemName: ctx.legendItemName,
                      }
                  )
                : undefined;

        const isPositive = yRawValue >= 0 && !Object.is(yRawValue, -0);

        nodeDatumScratch.datum = datum;
        nodeDatumScratch.xValue = xValue;
        nodeDatumScratch.yRawValue = yRawValue;
        nodeDatumScratch.yFilterValue = yFilterValue;
        nodeDatumScratch.yFilterStackValue = this.resolveFilterStackValue(ctx, datumIndex, yFilterValue);
        nodeDatumScratch.labelText = labelText;
        nodeDatumScratch.inset = yFilterValue != null && yFilterValue > yRawValue;
        nodeDatumScratch.isPositive = isPositive;
        nodeDatumScratch.precomputedBottomY = yFilterValue == null ? undefined : ctx.yScale.convert(yStart);
        nodeDatumScratch.precomputedIsUpward = yFilterValue == null ? undefined : isPositive !== ctx.yReversed;

        return nodeDatumScratch;
    }

    /**
     * Creates a skeleton BarNodeDatum with minimal required fields.
     * The node will be populated by updateNodeDatum.
     */
    private createSkeletonNodeDatum(
        ctx: BarSeriesNodeDatumContext,
        params: NodeDatumParams,
        phantom: boolean
    ): BarNodeDatum {
        // Note: prepareNodeDatumState has already been called and succeeded before this method is invoked,
        // so params.nodeDatumScratch should have valid values, but we use safe defaults for TypeScript.
        const scratch = params.nodeDatumScratch;
        return {
            series: this,
            datum: scratch.datum,
            datumIndex: params.datumIndex,
            cumulativeValue: 0,
            phantom,
            xValue: scratch.xValue ?? '',
            yValue: 0,
            yKey: ctx.yKey,
            xKey: ctx.xKey,
            capDefaults: {
                lengthRatioMultiplier: 0,
                lengthMax: 0,
            },
            x: 0,
            y: 0,
            width: 0,
            height: 0,
            midPoint: { x: 0, y: 0 },
            opacity: params.opacity,
            featherRatio: params.featherRatio,
            topLeftCornerRadius: false,
            topRightCornerRadius: false,
            bottomRightCornerRadius: false,
            bottomLeftCornerRadius: false,
            clipBBox: undefined,
            pickStart: 0,
            pickLength: 0,
            pickBBox: undefined,
            crisp: ctx.crisp,
            label: undefined,
            missing: false,
            focusable: !phantom,
        };
    }

    /**
     * Creates a BarNodeDatum (and optionally a phantom node) for a single data point.
     * Creates skeleton nodes and uses updateNodeDatum to populate them with calculated values.
     */
    private createNodeDatum(ctx: BarSeriesNodeDatumContext, params: NodeDatumParams): CreateNodeDatumResult {
        const prepared = this.prepareNodeDatumState(
            ctx,
            params.nodeDatumScratch,
            params.datumIndex,
            params.yStart,
            params.yEnd
        );
        if (!prepared) {
            return { nodeData: undefined, phantomNodeData: undefined };
        }

        const nodeData = this.createSkeletonNodeDatum(ctx, params, false);
        this.updateNodeDatum(ctx, nodeData, params, prepared);

        let phantomNodeData: BarNodeDatum | undefined;
        if (prepared.yFilterValue != null) {
            phantomNodeData = this.createSkeletonNodeDatum(ctx, params, true);
            this.updateNodeDatum(ctx, phantomNodeData, params);
        }

        return { nodeData, phantomNodeData };
    }

    /**
     * Updates an existing BarNodeDatum in-place for value-only changes.
     * This is more efficient than recreating the entire node when only data values change
     * but the structure (insertions/removals) remains the same.
     */
    private updateNodeDatum(
        ctx: BarSeriesNodeDatumContext,
        node: BarNodeDatum,
        params: NodeDatumParams,
        prepared?: PreparedBarNodeDatumState
    ): void {
        prepared ??= this.prepareNodeDatumState(
            ctx,
            params.nodeDatumScratch,
            params.datumIndex,
            params.yStart,
            params.yEnd
        );
        if (!prepared) {
            return;
        }

        const mutableNode = node as Mutable<BarNodeDatum>;

        const phantom = node.phantom;
        const prevY = params.yStart;
        const yValue = phantom ? prepared.yFilterValue! : (prepared.yFilterValue ?? prepared.yRawValue);
        // Metadata only (tooltips/error-bars); geometry below uses the exact bigint, so narrowing here is fine.
        const cumulativeValue = phantom ? prepared.yFilterValue! : (prepared.yFilterValue ?? Number(params.yEnd));
        // Full-precision plotted value for display surfaces (crosshair); cross-filtered values are already narrowed.
        const cumulativeValueExact = phantom ? prepared.yFilterValue! : (prepared.yFilterValue ?? params.yEnd);
        const nodeLabelText = phantom ? undefined : prepared.labelText;

        // Non-filtered: params.yEnd stays in domain space (possibly bigint) for a full-precision convert().
        // Cross-filter: params.yStart is in normalised stack space, so the overlay is sized by the normalised
        // filter delta (already Number-narrowed, so currY is Number) rather than the raw filter value.
        const yFilterGeometryValue = prepared.yFilterStackValue;

        let currY: AgNumericValue;
        if (phantom || yFilterGeometryValue == null) {
            currY = params.yEnd;
        } else {
            currY = Number(params.yStart) + yFilterGeometryValue;
        }

        let nodeYRange: AgNumericValue;
        if (phantom || yFilterGeometryValue == null) {
            nodeYRange = params.yRange;
        } else {
            nodeYRange = Math.max(Number(params.yStart) + yFilterGeometryValue, Number(params.yRange));
        }

        let crossScale: number | undefined;
        if (phantom) {
            crossScale = undefined;
        } else if (prepared.inset) {
            crossScale = 0.6;
        } else {
            crossScale = undefined;
        }

        const isUpward = prepared.precomputedIsUpward ?? prepared.isPositive !== ctx.yReversed;

        const y = ctx.yScale.convert(currY);
        const bottomY = prepared.precomputedBottomY ?? ctx.yScale.convert(prevY);
        const bboxHeight = ctx.yScale.convert(nodeYRange);

        const xOffset = params.width * 0.5 * (1 - (crossScale ?? 1));
        let rectX = ctx.barAlongX ? Math.min(y, bottomY) : params.x + xOffset;
        let rectY = ctx.barAlongX ? params.x + xOffset : Math.min(y, bottomY);
        let rectWidth = ctx.barAlongX ? Math.abs(bottomY - y) : params.width * (crossScale ?? 1);
        let rectHeight = ctx.barAlongX ? params.width * (crossScale ?? 1) : Math.abs(bottomY - y);

        if (ctx.halfGap > 0) {
            gapSpan.start = ctx.barAlongX ? rectX : rectY;
            gapSpan.length = ctx.barAlongX ? rectWidth : rectHeight;
            mutableNode.pickStart = gapSpan.start;
            mutableNode.pickLength = gapSpan.length;

            const edges = barGapEdges(
                params.yStart,
                params.yEnd,
                params.yRange,
                currY,
                phantom || yFilterGeometryValue == null
            );
            if (edges !== 0) {
                insetGapSpan(gapSpan, ctx.halfGap, edges, bottomY <= y);
                if (ctx.barAlongX) {
                    rectX = gapSpan.start;
                    rectWidth = gapSpan.length;
                } else {
                    rectY = gapSpan.start;
                    rectHeight = gapSpan.length;
                }
            }
        }

        const barRectX = ctx.barAlongX ? Math.min(ctx.bboxBottom, bboxHeight) : params.x + xOffset;
        const barRectY = ctx.barAlongX ? params.x + xOffset : Math.min(ctx.bboxBottom, bboxHeight);
        const barRectWidth = ctx.barAlongX ? Math.abs(ctx.bboxBottom - bboxHeight) : params.width * (crossScale ?? 1);
        const barRectHeight = ctx.barAlongX ? params.width * (crossScale ?? 1) : Math.abs(ctx.bboxBottom - bboxHeight);

        mutableNode.datum = prepared.datum;
        mutableNode.datumIndex = params.datumIndex;
        mutableNode.cumulativeValue = cumulativeValue;
        mutableNode.cumulativeValueExact = cumulativeValueExact;
        mutableNode.xValue = prepared.xValue;
        mutableNode.yValue = yValue;
        mutableNode.x = barRectX;
        mutableNode.y = barRectY;
        mutableNode.width = barRectWidth;
        mutableNode.height = barRectHeight;

        const mutableMidPoint = mutableNode.midPoint as Mutable<Point>;
        mutableMidPoint.x = rectX + rectWidth / 2;
        mutableMidPoint.y = rectY + rectHeight / 2;

        const lengthRatioMultiplier = ctx.shouldFlipXY ? rectHeight : rectWidth;
        mutableNode.capDefaults.lengthRatioMultiplier = lengthRatioMultiplier;
        mutableNode.capDefaults.lengthMax = lengthRatioMultiplier;

        mutableNode.opacity = params.opacity;
        mutableNode.featherRatio = params.featherRatio;
        mutableNode.topLeftCornerRadius = ctx.barAlongX !== isUpward;
        mutableNode.topRightCornerRadius = isUpward;
        mutableNode.bottomRightCornerRadius = ctx.barAlongX === isUpward;
        mutableNode.bottomLeftCornerRadius = !isUpward;

        const existingClipBBox = mutableNode.clipBBox;
        if (existingClipBBox) {
            existingClipBBox.x = rectX;
            existingClipBBox.y = rectY;
            existingClipBBox.width = rectWidth;
            existingClipBBox.height = rectHeight;
        } else {
            mutableNode.clipBBox = new BBox(rectX, rectY, rectWidth, rectHeight);
        }

        mutableNode.crisp = ctx.crisp;

        const rect = { x: rectX, y: rectY, width: rectWidth, height: rectHeight };
        let endOverhang: BarEndOverhang | undefined;
        if (nodeLabelText != null && ctx.overlayPlugins.length > 0) {
            for (const plugin of ctx.overlayPlugins) {
                plugin.updateNodeDatum?.(node);
            }
            endOverhang = barEndOverhang(node, rect, isUpward, ctx.barAlongX, ctx.label.spacing);
        }
        const itemPadding =
            nodeLabelText != null && ctx.restingLabelStyles
                ? this.restingStyles.labelInset(
                      node,
                      this.options.itemPadding,
                      this.options.stroke,
                      this.options.strokeWidth
                  )
                : ctx.itemPadding;
        if (nodeLabelText == null) {
            mutableNode.label = undefined;
        } else if (ctx.labelUsesCandidates) {
            // A candidate per placement × orientation, each footprint inflated by padding and border stroke;
            // the engine picks the first that fits its region, so the first is baked in as a safe default.
            const text = measureLabelText(nodeLabelText, ctx.label);
            const orientations = toArray(ctx.label.orientation);
            if (orientations.length === 0) orientations.push('horizontal');
            const candidates = buildBarLabelCandidates({
                isUpward,
                isVertical: !ctx.barAlongX,
                placements: ctx.labelPlacements,
                orientations,
                spacing: ctx.label.spacing,
                endOverhang,
                label: ctx.label,
                textWidth: text.width,
                textHeight: text.height,
                rect,
                crossReversed: ctx.crossReversed,
                rejectOutsideStart: ctx.stackedTowardStart,
                rejectOutsideEnd: ctx.stackedTowardEnd,
                hideable: ctx.labelHideable,
                plotRegion: ctx.plotRegion,
                fitted: ctx.labelFit != null,
                text: nodeLabelText,
                itemPadding,
            });
            if (candidates.length === 0) {
                // Every placement points into a stacked neighbour, so there is nowhere left to put a
                // label that may be hidden.
                mutableNode.label = undefined;
            } else {
                const { anchor, region, placement } = candidates[0];
                const existingLabel = mutableNode.label;
                if (existingLabel) {
                    existingLabel.text = nodeLabelText;
                    existingLabel.fittedText = undefined;
                    existingLabel.fittedFontSize = undefined;
                    existingLabel.x = anchor.x;
                    existingLabel.y = anchor.y;
                    existingLabel.textAlign = anchor.textAlign;
                    existingLabel.textBaseline = anchor.textBaseline;
                    existingLabel.rotation = ctx.labelRotation;
                    existingLabel.region = region;
                    existingLabel.offsetX = 0;
                    existingLabel.offsetY = 0;
                    existingLabel.placement = placement;
                    existingLabel.candidates = candidates;
                } else {
                    mutableNode.label = {
                        text: nodeLabelText,
                        x: anchor.x,
                        y: anchor.y,
                        textAlign: anchor.textAlign,
                        textBaseline: anchor.textBaseline,
                        rotation: ctx.labelRotation,
                        region,
                        offsetX: 0,
                        offsetY: 0,
                        placement,
                        candidates,
                    };
                }
            }
        } else {
            // Single-placement fast path: the placement is baked unconditionally; only an orientation
            // array (if any) is later resolved against the bar rect by the placement engine.
            const { labelPlacement: placement, labelRotation: rotation } = ctx;
            // Inside labels fit within the bar rect; outside labels sit beside it, so leave them unbound.
            // The rect is only needed to bound the fit or to resolve orientation, so skip it otherwise.
            const isInside = placement == null || placement.startsWith('inside');
            const spacing = barPlacementSpacing(ctx.label.spacing, placement, endOverhang);
            // Region reserves the anchored-side spacing gap; container is that region minus the box.
            const bounds =
                isInside && (ctx.labelFit != null || ctx.labelResolvesOrientation)
                    ? insideBarLabelBounds(
                          rect,
                          placement ?? 'inside-center',
                          isUpward,
                          !ctx.barAlongX,
                          spacing,
                          ctx.labelBoxExtent,
                          itemPadding
                      )
                    : undefined;
            // The first orientation is baked into `rotation`; an array resolves against the bar region
            // for inside placements — outside labels fall back to the plot bounds via no region.
            const region = ctx.labelResolvesOrientation ? bounds?.region : undefined;
            // The engine refits per orientation; fitting here would bind every orientation to the upright budget.
            const { text: fittedText, fontSize: fittedFontSize } = ctx.labelResolvesOrientation
                ? { text: nodeLabelText, fontSize: undefined }
                : fitLabelToContainerAutoSize(nodeLabelText, ctx.labelFit, ctx.label, bounds?.container);
            // A rotated label's gap to the bar depends on its box size; measure only when it rotates.
            const { width: labelWidth, height: labelHeight } =
                rotation === 0
                    ? { width: 0, height: 0 }
                    : measureLabelText(fittedText, fontWithSize(ctx.label, fittedFontSize));
            const labelPlacement = adjustLabelPlacement({
                isUpward,
                isVertical: !ctx.barAlongX,
                placement,
                spacing: insideAnchorSpacing(placement ?? 'inside-center', spacing, itemPadding),
                boxPadding: ctx.boxPadding,
                rect,
                rotation,
                labelWidth,
                labelHeight,
                crossReversed: ctx.crossReversed,
            });

            const existingLabel = mutableNode.label;
            if (existingLabel) {
                // Update existing label object in place
                existingLabel.text = fittedText;
                existingLabel.x = labelPlacement.x;
                existingLabel.y = labelPlacement.y;
                existingLabel.textAlign = labelPlacement.textAlign;
                existingLabel.textBaseline = labelPlacement.textBaseline;
                existingLabel.rotation = rotation;
                existingLabel.region = region;
                existingLabel.offsetX = 0;
                existingLabel.offsetY = 0;
                existingLabel.placement = placement;
                existingLabel.candidates = undefined;
                // Clear any hide or engine-chosen text set while this label was engine-routed, so
                // switching back to the fast path (e.g. alwaysShow toggled on) renders it again in full.
                existingLabel.hidden = undefined;
                existingLabel.fittedText = undefined;
                existingLabel.fittedFontSize = fittedFontSize;
            } else {
                // Create new label object (first time label is added)
                mutableNode.label = {
                    text: fittedText,
                    fittedFontSize,
                    ...labelPlacement,
                    rotation,
                    region,
                    offsetX: 0,
                    offsetY: 0,
                    placement,
                };
            }
        }

        mutableNode.missing = isTooltipValueMissing(yValue);
    }

    /**
     * Creates node data using aggregation filters for large datasets.
     */
    private createNodeDataWithAggregation(
        ctx: BarSeriesNodeDatumContext,
        xPosition: (index: number) => number,
        nodeDatumParamsScratch: NodeDatumParams
    ): void {
        const sign = ctx.yReversed ? -1 : 1;

        for (let p = 0; p < 2; p += 1) {
            const positive = p === 0;
            // One lookup per pass: each walks the data once.
            const stackTotal = ctx.halfGap > 0 ? this.createStackTotalLookup(ctx) : undefined;
            const indices = positive
                ? ctx.dataAggregationFilter!.positiveIndices
                : ctx.dataAggregationFilter!.negativeIndices;
            const indexData: Uint32Array = positive
                ? ctx.dataAggregationFilter!.positiveIndexData
                : ctx.dataAggregationFilter!.negativeIndexData;

            const Y_MIN = positive ? AGGREGATION_INDEX_Y_MIN : AGGREGATION_INDEX_Y_MAX;
            const Y_MAX = positive ? AGGREGATION_INDEX_Y_MAX : AGGREGATION_INDEX_Y_MIN;

            const visibleRange = this.visibleRangeIndices('xValue', ctx.xAxis.range, indices);
            const start = visibleRange[0];
            const end = visibleRange[1];

            for (let i = start; i < end; i += 1) {
                const aggIndex = i * AGGREGATION_SPAN;
                const xMinIndex = indexData[aggIndex + AGGREGATION_INDEX_X_MIN];
                const xMaxIndex = indexData[aggIndex + AGGREGATION_INDEX_X_MAX];
                const yMinIndex = indexData[aggIndex + Y_MIN];
                const yMaxIndex = indexData[aggIndex + Y_MAX];

                if (xMinIndex === AGGREGATION_INDEX_UNSET) continue;
                if (ctx.xValues[yMaxIndex] == null || ctx.xValues[yMinIndex] == null) continue;

                const xMin = xPosition(xMinIndex);
                const xMax = xPosition(xMaxIndex);
                const x = Math.min(xMin, xMax);
                // The width of the shape is the width from the left of the first bar to the right of the second bar
                const width =
                    ctx.logProfileStep == null
                        ? Math.abs(xMax - xMin) + ctx.barWidth
                        : Math.max(
                              xMin + this.computeBarWidth(ctx, xMinIndex),
                              xMax + this.computeBarWidth(ctx, xMaxIndex)
                          ) - x;

                // start & end may be incorrect when there's a lot of missing data
                if (x + width < 0 || x > ctx.range) continue;

                const bandCount = Math.abs(xMaxIndex - xMinIndex) + 1;
                // This means the density of the fill is higher than it would be if we drew the bars individually.
                // Adjust the opacity to account for this
                const opacity = BandScale.is(ctx.xScale)
                    ? Math.min((ctx.xScale.bandwidth * Math.max(bandCount - 1, 1)) / (ctx.xScale.step * bandCount), 1)
                    : 1;

                nodeDatumParamsScratch.datumIndex = yMaxIndex;
                nodeDatumParamsScratch.x = x;
                nodeDatumParamsScratch.width = width;
                nodeDatumParamsScratch.opacity = opacity;
                if (ctx.isStacked) {
                    // Keep domain space (possibly bigint) so yScale.convert() keeps full precision; only the bucket index comes from the aggregation.
                    nodeDatumParamsScratch.yStart = ctx.yStartValues![yMinIndex];
                    nodeDatumParamsScratch.yEnd = ctx.yEndValues![yMaxIndex];
                    nodeDatumParamsScratch.featherRatio = 0;
                } else {
                    const yEndMax = ctx.yRawValues[yMaxIndex];
                    const yEndMin = ctx.yRawValues[yMinIndex];

                    nodeDatumParamsScratch.yStart = 0;
                    nodeDatumParamsScratch.yEnd = yEndMax;
                    // Narrow here: a bigint pair would otherwise divide as truncating integers.
                    nodeDatumParamsScratch.featherRatio =
                        (positive ? 1 : -1) * sign * (1 - toNumber(yEndMin) / toNumber(yEndMax));
                }
                nodeDatumParamsScratch.yRange = stackTotal?.(yMaxIndex, positive) ?? nodeDatumParamsScratch.yEnd;

                this.upsertNodeDatum(ctx, nodeDatumParamsScratch);
            }
        }
    }

    /**
     * Creates node data for grouped data processing.
     */
    private createNodeDataGrouped(
        ctx: BarSeriesNodeDatumContext,
        xPosition: (index: number) => number,
        nodeDatumParamsScratch: NodeDatumParams
    ): void {
        const processedData = this.processedData! as GroupedData<any>;
        const invalidData = processedData.invalidData?.get(this.id);
        const { barWidth, logProfileStep } = ctx;
        let yRangeIndex: number;
        if (ctx.filteredValueExceedUnfiltered) {
            yRangeIndex = this.dataModel!.resolveProcessedDataIndexById(this, 'yFilterValue-range');
        } else if (ctx.isStacked) {
            yRangeIndex = this.dataModel!.resolveProcessedDataIndexById(this, 'yValue-range');
        } else {
            yRangeIndex = -1;
        }
        const columnIndex = processedData.columnScopes.findIndex((s) => s.has(this.id));
        const groups = processedData.groups;

        const groupRange = (groupIndex: number) => this.xCoordinateRange(groups[groupIndex].keys[0]);
        // Vertical axes and descending keys both run their groups towards lower pixels.
        const [r0, r1] = ctx.xAxis.range;
        const descending = groups.length > 1 && groupRange(0)[0] > groupRange(groups.length - 1)[0];
        const sortOrder = descending ? -1 : 1;
        const visibleRange = visibleRangeIndices(
            sortOrder,
            groups.length,
            [Math.min(r0, r1), Math.max(r0, r1)],
            groupRange
        );
        const start = visibleRange[0];
        const end = visibleRange[1];

        for (let groupIndex = start; groupIndex < end; groupIndex += 1) {
            const group = groups[groupIndex];
            const aggregation = group.aggregation;

            const datumIndices = group.datumIndices[columnIndex];
            if (datumIndices == null) continue;

            for (const relativeDatumIndex of datumIndices) {
                const datumIndex = groupIndex + relativeDatumIndex;
                const x = xPosition(datumIndex);
                if (invalidData?.[datumIndex] === true) continue;

                const yRawValue = ctx.yRawValues[datumIndex];
                if (yRawValue == null) continue;
                const isPositive = yRawValue >= 0 && !Object.is(yRawValue, -0);
                // Pass raw (possibly bigint) bounds through; zeroLike() matches the baseline to the value type
                // (0n for bigint) so it shares the value's full-precision convert() path.
                const baseline = zeroLike(yRawValue);
                const yStart = ctx.isStacked ? (ctx.yStartValues?.[datumIndex] ?? baseline) : baseline;
                const yEnd = ctx.isStacked ? ctx.yEndValues?.[datumIndex] : yRawValue;
                let yRange = yEnd;
                if (ctx.isStacked) {
                    yRange = aggregation[yRangeIndex][isPositive ? 1 : 0];
                }

                nodeDatumParamsScratch.datumIndex = datumIndex;
                nodeDatumParamsScratch.x = x;
                nodeDatumParamsScratch.width =
                    logProfileStep == null ? barWidth : this.computeBarWidth(ctx, datumIndex);
                nodeDatumParamsScratch.yStart = yStart;
                nodeDatumParamsScratch.yEnd = yEnd;
                nodeDatumParamsScratch.yRange = yRange;
                nodeDatumParamsScratch.featherRatio = 0;
                nodeDatumParamsScratch.opacity = 1;

                this.upsertNodeDatum(ctx, nodeDatumParamsScratch);
            }
        }
    }

    /**
     * Creates node data for simple (non-grouped) data processing.
     */
    private createNodeDataSimple(
        ctx: BarSeriesNodeDatumContext,
        xPosition: (index: number) => number,
        nodeDatumParamsScratch: NodeDatumParams
    ): void {
        const invalidData = this.processedData!.invalidData?.get(this.id);
        const { barWidth, logProfileStep } = ctx;
        const visibleRange = this.visibleRangeIndices('xValue', ctx.xAxis.range);
        let start = visibleRange[0];
        let end = visibleRange[1];
        // @todo(AG-13575) Remove this if block
        if (this.processedData!.input.count < 1e3) {
            start = 0;
            end = this.processedData!.input.count;
        }

        for (let datumIndex = start; datumIndex < end; datumIndex += 1) {
            if (invalidData?.[datumIndex] === true) continue;

            const yRawValue = ctx.yRawValues[datumIndex];
            if (yRawValue == null) continue;

            const x = xPosition(datumIndex);
            // Raw (possibly bigint) value; Number() would collapse values beyond Number.MAX_VALUE to Infinity.
            const yEnd = yRawValue;

            nodeDatumParamsScratch.datumIndex = datumIndex;
            nodeDatumParamsScratch.x = x;
            nodeDatumParamsScratch.width = logProfileStep == null ? barWidth : this.computeBarWidth(ctx, datumIndex);
            // zeroLike() so a bigint value's baseline stays bigint and shares its full-precision convert() path.
            nodeDatumParamsScratch.yStart = zeroLike(yEnd);
            nodeDatumParamsScratch.yEnd = yEnd;
            nodeDatumParamsScratch.yRange = yEnd;
            nodeDatumParamsScratch.featherRatio = 0;
            nodeDatumParamsScratch.opacity = 1;

            this.upsertNodeDatum(ctx, nodeDatumParamsScratch);
        }
    }

    /**
     * Handles node creation/update - reuses existing nodes when possible for incremental updates.
     * This method decides whether to update existing nodes in-place or create new ones.
     */
    private upsertNodeDatum(ctx: BarSeriesNodeDatumContext, params: NodeDatumParams) {
        // Check if we can reuse existing nodes
        const canReuseNode = ctx.canIncrementallyUpdate && ctx.nodeIndex < ctx.nodes.length;
        const needsPhantom = ctx.yFilterValues != null;
        const canReusePhantom =
            needsPhantom && ctx.canIncrementallyUpdate && ctx.phantomIndex < ctx.phantomNodes.length;

        let nodeData: BarNodeDatum | undefined;
        let phantomNodeData: BarNodeDatum | undefined;
        if (canReuseNode) {
            // Reuse existing main node by updating in place
            nodeData = ctx.nodes[ctx.nodeIndex];
            this.updateNodeDatum(ctx, nodeData, params);
            // Update label reference (same node is used for labels)
            if (ctx.nodeIndex >= ctx.labels.length) {
                ctx.labels.push(nodeData);
            }
        } else {
            const result = this.createNodeDatum(ctx, params);
            if (result.nodeData) {
                ctx.nodes.push(result.nodeData);
                ctx.labels.push(result.nodeData);
            }
            phantomNodeData = result.phantomNodeData;
        }
        ctx.nodeIndex++;

        if (!needsPhantom) {
            return { nodeData: ctx.nodes[ctx.nodeIndex] };
        }

        if (canReusePhantom) {
            // Reuse existing phantom node by updating in place
            phantomNodeData = ctx.phantomNodes[ctx.phantomIndex];
            this.updateNodeDatum(ctx, phantomNodeData, params);
        } else if (phantomNodeData) {
            ctx.phantomNodes.push(phantomNodeData);
        } else {
            const result = this.createNodeDatum(ctx, params);
            if (result.phantomNodeData) {
                ctx.phantomNodes.push(result.phantomNodeData);
            }
        }
        ctx.phantomIndex++;

        return { nodeData, phantomNodeData };
    }

    /**
     * Populates node data by selecting the appropriate strategy based on data type.
     * Creates scratch objects and delegates to strategy-specific methods.
     */
    protected override resolveUsesPlacedLabels(): boolean {
        return barLabelPropsRouteThroughEngine(this.options.label);
    }

    protected override populateNodeData(ctx: BarSeriesNodeDatumContext): void {
        // Helper for x position calculation (uses context)
        const xPosition = (index: number): number => this.computeXPosition(ctx, index);

        // Scratch object for node datum parameters - avoid memory churn whilst minimizing parameter sprawl.
        const nodeDatumParamsScratch: NodeDatumParams = {
            nodeDatumScratch: {
                datum: undefined,
                xValue: undefined,
                yRawValue: 0,
                yFilterValue: undefined,
                yFilterStackValue: undefined,
                labelText: undefined,
                inset: false,
                isPositive: false,
                precomputedBottomY: undefined,
                precomputedIsUpward: undefined,
            },
            datumIndex: 0,
            x: 0,
            width: 0,
            yStart: 0,
            yEnd: 0,
            yRange: 0,
            featherRatio: 0,
            opacity: 1,
        };

        if (ctx.dataAggregationFilter != null) {
            this.createNodeDataWithAggregation(ctx, xPosition, nodeDatumParamsScratch);
        } else if (this.processedData!.type === 'grouped') {
            this.createNodeDataGrouped(ctx, xPosition, nodeDatumParamsScratch);
        } else {
            this.createNodeDataSimple(ctx, xPosition, nodeDatumParamsScratch);
        }
    }

    /**
     * Creates the initial result context object.
     * Note: segments is undefined here - it's computed in assembleResult.
     */
    protected override initializeResult(ctx: BarSeriesNodeDatumContext): BarSeriesNodeDataContext {
        return {
            itemId: this.options.yKey,
            nodeData: ctx.nodes,
            phantomNodeData: ctx.phantomNodes,
            labelData: ctx.labels,
            scales: this.calculateScaling(),
            visible: this.visible || ctx.animationEnabled,
            groupScale: this.getScaling(this.ctx.seriesStateManager.getGroupScale(this)!),
            styles: getItemStyles(this.getItemStyle.bind(this)),
            segments: undefined,
        };
    }

    /**
     * Finalizes node data by trimming incremental arrays.
     * BarSeries has multiple arrays: nodes, phantomNodes, and labels.
     */
    protected override finalizeNodeData(ctx: BarSeriesNodeDatumContext): void {
        if (ctx.canIncrementallyUpdate) {
            this.trimIncrementalNodeArray(ctx.nodes, ctx.nodeIndex);
            this.trimIncrementalNodeArray(ctx.phantomNodes, ctx.phantomIndex);
            // Labels array should match nodes array length
            this.trimIncrementalNodeArray(ctx.labels, ctx.nodes.length);
        }
    }

    /**
     * Assembles the final result by computing segments.
     */
    protected override assembleResult(
        ctx: BarSeriesNodeDatumContext,
        result: BarSeriesNodeDataContext
    ): BarSeriesNodeDataContext {
        // seriesRect may be unset during early-layout races or pool recycling.
        const seriesRect = this.chart?.seriesRect;
        if (seriesRect == null) return result;

        result.segments = calculateSegments(
            this.options.segmentation,
            ctx.xAxis,
            ctx.yAxis,
            seriesRect,
            this.ctx.scene
        );
        return result;
    }

    protected nodeFactory() {
        return new BarShape<BarNodeDatum>();
    }

    protected override updateSeriesSelections() {
        super.updateSeriesSelections();

        this.phantomSelection = this.updateDatumSelection({
            nodeData: this.contextNodeData?.phantomNodeData ?? [],
            datumSelection: this.phantomSelection,
        });
    }

    protected override updateHighlightSelectionItem(opts: {
        items?: BarNodeDatum[];
        highlightSelection: Selection<BarNodeDatum, BarShape<BarNodeDatum>>;
    }) {
        const out = super.updateHighlightSelectionItem(opts);

        const highlightedDatum = this.ctx.highlightManager?.getActiveHighlight();
        const seriesHighlighted = this.isSeriesHighlighted(highlightedDatum);
        const item = seriesHighlighted && highlightedDatum?.datum ? highlightedDatum : undefined;

        this.phantomHighlightSelection = this.updateDatumSelection({
            nodeData: item ? (this.getHighlightData(this.contextNodeData?.phantomNodeData ?? [], item) ?? []) : [],
            datumSelection: this.phantomHighlightSelection,
        });

        return out;
    }

    protected override updateNodes(itemHighlighted: boolean, nodeRefresh: boolean) {
        super.updateNodes(itemHighlighted, nodeRefresh);

        this.updateDatumNodes({
            datumSelection: this.phantomSelection,
            isHighlight: false,
            drawingMode: 'overlay',
        });
        this.updateDatumNodes({
            datumSelection: this.phantomHighlightSelection,
            isHighlight: true,
            drawingMode: 'overlay',
        });
    }

    protected override getHighlightData(
        nodeData: BarNodeDatum[],
        highlightedItem: BarNodeDatum
    ): BarNodeDatum[] | undefined {
        const highlightItem = nodeData.find((nodeDatum) => nodeDatum.datum === highlightedItem.datum);
        return highlightItem == null ? undefined : [{ ...highlightItem }];
    }

    protected override updateDatumSelection(opts: {
        nodeData: BarNodeDatum[];
        datumSelection: Selection<BarNodeDatum, BarShape>;
    }) {
        if (!processedDataIsAnimatable(this.processedData!)) {
            // Optimised update path, no need to ensure we match up nodes by id.
            return opts.datumSelection.update(opts.nodeData);
        }
        return opts.datumSelection.update(opts.nodeData, undefined, this.getDatumId.bind(this));
    }

    private makeStylerParams(
        highlightStateEnum: HighlightState | undefined,
        selectionStateEnum: SelectionState | undefined,
        candidateStateEnum: SelectionState | undefined
    ): AgBarSeriesStylerParams<unknown, unknown> {
        const { id: seriesId } = this;
        const {
            cornerRadius,
            fill,
            fillOpacity,
            lineDash,
            lineDashOffset,
            stackGroup,
            stroke,
            strokeOpacity,
            strokeWidth,
            xKey,
            yKey,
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
            stackGroup,
            stroke,
            strokeOpacity,
            strokeWidth,
            xKey,
            yKey,
        } satisfies CallbackParamRules<AgBarSeriesStylerParams<unknown, unknown>>;
    }

    private makeItemStylerParams(
        dataModel: NonNullable<typeof this.dataModel>,
        processedData: NonNullable<typeof this.processedData>,
        datumIndex: number,
        xValue: string,
        isHighlight: boolean,
        style: Required<NormalisedBarSeriesStyle>
    ): AgBarSeriesItemStylerParams<unknown, unknown> {
        const { id: seriesId } = this;
        const { xKey, yKey, stackGroup } = this.options;

        const datum = processedData.dataSources.get(seriesId)?.data?.[datumIndex];
        const yValue = dataModel.resolveColumnById(this, 'yValue-raw', processedData, 'mixed-numeric')[datumIndex];
        const xDomain = dataModel.getDomain(this, 'xValue', 'key', processedData).domain;
        const yDomain = dataModel.getDomain(this, this.yCumulativeKey(dataModel), 'value', processedData).domain;

        const activeHighlight = this.ctx.highlightManager?.getActiveHighlight();
        const castState = this.getHighlightState(activeHighlight, isHighlight, datumIndex);
        const selectionStateString = this.getSelectionStateString(datumIndex);
        const candidateStateString = this.getCandidateStateString(datumIndex);
        const fill = this.filterItemStylerFillParams(style.fill) ?? style.fill;
        const { shadow, glow } = this.options;

        return {
            seriesId,
            ...datumStylerProperties(xValue, yValue, xKey, yKey, xDomain, yDomain),
            datum,
            xValue,
            yValue,
            stackGroup,
            shadow: this.getStylerShadow(shadow, castState),
            glow: this.getStylerGlow(glow, castState),
            highlightState: toHighlightString(castState),
            selectionState: selectionStateString,
            candidateState: candidateStateString,
            ...style,
            fill,
        } satisfies CallbackParamRules<AgBarSeriesItemStylerParams<unknown, unknown>>;
    }

    private getStyle(
        ignoreStylerCallback: boolean,
        highlightState: HighlightState | undefined,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined,
        dependents?: PlainObject
    ) {
        return this.styleView.seriesStyle(
            highlightState ?? HighlightState.None,
            selectionState,
            candidateState,
            !ignoreStylerCallback,
            dependents
        );
    }

    private getItemStyle(
        datumIndex: number | undefined,
        isHighlight: boolean,
        highlightState: HighlightState | undefined,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined
    ): Required<NormalisedBarSeriesStyle> & AgItemShadowStyle {
        const { options, dataModel, processedData } = this;
        const { itemStyler, simpleItemStyler } = options;

        // Fast path: simpleItemStyler bypasses options graph resolution
        if (simpleItemStyler && processedData != null && datumIndex != null) {
            const datum = processedData.dataSources.get(this.id)?.data?.[datumIndex];
            const overrides = simpleItemStyler(datum);
            // It sees only the datum, so it cannot react to selection; the selected and unselected styles outrank it.
            return mergeDefaults(
                this.getSelectionStyle(datumIndex, selectionState, candidateState),
                overrides,
                this.getHighlightStyle(isHighlight, datumIndex, highlightState),
                this.getStyle(false, highlightState, selectionState, candidateState)
            );
        }

        // An item drawn in a known state shares that state's style; the other callers leave a state for it to look up.
        const knownState = datumIndex !== undefined && highlightState !== undefined;
        let style = knownState
            ? this.styleView.get(highlightState, selectionState, candidateState)
            : this.layerUnknownState(datumIndex, isHighlight, highlightState, selectionState, candidateState);

        if (itemStyler && dataModel != null && processedData != null && datumIndex != null) {
            const xValue = dataModel.resolveKeysById(this, 'xValue', processedData)[datumIndex];
            const itemId = createDatumId(
                this.getDatumId({ xValue, phantom: false }),
                isHighlight ? 'highlight' : 'node'
            );
            const stateStyle = style;
            const item = this.styleView.itemOverrides(itemStyler, itemId, () =>
                this.makeItemStylerParams(dataModel, processedData, datumIndex, xValue, isHighlight, stateStyle)
            );
            if (item?.dependents != null) {
                style = knownState
                    ? this.styleView.layer(highlightState, selectionState, candidateState, item.dependents)
                    : this.layerUnknownState(
                          datumIndex,
                          isHighlight,
                          highlightState,
                          selectionState,
                          candidateState,
                          item.dependents
                      );
            }
            style = this.styleView.withItem(item, style);
        }

        return style;
    }

    /** The layered style for a caller that leaves the states to look up from the datum. */
    private layerUnknownState(
        datumIndex: number | undefined,
        isHighlight: boolean,
        highlightState: HighlightState | undefined,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined,
        dependents?: PlainObject
    ) {
        return mergeDefaults(
            this.getSelectionStyle(datumIndex, selectionState, candidateState),
            this.getHighlightStyle(isHighlight, datumIndex, highlightState),
            this.getStyle(datumIndex === undefined, highlightState, selectionState, candidateState, dependents)
        );
    }

    private readonly styleView = this.createStyleView();

    private createStyleView() {
        const series = this;
        return this.ctx.optionsGraphService.styleView<Required<NormalisedBarSeriesStyle> & { opacity: number }>({
            get options() {
                return series.options;
            },
            get optionsPath() {
                return ['series', `${series.declarationOrder}`];
            },
            styleKeys: BAR_STYLE_KEYS,
            styleDefaults: { opacity: 1 },
            stylerParams: (highlightState, selectionState, candidateState) =>
                series.makeStylerParams(highlightState, selectionState, candidateState),
            cachedCallWithContext: (fn, params) => series.cachedCallWithContext(fn, params),
            callWithContext: (fn, params) => series.callWithContext(fn, params),
            cachedDatumCallback: (id, fn) => series.cachedDatumCallback(id, fn),
        });
    }

    declare protected readonly restingStyles: RestingItemStyles<
        BarNodeDatum,
        Required<NormalisedBarSeriesStyle> & AgItemShadowStyle
    >;

    protected override updateDatumStyles(opts: {
        datumSelection: Selection<BarNodeDatum, BarShape>;
        isHighlight: boolean;
    }) {
        const highlightedDatum = this.ctx.highlightManager.getActiveHighlight();
        const atRest = this.drawsAtRest(opts.isHighlight) ? this.restingStyles : undefined;
        const series = this;

        function applyDatumStyle(node: BarShape, datum: BarNodeDatum): void {
            if (!opts.datumSelection.isGarbage(node)) {
                datum.style =
                    atRest?.of(datum) ?? series.datumStyle(datum.datumIndex, opts.isHighlight, highlightedDatum);
            }
        }

        opts.datumSelection.each(applyDatumStyle);
    }

    /** The style a bar is drawn with in the state the series' lookups answer. */
    private datumStyle(datumIndex: number, isHighlight: boolean, highlightedDatum: HighlightNodeDatum | undefined) {
        return this.getItemStyle(
            datumIndex,
            isHighlight,
            this.getHighlightState(highlightedDatum, isHighlight, datumIndex),
            this.getDataSelectionState(datumIndex),
            this.getDataCandidacyState(datumIndex)
        );
    }

    protected override updateDatumNodes(opts: {
        datumSelection: Selection<BarNodeDatum, BarShape>;
        isHighlight: boolean;
        drawingMode: 'cutout' | 'overlay';
    }) {
        const { contextNodeData } = this;
        if (!contextNodeData) {
            return;
        }
        const highlightedDatum = this.ctx.highlightManager.getActiveHighlight();

        const { shadow, glow } = this.options;
        const categoryAlongX = this.getCategoryDirection() === ChartAxisDirection.X;
        const fillBBox = this.getShapeFillBBox();

        const direction = this.getBarDirection();
        const crispCentreDirection = this.getCategoryCrispDirection();
        const { drawingMode, isHighlight } = opts;

        const series = this;
        const contextStyles = contextNodeData.styles;

        function updateDatumNode(rect: BarShape, datum: BarNodeDatum): void {
            // Resolved only when the datum has no style of its own, and then shared with the shadow.
            const highlightState =
                datum.style === undefined
                    ? series.getHighlightState(highlightedDatum, isHighlight, datum.datumIndex)
                    : undefined;
            const style = datum.style ?? contextStyles[highlightState ?? HighlightState.None];
            // Shared by the shadow and the glow, so that a styled datum resolves it once too.
            const castState =
                highlightState ?? series.getItemCastState(highlightedDatum, isHighlight, datum.datumIndex);

            rect.setStyleProperties(style, fillBBox);

            const cornerRadius = style.cornerRadius ?? 0;
            const visible = categoryAlongX
                ? (datum.clipBBox?.width ?? datum.width) > 0
                : (datum.clipBBox?.height ?? datum.height) > 0;

            rect.setStaticProperties(
                drawingMode,
                datum.topLeftCornerRadius ? cornerRadius : 0,
                datum.topRightCornerRadius ? cornerRadius : 0,
                datum.bottomRightCornerRadius ? cornerRadius : 0,
                datum.bottomLeftCornerRadius ? cornerRadius : 0,
                visible,
                datum.crisp,
                series.resolveItemShadow(
                    shadow,
                    isHighlight,
                    datum.datumIndex,
                    castState,
                    undefined,
                    !isHighlight && series.isHoveredInPlace(datum.datumIndex, castState)
                        ? series.getHoveredItemShadow(datum.datumIndex, (...args) => series.getItemStyle(...args))
                        : datum.style?.shadow
                ),
                series.resolveItemGlow(glow, isHighlight, datum.datumIndex, castState, undefined, datum.style?.glow),
                direction,
                datum.featherRatio,
                crispCentreDirection
            );
        }

        opts.datumSelection.each(updateDatumNode);
    }

    protected override itemStyleResolver() {
        const series = this;
        return function barStyleAtRest({ datumIndex }: BarNodeDatum) {
            return series.datumStyle(datumIndex, false, undefined);
        };
    }

    getLabelObstacles() {
        const nodeData = this.contextNodeData?.nodeData;
        const obstacles = barLabelObstaclesFor(
            this.options.label,
            nodeData,
            this.contextNodeData?.labelData,
            this.isLabelEnabled() && !this.usesPlacedLabels,
            (node) => node.label,
            this.id,
            this.labelStackId()
        );
        return withOverlayLabelObstacles(obstacles, nodeData);
    }

    /** The stack this series' bars belong to, so a label treats every bar in its own stack as its own. */
    private labelStackId(): number | undefined {
        return this.nodeDatumContext?.isStacked ? this.seriesGrouping?.groupIndex : undefined;
    }

    private overlayPlugins() {
        return Array.from(this.moduleMap.modules()).filter((plugin) => plugin.updateNodeDatum != null);
    }

    override getLabelData(): PointLabelDatum[] {
        if (!this.usesPlacedLabels || !this.isLabelEnabled()) return [];
        const { label } = this.options;
        const { alwaysShow, avoid, threshold, measureBox, fitFor } = barLabelDataContext(label);
        const stackId = this.labelStackId();
        if (barLabelPropsUsePositionedCandidates(label)) {
            const data: PointLabelDatum[] = [];
            for (const node of this.contextNodeData?.labelData ?? []) {
                const nodeLabel = node.label;
                if (nodeLabel?.candidates == null || nodeLabel.text === '') continue;
                const { width, height } = measureBox(nodeLabel.text);
                // Own bar rect (full-column geometry, matching this node's `shape` obstacle box)
                // so a positioned candidate avoids neighbouring bars but never its own bar/stack.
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
                        // `datum`/`datumIndex` are written at node-data time, so a candidate resolved
                        // from here shows the styler this datum's values.
                        node,
                        node.datumIndex,
                        stackId
                    )
                );
            }
            return data;
        }
        // Orientation-only route: the placement is baked, so the styled geometry is resolved against it.
        const resolveStyle = createBarCandidateStyleResolver(this, label, this.makeLabelFormatterParams());
        const firstOrientation = toArray(label.orientation)[0] ?? 'horizontal';
        const bakedPlacement = toArray(label.placement)[0] ?? 'inside-center';
        return buildBarLabelData(this.contextNodeData?.labelData, (node) => {
            const nodeLabel = node.label;
            const hasText = nodeLabel != null && nodeLabel.text !== '';
            const styled = hasText
                ? styledBarLabelBox(
                      resolveStyle,
                      node,
                      nodeLabel.placement ?? bakedPlacement,
                      firstOrientation,
                      nodeLabel.text
                  )
                : undefined;
            // A label its styler disabled reserves nothing and blocks no neighbour.
            if (styled?.hidden === true) return undefined;
            const fit = nodeLabel == null ? undefined : fitFor(nodeLabel.text);
            return {
                label: nodeLabel,
                config: label,
                size: styled?.size ?? (hasText ? measureBox(nodeLabel.text) : undefined),
                avoid,
                threshold,
                fit: fit == null || styled == null ? fit : { ...fit, font: styled.font, boxPadding: styled.boxPadding },
                entityIndex: node.datumIndex,
                stackId,
            };
        });
    }

    override getLabelCandidateResolver(): PositionedCandidateResolver | undefined {
        const params = this.makeLabelFormatterParams();
        return createBarPositionedCandidateResolver(this, this.options.label, () => params);
    }

    override updatePlacedLabelData(placed: PlacedLabel<BarNodeDatum>[]) {
        applyBarLabelOrientation(placed);
        applyPlacedBarLabelVisibility(this.contextNodeData?.labelData, placed, (node) => node.label);
        this.refreshPlacedLabelNodes();
    }

    protected override updateLabelSelection(opts: {
        labelData: BarNodeDatum[];
        labelSelection: Selection<BarNodeDatum, Text<BarNodeDatum>>;
    }) {
        const data = this.isLabelEnabled() ? opts.labelData : [];
        return opts.labelSelection.update(data, (text) => {
            text.pointerEvents = PointerEvents.None;
        });
    }

    private makeLabelFormatterParams(): RequireOptional<AgBarSeriesLabelFormatterParams> {
        const { xKey, xName, yKey, yName, legendItemName } = this.options;
        return {
            xKey,
            xName: xName ?? this.keyName(xKey),
            yKey,
            yName: yName ?? this.keyName(yKey),
            legendItemName: legendItemName ?? xName ?? this.keyName(xKey),
        };
    }

    protected updateLabelNodes(opts: {
        labelSelection: Selection<BarNodeDatum, Text<BarNodeDatum>>;
        isHighlight?: boolean;
    }) {
        const { isHighlight = false } = opts;
        const params = this.makeLabelFormatterParams();
        const activeHighlight = this.ctx.highlightManager?.getActiveHighlight();
        const { label } = this.options;
        opts.labelSelection.each((textNode, datum) => {
            if (datum.label?.hidden) {
                textNode.visible = false;
                return;
            }
            textNode.fillOpacity = this.getHighlightStyle(isHighlight, datum?.datumIndex).opacity ?? 1;
            const placement = datum.label?.placement ?? toArray(label.placement)[0] ?? 'inside-center';
            const placementStyle = pickPlacementStyle(label, toResolvedPlacement(placement));
            updateLabelNode(
                this,
                textNode,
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

    override getTooltipContent(datumIndex: number): TooltipContent | undefined {
        const { id: seriesId, dataModel, processedData, options } = this;
        const { xKey, xName, yKey, yName, legendItemName, stackGroup, tooltip } = options;
        const allowNullKeys = options.allowNullKeys ?? false;
        const xAxis = this.getCategoryAxis();
        const yAxis = this.getValueAxis();

        if (!dataModel || !processedData || !xAxis || !yAxis) return;

        const datum = processedData.dataSources.get(this.id)?.data?.[datumIndex];
        const xValue = dataModel.resolveKeysById(this, 'xValue', processedData)[datumIndex];
        const yValue = dataModel.resolveColumnById(this, 'yValue-raw', processedData, 'mixed-numeric')[datumIndex];

        // sonarjs/different-types-comparison: array access can return undefined if index is out of bounds
        if (xValue === undefined && !allowNullKeys) return; // eslint-disable-line sonarjs/different-types-comparison
        const format = this.getItemStyle(datumIndex, false, undefined, undefined, undefined);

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
                legendItemName,
                stackGroup,
                ...withoutCasts(format),
                ...(this.getModuleTooltipParams() as RequireOptional<AgErrorBoundSeriesTooltipRendererParams>),
            }
        );
    }

    private legendItemSymbol(): LegendSymbolOptions {
        const { fill, stroke, strokeWidth, fillOpacity, strokeOpacity, lineDash, lineDashOffset } = this.getStyle(
            false,
            HighlightState.None,
            undefined,
            undefined
        );

        return {
            marker: {
                fill: fill ?? 'rgba(0, 0, 0, 0)',
                stroke: stroke ?? 'rgba(0, 0, 0, 0)',
                fillOpacity,
                strokeOpacity,
                strokeWidth,
                lineDash,
                lineDashOffset,
            },
        };
    }

    getLegendData(legendType: ChartLegendType): CategoryLegendDatum[] {
        const { showInLegend } = this.options;

        if (legendType !== 'category') {
            return [];
        }

        const {
            id: seriesId,
            ctx: { legendManager },
            visible,
        } = this;

        const { yKey: itemId, yName, legendItemName } = this.options;
        return [
            {
                legendType: 'category',
                id: seriesId,
                itemId,
                seriesId,
                enabled: visible && (legendManager?.getItemEnabled({ seriesId, itemId }) ?? true),
                label: { text: legendItemName ?? yName ?? this.keyName(itemId) },
                symbol: this.legendItemSymbol(),
                legendItemName,
                hideInLegend: showInLegend === false,
            },
        ];
    }

    protected override resetDatumAnimation(
        data: CartesianAnimationData<BarNodeDatum, BarShape<BarNodeDatum>, BarNodeDatum, BarSeriesNodeDataContext>
    ) {
        // Use direct reset for phantom selection to bypass resetMotion callback overhead
        resetBarSelectionsDirect([data.datumSelection, this.phantomSelection]);
    }

    override animateReadyHighlight(data: Selection<BarNodeDatum, BarShape<BarNodeDatum>>) {
        // Use direct reset for phantom selection to bypass resetMotion callback overhead
        resetBarSelectionsDirect([data, this.phantomHighlightSelection]);
    }

    override animateEmptyUpdateReady({ datumSelection, labelSelection, annotationSelections }: BarAnimationData) {
        const { phantomSelection } = this;

        const fns = prepareBarAnimationFunctions(
            collapsedStartingBarPosition(this.isVertical(), this.axes, 'normal'),
            'unknown'
        );

        fromToMotion(this.id, 'nodes', this.ctx.animationManager, [datumSelection, phantomSelection], fns);
        seriesLabelFadeInAnimation(this, 'labels', this.ctx.animationManager, labelSelection);
        seriesLabelFadeInAnimation(this, 'annotations', this.ctx.animationManager, ...annotationSelections);
    }

    override animateWaitingUpdateReady(data: BarAnimationData) {
        const { phantomSelection } = this;
        const { datumSelection, labelSelection, annotationSelections, contextData, previousContextData } = data;

        this.ctx.animationManager.stopByAnimationGroupId(this.id);
        const dataDiff = calculateDataDiff(
            this.id,
            datumSelection,
            this.getDatumId.bind(this),
            data.contextData,
            previousContextData,
            this.processedData,
            this.processedDataUpdated
        );

        const mode = previousContextData == null ? 'fade' : 'normal';
        const fns = prepareBarAnimationFunctions(
            collapsedStartingBarPosition(this.isVertical(), this.axes, mode),
            'added'
        );

        fromToMotion(
            this.id,
            'nodes',
            this.ctx.animationManager,
            [datumSelection, phantomSelection],
            fns,
            (node) => this.getDatumId(node.unsafeDatum),
            dataDiff
        );

        if (
            !dataDiff ||
            dataDiff?.changed ||
            !areScalingEqual(contextData.groupScale, previousContextData?.groupScale)
        ) {
            seriesLabelFadeInAnimation(this, 'labels', this.ctx.animationManager, labelSelection);
            seriesLabelFadeInAnimation(this, 'annotations', this.ctx.animationManager, ...annotationSelections);
        }
    }

    private getDatumId(datum: Pick<BarNodeDatum, 'xValue' | 'phantom'>) {
        return createDatumId(datum.xValue, datum.phantom);
    }

    protected isLabelEnabled() {
        return this.options.label.enabled;
    }

    /**
     * The stack total, on the given side of the axis, of the group a datum belongs to; `undefined` when the datum has
     * no group or no series lies beyond this one. Make one per walk along the data: it remembers its group skew.
     */
    private createStackTotalLookup(
        ctx: BarSeriesNodeDatumContext
    ): ((datumIndex: number, positive: boolean) => AgNumericValue | undefined) | undefined {
        if (!ctx.stackedTowardEnd) return undefined;
        const processedData = this.processedData as GroupedData<any> | undefined;
        const { dataModel } = this;
        if (processedData?.type !== 'grouped' || dataModel == null) return undefined;

        const { groups } = processedData;
        const columnIndex = processedData.columnScopes.findIndex((s) => s.has(this.id));
        const rangeIndex = dataModel.resolveProcessedDataIndexById(
            this,
            ctx.filteredValueExceedUnfiltered ? 'yFilterValue-range' : 'yValue-range'
        );
        // Duplicate keys shift a datum's group by a few places. Each try reads at most GROUP_SEARCH_LIMIT entries, so
        // a lookup doesn't grow with group size.
        const hasDatum = (groupIndex: number, datumIndex: number) => {
            const indices = groups[groupIndex]?.datumIndices[columnIndex];
            if (indices == null || indices.length > GROUP_SEARCH_LIMIT) return false;
            const relative = datumIndex - groupIndex;
            for (let i = 0; i < indices.length; i++) {
                if (indices[i] === relative) return true;
            }
            return false;
        };

        let skew = 0;
        return (datumIndex, positive) => {
            let groupIndex = -1;
            // Offsets 0, +1, -1, +2, ... from the last skew: duplicate keys can shift it either way.
            for (let step = 0; step <= 2 * GROUP_SKEW_PROBES && groupIndex < 0; step++) {
                const candidate = datumIndex - skew - ((step & 1) === 1 ? (step + 1) >> 1 : -(step >> 1));
                if (candidate <= datumIndex && hasDatum(candidate, datumIndex)) groupIndex = candidate;
            }
            if (groupIndex < 0) groupIndex = this.datumGroupIndex(processedData, columnIndex)[datumIndex] ?? -1;
            if (groupIndex >= 0) skew = datumIndex - groupIndex;
            return groups[groupIndex]?.aggregation[rangeIndex][positive ? 1 : 0];
        };
    }

    private datumGroupIndex(processedData: GroupedData<any>, columnIndex: number): Int32Array {
        const cache = this.datumGroupIndexCache;
        if (cache?.source === processedData) return cache.index;

        const index = new Int32Array(processedData.input.count).fill(-1);
        const { groups } = processedData;
        for (let g = 0; g < groups.length; g++) {
            for (const relative of groups[g].datumIndices[columnIndex] ?? []) index[g + relative] = g;
        }
        this.datumGroupIndexCache = { source: processedData, index };
        return index;
    }

    protected computeFocusBounds({ datumIndex }: PickFocusInputs): BBox | undefined {
        const ctx = this.nodeDatumContext;
        if (ctx == null || this.processedData?.invalidData?.get(this.id)?.[datumIndex] === true) return undefined;

        const xValue = ctx.xValues[datumIndex];
        if (xValue === undefined && !this.options.allowNullKeys) return undefined;

        const yRawValue = ctx.yRawValues[datumIndex];
        if (yRawValue == null) return undefined;

        // Stacking implies grouped data, so isStacked alone separates the grouped and simple paths.
        const baseline = zeroLike(yRawValue);
        const yStart = ctx.isStacked ? (ctx.yStartValues?.[datumIndex] ?? baseline) : baseline;
        const yEnd: AgNumericValue | undefined = ctx.isStacked ? ctx.yEndValues?.[datumIndex] : yRawValue;
        if (yEnd == null || !isContinuous(yEnd)) return undefined;

        const yFilterValue = ctx.yFilterValues == null ? undefined : Number(ctx.yFilterValues[datumIndex]);
        if (yFilterValue != null && !Number.isFinite(yFilterValue)) return undefined;

        const x = this.computeXPosition(ctx, datumIndex);
        if (!Number.isFinite(x)) return undefined;

        // Cross-filtering draws the filtered value as a narrowed bar inset within the band. As in updateNodeDatum, the
        // overlay is sized by the stack-space filter delta (the raw value differs in a normalised stack).
        const crossScale = yFilterValue != null && yFilterValue > yRawValue ? 0.6 : 1;
        const yFilterStackValue = this.resolveFilterStackValue(ctx, datumIndex, yFilterValue);
        const currY = yFilterStackValue == null ? yEnd : Number(yStart) + yFilterStackValue;

        const y = ctx.yScale.convert(currY);
        const bottomY = ctx.yScale.convert(yStart);
        if (!Number.isFinite(y) || !Number.isFinite(bottomY)) return undefined;

        const barWidth = this.computeBarWidth(ctx, datumIndex);
        const crossStart = x + barWidth * 0.5 * (1 - crossScale);
        const crossWidth = barWidth * crossScale;
        gapSpan.start = Math.min(y, bottomY);
        gapSpan.length = Math.abs(bottomY - y);

        if (ctx.halfGap > 0) {
            const isPositive = yRawValue >= 0 && !Object.is(yRawValue, -0);
            const yRange = this.createStackTotalLookup(ctx)?.(datumIndex, isPositive) ?? yEnd;
            const edges = barGapEdges(yStart, yEnd, yRange, currY, yFilterStackValue == null);
            insetGapSpan(gapSpan, ctx.halfGap, edges, bottomY <= y);
        }
        const { start: alongStart, length: alongLength } = gapSpan;

        const datumBox = ctx.barAlongX
            ? { x: alongStart, y: crossStart, width: alongLength, height: crossWidth }
            : { x: crossStart, y: alongStart, width: crossWidth, height: alongLength };
        return computeBarFocusBounds(this, datumBox);
    }

    public override getSelectionGroup(): string | undefined {
        return this.options.selectionGroup;
    }

    protected override isHoverable(): boolean {
        return this.options.hoverable !== false;
    }

    protected override hasItemStylers(): boolean {
        return (
            this.isSelectionEnabled() ||
            this.options.styler != null ||
            this.options.itemStyler != null ||
            this.options.simpleItemStyler != null ||
            this.options.label.itemStyler != null
        );
    }
}
