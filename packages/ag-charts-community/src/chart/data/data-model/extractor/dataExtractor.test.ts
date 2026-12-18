import { describe, expect, it } from 'vitest';

import { isFiniteNumber } from 'ag-charts-core';
import { testLogger } from 'ag-charts-test';

import { DATA_BROWSER_MARKET_SHARE } from '../../../test/data';
import { expectWarningsCalls, setupMockConsole } from '../../../test/utils';
import type { DataModelOptions } from '../../dataModel';
import { DataSet } from '../../dataSet';
import { keyProperty, valueProperty } from '../../processors';
import {
    basicDataSet,
    categoryKey,
    categoryKeyAllowNull,
    categoryValue,
    createDataModel,
    dataSetSources,
    dataSetsByScope,
    extractGroupValues,
    scopedSum,
    scopedValue,
    sum,
    value,
    verifyReprocessMatchesBaseline,
} from '../test/testUtils';

function mutilatedBrowserData() {
    const datumKeys = ['ie', 'chrome', 'firefox', 'safari'] as const;
    const rawData = DATA_BROWSER_MARKET_SHARE.map((v) => ({ ...v }));
    for (const [idx, datum] of rawData.entries()) {
        const keyToDelete = datumKeys[idx % 4];
        delete datum[keyToDelete];
        if (idx % 3 === 0) {
            const illegalValueKey = datumKeys[(idx + 1) % 4];
            // Deliberately invalid: a string where the browser share fixture holds numbers.
            datum[illegalValueKey] = 'illegal value' as unknown as number;
        }
    }
    return rawData;
}

