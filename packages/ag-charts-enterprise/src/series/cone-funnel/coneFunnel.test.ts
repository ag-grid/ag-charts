import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
    AgCartesianChartOptions,
    AgChartOptions,
    AgConeFunnelSeriesOptions,
    AgConeFunnelSeriesTooltipRendererParams,
    InteractionRange,
} from 'ag-charts-community';
import { AgCharts } from 'ag-charts-community';
import {
    type ChartOrProxy,
    MIN_TOOLTIP_HIDE_DELAY,
    type SceneGeometrySample,
    clickAction,
    compareImageSnapshot,
    createSceneGeometrySampler,
    deproxy,
    describeSeriesConformance,
    expectAnimatedEndpointsMatchStatic,
    expectSceneTrajectory,
    expectWarningsCalls,
    findAxis,
    getLegendItemNodes,
    getSeriesAt,
    getSeriesContextNodeData,
    getSeriesDataNodeGroup,
    getSeriesOptions,
    getSeriesSelectionNodes,
    getVisibleLabelNodes,
    hoverAction,
    setupMockCanvas,
    setupMockConsole,
    spyOnAnimationFrames,
    waitForChartStability,
} from 'ag-charts-community-test';
import { Transformable } from 'ag-charts-core';
import type { Shape } from 'ag-charts-core';

import { ENTERPRISE_SERIES_FIXTURES } from '../../test/conformance/enterpriseSeriesFixtures';
import {
    type StageNodeDatum,
    destroyChart,
    getFunnelConnectorNodes,
    getSeriesGroup,
    getStageHighlightNode,
} from '../../test/enterpriseSeriesAccessors';
import {
    DEFAULT_DISABLED_SHADOW,
    SHADOW,
    createEnterpriseChart,
    funnelLabelFadeIn,
    funnelLabelOpacities,
    funnelPathReveal,
    prepareEnterpriseTestOptions,
} from '../../test/utils';

const CONE_FUNNEL_EXAMPLE: AgChartOptions = {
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
            type: 'cone-funnel',
            stageKey: 'group',
            valueKey: 'value',
        },
    ],
    legend: {
        enabled: true,
    },
};

