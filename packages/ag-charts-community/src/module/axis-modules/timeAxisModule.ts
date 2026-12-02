import {
    type AxisModuleDefinition,
    type DynamicContext,
    type NormalisedTimeAxisOptions,
    type WithoutCrossLineOptions,
    cartesianAxisLabelFitThemeTemplate,
    cartesianAxisThemeOptionsDefs,
    commonAxisThemeTemplate,
    mergeDefaults,
    parentLevelAxisThemeTemplate,
    timeAxisOptionsDefs,
    titleAxisThemeTemplate,
    verticalAxisLabelCollisionThemeTemplate,
} from 'ag-charts-core';
import type { AgTimeAxisOptions } from 'ag-charts-types';

import { TimeAxis } from '../../chart/axis/timeAxis';
import { CartesianChartModule } from '../../chart/cartesianChartModule';
import { VERSION } from '../../version';
import type { ChartRegistry } from '../moduleContext';
import { communityModule } from '../moduleIdentity';

export const TimeAxisModule: AxisModuleDefinition<
    WithoutCrossLineOptions<AgTimeAxisOptions>,
    TimeAxis
> = /* #__PURE__ */ communityModule({
    type: 'axis',
    name: 'time',
    chartType: 'cartesian',
    version: VERSION,
    dependencies: [CartesianChartModule],

    options: timeAxisOptionsDefs,

    themeOptions: /* #__PURE__ */ cartesianAxisThemeOptionsDefs(timeAxisOptionsDefs),
    themeTemplate: mergeDefaults(
        {
            maxThicknessRatio: 0.3,
            spacing: 15,
            gridLine: { enabled: false },
        },
        titleAxisThemeTemplate,
        parentLevelAxisThemeTemplate,
        cartesianAxisLabelFitThemeTemplate,
        verticalAxisLabelCollisionThemeTemplate,
        commonAxisThemeTemplate
    ),

    create: (ctx: DynamicContext<ChartRegistry>, id, options) =>
        new TimeAxis(ctx, id, options as NormalisedTimeAxisOptions),
});
