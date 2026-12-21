import { afterEach, describe, expect, it } from 'vitest';

import { type AgCartesianChartOptions, type AgChartInstance, type AgChartOptions, AgCharts } from 'ag-charts-community';
import {
    IMAGE_SNAPSHOT_DEFAULTS,
    type SceneGeometrySample,
    compareImageSnapshot,
    createSceneGeometrySampler,
    deproxy,
    describeSeriesConformance,
    expectAnimatedEndpointsMatchStatic,
    expectDrawnAtFullRange,
    expectNoAnimation,
    setupMockCanvas,
    setupMockConsole,
    spyOnAnimationFrames,
    waitForChartStability,
} from 'ag-charts-community-test';

import { ENTERPRISE_SERIES_FIXTURES } from '../../test/conformance/enterpriseSeriesFixtures';
import {
    DEFAULT_DISABLED_SHADOW,
    SHADOW,
    type WhiskerItemNode,
    createEnterpriseChart,
    itemNodes,
    prepareEnterpriseTestOptions,
    shadowedShapes,
} from '../../test/utils';

const CANDLESTICK_OPTIONS: AgChartOptions = {
    data: [
        { year: new Date(2020, 0, 1), low: 3.07, close: 4.78, open: 6.3, high: 7.27 },
        { year: new Date(2021, 0, 1), low: 4.87, open: 5.8, close: 6.66, high: 7.09 },
        { year: new Date(2022, 0, 1), low: 4.4, close: 4.41, open: 4.96, high: 5.2 },
        { year: new Date(2023, 0, 1), low: 7.31, open: 7.32, close: 7.33, high: 7.33 },
    ],
    series: [
        {
            type: 'candlestick',
            xKey: 'year',
            lowKey: 'low',
            openKey: 'open',
            closeKey: 'close',
            highKey: 'high',
        },
    ],
};

