import { AgCharts, AgStandaloneChartOptions, LegendModule } from 'ag-charts-community';
import { DonutSeriesModule, ModuleRegistry } from 'ag-charts-community';

import { getData } from './data';

ModuleRegistry.registerModules([DonutSeriesModule, LegendModule]);
const options: AgStandaloneChartOptions = {
    container: document.getElementById('myChart'),
    theme: 'ag-opal',
    data: getData(),
    title: {
        text: 'Portfolio Composition',
    },
    series: [
        {
            type: 'donut',
            calloutLabelKey: 'asset',
            sectorLabelKey: 'amount',
            sectorLabel: { enabled: true },
            angleKey: 'amount',
        },
    ],
};

const chart = AgCharts.create(options);

let labelsEnabled = true;

function toggleLabels() {
    labelsEnabled = !labelsEnabled;
    options.series?.forEach((series) =>
        Object.assign(series, {
            calloutLabel: { enabled: labelsEnabled },
            sectorLabel: { enabled: labelsEnabled },
        })
    );
    chart.update(options);
    document.getElementById('toggle-labels')?.setAttribute('aria-pressed', String(labelsEnabled));
}
