import { type AgRadialGaugePreset, VERSION } from 'ag-charts-community';
import {
    FONT_SIZE_RATIO,
    FONT_THEME_DEFAULTS,
    LABEL_BOXING_DEFAULTS,
    SERIES_INTERACTION_THEME_DEFAULTS,
    SERIES_LABEL_FIT_DEFAULTS,
    STROKE_STYLE_THEME_DEFAULTS,
    type SeriesModuleDefinition,
    lineDashThemeDefault,
    themeLineHeight,
    undocumentedThemeOptions,
} from 'ag-charts-core';

import { GaugePresetModule } from '../../preset/gauge/gaugePresetModule';
import {
    GAUGE_BAR_THEME_DEFAULTS,
    GAUGE_CHART_THEME_DEFAULTS,
    GAUGE_DEFAULT_TARGET_THEME,
    GAUGE_SCALE_LABEL_COLLISION_THEME,
    GAUGE_SCALE_THEME_DEFAULTS,
    GAUGE_SERIES_THEME_DEFAULTS,
} from '../gauge-util/gaugeTheme';
import { RadialGaugeSeries } from './radialGaugeSeries';
import { radialGaugeSeriesOptionsDef, radialGaugeThemeOptionsDef } from './radialGaugeSeriesOptionsDef';

export const RadialGaugeModule: SeriesModuleDefinition<AgRadialGaugePreset> = {
    type: 'series',
    name: 'radial-gauge',
    chartType: 'standalone',
    enterprise: true,
    dependencies: [GaugePresetModule],
    version: VERSION,

    options: radialGaugeSeriesOptionsDef,
    themeOptions: radialGaugeThemeOptionsDef,
    themeTemplate: {
        ...GAUGE_CHART_THEME_DEFAULTS,
        series: {
            ...SERIES_INTERACTION_THEME_DEFAULTS,
            outerRadiusRatio: 1,
            innerRadiusRatio: 0.8,
            startAngle: 270,
            endAngle: 270 + 180,
            cornerRadius: 0,
            cornerMode: 'container',
            spacing: 0,
            scale: {
                ...GAUGE_SCALE_THEME_DEFAULTS,
                interval: {
                    ...undocumentedThemeOptions({
                        minSpacing: 0,
                        maxSpacing: 1000,
                    }),
                },
                label: {
                    enabled: true,
                    ...FONT_THEME_DEFAULTS,
                    color: { $ref: 'textColor' },
                    spacing: 12,
                    collision: GAUGE_SCALE_LABEL_COLLISION_THEME,
                },
            },
            bar: GAUGE_BAR_THEME_DEFAULTS,
            segmentation: {
                enabled: false,
                interval: {},
                spacing: 2,
            },
            needle: {
                enabled: false,
                fill: { $ref: 'foregroundColor' },
                fillOpacity: 1,
                stroke: 'black',
                strokeWidth: 0,
                ...STROKE_STYLE_THEME_DEFAULTS,
                spacing: 10,
            },
            label: {
                ...LABEL_BOXING_DEFAULTS,
                enabled: true,
                fontWeight: { $ref: 'fontWeight' },
                fontSize: 56,
                lineHeight: themeLineHeight('seriesLabelLineHeight'),
                // Clamped so a user fontSize below 18 does not fail minimumFontSize validation.
                minimumFontSize: { $if: [{ $lessThan: [{ $path: './fontSize' }, 18] }, { $path: './fontSize' }, 18] },
                fontFamily: { $ref: 'fontFamily' },
                color: { $ref: 'textColor' },
                ...SERIES_LABEL_FIT_DEFAULTS,
                spacing: 0,
            },
            secondaryLabel: {
                ...LABEL_BOXING_DEFAULTS,
                enabled: true,
                fontWeight: { $ref: 'fontWeight' },
                fontSize: { $rem: FONT_SIZE_RATIO.LARGE },
                lineHeight: themeLineHeight('seriesLabelLineHeight'),
                minimumFontSize: { $ref: 'fontSize' },
                fontFamily: { $ref: 'fontFamily' },
                color: { $ref: 'subtleTextColor' },
                wrapping: 'on-space',
                truncate: true,
            },
            ...GAUGE_SERIES_THEME_DEFAULTS,
            ...undocumentedThemeOptions({
                defaultTarget: {
                    ...GAUGE_DEFAULT_TARGET_THEME,
                    lineDash: lineDashThemeDefault(undefined),
                    placement: 'outside',
                },
            }),
        },
    },

    create: (ctx) => new RadialGaugeSeries(ctx),
};
