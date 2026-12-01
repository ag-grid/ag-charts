// @ag-skip-fws
/* @ag-options-extract */
import { AgCartesianChartOptions, AgCharts, VERSION } from 'ag-charts-enterprise';

import { type BenchmarkConfig, initBenchmark } from './benchmarkHarness';
import { getData } from './data';

(window as any).agChartsDebug = 'scene:stats';

const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    title: {
        text: 'Daily Revenue and Cost',
    },
    data: getData(),
    scrollbar: { enabled: true },
    series: [
        {
            type: 'line',
            xKey: 'date',
            yKey: 'revenue',
            yName: 'Revenue',
        },
        {
            type: 'line',
            xKey: 'date',
            yKey: 'cost',
            yName: 'Cost',
        },
    ],
    axes: {
        x: { type: 'time' },
        y: { type: 'number' },
    },
};
/* @ag-options-end */

const chart = AgCharts.create(options);

// Width steps of a divider drag. Each step is one resize, as a panel divider moves a few pixels at a time.
const DRAG_STEPS = 8;
const DRAG_STEP_PX = 7;
// Untimed idle time between steps, as between the moves of a drag on a slow device. It outlasts the 100 ms in which
// modules treat refreshes as one burst, so every step starts a new burst.
const STEP_GAP_MS = 150;

/** inScope */
function nextResize(element: HTMLElement): Promise<void> {
    // Observers run in creation order, so this one runs after the chart's and the update is already requested.
    return new Promise((resolve) => {
        const observer = new ResizeObserver(() => {
            observer.disconnect();
            resolve();
        });
        observer.observe(element);
    });
}

/** inScope */
async function setScrollbar(enabled: boolean): Promise<void> {
    options.scrollbar = { enabled };
    await chart.update(options);
    await chart.waitForUpdate();
}

/** inScope */
async function performDragResize(): Promise<number> {
    const container = document.getElementById('myChart');
    if (!container) return 0;

    container.style.height = '400px';

    let elapsed = 0;
    for (let i = 1; i <= DRAG_STEPS; i++) {
        await new Promise((resolve) => setTimeout(resolve, STEP_GAP_MS));
        const start = performance.now();
        const resized = nextResize(container);
        container.style.width = `${800 - i * DRAG_STEP_PX}px`;
        await resized;
        await chart.waitForUpdate();
        elapsed += performance.now() - start;
    }

    // Restore the starting width outside the timed region, so every run drags over the same widths.
    const restored = nextResize(container);
    container.style.width = '800px';
    await restored;
    await chart.waitForUpdate();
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
                setup: () => setScrollbar(true),
                variants: [
                    {
                        params: { Scrollbar: 'on', Steps: `${DRAG_STEPS}` },
                        run: performDragResize,
                    },
                ],
            },
            {
                id: 'drag-resize-no-scrollbar',
                label: 'Drag Resize',
                setup: () => setScrollbar(false),
                variants: [
                    {
                        params: { Scrollbar: 'off', Steps: `${DRAG_STEPS}` },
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
            dataPoints: getData().length,
            seriesCount: options.series!.length,
            version: VERSION,
        },
    };
}

if (!window.location.hash.includes('e2e=true')) {
    initBenchmark(getBenchmarkConfig());
}
