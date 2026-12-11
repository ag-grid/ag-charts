import {
    type AgDrawingMode,
    type AgRadarSeriesLabelFormatterParams,
    type AgRadarSeriesStyle,
    type AgSeriesMarkerStyle,
    type CssColor,
    type PixelSize,
    _ModuleSupport,
} from 'ag-charts-community';
import {
    BBox,
    type CallbackParam,
    ChartAxisDirection,
    type DeepPartial,
    type DomainWithMetadata,
    type DynamicContext,
    Group,
    HIDDEN_MARKER_STYLE,
    type NormalisedRadarSeriesMarkerOptions,
    type NormalisedRadarSeriesOwnOptions,
    type NormalisedSeriesMarkerStyle,
    type NormalisedSeriesOptions,
    Path,
    type PlacedLabel,
    type PlainObject,
    type Point,
    type PolarLabelDatum,
    type RequireOptional,
    Selection,
    type SizedPoint,
    extent,
    isFiniteNumber,
    isNumberEqual,
    markerRebuildNeeded,
    mergeDefaults,
    placedPolarLabel,
    polarLabelData,
    polarLabelsBBox,
    resolveLabelFitDescriptors,
    withoutCasts,
    writePlacedPolarLabels,
} from 'ag-charts-core';

import { radarMarkerDrawMode } from './radarUtil';

const {
    DEFAULT_POLAR_DIRECTION_KEYS,
    DEFAULT_POLAR_DIRECTION_NAMES,
    PolarAxis,
    SeriesNodePickMode,
    keyProperty,
    valueProperty,
    fixNumericExtent,
    seriesLabelFadeInAnimation,
    markerFadeInAnimation,
    maxMarkerStrokePickInflation,
    resetMarkerFn,
    resetLabelFn,
    animationValidation,
    computeMarkerFocusBounds,
    Marker,
    updateLabelNode,
    expandLabelBoxExtent,
    getMarkerStyles,
    createDatumId,
    processedDataIsAnimatable,
    toHighlightString,
    toSelectionString,
} = _ModuleSupport;

export interface RadarNodeDatum extends _ModuleSupport.DataModelSeriesNodeDatum {
    readonly index: number;
    readonly label?: PolarLabelDatum;
    readonly point: Readonly<SizedPoint>;
    readonly angleValue: any;
    readonly radiusValue: any;
    style?: AgSeriesMarkerStyle;
}

export interface RadarPathPoint {
    x: number;
    y: number;
    moveTo: boolean;
    radius?: number;
    startAngle?: number;
    endAngle?: number;
    arc?: boolean;
}

interface RadarSeriesNodeDataContext extends _ModuleSupport.SeriesNodeDataContext<RadarNodeDatum> {
    styles: _ModuleSupport.SeriesNodeStyleContext<NormalisedSeriesMarkerStyle>;
}

/** Per-pass context for the radar marker-style passes (shared by no-itemStyler and itemStyler paths). */
interface RadarPassCtx {
    marker: NormalisedRadarSeriesMarkerOptions;
    hideWithSize0: boolean;
    isHighlight: boolean;
}

type RadarNoStylerCompute = _ModuleSupport.MarkerStyleCompute<
    RadarSeries<any, any>,
    RadarPassCtx,
    RadarNodeDatum,
    AgSeriesMarkerStyle
>;
type RadarStylerCompute = _ModuleSupport.MarkerStyleCompute<RadarSeries<any, any>, RadarPassCtx, RadarNodeDatum, void>;
type RadarStylerApply = _ModuleSupport.MarkerStyleApply<RadarSeries<any, any>, RadarPassCtx, RadarNodeDatum, void>;

type StylerResult<TStyle extends AgRadarSeriesStyle> = Omit<TStyle, 'stroke' | 'lineDash' | 'marker'> & {
    stroke?: CssColor;
    lineDash?: PixelSize[];
    marker?: NormalisedSeriesMarkerStyle & { enabled?: boolean };
};

export type ResolvedRadarStyle<TStyle extends AgRadarSeriesStyle> = {
    [K in keyof TStyle]-?: K extends 'stroke'
        ? CssColor
        : K extends 'lineDash'
          ? PixelSize[]
          : Exclude<TStyle[K], undefined>;
} & {
    marker: Required<NormalisedSeriesMarkerStyle> & { enabled: boolean };
};

export abstract class RadarSeries<
    TStyle extends AgRadarSeriesStyle,
    TOptions extends NormalisedRadarSeriesOwnOptions<TStyle>,
