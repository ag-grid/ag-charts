import type { AgStateSerializableGroupingValueType, AgStateSerializableValueType } from '../api/stateTypes';
import type {
    AgColorType,
    FillOptions,
    LineDashOptions,
    Padding,
    StrokeOptions,
    TextOptions,
    Toggleable,
    Visible,
} from '../series/cartesian/commonOptions';
import type { AgToolbarButtonActionEvent, ToolbarButton, ToolbarSwitch } from './buttonOptions';
import type { AgNumericValue } from './dataValues';
import type { AgCssColorOrRef } from './themeParamsOptions';
import type { AgTooltipRendererResult } from './tooltipOptions';
import type { AgMarkerShape, AgMarkerShapeFn, ContextDefault, CssColor, Opacity, PixelSize, Ratio } from './types';

// *********
// * Theme *
// *********/

export interface AgAnnotationsThemeableOptions<TContext = ContextDefault> extends AgAnnotationsOptions<TContext> {
    // Lines
    line?: AgLineAnnotationStyles;
    'horizontal-line'?: AgCrossLineAnnotationStyles;
    'vertical-line'?: AgCrossLineAnnotationStyles;

    // Channels
    'disjoint-channel'?: AgDisjointChannelAnnotationStyles;
    'parallel-channel'?: AgParallelChannelAnnotationStyles;

    // Fibonaccis
    'fibonacci-retracement'?: AgFibonacciAnnotationStyles;
    'fibonacci-retracement-trend-based'?: AgFibonacciAnnotationStyles;

    // Texts
    callout?: AgCalloutAnnotationStyles;
    comment?: AgCommentAnnotationStyles;
    note?: AgNoteAnnotationStyles;
    text?: AgTextAnnotationStyles;
    'anchored-text'?: AgTextAnnotationStyles;
    'anchored-note'?: AgNoteAnnotationStyles;

    // Shapes
    arrow?: AgLineAnnotationStyles;
    'arrow-up'?: AgShapeAnnotationStyles;
    'arrow-down'?: AgShapeAnnotationStyles;

    // Measurers
    'date-range'?: AgMeasurerAnnotationStyles;
    'price-range'?: AgMeasurerAnnotationStyles;
    'date-price-range'?: AgMeasurerAnnotationStyles;
    'quick-date-price-range'?: AgQuickMeasurerAnnotationStyles;

    // Events
    'event-marker'?: AgEventMarkerAnnotationStyles;
}

export interface AgAnnotationAxesButtons extends Toggleable {
    /** Which axis should display the annotation buttons. */
    axes?: 'x' | 'y' | 'xy';
}

/** Configuration for annotation drag handle styling. */
export interface AgAnnotationHandleStyles extends FillOptions, StrokeOptions, LineDashOptions {}

// Lines
export interface AgLineAnnotationStyles
    extends Extendable, Writeable, Visible, StrokeOptions, LineOptions, AgAnnotationAxes {
    /** Configuration for the drag handles. */
    handle?: AgAnnotationHandleStyles;
    /** Configuration for the line text. */
    text?: AgLineAnnotationTextStyles;
}

export interface AgCrossLineAnnotationStyles extends Writeable, Visible, StrokeOptions, LineOptions {
    /** Configuration for the annotation axis label. */
    axisLabel?: AgCrossLineAxisLabel;
    /** Configuration for the drag handle. */
    handle?: AgAnnotationHandleStyles;
    /** Configuration for the line text. */
    text?: AgLineAnnotationTextStyles;
}

// Channels
/** Configuration for disjoint channel annotation styling. */
export interface AgDisjointChannelAnnotationStyles extends AgChannelAnnotationStyles {}
export interface AgParallelChannelAnnotationStyles extends AgChannelAnnotationStyles {
    /** Configuration for the line in the middle of the channel. */
    middle?: AgChannelAnnotationMiddle;
}

// Fibonaccis
export interface AgFibonacciAnnotationStyles extends AgLineAnnotationStyles {
    /** Configuration for the fibonacci ratio labels. */
    label?: TextOptions;
    /** Whether to show the fills between the Fibonacci range lines. */
    showFill?: boolean;
    /**
     * The opacity of the fills between the Fibonacci range lines.
     *
     * Default: `0.15`
     */
    fillOpacity?: Opacity;
    /** Whether the Fibonacci range lines are multicoloured. */
    isMultiColor?: boolean;
    /** The colours to cycle through for the strokes of the Fibonacci lines. */
    strokes?: CssColor[];
    /** The colour for the strokes of the Fibonacci lines if isMultiColor is `false`. */
    rangeStroke?: CssColor;
    /** The number of fibonacci range bands. */
    bands?: 10 | 6 | 4;
}

