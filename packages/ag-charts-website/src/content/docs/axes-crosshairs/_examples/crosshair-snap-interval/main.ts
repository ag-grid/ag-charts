import {
    AgCartesianChartOptions,
    AgCharts,
    AgNumberAxisOptions,
    AgTimeAxisOptions,
    ContextMenuModule,
    CrosshairModule,
    LineSeriesModule,
    ModuleRegistry,
    NumberAxisModule,
    TimeAxisModule,
} from 'ag-charts-enterprise';

import { getData } from './data';

ModuleRegistry.registerModules([
    ContextMenuModule,
    CrosshairModule,
    LineSeriesModule,
    NumberAxisModule,
    TimeAxisModule,
]);

const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    data: getData(),
    title: {
        text: 'Intraday Share Price',
    },
    series: [
        {
            type: 'line',
            xKey: 'date',
            yKey: 'price',
            yName: 'Price',
        },
    ],
    axes: {
        x: {
            type: 'time',
            crosshair: {
                enabled: true,
                snapInterval: { unit: 'minute', step: 15 },
                label: {
                    format: '%H:%M',
                },
            },
        },
        y: {
            type: 'number',
            crosshair: {
                enabled: true,
                snapInterval: 0.25,
            },
        },
    },
    tooltip: {
        enabled: false,
    },
    formatter: {
        y: ({ value }) => Number(value).toFixed(2),
    },
};

const chart = AgCharts.create(options);

function xSnapChange(event: Event) {
    const value = (event.target as HTMLInputElement).value;
    const crosshair = (options.axes!.x as AgTimeAxisOptions).crosshair!;
    crosshair.snap = value !== 'none';
    if (value === 'interval') {
        crosshair.snapInterval = { unit: 'minute', step: 15 };
    } else {
        delete crosshair.snapInterval;
    }
    chart.update(options);
}

function ySnapChange(event: Event) {
    const value = (event.target as HTMLInputElement).value;
    const crosshair = (options.axes!.y as AgNumberAxisOptions).crosshair!;
    crosshair.snap = value !== 'none';
    if (value === 'interval') {
        crosshair.snapInterval = 0.25;
    } else {
        delete crosshair.snapInterval;
    }
    chart.update(options);
}
