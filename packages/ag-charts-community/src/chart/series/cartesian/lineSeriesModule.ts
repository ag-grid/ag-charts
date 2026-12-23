import type { DynamicContext, SeriesModuleDefinition } from 'ag-charts-core';
import {
    ChartAxisDirection,
    FILL_GRADIENT_RADIAL_REVERSED_DEFAULTS,
    NEAREST_NODE_TOOLTIP_THEME,
    SAFE_STROKE_FILL_OPERATION,
    fillThemeTemplate,
} from 'ag-charts-core';
import type { AgLineSeriesOptions, ExtensibleSeriesTheme } from 'ag-charts-types';

import type { ChartRegistry } from '../../../module/moduleContext';
import { communityModule } from '../../../module/moduleIdentity';
import { VERSION } from '../../../version';
import { CartesianChartModule } from '../../cartesianChartModule';
import { LINE_AREA_MARKER_THEME, LINE_AREA_SERIES_THEME } from './lineAreaTheme';
import { LineSeries } from './lineSeries';
import { lineSeriesOptionsDef, lineSeriesThemeableOptionsDef } from './lineSeriesOptionsDef';
import { predictCartesianNonPrimitiveAxis } from './util';

const themeTemplate: ExtensibleSeriesTheme<'line'> = {
    series: {
        ...LINE_AREA_SERIES_THEME,
        stroke: SAFE_STROKE_FILL_OPERATION,
        strokeWidth: 2,
        marker: {
            ...LINE_AREA_MARKER_THEME,
            enabled: true,
            fill: fillThemeTemplate(FILL_GRADIENT_RADIAL_REVERSED_DEFAULTS),
        },
        tooltip: NEAREST_NODE_TOOLTIP_THEME,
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
