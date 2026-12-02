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
import type {
    AgChartAutoSizedLabelOptions,
    AgChartAutoSizedSecondaryLabelOptions,
    AgChartLabelAutoFontSizeOptions,
    AgChartLabelCollisionFitOptions,
    AgChartLabelOptions,
} from '../../chart/labelOptions';
import type { AgSelectionOptions, AgSelectionStyleOptions } from '../../chart/selectionOptions';
import type { AgSeriesTooltip, AgSeriesTooltipRendererParams } from '../../chart/tooltipOptions';
import type {
    ContextDefault,
    CssColor,
    DatumDefault,
    DatumKey,
    Opacity,
    PixelSize,
    TextAlign,
    VerticalAlign,
} from '../../chart/types';
import type {
    AgColorScale,
    AgColorType,
    FillOptions,
    ItemPaddingOptions,
    StrokeOptions,
} from '../cartesian/commonOptions';
import type { AgBaseSeriesOptions, AgBaseSeriesThemeableOptions, AgGlowHighlightStyleOptions } from '../seriesOptions';

export type AgTreemapHighlightState = HierarchyHighlightState;

export interface AgTreemapSeriesTooltipRendererParams<TDatum, TContext = ContextDefault>
    extends
        AgSeriesTooltipRendererParams<TDatum, TContext>,
        AgTreemapSeriesOptionsKeys<TDatum>,
        AgTreemapSeriesOptionsNames,
        FillOptions,
        StrokeOptions {
    /** The depth of the datum in the hierarchy. */
    depth: number;
}

export interface AgTreemapSeriesGroupStyle extends FillOptions, StrokeOptions {}

export interface AgTreemapSeriesGroupLabelOptions<TDatum, TContext = ContextDefault>
    extends
        AgChartLabelOptions<TDatum, AgTreemapSeriesLabelFormatterParams<TDatum>, TContext>,
        Omit<AgChartLabelCollisionFitOptions, 'collision'>,
        AgChartLabelAutoFontSizeOptions {
    /**
     * Configuration controlling the spacing kept from obstacles and whether a label that cannot be
     * placed clear of every obstacle is kept at its least-overflowing placement or hidden.
     */
    collision?: AgChartLabelCollisionOptions;
    /** The distance between the tiles and the title. */
    spacing?: PixelSize;
    /**
     * Horizontal position of the label within the group header.
     *
     * Default: `'left'`
     */
    textAlign?: TextAlign;
    /**
     * Vertical position of the label within the group header, which grows to fit a wrapped label up to a third of the group's height.
     *
     * Default: `'middle'`
     */
    verticalAlign?: VerticalAlign;
}

export interface AgTreemapSeriesGroupLayout<TDatum, TContext = ContextDefault> {
    /** Options for the label in a group. */
    label?: AgTreemapSeriesGroupLabelOptions<TDatum, TContext>;
    /** The distance between the edges of the outer-most title to the edges of the group. */
    padding?: PixelSize;
    /** Gap between adjacent groups. */
    gap?: PixelSize;
    /** Whether the group can be highlighted. */
    interactive?: boolean;
}

export interface AgTreemapSeriesGroupOptions<TDatum, TContext = ContextDefault>
    extends AgTreemapSeriesGroupStyle, AgTreemapSeriesGroupLayout<TDatum, TContext> {
    /** Apply rounded corners to each group. */
    cornerRadius?: PixelSize;
    /** Configuration for the shadow used behind the groups. */
    shadow?: AgDropShadowOptions;
    /** Configuration for the glow around the groups. The `highlight` options override it, field by field. Off unless set: `glow: {}` turns it on. */
    glow?: AgGlowOptions;
    /** The colours to cycle through for the fills of the groups, by their depth in the hierarchy. An array of colour strings, or fill objects for gradients, patterns, or images. */
    fills?: AgColorType[];
    /** Highlight overrides for groups. */
    highlight?: AgTreemapSeriesGroupHighlightOptions;
}

export interface AgTreemapSeriesTileStyle extends FillOptions, StrokeOptions {}

