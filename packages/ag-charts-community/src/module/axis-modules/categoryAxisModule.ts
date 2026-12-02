import {
    type AxisModuleDefinition,
    CategoryScale,
    type DynamicContext,
    type NormalisedCategoryAxisOptions,
    type WithoutCrossLineOptions,
    cartesianAxisThemeOptionsDefs,
    categoryAxisOptionsDefs,
    commonAxisThemeTemplate,
    mergeDefaults,
    titleAxisThemeTemplate,
    verticalAxisLabelCollisionThemeTemplate,
} from 'ag-charts-core';
import type { AgCategoryAxisOptions } from 'ag-charts-types';

import { CategoryAxis } from '../../chart/axis/categoryAxis';
import { CartesianChartModule } from '../../chart/cartesianChartModule';
import { VERSION } from '../../version';
import type { ChartRegistry } from '../moduleContext';
import { communityModule } from '../moduleIdentity';

const IS_VERTICAL = {
    $or: [{ $eq: [{ $path: '../position' }, 'left'] }, { $eq: [{ $path: '../position' }, 'right'] }],
};

export const CategoryAxisModule: AxisModuleDefinition<
    WithoutCrossLineOptions<AgCategoryAxisOptions>,
    CategoryAxis
> = /* #__PURE__ */ communityModule({
    type: 'axis',
    name: 'category',
    chartType: 'cartesian',
    version: VERSION,
    dependencies: [CartesianChartModule],

    options: categoryAxisOptionsDefs,

    themeOptions: /* #__PURE__ */ cartesianAxisThemeOptionsDefs(categoryAxisOptionsDefs),
    themeTemplate: mergeDefaults(
        {
            groupPaddingInner: 0.1,
            maxThicknessRatio: 0.3,
            spacing: 15,
            label: {
                rotation: { $if: [IS_VERTICAL, 0, [0, 335]] },
                wrapping: { $if: [IS_VERTICAL, 'never', 'on-space'] },
                truncate: true,
            },
            gridLine: { enabled: false },
            interval: { placement: 'between' },
        },
        titleAxisThemeTemplate,
        verticalAxisLabelCollisionThemeTemplate,
        commonAxisThemeTemplate
    ),

    create: (ctx: DynamicContext<ChartRegistry>, id, options) =>
        new CategoryAxis(ctx, id, new CategoryScale<string | object>(), options as NormalisedCategoryAxisOptions),
});
