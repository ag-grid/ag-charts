import { AgCharts, AllCommunityModule, ModuleRegistry } from 'ag-charts-community';
import type { AgActiveChangeEvent, AgStandaloneChartOptions } from 'ag-charts-community';

ModuleRegistry.registerModules([AllCommunityModule]);

type DataType = { mode: string; count: number };

let events: AgActiveChangeEvent<DataType, unknown>[] = [];

const options: AgStandaloneChartOptions<DataType> = {
    container: document.getElementById('myChart'),
    data: [
        { mode: 'Bus', count: 3 },
        { mode: 'Train', count: 5 },
        { mode: 'Tram', count: 2 },
    ],
    series: [{ type: 'pie', angleKey: 'count', legendItemKey: 'mode' }],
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
