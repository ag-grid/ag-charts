import {
    AgCartesianChartOptions,
    AgCharts,
    AreaSeriesModule,
    LegendModule,
    ModuleRegistry,
    NavigatorModule,
    NumberAxisModule,
    UnitTimeAxisModule,
    ZoomModule,
} from 'ag-charts-enterprise';

import { getData } from './data';

ModuleRegistry.registerModules([
    AreaSeriesModule,
    LegendModule,
    NavigatorModule,
    NumberAxisModule,
    UnitTimeAxisModule,
    ZoomModule,
]);

const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    theme: 'ag-accessible',
    loadGoogleFonts: true,
    title: {
        text: 'Monthly Visitors to Tate Galleries',
    },
    data: getData(),
    series: [
        { type: 'area', xKey: 'date', yKey: 'Tate Modern', yName: 'Tate Modern', stacked: true },
        { type: 'area', xKey: 'date', yKey: 'Tate Britain', yName: 'Tate Britain', stacked: true },
        { type: 'area', xKey: 'date', yKey: 'Tate Liverpool', yName: 'Tate Liverpool', stacked: true },
        { type: 'area', xKey: 'date', yKey: 'Tate St Ives', yName: 'Tate St Ives', stacked: true },
    ],
    axes: {
        x: {
            type: 'unit-time',
        },
        y: {
            type: 'number',
            label: {
                formatter: (params) => params.value / 1000 + 'k',
            },
        },
    },
    zoom: {
        enabled: true,
    },
    navigator: {
        enabled: true,
    },
};

const chart = AgCharts.create(options);

function themeChange(event: Event) {
    options.theme = (event.target as HTMLInputElement).value as AgCartesianChartOptions['theme'];
    chart.update(options);
}
