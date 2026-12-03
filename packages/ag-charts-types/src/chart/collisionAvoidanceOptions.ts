import type { PixelSize } from './types';

/**
 * Placement of a label relative to its anchor. The directional values (including the diagonal corners)
 * position the label outside the marker, offset in that direction; `inside` centres the label within
 * the marker, hiding or truncating it if it does not fit.
 */
export type AgChartLabelCollisionPlacement =
    'inside' | 'top' | 'bottom' | 'left' | 'right' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

/** Placement of a label relative to a bounded region (a range-area band, a range-bar rect). */
export type AgChartLabelRegionPlacement = 'inside' | 'outside';

/**
 * Rotation of a label rendered inside a bounded region (bar, waterfall, range-bar, range-area).
 * `horizontal` renders the label upright in the normal reading direction; the two `vertical`
 * variants rotate it a quarter-turn in opposite directions.
 */
export type AgChartLabelOrientation = 'horizontal' | 'vertical' | 'vertical-reversed';

/**
 * Where a bar-family label is placed relative to its bar segment.
 *
 * The `inside-*` and `outside-*` values offset the label along the value axis. The `beside-*` values
 * offset it perpendicular to the value axis, floating it to the side of the segment: `before`/`after`
 * choose the side (a column's left/right, a horizontal bar's above/below) and `start`/`center`/`end`
 * position it along the segment's length. `beside-*` is useful for tiny stacked segments with no room
 * to place a label along the value axis.
 */
export type AgBarSeriesLabelPlacement =
    | 'inside-center'
    | 'inside-start'
    | 'inside-end'
    | 'outside-start'
    | 'outside-end'
    | 'beside-before-start'
    | 'beside-before-center'
    | 'beside-before-end'
    | 'beside-after-start'
    | 'beside-after-center'
    | 'beside-after-end';

/**
 * Where a funnel or pyramid value label is placed relative to its bar or stage.
 *
 * `inside-*` places the label within the shape, `outside-*` clear of it.
 *
 * `start`/`end` run along the stage axis: on a vertical funnel they are above and below the bar, on a
 * horizontal one to its left and right. A reversed stage axis swaps them, so the placement always
 * follows the axis rather than the screen. The same physical direction is spelt `beside-before-center` /
 * `beside-after-center` in {@link AgBarSeriesLabelPlacement}.
 *
 * `before`/`after` sit on the same sides as `stageLabel.placement`: on a vertical funnel they are left
 * and right of the bar, mirrored in a right-to-left chart; on a horizontal one they are above and below it.
 */
export type AgFunnelSeriesLabelPlacement =
    | 'inside-center'
    | 'inside-start'
    | 'inside-end'
    | 'inside-before'
    | 'inside-after'
    | 'outside-start'
    | 'outside-end'
    | 'outside-before'
    | 'outside-after';

/**
 * Where a cone funnel label is placed relative to its divider. Cone funnel labels are always drawn
 * clear of the divider itself, so placement combines two axes: `start`/`middle`/`end` choose the
 * side of the divider (`middle` sits on it), while `before`/`center`/`after` position the label along
 * its length.
 *
 * `before` and `after` follow text-alignment semantics and are direction-aware: where the divider spans
 * the horizontal axis, `before` is its left end in a left-to-right chart and its right end in a
 * right-to-left one. Where the divider spans the vertical axis, `before` is always its top end.
 *
 * `start` and `end` are direction-aware in the same way: where the divider spans the vertical axis,
 * `start` is its left side in a left-to-right chart and its right side in a right-to-left one.
 */
export type AgConeFunnelSeriesLabelPlacement =
    | 'start-before'
    | 'start-center'
    | 'start-after'
    | 'middle-before'
    | 'middle-center'
    | 'middle-after'
    | 'end-before'
    | 'end-center'
    | 'end-after';

