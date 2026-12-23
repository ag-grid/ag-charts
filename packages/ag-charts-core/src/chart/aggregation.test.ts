import { nextPowerOf2 } from '../data/numberArray';
import { seedRandom } from '../test/random';
import {
    AGGREGATION_INDEX_UNSET,
    AGGREGATION_INDEX_X_MAX,
    AGGREGATION_INDEX_X_MIN,
    AGGREGATION_INDEX_Y_MAX,
    AGGREGATION_INDEX_Y_MIN,
    AGGREGATION_MIN_RANGE,
    AGGREGATION_SPAN,
    aggregationRangeFittingPoints,
    compactAggregationIndices,
    computeExtremesAggregation,
    createAggregationIndices,
    epochColumnForTimeScale,
    narrowBigIntColumn,
    narrowBigIntColumnRelative,
} from './aggregation';

// Off the power-of-2 boundary so the ULP is uniform (256): bigints within 128 narrow to the same double.
const HIGH_MAGNITUDE = 2n ** 60n + 123_456_789n;
const SUB_ULP_DELTA = 100n; // < half-ULP (128)

describe('aggregation column preprocessing', () => {
    describe('narrowBigIntColumn (absolute)', () => {
        it('preserves sign and magnitude across the safe-integer boundary', () => {
            const big = 9_007_199_254_740_993n; // MAX_SAFE_INTEGER + 2
            const result = narrowBigIntColumn([-big, 0n, big]);

            expect(result).toEqual([Number(-big), 0, Number(big)]);
            expect(result[0]).toBeLessThan(0);
            expect(result[2]).toBeGreaterThan(0);
        });

        it('coerces bigint elements and passes other element types through', () => {
            expect(narrowBigIntColumn([5, 10n, null, undefined])).toEqual([5, 10, null, undefined]);
        });

        it('collapses a high-magnitude narrow span (the reason it must not back comparison extrema)', () => {
            const result = narrowBigIntColumn([
                HIGH_MAGNITUDE - SUB_ULP_DELTA,
                HIGH_MAGNITUDE,
                HIGH_MAGNITUDE + SUB_ULP_DELTA,
            ]) as number[];

            expect(new Set(result).size).toBe(1);
        });

        it('returns the input reference unchanged when the column holds no bigint', () => {
            const values = [1, 2, 3];
            expect(narrowBigIntColumn(values)).toBe(values);
        });

        it('caches by column identity so repeated calls return the same narrowed reference', () => {
            const values = [1n, 2n, 3n];
            const first = narrowBigIntColumn(values);
            expect(narrowBigIntColumn(values)).toBe(first);
        });
    });

    describe('narrowBigIntColumnRelative (offset)', () => {
        it('preserves a high-magnitude narrow span by offsetting against the column minimum', () => {
            const result = narrowBigIntColumnRelative([
                HIGH_MAGNITUDE,
                HIGH_MAGNITUDE + SUB_ULP_DELTA,
                HIGH_MAGNITUDE - SUB_ULP_DELTA,
            ]) as number[];

            // Offsetting by the min in bigint before narrowing keeps the values distinct.
            expect(result).toEqual([100, 200, 0]);
            expect(new Set(result).size).toBe(3);
        });

        it('offsets number elements by the same real minimum and passes null/undefined through', () => {
            expect(narrowBigIntColumnRelative([10n, 25, null, undefined])).toEqual([0, 15, null, undefined]);
        });

        it('returns the input reference unchanged when the column holds no bigint', () => {
            const values = [1, 2, 3];
            expect(narrowBigIntColumnRelative(values)).toBe(values);
        });

        it('caches by column identity so repeated calls return the same narrowed reference', () => {
            const values = [3n, 1n, 2n];
            const first = narrowBigIntColumnRelative(values);
            expect(narrowBigIntColumnRelative(values)).toBe(first);
        });
    });

    describe('epochColumnForTimeScale', () => {
        it('parses ISO 8601 strings to epoch milliseconds on a time scale and clears needsValueOf', () => {
            const iso = ['2024-01-01T00:00:00.000Z', '2024-01-02T00:00:00.000Z'];
            const result = epochColumnForTimeScale('time', iso, false);
            expect(result.values).toEqual([Date.UTC(2024, 0, 1), Date.UTC(2024, 0, 2)]);
            expect(result.needsValueOf).toBe(false);
        });

        it('returns the input reference unchanged on a non-time scale, preserving needsValueOf', () => {
            const iso = ['2024-01-01T00:00:00.000Z'];
            const result = epochColumnForTimeScale('number', iso, false);
            expect(result.values).toBe(iso);
            expect(result.needsValueOf).toBe(false);
        });

        it('returns the input reference unchanged when xNeedsValueOf (Date columns are valueOf-handled)', () => {
            const dates = [new Date('2024-01-01T00:00:00.000Z')];
            const result = epochColumnForTimeScale('time', dates, true);
            expect(result.values).toBe(dates);
            expect(result.needsValueOf).toBe(true);
        });

        it('returns a numeric epoch column unchanged rather than rescanning it', () => {
            const epochs = [Date.UTC(2024, 0, 1), Date.UTC(2024, 0, 2)];
            const result = epochColumnForTimeScale('time', epochs, false);
            expect(result.values).toBe(epochs);
            expect(result.needsValueOf).toBe(false);
        });

        it('caches by column identity so repeated calls return the same parsed reference', () => {
            const iso = ['2024-01-01T00:00:00.000Z', '2024-01-02T00:00:00.000Z'];
            const first = epochColumnForTimeScale('time', iso, false);
            expect(epochColumnForTimeScale('time', iso, false).values).toBe(first.values);
        });
    });
});

