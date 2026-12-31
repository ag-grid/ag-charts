import {
    AgAnnotation,
    AgCartesianChartOptions,
    AgCharts,
    AnnotationsModule,
    ChartToolbarModule,
    ContextMenuModule,
    CrosshairModule,
    LineSeriesModule,
    ModuleRegistry,
    NumberAxisModule,
    TimeAxisModule,
    ZoomModule,
} from 'ag-charts-enterprise';

import { getData } from './data';

ModuleRegistry.registerModules([
    AnnotationsModule,
    ChartToolbarModule,
    ContextMenuModule,
    CrosshairModule,
    LineSeriesModule,
    NumberAxisModule,
    TimeAxisModule,
    ZoomModule,
]);

function showCoordinates(annotations: AgAnnotation[] = []) {
    const lines = annotations.flatMap((annotation) =>
        annotation.type === 'horizontal-line'
            ? [`${annotation.text?.label}: ${JSON.stringify(annotation.value, roundNumber)}`]
            : []
    );
    document.getElementById('coordinates')!.textContent = lines.join(' | ');
}

function roundNumber(_key: string, value: unknown) {
    return typeof value === 'number' ? Math.round(value * 100) / 100 : value;
}

const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    data: getData(),
    title: { text: 'Moving Anchored Annotations' },
    series: [{ type: 'line', xKey: 'date', yKey: 'close', yName: 'Price' }],
    axes: {
        x: { type: 'time' },
        y: { type: 'number' },
    },
    zoom: { enabled: true },
    annotations: { enabled: true },
    listeners: {
        annotations: ({ annotations }) => showCoordinates(annotations),
    },
    initialState: {
        annotations: [
            { type: 'horizontal-line', value: { ratio: 0.8 }, text: { label: 'Ratio' } },
            { type: 'horizontal-line', value: { ratio: 0.5, offset: -40 }, text: { label: 'Ratio and Offset' } },
            { type: 'horizontal-line', value: { offset: 40 }, text: { label: 'Offset' } },
            { type: 'horizontal-line', value: 204, text: { label: 'Axis Value' } },
        ],
    },
};

AgCharts.create(options);
