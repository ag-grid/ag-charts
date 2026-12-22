// @ag-skip-fws
/* @ag-options-extract */
import { AgCartesianChartOptions, AgCharts, VERSION } from 'ag-charts-enterprise';

import { type BenchmarkConfig, initBenchmark } from './benchmarkHarness';
import { ChartRef, isReleaseBelow, performDatumHighlight, performInitialLoad } from './benchmarkUtils';

const ITEMS = 1000;
const HEATMAP_ROWS = 25;

// The first release that draws a stroke-only item styler result on bars and heatmap cells, at the theme's derived width.
const DERIVED_STROKE_MIN_VERSION = '15.1.0';

// Heatmap is the series whose item styler results are remembered, so plain results take the cached fast path.
type SeriesType = 'bar' | 'line' | 'heatmap';
// Item stylers return only a `stroke`, from which the theme derives a `strokeWidth`, except in the `Width` modes.
type StylerMode = 'none' | 'stroke' | 'distinctStroke' | 'seriesStyler' | 'strokeWidth' | 'distinctStrokeWidth';
type ItemStyle = { stroke: string; strokeWidth?: number };

type Datum = { x: number; category: string; y: number; column: string; row: string };

const data: Datum[] = Array.from({ length: ITEMS }, (_, i) => ({
    x: i,
    category: `C${i}`,
    y: 60 + Math.sin(i / 9) * 30,
    column: `T${Math.floor(i / HEATMAP_ROWS)}`,
    row: `B${i % HEATMAP_ROWS}`,
}));

const itemStroke = ({ x }: Datum) => `hsl(${(x * 37) % 360}, 70%, ${30 + (x % 40)}%)`;

// Each returns a new object per item, as callers' functions do.
const ITEM_STYLERS: Record<Exclude<StylerMode, 'none'>, (params: { datum: Datum }) => ItemStyle> = {
    stroke: () => ({ stroke: 'black' }),
    distinctStroke: ({ datum }) => ({ stroke: itemStroke(datum) }),
    seriesStyler: () => ({ stroke: 'black' }),
    strokeWidth: () => ({ stroke: 'black', strokeWidth: 2 }),
    distinctStrokeWidth: ({ datum }) => ({ stroke: itemStroke(datum), strokeWidth: 2 }),
};

const MODE_LABELS: Record<StylerMode, string> = {
    none: 'No item styler',
    stroke: 'Item styler, one shared stroke',
    distinctStroke: 'Item styler, a different stroke per item',
    seriesStyler: 'Item styler stroke under a series styler fill',
    strokeWidth: 'Item styler, one shared stroke and an explicit width',
    distinctStrokeWidth: 'Item styler, a different stroke per item and an explicit width',
};

const MODES: Record<SeriesType, StylerMode[]> = {
    bar: ['none', 'stroke', 'distinctStroke', 'seriesStyler', 'strokeWidth', 'distinctStrokeWidth'],
    line: ['none', 'stroke', 'distinctStroke', 'seriesStyler'],
    // Heatmap has no series styler.
    heatmap: ['none', 'stroke', 'distinctStroke', 'strokeWidth', 'distinctStrokeWidth'],
};

// Modes whose bars and cells an older release draws without a stroke, so its timings are not comparable.
const DERIVED_STROKE_MODES: StylerMode[] = ['stroke', 'distinctStroke', 'seriesStyler'];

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
    const drawsDerivedStroke = !isReleaseBelow(VERSION, DERIVED_STROKE_MIN_VERSION);
    const testCases: BenchmarkConfig['testCases'] = [];
    for (const seriesType of ['bar', 'line', 'heatmap'] as const) {
        const variants: BenchmarkConfig['testCases'][number]['variants'] = [];
        for (const mode of MODES[seriesType]) {
            const params = { Styler: MODE_LABELS[mode] };
            const available = drawsDerivedStroke || seriesType === 'line' || !DERIVED_STROKE_MODES.includes(mode);
            variants.push({
                params: { ...params, Operation: 'Chart Create' },
                available,
                run: () =>
                    performInitialLoad(buildOptions(seriesType, mode, container), chartRef, (opts) => {
                        current = undefined;
                        return AgCharts.create(opts);
                    }),
            });
            variants.push({
                params: { ...params, Operation: 'Hover x10' },
                available,
                run: async () => {
                    await prepare(seriesType, mode);
                    return performDatumHighlight(chartRef.current!, container, 10);
                },
            });
        }
        testCases.push({ id: `${seriesType}-item-styler-stroke`, label: `${ITEMS} ${seriesType} items`, variants });
    }

    return {
        warnings: drawsDerivedStroke
            ? undefined
            : [`Skipped stroke-only item stylers on bar and heatmap (requires >= ${DERIVED_STROKE_MIN_VERSION})`],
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
