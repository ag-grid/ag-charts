import type {
    AgHeatmapSeriesItemStylerParams,
    AgHeatmapSeriesLabelFormatterParams,
    AgItemShadowStyle,
    FontStyle,
    FontWeight,
    TextAlign,
    VerticalAlign,
} from 'ag-charts-community';
import { _ModuleSupport } from 'ag-charts-community';
import {
    BBox,
    type BoxBounds,
    CANDIDATE_LINE_LAYOUT,
    type CallbackParamRules,
    ChartAxisDirection,
    ColorScale,
    type DomainWithMetadata,
    type DynamicContext,
    type FontOptions,
    type InternalAgColorType,
    type LabelObstacle,
    type Mutable,
    type NormalisedHeatmapSeriesOwnOptions,
    type NormalisedHeatmapSeriesStyle,
    type NormalisedTextOrSegments,
    type OrientationAnchor,
    type PlacedLabel,
    type Point,
    type PointLabelDatum,
    PointerEvents,
    type PositionedCandidateResolver,
    type PositionedLabelCandidate,
    Rect,
    type ResolvedTextAlign,
    SOLID_STROKE_STYLE,
    type SizedPoint,
    arraysEqual,
    configureColorScale,
    extent,
    findDiscreteColorBinLabel,
    formatValue,
    insetItemSpan,
    isPlainObject,
    isPlainResult,
    itemContentInset,
    itemStrokeDepth,
    joinFormatted,
    measureLabelText,
    mergeDefaults,
    resetRememberedResults,
    resolveLabelAvoidance,
    resolveTextAlign,
    upsertNodeDatum,
    withoutCasts,
    writeLabelBoxCentre,
} from 'ag-charts-core';
import type { PlainObject, QuadtreeNearest, RestingItemStyles, Selection, Text } from 'ag-charts-core';
import type { PaddingOptions } from 'ag-charts-types';

import { autoSizedLabelFit } from '../util/autoSizedLabelFit';
import { HeatmapCellBatch } from './heatmapCellBatch';

const {
    HighlightState,
    SeriesNodePickMode,
    hasStateStyle,
    computeBarFocusBounds,
    buildColorCategoryLegendData,
    buildGradientLegendDatum,
    colorScaleLegendFormatterContext,
    getMissCount,
    valueProperty,
    DEFAULT_CARTESIAN_DIRECTION_KEYS,
    DEFAULT_CARTESIAN_DIRECTION_NAMES,
    addHitTestersToQuadtree,
    findQuadtreeMatch,
    expandLabelBoxExtent,
    getLabelStyles,
    labelHasBox,
    updateLabelNode,
} = _ModuleSupport;

type HeatmapCellStyle = NormalisedHeatmapSeriesStyle & AgItemShadowStyle & { opacity?: number };

interface HeatmapNodeDatum extends _ModuleSupport.CartesianSeriesNodeDatum {
    readonly point: Readonly<SizedPoint>;
    midPoint: Readonly<Point>;
    readonly width: number;
    readonly height: number;
    readonly colorValue: any;
    style: HeatmapCellStyle;
}

interface HeatmapLabelDatum extends Point {
    datumIndex: number;
    series: _ModuleSupport.CartesianSeriesNodeDatum['series'];
    datum: any;
    itemId?: never;
    text: NormalisedTextOrSegments;
    fittedText?: NormalisedTextOrSegments;
    fittedFontSize?: number;
    offsetX?: number;
    offsetY?: number;
    hidden?: boolean;
    fontStyle: FontStyle | undefined;
    fontFamily: string;
    fontWeight: FontWeight | undefined;
    color: string | undefined;
    textAlign: TextAlign;
    textBaseline: VerticalAlign;
    /** Cell anchor the alignment factors are applied to, kept so a styler can re-anchor per cell. */
    anchorX: number;
    anchorY: number;
    xSpan: number;
    ySpan: number;
    style: NormalisedHeatmapSeriesStyle;
    /** The cell the label sits in, whose style each restyle replaces. */
    readonly cell: HeatmapNodeDatum;
}

interface HeatmapLabelCandidate extends PositionedLabelCandidate {
    readonly anchor: OrientationAnchor & { textAlign: ResolvedTextAlign; textBaseline: VerticalAlign };
}

interface HeatmapPlacedLabelDatum extends PointLabelDatum {
    readonly target: HeatmapLabelDatum;
}

type ItemStyle = Pick<NormalisedHeatmapSeriesStyle, 'fill'> &
    Required<Omit<NormalisedHeatmapSeriesStyle, 'fill'>> & { opacity: number };

interface HeatmapStylerCasts {
    readonly shadow: ReturnType<HeatmapSeries['getStylerShadow']>;
    readonly glow: ReturnType<HeatmapSeries['getStylerGlow']>;
}

/** OPTIMIZATION: per-pass styling state, hoisted out of the per-cell path to keep styling O(cells). */
interface HeatmapItemStyleContext {
    readonly colorScaleValid: boolean;
    readonly baseStyle: Omit<ItemStyle, 'fill'>;
    readonly selectionEnabled: boolean;
    readonly activeHighlight: _ModuleSupport.HighlightNodeDatum | undefined;
    /** Whether the active highlight is in a state other than none for this series. */
    readonly highlightActive: boolean;
    /** The styler `shadow` and `glow` params by highlight state, resolved once per pass rather than per cell. */
    readonly stylerCasts: Array<HeatmapStylerCasts | undefined>;
}

/** What the cell node data was built from, so a later transaction can tell whether only some cells changed. */
interface HeatmapBuildSignature {
    readonly nodes: HeatmapNodeDatum[];
    readonly processedData: object;
    readonly dataVersion: number;
    readonly nodeDataVersion: number;
    readonly colorScaleValid: boolean;
    readonly colorDomain: readonly unknown[];
    readonly layout: readonly unknown[];
}

/** Context object caching expensive lookups for createNodeData(). */
interface HeatmapSeriesNodeDatumContext extends _ModuleSupport.CartesianCreateNodeDataContext<HeatmapNodeDatum> {
    readonly yKey: string;

    readonly xOffset: number;
    readonly yOffset: number;
    readonly width: number;
    readonly height: number;
    readonly textAlignFactor: number;
    readonly verticalAlignFactor: number;

    readonly yValues: any[];
    readonly colorKey: string | undefined;
    readonly colorName: string | undefined;
    readonly colorValues: number[] | undefined;
    readonly colorDomain: number[];
    readonly itemPadding: number;

    readonly labels: HeatmapLabelDatum[];
    labelIndex: number;

    // Styling state shared across all cells in the pass
    readonly itemStyleContext: HeatmapItemStyleContext;
    readonly atRest: RestingItemStyles<HeatmapNodeDatum, HeatmapCellStyle> | undefined;
}

// Fractions of the padded cell span, relative to the cell centre.
const textAlignFactors: Record<ResolvedTextAlign, number> = {
    left: -0.5,
    center: 0,
    right: 0.5,
};

const verticalAlignFactors: Record<VerticalAlign, number> = {
    top: -0.5,
    middle: 0,
    bottom: 0.5,
};

const TEXT_ALIGNS: TextAlign[] = ['left', 'center', 'right', 'start', 'end'];
const VERTICAL_ALIGNS: VerticalAlign[] = ['top', 'middle', 'bottom'];

