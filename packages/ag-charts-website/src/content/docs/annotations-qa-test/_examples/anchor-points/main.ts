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
    title: { text: 'Anchor Points' },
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
                type: 'text',
                x: { offset: 20 },
                y: { offset: 40 },
                text: 'Top left corner',
            },
            {
                type: 'horizontal-line',
                value: { ratio: 0.5 },
                text: { label: '50% of the height' },
            },
            {
                type: 'arrow-up',
                x: { __type: 'date', value: '2024-04-17' },
                y: { ratio: 1, offset: -40 },
            },
            {
                type: 'comment',
                x: { __type: 'date', value: '2024-05-03' },
                y: 213.68,
                text: 'Follows the data',
            },
        ],
    },
};

const chart = AgCharts.create(options);

function zoomIn() {
    chart.setState({ ...chart.getState(), zoom: { ratioX: { start: 0.2, end: 0.8 } } });
}

function resetZoom() {
    chart.setState({ ...chart.getState(), zoom: { ratioX: { start: 0, end: 1 }, ratioY: { start: 0, end: 1 } } });
}

function setYAxisRange(min: number, max: number) {
    chart.updateDelta({ axes: { y: { min, max } } });
}
