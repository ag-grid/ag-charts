import type { AgCartesianSeriesOptions } from '../series/cartesian/cartesianSeriesTypes';
import type { FillOptions, StrokeOptions } from '../series/cartesian/commonOptions';
import type { AgAnnotationsOptions } from './annotationsOptions';
import type {
    AgAxisBaseIntervalOptions,
    AgAxisBaseTickOptions,
    AgAxisContinuousIntervalOptions,
    AgAxisLabelStylerParams,
    AgBaseAxisLabelOptions,
    AgBaseAxisLabelStyleOptions,
    AgBaseAxisOptions,
    AgBaseContinuousAxisOptions,
    AgCartesianAxisCaptionOptions,
    AgContinuousAxisOptions,
    AgNumericAxisFormattableLabelOptions,
    AgTimeAxisFormattableLabelFormat,
    AgTimeAxisFormattableLabelOptions,
    AgTimeInterval,
    AgTimeIntervalUnit,
} from './axisOptions';
import type { AgBandHighlightOptions } from './bandHighlightOptions';
import type { Styler } from './callbackOptions';
import type { AgBaseThemeableChartOptions, AgSeriesAreaOptions } from './chartOptions';
import type { AgChartLabelCollisionOptions } from './collisionAvoidanceOptions';
import type {
    AgBaseCrossLineLabelOptions,
    AgCrossLineThemeOptions,
    AgLineCrossLineOptions,
    AgRangeCrossLineOptions,
    AgRangeCrossLineThemeOptions,
} from './crossLineOptions';
import type {
    AgBaseCrosshairLabel,
    AgCrosshairLabel,
    AgCrosshairOptions,
    AgNumericAxisCrosshairOptions,
    AgTimeAxisCrosshairOptions,
} from './crosshairOptions';
import type { AgNumericValue, AgTimeValue } from './dataValues';
import type { AgAxesChartListeners, AgAxisListeners } from './eventOptions';
import type { AgChartLabelAutoFontSizeOptions, AgChartLabelFitOptions, AgChartLabelStyleOptions } from './labelOptions';
import type {
    AxisValue,
    ContextDefault,
    DatumDefault,
    Degree,
    FontFamilyFull,
    FontSize,
    PixelSize,
    Ratio,
    TextWrap,
} from './types';

/** Configuration for axes in cartesian charts. */
export interface AgBaseCartesianAxisOptions<
    LabelType = AgCartesianAxisLabelOptions<ContextDefault>,
    CrosshairLabelType = AgCrosshairLabel<any, ContextDefault>,
    TContext = ContextDefault,
> extends AgBaseAxisOptions<LabelType, TContext> {
    /** The position on the chart where the axis should be rendered. */
    position?: AgCartesianAxisPosition;
    /** Value on the first perpendicular axis' domain where this axis should intersect. */
    crossAt?: AgCartesianAxisCrossAt;
    /** Add cross-lines or regions corresponding to data values. */
    crossLines?: AgCartesianCrossLineOptions<AxisValue, TContext>[];
    /** Sets the axis thickness regardless of its content. */
    thickness?: PixelSize;
    /**
     * The maximum thickness of the axis, as a ratio of the chart's width or height depending on axis direction.
     * Used to prevent the axis from growing too large when labels or content are oversized.
     *
     * Default: `0.3`
     */
    maxThicknessRatio?: Ratio;
    /**
     * The space between this axis and the next axis towards the series area at the same `position`. The first
     * axis in `axes` at a position is the outermost, so `spacing` on the innermost axis has no effect.
     *
     * Default: `15`
     */
    spacing?: PixelSize;
    /** Configuration for the title shown next to the axis. */
    title?: AgCartesianAxisCaptionOptions;
    /** Configuration for the axis crosshair. */
    crosshair?: AgCrosshairOptions<CrosshairLabelType>;
    /** A map of event names to event listeners. */
    listeners?: AgAxisListeners<TContext>;
}

export interface AgCartesianAxisCrossAt {
    /** The value on the perpendicular axis' domain where this axis should intersect. */
    value: AgNumericValue | Date | string | string[];
    /**
     * Whether the axis should remain visible when the cross position is outside the perpendicular axis domain.
     *
     * Default: `true`
     */
    sticky?: boolean;
    /**
     * Whether the axis title is placed at the crossing point, or at the axis' `position` edge.
     *
     * Default: `'edge'`
     */
    titlePlacement?: AgCartesianAxisCrossAtPlacement;
    /**
     * Whether the axis labels are placed at the crossing point, or at the axis' `position` edge.
     *
     * Default: `'crossing'`
     */
    labelPlacement?: AgCartesianAxisCrossAtPlacement;
    /**
     * Whether the crosshair label is placed at the crossing point, or at the axis' `position` edge.
     *
     * Default: `'edge'`
     */
    crosshairLabelPlacement?: AgCartesianAxisCrossAtPlacement;
}

/** Where a component of a crossing axis is drawn: at the crossing point, or at the axis' `position` edge. */
export type AgCartesianAxisCrossAtPlacement = 'crossing' | 'edge';

