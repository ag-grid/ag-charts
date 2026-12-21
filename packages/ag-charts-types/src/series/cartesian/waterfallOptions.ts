import type {
    ContextCallbackParams,
    DatumItemCallbackParams,
    HighlightState,
    Renderer,
    Styler,
} from '../../chart/callbackOptions';
import type { AgChartLabelOrientation } from '../../chart/collisionAvoidanceOptions';
import type { AgNumericValue } from '../../chart/dataValues';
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
import type { AgCssColorOrRef } from '../../chart/themeParamsOptions';
import type { AgSeriesTooltip, AgTooltipRendererResult } from '../../chart/tooltipOptions';
import type {
    AgLineDashName,
    ContextDefault,
    DatumDefault,
    DatumKey,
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
import type { AgCartesianSeriesTooltipRendererParams } from './cartesianSeriesTooltipOptions';
import type {
    AgBaseCartesianSeriesAxisOptions,
    FillOptions,
    ItemPaddingOptions,
    LineDashOptions,
    ResolvedLineDash,
    StrokeOptions,
} from './commonOptions';

export type AgWaterfallSeriesItemType = 'positive' | 'negative' | 'total' | 'subtotal';

interface AgWaterfallSeriesItemParams {
    /** The unique identifier of the item. */
    itemId: string | number;
    /**
     * The computed cumulative ("running total") value for `total` and `subtotal` bars.
     *
     * `undefined` for `positive` and `negative` bars.
     */
    totalValue?: AgNumericValue;
}

export type AgWaterfallSeriesItemStylerParams<
    TDatum = DatumDefault,
    TContext = ContextDefault,
> = DatumItemCallbackParams<AgWaterfallSeriesItemType, TDatum, HighlightState> &
    ContextCallbackParams<TContext> &
    AgItemShadowStylerParams &
    AgWaterfallSeriesOptionsKeys<TDatum> &
    AgWaterfallSeriesItemParams &
    Required<Omit<AgWaterfallSeriesStyle, 'lineDash'>> &
    ResolvedLineDash;

export type AgWaterfallSeriesLabelFormatterParams<TDatum = DatumDefault> = AgWaterfallSeriesOptionsKeys<TDatum> &
    AgWaterfallSeriesOptionsNames &
    AgWaterfallSeriesItemParams & { itemType: AgWaterfallSeriesItemType };

export interface AgWaterfallSeriesStyle extends FillOptions, StrokeOptions, LineDashOptions {
    /** Apply rounded corners to each bar. */
    cornerRadius?: PixelSize;
}

export interface AgWaterfallSeriesTooltipRendererParams<TDatum = DatumDefault, TContext = ContextDefault>
    extends
        AgCartesianSeriesTooltipRendererParams<TDatum, TContext>,
        AgWaterfallSeriesStyle,
        AgWaterfallSeriesItemParams {
    /** The type of datum. This can be `positive`, `negative`, `total` or `subtotal`. */
    itemType: AgWaterfallSeriesItemType;
}

export interface AgWaterfallSeriesItemTooltip<TDatum = DatumDefault, TContext = ContextDefault> {
    /** Function used to create the content for tooltips. A returned string is inserted as HTML, so escape any values derived from chart data. */
    renderer?: Renderer<AgWaterfallSeriesTooltipRendererParams<TDatum, TContext>, AgTooltipRendererResult>;
}

export interface AgWaterfallSeriesLabelOptions<TDatum, TParams, TContext = ContextDefault>
    extends
        AgChartLabelOptions<TDatum, TParams, TContext>,
        AgChartLabelCollisionFitOptions,
        AgChartLabelAutoFontSizeOptions,
        AgSeriesLabelPlacementStyleOptions {
    /**
     * Where to render series labels relative to the bars. Either a single placement or an ordered
     * fallback list tried in turn until one fits.
     *
     * Default: `['inside-center', 'outside-end']`
     */
    placement?: AgWaterfallSeriesLabelPlacement | AgWaterfallSeriesLabelPlacement[];
    /** Spacing in pixels between the label and the edge of the bar. */
    spacing?: PixelSize;
    /**
     * Orientation of the label within the bar. `horizontal` reads upright; the two `vertical`
     * variants rotate it a quarter-turn in opposite directions. Either a single orientation or an
     * ordered fallback list tried in turn until one fits.
     *
     * Default: `horizontal`
     */
    orientation?: AgChartLabelOrientation | AgChartLabelOrientation[];
}

export type AgWaterfallSeriesLabelPlacement =
    'inside-center' | 'inside-start' | 'inside-end' | 'outside-start' | 'outside-end';

export interface AgWaterfallSeriesThemeableOptions<TDatum = DatumDefault, TContext = ContextDefault>
    extends Omit<AgBaseCartesianThemeableOptions<TDatum, TContext>, 'selection'>, ItemPaddingOptions {
    /**
     * Bar rendering direction.
     *
     * __Note:__ This option affects the layout direction of X and Y data values.
     */
    direction?: 'horizontal' | 'vertical';
    /** Configuration used for the waterfall series item types. */
    item?: AgWaterfallSeriesItem<TDatum, TContext>;
    /**
     * Configuration for the labels shown on top of data points, applied to every bar type. The same
     * option set on `item.positive.label`, `item.negative.label` or `item.total.label` takes
     * precedence for that bar type.
     */
    label?: AgWaterfallSeriesLabelOptions<TDatum, AgWaterfallSeriesLabelFormatterParams<TDatum>, TContext>;
    /** Configuration for the connector lines. */
    line?: AgWaterfallSeriesLineOptions;
    /** Configuration for highlighting when a series or legend item is hovered over. */
    highlight?: AgGlowHighlightOptions<AgHighlightStyleOptions>;
    /** Series-specific tooltip configuration. */
    tooltip?: AgSeriesTooltip<AgWaterfallSeriesTooltipRendererParams<TDatum, TContext>>;
    /** Fixed width of each bar in the series. */
    width?: PixelSize;
    /** Ratio of the bandwidth (or specified width) to use for the width for each bar in the series. */
    widthRatio?: Ratio;
}

export interface AgWaterfallSeriesOptionsKeys<TDatum = DatumDefault> {
    /** The key to use to retrieve x-values from the data. */
    xKey: DatumKey<TDatum>;
    /** The key to use to retrieve y-values from the data. */
    yKey: DatumKey<TDatum>;
}

export interface AgWaterfallSeriesOptionsNames {
    /** A human-readable description of the x-values. If supplied, this will be shown in the default tooltip and passed to the tooltip renderer as one of the parameters. */
    xName?: string;
    /** A human-readable description of the y-values. If supplied, this will be shown in the default tooltip and passed to the tooltip renderer as one of the parameters. */
    yName?: string;
}

export interface AgWaterfallSeriesOptions<TDatum = DatumDefault, TContext = ContextDefault>
    extends
        Omit<AgBaseSeriesOptions<TDatum, TContext>, 'selection' | 'highlight' | 'focusIndex'>,
        AgBaseCartesianSeriesAxisOptions,
        AgWaterfallSeriesOptionsKeys<TDatum>,
        AgWaterfallSeriesOptionsNames,
        AgWaterfallSeriesThemeableOptions<TDatum, TContext> {
    /** Configuration for the Waterfall Series. */
    type: 'waterfall';
    /** Configuration of total and subtotal values. */
    totals?: WaterfallSeriesTotalMeta[];
}

export interface AgWaterfallSeriesItem<TDatum, TContext = ContextDefault> {
    /** Configuration for the negative series items. */
    negative?: AgWaterfallSeriesItemOptions<TDatum, TContext>;
    /** Configuration for the positive series items. */
    positive?: AgWaterfallSeriesItemOptions<TDatum, TContext>;
    /** Configuration for the total and subtotal series items. */
    total?: AgWaterfallSeriesItemOptions<TDatum, TContext>;
}

export interface WaterfallSeriesTotalMeta {
    /** Configuration for the calculation of the value. This can be `total` or `subtotal`, `total` shows the cumulative value from `0` to the current data position, while `subtotal` shows the cumulative value from the previous subtotal value to the current position.
     */
    totalType: 'subtotal' | 'total';
    /** The index after which the total item will be displayed. */
    index: number;
    /** The label to display at the axis position where the total value is positioned. */
    axisLabel: string;
    /**
     * A unique identifier for the `itemId` of this bar in events and callbacks. When omitted, `itemId` falls back to the bar's `axisLabel`.
     */
    itemId?: string;
}

export interface AgWaterfallSeriesItemOptions<TDatum, TContext = ContextDefault> extends AgWaterfallSeriesStyle {
    /** A human-readable description of the y-values. If supplied, this will be shown in the legend and default tooltip and passed to the tooltip renderer as one of the parameters. */
    name?: string;
    /** Configuration for the labels shown on top of data points. */
    label?: AgWaterfallSeriesLabelOptions<TDatum, AgWaterfallSeriesLabelFormatterParams<TDatum>, TContext>;
    /** Configuration for the shadow used behind the series items. */
    shadow?: AgDropShadowOptions;
    /** Configuration for the glow around the series items. The `highlight` options override it, field by field. Off unless set: `glow: {}` turns it on. */
    glow?: AgGlowOptions;
    /** Function used to return formatting for individual Waterfall series item cells, based on the given parameters.*/
    itemStyler?: Styler<
        AgWaterfallSeriesItemStylerParams<TDatum, TContext>,
        AgWaterfallSeriesStyle & AgItemShadowStyle
    >;
    /** Series item specific tooltip configuration. */
    tooltip?: AgWaterfallSeriesItemTooltip<TDatum, TContext>;
}

export interface AgWaterfallSeriesLineOptions {
    /** Whether the connector lines should be shown. */
    enabled?: boolean;
    /** The colour to use for the connector lines. A colour string, or a theme-colour reference object. */
    stroke?: AgCssColorOrRef;
    /** The width in pixels of the connector lines. */
    strokeWidth?: PixelSize;
    /** Opacity of the line stroke. */
    strokeOpacity?: Opacity;
    /** Defines how the strokes are rendered. Either a stock pattern name, or an array in which every number specifies the length in pixels of alternating dashes and gaps. For example, `[6, 3]` means dashes with a length of `6` pixels with gaps between of `3` pixels. */
    lineDash?: PixelSize[] | AgLineDashName;
    /** The initial offset of the dashed line in pixels. */
    lineDashOffset?: PixelSize;
}
