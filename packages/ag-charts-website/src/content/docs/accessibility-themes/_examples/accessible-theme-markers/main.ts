import {
    AgCartesianChartOptions,
    AgCharts,
    CategoryAxisModule,
    LegendModule,
    LineSeriesModule,
    ModuleRegistry,
    NumberAxisModule,
} from 'ag-charts-community';

import { getData } from './data';

ModuleRegistry.registerModules([CategoryAxisModule, LegendModule, LineSeriesModule, NumberAxisModule]);

const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    theme: 'ag-accessible',
    loadGoogleFonts: true,
    title: {
        text: 'Annual Fuel Expenditure',
    },
    data: getData(),
    series: [
        { type: 'line', xKey: 'quarter', yKey: 'petrol', yName: 'Petrol', marker: { enabled: true } },
        { type: 'line', xKey: 'quarter', yKey: 'diesel', yName: 'Diesel', marker: { enabled: true } },
    ],
};

AgCharts.create(options);