export interface AgTimeAxisParentLevel<TContext = ContextDefault> {
    /** Enables parent level labels and ticks. */
    enabled?: boolean;
    /** Configuration for the axis labels, shown next to the ticks. */
    label?: AgTimeAxisParentLevelLabelOptions<TContext>;
    /** Configuration for the axis ticks. */
    tick?: AgAxisBaseTickOptions;
}

export interface AgTimeAxisParentLevelLabelOptions<TContext = ContextDefault> extends Omit<
    AgCartesianTimeAxisLabelOptions<TContext>,
    'maxWidth' | 'maxHeight' | 'minimumFontSize'
> {}

export interface AgCartesianAxisLabelOptions<TContext = ContextDefault>
    extends AgBaseCartesianAxisLabelOptions<TContext>, AgNumericAxisFormattableLabelOptions<TContext> {}

export interface AgCartesianTimeAxisLabelOptions<TContext = ContextDefault>
    extends AgBaseCartesianAxisLabelOptions<TContext>, AgTimeAxisFormattableLabelOptions<TContext> {}

export interface AgBaseCartesianAxisLabelOptions<TContext = ContextDefault> extends AgBaseAxisLabelOptions<TContext> {
    /**
     * The rotation of the axis labels in degrees. Given a list, each rotation is tried in order and the first at which every label on the axis fits is used.
     *
     * Default: `[0, 335]` on `category` axes, `0` on all other axes.
     */
    rotation?: Degree | Degree[];
    /**
     * Text wrapping strategy for long text.
     * - `'always'` will always wrap text to fit within the `maxWidth`.
     * - `'hyphenate'` is similar to `'always'`, but inserts a hyphen (`-`) if forced to wrap in the middle of a word.
     * - `'on-space'` will only wrap on white space: spaces, tabs and zero-width spaces (`\u200B`), but not on a non-breaking space (`\u00A0`).
     * - `'never'` disables text wrapping.
     *
     * Default: `'on-space'` on `category` axes, `'never'` on all other axes.
     */
    wrapping?: TextWrap;
    /**
     * Whether to truncate labels that still do not fit at the last rotation with an ellipsis (`...`). When `false`, those labels are hidden.
     *
     * Default: `true` on `category` axes, `false` on all other axes.
     */
    truncate?: boolean;
    /**
     * Maximum size of each label along the text direction, in pixels.
     *
     * Labels are also kept within the space the axis has available, clear of any scrollbar.
     * Text that still does not fit after wrapping, and shrinking towards `minimumFontSize` when set, is truncated with an ellipsis, or hidden when `truncate` is `false`.
     */
    maxWidth?: PixelSize;
    /**
     * Maximum size of each label across the text direction, in pixels.
     *
     * Labels are also kept within the space the axis has available, clear of any scrollbar.
     * Text that still does not fit after wrapping, and shrinking towards `minimumFontSize` when set, is truncated with an ellipsis, or hidden when `truncate` is `false`.
     */
    maxHeight?: PixelSize;
    /**
     * If a label does not fit within `maxWidth`, `maxHeight` or the space the axis has available, setting this
     * allows the label to pick a font size between its normal `fontSize` and `minimumFontSize` to fit.
     * The label is only truncated or hidden when it still does not fit at `minimumFontSize`.
     */
    minimumFontSize?: FontSize;
}

export interface AgGroupedCategoryAxisLabelOptions<TContext = ContextDefault> extends Omit<
    AgBaseAxisLabelOptions<TContext>,
    'itemStyler'
> {
    /**
     * The rotation of the leaf labels in degrees. Given a list, each rotation is tried in order and the first at which every leaf label fits is used.
     *
     * Default: `270` on a horizontal axis and `0` on a vertical axis.
     */
    rotation?: Degree | Degree[];
    /**
     * Text wrapping strategy for long text.
     * - `'always'` will always wrap text to fit within the `maxWidth`.
     * - `'hyphenate'` is similar to `'always'`, but inserts a hyphen (`-`) if forced to wrap in the middle of a word.
     * - `'on-space'` will only wrap on white space: spaces, tabs and zero-width spaces (`\u200B`), but not on a non-breaking space (`\u00A0`).
     * - `'never'` disables text wrapping.
     *
     * Default: `'on-space'`
     */
    wrapping?: TextWrap;
    /**
     * Whether to truncate labels that still do not fit at the last rotation with an ellipsis (`...`). When `false`, those labels are hidden.
     *
     * Default: `true`
     */
    truncate?: boolean;
    /**
     * Maximum size of each label along the text direction, in pixels.
     *
     * Labels are also kept within the space the axis has available, clear of any scrollbar.
     * Text that still does not fit after wrapping, and shrinking towards `minimumFontSize` when set, is truncated with an ellipsis, or hidden when `truncate` is `false`.
     */
    maxWidth?: PixelSize;
    /**
     * Maximum size of each label across the text direction, in pixels.
     *
     * Labels are also kept within the space the axis has available, clear of any scrollbar.
     * Text that still does not fit after wrapping, and shrinking towards `minimumFontSize` when set, is truncated with an ellipsis, or hidden when `truncate` is `false`.
     */
    maxHeight?: PixelSize;
    /**
     * If a label does not fit within `maxWidth`, `maxHeight` or the space the axis has available, setting this
     * allows the label to pick a font size between its normal `fontSize` and `minimumFontSize` to fit.
     * The label is only truncated or hidden when it still does not fit at `minimumFontSize`.
     */
    minimumFontSize?: FontSize;
    /** Function used to style axis labels. */
    itemStyler?: Styler<AgGroupedCategoryAxisLabelStylerParams<TContext>, AgBaseAxisLabelStyleOptions>;
}

