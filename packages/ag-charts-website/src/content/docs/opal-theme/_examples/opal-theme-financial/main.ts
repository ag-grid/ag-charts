import { AgCharts, AgFinancialChartOptions, FinancialChartModule, ModuleRegistry } from 'ag-charts-enterprise';

import { getData } from './data';

ModuleRegistry.registerModules([FinancialChartModule]);

const options: AgFinancialChartOptions = {
    container: document.getElementById('myChart'),
    theme: 'ag-opal-financial',
    loadGoogleFonts: true,
    data: getData(),
    title: { text: 'Acme Inc.' },
    navigator: true,
    volume: true,
};

const chart = AgCharts.createFinancialChart(options);

function themeChange(event: Event) {
    options.theme = (event.target as HTMLInputElement).value as AgFinancialChartOptions['theme'];
    chart.update(options);
}
