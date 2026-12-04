import { AgCartesianChartOptions, AgChartInstance, AgCharts } from 'ag-charts-community';
import {
    AreaSeriesModule,
    BarSeriesModule,
    CategoryAxisModule,
    LegendModule,
    LineSeriesModule,
    ModuleRegistry,
    NumberAxisModule,
} from 'ag-charts-community';

import { getData } from './data';

ModuleRegistry.registerModules([
    AreaSeriesModule,
    BarSeriesModule,
    CategoryAxisModule,
    LegendModule,
    LineSeriesModule,
    NumberAxisModule,
]);
const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    theme: 'ag-opal',
    title: {
        text: 'Sales by Channel',
    },
    subtitle: {
        text: 'Thousands of Units',
    },
    data: getData(),
    series: [
        {
            type: 'area',
            xKey: 'month',
            yKey: 'marketAverage',
            yName: 'Market Average',
        },
        {
            type: 'bar',
            xKey: 'month',
            yKey: 'online',
            yName: 'Online',
        },
        {
            type: 'bar',
            xKey: 'month',
            yKey: 'inStore',
            yName: 'In Store',
        },
        {
            type: 'line',
            xKey: 'month',
            yKey: 'target',
            yName: 'Target',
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
