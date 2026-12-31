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
                marker: { fill: 'seagreen', label: { text: 'D' } },
                tooltip: '<b>Dividend</b><br>0.25 per share',
            },
            {
                type: 'event-marker',
                x: { __type: 'date', value: '2024-05-08' },
                tooltip: 'Product launch',
            },
            {
                type: 'event-marker',
                x: { __type: 'date', value: '2024-05-16' },
                marker: { shape: 'pin', size: 28, fill: 'tomato', label: { text: 'S' } },
                tooltip: { title: 'Stock split', data: [{ label: 'Ratio', value: '2:1' }] },
            },
            {
                type: 'event-marker',
                x: { __type: 'date', value: '2024-05-16' },
                y: { ratio: 1, offset: -40 },
                marker: { label: { text: 'N' } },
                tooltip:
                    '<iframe src="/charts/whats-new/" title="What is new in AG Charts" width="400" height="280" style="border: 0"></iframe>',
            },
        ],
    },
};

AgCharts.createFinancialChart(options);
