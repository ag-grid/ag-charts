import { afterEach, describe, expect, it, vi } from 'vitest';

import { AgCharts } from 'ag-charts-community';
import type {
    AgCartesianChartOptions,
    AgChartOptions,
    AgPolarChartOptions,
    InteractionRange,
} from 'ag-charts-community';
import {
    type Chart,
    MIN_TOOLTIP_HIDE_DELAY,
    assertTooltipPresentForAll,
    clickAction,
    compareImageSnapshot,
    deproxy,
    describeSeriesConformance,
    expectPixelIdenticalAcrossUpdate,
    expectWarningMessages,
    expectWarningsCalls,
    getSeriesAggregationInternals,
    getSeriesSelectionNodes,
    hoverAction,
    resetMockConsole,
    setupMockCanvas,
    setupMockConsole,
    waitForChartStability,
} from 'ag-charts-community-test';
import { type Shape, Transformable } from 'ag-charts-core';

import { ENTERPRISE_SERIES_FIXTURES } from '../../test/conformance/enterpriseSeriesFixtures';
import { createEnterpriseChart, itemNodes } from '../../test/utils';
import { ukRoadData } from '../map-test/ukRoadData';
import ukRoadTopology from '../map-test/ukRoadTopology.json';
import type { MapLineSeries } from './mapLineSeries';

const SIMPLIFIED_EXAMPLE: AgChartOptions = {
    data: ukRoadData,
    topology: ukRoadTopology,
    series: [
        {
            type: 'map-line',
            idKey: 'name',
        },
    ],
};

const HEATMAP_EXAMPLE: AgChartOptions = {
    ...SIMPLIFIED_EXAMPLE,
    series: [
        {
            type: 'map-line',
            idKey: 'name',
            colorKey: 'dailyVehicles',
        },
    ],
};

const VARIABLE_STROKE_EXAMPLE: AgChartOptions = {
    ...SIMPLIFIED_EXAMPLE,
    series: [
        {
            type: 'map-line',
            idKey: 'name',
            sizeKey: 'dailyVehicles',
        },
    ],
};