/** Appends everything about an axis that places a cell, so two layouts compare element by element. */
function pushScaleLayout(layout: unknown[], axis: _ModuleSupport.ChartAxis) {
    const { scale, visibleRange } = axis;
    // The scale may mutate its arrays in place, so a signature must hold copies.
    layout.push(
        scale.domain.slice(),
        scale.range.slice(),
        scale.bandwidth,
        scale.step,
        scale.inset,
        visibleRange[0],
        visibleRange[1]
    );
}

/**
 * Consolidated type interface for HeatmapSeries.
 * Defines all type parameters in one place for the series.
 */
interface HeatmapSeriesTypes extends _ModuleSupport.CartesianSeriesTypes {
    readonly node: Rect<HeatmapNodeDatum>;
    readonly options: NormalisedHeatmapSeriesOwnOptions;
    readonly datum: HeatmapNodeDatum;
    readonly label: HeatmapLabelDatum;
    readonly context: _ModuleSupport.CartesianSeriesNodeDataContext<HeatmapNodeDatum, HeatmapLabelDatum>;
    readonly stackContext: never;
    readonly createNodeDataContext: HeatmapSeriesNodeDatumContext;
}

const NO_OVERRIDES: PlainObject = Object.freeze({});

/** Whether `HeatmapCellBatch` paints a cell with this style as a plain `Rect` would: one string fill, no stroke and no cast. */
function isBatchableStyle({ fill, strokeWidth, shadow, glow }: HeatmapCellStyle) {
    // The batch casts neither of the slots a styler can set for a cell.
    return (
        typeof fill === 'string' &&
        ((strokeWidth ?? 0) <= 0 || Number.isNaN(strokeWidth)) &&
        shadow == null &&
        glow == null
    );
}

function itemStylerCacheKey(datumIndex: number, isHighlight: boolean) {
    return datumIndex * 2 + (isHighlight ? 1 : 0);
}

export class HeatmapSeries extends _ModuleSupport.CartesianSeries<HeatmapSeriesTypes> {
    static override readonly className = 'HeatmapSeries';
    static readonly type = 'heatmap' as const;

    override createNodeParams(datum: HeatmapNodeDatum) {
        return {
            ...super.createNodeParams(datum),
            xKey: this.options.xKey,
            yKey: this.options.yKey,
            colorKey: this.options.colorKey,
        };
    }

    readonly colorScale = new ColorScale();

    /** Whether the stored cell styles were resolved under an active highlight, so they need a restyle when it ends. */
    private cellsStyledByHighlight = false;

    private buildSignature: HeatmapBuildSignature | undefined;

    /** Data indices of the cells an in-place transaction updated; every other cell is already up to date. */
    private touchedDatumIndices: number[] | undefined;

    /** Whether the current pass restyled every cell, which makes the untouched cells' scene nodes stale too. */
    private restyledEveryCell = false;

    /** Whether `createNodeData` styled the cells this update, so a restyle would only repeat it. */
    private styledByNodeData = false;

    private readonly cellBatch = new HeatmapCellBatch();

    /** Whether the cells are painted by `cellBatch`, which leaves the datum selection empty. */
    private batched = false;

    /** How many cells hold a style `cellBatch` can't paint, kept by every pass that styles cells. */
    private unbatchableCells = 0;

    constructor(moduleCtx: DynamicContext<_ModuleSupport.ChartRegistry>) {
        super({
            moduleCtx,
            propertyKeys: {
                ...DEFAULT_CARTESIAN_DIRECTION_KEYS,
                color: ['colorKey'],
            },
            propertyNames: {
                ...DEFAULT_CARTESIAN_DIRECTION_NAMES,
                color: ['colorName'],
            },
            categoryKey: undefined,
            pickModes: [SeriesNodePickMode.NEAREST_NODE, SeriesNodePickMode.EXACT_SHAPE_MATCH],
            pathsPerSeries: [],
        });
        this.cellBatch.visible = false;
        this.dataNodeGroup.appendChild(this.cellBatch);
    }

    override async processData(dataController: _ModuleSupport.DataController) {
        const xAxis = this.axes[ChartAxisDirection.X];
        const yAxis = this.axes[ChartAxisDirection.Y];

        if (!xAxis || !yAxis) {
            return;
        }

        const { xKey, yKey, colorKey } = this.options;

        const xScale = this.axes[ChartAxisDirection.X]?.scale;
        const yScale = this.axes[ChartAxisDirection.Y]?.scale;
        const { xScaleType, yScaleType } = this.getScaleInformation({ xScale, yScale });
        const colorScaleType = this.colorScale.type;

        const allowNullKey = this.options.allowNullKeys ?? false;
        const { dataModel, processedData } = await this.requestDataModel<any>(dataController, this.data, {
            props: [
                valueProperty(xKey, xScaleType, { id: 'xValue', allowNullKey }),
                valueProperty(yKey, yScaleType, { id: 'yValue', allowNullKey }),
                ...(colorKey == null || colorKey === ''
                    ? []
                    : [valueProperty(colorKey, colorScaleType, { id: 'colorValue', invalidValue: undefined })]),
            ],
        });

        if (this.isColorScaleValid()) {
            const colorKeyIdx = dataModel.resolveProcessedDataIndexById(this, 'colorValue');
            const rawDomain = processedData.domain.values[colorKeyIdx].filter((v) => v != null);
            const domain = extent(rawDomain);

            if (domain != null) {
                const colorScaleProps = this.options.colorScale;
                // A degenerate single-value domain collapses to the midpoint colour, so a diverging
                // palette doesn't render with its endpoints.
                if (domain[0] === domain[1] && colorScaleProps.fills.length > 0) {
                    const midIndex = Math.floor(colorScaleProps.fills.length / 2);
                    const mid = colorScaleProps.fills[midIndex];
                    configureColorScale(
                        this.colorScale,
                        { fills: [mid, mid], domain: colorScaleProps.domain, mode: colorScaleProps.mode },
                        domain,
                        this.ctx.logger
                    );
                } else {
                    configureColorScale(this.colorScale, colorScaleProps, domain, this.ctx.logger);
                }
            }
        }
    }

    private isColorScaleValid() {
        const { colorKey } = this.options;
        if (colorKey == null || colorKey === '') {
            return false;
        }

        const { dataModel, processedData } = this;
        if (!dataModel || !processedData) {
            return false;
        }

        const colorDataIdx = dataModel.resolveProcessedDataIndexById(this, 'colorValue');
        const dataCount = processedData.input.count;
        const missCount = getMissCount(this, processedData.defs.values[colorDataIdx].missing);
        const colorKeyIdx = dataModel.resolveProcessedDataIndexById(this, 'colorValue');
        const actualCount = processedData.domain.values[colorKeyIdx].filter((v) => v != null).length;
        const colorDataMissing = dataCount === 0 || dataCount === missCount || actualCount === 0;
        return !colorDataMissing;
    }

    override xCoordinateRange(xValue: any, pixelSize: number): [number, number] {
        const xScale = this.axes[ChartAxisDirection.X]!.scale;
        const xOffset = (pixelSize * (xScale.bandwidth ?? 0)) / 2;
        const x = xScale.convert(xValue) + xOffset;
        const width = pixelSize * (xScale.bandwidth ?? 10);
        return [x, x + width];
    }

    override yCoordinateRange(yValues: any[], pixelSize: number): [number, number] {
        const yScale = this.axes[ChartAxisDirection.Y]!.scale;
        const yOffset = (pixelSize * (yScale.bandwidth ?? 0)) / 2;
        const y = yScale.convert(yValues[0]) + yOffset;
        const height = pixelSize * (yScale.bandwidth ?? 10);
        return [y, y + height];
    }

