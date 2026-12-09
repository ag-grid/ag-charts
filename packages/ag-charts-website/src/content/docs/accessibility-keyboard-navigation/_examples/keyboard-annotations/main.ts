import {
    AgCartesianChartOptions,
    AgCharts,
    AnnotationsModule,
    CategoryAxisModule,
    LineSeriesModule,
    ModuleRegistry,
    NumberAxisModule,
} from 'ag-charts-enterprise';

import { getData } from './data';

ModuleRegistry.registerModules([AnnotationsModule, CategoryAxisModule, LineSeriesModule, NumberAxisModule]);

const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    title: {
        text: 'Monthly Sales Revenue',
    },
    data: getData(),
    series: [
        {
            type: 'line',
            xKey: 'month',
            yKey: 'revenue',
            yName: 'Revenue',
        },
    ],
    annotations: {
        enabled: true,
        optionsToolbar: {
            showActionButtons: true,
        },
    },
    initialState: {
        annotations: [
            {
                type: 'horizontal-line',
                value: 72,
            },
        ],
    },
};

AgCharts.create(options);
