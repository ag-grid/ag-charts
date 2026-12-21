import type { MatchImageSnapshotOptions } from 'jest-image-snapshot';
import type { Image as SkiaImage } from 'skia-canvas';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type {
    AgCartesianChartOptions,
    AgChartInstance,
    AgChartOptions,
    AgPolarChartOptions,
    AgSelectionChangeEvent,
    AgSunburstSeriesOptions,
    InteractionRange,
} from 'ag-charts-community';
import { AgCharts } from 'ag-charts-community';
import {
    BIG,
    type ChartOrProxy,
    GALLERY_EXAMPLES,
    IMAGE_SNAPSHOT_DEFAULTS,
    MIN_TOOLTIP_HIDE_DELAY,
    SUNBURST_SERIES_LABELS,
    type SceneFrameInvariant,
    type SceneGeometrySample,
    assertTooltipPresentForAll,
    clickAction,
    compareImageSnapshot,
    createSceneGeometrySampler,
    deproxy,
    describeSeriesConformance,
    dragAction,
    expectAnimatedEndpointsMatchStatic,
    expectMonotonic,
    expectNoAnimation,
    expectProgresses,
    expectSceneSamplesMatch,
    expectSceneTrajectory,
    expectWarningsCalls,
    getSeriesAt,
    getSeriesOptions,
    getSeriesRect,
    getSeriesSelectionNodes,
    hierarchyChartAssertions,
    hoverAction,
    iconSvg,
    preloadImages,
    setupMockCanvas,
    setupMockConsole,
    spyOnAnimationFrames,
    stubChartImageLoader,
    waitForChartStability,
} from 'ag-charts-community-test';
import { PointerEvents, Selection, Transformable, TransformableText } from 'ag-charts-core';
import type { Group, Sector } from 'ag-charts-core';
import { classCast } from 'ag-charts-test';

import { ENTERPRISE_SERIES_FIXTURES } from '../../test/conformance/enterpriseSeriesFixtures';
import { getEnterpriseSelectionNodes, getSeriesGroup } from '../../test/enterpriseSeriesAccessors';
import { getHierarchyRootNode } from '../../test/seriesAccessors';
import {
    DEFAULT_DISABLED_SHADOW,
    HIERARCHY_SHADOW_DATA,
    createEnterpriseChart,
    prepareEnterpriseTestOptions,
    shadowedShapes,
} from '../../test/utils';
import type { HierarchyNode } from '../hierarchy/hierarchySeries';
import { SunburstSeries } from './sunburstSeries';

/** The corners of a text's box, in drawing order, on the canvas. */
function canvasCorners(text: TransformableText) {
    const { x, y, width, height } = text.computeBBoxWithoutTransforms()!;
    return [
        [x, y],
        [x + width, y],
        [x + width, y + height],
        [x, y + height],
    ].map(([cx, cy]) => Transformable.toCanvasPoint(text, cx, cy));
}

/** How far the segment from `a` to `b` comes to the origin. */
function distanceToSegment(a: { x: number; y: number }, b: { x: number; y: number }) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.min(1, Math.max(0, -(a.x * dx + a.y * dy) / (dx * dx + dy * dy)));
    return Math.hypot(a.x + t * dx, a.y + t * dy);
}

/** Which placement, and which half of the circle, a label drawn at `rotation` on `sector` takes. */
function labelPlacementOf(sector: Sector, rotation: number) {
    if (sector.endAngle - sector.startAngle >= 2 * Math.PI) return 'centre-circle';
    const midAngle = (sector.startAngle + sector.endAngle) / 2;
    // Parallel text turns square to the mid-angle; perpendicular text runs along it.
    if (Math.abs(Math.sin(rotation - midAngle)) > 0.5) {
        return Math.sin(midAngle) >= 0 ? 'parallel (top half)' : 'parallel (bottom half)';
    }
    return Math.cos(midAngle) >= 0 ? 'perpendicular (right half)' : 'perpendicular (left half)';
}