    override getSeriesDomain(direction: ChartAxisDirection): DomainWithMetadata<any> {
        const { dataModel, processedData } = this;

        if (!dataModel || !processedData) return { domain: [] };

        if (direction === ChartAxisDirection.X) {
            const domain = dataModel.getDomain(this, `xValue`, 'value', processedData).domain;
            return { domain };
        } else {
            const domain = dataModel.getDomain(this, `yValue`, 'value', processedData).domain;
            return { domain };
        }
    }

    override getSeriesRange(): [number, number] {
        return [Number.NaN, Number.NaN];
    }

    /**
     * Template method hook: Validates preconditions for createNodeData.
     * Overrides base to add heatmap-specific category axis validation.
     */
    protected override validateCreateNodeDataPreconditions():
        { xAxis: _ModuleSupport.ChartAxis; yAxis: _ModuleSupport.ChartAxis } | undefined {
        const result = super.validateCreateNodeDataPreconditions();
        if (!result) return undefined;

        const { xAxis, yAxis } = result;

        const supportedAxisTypes = ['category', 'grouped-category'];
        if (!supportedAxisTypes.includes(xAxis.type) || !supportedAxisTypes.includes(yAxis.type)) {
            this.ctx.logger.warnOnce(
                `Heatmap series expected axes to have ${joinFormatted(supportedAxisTypes, 'or', JSON.stringify)} type, but received "${xAxis.type}" and "${yAxis.type}" instead.`
            );
            return undefined;
        }

        return result;
    }

    /**
     * Template method hook: Iterates over data and creates/updates node datums.
     */
    protected override populateNodeData(ctx: HeatmapSeriesNodeDatumContext): void {
        this.restyledEveryCell = false;
        this.styledByNodeData = true;

        const previous = this.buildSignature;
        const signature = this.captureBuildSignature(ctx);
        const touched = this.findTouchedDatumIndices(ctx, signature);
        // An incremental pass leaves untouched cells styled as before, so `updateDatumStyles` decides whether they need a restyle.
        if (touched == null) this.cellsStyledByHighlight = ctx.itemStyleContext.highlightActive;
        this.touchedDatumIndices = touched;
        this.buildSignature = signature;
        if (touched == null) this.unbatchableCells = 0;

        this.resetStaleCallbackResults(previous, signature, touched);

        if (touched != null) {
            // OPTIMIZATION: a transaction that only updated cells rebuilds just those cells' datums.
            for (const datumIndex of touched) {
                this.updateNodeDatum(ctx, ctx.nodes[datumIndex], datumIndex, ctx.rawData[datumIndex]);
            }
            ctx.nodeIndex = ctx.nodes.length;
            return;
        }

        for (const [datumIndex, datum] of ctx.rawData.entries()) {
            const nodeDatum = upsertNodeDatum(
                ctx,
                { datumIndex, datum },
                (c, p) => this.createNodeDatum(c, p.datumIndex, p.datum),
                (c, n, p) => this.updateNodeDatum(c, n, p.datumIndex, p.datum)
            );

            if (nodeDatum) {
                const labelDatum = this.createLabelDatum(ctx, datumIndex, datum, nodeDatum);
                if (labelDatum) {
                    ctx.labels.push(labelDatum);
                }
            }
        }
    }

    /** The remembered styler results go with every full reset, so drifting results cannot fill the memo for good. */
    override resetDatumCallbackCache(id?: unknown) {
        super.resetDatumCallbackCache(id);
        if (id === undefined) resetRememberedResults(this.options?.itemStyler);
    }

    /**
     * A transaction leaves the datum callback cache alone, so touched datums are cleared one by one.
     * Clearing the value-keyed memo only bounds its size.
     */
    private resetStaleCallbackResults(
        previous: HeatmapBuildSignature | undefined,
        next: HeatmapBuildSignature,
        touched: number[] | undefined
    ) {
        if (touched != null) {
            if (this.options.itemStyler == null) return;
            resetRememberedResults(this.options.itemStyler);
            for (const datumIndex of touched) {
                this.resetDatumCallbackCache(itemStylerCacheKey(datumIndex, false));
                this.resetDatumCallbackCache(itemStylerCacheKey(datumIndex, true));
            }
        } else if (previous?.processedData === next.processedData && previous.dataVersion !== next.dataVersion) {
            this.resetDatumCallbackCache();
        }
    }

    private captureBuildSignature(ctx: HeatmapSeriesNodeDatumContext): HeatmapBuildSignature {
        const { processedData } = this;
        const layout: unknown[] = [];
        pushScaleLayout(layout, ctx.xAxis);
        pushScaleLayout(layout, ctx.yAxis);
        return {
            nodes: ctx.nodes,
            processedData: processedData!,
            dataVersion: processedData!.version,
            nodeDataVersion: this.nodeDataVersion,
            colorScaleValid: ctx.itemStyleContext.colorScaleValid,
            colorDomain: [...ctx.colorDomain],
            layout,
        };
    }

    /** The data indices a transaction updated in place, or `undefined` when anything else could change a cell. */
    private findTouchedDatumIndices(
        ctx: HeatmapSeriesNodeDatumContext,
        next: HeatmapBuildSignature
    ): number[] | undefined {
        const previous = this.buildSignature;
        const changes = this.processedData?.changeDescription;
        if (!ctx.canIncrementallyUpdate || previous == null || changes == null) return undefined;

        if (
            previous.processedData !== next.processedData ||
            previous.nodes !== next.nodes ||
            previous.dataVersion + 1 !== next.dataVersion ||
            previous.nodeDataVersion + 1 !== next.nodeDataVersion ||
            previous.colorScaleValid !== next.colorScaleValid ||
            !arraysEqual(previous.colorDomain, next.colorDomain) ||
            !arraysEqual(previous.layout, next.layout) ||
            this.isLabelEnabled()
        ) {
            return undefined;
        }

        const { indexMap } = changes;
        const { nodes, rawData } = ctx;
        const updateOnly =
            indexMap.removedIndices.size === 0 &&
            indexMap.totalPrependCount === 0 &&
            indexMap.totalAppendCount === 0 &&
            indexMap.originalLength === indexMap.finalLength &&
            nodes.length === rawData.length;
        if (!updateOnly) return undefined;

        const touched: number[] = [];
        for (const datumIndex of indexMap.updatedIndices) {
            if (nodes[datumIndex]?.datumIndex !== datumIndex) return undefined;
            touched.push(datumIndex);
        }
        return touched;
    }

    /**
     * Template method hook: Creates the result object shell.
     */
    protected override initializeResult(
        ctx: HeatmapSeriesNodeDatumContext
    ): _ModuleSupport.CartesianSeriesNodeDataContext<HeatmapNodeDatum, HeatmapLabelDatum> {
        return {
            itemId: this.options.yKey ?? this.id,
            nodeData: ctx.nodes,
            labelData: ctx.labels,
            scales: this.calculateScaling(),
            visible: this.visible,
        };
    }