describe('aggregationRangeFittingPoints', () => {
    it('bounds the bucket count to the dataset size on a wide continuous domain', () => {
        // A 1-unit smallest interval over a 2^28 domain span yields an unbounded maxRange of
        // nextPowerOf2(2^28) >> 3 = 2^25, which createAggregationIndices cannot allocate.
        const xValues = Array.from({ length: 2200 }, (_, i) => i);
        const maxRange = aggregationRangeFittingPoints(xValues, 0, 2 ** 28, { smallestKeyInterval: 1 });

        expect(maxRange).toBeLessThanOrEqual(nextPowerOf2(xValues.length));
    });

    // Epoch times with a smallest gap of 1 ms. 5000 rows are capped at 8192 buckets.
    const rows = Array.from({ length: 5000 });

    it('gives the cap, not a negative count, for a 14 day range', () => {
        expect(aggregationRangeFittingPoints(rows, 0, 1_209_600_000, { smallestKeyInterval: 1 })).toBe(8192);
    });

    it('gives the cap, not zero, for a 26 day range', () => {
        expect(aggregationRangeFittingPoints(rows, 0, 2_246_400_000, { smallestKeyInterval: 1 })).toBe(8192);
    });

    it('gives the cap, not 16, for a range just above 2^32', () => {
        expect(aggregationRangeFittingPoints(rows, 0, 4_294_967_396, { smallestKeyInterval: 1 })).toBe(8192);
    });
});

describe('createAggregationIndices', () => {
    it('leaves empty split-mode buckets unset on a category domain', () => {
        const count = 64;
        const xValues = Array.from({ length: count }, (_, i) => `c${i}`);
        const yValues = Array.from({ length: count }, (_, i) => i + 1);

        const { indexData, negativeIndexData } = createAggregationIndices(
            xValues,
            yValues,
            yValues,
            Number.NaN,
            Number.NaN,
            16,
            { split: true, xNeedsValueOf: false, yNeedsValueOf: false }
        );

        for (let i = 0; i < 16; i++) {
            expect(indexData[i * AGGREGATION_SPAN + AGGREGATION_INDEX_X_MIN]).not.toBe(AGGREGATION_INDEX_UNSET);
            expect(negativeIndexData![i * AGGREGATION_SPAN + AGGREGATION_INDEX_X_MIN]).toBe(AGGREGATION_INDEX_UNSET);
        }
    });
});