export interface AgGroupedCategoryAxisLabelStylerParams<
    TContext = ContextDefault,
> extends AgAxisLabelStylerParams<TContext> {
    /** The depth of the label, used by `grouped-category` axes. */
    readonly depth: number;
}

export type AgCartesianAxesOptions<TContext = ContextDefault> = Record<string, AgCartesianAxisOptions<TContext>> & {
    x?: AgCartesianAxisOptions<TContext>;
    y?: AgCartesianAxisOptions<TContext>;
};

export interface AgBaseCartesianChartOptions<TDatum = DatumDefault, TContext = ContextDefault> {
    /** Axis configurations.
     *
     * Axes are referenced using a dictionary of axis definitions, where each axis is identified by a key.
     * The default keys are `x` and `y` for cartesian axes, or `radius` and `angle` for polar axes.
     *
     * See: [Axis Configuration](/r/axes-configuration/)
     */
    axes?: AgCartesianAxesOptions<TContext>;
    /** Series configurations. */
    series?: AgCartesianSeriesOptions<TDatum, TContext>[];
    /** Annotations configurations. */
    annotations?: AgAnnotationsOptions;
}

export interface AgGroupedCategoryDepthLabelOptions<TContext = ContextDefault> extends Pick<
    AgBaseAxisLabelOptions<TContext>,
    | 'enabled'
    | 'collision'
    | 'spacing'
    | 'border'
    | 'color'
    | 'cornerRadius'
    | 'fill'
    | 'fontFamily'
    | 'fontSize'
    | 'lineHeight'
    | 'fontStyle'
    | 'fontWeight'
    | 'padding'
> {
    /**
     * The rotation of the labels at this depth in degrees. Given a list, each rotation is tried in order and the first at which every label at this depth fits is used.
     *
     * Default: `270` on a horizontal axis and `0` on a vertical axis for the leaf labels. Above the leaf labels, `0` on a horizontal axis and `270` on a vertical axis.
     */
    rotation?: Degree | Degree[];
    /**
     * Text wrapping strategy for long text.
     * - `'always'` will always wrap text to fit within the `maxWidth`.
     * - `'hyphenate'` is similar to `'always'`, but inserts a hyphen (`-`) if forced to wrap in the middle of a word.
     * - `'on-space'` will only wrap on white space: spaces, tabs and zero-width spaces (`\u200B`), but not on a non-breaking space (`\u00A0`).
     * - `'never'` disables text wrapping.
     *
     * Default: `'on-space'`
     */
    wrapping?: TextWrap;
    /**
     * Whether to truncate labels that still do not fit at the last rotation with an ellipsis (`...`). When `false`, those labels are hidden.
     *
     * Default: `true`
     */
    truncate?: boolean;
    /**
     * Maximum size of each label along the text direction, in pixels.
     *
     * Labels are also kept within the space the axis has available, clear of any scrollbar.
     * Text that still does not fit after wrapping, and shrinking towards `minimumFontSize` when set, is truncated with an ellipsis, or hidden when `truncate` is `false`.
     */
    maxWidth?: PixelSize;
    /**
     * Maximum size of each label across the text direction, in pixels.
     *
     * Labels are also kept within the space the axis has available, clear of any scrollbar.
     * Text that still does not fit after wrapping, and shrinking towards `minimumFontSize` when set, is truncated with an ellipsis, or hidden when `truncate` is `false`.
     */
    maxHeight?: PixelSize;
    /**
     * If a label does not fit within `maxWidth`, `maxHeight` or the space the axis has available, setting this
     * allows the label to pick a font size between its normal `fontSize` and `minimumFontSize` to fit.
     * The label is only truncated or hidden when it still does not fit at `minimumFontSize`.
     */
    minimumFontSize?: FontSize;
}

export type AgGroupedCategoryDepthTickOptions = Pick<AgAxisBaseTickOptions, 'enabled' | 'stroke' | 'width'>;

export interface AgGroupedCategoryDepthOptions<TContext = ContextDefault> {
    /** Configuration for the axis labels at this depth level. */
    label?: AgGroupedCategoryDepthLabelOptions<TContext>;
    /** Configuration for the axis ticks at this depth level. */
    tick?: AgGroupedCategoryDepthTickOptions;
}

type AgAxisIntervalPlacement = 'on' | 'between';

export interface AgAxisCategoryIntervalOptions extends AgAxisBaseIntervalOptions {
    /**
     * Placement of ticks and labels relative to the category.
     *
     * Default: `'between'`
     */
    placement?: AgAxisIntervalPlacement;
}

export interface AgAxisDiscreteTimeIntervalOptions extends AgAxisContinuousIntervalOptions<
    AgTimeInterval | AgTimeIntervalUnit | number