// Texts
export interface AgTextAnnotationStyles extends TextOptions, Writeable, Visible, AgAnnotationAxes {
    /** Configuration for the drag handles. */
    handle?: AgAnnotationHandleStyles;
}

/** Configuration for callout annotation styling. */
export interface AgCalloutAnnotationStyles extends AgTextAnnotationStyles, StrokeOptions, FillOptions {}

/** Configuration for comment annotation styling. */
export interface AgCommentAnnotationStyles extends AgTextAnnotationStyles, StrokeOptions, FillOptions {}

export interface AgNoteAnnotationStyles extends AgTextAnnotationStyles {
    /** The fill and stroke for note icon. */
    background?: AgNoteAnnotationBackground;
    /** The marker drawn at the note's point. */
    marker?: AgAnnotationMarker;
    /** @deprecated v15.1.0 Use `marker.fill` instead. */
    fill?: AgColorType;
    /** @deprecated v15.1.0 Use `marker.fillOpacity` instead. */
    fillOpacity?: Opacity;
    /** @deprecated v15.1.0 Use `marker.stroke` instead. */
    stroke?: AgCssColorOrRef;
    /** @deprecated v15.1.0 Use `marker.strokeOpacity` instead. */
    strokeOpacity?: Opacity;
    /** @deprecated v15.1.0 Use `marker.strokeWidth` instead. */
    strokeWidth?: PixelSize;
}

// Shapes
export interface AgShapeAnnotationStyles extends Writeable, Visible, FillOptions, AgAnnotationAxes {
    /** Configuration for the drag handles. */
    handle?: AgAnnotationHandleStyles;
}

// Measurers
export interface AgMeasurerAnnotationStyles
    extends StrokeOptions, LineOptions, Extendable, Writeable, Visible, AgAnnotationAxes {
    /** Configuration for the background fill. */
    background?: FillOptions;
    /** Configuration for the drag handles. */
    handle?: AgAnnotationHandleStyles;
    /** Configuration for the statistics display. */
    statistics?: AgMeasurerAnnotationStatistics;
    /** Configuration for the line text. */
    text?: AgLineAnnotationTextStyles;
}

export interface AgQuickMeasurerAnnotationStyles extends Visible, AgAnnotationAxes {
    /** Configuration for the annotation when measuring up the y-axis. */
    up?: AgQuickMeasurerAnnotationDirectionStyles;
    /** Configuration for the annotation when measuring down the y-axis. */
    down?: AgQuickMeasurerAnnotationDirectionStyles;
}

export interface AgQuickMeasurerAnnotationDirectionStyles extends FillOptions, StrokeOptions, LineOptions {
    /** Configuration for the drag handles. */
    handle?: AgAnnotationHandleStyles;
    /** Configuration for the statistics display. */
    statistics?: AgMeasurerAnnotationStatistics;
}

// ***********
// * Options *
// ***********

/**
 * How close the pointer must be to a value of a datum for annotation points to snap to it.
 * - A number in pixels, from a value of a datum at its position, within which points snap to it.
 * - `'nearest'` always snaps to the nearest value, from any distance.
 */
export type AgAnnotationMagnetRange = 'nearest' | PixelSize;

export interface AgAnnotationMagnet extends Toggleable {
    /**
     * The range at which annotation points snap to the nearest datum value. Holding Ctrl or Cmd inverts whether the magnet is enabled.
     *
     * Default: `20`
     */
    range?: AgAnnotationMagnetRange;
}

export interface AgAnnotationsOptions<TContext = ContextDefault> extends Toggleable {
    /** The options for the axes buttons */
    axesButtons?: AgAnnotationAxesButtons;
    /** When annotations drawn or restored from now on show their axis labels and shading, for each type that sets no `axisLabel.visible` of its own. */
    axisLabel?: AgAnnotationAxisLabelVisibility;
    /** Configuration for snapping annotation points to the values of the nearest datum. */
    magnet?: AgAnnotationMagnet;
    /** Configuration for the toolbar for creating annotations. */
    toolbar?: AgAnnotationsToolbar<TContext>;
    /** Configuration for the options toolbar for editing an annotation. */
    optionsToolbar?: AgAnnotationOptionsToolbar;
}

