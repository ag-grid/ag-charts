import { AgCharts } from 'ag-charts-enterprise';
import type { AgCartesianChartOptions } from 'ag-charts-types';

import { getData } from './data';

// Bars in the default accent colour, so a focus ring in the accent colour would vanish against them.
const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    animation: { enabled: false },
    zoom: {
        buttons: { visible: 'always' },
    },
    axes: {
        y: { type: 'number', max: 100 },
    },
    data: getData(),
    series: [{ type: 'bar', xKey: 'period', yKey: 'value', fill: '#2196f3', strokeWidth: 0 }],
};

AgCharts.create(options);
