import type {
    ContextCallbackParams,
    DatumItemCallbackParams,
    HighlightState,
    SelectionState,
    SeriesCallbackParams,
    Styler,
} from '../../chart/callbackOptions';
import type { AgCrosshairSnapMode } from '../../chart/crosshairOptions';
import type { AgDropShadowOptions, AgItemShadowStyle, AgItemShadowStylerParams } from '../../chart/dropShadowOptions';
import type {
    AgChartLabelAutoFontSizeOptions,
    AgChartLabelCollisionFitOptions,
    AgChartLabelOptions,
    AgSeriesLabelPlacementStyleOptions,
} from '../../chart/labelOptions';
import type { AgCssColorOrRef } from '../../chart/themeParamsOptions';
import type { AgSeriesTooltip } from '../../chart/tooltipOptions';
import type { AgLineDashName, ContextDefault, DatumDefault, DatumKey, Opacity, PixelSize } from '../../chart/types';
import type { AgInterpolationType } from '../interpolationOptions';
import type { AgSeriesMarkerOptions, AgSeriesMarkerStyle } from '../markerOptions';
import type {
    AgBaseCartesianThemeableOptions,
    AgBaseSeriesOptions,
    AgMarkerHighlightStyleOptions,
    AgMultiSeriesGlowHighlightOptions,
    AgSeriesSegmentation,
    AgSeriesShapeSegmentOptions,
} from '../seriesOptions';
import type { AgCartesianSeriesTooltipRendererParams } from './cartesianSeriesTooltipOptions';
import type {
    AgBaseCartesianSeriesAxisOptions,
    FillOptions,
    LineDashOptions,
    ResolvedLineDash,
    StrokeOptions,
} from './commonOptions';

export interface AgRangeAreaSeriesStylerParams<TDatum, TContext>
    extends
        SeriesCallbackParams<HighlightState, SelectionState>,
        ContextCallbackParams<TContext>,
        AgRangeAreaSeriesOptionsKeys<TDatum>,
        Required<AgRangeAreaSeriesStyle> {}

export interface AgRangeAreaSeriesLineStyle extends StrokeOptions, LineDashOptions {
    /** Styling for the markers used in the item.  */
    marker?: AgSeriesMarkerStyle;
}

export interface AgRangeAreaSeriesStyleItems {
    /** Configuration for the `yLowKey` line. */
    low?: AgRangeAreaSeriesLineStyle;
    /** Configuration for the `yHighKey` line. */
    high?: AgRangeAreaSeriesLineStyle;
}

export interface AgRangeAreaSeriesStyle extends FillOptions {
    /** Configuration used for the range area series low and high lines. */
    item?: AgRangeAreaSeriesStyleItems;
}

export type AgRangeAreaSeriesItemType = 'low' | 'high';

export interface AgRangeAreaSeriesTooltipRendererParams<TDatum = DatumDefault, TContext = ContextDefault>
    extends
        Omit<AgCartesianSeriesTooltipRendererParams<TDatum, TContext>, 'xKey' | 'xName' | 'yKey' | 'yName'>,
        AgRangeAreaSeriesOptionsKeys<TDatum>,
        AgRangeAreaSeriesOptionsNames,
        Omit<AgSeriesMarkerStyle, 'shape'> {
    /** The type of datum. This can be `high` or `low`. */
    itemType: AgRangeAreaSeriesItemType;
}

export interface AgRangeAreaSeriesItemStylerParams<TDatum, TContext>
    extends
        AgRangeAreaSeriesOptionsKeys<TDatum>,
        DatumItemCallbackParams<AgRangeAreaSeriesItemType, TDatum, HighlightState>,
        ContextCallbackParams<TContext>,
        AgItemShadowStylerParams,
        Required<Omit<AgSeriesMarkerStyle, 'lineDash'>>,
        ResolvedLineDash {
    /** The type of datum. This can be `high` or `low`. */
    itemType: AgRangeAreaSeriesItemType;
}