> extends _ModuleSupport.PolarSeries<RadarNodeDatum, TOptions, _ModuleSupport.Marker<RadarNodeDatum>> {
    static override readonly className: string = 'RadarSeries';

    private markerDirty = true;

    protected override syncOptionDerivedState(optionsDiff: DeepPartial<NormalisedSeriesOptions<TOptions>> | undefined) {
        if (optionsDiff == null || markerRebuildNeeded(optionsDiff.marker)) {
            this.markerDirty = true;
        }
    }

    override createNodeParams(datum: RadarNodeDatum) {
        return {
            ...super.createNodeParams(datum),
            angleKey: this.options.angleKey,
            radiusKey: this.options.radiusKey,
        };
    }

    private readonly lineGroup = this.contentGroup.appendChild(new Group<boolean>({ name: 'radar-line' }));
    protected lineSelection = Selection.select<Path<boolean>>(this.lineGroup, Path<boolean>);

    protected resetInvalidToZero: boolean = false;
    private hideWithSize0 = false;
    private markerNodesPickable = true;

    protected override hasPickableNodeShapes(): boolean {
        return this.markerNodesPickable;
    }

    public contextNodeData?: RadarSeriesNodeDataContext;

    constructor(moduleCtx: DynamicContext<_ModuleSupport.ChartRegistry>) {
        super({
            moduleCtx,
            categoryKey: 'angleValue',
            propertyKeys: DEFAULT_POLAR_DIRECTION_KEYS,
            propertyNames: DEFAULT_POLAR_DIRECTION_NAMES,
            pickModes: [SeriesNodePickMode.NEAREST_NODE, SeriesNodePickMode.EXACT_SHAPE_MATCH],
            canHaveAxes: true,
            usesPlacedLabels: true,
            animationResetFns: {
                item: resetMarkerFn,
                label: resetLabelFn,
            },
            clipFocusBox: false,
        });

        this.lineGroup.zIndex = 0;
        this.itemGroup.zIndex = 1;
    }

    override renderToOffscreenCanvas(): boolean {
        const hasMarkers = (this.nodeData?.length ?? 0) > 0;
        return (hasMarkers && this.getDrawingMode(false) === 'cutout') || super.renderToOffscreenCanvas();
    }

    protected override nodeFactory(): _ModuleSupport.Marker<RadarNodeDatum> {
        return new Marker<RadarNodeDatum>();
    }

    override getSeriesDomain(direction: ChartAxisDirection): DomainWithMetadata<any> {
        const { dataModel, processedData } = this;
        if (!processedData || !dataModel) return { domain: [] };

        if (direction === ChartAxisDirection.Angle) {
            const domain = dataModel.getDomain(this, `angleValue`, 'key', processedData).domain;
            const sortMetadata = dataModel.getKeySortMetadata(this, 'angleValue', processedData);
            return { domain, sortMetadata };
        } else {
            const domain = dataModel.getDomain(this, `radiusValue`, 'value', processedData).domain;
            const ext = extent(domain.length === 0 ? domain : [0].concat(domain));
            return { domain: fixNumericExtent(ext) };
        }
    }

    override async processData(dataController: _ModuleSupport.DataController) {
        const { angleKey, radiusKey } = this.options;
        const extraProps = [];

        if (!this.ctx.animationManager.isSkipped()) {
            extraProps.push(animationValidation());
        }

        const radiusScaleType = this.axes[ChartAxisDirection.Radius]?.scale.type;
        const angleScaleType = this.axes[ChartAxisDirection.Angle]?.scale.type;
        const allowNullKey = this.options.allowNullKeys ?? false;

        await this.requestDataModel<any, any, true>(dataController, this.data, {
            props: [
                keyProperty(angleKey, angleScaleType, { id: 'angleValue', allowNullKey }),
                valueProperty(radiusKey, radiusScaleType, { id: 'radiusValue', invalidValue: undefined }),
                ...extraProps,
            ],
        });

        this.animationState.transition('updateData');
    }

    protected circleCache = { r: 0, cx: 0, cy: 0 };

    protected didCircleChange() {
        const r = this.radius;
        const cx = this.centerX;
        const cy = this.centerY;
        const cache = this.circleCache;
        if (!(r === cache.r && cx === cache.cx && cy === cache.cy)) {
            this.circleCache = { r, cx, cy };
            return true;
        }
        return false;
    }

    protected getAxisInnerRadius() {
        const radiusAxis = this.axes[ChartAxisDirection.Radius];
        return radiusAxis instanceof PolarAxis ? this.radius * radiusAxis.innerRadiusRatio : 0;
    }

    maybeRefreshNodeData() {
        const didCircleChange = this.didCircleChange();
        if (!didCircleChange && !this.nodeDataRefresh) return;
        // Bumps nodeDataVersion: labels anchor on the circle, so a new circle must re-solve them.
        this.nodeDataRefresh = true;
        this.contextNodeData = this.createNodeData();
        this.nodeData = this.contextNodeData?.nodeData ?? [];
        this.nodeDataRefresh = false;
    }

    override createNodeData() {
        const { processedData, dataModel } = this;

        if (!processedData || !dataModel) return;

        const { angleKey, radiusKey, angleName, radiusName, legendItemName, marker, label } = this.options;
        const angleScale = this.axes[ChartAxisDirection.Angle]?.scale;
        const radiusScale = this.axes[ChartAxisDirection.Radius]?.scale;

        if (!angleScale || !radiusScale) {
            return;
        }

        const angleValues = dataModel.resolveKeysById(this, `angleValue`, processedData);
        // mixed-numeric so a bigint radius reaches radiusScale.convert() exactly.
        const radiusValues = dataModel.resolveColumnById(this, `radiusValue`, processedData, 'mixed-numeric');
        const axisInnerRadius = this.getAxisInnerRadius();

        const radiusDomain = this.getSeriesDomain(ChartAxisDirection.Radius).domain;

        const rawData = processedData.dataSources.get(this.id)?.data ?? [];
        const allowNullKeys = this.options.allowNullKeys ?? false;
        const nodeData: RadarNodeDatum[] = [];

        for (let datumIndex = 0; datumIndex < rawData.length; datumIndex++) {
            const datum = rawData[datumIndex];
            const angleDatum = angleValues[datumIndex];

            // eslint-disable-next-line sonarjs/different-types-comparison
            if (angleDatum === undefined && !allowNullKeys) {
                continue;
            }

            const radiusDatum = radiusValues[datumIndex];

            const angle = angleScale.convert(angleDatum);
            const radius = this.radius + axisInnerRadius - radiusScale.convert(radiusDatum);

            const cos = Math.cos(angle);
            const sin = Math.sin(angle);

            const x = cos * radius;
            const y = sin * radius;

            let labelNodeDatum: RadarNodeDatum['label'];
            if (label.enabled) {
                const labelText = this.getLabelText<AgRadarSeriesLabelFormatterParams>(
                    radiusDatum,
                    datum,
                    radiusKey,
                    'radius',
                    radiusDomain,
                    label,
                    { value: radiusDatum, datum, angleKey, radiusKey, angleName, radiusName, legendItemName }
                );

                if (labelText != null && labelText !== '') {
                    let textAlign: CanvasTextAlign = 'right';
                    if (isNumberEqual(cos, 0)) {
                        textAlign = 'center';
                    } else if (cos > 0) {
                        textAlign = 'left';
                    }

                    let textBaseline: CanvasTextBaseline = 'bottom';
                    if (isNumberEqual(sin, 0)) {
                        textBaseline = 'middle';
                    } else if (sin > 0) {
                        textBaseline = 'top';
                    }

                    labelNodeDatum = {
                        x: x + cos * marker.size,
                        y: y + sin * marker.size,
                        text: labelText,
                        textAlign,
                        textBaseline,
                    };
                }
            }

            nodeData.push({
                series: this,
                datum,
                datumIndex,
                index: datumIndex,
                point: { x, y, size: marker.size },
                midPoint: { x, y },
                label: labelNodeDatum,
                angleValue: angleDatum,
                radiusValue: radiusDatum,
                missing: !isFiniteNumber(angle) || !isFiniteNumber(radius),
            });
        }

        return {
            itemId: radiusKey,
            nodeData,
            labelData: nodeData,
            styles: getMarkerStyles(this, this.options, marker),
        };
    }

    update({ seriesRect }: { seriesRect?: BBox }) {
        const resize = this.checkResize(seriesRect);

        const animationEnabled = !this.ctx.animationManager.isSkipped();
        const { series } = this.ctx.highlightManager?.getActiveHighlight() ?? {};
        this.highlightGroup.visible = (animationEnabled || this.visible) && series === this;

        this.maybeRefreshNodeData();

        this.contentGroup.translationX = this.centerX;
        this.contentGroup.translationY = this.centerY;
        this.highlightGroup.translationX = this.centerX;
        this.highlightGroup.translationY = this.centerY;
        if (this.labelGroup != null) {
            this.labelGroup.translationX = this.centerX;
            this.labelGroup.translationY = this.centerY;
        }

        this.updatePathSelections();
        this.updateMarkerSelection();
        this.updateHighlightSelection();
        this.markerDirty = false;

        this.updatePathNodes();

        if (this.hasItemStylers()) {
            this.updateDatumStyles(this.itemSelection, false);
            this.updateDatumStyles(this.highlightSelection, true);
        }

        const drawingMode = this.getChartHighlightDrawingMode();

        // The highlight copy is drawn first, as the in-place copy compares its size with it.
        this.updateMarkers(this.highlightSelection, true, drawingMode);
        this.updateMarkers(this.itemSelection, false, 'overlay');
        this.updateLabels();

        if (resize) {
            this.animationState.transition('resize');
        }
        this.animationState.transition('update');
    }

    protected updatePathSelections() {
        const pathData = this.visible ? [true] : [];
        this.lineSelection.update(pathData);
    }

    protected updateMarkerSelection() {
        if (this.markerDirty) {
            this.itemSelection.clear();
            this.itemSelection.cleanup();
            this.itemSelection = Selection.select(this.itemGroup, () => this.nodeFactory(), false);
        }

        const markerDrawMode = radarMarkerDrawMode(this);
        this.hideWithSize0 = markerDrawMode.hideWithSize0;
        this.markerNodesPickable = markerDrawMode.needsNodeData && !markerDrawMode.hideWithSize0;

        const data = markerDrawMode.needsNodeData ? this.nodeData : [];
        if (this.processedData && processedDataIsAnimatable(this.processedData)) {
            this.itemSelection.update(data, undefined, (datum) => createDatumId(datum.angleValue));
        } else {
            this.itemSelection.update(data);
        }
    }

    protected updateHighlightSelection() {
        const { marker, styler } = this.options;
        if (this.markerDirty) {
            this.highlightSelection.clear();
            this.highlightSelection.cleanup();
            this.highlightSelection = Selection.select(this.highlightGroup, () => this.nodeFactory());
        }

        const markersEnabled = styler == null ? marker.enabled : this.getStyle(undefined).marker.enabled;
        const highlighted = this.ctx.highlightManager?.getActiveHighlight();
        const data =
            this.visible && marker.shape != null && markersEnabled && highlighted?.datum
                ? [{ ...highlighted } as RadarNodeDatum]
                : [];
        this.highlightSelection.update(data);
    }

    protected getMarkerFill(highlightedStyle?: _ModuleSupport.SeriesItemHighlightStyle) {
        return highlightedStyle?.fill ?? this.getStyle(undefined).marker.fill;
    }

    protected getDatumStylerProperties(datum: any) {
        const { id: seriesId, options } = this;
        const { angleKey, radiusKey } = options;

        return {
            seriesId,
            datum,
            angleKey,
            radiusKey,
        };
    }

    private static readonly computeNoStylerMarkerStyle: RadarNoStylerCompute = (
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
        return series.markerView.get(highlightState, selectionState, candidateState);
    };

    private static readonly computeNothing: RadarStylerCompute = () => {};

    private static readonly applyStylerDatum: RadarStylerApply = (
        series,
        ctx,
        datum,
        highlightState,
        selectionState
    ) => {
        const candidateState = series.getDataCandidacyState(datum.datumIndex);
        if (ctx.hideWithSize0 && series.isUnselectedItem(selectionState, candidateState)) {
            return HIDDEN_MARKER_STYLE;
        }
        const { markerView } = series;
        const { marker } = ctx;
        const layered = markerView.layered(highlightState, selectionState, candidateState);
        const result = series.cachedCallWithContext(marker.itemStyler!, {
            ...layered,
            fill: series.filterItemStylerFillParams(layered.fill),
            ...series.getDatumStylerProperties(datum.datum),
            shadow: series.getStylerShadow(marker.shadow, highlightState),
            glow: series.getStylerGlow(marker.glow, highlightState),
            highlightState: toHighlightString(highlightState),
            selectionState: selectionState === undefined ? undefined : toSelectionString(selectionState),
            candidateState: candidateState === undefined ? undefined : toSelectionString(candidateState),
            datum: datum.datum,
        });
        return markerView.styleItem(
            markerView.itemResult(result),
            layered,
            datum.datumIndex,
            ctx.isHighlight,
            highlightState,
            selectionState,
            candidateState
        );
    };

    protected updateDatumStyles(
        selection: Selection<RadarNodeDatum, _ModuleSupport.Marker<RadarNodeDatum>>,
        isHighlight: boolean
    ) {
        const { hideWithSize0 } = this;
        const { marker } = this.options;
        const { itemStyler } = marker;
        const ctx: RadarPassCtx = { marker, isHighlight, hideWithSize0 };

        if (itemStyler == null) {
            // No itemStyler: style is a pure function of (highlightState, selectionState).
            this.runMarkerStylePass<RadarPassCtx, RadarNodeDatum, AgSeriesMarkerStyle, RadarSeries<any, any>>(
                selection,
                isHighlight,
                ctx,
                {
                    compute: RadarSeries.computeNoStylerMarkerStyle,
                    apply: _ModuleSupport.Series.cachedStyle,
                }
            );
            return;
        }

        this.runMarkerStylePass<RadarPassCtx, RadarNodeDatum, void, RadarSeries<any, any>>(
            selection,
            isHighlight,
            ctx,
            {
                hoveredItemShadow: true,
                cacheable: false,
                compute: RadarSeries.computeNothing,
                apply: RadarSeries.applyStylerDatum,
            }
        );
    }

    protected override getSeriesGlows() {
        return [this.options.marker.glow];
    }

    protected updateMarkers(
        selection: Selection<RadarNodeDatum, _ModuleSupport.Marker<RadarNodeDatum>>,
        isHighlight: boolean,
        drawingMode: AgDrawingMode
    ) {
        const fillBBox = this.getShapeFillBBox();
        const { contextNodeData, hideWithSize0 } = this;
        if (!contextNodeData) {
            return;
        }

        const highlightedDatum = this.ctx.highlightManager.getActiveHighlight();

        drawingMode = this.getDrawingMode(isHighlight, drawingMode);

        // AG-8173 — hoisted out of the per-datum loop; see `maxMarkerStrokePickInflation`.
        const pickInflation = maxMarkerStrokePickInflation(contextNodeData.styles);
        const { shadow, glow } = this.options.marker;
        const inPlaceHide = this.getInPlaceHide(isHighlight);

        selection.each((node, datum) => {
            // datum.style is populated from resolved (ref-free) marker styles by the style passes.
            const highlightState = this.getHighlightState(highlightedDatum, isHighlight, datum.datumIndex);
            const style =
                (datum.style as NormalisedSeriesMarkerStyle | undefined) ?? contextNodeData.styles[highlightState];
            const hidden = this.applyMarkerStyle(style, node, datum.point, fillBBox, {
                hideWithSize0,
                pickInflation,
                shadow,
                glow,
                isHighlight,
                datumIndex: datum.datumIndex,
                highlightState,
                inPlaceHide,
            });

            node.drawingMode = hidden ? 'overlay' : drawingMode;
        });
    }

    private makeLabelStylerParams(): RequireOptional<AgRadarSeriesLabelFormatterParams> {
        const { angleKey, radiusKey, angleName, radiusName, legendItemName } = this.options;
        return { angleKey, radiusKey, angleName, radiusName, legendItemName };
    }

    protected updateLabels() {
        const { label } = this.options;
        const params = this.makeLabelStylerParams();
        const activeHighlight = this.ctx.highlightManager?.getActiveHighlight();
        const highlightData =
            activeHighlight?.series === this && activeHighlight?.datum
                ? [{ ...(activeHighlight as RadarNodeDatum) }]
                : [];

        this.labelSelection.update(this.nodeData).each((node, datum) => {
            const isHighlight = false;
            node.fillOpacity = this.getHighlightStyle(isHighlight, datum.datumIndex).opacity ?? 1;
            updateLabelNode(this, node, params, label, placedPolarLabel(datum.label), {
                isHighlight,
                activeHighlight,
            });
        });

        this.highlightLabelSelection.update(highlightData).each((node, datum) => {
            const isHighlight = true;
            node.fillOpacity = this.getHighlightStyle(isHighlight, datum.datumIndex).opacity ?? 1;
            updateLabelNode(this, node, params, label, placedPolarLabel(datum.label), {
                isHighlight,
                activeHighlight,
            });
        });
    }

    override getLabelData() {
        const { label } = this.options;
        if (!label.enabled) return [];
        const boxPadding = expandLabelBoxExtent(label);
        const style = { font: label, boxPadding, fit: resolveLabelFitDescriptors(label, boxPadding, false) };
        return polarLabelData(this.nodeData, style, this.centerX, this.centerY);
    }

    override updatePlacedLabelData(placed: PlacedLabel<unknown>[]) {
        writePlacedPolarLabels(this.nodeData, placed);
        this.updateLabels();
    }

    override getTooltipContent(datumIndex: number): _ModuleSupport.TooltipContent | undefined {
        const { id: seriesId, dataModel, processedData, axes, options } = this;
        const { angleKey, angleName, radiusKey, radiusName, legendItemName, tooltip, marker } = options;
        const angleAxis = axes[ChartAxisDirection.Angle];
        const radiusAxis = axes[ChartAxisDirection.Radius];

        if (!dataModel || !processedData || !angleAxis || !radiusAxis) return;

        const datum = processedData.dataSources.get(this.id)?.data[datumIndex];
        const angleValue = dataModel.resolveKeysById(this, `angleValue`, processedData)[datumIndex];
        const radiusValue = dataModel.resolveColumnById(this, `radiusValue`, processedData, 'mixed-numeric')[
            datumIndex
        ];

        const allowNullKeys = this.options.allowNullKeys ?? false;
        if (angleValue === undefined && !allowNullKeys) return; // eslint-disable-line sonarjs/different-types-comparison

        const activeStyle = this.markerItemStyle(
            this.markerView,
            marker,
            datumIndex,
            datum,
            false,
            this.getDatumStylerProperties(datum)
        );

        return this.formatTooltipWithContext(
            tooltip,
            {
                heading: this.getAxisValueText(
                    angleAxis,
                    'tooltip',
                    angleValue,
                    datum,
                    angleKey,
                    undefined,
                    allowNullKeys
                ),
                symbol: this.legendItemSymbol(),
                data: [
                    {
                        label: radiusName,
                        fallbackLabel: this.keyName(radiusKey),
                        value: this.getAxisValueText(radiusAxis, 'tooltip', radiusValue, datum, radiusKey, undefined),
                        missing: _ModuleSupport.isTooltipValueMissing(radiusValue),
                    },
                ],
            },
            {
                seriesId,
                datum,
                title: angleName,
                angleKey,
                radiusKey,
                angleName,
                radiusName,
                legendItemName,
                ...withoutCasts(activeStyle as RequireOptional<AgSeriesMarkerStyle>),
            }
        );
    }

    private legendItemSymbol(): _ModuleSupport.LegendSymbolOptions {
        const { stroke, strokeWidth, strokeOpacity, lineDash, marker } = this.getStyle(undefined);

        const markerStyle = {
            shape: marker.shape,
            enabled: marker.enabled || strokeWidth <= 0,
            fill: this.getMarkerFill() ?? marker.stroke ?? stroke ?? 'rgba(0, 0, 0, 0)',
            stroke: marker.stroke ?? stroke ?? 'rgba(0, 0, 0, 0)',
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

        const {
            id: seriesId,
            ctx: { legendManager },
            visible,
        } = this;

        const { radiusKey, radiusName, legendItemName, showInLegend } = this.options;

        return [
            {
                legendType: 'category',
                id: seriesId,
                itemId: radiusKey,
                seriesId,
                enabled: visible && (legendManager?.getItemEnabled({ seriesId, itemId: radiusKey }) ?? true),
                label: {
                    text: legendItemName ?? radiusName ?? this.keyName(radiusKey),
                },
                symbol: this.legendItemSymbol(),
                legendItemName,
                hideInLegend: showInLegend === false,
            },
        ];
    }

    protected override pickNodeClosestDatum(hitPoint: Point): _ModuleSupport.SeriesNodePickMatch | undefined {
        const { nodeData, centerX: cx, centerY: cy } = this;
        const { x, y } = hitPoint;
        const radius = this.radius;

        const distanceFromCenter = Math.hypot(x - cx, y - cy);
        if (distanceFromCenter > radius + this.maxChartMarkerSize) {
            return;
        }

        let minDistance = Infinity;
        let closestDatum: RadarNodeDatum | undefined;

        for (const datum of nodeData) {
            const { point: { x: datumX = Number.NaN, y: datumY = Number.NaN } = {} } = datum;
            if (Number.isNaN(datumX) || Number.isNaN(datumY)) {
                continue;
            }

            const distance = Math.hypot(hitPoint.x - datumX - cx, hitPoint.y - datumY - cy);
            if (distance < minDistance) {
                minDistance = distance;
                closestDatum = datum;
            }
        }

        if (closestDatum) {
            const distance = Math.max(minDistance - (closestDatum.point?.size ?? 0) / 2, 0);
            return { datum: closestDatum, distance, target: this.contentGroup };
        }
    }

    override computeLabelsBBox(_options: { hideWhenNecessary: boolean }, seriesRect: BBox) {
        this.maybeRefreshNodeData();
        if (!this.options.label.enabled) return null;
        const placed = this.ctx.labelManager.measureLabels(this, seriesRect);
        return polarLabelsBBox(placed, this.centerX, this.centerY);
    }

    protected getLineNode() {
        return this.lineSelection?.at(0);
    }

    protected beforePathAnimation() {
        this.updatePathNodes();
    }

    protected getPathNodesStyle() {
        const highlightDatum = this.ctx.highlightManager?.getActiveHighlight();
        const highlightState = this.getHighlightState(highlightDatum);
        const highlightStyle = this.getHighlightStyle(undefined, undefined, highlightState);
        const selectionState = this.getDataSelectionState(undefined);
        const selectionStyle = this.getSelectionStyle(undefined, selectionState);
        const stylerStyle = this.getStyle(highlightState);
        return mergeDefaults(selectionStyle, highlightStyle, stylerStyle);
    }

    protected abstract updatePathNodes(): void;

    protected getLinePoints(): RadarPathPoint[] {
        const { nodeData, resetInvalidToZero } = this;
        const { connectMissingData } = this.options;
        if (nodeData.length === 0) {
            return [];
        }

        const radiusAxis = this.axes[ChartAxisDirection.Radius];
        const angleAxis = this.axes[ChartAxisDirection.Angle];
        const reversedAngleAxis = angleAxis?.isReversed();
        const reversedRadiusAxis = radiusAxis?.isReversed();

        // For inverted radar area the inner line shape points must be anti-clockwise and the zero line points (outer
        // shape must be clockwise) to create a hole in the middle of the shape
        const data = reversedRadiusAxis && !reversedAngleAxis ? [...nodeData].reverse() : nodeData;
        const points: RadarPathPoint[] = [];
        let prevPointInvalid = false;
        let firstValid: RadarNodeDatum | undefined;

        for (const [index, datum] of data.entries()) {
            let { x, y } = datum.point;

            const isPointInvalid = Number.isNaN(x) || Number.isNaN(y);

            if (!isPointInvalid) {
                firstValid ??= datum;
            }

            if (isPointInvalid && !connectMissingData) {
                x = 0;
                y = 0;
            }

            const moveTo =
                index === 0 || (!resetInvalidToZero && !connectMissingData && (isPointInvalid || prevPointInvalid));

            points.push({ x, y, moveTo });

            prevPointInvalid = isPointInvalid;
        }

        if (firstValid !== undefined) {
            points.push({ x: firstValid.point.x, y: firstValid.point.y, moveTo: false });
        }

        return points;
    }

    protected animateSinglePath(pathNode: Path, points: RadarPathPoint[], ratio: number) {
        const { path } = pathNode;

        path.clear(true);

        const axisInnerRadius = this.getAxisInnerRadius();
        const radiusAxis = this.axes[ChartAxisDirection.Radius];
        const reversedRadiusAxis = radiusAxis?.isReversed();
        const radiusZero = reversedRadiusAxis
            ? this.radius + axisInnerRadius - radiusAxis?.scale.convert(0)
            : axisInnerRadius;

        for (const point of points) {
            const { x: x1, y: y1, arc, radius = 0, startAngle = 0, endAngle = 0, moveTo } = point;
            const angle = Math.atan2(y1, x1);
            const x0 = radiusZero * Math.cos(angle);
            const y0 = radiusZero * Math.sin(angle);
            const t = ratio;
            const x = x0 * (1 - t) + x1 * t;
            const y = y0 * (1 - t) + y1 * t;

            if (arc) {
                path.arc(x1, y1, radius, startAngle, endAngle);
            } else if (moveTo) {
                path.moveTo(x, y);
            } else {
                path.lineTo(x, y);
            }
        }

        pathNode.checkPathDirty();
    }

    protected animatePaths(ratio: number) {
        const linePoints = this.getLinePoints();
        const lineNode = this.getLineNode();
        if (!lineNode) return;
        this.animateSinglePath(lineNode, linePoints, ratio);
    }

    override animateEmptyUpdateReady() {
        const { itemSelection, labelSelection } = this;
        const { animationManager } = this.ctx;

        this.beforePathAnimation();

        animationManager.animate({
            id: `${this.id}_'path`,
            groupId: this.id,
            from: 0,
            to: 1,
            phase: 'initial',
            collapsable: false,
            onUpdate: (ratio) => this.animatePaths(ratio),
            onStop: () => this.animatePaths(1),
        });

        markerFadeInAnimation(this, animationManager, 'added', this.getAnimationDrawingModes(), itemSelection);
        seriesLabelFadeInAnimation(this, 'labels', animationManager, labelSelection, this.highlightLabelSelection);
    }

    override animateWaitingUpdateReady(data: _ModuleSupport.PolarAnimationData) {
        super.animateWaitingUpdateReady(data);
        this.resetPaths();
    }

    override animateReadyResize(data: _ModuleSupport.PolarAnimationData) {
        super.animateReadyResize(data);
        this.resetPaths();
    }

    protected resetPaths(): ResolvedRadarStyle<TStyle> | undefined {
        const lineNode = this.getLineNode();

        if (lineNode) {
            const { path: linePath } = lineNode;
            const linePoints = this.getLinePoints();
            const stylerStyle = this.getStyle(undefined);

            lineNode.fill = undefined;
            lineNode.stroke = stylerStyle.stroke;
            lineNode.strokeWidth = stylerStyle.strokeWidth;
            lineNode.strokeOpacity = stylerStyle.strokeOpacity;

            lineNode.lineDash = stylerStyle.lineDash;
            lineNode.lineDashOffset = stylerStyle.lineDashOffset;

            linePath.clear(true);

            for (const { x, y, moveTo } of linePoints) {
                if (moveTo) {
                    linePath.moveTo(x, y);
                } else {
                    linePath.lineTo(x, y);
                }
            }

            lineNode.checkPathDirty();
            // return `getStyle` return so that RadarLineSeries does not need to call `getStyle` twice (once for the
            // lineNode, and once of the areaNode).
            return stylerStyle;
        }
    }

    protected abstract makeStylerParams(
        highlightStateEnum: _ModuleSupport.HighlightState | undefined,
        selectionStateEnum: _ModuleSupport.SelectionState | undefined,
        candidateStateEnum: _ModuleSupport.SelectionState | undefined
    ): CallbackParam<NonNullable<TOptions['styler']>>;

    private stylerSources(highlightState: _ModuleSupport.HighlightState | undefined) {
        return this.markerView.styler(
            highlightState ?? _ModuleSupport.HighlightState.None,
            this.getDataSelectionState(undefined),
            this.getDataCandidacyState(undefined)
        );
    }

    /** The series `styler` result in a state, resolved at the series options. */
    protected stylerResult(highlightState: _ModuleSupport.HighlightState | undefined): StylerResult<TStyle> {
        // The resolved result is untyped, so convert back to TStyle.
        return (this.stylerSources(highlightState)?.result ?? {}) as StylerResult<TStyle>;
    }

    /**
     * The marker style in a state, before state styles: the keys the series styler returned, then any an item
     * derived, then those the series styler derived, then the marker options, then the line's options.
     */
    protected markerStyle(
        highlightState: _ModuleSupport.HighlightState | undefined,
        dependents?: PlainObject
    ): Required<NormalisedSeriesMarkerStyle> {
        const { marker, lineDash, lineDashOffset, stroke, strokeOpacity, strokeWidth } = this.options;
        const sources = this.stylerSources(highlightState);
        const styled: Partial<NormalisedSeriesMarkerStyle> = sources?.overrides ?? {};
        const derived: Partial<NormalisedSeriesMarkerStyle> | undefined = sources?.dependents;
        const own = <K extends keyof NormalisedSeriesMarkerStyle>(key: K) =>
            styled[key] ?? dependents?.[key] ?? derived?.[key] ?? marker[key];
        return {
            fill: own('fill') ?? 'transparent',
            fillOpacity: own('fillOpacity'),
            shape: own('shape'),
            size: own('size'),
            lineDash: own('lineDash') ?? lineDash,
            lineDashOffset: own('lineDashOffset') ?? lineDashOffset,
            stroke: own('stroke') ?? stroke,
            strokeOpacity: own('strokeOpacity') ?? strokeOpacity,
            strokeWidth: own('strokeWidth') ?? strokeWidth,
        };
    }

    protected readonly markerView = this.createMarkerView();

    private createMarkerView() {
        const series = this;
        return this.ctx.optionsGraphService.markerStyleView({
            get options() {
                return series.options;
            },
            get optionsPath() {
                return ['series', `${series.declarationOrder}`, 'marker'];
            },
            get styleOptions() {
                return series.options.marker as PlainObject;
            },
            stylerPath: ['marker'],
            baseStyle: (highlightState, _selectionState, _candidateState, _applyStyler, dependents) =>
                series.markerStyle(highlightState, dependents),
            stylerParams: (highlightState, selectionState, candidateState) =>
                series.makeStylerParams(highlightState, selectionState, candidateState),
            series,
        });
    }

    abstract getStyle(highlightState: _ModuleSupport.HighlightState | undefined): ResolvedRadarStyle<TStyle>;

    public getFormattedMarkerStyle(datum: RadarNodeDatum) {
        return this.markerItemStyle(
            this.markerView,
            this.options.marker,
            datum.datumIndex,
            datum.datum,
            true,
            this.getDatumStylerProperties(datum.datum),
            { size: datum.point.size }
        );
    }

    protected override computeFocusBounds(opts: _ModuleSupport.PickFocusInputs): BBox | undefined {
        return computeMarkerFocusBounds(this, opts);
    }

    protected override hasItemStylers(): boolean {
        const { styler, marker, label } = this.options;
        return this.isSelectionEnabled() || styler != null || marker.itemStyler != null || label.itemStyler != null;
    }
}
