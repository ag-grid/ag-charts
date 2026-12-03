import type { ContextCallbackParams, DatumCallbackParams, HighlightState, Styler } from '../../chart/callbackOptions';
import type {
    AgDropShadowOptions,
    AgGlowOptions,
    AgItemShadowStyle,
    AgItemShadowStylerParams,
} from '../../chart/dropShadowOptions';
import type {
    AgChartLabelAutoFontSizeOptions,
    AgChartLabelFitOptions,
    AgChartLabelOptions,
} from '../../chart/labelOptions';
import type { AgSeriesTooltip, AgSeriesTooltipRendererParams } from '../../chart/tooltipOptions';
import type { ContextDefault, DatumDefault, DatumKey, GeoJSON, PixelSize } from '../../chart/types';
import type {
    AgColorScale,
    FillOptions,
    LineDashOptions,
    ResolvedLineDash,
    StrokeOptions,
} from '../cartesian/commonOptions';
import type {
    AgBaseSeriesOptions,
    AgBaseSeriesThemeableOptions,
    AgHighlightStyleOptions,
    AgMultiSeriesGlowHighlightOptions,
} from '../seriesOptions';

export interface AgMapShapeSeriesTooltipRendererParams<TDatum, TContext = ContextDefault>
    extends
        AgSeriesTooltipRendererParams<TDatum, TContext>,
        AgMapShapeSeriesOptionsKeys<TDatum>,
        AgMapShapeSeriesOptionsNames,
        AgMapShapeSeriesStyle {}

export type AgMapShapeSeriesStyle = FillOptions & StrokeOptions & LineDashOptions;

export type AgMapShapeSeriesLabelFormatterParams<TDatum = DatumDefault> = AgMapShapeSeriesOptionsKeys<TDatum> &
    AgMapShapeSeriesOptionsNames;

export type AgMapShapeSeriesItemStylerParams<TDatum = DatumDefault, TContext = ContextDefault> = DatumCallbackParams<
    TDatum,
    HighlightState
> &
    ContextCallbackParams<TContext> &
    AgItemShadowStylerParams &
    AgMapShapeSeriesOptionsKeys<TDatum> &
    Required<Omit<AgMapShapeSeriesStyle, 'lineDash'>> &
    ResolvedLineDash;

export interface AgMapShapeSeriesOptionsKeys<TDatum = DatumDefault> {
    /** The name of the node key containing the id value. */
    idKey?: DatumKey<TDatum>;
    /** The name of the node key containing the colour value. This value (along with `colorScale` config) will be used to determine the segment colour. */
    colorKey?: DatumKey<TDatum>;
    /** The key to use to retrieve values from the data to use as labels inside shapes. */
    labelKey?: DatumKey<TDatum>;
}

export interface AgMapShapeSeriesOptionsNames {
    /** A human-readable description of the id-values. If supplied, this will be shown in the default tooltip and passed to the tooltip renderer as one of the parameters. */
    idName?: string;
    /** A human-readable description of the colour values. If supplied, this will be shown in the default tooltip and passed to the tooltip renderer as one of the parameters. */
    colorName?: string;
    /** A human-readable description of the label values. If supplied, this will be shown in the default tooltip and passed to the tooltip renderer as one of the parameters. */
    labelName?: string;
}

export interface AgMapShapeSeriesLabelOptions<TDatum, TParams, TContext = ContextDefault>
    extends AgChartLabelOptions<TDatum, TParams, TContext>, AgChartLabelFitOptions, AgChartLabelAutoFontSizeOptions {}

export interface AgMapShapeSeriesThemeableOptions<TDatum = DatumDefault, TContext = ContextDefault>
    extends
        AgMapShapeSeriesStyle,
        Omit<AgBaseSeriesThemeableOptions<TDatum, TContext>, 'highlightStyle' | 'highlight'> {
    /** Configuration for colour scale with fills, domain, and mode. */
    colorScale?: AgColorScale;
    /** Configuration for the labels shown inside the shape. */
    label?: AgMapShapeSeriesLabelOptions<TDatum, AgMapShapeSeriesLabelFormatterParams<TDatum>, TContext>;
    /**
     * Distance between the shape edges and the text.
     * A negative value moves the text into the stroke, but never past the edge.
     *
     * Default: `2`
     */
    padding?: PixelSize;
    /**
     * The gap, in pixels, between neighbouring regions. Each region is pulled in by half the gap along every border it
     * shares with a region drawn by a `map-shape` series, so a region with `gap: 4` next to a region with `gap: 0`
     * leaves 2 pixels between them.
     *
     * Coastlines and other edges with no neighbouring region stay where they are.
     *
     * __Note:__ A region that is narrower than its share of the gap is not drawn.
     *
     * Default: `0`
     */
    gap?: PixelSize;
    /** Configuration for the shadow used behind the series items. */
    shadow?: AgDropShadowOptions;
    /** Configuration for the glow around the shapes. The `highlight` options override it, field by field. Off unless set: `glow: {}` turns it on. */
    glow?: AgGlowOptions;
    /** Series-specific tooltip configuration. */
    tooltip?: AgSeriesTooltip<AgMapShapeSeriesTooltipRendererParams<TDatum, TContext>>;
    /** A callback function for adjusting the styles of a particular Map shape based on the input parameters. */
    itemStyler?: Styler<AgMapShapeSeriesItemStylerParams<TDatum, TContext>, AgMapShapeSeriesStyle & AgItemShadowStyle>;
    /** Configuration for highlighting when a series or legend item is hovered over. */
    highlight?: AgMultiSeriesGlowHighlightOptions<AgHighlightStyleOptions, AgHighlightStyleOptions>;
}

export interface AgMapShapeSeriesOptions<TDatum = DatumDefault, TContext = ContextDefault>
    extends
        Omit<AgBaseSeriesOptions<TDatum, TContext>, 'highlightStyle' | 'highlight'>,
        AgMapShapeSeriesOptionsKeys<TDatum>,
        AgMapShapeSeriesOptionsNames,
        AgMapShapeSeriesThemeableOptions<TDatum, TContext> {
    /** Configuration for the Map Shape Series. */
    type: 'map-shape';
    /** GeoJSON data. */
    topology?: GeoJSON;
    /**
     * The property to reference in the topology to match up with data.
     *
     * Default: `name`
     */
    topologyIdKey?: string;
    /** The title to use for the series. */
    title?: string;
    /**
     * The text to display in the legend for this series.
     * If multiple series share this value, they will be merged for the legend toggle behaviour.
     */
    legendItemName?: string;
}
