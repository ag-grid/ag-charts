import { describe, expect, it } from 'vitest';

import type { ProcessedData, ScopeProvider } from '../../data/dataModelTypes';
import { stubAggregationDataModel } from '../../test/aggregationStubs';
import { computeOverIndices, describeSingleValueAggregation, generate } from '../../test/singleValueAggregationTests';
import {
    aggregateLineDataFromDataModel,
    aggregateLineDataFromDataModelPartial,
    computeLineAggregation,
} from './lineAggregation';

const series: ScopeProvider = { id: 'series-1' };
// Line aggregation resolves both x and y through `resolveColumnById`.
const stubLineDataModel = (xValues: unknown[], yValues: unknown[], domain: unknown[]) =>
    stubAggregationDataModel([], { xValue: xValues, yValue: yValues }, domain);

describeSingleValueAggregation('Line', {
    compute: computeLineAggregation,
    aggregate: aggregateLineDataFromDataModel,
    stubDataModel: stubLineDataModel,
    y: (i) => Math.sin(i / 10),
    filterArrays: { indices: Uint32Array },
});

describe('computeLineAggregation', () => {
    const computeLine = (yValues: unknown[]) => computeOverIndices(computeLineAggregation, yValues);

    describe('rows listed for a level', () => {
        const options = { xNeedsValueOf: false, yNeedsValueOf: false, targetRange: 64 };
        const domain: [number, number] = [0, 100];

        // Each group of 400 rows falls into a bucket of its own, 0.4 wide in x.
        const groupOfRows = (x: number) => generate(400, (i) => x + i / 1000);

        // Flat at 5, apart from a high at 100, 700 and 1000 and a low at 250 and 500.
        const createYValues = () => {
            const yValues = generate(1200, () => 5);
            yValues[100] = 9;
            yValues[250] = 1;
            yValues[500] = 1;
            yValues[700] = 9;
            yValues[1000] = 7;
            return yValues;
        };

        it('should be the first, highest, lowest and last row of each bucket', () => {
            const xValues = [...groupOfRows(0), ...groupOfRows(50), ...groupOfRows(99)];

            const [level] = computeLineAggregation(domain, xValues, createYValues(), options)!;

            expect(Array.from(level.indices)).toEqual([0, 100, 250, 399, 400, 500, 700, 799, 800, 1000, 1199]);
        });

        it('should be in row order when x is out of order', () => {
            const xValues = [...groupOfRows(99), ...groupOfRows(0), ...groupOfRows(50)];

            const [level] = computeLineAggregation(domain, xValues, createYValues(), options)!;

            expect(Array.from(level.indices)).toEqual([0, 100, 250, 399, 400, 500, 700, 799, 800, 1000, 1199]);
        });

        it('should replace an earlier list of the same length', () => {
            const xValues = [...groupOfRows(0), ...groupOfRows(50), ...groupOfRows(99)];
            const existingFilters = computeLineAggregation(domain, xValues, createYValues(), options)!;
            const yValues = createYValues();
            yValues[100] = 5;
            yValues[101] = 9;

            const [level] = computeLineAggregation(domain, xValues, yValues, { ...options, existingFilters })!;

            expect(Array.from(level.indices)).toEqual([0, 101, 250, 399, 400, 500, 700, 799, 800, 1000, 1199]);
        });

        it('should leave out a row that rounding stored in the bucket before its own', () => {
            // With 64 buckets over [0, 98], x = 49 is the start of bucket 32, but scaling rounds it down into bucket 31.
            const xValues = [...generate(400, () => 0), ...generate(400, () => 48.9), 49, ...generate(400, () => 98)];
            const yValues = generate(1201, () => 5);

            const [level] = computeLineAggregation([0, 98], xValues, yValues, options)!;

            expect(Array.from(level.indices)).toEqual([0, 400, 801]);
        });
    });

    describe('multi-level filter generation', () => {
        it('should have fewer indices in coarser levels', () => {
            const result = computeLine(generate(10000, (i) => Math.sin(i / 10)));

            expect(result?.length).toBeGreaterThan(1);
            for (let i = 1; i < result!.length; i++) {
                expect(result![i].indices.length).toBeGreaterThanOrEqual(result![i - 1].indices.length);
            }
        });
    });

    describe('extrema correctness', () => {
        it.each([
            { extreme: 'minimum', index: 500, value: -1000 },
            { extreme: 'maximum', index: 1500, value: 10000 },
        ])('should include points with $extreme Y values', ({ index, value }) => {
            const yValues = generate(2000, (i) => i);
            yValues[index] = value;

            const result = computeLine(yValues);

            expect(result?.some((filter) => filter.indices.includes(index))).toBe(true);
        });

        it('should preserve sine wave peaks and troughs', () => {
            const yValues = generate(5000, (i) => Math.sin(i / 100));

            const result = computeLine(yValues);

            expect(result?.length).toBeGreaterThan(0);
            const includedYValues = Array.from(result!.at(-1)!.indices, (i) => yValues[i]);
            expect(includedYValues.some((y) => y > 0.9)).toBe(true);
            expect(includedYValues.some((y) => y < -0.9)).toBe(true);
        });
    });

    describe('edge cases', () => {
        it('should handle null values in data', () => {
            const nullIndices = [100, 200, 300];
            const yValues: unknown[] = generate(2000, (i) => i);
            yValues[100] = null;
            yValues[200] = null;
            yValues[300] = undefined;

            const result = computeLine(yValues);

            expect(result?.length).toBeGreaterThan(0);
            for (const filter of result!) {
                expect(filter.indices.length).toBeGreaterThan(0);
                expect(Array.from(filter.indices).filter((index) => nullIndices.includes(index))).toEqual([]);
            }
        });

        it('should handle monotonically increasing values', () => {
            const result = computeLine(generate(3000, (i) => i));

            expect(result?.length).toBeGreaterThan(0);
            const finestFilter = result!.at(-1)!;
            expect(finestFilter.indices.includes(0)).toBe(true);
            expect(finestFilter.indices.includes(2999)).toBe(true);
        });
    });

    describe('filter structure', () => {
        it('should have indices in ascending order', () => {
            const result = computeLine(generate(2000, (i) => Math.sin(i / 10)));

            expect(result?.length).toBeGreaterThan(0);
            for (const filter of result!) {
                for (let i = 1; i < filter.indices.length; i++) {
                    expect(filter.indices[i]).toBeGreaterThan(filter.indices[i - 1]);
                }
            }
        });
    });
});

