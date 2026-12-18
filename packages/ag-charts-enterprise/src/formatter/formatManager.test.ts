import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AgCartesianChartOptions, AgChartInstance, AgChartOptions } from 'ag-charts-community';
import { expectWarningsCalls, setupMockCanvas, setupMockConsole } from 'ag-charts-community-test';

import { createEnterpriseChart } from '../test/utils';

// `allowNullKeys` is an internal series option that the public series option types do not declare.
const withAllowNullKeys = <T extends object>(series: T, allowNullKeys: boolean): T => ({ ...series, allowNullKeys });

const nullKeyWarning = (nullValue: null | undefined, seriesKey: string) => {
    const valueType = nullValue === null ? 'object' : 'undefined';
    return expect.arrayContaining([
        expect.arrayContaining([
            expect.stringMatching(
                new RegExp(`invalid value of type \\[${valueType}\\] for \\[${seriesKey}\\] ignored:`)
            ),
        ]),
    ]);
};

describe('Format Manager (Enterprise)', () => {
    setupMockConsole();

    setupMockCanvas();

    let chart: AgChartInstance;

    afterEach(() => {
        if (chart != null) {
            chart.destroy();
            (chart as unknown) = undefined;
        }
        vi.restoreAllMocks();
    });

    describe('AG-16613 null/undefined category key handling', () => {
        // Test cases for null/undefined handling
        const NULL_KEY_CASES: Array<{
            name: string;
            nullValue: null | undefined;
            allowNullKeys: boolean;
            expectWarning: boolean;
        }> = [
            { name: 'null allowed', nullValue: null, allowNullKeys: true, expectWarning: false },
            { name: 'undefined allowed', nullValue: undefined, allowNullKeys: true, expectWarning: false },
            { name: 'null rejected', nullValue: null, allowNullKeys: false, expectWarning: true },
            { name: 'undefined rejected', nullValue: undefined, allowNullKeys: false, expectWarning: true },
        ];

        // Enterprise cartesian series configurations
        describe('waterfall series', () => {
            it.each(NULL_KEY_CASES)('$name', async ({ nullValue, allowNullKeys, expectWarning }) => {
                const options: AgCartesianChartOptions = {
                    data: [
                        { category: nullValue, value: 100 },
                        { category: 'Mac', value: 50 },
                    ],
                    series: [withAllowNullKeys({ type: 'waterfall', xKey: 'category', yKey: 'value' }, allowNullKeys)],
                };

                chart = await createEnterpriseChart(options);

                expectWarningsCalls().toEqual(
                    expectWarning ? nullKeyWarning(nullValue, 'WaterfallSeries-1 / xValue') : []
                );
            });
        });

        describe('range-bar series', () => {
            it.each(NULL_KEY_CASES)('$name', async ({ nullValue, allowNullKeys, expectWarning }) => {
                const options: AgCartesianChartOptions = {
                    data: [
                        { category: nullValue, low: 10, high: 50 },
                        { category: 'Mac', low: 20, high: 60 },
                    ],
                    series: [
                        withAllowNullKeys(
                            { type: 'range-bar', xKey: 'category', yLowKey: 'low', yHighKey: 'high' },
                            allowNullKeys
                        ),
                    ],
                };

                chart = await createEnterpriseChart(options);

                expectWarningsCalls().toEqual(
                    expectWarning ? nullKeyWarning(nullValue, 'RangeBarSeries-1 / xValue') : []
                );
            });
        });

        describe('range-area series', () => {
            it.each(NULL_KEY_CASES)('$name', async ({ nullValue, allowNullKeys, expectWarning }) => {
                const options: AgCartesianChartOptions = {
                    data: [
                        { category: nullValue, low: 10, high: 50 },
                        { category: 'Mac', low: 20, high: 60 },
                    ],
                    series: [
                        withAllowNullKeys(
                            {
                                type: 'range-area',
                                xKey: 'category',
                                yLowKey: 'low',
                                yHighKey: 'high',
                            },
                            allowNullKeys
                        ),
                    ],
                };

                chart = await createEnterpriseChart(options);

                expectWarningsCalls().toEqual(
                    expectWarning ? nullKeyWarning(nullValue, 'RangeAreaSeries-1 / xValue') : []
                );
            });
        });

        describe('box-plot series', () => {
            it.each(NULL_KEY_CASES)('$name', async ({ nullValue, allowNullKeys, expectWarning }) => {
                const options: AgCartesianChartOptions = {
                    data: [
                        { category: nullValue, min: 5, q1: 10, median: 15, q3: 20, max: 25 },
                        { category: 'Mac', min: 10, q1: 15, median: 20, q3: 25, max: 30 },
                    ],
                    series: [
                        withAllowNullKeys(
                            {
                                type: 'box-plot',
                                xKey: 'category',
                                minKey: 'min',
                                q1Key: 'q1',
                                medianKey: 'median',
                                q3Key: 'q3',
                                maxKey: 'max',
                            },
                            allowNullKeys
                        ),
                    ],
                };

                chart = await createEnterpriseChart(options);

                expectWarningsCalls().toEqual(
                    expectWarning ? nullKeyWarning(nullValue, 'BoxPlotSeries-1 / xValue') : []
                );
            });
        });

        describe('candlestick series', () => {
            it.each(NULL_KEY_CASES)('$name', async ({ nullValue, allowNullKeys, expectWarning }) => {
                const options: AgCartesianChartOptions = {
                    data: [
                        { year: '2020', low: 3.07, close: 4.78, open: 6.3, high: 7.27 },
                        { year: nullValue, low: 4.87, open: 5.8, close: 6.66, high: 7.09 },
                        { year: '2022', low: 4.4, close: 4.41, open: 4.96, high: 5.2 },
                    ],
                    axes: {
                        x: { type: 'category', position: 'bottom' },
                        y: { type: 'number', position: 'left' },
                    },
                    series: [
                        withAllowNullKeys(
                            {
                                type: 'candlestick',
                                xKey: 'year',
                                openKey: 'open',
                                highKey: 'high',
                                lowKey: 'low',
                                closeKey: 'close',
                            },
                            allowNullKeys
                        ),
                    ],
                };

                chart = await createEnterpriseChart(options);

                expectWarningsCalls().toEqual(
                    expectWarning ? nullKeyWarning(nullValue, 'CandleStickSeries-1 / xValue') : []
                );
            });
        });

        describe('ohlc series', () => {
            it.each(NULL_KEY_CASES)('$name', async ({ nullValue, allowNullKeys, expectWarning }) => {
                const options: AgCartesianChartOptions = {
                    data: [
                        { year: '2020', low: 3.07, close: 4.78, open: 6.3, high: 7.27 },
                        { year: nullValue, low: 4.87, open: 5.8, close: 6.66, high: 7.09 },
                        { year: '2022', low: 4.4, close: 4.41, open: 4.96, high: 5.2 },
                    ],
                    axes: {
                        x: { type: 'category', position: 'bottom' },
                        y: { type: 'number', position: 'left' },
                    },
                    series: [
                        withAllowNullKeys(
                            {
                                type: 'ohlc',
                                xKey: 'year',
                                openKey: 'open',
                                highKey: 'high',
                                lowKey: 'low',
                                closeKey: 'close',
                            },
                            allowNullKeys
                        ),
                    ],
                };

                chart = await createEnterpriseChart(options);

                expectWarningsCalls().toEqual(expectWarning ? nullKeyWarning(nullValue, 'OhlcSeries-1 / xValue') : []);
            });
        });

        describe('hlc series', () => {
            it.each(NULL_KEY_CASES)('$name', async ({ nullValue, allowNullKeys, expectWarning }) => {
                const options: AgCartesianChartOptions = {
                    data: [
                        { year: '2020', low: 3.07, close: 4.78, high: 7.27 },
                        { year: nullValue, low: 4.87, close: 6.66, high: 7.09 },
                        { year: '2022', low: 4.4, close: 4.41, high: 5.2 },
                    ],
                    axes: {
                        x: { type: 'category', position: 'bottom' },
                        y: { type: 'number', position: 'left' },
                    },
                    series: [
                        withAllowNullKeys(
                            {
                                type: 'hlc',
                                xKey: 'year',
                                highKey: 'high',
                                lowKey: 'low',
                                closeKey: 'close',
                            },
                            allowNullKeys
                        ),
                    ],
                };

                chart = await createEnterpriseChart(options);

                expectWarningsCalls().toEqual(expectWarning ? nullKeyWarning(nullValue, 'HlcSeries-1 / xValue') : []);
            });
        });

        // Enterprise polar/radial series configurations
        describe('radial-bar series', () => {
            it.each(NULL_KEY_CASES)('$name', async ({ nullValue, allowNullKeys, expectWarning }) => {
                const options: AgChartOptions = {
                    data: [
                        { category: nullValue, value: 10 },
                        { category: 'Mac', value: 20 },
                    ],
                    series: [
                        withAllowNullKeys(
                            { type: 'radial-bar', radiusKey: 'category', angleKey: 'value' },
                            allowNullKeys
                        ),
                    ],
                };

                chart = await createEnterpriseChart(options);

                expectWarningsCalls().toEqual(
                    expectWarning ? nullKeyWarning(nullValue, 'RadialBarSeries-1 / radiusValue') : []
                );
            });
        });

        describe('radial-column series', () => {
            it.each(NULL_KEY_CASES)('$name', async ({ nullValue, allowNullKeys, expectWarning }) => {
                const options: AgChartOptions = {
                    data: [
                        { category: nullValue, value: 10 },
                        { category: 'Mac', value: 20 },
                    ],
                    // Note: radial-column uses angleKey for categories, radiusKey for values
                    series: [
                        withAllowNullKeys(
                            { type: 'radial-column', angleKey: 'category', radiusKey: 'value' },
                            allowNullKeys
                        ),
                    ],
                };

                chart = await createEnterpriseChart(options);

                expectWarningsCalls().toEqual(
                    expectWarning ? nullKeyWarning(nullValue, 'RadialColumnSeries-1 / angleValue') : []
                );
            });
        });

        describe('nightingale series', () => {
            it.each(NULL_KEY_CASES)('$name', async ({ nullValue, allowNullKeys, expectWarning }) => {
                const options: AgChartOptions = {
                    data: [
                        { category: nullValue, value: 10 },
                        { category: 'Mac', value: 20 },
                    ],
                    series: [
                        withAllowNullKeys(
                            { type: 'nightingale', angleKey: 'category', radiusKey: 'value' },
                            allowNullKeys
                        ),
                    ],
                };

                chart = await createEnterpriseChart(options);

                expectWarningsCalls().toEqual(
                    expectWarning ? nullKeyWarning(nullValue, 'NightingaleSeries-1 / angleValue') : []
                );
            });
        });

        describe('heatmap series', () => {
            it.each(NULL_KEY_CASES)('$name', async ({ nullValue, allowNullKeys, expectWarning }) => {
                const options: AgCartesianChartOptions = {
                    data: [
                        { x: nullValue, y: 'A', color: 10 },
                        { x: 'Mac', y: 'B', color: 20 },
                    ],
                    series: [
                        withAllowNullKeys({ type: 'heatmap', xKey: 'x', yKey: 'y', colorKey: 'color' }, allowNullKeys),
                    ],
                };

                chart = await createEnterpriseChart(options);

                expectWarningsCalls().toEqual(
                    expectWarning ? nullKeyWarning(nullValue, 'HeatmapSeries-1 / xValue') : []
                );
            });
        });

        describe('pyramid series', () => {
            it.each(NULL_KEY_CASES)('$name', async ({ nullValue, allowNullKeys, expectWarning }) => {
                const options: AgChartOptions = {
                    data: [
                        { group: nullValue, value: 100 },
                        { group: 'Mac', value: 50 },
                    ],
                    series: [
                        withAllowNullKeys({ type: 'pyramid', stageKey: 'group', valueKey: 'value' }, allowNullKeys),
                    ],
                };

                chart = await createEnterpriseChart(options);

                expectWarningsCalls().toEqual(
                    expectWarning ? nullKeyWarning(nullValue, 'PyramidSeries-1 / xValue') : []
                );
            });
        });
    });
});
