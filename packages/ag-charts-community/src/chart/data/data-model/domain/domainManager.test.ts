import { describe, expect, it } from 'vitest';

import type { DataModelOptions, ProcessedData } from '../../dataModelTypes';
import type { DataSetTransaction } from '../../dataSet';
import {
    categoryKey,
    createDataModel,
    dataSetSources,
    rangeKey,
    value,
    verifyReprocessMatchesBaseline,
} from '../test/testUtils';

/**
 * A data model with domain banding over `size` rows of `row(i)`, its sources, and the result of processing them once.
 */
function bandedScenario({
    size,
    banding: [minDataSizeForBanding, targetBandCount],
    row = (i) => ({ x: i, y: i * 10 }),
    props = [rangeKey('x'), value('y')],
}: {
    size: number;
    banding: [number, number];
    row?: (i: number) => any;
    props?: DataModelOptions<any, undefined>['props'];
}) {
    const dataModel = createDataModel({
        props,
        domainBandingConfig: { minDataSizeForBanding, targetBandCount, enableBanding: true },
    });
    const initialData = Array.from({ length: size }, (_, i) => row(i));
    const { dataSet, sources } = dataSetSources(initialData);
    const processedData = dataModel.processData(sources)!;

    return { dataModel, dataSet, sources, processedData, initialData };
}

const domainOf = (data: ProcessedData<any>) => ({
    keys: data.domain.keys,
    values: data.domain.values,
    count: data.input.count,
});

/** `[totalBands, dirtyBands]` for the key and the value property's banded domains. */
const bandCounts = (data: ProcessedData<any>) => {
    const { keyDefs, valueDefs } = data.optimizations!.domainBanding!;
    return [keyDefs[0], valueDefs[0]].map(({ stats }) => [stats!.totalBands, stats!.dirtyBands]);
};

const scroll =
    (count: number, from: number) =>
    (data: { x: number; y: number }[]): DataSetTransaction<unknown> => ({
        remove: data.slice(0, count),
        append: Array.from({ length: count }, (_, i) => ({ x: from + i, y: (from + i) * 10 })),
    });

type DomainCase = {
    size: number;
    banding: [number, number];
    row?: (i: number) => any;
    props?: DataModelOptions<any, undefined>['props'];
    transaction: (data: any[]) => DataSetTransaction<unknown>;
    initial: { keys: unknown[][]; values: unknown[][] };
    expected: { keys: unknown[][]; values: unknown[][]; count: number };
};

const DOMAIN_CASES: Record<string, DomainCase> = {
    'appending to a large dataset': {
        size: 200,
        banding: [100, 5],
        transaction: () => ({ append: [200, 201, 202].map((x) => ({ x, y: x * 10 })) }),
        initial: { keys: [[0, 199]], values: [[0, 1990]] },
        expected: { keys: [[0, 202]], values: [[0, 2020]], count: 203 },
    },
    'prepending to a large dataset': {
        size: 150,
        banding: [100, 5],
        row: (i) => ({ x: i + 10, y: (i + 10) * 10 }),
        transaction: () => ({ prepend: [7, 8, 9].map((x) => ({ x, y: x * 10 })) }),
        initial: { keys: [[10, 159]], values: [[100, 1590]] },
        expected: { keys: [[7, 159]], values: [[70, 1590]], count: 153 },
    },
    'mixed insert/remove operations': {
        size: 100,
        banding: [50, 4],
        row: (i) => ({ x: i * 2, y: i * 20 }),
        transaction: (data) => ({
            remove: [data[25], data[50], data[75]],
            prepend: [{ x: -2, y: -20 }],
            append: [
                { x: 200, y: 2000 },
                { x: 202, y: 2020 },
            ],
        }),
        initial: { keys: [[0, 198]], values: [[0, 1980]] },
        expected: { keys: [[-2, 202]], values: [[-20, 2020]], count: 100 },
    },
    'removing the boundary values': {
        size: 60,
        banding: [50, 3],
        transaction: (data) => ({ remove: [data[0], data[59]] }),
        initial: { keys: [[0, 59]], values: [[0, 590]] },
        expected: { keys: [[1, 58]], values: [[10, 580]], count: 58 },
    },
    'removing all values from a band': {
        size: 20,
        banding: [20, 4],
        transaction: (data) => ({ remove: data.slice(0, 5) }),
        initial: { keys: [[0, 19]], values: [[0, 190]] },
        expected: { keys: [[5, 19]], values: [[50, 190]], count: 15 },
    },
    'the transition from non-banded to banded mode': {
        size: 50,
        banding: [100, 5],
        transaction: () => ({ append: Array.from({ length: 60 }, (_, i) => ({ x: i + 50, y: (i + 50) * 10 })) }),
        initial: { keys: [[0, 49]], values: [[0, 490]] },
        expected: { keys: [[0, 109]], values: [[0, 1090]], count: 110 },
    },
    'a category key, which is not banded': {
        size: 100,
        banding: [10, 5],
        row: (i) => ({ category: 'ABCDE'[i % 5], value: i * 10 }),
        props: [categoryKey('category'), value('value')],
        transaction: () => ({ append: [{ category: 'F', value: 1000 }] }),
        initial: { keys: [['A', 'B', 'C', 'D', 'E']], values: [[0, 990]] },
        expected: { keys: [['A', 'B', 'C', 'D', 'E', 'F']], values: [[0, 1000]], count: 101 },
    },
};

