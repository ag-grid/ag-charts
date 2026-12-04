import { AgChartInstance, AgChartOptions, AgCharts, LegendModule } from 'ag-charts-community';
import { DonutSeriesModule, ModuleRegistry } from 'ag-charts-community';

import { getData } from './data';

ModuleRegistry.registerModules([DonutSeriesModule, LegendModule]);
const options: AgChartOptions = {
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

const chart: AgChartInstance = AgCharts.create(options);

let labelsEnabled = true;

function toggleLabels() {
    labelsEnabled = !labelsEnabled;
    options.series = options.series?.map((series) => ({
        ...series,
        calloutLabel: { enabled: labelsEnabled },
        sectorLabel: { enabled: labelsEnabled },
    })) as typeof options.series;
    chart.update(options);
    document.getElementById('toggle-labels')?.setAttribute('aria-pressed', String(labelsEnabled));
}
