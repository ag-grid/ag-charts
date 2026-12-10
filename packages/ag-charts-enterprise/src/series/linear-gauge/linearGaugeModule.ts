import { type AgLinearGaugePreset, VERSION } from 'ag-charts-community';
import {
    FONT_SIZE,
    FONT_THEME_DEFAULTS,
    ITEM_GLOW_BUCKETS,
    LABEL_BOXING_DEFAULTS,
    LABEL_PLACEMENT_STYLE_DEFAULTS,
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
import type { ExtensibleSeriesTheme } from 'ag-charts-types';

import { GaugePresetModule } from '../../preset/gauge/gaugePresetModule';
import { LinearGaugeSeries } from './linearGaugeSeries';
import { linearGaugeSeriesOptionsDef, linearGaugeThemeOptionsDef } from './linearGaugeSeriesOptionsDef';

const themeTemplate: ExtensibleSeriesTheme<'linear-gauge'> = {
    minWidth: 200,
    minHeight: 200,
    tooltip: {
        enabled: false,
    },
    series: {
        ...SERIES_INTERACTION_THEME_DEFAULTS,
        direction: 'vertical',
        thickness: 50,
        cornerRadius: 0,
        cornerMode: 'container',
        scale: {
            min: 0,
            max: 1,
            fillMode: 'continuous',
            fillOpacity: 1,
            stroke: { $path: ['/2', SAFE_STROKE_FILL_OPERATION, { $palette: 'hierarchyColors' }] }, // TODO: mix backgroundColor and foregroundColor?
            strokeWidth: { $isUserOption: ['./stroke', 2, 0] },
            ...STROKE_STYLE_THEME_DEFAULTS,
            label: {
                enabled: true,
                spacing: 11,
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
            thicknessRatio: 1,
            fillMode: 'continuous',
            fillOpacity: 1,
            stroke: 'black',
            strokeWidth: { $isUserOption: ['./stroke', 2, 0] },
            ...STROKE_STYLE_THEME_DEFAULTS,
        },
        segmentation: {
            enabled: false,
            interval: {},
            spacing: 1,
        },
        label: {
            ...LABEL_BOXING_DEFAULTS,
            enabled: false,
            placement: 'inside-start',
            fontFamily: { $ref: 'fontFamily' },
            fontWeight: { $ref: 'fontWeight' },
            fontSize: { $rem: 2 },
            lineHeight: themeLineHeight('seriesLabelLineHeight'),
            minimumFontSize: FONT_SIZE.SMALL,
            spacing: 18,
            ...SERIES_LABEL_FIT_DEFAULTS,
            insideStyle: LABEL_PLACEMENT_STYLE_DEFAULTS('inside', 'chartBackgroundColor'),
            outsideStyle: LABEL_PLACEMENT_STYLE_DEFAULTS('outside', 'foregroundColor'),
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
                ...STROKE_STYLE_THEME_DEFAULTS,
                size: 10,
                shape: 'triangle',
                placement: 'after',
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
            defaultScale: {
                lineDash: lineDashThemeDefault(undefined),
                label: {
                    ...FONT_THEME_DEFAULTS,
                    color: { $ref: 'textColor' },
                },
            },
            margin: 4,
        }),
    },
};

export const LinearGaugeModule: SeriesModuleDefinition<AgLinearGaugePreset> = {
    type: 'series',
    name: 'linear-gauge',
    chartType: 'standalone',
    enterprise: true,
    dependencies: [GaugePresetModule],
    version: VERSION,

    options: linearGaugeSeriesOptionsDef,
    themeOptions: linearGaugeThemeOptionsDef,
    themeTemplate,

    create: (ctx) => new LinearGaugeSeries(ctx),
};
