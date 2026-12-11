import {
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
    type NormalisedFunnelSeriesStyle,
} from './baseFunnelSeries';
import {
    FUNNEL_TO_BAR_PLACEMENT,
    funnelPlacementAxes,
    funnelPlacementAxesList,
    funnelValuePlacementAxes,
    resolveFunnelPlacements,
    toResolvedFunnelPlacement,
} from './funnelLabelPlacement';
import { STAGE_STYLE_KEYS, type StageColours, stageColoursOf } from './funnelUtil';

const {
    resetBarSelectionsFn,
    prepareBarAnimationFunctions,
    midpointStartingBarPosition,
    createDatumId,
    pickPlacementStyle,
    motion,
} = _ModuleSupport;

type FunnelStageStyle = Required<NormalisedFunnelSeriesStyle> & { opacity: number } & AgItemShadowStyle;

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

    protected getItemStyle(
        { datum, datumIndex }: Pick<FunnelNodeDatum, 'datum' | 'datumIndex'>,
        isHighlight: boolean
    ): FunnelStageStyle {
        const { styleView, id: seriesId, options } = this;
        const { stageKey, valueKey, itemStyler, fills, strokes } = options;

        const activeHighlight = this.ctx.highlightManager?.getActiveHighlight();
        const highlightState = this.getHighlightState(activeHighlight, isHighlight, datumIndex);
        const selectionState = this.getDataSelectionState(datumIndex);
        const candidateState = this.getDataCandidacyState(datumIndex);
        const stageColours = stageColoursOf(this.stageColours, fills, strokes, datumIndex);
        const layered = styleView.itemLayered(
            datumIndex,
            isHighlight,
            highlightState,
            selectionState,
            candidateState,
            undefined,
            stageColours
        );
        if (itemStyler == null) return styleView.finish(layered);

        const item = styleView.itemOverrides(
            itemStyler,
            createDatumId(datumIndex, isHighlight ? 'highlight' : 'node'),
            () => ({
                seriesId,
                datum,
                shadow: this.getStylerShadow(options.shadow, highlightState),
                glow: this.getStylerGlow(options.glow, highlightState),
                highlightState: _ModuleSupport.toHighlightString(highlightState),
                stageKey,
                valueKey,
                ...layered,
            })
        );
        return styleView.styleItem(
            item,
            layered,
            datumIndex,
            isHighlight,
            highlightState,
            selectionState,
            candidateState,
            stageColours
        );
    }

    private readonly styleView = this.createStyleView();
    private readonly stageColours: StageColours = { fill: undefined, stroke: undefined };

    private createStyleView() {
        const series = this;
        return this.ctx.optionsGraphService.styleView<FunnelStageStyle>({
            get options() {
                return series.options;
            },
            get optionsPath() {
                return ['series', `${series.declarationOrder}`];
            },
            styleKeys: STAGE_STYLE_KEYS,
            styleDefaults: { opacity: 1 },
            series,
        });
    }

    protected override updateDatumNodes({
        datumSelection,
        isHighlight,
    }: {
        datumSelection: Selection<FunnelNodeDatum, Rect<FunnelNodeDatum>>;
        isHighlight: boolean;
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
