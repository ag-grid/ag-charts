// @ag-skip-fws
/* @ag-options-extract */
import { AgCharts, AgFinancialChartOptions, FinancialChartModule, ModuleRegistry, VERSION } from 'ag-charts-enterprise';

import { type BenchmarkConfig, initBenchmark } from './benchmarkHarness';
import { ChartRef, DataRef, performDatumHighlight, performInitialLoad, performRollingWindow } from './benchmarkUtils';

ModuleRegistry.registerModules([FinancialChartModule]);

const INITIAL_POINTS = 100_000;
const PROFILE_LEVELS = 2_000;
const BATCH_SIZE = 100;
const HIGHLIGHT_POSITIONS = 20;
const DAY_MS = 24 * 60 * 60 * 1000;
const START_TIMESTAMP = Date.UTC(1900, 0, 1);
const BASE_PRICE = 100;

type Datum = {
    date: Date;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
};

class PriceVolumeGenerator {
    private index = 0;
    private price = BASE_PRICE;

    reset() {
        this.index = 0;
        this.price = BASE_PRICE;
    }

    take(count: number): Datum[] {
        const batch: Datum[] = [];
        for (let i = 0; i < count; i++) {
            batch.push(this.next());
        }
        return batch;
    }

    private next(): Datum {
        const index = this.index++;
        const drift = Math.sin(index / 12) * 0.7 + Math.cos(index / 24) * 0.4;
        this.price = Math.max(10, Number((this.price + drift).toFixed(2)));

        // The sign of the swing alternates irregularly, so the volume bars mix the up and down colours.
        const volatility = 0.5 + Math.sin(index / 20) * 0.3;
        const open = this.price;
        const close = Number((open + Math.sin(index / 5) * volatility).toFixed(2));
        const high = Number(Math.max(open, close, open + Math.abs(Math.cos(index / 7)) * volatility).toFixed(2));
        const low = Number(Math.min(open, close, open - Math.abs(Math.sin(index / 9)) * volatility).toFixed(2));

        return {
            date: new Date(START_TIMESTAMP + index * DAY_MS),
            open,
            high,
            low,
            close,
            volume: 600 + Math.round((Math.sin(index / 8) + 1) * 220),
        };
    }
}

function getVolumeProfile() {
    return Array.from({ length: PROFILE_LEVELS }, (_, index) => ({
        price: 50 + index * 0.05,
        upVolume: 1000 + Math.round((Math.sin(index / 15) + 1) * 400),
        downVolume: 1000 + Math.round((Math.cos(index / 11) + 1) * 400),
    }));
}

const dataGenerator = new PriceVolumeGenerator();
const dataRef: DataRef<Datum> = { data: dataGenerator.take(INITIAL_POINTS) };
const volumeProfile = { data: getVolumeProfile(), upKey: 'upVolume', downKey: 'downVolume' };

const options: AgFinancialChartOptions = {
    container: document.getElementById('myChart'),
    data: dataRef.data,
};
/* @ag-options-end */

const chartRef: ChartRef = { current: AgCharts.createFinancialChart(options) };

type ProfileMode = 'off' | 'on';
type Variants = BenchmarkConfig['testCases'][number]['variants'];

let profileMode: ProfileMode = 'off';

// Rebuilds the chart, outside the timing, once for each change of mode, from the same data.
/** inScope */
async function prepareProfile(mode: ProfileMode): Promise<void> {
    if (mode === profileMode) return;

    profileMode = mode;
    if (mode === 'on') {
        options.volumeProfile = volumeProfile;
    } else {
        delete options.volumeProfile;
    }
    dataGenerator.reset();
    dataRef.data = dataGenerator.take(INITIAL_POINTS);
    options.data = dataRef.data;
    chartRef.current?.destroy();
    chartRef.current = AgCharts.createFinancialChart(options);
    await chartRef.current.waitForUpdate();
}

// The variants of a test case: without a volume profile, then with one.
/** inScope */
function withProfileModes(variants: Variants): Variants {
    const withMode = (mode: ProfileMode, label: string) =>
        variants.map((variant) => ({
            ...variant,
            params: { ...variant.params, 'Volume Profile': label },
            run: async () => {
                await prepareProfile(mode);
                return variant.run();
            },
        }));

    return [...withMode('off', 'Off'), ...withMode('on', `${PROFILE_LEVELS} levels`)];
}

/** inScope */
async function localPerformInitialLoad(): Promise<number> {
    dataGenerator.reset();
    dataRef.data = dataGenerator.take(INITIAL_POINTS);
    options.data = dataRef.data;
    return performInitialLoad(options, chartRef, (opts) => AgCharts.createFinancialChart(opts));
}

/** inScope */
function getBenchmarkConfig(): BenchmarkConfig {
    return {
        testCases: [
            {
                id: 'initial-load',
                label: 'Initial Load',
                variants: withProfileModes([{ params: { Operation: 'Chart Create' }, run: localPerformInitialLoad }]),
            },
            {
                id: 'datum-highlight',
                label: 'Datum Highlight',
                variants: withProfileModes([
                    {
                        params: { Operation: `Hover ${HIGHLIGHT_POSITIONS} positions` },
                        run: () =>
                            performDatumHighlight(
                                chartRef.current!,
                                document.getElementById('myChart')!,
                                HIGHLIGHT_POSITIONS
                            ),
                    },
                ]),
            },
            {
                id: 'rolling-window',
                label: 'Rolling Window',
                variants: withProfileModes([
                    {
                        params: { 'Update Method': 'updateDelta()' },
                        run: () =>
                            performRollingWindow(chartRef.current!, dataRef, dataGenerator, BATCH_SIZE, 'updateDelta'),
                    },
                ]),
            },
        ],
        config: {
            updatesPerTest: 100,
            maxCollectionTimeMs: 10000,
            warmupUpdates: 10,
        },
        metadata: {
            initialDataPoints: INITIAL_POINTS,
            profileLevels: PROFILE_LEVELS,
            batchSize: BATCH_SIZE,
            seriesType: 'price-volume',
            version: VERSION,
        },
    };
}

if (!window.location.hash.includes('e2e=true')) {
    initBenchmark(getBenchmarkConfig());
}
