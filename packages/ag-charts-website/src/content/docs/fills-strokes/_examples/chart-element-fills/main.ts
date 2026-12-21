import {
    AgCartesianChartOptions,
    AgCharts,
    BarSeriesModule,
    CategoryAxisModule,
    CrossLinesModule,
    LegendModule,
    ModuleRegistry,
    NumberAxisModule,
} from 'ag-charts-community';

import { getData } from './data';

ModuleRegistry.registerModules([BarSeriesModule, CategoryAxisModule, CrossLinesModule, LegendModule, NumberAxisModule]);

const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    data: getData(),
    title: {
        text: 'Average Monthly Temperature',
        color: '#ffffff',
        fill: {
            type: 'gradient',
            colorStops: [{ color: '#1e3a5f' }, { color: '#2c79d5' }],
        },
        cornerRadius: 8,
        padding: { top: 6, right: 16, bottom: 6, left: 16 },
    },
    subtitle: {
        text: 'London vs Madrid, °C',
        fill: {
            type: 'pattern',
            pattern: 'forward-slanted-lines',
            stroke: '#2c79d5',
            strokeOpacity: 0.25,
            backgroundFill: '#2c79d5',
            backgroundFillOpacity: 0.1,
        },
        border: {
            enabled: true,
            stroke: '#2c79d5',
            strokeOpacity: 0.5,
        },
        cornerRadius: 12,
        padding: { top: 4, right: 10, bottom: 4, left: 10 },
    },
    legend: {
        position: 'bottom',
        fill: '#2c79d5',
        fillOpacity: 0.1,
        border: {
            enabled: true,
            stroke: '#2c79d5',
            strokeWidth: 2,
        },
        cornerRadius: 6,
        padding: 8,
    },
    series: [
        {
            type: 'bar',
            xKey: 'month',
            yKey: 'london',
            yName: 'London',
            fill: {
                type: 'gradient',
                colorStops: [{ color: '#70c1ff' }, { color: '#2c79d5' }],
            },
            stroke: '#2c79d5',
            strokeWidth: 1,
        },
        {
            type: 'bar',
            xKey: 'month',
            yKey: 'madrid',
            yName: 'Madrid',
            fill: {
                type: 'pattern',
                pattern: 'forward-slanted-lines',
                stroke: '#e8590c',
                strokeWidth: 2,
                backgroundFill: '#e8590c',
                backgroundFillOpacity: 0.15,
            },
            stroke: '#e8590c',
            strokeWidth: 1,
        },
    ],
    axes: {
        x: {
            type: 'category',
            line: {
                enabled: true,
                stroke: '#2c79d5',
                strokeWidth: 2,
            },
            label: {
                fill: '#2c79d5',
                fillOpacity: 0.15,
                cornerRadius: 10,
                padding: { top: 2, right: 6, bottom: 2, left: 6 },
            },
        },
        y: {
            type: 'number',
            crossLines: [
                {
                    type: 'line',
                    value: 20,
                    stroke: '#d9534f',
                    strokeWidth: 2,
                    lineDash: 'dash',
                    label: {
                        text: '20°C',
                        placement: 'top-left',
                        color: '#ffffff',
                        fill: '#d9534f',
                        cornerRadius: 4,
                        padding: { top: 2, right: 6, bottom: 2, left: 6 },
                    },
                },
            ],
        },
    },
};

AgCharts.create(options);
