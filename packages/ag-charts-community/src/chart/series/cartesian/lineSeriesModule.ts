import type { DynamicContext, SeriesModuleDefinition } from 'ag-charts-core';
import {
    COMMON_SERIES_THEME_DEFAULTS,
    ChartAxisDirection,
    FILL_GRADIENT_RADIAL_REVERSED_DEFAULTS,
    GLOW_THEME_DEFAULTS,
    ITEM_PADDING_THEME_DEFAULTS,
    LABEL_BOXING_TOP_LEVEL_DEFAULTS,
    LABEL_OVERFLOW_ALWAYS_SHOW,
    LABEL_OVERFLOW_DEFAULTS,
    LABEL_PLACEMENT_STYLE_DEFAULTS,
    MARKER_SERIES_HIGHLIGHT_STYLE,
    MARKER_SERIES_SELECTION_THEME,
    NEAREST_NODE_TOOLTIP_THEME,
    PALETTE_LINE_DASH_THEME_DEFAULT,
    SAFE_STROKE_FILL_OPERATION,
    SEGMENTATION_DEFAULTS,
    SERIES_GLOW_BUCKETS,
    SHADOW_THEME_DEFAULTS,
    STROKE_STYLE_THEME_DEFAULTS,
    fillThemeTemplate,
    interpolationThemeTemplate,
    themeLineHeight,
    withGlowThemeDefaults,
} from 'ag-charts-core';
import type { AgLineSeriesOptions, ExtensibleSeriesTheme } from 'ag-charts-types';

import type { ChartRegistry } from '../../../module/moduleContext';
import { communityModule } from '../../../module/moduleIdentity';
import { VERSION } from '../../../version';
import { CartesianChartModule } from '../../cartesianChartModule';
import { LineSeries } from './lineSeries';
import { lineSeriesOptionsDef, lineSeriesThemeableOptionsDef } from './lineSeriesOptionsDef';
import { predictCartesianNonPrimitiveAxis } from './util';

const themeTemplate: ExtensibleSeriesTheme<'line'> = {
    series: {
        ...COMMON_SERIES_THEME_DEFAULTS,
        ...ITEM_PADDING_THEME_DEFAULTS,
        stroke: SAFE_STROKE_FILL_OPERATION,
        strokeWidth: 2,
        ...STROKE_STYLE_THEME_DEFAULTS,
        lineDash: PALETTE_LINE_DASH_THEME_DEFAULT,
        connectMissingData: false,
        interpolation: interpolationThemeTemplate(),
        marker: {
            enabled: true,
            shadow: SHADOW_THEME_DEFAULTS,
            glow: GLOW_THEME_DEFAULTS,
            shape: { $palette: 'markerShape' },
            size: 7,
            fillOpacity: 1,
            ...STROKE_STYLE_THEME_DEFAULTS,
            strokeWidth: { $isUserOption: ['./stroke', 1, 0] },
            fill: fillThemeTemplate(FILL_GRADIENT_RADIAL_REVERSED_DEFAULTS),
            stroke: { $palette: 'stroke' },
        },
        label: {
            ...LABEL_BOXING_TOP_LEVEL_DEFAULTS,
            ...LABEL_OVERFLOW_DEFAULTS,
            enabled: false,
            fontSize: { $ref: 'seriesLabelFontSize' },
            lineHeight: themeLineHeight('seriesLabelLineHeight'),
            fontFamily: { $ref: 'seriesLabelFontFamily' },
            fontWeight: { $ref: 'seriesLabelFontWeight' },
            collision: { alwaysShow: LABEL_OVERFLOW_ALWAYS_SHOW, collideWith: { seriesArea: true } },
            insideStyle: LABEL_PLACEMENT_STYLE_DEFAULTS('inside'),
            outsideStyle: LABEL_PLACEMENT_STYLE_DEFAULTS('outside'),
            placement: 'top',
        },
        tooltip: NEAREST_NODE_TOOLTIP_THEME,
        highlight: withGlowThemeDefaults(
            { ...MARKER_SERIES_HIGHLIGHT_STYLE, bringToFront: true },
            SERIES_GLOW_BUCKETS,
            {
                glow: '/series/$index/marker/glow',
            }
        ),
        selection: MARKER_SERIES_SELECTION_THEME,
        segmentation: SEGMENTATION_DEFAULTS,
    },
};

export const LineSeriesModule: SeriesModuleDefinition<AgLineSeriesOptions> = /* #__PURE__ */ communityModule({
    type: 'series',
    name: 'line',
    chartType: 'cartesian',
    stackable: true,
    version: VERSION,
    dependencies: [CartesianChartModule],

    options: lineSeriesOptionsDef,

    themeOptions: lineSeriesThemeableOptionsDef,
    predictAxis: predictCartesianNonPrimitiveAxis,
    axisKeys: { [ChartAxisDirection.X]: 'xKeyAxis', [ChartAxisDirection.Y]: 'yKeyAxis' },
    themeTemplate,

    create: (ctx: DynamicContext<ChartRegistry>) => new LineSeries(ctx),
});
