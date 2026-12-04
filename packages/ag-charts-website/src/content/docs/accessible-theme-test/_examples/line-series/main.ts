import { AgChartInstance, AgChartOptions, AgCharts, LegendModule } from 'ag-charts-community';
import { CategoryAxisModule, LineSeriesModule, ModuleRegistry, NumberAxisModule } from 'ag-charts-community';

import { getData } from './data';

ModuleRegistry.registerModules([CategoryAxisModule, LegendModule, LineSeriesModule, NumberAxisModule]);
const options: AgChartOptions = {
    container: document.getElementById('myChart'),
    theme: 'ag-opal',
    title: {
        text: 'Annual Fuel Expenditure',
    },
    data: getData(),
    series: [
        {
            type: 'line',
            xKey: 'quarter',
            yKey: 'petrol',
            yName: 'Petrol',
            marker: { enabled: true },
        },
        {
            type: 'line',
            xKey: 'quarter',
            yKey: 'diesel',
            yName: 'Diesel',
            marker: { enabled: true },
        },
    ],
};

const chart: AgChartInstance = AgCharts.create(options);

let labelsEnabled = false;

function toggleLabels() {
    labelsEnabled = !labelsEnabled;
    options.series = options.series?.map((series) => ({
        ...series,
        label: { enabled: labelsEnabled },
    })) as typeof options.series;
    chart.update(options);
    document.getElementById('toggle-labels')?.setAttribute('aria-pressed', String(labelsEnabled));
}
