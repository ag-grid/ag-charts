// @ag-skip-fws
/* @ag-options-extract */
import { AgCartesianChartOptions, AgCharts, VERSION } from 'ag-charts-enterprise';

import { type BenchmarkConfig, initBenchmark } from './benchmarkHarness';
import { ChartRef, performDatumHighlight, performInitialLoad } from './benchmarkUtils';

const ITEMS = 1000;
const HEATMAP_ROWS = 25;

// Heatmap is the series whose item styler results are remembered, so plain results take the cached fast path.
type SeriesType = 'bar' | 'line' | 'heatmap';
// Each mode's item styler returns only a `stroke`, from which the theme derives a `strokeWidth`.
type StylerMode = 'none' | 'stroke' | 'distinctStroke' | 'seriesStyler';

type Datum = { x: number; category: string; y: number; column: string; row: string };

const data: Datum[] = Array.from({ length: ITEMS }, (_, i) => ({
    x: i,
    category: `C${i}`,
    y: 60 + Math.sin(i / 9) * 30,
    column: `T${Math.floor(i / HEATMAP_ROWS)}`,
    row: `B${i % HEATMAP_ROWS}`,
}));

// Each returns a new object per item, as callers' functions do.
const ITEM_STYLERS: Record<Exclude<StylerMode, 'none'>, (params: { datum: Datum }) => { stroke: string }> = {
    stroke: () => ({ stroke: 'black' }),
    distinctStroke: ({ datum }) => ({ stroke: `hsl(${(datum.x * 37) % 360}, 70%, ${30 + (datum.x % 40)}%)` }),
    seriesStyler: () => ({ stroke: 'black' }),
};

const MODE_LABELS: Record<StylerMode, string> = {
    none: 'No item styler',
    stroke: 'Item styler, one shared stroke',
    distinctStroke: 'Item styler, a different stroke per item',
    seriesStyler: 'Item styler stroke under a series styler fill',
};

const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    animation: { enabled: false },
    legend: { enabled: false },
    data,
    axes: {
        x: { type: 'category' },
        y: { type: 'number', min: 0, max: 100 },
    },
    series: [{ type: 'bar', xKey: 'category', yKey: 'y' }],
};
/* @ag-options-end */

/** inScope */
function buildOptions(seriesType: SeriesType, mode: StylerMode, container: HTMLElement): AgCartesianChartOptions {
    const itemStyler = mode === 'none' ? undefined : ITEM_STYLERS[mode];
    const withSeriesStyler = mode === 'seriesStyler';
    if (seriesType === 'heatmap') {
        return {
            container,
            animation: { enabled: false },
            legend: { enabled: false },
            data,
            series: [{ type: 'heatmap', xKey: 'column', yKey: 'row', colorKey: 'y', itemStyler }],
        };
    }
    return {
        ...options,
        container,
        axes:
            seriesType === 'bar'
                ? { x: { type: 'category' }, y: { type: 'number', min: 0, max: 100 } }
                : { x: { type: 'number' }, y: { type: 'number', min: 0, max: 100 } },
        series: [
            seriesType === 'bar'
                ? {
                      type: 'bar',
                      xKey: 'category',
                      yKey: 'y',
                      itemStyler,
                      styler: withSeriesStyler ? () => ({ fill: 'steelblue' }) : undefined,
                  }
                : {
                      type: 'line',
                      xKey: 'x',
                      yKey: 'y',
                      marker: { enabled: true, itemStyler },
                      styler: withSeriesStyler ? () => ({ marker: { fill: 'steelblue' } }) : undefined,
                  },
        ],
    };
}

const chartRef: ChartRef = { current: AgCharts.create(options) };
const container = document.getElementById('myChart')!;

let current: { seriesType: SeriesType; mode: StylerMode } | undefined;

// Rebuilds the chart for a series type and styler, outside the timing, so that each variant starts afresh.
/** inScope */
async function prepare(seriesType: SeriesType, mode: StylerMode) {
    if (current?.seriesType === seriesType && current.mode === mode && chartRef.current != null) {
        return;
    }

    chartRef.current?.destroy();
    chartRef.current = null;
    current = { seriesType, mode };
    chartRef.current = AgCharts.create(buildOptions(seriesType, mode, container));
    await chartRef.current.waitForUpdate();
}

/** inScope */
function getBenchmarkConfig(): BenchmarkConfig {
    const testCases: BenchmarkConfig['testCases'] = [];
    for (const seriesType of ['bar', 'line', 'heatmap'] as const) {
        // Heatmap has no series styler.
        const modes: StylerMode[] =
            seriesType === 'heatmap'
                ? ['none', 'stroke', 'distinctStroke']
                : ['none', 'stroke', 'distinctStroke', 'seriesStyler'];
        const variants: BenchmarkConfig['testCases'][number]['variants'] = [];
        for (const mode of modes) {
            const params = { Styler: MODE_LABELS[mode] };
            variants.push({
                params: { ...params, Operation: 'Chart Create' },
                run: () =>
                    performInitialLoad(buildOptions(seriesType, mode, container), chartRef, (opts) => {
                        current = undefined;
                        return AgCharts.create(opts);
                    }),
            });
            variants.push({
                params: { ...params, Operation: 'Hover x10' },
                run: async () => {
                    await prepare(seriesType, mode);
                    return performDatumHighlight(chartRef.current!, container, 10);
                },
            });
        }
        testCases.push({ id: `${seriesType}-item-styler-stroke`, label: `${ITEMS} ${seriesType} items`, variants });
    }

    return {
        testCases,
        config: {
            updatesPerTest: 10,
            maxCollectionTimeMs: 30000,
            warmupUpdates: 2,
        },
        metadata: {
            items: ITEMS,
            version: VERSION,
        },
    };
}

if (!window.location.hash.includes('e2e=true')) {
    initBenchmark(getBenchmarkConfig());
}