describe('MapLineSeries', () => {
    setupMockConsole();
    let chart: any;

    afterEach(() => {
        if (chart) {
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    const ctx = setupMockCanvas();

    const compare = async () => {
        await compareImageSnapshot(chart, ctx);
    };

    describe('Simple Chart', () => {
        it('should render a simple chart', async () => {
            const options: AgChartOptions = { ...SIMPLIFIED_EXAMPLE };

            chart = await createEnterpriseChart(options);
            await compare();
        });
    });

    describe('Series Highlighting', () => {
        it.each([0, 1, 2, 3])('should render a highlight at index %i', async (i: number) => {
            const options: AgChartOptions = { ...SIMPLIFIED_EXAMPLE };

            chart = deproxy(await createEnterpriseChart(options));

            const seriesImpl = chart.series[0] as MapLineSeries;
            const node = seriesImpl?.['contextNodeData']?.nodeData[i];

            const highlightManager = (chart as Chart).ctx.highlightManager;
            highlightManager.updateHighlight(chart.id, node);
            await compare();
        });
    });

    describe('itemStyler', () => {
        it('should take precedence over the series style', async () => {
            chart = await createEnterpriseChart({
                ...SIMPLIFIED_EXAMPLE,
                series: [{ type: 'map-line', idKey: 'name', stroke: 'blue', itemStyler: () => ({ stroke: 'red' }) }],
            });

            const strokes = new Set(itemNodes(chart).map((node) => node.stroke));
            expect(strokes).toEqual(new Set(['red']));
        });
    });

    it('an item styler strokeWidth scales the named lineDash as the series option does', async () => {
        chart = await createEnterpriseChart({
            ...SIMPLIFIED_EXAMPLE,
            series: [{ type: 'map-line', idKey: 'name', lineDash: 'dash', strokeWidth: 4 }],
        });
        const [optioned] = itemNodes(chart);
        expect([optioned.strokeWidth, optioned.lineDash]).toEqual([4, [12, 8]]);
        chart.destroy();

        chart = await createEnterpriseChart({
            ...SIMPLIFIED_EXAMPLE,
            series: [{ type: 'map-line', idKey: 'name', lineDash: 'dash', itemStyler: () => ({ strokeWidth: 4 }) }],
        });
        const [styled] = itemNodes(chart);
        expect([styled.strokeWidth, styled.lineDash]).toEqual([4, [12, 8]]);
    });

    describe('selection', () => {
        const WIDEST = ukRoadData.reduce(
            (widest, road, index) => (road.dailyVehicles > ukRoadData[widest].dailyVehicles ? index : widest),
            0
        );

        const selectedWidth = async (series: object) => {
            chart = await createEnterpriseChart({
                ...SIMPLIFIED_EXAMPLE,
                series: [{ type: 'map-line', idKey: 'name', selection: { enabled: true }, ...series }],
            });
            const target = getSeriesAggregationInternals(chart);
            chart.setSelection([{ seriesId: target.id, itemId: target.data!.getItemIdFromIndex(WIDEST) }]);
            await waitForChartStability(chart);
            return getSeriesSelectionNodes<Shape & { datum: { datumIndex: number } }>(chart, 'datumSelection').find(
                (node) => node.datum.datumIndex === WIDEST
            )?.strokeWidth;
        };

        it('a selected sizeKey line keeps its data strokeWidth', async () => {
            expect(await selectedWidth({ sizeKey: 'dailyVehicles' })).toBe(3);
        });

        it('a selectedItem strokeWidth beats the sizeKey strokeWidth', async () => {
            expect(
                await selectedWidth({
                    sizeKey: 'dailyVehicles',
                    selection: { enabled: true, selectedItem: { strokeWidth: 5 } },
                })
            ).toBe(5);
        });

        it('a selected line without a sizeKey gets the themed strokeWidth', async () => {
            expect(await selectedWidth({})).toBe(2);
        });
    });

    describe('Heatmap', () => {
        it('should render a simple chart', async () => {
            const options: AgChartOptions = { ...HEATMAP_EXAMPLE };

            chart = await createEnterpriseChart(options);
            await compare();
        });
    });

    describe('Missing color values', () => {
        it('AG-17195 should not warn when colorKey resolves to null/undefined/missing', async () => {
            const data = ukRoadData.map((datum, idx) => {
                if (idx === 0) return { ...datum, dailyVehicles: null };
                if (idx === 1) return { ...datum, dailyVehicles: undefined };
                if (idx === 2) return { name: datum.name };
                return datum;
            });
            const options: AgChartOptions = {
                data,
                topology: ukRoadTopology,
                series: [
                    {
                        type: 'map-line',
                        idKey: 'name',
                        colorKey: 'dailyVehicles',
                        colorScale: {
                            fills: [{ color: 'blue' }, { color: 'yellow' }, { color: 'red' }],
                        },
                    },
                ],
            };

            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toEqual([]);
        });

        it('renders lines without color values with default styling and keeps tooltips', async () => {
            const missingRoads = new Set(['M3', 'M5']);
            const data = ukRoadData.map((datum) => (missingRoads.has(datum.name) ? { name: datum.name } : datum));
            const options: AgChartOptions = {
                data,
                topology: ukRoadTopology,
                series: [
                    {
                        type: 'map-line',
                        idKey: 'name',
                        colorKey: 'dailyVehicles',
                    },
                ],
            };

            chart = deproxy(await createEnterpriseChart(options));

            // The line geometry still exists, so it renders with the default series stroke and stays
            // queryable for tooltips, with the colour row omitted.
            const seriesImpl = chart.series[0] as MapLineSeries;
            assertTooltipPresentForAll(
                seriesImpl,
                data,
                (datum) => missingRoads.has(datum.name),
                (i) => i
            );

            await compare();
        });
    });

    describe('Variable Stroke', () => {
        it('should render a simple chart', async () => {
            const options: AgChartOptions = { ...VARIABLE_STROKE_EXAMPLE };

            chart = await createEnterpriseChart(options);
            await compare();
        });
    });

    describe('colorScale', () => {
        it('should render with continuous colorScale', async () => {
            const options: AgChartOptions = {
                ...HEATMAP_EXAMPLE,
                series: [
                    {
                        type: 'map-line',
                        idKey: 'name',
                        colorKey: 'dailyVehicles',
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
                ...HEATMAP_EXAMPLE,
                series: [
                    {
                        type: 'map-line',
                        idKey: 'name',
                        colorKey: 'dailyVehicles',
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
                ...HEATMAP_EXAMPLE,
                series: [
                    {
                        type: 'map-line',
                        idKey: 'name',
                        colorKey: 'dailyVehicles',
                        colorScale: {
                            fills: [{ color: 'green' }, { color: 'white' }, { color: 'purple' }],
                            domain: [0, 200_000] as [number, number],
                        },
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render with discrete named stops colorScale', async () => {
            const options: AgChartOptions = {
                ...HEATMAP_EXAMPLE,
                series: [
                    {
                        type: 'map-line',
                        idKey: 'name',
                        colorKey: 'dailyVehicles',
                        colorScale: {
                            fills: [
                                { color: 'blue', stop: 50_000, name: 'Low' },
                                { color: 'yellow', stop: 100_000, name: 'Medium' },
                                { color: 'red', name: 'High' },
                            ],
                            mode: 'discrete' as const,
                        },
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should stroke missing colorValue with colorScale.missingDataFill', async () => {
            const dataWithMissing = ukRoadData.map((datum: any, i: number) => {
                if (i % 3 !== 0) return datum;
                const rest = { ...datum };
                delete rest.dailyVehicles;
                return rest;
            });
            const options: AgChartOptions = {
                data: dataWithMissing,
                topology: ukRoadTopology,
                series: [
                    {
                        type: 'map-line',
                        idKey: 'name',
                        colorKey: 'dailyVehicles',
                        colorScale: {
                            fills: [{ color: 'blue' }, { color: 'yellow' }, { color: 'red' }],
                            missingDataFill: '#cccccc',
                        },
                    },
                ],
            };

            chart = deproxy(await createEnterpriseChart(options));
            await compare();

            // With `missingDataFill` configured, the line is rendered, so the tooltip stays
            // queryable for the missing-colour datum (with the colour row omitted).
            const seriesImpl = chart.series[0] as MapLineSeries;
            assertTooltipPresentForAll(
                seriesImpl,
                dataWithMissing,
                (d: any) => d.dailyVehicles == null,
                (i) => i
            );
        });
    });

    describe('legend', () => {
        it('should render gradient legend with colorKey', async () => {
            const options: AgChartOptions = {
                ...HEATMAP_EXAMPLE,
                gradientLegend: { enabled: true },
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render category legend with discrete colorScale', async () => {
            const options: AgChartOptions = {
                ...HEATMAP_EXAMPLE,
                series: [
                    {
                        type: 'map-line',
                        idKey: 'name',
                        colorKey: 'dailyVehicles',
                        colorScale: {
                            fills: [{ color: 'blue' }, { color: 'yellow' }, { color: 'red' }],
                            mode: 'discrete' as const,
                        },
                    },
                ],
                legend: { enabled: true },
                gradientLegend: { enabled: false },
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render category legend with named discrete stops', async () => {
            const options: AgChartOptions = {
                ...HEATMAP_EXAMPLE,
                series: [
                    {
                        type: 'map-line',
                        idKey: 'name',
                        colorKey: 'dailyVehicles',
                        colorScale: {
                            fills: [
                                { color: 'blue', stop: 50_000, name: 'Low' },
                                { color: 'yellow', stop: 100_000, name: 'Medium' },
                                { color: 'red', name: 'High' },
                            ],
                            mode: 'discrete' as const,
                        },
                    },
                ],
                legend: { enabled: true },
                gradientLegend: { enabled: false },
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render gradient legend with continuous named stops', async () => {
            const options: AgChartOptions = {
                ...HEATMAP_EXAMPLE,
                series: [
                    {
                        type: 'map-line',
                        idKey: 'name',
                        colorKey: 'dailyVehicles',
                        colorScale: {
                            fills: [
                                { color: 'blue', stop: 50_000, name: 'Low' },
                                { color: 'yellow', stop: 100_000, name: 'Medium' },
                                { color: 'red', name: 'High' },
                            ],
                        },
                    },
                ],
                gradientLegend: { enabled: true },
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });
    });

    describe('Legend Toggling', () => {
        it('should not warn when toggling legend item', async () => {
            const options: AgChartOptions = { ...SIMPLIFIED_EXAMPLE };

            chart = deproxy(await createEnterpriseChart(options));

            resetMockConsole();

            const series = chart.series[0];
            series.toggleSeriesItem(false, 'category', series.id, undefined);
            await waitForChartStability(chart);

            expectWarningMessages([]);
        });
    });

    const testPointerEvents = (testParams: {
        seriesOptions: any;
        chartOptions?: any;
        getNodeData: (series: any) => any[];
        getNodePoint: (nodeItem: any) => [number, number];
        getDatumValues: (datum: any, series: any) => any[];
        getTooltipRenderedValues: (tooltipRendererParams: any) => any[];
        getHighlightNode: (chart: any, series: any) => any;
    }) => {
        const format = (...values: any[]) => values.join(': ');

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
            chartInstance: any,
            iterator: (params: { series: any; item: any; x: number; y: number }) => Promise<void> | void
        ) => {
            for (const series of chartInstance.series) {
                const nodeData = testParams.getNodeData(series);
                expect(nodeData.length).toBeGreaterThan(0);
                for (const item of nodeData) {
                    const itemPoint = testParams.getNodePoint(item);
                    const { canvasX: x, canvasY: y } = Transformable.toCanvasPoint(
                        series.contentGroup,
                        itemPoint[0],
                        itemPoint[1]
                    );
                    await hoverAction(x, y)(chartInstance);
                    await waitForChartStability(chartInstance);
                    await iterator({ series, item, x, y });
                }
            }
        };

        const checkHighlight = async (chartInstance: any) => {
            await hoverChartNodes(chartInstance, ({ series }) => {
                const highlightNode = testParams.getHighlightNode(chartInstance, series);
                expect(highlightNode).toBeDefined();
                expect(highlightNode.stroke).toEqual('lime');
            });
        };

        const checkNodeClick = async (
            chartInstance: Chart,
            onNodeClick: () => void,
            offset?: { x: number; y: number }
        ) => {
            await hoverChartNodes(chartInstance, async ({ x, y }) => {
                await clickAction(x + (offset?.x ?? 0), y + (offset?.y ?? 0))(chartInstance);
                await waitForChartStability(chartInstance);
            });

            const nodeCount = chartInstance.series.reduce(
                (sum, series) => sum + testParams.getNodeData(series).length,
                0
            );
            expect(onNodeClick).toHaveBeenCalledTimes(nodeCount);
        };

        it(`should render tooltip correctly`, async () => {
            chart = deproxy(await createEnterpriseChart(chartOptions({ hasTooltip: true })));
            await hoverChartNodes(chart, ({ series, item }) => {
                const tooltip = document.querySelector('.ag-charts-tooltip');
                expect(tooltip).toBeInstanceOf(HTMLElement);
                expect(!tooltip?.hasAttribute('data-presented-as-popover')).toBe(false);

                const values = testParams.getDatumValues(item, series);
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

    describe(`Map Line Series Pointer Events`, () => {
        testPointerEvents({
            seriesOptions: {
                type: 'map-line',
                idKey: 'name',
            },
            chartOptions: {
                data: SIMPLIFIED_EXAMPLE.data,
                topology: SIMPLIFIED_EXAMPLE.topology,
            },
            getNodeData: (series) => series.contextNodeData?.nodeData ?? [],
            getNodePoint: (item) => {
                const { x, y } = item.series.datumMidPoint(item);
                return [x, y];
            },
            getDatumValues: (item, series) => [item.datum[series.options.idKey]],
            getTooltipRenderedValues: ({ datum, idKey }) => [datum[idKey]],
            getHighlightNode: (_, series) => series.highlightNodeGroup.children().next().value,
        });
    });

    describe('AG-17481 size scaling (AC12)', () => {
        const sizeRange = async (seriesOverrides: object): Promise<[number, number]> => {
            const options: AgChartOptions = {
                ...SIMPLIFIED_EXAMPLE,
                series: [{ type: 'map-line', idKey: 'name', sizeKey: 'dailyVehicles', ...seriesOverrides }],
            };
            chart = deproxy(await createEnterpriseChart(options));
            return chart.series[0].sizeScale.range;
        };

        it('uses minStrokeWidth as the lower bound when sizeKey is present', async () => {
            expect(await sizeRange({ minStrokeWidth: 2, maxStrokeWidth: 8 })).toEqual([2, 8]);
        });

        it('defaults minStrokeWidth to strokeWidth when not set', async () => {
            // strokeWidth theme default 1, maxStrokeWidth theme default 3.
            expect(await sizeRange({})).toEqual([1, 3]);
            expect(await sizeRange({ strokeWidth: 2 })).toEqual([2, 3]);
        });

        it('warns and reverts to theme defaults when both bounds are inverted', async () => {
            expect(await sizeRange({ minStrokeWidth: 8, maxStrokeWidth: 2 })).toEqual([1, 3]);
            expectWarningsCalls().toMatchInlineSnapshot(`
              [
                [
                  "AG Charts - series[0].minStrokeWidth (8) cannot be greater than maxStrokeWidth (2), ignoring both.",
                ],
              ]
            `);
        });

        it('renders the range midpoint, not NaN, when the size domain collapses to a single value', async () => {
            const options: AgChartOptions = {
                ...SIMPLIFIED_EXAMPLE,
                series: [
                    // A zero-width sizeDomain collapses the scale domain.
                    {
                        type: 'map-line',
                        idKey: 'name',
                        sizeKey: 'dailyVehicles',
                        sizeDomain: [5, 5],
                        minStrokeWidth: 10,
                        maxStrokeWidth: 30,
                    },
                ],
            };
            chart = deproxy(await createEnterpriseChart(options));

            const strokeWidths: number[] = chart.series[0].contextNodeData?.nodeData.map(
                (d: any) => d.style?.strokeWidth
            );
            expect(strokeWidths.length).toBeGreaterThan(0);
            // Zero-width domains resolve to the range midpoint (10 + 30) / 2, never NaN/Infinity.
            expect([...new Set(strokeWidths)]).toEqual([20]);
            expectWarningsCalls().toMatchInlineSnapshot(`[]`);
        });

        it('rejects a sizeDomain that is not a 2-element array and falls back to the data domain', async () => {
            const options: AgChartOptions = {
                ...SIMPLIFIED_EXAMPLE,
                series: [
                    {
                        type: 'map-line',
                        idKey: 'name',
                        sizeKey: 'dailyVehicles',
                        // Deliberately malformed: a 1-element array is not a valid sizeDomain.
                        sizeDomain: [5],
                        minStrokeWidth: 10,
                        maxStrokeWidth: 30,
                    } as never,
                ],
            };
            chart = deproxy(await createEnterpriseChart(options));

            const strokeWidths: number[] = chart.series[0].contextNodeData?.nodeData.map(
                (d: any) => d.style?.strokeWidth
            );
            expect(strokeWidths.length).toBeGreaterThan(0);
            // The malformed sizeDomain is dropped, so widths resolve from the data domain within
            // [minStrokeWidth, maxStrokeWidth] = [10, 30], never NaN.
            expect(strokeWidths.every((width) => width >= 10 && width <= 30)).toBe(true);
            expectWarningsCalls().toMatchInlineSnapshot(`
              [
                [
                  "AG Charts - Option \`series[0].sizeDomain\` cannot be set to \`[5]\`; expecting a number or bigint greater than or equal to 0 array and an array of exactly 2 items, ignoring.",
                ],
              ]
            `);
        });
    });
    describe('bigint size domain (AG-16608)', () => {
        it('renders a bigint sizeDomain identically to numbers', async () => {
            const buildOptions = (sizeDomain: [number, number] | [bigint, bigint]): AgChartOptions => ({
                ...VARIABLE_STROKE_EXAMPLE,
                series: [{ ...VARIABLE_STROKE_EXAMPLE.series![0], sizeDomain } as never],
            });

            await expectPixelIdenticalAcrossUpdate(
                ctx,
                createEnterpriseChart,
                buildOptions([0, 200_000]),
                buildOptions([0n, 200_000n])
            );
        });
    });
});

describeSeriesConformance(ENTERPRISE_SERIES_FIXTURES['map-line'], AgCharts);