> {
    /**
     * Placement of ticks and labels relative to the time interval.
     *
     * Default: `'between'`
     */
    placement?: AgAxisIntervalPlacement;
}

export type AgBandAlignment = 'justify' | 'start' | 'center' | 'end';

export interface AgCategoryAxisOptions<TContext = ContextDefault> extends AgBaseCartesianAxisOptions<
    AgBaseCartesianAxisLabelOptions<TContext>,
    AgBaseCrosshairLabel<TContext>,
    TContext
> {
    type?: 'category';
    /** Configuration for the axis ticks interval. */
    interval?: AgAxisCategoryIntervalOptions;
    /** The size of the gap between the categories as a proportion, between 0 and 1. This value is a fraction of the “step”, which is the interval between the start of a band and the start of the next band. */
    paddingInner?: Ratio;
    /** The padding on the outside i.e. left and right of the first and last category. In association with `paddingInner`, this value can be between 0 and 1. */
    paddingOuter?: Ratio;
    /** This property is for grouped column/bar series plotted on a category axis. It is a proportion between 0 and 1 which determines the size of the gap between the bars or columns within a single group along the axis. */
    groupPaddingInner?: Ratio;
    /** Configuration for the axis band highlight. */
    bandHighlight?: AgBandHighlightOptions;
    /**
     * The alignment of bands when used with bar-like series with fixed widths.
     *
     * Default: `'justify'`
     */
    bandAlignment?: AgBandAlignment;
    /**
     * Set to `true` to prevent bars with `null`, `undefined` or missing values from taking up space in each category.
     *
     * Default: `false`
     */
    skipNullBars?: boolean;
}

type AgGroupedCategoryAxisTickOptions = Omit<AgAxisBaseTickOptions, 'size'>;

export interface AgGroupedCategoryAxisOptions<TContext = ContextDefault> extends Omit<
    AgBaseCartesianAxisOptions<AgGroupedCategoryAxisLabelOptions<TContext>, AgBaseCrosshairLabel<TContext>, TContext>,
    'tick'
> {
    type?: 'grouped-category';
    /** The size of the gap between the categories as a proportion, between 0 and 1. This value is a fraction of the “step”, which is the interval between the start of a band and the start of the next band. */
    paddingInner?: Ratio;
    /** This property is for grouped column/bar series plotted on a category axis. It is a proportion between 0 and 1 which determines the size of the gap between the bars or columns within a single group along the axis. */
    groupPaddingInner?: Ratio;
    /** An array of depth options, starting from the leafs. */
    depthOptions?: AgGroupedCategoryDepthOptions<TContext>[];
    /** Configuration for the axis ticks. */
    tick?: AgGroupedCategoryAxisTickOptions;
    /** Configuration for the axis band highlight. */
    bandHighlight?: AgBandHighlightOptions;
    /**
     * The maximum thickness of the axis, as a ratio of the chart's width or height depending on axis direction.
     * Used to prevent the axis from growing too large when labels or content are oversized.
     *
     * Default: `0.5`
     */
    maxThicknessRatio?: Ratio;
}

export interface AgTimeAxisOptions<TContext = ContextDefault>
    extends
        Omit<
            AgBaseCartesianAxisOptions<
                AgCartesianTimeAxisLabelOptions<TContext>,
                AgCrosshairLabel<AgTimeAxisFormattableLabelFormat, TContext>,
                TContext
            >,
            'interval'
        >,
        AgContinuousAxisOptions<AgTimeValue, AgTimeInterval | AgTimeIntervalUnit | number> {
    type?: 'time';
    /** Options for labels and ticks for the parent level intervals. */
    parentLevel?: AgTimeAxisParentLevel<TContext>;
    /** Add cross-lines or regions corresponding to data values. */
    crossLines?: AgCartesianCrossLineOptions<AgTimeValue, TContext>[];
    /** Configuration for the axis crosshair. */
    crosshair?: AgTimeAxisCrosshairOptions<AgCrosshairLabel<AgTimeAxisFormattableLabelFormat, TContext>>;
}

export interface AgUnitTimeAxisOptions<TContext = ContextDefault>
    extends
        Omit<
            AgBaseCartesianAxisOptions<
                AgCartesianTimeAxisLabelOptions<TContext>,
                AgCrosshairLabel<AgTimeAxisFormattableLabelFormat, TContext>,
                TContext
            >,
            'interval'
        >,
        AgBaseContinuousAxisOptions<AgTimeValue> {
    type?: 'unit-time';
    /** Add cross-lines or regions corresponding to data values. */
    crossLines?: AgCartesianCrossLineOptions<AgTimeValue, TContext>[];
    /** Options for labels and ticks for the parent level intervals. */
    parentLevel?: AgTimeAxisParentLevel<TContext>;
    /** The size of each band. A unit keyword (or number), or an object describing the interval. */
    unit?: AgTimeInterval | AgTimeIntervalUnit;
    /** Configuration for the axis ticks interval. */
    interval?: AgAxisDiscreteTimeIntervalOptions;
    /** The size of the gap between the categories as a proportion, between 0 and 1. This value is a fraction of the “step”, which is the interval between the start of a band and the start of the next band. */
    paddingInner?: Ratio;
    /** The padding on the outside i.e. left and right of the first and last category. In association with `paddingInner`, this value can be between 0 and 1. */
    paddingOuter?: Ratio;
    /** This property is for grouped column/bar series plotted on a category axis. It is a proportion between 0 and 1 which determines the size of the gap between the bars or columns within a single group along the axis. */
    groupPaddingInner?: Ratio;
    /** Configuration for the axis band highlight. */
    bandHighlight?: AgBandHighlightOptions;
    /**
     * The alignment of bands when used with bar-like series with fixed widths.
     *
     * Default: `'justify'`
     */
    bandAlignment?: AgBandAlignment;
    /**
     * Set to `true` to prevent bars with `null`, `undefined` or missing values from taking up space in each category.
     *
     * Default: `false`
     */
    skipNullBars?: boolean;
}

