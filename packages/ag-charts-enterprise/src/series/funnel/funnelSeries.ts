import {
    type AgDrawingMode,
    type AgFunnelSeriesLabelPlacement,
    type AgFunnelSeriesStyle,
    type AgItemShadowStyle,
    _ModuleSupport,
} from 'ag-charts-community';
import type {
    DynamicContext,
    NormalisedFunnelSeriesOwnOptions,
    RequireOptional,
    RestingItemStyles,
    Selection,
} from 'ag-charts-core';
import { ChartAxisDirection, Rect, cycledValue, mergeDefaults, withoutCasts } from 'ag-charts-core';

import {
    BaseFunnelSeries,
    type BaseFunnelSeriesTypes,
    type FunnelAnimationData,
    type FunnelNodeDatum,
    type FunnelStyledItem,
} from './baseFunnelSeries';
import {
    FUNNEL_TO_BAR_PLACEMENT,
    funnelPlacementAxes,
    funnelPlacementAxesList,
    funnelValuePlacementAxes,
    resolveFunnelPlacements,
    toResolvedFunnelPlacement,
} from './funnelLabelPlacement';

const {
    resetBarSelectionsFn,
    prepareBarAnimationFunctions,
    midpointStartingBarPosition,
    createDatumId,
    pickPlacementStyle,
    motion,
} = _ModuleSupport;

/**
 * Consolidated type interface for FunnelSeries.
 */
interface FunnelSeriesTypes extends BaseFunnelSeriesTypes {
    readonly node: Rect<FunnelNodeDatum>;
    readonly options: NormalisedFunnelSeriesOwnOptions;
}

export class FunnelSeries extends BaseFunnelSeries<FunnelSeriesTypes> {
    static override readonly className = 'FunnelSeries';
    static readonly type = 'funnel' as const;

    constructor(moduleCtx: DynamicContext<_ModuleSupport.ChartRegistry>) {
        super({
            moduleCtx,
            animationResetFns: {
                datum: resetBarSelectionsFn,
            },
        });
    }

    override getBandScalePadding() {
        return { inner: this.options.spacingRatio, outer: 0 };
    }

    protected override connectorEnabled() {
        return this.options.dropOff.enabled;
    }

    protected override connectorCornerRadius() {
        return this.options.cornerRadius;
    }

    protected override connectorStyle(index: number): RequireOptional<AgFunnelSeriesStyle> & { opacity: number } {
        const { fill, fillOpacity, stroke, strokeWidth, strokeOpacity, lineDash, lineDashOffset } =
            this.options.dropOff;
        return mergeDefaults(
            { fill, fillOpacity, stroke, strokeWidth, strokeOpacity, lineDash, lineDashOffset, opacity: 1 },
            this.itemStyle(index)
        );
    }

    protected override nodeFactory(): Rect<FunnelNodeDatum> {
        return new Rect<FunnelNodeDatum>();
    }

    protected override defaultLabelPlacement(): AgFunnelSeriesLabelPlacement {
        return 'inside-center';
    }

    protected override resolveLabelPlacements(barAlongX: boolean) {
        const reportedPlacements = resolveFunnelPlacements(
            this.options.label.placement,
            this.defaultLabelPlacement(),
            barAlongX,
            this.ctx.domManager.isRtl
        );
        return {
            placements: reportedPlacements.map((placement) => FUNNEL_TO_BAR_PLACEMENT[placement]),
            reportedPlacements,
            axes: funnelPlacementAxesList(
                reportedPlacements,
                funnelPlacementAxes(barAlongX, this.getCategoryAxis()?.isReversed() === true),
                funnelValuePlacementAxes(barAlongX)
            ),
        };
    }

    protected override hasItemLabels(): boolean {
        return this.options.label.enabled;
    }

    protected override labelItemInset(item: FunnelStyledItem) {
        const { itemPadding, strokes, strokeWidth } = this.options;
        return this.restingStyles.labelInset(item, itemPadding, cycledValue(strokes, item.datumIndex), strokeWidth);
    }

    protected override labelPlacementStyle(placement: AgFunnelSeriesLabelPlacement | undefined) {
        const { label } = this.options;
        return placement == null ? undefined : pickPlacementStyle(label, toResolvedFunnelPlacement(placement));
    }

    declare protected readonly restingStyles: RestingItemStyles<
        FunnelStyledItem,
        ReturnType<FunnelSeries['getItemStyle']>
    >;

