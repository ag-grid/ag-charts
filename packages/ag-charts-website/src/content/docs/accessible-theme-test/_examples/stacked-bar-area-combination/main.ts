import { AgCartesianChartOptions, AgChartInstance, AgCharts } from 'ag-charts-community';
import {
    AreaSeriesModule,
    BarSeriesModule,
    CategoryAxisModule,
    LegendModule,
    ModuleRegistry,
    NumberAxisModule,
} from 'ag-charts-community';

import { getData } from './data';

ModuleRegistry.registerModules([AreaSeriesModule, BarSeriesModule, CategoryAxisModule, LegendModule, NumberAxisModule]);
const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    theme: 'ag-opal',
    title: {
        text: 'Revenue by Region',
    },
    subtitle: {
        text: 'Millions USD',
    },
    data: getData(),
    series: [
        {
            type: 'area',
            xKey: 'quarter',
            yKey: 'target',
            yName: 'Target',
        },
        {
            type: 'bar',
            xKey: 'quarter',
            yKey: 'europe',
            yName: 'Europe',
            stacked: true,
        },
        {
            type: 'bar',
            xKey: 'quarter',
            yKey: 'americas',
            yName: 'Americas',
            stacked: true,
        },
        {
            type: 'bar',
            xKey: 'quarter',
            yKey: 'asia',
            yName: 'Asia',
            stacked: true,
        },
    ],
    axes: {
        x: {
            type: 'category',
        },
        y: {
            type: 'number',
        },
    },
};

const chart: AgChartInstance = AgCharts.create(options);

let labelsEnabled = false;

function toggleLabels() {
    labelsEnabled = !labelsEnabled;
    options.series = options.series?.map((series) => ({
        ...series,
        label: { enabled: labelsEnabled },
    })) as typeof options.series;
    chart.update(options);
    document.getElementById('toggle-labels')?.setAttribute('aria-pressed', String(labelsEnabled));
}