export interface AgOrdinalTimeAxisOptions<TContext = ContextDefault> extends AgBaseCartesianAxisOptions<
    AgCartesianTimeAxisLabelOptions<TContext>,
    AgCrosshairLabel<AgTimeAxisFormattableLabelFormat, TContext>,
    TContext
> {
    type?: 'ordinal-time';
    /** Add cross-lines or regions corresponding to data values. */
    crossLines?: AgCartesianCrossLineOptions<AgTimeValue, TContext>[];
    /** Options for labels and ticks for the parent level intervals. */
    parentLevel?: AgTimeAxisParentLevel<TContext>;
    /** Configuration for the axis ticks interval. */
    interval?: AgAxisDiscreteTimeIntervalOptions;
    /** The size of the gap between the categories as a proportion, between 0 and 1. This value is a fraction of the “step”, which is the interval between the start of a band and the start of the next band. */
    paddingInner?: Ratio;
    /** The padding on the outside i.e. left and right of the first and last category. In association with `paddingInner`, this value can be between 0 and 1. */
    paddingOuter?: Ratio;
    /** This property is for grouped column/bar series plotted on a category axis. It is a proportion between 0 and 1 which determines the size of the gap between the bars or columns within a single group along the axis. */
    groupPaddingInner?: Ratio;
    /** Configuration for the axis band highlight. */
    bandHighlight?: AgBandHighlightOptions;
    /**
     * The alignment of bands when used with bar-like series with fixed widths.
     *
     * Default: `'justify'`
     */
    bandAlignment?: AgBandAlignment;
    /**
     * Set to `true` to prevent bars with `null`, `undefined` or missing values from taking up space in each category.
     *
     * Default: `false`
     */
    skipNullBars?: boolean;
}

export interface AgNumberAxisOptions<TContext = ContextDefault>
    extends
        Omit<
            AgBaseCartesianAxisOptions<
                AgCartesianAxisLabelOptions<TContext>,
                AgCrosshairLabel<string, TContext>,
                TContext
            >,
            'interval'
        >,
        AgContinuousAxisOptions<AgNumericValue, AgNumericValue> {
    type?: 'number';
    /** Add cross-lines or regions corresponding to data values. */
    crossLines?: AgCartesianCrossLineOptions<AgNumericValue, TContext>[];
    /** Configuration for the axis crosshair. */
    crosshair?: AgNumericAxisCrosshairOptions<AgCrosshairLabel<string, TContext>>;
}

export interface AgLogAxisOptions<TContext = ContextDefault>
    extends
        Omit<
            AgBaseCartesianAxisOptions<
                AgCartesianAxisLabelOptions<TContext>,
                AgCrosshairLabel<string, TContext>,
                TContext
            >,
            'interval'
        >,
        AgContinuousAxisOptions<AgNumericValue, AgNumericValue> {
    type?: 'log';
    /** The base of the logarithm used. */
    base?: number;
    /** Add cross-lines or regions corresponding to data values. */
    crossLines?: AgCartesianCrossLineOptions<AgNumericValue, TContext>[];
    /** Configuration for the axis crosshair. */
    crosshair?: AgNumericAxisCrosshairOptions<AgCrosshairLabel<string, TContext>>;
}

/**
 * A number axis drawn along part of the series area, for series that share the chart with others, such as volume bars below a price line. It does not zoom.
 */
export interface AgInsetNumberAxisOptions<TContext = ContextDefault>
    extends
        Omit<
            AgBaseCartesianAxisOptions<
                AgCartesianAxisLabelOptions<TContext>,
                AgCrosshairLabel<string, TContext>,
                TContext
            >,
            'interval'
        >,
        AgContinuousAxisOptions<AgNumericValue, AgNumericValue> {
    type: 'inset-number';
    /** Add cross-lines or regions corresponding to data values. */
    crossLines?: AgCartesianCrossLineOptions<AgNumericValue, TContext>[];
    /**
     * The length of the axis, as a ratio of the series area. The axis starts at the end where its minimum value sits, or at the opposite end when `reverse` is `true`.
     */
    lengthRatio: Ratio;
}

export type AgCartesianAxisPosition = 'top' | 'right' | 'bottom' | 'left';