export type AgAnnotation =
    // Lines
    | AgLineAnnotation
    | AgHorizontalLineAnnotation
    | AgVerticalLineAnnotation
    // Channels
    | AgDisjointChannelAnnotation
    | AgParallelChannelAnnotation
    // Fibonaccis
    | AgFibonacciRetracementAnnotation
    | AgFibonacciRetracementTrendBasedAnnotation
    // Texts
    | AgCalloutAnnotation
    | AgCommentAnnotation
    | AgNoteAnnotation
    | AgTextAnnotation
    | AgAnchoredTextAnnotation
    | AgAnchoredNoteAnnotation
    // Shapes
    | AgArrowAnnotation
    | AgArrowUpAnnotation
    | AgArrowDownAnnotation
    // Events
    | AgEventMarkerAnnotation
    // Measurers
    | AgDateRangeAnnotation
    | AgPriceRangeAnnotation
    | AgDatePriceRangeAnnotation
    | AgQuickDatePriceRangeAnnotation;

// ********************
// * Line Annotations *
// ********************/

export interface AgLineAnnotation
    extends AnnotationLinePoints, Extendable, Writeable, Visible, StrokeOptions, LineOptions, AgAnnotationAxes {
    /** Configuration for the trend line annotation.*/
    type: 'line';
    /** Configuration for the drag handles. */
    handle?: AgAnnotationHandle;
    /** Configuration for the line text. */
    text?: AgLineAnnotationText;
}

export interface AgHorizontalLineAnnotation extends AgCrossLineAnnotation {
    /** Configuration for the horizontal-line annotation.*/
    type: 'horizontal-line';
    /** Configuration for the line text. */
    text?: AgLineAnnotationText;
}

export interface AgVerticalLineAnnotation extends AgCrossLineAnnotation {
    /** Configuration for the vertical-line annotation.*/
    type: 'vertical-line';
    /** Configuration for the line text. */
    text?: AgLineAnnotationText;
}

export interface AgCrossLineAnnotation extends Writeable, Visible, StrokeOptions, LineOptions {
    /** Position of the annotation specified in terms of the axis values. */
    value: AgAnnotationCoordinate;
    /** Configuration for the annotation axis label. */
    axisLabel?: AgCrossLineAxisLabel;
    /** Configuration for the drag handle. */
    handle?: AgAnnotationHandle;
}

// ***********************
// * Fibonacci Annotations *
// ***********************/

export interface AgFibonacciAnnotation
    extends
        AnnotationValueLinePoints,
        Extendable,
        Writeable,
        Visible,
        StrokeOptions,
        LineOptions,
        AgFibonacciAnnotationStyles {
    /** Configuration for the drag handles. */
    handle?: AgAnnotationHandle;
    /** Configuration for the one line text. */
    text?: AgLineAnnotationText;
    /** Reverse the lines if `true`. */
    reverse?: boolean;
}

export interface AgFibonacciRetracementAnnotation extends AgFibonacciAnnotation {
    type: 'fibonacci-retracement';
}

export interface AgFibonacciRetracementTrendBasedAnnotation extends AgFibonacciAnnotation {
    type: 'fibonacci-retracement-trend-based';
    /** The retracement end point of the fibonacci annotation. */
    endRetracement: AgAnnotationValuePoint;
}

// ***********************
// * Channel Annotations *
// ***********************/
/** Configuration for channel annotation styling. */
export interface AgChannelAnnotationStyles
    extends Extendable, Writeable, Visible, StrokeOptions, LineOptions, AgAnnotationAxes {
    /** Configuration for the drag handles. */
    handle?: AgAnnotationHandle;
    /** Configuration for the channel text. */
    text?: AgChannelAnnotationTextStyles;
    /** The fill colour for the middle of the channel. */
    background?: AgChannelAnnotationBackground;
}

export interface AgParallelChannelAnnotation extends AgChannelAnnotationStyles, AnnotationValueLinePoints {
    /** Configuration for the parallel-channel annotation.*/
    type: 'parallel-channel';
    /** The height of the annotation along the y-axis. */
    height: AgNumericValue;
    /** Configuration for the channel text. */
    text?: AgChannelAnnotationText;
    /** Configuration for the line in the middle of the channel. */
    middle?: AgChannelAnnotationMiddle;
}