describe('buckets with missing y values', () => {
    const xValues = [0, 1, 2, 3];

    it('keeps the peak of a bucket whose first y is missing', () => {
        const yValues = [undefined, 20, 60, 30];
        const { indexData, valueData } = createAggregationIndices(xValues, yValues, yValues, 0, 3, 1);

        expect(indexData[AGGREGATION_INDEX_Y_MAX]).toBe(2);
        expect(valueData[AGGREGATION_INDEX_Y_MAX]).toBe(60);
    });

    it('keeps the lowest value of a bucket whose first y is missing', () => {
        const yValues = [undefined, 20, 10, 30];
        const { indexData, valueData } = createAggregationIndices(xValues, yValues, yValues, 0, 3, 1);

        expect(indexData[AGGREGATION_INDEX_Y_MIN]).toBe(2);
        expect(valueData[AGGREGATION_INDEX_Y_MIN]).toBe(10);
    });

    it('keeps the negative peak of a split bucket whose first y is missing', () => {
        const yValues = [undefined, -20, -60, -30];
        const { negativeIndexData, negativeValueData } = createAggregationIndices(xValues, yValues, yValues, 0, 3, 1, {
            split: true,
        });

        expect(negativeIndexData![AGGREGATION_INDEX_Y_MIN]).toBe(2);
        expect(negativeValueData![AGGREGATION_INDEX_Y_MIN]).toBe(-60);
    });

    it('keeps the negative value nearest zero of a split bucket whose first y is missing', () => {
        const yValues = [undefined, -20, -10, -30];
        const { negativeIndexData, negativeValueData } = createAggregationIndices(xValues, yValues, yValues, 0, 3, 1, {
            split: true,
        });

        expect(negativeIndexData![AGGREGATION_INDEX_Y_MAX]).toBe(2);
        expect(negativeValueData![AGGREGATION_INDEX_Y_MAX]).toBe(-10);
    });

    it('keeps the peak when merging with a bucket that has no valid y', () => {
        const yValues = [20, 60, undefined, undefined];
        const { indexData, valueData } = createAggregationIndices(xValues, yValues, yValues, 0, 3, 2);
        const merged = compactAggregationIndices(indexData, valueData, 2);

        expect(merged.indexData[AGGREGATION_INDEX_Y_MAX]).toBe(1);
        expect(merged.valueData[AGGREGATION_INDEX_Y_MAX]).toBe(60);
    });

    it('keeps the lowest value when merging with a bucket that has no valid y', () => {
        const yValues = [20, 60, undefined, undefined];
        const { indexData, valueData } = createAggregationIndices(xValues, yValues, yValues, 0, 3, 2);
        const merged = compactAggregationIndices(indexData, valueData, 2);

        expect(merged.indexData[AGGREGATION_INDEX_Y_MIN]).toBe(0);
        expect(merged.valueData[AGGREGATION_INDEX_Y_MIN]).toBe(20);
    });
});