    /**
     * Template method hook: Creates the shared context for datum creation.
     * Caches expensive lookups and computations that are constant across all datums.
     */
    protected override createNodeDatumContext(
        xAxis: _ModuleSupport.ChartAxis,
        yAxis: _ModuleSupport.ChartAxis
    ): HeatmapSeriesNodeDatumContext | undefined {
        const { dataModel, processedData, contextNodeData } = this;

        if (!dataModel || !processedData) return undefined;

        const { xKey, xName, yKey, yName, colorKey, colorName, stroke, strokeWidth } = this.options;
        const itemPadding = itemContentInset(this.options.itemPadding, itemStrokeDepth(stroke, strokeWidth, false));
        const { textAlign, verticalAlign } = this.options.label;

        const xScale = xAxis.scale;
        const yScale = yAxis.scale;

        const xValues = dataModel.resolveColumnById(this, `xValue`, processedData, 'object');
        const yValues = dataModel.resolveColumnById(this, `yValue`, processedData, 'object');
        const colorValues =
            colorKey == null || colorKey === ''
                ? undefined
                : dataModel.resolveColumnById(this, `colorValue`, processedData, 'number');

        const colorDomain =
            colorKey == null || colorKey === ''
                ? []
                : dataModel.getDomain(this, 'colorValue', 'value', processedData).domain;

        const width = xScale.bandwidth ?? 10;
        const height = yScale.bandwidth ?? 10;

        const rawData = processedData.dataSources.get(this.id)?.data ?? [];

        const canIncrementallyUpdate = contextNodeData?.nodeData != null && processedData.changeDescription != null;

        return {
            xAxis,
            yAxis,
            xScale,
            yScale,
            rawData,
            xValues,
            xKey,
            yKey,
            xName,
            yName,
            animationEnabled: !this.ctx.animationManager.isSkipped(),
            canIncrementallyUpdate,
            nodes: canIncrementallyUpdate ? contextNodeData.nodeData : [],
            nodeIndex: 0,

            xOffset: (xScale.bandwidth ?? 0) / 2,
            yOffset: (yScale.bandwidth ?? 0) / 2,
            width,
            height,
            // Plain factors — the padded cell span is applied once, at the label site.
            textAlignFactor: textAlignFactors[resolveTextAlign(textAlign, this.ctx.domManager.isRtl)],
            verticalAlignFactor: verticalAlignFactors[verticalAlign],

            yValues,
            colorKey,
            colorName,
            colorValues,
            colorDomain,
            itemPadding,

            // Labels are always rebuilt from scratch, never incrementally updated.
            labels: [],
            labelIndex: 0,

            itemStyleContext: this.createItemStyleContext(),
            atRest: this.drawsAtRest(false) ? this.restingStyles : undefined,
        };
    }

    private createItemStyleContext(): HeatmapItemStyleContext {
        const { stroke, strokeWidth, strokeOpacity } = this.options;
        const activeHighlight = this.ctx.highlightManager?.getActiveHighlight();
        return {
            colorScaleValid: this.isColorScaleValid(),
            baseStyle: { fillOpacity: 1, stroke, strokeWidth, strokeOpacity, opacity: 1 },
            selectionEnabled: this.isSelectionEnabled(),
            activeHighlight,
            highlightActive: this.isHighlightActive(activeHighlight),
            stylerCasts: [],
        };
    }

    private isHighlightActive(activeHighlight = this.ctx.highlightManager?.getActiveHighlight()) {
        return this.getHighlightState(activeHighlight, false) !== HighlightState.None;
    }

    /**
     * Whether the hovered cell casts a shadow in place, from the `highlightedItem` bucket or from its `Item`-state styler
     * result. Only that cell does: a heatmap has no category, so `highlight.mode: 'shared'` lights no other cell.
     */
    private castsItemShadowInPlace() {
        const activeHighlight = this.ctx.highlightManager?.getActiveHighlight();
        if (activeHighlight?.series !== this || !this.isDatumHighlight(activeHighlight)) return false;
        if (this.getHighlightState(activeHighlight, false) === HighlightState.None) return false;

        const bucket = this.getItemShadowBucket();
        if (bucket != null && bucket.enabled !== false) return true;
        return (
            this.options.itemStyler != null &&
            this.getItemStyle(activeHighlight as HeatmapNodeDatum, true).shadow != null
        );
    }

    /**
     * Creates a skeleton HeatmapNodeDatum with minimal required fields.
     * The node will be populated by updateNodeDatum.
     */
    private createSkeletonNodeDatum(
        ctx: HeatmapSeriesNodeDatumContext,
        datumIndex: number,
        datum: unknown
    ): HeatmapNodeDatum {
        const { xKey, yKey, width, height, colorValues } = ctx;
        const xDatum = ctx.xValues[datumIndex];
        const yDatum = ctx.yValues[datumIndex];
        const colorValue = colorValues?.[datumIndex];

        return {
            series: this,
            datumIndex,
            yKey,
            xKey,
            xValue: xDatum,
            yValue: yDatum,
            colorValue,
            datum,
            point: { x: 0, y: 0, size: 0 },
            width,
            height,
            midPoint: { x: 0, y: 0 },
            missing: colorValues != null && colorValue == null,
            style: {},
        };
    }

    /**
     * Updates an existing HeatmapNodeDatum in-place.
     */
    private updateNodeDatum(
        ctx: HeatmapSeriesNodeDatumContext,
        node: HeatmapNodeDatum,
        datumIndex: number,
        datum: unknown
    ): void {
        const { xScale, yScale, xOffset, yOffset, width, height, xKey, yKey, colorValues } = ctx;
        const mutableNode = node as Mutable<HeatmapNodeDatum>;

        const xDatum = ctx.xValues[datumIndex];
        const yDatum = ctx.yValues[datumIndex];
        const x = xScale.convert(xDatum) + xOffset;
        const y = yScale.convert(yDatum) + yOffset;

        const incremental = this.touchedDatumIndices != null;
        if (!Number.isFinite(x) || !Number.isFinite(y)) {
            // The cell keeps its style, which a full pass has not counted yet.
            if (!incremental && !isBatchableStyle(node.style)) this.unbatchableCells++;
            return;
        }

        const colorValue = colorValues?.[datumIndex];

        mutableNode.datumIndex = datumIndex;
        mutableNode.datum = datum;
        mutableNode.yKey = yKey;
        mutableNode.xKey = xKey;
        mutableNode.xValue = xDatum;
        mutableNode.yValue = yDatum;
        mutableNode.colorValue = colorValue;
        mutableNode.width = width;
        mutableNode.height = height;
        mutableNode.missing = colorValues != null && colorValue == null;

        const mutablePoint = mutableNode.point;
        mutablePoint.x = x;
        mutablePoint.y = y;
        mutablePoint.size = 0;

        mutableNode.midPoint.x = x;
        mutableNode.midPoint.y = y;

        // An incremental pass replaces a style that was already counted.
        if (incremental && !isBatchableStyle(node.style)) this.unbatchableCells--;
        const style =
            ctx.atRest?.of(node) ?? this.getItemStyle({ datumIndex, datum, colorValue }, false, ctx.itemStyleContext);
        mutableNode.style = style;
        if (!isBatchableStyle(style)) this.unbatchableCells++;
    }

