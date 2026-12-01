import { type AgSankeySeriesOptions, StandaloneChartModule, VERSION } from 'ag-charts-community';
import {
    COMMON_SERIES_THEME_DEFAULTS,
    FILL_GRADIENT_LINEAR_DEFAULTS,
    FILL_IMAGE_DEFAULTS,
    FILL_PATTERN_DEFAULTS,
    GLOW_THEME_DEFAULTS,
    ITEM_GLOW_BUCKETS,
    LABEL_BOXING_DEFAULTS,
    SAFE_FILL_OPERATION,
    SERIES_TOOLTIP_THEME,
    SHADOW_THEME_DEFAULTS,
    STROKE_STYLE_THEME_DEFAULTS,
    type SeriesModuleDefinition,
    seriesSelectionTheme,
    themeLineHeight,
    undocumentedThemeOptions,
    withGlowThemeDefaults,
} from 'ag-charts-core';

import { SankeySeries } from './sankeySeries';
import { sankeySeriesOptionsDef, sankeySeriesThemeableOptionsDef } from './sankeySeriesOptionsDef';

export const SankeySeriesModule: SeriesModuleDefinition<AgSankeySeriesOptions> = {
    type: 'series',
    name: 'sankey',
    chartType: 'standalone',
    enterprise: true,
    solo: true,
    version: VERSION,
    dependencies: [StandaloneChartModule],

    options: sankeySeriesOptionsDef,

    themeOptions: sankeySeriesThemeableOptionsDef,
    themeTemplate: {
        seriesArea: {
            padding: {
                top: 10,
                bottom: 10,
            },
        },
        series: {
            ...COMMON_SERIES_THEME_DEFAULTS,
            fills: { $palette: 'fills' },
            strokes: { $palette: 'strokes' },
            highlight: {
                enabled: { $path: ['/highlight/enabled', true] },
                ...withGlowThemeDefaults(
                    {
                        unhighlightedItem: { opacity: 0.3 },
                    },
                    ITEM_GLOW_BUCKETS,
                    { glow: ['/series/$index/node/glow', '/series/$index/link/glow'], glowOnHover: false }
                ),
            },
            tooltip: SERIES_TOOLTIP_THEME,
            label: {
                ...LABEL_BOXING_DEFAULTS,
                wrapping: 'on-space',
                truncate: true,
                enabled: true,
                fontFamily: { $ref: 'seriesLabelFontFamily' },
                fontSize: { $ref: 'seriesLabelFontSize' },
                lineHeight: themeLineHeight('seriesLabelLineHeight'),
                fontWeight: { $ref: 'seriesLabelFontWeight' },
                color: { $ref: 'textColor' },
                spacing: 10,
                collision: { threshold: 4, alwaysShow: false, collideWith: { shapes: false } },
            },
            node: {
                spacing: { $if: [{ $greaterThan: [{ $path: './minSpacing' }, 20] }, { $path: './minSpacing' }, 20] },
                minSpacing: 0,
                width: 10,
                cornerRadius: 0,
                alignment: 'justify',
                verticalAlignment: 'center',
                sort: 'auto',
                fillOpacity: 1,
                strokeWidth: { $isUserOption: ['./stroke', 2, 0] },
                ...STROKE_STYLE_THEME_DEFAULTS,
                shadow: SHADOW_THEME_DEFAULTS,
                glow: GLOW_THEME_DEFAULTS,
            },
            link: {
                fillOpacity: 0.5,
                strokeWidth: { $isUserOption: ['./stroke', 2, 0] },
                ...STROKE_STYLE_THEME_DEFAULTS,
                shadow: SHADOW_THEME_DEFAULTS,
                glow: GLOW_THEME_DEFAULTS,
            },
            ...undocumentedThemeOptions({
                selection: seriesSelectionTheme(0.6, 0.2),
                fillGradientDefaults: FILL_GRADIENT_LINEAR_DEFAULTS,
                fillPatternDefaults: FILL_PATTERN_DEFAULTS,
                fillImageDefaults: FILL_IMAGE_DEFAULTS,
                defaultColorRange: { $palette: 'gradients' },
                // Per fill, as a palette can mix colours with patterns; the option accepts only solid colours.
                defaultPatternFills: { $map: [SAFE_FILL_OPERATION, { $palette: 'fills' }] },
            }),
        },
        legend: {
            enabled: false,
            toggleSeries: false,
        },
    },

    create: (ctx) => new SankeySeries(ctx),
};