export interface AgDisjointChannelAnnotation extends AgChannelAnnotationStyles, AnnotationValueLinePoints {
    /** Configuration for the disjoint-channel annotation.*/
    type: 'disjoint-channel';
    /** The height of the annotation along the y-axis at the start. */
    startHeight: AgNumericValue;
    /** The height of the annotation along the y-axis at the end. */
    endHeight: AgNumericValue;
    /** Configuration for the channel text. */
    text?: AgChannelAnnotationText;
}

// ********************
// * Text Annotations *
// ********************/

export interface AgCalloutAnnotation extends AgCalloutAnnotationStyles {
    /** Configuration for the callout annotation. */
    type: 'callout';
    /** The starting point of the annotation. */
    start: AgAnnotationPoint;
    /** The end point of the annotation. */
    end: AgAnnotationPoint;
    /** The text content. */
    text: string;
}

export interface AgCommentAnnotation extends AgCommentAnnotationStyles, AgAnnotationPoint {
    /** Configuration for the comment annotation. */
    type: 'comment';
    /** The text content. */
    text: string;
}

export interface AgNoteAnnotation extends AgNoteAnnotationStyles, AgAnnotationPoint {
    /** Configuration for the note annotation. */
    type: 'note';
    /** The text content. */
    text: string;
}

export interface AgTextAnnotation extends AgTextAnnotationStyles, AgAnnotationPoint {
    /** Configuration for the text annotation. */
    type: 'text';
    /** The text content. */
    text: string;
}

export interface AgAnchoredTextAnnotation extends AgTextAnnotationStyles, AgAnnotationSeriesAreaPoint {
    /** Configuration for the anchored text annotation. */
    type: 'anchored-text';
    /** The text content. */
    text: string;
}

export interface AgAnchoredNoteAnnotation extends AgNoteAnnotationStyles, AgAnnotationSeriesAreaPoint {
    /** Configuration for the anchored note annotation. */
    type: 'anchored-note';
    /** The text content. */
    text: string;
}

// ********************
// * Shape Annotations *
// ********************/

export interface AgArrowAnnotation
    extends AnnotationLinePoints, Extendable, Writeable, Visible, StrokeOptions, LineOptions, AgAnnotationAxes {
    /** Configuration for the arrow annotation.*/
    type: 'arrow';
    handle?: AgAnnotationHandle;
    /** Configuration for the line text. */
    text?: AgLineAnnotationText;
}

export interface AgArrowMarkAnnotation extends AgAnnotationPoint, Writeable, Visible, FillOptions, AgAnnotationAxes {
    /** Configuration for the arrow mark annotation.*/
    handle?: AgAnnotationHandle;
}

export interface AgArrowUpAnnotation extends AgArrowMarkAnnotation {
    /** Configuration for the arrow up annotation.*/
    type: 'arrow-up';
}
export interface AgArrowDownAnnotation extends AgArrowMarkAnnotation {
    /** Configuration for the arrow down annotation.*/
    type: 'arrow-down';
}

// *********************
// * Event Annotations *
// *********************/

export interface AgEventMarkerAnnotationStyles extends Visible {
    /** The marker drawn at the event. */
    marker?: AgAnnotationMarker;
}

export interface AgEventMarkerAnnotation extends AgEventMarkerAnnotationStyles {
    /** Configuration for the event marker annotation. */
    type: 'event-marker';
    /** The x-value of the event. */
    x: AgAnnotationValue;
    /** The position of the marker's bottom edge, from the bottom of the series area. */
    y?: AgAnnotationSeriesAreaPosition;
    /** The content of the tooltip shown when the marker is hovered or focused. */
    tooltip?: string | AgTooltipRendererResult;
}

// ************************
// * Measurer Annotations *
// ************************/

export interface AgDateRangeAnnotation extends AgMeasurerAnnotation {
    /** Configuration for the date range annotation.*/
    type: 'date-range';
    /**
     * Whether the annotation should be extended up above.
     *
     * Default: `false`
     */
    extendAbove?: boolean;
    /**
     * Whether the annotation should be extended down below.
     *
     * Default: `false`
     */
    extendBelow?: boolean;
}

