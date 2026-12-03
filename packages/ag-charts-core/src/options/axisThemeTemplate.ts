import type {
    AgBaseCrossLineOptions,
    AgCartesianCrossLineLabelOptions,
    AgCartesianRangeCrossLinePaddingOptions,
} from 'ag-charts-types';

import { FONT_THEME_DEFAULTS, lineDashThemeDefault, themeLineHeight, undocumentedThemeOptions } from './themeUtil';

/**
 * Title defaults for axes that render a title (cartesian + radius). Composed via
 * `mergeDefaults` into the relevant module `themeTemplate`s so the Normalised
 * `title` R-list keys are guaranteed populated post-theme-merge.
 */
export const titleAxisThemeTemplate = {
    title: {
        enabled: false,
        text: 'Axis Title',
        spacing: 25,
        fontWeight: { $ref: 'axisTitleFontWeight' },
        fontSize: { $ref: 'axisTitleFontSize' },
        lineHeight: themeLineHeight('axisTitleLineHeight'),
        fontFamily: { $ref: 'axisTitleFontFamily' },
        color: { $ref: 'axisTitleColor' },
        wrapping: 'always',
        truncate: true,
    },
};

/**
 * Parent-level defaults for time-style cartesian axes (`time`, `unit-time`,
 * `ordinal-time`). Composed via `mergeDefaults` into those modules'
 * `themeTemplate`s so the Normalised `parentLevel` R-list keys are guaranteed
 * populated post-theme-merge.
 */
export const parentLevelAxisThemeTemplate = {
    parentLevel: {
        enabled: false,
        label: {
            // TODO: { $merge: [{ $path: '../../label' }, { fontWeight: 'bold' }]}
            enabled: { $path: '../../label/enabled' },
            border: {
                enabled: {
                    $or: [{ $isUserOption: '../border' }, { $path: '../../../label/border/enabled' }],
                },
                strokeWidth: { $path: '../../../label/border/strokeWidth' },
                stroke: { $path: '../../../label/border/stroke' },
            },
            fill: { $path: '../../label/fill' },
            fontSize: { $path: '../../label/fontSize' },
            lineHeight: {
                $isUserOption: [
                    '../../label/lineHeight',
                    { $path: '../../label/lineHeight' },
                    themeLineHeight('axisLabelLineHeight'),
                ],
            },
            fontFamily: { $path: '../../label/fontFamily' },
            fontWeight: 'bold',
            spacing: { $path: '../../label/spacing' },
            color: { $path: '../../label/color' },
            cornerRadius: { $path: '../../label/cornerRadius' },
            padding: { $path: '../../label/padding' },
            collision: { $path: '../../label/collision' },
            rotation: 0,
            wrapping: 'never',
            truncate: false,
        },
        tick: {
            enabled: { $path: '../../tick/enabled' },
            width: { $path: '../../tick/width' },
            size: { $path: '../../tick/size' },
            stroke: { $path: '../../tick/stroke' },
        },
    },
};

/** Label fit defaults for cartesian axes other than `category`, `grouped-category` and the time axes. */
export const cartesianAxisLabelFitThemeTemplate = {
    label: { rotation: 0, wrapping: 'never', truncate: false },
};

/** Label fit defaults for `time`, `unit-time` and `ordinal-time` axes. */
export const timeAxisLabelFitThemeTemplate = {
    label: { rotation: 0, wrapping: 'never', truncate: true },
};

/** Labels stacked down a left or right category or time axis read as a list, so pack them edge to edge. */
export const verticalAxisLabelCollisionThemeTemplate = {
    label: {
        collision: {
            threshold: {
                $if: [
                    {
                        $or: [
                            { $eq: [{ $path: '../../position' }, 'left'] },
                            { $eq: [{ $path: '../../position' }, 'right'] },
                        ],
                    },
                    0,
                    undefined,
                ],
            },
        },
    },
};

/**
 * Shared axis theme defaults composed into every axis module's `themeTemplate`.
 *
 * Per `defaults.md`, module `themeTemplate`s are the canonical home for runtime
 * defaults. Each axis module merges this constant via `mergeDefaults` so the
 * Normalised label / line / tick / gridLine R-list keys are guaranteed
 * populated post-theme-merge.
 */
