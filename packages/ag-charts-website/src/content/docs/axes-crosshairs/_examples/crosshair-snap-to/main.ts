import {
    AgBoxPlotSeriesOptions,
    AgCartesianChartOptions,
    AgCharts,
    AnimationModule,
    BoxPlotSeriesModule,
    CategoryAxisModule,
    ContextMenuModule,
    CrosshairModule,
    LegendModule,
    ModuleRegistry,
    NumberAxisModule,
} from 'ag-charts-enterprise';

import { getData } from './data';

ModuleRegistry.registerModules([
    AnimationModule,
    BoxPlotSeriesModule,
    CategoryAxisModule,
    CrosshairModule,
    LegendModule,
    NumberAxisModule,
    ContextMenuModule,
]);

const series: AgBoxPlotSeriesOptions = {
    type: 'box-plot',
    yName: 'Delivery time',
    xKey: 'region',
    minKey: 'min',
    q1Key: 'q1',
    medianKey: 'median',
    q3Key: 'q3',
    maxKey: 'max',
};

const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    title: {
        text: 'Delivery Times by Region',
    },
    data: getData(),
    series: [series],
    axes: {
        x: {
            type: 'category',
        },
        y: {
            type: 'number',
            title: {
                text: 'Hours',
            },
            crosshair: {
                enabled: true,
                snap: true,
            },
        },
    },
    tooltip: {
        enabled: false,
    },
};

const chart = AgCharts.create(options);

function snapToChange(event: Event) {
    const value = (event.target as HTMLInputElement).value;
    const series = options.series![0] as AgBoxPlotSeriesOptions;
    if (value === 'quartiles') {
        series.crosshairSnapTo = ['q1', 'q3'];
    } else if (value === 'median') {
        series.crosshairSnapTo = ['median'];
    } else {
        delete series.crosshairSnapTo;
    }
    chart.update(options);
}

function snapModeChange(event: Event) {
    const series = options.series![0] as AgBoxPlotSeriesOptions;
    series.crosshairSnapMode = (event.target as HTMLInputElement).value as 'all' | 'nearest';
    chart.update(options);
}
