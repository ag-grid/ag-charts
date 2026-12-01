import { type AgMapMarkerSeriesOptions, VERSION } from 'ag-charts-community';
import {
    COMMON_SERIES_THEME_DEFAULTS,
    FILL_GRADIENT_RADIAL_REVERSED_DEFAULTS,
    GLOW_THEME_DEFAULTS,
    ITEM_PADDING_THEME_DEFAULTS,
    LABEL_BOXING_DEFAULTS,
    MARKER_LABEL_PLACEMENTS,
    MARKER_SERIES_HIGHLIGHT_STYLE,
    MARKER_SERIES_SELECTION_THEME,
    SERIES_GLOW_BUCKETS,
    SERIES_TOOLTIP_THEME,
    SHADOW_THEME_DEFAULTS,
    STROKE_STYLE_THEME_DEFAULTS,
    type SeriesModuleDefinition,
    ValidationError,
    fillThemeTemplate,
    themeLineHeight,
    undocumentedThemeOptions,
    validate,
    withGlowThemeDefaults,
} from 'ag-charts-core';

import { TopologyChartModule } from '../../charts/topologyChartModule';
import { MAP_COLOR_SCALE_THEME, MAP_THEME_DEFAULTS, applyMapPalette } from '../map-util/mapThemeDefaults';
import { MapMarkerSeries } from './mapMarkerSeries';
import { mapMarkerSeriesOptionsDef, mapMarkerSeriesThemeableOptionsDef } from './mapMarkerSeriesOptionsDef';

export const MapMarkerSeriesModule: SeriesModuleDefinition<AgMapMarkerSeriesOptions> = {
    type: 'series',
    name: 'map-marker',
    chartType: 'topology',
    enterprise: true,
    version: VERSION,
    dependencies: [TopologyChartModule],

    options: mapMarkerSeriesOptionsDef,

    themeOptions: mapMarkerSeriesThemeableOptionsDef,
    themeTemplate: {
        ...MAP_THEME_DEFAULTS,
        series: {
            ...COMMON_SERIES_THEME_DEFAULTS,
            ...ITEM_PADDING_THEME_DEFAULTS,
            ...undocumentedThemeOptions({ topologyIdKey: 'name' }),
            shape: { $mapPalette: 'markerShape' },
            size: 7,
            maxSize: 30,
            sizeMode: 'diameter',
            fill: applyMapPalette(fillThemeTemplate(FILL_GRADIENT_RADIAL_REVERSED_DEFAULTS)),
            stroke: { $mapPalette: 'stroke' },
            colorScale: MAP_COLOR_SCALE_THEME,
            fillOpacity: 0.5,
            strokeWidth: 1,
            ...STROKE_STYLE_THEME_DEFAULTS,
            shadow: SHADOW_THEME_DEFAULTS,
            glow: GLOW_THEME_DEFAULTS,
            label: {
                ...LABEL_BOXING_DEFAULTS,
                wrapping: 'on-space',
                truncate: true,
                enabled: true,
                placement: MARKER_LABEL_PLACEMENTS,
                fontSize: { $ref: 'seriesLabelFontSize' },
                lineHeight: themeLineHeight('seriesLabelLineHeight'),
                fontFamily: { $ref: 'seriesLabelFontFamily' },
                fontWeight: { $ref: 'seriesLabelFontWeight' },
                color: { $ref: 'textColor' },
                collision: { alwaysShow: false, collideWith: { seriesArea: true } },
            },
            tooltip: SERIES_TOOLTIP_THEME,
            highlight: applyMapPalette(
                withGlowThemeDefaults({ ...MARKER_SERIES_HIGHLIGHT_STYLE, bringToFront: true }, SERIES_GLOW_BUCKETS)
            ),
            selection: MARKER_SERIES_SELECTION_THEME,
        },
        tooltip: {
            range: 'exact',
        },
    },

    create: (ctx) => new MapMarkerSeries(ctx),
    validate(options, optionsDefs, path, opts) {
        const result = validate(options, optionsDefs, path, opts);
        const { cleared, invalid } = result;

        if (cleared?.idKey == null && (cleared?.latitudeKey == null || cleared?.longitudeKey == null)) {
            const extendPath = (key: string) => (path === '' ? key : `${path}.${key}`);
            const message = `Either \`${extendPath('idKey')}\` or both \`${extendPath('latitudeKey')}\` and \`${extendPath('longitudeKey')}\` are required.`;
            invalid.push(new ValidationError('required', message, null, path));
        }

        return result;
    },
};