export interface AgPriceRangeAnnotation extends AgMeasurerAnnotation {
    /** Configuration for the price range annotation.*/
    type: 'price-range';
    /**
     * Whether the annotation should be extended to the left.
     *
     * Default: `false`
     */
    extendLeft?: boolean;
    /**
     * Whether the annotation should be extended to the right.
     *
     * Default: `false`
     */
    extendRight?: boolean;
}

export interface AgDatePriceRangeAnnotation extends AgMeasurerAnnotation {
    /** Configuration for the date/price range annotation.*/
    type: 'date-price-range';
}

export interface AgQuickDatePriceRangeAnnotation extends AgMeasurerAnnotation {
    /** Configuration for the quick date/range annotation.*/
    type: 'quick-date-price-range';
    /** Configuration for the annotation when measuring up the y-axis.  */
    up?: AgMeasurerAnnotationDirection;
    /** Configuration for the annotation when measuring down the y-axis.  */
    down?: AgMeasurerAnnotationDirection;
}

export interface AgMeasurerAnnotation
    extends AnnotationValueLinePoints, Writeable, Visible, StrokeOptions, LineOptions, AgAnnotationAxes {
    /** Configuration for the drag handles. */
    handle?: AgAnnotationHandle;
    /** Configuration for the line text. */
    text?: AgLineAnnotationText;
    /** Configuration for the statistics. */
    statistics?: AgMeasurerAnnotationStatistics;
}

export interface AgMeasurerAnnotationDirection extends FillOptions, StrokeOptions {
    /** Configuration for the statistics display. */
    statistics?: AgMeasurerAnnotationStatistics;
}

export interface AgMeasurerAnnotationStatistics extends TextOptions, FillOptions, StrokeOptions {
    /** Apply rounded corners to the statistics background. Default: `borderRadius` */
    cornerRadius?: PixelSize;
    /** Configuration for the divider line between statistics. */
    divider?: StrokeOptions;
}

// **************
// * Components *
// **************/

export interface LineOptions extends LineDashOptions {}

/** Configuration for annotation drag handles. */
export interface AgAnnotationHandle extends AgAnnotationHandleStyles {}

/** Configuration for the middle line in a parallel channel annotation. */
export interface AgChannelAnnotationMiddle extends Visible, StrokeOptions, LineOptions {}

/** Configuration for channel annotation background fill. */
export interface AgChannelAnnotationBackground extends FillOptions {}

/** Configuration for note annotation background. */
export interface AgNoteAnnotationBackground extends StrokeOptions, FillOptions {}

/** The shape of an annotation marker: `'note'` for the note symbol, or a named marker shape. */
export type AgAnnotationMarkerShape = 'note' | Exclude<AgMarkerShape, AgMarkerShapeFn>;

/** Configuration for an annotation marker. */
export interface AgAnnotationMarker extends FillOptions, StrokeOptions, LineDashOptions {
    /** The shape of the marker. */
    shape?: AgAnnotationMarkerShape;
    /** The size of the marker in pixels. */
    size?: PixelSize;
    /** A short text drawn in the middle of the marker, such as a single letter. */
    label?: AgAnnotationMarkerLabel;
}

/** Configuration for the text drawn in an annotation marker. */
export interface AgAnnotationMarkerLabel extends TextOptions {
    /** The text content. */
    text?: string;
}

/** The styles of an axis label, which the axis labels of lines and of selected annotations share. */
export interface AgAnnotationAxisLabelStyles extends FillOptions, StrokeOptions, LineDashOptions, TextOptions {
    /** Apply rounded corners to the axis label container. */
    cornerRadius?: PixelSize;
    /**
     * Padding between the axis label text and the edge of its container. A number applies uniform padding; an object sets each side.
     *
     * Default: `{ top: 4, right: 8, bottom: 4, left: 8 }`
     */
    padding?: Padding;
}

export interface AgAnnotationAxisLabel extends Toggleable, AgAnnotationAxisLabelStyles {}

/**
 * When the axis labels and shading of an annotation are shown: `'selected'` while it is selected or being drawn,
 * `'always'` whether or not it is selected, or `'never'`.
 */
export type AgAnnotationAxisVisibility = 'always' | 'never' | 'selected';

/** Whether annotations show their axis labels and shading. */
export interface AgAnnotationAxisLabelVisibility {
    /**
     * When the axis labels and shading are shown.
     *
     * Default: `'always'` for horizontal and vertical lines, `'selected'` for other annotations
     */
    visible?: AgAnnotationAxisVisibility;
}