export type AgCartesianAxisOptions<TContext = ContextDefault> =
    | AgNumberAxisOptions<TContext>
    | AgInsetNumberAxisOptions<TContext>
    | AgLogAxisOptions<TContext>
    | AgCategoryAxisOptions<TContext>
    | AgOrdinalTimeAxisOptions<TContext>
    | AgTimeAxisOptions<TContext>
    | AgUnitTimeAxisOptions<TContext>
    | AgGroupedCategoryAxisOptions<TContext>;

export type AgCartesianAxisType<TContext = ContextDefault> = NonNullable<AgCartesianAxisOptions<TContext>['type']>;

/** This is the configuration shared by all types of axis. */
export interface AgCartesianAxisThemeOptions<T> {
    /** An object with axis theme overrides for the `top` positioned axes. Same configs apply here as one level above. For example, to rotate labels by 45 degrees in 'top' positioned axes one can use `top: { label: { rotation: 45 } } }`. */
    // eslint-disable-next-line sonarjs/use-type-alias
    top?: Omit<T, 'position' | 'type' | 'crossLines'>;
    /** An object with axis theme overrides for the `right` positioned axes. Same configs apply here as one level above. */
    right?: Omit<T, 'position' | 'type' | 'crossLines'>;
    /** An object with axis theme overrides for the `bottom` positioned axes. Same configs apply here as one level above. */
    bottom?: Omit<T, 'position' | 'type' | 'crossLines'>;
    /** An object with axis theme overrides for the `left` positioned axes. Same configs apply here as one level above. */
    left?: Omit<T, 'position' | 'type' | 'crossLines'>;
}

export interface AgBaseCartesianThemeOptions<
    TDatum = DatumDefault,
    TContext = ContextDefault,
> extends AgBaseThemeableChartOptions<TDatum, TContext> {
    /** Axis configurations. */
    axes?: AgCartesianAxesTheme<TContext>;
    /** Configuration relating to the series area. */
    seriesArea?: AgCartesianSeriesAreaThemableOptions;
    /** A map of event names to event listeners. */
    listeners?: AgAxesChartListeners<TDatum, TContext>;
}

export interface AgCartesianSeriesAreaThemableOptions extends AgSeriesAreaOptions {
    /** Styles applied to every Background Region. */
    backgroundRegions?: AgSeriesAreaBackgroundRegion;
}

export interface AgCartesianSeriesAreaOptions extends AgSeriesAreaOptions {
    /** Rectangular regions filled behind the series, each bounded by value ranges on an x-axis and a y-axis. */
    backgroundRegions?: AgSeriesAreaBackgroundRegion[];
}

export interface AgCartesianAxesCrossLineThemeOptions<CrossLineLabelType = AgBaseCrossLineLabelOptions> {
    /** Theme configuration for Cross Lines. */
    crossLines?: AgCartesianCrossLineThemeOptions<CrossLineLabelType>;
}

export interface AgCartesianCrossLineThemeOptions<
    LabelType = AgBaseCrossLineLabelOptions,
> extends AgCrossLineThemeOptions<LabelType> {
    /** Theme options for `range` Cross Lines only, taking precedence over the options for every Cross Line. */
    range?: AgCartesianRangeCrossLineThemeOptions<LabelType>;
}

export interface AgCartesianRangeCrossLineThemeOptions<LabelType = AgBaseCrossLineLabelOptions>
    extends AgRangeCrossLineThemeOptions<LabelType>, AgCartesianRangeCrossLinePaddingOptions {}

export interface AgCartesianAxesTheme<TContext = ContextDefault> {
    /** This extends the common axis configuration with options specific to number axes. */
    number?: AgNumberAxisThemeOptions<AgCartesianCrossLineLabelOptions, TContext>;
    /** This extends the common axis configuration with options specific to inset number axes. */
    'inset-number'?: AgInsetNumberAxisThemeOptions<AgCartesianCrossLineLabelOptions, TContext>;
    /** This extends the common axis configuration with options specific to number axes. */
    log?: AgLogAxisThemeOptions<AgCartesianCrossLineLabelOptions, TContext>;
    /** This extends the common axis configuration with options specific to category axes. */
    category?: AgCategoryAxisThemeOptions<AgCartesianCrossLineLabelOptions, TContext>;
    /** This extends the common axis configuration with options specific to time axes. */
    time?: AgContinuousTimeAxisThemeOptions<AgCartesianCrossLineLabelOptions, TContext>;
    /** This extends the common axis configuration with options specific to ordinal-time axes. */
    'ordinal-time'?: AgOrdinalTimeAxisThemeOptions<AgCartesianCrossLineLabelOptions, TContext>;
    /** This extends the common axis configuration with options specific to grouped-category axes. */
    'grouped-category'?: AgGroupedCategoryAxisThemeOptions<AgCartesianCrossLineLabelOptions, TContext>;
    /** This extends the common axis configuration with options specific to unit-time axes. */
    'unit-time'?: AgUnitTimeAxisThemeOptions<AgCartesianCrossLineLabelOptions, TContext>;
}

export type AgContinuousCartesianAxesTheme<TContext = ContextDefault> = Pick<
    AgCartesianAxesTheme<TContext>,
    'number' | 'log' | 'time'