/** Configuration controlling how a label behaves when it cannot be placed clear of every obstacle. */
export interface AgChartLabelCollisionOptions {
    /**
     * Collision threshold in pixels. A positive value triggers avoidance strategies when labels are further away, a negative value allows labels to overlap without triggering avoidance.
     */
    threshold?: PixelSize;
    /**
     * Whether to keep a colliding label visible when a collision remains after every avoidance strategy has been applied. When `true` the label stays at the best available position; when `false` it is hidden instead.
     */
    alwaysShow?: boolean;
}

/**
 * The kinds of chart element a series label may overlap. Setting a kind to `true` lets labels overlap it;
 * `false` makes labels avoid it.
 */
export interface AgSeriesLabelCollideWithOptions {
    /**
     * Whether labels may overlap series markers.
     *
     * Default: `false`
     */
    markers?: boolean;
    /**
     * Whether labels may overlap series shapes such as bars, funnel stages and Sankey nodes. Markers are controlled separately.
     *
     * Default: `false` on bar, histogram, range-bar, waterfall, funnel, pyramid and Sankey series; `true` otherwise.
     */
    shapes?: boolean;
    /**
     * Whether labels may overlap other series labels.
     *
     * Default: `false`
     */
    labels?: boolean;
    /**
     * Whether labels may extend outside the series area.
     *
     * Default: `false`
     */
    seriesArea?: boolean;
    /**
     * Whether labels may overlap axis labels.
     *
     * Default: `false`
     */
    axisLabels?: boolean;
    /**
     * Whether labels may overlap cross line labels.
     *
     * Default: `false`
     */
    crossLineLabels?: boolean;
    /**
     * Whether labels may overlap background region labels.
     *
     * Default: `false`
     */
    regionLabels?: boolean;
}

/** The kinds of chart element a label may overlap, on a series that supports error bars. */
export interface AgErrorBarSeriesLabelCollideWithOptions extends AgSeriesLabelCollideWithOptions {
    /**
     * Whether labels may overlap error bars, including their caps. Applies to the error bars of every series, including the label's own.
     *
     * Default: `false`
     */
    errorBars?: boolean;
}

/** Configuration controlling how a series label behaves when it collides with other chart elements. */
export interface AgSeriesLabelCollisionOptions extends AgChartLabelCollisionOptions {
    /** The kinds of chart element the label may overlap. */
    collideWith?: AgSeriesLabelCollideWithOptions;
}

/** Configuration controlling how a label behaves when it collides with other chart elements, on a series that supports error bars. */
export interface AgErrorBarSeriesLabelCollisionOptions extends AgChartLabelCollisionOptions {
    /** The kinds of chart element the label may overlap. */
    collideWith?: AgErrorBarSeriesLabelCollideWithOptions;
}

/** The kinds of chart element a Cross Line or Background Region label may overlap. */
export interface AgCrossLineLabelCollideWithOptions {
    /**
     * Whether the label may overlap series markers.
     *
     * Default: `false`
     */
    markers?: boolean;
    /**
     * Whether the label may overlap series shapes such as bars, funnel stages and Sankey nodes. Markers are controlled separately.
     *
     * Default: `true`
     */
    shapes?: boolean;
    /**
     * Whether the label may overlap series labels.
     *
     * Default: `false`
     */
    labels?: boolean;
    /**
     * Whether the label may extend outside the series area.
     *
     * Default: `true`
     */
    seriesArea?: boolean;
    /**
     * Whether the label may overlap axis labels.
     *
     * Default: `false`
     */
    axisLabels?: boolean;
    /**
     * Whether the label may overlap other Cross Line labels.
     *
     * Default: `false`
     */
    crossLineLabels?: boolean;
    /**
     * Whether the label may overlap Background Region labels.
     *
     * Default: `false`
     */
    regionLabels?: boolean;
    /**
     * Whether the label may overlap error bars, including their caps.
     *
     * Default: `false`
     */
    errorBars?: boolean;
}

/** Configuration controlling how a Cross Line or Background Region label behaves when it collides with other chart elements. */
export interface AgCrossLineLabelCollisionOptions extends AgChartLabelCollisionOptions {
    /** The kinds of chart element the label may overlap. */
    collideWith?: AgCrossLineLabelCollideWithOptions;
}