describe('DomainManager', () => {
    describe('banded domain optimization', () => {
        it.each(Object.entries(DOMAIN_CASES))(
            'should update the domain incrementally for %s',
            (_name, { size, banding, row, props, transaction, initial, expected }) => {
                const { dataModel, dataSet, sources, initialData, processedData } = bandedScenario({
                    size,
                    banding,
                    row,
                    props,
                });
                expect(domainOf(processedData)).toEqual({ ...initial, count: size });

                dataSet.addTransaction(transaction(initialData));
                const reprocessed = dataModel.reprocessData(processedData, undefined, undefined);

                verifyReprocessMatchesBaseline(dataModel, reprocessed, sources);
                expect(domainOf(reprocessed)).toEqual(expected);
            }
        );

        it('should continue extending the domain across successive prepends', () => {
            const { dataModel, dataSet, sources, ...scenario } = bandedScenario({
                size: 600,
                banding: [100, 5],
                row: (i) => ({ x: i, y: i }),
            });
            let processedData: ProcessedData<any> = scenario.processedData;
            expect(processedData.domain.keys).toEqual([[0, 599]]);
            expect(processedData.domain.values).toEqual([[0, 599]]);

            for (let iteration = 0; iteration < 5; iteration++) {
                const newValue = -1 - iteration;
                dataSet.addTransaction({ prepend: [{ x: newValue, y: newValue }] });

                processedData = dataModel.reprocessData(processedData, undefined, undefined);
                verifyReprocessMatchesBaseline(dataModel, processedData, sources);

                expect(domainOf(processedData)).toEqual({
                    keys: [[newValue, 599]],
                    values: [[newValue, 599]],
                    count: 600 + iteration + 1,
                });
            }
        });

        it('should rebalance bands when data size changes significantly', () => {
            // Start with dataset just above banding threshold
            const { dataModel, dataSet, sources, initialData, processedData } = bandedScenario({
                size: 10,
                banding: [5, 3],
            });

            expect(processedData.domain.keys).toEqual([[0, 9]]);
            expect(processedData.domain.values).toEqual([[0, 90]]);

            const appendData = Array.from({ length: 10 }, (_, i) => ({
                x: i + 10,
                y: (i + 10) * 10,
            }));
            dataSet.addTransaction({ append: appendData });

            const reprocessed = dataModel.reprocessData(processedData, undefined, undefined);
            verifyReprocessMatchesBaseline(dataModel, reprocessed, sources);

            expect(domainOf(reprocessed)).toEqual({ keys: [[0, 19]], values: [[0, 190]], count: 20 });

            const toRemove = initialData.slice(0, 5);
            dataSet.addTransaction({ remove: toRemove });

            const reprocessed2 = dataModel.reprocessData(reprocessed, undefined, undefined);
            verifyReprocessMatchesBaseline(dataModel, reprocessed2, sources);

            expect(domainOf(reprocessed2)).toEqual({ keys: [[5, 19]], values: [[50, 190]], count: 15 });

            // `initialData` is the DataSet's own array, already trimmed to x=5..19, so this leaves x=5..9.
            const toRemoveMore = [...initialData.slice(5), ...appendData.slice(0, 7)];
            dataSet.addTransaction({ remove: toRemoveMore });

            const reprocessed3 = dataModel.reprocessData(reprocessed2, undefined, undefined);
            verifyReprocessMatchesBaseline(dataModel, reprocessed3, sources);

            expect(domainOf(reprocessed3)).toEqual({ keys: [[5, 9]], values: [[50, 90]], count: 5 });
        });

        describe('scrolling data operations with banding', () => {
            it('should only rescan the bands a repeated 10-item scroll dirties', () => {
                const { dataModel, dataSet, sources, ...scenario } = bandedScenario({ size: 1200, banding: [100, 10] });
                let processedData: ProcessedData<any> = scenario.processedData;
                const bandCountsPerScroll = [];

                for (let iteration = 1; iteration <= 5; iteration++) {
                    dataSet.addTransaction(scroll(10, 1190 + iteration * 10)(dataSet.data));
                    processedData = dataModel.reprocessData(processedData, undefined, undefined);
                    verifyReprocessMatchesBaseline(dataModel, processedData, sources);

                    expect(domainOf(processedData)).toEqual({
                        keys: [[iteration * 10, 1199 + iteration * 10]],
                        values: [[iteration * 100, 11990 + iteration * 100]],
                        count: 1200,
                    });
                    bandCountsPerScroll.push(bandCounts(processedData));
                }

                // The first reprocess builds the bands, so all are dirty; after that only the first and last are.
                const allDirty = [10, 10];
                const firstAndLastDirty = [11, 2];
                expect(bandCountsPerScroll).toEqual([
                    [allDirty, allDirty],
                    ...Array.from({ length: 4 }, () => [firstAndLastDirty, firstAndLastDirty]),
                ]);
            });

            it('should only mark affected bands dirty when scrolling (5 bands, 1200 items)', () => {
                // The high-freq-multi-chart example's pattern: remove the first datum, append one.
                const { dataModel, dataSet, sources, processedData } = bandedScenario({
                    size: 1200,
                    banding: [100, 5],
                    row: (i) => ({ time: i, value: i * 10 }),
                    props: [rangeKey('time'), value('value')],
                });
                const scrollOne = (time: number) =>
                    dataSet.addTransaction({ remove: [dataSet.data[0]], append: [{ time, value: time * 10 }] });

                scrollOne(1200);
                const reprocessed1 = dataModel.reprocessData(processedData, undefined, undefined);
                verifyReprocessMatchesBaseline(dataModel, reprocessed1, sources);
                expect(domainOf(reprocessed1)).toEqual({ keys: [[1, 1200]], values: [[10, 12000]], count: 1200 });
                // Bands are built on the first reprocess, so all are dirty.
                expect(bandCounts(reprocessed1)).toEqual([
                    [5, 5],
                    [5, 5],
                ]);

                scrollOne(1201);
                const reprocessed2 = dataModel.reprocessData(reprocessed1, undefined, undefined);
                verifyReprocessMatchesBaseline(dataModel, reprocessed2, sources);
                expect(domainOf(reprocessed2)).toEqual({ keys: [[2, 1201]], values: [[20, 12010]], count: 1200 });
                // Band 0 is dirty from the removal and a full last band spawns a new one on append.
                expect(bandCounts(reprocessed2)).toEqual([
                    [6, 2],
                    [6, 2],
                ]);
            });
        });

        it('should efficiently handle append-heavy workloads', () => {
            const { dataModel, dataSet, processedData } = bandedScenario({
                size: 1000,
                banding: [100, 10],
                row: (i) => ({ timestamp: i * 1000, value: Math.sin(i / 100) * 100 }),
                props: [rangeKey('timestamp'), value('value')],
            });

            // Simulate multiple rapid append operations (like real-time data)
            for (let batch = 0; batch < 10; batch++) {
                const batchData = Array.from({ length: 10 }, (_, i) => ({
                    timestamp: (1000 + batch * 10 + i) * 1000,
                    value: Math.sin((1000 + batch * 10 + i) / 100) * 100,
                }));
                dataSet.addTransaction({ append: batchData });
            }

            const reprocessed = dataModel.reprocessData(processedData, undefined, undefined);

            // Should handle 100 new data points efficiently
            expect(reprocessed.input.count).toBe(1100);
            expect(reprocessed.domain.keys[0][0]).toBe(0);
            expect(reprocessed.domain.keys[0][1]).toBe(1099000);

            // Value domain should reflect the sine wave range
            expect(reprocessed.domain.values[0][0]).toBeCloseTo(-100, 0);
            expect(reprocessed.domain.values[0][1]).toBeCloseTo(100, 0);
        });
    });
});
