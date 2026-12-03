import {
    AgCartesianChartOptions,
    AgCharts,
    CrossLinesModule,
    LineSeriesModule,
    ModuleRegistry,
    NavigatorModule,
    NumberAxisModule,
    TimeAxisModule,
    ZoomModule,
} from 'ag-charts-enterprise';

import { getData } from './data';

ModuleRegistry.registerModules([
    CrossLinesModule,
    LineSeriesModule,
    NavigatorModule,
    NumberAxisModule,
    TimeAxisModule,
    ZoomModule,
]);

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
                        text: 'Price Increase',
                        placement: 'top',
                        reserveSpace: false,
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
    zoom: {
        enabled: true,
        autoScaling: {
            enabled: false,
        },
    },
    navigator: {
        enabled: true,
    },
    initialState: {
        zoom: {
            ratioX: {
                start: 0.25,
                end: 0.75,
            },
        },
    },
};

const chart = AgCharts.create(options);

function reserveSpaceChange(event: Event) {
    options.axes!.x!.crossLines![0].label!.reserveSpace = (event.target as HTMLInputElement).value === 'true';
    chart.update(options);
}
