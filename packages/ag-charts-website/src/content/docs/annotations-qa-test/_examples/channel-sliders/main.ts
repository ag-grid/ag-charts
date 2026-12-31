import {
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
    title: { text: 'Channel Points' },
    series: [{ type: 'scatter', xKey: 'x', yKey: 'y' }],
    axes: {
        x: { type: 'number', min: 0, max: 100 },
        y: { type: 'number', min: 0, max: 100 },
    },
    annotations: { enabled: true, toolbar: { enabled: false } },
    initialState: {
        annotations: [
            // The cast is needed because the types only allow axis values for channel points.
            {
                type: 'disjoint-channel',
                start: { x: { ratio: 0.2, offset: 0 }, y: { ratio: 0.5, offset: 0 } },
                end: { x: { ratio: 0.8, offset: 0 }, y: { ratio: 0.1, offset: 0 } },
                startHeight: 20,
                endHeight: 40,
                readOnly: true,
            } as any,
        ],
    },
};

const chart = AgCharts.create(options);

function getSliderValue(id: string) {
    const { value } = document.getElementById(id) as HTMLInputElement;
    document.getElementById(`${id}Value`)!.textContent = value;
    return Number(value);
}

function getPosition(id: string) {
    return { ratio: getSliderValue(`${id}Ratio`), offset: getSliderValue(`${id}Offset`) };
}

function updateChannel() {
    const channel: any = {
        type: 'disjoint-channel',
        start: { x: getPosition('startX'), y: getPosition('startY') },
        end: { x: getPosition('endX'), y: getPosition('endY') },
        startHeight: getSliderValue('startHeight'),
        endHeight: getSliderValue('endHeight'),
        readOnly: true,
    };
    chart.setState({ ...chart.getState(), annotations: [channel] });
    const count = chart.getState().annotations?.length ?? 0;
    document.getElementById('annotationCount')!.textContent = `Annotations in getState(): ${count}`;
}