    /**
     * Creates a HeatmapNodeDatum for a single data point.
     * Returns undefined for invalid data points (e.g., null/undefined keys when not allowed).
     */
    private createNodeDatum(
        ctx: HeatmapSeriesNodeDatumContext,
        datumIndex: number,
        datum: unknown
    ): HeatmapNodeDatum | undefined {
        const { xScale, yScale, xOffset, yOffset } = ctx;
        const xDatum = ctx.xValues[datumIndex];
        const yDatum = ctx.yValues[datumIndex];
        const x = xScale.convert(xDatum) + xOffset;
        const y = yScale.convert(yDatum) + yOffset;

        if (!Number.isFinite(x) || !Number.isFinite(y)) {
            return undefined;
        }

        const node = this.createSkeletonNodeDatum(ctx, datumIndex, datum);
        this.updateNodeDatum(ctx, node, datumIndex, datum);
        return node;
    }

    /** How far a cell holds its label in at rest; `seriesInset` unless an item styler restyles cells. */
    private labelItemInset(node: HeatmapNodeDatum, seriesInset: number) {
        if (!this.restingStyles.enabled) return seriesInset;
        const { itemPadding, stroke, strokeWidth } = this.options;
        return this.restingStyles.labelInset(node, itemPadding, stroke, strokeWidth);
    }

    private createLabelDatum(
        ctx: HeatmapSeriesNodeDatumContext,
        datumIndex: number,
        datum: unknown,
        nodeDatum: HeatmapNodeDatum
    ): HeatmapLabelDatum | undefined {
        const { label } = this.options;
        const {
            width,
            height,
            textAlignFactor,
            verticalAlignFactor,
            itemPadding,
            colorKey,
            colorName,
            colorDomain,
            xKey,
            yKey,
            xName,
            yName,
        } = ctx;

        const colorValue = ctx.colorValues?.[datumIndex];

        const labelText =
            label.enabled && colorValue != null
                ? this.getLabelText<AgHeatmapSeriesLabelFormatterParams>(
                      colorValue,
                      datum,
                      colorKey!,
                      'color',
                      colorDomain,
                      label,
                      { value: colorValue, datum, colorKey, colorName, xKey, yKey, xName, yName }
                  )
                : undefined;

        if (labelText == null || labelText === '') return undefined;

        const { fontStyle, fontFamily, fontWeight, color, textAlign, verticalAlign } = label;
        const anchorX = nodeDatum.point.x;
        const anchorY = nodeDatum.point.y;
        const inset = this.labelItemInset(nodeDatum, itemPadding);
        const xSpan = insetItemSpan(width, inset);
        const ySpan = insetItemSpan(height, inset);

        return {
            anchorX,
            anchorY,
            xSpan,
            ySpan,
            series: this,
            datum,
            datumIndex,
            text: labelText,
            fontStyle,
            fontFamily,
            fontWeight,
            color,
            textAlign,
            textBaseline: verticalAlign,
            x: anchorX + textAlignFactor * xSpan,
            y: anchorY + verticalAlignFactor * ySpan,
            style: nodeDatum.style,
            cell: nodeDatum,
        };
    }

    protected override nodeFactory() {
        return new Rect<HeatmapNodeDatum>();
    }

    override update(params: { seriesRect?: BBox }) {
        // Animations are unsupported by heat-map, so prevent all animations.
        this.ctx.animationManager.skipCurrentBatch();

        return super.update(params);
    }

    protected override updateDatumSelection(opts: {
        nodeData: HeatmapNodeDatum[];
        datumSelection: Selection<HeatmapNodeDatum, Rect<HeatmapNodeDatum>>;
    }) {
        const { nodeData, datumSelection } = opts;
        // The highlight layer's selection is always made of `Rect`s.
        if (nodeData !== this.contextNodeData?.nodeData) return datumSelection.update(nodeData ?? []);

        this.setBatched(this.canBatchCells());
        if (this.batched) return datumSelection.update([]);
        // OPTIMIZATION: an in-place update leaves every datum bound to its scene node.
        if (this.touchedDatumIndices != null) return datumSelection;
        const data = nodeData ?? [];
        return datumSelection.update(data);
    }

    /** Whether every cell can be painted by `cellBatch` exactly as its own `Rect` would be. */
    private canBatchCells() {
        const { cornerRadius, shadow, glow } = this.options;
        // The batch paints no glow, which the cells cast in place: the series' own, and a highlight state's while one is active.
        const glowsInPlace = this.hasInPlaceGlow() && (glow?.enabled === true || this.isHighlightActive());
        const highlightShadowsInPlace = this.castsItemShadowInPlace();
        return (
            this.unbatchableCells === 0 &&
            ((cornerRadius ?? 0) <= 0 || Number.isNaN(cornerRadius)) &&
            shadow?.enabled !== true &&
            !glowsInPlace &&
            !highlightShadowsInPlace
        );
    }

    /** Moving the cells between scene representations leaves none of them up to date. */
    private setBatched(batched: boolean) {
        if (batched === this.batched) return;
        this.batched = batched;
        this.cellBatch.visible = batched;
        if (!batched) {
            // A hidden batch must not keep the node data of a dataset the series has since replaced.
            this.cellBatch.datums = [];
            this.cellBatch.resize(0);
        }
        this.touchedDatumIndices = undefined;
        this.restyledEveryCell = true;
    }

    declare protected readonly restingStyles: RestingItemStyles<HeatmapNodeDatum, HeatmapCellStyle>;

    protected getItemStyle(
        { datumIndex, datum, colorValue }: Partial<HeatmapNodeDatum>,
        isHighlight: boolean,
        itemStyleContext: HeatmapItemStyleContext = this.createItemStyleContext()
    ): HeatmapCellStyle {
        const { options } = this;
        const { itemStyler, colorKey } = options;
        const { missingDataFill } = options.colorScale;
        const { colorScaleValid, baseStyle, selectionEnabled, activeHighlight } = itemStyleContext;

        const highlightState = this.getHighlightState(activeHighlight, isHighlight, datumIndex);
        const highlightStyle =
            highlightState === HighlightState.None
                ? undefined
                : this.getHighlightStyle(isHighlight, datumIndex, highlightState);
        const selectionStyle = selectionEnabled ? this.getSelectionStyle(datumIndex) : undefined;
        let fill: string;
        if (colorScaleValid && colorValue != null) {
            fill = this.colorScale.convert(colorValue);
        } else if (colorKey != null && missingDataFill != null) {
            fill = missingDataFill;
        } else {
            fill = 'transparent';
        }
        // Colour refs are resolved during theme-merge before reaching scene nodes.
        // `baseStyle` is shared across cells — do not mutate it.
        // OPTIMIZATION: without a highlight or selection style the merge is just the fill over `baseStyle`.
        const style = (
            hasStateStyle(highlightStyle) || hasStateStyle(selectionStyle)
                ? mergeDefaults(selectionStyle, highlightStyle, { fill }, baseStyle)
                : { ...baseStyle, fill }
        ) as Required<NormalisedHeatmapSeriesStyle>;

        let overrides;
        if (itemStyler != null && datumIndex != null) {
            // OPTIMIZATION: a numeric key avoids building a string per cell; highlight and node styles are distinct.
            // `NO_OVERRIDES` stands in for `undefined`, which the cache would read as a miss and run the styler again.
            const cached = this.cachedDatumCallback(itemStylerCacheKey(datumIndex, isHighlight), () => {
                const params = this.makeItemStylerParams(datum, datumIndex, isHighlight, style, itemStyleContext);
                return this.resolveItemStylerResult(this.callWithContext(itemStyler, params)) ?? NO_OVERRIDES;
            });
            overrides = cached === NO_OVERRIDES ? undefined : cached;
        }

        return overrides ? applyOverrides(style, overrides) : style;
    }

