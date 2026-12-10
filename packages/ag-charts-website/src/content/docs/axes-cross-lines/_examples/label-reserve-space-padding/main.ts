import {
    AgCartesianChartOptions,
    AgCharts,
    CrossLinesModule,
    LineSeriesModule,
    ModuleRegistry,
    NumberAxisModule,
    TimeAxisModule,
} from 'ag-charts-community';

import { getData } from './data';

ModuleRegistry.registerModules([CrossLinesModule, LineSeriesModule, NumberAxisModule, TimeAxisModule]);

const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    data: getData(),
    title: {
        text: 'Monthly Revenue',
    },
    series: [
        {
            type: 'line',
            xKey: 'month',
            yKey: 'revenue',
            yName: 'Revenue',
        },
    ],
    axes: {
        x: {
            type: 'time',
            crossLines: [
                {
                    type: 'line',
                    value: new Date(2024, 9, 1),
                    label: {
                        enabled: true,
                        text: 'Price Increase',
                        placement: 'top',
                    },
                },
            ],
        },
        y: {
            type: 'number',
            title: {
                text: 'Revenue (£k)',
            },
        },
    },
    seriesArea: {
        padding: {
            top: 40,
        },
    },
};

const chart = AgCharts.create(options);

function labelChange(event: Event) {
    options.axes!.x!.crossLines![0].label!.enabled = (event.target as HTMLInputElement).value === 'true';
    chart.update(options);
}

function setPaddingTop(event: Event) {
    const value = Number((event.target as HTMLInputElement).value);
    document.getElementById('paddingValue')!.textContent = String(value);
    options.seriesArea!.padding = { top: value };
    chart.update(options);
}
