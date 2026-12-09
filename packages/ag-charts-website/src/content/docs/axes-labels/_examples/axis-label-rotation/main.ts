import {
    AgBarSeriesOptions,
    AgCartesianChartOptions,
    AgCategoryAxisOptions,
    AgCharts,
    BarSeriesModule,
    CategoryAxisModule,
    ModuleRegistry,
    NumberAxisModule,
} from 'ag-charts-community';

import { getData } from './data';

ModuleRegistry.registerModules([BarSeriesModule, CategoryAxisModule, NumberAxisModule]);

const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    data: getData(),
    series: [
        {
            type: 'bar',
            xKey: 'year',
            yKey: 'value',
        },
    ],
    axes: {
        x: {
            type: 'category',
            label: {
                rotation: [0, 335],
            },
        },
        y: {
            type: 'number',
        },
    },
};

const chart = AgCharts.create(options);

function setRotation(event: Event) {
    const value = (event.target as HTMLInputElement).value;
    const categoryAxis = options.axes!.x as AgCategoryAxisOptions;
    categoryAxis.label!.rotation = value === 'fallback' ? [0, 335] : Number(value);
    chart.update(options);
}

function setLabels(event: Event) {
    (options.series![0] as AgBarSeriesOptions).xKey = (event.target as HTMLInputElement).value;
    chart.update(options);
}

function setAlwaysShow(event: Event) {
    const categoryAxis = options.axes!.x as AgCategoryAxisOptions;
    categoryAxis.label!.collision = { alwaysShow: (event.target as HTMLInputElement).value === 'true' };
    chart.update(options);
}
