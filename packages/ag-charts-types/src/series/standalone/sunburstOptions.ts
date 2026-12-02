import type {
    ContextCallbackParams,
    DatumCallbackParams,
    HierarchyHighlightState,
    Styler,
} from '../../chart/callbackOptions';
import type { AgChartLabelCollisionOptions } from '../../chart/collisionAvoidanceOptions';
import type {
    AgDropShadowOptions,
    AgGlowOptions,
    AgItemShadowStyle,
    AgItemShadowStylerParams,
} from '../../chart/dropShadowOptions';
import type { AgChartAutoSizedLabelOptions, AgChartAutoSizedSecondaryLabelOptions } from '../../chart/labelOptions';
import type { AgSeriesTooltip, AgSeriesTooltipRendererParams } from '../../chart/tooltipOptions';
import type { ContextDefault, CssColor, DatumDefault, DatumKey, Opacity, PixelSize, Ratio } from '../../chart/types';
import type {
    AgColorScale,
    AgColorType,
    FillOptions,
    ItemPaddingOptions,
    StrokeOptions,
    TextOptions,
    TextOrSegments,
} from '../cartesian/commonOptions';
import type { AgBaseSeriesOptions, AgBaseSeriesThemeableOptions, AgGlowHighlightStyleOptions } from '../seriesOptions';

export type AgSunburstHighlightState = HierarchyHighlightState;

export interface AgSunburstSeriesTooltipRendererParams<TDatum, TContext = ContextDefault>
    extends
        AgSeriesTooltipRendererParams<TDatum, TContext>,
        AgSunburstSeriesOptionsKeys<TDatum>,
        AgSunburstSeriesOptionsNames,
        AgSunburstSeriesStyle {
    /** The depth of the datum in the hierarchy. */
    depth: number;
}

export interface AgSunburstSeriesHighlightStyle extends AgSunburstSeriesStyle, AgGlowHighlightStyleOptions {
    /** Opacity to apply to the sector its labels. */
    opacity?: Opacity;
}

export interface AgSunburstSeriesHighlightOptions {
    /**
     * Whether highlighting is enabled.
     *
     * Default: `true`
     */
    enabled?: boolean;
    /** Style for nodes within the hovered branch. */
    highlightedBranch?: AgSunburstSeriesHighlightStyle;
    /**
     * Style for the directly hovered node.
     *
     * Default: `{ glow: { enabled: true } }`
     */
    highlightedItem?: AgSunburstSeriesHighlightStyle;
    /** Style for other nodes within the hovered branch. */
    unhighlightedItem?: AgSunburstSeriesHighlightStyle;
    /**
     * Style for nodes outside of the hovered branch.
     *
     * Default: `{ opacity: 0.5 }`
     */
    unhighlightedBranch?: AgSunburstSeriesHighlightStyle;
}

export interface AgSunburstInnerLabel extends TextOptions {
    /** The text to show in the inner label. */
    text: TextOrSegments;
    /** The spacing in pixels before and after the inner label. */
    spacing?: PixelSize;
}

export interface AgSunburstInnerLabelThemeOptions extends Omit<AgSunburstInnerLabel, 'text'> {}

export interface AgSunburstInnerCircle {
    /** The fill for the inner circle. A colour string, or an object for a gradient, pattern, or image fill. */
    fill: AgColorType;
    /** The opacity of the fill for the inner circle. */
    fillOpacity?: Opacity;
}

export interface AgSunburstSeriesLabelOptions<TDatum, TContext = ContextDefault> extends Omit<
    AgChartAutoSizedLabelOptions<TDatum, AgSunburstSeriesLabelFormatterParams<TDatum>, TContext>,
    'collision'
> {
    /** Configuration controlling whether a label that still does not fit its bounds is kept or hidden. */
    collision?: AgChartLabelCollisionOptions;
}

export interface AgSunburstSeriesSecondaryLabelOptions<TDatum, TContext = ContextDefault> extends Omit<
    AgChartAutoSizedSecondaryLabelOptions<TDatum, AgSunburstSeriesLabelFormatterParams<TDatum>, TContext>,
    'collision'
> {
    /** Configuration controlling whether a label that still does not fit its bounds is kept or hidden. */
    collision?: AgChartLabelCollisionOptions;
}

