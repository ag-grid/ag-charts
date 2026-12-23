import { afterEach, describe, expect, it } from 'vitest';

import {
    type AgBoxPlotSeriesItemStylerParams,
    type AgBoxPlotSeriesOptions,
    type AgBoxPlotSeriesStyle,
    type AgBoxPlotSeriesStylerParams,
    type AgCartesianChartOptions,
    type AgChartInstance,
    type AgChartOptions,
    AgCharts,
} from 'ag-charts-community';
import {
    BIG,
    type ChartOrProxy,
    IMAGE_SNAPSHOT_DEFAULTS,
    MIN_UNHIGHLIGHT_DELAY,
    type MockBoxPlotStyler,
    NEG_BIG,
    SINGLE_HIGHLIGHT_SHARED_TOOLTIP,
    type SceneNodeExpectation,
    compareImageSnapshot,
    createSceneGeometrySampler,
    deproxy,
    describeSeriesConformance,
    expectAnimatedEndpointsMatchStatic,
    expectMonotonic,
    expectPixelIdenticalAcrossMagnitude,
    expectProgresses,
    expectSceneTrajectory,
    expectWarningsCalls,
    getSeriesAggregationInternals,
    getSeriesContextNodeData,
    getSeriesOptions,
    getSeriesSelectionNodes,
    hoverAction,
    hoverDatum,
    magnitudePair,
    newFreezableMock,
    setupMockCanvas,
    setupMockConsole,
    spyOnAnimationFrames,
    spyOnAnimationManager,
    stripAxes,
    waitForChartStability,
    withUndocumentedOptions,
} from 'ag-charts-community-test';

import { ENTERPRISE_SERIES_FIXTURES } from '../../test/conformance/enterpriseSeriesFixtures';
import {
    DEFAULT_DISABLED_SHADOW,
    SHADOW,
    type WhiskerItemNode,
    createEnterpriseChart,
    itemNodes,
    prepareEnterpriseTestOptions,
    renderEnterpriseChartImage,
    shadowedShapes,
} from '../../test/utils';

const BOX_PLOT_SERIES: AgBoxPlotSeriesOptions = {
    type: 'box-plot',
    xKey: 'year',
    minKey: 'min',
    q1Key: 'q1',
    medianKey: 'median',
    q3Key: 'q3',
    maxKey: 'max',
};

const BOX_PLOT_BAR_OPTIONS: AgCartesianChartOptions = {
    data: [
        { year: '2020', min: 3.07, q1: 4.78, median: 5.3, q3: 6.3, max: 7.27 },
        { year: '2021', min: 4.87, q1: 5.8, median: 6.13, q3: 6.66, max: 7.09 },
        { year: '2022', min: 4.4, q1: 4.41, median: 4.64, q3: 4.96, max: 5.2 },
        { year: '2023', min: 7.31, q1: 7.32, median: 7.32, q3: 7.33, max: 7.33 },
    ],
    series: [BOX_PLOT_SERIES],
};

const CONTINUOUS_DATA = [
    { year: new Date(2020, 0, 1), min: 3.07, q1: 4.78, median: 5.3, q3: 6.3, max: 7.27 },
    { year: new Date(2021, 0, 1), min: 4.87, q1: 5.8, median: 6.13, q3: 6.66, max: 7.09 },
    { year: new Date(2022, 0, 1), min: 4.4, q1: 4.41, median: 4.64, q3: 4.96, max: 5.2 },
    { year: new Date(2023, 0, 1), min: 7.31, q1: 7.32, median: 7.32, q3: 7.33, max: 7.33 },
];

function switchSeriesType<T extends AgCartesianChartOptions>(opts: T, direction: 'horizontal' | 'vertical'): T {
    return {
        ...opts,
        series: opts['series']?.map((s) => ({
            ...s,
            direction,
        })),
    };
}

