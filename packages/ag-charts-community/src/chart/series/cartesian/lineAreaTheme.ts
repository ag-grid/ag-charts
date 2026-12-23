import {
    COMMON_SERIES_THEME_DEFAULTS,
    GLOW_THEME_DEFAULTS,
    ITEM_PADDING_THEME_DEFAULTS,
    LABEL_BOXING_TOP_LEVEL_DEFAULTS,
    LABEL_PLACEMENT_STYLE_DEFAULTS,
    MARKER_LABEL_PLACEMENTS,
    MARKER_SERIES_HIGHLIGHT_STYLE,
    MARKER_SERIES_SELECTION_THEME,
    PALETTE_LINE_DASH_THEME_DEFAULT,
    SEGMENTATION_DEFAULTS,
    SERIES_GLOW_BUCKETS,
    SERIES_LABEL_FIT_DEFAULTS,
    SHADOW_THEME_DEFAULTS,
    STROKE_STYLE_THEME_DEFAULTS,
    interpolationThemeTemplate,
    themeLineHeight,
    withGlowThemeDefaults,
} from 'ag-charts-core';
import type { AgSeriesMarkerOptions, ExtensibleSeriesTheme, WithThemeParams } from 'ag-charts-types';

export const LINE_AREA_MARKER_THEME = {
    shadow: SHADOW_THEME_DEFAULTS,
    glow: GLOW_THEME_DEFAULTS,
    shape: { $palette: 'markerShape' },
    size: 7,
    fillOpacity: 1,
    ...STROKE_STYLE_THEME_DEFAULTS,
    strokeWidth: { $isUserOption: ['./stroke', 1, 0] },
    stroke: { $palette: 'stroke' },
} satisfies WithThemeParams<AgSeriesMarkerOptions<unknown, unknown>>;

export const LINE_AREA_SERIES_THEME = {
    ...COMMON_SERIES_THEME_DEFAULTS,
    ...ITEM_PADDING_THEME_DEFAULTS,
    ...STROKE_STYLE_THEME_DEFAULTS,
    lineDash: PALETTE_LINE_DASH_THEME_DEFAULT,
    connectMissingData: false,
    interpolation: interpolationThemeTemplate(),
    label: {
        ...LABEL_BOXING_TOP_LEVEL_DEFAULTS,
        ...SERIES_LABEL_FIT_DEFAULTS,
        enabled: false,
        fontSize: { $ref: 'seriesLabelFontSize' },
        lineHeight: themeLineHeight('seriesLabelLineHeight'),
        fontFamily: { $ref: 'seriesLabelFontFamily' },
        fontWeight: { $ref: 'seriesLabelFontWeight' },
        collision: { alwaysShow: false },
        insideStyle: LABEL_PLACEMENT_STYLE_DEFAULTS('inside'),
        outsideStyle: LABEL_PLACEMENT_STYLE_DEFAULTS('outside'),
        placement: MARKER_LABEL_PLACEMENTS,
    },
    highlight: withGlowThemeDefaults({ ...MARKER_SERIES_HIGHLIGHT_STYLE, bringToFront: true }, SERIES_GLOW_BUCKETS, {
        glow: '/series/$index/marker/glow',
    }),
    selection: MARKER_SERIES_SELECTION_THEME,
    segmentation: SEGMENTATION_DEFAULTS,
} satisfies ExtensibleSeriesTheme<'line' | 'area'>['series'];