export interface AgSunburstSeriesThemeableOptions<TDatum = DatumDefault, TContext = ContextDefault>
    extends Omit<AgBaseSeriesThemeableOptions<TDatum, TContext>, 'highlight' | 'showInLegend'>, ItemPaddingOptions {
    /** Options for the label in a sector. */
    label?: AgSunburstSeriesLabelOptions<TDatum, TContext>;
    /** Options for a secondary, smaller label in a sector - displayed under the primary label. */
    secondaryLabel?: AgSunburstSeriesSecondaryLabelOptions<TDatum, TContext>;
    /** Apply rounded corners to each sector. */
    cornerRadius?: PixelSize;
    /** Configuration for the shadow used behind the sectors. */
    shadow?: AgDropShadowOptions;
    /** Configuration for the glow around the sectors. The `highlight` options override it, field by field. Off unless set: `glow: {}` turns it on. */
    glow?: AgGlowOptions;
    /** The ratio of the inner radius of the series. Carves a hole at the centre of the series. */
    innerRadiusRatio?: Ratio;
    /** The size in pixels of the hole carved at the centre of the series, measured outwards from the centre. Must be greater than zero, and is added to any hole `innerRadiusRatio` carves. It is not capped: a value that reaches the series radius leaves the sectors no room, so nothing is rendered. */
    innerRadiusSize?: PixelSize;
    /** Configuration for the area at the centre of the series. Has no effect unless `innerRadiusRatio` or `innerRadiusSize` is set. */
    innerCircle?: AgSunburstInnerCircle;
    /** Configuration for the labels at the centre of the series. Has no effect unless `innerRadiusRatio` or `innerRadiusSize` is set. */
    innerLabels?: AgSunburstInnerLabelThemeOptions;
    /**
     * The gap, in pixels, between neighbouring sectors, both within a ring and between one ring and the next. The edge of the hole and the outer edge of the outermost ring stay where they are.
     *
     * __Note:__ A sector that is narrower than its share of the gap is not drawn.
     */
    gap?: PixelSize;
    /**
     * Minimum distance between text and the edges of the sectors.
     * A negative value moves the text into the stroke, but never past the edge.
     *
     * Default: `2`
     *
     * @deprecated Use `itemPadding` instead.
     */
    padding?: PixelSize;
    /** The colours to cycle through for the fills of the sectors. An array of colour strings, or fill objects for gradients, patterns, or images. */
    fills?: AgColorType[];
    /** The colours to cycle through for the strokes of the sectors. */
    strokes?: CssColor[];
    /** The opacity of the fill for the sectors. */
    fillOpacity?: Opacity;
    /** The opacity of the stroke for the sectors. */
    strokeOpacity?: Opacity;
    /** The width in pixels of the stroke for the sectors. */
    strokeWidth?: PixelSize;
    /** Configuration for colour scale with fills, domain, and mode. */
    colorScale?: AgColorScale;
    /** Series-specific tooltip configuration. */
    tooltip?: AgSeriesTooltip<AgSunburstSeriesTooltipRendererParams<TDatum, TContext>>;
    /** A callback function for adjusting the styles of a particular Sunburst sector based on the input parameters. */
    itemStyler?: Styler<AgSunburstSeriesItemStylerParams<TDatum, TContext>, AgSunburstSeriesStyle & AgItemShadowStyle>;
    /** Highlight configuration for the series. */
    highlight?: AgSunburstSeriesHighlightOptions;
}

export interface AgSunburstSeriesOptions<TDatum = DatumDefault, TContext = ContextDefault>
    extends
        Omit<
            AgBaseSeriesOptions<TDatum, TContext>,
            'highlight' | 'highlightStyle' | 'showInLegend' | 'selection' | 'focusIndex'
        >,
        AgSunburstSeriesOptionsKeys<TDatum>,
        AgSunburstSeriesOptionsNames,
        Omit<AgSunburstSeriesThemeableOptions<TDatum, TContext>, 'innerLabels'> {
    /** Configuration for the Sunburst Series. */
    type: 'sunburst';
    /** Configuration for the labels at the centre of the series. Has no effect unless `innerRadiusRatio` or `innerRadiusSize` is set. */
    innerLabels?: AgSunburstInnerLabel[];
}

export interface AgSunburstSeriesOptionsKeys<TDatum = DatumDefault> {
    /** The name of the node key containing the label. */
    labelKey?: DatumKey<TDatum>;
    /** The name of the node key containing a secondary label. */
    secondaryLabelKey?: DatumKey<TDatum>;
    /** The name of the node key containing the children. Defaults to `children`. */
    childrenKey?: DatumKey<TDatum>;
    /** The name of the node key containing the size value. */
    sizeKey?: DatumKey<TDatum>;
    /** The name of the node key containing the colour value. This value (along with `colorScale` config) will be used to determine the segment colour. */
    colorKey?: DatumKey<TDatum>;
}

export interface AgSunburstSeriesOptionsNames {
    /** A human-readable description of the size values. If supplied, this will be shown in the default tooltip and passed to the tooltip renderer as one of the parameters. */
    sizeName?: string;
    /** A human-readable description of the colour values. If supplied, this will be shown in the default tooltip and passed to the tooltip renderer as one of the parameters. */
    colorName?: string;
}

/** The parameters of the Sunburst series formatter function */
export interface AgSunburstSeriesItemStylerParams<TDatum, TContext = ContextDefault>
    extends
        DatumCallbackParams<TDatum, AgSunburstHighlightState>,
        ContextCallbackParams<TContext>,
        AgItemShadowStylerParams,
        AgSunburstSeriesOptionsKeys<TDatum>,
        Required<AgSunburstSeriesStyle> {
    /** The depth of the datum in the hierarchy. */
    depth: number;
}

export interface AgSunburstSeriesLabelFormatterParams<TDatum = DatumDefault>
    extends AgSunburstSeriesOptionsKeys<TDatum>, AgSunburstSeriesOptionsNames {
    /** The depth of the datum in the hierarchy. */
    depth: number;
}

/** The formatted style of a Sunburst sector. */
export interface AgSunburstSeriesStyle extends FillOptions, StrokeOptions {}