>;

type ThemeOmittedAxisOptions = 'type' | 'crossLines';

export interface AgNumberAxisThemeOptions<CrossLineLabelType = AgBaseCrossLineLabelOptions, TContext = ContextDefault>
    extends
        Omit<AgNumberAxisOptions<TContext>, ThemeOmittedAxisOptions>,
        AgCartesianAxisThemeOptions<AgNumberAxisOptions<TContext>>,
        AgCartesianAxesCrossLineThemeOptions<CrossLineLabelType> {}

export interface AgInsetNumberAxisThemeOptions<
    CrossLineLabelType = AgBaseCrossLineLabelOptions,
    TContext = ContextDefault,
>
    extends
        Omit<AgInsetNumberAxisOptions<TContext>, ThemeOmittedAxisOptions | 'lengthRatio'>,
        AgCartesianAxisThemeOptions<Omit<AgInsetNumberAxisOptions<TContext>, 'lengthRatio'>>,
        AgCartesianAxesCrossLineThemeOptions<CrossLineLabelType> {}

export interface AgLogAxisThemeOptions<CrossLineLabelType = AgBaseCrossLineLabelOptions, TContext = ContextDefault>
    extends
        Omit<AgLogAxisOptions<TContext>, ThemeOmittedAxisOptions>,
        AgCartesianAxisThemeOptions<AgLogAxisOptions<TContext>>,
        AgCartesianAxesCrossLineThemeOptions<CrossLineLabelType> {}

export interface AgCategoryAxisThemeOptions<CrossLineLabelType = AgBaseCrossLineLabelOptions, TContext = ContextDefault>
    extends
        Omit<AgCategoryAxisOptions<TContext>, ThemeOmittedAxisOptions>,
        AgCartesianAxisThemeOptions<AgCategoryAxisOptions<TContext>>,
        AgCartesianAxesCrossLineThemeOptions<CrossLineLabelType> {}

export interface AgOrdinalTimeAxisThemeOptions<
    CrossLineLabelType = AgBaseCrossLineLabelOptions,
    TContext = ContextDefault,
>
    extends
        Omit<AgOrdinalTimeAxisOptions<TContext>, ThemeOmittedAxisOptions>,
        AgCartesianAxisThemeOptions<AgOrdinalTimeAxisOptions<TContext>>,
        AgCartesianAxesCrossLineThemeOptions<CrossLineLabelType> {}

export interface AgGroupedCategoryAxisThemeOptions<
    CrossLineLabelType = AgBaseCrossLineLabelOptions,
    TContext = ContextDefault,
>
    extends
        Omit<AgGroupedCategoryAxisOptions<TContext>, ThemeOmittedAxisOptions>,
        AgCartesianAxisThemeOptions<AgGroupedCategoryAxisOptions<TContext>>,
        AgCartesianAxesCrossLineThemeOptions<CrossLineLabelType> {}

export interface AgContinuousTimeAxisThemeOptions<
    CrossLineLabelType = AgBaseCrossLineLabelOptions,
    TContext = ContextDefault,
>
    extends
        Omit<AgTimeAxisOptions<TContext>, ThemeOmittedAxisOptions>,
        AgCartesianAxisThemeOptions<AgTimeAxisOptions<TContext>>,
        AgCartesianAxesCrossLineThemeOptions<CrossLineLabelType> {}

export interface AgUnitTimeAxisThemeOptions<CrossLineLabelType = AgBaseCrossLineLabelOptions, TContext = ContextDefault>
    extends
        Omit<AgUnitTimeAxisOptions<TContext>, ThemeOmittedAxisOptions>,
        AgCartesianAxisThemeOptions<AgUnitTimeAxisOptions<TContext>>,
        AgCartesianAxesCrossLineThemeOptions<CrossLineLabelType> {}

/**
 * Where a Cross Line label sits. The first token names the edge the label sits against, outside a range's band
 * unless prefixed with `inside`; the second positions it along that edge. `start` and `end` follow the chart's
 * text direction. Which values apply depends on the Cross Line type and its axis:
 *
 * - On a y-axis line: `top`, `top-left`, `top-right`, `bottom`, `bottom-left`, `bottom-right`, `left`, `right`,
 *   `inside`, `inside-left`, `inside-right`, and their `start`/`end` twins.
 * - On an x-axis line: `top`, `bottom`, `left`, `left-top`, `left-bottom`, `right`, `right-top`, `right-bottom`,
 *   `inside`, `inside-top`, `inside-bottom`, and their `start`/`end` twins. `inside-start` and `inside-end` are the
 *   same as `inside-top` and `inside-bottom`, whatever the text direction.
 * - On a range: every value.
 */
