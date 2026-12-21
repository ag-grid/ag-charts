import {
    AgCharts,
    AgPolarChartOptions,
    AngleNumberAxisModule,
    AnimationModule,
    ContextMenuModule,
    CrosshairModule,
    LegendModule,
    ModuleRegistry,
    RadialBarSeriesModule,
    RadiusCategoryAxisModule,
} from 'ag-charts-enterprise';

import { getData } from './data';

ModuleRegistry.registerModules([
    AnimationModule,
    CrosshairModule,
    LegendModule,
    RadialBarSeriesModule,
    AngleNumberAxisModule,
    RadiusCategoryAxisModule,
    ContextMenuModule,
]);
const options: AgPolarChartOptions = {
    container: document.getElementById('myChart'),
    theme: 'ag-opal',
    data: getData(),
    title: {
        text: 'Revenue by Product Category',
    },
    subtitle: {
        text: 'Millions USD',
    },
    series: [
        {
            type: 'radial-bar',
            radiusKey: 'quarter',
            angleKey: 'software',
            angleName: 'Software',
        },
        {
            type: 'radial-bar',
            radiusKey: 'quarter',
            angleKey: 'hardware',
            angleName: 'Hardware',
        },
        {
            type: 'radial-bar',
            radiusKey: 'quarter',
            angleKey: 'services',
            angleName: 'Services',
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
