import { AgCharts, AgFinancialChartOptions, FinancialChartModule, ModuleRegistry } from 'ag-charts-enterprise';

import { getData } from './data';

ModuleRegistry.registerModules([FinancialChartModule]);

const options: AgFinancialChartOptions = {
    container: document.getElementById('myChart'),
    data: getData(),
    title: { text: 'Event Markers' },
    initialState: {
        annotations: [
            {
                type: 'event-marker',
                x: { __type: 'date', value: '2024-04-10' },
                marker: { label: { text: 'E' } },
                tooltip: {
                    heading: 'Earnings',
                    data: [
                        { label: 'EPS', value: '2.18' },
                        { label: 'Estimate', value: '2.05' },
                    ],
                },
            },
            {
                type: 'event-marker',
                x: { __type: 'date', value: '2024-04-24' },
                marker: { label: { text: 'D' }, fill: '#2b9a66' },
                tooltip: '<b>Dividend</b><br>0.25 per share',
            },
            {
                type: 'event-marker',
                x: { __type: 'date', value: '2024-05-08' },
                tooltip: 'Product launch',
            },
            {
                type: 'event-marker',
                x: { __type: 'date', value: '2024-05-08' },
                marker: { label: { text: 'P' } },
                tooltip: 'Press release on the same day, drawn over the launch',
            },
            {
                type: 'event-marker',
                x: { __type: 'date', value: '2024-05-16' },
                marker: { label: { text: 'S' }, shape: 'pin', fill: '#d14d41' },
                tooltip: { title: 'Stock split', data: [{ label: 'Ratio', value: '2:1' }] },
            },
            {
                type: 'event-marker',
                x: { __type: 'date', value: '2024-05-16' },
                y: { offset: 30 },
                marker: { label: { text: 'N' } },
                tooltip: 'News on the same day, raised above the split',
            },
        ],
    },
};

AgCharts.createFinancialChart(options);