export type AgCartesianCrossLineLabelPlacement =
    | 'top'
    | 'bottom'
    | 'left'
    | 'right'
    | 'start'
    | 'end'
    | 'top-left'
    | 'top-right'
    | 'top-start'
    | 'top-end'
    | 'bottom-left'
    | 'bottom-right'
    | 'bottom-start'
    | 'bottom-end'
    | 'left-top'
    | 'left-bottom'
    | 'right-top'
    | 'right-bottom'
    | 'start-top'
    | 'start-bottom'
    | 'end-top'
    | 'end-bottom'
    | 'inside'
    | 'inside-top'
    | 'inside-bottom'
    | 'inside-left'
    | 'inside-right'
    | 'inside-start'
    | 'inside-end'
    | 'inside-top-left'
    | 'inside-top-right'
    | 'inside-top-start'
    | 'inside-top-end'
    | 'inside-bottom-left'
    | 'inside-bottom-right'
    | 'inside-bottom-start'
    | 'inside-bottom-end';

/** A Cartesian axis Cross Line rendered as a single line at `value`. The label supports `placement` and `rotation`. */
export interface AgCartesianLineCrossLineOptions<
    TValue = AxisValue,
    TContext = ContextDefault,
> extends AgLineCrossLineOptions<TValue, AgCartesianCrossLineLabelOptions, TContext> {}

/** A Cartesian axis Cross Line rendered as a shaded band spanning `range`. The label supports `placement` and `rotation`. */
export interface AgCartesianRangeCrossLineOptions<TValue = AxisValue, TContext = ContextDefault>
    extends
        AgRangeCrossLineOptions<TValue, AgCartesianCrossLineLabelOptions, TContext>,
        AgCartesianRangeCrossLinePaddingOptions {}

export interface AgCartesianRangeCrossLinePaddingOptions {
    /**
     * Minimum distance between a label inside the Cross Line and every edge of its range.
     * A negative value moves the label into the stroke, but never past the edge.
     *
     * Default: `2`
     */
    padding?: PixelSize;
}

export type AgCartesianCrossLineOptions<TValue = AxisValue, TContext = ContextDefault> =
    AgCartesianLineCrossLineOptions<TValue, TContext> | AgCartesianRangeCrossLineOptions<TValue, TContext>;

export interface AgCartesianCrossLineLabelOptions
    extends AgBaseCrossLineLabelOptions, AgChartLabelFitOptions, AgChartLabelAutoFontSizeOptions {
    /**
     * Where to place the label. An array is tried in order, and the first placement that fits is used.
     *
     * Default: `['top', 'bottom']`
     */
    placement?: AgCartesianCrossLineLabelPlacement | AgCartesianCrossLineLabelPlacement[];
    /** The rotation of the Cross Line label in degrees. */
    rotation?: Degree;
    /** Configuration for how the Cross Line label behaves when it collides with other chart elements. */
    collision?: AgChartLabelCollisionOptions;
    /**
     * Set to `true` to keep the space the label reserves outside the series area while the Cross Line is zoomed or panned out of view, so the series area does not move as it leaves and returns.
     *
     * Default: `false`
     */
    reserveSpace?: boolean;
}

export interface AgSeriesAreaBackgroundRegion extends FillOptions, StrokeOptions {
    /** The bounds of the region on an x-axis. Omit to span the full width of the series area. */
    xRange?: AgSeriesAreaBackgroundRegionRange;
    /** The bounds of the region on a y-axis. Omit to span the full height of the series area. */
    yRange?: AgSeriesAreaBackgroundRegionRange;
    /**
     * Minimum distance between a label inside the region and every edge of the region.
     * A negative value moves the label into the stroke, but never past the edge.
     *
     * Default: `2`
     */
    padding?: PixelSize;
    /** Configuration for the label displayed with the region. */
    label?: AgSeriesAreaBackgroundRegionLabel;
}

export interface AgSeriesAreaBackgroundRegionRange {
    /** The key of the axis in the `axes` dictionary that this range applies to. */
    axis?: string;
    /** The axis value where the region starts. Omit to extend the region to the edge of the series area. */
    start?: AxisValue;
    /** The axis value where the region ends. Omit to extend the region to the edge of the series area. */
    end?: AxisValue;
}

export interface AgSeriesAreaBackgroundRegionLabel
    extends Omit<AgChartLabelStyleOptions, 'fontFamily'>, AgChartLabelFitOptions, AgChartLabelAutoFontSizeOptions {
    /** The font family to use for the label. A single family name, or an array of names used as fallbacks. */
    fontFamily?: FontFamilyFull;
    /**
     * Where to place the label. An array is tried in order, and the first placement that fits is used.
     *
     * Default: `['top', 'bottom']`
     */
    placement?: AgCartesianCrossLineLabelPlacement | AgCartesianCrossLineLabelPlacement[];
    /** Configuration for how the Background Region label behaves when it collides with other chart elements. */
    collision?: AgChartLabelCollisionOptions;
    /** The rotation of the Background Region label in degrees. */
    rotation?: Degree;
    /** The text to show in the label. */
    text?: string;
    /**
     * Distance in pixels between the label and the region edge it is placed against. Negative values move the label towards, or past, the edge.
     *
     * Default: `0` when the label has a `fill` or an enabled `border`; `5` otherwise.
     */
    spacing?: PixelSize;
    /** The horizontal offset in pixels for the label.
     *
     * Default: `0`
     */
    xOffset?: PixelSize;
    /** The vertical offset in pixels for the label.
     *
     * Default: `0`
     */
    yOffset?: PixelSize;
}
