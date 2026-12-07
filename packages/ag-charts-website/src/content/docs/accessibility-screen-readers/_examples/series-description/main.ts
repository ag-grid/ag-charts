import {
    AgCartesianChartOptions,
    AgCharts,
    CategoryAxisModule,
    LegendModule,
    LineSeriesModule,
    ModuleRegistry,
    NumberAxisModule,
} from 'ag-charts-community';

import { getData } from './data';

ModuleRegistry.registerModules([CategoryAxisModule, LegendModule, LineSeriesModule, NumberAxisModule]);

const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    title: {
        text: 'Fuel Expenditure by Quarter',
    },
    data: getData(),
    series: [
        {
            type: 'line',
            xKey: 'quarter',
            yKey: 'petrol',
            yName: 'Petrol',
            ariaDescription: 'Spending on petrol, in thousands of pounds, doubling over the year',
        },
        {
            type: 'line',
            xKey: 'quarter',
            yKey: 'diesel',
            yName: 'Diesel',
            ariaDescription: 'Spending on diesel, in thousands of pounds, doubling over the year',
        },
        {
            type: 'line',
            xKey: 'quarter',
            yKey: 'electric',
            yName: 'Electric',
            ariaDescription: 'Spending on electric charging, in thousands of pounds, quadrupling over the year',
        },
    ],
    axes: {
        x: { type: 'category' },
        y: { type: 'number', title: { text: '£ thousands' } },
    },
};

AgCharts.create(options);
