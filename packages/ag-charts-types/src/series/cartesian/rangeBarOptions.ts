import type {
    ContextCallbackParams,
    DatumCallbackParams,
    HighlightState,
    SelectionState,
    SeriesCallbackParams,
    Styler,
} from '../../chart/callbackOptions';
import type { AgChartLabelOrientation } from '../../chart/collisionAvoidanceOptions';
import type { AgCrosshairSnapMode } from '../../chart/crosshairOptions';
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
import type { ContextDefault, DatumDefault, DatumKey, Opacity, PixelSize, Ratio } from '../../chart/types';
import type {
    AgBaseCartesianThemeableOptions,
    AgBaseSeriesOptions,
    AgMultiSeriesGlowHighlightOptions,
    AgSeriesSegmentation,
    AgSeriesShapeSegmentOptions,
} from '../seriesOptions';
import type {
    AgBaseCartesianSeriesAxisOptions,
    FillOptions,
    ItemPaddingOptions,
    LineDashOptions,
    ResolvedLineDash,
    StrokeOptions,
} from './commonOptions';

export type AgRangeBarSeriesItemStylerParams<TDatum = DatumDefault, TContext = ContextDefault> = DatumCallbackParams<
    TDatum,
    HighlightState
> &
    ContextCallbackParams<TContext> &
    AgItemShadowStylerParams &
    AgRangeBarSeriesOptionsKeys<TDatum> &
    Required<Omit<AgRangeBarSeriesStyle, 'lineDash'>> &
    ResolvedLineDash;

export interface AgRangeBarSeriesStylerParams<TDatum, TContext>
    extends
        SeriesCallbackParams<HighlightState, SelectionState>,
        ContextCallbackParams<TContext>,
        AgRangeBarSeriesOptionsKeys<TDatum>,
        Required<Omit<AgRangeBarSeriesStyle, 'lineDash'>>,
        ResolvedLineDash {}

export interface AgRangeBarSeriesStyle extends FillOptions, StrokeOptions, LineDashOptions {
    /** Apply rounded corners to each bar. */
    cornerRadius?: PixelSize;
}

export type AgRangeBarSeriesTooltipRendererParams<
    TDatum = DatumDefault,
    TContext = ContextDefault,
> = AgSeriesTooltipRendererParams<TDatum, TContext> &
    AgRangeBarSeriesOptionsKeys<TDatum> &
    AgRangeBarSeriesOptionsNames &
    AgRangeBarSeriesStyle;