describe('aggregateLineDataFromDataModel - bigint downsampling fidelity (high magnitude, narrow range)', () => {
    // When the Y span is below the double ULP at that magnitude, the endpoints must be subtracted in bigint
    // before narrowing or distinct values collapse onto one double and the extrema are lost.
    it('captures the true min/max when the Y span is below the double ULP at that magnitude', () => {
        const N = 2000;
        const BASE = 2n ** 60n + 123_456_789n; // off the power-of-2 boundary: uniform ULP (256) around it
        const DELTA = 100n; // < half-ULP (128), so BASE, BASE ± DELTA all narrow to the same double
        const spikeIndex = 1000; // interior to its bucket, so a collapsed downsampler cannot surface it
        const dipIndex = 1500;

        const xValues = generate(N, (i) => i);
        const yValues = generate(N, () => BASE);
        yValues[spikeIndex] = BASE + DELTA;
        yValues[dipIndex] = BASE - DELTA;
        const domain = [0, N - 1];

        const result = aggregateLineDataFromDataModel(
            'number',
            stubLineDataModel(xValues, yValues, domain),
            {} as ProcessedData<any>,
            'yValue',
            series
        );
        expect(result).toBeDefined();

        // Coarsest level: the spike/dip share a bucket with baseline neighbours but must still surface.
        const coarsest = result!.reduce((a, b) => (b.maxRange < a.maxRange ? b : a), result![0]);
        // A naive narrow collapses the span to zero width, leaving this level empty and the series blank.
        expect(coarsest.indices.length).toBeGreaterThan(0);

        const selectedY = Array.from(coarsest.indices, (idx) => yValues[idx]);
        const maxSelected = selectedY.reduce((a, b) => (b > a ? b : a), selectedY[0]);
        const minSelected = selectedY.reduce((a, b) => (b < a ? b : a), selectedY[0]);

        expect(maxSelected).toBe(BASE + DELTA);
        expect(minSelected).toBe(BASE - DELTA);
    });
});

describe('aggregateLineDataFromDataModelPartial', () => {
    it('computes the same immediate level as a full run', () => {
        const xValues = generate(10000, (i) => i);
        const yValues = generate(10000, (i) => Math.sin(i / 10) * 100);
        const dataModel = stubLineDataModel(xValues, yValues, [0, 9999]);
        const processedData = {} as ProcessedData<any>;

        const full = aggregateLineDataFromDataModel('number', dataModel, processedData, 'yValue', series);
        const partial = aggregateLineDataFromDataModelPartial(
            'number',
            dataModel,
            processedData,
            'yValue',
            series,
            800
        );

        // 1024 is the next power of 2 above the 800 pixel target range.
        const fullLevel = full?.find((level) => level.maxRange === 1024);

        expect(full?.length).toBeGreaterThan(1);
        // `valueData` holds x values scaled to the level each run started from, so it can differ.
        expect(partial?.immediate).toEqual([{ ...fullLevel, valueData: expect.any(Float64Array) }]);
    });
});
