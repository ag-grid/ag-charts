import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
    AgChartOptions,
    AgPyramidSeriesOptions,
    AgPyramidSeriesTooltipRendererParams,
    AgStandaloneChartOptions,
    InteractionRange,
} from 'ag-charts-community';
import { AgCharts } from 'ag-charts-community';
import {
    BIG,
    type ChartOrProxy,
    IMAGE_SNAPSHOT_DEFAULTS,
    MIN_TOOLTIP_HIDE_DELAY,
    type PhasedTrajectory,
    type SceneGeometrySample,
    clickAction,
    clickLegendItem,
    compareImageSnapshot,
    createSceneGeometrySampler,
    deproxy,
    describeSeriesConformance,
    expectAnimatedEndpointsMatchStatic,
    expectSceneTrajectory,
    expectWarningsCalls,
    getLegendItemNodes,
    getSeriesAt,
    getSeriesContextNodeData,
    hoverAction,
    setupMockCanvas,
    setupMockConsole,
    spyOnAnimationFrames,
    waitForChartStability,
    withUndocumentedChartOptions,
    withUndocumentedOptions,
} from 'ag-charts-community-test';
import { type Text, Transformable } from 'ag-charts-core';

import { ENTERPRISE_SERIES_FIXTURES } from '../../test/conformance/enterpriseSeriesFixtures';
import {
    type StageNodeDatum,
    destroyChart,
    getEnterpriseSelectionNodes,
    getStageHighlightNode,
} from '../../test/enterpriseSeriesAccessors';
import {
    createEnterpriseChart,
    funnelLabelFadeIn,
    funnelLabelOpacities,
    funnelPathReveal,
    prepareEnterpriseTestOptions,
    renderEnterpriseChartImage,
} from '../../test/utils';

const PYRAMID_EXAMPLE: AgChartOptions = {
    title: {
        text: 'Revenue Open by Sales Stage',
    },
    data: [
        { group: 'Qualify', value: 7910 },
        { group: 'Develop', value: 8170 },
        { group: 'Propose', value: 7260 },
        { group: 'Close', value: 4460 },
    ],
    series: [
        {
            type: 'pyramid',
            stageKey: 'group',
            valueKey: 'value',
        },
    ],
};

