import { afterEach, describe, expect, it } from 'vitest';

import type { AgCartesianChartOptions, AgCartesianSeriesOptions, AgChartInstance } from 'ag-charts-community';
import { expectWarningsCalls, isPainted, setupMockCanvas, setupMockConsole, stripAxes } from 'ag-charts-community-test';

import { createEnterpriseChart } from './utils';

// 8,000 rows over 800 pixels, so each drawn item stands for about eight rows and row 4,000 is at x = 400.
const ROW_COUNT = 8_000;

describe('Aggregated series with missing values', () => {
    setupMockConsole();
    const ctx = setupMockCanvas();

    let chart: AgChartInstance | undefined;

    afterEach(() => {
        chart?.destroy();
        chart = undefined;
    });

    async function createSeriesChart(series: AgCartesianSeriesOptions, row: (index: number) => object) {
        const options: AgCartesianChartOptions = {
            padding: { top: 0, right: 0, bottom: 0, left: 0 },
            animation: { enabled: false },
            legend: { enabled: false },
            data: Array.from({ length: ROW_COUNT }, (_, index) => ({ x: index, ...row(index) })),
            series: [series],
            axes: stripAxes({
                x: { type: 'number' as const, nice: false },
                y: { type: 'number' as const, nice: false, min: 0, max: 100 },
            }),
        };
        chart = await createEnterpriseChart(options);
    }

    describe('a peak with missing rows around it', () => {
        const peakRow = (index: number) => (index === 4_001 ? { open: 5, close: 10, high: 90, low: 5 } : {});

        it('is drawn by a candlestick series', async () => {
            await createSeriesChart(
                { type: 'candlestick', xKey: 'x', openKey: 'open', closeKey: 'close', highKey: 'high', lowKey: 'low' },
                peakRow
            );
            expect(isPainted(ctx.snapshot(), 400, 300)).toBe(true);
            expectWarningsCalls().toHaveLength(1); // A missing middle row is reported as an invalid low value.
        });

        it('is drawn by an OHLC series', async () => {
            await createSeriesChart(
                { type: 'ohlc', xKey: 'x', openKey: 'open', closeKey: 'close', highKey: 'high', lowKey: 'low' },
                peakRow
            );
            expect(isPainted(ctx.snapshot(), 400, 300)).toBe(true);
            expectWarningsCalls().toHaveLength(1); // A missing middle row is reported as an invalid low value.
        });

        it('is drawn by a range bar series', async () => {
            await createSeriesChart({ type: 'range-bar', xKey: 'x', yLowKey: 'low', yHighKey: 'high' }, peakRow);
            expect(isPainted(ctx.snapshot(), 400, 300)).toBe(true);
        });
    });

    describe('rising items with every other row missing', () => {
        const risingRow = (index: number) => (index % 2 === 0 ? {} : { open: 10, close: 90, high: 90, low: 10 });

        it('are drawn as rising by a candlestick series', async () => {
            await createSeriesChart(
                {
                    type: 'candlestick',
                    xKey: 'x',
                    openKey: 'open',
                    closeKey: 'close',
                    highKey: 'high',
                    lowKey: 'low',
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
                    xKey: 'x',
                    openKey: 'open',
                    closeKey: 'close',
                    highKey: 'high',
                    lowKey: 'low',
                    item: { up: { stroke: 'black' }, down: { stroke: 'white' } },
                },
                risingRow
            );
            expect(isPainted(ctx.snapshot(), 400, 300)).toBe(true);
            expectWarningsCalls().toHaveLength(1); // A missing middle row is reported as an invalid low value.
        });
    });
});
