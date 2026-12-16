import { AgCartesianChartOptions, AgCharts, LegendModule } from 'ag-charts-community';
import {
    BarSeriesModule,
    CategoryAxisModule,
    LineSeriesModule,
    ModuleRegistry,
    NumberAxisModule,
} from 'ag-charts-community';

import { getData } from './data';

ModuleRegistry.registerModules([BarSeriesModule, CategoryAxisModule, LegendModule, LineSeriesModule, NumberAxisModule]);

const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    title: {
        text: 'Revenue against Target',
    },
    data: getData(),
    series: [
        {
            type: 'bar',
            xKey: 'quarter',
            yKey: 'revenue',
            yName: 'Revenue',
            fill: '#d6e6ff',
            stroke: '#1d4ed8',
            strokeWidth: 4,
        },
        {
            type: 'line',
            xKey: 'quarter',
            yKey: 'target',
            yName: 'Target',
            strokeWidth: 4,
        },
    ],
    axes: {
        x: {
            type: 'category',
            line: {
                enabled: true,
                stroke: '#e8590c',
                strokeWidth: 4,
            },
        },
        y: {
            type: 'number',
            line: {
                enabled: true,
                stroke: '#e8590c',
                strokeWidth: 4,
            },
        },
    },
    legend: {
        position: 'bottom',
        border: {
            enabled: true,
            stroke: '#2f9e44',
            strokeWidth: 3,
        },
    },
};

AgCharts.create(options);
