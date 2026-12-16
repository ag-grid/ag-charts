import type {
    BBox,
    BoxBounds,
    CallbackParamRules,
    CandidateStyleResolver,
    DeepPartial,
    DomainWithMetadata,
    DynamicContext,
    InsideMarkerFit,
    LabelFit,
    LabelFitDescriptor,
    LabelMarkers,
    LabelPlacement,
    MeasuredLabel,
    Mutable,
    NormalisedBubbleScatterSeriesOptions,
    NormalisedBubbleScatterSeriesOwnOptions,
    NormalisedBubbleSeriesOwnOptions,
    NormalisedSeriesMarkerOptions,
    NormalisedSeriesMarkerStyle,
    NormalisedSeriesOptions,
    PlacedLabel,
    PlainObject,
    Point,
    QuadtreeNearest,
    RequireOptional,
    RestingItemStyles,
    Selection,
    SizedPoint,
} from 'ag-charts-core';
import {
    ChartAxisDirection,
    ColorScale,
    ContinuousScale,
    LinearScale,
    PointerEvents,
    Text,
    applySizeMode,
    cachedTextMeasurer,
    clamp,
    configureColorScale,
    dateToNumber,
    drawnStrokeWidth,
    extent,
    findDiscreteColorBinLabel,
    formatValue,
    insideMarkerPolicy,
    itemLabelClearance,
    labelLineAlign,
    labelMarkers,
    lineHeightAtSize,
    markerLabelRect,
    markerShapeAnalysis,
    measurePlacedLabel,
    placedLabelFit,
    rescaleVisibleRange,
    resolveLabelAvoidance,
    resolveLabelFit,
    resolveSeriesLabelDefaults,
    stampRestingMarker,
    toArray,
    toNumber,
    toPlainText,
    upsertNodeDatum,
    withoutCasts,
} from 'ag-charts-core';
import {
    type AgBubbleSeriesLabelFormatterParams,
    type AgBubbleSeriesOptionsKeys,
    type AgBubbleSeriesStylerParams,
    type AgBubbleSeriesStylerResult,
    type AgDrawingMode,
    type AgErrorBoundSeriesTooltipRendererParams,
    type AgMarkerShape,
    type AgMarkerSizeMode,
    type AgNumericValue,
    type AgScatterSeriesOptionsKeys,
    type AgScatterSeriesStylerParams,
    type AgScatterSeriesStylerResult,
    type FillOptions,
    type FormatterPropertyType,
    type LineDashOptions,
    type StrokeOptions,
} from 'ag-charts-types';

import type { ChartRegistry } from '../../../module/moduleContext';
import type { ChartAxis } from '../../chartAxis';
import type { DataController } from '../../data/dataController';
import { DataModel, type ProcessedData, fixNumericExtent } from '../../data/dataModel';
import { createDatumId, processedDataIsAnimatable, valueProperty } from '../../data/processors';
import {
    expandPlacementLabelBoxExtent,
    placedLabelTextOffset,
    placementLabelHasBox,
    resolvePlacementLabelStyle,
    styledLabelTextOffset,
} from '../../label';
import {
    compassCandidatePlacement,
    createCandidateStyleResolver,
    getLabelStyles,
    pickPlacementStyle,
} from '../../labelUtil';
import {
    type CategoryLegendDatum,
    type ChartLegendType,
    type GradientLegendDatum,
    buildColorCategoryLegendData,
    buildGradientLegendDatum,
    colorScaleLegendFormatterContext,
} from '../../legend/legendDatum';
import type { LegendSymbolOptions } from '../../legend/legendSymbol';
import { Marker } from '../../marker/marker';
import { type TooltipContent, type TooltipContentDataRow, isTooltipValueMissing } from '../../tooltip/tooltip';
import { IndexSetBucketLookupManager } from '../bucketLookupFeature';
import type { PickFocusInputs, SeriesNodePickMatch } from '../pickTypes';
import { SeriesNodePickMode } from '../pickTypes';
import type { MarkerStyleApply, MarkerStyleCompute, MarkerStylePassOptions, SeriesNodeStyleContext } from '../series';
import { resetLabelFn, seriesLabelFadeInAnimation } from '../seriesLabelUtil';
import { type MarkerLayerStyle, markerDiameter } from '../seriesMarker';
import { toHighlightString, toSelectionString } from '../seriesProperties';
import {
    type BucketLookupFeature,
    type ErrorBoundSeriesNodeDatum,
    HighlightState,
    type SelectionState,
} from '../seriesTypes';
import {
    type BubbleAggregation,
    type BubbleAggregationOptions,
    aggregateBubbleDataFromDataModel,
    computeBubbleAggregationCount,
    computeBubbleAggregationData,
    computeBubbleAggregationDilation,
} from './bubbleAggregation';
import {
    CartesianSeries,
    DEFAULT_CARTESIAN_DIRECTION_KEYS,
    DEFAULT_CARTESIAN_DIRECTION_NAMES,
} from './cartesianSeries';
import type {
    CartesianAnimationDataOf,
    CartesianMarkerLikeContext,
    CartesianSeriesNodeDataContext,
    CartesianSeriesNodeDatum,
    CartesianSeriesTypes,
} from './cartesianSeriesTypes';
import {
    computeMarkerFocusBoundsOfNodeDatum,
    getMarkerStyles,
    markerScaleInAnimation,
    maxMarkerStrokePickInflation,
    resetMarkerFn,
    resetMarkerSelectionsDirect,
} from './markerUtil';
import { addHitTestersToQuadtree, findQuadtreeMatch } from './quadtreeUtil';

type BubbleScatterAnimationData = CartesianAnimationDataOf<BubbleScatterSeriesTypes>;

/** Top-level options the series folds into its marker; a change to any of them rebuilds the marker nodes. */
const MARKER_REBUILD_KEYS = [
    'shape',
    'fill',
    'fillOpacity',
    'stroke',
    'strokeWidth',
    'strokeOpacity',
    'itemStyler',
    'shadow',
    'glow',
    'size',
    'minSize',
    'maxSize',
    'sizeDomain',
    'sizeMode',
] as const;

function markerStyleChanged(diff: object): boolean {
    return MARKER_REBUILD_KEYS.some((key) => key in diff);
}

/** Marker synthesised from the series' top-level style options; there is no `marker` option on these series. */
interface BubbleScatterMarkerOptions extends NormalisedSeriesMarkerOptions<
    AgBubbleSeriesOptionsKeys | AgScatterSeriesOptionsKeys
> {
    maxSize: number;
    sizeDomain?: readonly [AgNumericValue, AgNumericValue];
}

interface BubbleScatterMarkerParams {
    xKey: string;
    yKey: string;
    sizeKey: string | undefined;
    labelKey: string | undefined;
    colorKey: string | undefined;
}

/** Per-pass context for the no-itemStyler / no-colorScale marker-style pass. */
interface BubbleNoStylerPassCtx {
    marker: BubbleScatterMarkerOptions;
    params: BubbleScatterMarkerParams;
    isHighlight: boolean;
}

/** Per-pass context for the itemStyler / colorScale marker-style pass. */
interface BubbleStylerPassCtx extends BubbleNoStylerPassCtx {
    colorScaleValid: boolean;
}

interface BubbleNoStylerTemplate {
    style: MarkerLayerStyle;
    /** The selection or highlight state sets the size, so it replaces the data-driven `point.size`. */
    stateSized: boolean;
    /** The selection or highlight state sets the fill, so it replaces the colour-scale fill. */
    stateFilled: boolean;
}
type BubbleNoStylerCompute = MarkerStyleCompute<
    BubbleSeries,
    BubbleNoStylerPassCtx,
    BubbleScatterNodeDatum,
    BubbleNoStylerTemplate
>;
type BubbleNoStylerApply = MarkerStyleApply<
    BubbleSeries,
    BubbleNoStylerPassCtx,
    BubbleScatterNodeDatum,
    BubbleNoStylerTemplate
>;
type BubbleStylerApply = MarkerStyleApply<
    BubbleSeries,
    BubbleStylerPassCtx,
    BubbleScatterNodeDatum,
    BubbleNoStylerTemplate
>;

type BubbleNoStylerPass = MarkerStylePassOptions<
    BubbleSeries,
    BubbleNoStylerPassCtx,
    BubbleScatterNodeDatum,
    BubbleNoStylerTemplate
>;
type BubbleStylerPass = MarkerStylePassOptions<
    BubbleSeries,
    BubbleStylerPassCtx,
    BubbleScatterNodeDatum,
    BubbleNoStylerTemplate
>;

interface BubbleScatterNodeDatum extends CartesianSeriesNodeDatum, ErrorBoundSeriesNodeDatum {
    readonly point: Readonly<SizedPoint>;
    readonly sizeValue: any;
    readonly colorValue: any;
    readonly label: MeasuredLabel;
    /** Per-candidate fit inputs, so a styled label is re-measured under the font its styler resolves. */
    readonly fit: LabelFitDescriptor | undefined;
    /** Marker diameter a `marker.itemStyler` resolved; overrides `point.size` for the label's geometry. */
    markerSize?: number;
    /** Marker shape, styled when a `marker.itemStyler` resolves one; labels avoid its outline. */
    markerShape?: AgMarkerShape;
    markerStrokeWidth?: number;
    markerRestyled?: boolean;
    styledMarkerStrokeWidth?: number;
    readonly placement: LabelPlacement;
    readonly anchor: Point;
    readonly insideOffset: Point | undefined;
    readonly insideSize: { width: number; height: number } | undefined;
    readonly insidePadding: number | undefined;
    /** Series-area rect a label must fit within; a label overflowing it fails collision containment. */
    readonly region?: BoxBounds;
    readonly count: number;
    readonly dilation: number;
    readonly area: number;
    /** `point.size` as at rest, which places the label when a state's series styler resizes the marker. */
    readonly restingSize: number;
    // WARNING: internal cross-filtering state, unrelated to the public data-selection API. Do not use.
    readonly crossFilterSelected: boolean | undefined;
    style?: NormalisedSeriesMarkerStyle;
}

