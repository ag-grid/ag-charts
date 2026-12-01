// @ag-skip-fws
/* @ag-options-extract */
import {
    AgCharts,
    AgDonutSeriesOptions,
    AgPieSeriesOptions,
    AgStandaloneChartOptions,
    AgStandaloneSeriesOptions,
    VERSION,
} from 'ag-charts-enterprise';

import { type BenchmarkConfig, initBenchmark } from './benchmarkHarness';
import { ChartRef, isReleaseBelow, performInitialLoad } from './benchmarkUtils';
import { getSectorData } from './data';

(window as any).agChartsDebug = 'scene:stats:verbose';

const SECTOR_COUNTS = [50, 500];
const FIRST_SEED = 1337;
const UPDATE_DATASETS = 16;

// The first release that fits every sector label to its wedge, so with fewer sectors an older one draws fewer labels.
const MIN_VERSION = '15.0.0';
// No wedge holds a label at this count in either release, so every label variant stays comparable.
const LIKE_FOR_LIKE_SECTORS = 500;

const options: AgStandaloneChartOptions = {
    container: document.getElementById('myChart'),
    data: getSectorData(SECTOR_COUNTS[0]),
    animation: { enabled: false },
    legend: { enabled: false },
    series: [
        {
            type: 'pie',
            angleKey: 'value',
            sectorLabelKey: 'name',
            calloutLabel: { enabled: false },
            sectorLabel: { enabled: true },
        },
    ],
};
/* @ag-options-end */

const chartRef: ChartRef = { current: AgCharts.create(options) };

type SectorLabel = AgPieSeriesOptions['sectorLabel'] & AgDonutSeriesOptions['sectorLabel'];

const LABEL_OFF: SectorLabel = { enabled: false };
const LABEL_NO_FIT: SectorLabel = { enabled: true };
const LABEL_TRUNCATE: SectorLabel = { enabled: true, wrapping: 'on-space', truncate: true };
const LABEL_RICH_TEXT: SectorLabel = {
    enabled: true,
    formatter: ({ datum }) => [{ text: datum.name, fontWeight: 'bold' }, { text: ` ${datum.value}` }],
};
const LABEL_ITEM_STYLER: SectorLabel = {
    enabled: true,
    itemStyler: ({ highlightState }) => (highlightState === 'highlighted-item' ? { fontWeight: 'bold' } : {}),
};

const LABEL_VARIANTS = [
    { name: 'Off', sectorLabel: LABEL_OFF, likeForLike: true },
    { name: 'No fit options', sectorLabel: LABEL_NO_FIT, likeForLike: false },
    { name: 'Wrap + truncate', sectorLabel: LABEL_TRUNCATE, likeForLike: true },
    { name: 'Rich text', sectorLabel: LABEL_RICH_TEXT, likeForLike: false },
    { name: 'Item styler', sectorLabel: LABEL_ITEM_STYLER, likeForLike: false },
];

type SectorData = ReturnType<typeof getSectorData>;

/** Fixtures built before any run, so the sampled runs allocate only what the chart does. */
const fixtures: { initial: Map<number, SectorData>; updates: Map<number, SectorData[]> } = {
    initial: new Map(),
    updates: new Map(),
};

/** The chart a data-update variant measures, prepared during its first warmup run. */
const prepared: { variant?: string; chart?: unknown; update: number } = { update: 0 };

/** inScope */
function buildFixtures() {
    for (const count of SECTOR_COUNTS) {
        fixtures.initial.set(count, getSectorData(count, FIRST_SEED));
        fixtures.updates.set(
            count,
            Array.from({ length: UPDATE_DATASETS }, (_, i) => getSectorData(count, FIRST_SEED + 1 + i))
        );
    }
}

/** Callout labels stay off, so only the sector labels are measured. */
/** inScope */
function seriesOptions(type: 'pie' | 'donut', sectorCount: number, sectorLabel: SectorLabel): AgStandaloneChartOptions {
    const common = { angleKey: 'value', sectorLabelKey: 'name', calloutLabel: { enabled: false }, sectorLabel };
    const series: AgStandaloneSeriesOptions =
        type === 'donut' ? { type: 'donut', innerRadiusRatio: 0.5, ...common } : { type: 'pie', ...common };
    return { ...options, data: fixtures.initial.get(sectorCount), series: [series] };
}

/** inScope */
function resetPreparedChart() {
    prepared.variant = undefined;
    prepared.chart = undefined;
    prepared.update = 0;
}

/** Re-solves the labels against new values, replaying the same datasets for every variant. */
/** inScope */
async function performDataUpdate(
    type: 'pie' | 'donut',
    sectorCount: number,
    sectorLabel: SectorLabel,
    labels: string
): Promise<number> {
    const variant = `${type}:${sectorCount}:${labels}`;
    if (prepared.variant !== variant || prepared.chart !== chartRef.current) {
        await performInitialLoad(seriesOptions(type, sectorCount, sectorLabel), chartRef, create);
        prepared.variant = variant;
        prepared.chart = chartRef.current;
        prepared.update = 0;
    }
    const chart = chartRef.current!;
    const datasets = fixtures.updates.get(sectorCount)!;
    const data = datasets[prepared.update++ % datasets.length];
    const start = performance.now();
    await chart.updateDelta({ data });
    await chart.waitForUpdate();
    return performance.now() - start;
}

function create(opts: AgStandaloneChartOptions) {
    return AgCharts.create(opts);
}

/** inScope */
function getBenchmarkConfig(): BenchmarkConfig {
    buildFixtures();
    const fitted = !isReleaseBelow(VERSION, MIN_VERSION);
    const isAvailable = (count: number, likeForLike: boolean) =>
        fitted || likeForLike || count === LIKE_FOR_LIKE_SECTORS;
    const testCases: BenchmarkConfig['testCases'] = [];
    for (const type of ['pie', 'donut'] as const) {
        testCases.push({
            id: `${type}-initial-load`,
            label: `${type} initial load`,
            variants: SECTOR_COUNTS.flatMap((count) =>
                LABEL_VARIANTS.map(({ name, sectorLabel, likeForLike }) => ({
                    params: { Sectors: String(count), Labels: name },
                    available: isAvailable(count, likeForLike),
                    run: () => performInitialLoad(seriesOptions(type, count, sectorLabel), chartRef, create),
                }))
            ),
        });
        testCases.push({
            id: `${type}-data-update`,
            label: `${type} data update`,
            setup: resetPreparedChart,
            teardown: resetPreparedChart,
            variants: SECTOR_COUNTS.flatMap((count) =>
                LABEL_VARIANTS.map(({ name, sectorLabel, likeForLike }) => ({
                    params: { Sectors: String(count), Labels: name },
                    available: isAvailable(count, likeForLike),
                    run: () => performDataUpdate(type, count, sectorLabel, name),
                }))
            ),
        });
    }

    return {
        warnings: fitted
            ? undefined
            : [`Skipped the fitted label variants below ${LIKE_FOR_LIKE_SECTORS} sectors (requires >= ${MIN_VERSION})`],
        testCases,
        config: {
            updatesPerTest: 10,
            maxCollectionTimeMs: 15000,
            warmupUpdates: 2,
        },
        metadata: {
            sectorCounts: SECTOR_COUNTS,
            version: VERSION,
        },
    };
}

if (!window.location.hash.includes('e2e=true')) {
    initBenchmark(getBenchmarkConfig());
}
