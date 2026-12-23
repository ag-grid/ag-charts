import { describe, expect, it } from 'vitest';

import type { ProcessedData, ScopeProvider } from '../../data/dataModelTypes';
import { stubAggregationDataModel } from '../../test/aggregationStubs';
import { computeOverIndices, describeSingleValueAggregation, generate } from '../../test/singleValueAggregationTests';
import {
    aggregateAreaDataFromDataModel,
    aggregateAreaDataFromDataModelPartial,
    computeAreaAggregation,
} from './areaAggregation';

const series: ScopeProvider = { id: 'series-1' };

describeSingleValueAggregation('Area', {
    compute: computeAreaAggregation,
    aggregate: aggregateAreaDataFromDataModel,
    stubDataModel: (xValues, yValues, domain) => stubAggregationDataModel(xValues, { yValue: yValues }, domain),
    y: (i) => i * 10,
    filterArrays: { metaIndices: Uint32Array, indices: Uint32Array, indexData: Uint32Array, valueData: Float64Array },
});

describe('computeAreaAggregation', () => {
    describe('metaIndices tracking', () => {
        it.each([
            { shape: 'linear', n: 2000, yAt: (i: number) => i * 10 },
            { shape: 'sine', n: 2000, yAt: (i: number) => Math.sin(i / 10) * 100 },
            { shape: 'linear at threshold', n: 1000, yAt: (i: number) => i * 10 },
        ])('should track ascending group boundaries ending on the last index ($shape, $n points)', ({ n, yAt }) => {
            const result = computeOverIndices(computeAreaAggregation, generate(n, yAt));

            expect(result?.length).toBeGreaterThan(0);
            for (const filter of result!) {
                expect(filter.metaIndices.length).toBeGreaterThan(0);
                expect(filter.metaIndices.length).toBeLessThanOrEqual(filter.indices.length);
                for (let i = 1; i < filter.metaIndices.length; i++) {
                    expect(filter.metaIndices[i]).toBeGreaterThanOrEqual(filter.metaIndices[i - 1]);
                }
                expect(filter.metaIndices.at(-1)).toBe(filter.indices.length - 1);
            }
        });
    });
});

describe('aggregateAreaDataFromDataModelPartial', () => {
    it('computes the same immediate level as a full run', () => {
        const xValues = generate(10000, (i) => i);
        const yValues = generate(10000, (i) => Math.sin(i / 10) * 100);
        const dataModel = stubAggregationDataModel(xValues, { yValue: yValues }, [0, 9999]);
        const processedData = {} as ProcessedData<any>;

        const full = aggregateAreaDataFromDataModel('number', dataModel, processedData, 'yValue', series);
        const partial = aggregateAreaDataFromDataModelPartial(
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
