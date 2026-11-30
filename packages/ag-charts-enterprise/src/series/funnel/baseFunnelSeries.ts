import {
    type AgConeFunnelSeriesLabelPlacement,
    type AgFunnelSeriesLabelFormatterParams,
    type AgFunnelSeriesLabelPlacement,
    type AgFunnelSeriesStyle,
    _ModuleSupport,
} from 'ag-charts-community';
import type {
    BBox,
    BoxBounds,
    DomainWithMetadata,
    DynamicContext,
    FillStrokeMorph,
    ItemLabelInsets,
    LabelFit,
    Normalised,
    NormalisedBaseFunnelSeriesOwnOptions,
    NormalisedChartLabelPlacementStyleOptions,
    NormalisedDropShadowOptions,
    NormalisedLineDash,
    NormalisedTextOrSegments,
    PlacedLabel,
    Point,
    PointLabelDatum,
    PositionedCandidateResolver,
    RequireOptional,
    Text,
} from 'ag-charts-core';
import {
    ChartAxisDirection,
    DrawnItemStyles,
    Group,
    PointerEvents,
    Selection,
    SeriesZIndexMap,
    applyBarLabelOrientation,
    applyPlacedBarLabelVisibility,
    barLabelPropsRouteThroughEngine,
    barLabelRoutesThroughEngine,
    buildBarPositionedLabelDatum,
    cycledValue,
    maxValue,
    measureLabelText,
    resolveLabelFit,
} from 'ag-charts-core';
import type { AgNumericValue, PaddingOptions } from 'ag-charts-types';

import { FunnelConnector } from './funnelConnector';
import type { PlacementAxes } from './funnelLabelPlacement';
import { prepareConnectorAnimationFunctions, resetConnectorSelectionsFn } from './funnelUtil';

const {
    barLabelObstaclesFor,
    barLabelDataContext,
    SeriesNodePickMode,
    valueProperty,
    keyProperty,
    updateLabelNode,
    buildBarLabelCandidates,
    createBarCandidateStyleResolver,
    createBarPositionedCandidateResolver,
    resolveBarLabelCandidate,
    expandPlacementLabelBoxExtent,
    fitLabelToContainerAutoSize,
    SMALLEST_KEY_INTERVAL,
    LARGEST_KEY_INTERVAL,
    diff,
    fixNumericExtent,
    seriesLabelFadeInAnimation,
    resetMotion,
    resetLabelFn,
    animationValidation,
    computeBarFocusBounds,
    motion,
    checkCrisp,
    createDatumId,
    getItemId,
} = _ModuleSupport;

/** The placement vocabularies of the funnel family; each series uses one of them. */
export type FunnelLabelPlacement = AgFunnelSeriesLabelPlacement | AgConeFunnelSeriesLabelPlacement;

export type Bounds = {
    x: number;
    y: number;
    width: number;
    height: number;
};

type NormalisedFunnelSeriesStyle = Normalised<AgFunnelSeriesStyle, never, FillStrokeMorph & NormalisedLineDash>;

/** `Rect` scales oversized radii down to fit the shape, so mirror that clamp to match what is drawn. */
function renderedCornerRadius(cornerRadius: number, { width, height }: Bounds) {
    if (cornerRadius <= 0) return 0;
    return Math.min(cornerRadius, width / 2, height / 2);
}

export type FunnelNodeLabelDatum = Point & {
    datumIndex: number;
    text: NormalisedTextOrSegments;
    /** Text the placement engine fitted to its chosen candidate; rendered in place of `text` when set. */
    fittedText?: NormalisedTextOrSegments;
    /** Reduced font size the text was fitted at; `undefined` when it renders at the configured size. */
    fittedFontSize?: number;
    textAlign: CanvasTextAlign;
    textBaseline: CanvasTextBaseline;
    /** Always upright: these series expose no label orientation. */
    rotation: number;
    /** Flush offset written by the placement engine to keep a label inside its region. */
    offsetX?: number;
    offsetY?: number;
    region?: BoxBounds;
    /** Public resolved placement, coarsened to select the placement styles where a series has them. */
    placement?: FunnelLabelPlacement;
    /** Pre-positioned cascade candidates, present only when the label routes through the engine. */
    candidates?: readonly _ModuleSupport.BarPositionedCandidate<FunnelLabelPlacement>[];
    /** Own bar rect, so a positioned candidate avoids neighbouring bars but never its own. */
    ownBox?: BoxBounds;
    /** Engine-routed label the placement engine dropped (no candidate fit); rendered invisible. */
    hidden?: boolean;
    datum: any;
    series: _ModuleSupport.CartesianSeriesNodeDatum['series'];
    visible: boolean;
};