    /** The options wrapper marks a result of plain values, which holds nothing for the options graph to resolve. */
    private resolveItemStylerResult(result: PlainObject | undefined): PlainObject | undefined {
        if (result == null || isPlainResult(result)) return result;
        return this.ctx.optionsGraphService.resolvePartial(['series', `${this.declarationOrder}`], result);
    }

    private makeLabelFormatterParams() {
        const { xKey, yKey, colorKey, xName, yName, colorName } = this.options;
        return { xKey, yKey, colorKey, xName, yName, colorName };
    }

    private makeItemStylerParams(
        datum: unknown,
        datumIndex: number,
        isHighlight: boolean,
        style: Required<NormalisedHeatmapSeriesStyle>,
        itemStyleContext: HeatmapItemStyleContext
    ) {
        const { id: seriesId, options } = this;
        const { xKey, yKey, colorKey } = options;

        const castState = this.getHighlightState(itemStyleContext.activeHighlight, isHighlight, datumIndex);
        const casts = (itemStyleContext.stylerCasts[castState] ??= {
            shadow: this.getStylerShadow(options.shadow, castState),
            glow: this.getStylerGlow(options.glow, castState),
        });
        const highlightState = _ModuleSupport.toHighlightString(castState);
        const selectionState = this.getSelectionStateString(datumIndex);
        const candidateState = this.getCandidateStateString(datumIndex);
        const fill = this.filterItemStylerFillParams(style.fill) ?? style.fill;

        return {
            seriesId,
            datum,
            xKey,
            yKey,
            colorKey,
            shadow: casts.shadow,
            glow: casts.glow,
            highlightState,
            selectionState,
            candidateState,
            ...style,
            fill,
        } satisfies CallbackParamRules<AgHeatmapSeriesItemStylerParams>;
    }

    protected override updateDatumStyles({
        datumSelection,
        isHighlight,
    }: {
        datumSelection: Selection<HeatmapNodeDatum, Rect<HeatmapNodeDatum>>;
        isHighlight: boolean;
    }) {
        const itemStyleContext = this.createItemStyleContext();

        if (isHighlight) {
            datumSelection.each((_, nodeDatum) => {
                nodeDatum.style = this.getItemStyle(nodeDatum, true, itemStyleContext);
            });
            return;
        }

        const { selectionEnabled, highlightActive } = itemStyleContext;
        // OPTIMIZATION: createNodeData styled every cell; only a highlight, selection or styler needs a restyle.
        // A styler needs none straight after createNodeData either, which restyled every cell or the updated ones.
        if (
            !selectionEnabled &&
            !highlightActive &&
            !this.cellsStyledByHighlight &&
            (this.options.itemStyler == null || this.styledByNodeData)
        ) {
            return;
        }
        this.cellsStyledByHighlight = highlightActive;
        this.restyledEveryCell = true;

        // OPTIMIZATION: this loop also finds whether a restyle moved a cell out of what `cellBatch` can paint.
        const nodeData = this.contextNodeData?.nodeData ?? [];
        const atRest = this.drawsAtRest(false) ? this.restingStyles : undefined;
        let unbatchableCells = 0;
        for (const nodeDatum of nodeData) {
            const style = atRest?.of(nodeDatum) ?? this.getItemStyle(nodeDatum, false, itemStyleContext);
            nodeDatum.style = style;
            if (!isBatchableStyle(style)) unbatchableCells++;
        }
        this.unbatchableCells = unbatchableCells;

        const batched = this.canBatchCells();
        if (batched === this.batched) return;
        this.setBatched(batched);
        datumSelection.update(batched ? [] : nodeData);
    }

    protected override updateDatumNodes({
        datumSelection,
        isHighlight,
    }: {
        datumSelection: Selection<HeatmapNodeDatum, Rect<HeatmapNodeDatum>>;
        isHighlight: boolean;
    }) {
        const xAxis = this.axes[ChartAxisDirection.X];
        const [visibleMin, visibleMax] = xAxis?.visibleRange ?? [];
        const isZoomed = visibleMin !== 0 || visibleMax !== 1;
        const crisp = !isZoomed;

        if (this.batched && !isHighlight) {
            this.updateCellBatch(crisp);
            return;
        }

        const { cornerRadius, shadow, glow } = this.options;
        const highlightedDatum = this.ctx.highlightManager?.getActiveHighlight();

        const updateNode = (rect: Rect<HeatmapNodeDatum>, nodeDatum: HeatmapNodeDatum) => {
            const { point, width, height, style } = nodeDatum;

            rect.setStyleProperties(style);
            const castState = this.getItemCastState(highlightedDatum, isHighlight, nodeDatum.datumIndex);
            rect.fillShadow = this.resolveItemShadow(
                shadow,
                isHighlight,
                nodeDatum.datumIndex,
                castState,
                undefined,
                !isHighlight && this.isHoveredInPlace(nodeDatum.datumIndex, castState)
                    ? this.getItemStyle(nodeDatum, true).shadow
                    : style.shadow
            );
            rect.fillGlow = this.resolveItemGlow(
                glow,
                isHighlight,
                nodeDatum.datumIndex,
                castState,
                undefined,
                style.glow
            );

            rect.crisp = crisp;
            rect.cornerRadius = cornerRadius;
            rect.x = point.x - width / 2;
            rect.y = point.y - height / 2;
            rect.width = width;
            rect.height = height;
        };

        const { touchedDatumIndices } = this;
        if (!isHighlight && touchedDatumIndices != null && !this.restyledEveryCell) {
            // OPTIMIZATION: only the updated cells' nodes differ from what the scene already holds.
            for (const datumIndex of touchedDatumIndices) {
                const rect = datumSelection.at(datumIndex);
                if (rect?.datum != null) updateNode(rect, rect.datum);
            }
            return;
        }

        datumSelection.each(updateNode);
    }

    private updateCellBatch(crisp: boolean) {
        const { cellBatch, touchedDatumIndices } = this;
        const nodeData = this.contextNodeData?.nodeData ?? [];
        const writeCell = (index: number) => {
            const { point, width, height, style } = nodeData[index];
            const opacity = style.opacity ?? 1;
            cellBatch.set(
                index,
                point.x - width / 2,
                point.y - height / 2,
                width,
                height,
                style.fill as string,
                (style.fillOpacity ?? 1) * opacity,
                (style.strokeOpacity ?? 1) * opacity,
                typeof style.stroke === 'string' ? style.stroke : undefined
            );
        };

        const crispChanged = cellBatch.crisp !== crisp;
        cellBatch.crisp = crisp;
        cellBatch.datums = nodeData;
        if (touchedDatumIndices != null && !this.restyledEveryCell && cellBatch.size === nodeData.length) {
            // OPTIMIZATION: only the updated cells differ from what the batch already holds.
            for (const datumIndex of touchedDatumIndices) writeCell(datumIndex);
            if (crisp && !crispChanged && this.chart?.isMiniChart !== true) {
                // OPTIMIZATION: the layer repaints only where those cells are. The mini chart's always repaints whole.
                cellBatch.markDirtyRegion();
                return;
            }
        } else {
            cellBatch.resize(nodeData.length);
            for (let index = 0; index < nodeData.length; index++) writeCell(index);
        }
        cellBatch.commit();
    }

    protected override updateNodes(itemHighlighted: boolean, nodeRefresh: boolean) {
        super.updateNodes(itemHighlighted, nodeRefresh);
        this.touchedDatumIndices = undefined;
        this.styledByNodeData = false;
    }

