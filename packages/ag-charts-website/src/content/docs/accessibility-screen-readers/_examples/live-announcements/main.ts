import {
    AgCartesianChartOptions,
    AgCharts,
    BarSeriesModule,
    CategoryAxisModule,
    LegendModule,
    ModuleRegistry,
    NumberAxisModule,
} from 'ag-charts-community';

import { getData } from './data';

ModuleRegistry.registerModules([BarSeriesModule, CategoryAxisModule, LegendModule, NumberAxisModule]);

const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    title: {
        text: 'Fuel Expenditure by Quarter',
    },
    data: getData(),
    series: [
        { type: 'bar', id: 'Petrol', xKey: 'quarter', yKey: 'petrol', yName: 'Petrol' },
        { type: 'bar', id: 'Diesel', xKey: 'quarter', yKey: 'diesel', yName: 'Diesel' },
        { type: 'bar', id: 'Electric', xKey: 'quarter', yKey: 'electric', yName: 'Electric' },
    ],
    listeners: {
        seriesVisibilityChange: (event) => {
            const status = document.getElementById('status');
            if (status) {
                status.textContent = `${event.seriesId} series ${event.visible ? 'shown' : 'hidden'}`;
            }
        },
    },
};

AgCharts.create(options);
