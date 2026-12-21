import { AgCartesianChartOptions, AgCartesianSeriesOptions, AgCharts } from 'ag-charts-community';
import {
    BarSeriesModule,
    CategoryAxisModule,
    LegendModule,
    LineSeriesModule,
    ModuleRegistry,
    NumberAxisModule,
} from 'ag-charts-community';

import { getData } from './data';

ModuleRegistry.registerModules([BarSeriesModule, CategoryAxisModule, LegendModule, LineSeriesModule, NumberAxisModule]);

function getSeries(solid: boolean): AgCartesianSeriesOptions[] {
    return [
        {
            type: 'bar',
            xKey: 'month',
            yKey: 'sales',
            yName: 'Sales',
        },
        {
            type: 'line',
            xKey: 'month',
            yKey: 'target',
            yName: 'Target',
            marker: {
                size: 18,
                strokeWidth: 2,
                fill: solid ? { type: 'solid' } : undefined,
            },
        },
    ];
}

const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    title: {
        text: 'Sales vs Target',
    },
    data: getData(),
    theme: {
        palette: {
            fills: [
                { type: 'pattern', pattern: 'forward-slanted-lines', stroke: '#2b5c95' },
                { type: 'pattern', pattern: 'crosshatch', stroke: '#c84164' },
            ],
            strokes: ['#2b5c95', '#c84164'],
        },
    },
    series: getSeries(false),
    axes: {
        x: { type: 'category' },
        y: { type: 'number' },
    },
};

const chart = AgCharts.create(options);

function toggleSolid(solid: boolean) {
    options.series = getSeries(solid);
    chart.update(options);
}