interface BubbleSeriesNodeDataContext extends CartesianSeriesNodeDataContext<
    BubbleScatterNodeDatum,
    BubbleScatterNodeDatum
> {
    styles: SeriesNodeStyleContext<NormalisedSeriesMarkerStyle>;
}

/** Type parameters shared by bubble and scatter; each leaf supplies its own options type. */
interface BubbleScatterSeriesTypes<
    TOptions extends NormalisedBubbleScatterSeriesOwnOptions = NormalisedBubbleScatterSeriesOwnOptions,
> extends CartesianSeriesTypes {
    readonly node: Marker<BubbleScatterNodeDatum>;
    readonly options: TOptions;
    readonly datum: BubbleScatterNodeDatum;
    readonly label: BubbleScatterNodeDatum;
    readonly context: BubbleSeriesNodeDataContext;
    readonly stackContext: never;
    readonly createNodeDataContext: BubbleSeriesNodeDatumContext;
}

/** Context object caching expensive lookups for createNodeData(). */
interface BubbleSeriesNodeDatumContext extends CartesianMarkerLikeContext<BubbleScatterNodeDatum> {
    // Override yKey to be required (base interface has it optional)
    readonly yKey: string;

    // Data arrays (BubbleSeries-specific naming - resolved from dataModel)
    readonly xDataValues: any[];
    readonly yDataValues: any[];
    readonly sizeDataValues: number[] | undefined;
    readonly labelDataValues: any[] | undefined;
    readonly crossFilterSelectedDataValues: boolean[] | undefined;
    readonly colorDataValues: number[] | undefined;

    // Additional scale (size is BubbleSeries-specific)
    readonly sizeScale: ContinuousScale<AgNumericValue>;
    readonly restingSizeScale: ContinuousScale<AgNumericValue>;
    readonly sizeMode: AgMarkerSizeMode;

    // Property lookups (BubbleSeries-specific)
    readonly sizeKey: string | undefined;
    readonly labelKey: string | undefined;
    readonly colorKey: string | undefined;
    readonly sizeName: string | undefined;
    readonly labelName: string | undefined;
    readonly colorName: string | undefined;
    readonly legendItemName: string | undefined;

    // Label properties
    readonly labelsEnabled: boolean;
    readonly labelPlacement: LabelPlacement;
    readonly labelAnchor: Point;
    readonly labelMarkerShape: AgMarkerShape | undefined;
    readonly labelMarkerStrokeWidth: number;
    readonly labelInsideOffset: Point | undefined;
    readonly labelInsideSize: { width: number; height: number } | undefined;
    readonly labelInsidePadding: number | undefined;
    readonly labelTextDomain: any[];
    readonly labelPadding: { left: number; right: number; top: number; bottom: number };
    readonly labelBoxed: boolean;
    readonly labelTextMeasurer: { measureLines: (text: string) => { width: number; height: number } };
    readonly labelFit: LabelFit | undefined;
    /**
     * Policy without the marker container, applied when {@link labelFit} leaves nothing to draw. Set only
     * when the label must survive that, so leaving it unset keeps an erased label erased.
     */
    readonly labelFitOverflow: LabelFit | undefined;
    /** How an `inside`-only label is fitted to its marker, per datum and for a marker a styler restyles. */
    readonly labelInsideMarkerFit: InsideMarkerFit | undefined;
    /** The label's geometry is resolved per candidate placement by an `itemStyler`. */
    readonly labelStyled: boolean;
    readonly label: NormalisedBubbleScatterSeriesOptions['label'];
    readonly plotRegion: BoxBounds | undefined;

    // Other state
    readonly visible: boolean;
}

/**
 * Scratch object for pre-computed datum state.
 * Mutated in-place during iteration to avoid allocations.
 */
interface PreparedBubbleNodeDatumState {
    // Raw values from data arrays
    datum: any;
    xDatum: any;
    yDatum: any;
    sizeValue: number | undefined;
    colorValue: number | undefined;

    // Computed coordinates
    x: number;
    y: number;

    // Cross-Filter (undocumented) Selection state
    crossFilterSelected: boolean | undefined;

    // Label data
    nodeLabel: MeasuredLabel;
    nodeLabelFit: LabelFitDescriptor | undefined;

    // Marker sizing
    markerSize: number;
    restingMarkerSize: number;

    // Aggregation values
    count: number;
    dilation: number;
    area: number;
}

function scaledMarkerSize(
    scale: ContinuousScale<AgNumericValue>,
    sizeValue: AgNumericValue | undefined,
    sizeMode: AgMarkerSizeMode
) {
    const [min, max] = scale.range;
    return sizeValue == null ? min : applySizeMode(scale.convertClamped(sizeValue), min, max, sizeMode);
}

/** `minSize` is authoritative: raises the upper bound to it when a smaller `maxSize` would invert the range. */
function sizeRangeOf({ size, maxSize }: { size: number; maxSize: number }): [number, number] {
    return [size, Math.max(size, maxSize)];
}

function ascending([v0, v1]: [number, number]): [number, number] {
    return v0 <= v1 ? [v0, v1] : [v1, v0];
}

/** `zIndex` compares arrays by identity, so an unchanged aggregated marker is written only when its order moved. */
function setAggregatedZIndex(node: Marker, aggregated: boolean, count: number, index: number) {
    if (!aggregated) {
        node.zIndex = 0;
        return;
    }
    const { zIndex } = node;
    if (!Array.isArray(zIndex) || zIndex[0] !== -count || zIndex[1] !== index) {
        node.zIndex = [-count, index];
    }
}

/**
 * A single-valued data domain has no extent to rescale into — every datum collapses onto one
 * aggregation ratio, so the whole axis counts as visible rather than a zero-width NaN window.
 */
function rescaleAggregationVisibleRange(
    visibleRange: [number, number],
    scaleDomain: [number, number],
    dataDomain: [number, number]
): [number, number] {
    const dataSpan = dataDomain[1] - dataDomain[0];
    return dataSpan > 0 ? rescaleVisibleRange(visibleRange, scaleDomain, dataDomain) : [0, 1];
}

export abstract class BubbleScatterSeries<
    TOptions extends NormalisedBubbleScatterSeriesOwnOptions,
