import { AgCharts } from 'ag-charts-enterprise';
import type { AgCartesianChartOptions } from 'ag-charts-types';

import { getData } from './data';

// The fill copies the default accent colour, so a focus ring in the accent colour would vanish against the bars.
const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    animation: { enabled: false },
    zoom: {
        enabled: true,
        buttons: { visible: 'always' },
    },
    axes: {
        y: { type: 'number', max: 100 },
    },
    data: getData(),
    series: [{ type: 'bar', xKey: 'period', yKey: 'value', fill: '#2196f3', strokeWidth: 0 }],
};

const chart = AgCharts.create(options);

// For e2e testing:
(window as any).agE2E = { chart, darkTheme: () => chart.updateDelta({ theme: 'ag-default-dark' }) };
