import {
    AgAnnotation,
    AgCartesianChartOptions,
    AgChartState,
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

const annotations: AgAnnotation[] = [
    { type: 'horizontal-line', value: { ratio: 0.5, offset: -20 }, text: { label: 'Anchored line' } },
    {
        type: 'note',
        x: { __type: 'date', value: '2024-04-24' },
        y: { ratio: 0.25 },
        text: 'Note with a marker label',
        marker: { shape: 'circle', size: 26, fill: 'seagreen', label: { text: 'A' } },
    },
    {
        type: 'event-marker',
        x: { __type: 'date', value: '2024-05-08' },
        marker: { label: { text: 'E' } },
        tooltip: { heading: 'Earnings', data: [{ label: 'EPS', value: '2.18' }] },
    },
];

const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    data: getData(),
    title: { text: 'Save and Restore' },
    series: [{ type: 'line', xKey: 'date', yKey: 'close', yName: 'Price' }],
    axes: {
        x: { type: 'time' },
        y: { type: 'number', min: 190, max: 220 },
    },
    zoom: { enabled: true },
    annotations: { enabled: true },
    initialState: {
        annotations,
    },
};

const chart = AgCharts.create(options);

let savedState: AgChartState = { version: '15.0.0', annotations };

function saveState() {
    savedState = chart.getState();
    console.log('Saved', savedState);
}

function clearAnnotations() {
    chart.setState({ ...chart.getState(), annotations: [] });
}

function restoreState() {
    chart.setState(savedState);
}

function restoreOlderNote() {
    chart.setState({
        version: '14.0.0',
        annotations: [
            {
                type: 'note',
                x: { __type: 'date', value: '2024-04-24' },
                y: 214.31,
                text: 'Saved before markers were added',
                fill: 'orange',
                stroke: 'black',
            },
        ],
    });
}