> extends CartesianSeries<BubbleScatterSeriesTypes<TOptions>> {
    override createNodeParams(datum: BubbleScatterNodeDatum) {
        return {
            ...super.createNodeParams(datum),
            xKey: this.options.xKey,
            yKey: this.options.yKey,
            sizeKey: this.options.sizeKey,
            colorKey: this.options.colorKey,
        };
    }

    private marker!: BubbleScatterMarkerOptions;
    private markerDirty = true;

    protected override syncOptionDerivedState(optionsDiff: DeepPartial<NormalisedSeriesOptions<TOptions>> | undefined) {
        const { options } = this;
        this.marker = {
            enabled: true,
            ...this.markerSizeRange(),
            sizeDomain: options.sizeDomain,
            shape: options.shape,
            fill: options.fill,
            fillOpacity: options.fillOpacity,
            stroke: options.stroke,
            strokeWidth: options.strokeWidth,
            strokeOpacity: options.strokeOpacity,
            lineDash: options.lineDash,
            lineDashOffset: options.lineDashOffset,
            itemStyler: options.itemStyler,
            shadow: options.shadow,
            glow: options.glow,
        };
        if (optionsDiff == null || markerStyleChanged(optionsDiff)) {
            this.markerDirty = true;
        }
    }

    /** Bubble sizes markers over `[minSize, maxSize]`; scatter draws a fixed `size`. */
    protected abstract markerSizeRange(): { size: number; maxSize: number };

    private dataAggregation: BubbleAggregation | undefined = undefined;
    private aggregateIndexSet: Map<number, Uint32Array> | undefined = undefined;
    private nodeDatumContext: BubbleSeriesNodeDatumContext | undefined = undefined;

    private readonly sizeScale = new LinearScale();
    private readonly restingSizeScale = new LinearScale();
    readonly colorScale = new ColorScale();
    private colorScaleValid = false;

    private placedLabelData: PlacedLabel<BubbleScatterNodeDatum>[] = [];

    override get pickModeAxis() {
        return 'main-category' as const;
    }

    override get type() {
        return super.type as 'bubble' | 'scatter';
    }

    constructor(moduleCtx: DynamicContext<ChartRegistry>) {
        super({
            moduleCtx,
            propertyKeys: {
                ...DEFAULT_CARTESIAN_DIRECTION_KEYS,
                label: ['labelKey'],
                size: ['sizeKey'],
                color: ['colorKey'],
            },
            propertyNames: {
                ...DEFAULT_CARTESIAN_DIRECTION_NAMES,
                label: ['labelName'],
                size: ['sizeName'],
                color: ['colorName'],
            },
            categoryKey: undefined,
            pickModes: [
                SeriesNodePickMode.AXIS_ALIGNED,
                SeriesNodePickMode.NEAREST_NODE,
                SeriesNodePickMode.EXACT_SHAPE_MATCH,
            ],
            pathsPerSeries: [],
            datumSelectionGarbageCollection: false,
            animationResetFns: {
                label: resetLabelFn,
                datum: resetMarkerFn,
            },
            usesPlacedLabels: true,
            clipFocusBox: false,
        });
    }

    override async processData(dataController: DataController) {
        if (this.data == null || !this.visible) return;

        const xScale = this.axes[ChartAxisDirection.X]?.scale;
        const yScale = this.axes[ChartAxisDirection.Y]?.scale;
        const { xScaleType, yScaleType } = this.getScaleInformation({ xScale, yScale });
        const sizeScaleType = this.sizeScale.type;
        const colorScaleType = this.colorScale.type;
        const { xKey, yKey, sizeKey, selectedKey, labelKey, colorKey, colorScale: colorScaleOptions } = this.options;
        const { marker } = this;
        const allowNullKey = this.options.allowNullKeys ?? false;
        const { dataModel, processedData } = await this.requestDataModel<any, any, true>(dataController, this.data, {
            props: [
                valueProperty(xKey, xScaleType, { id: `xValue`, allowNullKey }),
                valueProperty(yKey, yScaleType, { id: `yValue`, allowNullKey }),
                ...(selectedKey == null ? [] : [valueProperty(selectedKey, 'category', { id: `selectedValue` })]),
                ...(sizeKey == null ? [] : [valueProperty(sizeKey, sizeScaleType, { id: `sizeValue` })]),
                ...(labelKey == null ? [] : [valueProperty(labelKey, 'category', { id: `labelValue` })]),
                ...(colorKey == null
                    ? []
                    : [valueProperty(colorKey, colorScaleType, { id: `colorValue`, invalidValue: undefined })]),
            ],
        });

        const sizeKeyIdx = sizeKey == null ? undefined : dataModel.resolveProcessedDataIndexById(this, `sizeValue`);
        const mutableMarkerDomain: [AgNumericValue, AgNumericValue] | undefined = marker.sizeDomain
            ? [marker.sizeDomain[0], marker.sizeDomain[1]]
            : undefined;
        this.sizeScale.domain =
            mutableMarkerDomain ?? (sizeKeyIdx == null ? undefined : processedData.domain.values[sizeKeyIdx]) ?? [];
        this.restingSizeScale.domain = this.sizeScale.domain;

        this.colorScaleValid = false;
        if (colorKey != null && colorScaleOptions != null) {
            const colorKeyIdx = dataModel.resolveProcessedDataIndexById(this, 'colorValue');
            const rawDomain = processedData.domain.values[colorKeyIdx].filter((v: any) => v != null);
            const domain = extent(rawDomain);

            if (domain != null) {
                configureColorScale(this.colorScale, colorScaleOptions, domain, this.ctx.logger);
                this.colorScaleValid = true;
            }
        }
        // A valid colour scale restyles markers, so which labels fit their item's own style follows the data.
        this.restingStyles.invalidate();

        this.dataAggregation = this.aggregateData(dataModel, processedData);

        this.animationState.transition('updateData');
    }

    /** The colour-scale or missing-data fill `datum` is drawn with, under its states and item styler. */
    private datumFill(datum: BubbleScatterNodeDatum, colorScaleValid: boolean): string | undefined {
        const missingDataFill = this.options.colorScale?.missingDataFill;
        if (colorScaleValid && datum.colorValue != null) {
            return this.colorScale.convert(datum.colorValue);
        } else if (this.options.colorKey != null && datum.colorValue == null && missingDataFill != null) {
            return missingDataFill;
        }
    }

    private isColorScaleValid() {
        return this.colorScaleValid;
    }

    private resolveScaledSize(index: number): number {
        const { options, marker, sizeScale } = this;
        const { sizeKey } = options;
        if (sizeKey == null) return marker.size;
        const sizeValues = this.dataModel!.resolveColumnById(this, `sizeValue`, this.processedData!, 'number');
        const sizeValue = sizeValues[index];
        const [min, max] = sizeScale.range;
        if (sizeValue == null) return min;
        return applySizeMode(sizeScale.convertClamped(sizeValue), min, max, options.sizeMode ?? 'diameter');
    }

    override xCoordinateRange(xValue: any, pixelSize: number, index: number): [number, number] {
        const x = this.axes[ChartAxisDirection.X]!.scale.convert(xValue);
        const r = 0.5 * this.resolveScaledSize(index) * pixelSize;
        return [x - r, x + r];
    }

    override yCoordinateRange(yValues: any[], pixelSize: number, index: number): [number, number] {
        const y = this.axes[ChartAxisDirection.Y]!.scale.convert(yValues[0]);
        const r = 0.5 * this.resolveScaledSize(index) * pixelSize;
        return [y - r, y + r];
    }

    override getSeriesDomain(direction: ChartAxisDirection): DomainWithMetadata<any> {
        const { dataModel, processedData } = this;
        if (!processedData || !dataModel) return { domain: [] };

        const dataValues: { [K in ChartAxisDirection]?: string } = {
            [ChartAxisDirection.X]: 'xValue',
            [ChartAxisDirection.Y]: 'yValue',
        };

        const id = dataValues[direction]!;
        const dataDef = dataModel.resolveProcessedDataDefById(this, id);
        const domainData = dataModel.getDomain(this, id, 'value', processedData);
        if (dataDef?.def.type === 'value' && dataDef?.def.valueType === 'category') {
            return { domain: domainData.domain };
        }

        const crossDirection = direction === ChartAxisDirection.X ? ChartAxisDirection.Y : ChartAxisDirection.X;
        const crossId = dataValues[crossDirection]!;

        const ext = this.domainForClippedRange(direction, [id], crossId);
        return { domain: fixNumericExtent(extent(ext)) };
    }

    override getSeriesRange(_direction: ChartAxisDirection, visibleRange: [number, number]): [number, number] {
        // domainForVisibleRange may yield a bigint; narrow once for this number-typed range contract.
        const [y0, y1] = this.domainForVisibleRange(ChartAxisDirection.Y, ['yValue'], 'xValue', visibleRange);
        return [toNumber(y0), toNumber(y1)];
    }

    override getVisibleItems(
        xVisibleRange: [number, number],
        yVisibleRange: [number, number] | undefined,
        minVisibleItems: number
    ): number {
        const { dataAggregation, axes } = this;
        const xAxis = axes[ChartAxisDirection.X];
        const yAxis = axes[ChartAxisDirection.Y];
        if (dataAggregation == null || xAxis == null || yAxis == null) {
            return this.countVisibleItems('xValue', ['yValue'], xVisibleRange, yVisibleRange, minVisibleItems);
        }

        const aggregationOptions = this.aggregationOptions(xAxis, yAxis, xVisibleRange, yVisibleRange ?? [0, 1]);
        return computeBubbleAggregationCount(0, dataAggregation, aggregationOptions);
    }

    protected override createBucketLookupFeature(): BucketLookupFeature {
        return new IndexSetBucketLookupManager({
            series: this,
            dataSelectionService: this.ctx.dataSelectionService,
            getIndexSetMap: () => this.aggregateIndexSet,
        });
    }

    private aggregateData(dataModel: DataModel<any, any, true>, processedData: ProcessedData<any>) {
        if (processedData.type === 'grouped') return;
        const renderableCount = processedData.input.count - this.invalidDataCount() - this.missingDataCount();
        if (renderableCount <= this.options.maxRenderedItems) return;

        const xAxis = this.axes[ChartAxisDirection.X];
        const yAxis = this.axes[ChartAxisDirection.Y];
        if (xAxis == null || yAxis == null) return;

        const xScale = xAxis.scale;
        const yScale = yAxis.scale;
        if (!ContinuousScale.is(xScale) || !ContinuousScale.is(yScale)) return;

        return aggregateBubbleDataFromDataModel(
            xScale.type,
            yScale.type,
            dataModel,
            processedData,
            this.sizeScale,
            this.options.sizeKey != null,
            this
        );
    }

    private aggregationOptions(
        xAxis: ChartAxis,
        yAxis: ChartAxis,
        xVisibleRange: [number, number] = xAxis.visibleRange,
        yVisibleRange: [number, number] = yAxis.visibleRange
    ): BubbleAggregationOptions {
        const { processedData, dataModel } = this;
        const { sizeKey } = this.options;
        const [markerSize, markerMaxSize] = this.getSizeRange();
        const xRange = Math.abs(xAxis.range[1] - xAxis.range[0]);
        const yRange = Math.abs(yAxis.range[1] - yAxis.range[0]);
        const minSize = Math.max(markerSize, 1);
        const maxSize = sizeKey == null ? minSize : Math.max(markerMaxSize, 1);

        const xScale = xAxis.scale;
        const yScale = yAxis.scale;

        if (processedData != null && dataModel != null) {
            if (ContinuousScale.is(xScale)) {
                xVisibleRange = rescaleAggregationVisibleRange(
                    xVisibleRange,
                    xScale.domain.map(dateToNumber) as [number, number],
                    dataModel.getDomain(this, `xValue`, 'value', processedData).domain.map(dateToNumber) as [
                        number,
                        number,
                    ]
                );
            }
            if (ContinuousScale.is(yScale)) {
                yVisibleRange = rescaleAggregationVisibleRange(
                    yVisibleRange,
                    yScale.domain.map(dateToNumber) as [number, number],
                    dataModel.getDomain(this, `yValue`, 'value', processedData).domain.map(dateToNumber) as [
                        number,
                        number,
                    ]
                );
            }
        }

        // A reversed axis reverses its scale domain, so the rescaled visible range comes back
        // descending; the quadtree cull assumes an ascending [min, max] window.
        return {
            xRange,
            yRange,
            minSize,
            maxSize,
            sizeMode: this.options.sizeMode,
            xVisibleRange: ascending(xVisibleRange),
            yVisibleRange: ascending(yVisibleRange),
        };
    }

    /**
     * Creates and returns a context object that caches expensive property lookups
     * and scale conversions. Called once per createNodeData() invocation.
     */
    protected override createNodeDatumContext(
        xAxis: ChartAxis,
        yAxis: ChartAxis
    ): BubbleSeriesNodeDatumContext | undefined {
        const { dataModel, processedData, sizeScale, restingSizeScale, visible, marker } = this;
        if (!dataModel || !processedData) return undefined;

        const rawData = processedData.dataSources.get(this.id)?.data;
        if (rawData == null) return undefined;

        const {
            xKey,
            yKey,
            sizeKey,
            selectedKey,
            labelKey,
            colorKey,
            xName,
            yName,
            sizeName,
            labelName,
            colorName,
            label,
            legendItemName,
            itemPadding,
        } = this.options;

        const placements = toArray(label.placement);
        // Only fit to the marker when `inside` is the sole placement, so directional fallbacks stay full-size.
        const insideOnly = placements.length > 0 && placements.every((placement) => placement === 'inside');
        const insideRect = placements.includes('inside') ? markerLabelRect(marker.shape) : undefined;
        const avoid = resolveLabelAvoidance(label.collision);
        const labelFit = resolveLabelFit(label, !label.collision.alwaysShow);
        const labelPadding = expandPlacementLabelBoxExtent(label);

        const xScale = xAxis.scale;
        const yScale = yAxis.scale;

        const canIncrementallyUpdate =
            processedData.changeDescription != null && this.contextNodeData?.nodeData != null;

        const xDataValues = dataModel.resolveColumnById(this, `xValue`, processedData, 'object');

        this.nodeDatumContext = {
            // Axes (from template method parameters)
            xAxis,
            yAxis,

            // Data arrays
            rawData,
            xValues: xDataValues, // Base interface field
            xDataValues, // BubbleSeries-specific alias
            yDataValues: dataModel.resolveColumnById(this, `yValue`, processedData, 'object'),
            sizeDataValues:
                sizeKey == null ? undefined : dataModel.resolveColumnById(this, `sizeValue`, processedData, 'number'),
            labelDataValues:
                labelKey == null ? undefined : dataModel.resolveColumnById(this, `labelValue`, processedData, 'object'),
            crossFilterSelectedDataValues:
                selectedKey == null
                    ? undefined
                    : dataModel.resolveColumnById(this, `selectedValue`, processedData, 'boolean'),
            colorDataValues:
                colorKey == null ? undefined : dataModel.resolveColumnById(this, `colorValue`, processedData, 'number'),

            // Scales
            xScale,
            yScale,
            sizeScale,
            restingSizeScale,
            sizeMode: this.options.sizeMode ?? 'diameter',

            // Computed positioning
            xOffset: (xScale.bandwidth ?? 0) / 2,
            yOffset: (yScale.bandwidth ?? 0) / 2,

            // Property lookups
            xKey,
            yKey,
            sizeKey,
            labelKey,
            colorKey,
            xName,
            yName,
            sizeName,
            labelName,
            colorName,
            legendItemName,

            // Label properties
            labelsEnabled: this.isLabelEnabled(),
            labelPlacement: placements[0],
            labelAnchor: Marker.anchor(marker.shape),
            labelMarkerShape: marker.shape,
            labelMarkerStrokeWidth: drawnStrokeWidth(marker.stroke, marker.strokeWidth),
            labelInsideOffset: insideRect ? { x: insideRect.cx, y: insideRect.cy } : undefined,
            // Truncation container applies only when `inside` is the sole placement; a mixed list
            // measures full text so directional fallbacks aren't constrained to the marker.
            labelInsideSize:
                !insideOnly && insideRect ? { width: insideRect.width, height: insideRect.height } : undefined,
            labelInsidePadding: !insideOnly && insideRect ? itemPadding : undefined,
            labelTextDomain: [],
            labelPadding,
            labelBoxed: placementLabelHasBox(label),
            labelTextMeasurer: cachedTextMeasurer(label),
            labelFit,
            labelInsideMarkerFit:
                insideOnly && labelFit != null
                    ? {
                          base: labelFit,
                          threshold: label.collision.threshold ?? 0,
                          masked: true,
                          padding: itemPadding,
                          strokeWidth: drawnStrokeWidth(marker.stroke, marker.strokeWidth),
                          box: itemLabelClearance(0, labelPadding),
                      }
                    : undefined,
            // Keeps the label on a marker too small to hold even an ellipsis.
            labelFitOverflow: insideOnly && label.collision.alwaysShow ? labelFit : undefined,
            labelStyled: label.itemStyler != null,
            label,
            // Inside-only labels ride with their marker, so only directional placements can spill out.
            plotRegion: insideOnly || !avoid.seriesArea ? undefined : this.getSeriesPlotRegion(),

            // Other state
            animationEnabled: !this.ctx.animationManager.isSkipped(),
            visible,

            // Incremental update support
            canIncrementallyUpdate,
            nodes: canIncrementallyUpdate ? this.contextNodeData.nodeData : [],
            nodeIndex: 0,
        };
        return this.nodeDatumContext;
    }

    // Template method hooks.

    /**
     * Populates the node data array by iterating over visible data.
     * Strategy selection happens inside: simple or aggregation path.
     */
    protected override populateNodeData(ctx: BubbleSeriesNodeDatumContext): void {
        this.aggregateIndexSet = undefined;

        // A column missing from every row leaves nothing renderable, and the chart raises its
        // no-data overlay — markers drawn under it would contradict it.
        const dataCount = this.dataCount();
        if (dataCount > 0 && this.missingDataCount() >= dataCount) return;

        this.sizeScale.range = this.getSizeRange();
        this.restingSizeScale.range = this.restingSizeRange();

        // Pre-allocate scratch object for datum state
        const scratch: PreparedBubbleNodeDatumState = this.createScratchNodeDatum();

        const { dataAggregation } = this;
        if (dataAggregation == null) {
            this.createNodeDataSimple(ctx, scratch);
        } else {
            this.createNodeDataWithAggregation(ctx, scratch, ctx.xAxis, ctx.yAxis, dataAggregation);
        }
    }

    /**
     * Initializes the result context object with default values.
     * Called before populate phase to allow early return for invisible series.
     */
    protected override initializeResult(ctx: BubbleSeriesNodeDatumContext): BubbleSeriesNodeDataContext {
        return {
            itemId: ctx.yKey,
            nodeData: ctx.nodes,
            labelData: ctx.labelsEnabled ? ctx.nodes : [],
            scales: this.calculateScaling(),
            visible: this.visible || ctx.animationEnabled,
            styles: getMarkerStyles(this, this.options, this.marker),
        };
    }

    /**
     * Validates datum state and upserts node - centralizes duplicated upsert pattern.
     */
    private upsertBubbleNodeDatum(
        ctx: BubbleSeriesNodeDatumContext,
        scratch: PreparedBubbleNodeDatumState,
        datumIndex: number
    ): void {
        if (!this.prepareNodeDatumState(ctx, scratch, datumIndex)) return;
        upsertNodeDatum(
            ctx,
            { scratch, datumIndex },
            (c, p) => {
                const node = this.createSkeletonNodeDatum(c, p.scratch, p.datumIndex);
                this.updateNodeDatum(c, node, p.scratch, p.datumIndex);
                return node;
            },
            (c, n, p) => this.updateNodeDatum(c, n, p.scratch, p.datumIndex)
        );
    }

    /**
     * Simple iteration path for ungrouped data without aggregation.
     */
    private createNodeDataSimple(ctx: BubbleSeriesNodeDatumContext, scratch: PreparedBubbleNodeDatumState): void {
        const dataLength = ctx.rawData.length;
        for (let datumIndex = 0; datumIndex < dataLength; datumIndex++) {
            scratch.count = 1;
            scratch.dilation = 1;
            scratch.area = 0;
            this.upsertBubbleNodeDatum(ctx, scratch, datumIndex);
        }
    }

    /**
     * Aggregation path for large datasets using quadtree-based 2D spatial aggregation.
     */
    private createNodeDataWithAggregation(
        ctx: BubbleSeriesNodeDatumContext,
        scratch: PreparedBubbleNodeDatumState,
        xAxis: ChartAxis,
        yAxis: ChartAxis,
        dataAggregation: BubbleAggregation
    ): void {
        const { maxRenderedItems } = this.options;
        const aggregationOptions = this.aggregationOptions(xAxis, yAxis);
        const aggregationDilation = computeBubbleAggregationDilation(
            dataAggregation,
            aggregationOptions,
            maxRenderedItems
        );

        const { groupedAggregation, singleDatumIndices } = computeBubbleAggregationData(
            aggregationDilation,
            dataAggregation,
            aggregationOptions
        );

        const aggregateIndexSet = new Map<number, Uint32Array>();
        for (const { datumIndex, count, dilation, area, indices } of groupedAggregation) {
            scratch.count = count;
            scratch.dilation = dilation;
            scratch.area = area;
            aggregateIndexSet.set(datumIndex, indices);
            this.upsertBubbleNodeDatum(ctx, scratch, datumIndex);
        }
        this.aggregateIndexSet = aggregateIndexSet.size > 0 ? aggregateIndexSet : undefined;

        for (const datumIndex of singleDatumIndices) {
            scratch.count = 1;
            scratch.dilation = 1;
            scratch.area = 0;
            this.upsertBubbleNodeDatum(ctx, scratch, datumIndex);
        }
    }

    /**
     * Validates and prepares state needed for node creation/update.
     * Returns undefined if datum should be skipped (invalid data).
     */
    private prepareNodeDatumState(
        ctx: BubbleSeriesNodeDatumContext,
        scratch: PreparedBubbleNodeDatumState,
        datumIndex: number
    ): PreparedBubbleNodeDatumState | undefined {
        const datum = ctx.rawData[datumIndex];
        const xDatum = ctx.xDataValues[datumIndex];
        const yDatum = ctx.yDataValues[datumIndex];

        // Skip invalid data points (unless allowNullKeys is enabled)
        const allowNullKeys = this.options.allowNullKeys ?? false;
        if ((xDatum === undefined || yDatum === undefined) && !allowNullKeys) return undefined;

        const sizeValue = ctx.sizeDataValues?.[datumIndex];
        const x = ctx.xScale.convert(xDatum) + ctx.xOffset;
        const y = ctx.yScale.convert(yDatum) + ctx.yOffset;

        if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;

        const crossFilterSelected = ctx.crossFilterSelectedDataValues?.[datumIndex];

        const markerSize = scaledMarkerSize(ctx.sizeScale, sizeValue, ctx.sizeMode);
        const [min, max] = ctx.sizeScale.range;
        const [restingMin, restingMax] = ctx.restingSizeScale.range;
        const restingMarkerSize =
            restingMin === min && restingMax === max
                ? markerSize
                : scaledMarkerSize(ctx.restingSizeScale, sizeValue, ctx.sizeMode);

        // Compute label (skip expensive formatting if labels disabled)
        if (ctx.labelsEnabled) {
            const markerPixelSize =
                ctx.labelPlacement === 'inside' ? Math.sqrt(scratch.dilation) * restingMarkerSize : 0;
            this.computeLabel(ctx, scratch, datum, datumIndex, markerPixelSize);
        } else {
            scratch.nodeLabel = { text: '', width: 0, height: 0 };
            scratch.nodeLabelFit = undefined;
        }

        const colorValue = ctx.colorDataValues?.[datumIndex];

        scratch.datum = datum;
        scratch.xDatum = xDatum;
        scratch.yDatum = yDatum;
        scratch.sizeValue = sizeValue;
        scratch.colorValue = colorValue;
        scratch.x = x;
        scratch.y = y;
        scratch.crossFilterSelected = crossFilterSelected;
        scratch.markerSize = markerSize;
        scratch.restingMarkerSize = restingMarkerSize;

        return scratch;
    }

    /**
     * Computes label text and measurements for a datum.
     * Separated to enable skipping when labels are disabled.
     */
    private computeLabel(
        ctx: BubbleSeriesNodeDatumContext,
        scratch: PreparedBubbleNodeDatumState,
        datum: any,
        datumIndex: number,
        markerSize: number
    ): void {
        const labelTextValue = ctx.labelDataValues?.[datumIndex];
        const labelText = this.getLabelText<AgBubbleSeriesLabelFormatterParams>(
            labelTextValue,
            datum,
            ctx.labelKey!,
            'label',
            ctx.labelTextDomain,
            this.options.label,
            {
                value: labelTextValue,
                datum,
                xKey: ctx.xKey,
                yKey: ctx.yKey,
                // sizeKey may be undefined for ScatterSeries (which extends BubbleSeries)
                sizeKey: ctx.sizeKey!,
                labelKey: ctx.labelKey,
                xName: ctx.xName,
                yName: ctx.yName,
                sizeName: ctx.sizeName,
                labelName: ctx.labelName,
                colorKey: ctx.colorKey,
                colorName: ctx.colorName,
                legendItemName: ctx.legendItemName,
            }
        );

        // The marker's outline bounds the width; the inscribed rect still bounds the height and anchors the
        // label at its centre via `labelInsideOffset`.
        const { labelInsideMarkerFit } = ctx;
        const boundedFit = labelInsideMarkerFit
            ? insideMarkerPolicy(labelInsideMarkerFit, markerShapeAnalysis(ctx.labelMarkerShape), markerSize)
            : ctx.labelFit;
        scratch.nodeLabel = measurePlacedLabel(labelText, ctx.label, ctx, boundedFit);
        // The marker container is per datum, so the fit the engine re-applies per candidate must carry
        // this datum's bound rather than the series-level policy.
        scratch.nodeLabelFit = placedLabelFit(labelText, ctx.label, ctx, boundedFit);
    }

    public createScratchNodeDatum(): PreparedBubbleNodeDatumState {
        return {
            datum: undefined,
            xDatum: undefined,
            yDatum: undefined,
            sizeValue: undefined,
            colorValue: undefined,
            x: 0,
            y: 0,
            crossFilterSelected: undefined,
            nodeLabel: { text: '', width: 0, height: 0 },
            nodeLabelFit: undefined,
            markerSize: 0,
            restingMarkerSize: 0,
            count: 1,
            dilation: 1,
            area: 0,
        };
    }

    /**
     * Creates a minimal skeleton node - actual values set by updateNodeDatum.
     */
    private createSkeletonNodeDatum(
        ctx: BubbleSeriesNodeDatumContext,
        _scratch: PreparedBubbleNodeDatumState,
        _datumIndex: number
    ): BubbleScatterNodeDatum {
        return {
            series: this,
            yKey: ctx.yKey,
            xKey: ctx.xKey,
            datum: undefined,
            datumIndex: 0,
            xValue: undefined,
            yValue: undefined,
            sizeValue: undefined,
            colorValue: undefined,
            capDefaults: { lengthRatioMultiplier: markerDiameter(this.marker), lengthMax: Infinity },
            point: { x: 0, y: 0, size: 0 },
            midPoint: { x: 0, y: 0 },
            label: { text: '', width: 0, height: 0 },
            fit: undefined,
            anchor: ctx.labelAnchor,
            markerShape: ctx.labelMarkerShape,
            markerStrokeWidth: ctx.labelMarkerStrokeWidth,
            insideOffset: ctx.labelInsideOffset,
            insideSize: ctx.labelInsideSize,
            insidePadding: ctx.labelInsidePadding,
            region: ctx.plotRegion,
            placement: ctx.labelPlacement,
            count: 1,
            dilation: 1,
            area: 0,
            restingSize: 0,
            crossFilterSelected: undefined,
        };
    }

    /**
     * Updates node properties in-place.
     * Shared by both create (skeleton + update) and incremental update paths.
     */
    private updateNodeDatum(
        ctx: BubbleSeriesNodeDatumContext,
        node: BubbleScatterNodeDatum,
        scratch: PreparedBubbleNodeDatumState,
        datumIndex: number
    ): void {
        const mutableNode = node as Mutable<BubbleScatterNodeDatum>;
        const { x, y, markerSize, restingMarkerSize, dilation } = scratch;

        mutableNode.datum = scratch.datum;
        mutableNode.datumIndex = datumIndex;
        mutableNode.xValue = scratch.xDatum;
        mutableNode.yValue = scratch.yDatum;
        mutableNode.sizeValue = scratch.sizeValue;
        mutableNode.colorValue = scratch.colorValue;
        mutableNode.crossFilterSelected = scratch.crossFilterSelected;
        mutableNode.count = scratch.count;
        mutableNode.dilation = scratch.dilation;
        mutableNode.area = scratch.area;
        mutableNode.label = scratch.nodeLabel;
        mutableNode.fit = scratch.nodeLabelFit;
        // Back to the series marker: a styler stamps its own on afterwards, and a removed one must not linger.
        mutableNode.anchor = ctx.labelAnchor;
        mutableNode.markerShape = ctx.labelMarkerShape;
        mutableNode.markerStrokeWidth = ctx.labelMarkerStrokeWidth;
        mutableNode.markerSize = undefined;
        mutableNode.markerRestyled = undefined;
        mutableNode.styledMarkerStrokeWidth = undefined;
        mutableNode.insideOffset = ctx.labelInsideOffset;
        mutableNode.insideSize = ctx.labelInsideSize;
        mutableNode.insidePadding = ctx.labelInsidePadding;
        mutableNode.region = ctx.plotRegion;
        mutableNode.placement = ctx.labelPlacement;

        const mutablePoint = mutableNode.point;
        mutablePoint.x = x;
        mutablePoint.y = y;
        mutablePoint.size = Math.sqrt(dilation) * markerSize;
        mutableNode.restingSize = Math.sqrt(dilation) * restingMarkerSize;

        const mutableMidPoint = mutableNode.midPoint as Mutable<Point>;
        mutableMidPoint.x = x;
        mutableMidPoint.y = y;
    }

    protected override isPathOrSelectionDirty(): boolean {
        return this.markerDirty;
    }

    override getLabelData() {
        if (!this.isLabelEnabled()) return [];
        return this.contextNodeData?.labelData ?? [];
    }

    protected override hasLabelMarkers(): boolean {
        return true;
    }

    getLabelMarkers(): LabelMarkers<BubbleScatterNodeDatum> | undefined {
        const datums = this.contextNodeData?.nodeData;
        if (this.isLabelEnabled() || datums == null) return;
        const { shape, stroke, strokeWidth, itemStyler } = this.marker;
        const style = { shape, strokeWidth: drawnStrokeWidth(stroke, strokeWidth) };
        const { restingStyles } = this;
        return labelMarkers(
            datums,
            () => style,
            restingStyles.enabled ? (datum) => restingStyles.of(datum) : undefined,
            itemStyler != null
        );
    }

    protected override stampLabelMarkers(): void {
        const { restingStyles } = this;
        if (!restingStyles.enabled) return;
        const { itemStyler, shape } = this.marker;
        const itemStyled = itemStyler != null;
        for (const datum of this.contextNodeData?.labelData ?? []) {
            stampRestingMarker(datum, restingStyles.of(datum), shape, itemStyled);
        }
    }

    override getLabelDefaults() {
        const { label } = this.options;
        const defaults = resolveSeriesLabelDefaults(label.collision, toArray(label.placement), label.spacing);
        // A styler resolves the box per candidate, so it may draw unboxed lines the engine needs a layout for.
        if (label.itemStyler == null && placementLabelHasBox(label)) return defaults;
        return { ...defaults, lineLayout: { font: label, align: labelLineAlign('start', this.ctx.scene.isRtl) } };
    }

    override getLabelCandidateStyler(): CandidateStyleResolver | undefined {
        return createCandidateStyleResolver(
            this,
            this.options.label,
            this.makeLabelFormatterParams(),
            compassCandidatePlacement
        );
    }

    protected override updateDatumSelection(opts: {
        nodeData: BubbleScatterNodeDatum[];
        datumSelection: Selection<BubbleScatterNodeDatum, Marker<BubbleScatterNodeDatum>>;
    }) {
        const { nodeData, datumSelection } = opts;

        if (this.markerDirty) {
            datumSelection.clear();
            datumSelection.cleanup();
        }

        // Skip datum ID computation when animation is not supported (large datasets)
        if (!processedDataIsAnimatable(this.processedData!)) {
            // Optimised update path, no need to match nodes by id.
            return datumSelection.update(nodeData);
        }

        const { sizeKey } = this.options;
        let getId: ((datum: BubbleScatterNodeDatum) => string) | undefined;
        if (sizeKey != null) {
            getId = (datum) =>
                createDatumId(datum.xValue, datum.yValue, datum.sizeValue, toPlainText(datum.label.text));
        }
        return datumSelection.update(nodeData, undefined, getId);
    }

    private static readonly computeNoStylerMarkerTemplate: BubbleNoStylerCompute = (
        series,
        ctx,
        highlightState,
        selectionState,
        datum
    ) => {
        const candidateState = series.getDataCandidacyState(datum.datumIndex);
        const style = series.markerView.layered(highlightState, selectionState, candidateState);
        const selectionStyle: NormalisedSeriesMarkerStyle | undefined = series.isSelectionEnabled()
            ? series.getSelectionStyle(datum.datumIndex, selectionState)
            : undefined;
        const highlightStyle: NormalisedSeriesMarkerStyle = series.getHighlightStyle(
            ctx.isHighlight,
            datum.datumIndex,
            highlightState
        );
        return {
            style,
            stateSized: (selectionStyle?.size ?? highlightStyle.size) != null,
            stateFilled: (selectionStyle?.fill ?? highlightStyle.fill) != null,
        };
    };

    private static readonly applyNoStylerTemplate: BubbleNoStylerApply = (series, _ctx, datum, _h, _s, template) => {
        return series.datumStyle(template.style, template, datum, undefined);
    };

    private static readonly applyPerDatumStyle: BubbleStylerApply = (
        series,
        ctx,
        datum,
        highlightState,
        selectionState,
        template
    ) => {
        const { markerView } = series;
        const candidateState = series.getDataCandidacyState(datum.datumIndex);
        const fill = template.stateFilled ? undefined : series.datumFill(datum, ctx.colorScaleValid);
        const layered = series.datumStyle(template.style, template, datum, fill);
        const { itemStyler } = ctx.marker;
        if (itemStyler == null) return layered;
        const result = series.cachedCallWithContext(itemStyler, {
            seriesId: series.id,
            ...layered,
            fill: series.filterItemStylerFillParams(layered.fill),
            ...ctx.params,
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
                : series.datumStyle(
                      markerView.layer(highlightState, selectionState, candidateState, item.dependents),
                      template,
                      datum,
                      fill
                  );
        return markerView.withItem(item, style);
    };

    /** `style` at the data-driven size of `datum` and with `fill`, each unless its state sets it. */
    private datumStyle(
        style: MarkerLayerStyle,
        template: BubbleNoStylerTemplate,
        datum: BubbleScatterNodeDatum,
        fill: string | undefined
    ): MarkerLayerStyle {
        const size = this.markerSizeOf(datum);
        const resize = !template.stateSized && style.size !== size;
        // Reuse the style directly when neither changes it, e.g. ScatterSeries with a fixed size.
        if (!resize && fill == null) return style;
        const styled = { ...style };
        if (resize) styled.size = size;
        if (fill != null) styled.fill = fill;
        return styled;
    }

    /** Whether markers are styled per datum, under an itemStyler or colour scale, not from a per-state template. */
    private stylesMarkersPerDatum() {
        return this.marker.itemStyler != null || this.isColorScaleValid();
    }

    private markerPassParams() {
        const { xKey, yKey, sizeKey, labelKey, colorKey } = this.options;
        return { xKey, yKey, sizeKey, labelKey, colorKey };
    }

    /** Only datum.point.size varies per datum, so a per-state template is cached and the size spliced in at apply. */
    private noStylerMarkerPass(isHighlight: boolean): { ctx: BubbleNoStylerPassCtx; opts: BubbleNoStylerPass } {
        return {
            ctx: { marker: this.marker, params: this.markerPassParams(), isHighlight },
            opts: BubbleSeries.noStylerPass,
        };
    }

    private stylerMarkerPass(isHighlight: boolean): { ctx: BubbleStylerPassCtx; opts: BubbleStylerPass } {
        const { marker } = this;
        const params = this.markerPassParams();
        return {
            ctx: { marker, params, isHighlight, colorScaleValid: this.isColorScaleValid() },
            opts: {
                hoveredItemShadow: marker.itemStyler != null,
                compute: BubbleScatterSeries.computeNoStylerMarkerTemplate,
                apply: BubbleSeries.applyPerDatumStyle,
            },
        };
    }

    private static readonly noStylerPass: BubbleNoStylerPass = {
        compute: BubbleScatterSeries.computeNoStylerMarkerTemplate,
        apply: BubbleScatterSeries.applyNoStylerTemplate,
    };

    declare protected readonly restingStyles: RestingItemStyles<BubbleScatterNodeDatum, NormalisedSeriesMarkerStyle>;

    override updateDatumStyles(opts: {
        datumSelection: Selection<BubbleScatterNodeDatum, Marker<BubbleScatterNodeDatum>>;
        isHighlight: boolean;
    }) {
        const { datumSelection, isHighlight } = opts;
        const atRest = this.drawsAtRest(isHighlight) ? this.restingStyles : undefined;
        if (this.stylesMarkersPerDatum()) {
            const { ctx, opts: passOpts } = this.stylerMarkerPass(isHighlight);
            this.runMarkerStylePass(datumSelection, isHighlight, ctx, passOpts, atRest);
        } else {
            const { ctx, opts: passOpts } = this.noStylerMarkerPass(isHighlight);
            this.runMarkerStylePass(datumSelection, isHighlight, ctx, passOpts, atRest);
        }
    }

    protected override itemStyleResolver() {
        if (this.stylesMarkersPerDatum()) {
            const { ctx, opts } = this.stylerMarkerPass(false);
            return this.markerPassResolver(ctx, opts);
        }
        const { ctx, opts } = this.noStylerMarkerPass(false);
        return this.markerPassResolver(ctx, opts);
    }

    protected override getSeriesGlows() {
        return [this.marker.glow];
    }

    protected override updateDatumNodes(opts: {
        datumSelection: Selection<BubbleScatterNodeDatum, Marker<BubbleScatterNodeDatum>>;
        isHighlight: boolean;
        drawingMode: AgDrawingMode;
    }) {
        const { contextNodeData } = this;
        if (!contextNodeData) return;
        const { datumSelection, isHighlight, drawingMode } = opts;

        this.sizeScale.range = this.getSizeRange();
        const fillBBox = this.getShapeFillBBox();

        const aggregated = this.dataAggregation != null;

        const highlightedDatum = this.ctx.highlightManager.getActiveHighlight();
        // resolveMarkerDrawingMode only inspects `style` when the base mode is 'cutout'; for every
        // other mode it returns the input unchanged. Hoist that constant out of the per-marker loop.
        const constantDrawingMode = drawingMode === 'cutout' ? undefined : drawingMode;

        // AG-8173 — hoisted out of the per-datum loop; see `maxMarkerStrokePickInflation`.
        const pickInflation = maxMarkerStrokePickInflation(contextNodeData.styles);
        const highlightSizes: Array<number | undefined> = [];
        for (let state = HighlightState.None; state <= HighlightState.OtherItem; state++) {
            const highlightStyle: NormalisedSeriesMarkerStyle = this.getHighlightStyle(isHighlight, undefined, state);
            highlightSizes[state] = highlightStyle.size;
        }
        const { shadow, glow } = this.marker;
        const inPlaceHide = this.getInPlaceHide(isHighlight);

        datumSelection.each((node, datum, index) => {
            const {
                point: { size },
                count,
                area,
                dilation,
            } = datum;
            const state = this.getHighlightState(highlightedDatum, isHighlight, datum.datumIndex);
            const style =
                datum.style == null
                    ? {
                          ...contextNodeData.styles[state],
                          size: highlightSizes[state] ?? size,
                      }
                    : { ...datum.style };

            if (dilation > 1) {
                const fillOpacity = style.fillOpacity ?? 0;
                // See /tools/bubble-aggregation
                const opacityScale =
                    0.269669 +
                    0.000683 * count +
                    -37.534348 * area +
                    0.004449 * count * area +
                    -0 * count ** 2 +
                    44.428603 * area ** 2;
                style.fillOpacity = clamp(fillOpacity / dilation, (fillOpacity / 0.1) * opacityScale, 1);
            }

            const hidden = this.applyMarkerStyle(style, node, datum.point, fillBBox, {
                crossFilterSelected: datum.crossFilterSelected,
                hideWithSize0: false,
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
            setAggregatedZIndex(node, aggregated, count, index);
        });

        if (!isHighlight) {
            this.markerDirty = false;
        }
    }

    // Maps a placed label inline rather than through `getHighlightLabelData`, since a bubble's label
    // anchor is its `point` (carrying the marker size) rather than a plain `(x, y)`.
    private placedLabelDatum(placed: PlacedLabel<BubbleScatterNodeDatum>): BubbleScatterNodeDatum {
        return {
            ...placed.datum,
            placement: placed.placement ?? placed.datum.placement,
            // A re-fitted label is fitted to the candidate the engine chose, so the node renders that
            // text at that size rather than the up-front measurement the cascade started from.
            label:
                placed.datum.fit == null
                    ? placed.datum.label
                    : { text: placed.text, width: placed.width, height: placed.height, fontSize: placed.fontSize },
            point: {
                x: placed.x,
                y: placed.y,
                size: placed.datum.point.size,
            },
        };
    }

    public override updatePlacedLabelData(labelData: PlacedLabel<BubbleScatterNodeDatum>[]) {
        this.placedLabelData = labelData;
        this.labelSelection.update(
            labelData.map((v) => this.placedLabelDatum(v)),
            (text) => {
                text.pointerEvents = PointerEvents.None;
            }
        );
        this.updateLabelNodes({ labelSelection: this.labelSelection });
        this.updateHighlightLabelSelection();
    }

    protected override updateHighlightLabelSelection() {
        const highlightedDatum = this.ctx.highlightManager?.getActiveHighlight();
        const highlightItem =
            this.isSeriesHighlighted(highlightedDatum) && highlightedDatum?.datum ? highlightedDatum : undefined;

        const highlightLabelData =
            highlightItem == null
                ? []
                : this.placedLabelData
                      .filter((label) => label.datum.datumIndex === highlightItem.datumIndex)
                      .map((label) => this.placedLabelDatum(label));

        this.highlightLabelSelection =
            this.updateLabelSelection({
                labelData: highlightLabelData,
                labelSelection: this.highlightLabelSelection,
            }) ?? this.highlightLabelSelection;

        this.highlightLabelGroup.visible = highlightLabelData.length > 0;
        this.highlightLabelGroup.batchedUpdate(() => {
            this.updateLabelNodes({ labelSelection: this.highlightLabelSelection, isHighlight: true });
        });
    }

    protected updateLabelNodes(opts: {
        labelSelection: Selection<BubbleScatterNodeDatum, Text<BubbleScatterNodeDatum>>;
        isHighlight?: boolean;
    }) {
        const { isHighlight = false } = opts;
        const activeHighlight = this.ctx.highlightManager?.getActiveHighlight();
        const params: AgBubbleSeriesLabelFormatterParams = this.makeLabelFormatterParams();
        const { label } = this.options;
        const insideStyle = pickPlacementStyle(label, 'inside');
        const outsideStyle = pickPlacementStyle(label, 'outside');
        const insideOffset = placedLabelTextOffset(label, insideStyle);
        const outsideOffset = placedLabelTextOffset(label, outsideStyle);
        // A styled label's reservation was sized from the style resolved at its winning placement, so its
        // offset comes from that same style rather than the two placements' shared reservation.
        const styled = label.itemStyler != null;
        // OPTIMIZATION: without a styler the resolved style is datum-independent, so the placement merge
        // is done once per placement here rather than once per label inside `getLabelStyles`.
        const insideLabel = styled ? label : resolvePlacementLabelStyle(label, insideStyle);
        const outsideLabel = styled ? label : resolvePlacementLabelStyle(label, outsideStyle);

        opts.labelSelection.each((text, datum) => {
            const isInside = datum.placement === 'inside';
            const placementStyle = isInside ? insideStyle : outsideStyle;
            const placementOffset = isInside ? insideOffset : outsideOffset;
            const style = getLabelStyles(
                this,
                datum,
                params,
                isInside ? insideLabel : outsideLabel,
                isHighlight,
                activeHighlight,
                undefined,
                styled ? placementStyle : undefined,
                { placement: datum.placement }
            );
            if (!style.enabled) {
                text.visible = false;
                return;
            }
            const offset = styled ? styledLabelTextOffset(style) : placementOffset;
            text.visible = true;
            text.text = datum.label.text;
            text.fill = style.color;
            text.x = (datum.point?.x ?? 0) + offset.x;
            text.y = (datum.point?.y ?? 0) + offset.y;
            text.fontStyle = style.fontStyle;
            text.fontWeight = style.fontWeight;
            text.fontSize = datum.label.fontSize ?? style.fontSize;
            text.fontFamily = style.fontFamily;
            text.lineHeight = lineHeightAtSize(style, datum.label.fontSize);
            text.textBaseline = 'top';
            text.fillOpacity = this.getHighlightStyle(isHighlight, datum.datumIndex).opacity ?? 1;
            text.setBoxing(style);
        });
    }

    protected override updateLabelSelection(opts: {
        labelData: BubbleScatterNodeDatum[];
        labelSelection: Selection<BubbleScatterNodeDatum, Text<BubbleScatterNodeDatum>>;
    }): Selection<BubbleScatterNodeDatum, Text<BubbleScatterNodeDatum>> {
        const { labelData, labelSelection } = opts;
        return labelSelection.update(labelData, (text) => {
            text.pointerEvents = PointerEvents.None;
        });
    }

    makeStylerParams(
        highlightStateEnum: HighlightState | undefined,
        selectionStateEnum: SelectionState | undefined,
        candidateStateEnum: SelectionState | undefined
    ): AgBubbleSeriesStylerParams<unknown, unknown> | AgScatterSeriesStylerParams<unknown, unknown> {
        const {
            id: seriesId,
            marker,
            options: {
                shape,
                fill,
                fillOpacity,
                lineDash,
                lineDashOffset,
                stroke,
                strokeOpacity,
                strokeWidth,
                xKey,
                yKey,
                sizeKey,
                labelKey,
                colorKey,
            },
        } = this;
        const { size: minSize, maxSize } = marker;
        const highlightState = toHighlightString(highlightStateEnum ?? HighlightState.None);
        const selectionState = toSelectionString(selectionStateEnum);
        const candidateState = toSelectionString(candidateStateEnum);

        if (this.type === 'bubble') {
            type ResultRules = CallbackParamRules<AgBubbleSeriesStylerParams<unknown, unknown>>;
            return {
                highlightState,
                selectionState,
                candidateState,
                minSize,
                maxSize,
                shape,
                fill,
                fillOpacity,
                lineDash,
                lineDashOffset,
                seriesId,
                sizeKey: sizeKey!,
                stroke,
                strokeOpacity,
                strokeWidth,
                xKey,
                yKey,
                labelKey,
                colorKey,
            } satisfies ResultRules;
        } else if (this.type === 'scatter') {
            type ResultRules = CallbackParamRules<AgScatterSeriesStylerParams<unknown, unknown>>;
            return {
                highlightState,
                selectionState,
                candidateState,
                size: minSize,
                shape,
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
                labelKey,
                colorKey,
            } satisfies ResultRules;
        } else {
            // verify that the else branch is unreachable.
            return this.type satisfies never;
        }
    }

    private makeLabelFormatterParams(): AgBubbleSeriesLabelFormatterParams {
        const {
            xKey,
            xName,
            yKey,
            yName,
            sizeKey,
            sizeName,
            labelKey,
            labelName,
            colorKey,
            colorName,
            legendItemName,
        } = this.options;
        return {
            xKey,
            xName,
            yKey,
            yName,
            // sizeKey is absent on ScatterSeries, which shares these bubble-typed params.
            sizeKey: sizeKey!,
            sizeName,
            labelKey,
            labelName,
            colorKey,
            colorName,
            legendItemName,
        } satisfies RequireOptional<AgBubbleSeriesLabelFormatterParams>;
    }

    override getTooltipContent(datumIndex: number): TooltipContent | undefined {
        const { id: seriesId, dataModel, processedData, axes, options, marker, ctx, colorScale } = this;
        const { formatManager } = ctx;
        const {
            xKey,
            xName,
            yKey,
            yName,
            sizeKey,
            sizeName,
            labelKey,
            labelName,
            colorKey,
            colorName,
            title,
            tooltip,
            legendItemName,
            colorScale: colorScaleOptions,
        } = options;
        const xAxis = axes[ChartAxisDirection.X];
        const yAxis = axes[ChartAxisDirection.Y];

        if (!dataModel || !processedData || !xAxis || !yAxis) return;

        const datum = processedData.dataSources.get(this.id)?.data?.[datumIndex];
        const xValue = dataModel.resolveColumnById(this, `xValue`, processedData, 'object')[datumIndex];
        const yValue = dataModel.resolveColumnById(this, `yValue`, processedData, 'object')[datumIndex];

        const allowNullKeys = options.allowNullKeys ?? false;
        if (xValue === undefined && !allowNullKeys) return;

        const data: TooltipContentDataRow[] = [];

        const labelRow = this.getTooltipLabelRow(dataModel, processedData, datumIndex, datum);
        if (labelRow != null) {
            data.push(labelRow);
        }

        data.push(
            {
                label: xName,
                fallbackLabel: this.keyName(xKey),
                value: this.getAxisValueText(xAxis, 'tooltip', xValue, datum, xKey, legendItemName, allowNullKeys),
                missing: isTooltipValueMissing(xValue, allowNullKeys),
            },
            {
                label: yName,
                fallbackLabel: this.keyName(yKey),
                value: this.getAxisValueText(yAxis, 'tooltip', yValue, datum, yKey, legendItemName, allowNullKeys),
                missing: isTooltipValueMissing(yValue, allowNullKeys),
            }
        );

        const addValueRow = (
            columnId: string,
            key: string,
            name: string | undefined,
            property: FormatterPropertyType
        ): number | undefined => {
            const value = dataModel.resolveColumnById(this, columnId, processedData, 'number')[datumIndex];
            if (value == null) return undefined;
            const domain = dataModel.getDomain(this, columnId, 'value', processedData).domain;
            const content = formatManager.format(this.callWithContext.bind(this), {
                type: 'number',
                value,
                datum,
                seriesId,
                legendItemName,
                key,
                source: 'tooltip',
                property,
                boundSeries: this.getFormatterContext(property),
                domain,
                fractionDigits: undefined,
                visibleDomain: undefined,
            });
            data.push({ label: name, fallbackLabel: this.keyName(key), value: content ?? formatValue(value) });
            return value;
        };

        if (sizeKey != null) {
            addValueRow('sizeValue', sizeKey, sizeName, 'size');
        }

        let resolvedColorFill: string | undefined;
        if (colorKey != null && colorScaleOptions != null && this.isColorScaleValid()) {
            const colorValue = addValueRow('colorValue', colorKey, colorName, 'color');
            if (colorValue != null) {
                resolvedColorFill = colorScale.convert(colorValue);
                const binLabel = findDiscreteColorBinLabel(
                    colorScale,
                    colorScaleOptions.fills,
                    colorValue,
                    formatValue
                );
                if (binLabel != null) {
                    data.at(-1)!.value = binLabel;
                }
            } else if (colorScaleOptions.missingDataFill != null) {
                resolvedColorFill = colorScaleOptions.missingDataFill;
            }
        }

        const activeStyle = this.markerItemStyle(
            this.markerView,
            marker,
            datumIndex,
            datum,
            false,
            this.markerPassParams(),
            resolvedColorFill == null ? undefined : { fill: resolvedColorFill }
        );

        return this.formatTooltipWithContext(
            tooltip,
            {
                title,
                symbol: this.legendItemSymbol(activeStyle),
                data,
            },
            {
                seriesId,
                datum,
                title: yKey,
                xKey,
                xName,
                yKey,
                yName,
                sizeKey: sizeKey!,
                sizeName,
                labelKey,
                labelName,
                colorKey,
                colorName,
                legendItemName,
                ...withoutCasts(activeStyle as RequireOptional<FillOptions & StrokeOptions & LineDashOptions>),
                ...(this.getModuleTooltipParams() as RequireOptional<AgErrorBoundSeriesTooltipRendererParams>),
            }
        );
    }

    private getTooltipLabelRow(
        dataModel: DataModel<any, any, true>,
        processedData: ProcessedData<any>,
        datumIndex: number,
        datum: unknown
    ): TooltipContentDataRow | undefined {
        const { labelKey, labelName, legendItemName } = this.options;
        if (!this.isLabelEnabled() || labelKey == null) return undefined;

        const value = dataModel.resolveColumnById<string | number | Date>(this, `labelValue`, processedData, 'object')[
            datumIndex
        ];
        if (value == null) return undefined;

        const content = this.ctx.formatManager.format(this.callWithContext.bind(this), {
            type: 'category',
            value,
            datum,
            seriesId: this.id,
            legendItemName,
            key: labelKey,
            source: 'tooltip',
            property: 'label',
            domain: [],
            boundSeries: this.getFormatterContext('label'),
        });
        return { label: labelName, fallbackLabel: this.keyName(labelKey), value: content ?? formatValue(value) };
    }

    private legendItemSymbol(styleOverride?: Partial<NormalisedSeriesMarkerStyle>): LegendSymbolOptions {
        const style = this.getStyle(undefined);
        const marker = this.getMarkerStyle<AgBubbleSeriesOptionsKeys>(
            this.marker,
            {},
            undefined,
            {
                isHighlight: false,
                checkForHighlight: false,
                resolveMarkerSubPath: [],
            },
            style satisfies RequireOptional<NormalisedSeriesMarkerStyle>
        );
        return {
            marker: styleOverride ? { ...marker, ...styleOverride } : marker,
        };
    }

    getLegendData(legendType: ChartLegendType): CategoryLegendDatum[] | GradientLegendDatum[] {
        const { colorScale: colorScaleProps } = this.options;
        if (this.isColorScaleValid() && this.dataModel && colorScaleProps != null) {
            if (legendType === 'category' && colorScaleProps.mode === 'discrete' && colorScaleProps.fills.length > 0) {
                return buildColorCategoryLegendData(
                    this.colorScale,
                    colorScaleProps.fills,
                    this.id,
                    this.visible,
                    colorScaleLegendFormatterContext(this),
                    this.options.shape
                );
            }

            if (legendType === 'gradient' && colorScaleProps.mode !== 'discrete') {
                return [
                    {
                        ...buildGradientLegendDatum(
                            this.colorScale,
                            colorScaleProps.fills,
                            this.id,
                            this.visible,
                            this.getFormatterContext('color')
                        ),
                        showSeparately: true,
                    },
                ];
            }

            return [];
        }

        if (legendType !== 'category') return [];

        const {
            id: seriesId,
            ctx: { legendManager },
            visible,
        } = this;

        const { yKey: itemId, yName, legendItemName, title, showInLegend } = this.options;

        return [
            {
                legendType: 'category',
                id: seriesId,
                itemId,
                seriesId,
                enabled: visible && (legendManager?.getItemEnabled({ seriesId, itemId }) ?? true),
                label: {
                    text: legendItemName ?? title ?? yName ?? this.keyName(itemId),
                },
                symbol: this.legendItemSymbol(),
                legendItemName,
                hideInLegend: showInLegend === false,
            },
        ];
    }

    override animateEmptyUpdateReady({ datumSelection, labelSelection }: BubbleScatterAnimationData) {
        markerScaleInAnimation(this, this.ctx.animationManager, datumSelection);
        seriesLabelFadeInAnimation(this, 'labels', this.ctx.animationManager, labelSelection);
    }

    protected override resetDatumAnimation(data: BubbleScatterAnimationData): void {
        // Use direct reset to bypass resetMotion callback overhead
        resetMarkerSelectionsDirect([data.datumSelection]);
    }

    protected isLabelEnabled() {
        return this.options.label.enabled && this.options.labelKey != null;
    }

    protected nodeFactory() {
        return new Marker<BubbleScatterNodeDatum>();
    }

    public getStyle(
        highlightState: HighlightState | undefined,
        dependents?: PlainObject
    ): Required<NormalisedSeriesMarkerStyle> & { maxSize: number } {
        const { options, marker } = this;
        const sources = this.markerView.styler(
            highlightState ?? HighlightState.None,
            this.getDataSelectionState(undefined),
            this.getDataCandidacyState(undefined)
        );
        // The keys the series styler returned rank above those an item derives, and those it derived below.
        const styled: AgBubbleSeriesStylerResult & AgScatterSeriesStylerResult = sources?.overrides ?? {};
        const derived: PlainObject | undefined = sources?.dependents;
        const style = (key: keyof NormalisedSeriesMarkerStyle) =>
            styled[key as keyof typeof styled] ??
            dependents?.[key] ??
            derived?.[key] ??
            options[key as keyof typeof options];

        // resolvePartial has already resolved any colour refs in the styler result, and the options
        // hold resolved colours, so the merged style is a NormalisedSeriesMarkerStyle.
        return {
            fill: style('fill'),
            fillOpacity: style('fillOpacity'),
            lineDash: style('lineDash'),
            lineDashOffset: style('lineDashOffset'),
            shape: style('shape'),
            size: this.getSizeFloorOverride(styled) ?? marker.size,
            maxSize: styled.maxSize ?? marker.maxSize,
            stroke: style('stroke'),
            strokeOpacity: style('strokeOpacity'),
            strokeWidth: style('strokeWidth'),
        };
    }

    private readonly markerView = this.createMarkerView();

    private createMarkerView() {
        const series = this;
        return this.ctx.optionsGraphService.markerStyleView({
            get options() {
                return series.options;
            },
            get optionsPath() {
                return ['series', `${series.declarationOrder}`];
            },
            baseStyle: (highlightState, _selectionState, _candidateState, _applyStyler, dependents) =>
                series.getStyle(highlightState, dependents),
            stylerParams: (highlightState, selectionState, candidateState) =>
                series.makeStylerParams(highlightState, selectionState, candidateState),
            series,
        });
    }

    // Bubble and scatter share the `marker.size` backing field but expose it under different styler keys:
    // bubble as the scale floor `minSize`, scatter as the fixed `size`. Subclasses override to pick their key.
    /** The styler's own size floor, which the merged marker style cannot fall below. */
    protected abstract getSizeFloorOverride(
        stylerResult: AgBubbleSeriesStylerResult | AgScatterSeriesStylerResult
    ): number | undefined;

    public getSizeRange(): [number, number] {
        return sizeRangeOf(this.getStyle(undefined));
    }

    /** The range data-driven sizes span at rest, which places labels while a state's series styler resizes markers. */
    private restingSizeRange(): [number, number] {
        return sizeRangeOf(this.resolvedAtRest((state) => this.getStyle(state), undefined));
    }

    /** The marker diameter `datum` is styled at: as at rest while its resting style resolves. */
    protected markerSizeOf(datum: BubbleScatterNodeDatum): number {
        return this.isResolvingAtRest() ? datum.restingSize : datum.point.size;
    }

    public getFormattedMarkerStyle(datum: BubbleScatterNodeDatum) {
        return this.markerItemStyle(
            this.markerView,
            this.marker,
            datum.datumIndex,
            datum.datum,
            true,
            this.markerPassParams(),
            { size: datum.point.size, fill: this.datumFill(datum, this.isColorScaleValid()) }
        );
    }

    protected computeFocusBounds({ datumIndex }: PickFocusInputs): BBox | undefined {
        const ctx = this.nodeDatumContext;
        if (!ctx) return;

        const scratch: PreparedBubbleNodeDatumState = this.createScratchNodeDatum();
        if (!this.prepareNodeDatumState(ctx, scratch, datumIndex)) return;

        const nodeDatum = this.createSkeletonNodeDatum(ctx, scratch, datumIndex);
        this.updateNodeDatum(ctx, nodeDatum, scratch, datumIndex);

        return computeMarkerFocusBoundsOfNodeDatum(this, nodeDatum);
    }

    protected override hasItemStylers(): boolean {
        const { styler, itemStyler, label } = this.options;
        return this.isSelectionEnabled() || !!(styler ?? itemStyler ?? label.itemStyler) || this.isColorScaleValid();
    }

    protected override initQuadTree(quadtree: QuadtreeNearest<BubbleScatterNodeDatum>) {
        addHitTestersToQuadtree(quadtree, this.datumNodesIter(), this.ctx.logger);
    }

    protected override pickNodeDataClosestDatum(point: Point): SeriesNodePickMatch | undefined {
        return findQuadtreeMatch(this, point);
    }
}

export class BubbleSeries extends BubbleScatterSeries<NormalisedBubbleSeriesOwnOptions> {
    static override readonly className = 'BubbleSeries';
    static readonly type = 'bubble';

    protected markerSizeRange() {
        const { minSize, maxSize } = this.options;
        return { size: minSize, maxSize };
    }

    protected getSizeFloorOverride(
        stylerResult: AgBubbleSeriesStylerResult | AgScatterSeriesStylerResult
    ): number | undefined {
        return (stylerResult as AgBubbleSeriesStylerResult).minSize;
    }
}
