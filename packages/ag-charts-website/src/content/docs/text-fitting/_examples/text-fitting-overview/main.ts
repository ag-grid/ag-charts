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

/** inScope */
function seriesLabel() {
    return (options.series![0] as AgBarSeriesOptions<DataType>).label!;
}

/** inScope */
function axisLabel() {
    return (options.axes!.x as AgCategoryAxisOptions).label!;
}

function setWrap(enabled: boolean) {
    const wrapping = enabled ? 'on-space' : 'never';
    options.title!.wrapping = wrapping;
    seriesLabel().wrapping = wrapping;
    axisLabel().wrapping = wrapping;
    chart.update(options);
}

function setShrink(enabled: boolean) {
    options.title!.minimumFontSize = enabled ? 12 : undefined;
    seriesLabel().minimumFontSize = enabled ? 9 : undefined;
    axisLabel().minimumFontSize = enabled ? 9 : undefined;
    chart.update(options);
}

function setRotate(enabled: boolean) {
    seriesLabel().orientation = enabled ? ['horizontal', 'vertical'] : 'horizontal';
    axisLabel().rotation = enabled ? [0, 335] : 0;
    chart.update(options);
}

function setMove(enabled: boolean) {
    seriesLabel().placement = enabled ? ['inside-end', 'outside-end'] : 'inside-end';
    chart.update(options);
}

function setTruncate(enabled: boolean) {
    seriesLabel().truncate = enabled;
    axisLabel().truncate = enabled;
    chart.update(options);
}
