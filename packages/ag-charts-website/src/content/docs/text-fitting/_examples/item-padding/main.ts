import {
    AgBarSeriesOptions,
    AgCartesianChartOptions,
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
    title: { text: 'Average Annual Rainfall (mm)' },
    data,
    series: [
        {
            type: 'bar',
            direction: 'horizontal',
            xKey: 'city',
            yKey: 'rainfall',
            width: 20,
            itemPadding: 2,
            label: {
                enabled: true,
                placement: 'inside-center',
                minimumFontSize: 8,
            },
        },
    ],
};

const chart = AgCharts.create(options);

function setItemPadding(event: Event) {
    const value = Number((event.target as HTMLInputElement).value);
    (options.series![0] as AgBarSeriesOptions<DataType>).itemPadding = value;
    document.getElementById('itemPaddingValue')!.textContent = String(value);
    chart.update(options);
}
