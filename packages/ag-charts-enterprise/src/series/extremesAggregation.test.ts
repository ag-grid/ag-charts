import { describe, it } from 'vitest';

import type { AgCartesianChartOptions } from 'ag-charts-community';
import {
    HIGH_VOLUME_COUNT,
    STRIPPED_NUMBER_AXES,
    expectPixelIdenticalAcrossMagnitude,
    expectPixelIdenticalAcrossUpdate,
    expectPixelsChangeAcrossUpdate,
    setupMockCanvas,
    setupMockConsole,
} from 'ag-charts-community-test';

import { createEnterpriseChart } from '../test/utils';

const OHLC_KEYS = { openKey: 'mid', closeKey: 'mid', highKey: 'high', lowKey: 'low' };
const HLC_KEYS = { closeKey: 'mid', highKey: 'high', lowKey: 'low' };
const RANGE_KEYS = { yLowKey: 'low', yHighKey: 'high' };

function chartOptions(series: object, spike: object, toX: (i: number) => number | bigint = (i) => i) {
    const flat = { low: -1, mid: 0, high: 1 };
    return {
        data: Array.from({ length: HIGH_VOLUME_COUNT }, (_, i) => ({
            x: toX(i),
            ...flat,
            ...(i % 50 === 25 ? spike : undefined),
        })),
        axes: { x: STRIPPED_NUMBER_AXES.x, y: { ...STRIPPED_NUMBER_AXES.y, min: -10, max: 10 } },
        series: [{ xKey: 'x', ...series }],
    } as AgCartesianChartOptions;
}

describe('extremes aggregation', () => {
    setupMockConsole();
    const ctx = setupMockCanvas();

    describe.each([
        { type: 'ohlc', ...OHLC_KEYS },
        { type: 'candlestick', ...OHLC_KEYS },
        { type: 'hlc', ...HLC_KEYS },
        { type: 'range-area', ...RANGE_KEYS },
        { type: 'range-bar', ...RANGE_KEYS },
    ])('$type', (series) => {
        it('draws a high reached by one datum among many', async () => {
            const flat = chartOptions(series, {});
            const spiked = chartOptions(series, { high: 9 });
            await expectPixelsChangeAcrossUpdate(ctx, createEnterpriseChart, flat, spiked);
        });

        it('draws a low reached by one datum among many', async () => {
            const flat = chartOptions(series, {});
            const spiked = chartOptions(series, { low: -9 });
            await expectPixelsChangeAcrossUpdate(ctx, createEnterpriseChart, flat, spiked);
        });

        it('draws the same extremes after an update as on creation', async () => {
            const flat = chartOptions(series, {});
            const spiked = chartOptions(series, { high: 9, low: -9 });
            await expectPixelIdenticalAcrossUpdate(ctx, createEnterpriseChart, spiked, flat, spiked);
        });
    });

    it('draws bigint x values too close together for a double to tell apart', async () => {
        const series = { type: 'range-area', ...RANGE_KEYS };
        const spike = { high: 9, low: -9 };
        await expectPixelIdenticalAcrossMagnitude(ctx, createEnterpriseChart, {
            small: chartOptions(series, spike),
            large: chartOptions(series, spike, (i) => 2n ** 60n + BigInt(i)),
        });
    });
});