describe('PyramidSeries', () => {
    setupMockConsole();
    let chart: ChartOrProxy<any>;

    afterEach(() => {
        chart = destroyChart(chart);
    });

    const ctx = setupMockCanvas();

    const compare = async () => {
        await compareImageSnapshot(chart, ctx);
    };

    describe('Series Highlighting', () => {
        it('should render a chart', async () => {
            const options: AgChartOptions = { ...PYRAMID_EXAMPLE };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render highlight of node', async () => {
            const options: AgChartOptions = { ...PYRAMID_EXAMPLE };

            const target = deproxy(await createEnterpriseChart(options));
            chart = target;

            const node = getSeriesContextNodeData(target).nodeData[0];

            target.ctx.highlightManager.updateHighlight(target.id, node);
            await compare();
        });
    });

    const testPointerEvents = (testParams: {
        seriesOptions: AgPyramidSeriesOptions;
        chartOptions?: AgStandaloneChartOptions;
        getNodePoint: (nodeItem: StageNodeDatum) => [number, number];
        getDatumValues: (datum: StageNodeDatum) => unknown[];
        getTooltipRenderedValues: (tooltipRendererParams: AgPyramidSeriesTooltipRendererParams) => unknown[];
    }) => {
        const format = (...values: unknown[]) => values.join(' ');
        const getNodeData = (chartInstance: ChartOrProxy<any>, seriesIndex: number) =>
            getSeriesContextNodeData<StageNodeDatum>(chartInstance, seriesIndex).nodeData;

        const chartOptions = (params: {
            hasTooltip: boolean;
            onNodeClick?: () => void;
            nodeClickRange?: InteractionRange;
        }): AgStandaloneChartOptions => {
            const tooltip = params.hasTooltip
                ? {
                      renderer(rParams: AgPyramidSeriesTooltipRendererParams) {
                          const values = testParams.getTooltipRenderedValues(rParams);
                          return format(...values);
                      },
                  }
                : { enabled: false };

            const listeners = params.onNodeClick ? { seriesNodeClick: params.onNodeClick } : undefined;
            const nodeClickRangeParams = params.nodeClickRange == null ? {} : { nodeClickRange: params.nodeClickRange };
            const options: AgStandaloneChartOptions = {
                container: document.body,
                series: [
                    {
                        tooltip,
                        highlight: {
                            highlightedItem: {
                                fill: 'lime',
                            },
                        },
                        listeners,
                        ...nodeClickRangeParams,
                        ...testParams.seriesOptions,
                    },
                ],
                ...(testParams.chartOptions ?? {}),
            };
            return options;
        };

        const hoverChartNodes = async (
            chartInstance: ChartOrProxy<any>,
            iterator: (params: {
                seriesIndex: number;
                item: StageNodeDatum;
                x: number;
                y: number;
            }) => Promise<void> | void
        ) => {
            for (const seriesIndex of deproxy(chartInstance).series.keys()) {
                const nodeData = getNodeData(chartInstance, seriesIndex);
                expect(nodeData.length).toBeGreaterThan(0);
                for (const item of nodeData) {
                    const itemPoint = testParams.getNodePoint(item);
                    const { canvasX: x, canvasY: y } = Transformable.toCanvasPoint(
                        getSeriesAt(chartInstance, seriesIndex).contentGroup,
                        itemPoint[0],
                        itemPoint[1]
                    );
                    await hoverAction(x, y)(chartInstance);
                    await waitForChartStability(chartInstance);
                    await iterator({ seriesIndex, item, x, y });
                }
            }
        };

        const checkHighlight = async (chartInstance: ChartOrProxy<any>) => {
            await hoverChartNodes(chartInstance, ({ seriesIndex }) => {
                const highlightNode = getStageHighlightNode(chartInstance, seriesIndex);
                expect(highlightNode).toBeDefined();
                expect(highlightNode?.fill).toEqual('lime');
            });
        };

        const checkNodeClick = async (
            chartInstance: ChartOrProxy<any>,
            onNodeClick: () => void,
            offset?: { x: number; y: number }
        ) => {
            await hoverChartNodes(chartInstance, async ({ x, y }) => {
                await clickAction(x + (offset?.x ?? 0), y + (offset?.y ?? 0))(chartInstance);
                await waitForChartStability(chartInstance);
            });

            const nodeCount = deproxy(chartInstance).series.reduce(
                (sum, _series, seriesIndex) => sum + getNodeData(chartInstance, seriesIndex).length,
                0
            );
            expect(onNodeClick).toHaveBeenCalledTimes(nodeCount);
        };

        const checkLegendClick = async (chartInstance: ChartOrProxy<any>) => {
            await waitForChartStability(chart);
            for (const label of getLegendItemNodes(chart)) {
                const { x, y } = Transformable.toCanvas(label).computeCenter();
                await clickAction(x, y)(chartInstance);
                await waitForChartStability(chart);
                await compare();
            }
        };

        it(`should render tooltip correctly`, async () => {
            chart = deproxy(await createEnterpriseChart(chartOptions({ hasTooltip: true })));
            await hoverChartNodes(chart, ({ item }) => {
                const tooltip = document.querySelector('.ag-charts-tooltip');
                expect(tooltip).toBeInstanceOf(HTMLElement);
                expect(!tooltip?.hasAttribute('data-presented-as-popover')).toBe(false);

                const values = testParams.getDatumValues(item);
                expect(tooltip?.textContent).toEqual(format(...values));
            });

            await hoverAction(8, 8)(chart);
            await waitForChartStability(chart, MIN_TOOLTIP_HIDE_DELAY);
            const tooltip = document.querySelector('.ag-charts-tooltip');
            expect(!tooltip?.hasAttribute('data-presented-as-popover')).toBe(true);
        });

        it(`should highlight hovered items`, async () => {
            chart = deproxy(await createEnterpriseChart(chartOptions({ hasTooltip: true })));
            await checkHighlight(chart);
        });

        it(`should handle nodeClick event`, async () => {
            const onNodeClick = vi.fn();
            chart = deproxy(await createEnterpriseChart(chartOptions({ hasTooltip: true, onNodeClick })));
            await checkNodeClick(chart, onNodeClick);
        });

        it(`should highlight hovered items when tooltip is disabled`, async () => {
            chart = deproxy(await createEnterpriseChart(chartOptions({ hasTooltip: false })));
            await checkHighlight(chart);
        });

        it(`should handle nodeClick event when tooltip is disabled`, async () => {
            const onNodeClick = vi.fn();
            chart = deproxy(await createEnterpriseChart(chartOptions({ hasTooltip: false, onNodeClick })));
            await checkNodeClick(chart, onNodeClick);
        });

        it(`should handle nodeClick event with offset click when range is 'nearest'`, async () => {
            const onNodeClick = vi.fn();
            chart = deproxy(
                await createEnterpriseChart(chartOptions({ hasTooltip: true, onNodeClick, nodeClickRange: 'nearest' }))
            );
            await checkNodeClick(chart, onNodeClick, { x: 5, y: 5 });
        });

        it(`should handle legendClick event`, async () => {
            const onNodeClick = vi.fn();
            chart = deproxy(
                await createEnterpriseChart(chartOptions({ hasTooltip: true, onNodeClick, nodeClickRange: 'nearest' }))
            );
            await checkLegendClick(chart);
        });

        it(`should handle nodeClick event with offset click when range is within pixel distance`, async () => {
            const onNodeClick = vi.fn();
            chart = deproxy(
                await createEnterpriseChart(chartOptions({ hasTooltip: true, onNodeClick, nodeClickRange: 6 }))
            );
            await checkNodeClick(chart, onNodeClick, { x: 0, y: 5 });
        });
    };

    describe(`Pyramid Series Pointer Events`, () => {
        const datasets = {
            data: PYRAMID_EXAMPLE.data,
            stageKey: 'group',
            valueKey: 'value',
        };

        testPointerEvents({
            seriesOptions: {
                type: 'pyramid',
                stageKey: datasets.stageKey,
                valueKey: datasets.valueKey,
            },
            chartOptions: {
                data: datasets.data,
            },
            getNodePoint: (item) => [item.midPoint.x, item.midPoint.y],
            getDatumValues: (item) => {
                const { datum } = item;
                return [datum[datasets.stageKey], datum[datasets.valueKey]];
            },
            getTooltipRenderedValues: (params) => [params.datum[params.stageKey], params.datum[params.valueKey]],
        });
    });

    describe('gradient fill', () => {
        it('should render pyramid series with a default gradient fill', async () => {
            const options: AgChartOptions = {
                ...PYRAMID_EXAMPLE,
                series: [
                    {
                        type: 'pyramid',
                        stageKey: 'group',
                        valueKey: 'value',
                        fills: [
                            {
                                type: 'gradient',
                            },
                        ],
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render pyramid series with a gradient fill', async () => {
            const options: AgChartOptions = {
                ...PYRAMID_EXAMPLE,
                series: [
                    {
                        type: 'pyramid',
                        stageKey: 'group',
                        valueKey: 'value',
                        fills: [
                            {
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
                        ],
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render pyramid series with a mix of gradient and string fills', async () => {
            const options: AgChartOptions = {
                ...PYRAMID_EXAMPLE,
                series: [
                    {
                        type: 'pyramid',
                        stageKey: 'group',
                        valueKey: 'value',
                        fills: [
                            {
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
                            'blue',
                        ],
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render pyramid series with a series bound gradient fill', async () => {
            const fill = withUndocumentedOptions(
                {
                    type: 'gradient' as const,
                    colorStops: [{ color: 'green' }, { color: 'white' }],
                },
                { bounds: 'series' }
            );
            const options: AgChartOptions = {
                ...PYRAMID_EXAMPLE,
                series: [{ type: 'pyramid', stageKey: 'group', valueKey: 'value', fills: [fill] }],
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });
    });

    describe('null category key', () => {
        const allowNullKeysSeries = withUndocumentedOptions(
            { type: 'pyramid' as const, stageKey: 'group', valueKey: 'value' },
            { allowNullKeys: true }
        );

        it('should render with null category key value', async () => {
            const options: AgChartOptions = {
                data: [
                    { group: 'Qualify', value: 7910 },
                    { group: null, value: 8170 },
                    { group: 'Propose', value: 7260 },
                    { group: 'Close', value: 4460 },
                ],
                series: [
                    {
                        type: 'pyramid',
                        stageKey: 'group',
                        valueKey: 'value',
                    },
                ],
            };

            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - invalid value of type [object] for [PyramidSeries-1 / xValue] ignored:",
    "[null]",
  ],
]
`);
            await compare();
        });

        it('should filter undefined category key value', async () => {
            const options: AgChartOptions = {
                data: [
                    { group: 'Qualify', value: 7910 },
                    { group: undefined, value: 8170 },
                    { group: 'Propose', value: 7260 },
                    { group: 'Close', value: 4460 },
                ],
                series: [
                    {
                        type: 'pyramid',
                        stageKey: 'group',
                        valueKey: 'value',
                    },
                ],
            };

            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - invalid value of type [undefined] for [PyramidSeries-1 / xValue] ignored:",
    "[undefined]",
  ],
]
`);
            await compare();
        });

        it('should accept null category key when allowNullKeys is true', async () => {
            const options: AgChartOptions = {
                data: [
                    { group: 'Qualify', value: 7910 },
                    { group: null, value: 8170 },
                    { group: 'Propose', value: 7260 },
                    { group: 'Close', value: 4460 },
                ],
                series: [allowNullKeysSeries],
            };

            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toEqual([]);
            await compare();
        });

        it('should accept undefined category key when allowNullKeys is true', async () => {
            const options: AgChartOptions = {
                data: [
                    { group: 'Qualify', value: 7910 },
                    { group: undefined, value: 8170 },
                    { group: 'Propose', value: 7260 },
                    { group: 'Close', value: 4460 },
                ],
                series: [allowNullKeysSeries],
            };

            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toEqual([]);
            await compare();
        });

        it('should treat null and undefined as distinct categories', async () => {
            const options: AgChartOptions = {
                data: [
                    { group: 'Qualify', value: 7910 },
                    { group: null, value: 8170 },
                    { group: undefined, value: 7260 },
                    { group: 'Close', value: 4460 },
                ],
                series: [allowNullKeysSeries],
            };

            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toEqual([]);
            await compare();
        });

        it('should call stageLabel.formatter for null category key when allowNullKeys is true', async () => {
            const formatterCalls: unknown[] = [];
            const series: AgPyramidSeriesOptions = {
                ...allowNullKeysSeries,
                stageLabel: {
                    formatter: (params) => {
                        formatterCalls.push(params.datum.group);
                        return String(params.datum.group);
                    },
                },
            };
            const options: AgChartOptions = {
                data: [
                    { group: 'Qualify', value: 7910 },
                    { group: null, value: 8170 },
                    { group: 'Propose', value: 7260 },
                ],
                series: [series],
            };

            chart = await createEnterpriseChart(options);

            expect(formatterCalls).toContain(null);
            expectWarningsCalls().toEqual([]);
        });
    });

    it('AG-18765 keeps a label that does not truncate whole, wrapping lines past its stage at its edge rows', async () => {
        chart = await createEnterpriseChart({
            data: [
                { group: 'Close', value: 1 },
                { group: 'Develop', value: 1 },
                { group: 'Qualify', value: 1 },
                { group: 'Prospect', value: 1 },
            ],
            series: [
                {
                    type: 'pyramid',
                    stageKey: 'group',
                    valueKey: 'value',
                    label: {
                        enabled: true,
                        formatter: ({ datum }) =>
                            datum.group === 'Develop'
                                ? 'Develop stage of the quarterly sales funnel for the region'
                                : datum.group,
                        fontSize: 40,
                        wrapping: 'on-space',
                        truncate: false,
                        collision: { alwaysShow: true },
                    },
                    stageLabel: { enabled: false },
                },
            ],
            legend: { enabled: false },
        });
        await compare();
    });

    it('AG-8290 label boxing', async () => {
        const options: AgChartOptions = {
            data: [
                { group: 'Close', value: 4460 },
                { group: 'Propose', value: 7260 },
                { group: 'Develop', value: 7910 },
                { group: 'Qualify', value: 9170 },
            ],
            series: [
                {
                    type: 'pyramid',
                    stageKey: 'group',
                    valueKey: 'value',
                    label: {
                        fontSize: 24,
                        cornerRadius: 15,
                        padding: 8,
                        color: 'purple',
                        fill: 'pink',
                        border: { stroke: 'black', strokeWidth: 1 },
                    },
                    stageLabel: {
                        fill: 'skyblue',
                        color: 'blue',
                        padding: 6,
                        cornerRadius: 10,
                        border: { stroke: 'olive', strokeWidth: 3 },
                    },
                },
            ],
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it('resolves a stageLabel itemStyler at the stageLabel options', async () => {
        chart = await createEnterpriseChart({
            data: [
                { group: 'Qualify', value: 7910 },
                { group: 'Develop', value: 8170 },
            ],
            series: [
                {
                    type: 'pyramid',
                    stageKey: 'group',
                    valueKey: 'value',
                    label: { color: 'purple' },
                    stageLabel: { color: 'blue', itemStyler: () => ({ fontWeight: 'bold' }) },
                },
            ],
        });
        const labels = getEnterpriseSelectionNodes<Text>(chart, 'stageLabelSelection').filter((node) => node.visible);
        expect(labels.map((node) => [node.fill, node.fontWeight])).toEqual([
            ['blue', 'bold'],
            ['blue', 'bold'],
        ]);
    });

    describe('object-valued category data', () => {
        it('should resolve object-valued stage data without a data-type warning', async () => {
            const stage = (label: string) => ({ id: label, label, toString: () => label });
            const options: AgChartOptions = {
                data: [
                    { group: stage('Qualify'), value: 7910 },
                    { group: stage('Develop'), value: 8170 },
                    { group: stage('Propose'), value: 7260 },
                    { group: stage('Close'), value: 4460 },
                ],
                series: [{ type: 'pyramid', stageKey: 'group', valueKey: 'value' }],
            };

            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toEqual([]);
            await compare();
        });
    });

    describe('numeric category data', () => {
        it('should resolve numeric stage data without a data-type warning', async () => {
            const options: AgChartOptions = {
                data: [
                    { group: 1, value: 7910 },
                    { group: 2, value: 8170 },
                    { group: 3, value: 7260 },
                    { group: 4, value: 4460 },
                ],
                series: [{ type: 'pyramid', stageKey: 'group', valueKey: 'value' }],
            };

            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toEqual([]);
            await compare();
        });
    });

    describe('bigint values (AG-16608)', () => {
        it('renders a pyramid series with out-of-safe-range bigint values', async () => {
            expect(
                await renderEnterpriseChartImage(ctx, {
                    data: [
                        { stage: 'a', value: BIG * 3n },
                        { stage: 'b', value: BIG * 2n },
                        { stage: 'c', value: BIG },
                    ],
                    series: [{ type: 'pyramid', stageKey: 'stage', valueKey: 'value' }],
                })
            ).toMatchImageSnapshot(IMAGE_SNAPSHOT_DEFAULTS);
        });
    });

    describe('invalid values (AG-19820)', () => {
        const invalidOptions = (value: unknown, label?: AgPyramidSeriesOptions['label']): AgStandaloneChartOptions => ({
            data: [
                { group: 'Qualify', value: 7910 },
                { group: 'Develop', value },
                { group: 'Close', value: 4460 },
            ],
            series: [{ type: 'pyramid', stageKey: 'group', valueKey: 'value', label }],
        });

        it.each([undefined, 'invalid'])(
            'warns that %s is invalid and keeps it from the label formatter',
            async (value) => {
                const formatter = vi.fn(({ value: labelValue }: { value: number }) => labelValue.toFixed(1));
                chart = await createEnterpriseChart(invalidOptions(value, { formatter }));

                expectWarningsCalls().toEqual([
                    [
                        `AG Charts - invalid value of type [${typeof value}] for [${getSeriesAt(chart).id} / yValue] ignored:`,
                        `[${value}]`,
                    ],
                ]);
                expect(new Set(formatter.mock.calls.map(([params]) => params.value))).toEqual(new Set([7910, 4460]));
            }
        );

        it.each<[string, AgStandaloneChartOptions]>([
            ['a numeric string', invalidOptions('5')],
            ['an integrated chart', withUndocumentedChartOptions(invalidOptions('invalid'), { mode: 'integrated' })],
        ])('logs nothing for %s', async (_name, options) => {
            chart = await createEnterpriseChart(options);
            expectWarningsCalls().toEqual([]);
        });

        it('logs nothing for a stage the legend hides until it is shown', async () => {
            chart = await createEnterpriseChart({ ...invalidOptions(8170), legend: { enabled: true } });
            await clickLegendItem(chart, 1);
            await chart.updateDelta({ data: [PYRAMID_EXAMPLE.data![0], { group: 'Develop' }] });
            expectWarningsCalls().toEqual([]);

            await clickLegendItem(chart, 1);
            expectWarningsCalls().toHaveLength(1);
        });
    });

    describe('animation', () => {
        const frames = spyOnAnimationFrames();

        const DATA = [
            { group: 'Qualify', value: 7910 },
            { group: 'Develop', value: 8170 },
            { group: 'Propose', value: 7260 },
            { group: 'Close', value: 4460 },
        ];
        const UPDATED = [
            { group: 'Qualify', value: 9500 },
            { group: 'Develop', value: 5000 },
            { group: 'Propose', value: 7260 },
            { group: 'Close', value: 4460 },
        ];

        const animated = (data: object[]): AgChartOptions => ({
            animation: { enabled: true },
            data,
            series: [{ type: 'pyramid', stageKey: 'group', valueKey: 'value' }],
            legend: { enabled: true },
        });

        // Bespoke: the sanity test reuses the prepared options in `update`, so it creates the chart bare.
        const preparedAnimated = (data: object[]) => prepareEnterpriseTestOptions(animated(data));

        // Item labels are keyed by their numeric value; only item labels fade, so the guard targets those keys.
        const isItemLabelKey = (key: string) => /^series\[0\]\/text\[\d/.test(key);
        const expectItemLabelsStartHidden = (frame0: SceneGeometrySample) => {
            const opacities = funnelLabelOpacities(frame0, isItemLabelKey);
            expect(opacities.length, 'item labels present at frame 0').toBeGreaterThan(0);
            expect(Math.max(...opacities), 'item labels hidden at frame 0').toBeLessThanOrEqual(0.01);
        };
        const bodyReveal = funnelPathReveal();

        // A structural snap runs no animation batch, so every captured inter-frame interval traverses no phase.
        const expectSnapped = (trajectory: PhasedTrajectory) => {
            expect(
                trajectory.phaseIntervals.filter((interval) => interval.length > 0),
                'expected a structural snap: no animation phase ran'
            ).toEqual([]);
        };

        // Pyramid reuses only the BaseFunnelSeries label-fade primitive, not being a subclass of it.
        it('initial load: stage bodies grow from collapsed and item labels fade in', async () => {
            chart = deproxy(await createEnterpriseChart(animated(DATA)));
            const sampler = createSceneGeometrySampler(chart);
            const trajectory = await frames.captureAnimationFrames(chart, sampler);
            await frames.runToEnd(chart);

            for (const [key, props] of trajectory[0]) {
                if (/^series\[0\]\/path\[/.test(key) && props.width != null) {
                    expect(props.width, `${key} width at frame 0`).toBeLessThanOrEqual(0.5);
                }
            }
            expectItemLabelsStartHidden(trajectory[0]);

            expectSceneTrajectory(trajectory, {
                'series[0]/path[Qualify]': bodyReveal,
                'series[0]/path[Develop]': bodyReveal,
                'series[0]/path[Propose]': bodyReveal,
                'series[0]/path[Close]': bodyReveal,
                'series[0]/text[7910]': { opacity: funnelLabelFadeIn },
                'series[0]/text[8170]': { opacity: funnelLabelFadeIn },
                'series[0]/text[7260]': { opacity: funnelLabelFadeIn },
                'series[0]/text[4460]': { opacity: funnelLabelFadeIn },
            });
        });

        // Pyramid only animates its empty→ready reveal, so a data revalue reshapes bodies structurally without tweening.
        it('data update: reshapes the bodies to the new values without tweening', async () => {
            const proxy = await createEnterpriseChart(animated(DATA));
            chart = deproxy(proxy);
            const sampler = createSceneGeometrySampler(chart);
            const { trajectory, before, after } = await frames.captureSnap(chart, sampler, () =>
                proxy.updateDelta({ data: UPDATED })
            );

            const develop = 'series[0]/path[Develop]';
            expect(Math.abs(after.get(develop)!.width - before.get(develop)!.width)).toBeGreaterThan(10);
            expectSnapped(trajectory);
        });

        it('animated endpoints match a static render (initial load + data update)', async () => {
            const opts = preparedAnimated(DATA);
            chart = AgCharts.create(opts);
            await expectAnimatedEndpointsMatchStatic(
                frames,
                () => ctx.snapshot(),
                chart,
                opts,
                preparedAnimated(UPDATED)
            );
        });
    });
});

describeSeriesConformance(ENTERPRISE_SERIES_FIXTURES.pyramid, AgCharts);
