import type { AgNumericAxisFormattableLabelOptions } from '../../chart/axisOptions';
import type { ContextCallbackParams, DatumCallbackParams, HighlightState, Styler } from '../../chart/callbackOptions';
import type { AgFunnelSeriesLabelPlacement } from '../../chart/collisionAvoidanceOptions';
import type {
    AgDropShadowOptions,
    AgGlowOptions,
    AgItemShadowStyle,
    AgItemShadowStylerParams,
} from '../../chart/dropShadowOptions';
import type {
    AgChartLabelAutoFontSizeOptions,
    AgChartLabelCollisionFitOptions,
    AgChartLabelOptions,
    AgSeriesLabelPlacementStyleOptions,
} from '../../chart/labelOptions';
import type { AgSeriesTooltip, AgSeriesTooltipRendererParams } from '../../chart/tooltipOptions';
import type {
    ContextDefault,
    CssColor,
    DatumDefault,
    DatumKey,
    Degree,
    Opacity,
    PixelSize,
    Ratio,
} from '../../chart/types';
import type {
    AgBaseCartesianThemeableOptions,
    AgBaseSeriesOptions,
    AgGlowHighlightOptions,
    AgHighlightStyleOptions,
} from '../seriesOptions';
import type {
    AgColorType,
    FillOptions,
    ItemPaddingOptions,
    LineDashOptions,
    ResolvedLineDash,
    StrokeOptions,
} from './commonOptions';

export interface AgFunnelSeriesLabelOptions<TDatum, TParams, TContext = ContextDefault>
    extends
        AgChartLabelOptions<TDatum, TParams, TContext>,
        AgChartLabelCollisionFitOptions,
        AgChartLabelAutoFontSizeOptions,
        AgSeriesLabelPlacementStyleOptions {
    /**
     * Where to render series labels relative to the bars. Either a single placement or an ordered
     * fallback list tried in turn until one fits.
     *
     * Default: `['inside-center', 'outside-after']`
     */
    placement?: AgFunnelSeriesLabelPlacement | AgFunnelSeriesLabelPlacement[];
    /** Distance between the bar edges and the text. */
    spacing?: PixelSize;
}

export interface AgFunnelSeriesStageLabelOptions<TContext> extends AgNumericAxisFormattableLabelOptions<TContext> {
    /** The rotation of the labels in degrees. */
    rotation?: Degree;
    /** Placement of the label in relation to the chart. */
    placement?: 'before' | 'after';
}

export interface AgFunnelSeriesItemStylerParams<TDatum = DatumDefault, TContext = ContextDefault>
    extends
        DatumCallbackParams<TDatum, HighlightState>,
        ContextCallbackParams<TContext>,
        AgItemShadowStylerParams,
        AgFunnelSeriesOptionsKeys<TDatum>,
        Required<Omit<AgFunnelSeriesStyle, 'lineDash'>>,
        ResolvedLineDash {}

export interface AgFunnelSeriesStyle extends FillOptions, StrokeOptions, LineDashOptions {}

export interface AgFunnelSeriesLabelFormatterParams<TDatum = DatumDefault> extends AgFunnelSeriesOptionsKeys<TDatum> {}

export interface AgFunnelSeriesTooltipRendererParams<TDatum = DatumDefault, TContext = ContextDefault>
    extends
        AgFunnelSeriesOptionsKeys<TDatum>,
        AgFunnelSeriesOptionsNames,
        AgSeriesTooltipRendererParams<TDatum, TContext>,
        AgFunnelSeriesStyle {}

export interface AgFunnelSeriesDropOff extends FillOptions, StrokeOptions, LineDashOptions {
    /** Whether to draw drop-offs between adjacent bars. */
    enabled?: boolean;
}

export interface AgFunnelSeriesThemeableOptions<TDatum = DatumDefault, TContext = ContextDefault>
    extends
        Omit<AgBaseCartesianThemeableOptions<TDatum, TContext>, 'showInLegend' | 'showInMiniChart' | 'selection'>,
        LineDashOptions,
        ItemPaddingOptions {
    /** The colours to cycle through for the fills of the bars. An array of colour strings, or fill objects for gradients, patterns, or images. */
    fills?: AgColorType[];
    /** The colours to cycle through for the strokes of the bars. */
    strokes?: CssColor[];
    /** The opacity of the fill for the bars. */
    fillOpacity?: Opacity;
    /** The opacity of the stroke for the bars. */
    strokeOpacity?: Opacity;
    /** The width in pixels of the stroke for the bars. */
    strokeWidth?: PixelSize;
    /** The size of the gap between the categories as a proportion, between 0 and 1. This value is a fraction of the “step”, which is the interval between the start of a bar and the start of the next bar. */
    spacingRatio?: Ratio;
    /** The corner radius applied to every bar. The chart background shows through the area cut away by the rounded corners.
     *
     * Default: `0`
     */
    cornerRadius?: PixelSize;
    /** Configuration for drop-offs between adjacent bars. */
    dropOff?: AgFunnelSeriesDropOff;
    /** Bar rendering direction. */
    direction?: 'horizontal' | 'vertical';
    /** Align bars to whole pixel values to remove anti-aliasing. */
    crisp?: boolean;
    /** Configuration for the labels shown on bars. */
    label?: AgFunnelSeriesLabelOptions<TDatum, AgFunnelSeriesLabelFormatterParams<TDatum>, TContext>;
    /** Configuration for the stage labels. */
    stageLabel?: AgFunnelSeriesStageLabelOptions<TContext>;
    /** Configuration for the shadow used behind the series items. */
    shadow?: AgDropShadowOptions;
    /** Configuration for the glow around the stages. The `highlight` options override it, field by field. Off unless set: `glow: {}` turns it on. */
    glow?: AgGlowOptions;
    /** Configuration for highlighting when a series or legend item is hovered over. */
    highlight?: AgGlowHighlightOptions<AgHighlightStyleOptions>;
    /** Series-specific tooltip configuration. */
    tooltip?: AgSeriesTooltip<AgFunnelSeriesTooltipRendererParams<TDatum, TContext>>;
    /** Function used to return formatting for individual bars, based on the given parameters.*/
    itemStyler?: Styler<AgFunnelSeriesItemStylerParams<TDatum, TContext>, AgFunnelSeriesStyle & AgItemShadowStyle>;
}

export interface AgFunnelSeriesOptionsKeys<TDatum = DatumDefault> {
    /** The key to use to retrieve stage values from the data. */
    stageKey: DatumKey<TDatum>;
    /** The key to use to retrieve values from the data. */
    valueKey: DatumKey<TDatum>;
}

export interface AgFunnelSeriesOptionsNames {}

export interface AgFunnelSeriesOptions<TDatum = DatumDefault, TContext = ContextDefault>
    extends
        Omit<AgBaseSeriesOptions<TDatum, TContext>, 'showInLegend' | 'selection' | 'highlight' | 'focusIndex'>,
        AgFunnelSeriesOptionsKeys<TDatum>,
        AgFunnelSeriesOptionsNames,
        AgFunnelSeriesThemeableOptions<TDatum, TContext> {
    /** Configuration for the Funnel Series. */
    type: 'funnel';
}
