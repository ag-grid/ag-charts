import { AgBubbleSeriesOptions, AgCartesianChartOptions, AgCharts, LegendModule } from 'ag-charts-community';
import { BubbleSeriesModule, ModuleRegistry, NumberAxisModule } from 'ag-charts-community';

import { DataType, data } from './data';

ModuleRegistry.registerModules([BubbleSeriesModule, LegendModule, NumberAxisModule]);

const options: AgCartesianChartOptions<DataType> = {
    container: document.getElementById('myChart'),
    title: { text: 'Weather Station Readings' },
    data,
    series: [
        {
            type: 'bubble',
            xKey: 'temperature',
            yKey: 'humidity',
            sizeKey: 'windSpeed',
            labelKey: 'station',
            label: {
                enabled: true,
                border: {
                    enabled: true,
                    stroke: { ref: 'foregroundColor', mix: 0.5, onto: 'backgroundColor' },
                    strokeWidth: 2,
                },
                collision: {
                    threshold: 4,
                    alwaysShow: false,
                    collideWith: { markers: false, labels: false },
                },
            },
        },
    ],
    axes: {
        x: { type: 'number', title: { text: 'Temperature (°C)' } },
        y: { type: 'number', title: { text: 'Humidity (%)' } },
    },
};

const chart = AgCharts.create(options);

function setThreshold(event: Event) {
    const value = Number((event.target as HTMLInputElement).value);
    document.getElementById('thresholdValue')!.textContent = String(value);
    (options.series![0] as AgBubbleSeriesOptions<DataType>).label!.collision!.threshold = value;
    chart.update(options);
}

function setAlwaysShow(value: string) {
    const alwaysShow = value === 'show';
    (options.series![0] as AgBubbleSeriesOptions<DataType>).label!.collision!.alwaysShow = alwaysShow;
    chart.update(options);
    (document.getElementById('thresholdGroup') as HTMLFieldSetElement).disabled = alwaysShow;
}

function setCollideWith(value: string) {
    (options.series![0] as AgBubbleSeriesOptions<DataType>).label!.collision!.collideWith = {
        markers: value === 'markers',
        labels: value === 'labels',
    };
    chart.update(options);
}
