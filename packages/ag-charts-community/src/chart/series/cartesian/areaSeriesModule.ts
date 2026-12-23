import type { DynamicContext, SeriesModuleDefinition } from 'ag-charts-core';
import {
    ChartAxisDirection,
    FILL_GRADIENT_LINEAR_DEFAULTS,
    FILL_GRADIENT_RADIAL_REVERSED_DEFAULTS,
    FILL_PATTERN_DEFAULTS,
    NEAREST_TOOLTIP_THEME,
    SHADOW_THEME_DEFAULTS,
    fillSolidDefaults,
    fillThemeTemplate,
} from 'ag-charts-core';
import type { AgAreaSeriesOptions, ExtensibleSeriesTheme } from 'ag-charts-types';

import type { ChartRegistry } from '../../../module/moduleContext';
import { communityModule } from '../../../module/moduleIdentity';
import { VERSION } from '../../../version';
import { CartesianChartModule } from '../../cartesianChartModule';
import { AreaSeries } from './areaSeries';
import { areaSeriesOptionsDef, areaSeriesThemeableOptionsDef } from './areaSeriesOptionsDef';
import { LINE_AREA_MARKER_THEME, LINE_AREA_SERIES_THEME } from './lineAreaTheme';
import { predictCartesianNonPrimitiveAxis } from './util';

const themeTemplate: ExtensibleSeriesTheme<'area'> = {
    series: {
        ...LINE_AREA_SERIES_THEME,
        nodeClickRange: { $if: [{ $path: '/selection/enabled' }, 10, 'nearest'] },
        fill: fillThemeTemplate(FILL_GRADIENT_LINEAR_DEFAULTS),
        stroke: { $palette: 'stroke' },
        fillOpacity: 0.8,
        strokeWidth: { $isUserOption: ['./stroke', 2, 0] },
        shadow: SHADOW_THEME_DEFAULTS,
        marker: {
            ...LINE_AREA_MARKER_THEME,
            enabled: false,
            fill: {
                $applySwitch: [
                    { $path: 'type' },
                    { $palette: 'fill' },
                    ['gradient', FILL_GRADIENT_RADIAL_REVERSED_DEFAULTS],
                    ['pattern', FILL_PATTERN_DEFAULTS],
                    ['solid', fillSolidDefaults(FILL_PATTERN_DEFAULTS)],
                ],
            },
        },
        tooltip: {
            ...NEAREST_TOOLTIP_THEME,
            position: {
                ...NEAREST_TOOLTIP_THEME.position,
                anchorTo: { $path: ['/tooltip/position/anchorTo', 'node'] },
            },
        },
    },
};

export const AreaSeriesModule: SeriesModuleDefinition<AgAreaSeriesOptions> = /* #__PURE__ */ communityModule({
    type: 'series',
    name: 'area',
    chartType: 'cartesian',
    stackable: true,
    version: VERSION,
    dependencies: [CartesianChartModule],

    options: areaSeriesOptionsDef,

    themeOptions: areaSeriesThemeableOptionsDef,
    predictAxis: predictCartesianNonPrimitiveAxis,
    axisKeys: { [ChartAxisDirection.X]: 'xKeyAxis', [ChartAxisDirection.Y]: 'yKeyAxis' },
    themeTemplate,

    create: (ctx: DynamicContext<ChartRegistry>) => new AreaSeries(ctx),
});
