import {
    AgCartesianChartOptions,
    AgCharts,
    AnimationModule,
    CategoryAxisModule,
    ContextMenuModule,
    CrosshairModule,
    LegendModule,
    LineSeriesModule,
    ModuleRegistry,
    NumberAxisModule,
} from 'ag-charts-enterprise';

import { getData } from './data';

ModuleRegistry.registerModules([
    AnimationModule,
    CategoryAxisModule,
    CrosshairModule,
    LegendModule,
    LineSeriesModule,
    NumberAxisModule,
    ContextMenuModule,
]);
const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    data: getData(),
    title: {
        text: `United Kingdom Population`,
    },
    series: [
        {
            type: 'line',
            yKey: 'population',
            xKey: 'year',
        },
    ],
    axes: {
        y: {
            type: 'number',
            crosshair: {
                enabled: true,
            },
        },
        x: {
            type: 'category',
            title: {
                text: 'Year',
            },
            crosshair: {
                enabled: true,
            },
        },
    },
    tooltip: {
        enabled: false,
    },
    formatter: {
        y: ({ value }) => {
            return `${Number(value).toLocaleString('en-GB', {
                notation: 'compact',
                maximumFractionDigits: 1,
            })}`;
        },
    },
};

const chart = AgCharts.create(options);

function xSnapChange(event: Event) {
    options.axes!.x!.crosshair!.snap = (event.target as HTMLInputElement).value === 'true';
    chart.update(options);
}

function ySnapChange(event: Event) {
    options.axes!.y!.crosshair!.snap = (event.target as HTMLInputElement).value === 'true';
    chart.update(options);
}
