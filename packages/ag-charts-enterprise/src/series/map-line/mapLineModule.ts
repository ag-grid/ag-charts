import { type AgMapLineSeriesOptions, VERSION } from 'ag-charts-community';
import {
    COMMON_SERIES_THEME_DEFAULTS,
    ITEM_GLOW_BUCKETS,
    LABEL_BOXING_DEFAULTS,
    SAFE_STROKE_FILL_OPERATION,
    SERIES_GLOW_BUCKETS,
    SERIES_TOOLTIP_THEME,
    STROKE_STYLE_THEME_DEFAULTS,
    type SeriesModuleDefinition,
    lineDashThemeDefault,
    multiSeriesHighlightStyle,
    seriesSelectionTheme,
    themeLineHeight,
    undocumentedThemeOptions,
    withLineDashThemeDefaults,
} from 'ag-charts-core';

import { TopologyChartModule } from '../../charts/topologyChartModule';
import { MAP_COLOR_SCALE_THEME, MAP_THEME_DEFAULTS, applyMapPalette } from '../map-util/mapThemeDefaults';
import { MapLineSeries } from './mapLineSeries';
import { mapLineSeriesOptionsDef, mapLineSeriesThemeableOptionsDef } from './mapLineSeriesOptionsDef';

const SELECTION_THEME = seriesSelectionTheme(0.6, 0.2);

export const MapLineSeriesModule: SeriesModuleDefinition<AgMapLineSeriesOptions> = {
    type: 'series',
    name: 'map-line',
    chartType: 'topology',
    enterprise: true,
    version: VERSION,
    dependencies: [TopologyChartModule],

    options: mapLineSeriesOptionsDef,

    themeOptions: mapLineSeriesThemeableOptionsDef,
    themeTemplate: {
        ...MAP_THEME_DEFAULTS,
        series: {
            ...COMMON_SERIES_THEME_DEFAULTS,
            ...undocumentedThemeOptions({ topologyIdKey: 'name' }),
            stroke: applyMapPalette(SAFE_STROKE_FILL_OPERATION),
            colorScale: MAP_COLOR_SCALE_THEME,
            strokeWidth: 1,
            ...STROKE_STYLE_THEME_DEFAULTS,
            // `$mapPalette` skips background series, so the dash rotates in step with the stroke colour.
            lineDash: lineDashThemeDefault({ $mapPalette: 'lineDash' }),
            maxStrokeWidth: 3,
            label: {
                ...LABEL_BOXING_DEFAULTS,
                wrapping: 'on-space',
                truncate: true,
                enabled: true,
                fontSize: { $ref: 'seriesLabelFontSize' },
                lineHeight: themeLineHeight('seriesLabelLineHeight'),
                fontFamily: { $ref: 'seriesLabelFontFamily' },
                fontWeight: { $ref: 'seriesLabelFontWeight' },
                color: { $ref: 'textColor' },
                collision: { alwaysShow: false },
            },
            tooltip: SERIES_TOOLTIP_THEME,
            highlight: withLineDashThemeDefaults(applyMapPalette(multiSeriesHighlightStyle(0.2, 0.6)), [
                ...ITEM_GLOW_BUCKETS,
                ...SERIES_GLOW_BUCKETS,
            ]),
            selection: {
                ...SELECTION_THEME,
                selectedItem: {
                    ...SELECTION_THEME.selectedItem,
                    // A `sizeKey` encodes data in the stroke width, which a selected line keeps.
                    strokeWidth: { $if: [{ $path: '../../sizeKey' }, undefined, 2] },
                },
            },
        },
        tooltip: {
            range: 'exact',
        },
    },

    create: (ctx) => new MapLineSeries(ctx),
};