describe('computeExtremesAggregation', () => {
    type Case = {
        length: number;
        domain: [number, number];
        x?: (i: number) => number;
        high?: (i: number) => number;
        low?: (i: number) => number;
        smallestKeyInterval?: number;
    };

    let random: () => number;
    beforeEach(() => {
        random = seedRandom(4721);
    });

    function run({
        length,
        domain,
        x = (i) => i,
        high = () => random() * 100,
        low = () => random() * 100,
        smallestKeyInterval,
    }: Case) {
        const xValues = Array.from({ length }, (_, i) => x(i));
        const highValues = Array.from({ length }, (_, i) => high(i));
        const lowValues = Array.from({ length }, (_, i) => low(i));
        const filters = computeExtremesAggregation(domain, xValues, highValues, lowValues, {
            smallestKeyInterval,
            xNeedsValueOf: false,
            yNeedsValueOf: false,
        });
        return { xValues, filters };
    }

    it.each<[string, Case]>([
        ['empty data', { length: 0, domain: [0, 0] }],
        ['a single data point', { length: 1, domain: [0, 1] }],
        ['500 points', { length: 500, domain: [0, 500] }],
    ])('returns undefined below the threshold: %s', (_name, input) => {
        expect(run(input).filters).toBeUndefined();
    });

    // finestMaxRange is nextPowerOf2(1 / smallest pixel interval) >> 3, where the interval is the
    // smallestKeyInterval over the domain width, or the estimated spacing of the x values.
    it.each<[string, Case & { finestMaxRange?: number }]>([
        ['1000 points, at the threshold', { length: 1000, domain: [0, 1000], finestMaxRange: 128 }],
        ['1200 points', { length: 1200, domain: [0, 1200], finestMaxRange: 256 }],
        ['1500 points', { length: 1500, domain: [0, 1500], finestMaxRange: 256 }],
        ['2000 points', { length: 2000, domain: [0, 2000], finestMaxRange: 256 }],
        ['3000 points', { length: 3000, domain: [0, 3000], finestMaxRange: 512 }],
        ['5000 points', { length: 5000, domain: [0, 5000], finestMaxRange: 1024 }],
        [
            'sparse x, smallestKeyInterval 10',
            { length: 1000, domain: [0, 10000], x: (i) => i * 10, smallestKeyInterval: 10, finestMaxRange: 128 },
        ],
        [
            'x every 2, smallestKeyInterval 2',
            { length: 1200, domain: [0, 2400], x: (i) => i * 2, smallestKeyInterval: 2, finestMaxRange: 256 },
        ],
        ['irregular x intervals', { length: 1200, domain: [0, 1200], x: (i) => i + random() * 0.5 }],
    ])('builds levels from coarse to fine, halving down to the minimum range: %s', (_name, input) => {
        const { filters } = run(input);

        expect(filters).toBeDefined();
        expect(filters![0].maxRange).toBeLessThanOrEqual(AGGREGATION_MIN_RANGE);
        for (let i = 1; i < filters!.length; i++) {
            expect(filters![i].maxRange).toBe(filters![i - 1].maxRange * 2);
            expect(filters![i].maxRange).toBeGreaterThan(AGGREGATION_MIN_RANGE);
        }
        for (const { maxRange, indexData, valueData, midpointIndices } of filters!) {
            expect(indexData).toBeInstanceOf(Uint32Array);
            expect(indexData.length).toBe(maxRange * AGGREGATION_SPAN);
            expect(valueData.length).toBe(maxRange * AGGREGATION_SPAN);
            expect(midpointIndices).toBeInstanceOf(Uint32Array);
            expect(midpointIndices.length).toBe(maxRange);
        }
        if (input.finestMaxRange != null) {
            expect(filters!.at(-1)!.maxRange).toBe(input.finestMaxRange);
        }
    });

    it.each<[string, number, number, number]>([
        ['negative ranges', 1200, -10, -50],
        ['extreme high/low spread', 1000, 1e6, -1e6],
        ['identical high and low', 1200, 50, 50],
    ])('records the constant high and low as every bucket extreme: %s', (_name, length, high, low) => {
        const { filters } = run({ length, domain: [0, length], high: () => high, low: () => low });

        expect(filters).toBeDefined();
        for (const { maxRange, indexData, valueData } of filters!) {
            for (let i = 0; i < maxRange; i++) {
                const aggIndex = i * AGGREGATION_SPAN;
                expect(indexData[aggIndex + AGGREGATION_INDEX_Y_MAX]).not.toBe(AGGREGATION_INDEX_UNSET);
                expect(valueData[aggIndex + AGGREGATION_INDEX_Y_MAX]).toBe(high);
                expect(valueData[aggIndex + AGGREGATION_INDEX_Y_MIN]).toBe(low);
            }
        }
    });

    it.each<[string, Case]>([
        [
            'high rising, low falling',
            { length: 1000, domain: [0, 1000], high: (i) => 50 + i * 0.1, low: (i) => 50 - i * 0.1 },
        ],
        ['high rising', { length: 1500, domain: [0, 1500], high: (i) => i, low: () => 0 }],
        ['low falling', { length: 1500, domain: [0, 1500], high: () => 100, low: (i) => 100 - i }],
    ])('indexes the first, last, highest and lowest datum of every bucket: %s', (_name, input) => {
        const highValues = Array.from({ length: input.length }, (_, i) => input.high!(i));
        const lowValues = Array.from({ length: input.length }, (_, i) => input.low!(i));
        const { filters } = run(input);

        expect(filters).toBeDefined();
        for (const { maxRange, indexData, valueData } of filters!) {
            let previousXMax = -1;
            for (let i = 0; i < maxRange; i++) {
                const aggIndex = i * AGGREGATION_SPAN;
                const xMin = indexData[aggIndex + AGGREGATION_INDEX_X_MIN];
                const xMax = indexData[aggIndex + AGGREGATION_INDEX_X_MAX];
                // Contiguous data: every bucket is set and follows on from the one before.
                expect(xMin).toBe(previousXMax + 1);
                expect(xMax).toBeGreaterThanOrEqual(xMin);
                previousXMax = xMax;

                const bucketHigh = Math.max(...highValues.slice(xMin, xMax + 1));
                const bucketLow = Math.min(...lowValues.slice(xMin, xMax + 1));
                expect(highValues[indexData[aggIndex + AGGREGATION_INDEX_Y_MAX]]).toBe(bucketHigh);
                expect(lowValues[indexData[aggIndex + AGGREGATION_INDEX_Y_MIN]]).toBe(bucketLow);
                expect(valueData[aggIndex + AGGREGATION_INDEX_Y_MAX]).toBe(bucketHigh);
                expect(valueData[aggIndex + AGGREGATION_INDEX_Y_MIN]).toBe(bucketLow);
            }
            expect(previousXMax).toBe(input.length - 1);
        }
    });

    it('leaves buckets inside a gap in the data unset', () => {
        // x runs 0-499, 1000-1499 and 2000-2499.
        const { filters } = run({ length: 1500, domain: [0, 2500], x: (i) => i + 500 * Math.floor(i / 500) });

        expect(filters).toBeDefined();
        for (const { maxRange, indexData } of filters!) {
            const bucketAt = (x: number) => Math.floor((x / 2500) * maxRange) * AGGREGATION_SPAN;
            expect(indexData[bucketAt(750) + AGGREGATION_INDEX_X_MIN]).toBe(AGGREGATION_INDEX_UNSET);
            expect(indexData[bucketAt(1700) + AGGREGATION_INDEX_X_MIN]).toBe(AGGREGATION_INDEX_UNSET);
            expect(indexData[bucketAt(1200) + AGGREGATION_INDEX_X_MIN]).not.toBe(AGGREGATION_INDEX_UNSET);
        }
    });

    it.each<[number, [number, number]]>([
        [3000, [500, 2500]],
        [2000, [500, 1500]],
    ])('starts the first bucket at the domain start: %i points, domain %j', (length, domain) => {
        const { xValues, filters } = run({ length, domain });
        const [d0, d1] = domain;

        expect(filters).toBeDefined();
        for (const { maxRange, indexData } of filters!) {
            // Datums below the domain are dropped, so x = d0 (datum index d0) opens the first bucket.
            expect(indexData[AGGREGATION_INDEX_X_MIN]).toBe(d0);
            for (let i = 0; i < maxRange; i++) {
                const xMinIndex = indexData[i * AGGREGATION_SPAN + AGGREGATION_INDEX_X_MIN];
                expect(xMinIndex).not.toBe(AGGREGATION_INDEX_UNSET);
                expect(xValues[xMinIndex]).toBeGreaterThanOrEqual(d0);
                expect(xValues[xMinIndex]).toBeLessThanOrEqual(d1);
            }
        }
    });
});
