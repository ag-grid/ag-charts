import { afterEach, describe, expect, it } from 'vitest';

import type {
    AgCartesianAxisOptions,
    AgCartesianChartOptions,
    AgCartesianSeriesOptions,
    AgChartInstance,
} from 'ag-charts-community';
import { expectWarningsCalls, isPainted, setupMockCanvas, setupMockConsole, stripAxes } from 'ag-charts-community-test';

import { createEnterpriseChart } from './utils';

// 8,192 rows over 800 pixels, so each drawn item stands for eight rows and row 4,096 is at x = 400.
const ROW_COUNT = 8_192;

const OHLC_KEYS = { xKey: 'x', openKey: 'open', closeKey: 'close', highKey: 'high', lowKey: 'low' };

describe('Aggregated series with missing values', () => {
    setupMockConsole();
    const ctx = setupMockCanvas();

    let chart: AgChartInstance | undefined;

    afterEach(() => {
        chart?.destroy();
        chart = undefined;
    });

    async function createSeriesChart(
        series: AgCartesianSeriesOptions,
        row: (index: number) => object,
        xAxis: AgCartesianAxisOptions = { type: 'number', nice: false }
    ) {
        const options: AgCartesianChartOptions = {
            padding: { top: 0, right: 0, bottom: 0, left: 0 },
            animation: { enabled: false },
            legend: { enabled: false },
            data: Array.from({ length: ROW_COUNT }, (_, index) => ({ x: index, ...row(index) })),
            series: [series],
            axes: stripAxes({
                x: { ...xAxis },
                y: { type: 'number' as const, nice: false, min: 0, max: 100 },
            }),
        };
        chart = await createEnterpriseChart(options);
    }

    describe('a peak with missing rows around it', () => {
        const peakRow = (index: number) => (index === 4_097 ? { open: 5, close: 10, high: 90, low: 5 } : {});

        it.each(['candlestick', 'ohlc'] as const)('is drawn by a series of type %s', async (type) => {
            await createSeriesChart({ type, ...OHLC_KEYS }, peakRow);
            expect(isPainted(ctx.snapshot(), 400, 300)).toBe(true);
            expectWarningsCalls().toHaveLength(1); // A missing middle row is reported as an invalid low value.
        });

        it('is drawn by a range bar series', async () => {
            await createSeriesChart({ type: 'range-bar', xKey: 'x', yLowKey: 'low', yHighKey: 'high' }, peakRow);
            expect(isPainted(ctx.snapshot(), 400, 300)).toBe(true);
        });
    });

    describe('rising items with every other row missing', () => {
        const risingRow = (index: number) => (index % 2 === 0 ? { open: 10, close: 90, high: 90, low: 10 } : {});

        it('are drawn as rising by a candlestick series', async () => {
            await createSeriesChart(
                {
                    type: 'candlestick',
                    ...OHLC_KEYS,
                    item: { up: { fill: 'black', stroke: 'black' }, down: { fill: 'white', stroke: 'white' } },
                },
                risingRow
            );
            expect(isPainted(ctx.snapshot(), 400, 300)).toBe(true);
            expectWarningsCalls().toHaveLength(1); // A missing middle row is reported as an invalid low value.
        });

        it('are drawn as rising by an OHLC series', async () => {
            await createSeriesChart(
                {
                    type: 'ohlc',
                    ...OHLC_KEYS,
                    item: { up: { stroke: 'black' }, down: { stroke: 'white' } },
                },
                risingRow
            );
            expect(isPainted(ctx.snapshot(), 400, 300)).toBe(true);
            expectWarningsCalls().toHaveLength(1); // A missing middle row is reported as an invalid low value.
        });
    });

    it('uses the first and last values of a candlestick on a category axis', async () => {
        // The first and last of each eight rows are missing. The rest open low and close high, but one by one are flat.
        const risingRow = (index: number) => {
            const x = `row ${index}`;
            const position = index % 8;
            if (position === 0 || position === 7) return { x };
            return { x, open: position * 10, close: position * 10, high: 90, low: 10 };
        };
        await createSeriesChart(
            {
                type: 'candlestick',
                ...OHLC_KEYS,
                item: { up: { fill: 'black', stroke: 'black' }, down: { fill: 'white', stroke: 'white' } },
            },
            risingRow,
            { type: 'category' }
        );
        expect(isPainted(ctx.snapshot(), 400, 300)).toBe(true);
    });
});
