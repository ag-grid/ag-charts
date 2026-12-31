import {
    AgArrowUpAnnotation,
    AgCartesianChartOptions,
    AgCharts,
    AnnotationsModule,
    ModuleRegistry,
    NumberAxisModule,
    ScatterSeriesModule,
} from 'ag-charts-enterprise';

import { getData } from './data';

ModuleRegistry.registerModules([AnnotationsModule, NumberAxisModule, ScatterSeriesModule]);

const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    data: getData(),
    title: { text: 'Arrow Anchored by Ratio and Offset' },
    series: [{ type: 'scatter', xKey: 'x', yKey: 'y' }],
    axes: {
        x: { type: 'number', min: 0, max: 100 },
        y: { type: 'number', min: 0, max: 100 },
    },
    annotations: { enabled: true, toolbar: { enabled: false } },
    initialState: {
        annotations: [
            {
                type: 'arrow-up',
                x: { ratio: 0.5, offset: 0 },
                y: { ratio: 0.5, offset: 0 },
                readOnly: true,
            },
        ],
    },
};

const chart = AgCharts.create(options);

function getSliderValue(id: string) {
    const { value } = document.getElementById(id) as HTMLInputElement;
    document.getElementById(`${id}Value`)!.textContent = value;
    return Number(value);
}

function updateArrow() {
    const arrow: AgArrowUpAnnotation = {
        type: 'arrow-up',
        x: { ratio: getSliderValue('xRatio'), offset: getSliderValue('xOffset') },
        y: { ratio: getSliderValue('yRatio'), offset: getSliderValue('yOffset') },
        readOnly: true,
    };
    chart.setState({ ...chart.getState(), annotations: [arrow] });
}
