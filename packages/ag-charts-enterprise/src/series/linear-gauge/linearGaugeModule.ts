import { type AgLinearGaugePreset, VERSION } from 'ag-charts-community';
import {
    FONT_SIZE,
    FONT_THEME_DEFAULTS,
    LABEL_BOXING_DEFAULTS,
    LABEL_PLACEMENT_STYLE_DEFAULTS,
    SERIES_INTERACTION_THEME_DEFAULTS,
    SERIES_LABEL_FIT_DEFAULTS,
    type SeriesModuleDefinition,
    lineDashThemeDefault,
    themeLineHeight,
    undocumentedThemeOptions,
} from 'ag-charts-core';
import type { ExtensibleSeriesTheme } from 'ag-charts-types';

import { GaugePresetModule } from '../../preset/gauge/gaugePresetModule';
import {
    GAUGE_BAR_THEME_DEFAULTS,
    GAUGE_CHART_THEME_DEFAULTS,
    GAUGE_DEFAULT_TARGET_THEME,
    GAUGE_SCALE_LABEL_COLLISION_THEME,
    GAUGE_SCALE_THEME_DEFAULTS,
    GAUGE_SERIES_THEME_DEFAULTS,
} from '../gauge-util/gaugeTheme';
import { LinearGaugeSeries } from './linearGaugeSeries';
import { linearGaugeSeriesOptionsDef, linearGaugeThemeOptionsDef } from './linearGaugeSeriesOptionsDef';

const themeTemplate: ExtensibleSeriesTheme<'linear-gauge'> = {
    ...GAUGE_CHART_THEME_DEFAULTS,
    series: {
        ...SERIES_INTERACTION_THEME_DEFAULTS,
        direction: 'vertical',
        thickness: 50,
        cornerRadius: 0,
        cornerMode: 'container',
        scale: {
            ...GAUGE_SCALE_THEME_DEFAULTS,
            label: {
                enabled: true,
                spacing: 11,
                collision: GAUGE_SCALE_LABEL_COLLISION_THEME,
            },
        },
        bar: {
            ...GAUGE_BAR_THEME_DEFAULTS,
            thicknessRatio: 1,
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
        ...GAUGE_SERIES_THEME_DEFAULTS,
        ...undocumentedThemeOptions({
            defaultTarget: {
                ...GAUGE_DEFAULT_TARGET_THEME,
                placement: 'after',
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