    protected getItemStyle({ datum, datumIndex }: Pick<FunnelNodeDatum, 'datum' | 'datumIndex'>, isHighlight: boolean) {
        const { id: seriesId, options } = this;
        const { stageKey, valueKey, itemStyler } = options;

        const highlightStyle = this.getHighlightStyle(isHighlight, datumIndex);
        const selectionStyle = this.getSelectionStyle(datumIndex);
        const baseStyle = mergeDefaults(selectionStyle, highlightStyle, this.itemStyle(datumIndex));
        let style: typeof baseStyle & AgItemShadowStyle = baseStyle;

        if (itemStyler != null) {
            const activeHighlight = this.ctx.highlightManager?.getActiveHighlight();
            const overrides = this.cachedDatumCallback(
                createDatumId(datumIndex, isHighlight ? 'highlight' : 'node'),
                () => {
                    const castState = this.getHighlightState(activeHighlight, isHighlight, datumIndex);
                    return this.ctx.optionsGraphService.resolvePartial(
                        ['series', `${this.declarationOrder}`],
                        this.callWithContext(itemStyler, {
                            seriesId,
                            datum,
                            shadow: this.getStylerShadow(options.shadow, castState),
                            glow: this.getStylerGlow(options.glow, castState),
                            highlightState: _ModuleSupport.toHighlightString(castState),
                            stageKey,
                            valueKey,
                            ...style,
                        })
                    );
                }
            );

            if (overrides) {
                style = mergeDefaults(overrides, style);
            }
        }

        return style;
    }

    protected override updateDatumNodes({
        datumSelection,
        isHighlight,
        drawingMode,
    }: {
        datumSelection: Selection<FunnelNodeDatum, Rect<FunnelNodeDatum>>;
        isHighlight: boolean;
        drawingMode: AgDrawingMode;
    }) {
        const { contextNodeData } = this;
        if (!contextNodeData) {
            return;
        }

        const { shadow, glow } = this.options;
        const { cornerRadius } = this.options;

        const categoryAlongX = this.getCategoryDirection() === ChartAxisDirection.X;
        const crispCentreDirection = this.getCategoryCrispDirection();

        const fillBBox = this.getShapeFillBBox();
        const highlightedDatum = this.ctx.highlightManager?.getActiveHighlight();
        const atRest = this.drawsAtRest(isHighlight) ? this.restingStyles : undefined;

        datumSelection.each((rect, datum) => {
            const style = atRest?.of(datum) ?? this.getItemStyle(datum, isHighlight);
            rect.setStyleProperties(style, fillBBox);
            rect.drawingMode = drawingMode;

            rect.visible = categoryAlongX ? datum.width > 0 : datum.height > 0;
            rect.crisp = datum.crisp;
            rect.crispCentreDirection = crispCentreDirection;
            const castState = this.getItemCastState(highlightedDatum, isHighlight, datum.datumIndex);
            rect.fillShadow = this.resolveItemShadow(
                shadow,
                isHighlight,
                datum.datumIndex,
                castState,
                undefined,
                !isHighlight && this.isHoveredInPlace(datum.datumIndex, castState)
                    ? this.getItemStyle(datum, true).shadow
                    : style.shadow
            );
            rect.fillGlow = this.resolveItemGlow(glow, isHighlight, datum.datumIndex, castState, undefined, style.glow);
            rect.cornerRadius = cornerRadius;
        });
    }

    protected tooltipStyle(datum: unknown, datumIndex: number) {
        return withoutCasts(this.getItemStyle({ datum, datumIndex }, false));
    }

    override animateEmptyUpdateReady(params: FunnelAnimationData<Rect<FunnelNodeDatum>>) {
        super.animateEmptyUpdateReady(params);

        const { datumSelection } = params;
        const isVertical = this.isVertical();
        const mode = 'normal';

        const barFns = prepareBarAnimationFunctions(midpointStartingBarPosition(isVertical, mode), 'unknown');
        motion.fromToMotion(this.id, 'datums', this.ctx.animationManager, [datumSelection], barFns);
    }

    override animateWaitingUpdateReady(data: FunnelAnimationData<Rect<FunnelNodeDatum>>) {
        super.animateWaitingUpdateReady(data);
        const { datumSelection: datumSelections } = data;
        const { processedData } = this;
        const dataDiff = processedData?.reduced?.diff?.[this.id];

        const fns = prepareBarAnimationFunctions(midpointStartingBarPosition(this.isVertical(), 'fade'), 'added');
        motion.fromToMotion(
            this.id,
            'datums',
            this.ctx.animationManager,
            [datumSelections],
            fns,
            // eslint-disable-next-line sonarjs/deprecation
            (node) => node.unsafeDatum.xValue,
            dataDiff
        );
    }
}