export interface AgTreemapSeriesTileLabelAlignmentOptions {
    /**
     * Horizontal position of the label within the tile.
     *
     * Default: `'center'`
     */
    textAlign?: TextAlign;
    /**
     * Vertical position of the label within the tile. Labels sharing a vertical position, or too tall to sit
     * apart, stack with the primary label above the secondary one.
     *
     * Default: `'middle'`
     */
    verticalAlign?: VerticalAlign;
}

export interface AgTreemapSeriesTileLabelOptions<TDatum, TContext = ContextDefault>
    extends
        Omit<AgChartAutoSizedLabelOptions<TDatum, AgTreemapSeriesLabelFormatterParams<TDatum>, TContext>, 'collision'>,
        AgTreemapSeriesTileLabelAlignmentOptions {
    /** Configuration controlling whether a label that still does not fit its bounds is kept or hidden. */
    collision?: AgChartLabelCollisionOptions;
}

export interface AgTreemapSeriesTileSecondaryLabelOptions<TDatum, TContext = ContextDefault>
    extends
        Omit<
            AgChartAutoSizedSecondaryLabelOptions<TDatum, AgTreemapSeriesLabelFormatterParams<TDatum>, TContext>,
            'collision'
        >,
        AgTreemapSeriesTileLabelAlignmentOptions {
    /** Configuration controlling whether a label that still does not fit its bounds is kept or hidden. */
    collision?: AgChartLabelCollisionOptions;
}

export interface AgTreemapSeriesTileLayout<TDatum, TContext = ContextDefault> extends ItemPaddingOptions {
    /** Options for the label in a tile. */
    label?: AgTreemapSeriesTileLabelOptions<TDatum, TContext>;
    /** Options for a secondary, smaller label in a tile. */
    secondaryLabel?: AgTreemapSeriesTileSecondaryLabelOptions<TDatum, TContext>;
    /**
     * Distance between the tile edges and the text.
     * A negative value moves the text into the stroke, but never past the edge.
     *
     * Default: `2`
     *
     * @deprecated Use `itemPadding` instead.
     */
    padding?: PixelSize;
    /** Gap between adjacent tile. */
    gap?: PixelSize;
}

export interface AgTreemapSeriesTileHighlightStyle extends AgTreemapSeriesTileStyle, AgGlowHighlightStyleOptions {
    /** Opacity to apply to the tile and its labels. */
    opacity?: Opacity;
}

export interface AgTreemapSeriesTileHighlightOptions {
    /**
     * Whether highlighting is enabled for tiles.
     *
     * Default: `true`
     */
    enabled?: boolean;
    /** Style for tiles within the hovered branch. */
    highlightedBranch?: AgTreemapSeriesTileHighlightStyle;
    /**
     * Style for the directly hovered tile.
     *
     * Default: `{ glow: { enabled: true } }`
     */
    highlightedItem?: AgTreemapSeriesTileHighlightStyle;
    /** Style for other tiles within the hovered branch. */
    unhighlightedItem?: AgTreemapSeriesTileHighlightStyle;
    /**
     * Style for tiles outside of the hovered branch.
     *
     * Default: `{ opacity: 0.5 }`
     */
    unhighlightedBranch?: AgTreemapSeriesTileHighlightStyle;
}

export interface AgTreemapSeriesGroupHighlightStyle extends FillOptions, StrokeOptions, AgGlowHighlightStyleOptions {
    /** Opacity to apply to the group tile and its child tiles. */
    opacity?: Opacity;
}

export interface AgTreemapSeriesGroupHighlightOptions {
    /**
     * Whether highlighting is enabled for groups.
     *
     * Default: `true`
     */
    enabled?: boolean;
    /**
     * Style for the hovered group.
     *
     * Default: `{ glow: { enabled: true } }`
     */
    highlightedItem?: AgTreemapSeriesGroupHighlightStyle;
    /** Style for groups that are not hovered when another group is active. */
    unhighlightedItem?: AgTreemapSeriesGroupHighlightStyle;
}

export interface AgTreemapSeriesTileOptions<TDatum, TContext = ContextDefault>
    extends AgTreemapSeriesTileStyle, AgTreemapSeriesTileLayout<TDatum, TContext> {
    /** Apply rounded corners to each tile. */
    cornerRadius?: PixelSize;
    /** Configuration for the shadow used behind the tiles. */
    shadow?: AgDropShadowOptions;
    /** Configuration for the glow around the tiles. The `highlight` options override it, field by field. Off unless set: `glow: {}` turns it on. */
    glow?: AgGlowOptions;
    /** Highlight overrides for tiles. */
    highlight?: AgTreemapSeriesTileHighlightOptions;
    /** Selection overrides for tiles. */
    selection?: AgSelectionOptions<AgSelectionStyleOptions, AgSelectionStyleOptions>;
}

