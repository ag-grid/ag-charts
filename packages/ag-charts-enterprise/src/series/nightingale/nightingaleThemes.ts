import {
    BAR_LABEL_COLLISION_THEME,
    COMMON_SERIES_THEME_DEFAULTS,
    FILL_GRADIENT_RADIAL_SERIES_DEFAULTS,
    ITEM_PADDING_THEME_DEFAULTS,
    LABEL_BOXING_DEFAULTS,
    MULTI_SERIES_HIGHLIGHT_STYLE,
    NEUTRAL_GLOW_THEME_DEFAULTS,
    POLAR_AXIS_SHAPE,
    POLAR_AXIS_TYPE,
    SERIES_GLOW_BUCKETS,
    SERIES_LABEL_FIT_DEFAULTS,
    SERIES_SELECTION_THEME,
    SERIES_TOOLTIP_THEME,
    SHADOW_THEME_DEFAULTS,
    STROKE_STYLE_THEME_DEFAULTS,
    fillThemeTemplate,
    themeLineHeight,
    withGlowThemeDefaults,
} from 'ag-charts-core';
import type { ExtensibleSeriesTheme } from 'ag-charts-types';

export const NIGHTINGALE_SERIES_THEME: ExtensibleSeriesTheme<'nightingale'> = {
    series: {
        ...COMMON_SERIES_THEME_DEFAULTS,
        fill: fillThemeTemplate(FILL_GRADIENT_RADIAL_SERIES_DEFAULTS),
        stroke: {
            $if: [{ $eq: [{ $palette: 'type' }, 'inbuilt'] }, { $ref: 'chartBackgroundColor' }, { $palette: 'stroke' }],
        },
        fillOpacity: 1,
        strokeWidth: 1,
        ...STROKE_STYLE_THEME_DEFAULTS,
        cornerRadius: 0,
        shadow: SHADOW_THEME_DEFAULTS,
        glow: NEUTRAL_GLOW_THEME_DEFAULTS,
        ...ITEM_PADDING_THEME_DEFAULTS,
        label: {
            ...LABEL_BOXING_DEFAULTS,
            ...SERIES_LABEL_FIT_DEFAULTS,
            collision: BAR_LABEL_COLLISION_THEME,
            enabled: false,
            fontSize: { $ref: 'seriesLabelFontSize' },
            lineHeight: themeLineHeight('seriesLabelLineHeight'),
            fontFamily: { $ref: 'seriesLabelFontFamily' },
            fontWeight: { $ref: 'seriesLabelFontWeight' },
            color: { $ref: 'textColor' },
        },
        tooltip: SERIES_TOOLTIP_THEME,
        highlight: withGlowThemeDefaults({ ...MULTI_SERIES_HIGHLIGHT_STYLE, bringToFront: false }, SERIES_GLOW_BUCKETS),
        selection: {
            ...SERIES_SELECTION_THEME,
            selectedItem: {
                ...SERIES_SELECTION_THEME.selectedItem,
                // The resting stroke is the chart background, so take a darker shade of the fill instead, as sunburst does.
                stroke: { $isUserOption: ['../../stroke', { $path: '../../stroke' }, { $palette: 'stroke' }] },
            },
        },
    },
    axes: {
        [POLAR_AXIS_TYPE.ANGLE_CATEGORY]: {
            shape: { $findFirstSiblingNotOperation: POLAR_AXIS_SHAPE.CIRCLE },
            groupPaddingInner: 0,
            paddingInner: 0,
            label: {
                spacing: 10,
            },
        },
        [POLAR_AXIS_TYPE.RADIUS_NUMBER]: {
            shape: { $findFirstSiblingNotOperation: POLAR_AXIS_SHAPE.CIRCLE },
        },
    },
};
