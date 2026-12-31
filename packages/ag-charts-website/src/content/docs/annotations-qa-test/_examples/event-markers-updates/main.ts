import {
    AgCartesianChartOptions,
    AgCharts,
    AgEventMarkerAnnotation,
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

const events: AgEventMarkerAnnotation[] = [
    {
        type: 'event-marker',
        x: { __type: 'date', value: '2024-04-10' },
        marker: { label: { text: 'E' } },
        tooltip: { heading: 'Earnings', data: [{ label: 'EPS', value: '2.18' }] },
    },
    {
        type: 'event-marker',
        x: { __type: 'date', value: '2024-04-17' },
        marker: { label: { text: 'N' } },
        tooltip: 'Supplier announcement',
    },
    {
        type: 'event-marker',
        x: { __type: 'date', value: '2024-04-26' },
        marker: { label: { text: 'N' } },
        tooltip: 'New chief executive',
    },
    {
        type: 'event-marker',
        x: { __type: 'date', value: '2024-05-13' },
        marker: { label: { text: 'E' } },
        tooltip: { heading: 'Earnings', data: [{ label: 'EPS', value: '2.31' }] },
    },
];

const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    data: getData(),
    title: { text: 'Showing and Hiding Events' },
    series: [{ type: 'line', xKey: 'date', yKey: 'close', yName: 'Price' }],
    axes: {
        x: { type: 'time' },
        y: { type: 'number' },
    },
    zoom: { enabled: true },
    annotations: { enabled: true },
    theme: {
        overrides: {
            common: {
                annotations: {
                    'event-marker': {
                        marker: { shape: 'square', size: 22, fill: 'rebeccapurple' },
                    },
                },
            },
        },
    },
    initialState: {
        annotations: events,
    },
};

const chart = AgCharts.create(options);

function showEvents(label: string) {
    const state = chart.getState();
    const annotations = state.annotations?.map((annotation) =>
        annotation.type === 'event-marker'
            ? { ...annotation, visible: label === 'all' || annotation.marker?.label?.text === label }
            : annotation
    );
    chart.setState({ ...state, annotations });
}