/**
 * Everything a funnel-family label needs that is invariant across the datums of one node-data pass:
 * the resolved placement lists, the axis flags they are positioned against, and the fit inputs.
 */
export interface FunnelLabelContext {
    /** Bar-vocabulary placements, index-parallel with {@link reportedPlacements}. */
    placements: readonly _ModuleSupport.BarLabelPlacement[];
    /** The public placement values the label datum and `itemStyler` report. */
    reportedPlacements: readonly FunnelLabelPlacement[];
    /** The bar axis flags each placement is positioned against, index-parallel with {@link placements}. */
    axes: readonly PlacementAxes[];
    /** Cross-axis extent for the inside regions of a divider with no thickness of its own. */
    insideCrossRegion?: BoxBounds;
    routesThroughEngine: boolean;
    plotRegion?: BoxBounds;
    labelFit?: LabelFit;
    boxPadding: Required<PaddingOptions>;
    yDomain: any[];
}

export interface FunnelNodeDatum extends _ModuleSupport.CartesianSeriesNodeDatum, Readonly<Point> {
    readonly index: number;
    readonly width: number;
    readonly height: number;
    readonly label: FunnelNodeLabelDatum | undefined;
    readonly visible: boolean;

    // Required for types
    readonly crisp: boolean;
    readonly opacity?: number;
    readonly clipBBox?: BBox;
}

interface FunnelConnectorDatum {
    readonly datum: FunnelNodeDatum;
    readonly datumIndex: number;
    readonly x0: number;
    readonly y0: number;
    readonly x1: number;
    readonly y1: number;
    readonly x2: number;
    readonly y2: number;
    readonly x3: number;
    readonly y3: number;
    readonly opacity: number;
    readonly startCornerRadius: number;
    readonly endCornerRadius: number;
}

interface FunnelContext extends _ModuleSupport.AbstractBarSeriesNodeDataContext<FunnelNodeDatum, FunnelNodeLabelDatum> {
    connectorData: FunnelConnectorDatum[];
}

/**
 * Base type interface for funnel series types.
 * Constrains datum, label and context types while leaving node and options open for subclasses.
 */
export interface BaseFunnelSeriesTypes extends _ModuleSupport.AbstractBarSeriesTypes {
    readonly node: _ModuleSupport.QuadtreeCompatibleNode<FunnelNodeDatum>;
    readonly options: NormalisedBaseFunnelSeriesOwnOptions;
    readonly datum: FunnelNodeDatum;
    readonly label: FunnelNodeLabelDatum;
    readonly context: FunnelContext;
}

export interface FunnelAnimationData<
    TNode extends _ModuleSupport.QuadtreeCompatibleNode<FunnelNodeDatum>,
> extends _ModuleSupport.CartesianAnimationData<FunnelNodeDatum, TNode, FunnelNodeLabelDatum, FunnelContext> {}

export abstract class BaseFunnelSeries<
    TTypes extends BaseFunnelSeriesTypes,
