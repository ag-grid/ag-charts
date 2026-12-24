import { describe, expect, it } from 'vitest';

import { type AgCartesianChartOptions, _ModuleSupport } from 'ag-charts-community';
import {
    HIGH_VOLUME_COUNT,
    STRIPPED_NUMBER_AXES,
    expectPixelIdenticalAcrossMagnitude,
    expectPixelIdenticalAcrossUpdate,
    setupMockCanvas,
    setupMockConsole,
    stubAggregationDataModel,
} from 'ag-charts-community-test';
import type { ExtremesAggregationFilter } from 'ag-charts-core';

import { createEnterpriseChart } from '../test/utils';
import { aggregateSeriesExtremes } from './extremesAggregation';

const OHLC_KEYS = { openKey: 'mid', closeKey: 'mid', highKey: 'high', lowKey: 'low' };
const HLC_KEYS = { closeKey: 'mid', highKey: 'high', lowKey: 'low' };
const RANGE_KEYS = { yLowKey: 'low', yHighKey: 'high' };

const FLAT = { low: -1, mid: 0, high: 1 };

function chartOptions(series: object, rowAt: (i: number) => object, toX: (i: number) => number | bigint = (i) => i) {
    return {
        data: Array.from({ length: HIGH_VOLUME_COUNT }, (_, i) => ({ x: toX(i), ...FLAT, ...rowAt(i) })),
        axes: { x: STRIPPED_NUMBER_AXES.x, y: { ...STRIPPED_NUMBER_AXES.y, min: -10, max: 10 } },
        series: [{ xKey: 'x', ...series }],
    } as AgCartesianChartOptions;
}

const spikeEvery50th = (i: number) => (i % 50 === 25 ? { high: 9, low: -9 } : FLAT);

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
        it('draws the highest high of each bucket', async () => {
            const everyDatum = chartOptions(series, () => ({ high: 9 }));
            const everyOtherDatum = chartOptions(series, (i) => ({ high: i % 2 === 0 ? 1 : 9 }));
            await expectPixelIdenticalAcrossUpdate(ctx, createEnterpriseChart, everyDatum, everyOtherDatum);
        });

        it('draws the lowest low of each bucket', async () => {
            const everyDatum = chartOptions(series, () => ({ low: -9 }));
            const everyOtherDatum = chartOptions(series, (i) => ({ low: i % 2 === 0 ? -1 : -9 }));
            await expectPixelIdenticalAcrossUpdate(ctx, createEnterpriseChart, everyDatum, everyOtherDatum);
        });

        it('draws the same extremes after an update as on creation', async () => {
            const flat = chartOptions(series, () => FLAT);
            const spiked = chartOptions(series, spikeEvery50th);
            await expectPixelIdenticalAcrossUpdate(ctx, createEnterpriseChart, spiked, flat, spiked);
        });
    });

    it('draws bigint x values too close together for a double to tell apart', async () => {
        const series = { type: 'range-area', ...RANGE_KEYS };
        await expectPixelIdenticalAcrossMagnitude(ctx, createEnterpriseChart, {
            small: chartOptions(series, spikeEvery50th),
            large: chartOptions(series, spikeEvery50th, (i) => 2n ** 60n + BigInt(i)),
        });
    });

    it('gives series types with the same columns separate arrays to reuse', () => {
        const x = Array.from({ length: HIGH_VOLUME_COUNT }, (_, i) => i);
        const dataModel = stubAggregationDataModel(x, { high: x, low: x }, [0, HIGH_VOLUME_COUNT - 1]);
        const processedData = { type: 'ungrouped', input: { count: x.length } } as _ModuleSupport.UngroupedData<any>;
        const xAxis = { scale: { type: 'number', range: [0, 1] } } as _ModuleSupport.ChartAxis;
        const rangeArea = new _ModuleSupport.AggregationManager<ExtremesAggregationFilter>();
        const rangeBar = new _ModuleSupport.AggregationManager<ExtremesAggregationFilter>();

        const areaSeries = { id: 'area', type: 'range-area' };
        const barSeries = { id: 'bar', type: 'range-bar' };
        aggregateSeriesExtremes(areaSeries, rangeArea, xAxis, dataModel, processedData, 'high', 'low');
        aggregateSeriesExtremes(barSeries, rangeBar, xAxis, dataModel, processedData, 'high', 'low');

        expect(rangeBar.filters).toEqual(rangeArea.filters);
        expect(rangeBar.filters![0].indexData).not.toBe(rangeArea.filters![0].indexData);
    });
});
