import { describe, expect, it } from 'vitest';

import type { ScaleType } from 'ag-charts-core';

import type { DataModel } from '../data/dataModel';
import type { ProcessedData, ScopeProvider } from '../data/dataModelTypes';
import { BIG } from './bigintExamples';

interface SingleValueAggregationFilter {
    maxRange: number;
    indices: Uint32Array;
}

type TypedArrayConstructor = Uint32ArrayConstructor | Float64ArrayConstructor;

type ComputeAggregation<F> = (
    domain: [number, number],
    xValues: any[],
    yValues: any[],
    options: { xNeedsValueOf: boolean; yNeedsValueOf: boolean }
) => F[] | undefined;

interface SingleValueAggregationSuiteConfig<F extends SingleValueAggregationFilter> {
    compute: ComputeAggregation<F>;
    aggregate: (
        scale: ScaleType,
        dataModel: DataModel<any, any, any>,
        processedData: ProcessedData<any>,
        yKey: string,
        series: ScopeProvider
    ) => F[] | undefined;
    stubDataModel: (xValues: unknown[], yValues: unknown[], domain: unknown[]) => DataModel<any, any, any>;
    /** Default Y value at index `i` for cases that do not depend on the data shape. */
    y: (i: number) => number;
    /** Typed-array fields every filter level must carry. */
    filterArrays: Partial<Record<keyof F, TypedArrayConstructor>>;
}

const series: ScopeProvider = { id: 'series-1' };
const NO_VALUE_OF = { xNeedsValueOf: false, yNeedsValueOf: false };
const DAY_MS = 86_400_000;

export const generate = <T>(n: number, at: (i: number) => T) => Array.from({ length: n }, (_, i) => at(i));

/** Runs `compute` over `yValues` with the index as X, a `[0, n - 1]` domain and no `valueOf` conversion. */
export function computeOverIndices<F>(compute: ComputeAggregation<F>, yValues: unknown[]) {
    return compute(
        [0, yValues.length - 1],
        generate(yValues.length, (i) => i),
        yValues,
        NO_VALUE_OF
    );
}

function expectNonEmptyLevelsWithinRange(result: SingleValueAggregationFilter[] | undefined, length: number) {
    expect(result?.length).toBeGreaterThan(0);
    for (const filter of result!) {
        expect(filter.indices.length).toBeGreaterThan(0);
        expect(Math.max(...filter.indices)).toBeLessThan(length);
    }
}

function expectCoarsestStopsCompacting(result: SingleValueAggregationFilter[]) {
    const coarsestLevel = result[0];
    expect(coarsestLevel.maxRange <= 64 || coarsestLevel.indices.length <= 10).toBe(true);
}

/**
 * Registers the behaviour shared by the single-Y-value cartesian aggregations (line, area, bar): the
 * `compute*Aggregation` level structure and the `aggregate*DataFromDataModel` bigint / ISO 8601 hardening.
 */
