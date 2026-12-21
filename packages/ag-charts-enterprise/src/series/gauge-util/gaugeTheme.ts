import {
    FONT_THEME_DEFAULTS,
    ITEM_GLOW_BUCKETS,
    LABEL_BOXING_DEFAULTS,
    SAFE_RANGE2_OPERATION,
    SAFE_STROKE_FILL_OPERATION,
    SERIES_TOOLTIP_THEME,
    STROKE_STYLE_THEME_DEFAULTS,
    lineDashThemeDefault,
    seriesSelectionTheme,
    undocumentedThemeOptions,
    withLineDashThemeDefaults,
} from 'ag-charts-core';
import type {
    AgLinearGaugeScale,
    AgLinearGaugeSeriesStyle,
    AgLinearGaugeThemeableOptions,
    AgTickLabelCollisionOptions,
    FillsOptions,
    WithThemeParams,
} from 'ag-charts-types';

export const GAUGE_CHART_THEME_DEFAULTS = {
    minWidth: 200,
    minHeight: 200,
    tooltip: {
        enabled: false,
    },
};

const GAUGE_FILLS_THEME_DEFAULTS: WithThemeParams<FillsOptions & AgLinearGaugeSeriesStyle> = {
    fillMode: 'continuous',
    fillOpacity: 1,
    strokeWidth: { $isUserOption: ['./stroke', 2, 0] },
    ...STROKE_STYLE_THEME_DEFAULTS,
};

export const GAUGE_SCALE_THEME_DEFAULTS: WithThemeParams<AgLinearGaugeScale> = {
    min: 0,
    max: 1,
    ...GAUGE_FILLS_THEME_DEFAULTS,
    stroke: { $path: ['/2', SAFE_STROKE_FILL_OPERATION, { $palette: 'hierarchyColors' }] },
    ...undocumentedThemeOptions({
        defaultFill: { $path: ['/1', { $palette: 'fill' }, { $palette: 'hierarchyColors' }] },
    }),
};

export const GAUGE_SCALE_LABEL_COLLISION_THEME: WithThemeParams<AgTickLabelCollisionOptions> = {
    alwaysShow: { $not: { $path: ['../avoidCollisions', true] } },
    threshold: { $path: '../minSpacing' },
};

export const GAUGE_BAR_THEME_DEFAULTS = {
    enabled: true,
    ...GAUGE_FILLS_THEME_DEFAULTS,
    stroke: 'black',
} as const;

export const GAUGE_DEFAULT_TARGET_THEME = {
    fill: { $ref: 'foregroundColor' },
    fillOpacity: 1,
    stroke: { $ref: 'foregroundColor' },
    strokeWidth: 0,
    ...STROKE_STYLE_THEME_DEFAULTS,
    size: 10,
    shape: 'triangle',
    spacing: 5,
    rotation: 0,
    label: {
        ...LABEL_BOXING_DEFAULTS,
        enabled: true,
        fontStyle: 'normal',
        ...FONT_THEME_DEFAULTS,
        color: { $ref: 'textColor' },
        spacing: 5,
    },
};

export const GAUGE_SERIES_THEME_DEFAULTS = {
    tooltip: {
        ...SERIES_TOOLTIP_THEME,
        range: { $path: ['/tooltip/range', 10] },
    },
    highlight: withLineDashThemeDefaults({ enabled: true }, ITEM_GLOW_BUCKETS),
    selection: seriesSelectionTheme(0.6, 0.2, null),
    ...undocumentedThemeOptions({
        targets: {
            $apply: [
                {
                    lineDash: lineDashThemeDefault(undefined, {
                        $path: ['./strokeWidth', { $path: '/series/$index/defaultTarget/strokeWidth' }],
                    }),
                },
            ],
        },
        defaultColorRange: {
            $if: [
                { $eq: [{ $palette: 'type' }, 'inbuilt'] },
                { $interpolate: [{ $palette: 'secondDivergingColors' }, 5] },
                SAFE_RANGE2_OPERATION,
            ],
        },
    }),
} satisfies WithThemeParams<Pick<AgLinearGaugeThemeableOptions, 'tooltip' | 'highlight' | 'selection'>>;