> extends _ModuleSupport.AbstractBarSeries<TTypes> {
    override createNodeParams(datum: FunnelNodeDatum) {
        return {
            ...super.createNodeParams(datum),
            xKey: this.options.stageKey,
            yKey: this.options.valueKey,
        };
    }

    /** A legend highlight of a stage has an index but no datum, and nothing to draw on the highlight layer. */
    protected override getRedrawnDatumIndex(highlightedDatum: _ModuleSupport.HighlightNodeDatum | undefined) {
        return highlightedDatum?.datum == null ? undefined : super.getRedrawnDatumIndex(highlightedDatum);
    }

    /** The themed style of one stage, as the base every highlight, selection and styler layer merges onto. */
    protected itemStyle(datumIndex: number): Required<NormalisedFunnelSeriesStyle> & { opacity: number } {
        const { fills, strokes, fillOpacity, strokeWidth, strokeOpacity, lineDash, lineDashOffset } = this.options;
        return {
            fill: cycledValue(fills, datumIndex),
            fillOpacity,
            stroke: cycledValue(strokes, datumIndex),
            strokeWidth,
            strokeOpacity,
            lineDash,
            lineDashOffset,
            opacity: 1,
        };
    }

    protected readonly connectorNodeGroup = this.contentGroup.appendChild(
        new Group({
            name: `${this.id}-series-connectorNodes`,
            zIndex: SeriesZIndexMap.BACKGROUND,
            batchShadows: 'shared',
        })
    );
    protected connectorSelection = Selection.select<FunnelConnector<FunnelConnectorDatum>>(
        this.connectorNodeGroup,
        () => this.connectionFactory()
    );

    override get pickModeAxis() {
        return 'main-category' as const;
    }

    constructor({
        moduleCtx,
        animationResetFns,
    }: {
        moduleCtx: DynamicContext<_ModuleSupport.ChartRegistry>;
        animationResetFns: {
            datum: (
                node: _ModuleSupport.NodeOf<TTypes>,
                datum: FunnelNodeDatum
            ) => _ModuleSupport.AnimationValue & Partial<_ModuleSupport.NodeOf<TTypes>>;
        };
    }) {
        super({
            moduleCtx,
            pickModes: [SeriesNodePickMode.AXIS_ALIGNED, SeriesNodePickMode.EXACT_SHAPE_MATCH],
            propertyKeys: {
                x: ['stageKey'],
                y: ['valueKey'],
            },
            propertyNames: {
                x: [],
                y: [],
            },
            categoryKey: 'xValue',
            datumSelectionGarbageCollection: false,
            animationResetFns: {
                datum: animationResetFns.datum,
                label: resetLabelFn,
            },
        });

        this.connectorNodeGroup.pointerEvents = PointerEvents.None;
    }

    override setZIndex(zIndex: number): boolean {
        super.setZIndex(zIndex);

        this.connectorNodeGroup.zIndex = [SeriesZIndexMap.BACKGROUND, zIndex];

        return true;
    }

    protected override isVertical(): boolean {
        return !super.isVertical();
    }

    protected abstract connectorEnabled(): boolean;

    protected connectorShadow(): NormalisedDropShadowOptions | undefined {
        return undefined;
    }

    protected connectorGlow(): NormalisedDropShadowOptions | undefined {
        return undefined;
    }

    /** Radius of the segment corners the drop-off connectors have to butt up against. */
    protected connectorCornerRadius(): number {
        return 0;
    }

    protected abstract connectorStyle(index: number): RequireOptional<AgFunnelSeriesStyle> & { opacity: number };

    private connectionFactory() {
        const connector = new FunnelConnector<FunnelConnectorDatum>();
        // Silhouette casts both the fill and the stroke, so stroke-only connectors still cast.
        connector.shadowMode = 'silhouette';
        return connector;
    }

    override getKeyAxis(direction: ChartAxisDirection): string | undefined {
        // Do not flip series axis keys for funnel series
        if (direction === ChartAxisDirection.X) return this.options.xKeyAxis;
        if (direction === ChartAxisDirection.Y) return this.options.yKeyAxis;
    }

    override async processData(dataController: _ModuleSupport.DataController) {
        const { stageKey, valueKey } = this.options;
        const { visible, id: seriesId } = this;

        const validation = (_value: unknown, _datum: unknown, index: number) =>
            visible && (this.ctx.legendManager?.getItemEnabled({ seriesId, itemId: index }) ?? true);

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

        const visibleProps = this.visible ? {} : { forceValue: 0 };
        const allowNullKey = this.options.allowNullKeys ?? false;
        const { processedData } = await this.requestDataModel<any, any, true>(dataController, this.data, {
            props: [
                keyProperty(stageKey, xScaleType, { id: 'xValue', allowNullKey }),
                valueProperty(valueKey, yScaleType, { id: `yValue`, ...visibleProps, validation, invalidValue: 0 }),
                ...(isContinuousX ? [SMALLEST_KEY_INTERVAL, LARGEST_KEY_INTERVAL] : []),
                ...extraProps,
            ],
            groupByKeys: false,
        });

        this.smallestDataInterval = processedData.reduced?.smallestKeyInterval;
        this.largestDataInterval = processedData.reduced?.largestKeyInterval;

        this.animationState.transition('updateData');
    }

    override getSeriesDomain(direction: ChartAxisDirection): DomainWithMetadata<any> {
        const {
            processedData,
            dataModel,
            id: seriesId,
            ctx: { legendManager },
        } = this;
        if (!processedData || !dataModel) return { domain: [] };

        const {
            keys: [keys],
        } = processedData.domain;

        if (direction === this.getCategoryDirection()) {
            const keyDef = dataModel.resolveProcessedDataDefById(this, `xValue`);
            if (keyDef?.def.type === 'key' && keyDef?.def.valueType === 'category') {
                if (!this.hasData) return { domain: [] };
                const domain = keys.filter(
                    (_key, index) => legendManager?.getItemEnabled({ seriesId, itemId: index }) ?? true
                );
                const sortMetadata = dataModel.getKeySortMetadata(this, 'xValue', processedData);
                return { domain, sortMetadata };
            }
            return { domain: this.padBandExtent(keys) };
        } else {
            const yExtent = this.domainForClippedRange(direction, ['yValue'], 'xValue');
            // maxValue preserves an exact bigint; Math.max throws on bigint operands.
            let maxExtent: AgNumericValue = -Infinity;
            for (const v of yExtent) maxExtent = maxValue(maxExtent, v);
            const fixedYExtent = [-maxExtent, maxExtent];
            return { domain: fixNumericExtent(fixedYExtent) };
        }
    }

    override getSeriesRange(_direction: ChartAxisDirection, _visibleRange: [any, any]): [number, number] {
        return [Number.NaN, Number.NaN];
    }

    override createNodeData() {
        const {
            hasData,
            data,
            dataModel,
            processedData,
            id: seriesId,
            ctx: { legendManager },
        } = this;
        const xAxis = this.getCategoryAxis();
        const yAxis = this.getValueAxis();

        if (!(hasData && data && xAxis && yAxis && dataModel && processedData?.type === 'ungrouped')) {
            return;
        }

        const xScale = xAxis.scale;
        const yScale = yAxis.scale;

        const barAlongX = this.getBarDirection() === ChartAxisDirection.X;
        const { stageKey, valueKey } = this.options;

        const itemId = `${valueKey}`;

        const context: FunnelContext = {
            itemId,
            nodeData: [],
            labelData: [],
            connectorData: [],
            scales: this.calculateScaling(),
            groupScale: this.getScaling(this.ctx.seriesStateManager.getGroupScale(this)!),
            visible: this.visible,
        };

        const isVisible = this.visible;
        if (!isVisible) return context;

        const xValues = dataModel.resolveKeysById(this, 'xValue', processedData);
        const yValues = dataModel.resolveColumnById(this, `yValue`, processedData, 'mixed-numeric');

        const { groupOffset, barOffset, barWidth } = this.getBarDimensions();

        const crisp = checkCrisp(
            xAxis?.scale,
            xAxis?.visibleRange,
            this.smallestDataInterval,
            this.largestDataInterval
        );

        const labelContext = this.createLabelContext(barAlongX);

        interface ConnectorConfig {
            itemId: string;
            rect: Bounds;
            nodeDatum: FunnelNodeDatum;
            datumIndex: number;
        }
        let previousConnection: ConnectorConfig | undefined;
        const rawData = processedData.dataSources.get(this.id)?.data ?? [];
        for (const [datumIndex, datum] of rawData.entries()) {
            const visible = isVisible && (legendManager?.getItemEnabled({ seriesId, itemId: datumIndex }) ?? true);

            const xDatum = xValues[datumIndex];
            // sonarjs/different-types-comparison: array access can return undefined if index is out of bounds
            if (xDatum === undefined && !this.options.allowNullKeys) continue; // eslint-disable-line sonarjs/different-types-comparison

            const xConverted = xScale.convert(xDatum);
            if (!Number.isFinite(xConverted)) continue;
            const x = xConverted + groupOffset + barOffset;

            const yDatum = yValues[datumIndex];
            const yNegative = Math.round(yScale.convert(-yDatum));
            const yPositive = Math.round(yScale.convert(yDatum));

            const style = this.getItemStyle({ datum, datumIndex }, false);

            const barHeight = Math.max(style.strokeWidth ?? 0, Math.abs(yPositive - yNegative));

            const rect: Bounds = {
                x: barAlongX ? Math.min(yPositive, yNegative) : x,
                y: barAlongX ? x : Math.min(yPositive, yNegative),
                width: barAlongX ? barHeight : barWidth,
                height: barAlongX ? barWidth : barHeight,
            };

            const nodeMidPoint = {
                x: rect.x + rect.width / 2,
                y: rect.y + rect.height / 2,
            };

            const labelData: FunnelNodeDatum['label'] = this.createFunnelLabelDatum({
                labelContext,
                datumIndex,
                rect,
                yDatum,
                datum,
                visible,
            });

            const nodeDatum: FunnelNodeDatum = {
                index: datumIndex,
                series: this,
                datum,
                datumIndex,
                xValue: xDatum,
                yValue: yDatum,
                xKey: stageKey,
                yKey: valueKey,
                x: rect.x,
                y: rect.y,
                width: rect.width,
                height: rect.height,
                midPoint: nodeMidPoint,
                crisp,
                label: labelData,
                visible,
            };

            context.nodeData.push(nodeDatum);

            if (labelData != null) {
                context.labelData.push(labelData);
            }

            if (previousConnection != null) {
                const prevRect = previousConnection.rect;
                const startNodeDatum = previousConnection.nodeDatum;
                const startDatumIndex = previousConnection.datumIndex;
                const startCornerRadius = renderedCornerRadius(this.connectorCornerRadius(), prevRect);
                const endCornerRadius = renderedCornerRadius(this.connectorCornerRadius(), rect);
                if (barAlongX) {
                    context.connectorData.push({
                        datum: startNodeDatum,
                        datumIndex: startDatumIndex,
                        x0: prevRect.x,
                        y0: prevRect.y + prevRect.height,
                        x1: prevRect.x + prevRect.width,
                        y1: prevRect.y + prevRect.height,
                        x2: rect.x + rect.width,
                        y2: rect.y,
                        x3: rect.x,
                        y3: rect.y,
                        opacity: 1,
                        startCornerRadius,
                        endCornerRadius,
                    });
                } else {
                    context.connectorData.push({
                        datum: startNodeDatum,
                        datumIndex: startDatumIndex,
                        x0: prevRect.x + prevRect.width,
                        y0: prevRect.y,
                        x1: rect.x,
                        y1: rect.y,
                        x2: rect.x,
                        y2: rect.y + rect.height,
                        x3: prevRect.x + prevRect.width,
                        y3: prevRect.y + prevRect.height,
                        opacity: 1,
                        startCornerRadius,
                        endCornerRadius,
                    });
                }
            }

            if (visible) {
                previousConnection = {
                    itemId,
                    rect,
                    nodeDatum,
                    datumIndex: datumIndex,
                };
            }
        }

        return context;
    }

    protected resolveItemId(datum: unknown, datumIndex: number) {
        return getItemId({ series: this, datum, datumIndex }, this.data);
    }

    protected abstract getItemStyle(
        _: Partial<FunnelNodeDatum>,
        _isHighlight: boolean
    ): RequireOptional<AgFunnelSeriesStyle>;

    /** The placement a label falls back to when none resolves, in this series' own vocabulary. */
    protected abstract defaultLabelPlacement(): FunnelLabelPlacement;

    /** Maps this series' placement vocabulary onto the bar candidates it is positioned by. */
    protected abstract resolveLabelPlacements(barAlongX: boolean): {
        placements: readonly _ModuleSupport.BarLabelPlacement[];
        reportedPlacements: readonly FunnelLabelPlacement[];
        axes: readonly PlacementAxes[];
        insideCrossRegion?: BoxBounds;
    };

    /** How a stage holds its inside labels in, for a state's stroke to re-fit them; `undefined` where a series has none. */
    protected labelItemInsets(_datumIndex: number): ItemLabelInsets | undefined {
        return undefined;
    }

    /** The `inset` of {@link labelItemInsets} alone. */
    protected labelItemInset(_datumIndex: number): number {
        return 0;
    }

    /** The style each layer last drew its stages in, by datum index. */
    protected readonly drawnItemStyles = new DrawnItemStyles<{ stroke?: unknown; strokeWidth?: number }>();

    drawnItemStroke(datum: FunnelNodeLabelDatum, isHighlight: boolean) {
        return this.drawnItemStyles.get(isHighlight, datum.datumIndex);
    }

    /** The placement-style overrides for a resolved placement; `undefined` where a series has none. */
    protected labelPlacementStyle(
        _placement: FunnelLabelPlacement | undefined
    ): NormalisedChartLabelPlacementStyleOptions | undefined {
        return undefined;
    }

    private labelStylerParams(): RequireOptional<AgFunnelSeriesLabelFormatterParams> {
        return { stageKey: this.options.stageKey, valueKey: this.options.valueKey };
    }

    private createLabelContext(barAlongX: boolean): FunnelLabelContext {
        const { label } = this.options;
        const { placements, reportedPlacements, axes, insideCrossRegion } = this.resolveLabelPlacements(barAlongX);
        const boxPadding = expandPlacementLabelBoxExtent(label);
        const labelFit = resolveLabelFit(label, !label.collision.alwaysShow);
        return {
            placements,
            reportedPlacements,
            axes,
            insideCrossRegion,
            routesThroughEngine: barLabelRoutesThroughEngine(
                undefined,
                label.placement,
                label.collision.alwaysShow,
                labelFit
            ),
            plotRegion: this.resolveLabelPlotRegion(label.collision),
            labelFit,
            boxPadding,
            yDomain: this.getSeriesDomain(ChartAxisDirection.Y).domain,
        };
    }

    private createFunnelLabelDatum({
        labelContext,
        datumIndex,
        rect,
        yDatum,
        datum,
        visible,
    }: {
        labelContext: FunnelLabelContext;
        datumIndex: number;
        rect: Bounds;
        yDatum: AgNumericValue;
        datum: any;
        visible: boolean;
    }): FunnelNodeLabelDatum | undefined {
        const { stageKey, valueKey, label } = this.options;

        if (!label.enabled) return;

        const text = this.getLabelText<AgFunnelSeriesLabelFormatterParams>(
            yDatum,
            datum,
            valueKey,
            'y',
            labelContext.yDomain,
            this.options.label,
            { itemId: this.resolveItemId(datum, datumIndex), value: yDatum, datum, stageKey, valueKey }
        );

        const labelDatum: FunnelNodeLabelDatum = {
            x: 0,
            y: 0,
            rotation: 0,
            offsetX: 0,
            offsetY: 0,
            textAlign: 'center',
            textBaseline: 'middle',
            text,
            ownBox: rect,
            hidden: false,
            datum,
            datumIndex,
            series: this,
            visible,
        };

        const measured = measureLabelText(text, label);
        const itemInset = this.labelItemInset(datumIndex);
        const candidates = labelContext.placements.flatMap((placement, index) =>
            buildBarLabelCandidates<AgFunnelSeriesLabelFormatterParams, FunnelLabelPlacement>({
                ...labelContext.axes[index],
                placements: [placement],
                reportedPlacements: [labelContext.reportedPlacements[index]],
                orientations: ['horizontal'],
                spacing: label.spacing,
                label,
                textWidth: measured.width,
                textHeight: measured.height,
                rect,
                insideCrossRegion: labelContext.insideCrossRegion,
                hideable: !label.collision.alwaysShow,
                plotRegion: labelContext.plotRegion,
                fitted: labelContext.labelFit != null,
                itemPadding: itemInset,
                text,
            })
        );

        // The engine picks the first candidate that fits; the first is baked so rendering is correct even
        // when the label never routes through the engine. A routed label is restyled per candidate by the
        // engine, so only a label that stops here resolves its style now.
        const [built] = candidates;
        const first =
            built == null || labelContext.routesThroughEngine
                ? built
                : resolveBarLabelCandidate(
                      built,
                      labelDatum,
                      createBarCandidateStyleResolver(
                          this,
                          label,
                          this.labelStylerParams(),
                          undefined,
                          () => built.placement
                      )
                  );
        if (first != null) {
            labelDatum.x = first.anchor.x;
            labelDatum.y = first.anchor.y;
            labelDatum.textAlign = first.anchor.textAlign;
            labelDatum.textBaseline = first.anchor.textBaseline;
            labelDatum.region = first.region;
            labelDatum.placement = first.placement;
        }

        if (labelContext.routesThroughEngine) {
            labelDatum.candidates = candidates;
        } else {
            // Nothing re-fits this label later, so bound its text to the region it was baked into.
            const fitted = fitLabelToContainerAutoSize(text, labelContext.labelFit, label, first?.fitTo?.container);
            labelDatum.fittedText = fitted.text;
            labelDatum.fittedFontSize = fitted.fontSize;
        }

        return labelDatum;
    }

    protected override updateNodes(seriesHighlighted: boolean, nodeRefresh: boolean) {
        // Only new node data changes which stages exist; a highlight change redraws just the stages it restyles.
        if (nodeRefresh) this.drawnItemStyles.layer(false).clear();
        super.updateNodes(seriesHighlighted, nodeRefresh);

        const { connectorSelection } = this;
        const connectorData = this.contextNodeData?.connectorData ?? [];
        this.connectorSelection = this.updateConnectorSelection({ connectorSelection, connectorData });
        this.updateConnectorNodes({ connectorSelection });
    }

    protected override updateDatumSelection(opts: {
        nodeData: FunnelNodeDatum[];
        datumSelection: Selection<FunnelNodeDatum, _ModuleSupport.NodeOf<TTypes>>;
    }) {
        const { nodeData, datumSelection } = opts;
        const data = nodeData ?? [];
        return datumSelection.update(data, undefined, (datum) => this.getDatumId(datum));
    }

    private updateConnectorSelection(opts: {
        connectorData: FunnelConnectorDatum[];
        connectorSelection: Selection<FunnelConnectorDatum, FunnelConnector<FunnelConnectorDatum>>;
    }) {
        const { connectorData, connectorSelection } = opts;
        return connectorSelection.update(this.connectorEnabled() ? connectorData : [], undefined, (connector) =>
            this.getDatumId(connector.datum)
        );
    }

    private updateConnectorNodes(opts: {
        connectorSelection: Selection<FunnelConnectorDatum, FunnelConnector<FunnelConnectorDatum>>;
    }) {
        const fillBBox = this.getShapeFillBBox();
        const barAlongX = this.getBarDirection() === ChartAxisDirection.X;
        const shadow = this.connectorShadow();
        const glow = this.connectorGlow();

        opts.connectorSelection.each((connector, datum) => {
            // Colour refs are resolved during theme-merge, so the style is already normalised by render.
            const { fill, fillOpacity, stroke, strokeOpacity, strokeWidth, lineDash, lineDashOffset } =
                this.connectorStyle(datum.datumIndex) as RequireOptional<NormalisedFunnelSeriesStyle> & {
                    opacity: number;
                };

            connector.setProperties(resetConnectorSelectionsFn(connector, datum));

            connector.capsAlongX = barAlongX;
            connector.startCornerRadius = datum.startCornerRadius;
            connector.endCornerRadius = datum.endCornerRadius;
            connector.fillShadow = shadow;
            connector.fillGlow = glow;

            connector.setStyleProperties(
                {
                    fill,
                    stroke,
                    fillOpacity,
                    strokeOpacity,
                    strokeWidth,
                    lineDash,
                    lineDashOffset,
                },
                fillBBox
            );
        });
    }

    protected override updateLabelSelection(opts: {
        labelData: FunnelNodeLabelDatum[];
        labelSelection: FunnelAnimationData<_ModuleSupport.NodeOf<TTypes>>['labelSelection'];
    }) {
        const labelData = this.options.label.enabled ? opts.labelData : [];
        return opts.labelSelection.update(labelData, (text) => {
            text.pointerEvents = PointerEvents.None;
        });
    }

    protected updateLabelNodes(opts: {
        labelSelection: Selection<FunnelNodeLabelDatum, Text<FunnelNodeLabelDatum>>;
        isHighlight?: boolean;
    }) {
        const params = this.labelStylerParams();
        const activeHighlight = this.ctx.highlightManager?.getActiveHighlight();
        const { isHighlight = false, labelSelection } = opts;
        labelSelection.each((textNode, datum) => {
            if (datum.hidden) {
                textNode.visible = false;
                return;
            }
            const highlightStyle = this.getHighlightStyle(isHighlight, datum.datumIndex);
            textNode.visible = datum.visible || isHighlight;
            textNode.fillOpacity = highlightStyle.opacity ?? 1;
            textNode.opacity = highlightStyle.opacity ?? 1;
            updateLabelNode(
                this,
                textNode,
                params,
                this.options.label,
                datum,
                { isHighlight, activeHighlight },
                undefined,
                this.labelPlacementStyle(datum.placement),
                { placement: datum.placement, orientation: 'horizontal' }
            );
        });
    }

    getLabelObstacles() {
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
        const { label } = this.options;
        if (!this.usesPlacedLabels || !label.enabled) return [];
        const { alwaysShow, avoid, threshold, measureBox, fitFor } = barLabelDataContext(label);
        const data: PointLabelDatum[] = [];
        for (const labelDatum of this.contextNodeData?.labelData ?? []) {
            if (labelDatum.text === '' || labelDatum.candidates == null) continue;
            // Every label here cascades, so the engine resolves its styled box per candidate.
            const size = measureBox(labelDatum.text);
            data.push(
                buildBarPositionedLabelDatum(
                    labelDatum.text,
                    size.width,
                    size.height,
                    labelDatum.candidates,
                    labelDatum,
                    labelDatum.ownBox ?? { x: labelDatum.x, y: labelDatum.y, width: 0, height: 0 },
                    alwaysShow,
                    avoid,
                    threshold,
                    fitFor(labelDatum.text),
                    labelDatum,
                    labelDatum.datumIndex
                )
            );
        }
        return data;
    }

    override getLabelCandidateResolver(): PositionedCandidateResolver | undefined {
        const params = this.labelStylerParams();
        return createBarPositionedCandidateResolver(this, this.options.label, () => params);
    }

    override updatePlacedLabelData(placed: PlacedLabel<FunnelNodeLabelDatum>[]) {
        applyBarLabelOrientation<FunnelNodeLabelDatum>(
            placed,
            this.restylesItemStrokes()
                ? ({ styleDatum }) => styleDatum && this.labelItemInsets(styleDatum.datumIndex)
                : undefined
        );
        applyPlacedBarLabelVisibility(this.contextNodeData?.labelData, placed, (labelDatum) => labelDatum);
        this.refreshPlacedLabelNodes();
    }

    protected override resolveUsesPlacedLabels(): boolean {
        return barLabelPropsRouteThroughEngine(this.options.label);
    }

    protected override getHighlightLabelData(
        _labelData: FunnelNodeLabelDatum[],
        highlightedItem: FunnelNodeDatum
    ): FunnelNodeLabelDatum[] | undefined {
        // The live label object, not a copy: the placement engine writes back through this reference.
        if (highlightedItem.label) {
            return [highlightedItem.label];
        }

        return undefined;
    }

    protected abstract tooltipStyle(datum: any, datumIndex: number): Required<AgFunnelSeriesStyle>;

    override getTooltipContent(datumIndex: number): _ModuleSupport.TooltipContent | undefined {
        const { id: seriesId, dataModel, processedData, options } = this;
        const { stageKey, valueKey, tooltip, legendItemName } = options;
        const xAxis = this.getCategoryAxis();
        const yAxis = this.getValueAxis();

        if (!dataModel || !processedData || !xAxis || !yAxis) return;

        const datum = processedData.dataSources.get(this.id)?.data[datumIndex];
        const xValue = dataModel.resolveKeysById(this, 'xValue', processedData)[datumIndex];
        const yValue = dataModel.resolveColumnById(this, `yValue`, processedData, 'mixed-numeric')[datumIndex];

        // sonarjs/different-types-comparison: array access can return undefined if index is out of bounds
        const allowNullKeys = this.options.allowNullKeys ?? false;
        if (xValue === undefined && !allowNullKeys) return; // eslint-disable-line sonarjs/different-types-comparison

        return this.formatTooltipWithContext(
            tooltip,
            {
                symbol: this.legendItemSymbol(datumIndex),
                data: [
                    {
                        label: this.getAxisValueText(xAxis, 'tooltip', xValue, datum, stageKey, legendItemName),
                        value: this.getAxisValueText(yAxis, 'tooltip', yValue, datum, valueKey, legendItemName),
                    },
                ],
            },
            { seriesId, datum, title: stageKey, stageKey, valueKey, ...this.tooltipStyle(datum, datumIndex) }
        );
    }

    protected override resetAllAnimation(
        data: _ModuleSupport.CartesianAnimationData<
            FunnelNodeDatum,
            _ModuleSupport.NodeOf<TTypes>,
            FunnelNodeLabelDatum,
            FunnelContext
        >
    ): void {
        super.resetAllAnimation(data);

        resetMotion([this.connectorSelection], resetConnectorSelectionsFn);
    }

    override animateEmptyUpdateReady({ labelSelection }: FunnelAnimationData<_ModuleSupport.NodeOf<TTypes>>) {
        const { connectorSelection } = this;
        const isVertical = this.isVertical();
        const mode = 'normal';

        const connectorFns = prepareConnectorAnimationFunctions(isVertical, mode);
        motion.fromToMotion(this.id, 'connectors', this.ctx.animationManager, [connectorSelection], connectorFns);

        seriesLabelFadeInAnimation(this, 'labels', this.ctx.animationManager, labelSelection);
    }

    override animateWaitingUpdateReady(data: FunnelAnimationData<_ModuleSupport.NodeOf<TTypes>>) {
        const { labelSelection: labelSelections } = data;

        this.ctx.animationManager.stopByAnimationGroupId(this.id);

        seriesLabelFadeInAnimation(this, 'labels', this.ctx.animationManager, labelSelections);
    }

    private getDatumId(datum: FunnelNodeDatum) {
        return createDatumId(datum.xValue);
    }

    protected isLabelEnabled() {
        return this.options.label.enabled;
    }

    protected computeFocusBounds({ datumIndex }: _ModuleSupport.PickFocusInputs): BBox | undefined {
        return computeBarFocusBounds(this, this.contextNodeData?.nodeData[datumIndex]);
    }

    private legendItemSymbol(datumIndex: number): _ModuleSupport.LegendSymbolOptions {
        const { strokeWidth, fillOpacity, strokeOpacity, lineDash, lineDashOffset, fill, stroke } =
            this.itemStyle(datumIndex);

        return {
            marker: {
                fill,
                fillOpacity,
                stroke,
                strokeWidth,
                strokeOpacity,
                lineDash,
                lineDashOffset,
            },
        };
    }

    getLegendData(legendType: _ModuleSupport.ChartLegendType): _ModuleSupport.CategoryLegendDatum[] {
        const {
            id: seriesId,
            processedData,
            dataModel,
            ctx: { legendManager },
            visible,
        } = this;

        if (!dataModel || !processedData || legendType !== 'category') {
            return [];
        }

        const { showInLegend } = this.options;

        const xValues = dataModel.resolveKeysById(this, 'xValue', processedData);

        return (processedData.dataSources.get(this.id)?.data ?? [])
            .map((datum, datumIndex): _ModuleSupport.CategoryLegendDatum | undefined => {
                const stageValue = xValues[datumIndex];
                const allowNullKeys = this.options.allowNullKeys ?? false;
                if (stageValue == null && !allowNullKeys) return;

                return {
                    legendType: 'category',
                    id: seriesId,
                    datum,
                    itemId: datumIndex,
                    seriesId,
                    enabled: visible && (legendManager?.getItemEnabled({ seriesId, itemId: datumIndex }) ?? true),
                    label: { text: String(stageValue) },
                    symbol: this.legendItemSymbol(datumIndex),
                    skipAnimations: true,
                    hideInLegend: showInLegend === false,
                };
            })
            .filter((datum): datum is _ModuleSupport.CategoryLegendDatum => datum != null);
    }

    protected override hasItemStylers(): boolean {
        return this.isSelectionEnabled() || this.options.itemStyler != null || this.options.label.itemStyler != null;
    }
}
