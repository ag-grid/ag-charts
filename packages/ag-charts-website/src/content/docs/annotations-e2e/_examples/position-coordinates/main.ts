import { AgCharts } from 'ag-charts-enterprise';
import type { AgCartesianChartOptions } from 'ag-charts-types';

import { getData } from './data';

const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    animation: { enabled: false },
    data: getData(),
    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
    axes: {
        x: { type: 'number', position: 'bottom', min: 0, max: 100, nice: false },
        y: { type: 'number', position: 'left', min: 0, max: 100, nice: false },
    },
    annotations: { enabled: true },
    initialState: {
        annotations: [
            {
                type: 'line',
                start: { x: 25, y: { ratio: 0.25, offset: 10 } },
                end: { x: { ratio: 0.75, offset: -10 }, y: 75 },
            },
        ],
    },
};

AgCharts.create(options);