export interface AgRangeBarSeriesLabelOptions<TDatum, TContext = ContextDefault>
    extends
        AgChartLabelOptions<TDatum, AgRangeBarSeriesLabelFormatterParams<TDatum>, TContext>,
        AgChartLabelCollisionFitOptions,
        AgChartLabelAutoFontSizeOptions,
        AgSeriesLabelPlacementStyleOptions {
    /**
     * Where to render series labels relative to the bars. Either a single placement or an ordered
     * fallback list tried in turn until one fits.
     *
     * Default: `['inside', 'outside']`
     */
    placement?: AgRangeBarSeriesLabelPlacement | AgRangeBarSeriesLabelPlacement[];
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

export type AgRangeBarSeriesLabelPlacement = 'inside' | 'outside';

/** The values of a datum that the crosshair can snap to. */
export type AgRangeBarCrosshairSnapValue = 'yLow' | 'yHigh';

export interface AgRangeBarSeriesThemeableOptions<TDatum = DatumDefault, TContext = ContextDefault>
    extends AgBaseCartesianThemeableOptions<TDatum, TContext>, AgRangeBarSeriesStyle, ItemPaddingOptions {
    /**
     * The values of the highlighted datum that the value-axis crosshair snaps to.
     *
     * Default: `['yLow', 'yHigh']`
     */
    crosshairSnapTo?: AgRangeBarCrosshairSnapValue[];
    /**
     * Whether the crosshair snaps to every value in `crosshairSnapTo`, or only the one nearest the pointer.
     *
     * Default: `'all'`
     */
    crosshairSnapMode?: AgCrosshairSnapMode;
    /**
     * Bar rendering direction.
     *
     * __Note:__ This option affects the layout direction of X and Y data values.
     */
    direction?: 'horizontal' | 'vertical';
    /** Series-specific tooltip configuration. */
    tooltip?: AgSeriesTooltip<AgRangeBarSeriesTooltipRendererParams<TDatum, TContext>>;
    /** Configuration for the labels shown on top of data points. */
    label?: AgRangeBarSeriesLabelOptions<TDatum, TContext>;
    /** Configuration for the shadow used behind the series items. */
    shadow?: AgDropShadowOptions;
    /** Configuration for the glow around the bars. The `highlight` options override it, field by field. Off unless set: `glow: {}` turns it on. */
    glow?: AgGlowOptions;
    /** Function used to return formatting for entire series, based on the given parameters.*/
    styler?: Styler<AgRangeBarSeriesStylerParams<TDatum, TContext>, AgRangeBarSeriesStyle>;
    /** Function used to return formatting for individual RangeBar series item cells, based on the given parameters.*/
    itemStyler?: Styler<AgRangeBarSeriesItemStylerParams<TDatum, TContext>, AgRangeBarSeriesStyle & AgItemShadowStyle>;
    /** Configuration for highlighting when a series or legend item is hovered over. */
    highlight?: AgMultiSeriesGlowHighlightOptions<AgRangeBarHighlightStyleOptions, AgRangeBarHighlightStyleOptions>;
    /** Whether to group together (adjacently) separate bars. */
    grouped?: boolean;
    /** Configuration for styling series as separate segments. */
    segmentation?: AgSeriesSegmentation<AgSeriesShapeSegmentOptions>;
    /** Fixed width of each bar in the series. */
    width?: PixelSize;
    /** Ratio of the bandwidth (or specified width) to use for the width for each bar in the series. */
    widthRatio?: Ratio;
}

export interface AgRangeBarHighlightStyleOptions extends AgRangeBarSeriesStyle {
    /** The opacity of the whole series (line, fill, labels and markers, if any) */
    opacity?: Opacity;
}
export type AgRangeBarSeriesLabelFormatterParams<TDatum = DatumDefault> = AgRangeBarSeriesOptionsKeys<TDatum> &
    AgRangeBarSeriesOptionsNames;

export interface AgRangeBarSeriesOptionsKeys<TDatum = DatumDefault> {
    /** The key to use to retrieve x-values from the data. */
    xKey: DatumKey<TDatum>;
    /** The key to use to retrieve y-low-values from the data. */
    yLowKey: DatumKey<TDatum>;
    /** The key to use to retrieve y-high-values from the data. */
    yHighKey: DatumKey<TDatum>;
}

export interface AgRangeBarSeriesOptionsNames {
    /** A human-readable description of the x-values. If supplied, this will be shown in the default tooltip and passed to the tooltip renderer as one of the parameters. */
    xName?: string;
    /** A human-readable description of the y-values. If supplied, this will be shown in the default tooltip and passed to the tooltip renderer as one of the parameters. */
    yName?: string;
    /** A human-readable description of the y-low-values. If supplied, this will be shown in the default tooltip and passed to the tooltip renderer as one of the parameters. */
    yLowName?: string;
    /** A human-readable description of the y-high-values. If supplied, this will be shown in the default tooltip and passed to the tooltip renderer as one of the parameters. */
    yHighName?: string;
    /** Human-readable description of the y-values. If supplied, matching items with the same value will be toggled together. */
    legendItemName?: string;
}

export interface AgRangeBarSeriesOptions<TDatum = DatumDefault, TContext = ContextDefault>
    extends
        AgRangeBarSeriesOptionsKeys<TDatum>,
        AgRangeBarSeriesOptionsNames,
        AgRangeBarSeriesThemeableOptions<TDatum, TContext>,
        Omit<AgBaseSeriesOptions<TDatum, TContext>, 'highlight'>,
        AgBaseCartesianSeriesAxisOptions {
    /** Configuration for the Range Bar Series. */
    type: 'range-bar';
}