export interface AgTreemapSeriesThemeableOptions<TDatum = DatumDefault, TContext = ContextDefault> extends Omit<
    AgBaseSeriesThemeableOptions<TDatum, TContext>,
    'highlight' | 'selection' | 'showInLegend'
> {
    /** The colours to cycle through for the fills of the groups and tiles. An array of colour strings, or fill objects for gradients, patterns, or images. */
    fills?: AgColorType[];
    /** The colours to cycle through for the strokes of the groups and tiles. */
    strokes?: CssColor[];
    /** Configuration for colour scale with fills, domain, and mode. */
    colorScale?: AgColorScale;
    /** Options for group nodes (i.e. nodes WITH children). */
    group?: AgTreemapSeriesGroupOptions<TDatum, TContext>;
    /** Options for leaf nodes (i.e. nodes WITHOUT children). */
    tile?: AgTreemapSeriesTileOptions<TDatum, TContext>;
    /** Series-specific tooltip configuration. */
    tooltip?: AgSeriesTooltip<AgTreemapSeriesTooltipRendererParams<TDatum, TContext>>;
    /** A callback function for adjusting the styles of a particular tile based on the input parameters. */
    itemStyler?: Styler<AgTreemapSeriesItemStylerParams<TDatum, TContext>, AgTreemapSeriesStyle & AgItemShadowStyle>;
}

export interface AgTreemapSeriesOptions<TDatum = DatumDefault, TContext = ContextDefault>
    extends
        Omit<
            AgBaseSeriesOptions<TDatum, TContext>,
            'highlight' | 'highlightStyle' | 'showInLegend' | 'selection' | 'focusIndex'
        >,
        AgTreemapSeriesOptionsKeys<TDatum>,
        AgTreemapSeriesOptionsNames,
        AgTreemapSeriesThemeableOptions<TDatum, TContext> {
    /** Configuration for the Treemap Series. */
    type: 'treemap';
}

export interface AgTreemapSeriesOptionsKeys<TDatum = DatumDefault> {
    /** The name of the node key containing the label. */
    labelKey?: DatumKey<TDatum>;
    /** The name of the node key containing a secondary label. */
    secondaryLabelKey?: DatumKey<TDatum>;
    /** The name of the node key containing the children. Defaults to `children`. */
    childrenKey?: DatumKey<TDatum>;
    /** The name of the node key containing the size value. */
    sizeKey?: DatumKey<TDatum>;
    /** The name of the node key containing the colour value. This value (along with `colorScale` config) will be used to determine the tile colour. */
    colorKey?: DatumKey<TDatum>;
}

export interface AgTreemapSeriesOptionsNames {
    /** A human-readable description of the size values. If supplied, this will be shown in the default tooltip and passed to the tooltip renderer as one of the parameters. */
    sizeName?: string;
    /** A human-readable description of the colour values. If supplied, this will be shown in the default tooltip and passed to the tooltip renderer as one of the parameters. */
    colorName?: string;
}

/** The parameters of the Treemap series formatter function. */
export interface AgTreemapSeriesItemStylerParams<TDatum, TContext = ContextDefault>
    extends
        DatumCallbackParams<TDatum, AgTreemapHighlightState>,
        ContextCallbackParams<TContext>,
        AgItemShadowStylerParams,
        AgTreemapSeriesOptionsKeys<TDatum>,
        AgTreemapSeriesStyle {
    /** The depth of the datum in the hierarchy. */
    depth: number;
}

export interface AgTreemapSeriesLabelFormatterParams<TDatum = DatumDefault>
    extends AgTreemapSeriesOptionsKeys<TDatum>, AgTreemapSeriesOptionsNames {
    /** The depth of the datum in the hierarchy. */
    depth: number;
}

/** The formatted style of a Treemap tile. */
export interface AgTreemapSeriesStyle extends FillOptions, StrokeOptions {}