export function describeSingleValueAggregation<F extends SingleValueAggregationFilter>(
    name: string,
    { compute, aggregate, stubDataModel, y, filterArrays }: SingleValueAggregationSuiteConfig<F>
) {
    const computeOver = (n: number, yAt: (i: number) => unknown = y) => computeOverIndices(compute, generate(n, yAt));

    describe(`compute${name}Aggregation`, () => {
        describe('threshold behaviour', () => {
            it('should return undefined for datasets below threshold (< 1000 points)', () => {
                expect(computeOver(999)).toBeUndefined();
            });

            it('should return aggregation filters for datasets at threshold (1000 points)', () => {
                const result = computeOver(1000);

                expect(result?.length).toBeGreaterThan(0);
                expect(result![0].maxRange).toBeLessThanOrEqual(64);
                expect(result![0].indices.length).toBeGreaterThan(0);
            });

            it('should return aggregation filters for large datasets (> 1000 points)', () => {
                const result = computeOver(5000);

                expect(result?.length).toBeGreaterThan(0);
                for (let i = 1; i < result!.length; i++) {
                    expect(result![i].maxRange).toBe(result![i - 1].maxRange * 2);
                }
                expectCoarsestStopsCompacting(result!);
            });
        });

        describe('multi-level filter generation', () => {
            it('should generate levels ordered from coarse to fine, stopping at maxRange <= 64 or indices <= 10', () => {
                const result = computeOver(10000);

                expect(result?.length).toBeGreaterThan(1);
                for (let i = 1; i < result!.length; i++) {
                    expect(result![i].maxRange).toBeGreaterThan(result![i - 1].maxRange);
                }
                expectCoarsestStopsCompacting(result!);
            });
        });

        describe('edge cases', () => {
            it.each([
                { shape: 'uniform', yAt: () => 42 },
                { shape: 'zero', yAt: () => 0 },
                { shape: 'negative', yAt: (i: number) => -Math.abs(Math.sin(i / 10) * 100) },
                { shape: 'mixed positive and negative', yAt: (i: number) => Math.sin(i / 10) * 100 },
                { shape: 'monotonically increasing', yAt: (i: number) => i },
                { shape: 'monotonically decreasing', yAt: (i: number) => 2000 - i },
            ])('should keep every level non-empty and in range for $shape Y values', ({ yAt }) => {
                expectNonEmptyLevelsWithinRange(computeOver(2000, yAt), 2000);
            });

            it('should handle NaN domain (categorical X axis)', () => {
                const xValues = generate(2000, (i) => `category-${i}`);
                const result = compute(
                    [Number.NaN, Number.NaN],
                    xValues,
                    generate(2000, (i) => i),
                    NO_VALUE_OF
                );

                expectNonEmptyLevelsWithinRange(result, xValues.length);
            });
        });

        describe('valueOf conversion flags', () => {
            const startDate = new Date('2020-01-01').getTime();
            const dates = generate(2000, (i) => new Date(startDate + i * DAY_MS));
            const wrapped = generate(2000, (i) => ({ valueOf: () => y(i) }));

            it.each([
                { flags: 'xNeedsValueOf', xValues: dates, yValues: generate(2000, y), x: true, yFlag: false },
                { flags: 'yNeedsValueOf', xValues: generate(2000, (i) => i), yValues: wrapped, x: false, yFlag: true },
                { flags: 'xNeedsValueOf and yNeedsValueOf', xValues: dates, yValues: wrapped, x: true, yFlag: true },
            ])('should handle $flags = true', ({ xValues, yValues, x, yFlag }) => {
                const domain: [number, number] = x ? [startDate, startDate + 1999 * DAY_MS] : [0, 1999];
                const result = compute(domain, xValues, yValues, { xNeedsValueOf: x, yNeedsValueOf: yFlag });

                expectNonEmptyLevelsWithinRange(result, 2000);
            });
        });

        describe('filter structure', () => {
            it('should return filters with correct structure and indices within the data range', () => {
                const result = computeOver(2000);

                expectNonEmptyLevelsWithinRange(result, 2000);
                for (const filter of result!) {
                    expect(filter.maxRange).toBeGreaterThan(0);
                    for (const field of Object.keys(filterArrays) as Array<keyof F>) {
                        expect(filter[field]).toBeInstanceOf(filterArrays[field]);
                    }
                }
            });
        });
    });

    describe(`aggregate${name}DataFromDataModel - bigint and ISO 8601 time values (render hardening)`, () => {
        const N = 2000;
        const startMs = Date.UTC(2024, 0, 1);
        const bigintRamp = generate(N, (i) => BIG + BigInt(i) * 1_000_000_000n);
        const isoStrings = generate(N, (i) => new Date(startMs + i * 60_000).toISOString());
        const bigintEpochs = generate(N, (i) => 1_700_000_000_000n + BigInt(i) * 60_000n);

        it.each([
            {
                label: 'bigint Y past MAX_SAFE_INTEGER',
                scale: 'number' as const,
                xValues: generate(N, (i) => i),
                yValues: bigintRamp,
                domain: [0, N - 1],
            },
            {
                label: 'bigint X on a number axis',
                scale: 'number' as const,
                xValues: bigintRamp,
                yValues: generate(N, (i) => Math.sin(i / 10)),
                domain: [bigintRamp[0], bigintRamp[N - 1]],
            },
            {
                label: 'bigint epoch X on a time axis',
                scale: 'time' as const,
                xValues: bigintEpochs,
                yValues: generate(N, (i) => Math.sin(i / 10)),
                domain: [bigintEpochs[0], bigintEpochs[N - 1]],
            },
            {
                label: 'ISO 8601 X on a time axis',
                scale: 'time' as const,
                xValues: isoStrings,
                yValues: generate(N, (i) => Math.sin(i / 10)),
                domain: [new Date(isoStrings[0]), new Date(isoStrings[N - 1])],
            },
        ])('aggregates $label', ({ scale, xValues, yValues, domain }) => {
            const result = aggregate(
                scale,
                stubDataModel(xValues, yValues, domain),
                {} as ProcessedData<any>,
                'yValue',
                series
            );

            expect(result?.[0].indices.length).toBeGreaterThan(0);
        });

        // The domain min must be subtracted in bigint before narrowing, or X values closer than one double
        // ULP collapse onto one value and the per-bucket X extrema are lost.
        it('downsampling keeps the true min/max X when the X span is below the double ULP at that magnitude', () => {
            const BASE = 2n ** 60n + 123_456_789n;
            const DELTA = 100n;
            const xValues = generate(N, () => BASE);
            xValues[1000] = BASE + DELTA;
            xValues[1500] = BASE - DELTA;

            const result = aggregate(
                'number',
                stubDataModel(
                    xValues,
                    generate(N, () => 0),
                    [BASE - DELTA, BASE + DELTA]
                ),
                {} as ProcessedData<any>,
                'yValue',
                series
            );
            expect(result).toBeDefined();

            const selectedX: bigint[] = [];
            for (const filter of result!) for (const idx of filter.indices) selectedX.push(xValues[idx]);

            expect(selectedX.reduce((a, b) => (b < a ? b : a), selectedX[0])).toBe(BASE - DELTA);
            expect(selectedX.reduce((a, b) => (b > a ? b : a), selectedX[0])).toBe(BASE + DELTA);
        });
    });
}