/** Configuration for the axis label of a horizontal or vertical line. */
export interface AgCrossLineAxisLabel extends AgAnnotationAxisLabel, AgAnnotationAxisLabelVisibility {}

/** Configuration for the axis labels shown at the points of an annotation. */
export interface AgAnnotationSelectionAxisLabel extends AgAnnotationAxisLabelStyles, AgAnnotationAxisLabelVisibility {}

/** Configuration for the shading drawn over an axis between the points of an annotation. */
export interface AgAnnotationAxisShading extends FillOptions {}

/** The axis labels and shading of an annotation's points. */
export interface AgAnnotationAxes {
    /** Configuration for the axis label of each point, on both axes. */
    axisLabel?: AgAnnotationSelectionAxisLabel;
    /** Configuration for the shading between the points, on both axes. Annotations of a single point have none. */
    axisShading?: AgAnnotationAxisShading;
}

export interface AgLineAnnotationText extends AgLineAnnotationTextStyles {
    /** The text to display on the annotation. */
    label?: string;
}

export interface AgChannelAnnotationText extends AgChannelAnnotationTextStyles {
    /** The text to display on the annotation. */
    label?: string;
}

export interface AgLineAnnotationTextStyles extends TextOptions {
    /** The vertical position of the text relative to the line. */
    position?: 'top' | 'center' | 'bottom';
    /** The horizontal alignment of the text. */
    alignment?: 'left' | 'center' | 'right';
}

export interface AgChannelAnnotationTextStyles extends TextOptions {
    /** The vertical position of the text relative to the channel. */
    position?: 'top' | 'inside' | 'bottom';
    /** The horizontal alignment of the text. */
    alignment?: 'left' | 'center' | 'right';
}

interface AnnotationLinePoints {
    /** The starting point of a linear annotation. */
    start: AgAnnotationPoint;
    /** The end point of a linear annotation. */
    end: AgAnnotationPoint;
}

interface AnnotationValueLinePoints {
    /** The starting point of a linear annotation. */
    start: AgAnnotationValuePoint;
    /** The end point of a linear annotation. */
    end: AgAnnotationValuePoint;
}

export interface AgAnnotationPoint {
    /** The x-value of the point. */
    x: AgAnnotationCoordinate;
    /** The y-value of the point. */
    y: AgAnnotationCoordinate;
}

export interface AgAnnotationValuePoint {
    /** The x-value of the point. */
    x: AgAnnotationValue;
    /** The y-value of the point. */
    y: AgAnnotationValue;
}

interface Writeable {
    /**
     * Whether the annotation should be locked to prevent editing.
     *
     * Default: `false`
     */
    locked?: boolean;
    /**
     * Whether the annotation should be read-only to prevent selection, editing and deletion.
     *
     * Default: `false`
     */
    readOnly?: boolean;
}

interface Extendable {
    /**
     * Whether the annotation should be extended away from the start.
     *
     * Default: `false`
     */
    extendStart?: boolean;
    /**
     * Whether the annotation should be extended away from the end.
     *
     * Default: `false`
     */
    extendEnd?: boolean;
}

export type AgAnnotationValue = AgStateSerializableValueType | AgStateSerializableGroupingValueType;

/** A position in the series area, from the left edge for x and the bottom edge for y. */
export interface AgAnnotationSeriesAreaPosition {
    /** The distance as a ratio of the series area's width or height. */
    ratio?: Ratio;
    /** The distance in pixels, on top of the `ratio` distance. */
    offset?: PixelSize;
}

export type AgAnnotationCoordinate = AgAnnotationValue | AgAnnotationSeriesAreaPosition;

export interface AgAnnotationSeriesAreaPoint {
    /** The x-position of the point. */
    x: AgAnnotationSeriesAreaPosition;
    /** The y-position of the point. */
    y: AgAnnotationSeriesAreaPosition;
}

// ***********
// * Toolbar *
// ***********/

export interface AgAnnotationsToolbar<TContext = ContextDefault> extends Toggleable {
    /** The buttons to show in the toolbar. */
    buttons?: AgAnnotationsToolbarItem<TContext>[];
    /** Padding in pixels around the toolbar. */
    padding?: number;
    /** The width and height in pixels of each button in this toolbar. Icon buttons are square; text buttons use this height and are at least this wide. If not set, buttons keep their default size. */
    buttonSize?: PixelSize;
}

