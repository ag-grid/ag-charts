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

import { DataType, data } from './data';

ModuleRegistry.registerModules([BarSeriesModule, CategoryAxisModule, NumberAxisModule]);

const options: AgCartesianChartOptions<DataType> = {
    container: document.getElementById('myChart'),
    title: {
        text: 'Online Sales by Product Category, January to June 2025, With Percentage Change Against the Same Period Last Year',
        wrapping: 'on-space',
        minimumFontSize: 12,
    },
    data,
    series: [
        {
            type: 'bar',
            xKey: 'category',
            yKey: 'sales',
            label: {
                enabled: true,
                formatter: ({ datum }) => `£${datum.sales}k (${datum.change > 0 ? '+' : ''}${datum.change}%)`,
                placement: ['inside-end', 'outside-end'],
                orientation: ['horizontal', 'vertical'],
                wrapping: 'on-space',
                minimumFontSize: 9,
                truncate: true,
            },
        },
    ],
    axes: {
        x: {
            type: 'category',
            label: {
                rotation: [0, 335],
                wrapping: 'on-space',
                minimumFontSize: 9,
                truncate: true,
                maxWidth: 130,
                maxHeight: 20,
            },
        },
        y: { type: 'number', title: { text: 'Sales (£k)' } },
    },
};

const chart = AgCharts.create(options);

function setWrap(enabled: boolean) {
    const wrapping = enabled ? 'on-space' : 'never';
    const series = options.series![0] as AgBarSeriesOptions<DataType>;
    const xAxis = options.axes!.x as AgCategoryAxisOptions;
    options.title!.wrapping = wrapping;
    series.label!.wrapping = wrapping;
    xAxis.label!.wrapping = wrapping;
    chart.update(options);
}

function setShrink(enabled: boolean) {
    const series = options.series![0] as AgBarSeriesOptions<DataType>;
    const xAxis = options.axes!.x as AgCategoryAxisOptions;
    options.title!.minimumFontSize = enabled ? 12 : undefined;
    series.label!.minimumFontSize = enabled ? 9 : undefined;
    xAxis.label!.minimumFontSize = enabled ? 9 : undefined;
    chart.update(options);
}

function setRotate(enabled: boolean) {
    const series = options.series![0] as AgBarSeriesOptions<DataType>;
    const xAxis = options.axes!.x as AgCategoryAxisOptions;
    series.label!.orientation = enabled ? ['horizontal', 'vertical'] : 'horizontal';
    xAxis.label!.rotation = enabled ? [0, 335] : 0;
    chart.update(options);
}

function setMove(enabled: boolean) {
    const series = options.series![0] as AgBarSeriesOptions<DataType>;
    series.label!.placement = enabled ? ['inside-end', 'outside-end'] : 'inside-end';
    chart.update(options);
}

function setTruncate(enabled: boolean) {
    const series = options.series![0] as AgBarSeriesOptions<DataType>;
    const xAxis = options.axes!.x as AgCategoryAxisOptions;
    series.label!.truncate = enabled;
    xAxis.label!.truncate = enabled;
    chart.update(options);
}
