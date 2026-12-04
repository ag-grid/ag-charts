import {
    AgCharts,
    AgPolarChartOptions,
    AngleCategoryAxisModule,
    AnimationModule,
    ContextMenuModule,
    CrosshairModule,
    LegendModule,
    ModuleRegistry,
    RadarAreaSeriesModule,
    RadiusNumberAxisModule,
} from 'ag-charts-enterprise';

import { getData } from './data';

ModuleRegistry.registerModules([
    AnimationModule,
    CrosshairModule,
    LegendModule,
    RadarAreaSeriesModule,
    AngleCategoryAxisModule,
    RadiusNumberAxisModule,
    ContextMenuModule,
]);
const options: AgPolarChartOptions = {
    container: document.getElementById('myChart'),
    theme: 'ag-opal',
    data: getData(),
    title: {
        text: 'KPIs by Department',
    },
    series: [
        {
            type: 'radar-area',
            angleKey: 'department',
            radiusKey: 'quality',
            radiusName: 'Quality',
        },
        {
            type: 'radar-area',
            angleKey: 'department',
            radiusKey: 'efficiency',
            radiusName: 'Efficiency',
        },
        {
            type: 'radar-area',
            angleKey: 'department',
            radiusKey: 'satisfaction',
            radiusName: 'Satisfaction',
        },
    ],
};

const chart = AgCharts.create(options);

let labelsEnabled = false;

function toggleLabels() {
    labelsEnabled = !labelsEnabled;
    options.series?.forEach((series) =>
        Object.assign(series, {
            label: { enabled: labelsEnabled },
        })
    );
    chart.update(options);
    document.getElementById('toggle-labels')?.setAttribute('aria-pressed', String(labelsEnabled));
}
