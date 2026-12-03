import { type AgMapShapeSeriesOptions, VERSION } from 'ag-charts-community';
import {
    COMMON_SERIES_THEME_DEFAULTS,
    FILL_GRADIENT_LINEAR_DEFAULTS,
    ITEM_PADDING_DEFAULT,
    LABEL_BOXING_DEFAULTS,
    MULTI_SERIES_HIGHLIGHT_STYLE,
    NEUTRAL_GLOW_THEME_DEFAULTS,
    SERIES_GLOW_BUCKETS,
    SERIES_SELECTION_THEME,
    SERIES_TOOLTIP_THEME,
    SHADOW_THEME_DEFAULTS,
    STROKE_STYLE_THEME_DEFAULTS,
    type SeriesModuleDefinition,
    fillThemeTemplate,
    seriesLabelFontWeightOr,
    themeLineHeight,
    undocumentedThemeOptions,
    withGlowThemeDefaults,
} from 'ag-charts-core';

import { TopologyChartModule } from '../../charts/topologyChartModule';
import { MAP_COLOR_SCALE_THEME, MAP_THEME_DEFAULTS, applyMapPalette } from '../map-util/mapThemeDefaults';
import { MapShapeSeries } from './mapShapeSeries';
import { mapShapeSeriesOptionsDef, mapShapeSeriesThemeableOptionsDef } from './mapShapeSeriesOptionsDef';

export const MapShapeSeriesModule: SeriesModuleDefinition<AgMapShapeSeriesOptions> = {
    type: 'series',
    name: 'map-shape',
    chartType: 'topology',
    enterprise: true,
    version: VERSION,
    dependencies: [TopologyChartModule],

    options: mapShapeSeriesOptionsDef,

    themeOptions: mapShapeSeriesThemeableOptionsDef,
    themeTemplate: {
        ...MAP_THEME_DEFAULTS,
        series: {
            ...COMMON_SERIES_THEME_DEFAULTS,
            ...undocumentedThemeOptions({ topologyIdKey: 'name' }),
            fill: applyMapPalette(fillThemeTemplate(FILL_GRADIENT_LINEAR_DEFAULTS)),
            stroke: { $ref: 'chartBackgroundColor' },
            shadow: SHADOW_THEME_DEFAULTS,
            glow: NEUTRAL_GLOW_THEME_DEFAULTS,
            colorScale: MAP_COLOR_SCALE_THEME,
            fillOpacity: 1,
            strokeWidth: 1,
            ...STROKE_STYLE_THEME_DEFAULTS,
            padding: ITEM_PADDING_DEFAULT,
            gap: 0,
            label: {
                ...LABEL_BOXING_DEFAULTS,
                wrapping: 'on-space',
                truncate: true,
                enabled: true,
                color: { $ref: 'chartBackgroundColor' },
                fontFamily: { $ref: 'seriesLabelFontFamily' },
                fontSize: { $ref: 'seriesLabelFontSize' },
                lineHeight: themeLineHeight('seriesLabelLineHeight'),
                fontWeight: seriesLabelFontWeightOr('bold'),
            },
            tooltip: SERIES_TOOLTIP_THEME,
            highlight: applyMapPalette(
                withGlowThemeDefaults(
                    {
                        enabled: MULTI_SERIES_HIGHLIGHT_STYLE.enabled,
                        unhighlightedSeries: MULTI_SERIES_HIGHLIGHT_STYLE.unhighlightedSeries,
                        bringToFront: false,
                    },
                    SERIES_GLOW_BUCKETS
                )
            ),
            selection: {
                ...SERIES_SELECTION_THEME,
                selectedItem: {
                    ...SERIES_SELECTION_THEME.selectedItem,
                    // The resting stroke is the chart background; a colour scale's fills have no palette shade to take.
                    stroke: {
                        $if: [
                            { $or: [{ $isUserOption: '../../stroke' }, { $path: '../../colorKey' }] },
                            { $path: '../../stroke' },
                            { $mapPalette: 'stroke' },
                        ],
                    },
                },
            },
        },
        tooltip: {
            range: 'exact',
        },
    },

    create: (ctx) => new MapShapeSeries(ctx),
};
