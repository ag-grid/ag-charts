import { type AgSunburstSeriesOptions, StandaloneChartModule, VERSION } from 'ag-charts-community';
import {
    BASE_FONT_SIZE,
    BRANCH_GLOW_BUCKETS,
    FILL_GRADIENT_RADIAL_REVERSED_SERIES_DEFAULTS,
    FONT_SIZE_RATIO,
    ITEM_PADDING_DEFAULT,
    LABEL_BOXING_DEFAULTS,
    NEUTRAL_GLOW_THEME_DEFAULTS,
    SERIES_INTERACTION_THEME_DEFAULTS,
    SERIES_LABEL_FIT_DEFAULTS,
    SERIES_SELECTION_THEME,
    SERIES_TOOLTIP_THEME,
    SHADOW_THEME_DEFAULTS,
    type SeriesModuleDefinition,
    cycledFillThemeTemplate,
    themeLineHeight,
    undocumentedThemeOptions,
    withFollowedGlowThemeDefaults,
} from 'ag-charts-core';
import type { ExtensibleSeriesTheme } from 'ag-charts-types';

import { SunburstSeries } from './sunburstSeries';
import { sunburstSeriesOptionsDef, sunburstSeriesThemeableOptionsDef } from './sunburstSeriesOptionsDef';

const themeTemplate: ExtensibleSeriesTheme<'sunburst'> = {
    series: {
        ...SERIES_INTERACTION_THEME_DEFAULTS,
        fills: {
            $applyCycle: [
                { $palette: 'fills' },
                cycledFillThemeTemplate(FILL_GRADIENT_RADIAL_REVERSED_SERIES_DEFAULTS),
            ],
        },
        strokes: {
            $applyCycle: [{ $palette: 'strokes' }],
        },
        colorScale: {
            fills: { $map: [{ color: { $value: '$1' } }, { $palette: 'colorScaleFills' }] },
            mode: 'continuous',
        },
        tooltip: SERIES_TOOLTIP_THEME,
        fillOpacity: 1,
        strokeWidth: { $isUserOption: ['./strokes/0', 2, 0] },
        strokeOpacity: 1,
        cornerRadius: 0,
        shadow: SHADOW_THEME_DEFAULTS,
        label: {
            ...LABEL_BOXING_DEFAULTS,
            enabled: true,
            fontFamily: { $ref: 'seriesLabelFontFamily' },
            fontSize: { $rem: [FONT_SIZE_RATIO.LARGE, 'seriesLabelFontSize'] },
            lineHeight: themeLineHeight('seriesLabelLineHeight'),
            minimumFontSize: { $rem: [9 / BASE_FONT_SIZE, 'seriesLabelFontSize'] },
            fontWeight: { $ref: 'seriesLabelFontWeight' },
            color: { $ref: 'chartBackgroundColor' },
            truncate: true,
            wrapping: 'on-space',
            spacing: 2,
        },
        secondaryLabel: {
            ...LABEL_BOXING_DEFAULTS,
            enabled: true,
            fontFamily: { $ref: 'seriesLabelFontFamily' },
            fontSize: { $rem: [FONT_SIZE_RATIO.SMALLER, 'seriesLabelFontSize'] },
            lineHeight: themeLineHeight('seriesLabelLineHeight'),
            minimumFontSize: { $rem: [9 / BASE_FONT_SIZE, 'seriesLabelFontSize'] },
            fontWeight: { $ref: 'seriesLabelFontWeight' },
            color: { $ref: 'chartBackgroundColor' },
            ...SERIES_LABEL_FIT_DEFAULTS,
        },
        innerLabels: {
            $apply: {
                ...LABEL_BOXING_DEFAULTS,
                fontSize: { $ref: 'seriesLabelFontSize' },
                lineHeight: themeLineHeight('seriesLabelLineHeight'),
                fontFamily: { $ref: 'seriesLabelFontFamily' },
                fontWeight: { $ref: 'seriesLabelFontWeight' },
                color: { $ref: 'textColor' },
                spacing: 2,
            },
        },
        gap: 2,
        itemPadding: ITEM_PADDING_DEFAULT,
        glow: NEUTRAL_GLOW_THEME_DEFAULTS,
        highlight: withFollowedGlowThemeDefaults(
            {
                enabled: { $circular: { $path: '/highlight/enabled' } },
                unhighlightedBranch: { opacity: 0.5 },
            },
            BRANCH_GLOW_BUCKETS,
            '/series/$index/glow'
        ),
        selection: SERIES_SELECTION_THEME,
        ...undocumentedThemeOptions({ childrenKey: 'children' }),
    },
    legend: {
        enabled: {
            $and: [{ $path: '../series/0/colorKey' }, { $eq: [{ $path: '../series/0/colorScale/mode' }, 'discrete'] }],
        },
    },
    gradientLegend: {
        enabled: {
            $and: [
                { $path: '../series/0/colorKey' },
                { $not: { $eq: [{ $path: '../series/0/colorScale/mode' }, 'discrete'] } },
            ],
        },
    },
};

export const SunburstSeriesModule: SeriesModuleDefinition<AgSunburstSeriesOptions> = {
    type: 'series',
    name: 'sunburst',
    chartType: 'standalone',
    enterprise: true,
    solo: true,
    version: VERSION,
    dependencies: [StandaloneChartModule],

    options: sunburstSeriesOptionsDef,

    themeOptions: sunburstSeriesThemeableOptionsDef,
    themeTemplate,

    create: (ctx) => new SunburstSeries(ctx),
};