describe('BoxPlotSeries', () => {
    setupMockConsole();
    const ctx = setupMockCanvas();

    const compareSnapshot = async (chart: ChartOrProxy<any>) => {
        await compareImageSnapshot(chart, ctx, IMAGE_SNAPSHOT_DEFAULTS);

        deproxy(chart).destroy();
    };

    it(`should render a box-plot chart as expected`, async () => {
        const options = BOX_PLOT_BAR_OPTIONS;
        await compareSnapshot(await createEnterpriseChart(options));
    });

    it(`should render a horizontal box-plot chart as expected`, async () => {
        const options = switchSeriesType(BOX_PLOT_BAR_OPTIONS, 'horizontal');
        await compareSnapshot(await createEnterpriseChart(options));
    });

    it(`should render a box-plot chart with a unit time x-axis`, async () => {
        const options: AgChartOptions = {
            ...BOX_PLOT_BAR_OPTIONS,
            data: CONTINUOUS_DATA,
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

    it(`should render a box-plot chart with a time x-axis`, async () => {
        const options: AgChartOptions = {
            ...BOX_PLOT_BAR_OPTIONS,
            data: CONTINUOUS_DATA,
            axes: {
                y: {
                    position: 'left',
                    type: 'number',
                },
                x: {
                    position: 'bottom',
                    type: 'time',
                    nice: false,
                },
            },
        };
        await compareSnapshot(await createEnterpriseChart(options));
    });

    it(`should render a horizontal box-plot chart with a unit time y-axis`, async () => {
        const options: AgChartOptions = {
            ...switchSeriesType(BOX_PLOT_BAR_OPTIONS, 'horizontal'),
            data: CONTINUOUS_DATA,
            axes: {
                x: {
                    position: 'bottom',
                    type: 'number',
                },
                y: {
                    position: 'left',
                    type: 'unit-time',
                },
            },
        };
        await compareSnapshot(await createEnterpriseChart(options));
    });

    it(`should render a horizontal box-plot chart with a time y-axis`, async () => {
        const options: AgChartOptions = {
            ...switchSeriesType(BOX_PLOT_BAR_OPTIONS, 'horizontal'),
            data: CONTINUOUS_DATA,
            axes: {
                x: {
                    position: 'bottom',
                    type: 'number',
                },
                y: {
                    position: 'left',
                    type: 'time',
                    nice: false,
                },
            },
        };
        await compareSnapshot(await createEnterpriseChart(options));
    });

    it(`should render a box-plot chart as expected with reversed axes`, async () => {
        const options: AgChartOptions = {
            ...BOX_PLOT_BAR_OPTIONS,
            axes: {
                x: {
                    type: 'category',
                    position: 'bottom',
                    reverse: true,
                },
                y: {
                    type: 'number',
                    position: 'left',
                    reverse: true,
                },
            },
        };
        await compareSnapshot(await createEnterpriseChart(options));
    });

    it(`should render a horizontal box-plot chart as expected with reversed axes`, async () => {
        const options: AgChartOptions = {
            ...switchSeriesType(BOX_PLOT_BAR_OPTIONS, 'horizontal'),
            axes: {
                y: {
                    type: 'category',
                    position: 'left',
                    reverse: true,
                },
                x: {
                    type: 'number',
                    position: 'bottom',
                    reverse: true,
                },
            },
        };
        await compareSnapshot(await createEnterpriseChart(options));
    });

    it(`should render a box-plot chart with a reversed unit time x-axis`, async () => {
        const options: AgChartOptions = {
            ...BOX_PLOT_BAR_OPTIONS,
            data: CONTINUOUS_DATA,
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

    it(`should render a box-plot chart with a reversed time x-axis`, async () => {
        const options: AgChartOptions = {
            ...BOX_PLOT_BAR_OPTIONS,
            data: CONTINUOUS_DATA,
            axes: {
                y: {
                    position: 'left',
                    type: 'number',
                },
                x: {
                    position: 'bottom',
                    type: 'time',
                    nice: false,
                    reverse: true,
                },
            },
        };
        await compareSnapshot(await createEnterpriseChart(options));
    });

    it(`should render a horizontal box-plot chart with a reversed unit time y-axis`, async () => {
        const options: AgChartOptions = {
            ...switchSeriesType(BOX_PLOT_BAR_OPTIONS, 'horizontal'),
            data: CONTINUOUS_DATA,
            axes: {
                x: {
                    position: 'bottom',
                    type: 'number',
                },
                y: {
                    position: 'left',
                    type: 'unit-time',
                    reverse: true,
                },
            },
        };
        await compareSnapshot(await createEnterpriseChart(options));
    });

    it(`should render a horizontal box-plot chart with a reversed time y-axis`, async () => {
        const options: AgChartOptions = {
            ...switchSeriesType(BOX_PLOT_BAR_OPTIONS, 'horizontal'),
            data: CONTINUOUS_DATA,
            axes: {
                x: {
                    position: 'bottom',
                    type: 'number',
                },
                y: {
                    position: 'left',
                    type: 'time',
                    nice: false,
                    reverse: true,
                },
            },
        };
        await compareSnapshot(await createEnterpriseChart(options));
    });

    // Each box grows vertically about its median: scalingY sweeps 0 -> 1 while scalingX holds.
    describe('initial animation', () => {
        const frames = spyOnAnimationFrames();

        const boxKeys = (sample: ReadonlyMap<string, unknown>) =>
            [...sample.keys()].filter((key) => /^series\[0\]\/path\[/.test(key));

        it('boxes grow from the median (scalingY 0 -> 1, scalingX constant) on the initial reveal', async () => {
            const proxy = await createEnterpriseChart({ ...BOX_PLOT_BAR_OPTIONS });
            const sampler = createSceneGeometrySampler(proxy);
            const trajectory = await frames.captureAnimationFrames(proxy, sampler);
            await frames.runToEnd(proxy);

            const keys = boxKeys(trajectory.at(-1)!);
            expect(keys, 'one box node per datum').toHaveLength(4);

            for (const key of keys) {
                const scalingY = trajectory.map((frame) => frame.get(key)!.scalingY);
                // Anti-vacuity: without these the directional spec below could pass flat.
                expect(scalingY[0], `${key} scalingY at frame 0`).toBeLessThanOrEqual(0.01);
                expect(scalingY.at(-1)!, `${key} scalingY at final frame`).toBeCloseTo(1, 2);
                expectMonotonic(scalingY, 'increasing');
                expectProgresses(scalingY);
            }

            const spec: Record<string, SceneNodeExpectation> = {};
            for (const key of keys) {
                spec[key] = { scalingY: ['increases', 'progresses'], scalingX: 'constant' };
            }
            expectSceneTrajectory(trajectory, spec);

            deproxy(proxy).destroy();
        });

        // The animated reveal must settle at exactly what a snapped render of the options produces.
        it('reveal endpoints match a static render', async () => {
            const options: AgChartOptions = { ...BOX_PLOT_BAR_OPTIONS };
            prepareEnterpriseTestOptions(options);
            // Widen whiskers, keeping min < q1 < median < q3 < max, so the render reshapes.
            const widened: AgChartOptions = {
                ...options,
                data: BOX_PLOT_BAR_OPTIONS.data!.map((d) => ({ ...d, min: d.min - 0.5, max: d.max + 0.5 })),
            };

            // Bespoke: the prepared options are reused by the update inside `expectAnimatedEndpointsMatchStatic`.
            const chart = AgCharts.create(options);
            await expectAnimatedEndpointsMatchStatic(frames, () => ctx.snapshot(), chart, options, widened);

            deproxy(chart).destroy();
        });
    });

    describe('gradient fill', () => {
        it('should render box plot series with a default gradient fill', async () => {
            const options: AgCartesianChartOptions = {
                ...BOX_PLOT_BAR_OPTIONS,
                series: [
                    {
                        ...BOX_PLOT_SERIES,
                        fill: {
                            type: 'gradient',
                        },
                    },
                ],
            };
            await compareSnapshot(await createEnterpriseChart(options));
        });

        it('should render box plot series with a gradient fill', async () => {
            const options: AgCartesianChartOptions = {
                ...BOX_PLOT_BAR_OPTIONS,
                series: [
                    {
                        ...BOX_PLOT_SERIES,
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
                ],
            };
            await compareSnapshot(await createEnterpriseChart(options));
        });
    });

    describe('shadow', () => {
        const STYLED_WHISKERS = { stroke: 'navy', strokeWidth: 3 };
        const SPREAD_SHADOW = { ...SHADOW, spread: 6 };

        const buildOptions = (
            shadow?: typeof SHADOW & { spread?: number },
            seriesOptions?: Record<string, unknown>,
            direction: 'horizontal' | 'vertical' = 'vertical'
        ): AgChartOptions => {
            const series = { ...BOX_PLOT_BAR_OPTIONS.series![0], shadow, ...seriesOptions };
            return switchSeriesType({ ...BOX_PLOT_BAR_OPTIONS, series: [series] }, direction);
        };

        it('defaults to a disabled shadow', async () => {
            const chart = deproxy(await createEnterpriseChart(buildOptions()));

            expect(getSeriesOptions<AgBoxPlotSeriesOptions>(chart).shadow).toEqual(DEFAULT_DISABLED_SHADOW);
            chart.destroy();
        });

        it('shadows nothing when no shadow is set', async () => {
            const chart = deproxy(await createEnterpriseChart(buildOptions()));

            expect(itemNodes(chart)).toHaveLength(4);
            expect(shadowedShapes(chart.series[0].contentGroup)).toEqual([]);
            chart.destroy();
        });

        it.each(['vertical', 'horizontal'] as const)(
            'casts one silhouette shadow over each %s box, whiskers and caps',
            async (direction) => {
                const chart = deproxy(await createEnterpriseChart(buildOptions(SHADOW, undefined, direction)));

                const shapes = itemNodes<WhiskerItemNode>(chart);
                expect(shapes).toHaveLength(4);
                for (const shape of shapes) {
                    expect(shape.shadowMode).toBe('silhouette');
                    expect(shape.fillShadow).toMatchObject(SHADOW);
                    expect(shape.horizontal).toBe(direction === 'horizontal');
                }
                chart.destroy();
            }
        );

        it('keeps shared whiskers on the box path and styled whiskers on their own path', async () => {
            const shared = deproxy(await createEnterpriseChart(buildOptions(SHADOW)));
            for (const node of itemNodes<WhiskerItemNode>(shared)) {
                expect(node.wickPath.isEmpty()).toBe(true);
            }
            shared.destroy();

            // The styled whiskers are drawn apart from the box, so they reach the shadow through renderSilhouetteExtras.
            const styled = deproxy(await createEnterpriseChart(buildOptions(SHADOW, { whisker: STYLED_WHISKERS })));
            for (const node of itemNodes<WhiskerItemNode>(styled)) {
                expect(node.wickPath.isEmpty()).toBe(false);
                expect(node.shadowMode).toBe('silhouette');
                expect(node.fillShadow).toMatchObject(SHADOW);
            }
            styled.destroy();
        });

        it('carries the shadow spread to the silhouette shadow of every box', async () => {
            const chart = deproxy(
                await createEnterpriseChart(buildOptions(SPREAD_SHADOW, { whisker: STYLED_WHISKERS }))
            );

            expect(itemNodes(chart).length).toBeGreaterThan(0);

            for (const shape of itemNodes(chart)) {
                expect(shape.shadowMode).toBe('silhouette');
                expect(shape.fillShadow).toMatchObject(SPREAD_SHADOW);
            }
            chart.destroy();
        });

        it('should render a box-plot chart with a shadow spread and shared whisker styling', async () => {
            await compareSnapshot(await createEnterpriseChart(buildOptions(SPREAD_SHADOW)));
        });

        it('should render a box-plot chart with a shadow spread and separately styled whiskers', async () => {
            await compareSnapshot(
                await createEnterpriseChart(buildOptions(SPREAD_SHADOW, { whisker: STYLED_WHISKERS }, 'horizontal'))
            );
        });

        it('should render a box-plot chart with a shadow and shared whisker styling', async () => {
            await compareSnapshot(await createEnterpriseChart(buildOptions(SHADOW)));
        });

        it('should render a box-plot chart with a shadow and separately styled whiskers', async () => {
            await compareSnapshot(await createEnterpriseChart(buildOptions(SHADOW, { whisker: STYLED_WHISKERS })));
        });

        it('should render a horizontal box-plot chart with a shadow and separately styled whiskers', async () => {
            await compareSnapshot(
                await createEnterpriseChart(buildOptions(SHADOW, { whisker: STYLED_WHISKERS }, 'horizontal'))
            );
        });
    });

    describe('item styler whisker stroke', () => {
        let chart: AgChartInstance | undefined;
        afterEach(() => {
            chart?.destroy();
            chart = undefined;
        });

        it.each([
            ['follows the stroke an item styler gives its box', {}, { styled: 'red', plain: 'blue' }],
            ['keeps the series whisker stroke', { whisker: { stroke: 'green' } }, { styled: 'green', plain: 'green' }],
        ])('a whisker %s', async (_name, seriesOptions, expected) => {
            const series: AgBoxPlotSeriesOptions = {
                ...BOX_PLOT_SERIES,
                stroke: 'blue',
                ...seriesOptions,
                itemStyler: ({ datum }) => (datum.year === '2021' ? { stroke: 'red' } : {}),
            };
            chart = await createEnterpriseChart({ ...BOX_PLOT_BAR_OPTIONS, series: [series] });

            const [first, second] = itemNodes<WhiskerItemNode & { readonly wickStroke?: string }>(chart);
            expect(second.wickStroke).toBe(expected.styled);
            expect(first.wickStroke).toBe(expected.plain);
        });
    });

    describe('whisker stroke from the box stroke', () => {
        type WickNode = WhiskerItemNode & { readonly wickStroke?: string; readonly wickStrokeWidth?: number };
        let chart: AgChartInstance | undefined;
        afterEach(() => {
            chart?.destroy();
            chart = undefined;
        });

        const create = async (seriesOptions: Partial<AgBoxPlotSeriesOptions>) => {
            const series = { ...BOX_PLOT_SERIES, stroke: 'blue', strokeWidth: 3, ...seriesOptions };
            chart = await createEnterpriseChart({ ...BOX_PLOT_BAR_OPTIONS, series: [series] });
            return chart;
        };
        const wick = ({ wickStroke, wickStrokeWidth }: WickNode) => ({
            stroke: wickStroke,
            strokeWidth: wickStrokeWidth,
        });

        it.each([
            ['the box stroke', {}, { stroke: 'blue', strokeWidth: 3 }],
            ['the series whisker stroke', { whisker: { stroke: 'black' } }, { stroke: 'black', strokeWidth: 3 }],
        ])('reports %s as the resolved whisker stroke', async (_name, seriesOptions, expected) => {
            await create(seriesOptions);
            expect(getSeriesOptions<AgBoxPlotSeriesOptions>(chart!).whisker).toMatchObject(expected);
        });

        it.each([
            ['follows the highlighted box stroke', {}, { stroke: 'red', strokeWidth: 6 }],
            ['keeps the series whisker stroke', { whisker: { stroke: 'black' } }, { stroke: 'black', strokeWidth: 6 }],
        ])('a highlighted whisker %s', async (_name, seriesOptions, expected) => {
            await create({ ...seriesOptions, highlight: { highlightedItem: { stroke: 'red', strokeWidth: 6 } } });
            await hoverDatum(chart!, 0, 0);

            const [highlighted] = getSeriesSelectionNodes<WickNode>(chart!, 'highlightSelection');
            expect(wick(highlighted)).toEqual(expected);
        });

        const stylers = [
            ['series styler', { styler: () => ({ whisker: { stroke: 'black' } }) }],
            ['item styler', { itemStyler: () => ({ whisker: { stroke: 'black' } }) }],
        ] as const;

        it.each(stylers)(
            'a highlighted whisker stroked by a %s follows the highlighted width',
            async (_name, styler) => {
                await create({ ...styler, highlight: { highlightedItem: { stroke: 'red', strokeWidth: 6 } } });
                await hoverDatum(chart!, 0, 0);

                const [highlighted] = getSeriesSelectionNodes<WickNode>(chart!, 'highlightSelection');
                expect(wick(highlighted)).toEqual({ stroke: 'black', strokeWidth: 6 });
            }
        );

        it('a highlighted whisker follows a series styler result that changed since the last highlight', async () => {
            let stroke = 'black';
            await create({ styler: () => ({ stroke }), highlight: { highlightedItem: { strokeWidth: 6 } } });
            await hoverDatum(chart!, 0, 0);
            stroke = 'green';
            await hoverDatum(chart!, 0, 1);

            const [highlighted] = getSeriesSelectionNodes<WickNode>(chart!, 'highlightSelection');
            expect(wick(highlighted)).toEqual({ stroke: 'green', strokeWidth: 6 });
        });

        it.each([
            ['follows the selected box stroke width', undefined, 7],
            ['keeps the series whisker stroke width', 1, 1],
        ])('a selected whisker %s', async (_name, whiskerWidth, expected) => {
            const seriesOptions = whiskerWidth == null ? {} : { whisker: { strokeWidth: whiskerWidth } };
            await create({ ...seriesOptions, selection: { enabled: true, selectedItem: { strokeWidth: 7 } } });
            await selectFirstItem();

            const [selected, unselected] = itemNodes<WickNode>(chart!);
            expect(selected.wickStrokeWidth).toBe(expected);
            expect(unselected.wickStrokeWidth).toBe(whiskerWidth ?? 3);
        });

        it.each(stylers)('a selected whisker stroked by a %s follows the selected width', async (_name, styler) => {
            await create({ ...styler, selection: { enabled: true, selectedItem: { strokeWidth: 7 } } });
            await selectFirstItem();

            const [selected, unselected] = itemNodes<WickNode>(chart!);
            expect(wick(selected)).toEqual({ stroke: 'black', strokeWidth: 7 });
            expect(wick(unselected)).toEqual({ stroke: 'black', strokeWidth: 3 });
        });

        it('a selected whisker follows the selected box once an update turns selection on', async () => {
            const selectedItem = { strokeWidth: 7 };
            await create({ selection: { enabled: false, selectedItem } });
            const series = { ...BOX_PLOT_SERIES, stroke: 'blue', strokeWidth: 3 };
            await chart!.updateDelta({ series: [{ ...series, selection: { enabled: true, selectedItem } }] });
            await waitForChartStability(chart!);
            await selectFirstItem();

            const [selected, unselected] = itemNodes<WickNode>(chart!);
            expect(wick(selected)).toEqual({ stroke: 'blue', strokeWidth: 7 });
            expect(wick(unselected)).toEqual({ stroke: 'blue', strokeWidth: 3 });
        });

        async function selectFirstItem() {
            const { id, data } = getSeriesAggregationInternals(chart!);
            chart!.setSelection([{ seriesId: id, itemId: data!.getItemIdFromIndex(0) }]);
            await waitForChartStability(chart!);
        }
    });

    describe('AG-15782 styler', () => {
        let chart: AgChartInstance;
        type D1 = { s1_min: number; s1_q1: number; s1_median: number; s1_q3: number; s1_max: number };
        type D2 = { s2_min: number; s2_q1: number; s2_median: number; s2_q3: number; s2_max: number };
        type D = { role: string } & D1 & D2;
        type C = unknown;
        type M = MockBoxPlotStyler<D, C>;
        type O = AgCartesianChartOptions<D, C>;
        let styler: ReturnType<typeof newFreezableMock<D, C, M>>;

        const data: D[] = [
            {
                role: 'Sales Executive',
                s1_min: 4001,
                s2_min: 3500,
                s1_q1: 5071,
                s2_q1: 4700,
                s1_median: 6232,
                s2_median: 5800,
                s1_q3: 8620,
                s2_q3: 9100,
                s1_max: 13872,
                s2_max: 14500,
            },
            {
                role: 'Research Scientist',
                s1_min: 1009,
                s2_min: 1200,
                s1_q1: 2389,
                s2_q1: 2100,
                s1_median: 2889,
                s2_median: 2600,
                s1_q3: 3904,
                s2_q3: 4200,
                s1_max: 5974,
                s2_max: 6100,
            },
            {
                role: 'Manufacturing Director',
                s1_min: 4011,
                s2_min: 3900,
                s1_q1: 5121,
                s2_q1: 5000,
                s1_median: 6474,
                s2_median: 6900,
                s1_q3: 9547,
                s2_q3: 10000,
                s1_max: 13973,
                s2_max: 14100,
            },
            {
                role: 'Manager',
                s1_min: 12504,
                s2_min: 12000,
                s1_q1: 16437,
                s2_q1: 15000,
                s1_median: 17465,
                s2_median: 16800,
                s1_q3: 19187,
                s2_q3: 19500,
                s1_max: 19999,
                s2_max: 20000,
            },
            {
                role: 'Research Director',
                s1_min: 11031,
                s2_min: 10500,
                s1_q1: 13499,
                s2_q1: 12500,
                s1_median: 16598,
                s2_median: 15500,
                s1_q3: 19038,
                s2_q3: 18500,
                s1_max: 19973,
                s2_max: 19800,
            },
            {
                role: 'Human Resources',
                s1_min: 1555,
                s2_min: 1400,
                s1_q1: 2342,
                s2_q1: 2200,
                s1_median: 3195,
                s2_median: 3100,
                s1_q3: 5985,
                s2_q3: 5800,
                s1_max: 10725,
                s2_max: 11200,
            },
        ];

        beforeEach(() => {
            styler = newFreezableMock<D, C, M>(
                (params: AgBoxPlotSeriesStylerParams<D, C>): AgBoxPlotSeriesStyle | undefined => {
                    if (params.yName === 'Company 1')
                        return {
                            fill: 'cyan',
                            lineDash: [7, 2],
                            lineDashOffset: 5,
                            stroke: 'blue',
                            strokeWidth: 7,
                            strokeOpacity: 0.5,
                            whisker: {
                                lineDash: [3, 3],
                                lineDashOffset: 5,
                                stroke: 'navy',
                                strokeWidth: 3,
                                strokeOpacity: 1,
                            },
                        };
                    else if (params.yName === 'Company 2')
                        return {
                            fill: 'magenta',
                            fillOpacity: 0.5,
                            cornerRadius: 15,
                            cap: { lengthRatio: 1 },
                        };
                    return {};
                }
            );
        });
        describe('init', () => {
            let c1: C;
            let c2: C;
            beforeEach(async () => {
                c1 = { name: 'context 1' };
                c2 = { name: 'context 2' };
                chart = await createEnterpriseChart<O>({
                    data,
                    series: [
                        {
                            type: 'box-plot',
                            yName: 'Company 1',
                            xKey: 'role',
                            minKey: 's1_min',
                            q1Key: 's1_q1',
                            medianKey: 's1_median',
                            q3Key: 's1_q3',
                            maxKey: 's1_max',

                            context: c1,
                            fill: 'lime', // ignored
                            stroke: 'lawngreen', // ignored
                            whisker: { stroke: 'seagreen' }, // ignored
                            styler: styler.frozen,
                        },
                        {
                            type: 'box-plot',
                            yName: 'Company 2',
                            xKey: 'role',
                            minKey: 's2_min',
                            q1Key: 's2_q1',
                            medianKey: 's2_median',
                            q3Key: 's2_q3',
                            maxKey: 's2_max',

                            context: c2,
                            stroke: 'gold', // not ignored
                            styler: styler.frozen,
                        },
                    ],
                });
            });
            it('snapshot', async () => {
                await compareSnapshot(chart);
            });
            describe('callbacks', () => {
                it('context', () => {
                    styler.expect().nthCalledWithContext(0, c1);
                    styler.expect().nthCalledWithContext(1, c2);
                    styler.expect().toHaveBeenCalledTimes(2);
                });
                it('params', () => {
                    expect(styler.mock.mock.calls).toMatchSnapshot();
                });
            });
        });
        describe('priorities', () => {
            beforeEach(async () => {
                const itemStyler = (params: AgBoxPlotSeriesItemStylerParams<D, C>): AgBoxPlotSeriesStyle => {
                    if (params.seriesId === 'BoxPlotSeries-2') {
                        if (params.datum.role === 'Manager') {
                            return { fill: 'darkgreen', cornerRadius: 0 };
                        }
                    }
                    if (params.datum.role === 'Human Resources') {
                        return { fill: 'grey', cornerRadius: 0 };
                    }
                    return {};
                };
                chart = await createEnterpriseChart<O>({
                    data,
                    series: [
                        {
                            type: 'box-plot',
                            yName: 'Company 1',
                            xKey: 'role',
                            minKey: 's1_min',
                            q1Key: 's1_q1',
                            medianKey: 's1_median',
                            q3Key: 's1_q3',
                            maxKey: 's1_max',

                            fill: 'lime', // ignored
                            stroke: 'lawngreen', // ignored
                            whisker: { stroke: 'seagreen' }, // ignored
                            itemStyler,
                            styler: styler.frozen,
                        },
                        {
                            type: 'box-plot',
                            yName: 'Company 2',
                            xKey: 'role',
                            minKey: 's2_min',
                            q1Key: 's2_q1',
                            medianKey: 's2_median',
                            q3Key: 's2_q3',
                            maxKey: 's2_max',

                            stroke: 'gold', // not ignored
                            cornerRadius: 45, // ignored (overridden by: styler, itemStyler for Manager & Human Resources)
                            itemStyler,
                            styler: styler.frozen,
                        },
                    ],
                });
            });
            it('snapshot', async () => {
                await compareSnapshot(chart);
            });
        });
        describe('gradient-pattern', () => {
            beforeEach(async () => {
                chart = await createEnterpriseChart<O>({
                    data,
                    series: [
                        {
                            type: 'box-plot',
                            yName: 'Company 1',
                            xKey: 'role',
                            minKey: 's1_min',
                            q1Key: 's1_q1',
                            medianKey: 's1_median',
                            q3Key: 's1_q3',
                            maxKey: 's1_max',
                            fill: { type: 'gradient' },
                            styler: () => {
                                return { fill: { type: 'gradient' } };
                            },
                        },
                        {
                            type: 'box-plot',
                            yName: 'Company 2',
                            xKey: 'role',
                            minKey: 's2_min',
                            q1Key: 's2_q1',
                            medianKey: 's2_median',
                            q3Key: 's2_q3',
                            maxKey: 's2_max',
                            fill: { type: 'pattern' },
                            styler: () => {
                                return { fill: { type: 'pattern' } };
                            },
                        },
                    ],
                });
            });
            it('snapshot', async () => {
                await compareSnapshot(chart);
            });
        });
        describe('highlights', () => {
            beforeEach(async () => {
                chart = await createEnterpriseChart<O>({
                    data,
                    ...SINGLE_HIGHLIGHT_SHARED_TOOLTIP,
                    series: [
                        {
                            type: 'box-plot',
                            yName: 'Company 1',
                            xKey: 'role',
                            minKey: 's1_min',
                            q1Key: 's1_q1',
                            medianKey: 's1_median',
                            q3Key: 's1_q3',
                            maxKey: 's1_max',
                            styler: styler.frozen,
                        },
                        {
                            type: 'box-plot',
                            yName: 'Company 2',
                            xKey: 'role',
                            minKey: 's2_min',
                            q1Key: 's2_q1',
                            medianKey: 's2_median',
                            q3Key: 's2_q3',
                            maxKey: 's2_max',
                            styler: styler.frozen,
                        },
                    ],
                });
            });

            const miss = { x: 200, y: 100 } as const;
            const series0datum0 = { x: 100, y: 333 } as const;
            const series0datum2 = { x: 222, y: 424 } as const;
            const series1datum0 = { x: 145, y: 333 } as const;
            const legendItem0 = { x: 333, y: 572 } as const;
            const legendItem1 = { x: 444, y: 572 } as const;

            describe('single', () => {
                async function testHover(p: { readonly x: number; readonly y: number }) {
                    await hoverAction(p.x, p.y)(chart);
                    expect(styler.mock.mock.calls).toMatchSnapshot();
                }
                it('miss', async () => testHover(miss));
                it('series[0].datum[0]', async () => testHover(series0datum0));
                it('series[0].datum[2]', async () => testHover(series0datum2));
                it('series[1].datum[0]', async () => testHover(series1datum0));
                it('legendItem[0]', async () => testHover(legendItem0));
                it('legendItem[1]', async () => testHover(legendItem1));
            });
            describe('sequenced', () => {
                async function hover(p: { readonly x: number; readonly y: number }) {
                    await hoverAction(p.x, p.y)(chart);
                    await waitForChartStability(chart);
                }
                function popCalls() {
                    const result = [...styler.mock.mock.calls];
                    styler.mock.mockClear();
                    return result;
                }
                it('1', async () => {
                    await hover(miss);
                    expect(popCalls()).toMatchSnapshot();

                    await hover(series0datum0);
                    expect(popCalls()).toMatchSnapshot();

                    await hover(miss);
                    expect(popCalls()).toMatchSnapshot();

                    await hover(series0datum2);
                    expect(popCalls()).toMatchSnapshot();

                    await hover(miss);
                    expect(popCalls()).toMatchSnapshot();

                    await hover(series1datum0);
                    expect(popCalls()).toMatchSnapshot();

                    await hover(miss);
                    expect(popCalls()).toMatchSnapshot();

                    await hover(legendItem0);
                    expect(popCalls()).toMatchSnapshot();

                    await hover(legendItem1);
                    await waitForChartStability(chart, MIN_UNHIGHLIGHT_DELAY);
                    expect(popCalls()).toMatchSnapshot();
                });
            });
        });
    });

    describe('segmentation', () => {
        it('should render box-plot series with segmentation styling on x-axis', async () => {
            const options: AgCartesianChartOptions = {
                data: [
                    { category: 'A', min: 3.07, q1: 4.78, median: 5.3, q3: 6.3, max: 7.27 },
                    { category: 'B', min: 4.87, q1: 5.8, median: 6.13, q3: 6.66, max: 7.09 },
                    { category: 'C', min: 4.4, q1: 4.41, median: 4.64, q3: 4.96, max: 5.2 },
                    { category: 'D', min: 7.31, q1: 7.32, median: 7.32, q3: 7.33, max: 7.33 },
                    { category: 'E', min: 5.1, q1: 6.2, median: 7, q3: 8.1, max: 9 },
                ],
                series: [
                    {
                        type: 'box-plot',
                        xKey: 'category',
                        minKey: 'min',
                        q1Key: 'q1',
                        medianKey: 'median',
                        q3Key: 'q3',
                        maxKey: 'max',
                        segmentation: {
                            key: 'x',
                            segments: [
                                { start: 'A', stop: 'B', fill: 'rgba(255, 0, 0, 0.3)', stroke: 'red', strokeWidth: 2 },
                                { start: 'C', stop: 'D', fill: 'rgba(0, 0, 255, 0.3)', stroke: 'blue', strokeWidth: 3 },
                                { start: 'E', fill: 'rgba(0, 255, 0, 0.3)', stroke: 'green', strokeWidth: 2 },
                            ],
                        },
                    },
                ],
            };
            await compareSnapshot(await createEnterpriseChart(options));
        });

        it('should render box-plot series with segmentation styling on y-axis', async () => {
            const options: AgCartesianChartOptions = {
                data: [
                    { x: 0, min: 3, q1: 5, median: 7, q3: 9, max: 12 },
                    { x: 1, min: 8, q1: 10, median: 13, q3: 16, max: 20 },
                    { x: 2, min: 15, q1: 18, median: 22, q3: 25, max: 30 },
                    { x: 3, min: 28, q1: 32, median: 35, q3: 38, max: 42 },
                ],
                series: [
                    {
                        type: 'box-plot',
                        xKey: 'x',
                        minKey: 'min',
                        q1Key: 'q1',
                        medianKey: 'median',
                        q3Key: 'q3',
                        maxKey: 'max',
                        segmentation: {
                            key: 'y',
                            segments: [
                                {
                                    start: 5,
                                    stop: 15,
                                    fill: 'rgba(255, 165, 0, 0.3)',
                                    stroke: 'orange',
                                    strokeWidth: 2,
                                },
                                {
                                    start: 15,
                                    stop: 25,
                                    fill: 'rgba(128, 0, 128, 0.3)',
                                    stroke: 'purple',
                                    strokeWidth: 3,
                                },
                                { start: 25, fill: 'rgba(0, 255, 255, 0.3)', stroke: 'cyan', strokeWidth: 4 },
                            ],
                        },
                    },
                ],
            };
            await compareSnapshot(await createEnterpriseChart(options));
        });

        it('should render horizontal box-plot series with segmentation', async () => {
            const options: AgCartesianChartOptions = {
                data: [
                    { category: 'A', min: 3.07, q1: 4.78, median: 5.3, q3: 6.3, max: 7.27 },
                    { category: 'B', min: 4.87, q1: 5.8, median: 6.13, q3: 6.66, max: 7.09 },
                    { category: 'C', min: 4.4, q1: 4.41, median: 4.64, q3: 4.96, max: 5.2 },
                    { category: 'D', min: 7.31, q1: 7.32, median: 7.32, q3: 7.33, max: 7.33 },
                ],
                series: [
                    {
                        type: 'box-plot',
                        direction: 'horizontal',
                        xKey: 'category',
                        minKey: 'min',
                        q1Key: 'q1',
                        medianKey: 'median',
                        q3Key: 'q3',
                        maxKey: 'max',
                        segmentation: {
                            key: 'x',
                            segments: [
                                {
                                    start: 'A',
                                    stop: 'B',
                                    fill: 'rgba(255, 192, 203, 0.4)',
                                    stroke: 'hotpink',
                                    strokeWidth: 2,
                                },
                                { start: 'C', fill: 'rgba(173, 216, 230, 0.4)', stroke: 'lightblue', strokeWidth: 3 },
                            ],
                        },
                    },
                ],
            };
            await compareSnapshot(await createEnterpriseChart(options));
        });

        it('should render box-plot series with pattern fill segmentation', async () => {
            const options: AgCartesianChartOptions = {
                data: [
                    { category: 'A', min: 3.07, q1: 4.78, median: 5.3, q3: 6.3, max: 7.27 },
                    { category: 'B', min: 4.87, q1: 5.8, median: 6.13, q3: 6.66, max: 7.09 },
                    { category: 'C', min: 4.4, q1: 4.41, median: 4.64, q3: 4.96, max: 5.2 },
                ],
                series: [
                    {
                        type: 'box-plot',
                        xKey: 'category',
                        minKey: 'min',
                        q1Key: 'q1',
                        medianKey: 'median',
                        q3Key: 'q3',
                        maxKey: 'max',
                        segmentation: {
                            key: 'x',
                            segments: [
                                {
                                    start: 'A',
                                    stop: 'B',
                                    fill: {
                                        type: 'pattern',
                                        pattern: 'vertical-lines',
                                        strokeWidth: 3,
                                    },
                                    stroke: '#ff6b6b',
                                    strokeWidth: 2,
                                },
                                {
                                    start: 'C',
                                    fill: {
                                        type: 'pattern',
                                        pattern: 'forward-slanted-lines',
                                    },
                                    stroke: '#4ecdc4',
                                    strokeWidth: 3,
                                },
                            ],
                        },
                    },
                ],
            };
            await compareSnapshot(await createEnterpriseChart(options));
        });
    });

    describe('null category key', () => {
        const BOX_PLOT_NULL_CATEGORY_KEY_DATA = [
            { year: '2020', min: 3.07, q1: 4.78, median: 5.3, q3: 6.3, max: 7.27 },
            { year: null, min: 4.87, q1: 5.8, median: 6.13, q3: 6.66, max: 7.09 },
            { year: '2022', min: 4.4, q1: 4.41, median: 4.64, q3: 4.96, max: 5.2 },
        ];

        const BOX_PLOT_NULL_CATEGORY_KEY_OPTIONS: AgChartOptions = {
            data: BOX_PLOT_NULL_CATEGORY_KEY_DATA,
            axes: {
                x: { type: 'category', position: 'bottom' },
                y: { type: 'number', position: 'left' },
            },
            series: [
                {
                    type: 'box-plot',
                    xKey: 'year',
                    minKey: 'min',
                    q1Key: 'q1',
                    medianKey: 'median',
                    q3Key: 'q3',
                    maxKey: 'max',
                },
            ],
        };

        it('should reject null category key with warning', async () => {
            const options: AgChartOptions = { ...BOX_PLOT_NULL_CATEGORY_KEY_OPTIONS };
            const chart = await createEnterpriseChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - invalid value of type [object] for [BoxPlotSeries-1 / xValue] ignored:",
    "[null]",
  ],
]
`);
            await compareSnapshot(chart);
        });

        it('should accept null category key when allowNullKeys is true', async () => {
            const series = withUndocumentedOptions(BOX_PLOT_NULL_CATEGORY_KEY_OPTIONS.series![0], {
                allowNullKeys: true,
            });
            const options: AgChartOptions = { ...BOX_PLOT_NULL_CATEGORY_KEY_OPTIONS, series: [series] };
            const chart = await createEnterpriseChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`[]`);
            await compareSnapshot(chart);
        });
    });

    describe('undefined category key', () => {
        const BOX_PLOT_UNDEFINED_CATEGORY_KEY_DATA = [
            { year: '2020', min: 3.07, q1: 4.78, median: 5.3, q3: 6.3, max: 7.27 },
            { year: undefined, min: 4.87, q1: 5.8, median: 6.13, q3: 6.66, max: 7.09 },
            { year: '2022', min: 4.4, q1: 4.41, median: 4.64, q3: 4.96, max: 5.2 },
        ];

        const BOX_PLOT_NULL_AND_UNDEFINED_KEYS_DATA = [
            { year: '2020', min: 3.07, q1: 4.78, median: 5.3, q3: 6.3, max: 7.27 },
            { year: null, min: 4, q1: 5, median: 5.5, q3: 6, max: 6.5 },
            { year: undefined, min: 4.87, q1: 5.8, median: 6.13, q3: 6.66, max: 7.09 },
            { year: '2023', min: 4.4, q1: 4.41, median: 4.64, q3: 4.96, max: 5.2 },
        ];

        const BOX_PLOT_UNDEFINED_CATEGORY_KEY_OPTIONS: AgChartOptions = {
            data: BOX_PLOT_UNDEFINED_CATEGORY_KEY_DATA,
            axes: {
                x: { type: 'category', position: 'bottom' },
                y: { type: 'number', position: 'left' },
            },
            series: [
                {
                    type: 'box-plot',
                    xKey: 'year',
                    minKey: 'min',
                    q1Key: 'q1',
                    medianKey: 'median',
                    q3Key: 'q3',
                    maxKey: 'max',
                },
            ],
        };

        const BOX_PLOT_NULL_AND_UNDEFINED_KEYS_OPTIONS: AgChartOptions = {
            data: BOX_PLOT_NULL_AND_UNDEFINED_KEYS_DATA,
            axes: {
                x: { type: 'category', position: 'bottom' },
                y: { type: 'number', position: 'left' },
            },
            series: [
                {
                    type: 'box-plot',
                    xKey: 'year',
                    minKey: 'min',
                    q1Key: 'q1',
                    medianKey: 'median',
                    q3Key: 'q3',
                    maxKey: 'max',
                },
            ],
        };

        it('should reject undefined category key with warning', async () => {
            const options: AgChartOptions = { ...BOX_PLOT_UNDEFINED_CATEGORY_KEY_OPTIONS };
            const chart = await createEnterpriseChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - invalid value of type [undefined] for [BoxPlotSeries-1 / xValue] ignored:",
    "[undefined]",
  ],
]
`);
            await compareSnapshot(chart);
        });

        it('should accept undefined category key when allowNullKeys is true', async () => {
            const series = withUndocumentedOptions(BOX_PLOT_UNDEFINED_CATEGORY_KEY_OPTIONS.series![0], {
                allowNullKeys: true,
            });
            const options: AgChartOptions = { ...BOX_PLOT_UNDEFINED_CATEGORY_KEY_OPTIONS, series: [series] };
            const chart = await createEnterpriseChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`[]`);
            await compareSnapshot(chart);
        });

        it('should treat null and undefined as distinct categories when allowNullKeys is true', async () => {
            const series = withUndocumentedOptions(BOX_PLOT_NULL_AND_UNDEFINED_KEYS_OPTIONS.series![0], {
                allowNullKeys: true,
            });
            const options: AgChartOptions = { ...BOX_PLOT_NULL_AND_UNDEFINED_KEYS_OPTIONS, series: [series] };
            const chart = await createEnterpriseChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`[]`);
            await compareSnapshot(chart);
        });
    });

    describe('bigint values (AG-16608)', () => {
        const categoryNumberAxes = { x: { type: 'category' as const }, y: { type: 'number' as const } };

        it('renders a plain box-plot series with out-of-safe-range bigint values', async () => {
            expect(
                await renderEnterpriseChartImage(ctx, {
                    data: [
                        { x: 'a', min: NEG_BIG, q1: NEG_BIG / 2n, median: 0n, q3: BIG / 2n, max: BIG },
                        { x: 'b', min: NEG_BIG * 2n, q1: NEG_BIG, median: BIG / 2n, q3: BIG, max: BIG * 2n },
                    ],
                    series: [
                        {
                            type: 'box-plot',
                            xKey: 'x',
                            minKey: 'min',
                            q1Key: 'q1',
                            medianKey: 'median',
                            q3Key: 'q3',
                            maxKey: 'max',
                        },
                    ],
                    axes: categoryNumberAxes,
                })
            ).toMatchImageSnapshot(IMAGE_SNAPSHOT_DEFAULTS);
        });

        it('renders a grouped box-plot series with bigint values', async () => {
            expect(
                await renderEnterpriseChartImage(ctx, {
                    data: [
                        {
                            x: 'a',
                            min: NEG_BIG,
                            q1: NEG_BIG / 2n,
                            median: 0n,
                            q3: BIG / 2n,
                            max: BIG,
                            min2: NEG_BIG * 2n,
                            q12: NEG_BIG,
                            median2: BIG / 2n,
                            q32: BIG,
                            max2: BIG * 2n,
                        },
                        {
                            x: 'b',
                            min: NEG_BIG * 2n,
                            q1: NEG_BIG,
                            median: BIG / 2n,
                            q3: BIG,
                            max: BIG * 2n,
                            min2: NEG_BIG,
                            q12: NEG_BIG / 2n,
                            median2: 0n,
                            q32: BIG / 2n,
                            max2: BIG,
                        },
                    ],
                    series: [
                        {
                            type: 'box-plot',
                            xKey: 'x',
                            minKey: 'min',
                            q1Key: 'q1',
                            medianKey: 'median',
                            q3Key: 'q3',
                            maxKey: 'max',
                        },
                        {
                            type: 'box-plot',
                            xKey: 'x',
                            minKey: 'min2',
                            q1Key: 'q12',
                            medianKey: 'median2',
                            q3Key: 'q32',
                            maxKey: 'max2',
                        },
                    ],
                    axes: categoryNumberAxes,
                })
            ).toMatchImageSnapshot(IMAGE_SNAPSHOT_DEFAULTS);
        });
    });

    describe('ISO datetime (AG-16654)', () => {
        it('renders a box-plot series with ISO-8601 datetime-string x values on a unit-time axis', async () => {
            expect(
                await renderEnterpriseChartImage(ctx, {
                    data: [
                        { time: '2024-01-15T09:00:00Z', min: 3, q1: 4, median: 5, q3: 6, max: 7 },
                        { time: '2024-01-15T10:00:00Z', min: 4, q1: 5, median: 6, q3: 7, max: 8 },
                        { time: '2024-01-15T11:00:00Z', min: 2, q1: 3, median: 4, q3: 5, max: 6 },
                    ],
                    series: [
                        {
                            type: 'box-plot',
                            xKey: 'time',
                            minKey: 'min',
                            q1Key: 'q1',
                            medianKey: 'median',
                            q3Key: 'q3',
                            maxKey: 'max',
                        },
                    ],
                    axes: { x: { type: 'unit-time' }, y: { type: 'number' } },
                })
            ).toMatchImageSnapshot(IMAGE_SNAPSHOT_DEFAULTS);
        });
    });

    // The scatter keeps the y-domain populated, so a hidden box-plot's stale nodes would otherwise
    // re-project through a changed scale and render as stretched boxes.
    // Bespoke: the prepared options object is reused by chart.update after the chart is created.
    describe('hide on legend toggle (CRT-1144)', () => {
        const animate = spyOnAnimationManager();

        const comboOptions = (): AgCartesianChartOptions => ({
            data: [
                { role: 'A', salary: 5.3, min: 3.07, q1: 4.78, median: 5.3, q3: 6.3, max: 7.27 },
                { role: 'B', salary: 6.13, min: 4.87, q1: 5.8, median: 6.13, q3: 6.66, max: 7.09 },
                { role: 'C', salary: 4.64, min: 4.4, q1: 4.41, median: 4.64, q3: 4.96, max: 5.2 },
            ],
            series: [
                {
                    type: 'box-plot',
                    xKey: 'role',
                    minKey: 'min',
                    q1Key: 'q1',
                    medianKey: 'median',
                    q3Key: 'q3',
                    maxKey: 'max',
                },
                {
                    type: 'scatter',
                    xKey: 'role',
                    yKey: 'salary',
                },
            ],
        });

        it('removes box-plot shapes when the box-plot series is hidden', async () => {
            animate(1200, 1);

            const options = comboOptions();
            prepareEnterpriseTestOptions(options);

            const chart = AgCharts.create(options);
            await waitForChartStability(chart);

            animate(1200, 1);
            options.series![0].visible = false;
            await chart.update(options);

            await compareSnapshot(chart);
        });

        it('clears box-plot nodeData when the box-plot series is hidden', async () => {
            animate(1200, 1);

            const options = comboOptions();
            prepareEnterpriseTestOptions(options);

            const chart = AgCharts.create(options);
            await waitForChartStability(chart);

            animate(1200, 1);
            options.series![0].visible = false;
            await chart.update(options);
            await waitForChartStability(chart);

            const boxPlotSeries = deproxy(chart).series[0];
            expect(boxPlotSeries.visible).toBe(false);
            expect(getSeriesContextNodeData(chart).nodeData).toHaveLength(0);

            chart.destroy();
        });
    });

    describe('bigint magnitude invariance (AG-16608)', () => {
        const boxes =
            (rows: Array<[number, number, number, number, number]>) => (toValue: (v: number) => number | bigint) =>
                rows.map(([min, q1, median, q3, max], i) => ({
                    x: `c${i}`,
                    min: toValue(min),
                    q1: toValue(q1),
                    median: toValue(median),
                    q3: toValue(q3),
                    max: toValue(max),
                }));

        it('positions a plain box-plot series identically when scaled beyond Number.MAX_VALUE', async () => {
            await expectPixelIdenticalAcrossMagnitude(
                ctx,
                createEnterpriseChart,
                magnitudePair(
                    {
                        series: [
                            {
                                type: 'box-plot',
                                xKey: 'x',
                                minKey: 'min',
                                q1Key: 'q1',
                                medianKey: 'median',
                                q3Key: 'q3',
                                maxKey: 'max',
                            },
                        ],
                        axes: stripAxes({ x: { type: 'category' }, y: { type: 'number', nice: false } }),
                    },
                    boxes([
                        [-4, -2, 0, 2, 4],
                        [-8, -4, 2, 4, 8],
                    ])
                )
            );
        });
    });
});

describeSeriesConformance(ENTERPRISE_SERIES_FIXTURES['box-plot'], AgCharts);