describe('DataExtractor', () => {
    setupMockConsole();

    describe('missing and invalid data processing', () => {
        it('should generated the expected results', () => {
            const data = basicDataSet(mutilatedBrowserData());
            const DEFAULTS = {
                invalidValue: Number.NaN,
                missingValue: null,
                validation: isFiniteNumber,
            };
            const dataModel = createDataModel({
                props: [
                    categoryKey('year'),
                    { ...DEFAULTS, ...value('ie') },
                    { ...DEFAULTS, ...value('chrome') },
                    { ...DEFAULTS, ...value('firefox') },
                    { ...DEFAULTS, ...value('safari') },
                ],
            });

            expect(dataModel.processData(data)).toMatchSnapshot({
                time: expect.any(Number),
                version: expect.any(Number),
                optimizations: expect.any(Object),
            });
        });

        describe('property tests', () => {
            const defaults = { missingValue: null, invalidValue: Number.NaN };
            const validated = { ...defaults, validation: (v: unknown) => typeof v === 'number' };
            const dataModel = createDataModel({
                props: [
                    categoryKey('kp'),
                    { ...value('vp1', 'group1'), ...validated },
                    { ...value('vp2', 'group1'), ...validated },
                    { ...value('vp3', 'group2'), ...defaults },
                    sum('group1'),
                ],
                groupByKeys: true,
            });
            const data = basicDataSet([
                { kp: 'Q1', /* vp1: 5,*/ vp2: 7, vp3: 1 },
                { kp: 'Q1', vp1: 1, vp2: 'illegal value', vp3: 2 },
                { kp: 'Q2', vp1: 6, vp2: 9 /* vp3: 3 */ },
                { kp: 'Q2', vp1: 6, vp2: 9, vp3: 4 },
            ]);

            it('should substitute missing value when configured', () => {
                const result = dataModel.processData(data)!;

                expect(extractGroupValues(result, 0)).toEqual([[null, 7, 1]]);
                expect(extractGroupValues(result, 1)).toEqual([[1, Number.NaN, 2]]);
                expect(extractGroupValues(result, 2)).toEqual([[6, 9, null]]);
                expect(extractGroupValues(result, 3)).toEqual([[6, 9, 4]]);
            });
        });
    });

    describe('missing and invalid data processing - multiple scopes', () => {
        it('should generated the expected results', () => {
            const rawData = mutilatedBrowserData();
            const data = dataSetsByScope({
                test: rawData,
                'series-a': rawData,
                'series-b': rawData,
                'series-c': rawData,
            });
            const DEFAULTS = {
                missingValue: null,
                validation: isFiniteNumber,
            };
            const dataModel = createDataModel({
                props: [
                    categoryKey('year'),
                    { ...DEFAULTS, ...scopedValue('test', 'ie') },
                    { ...DEFAULTS, ...scopedValue('series-a', 'chrome') },
                    { ...DEFAULTS, ...scopedValue('series-b', 'firefox') },
                    { ...DEFAULTS, ...scopedValue('series-c', 'safari') },
                ],
            });

            expect(dataModel.processData(data)).toMatchSnapshot({
                time: expect.any(Number),
                version: expect.any(Number),
                optimizations: expect.any(Object),
            });
            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - invalid value of type [string] for [test / undefined] ignored:",
    "[illegal value]",
  ],
  [
    "AG Charts - invalid value of type [string] for [series-a / undefined] ignored:",
    "[illegal value]",
  ],
  [
    "AG Charts - invalid value of type [undefined] for [series-b / undefined] ignored:",
    "[undefined]",
  ],
  [
    "AG Charts - invalid value of type [string] for [series-b / undefined] ignored:",
    "[illegal value]",
  ],
  [
    "AG Charts - invalid value of type [undefined] for [series-c / undefined] ignored:",
    "[undefined]",
  ],
  [
    "AG Charts - invalid value of type [string] for [series-c / undefined] ignored:",
    "[illegal value]",
  ],
]
`);
        });

        describe('property tests', () => {
            const validated = { validation: (v: unknown) => typeof v === 'number' };
            const dataModel = createDataModel({
                props: [
                    categoryKey('kp', ['test', 'scope-1', 'scope-2']),
                    { ...scopedValue('test', 'vp1', 'group1'), ...validated },
                    { ...scopedValue('scope-1', 'vp2', 'group1'), ...validated },
                    { ...scopedValue('scope-2', 'vp3', 'group2') },
                    scopedSum(['scope-1'], 'group1'),
                ],
                groupByKeys: true,
            });
            const rawData = [
                { kp: 'Q1', vp1: 'illegal value', vp2: 7, vp3: 1 },
                { kp: 'Q2', vp1: 1, vp2: 'illegal value', vp3: 2 },
                { kp: 'Q3', vp1: 6, vp2: 9, vp3: 'illegal value' },
                { kp: 'Q4', vp1: 6, vp2: 9, vp3: 4 },
            ];
            const data = dataSetsByScope({ test: rawData, 'scope-1': rawData, 'scope-2': rawData });

            it('should record per result data validation status per scope', () => {
                const result = dataModel.processData(data)!;

                expect(result.groups[0].validScopes).toEqual(new Set(['scope-1', 'scope-2']));
                expect(result.groups[1].validScopes).toEqual(new Set(['test', 'scope-2']));
                expect(result.groups[2].validScopes).toEqual(new Set(['test', 'scope-1', 'scope-2']));
                expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - invalid value of type [string] for [test / undefined] ignored:",
    "[illegal value]",
  ],
  [
    "AG Charts - invalid value of type [string] for [scope-1 / undefined] ignored:",
    "[illegal value]",
  ],
]
`);
            });

            it('should handle scope validations distinctly for values', () => {
                const result = dataModel.processData(data)!;

                expect(result.groups).toHaveLength(4);
                expect(extractGroupValues(result, 0)).toEqual([[undefined, 7, 1]]);
                expect(extractGroupValues(result, 1)).toEqual([[1, undefined, 2]]);
                expect(extractGroupValues(result, 2)).toEqual([[6, 9, 'illegal value']]);
                expect(extractGroupValues(result, 3)).toEqual([[6, 9, 4]]);
                expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - invalid value of type [string] for [test / undefined] ignored:",
    "[illegal value]",
  ],
  [
    "AG Charts - invalid value of type [string] for [scope-1 / undefined] ignored:",
    "[illegal value]",
  ],
]
`);
            });

            it('should error on missing scope keys', () => {
                const config: DataModelOptions<any, true> = {
                    props: [
                        categoryKey('kp'), // Not scoped, so doesn't match values below.
                        scopedValue('test', 'vp1', 'group1'),
                        scopedValue('scope-1', 'vp2', 'group1'),
                        scopedValue('scope-2', 'vp3', 'group2'),
                        scopedSum(['scope-1'], 'group1'),
                    ],
                    groupByKeys: true,
                };

                expect(() => createDataModel(config)).toThrowErrorMatchingInlineSnapshot(
                    `[Error: AG Charts - scopes missing key for grouping, illegal configuration: scope-1,scope-2]`
                );
            });
        });
    });

    describe('empty data set processing', () => {
        const browserModel = () =>
            createDataModel({
                props: [categoryKey('year'), value('ie'), value('chrome'), value('firefox'), value('safari')],
            });

        it('should generated the expected results', () => {
            const dataModel = browserModel();

            expect(dataModel.processData(basicDataSet([]))).toMatchSnapshot({
                time: expect.any(Number),
                version: expect.any(Number),
                optimizations: expect.any(Object),
            });
        });

        describe('property tests', () => {
            const dataModel = browserModel();

            it('should not generate data extracts', () => {
                const result = dataModel.processData(basicDataSet([]))!;

                expect(result.keys).toEqual([new Map([['test', []]])]);
            });

            it('should not generate values for domains', () => {
                const result = dataModel.processData(basicDataSet([]))!;

                expect(result.domain.keys).toEqual([[]]);
                expect(result.domain.values).toEqual([[], [], [], []]);
            });
        });
    });

    describe('key shared with a value of the same property', () => {
        const d = (day: number) => new Date(Date.UTC(2024, 0, day));
        const timeModel = () =>
            createDataModel({
                props: [
                    { ...keyProperty('x', 'unit-time', { id: 'xKey' }), scopes: ['test'] },
                    { ...valueProperty('x', 'unit-time', { id: 'xValue' }), scopes: ['test'] },
                    value('y'),
                ],
            });
        const rows = (xs: unknown[]) => xs.map((x, index) => ({ x, y: index }));

        it.each<[string, unknown[], unknown[]]>([
            ['ascending numbers', rows([1, 2, 3]), [1, 2, 3]],
            ['descending numbers', rows([3, 2, 1]), [3, 2, 1]],
            ['unsorted numbers', rows([2, 3, 1]), [2, 3, 1]],
            ['adjacent duplicate numbers', rows([1, 2, 2, 3]), [1, 2, 3]],
            ['duplicate numbers', rows([1, 2, 2, 3, 1]), [1, 2, 3]],
            ['ascending Dates', rows([d(1), d(2), d(3)]), [d(1), d(2), d(3)]],
            ['duplicate Dates', rows([d(1), d(2), d(1)]), [d(1), d(2)]],
            ['Dates and numbers', rows([1, d(1), 2]), [d(1), 1, 2]],
            ['a single row', rows([5]), [5]],
            ['no rows', [], []],
            ['a non-object row', [{ x: 1, y: 0 }, null, { x: 3, y: 2 }], [1, 3]],
        ])('produces the same domain for the key and the value with %s', (_name, data, expected) => {
            const result = timeModel().processData(basicDataSet(data))!;

            expect(result.domain.keys[0]).toEqual(expected);
            expect(result.domain.values[0]).toEqual(expected);
        });

        it('drops null and invalid keys from the domain', () => {
            const result = timeModel().processData(basicDataSet(rows([1, null, 'oops', Number.NaN, 3])))!;

            expect(result.domain.keys[0]).toEqual([1, 3]);
            expect(result.domain.values[0]).toEqual([1, 3]);
            expectWarningsCalls().toMatchInlineSnapshot(`
              [
                [
                  "AG Charts - invalid value of type [object] for [test / xKey] ignored:",
                  "[null]",
                ],
                [
                  "AG Charts - unsupported value [oops] at row 2 on a time axis; expected Date, epoch number/bigint, or strict ISO 8601 string (e.g. '2024-01-15', '2024-01-15T10:30:00Z'). The value is ignored.",
                ],
                [
                  "AG Charts - invalid value of type [string] for [test / xKey] ignored:",
                  "[oops]",
                ],
                [
                  "AG Charts - invalid value of type [number] for [test / xKey] ignored:",
                  "[NaN]",
                ],
                [
                  "AG Charts - invalid value of type [object] for [test / xValue] ignored:",
                  "[null]",
                ],
                [
                  "AG Charts - invalid value of type [string] for [test / xValue] ignored:",
                  "[oops]",
                ],
                [
                  "AG Charts - invalid value of type [number] for [test / xValue] ignored:",
                  "[NaN]",
                ],
              ]
            `);
        });

        describe('with rejected keys', () => {
            const rejectedRows: [string, Record<string, unknown>][] = [
                ['null', { x: null }],
                ['undefined', { x: undefined }],
                ['no key', {}],
                ['NaN', { x: Number.NaN }],
                ['a string', { x: 'oops' }],
                ['an Invalid Date', { x: new Date(Number.NaN) }],
            ];
            const positions: [string, number][] = [
                ['first', 0],
                ['middle', 2],
                ['last', 4],
            ];
            const cases = rejectedRows.flatMap(([name, row]) =>
                positions.map(([position, index]) => [name, position, row, index] as const)
            );

            function expectSameDomainsAndFlags(data: object[], rejectedIndices: number[], expectedDomain: unknown[]) {
                const result = timeModel().processData(basicDataSet(data))!;
                expectWarningsCalls().not.toHaveLength(0);

                const flags = data.map((_, index) => rejectedIndices.includes(index));
                const column = data.map((row: any, index) => (flags[index] ? undefined : row.x));
                for (const domain of [result.domain.keys[0], result.domain.values[0]]) {
                    expect(domain).toEqual(expectedDomain);
                    expect(domain.map((entry) => typeof entry)).toEqual(expectedDomain.map((entry) => typeof entry));
                }
                expect(result.invalidKeys?.get('test')).toEqual(flags);
                expect(result.invalidData?.get('test')).toEqual(flags);
                expect(result.keys[0].get('test')).toEqual(column);
                expect(result.columns[0]).toEqual(column);
                expect(result.columns[1]).toEqual(data.map((row: any, index) => (flags[index] ? undefined : row.y)));
            }

            it.each(cases)('matches the Set path for %s x at the %s row', (name, _position, row, index) => {
                const data: object[] = rows([1, 2, 3, 4]);
                data.splice(index, 0, { ...row, y: -1 });

                expectSameDomainsAndFlags(data, [index], name === 'no key' ? [1, 2, 3, 4, undefined] : [1, 2, 3, 4]);
            });

            it('runs the value processor for rows its own key rejected when another key rejects other rows', () => {
                const dataModel = createDataModel({
                    props: [
                        { ...keyProperty('x', 'unit-time', { id: 'xKey' }), scopes: ['test'] },
                        { ...keyProperty('z', 'category', { id: 'zKey' }), scopes: ['test'] },
                        { ...valueProperty('x', 'unit-time', { id: 'xValue' }), scopes: ['test'] },
                    ],
                });
                const result = dataModel.processData(basicDataSet([{ z: 'a' }, { x: 2 }, { x: 3, z: 'b' }]))!;
                expectWarningsCalls().not.toHaveLength(0);

                expect(result.domain.keys[0]).toEqual([2, 3, undefined]);
                expect(result.domain.values[0]).toEqual([2, 3, undefined]);
            });

            it('matches the Set path for several rejected keys', () => {
                const data: object[] = [
                    { x: null, y: 0 },
                    { x: 1, y: 1 },
                    { y: 2 },
                    { x: 2, y: 3 },
                    { x: 'oops', y: 4 },
                    { x: 3, y: 5 },
                    { y: 6 },
                    { x: Number.NaN, y: 7 },
                ];

                expectSameDomainsAndFlags(data, [0, 2, 4, 6, 7], [1, 2, 3, undefined]);
            });
        });

        it('adds the missing value of a row without the key to the domain', () => {
            const result = timeModel().processData(basicDataSet([{ x: 1, y: 0 }, { y: 1 }, { x: 3, y: 2 }]))!;

            expect(result.domain.keys[0]).toEqual([1, 3, undefined]);
            expect(result.domain.values[0]).toEqual([1, 3, undefined]);
            expectWarningsCalls().toMatchInlineSnapshot(`
              [
                [
                  "AG Charts - invalid value of type [undefined] for [test / xKey] ignored:",
                  "[undefined]",
                ],
              ]
            `);
        });

        it('marks a row without an allowed-null key as missing for the shared value', () => {
            const dataModel = createDataModel({ props: [categoryKeyAllowNull('c'), categoryValue('c')] });
            const result = dataModel.processData(basicDataSet([{ c: 'a' }, {}, { c: 'b' }]))!;

            expect(result.missingData?.get('test')).toEqual([false, true, false]);
            expect(result.domain.keys[0]).toEqual(['a', undefined, 'b']);
            expect(result.domain.values[0]).toEqual(['a', undefined, 'b']);
        });

        it('returns new Date objects in the domain', () => {
            const data = rows([d(1), d(2)]);
            const result = timeModel().processData(basicDataSet(data))!;

            expect(result.domain.keys[0]).toEqual([d(1), d(2)]);
            expect(result.domain.keys[0][0]).not.toBe(data[0].x);
        });

        it('flags the same invalid rows', () => {
            const result = timeModel().processData(basicDataSet(rows([1, null, 'oops', 3])))!;

            expect(result.invalidKeys?.get('test')).toEqual([false, true, true, false]);
            expect(result.invalidData?.get('test')).toEqual([false, true, true, false]);
            expect(result.columns[0]).toEqual([1, undefined, undefined, 3]);
            expectWarningsCalls().toMatchInlineSnapshot(`
              [
                [
                  "AG Charts - invalid value of type [object] for [test / xKey] ignored:",
                  "[null]",
                ],
                [
                  "AG Charts - unsupported value [oops] at row 2 on a time axis; expected Date, epoch number/bigint, or strict ISO 8601 string (e.g. '2024-01-15', '2024-01-15T10:30:00Z'). The value is ignored.",
                ],
                [
                  "AG Charts - invalid value of type [string] for [test / xKey] ignored:",
                  "[oops]",
                ],
                [
                  "AG Charts - invalid value of type [object] for [test / xValue] ignored:",
                  "[null]",
                ],
                [
                  "AG Charts - invalid value of type [string] for [test / xValue] ignored:",
                  "[oops]",
                ],
              ]
            `);
        });

        it.each([
            ['an in-order append', { append: rows([4]) }, [1, 2, 3, 4]],
            ['an append that breaks the order', { append: rows([0]) }, [1, 2, 3, 0]],
            ['an append that repeats the last key', { append: rows([3]) }, [1, 2, 3]],
            ['a prepend', { prepend: rows([0]) }, [0, 1, 2, 3]],
        ])('matches a full reprocess after %s', (_name, transaction, expected) => {
            const dataModel = timeModel();
            const { dataSet, sources } = dataSetSources(rows([1, 2, 3]));
            const processedData = dataModel.processData(sources)!;

            dataSet.addTransaction(transaction);
            const reprocessed = dataModel.reprocessData(processedData, undefined, undefined);

            verifyReprocessMatchesBaseline(dataModel, reprocessed, sources);
            expect(reprocessed.domain.keys[0]).toEqual(expected);
        });

        it('matches a full reprocess after a removal and an update', () => {
            const dataModel = timeModel();
            const data = rows([1, 2, 3, 4]);
            const { dataSet, sources } = dataSetSources(data);
            const processedData = dataModel.processData(sources)!;

            dataSet.addTransaction({ remove: [data[1]], update: [data[2]] });
            const reprocessed = dataModel.reprocessData(processedData, undefined, undefined);

            verifyReprocessMatchesBaseline(dataModel, reprocessed, sources);
            expect(reprocessed.domain.keys[0]).toEqual([1, 3, 4]);
        });

        it('rebuilds the domain for each new data set', () => {
            const dataModel = timeModel();
            const process = (xs: unknown[]) =>
                dataModel.processData(new Map([['test', new DataSet(rows(xs), testLogger)]]))!.domain.keys[0];

            expect(process([1, 2, 3, 4, 5])).toEqual([1, 2, 3, 4, 5]);
            expect(process([3, 4, 5, 6, 7])).toEqual([3, 4, 5, 6, 7]);
            expect(process([7, 3, 5, 3])).toEqual([7, 3, 5]);
            expect(process([1, 2, 3])).toEqual([1, 2, 3]);
        });
    });
});