export const commonAxisThemeTemplate = {
    reverse: false,
    label: {
        enabled: true,
        fontSize: { $ref: 'axisLabelFontSize' },
        lineHeight: themeLineHeight('axisLabelLineHeight'),
        fontFamily: { $ref: 'axisLabelFontFamily' },
        fontWeight: { $ref: 'axisLabelFontWeight' },
        spacing: 11,
        color: { $ref: 'axisLabelColor' },
        collision: { alwaysShow: false },
        cornerRadius: 4,
        border: {
            enabled: false,
            strokeWidth: 1,
            stroke: { $foregroundOpacity: 0.08 },
        },
        padding: {
            $if: [{ $path: './border/enabled' }, { left: 12, right: 12, top: 8, bottom: 8 }, 5],
        },
    },
    line: {
        enabled: true,
        strokeWidth: { $ref: 'axisLineWidth' },
        strokeOpacity: 1,
        lineDash: lineDashThemeDefault([]),
        stroke: { $ref: 'axisLineColor' },
    },
    tick: {
        enabled: false,
        size: 6,
        width: 1,
        stroke: { $ref: 'axisLineColor' },
    },
    gridLine: {
        enabled: true,
        width: { $ref: 'gridLineWidth' },
        style: {
            $apply: [
                {
                    fillOpacity: 1,
                    stroke: { $ref: 'gridLineColor' },
                    strokeWidth: { $path: '../../width' },
                    lineDash: lineDashThemeDefault([]),
                },
                [
                    {
                        fillOpacity: 1,
                        stroke: { $ref: 'gridLineColor' },
                        strokeWidth: { $path: '../../width' },
                        lineDash: lineDashThemeDefault([]),
                    },
                ],
            ],
        },
    },
};

export const CROSS_LINE_TYPES = ['line', 'range'] as const satisfies ReadonlyArray<AgBaseCrossLineOptions['type']>;

export type CrossLineLabelDefaults = Pick<
    AgCartesianCrossLineLabelOptions,
    'wrapping' | 'truncate' | 'placement' | 'collision'
>;

/** Label fit and placement defaults for cartesian cross-lines; polar labels have no such options. */
export const CARTESIAN_CROSS_LINE_LABEL_DEFAULTS: CrossLineLabelDefaults = {
    wrapping: 'on-space',
    truncate: true,
    placement: ['top', 'bottom'],
    collision: undocumentedThemeOptions({ collideWith: { axisLabels: false } }),
};

export type RangeCrossLineDefaults = AgCartesianRangeCrossLinePaddingOptions;

/** Defaults for cartesian `range` cross-lines; polar ranges have no padding. */
export const CARTESIAN_RANGE_CROSS_LINE_DEFAULTS: RangeCrossLineDefaults = { padding: 2 };

/** Defaults for each cross-line, layered with the `common` and per-series axis theme overrides for its kind. */
export const crossLinesThemeTemplate = (
    labelDefaults: CrossLineLabelDefaults = {},
    rangeDefaults: RangeCrossLineDefaults = {}
) => ({
    $apply: [
        {
            enabled: true,
            // `fill`/`fillOpacity` style the `range` variant only; applying them to a `line`
            // cross-line would surface as an "unknown option" validation warning.
            fill: { $if: [{ $eq: [{ $path: './type' }, 'range'] }, { $ref: 'foregroundColor' }, undefined] },
            fillOpacity: { $if: [{ $eq: [{ $path: './type' }, 'range'] }, 0.08, undefined] },
            padding: { $if: [{ $eq: [{ $path: './type' }, 'range'] }, rangeDefaults.padding, undefined] },
            stroke: { $ref: 'foregroundColor' },
            strokeWidth: 1,
            lineDash: lineDashThemeDefault([]),
            label: {
                ...labelDefaults,
                ...undocumentedThemeOptions({ overflow: 'pad-chart' }),
                ...FONT_THEME_DEFAULTS,
                padding: {
                    $if: [{ $path: './border/enabled' }, { left: 12, right: 12, top: 8, bottom: 8 }, 5],
                },
                // Boxed labels sit flush against the line; unboxed text keeps a small gap.
                spacing: { $if: [{ $or: [{ $path: './fill' }, { $path: './border/enabled' }] }, 0, 5] },
                color: { $ref: 'textColor' },
                cornerRadius: 4,
                border: {
                    enabled: false,
                    stroke: { $foregroundOpacity: 0.08 },
                    strokeOpacity: 1,
                    strokeWidth: 1,
                },
            },
        },
        undefined,
        { $pathString: ['/common/axes/$axisType/crossLines', { axisType: { $path: ['../type'] } }] },
        {
            $pathString: [
                '/$seriesType/axes/$axisType/crossLines',
                {
                    seriesType: { $path: ['/series/0/type', 'line'] },
                    axisType: { $path: ['../type'] },
                },
            ],
        },
        CROSS_LINE_TYPES,
    ],
});
