import { AgCartesianChartOptions, AgCharts, AgScatterSeriesOptions, LegendModule } from 'ag-charts-community';
import { ModuleRegistry, NumberAxisModule, ScatterSeriesModule } from 'ag-charts-community';

import { femaleHeightWeight, maleHeightWeight } from './height-weight-data';

ModuleRegistry.registerModules([LegendModule, NumberAxisModule, ScatterSeriesModule]);
const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    title: {
        text: 'Weight vs Height',
    },
    subtitle: {
        text: 'With Name Labels',
    },
    series: [
        {
            type: 'scatter',
            title: 'Male',
            data: maleHeightWeight,
            xKey: 'height',
            xName: 'Height',
            yKey: 'weight',
            yName: 'Weight',
            labelKey: 'name',
            labelName: 'Name',
            shape: 'square',
            fill: '#e36f6ab5',
            stroke: '#9f4e4a',
            label: { enabled: true },
        },
        {
            type: 'scatter',
            title: 'Female',
            data: femaleHeightWeight,
            xKey: 'height',
            xName: 'Height',
            yKey: 'weight',
            yName: 'Weight',
            labelKey: 'name',
            labelName: 'Name',
            fill: '#7b91deb5',
            stroke: '#56659b',
            label: { enabled: true },
        },
    ],
    axes: {
        x: {
            type: 'number',
            title: {
                text: 'Height',
            },
            label: {
                formatter: (params) => {
                    return params.value + 'cm';
                },
            },
        },
        y: {
            type: 'number',
            title: {
                text: 'Weight',
            },
            label: {
                formatter: (params) => {
                    return params.value + 'kg';
                },
            },
        },
    },
};

const chart = AgCharts.create(options);

function updateFontSize(event: any) {
    var value = +event.target.value;

    (options.series![0] as AgScatterSeriesOptions).label!.fontSize = value;
    (options.series![1] as AgScatterSeriesOptions).label!.fontSize = value;
    chart.update(options);

    document.getElementById('fontSizeSliderValue')!.innerHTML = String(value);
}

function updateMarkerSize(event: any) {
    var value = +event.target.value;

    (options.series![0] as AgScatterSeriesOptions).size = value;
    (options.series![1] as AgScatterSeriesOptions).size = value;
    chart.update(options);

    document.getElementById('markerSizeSliderValue')!.innerHTML = String(value);
}
