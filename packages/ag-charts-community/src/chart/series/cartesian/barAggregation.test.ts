import { describe, expect, it } from 'vitest';

import {
    AGGREGATION_INDEX_UNSET,
    AGGREGATION_INDEX_X_MAX,
    AGGREGATION_INDEX_X_MIN,
    AGGREGATION_SPAN,
} from 'ag-charts-core';

import { stubAggregationDataModel } from '../../test/aggregationStubs';
import { describeSingleValueAggregation, generate } from '../../test/singleValueAggregationTests';
import {
    type BarSeriesDataAggregationFilter,
    aggregateBarDataFromDataModel,
    computeBarAggregation,
    computeBarAggregationPartial,
} from './barAggregation';

const OPTIONS = { smallestKeyInterval: undefined, xNeedsValueOf: false, yNeedsValueOf: false };

const isSet = (index: number) => index !== AGGREGATION_INDEX_UNSET;

/** The X_MIN and X_MAX datum-index slots of every bucket on one side; empty buckets hold the sentinel. */
const xExtremeSlots = (indexData: Uint32Array, maxRange: number) =>
    generate(maxRange, (bucket) => [
        indexData[bucket * AGGREGATION_SPAN + AGGREGATION_INDEX_X_MIN],
        indexData[bucket * AGGREGATION_SPAN + AGGREGATION_INDEX_X_MAX],
    ]).flat();

// Bar keeps one slot per bucket on each side, with a sentinel for empty buckets, so the shared cases
// read the selected datums through an `indices` view: the X-extreme datums of every non-empty bucket.
type BarFilterView = BarSeriesDataAggregationFilter & { indices: Uint32Array };
const withIndices = (filters: BarSeriesDataAggregationFilter[] | undefined): BarFilterView[] | undefined =>
    filters?.map((filter) => {
        const { maxRange, positiveIndexData, negativeIndexData } = filter;
        const slots = [...xExtremeSlots(positiveIndexData, maxRange), ...xExtremeSlots(negativeIndexData, maxRange)];
        return { ...filter, indices: Uint32Array.from(slots.filter(isSet)) };
    });

describeSingleValueAggregation<BarFilterView>('Bar', {
    compute: (domain, xValues, yValues, options) =>
        withIndices(computeBarAggregation(domain, xValues, undefined, yValues, { ...OPTIONS, ...options })),
    aggregate: (scale, dataModel, processedData, _yKey, series) =>
        withIndices(aggregateBarDataFromDataModel(scale, dataModel, processedData, series)),
    stubDataModel: (xValues, yValues, domain) => stubAggregationDataModel(xValues, { 'yValue-raw': yValues }, domain),
    y: (i) => i * 10,
    filterArrays: {
        positiveIndices: Uint32Array,
        positiveIndexData: Uint32Array,
        positiveValueData: Float64Array,
        negativeIndices: Uint32Array,
        negativeIndexData: Uint32Array,
        negativeValueData: Float64Array,
    },
});

describe('computeBarAggregation', () => {
    const N = 2000;
    const computeBar = (yEndValues: number[], yStartValues?: number[], smallestKeyInterval?: number) =>
        computeBarAggregation(
            [0, N - 1],
            generate(N, (i) => i),
            yStartValues,
            yEndValues,
            { ...OPTIONS, smallestKeyInterval }
        );

    describe('positive and negative value separation', () => {
        it.each([
            { shape: 'all positive', yAt: (i: number) => i + 1, positive: true, negative: false },
            { shape: 'all negative', yAt: (i: number) => -(i + 1), positive: false, negative: true },
            { shape: 'alternating', yAt: (i: number) => (i % 2 === 0 ? 100 : -100), positive: true, negative: true },
            { shape: 'stacked upwards', yAt: (i: number) => i + 100, yStartAt: (i: number) => i, positive: true },
        ])('should fill only the sides that have data for $shape values', (row) => {
            const { yAt, yStartAt, positive, negative = false } = row;
            const result = computeBar(generate(N, yAt), yStartAt && generate(N, yStartAt));

            expect(result?.length).toBeGreaterThan(0);
            for (const filter of result!) {
                const { maxRange, positiveIndices, positiveIndexData, negativeIndices, negativeIndexData } = filter;
                expect(positiveIndices.some(isSet)).toBe(positive);
                expect(negativeIndices.some(isSet)).toBe(negative);
                expect(xExtremeSlots(positiveIndexData, maxRange).some(isSet)).toBe(positive);
                expect(xExtremeSlots(negativeIndexData, maxRange).some(isSet)).toBe(negative);
            }
        });
    });

    describe('smallestKeyInterval parameter', () => {
        it('should size the finest level from smallestKeyInterval', () => {
            const result = computeBar(
                generate(N, (i) => i * 10),
                undefined,
                4
            );

            // Without the option, unit-spaced keys give a finest level of 256.
            expect(result?.at(-1)!.maxRange).toBe(64);
        });
    });

    describe('filter structure', () => {
        it('should size both index arrays to maxRange and hold only datum indices or the empty sentinel', () => {
            const result = computeBar(generate(N, (i) => Math.sin(i / 10) * 100));

            expect(result?.length).toBeGreaterThan(0);
            for (const filter of result!) {
                for (const indices of [filter.positiveIndices, filter.negativeIndices]) {
                    expect(indices.length).toBe(filter.maxRange);
                    expect(indices.every((index) => !isSet(index) || index < N)).toBe(true);
                }
            }
        });
    });
});

describe('computeBarAggregationPartial', () => {
    const inputs = (n: number) =>
        [[0, n - 1], generate(n, (i) => i), undefined, generate(n, (i) => i * 10)] as [
            [number, number],
            number[],
            undefined,
            number[],
        ];
    const maxRanges = (filters: BarSeriesDataAggregationFilter[]) =>
        filters.map((f) => f.maxRange).sort((a, b) => a - b);

    it('should return undefined for datasets below threshold', () => {
        expect(computeBarAggregationPartial(...inputs(999), { ...OPTIONS, targetRange: 800 })).toBeUndefined();
    });

    it.each([
        { zoom: 'mid zoom', n: 10000, targetRange: 800, immediate: 1024 },
        { zoom: 'zoomed out', n: 5000, targetRange: 10, immediate: 64 },
        { zoom: 'zoomed in past the finest level', n: 5000, targetRange: 10000, immediate: 'finest' as const },
    ])(
        'should compute one immediate level and defer the rest of the full computation ($zoom)',
        ({ n, targetRange, immediate }) => {
            const full = maxRanges(computeBarAggregation(...inputs(n), OPTIONS)!);

            const result = computeBarAggregationPartial(...inputs(n), { ...OPTIONS, targetRange });

            expect(maxRanges(result!.immediate)).toEqual([immediate === 'finest' ? full.at(-1) : immediate]);
            expect(full.length).toBeGreaterThan(1);
            expect(maxRanges([...result!.immediate, ...result!.computeRemaining!()])).toEqual(full);
        }
    );
});