    protected override updateLabelSelection(opts: {
        labelData: HeatmapLabelDatum[];
        labelSelection: Selection<HeatmapLabelDatum, Text<HeatmapLabelDatum>>;
    }) {
        const { labelData, labelSelection } = opts;
        const { enabled } = this.options.label;
        const data = enabled ? labelData : [];

        return labelSelection.update(data);
    }

    protected override itemStyleResolver() {
        const series = this;
        const styleContext = this.createItemStyleContext();
        return function heatmapStyleAtRest(node: HeatmapNodeDatum) {
            return series.getItemStyle(node, false, styleContext);
        };
    }

    protected updateLabelNodes(opts: {
        labelSelection: Selection<HeatmapLabelDatum, Text<HeatmapLabelDatum>>;
        isHighlight?: boolean;
    }) {
        const { isHighlight = false } = opts;
        const activeHighlight = this.ctx.highlightManager?.getActiveHighlight();
        opts.labelSelection.each((text, datum) => {
            if (datum.hidden === true) {
                text.visible = false;
                return;
            }
            text.pointerEvents = PointerEvents.None;
            text.fillOpacity = this.getHighlightStyle(isHighlight, datum.datumIndex)?.opacity ?? 1;
            type P = AgHeatmapSeriesLabelFormatterParams;
            type D = HeatmapLabelDatum;
            updateLabelNode<P, D>(this, text, this.makeLabelFormatterParams(), this.options.label, datum, {
                isHighlight,
                activeHighlight,
            });
        });
    }

    protected override resolveUsesPlacedLabels(): boolean {
        return this.options.label.enabled;
    }

    getLabelObstacles(): LabelObstacle[] | undefined {
        const nodeData = this.contextNodeData?.nodeData;
        if (nodeData == null || nodeData.length === 0) return undefined;
        const obstacles: LabelObstacle[] = [];
        for (const { point, width, height, datumIndex } of nodeData) {
            if (width <= 0 || height <= 0) continue;
            const box = { x: point.x - width / 2, y: point.y - height / 2, width, height };
            obstacles.push({ kind: 'rect', box, category: 'shape', sourceId: this.id, entityIndex: datumIndex });
        }
        return obstacles;
    }

    override getLabelData(): PointLabelDatum[] {
        const { label } = this.options;
        if (!this.usesPlacedLabels || !label.enabled) return [];
        const alwaysShow = label.collision?.alwaysShow === true;
        const avoid = resolveLabelAvoidance({ ...label.collision, alwaysShow });
        const threshold = label.collision?.threshold ?? 0;
        const boxPadding = expandLabelBoxExtent(label);
        const boxed = labelHasBox(label);
        const data: HeatmapPlacedLabelDatum[] = [];
        for (const labelDatum of this.contextNodeData?.labelData ?? []) {
            const { text, anchorX, anchorY, xSpan, ySpan } = labelDatum;
            const region = {
                x: anchorX - xSpan / 2,
                y: anchorY - ySpan / 2,
                width: xSpan,
                height: ySpan,
            };
            const glyph = measureLabelText(text, label);
            const candidate = this.labelCandidate(
                labelDatum,
                region,
                label.textAlign,
                label.verticalAlign,
                glyph,
                boxPadding,
                boxed
            );
            data.push({
                point: { x: 0, y: 0, size: 0 },
                label: { text, width: candidate.box.width, height: candidate.box.height },
                fit: autoSizedLabelFit(text, label, boxPadding, boxed),
                anchor: undefined,
                placement: undefined,
                neverDrop: alwaysShow,
                avoid,
                threshold,
                positionedCandidates: [candidate],
                ownBox: region,
                entityIndex: labelDatum.datumIndex,
                lineLayout: CANDIDATE_LINE_LAYOUT,
                target: labelDatum,
            });
        }
        return data;
    }

    override getLabelCandidateResolver(): PositionedCandidateResolver | undefined {
        const { label } = this.options;
        if (label.itemStyler == null) return undefined;
        const params = this.makeLabelFormatterParams();
        return (datum, candidate) => {
            const { target } = datum as HeatmapPlacedLabelDatum;
            const style = getLabelStyles<AgHeatmapSeriesLabelFormatterParams>(
                this,
                target,
                params,
                label,
                false,
                undefined
            );
            const styled: Record<string, unknown> = { ...style };
            const textAlign = TEXT_ALIGNS.find((value) => value === styled.textAlign) ?? label.textAlign;
            const verticalAlign =
                VERTICAL_ALIGNS.find((value) => value === styled.verticalAlign) ?? label.verticalAlign;
            return this.labelCandidate(
                target,
                candidate.region!,
                textAlign,
                verticalAlign,
                measureLabelText(target.text, style),
                expandLabelBoxExtent(style),
                labelHasBox(style),
                style,
                !style.enabled
            );
        };
    }

    override updatePlacedLabelData(placed: PlacedLabel<HeatmapLabelDatum>[]) {
        for (const labelDatum of this.contextNodeData?.labelData ?? []) {
            labelDatum.hidden = true;
        }
        for (const label of placed as PlacedLabel<unknown>[]) {
            const { datum, candidate, text, fontSize, offsetX, offsetY } = label;
            const { target } = datum as HeatmapPlacedLabelDatum;
            const { anchor } = candidate as HeatmapLabelCandidate;
            target.hidden = false;
            target.x = anchor.x;
            target.y = anchor.y;
            target.textAlign = anchor.textAlign;
            target.textBaseline = anchor.textBaseline;
            target.offsetX = offsetX ?? 0;
            target.offsetY = offsetY ?? 0;
            target.fittedText = text;
            target.fittedFontSize = fontSize;
        }
        this.refreshPlacedLabelNodes();
    }

    /** The one candidate a cell label has: aligned within the padded cell, and fitted to it. */
    private labelCandidate(
        labelDatum: HeatmapLabelDatum,
        region: BoxBounds,
        textAlign: TextAlign,
        verticalAlign: VerticalAlign,
        glyph: { width: number; height: number },
        boxPadding: Required<PaddingOptions>,
        boxed: boolean,
        font?: FontOptions,
        hidden?: boolean
    ): HeatmapLabelCandidate {
        const resolvedAlign = resolveTextAlign(textAlign, this.ctx.domManager.isRtl);
        const anchor = {
            x: labelDatum.anchorX + textAlignFactors[resolvedAlign] * labelDatum.xSpan,
            y: labelDatum.anchorY + verticalAlignFactors[verticalAlign] * labelDatum.ySpan,
            textAlign: resolvedAlign,
            textBaseline: verticalAlign,
        };
        const boxWidth = boxPadding.left + boxPadding.right;
        const boxHeight = boxPadding.top + boxPadding.bottom;
        const width = glyph.width + boxWidth;
        const height = glyph.height + boxHeight;
        const centre = writeLabelBoxCentre({ x: 0, y: 0 }, anchor, width, height, boxPadding);
        return {
            box: { x: centre.x - width / 2, y: centre.y - height / 2, width, height },
            region,
            anchor,
            size: font == null ? undefined : { width, height },
            hidden,
            fitTo: {
                container: {
                    width: Math.max(0, region.width - boxWidth),
                    height: Math.max(0, region.height - boxHeight),
                },
                anchor,
                padding: boxPadding,
                boxed,
                font,
            },
        };
    }