export interface AgRangeAreaSeriesLabelOptions<TDatum, TParams, TContext = ContextDefault>
    extends
        AgChartLabelOptions<TDatum, TParams, TContext>,
        AgChartLabelCollisionFitOptions,
        AgChartLabelAutoFontSizeOptions,
        AgSeriesLabelPlacementStyleOptions {
    /**
     * Where to render series labels relative to the area. Either a single placement or an ordered
     * fallback list tried in turn until one fits.
     *
     * Default: `['outside', 'inside']`
     */
    placement?: AgRangeAreaSeriesLabelPlacement | AgRangeAreaSeriesLabelPlacement[];
    /** Spacing in pixels between the label and the edge of the marker. */
    spacing?: PixelSize;
}

export type AgRangeAreaSeriesLabelPlacement = 'inside' | 'outside';

export type AgRangeAreaSeriesLabelFormatterParams<TDatum = DatumDefault> = AgRangeAreaSeriesOptionsKeys<TDatum> &
    AgRangeAreaSeriesOptionsNames;

export interface AgRangeAreaMarker<TDatum, TContext> extends AgSeriesMarkerOptions<
    TDatum,
    AgRangeAreaSeriesItemStylerParams<TDatum, TContext>,
    TContext
> {
    /** Function used to return formatting for individual markers, based on the supplied information.*/
    itemStyler?: Styler<AgRangeAreaSeriesItemStylerParams<TDatum, TContext>, AgSeriesMarkerStyle & AgItemShadowStyle>;
}

export interface AgRangeAreaSeriesLineThemeableOptions<TDatum, TContext> extends StrokeOptions, LineDashOptions {
    /** Styling configuration for the markers used in the series.  */
    marker?: AgRangeAreaMarker<TDatum, TContext>;
}

export interface AgRangeAreaSeriesItemMarker<TDatum, TContext> extends Omit<
    AgSeriesMarkerOptions<TDatum, never, TContext>,
    'itemStyler'
> {}

// statically assert that AgRangeAreaSeriesItemMarker matches AgRangeAreaMarker with `itemStyler` omitted.
type AreExact<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
true satisfies AreExact<
    AgRangeAreaSeriesItemMarker<unknown, unknown>,
    Omit<AgRangeAreaMarker<unknown, unknown>, 'itemStyler'>
>;

export interface AgRangeAreaSeriesItemLineThemeableOptions<TDatum, TContext> extends StrokeOptions, LineDashOptions {
    /** Styling configuration for the markers used in the series.  */
    marker?: AgRangeAreaSeriesItemMarker<TDatum, TContext>;
}

export interface AgRangeAreaSeriesItemThemeableOptions<TDatum, TContext> {
    /** Configuration for the `yLowKey` line. */
    low?: AgRangeAreaSeriesItemLineThemeableOptions<TDatum, TContext>;
    /** Configuration for `yHighKey` line. */
    high?: AgRangeAreaSeriesItemLineThemeableOptions<TDatum, TContext>;
}

/** The values of a datum that the crosshair can snap to. */
export type AgRangeAreaCrosshairSnapValue = 'yLow' | 'yHigh';

