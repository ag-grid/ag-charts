import { describe, expect, it } from 'vitest';

import type { LogIssue } from 'ag-charts-core';
import { testLogger } from 'ag-charts-test';

import type { CachedData } from './caching';
import { DataController } from './dataController';
import type { DataModelOptions, DatumPropertyDefinition } from './dataModel';
import { DOMAIN_BANDS } from './dataModelTypes';
import { DataSet } from './dataSet';

describe('DataController', () => {
    let controller: DataController;
    let data: Record<string, number>[];

    beforeEach(() => {
        controller = new DataController('standalone', false, undefined, testLogger);
        data = [];
    });

    it('should merge compatible requests with identical definitions', async () => {
        const def = {
            props: [
                {
                    id: 'keyProp1-key',
                    property: 'keyProp1',
                    type: 'key' as const,
                    valueType: 'category' as const,
                },
                {
                    property: 'valueProp1',
                    type: 'value' as const,
                    valueType: 'range' as const,
                },
            ],
        };
        const dataSet = new DataSet(data, testLogger);
        const promise1 = controller.request('test1', dataSet, def);
        const promise2 = controller.request('test2', dataSet, def);

        controller.execute(undefined, undefined);
        const results = await Promise.all([promise1, promise2]);

        expect(results[0]).toEqual(results[1]);
        expect(results[0].processedData.defs.keys).toHaveLength(1);
        expect(results[0].processedData.defs.values).toHaveLength(1);
    });

    it('should merge compatible requests with different ids', async () => {
        const dataSet = new DataSet(data, testLogger);
        const promise1 = controller.request('test1', dataSet, {
            props: [
                {
                    id: 'keyProp1-key',
                    property: 'keyProp1',
                    type: 'key',
                    valueType: 'category',
                },
                {
                    property: 'valueProp1',
                    type: 'value',
                    valueType: 'range',
                },
            ],
        });

        const promise2 = controller.request('test2', dataSet, {
            props: [
                {
                    id: 'keyProp2-key',
                    property: 'keyProp1',
                    type: 'key',
                    valueType: 'category',
                },
                {
                    property: 'valueProp1',
                    type: 'value',
                    valueType: 'range',
                },
            ],
        });

        controller.execute(undefined, undefined);
        const results = await Promise.all([promise1, promise2]);

        expect(results[0]).toEqual(results[1]);
        expect(results[0].processedData.defs.keys).toHaveLength(1);
        expect(results[0].processedData.defs.values).toHaveLength(1);
    });

    it('should not merge incompatible requests', async () => {
        const promise1 = controller.request('test1', new DataSet(data, testLogger), {
            props: [
                {
                    id: 'keyProp1-key',
                    property: 'keyProp1',
                    type: 'key',
                    valueType: 'category',
                },
                {
                    property: 'valueProp1',
                    type: 'value',
                    valueType: 'range',
                },
            ],
        });

        const promise2 = controller.request('test2', new DataSet(data, testLogger), {
            props: [
                {
                    id: 'keyProp2-key',
                    property: 'keyProp2',
                    type: 'key',
                    valueType: 'category',
                },
                {
                    property: 'valueProp1',
                    type: 'value',
                    valueType: 'range',
                },
            ],
        });

        controller.execute(undefined, undefined);
        const results = await Promise.all([promise1, promise2]);

        expect(results[0]).not.toEqual(results[1]);
        expect(results[0].processedData.defs.keys).toHaveLength(1);
        expect(results[0].processedData.defs.values).toHaveLength(1);
        expect(results[1].processedData.defs.keys).toHaveLength(1);
        expect(results[1].processedData.defs.values).toHaveLength(1);
    });

    it('should merge compatible requests', async () => {
        const dataSet = new DataSet(data, testLogger);
        const promise1 = controller.request('test1', dataSet, {
            props: [
                {
                    id: 'keyProp1-key',
                    property: 'keyProp1',
                    type: 'key',
                    valueType: 'category',
                },
                {
                    id: 'valueProp1-key',
                    property: 'valueProp1',
                    type: 'value',
                    valueType: 'range',
                },
                {
                    id: 'valueProp2-key',
                    property: 'valueProp2',
                    type: 'value',
                    valueType: 'range',
                },
            ],
        });

        const promise2 = controller.request('test2', dataSet, {
            props: [
                {
                    id: 'keyProp1-key',
                    property: 'keyProp1',
                    type: 'key',
                    valueType: 'category',
                },
                {
                    id: 'valueProp1-key',
                    property: 'valueProp2',
                    type: 'value',
                    valueType: 'range',
                },
                {
                    id: 'valueProp2-key',
                    property: 'valueProp1',
                    type: 'value',
                    valueType: 'range',
                },
            ],
        });

        controller.execute(undefined, undefined);
        const results = await Promise.all([promise1, promise2]);

        const test1ValueProp1DataIdx = results[0].dataModel.resolveProcessedDataDefById(
            { id: 'test1' },
            'valueProp1-key'
        );

        const test2ValueProp1DataIdx = results[0].dataModel.resolveProcessedDataDefById(
            { id: 'test2' },
            'valueProp1-key'
        );

        expect(results[0]).toEqual(results[1]);

        expect(test1ValueProp1DataIdx).not.toEqual(test2ValueProp1DataIdx);

        expect(results[0].processedData.defs.keys).toHaveLength(1);
        expect(results[0].processedData.defs.values).toHaveLength(2);

        expect(results[0].processedData.defs.keys[0].idsMap?.size).toEqual(2);
        expect(results[0].processedData.defs.keys[0].idsMap).toEqual(
            new Map([
                ['test1', new Set(['keyProp1-key'])],
                ['test2', new Set(['keyProp1-key'])],
            ])
        );

        expect(results[0].processedData.defs.values[0].idsMap?.size).toEqual(2);
        expect(results[0].processedData.defs.values[0].idsMap).toEqual(
            new Map([
                ['test1', new Set(['valueProp1-key'])],
                ['test2', new Set(['valueProp2-key'])],
            ])
        );

        expect(results[0].processedData.defs.values[1].idsMap?.size).toEqual(2);
        expect(results[0].processedData.defs.values[1].idsMap).toEqual(
            new Map([
                ['test1', new Set(['valueProp2-key'])],
                ['test2', new Set(['valueProp1-key'])],
            ])
        );
    });

    it('should not leak scopes', async () => {
        data = [
            { keyProp1: 2020, valueProp1: 100 },
            { keyProp1: 2021, valueProp1: 200 },
            { keyProp1: 2022, valueProp1: 300 },
        ];

        const promise1 = controller.request('test1', new DataSet(data, testLogger), {
            props: [
                {
                    id: 'keyProp1-key',
                    property: 'keyProp1',
                    type: 'key',
                    valueType: 'category',
                },
                {
                    id: 'valueProp1-key',
                    property: 'valueProp1',
                    type: 'value',
                    valueType: 'range',
                },
            ],
        });

        controller.execute(undefined, undefined);
        const results = await Promise.all([promise1]);

        expect(results[0].processedData.keys).toEqual([new Map([['test1', [2020, 2021, 2022]]])]);
        expect(results[0].processedData.columns).toEqual([[100, 200, 300]]);
    });

    it('reports a key missing from every datum through the logger as a warning', async () => {
        const issues: LogIssue[] = [];
        const stop = testLogger.onIssue((issue) => issues.push(issue));
        const rows: Record<string, unknown>[] = [{ keyProp1: '2020' }];
        const promise = controller.request('test1', new DataSet(rows, testLogger), {
            props: [
                { id: 'keyProp1-key', property: 'keyProp1', type: 'key', valueType: 'category' },
                { id: 'valueProp1-key', property: 'valueProp1', type: 'value', valueType: 'range' },
            ],
        });

        controller.execute(undefined, undefined);
        await promise;
        stop();

        expect(issues).toHaveLength(1);
        expect(issues[0].severity).toBe('warning');
        expect(issues[0].message).toContain("the key 'valueProp1' was not found");
    });

    describe('with multiple data sources', () => {
        it('should extract scoped data for each request with shared scopes', async () => {
            const data1 = [
                { keyProp1: '2020', valueProp1: 100 },
                { keyProp1: '2021', valueProp1: 200 },
                { keyProp1: '2022', valueProp1: 300 },
            ];
            const data2 = [
                { keyProp1: '2020', valueProp1: 40 },
                { keyProp1: '2021', valueProp1: 50 },
                { keyProp1: '2022', valueProp1: 60 },
            ];

            const def: DataModelOptions<'keyProp1' | 'valueProp1', any, false> = {
                props: [
                    {
                        id: 'keyProp1-key',
                        property: 'keyProp1',
                        type: 'key',
                        valueType: 'category',
                    },
                    {
                        id: 'valueProp1-key',
                        property: 'valueProp1',
                        type: 'value',
                        valueType: 'range',
                    },
                ],
            };

            const promise1 = controller.request('test1', new DataSet(data1, testLogger), def);
            const promise2 = controller.request('test2', new DataSet(data2, testLogger), def);

            controller.execute(undefined, undefined);
            const results = await Promise.all([promise1, promise2]);

            expect(results.length).toEqual(2);
            expect(results[0].processedData.columns.map((c) => c[0])).toEqual([100]);
            expect(results[1].processedData.columns.map((c) => c[0])).toEqual([40]);
        });

        it('should extract scoped data for each request with unique scopes', async () => {
            const data1 = [
                { keyProp1: '2020', valueProp1: 100 },
                { keyProp1: '2021', valueProp1: 200 },
                { keyProp1: '2022', valueProp1: 300 },
            ];
            const data2 = [
                { keyProp1: '2020', valueProp1: 40 },
                { keyProp1: '2021', valueProp1: 50 },
                { keyProp1: '2022', valueProp1: 60 },
            ];

            const promise1 = controller.request('test1', new DataSet(data1, testLogger), {
                props: [
                    {
                        id: 'keyProp1-key',
                        property: 'keyProp1',
                        type: 'key',
                        valueType: 'category',
                    },
                    {
                        id: 'valueProp1-key',
                        property: 'valueProp1',
                        type: 'value',
                        valueType: 'range',
                    },
                ],
            });

            const promise2 = controller.request('test2', new DataSet(data2, testLogger), {
                props: [
                    {
                        id: 'keyProp1-key',
                        property: 'keyProp1',
                        type: 'key',
                        valueType: 'category',
                    },
                    {
                        id: 'valueProp1-key',
                        property: 'valueProp1',
                        type: 'value',
                        valueType: 'range',
                    },
                ],
            });

            controller.execute(undefined, undefined);
            const results = await Promise.all([promise1, promise2]);

            expect(results[0].processedData.columns.map((c) => c[0])).toEqual([100]);
            expect(results[1].processedData.columns.map((c) => c[0])).toEqual([40]);
        });

        it('should extract scoped data for each request and not include given properties', async () => {
            const data1 = [{ valueProp1: 100 }, { valueProp1: 200 }, { valueProp1: 300 }];
            const data2 = [{ valueProp1: 40 }, { valueProp1: 50 }, { valueProp1: 60 }];

            const promise1 = controller.request('test1', new DataSet(data1, testLogger), {
                props: [
                    {
                        id: 'valueProp1-key1',
                        property: 'valueProp1',
                        type: 'value',
                        valueType: 'category',
                    },
                    {
                        id: 'valueProp1-key2',
                        property: 'valueProp1',
                        type: 'value',
                        valueType: 'category',
                        includeProperty: false,
                        processor: () => (value: any) => `key2 ${value}`,
                    },
                ],
            });

            const promise2 = controller.request('test2', new DataSet(data2, testLogger), {
                props: [
                    {
                        id: 'valueProp1-key1',
                        property: 'valueProp1',
                        type: 'value',
                        valueType: 'category',
                    },
                    {
                        id: 'valueProp1-key2',
                        property: 'valueProp1',
                        type: 'value',
                        valueType: 'category',
                        includeProperty: false,
                        processor: () => (value: any) => `key2 ${value}`,
                    },
                ],
            });

            controller.execute(undefined, undefined);
            const results = await Promise.all([promise1, promise2]);

            expect(results[0].processedData.columns.map((c) => c[0])).toEqual([100, 'key2 100']);
            expect(results[1].processedData.columns.map((c) => c[0])).toEqual([40, 'key2 40']);
        });

        it('should extract scoped grouped data and not leak scopes', async () => {
            const data1 = [
                { keyProp1: '2020', valueProp1: 100 },
                { keyProp1: '2021', valueProp1: 200 },
                { keyProp1: '2022', valueProp1: 300 },
            ];
            const data2 = [
                { keyProp1: '2020', valueProp1: 40 },
                { keyProp1: '2021', valueProp1: 50 },
                { keyProp1: '2022', valueProp1: 60 },
            ];

            const def = {
                groupByKeys: true,
                props: [
                    {
                        type: 'key',
                        property: 'keyProp1' as const,
                        valueType: 'category',
                    },
                    {
                        property: 'valueProp1' as const,
                        type: 'value',
                        valueType: 'range',
                        groupId: 'valueProp1',
                        id: undefined,
                    },
                ] satisfies DatumPropertyDefinition<any>[],
            };

            const promise1 = controller.request('test1', new DataSet(data1, testLogger), def);
            const promise2 = controller.request('test2', new DataSet(data2, testLogger), def);

            controller.execute(undefined, undefined);
            const results = await Promise.all([promise1, promise2]);

            expect(results[0].processedData.columns).toEqual([[100, 200, 300]]);
            expect(results[1].processedData.columns).toEqual([[40, 50, 60]]);
        });
    });

    describe('data replaced by a shifted copy', () => {
        type Row = { x: any; y: any; z?: number };
        type Rows = (Row | null)[];
        const ROW_COUNT = 1500;
        const row = (i: number): Row => ({ x: i * 10, y: 100 + ((i * 37) % 101), z: i % 13 });
        const rows = (start: number, end: number) => Array.from({ length: end - start }, (_, i) => row(start + i));
        const definition = (yKey = 'y', overrides: Partial<DatumPropertyDefinition<any>> = {}) =>
            ({
                props: [
                    { id: 'xValue', property: 'x', type: 'key', valueType: 'range' },
                    { id: 'yValue', property: yKey, type: 'value', valueType: 'range', ...overrides },
                ] as DatumPropertyDefinition<any>[],
            }) satisfies DataModelOptions<any, any, false>;

        const process = async (dataSet: DataSet<any>, def: DataModelOptions<any, any, false>, cached?: CachedData) => {
            const dataController = new DataController('standalone', false, undefined, testLogger);
            const request = dataController.request('series', dataSet, def);
            const cache = dataController.execute(cached, undefined);
            return { cache, ...(await request) };
        };
        // Left out: timings and statistics, and how a domain is cut into bands (what the bands add up to is compared).
        const comparable = ({ dataModel, processedData }: Awaited<ReturnType<typeof process>>) => {
            const { time: _t, optimizations: _o, changeDescription, [DOMAIN_BANDS]: _b, ...compared } = processedData;
            const ySortOrder = dataModel.getColumnSortOrder({ id: 'series' }, 'yValue', processedData);
            return { ...compared, changed: changeDescription != null, ySortOrder };
        };
        const expectSameAsFullPass = async (steps: ((current: Rows) => Rows)[], start: Rows = rows(0, ROW_COUNT)) => {
            const def = definition();
            let current = start;
            let updated = await process(new DataSet(current, testLogger), def);
            const continued: boolean[] = [];
            for (const step of steps) {
                current = step(current);
                const previousColumn = updated.processedData.columns[0];
                updated = await process(new DataSet(current, testLogger), def, updated.cache);
                continued.push(updated.processedData.columns[0] === previousColumn);
                const full = await process(new DataSet(current, testLogger), definition());
                expect(comparable(updated)).toEqual(comparable(full));
            }
            return continued;
        };

        const append = (current: Rows) => current.concat(rows(ROW_COUNT, ROW_COUNT + 20));
        const dropFront = (current: Rows) => current.slice(20);
        const roll = (current: Rows) => {
            const next = current.at(-1)!.x / 10 + 1;
            return current.slice(20).concat(rows(next, next + 20));
        };
        const edit = (index: number, change: Partial<Row>) => (current: Rows) => {
            Object.assign(current.at(index)!, change);
            return current.slice();
        };

        it.each<[string, ((current: Rows) => Rows)[]]>([
            ['rows appended', [append]],
            ['rows removed from the front', [dropFront, dropFront]],
            ['rows removed and appended repeatedly', Array.from({ length: 12 }, () => roll)],
        ])('continues from the processed columns with %s', async (_, steps) => {
            expect(await expectSameAsFullPass(steps)).toEqual(steps.map(() => true));
        });

        it.each<[string, ((current: Rows) => Rows)[], boolean[]]>([
            ['a value changed in place', [edit(700, { y: 9000 }), roll], [false, true]],
            [
                'the latest value changed in place',
                [(current) => append(edit(-1, { y: -9000 })(current)), roll],
                [false, true],
            ],
            ['a key changed in place', [(current) => edit(700, { x: 7205 })(dropFront(current)), roll], [false, true]],
            ['a value changed from zero to minus zero', [edit(700, { y: 0 }), edit(700, { y: -0 })], [false, false]],
            [
                'a value changed to a string',
                [(current) => edit(700, { y: 'x' })(dropFront(current)), roll],
                [false, false],
            ],
            [
                'the latest row replaced',
                [(current) => [...current.slice(0, -1), { ...current.at(-1)!, y: 7 }], roll],
                [false, true],
            ],
            ['every row replaced', [() => rows(0, ROW_COUNT), roll], [false, true]],
            ['equal copies of the rows', [(current) => current.map((datum) => ({ ...datum! })), roll], [false, true]],
            ['the rows reversed', [(current) => current.slice().reverse(), dropFront], [false, true]],
            ['two rows swapped', [([a, b, ...rest]) => [b, a, ...rest], (current) => current.slice(2)], [false, false]],
            [
                'a row inserted in the middle',
                [(current) => current.toSpliced(700, 0, { x: 6995, y: 1 }), roll],
                [false, true],
            ],
            ['a row removed from the middle', [(current) => current.toSpliced(700, 1), roll], [false, true]],
            ['the last row repeated', [(current) => [...current, current.at(-1)!], dropFront], [false, false]],
            [
                'the first row repeated',
                [(current) => [current[0], ...current], (current) => current.slice(1)],
                [false, false],
            ],
            ['a row appended out of order', [(current) => [...current, row(3)], dropFront], [false, false]],
            ['an invalid row appended', [(current) => [...current, { x: 1e6, y: null }], dropFront], [false, false]],
            ['a missing row appended', [(current) => [...current, null], dropFront], [false, false]],
            [
                'a non-finite row appended',
                [(current) => [...current, { x: 1e6, y: Infinity }], dropFront],
                [false, true],
            ],
            ['a Date key appended', [(current) => [...current, { x: new Date(1e6), y: 1 }], dropFront], [false, false]],
            [
                'the latest row replaced by a missing row before an append',
                [(current) => [...current.slice(1, -1), null, row(ROW_COUNT)], dropFront],
                [false, false],
            ],
            ['few rows kept', [(current) => current.slice(1200), append], [false, false]],
        ])('matches a full pass with %s', async (_, steps, continued) => {
            expect(await expectSameAsFullPass(steps)).toEqual(continued);
        });

        it.each<[string, ((current: Rows) => Rows)[], boolean[]]>([
            ['shifted repeatedly', [roll, dropFront, roll], [true, true, true]],
            [
                'with a recent row edited in place',
                [(current) => edit(-100, { y: 9000 })(roll(current)), roll],
                [false, true],
            ],
            // Finding an old edit costs a scan, so later updates go straight to the full pass.
            [
                'with an old row edited in place',
                [(current) => edit(700, { y: 9000 })(roll(current)), roll, roll],
                [false, false, false],
            ],
        ])('matches a full pass for rows compared in several blocks, %s', async (_, steps, continued) => {
            expect(await expectSameAsFullPass(steps, rows(0, 25_000))).toEqual(continued);
        });

        it('runs the full pass when the previous array was changed in place', async () => {
            const shiftInPlace = (current: Rows) => {
                current.splice(0, 20);
                current.push(...rows(ROW_COUNT, ROW_COUNT + 20));
                return current.slice();
            };

            expect(await expectSameAsFullPass([shiftInPlace])).toEqual([false]);
        });

        const halved = definition('y', { processor: () => (value: any) => value / 2 });
        const categories = definition('y', { valueType: 'category' });
        it.each<[string, DataModelOptions<any, any, false>, DataModelOptions<any, any, false>]>([
            ['another key', definition(), definition('z')],
            ['another value type', definition(), definition('y', { valueType: 'category' })],
            ['a value processor', halved, halved],
            ['category values', categories, categories],
        ])('matches a full pass with %s', async (_, before, after) => {
            const current = rows(0, ROW_COUNT);
            const shifted = roll(current) as Row[];

            const { cache } = await process(new DataSet(current, testLogger), before);
            const updated = await process(new DataSet(shifted, testLogger), after, cache);
            const full = await process(new DataSet(shifted, testLogger), after);

            expect(updated.processedData.columns).toEqual(full.processedData.columns);
            expect(updated.processedData.domain).toEqual(full.processedData.domain);
        });
    });

    describe('deepEqual', () => {
        it('should correctly compare primitive values', () => {
            expect(DataController.deepEqual(1, 1)).toBe(true);
            expect(DataController.deepEqual('test', 'test')).toBe(true);
            expect(DataController.deepEqual(true, false)).toBe(false);
        });

        it('should correctly compare arrays', () => {
            expect(DataController.deepEqual([1, 2, 3], [1, 2, 3])).toBe(true);
            expect(DataController.deepEqual(['a', 'b', 'c'], ['a', 'b', 'c'])).toBe(true);
            expect(DataController.deepEqual([1, 2, 3], [3, 2, 1])).toBe(false);
        });

        it('should correctly compare simple objects', () => {
            expect(DataController.deepEqual({ a: 1, b: 2 }, { a: 1, b: 2 })).toBe(true);
            expect(DataController.deepEqual({ a: 'test', b: 'check' }, { a: 'test', b: 'check' })).toBe(true);
            expect(DataController.deepEqual({ a: 1, b: 2 }, { a: 2, b: 1 })).toBe(false);
        });

        it('should correctly compare nested objects', () => {
            const obj1 = { a: 1, b: { c: 2, d: 3 } };
            const obj2 = { a: 1, b: { c: 2, d: 3 } };
            const obj3 = { a: 1, b: { c: 3, d: 2 } };
            expect(DataController.deepEqual(obj1, obj2)).toBe(true);
            expect(DataController.deepEqual(obj1, obj3)).toBe(false);
        });

        it('should correctly compare objects containing arrays', () => {
            const obj1 = { a: [1, 2, 3], b: 'test' };
            const obj2 = { a: [1, 2, 3], b: 'test' };
            const obj3 = { a: [3, 2, 1], b: 'test' };
            expect(DataController.deepEqual(obj1, obj2)).toBe(true);
            expect(DataController.deepEqual(obj1, obj3)).toBe(false);
        });

        it('should correctly ignore specified keys when comparing objects', () => {
            const obj1 = { id: 123, name: 'John', type: 'admin' };
            const obj2 = { id: 456, name: 'John', type: 'user' };
            expect(DataController.deepEqual(obj1, obj2)).toBe(true); // assuming id and type are in skipKeys
        });
    });
});
