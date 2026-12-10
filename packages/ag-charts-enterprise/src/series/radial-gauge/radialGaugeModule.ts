import { type AgRadialGaugePreset, VERSION } from 'ag-charts-community';
import {
    FONT_SIZE_RATIO,
    FONT_THEME_DEFAULTS,
    ITEM_GLOW_BUCKETS,
    LABEL_BOXING_DEFAULTS,
    SAFE_RANGE2_OPERATION,
    SAFE_STROKE_FILL_OPERATION,
    SERIES_INTERACTION_THEME_DEFAULTS,
    SERIES_LABEL_FIT_DEFAULTS,
    SERIES_TOOLTIP_THEME,
    STROKE_STYLE_THEME_DEFAULTS,
    type SeriesModuleDefinition,
    lineDashThemeDefault,
    seriesSelectionTheme,
    themeLineHeight,
    undocumentedThemeOptions,
    withLineDashThemeDefaults,
} from 'ag-charts-core';

import { GaugePresetModule } from '../../preset/gauge/gaugePresetModule';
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
        minWidth: 200,
        minHeight: 200,
        tooltip: {
            enabled: false,
        },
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
                min: 0,
                max: 1,
                fillMode: 'continuous',
                fillOpacity: 1,
                stroke: { $path: ['/2', SAFE_STROKE_FILL_OPERATION, { $palette: 'hierarchyColors' }] }, // TODO: mix backgroundColor and foregroundColor?
                strokeWidth: { $isUserOption: ['./stroke', 2, 0] },
                ...STROKE_STYLE_THEME_DEFAULTS,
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
                    collision: {
                        alwaysShow: { $not: { $path: ['../avoidCollisions', true] } },
                        threshold: { $path: '../minSpacing' },
                    },
                },
                ...undocumentedThemeOptions({
                    defaultFill: { $path: ['/1', { $palette: 'fill' }, { $palette: 'hierarchyColors' }] }, // TODO: mix backgroundColor and foregroundColor?
                }),
            },
            bar: {
                enabled: true,
                fillMode: 'continuous',
                fillOpacity: 1,
                stroke: 'black',
                strokeWidth: { $isUserOption: ['./stroke', 2, 0] },
                ...STROKE_STYLE_THEME_DEFAULTS,
            },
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
            tooltip: {
                ...SERIES_TOOLTIP_THEME,
                range: { $path: ['/tooltip/range', 10] },
            },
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
            }),
            highlight: withLineDashThemeDefaults({ enabled: true }, ITEM_GLOW_BUCKETS),
            selection: seriesSelectionTheme(0.6, 0.2, null),
            ...undocumentedThemeOptions({
                defaultColorRange: {
                    $if: [
                        { $eq: [{ $palette: 'type' }, 'inbuilt'] },
                        { $interpolate: [{ $palette: 'secondDivergingColors' }, 5] },
                        SAFE_RANGE2_OPERATION,
                    ],
                },
                defaultTarget: {
                    fill: { $ref: 'foregroundColor' },
                    fillOpacity: 1,
                    stroke: { $ref: 'foregroundColor' },
                    strokeWidth: 0,
                    strokeOpacity: 1,
                    lineDash: lineDashThemeDefault(undefined),
                    lineDashOffset: 0,
                    size: 10,
                    shape: 'triangle',
                    placement: 'outside',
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
                },
            }),
        },
    },

    create: (ctx) => new RadialGaugeSeries(ctx),
};
