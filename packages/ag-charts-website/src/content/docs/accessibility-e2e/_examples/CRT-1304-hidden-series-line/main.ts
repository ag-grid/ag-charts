import { AgCharts, AllCommunityModule, ModuleRegistry } from 'ag-charts-community';
import type { AgActiveChangeEvent, AgCartesianChartOptions } from 'ag-charts-community';

ModuleRegistry.registerModules([AllCommunityModule]);

type DataType = { day: string; first: number; second?: number };

let events: AgActiveChangeEvent<DataType, unknown>[] = [];

const options: AgCartesianChartOptions<DataType> = {
    container: document.getElementById('myChart'),
    data: [
        { day: 'Mon', first: 3 },
        { day: 'Tue', first: 5, second: 4 },
        { day: 'Wed', first: 2, second: 6 },
    ],
    series: [
        { type: 'line', xKey: 'day', yKey: 'first', yName: 'First' },
        { type: 'line', xKey: 'day', yKey: 'second', yName: 'Second' },
    ],
    axes: { x: { type: 'category' }, y: { type: 'number' } },
    listeners: {
        activeChange: (event) => {
            events.push(event);
        },
    },
};

const chart = AgCharts.create(options);

function popEvents() {
    const result = events;
    events = [];
    return result;
}

// For e2e testing:
(window as any).agE2E = { chart, popEvents };
