// @ag-skip-fws
/* @ag-options-extract */
import { AgChartOptions, AgChartTheme, AgCharts, VERSION } from 'ag-charts-enterprise';

import { type BenchmarkConfig, initBenchmark } from './benchmarkHarness';
import { getProductData, getRegionData } from './data';

(window as any).agChartsDebug = 'scene:stats';

const crosshair = { label: { enabled: false }, lineDash: [1, 0] };

// The overrides an embedding dashboard applies to every chart: scrollbars, truncated category labels and no animation.
const theme: AgChartTheme = {
    overrides: {
        common: {
            minWidth: 0,
            minHeight: 0,
            suppressFieldDotNotation: true,
            animation: { enabled: false },
            background: { fill: 'transparent' },
            tooltip: { mode: 'single' },
            legend: { toggleSeries: false },
            highlight: { enabled: false },
            scrollbar: { enabled: true },
            axes: {
                category: {
                    crosshair,
                    left: { label: { truncate: true } },
                    right: { label: { truncate: true } },
                },
                number: { crosshair },
            },
            contextMenu: { getItems: () => [] },
            listeners: { click: () => {} },
        },
    },
};

const productData = getProductData();
const regionData = getRegionData();

const chartOptions1: AgChartOptions = {
    container: document.getElementById('myChart1'),
    theme,
    data: productData,
    series: [{ type: 'bar', xKey: 'product', yKey: 'revenue', yName: 'Revenue' }],
};
const chartOptions2: AgChartOptions = {
    container: document.getElementById('myChart2'),
    theme,
    data: regionData,
    series: [
        { type: 'bar', direction: 'horizontal', xKey: 'region', yKey: 'units', yName: 'Units', stacked: true },
        { type: 'bar', direction: 'horizontal', xKey: 'region', yKey: 'revenue', yName: 'Revenue', stacked: true },
    ],
};
const chartOptions3: AgChartOptions = {
    container: document.getElementById('myChart3'),
    theme,
    data: productData,
    series: [{ type: 'line', xKey: 'product', yKey: 'units', yName: 'Units' }],
};
const chartOptions4: AgChartOptions = {
    container: document.getElementById('myChart4'),
    theme,
    data: regionData,
    series: [{ type: 'pie', angleKey: 'revenue', legendItemKey: 'region' }],
};
const chartOptions5: AgChartOptions = {
    container: document.getElementById('myChart5'),
    theme,
    data: productData,
    series: [{ type: 'area', xKey: 'product', yKey: 'revenue', yName: 'Revenue' }],
};
const chartOptions6: AgChartOptions = {
    container: document.getElementById('myChart6'),
    theme,
    data: productData,
    series: [{ type: 'scatter', xKey: 'units', yKey: 'revenue', labelKey: 'product' }],
};
/* @ag-options-end */

const charts = [
    AgCharts.create(chartOptions1),
    AgCharts.create(chartOptions2),
    AgCharts.create(chartOptions3),
    AgCharts.create(chartOptions4),
    AgCharts.create(chartOptions5),
    AgCharts.create(chartOptions6),
];

const CHART_COUNT = 6;

// The rest of an embedding application's page. Style and layout work that chart DOM updates trigger covers it too.
const HOST_ELEMENT_COUNT = 5000;
const host = document.createElement('div');
for (let i = 0; i < HOST_ELEMENT_COUNT; i++) {
    const item = document.createElement('div');
    item.textContent = `Item ${i}`;
    host.appendChild(item);
}
document.body.appendChild(host);

// Width steps of a panel divider drag, a few pixels per move.
const DRAG_STEPS = 8;
const DRAG_STEP_PX = 6;
const START_WIDTH = 1200;
// Untimed idle time between moves, as on a slow device. It outlasts the 100 ms in which modules treat refreshes
// as one burst, so every move starts a new burst.
const STEP_GAP_MS = 150;

/** inScope */
function resizeTo(dashboard: HTMLElement, width: number): Promise<number> {
    return new Promise((resolve) => {
        // Each chart updates as soon as its own size observer fires, so the clock starts before the width changes.
        // Changing it inside a frame callback leaves out the browser's own wait for the next frame.
        requestAnimationFrame(() => {
            const start = performance.now();
            const observer = new ResizeObserver(() => {
                observer.disconnect();
                Promise.all(charts.map((chart) => chart.waitForUpdate())).then(() => {
                    // The application reads its panel sizes after each move, as a dashboard layout does.
                    for (const panel of dashboard.children) panel.getBoundingClientRect();
                    resolve(performance.now() - start);
                });
            });
            observer.observe(document.getElementById(`myChart${CHART_COUNT}`)!);
            dashboard.style.width = `${width}px`;
        });
    });
}

/** inScope */
async function performDragResize(): Promise<number> {
    const dashboard = document.getElementById('myChart');
    if (!dashboard) return 0;

    let elapsed = 0;
    for (let i = 1; i <= DRAG_STEPS; i++) {
        await new Promise((resolve) => setTimeout(resolve, STEP_GAP_MS));
        elapsed += await resizeTo(dashboard, START_WIDTH - i * DRAG_STEP_PX);
    }

    // Restore the starting width outside the timed region, so every run drags over the same widths.
    await resizeTo(dashboard, START_WIDTH);
    await new Promise((resolve) => setTimeout(resolve, STEP_GAP_MS));

    return elapsed;
}

/** inScope */
function getBenchmarkConfig(): BenchmarkConfig {
    return {
        testCases: [
            {
                id: 'drag-resize',
                label: 'Drag Resize',
                variants: [
                    {
                        params: { Charts: `${CHART_COUNT}`, Steps: `${DRAG_STEPS}` },
                        run: performDragResize,
                    },
                ],
            },
        ],
        config: {
            updatesPerTest: 15,
            maxCollectionTimeMs: 20000,
            warmupUpdates: 3,
        },
        metadata: {
            charts: CHART_COUNT,
            version: VERSION,
        },
    };
}

if (!window.location.hash.includes('e2e=true')) {
    initBenchmark(getBenchmarkConfig());
}