describe('ConeFunnelSeries', () => {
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
            const options: AgChartOptions = { ...CONE_FUNNEL_EXAMPLE };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render highlight of node', async () => {
            const options: AgChartOptions = { ...CONE_FUNNEL_EXAMPLE };

            const target = deproxy(await createEnterpriseChart(options));
            chart = target;

            const node = getSeriesContextNodeData(target).nodeData[0];

            target.ctx.highlightManager.updateHighlight(target.id, node);
            await compare();
        });

        it('outlines the highlighted stage by default', async () => {
            const target = deproxy(await createEnterpriseChart({ ...CONE_FUNNEL_EXAMPLE }));
            chart = target;

            const { highlight } = getSeriesOptions<AgConeFunnelSeriesOptions>(chart);
            expect(highlight?.highlightedItem).toMatchObject({ stroke: 'rgba(0, 0, 0, 0.4)', strokeWidth: 2 });
            expect(highlight?.unhighlightedItem).toMatchObject({ opacity: 1 });

            target.ctx.highlightManager.updateHighlight(target.id, getSeriesContextNodeData(target).nodeData[1]);
            await waitForChartStability(chart);

            const highlightNode = getStageHighlightNode(chart);
            expect(highlightNode?.stroke).toBe('rgba(0, 0, 0, 0.4)');
            expect(highlightNode?.strokeWidth).toBe(2);
        });
    });

    const testPointerEvents = (testParams: {
        seriesOptions: AgConeFunnelSeriesOptions;
        chartOptions?: AgCartesianChartOptions;
        getNodePoint: (nodeItem: StageNodeDatum) => [number, number];
        getDatumValues: (datum: StageNodeDatum) => unknown[];
        getTooltipRenderedValues: (tooltipRendererParams: AgConeFunnelSeriesTooltipRendererParams) => unknown[];
    }) => {
        const format = (...values: unknown[]) => values.join(' ');
        const getNodeData = (chartInstance: ChartOrProxy<any>, seriesIndex: number) =>
            getSeriesContextNodeData<StageNodeDatum>(chartInstance, seriesIndex).nodeData;

        const chartOptions = (params: {
            hasTooltip: boolean;
            onNodeClick?: () => void;
            nodeClickRange?: InteractionRange;
        }): AgCartesianChartOptions => {
            const tooltip = params.hasTooltip
                ? {
                      renderer(rParams: AgConeFunnelSeriesTooltipRendererParams) {
                          const values = testParams.getTooltipRenderedValues(rParams);
                          return format(...values);
                      },
                  }
                : { enabled: false };

            const listeners = params.onNodeClick ? { seriesNodeClick: params.onNodeClick } : undefined;
            const nodeClickRangeParams = params.nodeClickRange == null ? {} : { nodeClickRange: params.nodeClickRange };
            const options: AgCartesianChartOptions = {
                container: document.body,
                series: [
                    {
                        tooltip,
                        highlight: {
                            highlightedItem: {
                                stroke: 'lime',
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
                expect(highlightNode?.stroke).toEqual('lime');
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
            chart = deproxy(
                await createEnterpriseChart(chartOptions({ hasTooltip: true, onNodeClick, nodeClickRange: 'nearest' }))
            );
            await checkNodeClick(chart, onNodeClick);
        });

        it(`should highlight hovered items when tooltip is disabled`, async () => {
            chart = deproxy(await createEnterpriseChart(chartOptions({ hasTooltip: false })));
            await checkHighlight(chart);
        });

        it(`should handle nodeClick event when tooltip is disabled`, async () => {
            const onNodeClick = vi.fn();
            chart = deproxy(
                await createEnterpriseChart(chartOptions({ hasTooltip: false, onNodeClick, nodeClickRange: 'nearest' }))
            );
            await checkNodeClick(chart, onNodeClick);
        });

        it(`should handle legendClick event`, async () => {
            const onNodeClick = vi.fn();
            chart = deproxy(
                await createEnterpriseChart(chartOptions({ hasTooltip: true, onNodeClick, nodeClickRange: 'nearest' }))
            );
            await checkLegendClick(chart);
        });
    };

    describe(`Cone Funnel Series Pointer Events`, () => {
        const datasets = {
            data: CONE_FUNNEL_EXAMPLE.data,
            stageKey: 'group',
            valueKey: 'value',
        };

        testPointerEvents({
            seriesOptions: {
                type: 'cone-funnel',
                stageKey: datasets.stageKey,
                valueKey: datasets.valueKey,
            },
            chartOptions: {
                data: datasets.data,
                legend: {
                    enabled: true,
                },
            },
            getNodePoint: (item) => {
                const { x, y } = item;
                // Ensure y is in series area
                return [x, y > 2 ? y - 1 : y + 1];
            },
            getDatumValues: (item) => {
                const { datum } = item;
                return [datum[datasets.stageKey], datum[datasets.valueKey]];
            },
            getTooltipRenderedValues: (params) => [params.datum[params.stageKey], params.datum[params.valueKey]],
        });
    });

    describe('shadow', () => {
        const buildOptions = (shadow?: typeof SHADOW): AgChartOptions => {
            const options: AgChartOptions = {
                ...CONE_FUNNEL_EXAMPLE,
                series: [{ type: 'cone-funnel', stageKey: 'group', valueKey: 'value', shadow }],
            };
            return options;
        };
        const create = async (shadow?: typeof SHADOW) => {
            chart = await createEnterpriseChart(buildOptions(shadow));
        };
        // The stage dividers: one line per stage.
        const dividers = () => getSeriesSelectionNodes<Shape>(chart, 'datumSelection');

        it('defaults to a disabled shadow', async () => {
            await create();

            expect(getSeriesOptions<AgConeFunnelSeriesOptions>(chart).shadow).toEqual(DEFAULT_DISABLED_SHADOW);
        });

        it('casts the shadows of its dividers through the shadow root', async () => {
            await create(SHADOW);

            expect(getSeriesDataNodeGroup(chart).batchShadows).toBe('shared');
        });

        it('shadows nothing when no shadow is set', async () => {
            await create();

            const shapes = [...getFunnelConnectorNodes(chart), ...dividers()];
            expect(shapes.length).toBeGreaterThan(0);
            expect(shapes.filter((shape) => shape.fillShadow?.enabled)).toEqual([]);
        });

        it('casts one silhouette shadow from each connector and none from the dividers', async () => {
            await create(SHADOW);

            const connectors = getFunnelConnectorNodes(chart);
            expect(connectors).toHaveLength(3);
            for (const connector of connectors) {
                expect(connector.shadowMode).toBe('silhouette');
                expect(connector.fillShadow).toMatchObject(SHADOW);
            }

            const stageDividers = dividers();
            expect(stageDividers).toHaveLength(4);
            for (const divider of stageDividers) {
                expect(divider.fillShadow?.enabled).not.toBe(true);
            }
        });

        it('keeps the connector shadow when the connectors are stroked with no fill', async () => {
            const options = buildOptions(SHADOW);
            Object.assign(options.series![0], { fillOpacity: 0, strokes: ['navy'], strokeWidth: 3 });
            chart = await createEnterpriseChart(options);

            const connectors = getFunnelConnectorNodes(chart);
            expect(connectors).toHaveLength(3);
            for (const connector of connectors) {
                expect(connector.fillOpacity).toBe(0);
                expect(connector.strokeWidth).toBe(3);
                expect(connector.shadowMode).toBe('silhouette');
                expect(connector.fillShadow).toMatchObject(SHADOW);
            }
        });

        it('should render a cone funnel chart with a shadow', async () => {
            await create(SHADOW);
            await compare();
        });
    });

    describe('gradient fill', () => {
        it('should render cone funnel series with a default gradient fill', async () => {
            const options: AgChartOptions = {
                ...CONE_FUNNEL_EXAMPLE,
                series: [
                    {
                        type: 'cone-funnel',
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

        it('should render cone funnel series with a gradient fill', async () => {
            const options: AgChartOptions = {
                ...CONE_FUNNEL_EXAMPLE,
                series: [
                    {
                        type: 'cone-funnel',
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

        it('should render cone funnel series with a mix of gradient and string fills', async () => {
            const options: AgChartOptions = {
                ...CONE_FUNNEL_EXAMPLE,
                series: [
                    {
                        type: 'cone-funnel',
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
                    type: 'cone-funnel',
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

    describe('data-update stage removal', () => {
        const frames = spyOnAnimationFrames();

        const optionsWithData = (data: unknown[]): AgChartOptions => ({ ...CONE_FUNNEL_EXAMPLE, data });

        it('AG-17796 removes a stage node from the scene when a stage is removed from data', async () => {
            const stages = CONE_FUNNEL_EXAMPLE.data!;

            const proxy = await createEnterpriseChart(optionsWithData(stages));
            chart = deproxy(proxy);
            await frames.runToEnd(chart);

            const stageNodeCount = () => [...getSeriesDataNodeGroup(chart).children()].length;
            const connectorNodeCount = () => [...getSeriesGroup(chart, 'connectorNodeGroup').children()].length;

            expect(stageNodeCount()).toBe(4);
            expect(connectorNodeCount()).toBe(3);

            await proxy.update(prepareEnterpriseTestOptions(optionsWithData(stages.slice(0, 3))));
            await frames.runToEnd(chart);

            expect(stageNodeCount()).toBe(3);
            expect(connectorNodeCount()).toBe(2);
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
                series: [{ type: 'cone-funnel', stageKey: 'group', valueKey: 'value' }],
            };

            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toEqual([]);
            await compare();
        });
    });

    describe('stageLabel placement under RTL', () => {
        // The exhaustive placement matrix lives in funnelSeries.test.ts.
        const axisPosition = async (enableRtl: boolean, placement: 'before' | 'after') => {
            const options: AgChartOptions = {
                enableRtl,
                data: CONE_FUNNEL_EXAMPLE.data,
                series: [{ type: 'cone-funnel', stageKey: 'group', valueKey: 'value', stageLabel: { placement } }],
            };

            chart = deproxy(await createEnterpriseChart(options));
            return findAxis(chart, 'y').position;
        };

        it.each([
            { enableRtl: false, placement: 'before' as const, expected: 'left' },
            { enableRtl: false, placement: 'after' as const, expected: 'right' },
            { enableRtl: true, placement: 'before' as const, expected: 'right' },
            { enableRtl: true, placement: 'after' as const, expected: 'left' },
        ])('places the stage labels $expected for placement=$placement, enableRtl=$enableRtl', async (testCase) => {
            const { enableRtl, placement, expected } = testCase;
            expect(await axisPosition(enableRtl, placement)).toBe(expected);
        });

        it('renders the stage labels on the mirrored side', async () => {
            const options: AgChartOptions = {
                enableRtl: true,
                data: [
                    { group: 'Qualification stage', value: 7910 },
                    { group: 'Development stage', value: 8170 },
                    { group: 'Proposal stage', value: 7260 },
                    { group: 'Closing stage', value: 4460 },
                ],
                series: [
                    {
                        type: 'cone-funnel',
                        stageKey: 'group',
                        valueKey: 'value',
                        stageLabel: { placement: 'before' },
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });
    });

    describe('default label placement', () => {
        it.each([false, true])(
            'shows every value label of a horizontal cone funnel, enableRtl=%s',
            async (enableRtl) => {
                chart = await createEnterpriseChart({
                    enableRtl,
                    data: [
                        { group: 'Page Visit', value: 490 },
                        { group: 'Enquiry', value: 340 },
                        { group: 'Quote', value: 300 },
                        { group: 'Sale', value: 290 },
                    ],
                    seriesArea: { padding: { left: 20, right: 20 } },
                    series: [{ type: 'cone-funnel', stageKey: 'group', valueKey: 'value', direction: 'horizontal' }],
                });

                const texts = getVisibleLabelNodes(chart).map((node) => node.text);
                expect(texts.toSorted((a, b) => a.localeCompare(b))).toEqual(['290', '300', '340', '490']);
            }
        );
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
            series: [{ type: 'cone-funnel', stageKey: 'group', valueKey: 'value' }],
            legend: { enabled: true },
        });

        // Bespoke: the sanity test reuses the prepared options in `update`, so it creates the chart bare.
        const preparedAnimated = (data: object[]) => prepareEnterpriseTestOptions(animated(data));

        const isLabelKey = (key: string) => /^series\[0\]\/labels\/text\[/.test(key);
        const expectLabelsStartHidden = (frame0: SceneGeometrySample) => {
            const opacities = funnelLabelOpacities(frame0, isLabelKey);
            expect(opacities.length, 'labels present at frame 0').toBeGreaterThan(0);
            expect(Math.max(...opacities), 'labels hidden at frame 0').toBeLessThanOrEqual(0.01);
        };
        const lineSpan = (sample: SceneGeometrySample, key: string) => {
            const line = sample.get(key)!;
            return line.x2 - line.x1;
        };

        it('initial load: connectors fan out and labels fade in while the stage lines snap', async () => {
            chart = deproxy(await createEnterpriseChart(animated(DATA)));
            const sampler = createSceneGeometrySampler(chart);
            const trajectory = await frames.captureAnimationFrames(chart, sampler);
            await frames.runToEnd(chart);

            // Anti-vacuity: every connector starts collapsed and every label invisible.
            for (const [key, props] of trajectory[0]) {
                if (/^series\[0\]\/path\[/.test(key) && props.width != null) {
                    expect(props.width, `${key} width at frame 0`).toBeLessThanOrEqual(0.5);
                }
            }
            expectLabelsStartHidden(trajectory[0]);

            expectSceneTrajectory(trajectory, {
                'series[0]/path[]': funnelPathReveal('initial'),
                'series[0]/path[#2]': funnelPathReveal('initial'),
                'series[0]/path[#3]': funnelPathReveal('initial'),
                'series[0]/labels/text[*]': { opacity: funnelLabelFadeIn },
                'series[0]/line[*]': 'constant',
            });
        });

        // captureSnap because the line/connector snaps trip captureUpdate's start anchor.
        it('data update: labels re-fade while the lines and connectors snap', async () => {
            const proxy = await createEnterpriseChart(animated(DATA));
            chart = deproxy(proxy);
            const sampler = createSceneGeometrySampler(chart);
            const { trajectory, before, after } = await frames.captureSnap(chart, sampler, () =>
                proxy.updateDelta({ data: UPDATED })
            );

            expectLabelsStartHidden(trajectory[0]);
            expect(
                Math.abs(lineSpan(after, 'series[0]/line[Develop]') - lineSpan(before, 'series[0]/line[Develop]'))
            ).toBeGreaterThan(20);

            expectSceneTrajectory(trajectory, {
                'series[0]/labels/text[*]': { opacity: funnelLabelFadeIn },
                'series[0]/line[*]': 'constant',
                'series[0]/path[]': 'constant',
                'series[0]/path[#2]': 'constant',
                'series[0]/path[#3]': 'constant',
                'axis[left]/*': 'any',
                'axis[bottom]/*': 'any',
            });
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

describeSeriesConformance(ENTERPRISE_SERIES_FIXTURES['cone-funnel'], AgCharts);