    override getTooltipContent(datumIndex: number): _ModuleSupport.TooltipContent | undefined {
        const { id: seriesId, dataModel, processedData, axes, options, colorScale, ctx } = this;
        const { formatManager } = ctx;
        const { xKey, xName, yKey, yName, colorKey, colorName, title, tooltip } = options;
        const xAxis = axes[ChartAxisDirection.X];
        const yAxis = axes[ChartAxisDirection.Y];

        if (!dataModel || !processedData || !xAxis || !yAxis) return;

        const datum = processedData.dataSources.get(this.id)?.data[datumIndex];
        const xValue = dataModel.resolveColumnById(this, `xValue`, processedData, 'object')[datumIndex];
        const yValue = dataModel.resolveColumnById(this, `yValue`, processedData, 'object')[datumIndex];
        const colorValue =
            colorKey == null
                ? undefined
                : dataModel.resolveColumnById(this, `colorValue`, processedData, 'number')[datumIndex];

        const allowNullKeys = this.options.allowNullKeys ?? false;
        if (xValue === undefined && !allowNullKeys) return;

        // Independent of `isColorScaleValid()` so an invalidly-configured scale doesn't take out
        // tooltips for datums whose own data is fine.
        if (colorKey != null && colorValue == null) {
            return;
        }

        const data: _ModuleSupport.TooltipContentDataRow[] = [];

        // Reachable only when colorKey is null (missing-colour datums returned above).
        let fill: InternalAgColorType;
        if (colorValue == null) {
            fill = options.colorScale.fills[0]?.color ?? 'black';
        } else {
            fill = colorScale.convert(colorValue);
            const domain = dataModel.getDomain(this, `colorValue`, 'value', processedData).domain;
            const content = formatManager.format(this.callWithContext.bind(this), {
                type: 'number',
                value: colorValue,
                datum,
                seriesId,
                legendItemName: undefined,
                key: colorKey!,
                source: 'tooltip',
                property: 'color',
                domain,
                boundSeries: this.getFormatterContext('color'),
                fractionDigits: undefined,
                visibleDomain: undefined,
            });
            const binLabel = findDiscreteColorBinLabel(colorScale, options.colorScale.fills, colorValue, formatValue);
            data.push({
                label: colorName,
                fallbackLabel: this.keyName(colorKey!),
                value: content ?? binLabel ?? formatValue(colorValue),
            });
        }

        data.push(
            {
                label: xName,
                fallbackLabel: this.keyName(xKey),
                value: this.getAxisValueText(xAxis, 'tooltip', xValue, datum, xKey, undefined),
            },
            {
                label: yName,
                fallbackLabel: this.keyName(yKey),
                value: this.getAxisValueText(yAxis, 'tooltip', yValue, datum, yKey, undefined),
            }
        );

        const format = this.getItemStyle({ datumIndex, datum, colorValue }, false);
        if (format.fill != null) {
            fill = format.fill;
        }

        const symbol: _ModuleSupport.LegendSymbolOptions | undefined =
            fill == null
                ? undefined
                : {
                      marker: {
                          shape: 'square',
                          fill: fill,
                          fillOpacity: 1,
                          stroke: undefined,
                          strokeWidth: 0,
                          ...SOLID_STROKE_STYLE,
                      },
                  };

        return this.formatTooltipWithContext(
            tooltip,
            { title, symbol, data },
            {
                seriesId,
                datum,
                title,
                xKey,
                xName,
                yKey,
                yName,
                colorKey,
                colorName,
                ...(withoutCasts(format) as any as Required<ItemStyle>),
            }
        );
    }

    getLegendData(
        legendType: _ModuleSupport.ChartLegendType
    ): _ModuleSupport.CategoryLegendDatum[] | _ModuleSupport.GradientLegendDatum[] {
        if (!this.isColorScaleValid() || !this.dataModel) {
            return [];
        }

        const { colorScale: colorScaleProps } = this.options;

        if (legendType === 'category' && colorScaleProps.mode === 'discrete' && colorScaleProps.fills.length > 0) {
            return buildColorCategoryLegendData(
                this.colorScale,
                colorScaleProps.fills,
                this.id,
                this.visible,
                colorScaleLegendFormatterContext(this)
            );
        }

        if (legendType === 'gradient') {
            return [
                buildGradientLegendDatum(
                    this.colorScale,
                    colorScaleProps.fills,
                    this.id,
                    this.visible,
                    this.getFormatterContext('color')
                ),
            ];
        }

        return [];
    }

    protected isLabelEnabled() {
        return this.options.label.enabled && Boolean(this.options.colorKey);
    }

    override getBandScalePadding() {
        return { inner: 0, outer: 0 };
    }

    protected computeFocusBounds({ datumIndex }: _ModuleSupport.PickFocusInputs): BBox | undefined {
        const datum = this.contextNodeData?.nodeData[datumIndex];
        if (datum === undefined) return undefined;
        const { width, height, midPoint } = datum;
        const focusRect = { x: midPoint.x - width / 2, y: midPoint.y - height / 2, width, height };
        return computeBarFocusBounds(this, focusRect);
    }

    protected override initQuadTree(quadtree: QuadtreeNearest<HeatmapNodeDatum>) {
        if (this.batched) {
            for (const datum of this.contextNodeData?.nodeData ?? []) {
                if (datum.missing === true) continue;
                const { point, width, height, midPoint } = datum;
                const cell = new BBox(point.x - width / 2, point.y - height / 2, width, height);
                quadtree.addValue({ midPoint, distanceSquared: (x, y) => cell.distanceSquared(x, y) }, datum);
            }
            return;
        }
        addHitTestersToQuadtree(quadtree, this.datumNodesIter(), this.ctx.logger);
    }

    protected override pickNodesExactShape(point: Point): _ModuleSupport.SeriesNodePickMatch[] {
        const item = findQuadtreeMatch(this, point);
        return item != null && item.distance <= 0 ? [item] : [];
    }

    protected override pickNodeClosestDatum(point: Point): _ModuleSupport.SeriesNodePickMatch | undefined {
        return findQuadtreeMatch(this, point);
    }

    protected override hasItemStylers(): boolean {
        return (
            this.isSelectionEnabled() ||
            this.options.itemStyler != null ||
            this.options.label.itemStyler != null ||
            this.hasHighlightStateStyle()
        );
    }

    /** Whether a highlight restyles the cells, or moves them between the batch and in-place casts of `canBatchCells`. */
    private hasHighlightStateStyle(): boolean {
        const { highlight } = this.options;
        return (
            this.isHighlightEnabled() &&
            (hasStateStyle(highlight?.unhighlightedItem) || this.hasInPlaceGlow() || this.getItemShadowBucket() != null)
        );
    }
}

/** Equivalent to `mergeDefaults(overrides, style)`, writing into the cell's own `style` unless both sides hold an object. */
function applyOverrides(
    style: Required<NormalisedHeatmapSeriesStyle>,
    overrides: Partial<NormalisedHeatmapSeriesStyle> & AgItemShadowStyle
): Required<NormalisedHeatmapSeriesStyle> & AgItemShadowStyle {
    const target = style as Record<string, unknown>;
    for (const key of Object.keys(overrides)) {
        const value = (overrides as Record<string, unknown>)[key];
        if (value == null) continue;
        if (isPlainObject(value) && isPlainObject(target[key])) return mergeDefaults(overrides, style);
        target[key] = value;
    }
    return style;
}