export interface AgRangeAreaSeriesThemeableOptions<TDatum = DatumDefault, TContext = ContextDefault>
    extends FillOptions, AgBaseCartesianThemeableOptions<TDatum, TContext> {
    /**
     * The values of the highlighted datum that the value-axis crosshair snaps to.
     *
     * Default: `['yLow', 'yHigh']`
     */
    crosshairSnapTo?: AgRangeAreaCrosshairSnapValue[];
    /**
     * Whether the crosshair snaps to every value in `crosshairSnapTo`, or only the one nearest the pointer.
     *
     * Default: `'all'`
     */
    crosshairSnapMode?: AgCrosshairSnapMode;
    /** Configuration for the markers used in the series.  */
    marker?: AgRangeAreaMarker<TDatum, TContext>;
    /** The colour for the stroke. A colour string, or a theme-colour reference object. */
    stroke?: AgCssColorOrRef;
    /** The width of the stroke in pixels. */
    strokeWidth?: PixelSize;
    /** The opacity of the stroke colour. */
    strokeOpacity?: Opacity;
    /** The dash pattern for the stroke: a stock pattern name, or an array specifying the length in pixels of alternating dashes and gaps. */
    lineDash?: PixelSize[] | AgLineDashName;
    /** The initial offset of the dashed line in pixels. */
    lineDashOffset?: PixelSize;
    /** Configuration used for distinct styling of the low and high lines. */
    item?: AgRangeAreaSeriesItemThemeableOptions<TDatum, TContext>;
    /** Configuration for the line used in the series. */
    interpolation?: AgInterpolationType;
    /** Configuration for the labels shown on top of data points. */
    label?: AgRangeAreaSeriesLabelOptions<TDatum, AgRangeAreaSeriesLabelFormatterParams<TDatum>, TContext>;
    /** Configuration for the shadow used behind the series items. */
    shadow?: AgDropShadowOptions;
    /** Series-specific tooltip configuration. */
    tooltip?: AgSeriesTooltip<AgRangeAreaSeriesTooltipRendererParams<TDatum, TContext>>;
    /** Set to `true` to connect across missing data points. */
    connectMissingData?: boolean;
    /** Function used to return formatting for entire series, based on the given parameters.*/
    styler?: Styler<AgRangeAreaSeriesStylerParams<TDatum, TContext>, AgRangeAreaSeriesStyle>;
    /** Configuration for highlighting when a series or legend item is hovered over. */
    highlight?: AgMultiSeriesGlowHighlightOptions<AgMarkerHighlightStyleOptions, AgMarkerHighlightStyleOptions>;
    /** Configuration for styling series as separate segments. */
    segmentation?: AgSeriesSegmentation<AgSeriesShapeSegmentOptions>;
    /** Style options for the fill of areas where the `yHigh` line is below the `yLow` line. */
    invertedStyle?: AgRangeAreaSeriesInvertedStyle;
}

export type AgRangeAreaSeriesInvertedStyle = FillOptions & {
    enabled?: boolean;
};

export interface AgRangeAreaSeriesOptionsKeys<TDatum = DatumDefault> {
    /** The key to use to retrieve x-values from the data. */
    xKey: DatumKey<TDatum>;
    /** The key to use to retrieve y-low-values from the data. */
    yLowKey: DatumKey<TDatum>;
    /** The key to use to retrieve y-high-values from the data. */
    yHighKey: DatumKey<TDatum>;
}

export interface AgRangeAreaSeriesOptionsNames {
    /** A human-readable description of the x-values. If supplied, this will be shown in the default tooltip and passed to the tooltip renderer as one of the parameters. */
    xName?: string;
    /** A human-readable description of the y-low-values. If supplied, this will be shown in the default tooltip and passed to the tooltip renderer as one of the parameters. */
    yLowName?: string;
    /** A human-readable description of the y-high-values. If supplied, this will be shown in the default tooltip and passed to the tooltip renderer as one of the parameters. */
    yHighName?: string;
    /** A human-readable description of the y-values. If supplied, this will be shown in the default tooltip and passed to the tooltip renderer as one of the parameters. */
    yName?: string;
    /** Human-readable description of the y-values. If supplied, matching items with the same value will be toggled together. */
    legendItemName?: string;
}

export interface AgRangeAreaSeriesOptions<TDatum = DatumDefault, TContext = ContextDefault>
    extends
        Omit<AgBaseSeriesOptions<TDatum, TContext>, 'highlight'>,
        AgBaseCartesianSeriesAxisOptions,
        AgRangeAreaSeriesOptionsKeys<TDatum>,
        AgRangeAreaSeriesOptionsNames,
        AgRangeAreaSeriesThemeableOptions<TDatum, TContext> {
    /** Configuration for the Range Area Series. */
    type: 'range-area';
}