export type AgAnnotationsToolbarItem<TContext = ContextDefault> =
    | AgAnnotationsToolbarButton
    | AgAnnotationsToolbarSwitch
    | AgAnnotationsToolbarCustomButton<TContext>
    | AgAnnotationsToolbarCustomSwitch<TContext>;

export interface AgAnnotationsToolbarButton extends ToolbarButton {
    /**
     * The type of toolbar item.
     *
     * Default: `'button'`
     */
    type?: 'button';
    /** The action to perform when the button is clicked. */
    value: AgAnnotationsToolbarButtonValue;
}

export interface AgAnnotationsToolbarSwitch extends ToolbarSwitch {
    /** The type of toolbar item. */
    type: 'switch';
    /** The action to perform when the switch is toggled. */
    value: AgAnnotationsToolbarSwitchValue;
}

export interface AgAnnotationsToolbarCustomButton<TContext = ContextDefault> extends ToolbarButton {
    /**
     * The type of toolbar item.
     *
     * Default: `'button'`
     */
    type?: 'button';
    /** Function called when the button is clicked. */
    action: (event: AgToolbarButtonActionEvent<TContext>) => void;
}

export interface AgAnnotationsToolbarCustomSwitch<TContext = ContextDefault> extends ToolbarSwitch {
    /** The type of toolbar item. */
    type: 'switch';
    /** Whether the switch is on. Set it to keep the switch in step with your app; otherwise the switch keeps its own state. */
    checked?: boolean;
    /** Function called when the switch is toggled. */
    action: (event: AgToolbarButtonActionEvent<TContext>) => void;
}

export type AgAnnotationsToolbarButtonValue =
    | 'line-menu'
    | 'fibonacci-menu'
    | 'text-menu'
    | 'shape-menu'
    | 'measurer-menu'
    | 'line'
    | 'horizontal-line'
    | 'vertical-line'
    | 'parallel-channel'
    | 'disjoint-channel'
    | 'fibonacci-retracement'
    | 'fibonacci-retracement-trend-based'
    | 'text'
    | 'comment'
    | 'callout'
    | 'note'
    | 'anchored-text'
    | 'anchored-note'
    | 'clear';

export type AgAnnotationsToolbarSwitchValue = 'magnet';

// *******************
// * Options Toolbar *
// *******************/

export type AgAnnotationOptionsToolbarItem = AgAnnotationOptionsToolbarButton | AgAnnotationOptionsToolbarSwitch;

export interface AgAnnotationOptionsToolbar extends Toggleable {
    /** The buttons to show in the options toolbar. */
    buttons?: AgAnnotationOptionsToolbarItem[];
    /** The width and height in pixels of each button in this toolbar. Icon buttons are square; text buttons use this height and are at least this wide. If not set, buttons keep their default size. */
    buttonSize?: PixelSize;
    /**
     * Whether to show Apply and Cancel buttons on the colour picker and settings dialog opened from this toolbar.
     * Enter always applies and Escape always cancels, in both the colour picker and the dialog.
     *
     * Default: `false`
     */
    showActionButtons?: boolean;
}

export interface AgAnnotationOptionsToolbarButton extends ToolbarButton {
    /**
     * The type of toolbar item.
     *
     * Default: `'button'`
     */
    type?: 'button';
    /** The action to perform when the button is clicked. */
    value: AgAnnotationOptionsToolbarButtonValue;
    /**
     * Whether to show this item only when the Annotation Options Toolbar is opened with the keyboard.
     *
     * Default: `false`
     */
    keyboardOnly?: boolean;
}

export interface AgAnnotationOptionsToolbarSwitch extends ToolbarSwitch {
    /** The type of toolbar item. */
    type: 'switch';
    /** The action to perform when the switch is toggled. */
    value: AgAnnotationOptionsToolbarSwitchValue;
    /**
     * Whether to show this item only when the Annotation Options Toolbar is opened with the keyboard.
     *
     * Default: `false`
     */
    keyboardOnly?: boolean;
}

export type AgAnnotationOptionsToolbarButtonValue =
    | 'line-stroke-width'
    | 'line-style-type'
    | 'line-color'
    | 'fill-color'
    | 'text-color'
    | 'text-size'
    | 'delete'
    | 'settings';

export type AgAnnotationOptionsToolbarSwitchValue = 'lock';
