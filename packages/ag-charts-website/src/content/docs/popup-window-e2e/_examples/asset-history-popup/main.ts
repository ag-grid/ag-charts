// @ag-skip-fws
import {
    AgChartInstance,
    AgChartOptions,
    AgCharts,
    AgFinancialChartOptions,
    FinancialChartModule,
    LegendModule,
    ModuleRegistry,
    PieSeriesModule,
} from 'ag-charts-enterprise';

import { Holding, getHoldings, getPriceHistory } from './data';

ModuleRegistry.registerModules([FinancialChartModule, LegendModule, PieSeriesModule]);

const popupStatus = document.getElementById('popupStatus')!;

let historyWindow: Window | undefined;
let historyChart: AgChartInstance<AgFinancialChartOptions> | undefined;

/**
 * Charts the holding's history in a separate window, reusing it while it is open. The chart is created by this page's
 * AG Charts, so its container lives in a different document from the one the library was loaded in.
 */
function showPriceHistory(holding: Holding) {
    if (historyWindow != null && historyChart != null && !historyWindow.closed) {
        historyWindow.document.title = `${holding.asset} price history`;
        historyChart.updateDelta({ title: { text: `${holding.asset} price history` }, data: getPriceHistory(holding) });
        historyWindow.focus();
        popupStatus.textContent = `Showing the price history of ${holding.asset} in the open window.`;
        return;
    }

    // Browsers only allow `window.open` while handling a user gesture, such as this slice click.
    const popup = window.open('', '_blank', 'width=900,height=600');
    if (popup == null) {
        popupStatus.textContent = `The browser blocked the window for ${holding.asset}. Allow pop-ups for this page and click again.`;
        return;
    }
    popupStatus.textContent = `Opened the price history of ${holding.asset} in a new window.`;

    const { document: popupDocument } = popup;
    popupDocument.title = `${holding.asset} price history`;
    popupDocument.body.style.margin = '0';
    const container = popupDocument.createElement('div');
    container.style.height = '100vh';
    popupDocument.body.append(container);

    const chart = AgCharts.createFinancialChart({
        container,
        title: { text: `${holding.asset} price history` },
        data: getPriceHistory(holding),
        chartType: 'line',
    });
    historyWindow = popup;
    historyChart = chart;
    popup.addEventListener('pagehide', () => {
        chart.destroy();
        historyWindow = undefined;
        historyChart = undefined;
    });
}

const options: AgChartOptions<Holding> = {
    container: document.getElementById('myChart'),
    title: { text: 'Portfolio' },
    subtitle: { text: 'Illustrative, synthetic data' },
    data: getHoldings(),
    series: [
        {
            type: 'pie',
            angleKey: 'value',
            calloutLabelKey: 'asset',
            legendItemKey: 'asset',
        },
    ],
    listeners: {
        seriesNodeClick: ({ datum }) => showPriceHistory(datum),
    },
};

AgCharts.create(options);