describe('SunburstSeries', () => {
    setupMockConsole();
    let chart: any;

    afterEach(() => {
        if (chart) {
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    const ctx = setupMockCanvas();

    const compare = async (opts: MatchImageSnapshotOptions = IMAGE_SNAPSHOT_DEFAULTS) => {
        await compareImageSnapshot(chart, ctx, opts);
    };

    describe('Series Highlighting', () => {
        const SIMPLIFIED_EXAMPLE = {
            ...GALLERY_EXAMPLES.SIMPLE_SUNBURST_EXAMPLE.options,
        };

        it('should render a complex chart', async () => {
            const options: AgChartOptions = { ...SIMPLIFIED_EXAMPLE };
            chart = deproxy(await createEnterpriseChart(options));
            await compare();
        });

        const childAtDepth = [0, 0, 0, 0];
        it.each([0, 1, 2, 3])(`should render highlight at depth %s`, async (depth) => {
            const options: AgChartOptions = { ...SIMPLIFIED_EXAMPLE };
            chart = deproxy(await createEnterpriseChart(options));

            let node = getHierarchyRootNode(chart);
            const childIndexes = [...childAtDepth];
            while (depth > 0 && node) {
                node = node.children[childIndexes.shift() ?? 0];
                depth--;
            }

            const highlightManager = deproxy(chart).ctx.highlightManager;
            highlightManager.updateHighlight(chart.id, node);
            await compare();
        });
    });

    describe('AG-17377 highlight.enabled', () => {
        const DATA = [
            {
                name: 'Group A',
                children: [
                    { name: 'Leaf A1', size: 6 },
                    { name: 'Leaf A2', size: 4 },
                ],
            },
            { name: 'Group B', children: [{ name: 'Leaf B1', size: 5 }] },
        ];

        const renderWithHighlight = async (highlight: any) => {
            const options: AgChartOptions = {
                data: DATA,
                series: [
                    {
                        type: 'sunburst',
                        labelKey: 'name',
                        sizeKey: 'size',
                        colorKey: undefined,
                        highlight: { highlightedItem: { fill: 'lime' }, ...highlight },
                    },
                ],
                animation: { enabled: false },
            };
            chart = deproxy(await createEnterpriseChart(options));
            return chart;
        };

        const highlightLeafFill = async (): Promise<unknown> => {
            const leaf = getHierarchyRootNode(chart)!.children[0].children[0];
            deproxy(chart).ctx.highlightManager.updateHighlight(chart.id, leaf);
            await waitForChartStability(chart);
            return getSeriesSelectionNodes<Sector>(chart, 'highlightSelection')[0]?.fill;
        };

        it('highlights a node on hover by default (control)', async () => {
            await renderWithHighlight({});
            expect(await highlightLeafFill()).toEqual('lime');
        });

        it('suppresses all highlighting when highlight.enabled is false', async () => {
            await renderWithHighlight({ enabled: false });
            expect(await highlightLeafFill()).not.toEqual('lime');
        });

        const seriesHighlightEnabled = (c: ChartOrProxy<any>) =>
            getSeriesOptions<{ highlight: { enabled: boolean } }>(c).highlight.enabled;

        it('cascades chart-level highlight.enabled = false to the series', async () => {
            const options: AgChartOptions = {
                data: DATA,
                highlight: { enabled: false },
                series: [{ type: 'sunburst', labelKey: 'name', sizeKey: 'size', colorKey: undefined }],
                animation: { enabled: false },
            };
            chart = deproxy(await createEnterpriseChart(options));
            expect(seriesHighlightEnabled(chart)).toBe(false);
        });

        it('lets a series re-enable highlighting over a disabled chart-level default', async () => {
            const options: AgChartOptions = {
                data: DATA,
                highlight: { enabled: false },
                series: [
                    {
                        type: 'sunburst',
                        labelKey: 'name',
                        sizeKey: 'size',
                        colorKey: undefined,
                        highlight: { enabled: true },
                    },
                ],
                animation: { enabled: false },
            };
            chart = deproxy(await createEnterpriseChart(options));
            expect(seriesHighlightEnabled(chart)).toBe(true);
        });

        it('still shows tooltips when highlighting is disabled', async () => {
            const options: AgChartOptions = {
                data: DATA,
                series: [
                    {
                        type: 'sunburst',
                        labelKey: 'name',
                        sizeKey: 'size',
                        colorKey: undefined,
                        highlight: { enabled: false },
                        tooltip: { renderer: ({ datum }: any) => datum.name },
                    },
                ],
                animation: { enabled: false },
            };
            chart = deproxy(await createEnterpriseChart(options));

            const sectors = getSeriesSelectionNodes<Sector<{ depth?: number }>>(chart, 'datumSelection');
            const leaf = sectors.find((s) => (s.datum?.depth ?? -1) === 1);
            expect(leaf).toBeDefined();
            const { centerX, centerY, innerRadius, outerRadius, startAngle, endAngle } = leaf!;
            const r = (innerRadius + outerRadius) / 2;
            const theta = (startAngle + endAngle) / 2;
            const { canvasX: x, canvasY: y } = Transformable.toCanvasPoint(
                getSeriesAt(chart).contentGroup,
                centerX + r * Math.cos(theta),
                centerY + r * Math.sin(theta)
            );
            await hoverAction(x, y)(chart);
            await waitForChartStability(chart);

            const tooltip = document.querySelector('.ag-charts-tooltip');
            expect(tooltip).toBeInstanceOf(HTMLElement);
            expect(tooltip?.textContent?.length).toBeGreaterThan(0);
        });
    });

    describe('Series Labels', () => {
        const examples = {
            SUNBURST_SERIES_LABELS: {
                options: SUNBURST_SERIES_LABELS,
                assertions: hierarchyChartAssertions({ seriesTypes: ['sunburst'] }),
            },
        };

        for (const [exampleName, example] of Object.entries(examples)) {
            it(`for ${exampleName} it should create chart instance as expected`, async () => {
                const options: AgChartOptions = { ...example.options };
                chart = await createEnterpriseChart(options);
                example.assertions(chart);
            });

            it(`for ${exampleName} it should render to canvas as expected`, async () => {
                const options: AgChartOptions = { ...example.options };
                chart = await createEnterpriseChart(options);
                await compare();
            });
        }

        it('keeps the wider line of a wrapped label when narrowing to its sector would drop more', async () => {
            const wrapping = { wrapping: 'on-space' } as const;
            const secondaryLabel = { ...wrapping, fontSize: 8, minimumFontSize: 7, truncate: true };
            chart = await createEnterpriseChart({
                ...GALLERY_EXAMPLES.SIMPLE_SUNBURST_EXAMPLE.options,
                theme: {
                    overrides: { sunburst: { series: { itemPadding: 3, label: wrapping, secondaryLabel } } },
                },
            });
            const texts = getSeriesSelectionNodes<Group>(chart, 'labelSelection').flatMap((group) =>
                Selection.selectByClass(group, TransformableText)
                    .filter((text) => text.visible)
                    .map((text) => text.text)
            );
            expect(texts).toEqual(expect.arrayContaining(['Telecom S…', 'Application…']));
            await compare();
        });
    });

    describe('Label itemStyler', () => {
        it('should style labels via itemStyler', async () => {
            const options: AgChartOptions = {
                data: [
                    {
                        name: 'Solar',
                        children: [
                            { name: 'Earth', size: 60 },
                            { name: 'Mars', size: 20 },
                        ],
                    },
                    {
                        name: 'Gas Giants',
                        children: [{ name: 'Jupiter', size: 80 }],
                    },
                ],
                series: [
                    {
                        type: 'sunburst',
                        labelKey: 'name',
                        sizeKey: 'size',
                        label: {
                            itemStyler: () => ({ color: 'lime' }),
                        },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('resolves a secondaryLabel itemStyler at the secondaryLabel options', async () => {
            chart = await createEnterpriseChart({
                data: [
                    { name: 'Earth', size: 60 },
                    { name: 'Mars', size: 20 },
                ],
                series: [
                    {
                        type: 'sunburst',
                        labelKey: 'name',
                        secondaryLabelKey: 'size',
                        sizeKey: 'size',
                        label: { color: 'red' },
                        secondaryLabel: { color: 'blue', itemStyler: () => ({ fontWeight: 'bold' }) },
                    },
                ],
            });
            const fills = Object.fromEntries(
                getSeriesSelectionNodes<Group>(chart, 'labelSelection').flatMap((group) =>
                    Selection.selectByClass(group, TransformableText)
                        .filter((text) => text.visible)
                        .map((text) => [text.text, text.fill])
                )
            );
            expect(fills).toEqual({ Earth: 'red', Mars: 'red', '60': 'blue', '20': 'blue' });
        });
    });

    const testPointerEvents = (testParams: {
        seriesOptions: any;
        chartOptions?: any;
        getNodeData: (chart: ChartOrProxy<any>, seriesIndex: number) => any[];
        getNodePoint: (nodeItem: any) => [number, number];
        getDatumValues: (datum: any) => any[];
        getTooltipRenderedValues: (tooltipRendererParams: any) => any[];
        getHighlightNode: (chart: ChartOrProxy<any>, seriesIndex: number) => Sector | undefined;
    }) => {
        const format = (...values: any[]) => values.join(' ');

        const chartOptions = (params: {
            hasTooltip: boolean;
            onNodeClick?: () => void;
            nodeClickRange?: InteractionRange;
        }): AgCartesianChartOptions | AgPolarChartOptions => {
            const tooltip = params.hasTooltip
                ? {
                      renderer(rParams: any) {
                          const values = testParams.getTooltipRenderedValues(rParams);
                          return format(...values);
                      },
                  }
                : { enabled: false };

            const listeners = params.onNodeClick ? { seriesNodeClick: params.onNodeClick } : undefined;
            const nodeClickRangeParams = params.nodeClickRange == null ? {} : { nodeClickRange: params.nodeClickRange };
            const options: AgCartesianChartOptions | AgPolarChartOptions = {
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
            iterator: (params: { seriesIndex: number; item: any; x: number; y: number }) => Promise<void> | void
        ) => {
            for (const seriesIndex of deproxy(chartInstance).series.keys()) {
                const nodeData = testParams.getNodeData(chartInstance, seriesIndex);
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
                const highlightNode = testParams.getHighlightNode(chartInstance, seriesIndex);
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
                (sum, _series, seriesIndex) => sum + testParams.getNodeData(chartInstance, seriesIndex).length,
                0
            );
            expect(onNodeClick).toHaveBeenCalledTimes(nodeCount);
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

        it(`should handle nodeClick event with offset click when range is within pixel distance`, async () => {
            const onNodeClick = vi.fn();
            chart = deproxy(
                await createEnterpriseChart(chartOptions({ hasTooltip: true, onNodeClick, nodeClickRange: 6 }))
            );
            await checkNodeClick(chart, onNodeClick, { x: 0, y: 5 });
        });
    };

    describe(`Sunburst Series Pointer Events`, () => {
        const datasets = {
            data: [
                {
                    name: 'Fruits',
                    children: [
                        { name: 'Banana', count: 10 },
                        { name: 'Apple', count: 5 },
                    ],
                },
                {
                    name: 'Vegetables',
                    children: [{ name: 'Cucumber', count: 2 }],
                },
            ],
            valueKey: 'count',
            labelKey: 'name',
        };

        testPointerEvents({
            seriesOptions: {
                type: 'sunburst',
                labelKey: datasets.labelKey,
                sizeKey: datasets.valueKey,
                colorKey: undefined,
            },
            chartOptions: {
                data: datasets.data,
            },
            getNodeData: (chartInstance, seriesIndex) => {
                const nodes = getSeriesSelectionNodes<Sector<HierarchyNode>>(
                    chartInstance,
                    'datumSelection',
                    seriesIndex
                );
                const maxDepth = Math.max(...nodes.map((n) => n.datum?.depth ?? -1));
                return nodes.filter((node) => node.datum?.depth === maxDepth);
            },
            getNodePoint: (item) => {
                const { centerX, centerY, innerRadius, outerRadius, startAngle, endAngle } = item;
                const r = (innerRadius + outerRadius) / 2;
                const theta = (startAngle + endAngle) / 2;
                return [centerX + r * Math.cos(theta), centerY + r * Math.sin(theta)];
            },
            getDatumValues: (item) => {
                const { datum } = item.datum;
                return [datum[datasets.labelKey], datum[datasets.valueKey]];
            },
            getTooltipRenderedValues: (params) => {
                const { datum } = params;
                return [datum[params.labelKey], datum[params.sizeKey]];
            },
            getHighlightNode: (chartInstance, seriesIndex) => {
                return getSeriesSelectionNodes<Sector>(chartInstance, 'highlightSelection', seriesIndex)[0];
            },
        });
    });

    describe('gradient fill', () => {
        it('should render sunburst series with a default gradient fill', async () => {
            const options = {
                ...GALLERY_EXAMPLES.SIMPLE_SUNBURST_EXAMPLE.options,
                series: [
                    {
                        type: 'sunburst',
                        labelKey: 'name',
                        secondaryLabelKey: 'capacity',
                        fills: [
                            {
                                type: 'gradient',
                            },
                        ],
                    },
                ],
            };
            chart = await createEnterpriseChart(options as AgChartOptions);
            await compare();
        });

        it('should render sunburst series with a gradient fill', async () => {
            const options = {
                ...GALLERY_EXAMPLES.SIMPLE_SUNBURST_EXAMPLE.options,
                series: [
                    {
                        type: 'sunburst',
                        labelKey: 'name',
                        secondaryLabelKey: 'capacity',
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
            chart = await createEnterpriseChart(options as AgChartOptions);
            await compare();
        });

        it('should render sunburst series with a mix of gradient and string fills', async () => {
            const options = {
                ...GALLERY_EXAMPLES.SIMPLE_SUNBURST_EXAMPLE.options,
                series: [
                    {
                        type: 'sunburst',
                        labelKey: 'name',
                        secondaryLabelKey: 'capacity',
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
            chart = await createEnterpriseChart(options as AgChartOptions);
            await compare();
        });

        it('should render sunburst series with an item bound gradient fill', async () => {
            const options = {
                ...GALLERY_EXAMPLES.SIMPLE_SUNBURST_EXAMPLE.options,
                series: [
                    {
                        type: 'sunburst',
                        labelKey: 'name',
                        secondaryLabelKey: 'capacity',
                        fills: [
                            {
                                type: 'gradient',
                                bounds: 'item',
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
            chart = await createEnterpriseChart(options as AgChartOptions);
            await compare();
        });

        it('should render sunburst series with a linear gradient fill', async () => {
            const options = {
                ...GALLERY_EXAMPLES.SIMPLE_SUNBURST_EXAMPLE.options,
                series: [
                    {
                        type: 'sunburst',
                        labelKey: 'name',
                        secondaryLabelKey: 'capacity',
                        fills: [
                            {
                                type: 'gradient',
                                gradient: 'linear',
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
            chart = await createEnterpriseChart(options as AgChartOptions);
            await compare();
        });

        it('should render sunburst series with an item bound linear gradient fill', async () => {
            const options = {
                ...GALLERY_EXAMPLES.SIMPLE_SUNBURST_EXAMPLE.options,
                series: [
                    {
                        type: 'sunburst',
                        labelKey: 'name',
                        secondaryLabelKey: 'capacity',
                        fills: [
                            {
                                type: 'gradient',
                                gradient: 'linear',
                                bounds: 'item',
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
            chart = await createEnterpriseChart(options as AgChartOptions);
            await compare();
        });
    });

    describe('colorScale', () => {
        const COLOR_SUNBURST_DATA = [
            {
                name: 'Americas',
                children: [
                    { name: 'United States', gdp: 26.9, change: 6 },
                    { name: 'Canada', gdp: 2.1, change: 0 },
                    { name: 'Brazil', gdp: 2.1, change: 11 },
                ],
            },
            {
                name: 'Asia',
                children: [
                    { name: 'China', gdp: 17.7, change: 0 },
                    { name: 'Japan', gdp: 4.2, change: -1 },
                    { name: 'India', gdp: 4, change: 20 },
                ],
            },
            {
                name: 'Europe',
                children: [
                    { name: 'Germany', gdp: 4.4, change: 9 },
                    { name: 'France', gdp: 3, change: 10 },
                    { name: 'UK', gdp: 3.3, change: 9 },
                ],
            },
        ];

        const COLOR_SUNBURST_BASE: AgChartOptions = {
            data: COLOR_SUNBURST_DATA,
            series: [
                {
                    type: 'sunburst',
                    labelKey: 'name',
                    sizeKey: 'gdp',
                    colorKey: 'change',
                },
            ],
        };

        it('should render with continuous colorScale', async () => {
            const options: AgChartOptions = {
                ...COLOR_SUNBURST_BASE,
                series: [
                    {
                        type: 'sunburst',
                        labelKey: 'name',
                        sizeKey: 'gdp',
                        colorKey: 'change',
                        colorScale: {
                            fills: [{ color: 'blue' }, { color: 'yellow' }, { color: 'red' }],
                        },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render with discrete colorScale', async () => {
            const options: AgChartOptions = {
                ...COLOR_SUNBURST_BASE,
                series: [
                    {
                        type: 'sunburst',
                        labelKey: 'name',
                        sizeKey: 'gdp',
                        colorKey: 'change',
                        colorScale: {
                            fills: [{ color: 'blue' }, { color: 'yellow' }, { color: 'red' }],
                            mode: 'discrete' as const,
                        },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render with explicit domain colorScale', async () => {
            const options: AgChartOptions = {
                ...COLOR_SUNBURST_BASE,
                series: [
                    {
                        type: 'sunburst',
                        labelKey: 'name',
                        sizeKey: 'gdp',
                        colorKey: 'change',
                        colorScale: {
                            fills: [{ color: 'green' }, { color: 'white' }, { color: 'purple' }],
                            domain: [-10, 25] as [number, number],
                        },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render with discrete named stops colorScale', async () => {
            const options: AgChartOptions = {
                ...COLOR_SUNBURST_BASE,
                series: [
                    {
                        type: 'sunburst',
                        labelKey: 'name',
                        sizeKey: 'gdp',
                        colorKey: 'change',
                        colorScale: {
                            fills: [
                                { color: 'red', stop: 0, name: 'Decline' },
                                { color: 'yellow', stop: 10, name: 'Stable' },
                                { color: 'green', name: 'Growth' },
                            ],
                            mode: 'discrete' as const,
                        },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should fill missing colorValue with colorScale.missingDataFill', async () => {
            const data = [
                {
                    name: 'Americas',
                    children: [
                        { name: 'United States', gdp: 26.9, change: 6 },
                        { name: 'Canada', gdp: 2.1, change: null },
                        { name: 'Brazil', gdp: 2.1 },
                    ],
                },
                {
                    name: 'Asia',
                    children: [
                        { name: 'China', gdp: 17.7, change: 0 },
                        { name: 'Japan', gdp: 4.2, change: -1 },
                        { name: 'India', gdp: 4, change: 20 },
                    ],
                },
            ];
            const options: AgChartOptions = {
                data,
                series: [
                    {
                        type: 'sunburst',
                        labelKey: 'name',
                        sizeKey: 'gdp',
                        colorKey: 'change',
                        colorScale: {
                            fills: [{ color: 'blue' }, { color: 'yellow' }, { color: 'red' }],
                            missingDataFill: '#cccccc',
                        },
                    },
                ],
            };
            chart = deproxy(await createEnterpriseChart(options));
            await compare();

            const americas = data.findIndex((d) => d.name === 'Americas');
            assertTooltipPresentForAll(
                { getTooltipContent: (index: number) => getSeriesAt(chart).getTooltipContent(index, undefined) },
                data[americas].children,
                (c: { change?: number | null }) => c.change == null,
                (i) => 1 + americas * 4 + i
            );
        });
    });

    describe('legend', () => {
        const COLOR_SUNBURST_DATA = [
            {
                name: 'Americas',
                children: [
                    { name: 'United States', gdp: 26.9, change: 6 },
                    { name: 'Canada', gdp: 2.1, change: 0 },
                    { name: 'Brazil', gdp: 2.1, change: 11 },
                ],
            },
            {
                name: 'Asia',
                children: [
                    { name: 'China', gdp: 17.7, change: 0 },
                    { name: 'Japan', gdp: 4.2, change: -1 },
                    { name: 'India', gdp: 4, change: 20 },
                ],
            },
            {
                name: 'Europe',
                children: [
                    { name: 'Germany', gdp: 4.4, change: 9 },
                    { name: 'France', gdp: 3, change: 10 },
                    { name: 'UK', gdp: 3.3, change: 9 },
                ],
            },
        ];

        it('should render gradient legend with continuous colorScale', async () => {
            const options: AgChartOptions = {
                data: COLOR_SUNBURST_DATA,
                series: [
                    {
                        type: 'sunburst',
                        labelKey: 'name',
                        sizeKey: 'gdp',
                        colorKey: 'change',
                        colorScale: {
                            fills: [{ color: 'blue' }, { color: 'yellow' }, { color: 'red' }],
                        },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render category legend with discrete colorScale', async () => {
            const options: AgChartOptions = {
                data: COLOR_SUNBURST_DATA,
                series: [
                    {
                        type: 'sunburst',
                        labelKey: 'name',
                        sizeKey: 'gdp',
                        colorKey: 'change',
                        colorScale: {
                            fills: [{ color: 'blue' }, { color: 'yellow' }, { color: 'red' }],
                            mode: 'discrete' as const,
                        },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render category legend with named discrete stops', async () => {
            const options: AgChartOptions = {
                data: COLOR_SUNBURST_DATA,
                series: [
                    {
                        type: 'sunburst',
                        labelKey: 'name',
                        sizeKey: 'gdp',
                        colorKey: 'change',
                        colorScale: {
                            fills: [
                                { color: 'red', stop: 0, name: 'Decline' },
                                { color: 'yellow', stop: 10, name: 'Stable' },
                                { color: 'green', name: 'Growth' },
                            ],
                            mode: 'discrete' as const,
                        },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render gradient legend with continuous named stops', async () => {
            const options: AgChartOptions = {
                data: COLOR_SUNBURST_DATA,
                series: [
                    {
                        type: 'sunburst',
                        labelKey: 'name',
                        sizeKey: 'gdp',
                        colorKey: 'change',
                        colorScale: {
                            fills: [
                                { color: 'red', stop: 0, name: 'Decline' },
                                { color: 'yellow', stop: 10, name: 'Stable' },
                                { color: 'green', name: 'Growth' },
                            ],
                        },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });
    });

    describe('AG-15448', () => {
        const DATA1 = [
            { type: 'Fruits', category: 'Citrus', item: 'Orange', count: 10, status: 1 },
            { type: 'Fruits', category: 'Citrus', item: 'Lemon', count: 8, status: 1 },
            { type: 'Fruits', category: 'Berries', item: 'Strawberry', count: 15, status: 1 },
            { type: 'Fruits', category: 'Berries', item: 'Blueberry', count: 12, status: 2 },
            { type: 'Vegetables', category: 'Leafy', item: 'Spinach', count: 7, status: 2 }, // This overlaps with the DATA2 dataset and can render in the wrong color.
            { type: 'Vegetables', category: 'Root', item: 'Carrot', count: 9, status: 1 },
        ];

        const DATA2 = [
            { type: 'Vegetables', category: 'Leafy', item: 'Lettuce (green)', count: 6, status: 2 },
            { type: 'Vegetables', category: 'Leafy', item: 'Spinach (green)', count: 7, status: 2 },
            { type: 'Dairy', category: 'Cheese', item: 'Cheddar (orange)', count: 5, status: 1 },
        ];

        const EXAMPLE_OPTIONS: AgChartOptions = {
            context: { colors: { 1: 'orange', 2: 'green' } },
            data: DATA1,
            series: [
                {
                    type: 'sunburst',
                    labelKey: 'item',
                    sizeKey: 'count',
                    itemStyler: ({ datum, context }: any) => ({
                        fill: context?.colors[datum.status] ?? 'none',
                    }),
                },
            ],
        };

        it('should render updated data in the itemStyler specified colors', async () => {
            const options = { ...EXAMPLE_OPTIONS };
            chart = await createEnterpriseChart(options);
            await chart.updateDelta({ data: DATA2 });
            await compare();
        });
    });

    describe('AG-8917', () => {
        const data = [
            {
                name: 'Americas',
                children: [
                    { name: 'United States', gdp: 26.949, gdpChange: 0.06 },
                    { name: 'Canada', gdp: 2.117, gdpChange: 0 },
                    { name: 'Brazil', gdp: 2.126, gdpChange: 0.11 },
                ],
                gdpChange: 0.09,
            },
            {
                name: 'Asia',
                children: [
                    { name: 'China', gdp: 17.7, gdpChange: 0 },
                    { name: 'Japan', gdp: 4.23, gdpChange: 0 },
                    { name: 'India', gdp: 4, gdpChange: 0.2 },
                ],
                gdpChange: 0.05,
            },
            {
                name: 'Europe',
                children: [
                    {
                        name: 'EU',
                        children: [
                            { name: 'Germany', gdp: 4.429, gdpChange: 0.09 },
                            { name: 'France', gdp: 3.049, gdpChange: 0.1 },
                            { name: 'Italy', gdp: 2.186, gdpChange: 0.09 },
                        ],
                        gdpChange: 0.08,
                    },
                    { name: 'United Kingdom', gdp: 3.332, gdpChange: 0.09 },
                ],
                gdpChange: 0.08,
            },
        ];

        it('static label styles', async () => {
            chart = await createEnterpriseChart({
                data,
                series: [
                    {
                        type: 'sunburst',
                        labelKey: 'name',
                        sizeKey: 'gdp',
                        secondaryLabelKey: 'gdpChange',
                        label: { fill: 'olive', border: { stroke: 'lime' } },
                        secondaryLabel: { fill: 'blue' },
                    },
                ],
            });
            await compare({ customSnapshotIdentifier: 'AG-8917-label-boxing-styles' });
        });

        it('dynamic label styles', async () => {
            chart = await createEnterpriseChart({
                data,
                series: [
                    {
                        type: 'sunburst',
                        labelKey: 'name',
                        sizeKey: 'gdp',
                        secondaryLabelKey: 'gdpChange',
                        label: {
                            itemStyler: () => {
                                return { fill: 'olive', border: { stroke: 'lime' } };
                            },
                        },
                        secondaryLabel: {
                            itemStyler: () => {
                                return { fill: 'blue' };
                            },
                        },
                    },
                ],
            });
            await compare({ customSnapshotIdentifier: 'AG-8917-label-boxing-styles' });
        });

        const parallelStackSeries: AgSunburstSeriesOptions = {
            type: 'sunburst',
            labelKey: 'name',
            sizeKey: 'gdp',
            secondaryLabelKey: 'gdpChange',
            label: { fill: 'olive', fontSize: 24, wrapping: 'on-space' },
            secondaryLabel: { fill: 'blue', fontSize: 24 },
        };
        const parallelStackOptions: AgChartOptions = { data, series: [parallelStackSeries] };

        it("keeps a sector's labels beside a parallel label stack in the ring inside it", async () => {
            chart = await createEnterpriseChart(parallelStackOptions);
            const visibleTexts = (name: string) => {
                const group = getSeriesSelectionNodes<Group<{ datum?: { name: string } }>>(
                    chart,
                    'labelSelection'
                ).find((node) => node.datum?.datum?.name === name)!;
                return Selection.selectByClass(group, TransformableText)
                    .filter((text) => text.visible)
                    .map((text) => text.text);
            };
            expect(visibleTexts('EU')).toEqual(['EU', '0.08']);
            expect(visibleTexts('Germany')).toEqual(['Germany', '0.09']);
        });

        it('renders large labels beside a parallel label stack in the ring inside it', async () => {
            chart = await createEnterpriseChart(parallelStackOptions);
            await compare();
        });

        const centreData = [{ name: 'Worldwide', gdpChange: 0.07, children: data }];
        const leftPadding = { left: 24, right: 0 };
        it.each([
            {
                placement: 'parallel',
                form: 'parallel',
                data,
                name: 'United States',
                expected: ['United States', '0.06'],
            },
            {
                placement: 'centre-circle',
                form: 'centre-circle',
                data: centreData,
                name: 'Worldwide',
                expected: ['Worldwide', '0.07'],
            },
            {
                placement: 'left-padded parallel',
                form: 'parallel',
                padding: leftPadding,
                data,
                name: 'United States',
                expected: ['United States', '0.06'],
            },
            {
                placement: 'left-padded centre-circle',
                form: 'centre-circle',
                padding: leftPadding,
                data: centreData,
                name: 'Worldwide',
                expected: ['Worldwide', '0.07'],
            },
            {
                placement: 'unevenly padded perpendicular',
                form: 'perpendicular',
                padding: { top: 0, bottom: 16, left: 24, right: 0 },
                data,
                name: 'Germany',
                expected: ['Germany', '0.09'],
            },
        ])('keeps every $placement label box inside its sector', async (testCase) => {
            const { form, padding, data: sectorData, name, expected } = testCase;
            const label = { ...parallelStackSeries.label, padding };
            chart = await createEnterpriseChart({ data: sectorData, series: [{ ...parallelStackSeries, label }] });
            const sectors = getSeriesSelectionNodes<Sector>(chart, 'datumSelection');
            const labelGroups = getSeriesSelectionNodes<Group<{ datum?: { name: string } }>>(chart, 'labelSelection');
            const named = labelGroups.find((group) => group.datum?.datum?.name === name)!;
            const namedTexts = Selection.selectByClass(named, TransformableText).filter((text) => text.visible);
            expect(namedTexts.map((text) => text.text)).toEqual(expected);
            const namedSector = sectors.find((node) => node.datum === named.datum)!;
            const midAngle = (namedSector.startAngle + namedSector.endAngle) / 2;
            // Centre-circle text stays level; ring text turns square to (parallel) or along (perpendicular) the mid-angle.
            expect(
                namedTexts.map((text) =>
                    form === 'centre-circle' ? text.rotation : Math.abs(Math.sin(text.rotation - midAngle))
                )
            ).toEqual(namedTexts.map(() => expect.closeTo(form === 'parallel' ? 1 : 0)));
            const overruns: Array<{ text: string; overrun: number }> = [];
            for (const group of labelGroups) {
                const sector = sectors.find((node) => node.datum === group.datum)!;
                const centre = Transformable.toCanvasPoint(sector, sector.centerX, sector.centerY);
                const inner = sector.innerRadius + sector.innerEdgeInset;
                const outer = sector.outerRadius - sector.outerEdgeInset;
                const full = sector.endAngle - sector.startAngle >= 2 * Math.PI;
                const [start, end] = [sector.startAngle, sector.endAngle].map((angle) => ({
                    x: Math.cos(angle),
                    y: Math.sin(angle),
                }));
                for (const text of Selection.selectByClass(group, TransformableText).filter((node) => node.visible)) {
                    const corners = canvasCorners(text).map(({ canvasX, canvasY }) => ({
                        x: canvasX - centre.canvasX,
                        y: canvasY - centre.canvasY,
                    }));
                    // The nearest point of the box can lie mid-edge; the farthest is always a corner.
                    const nearest = Math.min(
                        ...corners.map((a, i) => distanceToSegment(a, corners[(i + 1) % corners.length]))
                    );
                    // Square to each straight edge; every sector here but the centre is narrower than half a turn.
                    const edgeClearances = corners.map(({ x, y }) =>
                        full ? Infinity : Math.min(start.x * y - start.y * x, end.y * x - end.x * y)
                    );
                    const overrun = Math.max(
                        inner - nearest,
                        ...corners.map(({ x, y }) => Math.hypot(x, y) - outer),
                        ...edgeClearances.map((clearance) => sector.radialEdgeInset - clearance)
                    );
                    if (overrun > 1e-6) overruns.push({ text: String(text.text), overrun });
                }
            }
            expect(overruns).toEqual([]);
        });

        /** Each visible label box's canvas centre, keyed by datum and line, with the placement and half it sits in. */
        const labelBoxCentres = async (padding: { top?: number; right?: number; bottom?: number; left?: number }) => {
            const label = { ...parallelStackSeries.label, padding };
            chart = await createEnterpriseChart({ data: centreData, series: [{ ...parallelStackSeries, label }] });
            const sectors = getSeriesSelectionNodes<Sector>(chart, 'datumSelection');
            const groups = getSeriesSelectionNodes<Group<{ datum?: { name: string } }>>(chart, 'labelSelection');
            const centres = new Map<string, { x: number; y: number; at: string }>();
            for (const group of groups) {
                const sector = sectors.find((node) => node.datum === group.datum)!;
                const texts = Selection.selectByClass(group, TransformableText).filter((text) => text.visible);
                for (const [line, text] of texts.entries()) {
                    const corners = canvasCorners(text);
                    const x = corners.reduce((sum, { canvasX }) => sum + canvasX, 0) / corners.length;
                    const y = corners.reduce((sum, { canvasY }) => sum + canvasY, 0) / corners.length;
                    const at = labelPlacementOf(sector, text.rotation);
                    centres.set(`${group.datum?.datum?.name}/${line}/${String(text.text)}`, { x, y, at });
                }
            }
            chart.destroy();
            chart = undefined;
            return centres;
        };

        // Any placement or half that shifted its box the wrong way would part it from the evenly padded one.
        const everyPlacement = [
            'centre-circle',
            'parallel (top half)',
            'parallel (bottom half)',
            'perpendicular (right half)',
            'perpendicular (left half)',
        ];
        it.each([
            { side: 'left', padding: { left: 24, right: 0 }, even: { left: 12, right: 12 } },
            { side: 'right', padding: { left: 0, right: 24 }, even: { left: 12, right: 12 } },
            { side: 'top', padding: { top: 4, bottom: 0 }, even: { top: 2, bottom: 2 } },
            { side: 'bottom', padding: { top: 0, bottom: 4 }, even: { top: 2, bottom: 2 } },
        ])('centres a $side-padded label box where an evenly padded one sits', async ({ padding, even }) => {
            const evenCentres = await labelBoxCentres(even);
            const centres = await labelBoxCentres(padding);
            expect([...centres.keys()]).toEqual([...evenCentres.keys()]);
            expect(new Set([...centres.values()].map(({ at }) => at))).toEqual(new Set(everyPlacement));
            const shifts = [...centres].map(([key, { x, y }]) => ({
                key,
                dx: x - evenCentres.get(key)!.x,
                dy: y - evenCentres.get(key)!.y,
            }));
            expect(shifts).toEqual(shifts.map(({ key }) => ({ key, dx: expect.closeTo(0), dy: expect.closeTo(0) })));
        });

        it('holds a thin-wedge perpendicular label stack against the padded outer arc', async () => {
            const padding = 3;
            chart = await createEnterpriseChart({
                ...GALLERY_EXAMPLES.SIMPLE_SUNBURST_EXAMPLE.options,
                series: [
                    {
                        type: 'sunburst',
                        labelKey: 'name',
                        secondaryLabelKey: 'capacity',
                        fills: [{ type: 'gradient' }],
                        itemPadding: padding,
                    },
                ],
            } as AgChartOptions);
            const sectors = getSeriesSelectionNodes<Sector>(chart, 'datumSelection');
            const groups = getSeriesSelectionNodes<Group<{ datum?: { name: string } }>>(chart, 'labelSelection');
            const gaps: Array<{ name?: string; gap: number; texts: unknown[] }> = [];
            for (const group of groups) {
                const sector = sectors.find((node) => node.datum === group.datum)!;
                const texts = Selection.selectByClass(group, TransformableText).filter((text) => text.visible);
                // Skips the depth-0 wedges; every outer-ring sector here is too thin for its stack at the ring middle.
                if (sector.innerRadius <= 0 || texts.length === 0) continue;
                if (!labelPlacementOf(sector, texts[0].rotation).startsWith('perpendicular')) continue;
                const centre = Transformable.toCanvasPoint(sector, sector.centerX, sector.centerY);
                const farthest = Math.max(
                    ...texts
                        .flatMap(canvasCorners)
                        .map(({ canvasX, canvasY }) => Math.hypot(canvasX - centre.canvasX, canvasY - centre.canvasY))
                );
                gaps.push({
                    name: group.datum?.datum?.name,
                    gap: sector.outerRadius - sector.outerEdgeInset - farthest,
                    texts: texts.map((text) => text.text),
                });
            }
            expect(gaps.length).toBeGreaterThan(0);
            // Each keeps more text towards the outer arc than centred; GOOGL fits whole nowhere.
            const fullText = (name?: string) => (name === 'GOOGL' ? 'GOO…' : name);
            expect(gaps).toEqual(
                gaps.map(({ name }) => ({ name, gap: expect.closeTo(padding), texts: [fullText(name)] }))
            );
        });

        it('centres a perpendicular label stack on its ring unless moving outwards keeps more text', async () => {
            // CSCO and ORCL fit whole centred; ACN, ADBE and CRM drop their secondary label wherever they go.
            const centred = ['ACN', 'ADBE', 'CRM', 'CSCO', 'ORCL'];
            chart = await createEnterpriseChart(GALLERY_EXAMPLES.SIMPLE_SUNBURST_EXAMPLE.options);
            const sectors = getSeriesSelectionNodes<Sector>(chart, 'datumSelection');
            const groups = getSeriesSelectionNodes<Group>(chart, 'labelSelection');
            const offsets: Array<{ text: string; offset: number }> = [];
            for (const group of groups) {
                const texts = Selection.selectByClass(group, TransformableText).filter((text) => text.visible);
                const text = String(texts[0]?.text);
                if (!centred.includes(text)) continue;
                const sector = sectors.find((node) => node.datum === group.datum)!;
                expect(labelPlacementOf(sector, texts[0].rotation)).toMatch(/^perpendicular/);
                const centre = Transformable.toCanvasPoint(sector, sector.centerX, sector.centerY);
                const radii = texts
                    .flatMap(canvasCorners)
                    .map(({ canvasX, canvasY }) => Math.hypot(canvasX - centre.canvasX, canvasY - centre.canvasY));
                const stackMiddle = (Math.min(...radii) + Math.max(...radii)) / 2;
                const ringMiddle = (sector.innerRadius + sector.outerRadius) / 2;
                offsets.push({ text, offset: stackMiddle - ringMiddle });
            }
            expect(offsets.map(({ text }) => text).sort((a, b) => a.localeCompare(b))).toEqual(centred);
            expect(offsets).toEqual(offsets.map(({ text }) => ({ text, offset: expect.closeTo(0, 0) })));
        });

        it('centres an unclamped parallel label on the full ring, whatever the padding', async () => {
            /** Each visible parallel label's distance from the series centre, keyed by datum name. */
            const parallelRadii = async (padding: number) => {
                chart = await createEnterpriseChart({
                    data: [
                        { name: 'A', children: [{ name: 'A1' }, { name: 'A2' }] },
                        { name: 'B', children: [{ name: 'B1' }, { name: 'B2' }] },
                    ],
                    series: [{ type: 'sunburst', labelKey: 'name', itemPadding: padding }],
                });
                const sectors = getSeriesSelectionNodes<Sector>(chart, 'datumSelection');
                const groups = getSeriesSelectionNodes<Group<{ datum?: { name: string } }>>(chart, 'labelSelection');
                const radii = new Map<string | undefined, number>();
                for (const group of groups) {
                    const sector = sectors.find((node) => node.datum === group.datum)!;
                    const [text] = Selection.selectByClass(group, TransformableText).filter((node) => node.visible);
                    if (text == null || !labelPlacementOf(sector, text.rotation).startsWith('parallel')) continue;
                    const centre = Transformable.toCanvasPoint(sector, sector.centerX, sector.centerY);
                    const corners = canvasCorners(text);
                    const x = corners.reduce((sum, { canvasX }) => sum + canvasX, 0) / corners.length;
                    const y = corners.reduce((sum, { canvasY }) => sum + canvasY, 0) / corners.length;
                    radii.set(group.datum?.datum?.name, Math.hypot(x - centre.canvasX, y - centre.canvasY));
                }
                chart.destroy();
                chart = undefined;
                return radii;
            };
            const unpadded = await parallelRadii(0);
            const padded = await parallelRadii(6);
            expect(unpadded.size).toBe(6);
            expect(Object.fromEntries(padded)).toEqual(
                Object.fromEntries([...unpadded].map(([name, radius]) => [name, expect.closeTo(radius)]))
            );
        });
    });

    describe('block-leading image segments (treemap parity)', () => {
        // Bespoke: the image loader is stubbed between create and first render.
        // A `block: true` image segment renders as in treemap: left of the slice label, text beside it.
        const ICONS: Record<string, string> = {
            Solar: iconSvg('#1f77b4'),
            Earth: iconSvg('#ff7f0e'),
            Mars: iconSvg('#2ca02c'),
            'Gas Giants': iconSvg('#d62728'),
            Jupiter: iconSvg('#9467bd'),
        };

        let preloaded: Record<string, SkiaImage> = {};
        beforeAll(async () => {
            preloaded = await preloadImages(Object.values(ICONS));
        });

        it('renders a block-leading image segment in sunburst labels', async () => {
            const options: AgChartOptions = {
                data: [
                    {
                        name: 'Solar',
                        children: [
                            { name: 'Earth', size: 60 },
                            { name: 'Mars', size: 20 },
                        ],
                    },
                    { name: 'Gas Giants', children: [{ name: 'Jupiter', size: 80 }] },
                ],
                series: [
                    {
                        type: 'sunburst',
                        labelKey: 'name',
                        sizeKey: 'size',
                        label: {
                            formatter: ({ datum }) => {
                                const d = datum as { name: string };
                                return [
                                    { type: 'image', url: ICONS[d.name], width: 18, height: 18, block: true },
                                    { text: d.name },
                                ];
                            },
                        },
                    },
                ],
            };
            prepareEnterpriseTestOptions(options);
            chart = deproxy(AgCharts.create(options));
            stubChartImageLoader(chart, preloaded);
            // The snapshot is the guard: if the series flattened the formatter's segment array to
            // plain text the stubbed image would not render and the baseline would diff.
            await compare();
        });

        it('keeps the image of a label taller than its thin sector is wide at the inner edge', async () => {
            const options: AgChartOptions = {
                data: [
                    {
                        name: 'Information Technology Services',
                        children: [
                            { name: 'Cloud Infrastructure Platforms', size: 30, note: 'Hyperscalers' },
                            { name: 'Enterprise Software Licensing', size: 20, note: 'Subscriptions' },
                            { name: 'Managed Security Operations', size: 12, note: 'Outsourced' },
                            { name: 'Data Center Hardware', size: 8, note: 'Servers' },
                        ],
                    },
                    {
                        name: 'Telecommunications Networks',
                        children: [
                            { name: 'Wireless Carrier Services', size: 25, note: 'Mobile' },
                            { name: 'Fiber Broadband Providers', size: 10, note: 'Fixed line' },
                            { name: 'Satellite Communications', size: 6, note: 'Orbital' },
                        ],
                    },
                    {
                        name: 'Consumer Electronics Manufacturing',
                        children: [
                            { name: 'Smartphones', size: 18, note: 'Handsets' },
                            { name: 'Wearable Devices', size: 9, note: 'Watches' },
                        ],
                    },
                ],
                series: [
                    {
                        type: 'sunburst',
                        labelKey: 'name',
                        secondaryLabelKey: 'note',
                        sizeKey: 'size',
                        label: {
                            wrapping: 'on-space',
                            collision: { alwaysShow: true },
                            formatter: ({ value }) => [
                                { type: 'image', url: ICONS.Solar, width: 24, height: 24, block: true },
                                { text: String(value) },
                            ],
                        },
                        secondaryLabel: { wrapping: 'on-space', collision: { alwaysShow: true } },
                    },
                ],
            };
            prepareEnterpriseTestOptions(options);
            chart = deproxy(AgCharts.create(options));
            stubChartImageLoader(chart, preloaded);
            await compare();
            const group = getSeriesSelectionNodes<Group<{ datum?: { name: string } }>>(chart, 'labelSelection').find(
                (node) => node.datum?.datum?.name === 'Satellite Communications'
            )!;
            const texts = Selection.selectByClass(group, TransformableText)
                .filter((text) => text.visible)
                .map((text) =>
                    Array.isArray(text.text)
                        ? text.text.map((segment) => (segment.type === 'image' ? 'image' : segment.text))
                        : text.text
                );
            expect(texts).toEqual([['image', 'Satellite\n', 'Communications'], 'Orbital']);
        });

        const renderSectorLabel = async (name: string, data: unknown[], series: Partial<AgSunburstSeriesOptions>) => {
            const options: AgChartOptions = {
                data,
                series: [{ type: 'sunburst', labelKey: 'name', sizeKey: 'size', ...series }],
                animation: { enabled: false },
            };
            prepareEnterpriseTestOptions(options);
            chart = deproxy(AgCharts.create(options));
            stubChartImageLoader(chart, preloaded);
            await waitForChartStability(chart);
            type Named = { datum?: { datum?: { name?: string } } };
            const named = (node: Named) => node.datum?.datum?.name === name;
            const sector = getSeriesSelectionNodes<Sector & Named>(chart, 'datumSelection').find(named)!;
            const group = getSeriesSelectionNodes<Group & Named>(chart, 'labelSelection').find(named)!;
            const [text] = Selection.selectByClass(group, TransformableText).filter((node) => node.visible);
            const across = text.rotation - (sector.startAngle + sector.endAngle) / 2;
            const form = Math.abs(Math.sin(across)) < 1e-6 ? 'perpendicular' : 'parallel';
            const centre = Math.hypot(text.translationX, text.translationY);
            return { sector, text, form, centre };
        };

        it('keeps a tall label stack in a full-ring sector parallel', async () => {
            const { form } = await renderSectorLabel(
                'Ring',
                [{ name: 'Ring', children: [{ name: 'Leaf', size: 1 }] }],
                {
                    innerRadiusRatio: 0.5,
                    label: {
                        formatter: ({ value }) => (value === 'Ring' ? [...'TALLSTACK'].join('\n') : String(value)),
                        collision: { alwaysShow: true },
                    },
                }
            );
            expect(form).toBe('parallel');
        });

        it.each([12, 48])(
            'spills an overflowing perpendicular image %ipx tall equally past both arcs of its thin sector',
            async (height) => {
                const { sector, text, form, centre } = await renderSectorLabel(
                    'Thin',
                    [
                        {
                            name: 'Root',
                            children: [
                                { name: 'Wide', size: 20 },
                                { name: 'Thin', size: 1 },
                            ],
                        },
                    ],
                    {
                        label: {
                            formatter: ({ value }) =>
                                value === 'Thin'
                                    ? [{ type: 'image', url: ICONS.Solar, width: 180, height, block: true }]
                                    : String(value),
                            collision: { alwaysShow: true },
                        },
                    }
                );
                const halfWidth = text.computeBBoxWithoutTransforms()!.width / 2;
                const overhang = {
                    inner: sector.innerRadius + sector.innerEdgeInset - (centre - halfWidth),
                    outer: centre + halfWidth - (sector.outerRadius - sector.outerEdgeInset),
                };
                expect(form).toBe('perpendicular');
                expect(overhang.inner).toBeGreaterThan(0);
                expect(overhang.outer).toBeCloseTo(overhang.inner);
            }
        );
    });

    describe('bigint values (AG-16608)', () => {
        it('renders out-of-safe-range bigint colour values across the colour range', async () => {
            // Colours beyond Number.MAX_SAFE_INTEGER must span the colour domain, not collapse to one colour.
            const options: AgChartOptions = {
                data: [
                    {
                        name: 'root',
                        children: [
                            { name: 'A', size: 1, color: BIG },
                            { name: 'B', size: 1, color: BIG * 2n },
                            { name: 'C', size: 1, color: BIG * 3n },
                        ],
                    },
                ],
                series: [
                    {
                        type: 'sunburst',
                        labelKey: 'name',
                        sizeKey: 'size',
                        colorKey: 'color',
                        colorScale: { fills: [{ color: 'blue' }, { color: 'yellow' }, { color: 'red' }] },
                    },
                ],
                animation: { enabled: false },
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });
    });

    describe('shadow', () => {
        const shadow = { enabled: true, fill: 'rgba(0, 0, 0, 0.7)', xOffset: 6, yOffset: 6, blur: 8 };
        const data = HIERARCHY_SHADOW_DATA;
        let proxy: AgChartInstance;
        const shadowOptions = (seriesShadow?: typeof shadow): AgChartOptions => ({
            data,
            series: [{ type: 'sunburst', labelKey: 'name', sizeKey: 'size', shadow: seriesShadow }],
            legend: { enabled: false },
            animation: { enabled: false },
        });
        const renderSeries = async (seriesShadow?: typeof shadow) => {
            proxy = await createEnterpriseChart(shadowOptions(seriesShadow));
            chart = deproxy(proxy);
            return classCast(getSeriesAt(chart), SunburstSeries);
        };
        const sectors = (series: SunburstSeries) => {
            const nodes: Sector[] = [];
            // The synthetic root node has a sector that is never shown.
            series.datumSelection.each((sector) => sector.visible && nodes.push(sector));
            return nodes;
        };

        it('defaults to a disabled shadow', async () => {
            await renderSeries();

            expect(getSeriesOptions<{ shadow: unknown }>(chart).shadow).toEqual(DEFAULT_DISABLED_SHADOW);
        });

        it('shadows nothing when no shadow is set', async () => {
            const series = await renderSeries();

            expect(sectors(series)).toHaveLength(7);
            expect(shadowedShapes(series.contentGroup)).toEqual([]);
        });

        it('applies an enabled shadow to every sector', async () => {
            const series = await renderSeries(shadow);

            const nodes = sectors(series);
            expect(nodes).toHaveLength(7);
            for (const sector of nodes) {
                expect(sector.fillShadow).toMatchObject(shadow);
            }
        });

        it('renders with the shadow enabled', async () => {
            await renderSeries(shadow);
            await compare();
        });

        // The hovered sector is redrawn on the highlight layer; its in-place copy keeps casting its shadow.
        it('renders a hovered sector with a single shadow', async () => {
            const series = await renderSeries(shadow);

            const leaf = series.rootNode!.children[0].children[0];
            deproxy(chart).ctx.highlightManager.updateHighlight(chart.id, leaf);
            await compare();
        });

        describe('box selection', () => {
            const wholeChart = { x: 0, y: 0, width: 10_000, height: 10_000 };
            const pickedIndices = (series: SunburstSeries) =>
                Array.from(series.pickNodesInBBox(wholeChart), (node) => node.datumIndex);

            it('yields sectors in datum order although they are drawn in depth order', async () => {
                const series = await renderSeries(shadow);

                const picked = pickedIndices(series);
                expect(picked).toHaveLength(7);
                expect(picked).toEqual([...picked].sort((a, b) => a - b));
            });

            it('keeps datum order after a keyed update adds sectors', async () => {
                const series = await renderSeries(shadow);

                const [{ children }] = data;
                const grown = [
                    { ...data[0], children: [{ name: 'C', children: [{ name: 'C1', size: 5 }] }, ...children] },
                ];
                await proxy.updateDelta({ data: grown });

                const picked = pickedIndices(series);
                expect(picked).toHaveLength(9);
                expect(picked).toEqual([...picked].sort((a, b) => a - b));
            });
        });
    });

    describe('box selection after updateDelta', () => {
        it('drag-selects sectors in getSelection() order after a keyed update removes a branch', async () => {
            const data = HIERARCHY_SHADOW_DATA;
            const events: AgSelectionChangeEvent<unknown, unknown>[] = [];
            const options: AgChartOptions = {
                data,
                series: [{ type: 'sunburst', labelKey: 'name', sizeKey: 'size' }],
                legend: { enabled: false },
                animation: { enabled: false },
                selection: { enabled: true, enableDrag: true },
                listeners: {
                    selectionChange: (event: AgSelectionChangeEvent<unknown, unknown>) => events.push(event),
                },
            };
            const proxy = await createEnterpriseChart(options);
            chart = deproxy(proxy);

            const [{ children }] = data;
            await proxy.updateDelta({ data: [{ ...data[0], children: children.slice(1) }] });
            await waitForChartStability(chart);

            const { x, y, width, height } = getSeriesRect(chart);
            await dragAction(
                { x: Math.ceil(x) + 2, y: Math.ceil(y) + 2 },
                { x: Math.floor(x + width) - 2, y: Math.floor(y + height) - 2 }
            )(chart);
            await waitForChartStability(chart);

            // Root, B, B1 and B2 remain.
            const selection = Array.from(proxy.getSelection());
            expect(selection).toHaveLength(4);
            expect(events).toHaveLength(1);
            expect(events[0].added.map((item) => item.itemId)).toEqual(selection.map((item) => item.itemId));
        });
    });

    // Initial load scales the whole sector group up from nothing; a data reshuffle instead SNAPS,
    // with every sector jumping to its new layout on the first frame (no per-sector tween).
    describe('animation -test page actions', () => {
        const frames = spyOnAnimationFrames();

        type OrgNode = { name: string; children: OrgNode[] };

        // `reversed` deep-reverses child order at every level, reshaping the layout without any sector
        // entering or leaving (a pure re-layout).
        const ORG_DATA: OrgNode[] = [
            {
                name: 'A',
                children: [
                    {
                        name: 'A1',
                        children: [
                            { name: 'A1a', children: [] },
                            { name: 'A1b', children: [] },
                        ],
                    },
                    { name: 'A2', children: [] },
                ],
            },
            {
                name: 'B',
                children: [
                    { name: 'B1', children: [] },
                    { name: 'B2', children: [] },
                    { name: 'B3', children: [] },
                ],
            },
        ];
        const reversed = (nodes: OrgNode[]): OrgNode[] =>
            [...nodes].reverse().map((n) => ({ ...n, children: reversed(n.children) }));

        const sunburstOptions = (data: OrgNode[] = ORG_DATA): AgChartOptions =>
            ({
                data,
                series: [{ type: 'sunburst', labelKey: 'name' }],
                animation: { enabled: true },
            }) as AgChartOptions;

        const SECTOR = /^series\[0\]\/sector\[/;
        const sectorEntries = (sample: SceneGeometrySample) => [...sample].filter(([key]) => SECTOR.test(key));

        // Nesting is checked via geometry rather than node keys, since a reshuffle re-points sampler keys at
        // reused instances. Depth-1 sectors (innerRadius ~ 0) sit on the invisible root and are exempt.
        const sectorsNestWithinParents: SceneFrameInvariant = {
            name: 'sub-sectors nest within a parent ring sector',
            check: (frame) => {
                const sectors = sectorEntries(frame)
                    .map(([, v]) => v)
                    .filter((s) => s.visible !== 0 && s.endAngle - s.startAngle > 1e-3);
                for (const child of sectors) {
                    if (child.innerRadius < 1) continue;
                    const parent = sectors.find(
                        (p) =>
                            Math.abs(p.outerRadius - child.innerRadius) < 1 &&
                            p.startAngle - 1e-3 <= child.startAngle &&
                            child.endAngle <= p.endAngle + 1e-3
                    );
                    if (parent == null) {
                        return `sector [${child.startAngle.toFixed(2)}, ${child.endAngle.toFixed(2)}] at innerRadius ${child.innerRadius.toFixed(1)} has no enclosing parent ring sector`;
                    }
                }
                return undefined;
            },
        };

        const layoutChanges = (before: SceneGeometrySample, after: SceneGeometrySample): number =>
            sectorEntries(before).filter(([key, b]) => {
                const a = after.get(key);
                return (
                    a != null && (Math.abs(a.startAngle - b.startAngle) > 1 || Math.abs(a.endAngle - b.endAngle) > 1)
                );
            }).length;

        // A hierarchy reshuffle snaps at frame 0 (surviving sectors jump to their new positions), so
        // capture with captureSnap rather than captureUpdate's before-anchored flow.
        const captureReshuffle = async (create: AgChartOptions, next: AgChartOptions) => {
            const proxy = await createEnterpriseChart(create);
            chart = deproxy(proxy);
            return frames.captureSnap(proxy, createSceneGeometrySampler(proxy), () =>
                proxy.update(prepareEnterpriseTestOptions(next))
            );
        };

        it('standalone: initial load scales the sector group up from nothing', async () => {
            const proxy = await createEnterpriseChart(sunburstOptions());
            chart = deproxy(proxy);
            const sample = createSceneGeometrySampler(proxy);
            const trajectory = await frames.captureAnimationFrames(proxy, sample);
            await frames.runToEnd(proxy);
            expect(sectorEntries(sample())).toHaveLength(10);

            // Only the scaling group moves; every sector's own geometry (and everything else) holds
            // constant, and the nesting invariant is honoured on every frame of the reveal.
            expectSceneTrajectory(
                trajectory,
                { 'series[0]/group[]': { scalingX: 'progresses', scalingY: 'progresses' } },
                { frameInvariants: [sectorsNestWithinParents] }
            );

            // scalingX must sweep monotonically from ~0 to 1, ruling out a no-op or straight-to-full-size reveal.
            const scalingX = trajectory.map((f) => f.get('series[0]/group[]')!.scalingX);
            expect(scalingX[0], 'scalingX at frame 0').toBeLessThanOrEqual(0.01);
            expect(scalingX.at(-1)!, 'scalingX at final frame').toBeCloseTo(1, 2);
            expectMonotonic(scalingX, 'increasing');
            expectProgresses(scalingX);
        });

        it('reshuffle: sectors snap to the new layout with no per-sector tween', async () => {
            const { before, trajectory, after } = await captureReshuffle(
                sunburstOptions(),
                sunburstOptions(reversed(ORG_DATA))
            );
            expect(sectorEntries(before)).toHaveLength(10);
            expect(sectorEntries(after)).toHaveLength(10);

            // No animation batch ran, so no node moved across the captured frames — and the nesting
            // invariant holds on every (already-settled) frame.
            expect(
                trajectory.phaseIntervals.every((interval) => interval.length === 0),
                'no animation phase ran'
            ).toBe(true);
            expectNoAnimation(trajectory);
            expectSceneTrajectory(trajectory, {}, { frameInvariants: [sectorsNestWithinParents] });

            // Frame 0 already equals the settled after-state, and the layout genuinely changed (not a vacuous pin).
            expectSceneSamplesMatch(trajectory[0], after);
            expect(layoutChanges(before, after), 'sectors whose angular span moved').toBeGreaterThan(4);
        });

        // After a reshuffle rebuilds the sector tree, highlighting a node from the new tree must bind
        // to that node's live geometry, not a stale sector left over from a recycled instance.
        const withHighlight = (data: OrgNode[]): AgChartOptions =>
            ({
                data,
                series: [{ type: 'sunburst', labelKey: 'name', highlight: { highlightedItem: { fill: 'lime' } } }],
                animation: { enabled: true },
            }) as AgChartOptions;
        const findSectorNode = (name: string): any => {
            const dfs = (node: any): any =>
                node?.datum?.name === name ? node : (node?.children ?? []).map(dfs).find(Boolean);
            return dfs(getHierarchyRootNode(chart));
        };
        // The highlighted and drawn sectors of the chart `renderSeries` created last.
        const highlightSector = (): any => getSeriesSelectionNodes(chart, 'highlightSelection')[0];
        const baseSectorFor = (node: any): any =>
            getSeriesSelectionNodes(chart, 'datumSelection').find((s: any) => s.datum === node);

        it('highlight through reshuffle: re-highlighting resolves the pointed node, not a stale sector', async () => {
            const proxy = await createEnterpriseChart(withHighlight(ORG_DATA));
            chart = deproxy(proxy);
            await waitForChartStability(chart);
            const highlightManager = deproxy(chart).ctx.highlightManager;

            highlightManager.updateHighlight(chart.id, findSectorNode('A2'));
            await waitForChartStability(chart);
            expect(highlightSector()?.datum?.datum?.name).toBe('A2');

            await proxy.update(prepareEnterpriseTestOptions(withHighlight(reversed(ORG_DATA))));
            await waitForChartStability(chart);

            const b1 = findSectorNode('B1');
            highlightManager.updateHighlight(chart.id, b1);
            await waitForChartStability(chart);
            const highlighted = highlightSector();
            expect(highlighted?.datum).toBe(b1);
            expect(highlighted?.fill).toBe('lime');
            const base = baseSectorFor(b1);
            expect(highlighted?.startAngle).toBeCloseTo(base.startAngle, 5);
            expect(highlighted?.endAngle).toBeCloseTo(base.endAngle, 5);
            expect(highlighted?.outerRadius).toBeCloseTo(base.outerRadius, 5);

            highlightManager.updateHighlight(chart.id);
            await waitForChartStability(chart);
            expect(getSeriesSelectionNodes(chart, 'highlightSelection')).toHaveLength(0);
        });

        it('sanity: reshuffle endpoints match static renders', async () => {
            // Bespoke: the prepared options are reused by the updates inside `expectAnimatedEndpointsMatchStatic`.
            const before = prepareEnterpriseTestOptions(sunburstOptions());
            const proxy = AgCharts.create(before);
            chart = deproxy(proxy);
            await expectAnimatedEndpointsMatchStatic(
                frames,
                () => ctx.snapshot(),
                proxy,
                before,
                prepareEnterpriseTestOptions(sunburstOptions(reversed(ORG_DATA)))
            );
        });
    });

    // AG-18282: innerRadiusRatio / innerRadiusSize carve a hole, innerCircle paints the centre.
    describe('inner circle', () => {
        const MULTI_ROOT_DATA = [
            {
                name: 'Fruits',
                children: [
                    { name: 'Banana', size: 10, change: 6 },
                    { name: 'Apple', size: 5, change: null },
                ],
            },
            {
                name: 'Vegetables',
                children: [
                    { name: 'Cucumber', size: 6, change: -2 },
                    { name: 'Carrot', size: 4 },
                ],
            },
        ];
        const SOLE_ROOT_DATA = [{ name: 'Produce', children: MULTI_ROOT_DATA }];
        const DEEP_DATA = [
            {
                name: 'Fruits',
                children: [
                    {
                        name: 'Citrus',
                        children: [
                            { name: 'Orange', children: [{ name: 'Navel', size: 4 }] },
                            { name: 'Lemon', children: [{ name: 'Meyer', size: 3 }] },
                        ],
                    },
                ],
            },
            {
                name: 'Vegetables',
                children: [{ name: 'Root', children: [{ name: 'Carrot', children: [{ name: 'Nantes', size: 5 }] }] }],
            },
        ];

        const UNSUITABLE_WARNING =
            'AG Charts - Options [series.innerCircle] and [series.innerLabels] have no effect unless either [series.innerRadiusRatio] or [series.innerRadiusSize] is set.';

        let proxy: any;
        let lastOptions: AgChartOptions;

        const renderSeries = async (seriesOptions: any = {}, data: any = MULTI_ROOT_DATA, chartOptions: any = {}) => {
            const options: AgChartOptions = {
                data,
                series: [{ type: 'sunburst', labelKey: 'name', sizeKey: 'size', ...seriesOptions }],
                animation: { enabled: false },
                ...chartOptions,
            };
            proxy = await createEnterpriseChart(options);
            // `lastOptions` keeps the prepared options, since the tests replay them through `proxy.update`.
            lastOptions = prepareEnterpriseTestOptions(options);
            chart = deproxy(proxy);
            return classCast(getSeriesAt(chart), SunburstSeries);
        };

        const replaceChart = async (...args: Parameters<typeof renderSeries>) => {
            chart.destroy();
            return renderSeries(...args);
        };

        const seriesRadius = () => Math.min(getSeriesRect(chart).width, getSeriesRect(chart).height) / 2;
        const maxDepthOf = (series: SunburstSeries) => series.maxDepth;
        // The sector nodes, circle and rings of the chart `renderSeries` created last.
        const sectorsOf = () => Array.from<any>(getSeriesGroup(chart, 'sectorGroup').children());
        const atDepth = (depth: number) => sectorsOf().filter((sector) => sector.datum?.depth === depth);

        const descendants = (node: any, out: any[] = []) => {
            if (typeof node?.children === 'function') {
                for (const child of node.children()) {
                    out.push(child);
                    descendants(child, out);
                }
            }
            return out;
        };
        // The painted centre: a full-sweep disc whose datum carries a radius and no depth, which
        // distinguishes it from a sole root node's depth-0 disc.
        const circleNodes = () =>
            descendants(getSeriesGroup(chart, 'scalingGroup')).filter(
                (node: any) =>
                    node.outerRadius != null &&
                    node.innerRadius === 0 &&
                    Math.abs(node.endAngle - node.startAngle - 2 * Math.PI) < 1e-6 &&
                    node.datum?.depth === undefined &&
                    node.datum?.radius != null
            );

        const nameTooltip = { renderer: ({ datum }: any) => datum.name };
        const hoverAt = async (series: SunburstSeries, radius: number, theta: number, settleDelay?: number) => {
            const { canvasX, canvasY } = Transformable.toCanvasPoint(
                series.contentGroup,
                radius * Math.cos(theta),
                radius * Math.sin(theta)
            );
            await hoverAction(canvasX, canvasY)(chart);
            await waitForChartStability(chart, settleDelay);
        };
        const tooltip = () => document.querySelector('.ag-charts-tooltip');
        const tooltipShown = () => tooltip()?.hasAttribute('data-presented-as-popover') === true;

        it('creates no inner-circle node when the options are unset', async () => {
            await renderSeries();

            expect(circleNodes()).toHaveLength(0);
            expect(atDepth(0)[0].innerRadius).toBe(0);
            expectWarningsCalls().toEqual([]);
        });

        it('carves a hole from innerRadiusRatio and spaces every level evenly', async () => {
            const series = await renderSeries({ innerRadiusRatio: 0.3 });

            const radius = seriesRadius();
            const hole = radius * 0.3;
            const maxDepth = maxDepthOf(series);
            const radiusScale = (radius - hole) / (maxDepth + 1);

            expect(atDepth(0)[0].innerRadius).toBeCloseTo(hole, 5);
            for (let depth = 0; depth <= maxDepth; depth += 1) {
                const ring = atDepth(depth);
                expect(ring.length).toBeGreaterThan(0);
                for (const sector of ring) {
                    expect(sector.innerRadius).toBeCloseTo(hole + depth * radiusScale, 5);
                    expect(sector.outerRadius).toBeCloseTo(hole + (depth + 1) * radiusScale, 5);
                }
            }
            expectWarningsCalls().toEqual([]);
        });

        it('keeps the hole independent of maxDepth', async () => {
            const shallow = await renderSeries({ innerRadiusRatio: 0.25 });
            expect(maxDepthOf(shallow)).toBe(1);
            const shallowInnerRadius = atDepth(0)[0].innerRadius;
            expect(shallowInnerRadius).toBeCloseTo(seriesRadius() * 0.25, 5);

            const deep = await replaceChart({ innerRadiusRatio: 0.25 }, DEEP_DATA);
            expect(maxDepthOf(deep)).toBe(3);
            expect(atDepth(0)[0].innerRadius).toBeCloseTo(shallowInnerRadius, 5);
            expectWarningsCalls().toEqual([]);
        });

        it.each([
            { label: 'size alone', options: { innerRadiusSize: 40 }, hole: (_radius: number): number => 40 },
            {
                label: 'ratio and size combined',
                options: { innerRadiusRatio: 0.2, innerRadiusSize: 30 },
                hole: (radius: number): number => radius * 0.2 + 30,
            },
        ])('carves the hole from $label', async ({ options, hole }) => {
            await renderSeries(options);

            expect(atDepth(0)[0].innerRadius).toBeCloseTo(hole(seriesRadius()), 5);
            expectWarningsCalls().toEqual([]);
        });

        it('leaves the geometry untouched when innerCircle is set without a radius option', async () => {
            await renderSeries({ innerCircle: { fill: 'red' } });

            expect(atDepth(0)[0].innerRadius).toBe(0);
            expect(circleNodes()).toHaveLength(0);
            expectWarningsCalls().toEqual([[UNSUITABLE_WARNING]]);
        });

        it('paints the circle with innerCircle.fill rather than a scale-derived colour', async () => {
            await renderSeries({
                colorKey: 'change',
                colorScale: { fills: [{ color: 'blue' }, { color: 'yellow' }], missingDataFill: '#cccccc' },
                innerRadiusRatio: 0.35,
                innerCircle: { fill: 'red' },
            });

            const [circle] = circleNodes();
            expect(circle).toBeDefined();
            expect(circle.fill).toBe('red');
            expect(circle.outerRadius).toBeCloseTo(seriesRadius() * 0.35, 5);
            expectWarningsCalls().toEqual([]);
        });

        it('shows no tooltip inside the hole with an exact tooltip range', async () => {
            const series = await renderSeries(
                { innerRadiusRatio: 0.5, innerCircle: { fill: 'red' }, tooltip: nameTooltip },
                MULTI_ROOT_DATA,
                { tooltip: { range: 'exact' as InteractionRange } }
            );

            const hole = seriesRadius() * 0.5;
            for (const [index, fraction] of [0, 0.25, 0.5, 0.9].entries()) {
                await hoverAt(series, hole * fraction, (index * Math.PI) / 2, MIN_TOOLTIP_HIDE_DELAY);
                expect(tooltipShown(), `hole fraction ${fraction}`).toBe(false);
            }
            expectWarningsCalls().toEqual([]);
        });

        // With a 'nearest' range the hole is still within reach of the surrounding sectors, so a
        // tooltip does appear - what must never happen is the painted circle itself being picked.
        it('never resolves the painted circle as the nearest datum', async () => {
            const series = await renderSeries(
                { innerRadiusRatio: 0.5, innerCircle: { fill: 'red' }, tooltip: nameTooltip },
                MULTI_ROOT_DATA,
                { tooltip: { range: 'nearest' as InteractionRange } }
            );

            const hole = seriesRadius() * 0.5;
            const names = MULTI_ROOT_DATA.flatMap((root) => [root.name, ...root.children.map((c) => c.name)]);
            let tooltips = 0;
            for (const [index, fraction] of [0, 0.25, 0.5, 0.9].entries()) {
                await hoverAt(series, hole * fraction, (index * Math.PI) / 2);
                const text = tooltipShown() ? tooltip()?.textContent : undefined;
                if (text != null) {
                    tooltips += 1;
                    expect(names, `hole fraction ${fraction}`).toContain(text);
                }
            }
            expect(tooltips, 'hovers inside the hole that tooltipped').toBeGreaterThan(0);
            expectWarningsCalls().toEqual([]);
        });

        it('never invokes itemStyler for the inner circle', async () => {
            const itemStyler = vi.fn((_params: { datum?: unknown }) => ({}));
            await renderSeries({
                innerRadiusRatio: 0.4,
                innerCircle: { fill: 'red' },
                itemStyler,
            });

            expect(circleNodes()).toHaveLength(1);
            // The set of datums the styler saw is exactly the sector datums - the circle's
            // `{ radius }` datum never reaches it.
            const styledData = new Set(itemStyler.mock.calls.map(([params]) => params.datum));
            const sectorData = new Set(
                sectorsOf()
                    .map((sector) => sector.datum?.datum)
                    .filter((datum) => datum != null)
            );
            expect(styledData).toEqual(sectorData);
            expect([...styledData].some((datum: any) => datum?.radius != null)).toBe(false);
            expectWarningsCalls().toEqual([]);
        });

        it('parents the inner circle inside the scaling group with pointer events disabled', async () => {
            await renderSeries({ innerRadiusRatio: 0.3, innerCircle: { fill: 'red' } });

            const [circle] = circleNodes();
            expect(circle).toBeDefined();
            expect(circle.parentNode.pointerEvents).toBe(PointerEvents.None);

            let ancestor = circle.parentNode;
            const scalingGroup = getSeriesGroup(chart, 'scalingGroup');
            while (ancestor != null && ancestor !== scalingGroup) {
                ancestor = ancestor.parentNode;
            }
            expect(ancestor).toBe(scalingGroup);
            expectWarningsCalls().toEqual([]);
        });

        // AG-18283: a sole 100% root node is not a centre. Without an inner-radius option the series
        // renders exactly as it did before innerCircle/innerLabels existed, and the options warn.
        it('leaves a sole 100% root node exactly as it renders without the centre options', async () => {
            const itemStyler = vi.fn((_params: { datum?: unknown }) => ({}));
            const control = await renderSeries({ itemStyler, tooltip: nameTooltip }, SOLE_ROOT_DATA);
            const radiusScale = seriesRadius() / (maxDepthOf(control) + 1);
            const controlRoot = atDepth(0)[0];
            const controlGeometry = { inner: controlRoot.innerRadius, outer: controlRoot.outerRadius };
            // The first hover after a chart is created never tooltips, so both charts get the same
            // warm-up hover on an outer sector before the root sector is compared.
            await hoverAt(control, radiusScale * 1.5, 0);
            await hoverAt(control, radiusScale * 0.5, 0);
            const rootTooltipWithoutCircle = tooltipShown();
            expect(rootTooltipWithoutCircle, 'sole-root sector tooltips without the circle').toBe(true);
            expect(itemStyler).toHaveBeenCalled();
            expectWarningsCalls().toEqual([]);

            itemStyler.mockClear();
            const series = await replaceChart(
                {
                    innerCircle: { fill: 'red' },
                    innerLabels: [{ text: 'Total', fontSize: 14 }],
                    itemStyler,
                    tooltip: nameTooltip,
                },
                SOLE_ROOT_DATA
            );

            expect(series.resolveCentreCircle()).toBeNull();
            expect(circleNodes()).toHaveLength(0);
            expect(series.innerLabelsSelection.nodes()).toHaveLength(0);

            const root = atDepth(0)[0];
            expect(root.innerRadius).toBe(controlGeometry.inner);
            expect(root.outerRadius).toBeCloseTo(controlGeometry.outer, 5);
            expect(root.outerRadius).toBeCloseTo(radiusScale, 5);

            await hoverAt(series, radiusScale * 1.5, 0);
            expect(tooltipShown(), 'a sector outside the centre still tooltips').toBe(true);
            await hoverAt(series, radiusScale * 0.5, 0);
            expect(tooltipShown()).toBe(rootTooltipWithoutCircle);

            const styledData = new Set(itemStyler.mock.calls.map(([params]) => params.datum));
            expect(styledData.has(SOLE_ROOT_DATA[0])).toBe(true);
            expect([...styledData].some((datum: any) => datum?.radius != null)).toBe(false);
            expectWarningsCalls().toEqual([[UNSUITABLE_WARNING]]);
        });

        it('warns exactly once when innerCircle has no centre to paint, even once innerLabels join it', async () => {
            await renderSeries({ innerCircle: { fill: 'red' } });
            expectWarningsCalls().toEqual([[UNSUITABLE_WARNING]]);

            // `expectWarningsCalls` clears the buffer, so an empty second read means the warning
            // did not repeat across the update.
            await proxy.update({ ...lastOptions, data: [...MULTI_ROOT_DATA].reverse() });
            await waitForChartStability(chart);
            expectWarningsCalls().toEqual([]);

            // Adding innerLabels on top via a further update must not add a second warning - both
            // options share one message, so the chart has warned exactly once across its lifetime.
            await proxy.update({
                ...lastOptions,
                // `series` is a union of every series options type; narrow it to spread sunburst options.
                series: [{ ...(lastOptions.series![0] as AgSunburstSeriesOptions), innerLabels: [{ text: 'Total' }] }],
            });
            await waitForChartStability(chart);
            expectWarningsCalls().toEqual([]);
        });

        // AG-9835: the warning reports an unset option, not a hole that happens to come out empty -
        // a series that asks for no hole has been configured, so it renders one and stays silent.
        it('stays silent when an inner-radius option is set but carves no hole', async () => {
            const zeroRatio = await renderSeries({ innerRadiusRatio: 0, innerCircle: { fill: 'red' } });
            expect(zeroRatio.resolveCentreCircle()).toBeNull();
            expect(getEnterpriseSelectionNodes(chart, 'innerCircleSelection')).toHaveLength(0);
            expectWarningsCalls().toEqual([]);
        });

        // AG-9835: innerRadiusSize is uncapped, unlike Donut's innerRadiusOffset - a size that
        // reaches the series radius leaves the sectors no room, so the chart renders empty rather
        // than snapping back to a full sunburst.
        it('renders nothing when innerRadiusSize exceeds the series radius', async () => {
            await renderSeries();
            const oversized = await replaceChart({
                innerRadiusSize: seriesRadius() * 2,
                innerCircle: { fill: 'red' },
                innerLabels: [{ text: 'Total' }],
            });

            expect(oversized.resolveCentreCircle()).toBeNull();
            expect(getEnterpriseSelectionNodes(chart, 'innerCircleSelection')).toHaveLength(0);
            const maxDepth = maxDepthOf(oversized);
            for (let depth = 0; depth <= maxDepth; depth += 1) {
                const ring = atDepth(depth);
                expect(ring.length).toBeGreaterThan(0);
                for (const sector of ring) {
                    expect(sector.outerRadius).toBeLessThanOrEqual(sector.innerRadius);
                }
            }
            expectWarningsCalls().toEqual([]);
        });

        it('rejects an innerRadiusSize of zero or less', async () => {
            await renderSeries({ innerRadiusSize: 0, innerCircle: { fill: 'red' } });

            expectWarningsCalls().toContainEqual([
                'AG Charts - Option `series[0].innerRadiusSize` cannot be set to `0`; expecting a number greater than 0, ignoring.',
            ]);
        });

        it('lays a sole root label inside its annulus once a hole is carved', async () => {
            const series = await renderSeries({ innerRadiusRatio: 0.4 }, SOLE_ROOT_DATA);

            const radius = seriesRadius();
            const hole = radius * 0.4;
            const radiusScale = (radius - hole) / (maxDepthOf(series) + 1);

            const rootLabel = series.rootNode!.children[0].label!;
            expect(rootLabel).toBeDefined();
            expect(rootLabel.radius).toBeGreaterThanOrEqual(hole);
            expect(rootLabel.radius).toBeLessThanOrEqual(hole + radiusScale);
            expectWarningsCalls().toEqual([]);
        });

        it('resolves the centre circle only for a carved hole', async () => {
            const holed = await renderSeries({ innerRadiusRatio: 0.3 });
            expect(holed.resolveCentreCircle()?.radius).toBeCloseTo(seriesRadius() * 0.3, 5);

            const sized = await replaceChart({ innerRadiusSize: 20 });
            expect(sized.resolveCentreCircle()?.radius).toBeCloseTo(20, 5);

            // A ratio of zero is "supplied" but carves nothing, so it resolves no centre either.
            const zeroRatio = await replaceChart({ innerRadiusRatio: 0 });
            expect(zeroRatio.resolveCentreCircle()).toBeNull();

            const soleRoot = await replaceChart({}, SOLE_ROOT_DATA);
            expect(soleRoot.resolveCentreCircle()).toBeNull();

            const neither = await replaceChart();
            expect(neither.resolveCentreCircle()).toBeNull();
            expectWarningsCalls().toEqual([]);
        });

        it('warns when innerCircle is supplied without a fill on the series option', async () => {
            await renderSeries({ innerRadiusRatio: 0.3, innerCircle: { fillOpacity: 0.5 } });
            expectWarningsCalls().toContainEqual([
                'AG Charts - Option `series[0].innerCircle.fill` is required and has not been provided; expecting a supported color string (hex, rgb(), hsl(), oklch() or a CSS color name), a color object or a color ref and where a color ref with [onto] or [ontoColor] must also have [mix], ignoring.',
            ]);
        });

        // AG-18283: innerLabels stack text inside the same centre circle innerCircle paints into.
        describe('inner labels', () => {
            const innerLabelGeometry = (series: SunburstSeries) =>
                series.innerLabelsSelection.nodes().map((node) => {
                    const bbox = node.getBBox();
                    return { y: node.y, visible: node.visible, width: bbox.width, height: bbox.height };
                });

            const rootPrimaryLabelText = (): TransformableText | undefined => {
                let group: Group<{ depth: number }> | undefined;
                for (const candidate of getSeriesSelectionNodes<Group<{ depth: number }>>(chart, 'labelSelection')) {
                    if (candidate.datum?.depth === 0) group = candidate;
                }
                if (group == null) return undefined;
                return Selection.selectByClass(group, TransformableText).find((text) => text.tag === 0);
            };

            it('creates one node per innerLabels entry, each carrying its own font styling', async () => {
                const series = await renderSeries({
                    innerRadiusRatio: 0.4,
                    innerLabels: [
                        { text: 'Total', fontSize: 20, fontWeight: 'bold', color: 'red' },
                        { text: '100', fontSize: 12, fontWeight: 'normal', color: 'blue' },
                    ],
                });

                const nodes = series.innerLabelsSelection.nodes();
                expect(nodes).toHaveLength(2);
                expect(nodes[0].fontSize).toBe(20);
                expect(nodes[0].fontWeight).toBe('bold');
                expect(nodes[0].fill).toBe('red');
                expect(nodes[1].fontSize).toBe(12);
                expect(nodes[1].fontWeight).toBe('normal');
                expect(nodes[1].fill).toBe('blue');
                expectWarningsCalls().toEqual([]);
            });

            it("stacks inner labels using each entry's own spacing, anchored symmetrically about the centre", async () => {
                const withSpacing = (spacing0: number, spacing1: number) => ({
                    ...lastOptions,
                    series: [
                        {
                            // `series` is a union of every series options type; narrow it to spread sunburst options.
                            ...(lastOptions.series![0] as AgSunburstSeriesOptions),
                            innerLabels: [
                                { text: 'Total', fontSize: 16, spacing: spacing0 },
                                { text: '100', fontSize: 12, spacing: spacing1 },
                            ],
                        },
                    ],
                });

                const series = await renderSeries({
                    innerRadiusRatio: 0.4,
                    innerLabels: [
                        { text: 'Total', fontSize: 16, spacing: 4 },
                        { text: '100', fontSize: 12, spacing: 4 },
                    ],
                });

                const g0 = innerLabelGeometry(series);
                expect(g0[0].y - g0[0].height).toBeCloseTo(-g0.at(-1)!.y, 5);
                const gap0 = g0[1].y - g0[0].y;
                expect(gap0).toBeCloseTo(g0[1].height + 4 + 4, 5);

                await proxy.update(withSpacing(10, 4));
                await waitForChartStability(chart);
                const g1 = innerLabelGeometry(series);
                expect(g1[1].y - g1[0].y).toBeCloseTo(gap0 + 6, 5);
                expect(g1[0].y - g1[0].height).toBeCloseTo(-g1.at(-1)!.y, 5);

                await proxy.update(withSpacing(10, 10));
                await waitForChartStability(chart);
                const g2 = innerLabelGeometry(series);
                expect(g2[1].y - g2[0].y).toBeCloseTo(gap0 + 12, 5);
                expect(g2[0].y - g2[0].height).toBeCloseTo(-g2.at(-1)!.y, 5);
                expectWarningsCalls().toEqual([]);
            });

            // AG-9835: the stack is anchored by each line's box bottom, so the nodes must measure and
            // paint from that edge - with the default `alphabetic` baseline every line rendered a
            // descent below the centre. 1px of tolerance: the boxes come from text measurement under
            // the canvas mock, while the defect being caught is a whole descent at 48px type.
            it('centres a single inner label on the centre of the hole', async () => {
                const series = await renderSeries({
                    innerRadiusRatio: 0.6,
                    innerLabels: [{ text: 'Total', fontSize: 48 }],
                });

                const [node] = series.innerLabelsSelection.nodes();
                expect(node.visible).toBe(true);
                const bbox = node.getBBox();
                expect(Math.abs(bbox.y + bbox.height / 2)).toBeLessThan(1);
            });

            it('centres a two-line inner label stack on the centre of the hole, spacing intact', async () => {
                const spacing = 6;
                const series = await renderSeries({
                    innerRadiusRatio: 0.6,
                    innerLabels: [
                        { text: 'Total', fontSize: 24, spacing },
                        { text: '100', fontSize: 18, spacing },
                    ],
                });

                const boxes = series.innerLabelsSelection.nodes().map((node) => node.getBBox());
                expect(boxes).toHaveLength(2);
                const top = Math.min(...boxes.map((bbox) => bbox.y));
                const bottom = Math.max(...boxes.map((bbox) => bbox.y + bbox.height));
                expect(Math.abs((top + bottom) / 2)).toBeLessThan(1);
                expect(boxes[1].y - (boxes[0].y + boxes[0].height)).toBeCloseTo(spacing * 2, 5);
            });

            it('hides every inner label together when the stack cannot fit the hole, and shows them all when it can', async () => {
                const cramped = await renderSeries({
                    innerRadiusRatio: 0.06,
                    innerLabels: [
                        { text: 'A dramatically long inner label string that will never fit', fontSize: 40 },
                        { text: 'Second line also far too long', fontSize: 40 },
                    ],
                });
                const crampedNodes = innerLabelGeometry(cramped);
                expect(crampedNodes.length).toBeGreaterThan(0);
                expect(crampedNodes.every((node) => node.visible === false)).toBe(true);
                expect(crampedNodes[0].width).toBeGreaterThan(seriesRadius() * 0.06 * Math.SQRT2);

                const comfortable = await replaceChart({
                    innerRadiusRatio: 0.4,
                    innerLabels: [
                        { text: 'Total', fontSize: 14 },
                        { text: '100', fontSize: 12 },
                    ],
                });
                const comfortableNodes = innerLabelGeometry(comfortable);
                expect(comfortableNodes.length).toBeGreaterThan(0);
                expect(comfortableNodes.every((node) => node.visible === true)).toBe(true);
                expectWarningsCalls().toEqual([]);
            });

            // AG-18283: there is no precedence to arbitrate. A sole root's centre label keeps the
            // centre because innerLabels never render without a hole; with a hole carved, depth 0 is
            // an annulus whose label sits outside the hole, so the two can never collide.
            it('never displaces the sole-root centre label, and coexists with it once a hole is carved', async () => {
                await renderSeries({ secondaryLabelKey: 'change' }, SOLE_ROOT_DATA);
                expect(rootPrimaryLabelText()?.visible).toBe(true);
                expectWarningsCalls().toEqual([]);

                const withInnerLabels = await replaceChart(
                    { secondaryLabelKey: 'change', innerLabels: [{ text: 'Total', fontSize: 14 }] },
                    SOLE_ROOT_DATA
                );
                expect(rootPrimaryLabelText()?.visible).toBe(true);
                expect(withInnerLabels.innerLabelsSelection.nodes()).toHaveLength(0);
                expectWarningsCalls().toEqual([[UNSUITABLE_WARNING]]);

                const holed = await replaceChart(
                    {
                        secondaryLabelKey: 'change',
                        innerRadiusRatio: 0.4,
                        innerLabels: [{ text: 'Total', fontSize: 14 }],
                    },
                    SOLE_ROOT_DATA
                );
                const holedRootLabel = rootPrimaryLabelText();
                expect(holedRootLabel?.visible).toBe(true);
                expect(holed.innerLabelsSelection.nodes()[0].visible).toBe(true);
                // The root label is laid out in its annulus, never at dead centre with the stack.
                const rootLabelDistance = Math.hypot(holedRootLabel!.translationX, holedRootLabel!.translationY);
                expect(rootLabelDistance).toBeGreaterThan(seriesRadius() * 0.4 - 1e-6);
                expectWarningsCalls().toEqual([]);
            });

            it('excludes the inner labels group and every node from pointer events', async () => {
                const series = await renderSeries({
                    innerRadiusRatio: 0.4,
                    innerLabels: [{ text: 'Total', fontSize: 16 }],
                });

                expect(getSeriesGroup(chart, 'innerLabelsGroup').pointerEvents).toBe(PointerEvents.None);
                for (const node of series.innerLabelsSelection.nodes()) {
                    expect(node.pointerEvents).toBe(PointerEvents.None);
                }
                expectWarningsCalls().toEqual([]);
            });

            it('never invokes itemStyler for an inner label', async () => {
                const itemStyler = vi.fn((_params: { datum?: unknown }) => ({}));
                await renderSeries({
                    innerRadiusRatio: 0.4,
                    innerLabels: [{ text: 'Total', fontSize: 16 }],
                    itemStyler,
                });

                const styledData = new Set(itemStyler.mock.calls.map(([params]) => params.datum));
                const sectorData = new Set(
                    sectorsOf()
                        .map((sector) => sector.datum?.datum)
                        .filter((datum) => datum != null)
                );
                expect(styledData).toEqual(sectorData);
                expectWarningsCalls().toEqual([]);
            });

            it('shows no tooltip inside the hole with an exact tooltip range', async () => {
                const series = await renderSeries(
                    {
                        innerRadiusRatio: 0.4,
                        innerLabels: [{ text: 'Total', fontSize: 16 }],
                        tooltip: nameTooltip,
                    },
                    MULTI_ROOT_DATA,
                    { tooltip: { range: 'exact' as InteractionRange } }
                );

                const hole = seriesRadius() * 0.4;
                for (const [index, fraction] of [0, 0.25, 0.5, 0.9].entries()) {
                    await hoverAt(series, hole * fraction, (index * Math.PI) / 2, MIN_TOOLTIP_HIDE_DELAY);
                    expect(tooltipShown(), `hole fraction ${fraction}`).toBe(false);
                }
                expectWarningsCalls().toEqual([]);
            });

            it('resolves only a sector as the nearest datum inside the hole, never an inner label', async () => {
                const innerLabelTexts = ['Total', '100'];
                const series = await renderSeries(
                    {
                        innerRadiusRatio: 0.4,
                        innerLabels: innerLabelTexts.map((text) => ({ text, fontSize: 16 })),
                        tooltip: nameTooltip,
                    },
                    MULTI_ROOT_DATA,
                    { tooltip: { range: 'nearest' as InteractionRange } }
                );

                const hole = seriesRadius() * 0.4;
                const names = MULTI_ROOT_DATA.flatMap((root) => [root.name, ...root.children.map((c) => c.name)]);
                let tooltips = 0;
                for (const [index, fraction] of [0, 0.25, 0.5, 0.9].entries()) {
                    await hoverAt(series, hole * fraction, (index * Math.PI) / 2);
                    const text = tooltipShown() ? tooltip()?.textContent : undefined;
                    if (text != null) {
                        tooltips += 1;
                        expect(names, `hole fraction ${fraction}`).toContain(text);
                        expect(innerLabelTexts).not.toContain(text);
                    }
                }
                expect(tooltips, 'hovers inside the hole that tooltipped').toBeGreaterThan(0);
                expectWarningsCalls().toEqual([]);
            });

            it('warns exactly once when innerLabels alone has no centre to render into', async () => {
                await renderSeries({ innerLabels: [{ text: 'Total', fontSize: 14 }] });
                expectWarningsCalls().toEqual([[UNSUITABLE_WARNING]]);
            });

            it('accepts an innerLabels text segments array without warnings and still rejects a malformed segment', async () => {
                await renderSeries({
                    innerRadiusRatio: 0.4,
                    innerLabels: [
                        {
                            text: [
                                { text: 'Total ' },
                                { text: '100', fontSize: 20, color: 'red', verticalAlign: 'middle' },
                            ],
                            fontSize: 14,
                        },
                    ],
                });
                expectWarningsCalls().toEqual([]);

                await proxy.update({
                    ...lastOptions,
                    series: [
                        {
                            // `series` is a union of every series options type; narrow it to spread sunburst options.
                            ...(lastOptions.series![0] as AgSunburstSeriesOptions),
                            // A segment the series cannot render, to check it is ignored with a warning.
                            innerLabels: [{ text: [{ type: 'image', width: 10, height: 10 } as never] }],
                        },
                    ],
                });
                await waitForChartStability(chart);

                expectWarningsCalls().toMatchInlineSnapshot(`
                  [
                    [
                      "AG Charts - Option \`series[0].innerLabels[0].text\` cannot be set to \`[{"type":"image","width":10,"height":10}]\`; expecting a string, a number or bigint, a date or text or image segments array, ignoring.",
                    ],
                  ]
                `);
            });

            it('leaves the inner-labels selection and group empty when innerLabels is unset or an explicit empty array', async () => {
                const unset = await renderSeries({ innerRadiusRatio: 0.4 });
                expect(unset.innerLabelsSelection.nodes()).toHaveLength(0);
                expect(Array.from(getSeriesGroup(chart, 'innerLabelsGroup').children())).toHaveLength(0);
                expectWarningsCalls().toEqual([]);

                const empty = await replaceChart({ innerRadiusRatio: 0.4, innerLabels: [] });
                expect(empty.innerLabelsSelection.nodes()).toHaveLength(0);
                expect(Array.from(getSeriesGroup(chart, 'innerLabelsGroup').children())).toHaveLength(0);
                expectWarningsCalls().toEqual([]);
            });

            it('renders inner labels using theme defaults when no font options are set at all', async () => {
                const series = await renderSeries({ innerRadiusRatio: 0.4, innerLabels: [{ text: 'Total' }] });

                const [node] = series.innerLabelsSelection.nodes();
                expect(node.fill).toBeDefined();
                expect(node.fontSize).toBeGreaterThan(0);
                expect(node.visible).toBe(true);
                const bbox = node.getBBox();
                expect(bbox.width).toBeGreaterThan(0);
                expect(bbox.height).toBeGreaterThan(0);
                expectWarningsCalls().toEqual([]);
            });

            it('leaves innerLabels absent so no theme default can populate it', async () => {
                const series = await renderSeries();
                expect(getSeriesOptions<{ innerLabels?: unknown[] }>(chart).innerLabels).toBeUndefined();
                expect(series.innerLabelsSelection.nodes()).toHaveLength(0);
                expectWarningsCalls().toEqual([]);
            });
        });
    });

    describe('AG-18209 gap', () => {
        const gap = 8;
        const renderSectors = async (data: object[]) => {
            chart = deproxy(
                await createEnterpriseChart({
                    data,
                    series: [{ type: 'sunburst', labelKey: 'name', sizeKey: 'size', gap, strokeWidth: 0 }],
                    animation: { enabled: false },
                })
            );
            const sectors = getSeriesSelectionNodes<Sector<{ datum?: { name: string } }>>(chart, 'datumSelection');
            return (name: string) => sectors.find((s) => s.datum?.datum?.name === name)!;
        };

        it('separates every ring from the next, leaving only the outermost ring at full radius', async () => {
            const sector = await renderSectors([
                { name: 'Branch', children: [{ name: 'Leaf', size: 10, children: [{ name: 'Empty', size: 0 }] }] },
                { name: 'Root leaf', size: 6 },
                { name: 'Own-size parent', size: 5, children: [{ name: 'Tiny child', size: 0.0001 }] },
            ]);
            const arcInsets = (name: string) => [sector(name).innerEdgeInset, sector(name).outerEdgeInset];

            expect(arcInsets('Branch')).toEqual([0, gap / 2]);
            expect(arcInsets('Root leaf')).toEqual([0, gap / 2]);
            expect(arcInsets('Own-size parent')).toEqual([0, gap / 2]);
            expect(arcInsets('Leaf')).toEqual([gap / 2, 0]);
            expect(sector('Tiny child').path.isEmpty()).toBe(true);
            expect(sector('Root leaf').radialEdgeInset).toBe(gap / 2);
        });

        const longLabel = 'N0 has a label too long for its wedge';
        it.each([
            {
                wedge: 'narrower than a half turn',
                gap: 16,
                sizes: Array.from({ length: 30 }, () => 1),
                text: longLabel,
                fontSize: undefined,
                placement: 'perpendicular',
            },
            { wedge: 'of a half turn', gap: 20, sizes: [1, 1], text: 'W', fontSize: 280, placement: 'perpendicular' },
            { wedge: 'of a half turn', gap: 20, sizes: [1, 1], text: 'Word', fontSize: 200, placement: 'parallel' },
            {
                wedge: 'of a half turn under a wide gap',
                gap: 240,
                sizes: [1, 1],
                text: 'W',
                fontSize: 10,
                placement: 'parallel',
            },
            {
                wedge: 'wider than a half turn',
                gap: 20,
                sizes: [3, 1],
                text: 'W',
                fontSize: 240,
                placement: 'perpendicular',
            },
        ])(
            'fits $placement labels in a wedge $wedge inside its drawn edges',
            async ({ gap: wedgeGap, sizes, text: label, fontSize, placement }) => {
                chart = deproxy(
                    await createEnterpriseChart({
                        data: sizes.map((size, i) => ({ name: i === 0 ? label : `N${i}${longLabel.slice(2)}`, size })),
                        series: [
                            {
                                type: 'sunburst',
                                labelKey: 'name',
                                sizeKey: 'size',
                                gap: wedgeGap,
                                itemPadding: 0,
                                strokeWidth: 0,
                                label: { fontSize },
                            },
                        ],
                        animation: { enabled: false },
                    })
                );
                const isFirst = (node: { datum?: { datum?: { name: string } } }) => node.datum?.datum?.name === label;
                const wedge = getSeriesSelectionNodes<Sector<{ datum?: { name: string } }>>(
                    chart,
                    'datumSelection'
                ).find(isFirst)!;
                const group = getSeriesSelectionNodes<Group<{ datum?: { name: string } }>>(
                    chart,
                    'labelSelection'
                ).find(isFirst)!;
                const text = Selection.selectByClass(group, TransformableText).find((node) => node.tag === 0)!;
                expect(text.visible).toBe(true);

                const toCanvas = (x: number, y: number) => Transformable.toCanvasPoint(wedge, x, y);
                const centre = toCanvas(wedge.centerX, wedge.centerY);
                const direction = (angle: number) => {
                    const { canvasX, canvasY } = toCanvas(
                        wedge.centerX + Math.cos(angle),
                        wedge.centerY + Math.sin(angle)
                    );
                    return { x: canvasX - centre.canvasX, y: canvasY - centre.canvasY };
                };
                const sweep = wedge.endAngle - wedge.startAngle;
                const start = direction(wedge.startAngle);
                const end = direction(wedge.endAngle);
                const bisector = direction(wedge.startAngle + sweep / 2);
                expect(Math.abs(Math.sin(text.rotation - Math.atan2(bisector.y, bisector.x)))).toBeCloseTo(
                    placement === 'parallel' ? 1 : 0
                );

                for (const { canvasX, canvasY } of canvasCorners(text)) {
                    const dx = canvasX - centre.canvasX;
                    const dy = canvasY - centre.canvasY;
                    // Square to each straight edge, positive inside; from half a turn up the cut-out lies behind the centre.
                    const clearance =
                        sweep < Math.PI
                            ? Math.min(start.x * dy - start.y * dx, end.y * dx - end.x * dy)
                            : bisector.x * dx + bisector.y * dy;
                    expect(clearance).toBeGreaterThanOrEqual(wedgeGap / 2 - 1e-6);
                    expect(Math.hypot(dx, dy)).toBeLessThanOrEqual(wedge.outerRadius + 1e-6);
                }
            }
        );

        it('gives no side gap to a sector that fills its ring alone', async () => {
            const sector = await renderSectors([
                {
                    name: 'Only',
                    children: [
                        { name: 'First', size: 1 },
                        { name: 'Second', size: 1 },
                    ],
                },
            ]);

            expect(sector('Only').radialEdgeInset).toBe(0);
            expect(sector('First').radialEdgeInset).toBe(gap / 2);
        });
    });
});

describeSeriesConformance(ENTERPRISE_SERIES_FIXTURES.sunburst, AgCharts);
