import {
    type AxisModuleDefinition,
    type DynamicContext,
    type NormalisedGroupedCategoryAxisOptions,
    type WithoutCrossLineOptions,
    cartesianAxisThemeOptionsDefs,
    commonAxisThemeTemplate,
    groupedCategoryAxisOptionsDefs,
    mergeDefaults,
    titleAxisThemeTemplate,
} from 'ag-charts-core';
import type { AgGroupedCategoryAxisOptions } from 'ag-charts-types';

import { GroupedCategoryAxis } from '../../chart/axis/groupedCategoryAxis';
import { CartesianChartModule } from '../../chart/cartesianChartModule';
import { VERSION } from '../../version';
import type { ChartRegistry } from '../moduleContext';
import { communityModule } from '../moduleIdentity';

export const GroupedCategoryAxisModule: AxisModuleDefinition<
    WithoutCrossLineOptions<AgGroupedCategoryAxisOptions>,
    GroupedCategoryAxis
> = /* #__PURE__ */ communityModule({
    type: 'axis',
    name: 'grouped-category',
    chartType: 'cartesian',
    version: VERSION,
    dependencies: [CartesianChartModule],

    options: groupedCategoryAxisOptionsDefs,

    themeOptions: /* #__PURE__ */ cartesianAxisThemeOptionsDefs(groupedCategoryAxisOptionsDefs),
    themeTemplate: mergeDefaults(
        {
            tick: { enabled: true, stroke: { $ref: 'groupedCategoryLineColor' } },
            label: {
                spacing: 10,
                rotation: {
                    $if: [
                        {
                            $or: [
                                { $eq: [{ $path: '../position' }, 'left'] },
                                { $eq: [{ $path: '../position' }, 'right'] },
                            ],
                        },
                        0,
                        270,
                    ],
                },
                wrapping: 'on-space',
                truncate: true,
                collision: { threshold: 0 },
            },
            maxThicknessRatio: 0.5,
            spacing: 15,
            paddingInner: 0.4,
            groupPaddingInner: 0.2,
        },
        titleAxisThemeTemplate,
        commonAxisThemeTemplate
    ),

    create: (ctx: DynamicContext<ChartRegistry>, id, options) =>
        new GroupedCategoryAxis(ctx, id, options as NormalisedGroupedCategoryAxisOptions),
});