describe('CandlestickSeries', () => {
    setupMockConsole();
    const ctx = setupMockCanvas();

    const compareSnapshot = async (chart: AgChartInstance) => {
        await compareImageSnapshot(chart, ctx, IMAGE_SNAPSHOT_DEFAULTS);

        chart.destroy();
    };

    it(`should render a candlestick chart as expected with default ordinal time x-axis`, async () => {
        const options = CANDLESTICK_OPTIONS;
        await compareSnapshot(await createEnterpriseChart(options));
    });

    it(`should render a candlestick chart with a unit time x-axis`, async () => {
        const options: AgChartOptions = {
            ...CANDLESTICK_OPTIONS,
            axes: {
                y: {
                    position: 'left',
                    type: 'number',
                },
                x: {
                    position: 'bottom',
                    type: 'unit-time',
                },
            },
        };
        await compareSnapshot(await createEnterpriseChart(options));
    });

    it(`should render a candlestick chart as expected with reversed axes`, async () => {
        const options: AgChartOptions = {
            ...CANDLESTICK_OPTIONS,
            axes: {
                y: {
                    type: 'number',
                    position: 'left',
                    reverse: true,
                },
                x: {
                    type: 'ordinal-time',
                    position: 'bottom',
                    reverse: true,
                },
            },
        };
        await compareSnapshot(await createEnterpriseChart(options));
    });

    it(`should render a candlestick chart with a reversed unit time x-axis`, async () => {
        const options: AgChartOptions = {
            ...CANDLESTICK_OPTIONS,
            axes: {
                y: {
                    position: 'left',
                    type: 'number',
                },
                x: {
                    position: 'bottom',
                    type: 'unit-time',
                    reverse: true,
                },
            },
        };
        await compareSnapshot(await createEnterpriseChart(options));
    });

    it(`should render a candlestick chart with RTL enabled`, async () => {
        const options: AgChartOptions = {
            ...CANDLESTICK_OPTIONS,
            enableRtl: true,
        };
        await compareSnapshot(await createEnterpriseChart(options));
    });

    it('an item styler strokeWidth scales the named lineDash as the item option does', async () => {
        const dashed = { lineDash: 'dash' };
        const optionedChart = await createEnterpriseChart({
            ...CANDLESTICK_OPTIONS,
            series: [
                {
                    ...CANDLESTICK_OPTIONS.series![0],
                    item: { up: { ...dashed, strokeWidth: 4 }, down: { ...dashed, strokeWidth: 4 } },
                },
            ],
        } as AgChartOptions);
        const [optioned] = itemNodes(optionedChart);
        expect([optioned.strokeWidth, optioned.lineDash]).toEqual([4, [12, 8]]);
        optionedChart.destroy();

        const styledChart = await createEnterpriseChart({
            ...CANDLESTICK_OPTIONS,
            series: [
                {
                    ...CANDLESTICK_OPTIONS.series![0],
                    item: { up: dashed, down: dashed },
                    itemStyler: () => ({ strokeWidth: 4 }),
                },
            ],
        } as AgChartOptions);
        const [styled] = itemNodes(styledChart);
        expect([styled.strokeWidth, styled.lineDash]).toEqual([4, [12, 8]]);
        styledChart.destroy();
    });

    it('styles rising and falling items through their own item type', async () => {
        const chart = await createEnterpriseChart({
            ...CANDLESTICK_OPTIONS,
            series: [
                {
                    ...CANDLESTICK_OPTIONS.series![0],
                    item: { up: { strokeWidth: 1 }, down: { strokeWidth: 2 } },
                    itemStyler: ({ strokeWidth }: { strokeWidth: number }) => ({ strokeWidth: strokeWidth * 2 }),
                },
            ],
        } as AgChartOptions);
        const [falling, rising] = itemNodes(chart);
        expect([falling.strokeWidth, rising.strokeWidth]).toEqual([4, 2]);
        chart.destroy();
    });

    // Candlestick/OHLC implement no animation hooks, so every action must land completely on the
    // first captured frame; adding animation support means revisiting these contracts.
    describe('animation -test page actions', () => {
        const frames = spyOnAnimationFrames();
        let chart: AgChartInstance | undefined;

        afterEach(() => {
            chart?.destroy();
            chart = undefined;
        });

        // The y-axis is pinned so candle heights reflect the data alone; the x-axis is left unpinned
        // so add/remove exercise the real band reflow.
        const candleData = () => [
            { date: new Date(2023, 0, 1), low: 2, open: 4, close: 6, high: 8 },
            { date: new Date(2023, 0, 2), low: 3, open: 6, close: 4, high: 7 },
            { date: new Date(2023, 0, 3), low: 1, open: 3, close: 5, high: 6 },
        ];
        const candlestickOptions = (): AgCartesianChartOptions =>
            ({
                data: candleData(),
                series: [
                    {
                        type: 'candlestick',
                        xKey: 'date',
                        lowKey: 'low',
                        openKey: 'open',
                        closeKey: 'close',
                        highKey: 'high',
                    },
                ],
                axes: {
                    x: { type: 'ordinal-time', position: 'bottom' },
                    y: { type: 'number', position: 'left', min: 0, max: 10 },
                },
            }) as AgCartesianChartOptions;

        const preparedCandlestickOptions = () => prepareEnterpriseTestOptions(candlestickOptions());

        // The Date key stringifies with a timezone suffix, so match on the leading `Day Mon DD YYYY`.
        const candleKeys = (sample: SceneGeometrySample) =>
            [...sample.keys()].filter((k) => /^series\[0\]\/path\[/.test(k));
        const candleCount = (sample: SceneGeometrySample) => candleKeys(sample).length;
        const candleKey = (sample: SceneGeometrySample, datePrefix: string) => {
            const key = candleKeys(sample).find((k) => k.startsWith(`series[0]/path[${datePrefix}`));
            expect(key, `candle for ${datePrefix}`).toBeDefined();
            return key!;
        };

        const captureSnap = async (options: AgCartesianChartOptions, action: () => void | Promise<void>) => {
            chart = await createEnterpriseChart(options);
            return frames.captureSnap(chart, createSceneGeometrySampler(chart), action);
        };

        it('initial load: candles render instantly at their full ranges', async () => {
            chart = await createEnterpriseChart(candlestickOptions());
            const sampleScene = createSceneGeometrySampler(chart);
            const trajectory = await frames.captureAnimationFrames(chart, sampleScene);
            // Anti-vacuity: expectNoAnimation alone passes on a blank scene.
            expect(candleCount(trajectory[0])).toBe(3);
            for (const key of candleKeys(trajectory[0])) {
                expectDrawnAtFullRange(trajectory[0], key);
            }
            expectNoAnimation(trajectory);
        });

        it('update value: the changed candle snaps to its new range', async () => {
            const data = candleData();
            data[2] = { ...data[2], close: 8, high: 9.5 };
            const { before, trajectory, after } = await captureSnap(candlestickOptions(), () =>
                chart!.update({ ...preparedCandlestickOptions(), data })
            );
            const changed = candleKey(after, 'Tue Jan 03 2023');
            // Anti-vacuity: constancy would pass vacuously if nothing moved.
            expect(after.get(changed)!.height, 'changed candle grew').toBeGreaterThan(before.get(changed)!.height + 30);
            expect(
                Math.abs(trajectory[0].get(changed)!.height - after.get(changed)!.height),
                'changed candle at full height on frame 0'
            ).toBeLessThan(1);
            const held = candleKey(before, 'Sun Jan 01 2023');
            expect(Math.abs(after.get(held)!.height - before.get(held)!.height), 'untouched candle held').toBeLessThan(
                1
            );
            expectNoAnimation(trajectory);
        });

        it('add data: a new candle appears instantly and the layout snaps', async () => {
            const { before, trajectory, after } = await captureSnap(candlestickOptions(), () =>
                chart!.update({
                    ...preparedCandlestickOptions(),
                    data: [...candleData(), { date: new Date(2023, 0, 4), low: 2, open: 5, close: 7, high: 9 }],
                })
            );
            expect(candleCount(before)).toBe(3);
            expect(candleCount(after)).toBe(4);
            expect(candleCount(trajectory[0])).toBe(4);
            expectDrawnAtFullRange(trajectory[0], candleKey(trajectory[0], 'Wed Jan 04 2023'));
            const survivor = candleKey(before, 'Sun Jan 01 2023');
            expect(Math.abs(after.get(survivor)!.x - before.get(survivor)!.x), 'survivor rebanded').toBeGreaterThan(5);
            expect(
                Math.abs(trajectory[0].get(survivor)!.x - after.get(survivor)!.x),
                'survivor at new band on frame 0'
            ).toBeLessThan(1);
            // The y-axis is pinned, so a survivor rescale could only surface as a height drift here.
            expect(
                Math.abs(after.get(survivor)!.height - before.get(survivor)!.height),
                'survivor value undisturbed'
            ).toBeLessThan(1);
            expectNoAnimation(trajectory);
        });

        it('remove data: the last candle disappears instantly and the layout snaps', async () => {
            const { before, trajectory, after } = await captureSnap(candlestickOptions(), () =>
                chart!.update({ ...preparedCandlestickOptions(), data: candleData().slice(0, 2) })
            );
            expect(candleCount(before)).toBe(3);
            expect(candleCount(after)).toBe(2);
            expect(candleKeys(trajectory[0]).some((k) => k.startsWith('series[0]/path[Tue Jan 03 2023'))).toBe(false);
            const survivor = candleKey(before, 'Sun Jan 01 2023');
            expect(Math.abs(after.get(survivor)!.x - before.get(survivor)!.x), 'survivor rebanded').toBeGreaterThan(5);
            expect(
                Math.abs(trajectory[0].get(survivor)!.x - after.get(survivor)!.x),
                'survivor at new band on frame 0'
            ).toBeLessThan(1);
            // The y-axis is pinned, so a survivor rescale could only surface as a height drift here.
            expect(
                Math.abs(after.get(survivor)!.height - before.get(survivor)!.height),
                'survivor value undisturbed'
            ).toBeLessThan(1);
            expectNoAnimation(trajectory);
        });

        // Bespoke: these tests create the chart bare on prepared options and pass the same options to
        // `expectAnimatedEndpointsMatchStatic`, which updates the chart with them.
        // One chart per test: the mock canvas only snapshots the first chart created.
        it('sanity: update value endpoints match static renders', async () => {
            const before = preparedCandlestickOptions();
            const data = candleData();
            data[2] = { ...data[2], close: 8, high: 9.5 };
            chart = AgCharts.create(before);
            await expectAnimatedEndpointsMatchStatic(frames, () => ctx.snapshot(), chart, before, {
                ...preparedCandlestickOptions(),
                data,
            });
        });

        it('sanity: add data endpoints match static renders', async () => {
            const before = preparedCandlestickOptions();
            chart = AgCharts.create(before);
            await expectAnimatedEndpointsMatchStatic(frames, () => ctx.snapshot(), chart, before, {
                ...preparedCandlestickOptions(),
                data: [...candleData(), { date: new Date(2023, 0, 4), low: 2, open: 5, close: 7, high: 9 }],
            });
        });

        it('sanity: remove data endpoints match static renders', async () => {
            const before = preparedCandlestickOptions();
            chart = AgCharts.create(before);
            await expectAnimatedEndpointsMatchStatic(frames, () => ctx.snapshot(), chart, before, {
                ...preparedCandlestickOptions(),
                data: candleData().slice(0, 2),
            });
        });
    });

    describe('gradient fill', () => {
        it('should render candlestick series with a default gradient fill', async () => {
            const options = {
                ...CANDLESTICK_OPTIONS,
                series: [
                    {
                        ...CANDLESTICK_OPTIONS.series![0],
                        item: {
                            up: {
                                fill: {
                                    type: 'gradient',
                                },
                            },
                            down: {
                                fill: {
                                    type: 'gradient',
                                },
                            },
                        },
                    },
                ],
            };
            await compareSnapshot(await createEnterpriseChart(options as AgChartOptions));
        });

        it('should render candlestick series with a gradient fill', async () => {
            const options = {
                ...CANDLESTICK_OPTIONS,
                series: [
                    {
                        ...CANDLESTICK_OPTIONS.series![0],
                        item: {
                            up: {
                                fill: {
                                    type: 'gradient',
                                    colorStops: [
                                        {
                                            color: 'green',
                                        },
                                        {
                                            color: 'white',
                                        },
                                    ],
                                },
                            },
                            down: {
                                fill: {
                                    type: 'gradient',
                                    colorStops: [
                                        {
                                            color: 'red',
                                        },
                                        {
                                            color: 'white',
                                        },
                                    ],
                                },
                            },
                        },
                    },
                ],
            };
            await compareSnapshot(await createEnterpriseChart(options as AgChartOptions));
        });
    });

    describe('shadow', () => {
        const STYLED_WICKS = { wick: { stroke: 'navy', strokeWidth: 3 } };
        const SPREAD_SHADOW = { ...SHADOW, spread: 6 };

        const buildOptions = (
            shadow?: typeof SHADOW & { spread?: number },
            item?: Record<string, unknown>
        ): AgChartOptions => {
            const options = {
                ...CANDLESTICK_OPTIONS,
                series: [{ ...CANDLESTICK_OPTIONS.series![0], shadow, item }],
            } as AgChartOptions;
            return options;
        };

        it('defaults to a disabled shadow', async () => {
            const chart: any = deproxy(await createEnterpriseChart(buildOptions()));

            expect(chart.series[0]['options'].shadow).toEqual(DEFAULT_DISABLED_SHADOW);
            chart.destroy();
        });

        it('shadows nothing when no shadow is set', async () => {
            const chart: any = deproxy(await createEnterpriseChart(buildOptions()));

            expect(itemNodes(chart)).toHaveLength(4);
            expect(shadowedShapes(chart.series[0].contentGroup)).toEqual([]);
            chart.destroy();
        });

        it('casts one silhouette shadow over the body and wicks of up and down items alike', async () => {
            const chart: any = deproxy(await createEnterpriseChart(buildOptions(SHADOW)));

            const shapes = itemNodes(chart);
            expect(shapes).toHaveLength(4);
            for (const shape of shapes) {
                expect(shape.shadowMode).toBe('silhouette');
                expect(shape.fillShadow).toMatchObject(SHADOW);
            }

            // The shadow is a series option only: the items have no shadow of their own, whichever direction.
            const { item } = chart.series[0]['options'];
            expect(item.up).not.toHaveProperty('shadow');
            expect(item.down).not.toHaveProperty('shadow');
            chart.destroy();
        });

        it('keeps shared wicks on the body path and styled wicks on their own path', async () => {
            const shared: any = deproxy(await createEnterpriseChart(buildOptions(SHADOW)));
            for (const node of itemNodes<WhiskerItemNode>(shared)) {
                expect(node['wickPath'].isEmpty()).toBe(true);
            }
            shared.destroy();

            // The styled wicks are drawn apart from the body, so they reach the shadow through renderSilhouetteExtras.
            const styled: any = deproxy(
                await createEnterpriseChart(buildOptions(SHADOW, { up: STYLED_WICKS, down: STYLED_WICKS }))
            );
            for (const node of itemNodes<WhiskerItemNode>(styled)) {
                expect(node['wickPath'].isEmpty()).toBe(false);
                expect(node.shadowMode).toBe('silhouette');
                expect(node.fillShadow).toMatchObject(SHADOW);
            }
            styled.destroy();
        });

        it('carries the shadow spread to the silhouette shadow of every item', async () => {
            const chart: any = deproxy(await createEnterpriseChart(buildOptions(SPREAD_SHADOW)));

            expect(itemNodes(chart).length).toBeGreaterThan(0);

            for (const shape of itemNodes(chart)) {
                expect(shape.shadowMode).toBe('silhouette');
                expect(shape.fillShadow).toMatchObject(SPREAD_SHADOW);
            }
            chart.destroy();
        });

        it('should render a candlestick chart with a shadow spread and shared wick styling', async () => {
            await compareSnapshot(await createEnterpriseChart(buildOptions(SPREAD_SHADOW)));
        });

        it('should render a candlestick chart with a shadow spread and separately styled wicks', async () => {
            await compareSnapshot(
                await createEnterpriseChart(buildOptions(SPREAD_SHADOW, { up: STYLED_WICKS, down: STYLED_WICKS }))
            );
        });

        it('should render a candlestick chart with a shadow and shared wick styling', async () => {
            await compareSnapshot(await createEnterpriseChart(buildOptions(SHADOW)));
        });

        it('should render a candlestick chart with a shadow and separately styled wicks', async () => {
            await compareSnapshot(
                await createEnterpriseChart(buildOptions(SHADOW, { up: STYLED_WICKS, down: STYLED_WICKS }))
            );
        });
    });

    describe('Series Matching - AG-16450', () => {
        let chart: any;

        afterEach(() => {
            if (chart) {
                chart.destroy();
                (chart as unknown) = undefined;
            }
        });

        describe('Candlestick series matching', () => {
            it('should not recreate candlestick series when direction property is omitted on update', async () => {
                const options: AgChartOptions = {
                    data: [
                        { year: new Date(2020, 0, 1), low: 3.07, close: 4.78, open: 6.3, high: 7.27 },
                        { year: new Date(2021, 0, 1), low: 4.87, open: 5.8, close: 6.66, high: 7.09 },
                    ],
                    legend: { enabled: true },
                    series: [
                        {
                            type: 'candlestick',
                            xKey: 'year',
                            lowKey: 'low',
                            openKey: 'open',
                            closeKey: 'close',
                            highKey: 'high',
                            tooltip: {
                                renderer: () => 'test',
                            },
                        },
                    ],
                };

                const chartInstance = await createEnterpriseChart(options);
                chart = deproxy(chartInstance);

                const seriesIdBefore = chart.series[0]?.id;
                const legendDataBefore = chart.ctx.legendManager.getData();

                await chartInstance.updateDelta({
                    series: [
                        {
                            type: 'candlestick',
                            xKey: 'year',
                            lowKey: 'low',
                            openKey: 'open',
                            closeKey: 'close',
                            highKey: 'high',
                            tooltip: {
                                renderer: () => 'test',
                            },
                        },
                    ],
                });
                await waitForChartStability(chart);

                const seriesIdAfter = chart.series[0]?.id;
                const legendDataAfter = chart.ctx.legendManager.getData();

                expect(seriesIdAfter).toBe(seriesIdBefore);

                expect(legendDataAfter).toHaveLength(1);
                expect(legendDataBefore).toHaveLength(1);
                expect(legendDataAfter[0].seriesId).toBe(legendDataBefore[0].seriesId);

                await compareImageSnapshot(chart, ctx, IMAGE_SNAPSHOT_DEFAULTS);
            });
        });

        describe('Candlestick legend regression', () => {
            it('should not accumulate legend items when updating candlestick tooltip renderer', async () => {
                const options: AgChartOptions = {
                    data: [
                        { year: new Date(2020, 0, 1), low: 3.07, close: 4.78, open: 6.3, high: 7.27, value: 10 },
                        { year: new Date(2021, 0, 1), low: 4.87, open: 5.8, close: 6.66, high: 7.09, value: 20 },
                    ],
                    series: [
                        {
                            type: 'candlestick',
                            xKey: 'year',
                            lowKey: 'low',
                            openKey: 'open',
                            closeKey: 'close',
                            highKey: 'high',
                            tooltip: { renderer: () => 'tooltip 1' },
                        },
                        { type: 'line', xKey: 'year', yKey: 'value', yName: 'Value' },
                    ],
                };

                const chartInstance = await createEnterpriseChart(options);
                chart = deproxy(chartInstance);

                const legendDataBefore = chart.ctx.legendManager.getData();
                expect(legendDataBefore).toHaveLength(2);

                await chartInstance.updateDelta({
                    series: [
                        {
                            type: 'candlestick',
                            xKey: 'year',
                            lowKey: 'low',
                            openKey: 'open',
                            closeKey: 'close',
                            highKey: 'high',
                            tooltip: { renderer: () => 'tooltip 1' },
                        },
                        { type: 'line', xKey: 'year', yKey: 'value', yName: 'Value' },
                    ],
                });
                await waitForChartStability(chart);

                let legendDataAfter = chart.ctx.legendManager.getData();
                expect(legendDataAfter).toHaveLength(2);

                await chartInstance.updateDelta({
                    series: [
                        {
                            type: 'candlestick',
                            xKey: 'year',
                            lowKey: 'low',
                            openKey: 'open',
                            closeKey: 'close',
                            highKey: 'high',
                            tooltip: { renderer: () => 'tooltip 2' },
                        },
                        { type: 'line', xKey: 'year', yKey: 'value', yName: 'Value' },
                    ],
                });
                await waitForChartStability(chart);

                legendDataAfter = chart.ctx.legendManager.getData();

                expect(legendDataAfter).toHaveLength(2);

                const seriesIds = legendDataAfter.map((d: any) => d.seriesId);
                const uniqueSeriesIds = new Set(seriesIds);
                expect(uniqueSeriesIds.size).toBe(2);

                await compareImageSnapshot(chart, ctx, IMAGE_SNAPSHOT_DEFAULTS);
            });
        });
    });
});

describeSeriesConformance(ENTERPRISE_SERIES_FIXTURES.candlestick, AgCharts);
