import {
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

const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    data: getData(),
    title: { text: 'Note Markers' },
    series: [{ type: 'line', xKey: 'date', yKey: 'close', yName: 'Price' }],
    axes: {
        x: { type: 'time' },
        y: { type: 'number', min: 190, max: 220 },
    },
    zoom: { enabled: true },
    annotations: { enabled: true },
    initialState: {
        annotations: [
            {
                type: 'note',
                x: { __type: 'date', value: '2024-04-04' },
                y: 214.66,
                text: 'Default marker',
            },
            {
                type: 'note',
                x: { __type: 'date', value: '2024-04-10' },
                y: 199.98,
                text: 'Default shape with a label',
                marker: { label: { text: 'B' } },
            },
            {
                type: 'note',
                x: { __type: 'date', value: '2024-04-15' },
                y: 213.17,
                text: 'Circle with a label',
                marker: { shape: 'circle', size: 26, fill: 'seagreen', label: { text: 'A', color: 'white' } },
            },
            {
                type: 'note',
                x: { __type: 'date', value: '2024-04-24' },
                y: 214.31,
                text: 'Image fill',
                marker: {
                    shape: 'circle',
                    size: 36,
                    fill: {
                        type: 'image',
                        url: '${baseWWWUrl}/example-assets/docs-images/ag-grid-logomark.png',
                        fit: 'contain',
                    },
                    stroke: 'gray',
                    strokeWidth: 2,
                },
            },
            {
                type: 'note',
                x: { __type: 'date', value: '2024-05-03' },
                y: 213.68,
                text: 'Dashed stroke',
                marker: { shape: 'square', size: 24, fill: 'gold', stroke: 'black', lineDash: 'dash' },
            },
            {
                type: 'note',
                x: { __type: 'date', value: '2024-05-14' },
                y: 213.68,
                text: 'Pin',
                marker: { shape: 'pin', size: 32, fill: 'tomato' },
            },
        ],
    },
};

AgCharts.create(options);
