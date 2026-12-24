import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

import {
    BBox,
    ChartAxisDirection,
    ChartUpdateType,
    RENDER_DEADLINE,
    Rect,
    Sector,
    Selection,
    Transformable,
    ambientLogger,
} from 'ag-charts-core';
import type { Node } from 'ag-charts-core';
import { Caster, classCast } from 'ag-charts-test';
import type {
    AgBarSeriesOptions,
    AgCartesianChartOptions,
    AgCartesianSeriesOptions,
    AgChartInstance,
    AgChartOptions,
    AgChartValidationsOptions,
    AgDataTransaction,
    AgLineSeriesOptions,
    AgPolarChartOptions,
    AgStandaloneChartOptions,
    InteractionRange,
} from 'ag-charts-types';

import { AgCharts } from '../api/agCharts';
import type { Chart } from './chart';
import type { AgChartProxy } from './chartProxy';
import { DataSet } from './data/dataSet';
import { Marker } from './marker/marker';
import { BarSeries } from './series/cartesian/barSeries';
import { LineSeries } from './series/cartesian/lineSeries';
import { findAxis, getAxisLayoutState, getSeriesRect } from './test/axisAccessors';
import { firePreSeriesUpdate, waitForUpdateQueueDrain } from './test/chartAccessors';
import { getSeriesAt, getSeriesContextNodeData, setAgChartsDebug } from './test/seriesAccessors';
import {
    MIN_TOOLTIP_HIDE_DELAY,
    captureUncaught,
    clickAction,
    createChart,
    deproxy,
    doubleClickAction,
    expectWarningsCalls,
    getChartAriaDescription,
    getChartAriaLabel,
    hoverAction,
    prepareTestOptions,
    setupMockCanvas,
    setupMockConsole,
    waitForChartStability,
} from './test/utils';

// Deliberately invalid: these tests check what the chart does when `strokeWidth` is not a number.
const INVALID_STROKE_WIDTH = 'thick' as unknown as number;

describe('Chart', () => {
    setupMockConsole();

    let chart: Chart;

    afterEach(() => {
        if (chart != null) {
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    setupMockCanvas();

    describe('DataSet logger threading', () => {
        it('routes DataSet validation warnings through the chart-scoped logger, not the module fallback', async () => {
            const chartProxy = await createChart({
                data: [],
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            } as AgCartesianChartOptions);
            chart = deproxy(chartProxy);

            // updateDelta re-creates chart.data via createDataSet, wiring the chart's ctx.logger into the DataSet.
            await chartProxy.updateDelta({
                data: [
                    { x: 'a', y: 1 },
                    { x: 'b', y: 2 },
                ],
            });
            await waitForChartStability(chart);

            const scopedWarnOnce = vi.spyOn(chart.ctx.logger, 'warnOnce').mockImplementation(() => {});
            const fallbackWarnOnce = vi.spyOn(ambientLogger, 'warnOnce').mockImplementation(() => {});

            chart.data.addTransaction({ remove: [{ x: 'not-present', y: 9 }] });
            chart.data.commitPendingTransactions(undefined);

            expect(scopedWarnOnce).toHaveBeenCalledWith(
                'applyTransaction() remove includes items not present in current data; ignoring missing items.'
            );
            expect(fallbackWarnOnce).not.toHaveBeenCalled();
        });

        it('keeps a single Logger across a chart-type switch', async () => {
            const chartProxy = await createChart({
                series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                data: [{ x: 'a', y: 1 }],
            });
            chart = deproxy(chartProxy);

            await chartProxy.update(
                prepareTestOptions({ series: [{ type: 'line', xKey: 'x', yKey: 'y' }], data: [{ x: 'a', y: 1 }] })
            );
            chart = deproxy(chartProxy);
            await waitForChartStability(chart);

            // The options carry the Logger that validation reported through; the chart owns the one
            // everything else uses. A pooled instance arrives with its own, so these can diverge.
            expect(chart.getChartOptions().logger).toBe(chart.ctx.logger);
        });
    });

    const datasets = {
        economy: {
            data: [
                { year: '2018', gdp: 12000, gnp: 10000 },
                { year: '2019', gdp: 18000, gnp: 16000 },
                { year: '2020', gdp: 20000, gnp: 18000 },
            ],
            valueKey: 'gdp',
            valueKey2: 'gnp',
            categoryKey: 'year',
        },
        food: {
            data: {
                name: 'Food',
                children: [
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
            },
            valueKey: 'count',
            labelKey: 'name',
        },
    };

    const testPointerEvents = (testParams: {
        seriesOptions: any;
        chartOptions?: any;
        getNodeData: (series: any) => any[];
        getNodePoint: (nodeItem: any) => [number, number];
        getNodeExitPoint: (nodeItem: any) => [number, number];
        getDatumValues: (datum: any, series: any) => any[];
        getTooltipRenderedValues: (tooltipRendererParams: any) => any[];
        getHighlightNode: (chart: any, series: any) => any;
    }) => {
        const format = (...values: any[]) => values.join(' ');

        const createChartPreset = async (params: {
            hasTooltip: boolean;
            onNodeClick?: () => void;
            nodeClickRange?: InteractionRange;
        }): Promise<Chart> => {
            const tooltip = params.hasTooltip
                ? {
                      ...(testParams.seriesOptions.tooltip ?? {}),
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
                        highlight: { highlightedItem: { fill: 'lime' } },
                        listeners,
                        ...nodeClickRangeParams,
                        ...testParams.seriesOptions,
                    },
                ],
                ...(testParams.chartOptions ?? {}),
            };
            return deproxy(await createChart(options));
        };

        const hoverChartNodes = async (
            chartInstance: Chart,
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

        const checkHighlight = async (chartInstance: Chart) => {
            await hoverChartNodes(chartInstance, ({ series }) => {
                const highlightNode = testParams.getHighlightNode(chartInstance, series);
                expect(highlightNode).toBeDefined();
                expect(highlightNode.fill).toEqual('lime');
            });
        };

        const checkNodeClick = async (
            chartInstance: Chart,
            onNodeClick: () => void,
            offsetX?: boolean,
            offsetY?: boolean
        ) => {
            await hoverChartNodes(chartInstance, async ({ x, y }) => {
                const seriesAreaCenter = getSeriesRect(chartInstance).computeCenter();

                if (offsetX) {
                    x += x < seriesAreaCenter.x ? 5 : -5;
                }
                if (offsetY) {
                    y += y < seriesAreaCenter.y ? 5 : -5;
                }
                await clickAction(x, y)(chartInstance);
                await waitForChartStability(chartInstance);
            });

            const nodeCount = chartInstance.series.reduce(
                (sum, series) => sum + testParams.getNodeData(series).length,
                0
            );
            expect(onNodeClick).toHaveBeenCalledTimes(nodeCount);
        };

        const checkMouseUpOnlyClick = async (
            chartInstance: Chart,
            onNodeClick: () => void,
            nodeExit: (item: any) => [number, number]
        ) => {
            await hoverChartNodes(chartInstance, async ({ item, x, y }) => {
                const [downX, downY] = nodeExit(item);
                await clickAction(x, y, { mousedown: { offsetX: downX, offsetY: downY } })(chartInstance);
                await waitForChartStability(chartInstance);
            });

            expect(onNodeClick).toHaveBeenCalledTimes(0);
        };

        it(`should render tooltip correctly`, async () => {
            chart = await createChartPreset({ hasTooltip: true });
            await hoverChartNodes(chart, ({ series, item }) => {
                const tooltip = document.querySelector('.ag-charts-tooltip');
                expect(tooltip).toBeInstanceOf(HTMLElement);
                expect(!tooltip?.hasAttribute('data-presented-as-popover')).toBe(false);

                const values = testParams.getDatumValues(item, series);
                expect(tooltip?.textContent).toEqual(format(...values));
            });

            // Check the tooltip is hidden (wait for delayed removal to complete)
            await hoverAction(0, 0)(chart);
            await waitForChartStability(chart, MIN_TOOLTIP_HIDE_DELAY);
            const tooltip = document.querySelector('.ag-charts-tooltip');
            expect(!tooltip?.hasAttribute('data-presented-as-popover')).toBe(true);
        });

        it(`should highlight hovered items`, async () => {
            chart = await createChartPreset({ hasTooltip: true });
            await checkHighlight(chart);
        });

        it(`should handle nodeClick event`, async () => {
            const onNodeClick = vi.fn();
            chart = await createChartPreset({ hasTooltip: true, onNodeClick });
            await checkNodeClick(chart, onNodeClick);
        });

        it(`should highlight hovered items when tooltip is disabled`, async () => {
            chart = await createChartPreset({ hasTooltip: false });
            await checkHighlight(chart);
        });

        it(`should handle nodeClick event when tooltip is disabled`, async () => {
            const onNodeClick = vi.fn();
            chart = await createChartPreset({ hasTooltip: false, onNodeClick });
            await checkNodeClick(chart, onNodeClick);
        });

        it(`should handle nodeClick event with offset click when range is 'nearest'`, async () => {
            const onNodeClick = vi.fn();
            chart = await createChartPreset({ hasTooltip: true, onNodeClick, nodeClickRange: 'nearest' });
            await checkNodeClick(chart, onNodeClick, true, true);
        });

        it(`should handle nodeClick event with offset click when range is within pixel distance`, async () => {
            const onNodeClick = vi.fn();
            chart = await createChartPreset({ hasTooltip: true, onNodeClick, nodeClickRange: 6 });
            await waitForChartStability(chart);
            await checkNodeClick(chart, onNodeClick, false, true);
        });

        it(`should trigger nodeClick event only on mousedown and mouseup`, async () => {
            const onNodeClick = vi.fn();
            chart = await createChartPreset({ hasTooltip: true });
            await waitForChartStability(chart);
            await checkMouseUpOnlyClick(chart, onNodeClick, testParams.getNodeExitPoint);
        });
    };

    const cartesianTestParams = {
        getNodeData: (series) => series.contextNodeData?.nodeData ?? [],
        getTooltipRenderedValues: (params) => [params.datum[params.xKey], params.datum[params.yKey]],
        // Returns a highlighted marker
        getHighlightNode: (_, series) => series.highlightNodeGroup.children().next().value,
    } as Parameters<typeof testPointerEvents>[0];

    describe(`Line Series Pointer Events`, () => {
        testPointerEvents({
            ...cartesianTestParams,
            seriesOptions: {
                type: 'line',
                data: datasets.economy.data,
                xKey: datasets.economy.categoryKey,
                yKey: datasets.economy.valueKey,
            },
            getNodePoint: (item) => [item.point.x, item.point.y],
            getNodeExitPoint: (item) => [item.point.x, item.point.y + 8],
            getDatumValues: (item, series) => {
                const xValue = item.datum[series.options['xKey']];
                const yValue = item.datum[series.options['yKey']];
                return [xValue, yValue];
            },
        });
    });

    // A markerless series' node is the point on the line where the marker would have been.
    describe(`Markerless Line Series node interactions (AG-10226)`, () => {
        const markerlessLineChartOptions = (listeners: any) =>
            ({
                container: document.body,
                data: datasets.economy.data,
                series: [
                    {
                        type: 'line',
                        xKey: datasets.economy.categoryKey,
                        yKey: datasets.economy.valueKey,
                        marker: { enabled: false },
                        listeners,
                    },
                ],
            }) as AgCartesianChartOptions;

        const nodeCanvasPoint = (chartInstance: Chart, datumIndex: number) => {
            const item = getSeriesContextNodeData(chartInstance).nodeData[datumIndex];
            expect(item).toBeDefined();
            return Transformable.toCanvasPoint(getSeriesAt(chartInstance).contentGroup, item.point!.x, item.point!.y);
        };

        it(`should handle nodeClick event at a datum's notional marker position`, async () => {
            const seriesNodeClick = vi.fn();
            chart = deproxy(await createChart(markerlessLineChartOptions({ seriesNodeClick })));

            const { canvasX, canvasY } = nodeCanvasPoint(chart, 1);
            await clickAction(canvasX, canvasY)(chart);
            await waitForChartStability(chart);

            expect(seriesNodeClick).toHaveBeenCalledTimes(1);
            expect(seriesNodeClick.mock.calls[0][0].datum).toEqual(datasets.economy.data[1]);
        });

        it(`should not handle nodeClick event well outside the markerless pick range`, async () => {
            const seriesNodeClick = vi.fn();
            chart = deproxy(await createChart(markerlessLineChartOptions({ seriesNodeClick })));

            const { canvasX, canvasY } = nodeCanvasPoint(chart, 1);
            await clickAction(canvasX, canvasY + 60)(chart);
            await waitForChartStability(chart);

            expect(seriesNodeClick).not.toHaveBeenCalled();
        });

        it(`should handle nodeDoubleClick event at a datum's notional marker position`, async () => {
            const seriesNodeDoubleClick = vi.fn();
            chart = deproxy(await createChart(markerlessLineChartOptions({ seriesNodeDoubleClick })));

            const { canvasX, canvasY } = nodeCanvasPoint(chart, 1);
            await doubleClickAction(canvasX, canvasY)(chart);
            await waitForChartStability(chart);

            expect(seriesNodeDoubleClick).toHaveBeenCalledTimes(1);
            expect(seriesNodeDoubleClick.mock.calls[0][0].datum).toEqual(datasets.economy.data[1]);
        });

        it(`should not handle nodeDoubleClick event well outside the markerless pick range`, async () => {
            const seriesNodeDoubleClick = vi.fn();
            chart = deproxy(await createChart(markerlessLineChartOptions({ seriesNodeDoubleClick })));

            const { canvasX, canvasY } = nodeCanvasPoint(chart, 1);
            await doubleClickAction(canvasX, canvasY + 60)(chart);
            await waitForChartStability(chart);

            expect(seriesNodeDoubleClick).not.toHaveBeenCalled();
        });
    });

    describe(`Area Series Pointer Events`, () => {
        testPointerEvents({
            ...cartesianTestParams,
            seriesOptions: {
                type: 'area',
                data: datasets.economy.data,
                xKey: datasets.economy.categoryKey,
                yKey: datasets.economy.valueKey,
                marker: {
                    enabled: true,
                },
            },
            getNodePoint: (item) => [item.point.x, item.point.y],
            getNodeExitPoint: (item) => [item.point.x, item.point.y + 8],
            getDatumValues: (item, series) => {
                const xValue = item.datum[series.options.xKey];
                const yValue = item.datum[series.options.yKey];
                return [xValue, yValue];
            },
        });
    });

    describe(`Scatter Series Pointer Events`, () => {
        testPointerEvents({
            ...cartesianTestParams,
            seriesOptions: {
                type: 'scatter',
                data: datasets.economy.data,
                xKey: datasets.economy.categoryKey,
                yKey: datasets.economy.valueKey,
            },
            chartOptions: {
                axes: {
                    y: { type: 'number', position: 'left' },
                    x: { type: 'category', position: 'bottom' },
                },
            },
            getNodePoint: (item) => [item.point.x, item.point.y],
            getNodeExitPoint: (item) => [item.point.x, item.point.y + 8],
            getDatumValues: (item, series) => {
                const xValue = item.datum[series.options['xKey']];
                const yValue = item.datum[series.options['yKey']];
                return [xValue, yValue];
            },
        });
    });

    describe(`Bar Series Pointer Events`, () => {
        testPointerEvents({
            ...cartesianTestParams,
            seriesOptions: {
                type: 'bar',
                data: datasets.economy.data,
                xKey: datasets.economy.categoryKey,
                yKey: datasets.economy.valueKey,
                tooltip: { enabled: true },
            },
            chartOptions: {
                tooltip: { enabled: false },
            },
            getNodePoint: (item) => [item.x + item.width / 2, item.y + item.height / 2],
            getNodeExitPoint: (item) => [item.x + item.width / 2, item.y + item.height + 8],
            getDatumValues: (item, series) => {
                const xValue = item.datum[series.options.xKey];
                const yValue = item.datum[series.options.yKey];
                return [xValue, yValue];
            },
        });
    });

    describe(`Pie Series Pointer Events`, () => {
        testPointerEvents({
            seriesOptions: {
                type: 'pie',
                data: datasets.economy.data,
                angleKey: datasets.economy.valueKey,
                sectorLabelKey: datasets.economy.categoryKey,
            },
            getNodeData: (series) => series.labelSelection.nodes(),
            getNodePoint: (item) => [item.x, item.y],
            getNodeExitPoint: (_item) => [20, 20],
            getDatumValues: (item, series) => {
                const category = item.datum.datum[series.options.sectorLabelKey];
                const value = item.datum.datum[series.options.angleKey];
                return [category, value];
            },
            getTooltipRenderedValues: (params) => [params.datum[params.sectorLabelKey], params.datum[params.angleKey]],
            getHighlightNode: (chartInstance, series) => {
                // Returns a highlighted sector
                const highlightedDatum = chartInstance.ctx.highlightManager.getActiveHighlight();
                for (const child of series.highlightNodeGroup.children()) {
                    if (child.datum?.itemId === highlightedDatum.itemId) {
                        return child;
                    }
                }
            },
        });
    });

    describe('Chart data change', () => {
        const testDataUpdate = async (testOptions: { seriesOptions: any; getNodes: (chart: Chart) => Node[] }) => {
            const chartProxy = (await createChart({
                data: [],
                series: [testOptions.seriesOptions],
            })) as AgChartProxy;
            chart = deproxy(chartProxy);
            expect(testOptions.getNodes(chart).length).toEqual(0);

            await chartProxy.updateDelta({
                data: datasets.economy.data,
            });
            await waitForChartStability(chart);
            expect(testOptions.getNodes(chart).length).toEqual(3);

            await chartProxy.updateDelta({
                data: datasets.economy.data.slice(0, 2),
            });
            await waitForChartStability(chart);
            expect(testOptions.getNodes(chart).length).toEqual(2);

            await chartProxy.updateDelta({
                data: datasets.economy.data,
            });
            await waitForChartStability(chart);
            expect(testOptions.getNodes(chart).length).toEqual(3);
        };

        it('Line Chart should render correctly after update', async () => {
            await testDataUpdate({
                seriesOptions: {
                    type: 'line',
                    xKey: datasets.economy.categoryKey,
                    yKey: datasets.economy.valueKey,
                },
                getNodes: (chartInstance) => Selection.selectByClass(chartInstance.series[0].contentGroup, Marker),
            });
        });

        it('Column Chart should render correctly after update', async () => {
            await testDataUpdate({
                seriesOptions: {
                    type: 'bar',
                    xKey: datasets.economy.categoryKey,
                    yKey: datasets.economy.valueKey,
                },
                getNodes: (chartInstance) => Selection.selectByClass(chartInstance.series[0].contentGroup, Rect),
            });
        });

        it('Area Chart should render correctly after update', async () => {
            await testDataUpdate({
                seriesOptions: {
                    type: 'area',
                    xKey: datasets.economy.categoryKey,
                    yKey: datasets.economy.valueKey,
                    marker: {
                        enabled: true,
                    },
                },
                getNodes: (chartInstance) => Selection.selectByClass(chartInstance.series[0].contentGroup, Marker),
            });
        });

        it('Scatter Chart should render correctly after update', async () => {
            await testDataUpdate({
                seriesOptions: {
                    type: 'scatter',
                    xKey: datasets.economy.valueKey,
                    yKey: datasets.economy.valueKey,
                },
                getNodes: (chartInstance) => Selection.selectByClass(chartInstance.series[0].contentGroup, Marker),
            });
        });

        it('Pie Chart should render correctly after update', async () => {
            await testDataUpdate({
                seriesOptions: {
                    type: 'pie',
                    calloutLabelKey: datasets.economy.categoryKey,
                    angleKey: datasets.economy.valueKey,
                },
                getNodes: (chartInstance) => Selection.selectByClass(chartInstance.series[0].contentGroup, Sector),
            });
        });

        it('should clone supplied data array when using updateDelta()', async () => {
            const chartOptions: {
                data: { year: string; gdp: number }[];
                series: any[];
            } = {
                data: [],
                series: [
                    {
                        type: 'line',
                        xKey: 'year',
                        yKey: 'gdp',
                    },
                ],
            };

            const chartProxy = await createChart(chartOptions);
            chart = deproxy(chartProxy);

            const sourceData = [
                { year: '2018', gdp: 10 },
                { year: '2019', gdp: 20 },
            ];

            await chartProxy.updateDelta({ data: sourceData });
            await waitForChartStability(chart);

            expect(chart.data.data).not.toBe(sourceData);
            const lengthBeforeMutation = chart.data.data.length;

            sourceData.push({ year: '2020', gdp: 30 });

            expect(chart.data.data.length).toBe(lengthBeforeMutation);
        });

        describe('updateDelta() node data refresh', () => {
            const rows = (count: number) =>
                Array.from({ length: count }, (_, i) => ({ year: `${2000 + i}`, gdp: i + 1, tax: i * 2 }));
            const barSeries: AgBarSeriesOptions[] = [{ type: 'bar', xKey: 'year', yKey: 'gdp' }];
            const axes = {
                x: { type: 'category', position: 'bottom' },
                y: { type: 'number', position: 'left' },
            } satisfies AgCartesianChartOptions['axes'];
            const barStyles = (c: Chart, index: number) =>
                classCast(c.series[index], BarSeries).contextNodeData?.styles;
            const barData = (c: Chart, index = 0) =>
                classCast(c.series[index], BarSeries).contextNodeData?.nodeData ?? [];

            let processData: ReturnType<typeof vi.spyOn>;
            const spyOnProcessData = (target: Chart) => {
                processData = vi.spyOn(Object.getPrototypeOf(target), 'processData');
            };
            afterEach(() => {
                processData?.mockRestore();
            });

            const titleCases: { name: string; options: Partial<AgCartesianChartOptions> }[] = [
                { name: 'a title on a bar series', options: { series: barSeries } },
                {
                    name: 'a title on a line series',
                    options: { series: [{ type: 'line', xKey: 'year', yKey: 'gdp' }] },
                },
                { name: 'a title on a chart with explicit axes', options: { series: barSeries, axes } },
            ];

            it.each(titleCases)('does not refresh node data for $name', async ({ options }) => {
                const chartProxy = await createChart({ data: rows(8), title: { text: 'Before' }, ...options });
                chart = deproxy(chartProxy);
                const dataBefore = chart.data.data;

                spyOnProcessData(chart);
                await chartProxy.updateDelta({ title: { text: 'After' } });
                await waitForChartStability(chart);

                expect(processData).not.toHaveBeenCalled();
                expect(chart.data.data).toBe(dataBefore);

                await chartProxy.updateDelta({ data: rows(9) });
                await waitForChartStability(chart);
                expect(processData).toHaveBeenCalled();
                expect(chart.data.data).toHaveLength(9);
            });

            it.each([
                { key: 'subtitle', delta: { subtitle: { text: 'After' } }, withTitle: true },
                { key: 'footnote', delta: { footnote: { text: 'After' } } },
                { key: 'padding', delta: { padding: { top: 60, left: 40 } } },
                { key: 'background', delta: { background: { fill: 'red' } } },
            ])('does not refresh node data for a $key delta on a chart with axes', async ({ delta, withTitle }) => {
                const chartProxy = await createChart({
                    data: rows(8),
                    series: barSeries,
                    axes,
                    ...(withTitle && { title: { text: 'Before' }, subtitle: { text: 'Before' } }),
                });
                chart = deproxy(chartProxy);

                spyOnProcessData(chart);
                await chartProxy.updateDelta(delta);
                await waitForChartStability(chart);

                expect(processData).not.toHaveBeenCalled();
            });

            it('does not refresh node data for a title after a growing data delta', async () => {
                const chartProxy = await createChart({ data: rows(5), series: barSeries });
                chart = deproxy(chartProxy);
                await chartProxy.updateDelta({ data: rows(6) });
                await waitForChartStability(chart);

                spyOnProcessData(chart);
                await chartProxy.updateDelta({ title: { text: 'After' } });
                await waitForChartStability(chart);

                expect(processData).not.toHaveBeenCalled();
            });

            it.each([
                { name: 'an axis option', delta: { axes: { x: { reverse: true } } } },
                {
                    name: 'an axis option alongside a title',
                    delta: { title: { text: 'After' }, axes: { x: { reverse: true } } },
                },
            ])('refreshes node data for $name, as a fresh chart does', async ({ delta }) => {
                const chartProxy = await createChart({ data: rows(4), series: barSeries, axes });
                chart = deproxy(chartProxy);
                const xBefore = barData(chart).map((d) => d.x);

                spyOnProcessData(chart);
                await chartProxy.updateDelta(delta);
                await waitForChartStability(chart);
                expect(processData).toHaveBeenCalled();

                const fresh = deproxy(
                    await createChart({
                        data: rows(4),
                        series: barSeries,
                        axes: { ...axes, x: { ...axes.x, reverse: true } },
                    })
                );
                try {
                    const xAfter = barData(chart).map((d) => d.x);
                    expect(xAfter).not.toEqual(xBefore);
                    expect(xAfter).toEqual(barData(fresh).map((d) => d.x));
                } finally {
                    fresh.destroy();
                }
            });

            it('shows the extra row after a growing updateDelta({ data }) with the colours of a fresh chart', async () => {
                const series: AgCartesianSeriesOptions[] = [
                    { type: 'bar', xKey: 'year', yKey: 'gdp' },
                    { type: 'bar', xKey: 'year', yKey: 'tax' },
                    { type: 'line', xKey: 'year', yKey: 'gdp', stroke: 'purple' },
                ];
                const chartProxy = await createChart({ data: rows(5), series });
                chart = deproxy(chartProxy);

                await chartProxy.updateDelta({ data: rows(6) });
                await waitForChartStability(chart);

                const fresh = deproxy(await createChart({ data: rows(6), series }));
                try {
                    expect(chart.data.data).toHaveLength(6);
                    for (const index of [0, 1]) {
                        expect(barData(chart, index)).toHaveLength(6);
                        expect(barStyles(chart, index)).toEqual(barStyles(fresh, index));
                    }
                    expect(barStyles(chart, 0)).not.toEqual(barStyles(chart, 1));
                    const lineNodes = (c: Chart) => classCast(c.series[2], LineSeries).contextNodeData?.nodeData ?? [];
                    expect(lineNodes(chart)).toHaveLength(lineNodes(fresh).length);
                } finally {
                    fresh.destroy();
                }
            });

            it('rebuilds the labels after a context delta, as a fresh chart does', async () => {
                const options = (p: string): AgCartesianChartOptions<unknown, { p: string }> => ({
                    data: rows(3),
                    context: { p },
                    series: [
                        {
                            type: 'bar',
                            xKey: 'year',
                            yKey: 'gdp',
                            label: {
                                enabled: true,
                                formatter: ({ value, context }) => `${context?.p}${value}`,
                            },
                        },
                    ],
                });
                const chartProxy = await createChart(options('A'));
                chart = deproxy(chartProxy);

                await chartProxy.updateDelta({ context: { p: 'B' } });
                await waitForChartStability(chart);

                const fresh = deproxy(await createChart(options('B')));
                try {
                    const labels = (c: Chart) => barData(c).map((d) => d.label?.text);
                    expect(labels(chart)).toEqual(['B1', 'B2', 'B3']);
                    expect(labels(chart)).toEqual(labels(fresh));
                } finally {
                    fresh.destroy();
                }
            });

            describe('axes predicted from a grown data set', () => {
                const series: AgCartesianSeriesOptions[] = [{ type: 'line', xKey: 'when', yKey: 'gdp' }];
                const numbers = (count: number) => Array.from({ length: count }, (_, i) => ({ when: i, gdp: i }));
                const dates = (count: number) =>
                    Array.from({ length: count }, (_, i) => ({ when: new Date(2020, i, 1), gdp: i }));
                const axisTypes = (c: Chart) => c.axes.map((axis) => axis.type);

                it('takes on the axes of a grown data set after a same-length type change', async () => {
                    const chartProxy = await createChart({ data: numbers(5), series });
                    chart = deproxy(chartProxy);

                    await chartProxy.updateDelta({ data: dates(5) });
                    await waitForChartStability(chart);
                    await chartProxy.updateDelta({ data: dates(6) });
                    await waitForChartStability(chart);

                    const fresh = deproxy(await createChart({ data: dates(6), series }));
                    try {
                        expect(axisTypes(chart)).toEqual(axisTypes(fresh));
                    } finally {
                        fresh.destroy();
                    }
                });

                it('takes on the axes a grown data set predicts, as a fresh chart does', async () => {
                    const chartProxy = await createChart({ data: [{ when: 'a', gdp: 1 }], series });
                    chart = deproxy(chartProxy);

                    await chartProxy.updateDelta({ data: dates(8) });
                    await waitForChartStability(chart);

                    const fresh = deproxy(await createChart({ data: dates(8), series }));
                    try {
                        expect(axisTypes(chart)).toEqual(axisTypes(fresh));
                    } finally {
                        fresh.destroy();
                    }
                });
            });
        });

        // updateDelta must not reset data accumulated via applyTransaction.
        it('should preserve applyTransaction data when updateDelta changes series options', async () => {
            const initialData = [
                { x: 0, y: 10 },
                { x: 1, y: 20 },
            ];

            const options: {
                data: { x: number; y: number }[];
                series: any[];
            } = {
                data: initialData,
                series: [
                    {
                        type: 'line',
                        xKey: 'x',
                        yKey: 'y',
                        connectMissingData: false,
                    },
                ],
            };

            const chartProxy = await createChart(options);
            chart = deproxy(chartProxy);
            expect(chart.data.data.length).toBe(2);

            await chartProxy.updateDelta({
                data: [
                    { x: 0, y: 10 },
                    { x: 1, y: 20 },
                    { x: 2, y: 30 },
                ],
            });
            await waitForChartStability(chart);
            expect(chart.data.data.length).toBe(3);

            await chartProxy.updateDelta({ data: initialData });
            await waitForChartStability(chart);
            expect(chart.data.data.length).toBe(2);

            // At this point, DataSet.data and userOptions.data may have different references
            await chartProxy.applyTransaction({
                add: [
                    { x: 2, y: 30 },
                    { x: 3, y: 40 },
                ],
            });
            await waitForChartStability(chart);
            expect(chart.data.data.length).toBe(4);

            await chartProxy.updateDelta({
                series: options.series.map((s) => ({ ...s, connectMissingData: true })),
            });
            await waitForChartStability(chart);

            // Data should still have 4 items (not reset to initial 2)
            expect(chart.data.data.length).toBe(4);
            expect(chart.data.data).toEqual([
                { x: 0, y: 10 },
                { x: 1, y: 20 },
                { x: 2, y: 30 },
                { x: 3, y: 40 },
            ]);
        });
    });

    describe('Chart data inherited by Series', () => {
        async function updateChart(chartProxy: AgChartInstance, options: object) {
            const chartOptions = prepareTestOptions(options);
            await chartProxy.update(chartOptions);
            await waitForChartStability(deproxy(chartProxy));
        }

        it('Chart data inherited only when Series data is not defined ', async () => {
            const moreData = datasets.economy.data;
            const lessData = datasets.economy.data.slice(0, 2);
            const chartProxy = await createChart({
                data: moreData,
                series: [
                    {
                        type: 'line',
                        xKey: datasets.economy.categoryKey,
                        yKey: datasets.economy.valueKey,
                    },
                    {
                        type: 'line',
                        data: lessData,
                        xKey: datasets.economy.categoryKey,
                        yKey: datasets.economy.valueKey2,
                    },
                ],
            });
            chart = deproxy(chartProxy);
            expect(chart.data).toEqual(DataSet.wrap(moreData, chart.ctx.logger));
            expect(chart.series[0].data).toEqual(DataSet.wrap(moreData, chart.ctx.logger));
            expect(chart.series[1].data).toEqual(DataSet.wrap(lessData, chart.ctx.logger));

            await updateChart(chartProxy, {
                data: moreData,
                series: [
                    {
                        type: 'line',
                        data: lessData,
                        xKey: datasets.economy.categoryKey,
                        yKey: datasets.economy.valueKey,
                    },
                    {
                        type: 'line',
                        xKey: datasets.economy.categoryKey,
                        yKey: datasets.economy.valueKey2,
                    },
                ],
            });

            expect(chart.data).toEqual(DataSet.wrap(moreData, chart.ctx.logger));
            expect(chart.series[0].data).toEqual(DataSet.wrap(lessData, chart.ctx.logger));
            expect(chart.series[1].data).toEqual(DataSet.wrap(moreData, chart.ctx.logger));

            await updateChart(chartProxy, {
                data: moreData,
                series: [
                    {
                        type: 'line',
                        xKey: datasets.economy.categoryKey,
                        yKey: datasets.economy.valueKey,
                    },
                    {
                        type: 'line',
                        xKey: datasets.economy.categoryKey,
                        yKey: datasets.economy.valueKey2,
                    },
                ],
            });

            expect(chart.series[0].data).toEqual(chart.data);
            expect(chart.series[1].data).toEqual(chart.data);
        });

        it('Series data follows the chart suppressFieldDotNotation', async () => {
            const series = {
                type: 'line' as const,
                data: datasets.economy.data,
                xKey: datasets.economy.categoryKey,
                yKey: datasets.economy.valueKey,
            };
            const chartProxy = await createChart({ suppressFieldDotNotation: true, series: [series] });
            chart = deproxy(chartProxy);
            expect(chart.series[0].data?.suppressFieldDotNotation).toBe(true);

            await updateChart(chartProxy, { suppressFieldDotNotation: false, series: [series] });
            expect(chart.series[0].data?.suppressFieldDotNotation).toBe(false);
        });
    });

    describe('preSeriesUpdate', () => {
        const baseOptions: AgCartesianChartOptions = {
            container: document.body,
            data: datasets.economy.data,
            series: [
                {
                    type: 'line',
                    xKey: datasets.economy.categoryKey,
                    yKey: datasets.economy.valueKey,
                },
            ],
        };

        it('dispatches required range ratio based on seriesRect and direction', async () => {
            chart = deproxy(await createChart(baseOptions));

            const capturedEvent = firePreSeriesUpdate(chart, {
                seriesRect: new BBox(0, 0, 200, 100),
                requiredRange: 50,
                requiredRangeDirection: ChartAxisDirection.Y,
            });

            expect(capturedEvent).toBeDefined();
            expect(capturedEvent?.requiredRangeDirection).toBe(ChartAxisDirection.Y);
            expect(capturedEvent?.requiredRangeRatio).toBeCloseTo(0.5, 5);
        });

        it('falls back to 0 when the ratio is NaN', async () => {
            chart = deproxy(await createChart(baseOptions));

            const capturedEvent = firePreSeriesUpdate(chart, {
                seriesRect: new BBox(0, 0, 0, 0),
                requiredRange: 0,
                requiredRangeDirection: ChartAxisDirection.X,
            });

            expect(capturedEvent?.requiredRangeRatio).toBe(0);
        });
    });

    describe('Chart lifecycle', () => {
        let agChartInstance: AgChartInstance;

        beforeEach(async () => {
            const options: AgCartesianChartOptions | AgPolarChartOptions = {
                container: document.body,
                series: [
                    {
                        type: 'line',
                        data: datasets.economy.data,
                        xKey: datasets.economy.categoryKey,
                        yKey: datasets.economy.valueKey,
                    },
                ],
            };
            agChartInstance = await createChart(options);
            chart = deproxy(agChartInstance);
        });

        it('should setup DOM on create', () => {
            const elements = document.querySelectorAll('.ag-charts-wrapper');
            expect(elements.length).toEqual(1);

            expect(elements[0].querySelectorAll('canvas')).toHaveLength(1);
            expect(elements[0].querySelectorAll('.ag-charts-focus-indicator')).toHaveLength(1);
        });

        it('should cleanup DOM on destroy()', () => {
            agChartInstance.destroy();

            const elements = document.querySelectorAll('.ag-charts-wrapper');
            expect(elements.length).toEqual(0);

            expect(document.querySelectorAll('canvas')).toHaveLength(0);
            expect(document.querySelectorAll('.ag-charts-focus-indicator')).toHaveLength(0);
            expect(document.querySelectorAll('div')).toHaveLength(0);
        });

        it('should cleanup DOM on chart-type switch', async () => {
            const options: AgCartesianChartOptions | AgStandaloneChartOptions = prepareTestOptions({
                container: document.body,
                series: [
                    {
                        type: 'pie',
                        data: datasets.economy.data,
                        calloutLabelKey: datasets.economy.categoryKey,
                        angleKey: datasets.economy.valueKey,
                    },
                ],
            });
            await agChartInstance.update(options);
            await waitForChartStability(agChartInstance);

            const elements = document.querySelectorAll('.ag-charts-wrapper');
            expect(elements).toHaveLength(1);

            expect(elements[0].querySelectorAll('canvas')).toHaveLength(1);
            expect(elements[0].querySelectorAll('.ag-charts-focus-indicator')).toHaveLength(1);
            expect(elements[0].querySelectorAll('.ag-charts-toolbar')).toHaveLength(0);
        });
    });

    describe('chart-type switch DOM handover', () => {
        // Bespoke: the chart is attached to a custom container rather than the default body, which `createChart` cannot do.
        it('detaches the outgoing element before the replacement attaches', async () => {
            const container = document.createElement('div');
            document.body.appendChild(container);

            const lineOptions: AgCartesianChartOptions = prepareTestOptions(
                {
                    series: [
                        {
                            type: 'line',
                            data: datasets.economy.data,
                            xKey: datasets.economy.categoryKey,
                            yKey: datasets.economy.valueKey,
                        },
                    ],
                },
                container
            );
            const agChartInstance = AgCharts.create(lineOptions) as AgChartProxy;
            chart = deproxy(agChartInstance);
            await waitForChartStability(chart);

            const pieOptions: AgStandaloneChartOptions = prepareTestOptions(
                {
                    series: [
                        {
                            type: 'pie',
                            data: datasets.economy.data,
                            calloutLabelKey: datasets.economy.categoryKey,
                            angleKey: datasets.economy.valueKey,
                        },
                    ],
                },
                container
            );
            const updated = agChartInstance.update(pieOptions);

            // The replacement attaches its element synchronously, so an outgoing element left in the
            // container's flow would displace it until the queued teardown runs.
            expect(container.querySelectorAll('.ag-charts-wrapper')).toHaveLength(1);

            await updated;
            chart = deproxy(agChartInstance);
            await waitForChartStability(chart);
            expect(container.querySelectorAll('.ag-charts-wrapper')).toHaveLength(1);

            container.remove();
        });
    });

    describe('Combo chart series visibility updates (AG-13393)', () => {
        let agChartInstance: AgChartInstance;
        let options: AgCartesianChartOptions;

        beforeEach(async () => {
            options = {
                series: [
                    {
                        type: 'bubble',
                        visible: true,
                        data: [
                            {
                                yValue: 1.9137,
                                xValue: 2.25051335,
                                sizeValue: 2250000,
                            },
                        ],
                        xKey: 'xValue',
                        yKey: 'yValue',
                        sizeKey: 'sizeValue',
                        yName: 'Bubble 1',
                    },
                    {
                        type: 'line',
                        data: [
                            {
                                x: 2.1505133499999998,
                                y: 3.500666667451469,
                            },
                            {
                                x: 2.25051335,
                                y: 3.5414529542644857,
                            },
                        ],
                        xKey: 'x',
                        yKey: 'y',
                        visible: true,
                    },
                    {
                        type: 'bubble',
                        data: [
                            {
                                yValue: 59.9805,
                                xValue: 2.84736482,
                                sizeValue: 491000,
                            },
                        ],
                        xKey: 'xValue',
                        yKey: 'yValue',
                        sizeKey: 'sizeValue',
                        visible: true,
                        yName: 'Bubble 2',
                    },
                ],
            };
            agChartInstance = await createChart(options);
            prepareTestOptions(options);
            chart = deproxy(agChartInstance);
        });

        it('should allow visibility toggling of the first series', async () => {
            options.series![0].visible = false;
            await agChartInstance.update(options);
            await waitForChartStability(chart);

            expect(chart.series.map((s) => s.id)).toEqual(['BubbleSeries-1', 'LineSeries-1', 'BubbleSeries-2']);
            expect(chart.series.map((s) => s.type)).toEqual(['bubble', 'line', 'bubble']);
            expect(chart.series.map((s) => s.visible)).toEqual([false, true, true]);
        });

        it('should allow visibility double toggling of the first series', async () => {
            options.series![0].visible = false;
            await agChartInstance.update(options);
            await waitForChartStability(chart);
            options.series![0].visible = true;
            await agChartInstance.update(options);
            await waitForChartStability(chart);

            expect(chart.series.map((s) => s.id)).toEqual(['BubbleSeries-1', 'LineSeries-1', 'BubbleSeries-2']);
            expect(chart.series.map((s) => s.type)).toEqual(['bubble', 'line', 'bubble']);
            expect(chart.series.map((s) => s.visible)).toEqual([true, true, true]);
        });
    });

    describe('node click event types', () => {
        it('has correct types for click events', async () => {
            const nodeClick = vi.fn();
            const nodeDoubleClick = vi.fn();
            const seriesNodeClick = vi.fn();
            const seriesNodeDoubleClick = vi.fn();
            const options: AgCartesianChartOptions = {
                data: [
                    {
                        xValue: 'category',
                        yValue: 1,
                    },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'xValue',
                        yKey: 'yValue',
                        listeners: {
                            seriesNodeClick: nodeClick,
                            seriesNodeDoubleClick: nodeDoubleClick,
                        },
                    },
                ],
                listeners: {
                    seriesNodeClick,
                    seriesNodeDoubleClick,
                },
            };
            const agChartInstance = await createChart(options);
            chart = deproxy(agChartInstance);

            await clickAction(200, 200)(agChartInstance);

            expect(nodeClick).toHaveBeenCalledTimes(1);
            expect(seriesNodeClick).toHaveBeenCalledTimes(1);
            expect(nodeDoubleClick).toHaveBeenCalledTimes(0);
            expect(seriesNodeDoubleClick).toHaveBeenCalledTimes(0);

            expect(nodeClick).toHaveBeenCalledWith(expect.objectContaining({ type: 'seriesNodeClick' }));
            expect(seriesNodeClick).toHaveBeenCalledWith(expect.objectContaining({ type: 'seriesNodeClick' }));

            // A 1:1 series exposes the single row as `datum` and leaves `datums` undefined.
            const barClickEvent = nodeClick.mock.calls[0][0];
            expect(barClickEvent.datum).toEqual({ xValue: 'category', yValue: 1 });
            expect(barClickEvent.datums).toBeUndefined();

            await doubleClickAction(200, 200)(agChartInstance);

            expect(nodeDoubleClick).toHaveBeenCalledTimes(1);
            expect(seriesNodeDoubleClick).toHaveBeenCalledTimes(1);

            expect(nodeDoubleClick).toHaveBeenCalledWith(expect.objectContaining({ type: 'seriesNodeDoubleClick' }));
            expect(seriesNodeDoubleClick).toHaveBeenCalledWith(
                expect.objectContaining({ type: 'seriesNodeDoubleClick' })
            );
        });
    });

    // AG-8173 — clicking a node's stroke must fire seriesNodeClick. Replicates the reporter's repro:
    // a line marker of size 20 (pick radius 10) whose highlighted state draws a 10px stroke, so the
    // drawn outer radius is 15 and a point 12px from the centre lies in the stroke band.
    describe('AG-8173 node stroke click detection', () => {
        const highlightedStroke: Partial<AgLineSeriesOptions> = {
            highlight: { highlightedItem: { fill: 'orange', stroke: 'blue', strokeWidth: 10 } },
        };

        const createOptions = (
            seriesNodeClick: () => void,
            overrides: Partial<AgLineSeriesOptions> = highlightedStroke
        ): AgCartesianChartOptions => ({
            data: [
                { year: '2015', spending: 35 },
                { year: '2016', spending: 40 },
                { year: '2017', spending: 43 },
                { year: '2018', spending: 44 },
            ],
            series: [
                {
                    type: 'line',
                    xKey: 'year',
                    yKey: 'spending',
                    marker: { size: 20 },
                    listeners: { seriesNodeClick },
                    ...overrides,
                },
            ],
        });

        const createMarkerChart = async (options: AgCartesianChartOptions) => {
            chart = deproxy(await createChart(options));

            const [node] = classCast(chart.series[0], LineSeries).contextNodeData?.nodeData ?? [];
            expect(node).toBeDefined();

            const seriesRect = new Caster(chart.seriesRect).cast(BBox).value;
            return { cx: seriesRect.x + node.point.x, cy: seriesRect.y + node.point.y };
        };

        it.each([
            ['the highlight sets', highlightedStroke],
            [
                // The highlight only reveals the stroke, so the drawn width is the styler's.
                'the series styler widened',
                {
                    marker: { size: 20, stroke: 'blue' },
                    styler: () => ({ marker: { strokeWidth: 10, strokeOpacity: 0 } }),
                    highlight: { highlightedItem: { strokeOpacity: 1 } },
                },
            ],
        ] as Array<[string, Partial<AgLineSeriesOptions>]>)(
            'fires seriesNodeClick when clicking within a highlighted marker stroke %s',
            async (_name, overrides) => {
                const seriesNodeClick = vi.fn();
                const { cx, cy } = await createMarkerChart(createOptions(seriesNodeClick, overrides));

                // Hover the marker centre so it highlights and draws the 10px blue stroke.
                await hoverAction(cx, cy)(chart);
                await waitForChartStability(chart);

                // 12px from the centre is outside the size / 2 = 10 pick radius, inside the drawn 15.
                await hoverAction(cx + 12, cy)(chart);
                await waitForChartStability(chart);
                await clickAction(cx + 12, cy)(chart);
                await waitForChartStability(chart);

                expect(seriesNodeClick).toHaveBeenCalledTimes(1);
            }
        );

        // Control: proves the harness reaches the real click path in jsdom, so a failure above is the
        // missing stroke hit region and not a broken fixture.
        it('control — fires seriesNodeClick when clicking the marker centre', async () => {
            const seriesNodeClick = vi.fn();
            const { cx, cy } = await createMarkerChart(createOptions(seriesNodeClick));

            await hoverAction(cx, cy)(chart);
            await waitForChartStability(chart);
            await clickAction(cx, cy)(chart);
            await waitForChartStability(chart);

            expect(seriesNodeClick).toHaveBeenCalledTimes(1);
        });

        it('does not widen the hit region when no stroke is drawn', async () => {
            const seriesNodeClick = vi.fn();
            // A strokeWidth without a stroke colour draws nothing, so nothing may be inflated.
            const { cx, cy } = await createMarkerChart(
                createOptions(seriesNodeClick, {
                    marker: { size: 20, stroke: 'none', strokeWidth: 0 },
                    highlight: { highlightedItem: { fill: 'orange', strokeWidth: 10 } },
                })
            );

            await hoverAction(cx, cy)(chart);
            await waitForChartStability(chart);
            await hoverAction(cx + 12, cy)(chart);
            await waitForChartStability(chart);
            await clickAction(cx + 12, cy)(chart);
            await waitForChartStability(chart);

            expect(seriesNodeClick).not.toHaveBeenCalled();
        });

        // An `itemStyler` can widen a single datum's stroke, and that width is not visible in
        // `contextNodeData.styles`. No highlight override here, so the styler is the only source.
        it('fires seriesNodeClick when clicking a stroke widened only by marker.itemStyler', async () => {
            const seriesNodeClick = vi.fn();
            const { cx, cy } = await createMarkerChart(
                createOptions(seriesNodeClick, {
                    marker: { size: 20, itemStyler: () => ({ stroke: 'blue', strokeWidth: 10 }) },
                })
            );

            await hoverAction(cx + 12, cy)(chart);
            await waitForChartStability(chart);
            await clickAction(cx + 12, cy)(chart);
            await waitForChartStability(chart);

            expect(seriesNodeClick).toHaveBeenCalledTimes(1);
        });
    });

    describe('click event coordinates', () => {
        const CATEGORY_DATA = [
            { category: 'A', value: 1 },
            { category: 'B', value: 2 },
            { category: 'C', value: 3 },
        ];
        const NUMERIC_DATA = [
            { x: 1, y: 10 },
            { x: 2, y: 100 },
            { x: 3, y: 1000 },
        ];
        const TIME_DATA = [
            { date: new Date('2024-01-01T00:00:00Z'), value: 1 },
            { date: new Date('2024-01-02T00:00:00Z'), value: 2 },
        ];

        let click: Mock;
        let chartInstance: AgChartProxy;

        async function createChartWithClickListener(options: AgCartesianChartOptions) {
            click = vi.fn();
            chartInstance = (await createChart({ ...options, listeners: { click } })) as AgChartProxy;
            chart = deproxy(chartInstance);
        }

        /**
         * Clicks the point an annotation placed at `{ value, groupPercentage: fraction }` would occupy,
         * offsetting from the band the same way the annotation options do, so that what the listener
         * reports back can be compared against the fraction that was aimed at.
         */
        async function clickAtBandFraction(value: string, fraction: number) {
            const { scale } = findAxis(chart, 'bottom');
            const bandWidth = (scale.bandwidth === 0 ? scale.step : scale.bandwidth) ?? 0;
            const canvasX =
                getAxisLayoutState(chart, 'bottom').translation.x + scale.convert(value) + bandWidth * fraction;
            await clickAtEmptyPlot(canvasX);
        }

        /** Clicks clear of every mark, so the click reaches the chart listener rather than a series node. */
        async function clickAtEmptyPlot(canvasX?: number) {
            const { x, y, width } = getSeriesRect(chart);
            await clickAction(canvasX ?? x + width / 2, y + 5)(chartInstance);
        }

        function popClickEvents() {
            const events = click.mock.calls.map(([event]) => event);
            click.mockClear();
            return events;
        }

        // A click placed a known fraction into a category band must report that fraction back, so a
        // consumer can hand `{ value, groupPercentage }` to an annotation and land under the pointer.
        describe.each([false, true])('category axis (reverse: %s)', (reverse) => {
            beforeEach(async () => {
                await createChartWithClickListener({
                    data: CATEGORY_DATA,
                    axes: {
                        x: { type: 'category', position: 'bottom', reverse },
                        y: { type: 'number', position: 'left' },
                    },
                    series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
                });
            });

            it.each([0, 0.25, 0.5, 0.75])('reports a click %s of the way into the band', async (fraction) => {
                await clickAtBandFraction('B', fraction);

                expect(popClickEvents()).toMatchObject([
                    { coordinates: { x: { value: 'B', groupPercentage: expect.closeTo(fraction, 3) } } },
                ]);
            });

            it('reports no groupPercentage for the continuous y axis', async () => {
                await clickAtBandFraction('B', 0.5);

                const [{ coordinates }] = popClickEvents();
                expect(coordinates.y.value).toBeDefined();
                expect(coordinates.y.groupPercentage).toBeUndefined();
            });
        });

        const continuousAxes: [string, AgCartesianChartOptions][] = [
            [
                'number',
                {
                    data: NUMERIC_DATA,
                    axes: { x: { type: 'number', position: 'bottom' }, y: { type: 'number', position: 'left' } },
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                },
            ],
            [
                'log',
                {
                    data: NUMERIC_DATA,
                    axes: { x: { type: 'log', position: 'bottom' }, y: { type: 'number', position: 'left' } },
                    series: [{ type: 'line', xKey: 'y', yKey: 'x' }],
                },
            ],
            [
                'time',
                {
                    data: TIME_DATA,
                    axes: { x: { type: 'time', position: 'bottom' }, y: { type: 'number', position: 'left' } },
                    series: [{ type: 'line', xKey: 'date', yKey: 'value' }],
                },
            ],
        ];

        it.each(continuousAxes)('reports no groupPercentage on a %s axis', async (_name, options) => {
            await createChartWithClickListener(options);
            await clickAtEmptyPlot();

            const [{ coordinates }] = popClickEvents();
            expect(coordinates.x.value).toBeDefined();
            expect(coordinates.x.groupPercentage).toBeUndefined();
        });

        describe('axis with no visible series', () => {
            const DUAL_AXIS_DATA = [
                { month: 'Jan', unitsSold: 120, revenue: 18000 },
                { month: 'Feb', unitsSold: 145, revenue: 21500 },
                { month: 'Mar', unitsSold: 132, revenue: 19800 },
            ];

            const dualAxisOptions = (visible: { y: boolean; y2: boolean }): AgCartesianChartOptions => ({
                data: DUAL_AXIS_DATA,
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                    y2: { type: 'number', position: 'right' },
                },
                series: [
                    { type: 'bar', xKey: 'month', yKey: 'unitsSold', visible: visible.y },
                    { type: 'line', xKey: 'month', yKey: 'revenue', yKeyAxis: 'y2', visible: visible.y2 },
                ],
            });

            // Asserted instead of the object: `toEqual` cannot tell `{}` from `{ y: undefined }`.
            const sortedAxisKeys = (coordinates: object) => Object.keys(coordinates).sort((a, b) => a.localeCompare(b));

            it('reports a coordinate for every axis while both series are visible', async () => {
                await createChartWithClickListener(dualAxisOptions({ y: true, y2: true }));
                await clickAtEmptyPlot();

                const [{ coordinates }] = popClickEvents();
                expect(sortedAxisKeys(coordinates)).toEqual(['x', 'y', 'y2']);
                expect(coordinates.y.value).toEqual(expect.any(Number));
                expect(coordinates.y2.value).toEqual(expect.any(Number));
            });

            it('reports y as undefined when the primary y series is hidden', async () => {
                await createChartWithClickListener(dualAxisOptions({ y: false, y2: true }));
                await clickAtEmptyPlot();

                const [{ coordinates }] = popClickEvents();
                expect(sortedAxisKeys(coordinates)).toEqual(['x', 'y', 'y2']);
                expect(coordinates.y).toBeUndefined();
                expect(coordinates.y2.value).toEqual(expect.any(Number));
            });

            it('reports y2 as undefined when the secondary y series is hidden', async () => {
                await createChartWithClickListener(dualAxisOptions({ y: true, y2: false }));
                await clickAtEmptyPlot();

                const [{ coordinates }] = popClickEvents();
                expect(sortedAxisKeys(coordinates)).toEqual(['x', 'y', 'y2']);
                expect(coordinates.y2).toBeUndefined();
                expect(coordinates.y.value).toEqual(expect.any(Number));
            });
        });
    });

    describe('AG-16337 listeners undefined update', () => {
        it('should handle chart-level listeners set to undefined', async () => {
            const chartClick = vi.fn();
            const options: AgCartesianChartOptions = {
                data: [
                    {
                        xValue: 'category',
                        yValue: 1,
                    },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'xValue',
                        yKey: 'yValue',
                    },
                ],
                listeners: {
                    click: chartClick,
                },
            };
            const agChartInstance = await createChart(options);
            prepareTestOptions(options);
            chart = deproxy(agChartInstance);

            expect(chart.listeners.click).toBeDefined();

            chartClick.mockClear();

            await agChartInstance.update({
                ...options,
                listeners: undefined,
            });
            await waitForChartStability(chart);

            expect(chart.listeners.click).toBeUndefined();

            await clickAction(100, 100)(agChartInstance);
            await waitForChartStability(chart);
            expect(chartClick).not.toHaveBeenCalled();
        });

        it('should handle series-level listeners set to undefined', async () => {
            const seriesNodeClick = vi.fn();
            const options: AgCartesianChartOptions = {
                data: [
                    {
                        xValue: 'category',
                        yValue: 1,
                    },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'xValue',
                        yKey: 'yValue',
                        listeners: {
                            seriesNodeClick: seriesNodeClick,
                        },
                    },
                ],
            };
            const agChartInstance = await createChart(options);
            prepareTestOptions(options);
            chart = deproxy(agChartInstance);

            expect(chart.series[0].options.listeners?.seriesNodeClick).toBeDefined();

            await agChartInstance.update({
                ...options,
                series: [
                    {
                        ...options.series![0],
                        listeners: undefined,
                    },
                ],
            });
            await waitForChartStability(chart);

            expect(chart.series[0].options.listeners?.seriesNodeClick).toBeUndefined();
        });

        it('should handle both chart and series listeners set to undefined', async () => {
            const chartClick = vi.fn();
            const seriesNodeClick = vi.fn();
            const options: AgCartesianChartOptions = {
                data: [
                    {
                        xValue: 'category',
                        yValue: 1,
                    },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'xValue',
                        yKey: 'yValue',
                        listeners: {
                            seriesNodeClick: seriesNodeClick,
                        },
                    },
                ],
                listeners: {
                    click: chartClick,
                },
            };
            const agChartInstance = await createChart(options);
            prepareTestOptions(options);
            chart = deproxy(agChartInstance);

            expect(chart.listeners.click).toBeDefined();
            expect(chart.series[0].options.listeners?.seriesNodeClick).toBeDefined();

            chartClick.mockClear();
            seriesNodeClick.mockClear();

            await agChartInstance.update({
                ...options,
                listeners: undefined,
                series: [
                    {
                        ...options.series![0],
                        listeners: undefined,
                    },
                ],
            });
            await waitForChartStability(chart);

            expect(chart.listeners.click).toBeUndefined();
            expect(chart.series[0].options.listeners?.seriesNodeClick).toBeUndefined();

            await clickAction(200, 200)(agChartInstance);
            await waitForChartStability(chart);
            expect(chartClick).not.toHaveBeenCalled();
            expect(seriesNodeClick).not.toHaveBeenCalled();
        });

        it('should drop non-function listeners when options are applied', async () => {
            const options: AgCartesianChartOptions = {
                data: [{ xValue: 'category', yValue: 1 }],
                series: [
                    {
                        type: 'bar',
                        xKey: 'xValue',
                        yKey: 'yValue',
                        listeners: { seriesNodeClick: 'not-a-function' as never },
                    },
                ],
                listeners: { click: 'not-a-function' as never, doubleClick: undefined },
            };
            const agChartInstance = await createChart(options);
            chart = deproxy(agChartInstance);

            expectWarningsCalls().toMatchInlineSnapshot(`
              [
                [
                  "AG Charts - Option \`series[0].listeners.seriesNodeClick\` cannot be set to \`"not-a-function"\`; expecting a function, ignoring.",
                ],
                [
                  "AG Charts - Option \`listeners.click\` cannot be set to \`"not-a-function"\`; expecting a function, ignoring.",
                ],
              ]
            `);

            expect(chart.listeners.click).toBeUndefined();
            expect(chart.series[0].options.listeners?.seriesNodeClick).toBeUndefined();
        });

        it('should keep firing chart-level listeners after clearing user series listeners', async () => {
            const seriesNodeClick = vi.fn();
            const seriesVisibilityChange = vi.fn();
            const options: AgCartesianChartOptions = {
                data: [
                    {
                        xValue: 'category',
                        yValue: 1,
                    },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'xValue',
                        yKey: 'yValue',
                        listeners: {
                            seriesNodeClick: seriesNodeClick,
                        },
                    },
                ],
                listeners: {
                    seriesVisibilityChange: seriesVisibilityChange,
                },
            };
            const agChartInstance = await createChart(options);
            prepareTestOptions(options);
            chart = deproxy(agChartInstance);

            expect(chart.series[0].options.listeners?.seriesNodeClick).toBeDefined();
            expect(chart.listeners.seriesVisibilityChange).toBeDefined();

            await agChartInstance.update({
                ...options,
                series: [
                    {
                        ...options.series![0],
                        listeners: undefined,
                    },
                ],
            });
            await waitForChartStability(chart);

            expect(chart.series[0].options.listeners?.seriesNodeClick).toBeUndefined();

            // Clearing the series listeners must not disturb the chart-level ones.
            expect(chart.listeners.seriesVisibilityChange).toBe(seriesVisibilityChange);
        });
    });

    describe('Transaction validation', () => {
        let chartProxy: AgChartInstance;

        beforeEach(async () => {
            const chartOptions: {
                data: { x: number; y: number }[];
                series: any[];
            } = {
                data: [
                    { x: 1, y: 10 },
                    { x: 2, y: 20 },
                    { x: 3, y: 30 },
                ],
                series: [
                    {
                        type: 'line',
                        xKey: 'x',
                        yKey: 'y',
                    },
                ],
            };

            chartProxy = await createChart(chartOptions);
            chart = deproxy(chartProxy);
        });

        describe('addIndex validation', () => {
            it('should throw synchronously for unsafe integers beyond MAX_SAFE_INTEGER', () => {
                expect(() =>
                    chartProxy.applyTransaction({
                        add: [{ x: 4, y: 40 }],
                        addIndex: Number.MAX_SAFE_INTEGER + 1,
                    })
                ).toThrow('safe non-negative integer');
            });

            it('should throw synchronously for extremely large numbers', () => {
                expect(() =>
                    chartProxy.applyTransaction({
                        add: [{ x: 4, y: 40 }],
                        addIndex: 1e100,
                    })
                ).toThrow('safe non-negative integer');
            });

            it('should throw synchronously for NaN', () => {
                expect(() =>
                    chartProxy.applyTransaction({
                        add: [{ x: 4, y: 40 }],
                        addIndex: Number.NaN,
                    })
                ).toThrow('safe non-negative integer');
            });

            it('should throw synchronously for Infinity', () => {
                expect(() =>
                    chartProxy.applyTransaction({
                        add: [{ x: 4, y: 40 }],
                        addIndex: Infinity,
                    })
                ).toThrow('safe non-negative integer');
            });

            it('should throw synchronously for negative Infinity', () => {
                expect(() =>
                    chartProxy.applyTransaction({
                        add: [{ x: 4, y: 40 }],
                        addIndex: -Infinity,
                    })
                ).toThrow('safe non-negative integer');
            });

            it('should throw synchronously for negative numbers', () => {
                expect(() =>
                    chartProxy.applyTransaction({
                        add: [{ x: 4, y: 40 }],
                        addIndex: -1,
                    })
                ).toThrow('safe non-negative integer');
            });

            it('should throw synchronously for decimal numbers', () => {
                expect(() =>
                    chartProxy.applyTransaction({
                        add: [{ x: 4, y: 40 }],
                        addIndex: 1.5,
                    })
                ).toThrow('safe non-negative integer');
            });

            it('should throw synchronously for addIndex without add array', () => {
                expect(() => chartProxy.applyTransaction({ addIndex: 5 })).toThrow('requires a non-empty "add" array');
            });

            it('should throw synchronously for addIndex with null add array', () => {
                expect(() =>
                    chartProxy.applyTransaction({
                        // Deliberately invalid: the transaction is validated at runtime, not by its type.
                        add: null as unknown as AgDataTransaction['add'],
                        addIndex: 5,
                    })
                ).toThrow('requires a non-empty "add" array');
            });

            it('should throw synchronously for addIndex with empty add array', () => {
                expect(() =>
                    chartProxy.applyTransaction({
                        add: [],
                        addIndex: 5,
                    })
                ).toThrow('requires a non-empty "add" array');
            });

            it('should accept MAX_SAFE_INTEGER', async () => {
                // Should not throw - will append since way beyond data length
                await expect(
                    chartProxy.applyTransaction({
                        add: [{ x: 4, y: 40 }],
                        addIndex: Number.MAX_SAFE_INTEGER,
                    })
                ).resolves.not.toThrow();
                await waitForChartStability(chart);

                expect(chart.data.data).toHaveLength(4);
                expect(chart.data.data[3]).toEqual({ x: 4, y: 40 });
            });

            it('should accept valid addIndex at beginning', async () => {
                await expect(
                    chartProxy.applyTransaction({
                        add: [{ x: 0, y: 0 }],
                        addIndex: 0,
                    })
                ).resolves.not.toThrow();
                await waitForChartStability(chart);

                expect(chart.data.data).toHaveLength(4);
                expect(chart.data.data[0]).toEqual({ x: 0, y: 0 });
            });

            it('should accept valid addIndex in middle', async () => {
                await expect(
                    chartProxy.applyTransaction({
                        add: [{ x: 1.5, y: 15 }],
                        addIndex: 1,
                    })
                ).resolves.not.toThrow();
                await waitForChartStability(chart);

                expect(chart.data.data).toHaveLength(4);
                expect(chart.data.data[1]).toEqual({ x: 1.5, y: 15 });
            });

            it('should accept valid addIndex at end (append)', async () => {
                await expect(
                    chartProxy.applyTransaction({
                        add: [{ x: 4, y: 40 }],
                        addIndex: 3,
                    })
                ).resolves.not.toThrow();
                await waitForChartStability(chart);

                expect(chart.data.data).toHaveLength(4);
                expect(chart.data.data[3]).toEqual({ x: 4, y: 40 });
            });

            it('should accept addIndex beyond data length (append)', async () => {
                await expect(
                    chartProxy.applyTransaction({
                        add: [{ x: 4, y: 40 }],
                        addIndex: 100,
                    })
                ).resolves.not.toThrow();
                await waitForChartStability(chart);

                expect(chart.data.data).toHaveLength(4);
                expect(chart.data.data[3]).toEqual({ x: 4, y: 40 });
            });
        });

        // Every cast below passes deliberately invalid input: the transaction is validated at runtime, not by its type.
        describe('other transaction validation', () => {
            it('should throw synchronously for non-object transaction', () => {
                expect(() => chartProxy.applyTransaction(null as unknown as AgDataTransaction)).toThrow(
                    'applyTransaction expects a transaction object'
                );
            });

            it('should throw synchronously for non-array add', () => {
                expect(() =>
                    chartProxy.applyTransaction({
                        add: { x: 4, y: 40 } as unknown as AgDataTransaction['add'],
                    })
                ).toThrow('"add" must be an array');
            });

            it('should throw synchronously for non-array remove', () => {
                expect(() =>
                    chartProxy.applyTransaction({
                        remove: { x: 1, y: 10 } as unknown as AgDataTransaction['remove'],
                    })
                ).toThrow('"remove" must be an array');
            });

            it('should throw synchronously for non-array update', () => {
                expect(() =>
                    chartProxy.applyTransaction({
                        update: { x: 1, y: 10 } as unknown as AgDataTransaction['update'],
                    })
                ).toThrow('"update" must be an array');
            });

            it('should throw synchronously for invalid addIndex', () => {
                expect(() =>
                    chartProxy.applyTransaction({
                        add: [{ x: 4, y: 40 }],
                        addIndex: -1,
                    })
                ).toThrow('"addIndex" must be a safe non-negative integer');
            });

            it('should throw synchronously for addIndex without add', () => {
                expect(() =>
                    chartProxy.applyTransaction({
                        addIndex: 0,
                    })
                ).toThrow('"addIndex" requires a non-empty "add" array');
            });

            it('should accept empty update array', async () => {
                await expect(
                    chartProxy.applyTransaction({
                        update: [],
                    })
                ).resolves.not.toThrow();
                await waitForChartStability(chart);

                expect(chart.data.data).toHaveLength(3);
            });

            it('should accept empty transaction', async () => {
                // Empty transaction is allowed but does nothing
                await expect(chartProxy.applyTransaction({})).resolves.not.toThrow();
                await waitForChartStability(chart);

                expect(chart.data.data).toHaveLength(3);
            });
        });

        describe('getOptions data synchronization', () => {
            it('should return updated data in getOptions after add transaction', async () => {
                const initialOptions = chartProxy.getOptions();
                expect(initialOptions.data).toHaveLength(3);

                await chartProxy.applyTransaction({
                    add: [{ x: 4, y: 40 }],
                });
                await waitForChartStability(chart);

                const updatedOptions = chartProxy.getOptions();
                expect(updatedOptions.data).toBeDefined();
                expect(updatedOptions.data!).toHaveLength(4);
                expect(updatedOptions.data![3]).toEqual({ x: 4, y: 40 });
            });

            it('should return updated data in getOptions after remove transaction', async () => {
                const initialData = chartProxy.getOptions().data!;
                const itemToRemove = initialData[0];

                await chartProxy.applyTransaction({
                    remove: [itemToRemove],
                });
                await waitForChartStability(chart);

                const updatedOptions = chartProxy.getOptions();
                expect(updatedOptions.data).toBeDefined();
                expect(updatedOptions.data!).toHaveLength(2);
                expect(updatedOptions.data!).not.toContainEqual(itemToRemove);
            });

            it('should return updated data in getOptions after update transaction', async () => {
                const initialData = chartProxy.getOptions().data!;
                const itemToUpdate = initialData[1];
                itemToUpdate.y = 25;

                await chartProxy.applyTransaction({
                    update: [itemToUpdate],
                });
                await waitForChartStability(chart);

                const updatedOptions = chartProxy.getOptions();
                expect(updatedOptions.data).toBeDefined();
                expect(updatedOptions.data!).toHaveLength(3);
                expect(updatedOptions.data![1].y).toBe(25);
            });

            it('should return updated data in getOptions after combined transaction', async () => {
                const initialData = chartProxy.getOptions().data!;
                const itemToRemove = initialData[0];
                const itemToUpdate = initialData[1];
                itemToUpdate.y = 25;

                await chartProxy.applyTransaction({
                    remove: [itemToRemove],
                    update: [itemToUpdate],
                    add: [{ x: 4, y: 40 }],
                });
                await waitForChartStability(chart);

                const updatedOptions = chartProxy.getOptions();
                expect(updatedOptions.data).toBeDefined();
                expect(updatedOptions.data!).toHaveLength(3);
                expect(updatedOptions.data!).not.toContainEqual(itemToRemove);
                expect(updatedOptions.data![0].y).toBe(25);
                expect(updatedOptions.data![2]).toEqual({ x: 4, y: 40 });
            });
        });

        describe('pie chart transactions', () => {
            let pieChartProxy: AgChartInstance;
            let pieChart: Chart;

            beforeEach(async () => {
                const pieChartOptions: {
                    data: { category: string; value: number }[];
                    series: any[];
                } = {
                    data: [
                        { category: 'A', value: 10 },
                        { category: 'B', value: 20 },
                        { category: 'C', value: 30 },
                    ],
                    series: [
                        {
                            type: 'pie',
                            angleKey: 'value',
                            calloutLabelKey: 'category',
                        },
                    ],
                };

                pieChartProxy = await createChart(pieChartOptions);
                pieChart = deproxy(pieChartProxy);
            });

            afterEach(() => {
                if (pieChartProxy != null) {
                    pieChartProxy.destroy();
                }
            });

            it('should update pie chart data with add transaction', async () => {
                const initialOptions = pieChartProxy.getOptions();
                expect(initialOptions.data).toHaveLength(3);

                await pieChartProxy.applyTransaction({
                    add: [{ category: 'D', value: 40 }],
                });
                await waitForChartStability(pieChart);

                const updatedOptions = pieChartProxy.getOptions();
                expect(updatedOptions.data).toBeDefined();
                expect(updatedOptions.data!).toHaveLength(4);
                expect(updatedOptions.data![3]).toEqual({ category: 'D', value: 40 });
            });

            it('should update pie chart data with remove transaction', async () => {
                const initialData = pieChartProxy.getOptions().data!;
                const itemToRemove = initialData[0];

                await pieChartProxy.applyTransaction({
                    remove: [itemToRemove],
                });
                await waitForChartStability(pieChart);

                const updatedOptions = pieChartProxy.getOptions();
                expect(updatedOptions.data).toBeDefined();
                expect(updatedOptions.data!).toHaveLength(2);
                expect(updatedOptions.data!).not.toContainEqual(itemToRemove);
            });

            it('should update pie chart data with update transaction', async () => {
                const initialData = pieChartProxy.getOptions().data!;
                const itemToUpdate = initialData[1];
                itemToUpdate.value = 25;

                await pieChartProxy.applyTransaction({
                    update: [itemToUpdate],
                });
                await waitForChartStability(pieChart);

                const updatedOptions = pieChartProxy.getOptions();
                expect(updatedOptions.data).toBeDefined();
                expect(updatedOptions.data!).toHaveLength(3);
                expect(updatedOptions.data![1].value).toBe(25);
            });

            it('should not add empty segments when adding valid data', async () => {
                const initialOptions = pieChartProxy.getOptions();
                expect(initialOptions.data).toHaveLength(3);

                await pieChartProxy.applyTransaction({
                    add: [{ category: 'D', value: 40 }],
                });
                await waitForChartStability(pieChart);

                const updatedOptions = pieChartProxy.getOptions();
                expect(updatedOptions.data).toBeDefined();
                expect(updatedOptions.data!).toHaveLength(4);

                for (const item of updatedOptions.data!) {
                    expect(item.value).toBeGreaterThan(0);
                }
            });

            it('should apply transactions made without waiting for each other', async () => {
                const [itemToRemove, itemToUpdate] = pieChartProxy.getOptions().data!;
                itemToUpdate.value = 25;

                await Promise.all([
                    pieChartProxy.applyTransaction({ add: [{ category: 'D', value: 40 }] }),
                    pieChartProxy.applyTransaction({ remove: [itemToRemove] }),
                    pieChartProxy.applyTransaction({ update: [itemToUpdate] }),
                ]);
                await waitForChartStability(pieChart);

                expect(pieChart.data.data).toEqual([
                    { category: 'B', value: 25 },
                    { category: 'C', value: 30 },
                    { category: 'D', value: 40 },
                ]);
            });

            it('should apply a transaction made while a data update is pending', async () => {
                await Promise.all([
                    pieChartProxy.applyTransaction({ add: [{ category: 'D', value: 40 }] }),
                    pieChartProxy.updateDelta({ data: [{ category: 'E', value: 50 }] }),
                    pieChartProxy.applyTransaction({ add: [{ category: 'F', value: 60 }] }),
                ]);
                await waitForChartStability(pieChart);

                expect(pieChart.data.data).toEqual([
                    { category: 'E', value: 50 },
                    { category: 'F', value: 60 },
                ]);
            });

            it('should apply a transaction to the chart data after an update without data', async () => {
                const { data: _data, ...options } = pieChartProxy.getOptions();
                await pieChartProxy.update(options);
                await pieChartProxy.applyTransaction({ add: [{ category: 'D', value: 40 }] });
                await waitForChartStability(pieChart);

                expect(pieChart.data.data).toEqual([
                    { category: 'A', value: 10 },
                    { category: 'B', value: 20 },
                    { category: 'C', value: 30 },
                    { category: 'D', value: 40 },
                ]);
            });
        });
    });

    describe('displayNullData option', () => {
        it('should not generate warnings when using displayNullData', async () => {
            const options: AgCartesianChartOptions = {
                container: document.body,
                data: [
                    { x: null, y: 1 },
                    { x: 'a', y: 2 },
                ],
                series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                // `displayNullData` is an internal option, absent from the public types.
                displayNullData: true,
            } as AgCartesianChartOptions;

            chart = deproxy(await createChart(options));
            expectWarningsCalls().toMatchInlineSnapshot(`[]`);
        });
    });
    describe('ariaLabel', () => {
        const barOptions: AgCartesianChartOptions = {
            data: [
                { x: 'A', y: 10 },
                { x: 'B', y: 20 },
            ],
            series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
        };
        const pieOptions: AgStandaloneChartOptions = {
            data: [
                { label: 'A', value: 10 },
                { label: 'B', value: 20 },
            ],
            series: [{ type: 'pie', angleKey: 'value', legendItemKey: 'label' }],
        };

        it.each([
            ['a cartesian chart', barOptions],
            ['a pie chart', pieOptions],
        ])('replaces the generated accessible name of %s, keeping its description', async (_name, options) => {
            const captions = {
                title: { text: 'Q3 revenue' },
                subtitle: { text: 'Europe' },
                footnote: { text: 'Unaudited' },
            };
            chart = deproxy(await createChart({ ...options, ...captions, ariaLabel: 'Sales' }));

            expect(getChartAriaLabel(chart)).toBe('Sales');
            expect(getChartAriaDescription(chart)).toBe('Europe Unaudited');
        });

        it('keeps the generated accessible name when empty', async () => {
            chart = deproxy(await createChart({ ...barOptions, ariaLabel: '' }));

            expect(getChartAriaLabel(chart)).toBe('chart, 1 series');
        });

        it('follows updates to the option', async () => {
            const proxy = await createChart(barOptions);
            chart = deproxy(proxy);

            await proxy.update(prepareTestOptions({ ...barOptions, ariaLabel: 'Sales' }));
            await waitForChartStability(proxy);
            expect(getChartAriaLabel(chart)).toBe('Sales');

            await proxy.update(prepareTestOptions({ ...barOptions }));
            await waitForChartStability(proxy);
            expect(getChartAriaLabel(chart)).toBe('chart, 1 series');
        });
    });
});

describe('Chart destroy() / performUpdate() race condition', () => {
    setupMockConsole();
    setupMockCanvas();

    const data = [
        { x: 'A', y: 10 },
        { x: 'B', y: 20 },
        { x: 'C', y: 30 },
    ];

    // Bespoke: no `prepareTestOptions`, so the chart is created with the bare options and the document body as container.
    async function testDestroyRace(seriesType: 'bar' | 'area' | 'line') {
        const proxy = AgCharts.create({
            container: document.body,
            data,
            series: [{ type: seriesType, xKey: 'x', yKey: 'y' }],
        }) as AgChartProxy;
        const innerChart = deproxy(proxy);
        await waitForChartStability(innerChart);

        // Spy on the prototype so vitest can restore it after the test even if the chart
        // instance gets frozen by Object.freeze(this) inside performTeardown.
        const chartProto = Object.getPrototypeOf(innerChart);
        const origProcessData = chartProto.processData;
        vi.spyOn(chartProto, 'processData').mockImplementationOnce(function (this: any) {
            // Fire destroy() while the pipeline is paused on the processData await.
            innerChart.destroy();
            return origProcessData.call(this) as Promise<void>;
        });

        innerChart.update(ChartUpdateType.FULL);

        // waitForChartStability returns as soon as `destroyed` is true; the deferred
        // performTeardown (queued behind the mutex by destroy()) still needs to drain.
        await waitForChartStability(innerChart);
        await waitForUpdateQueueDrain(innerChart);

        // Implicit assertion: a TypeError from a cleared series would reach Logger.error, and
        // setupMockConsole's afterEach fails on any unexpected console.error.
    }

    it.each(['bar', 'area', 'line'] as const)(
        'does not throw TypeError when destroy() races with a %s series update',
        testDestroyRace
    );
});

describe('render deadline', () => {
    setupMockConsole();
    setupMockCanvas();

    const proxies: { destroy(): void }[] = [];

    afterEach(() => {
        for (const proxy of proxies.splice(0)) {
            proxy.destroy();
        }
    });

    function busyWait(ms: number) {
        const end = performance.now() + ms;
        while (performance.now() < end);
    }

    function slowFormatter() {
        return vi.fn(({ value }: { value: unknown }) => {
            busyWait(5);
            return String(value);
        });
    }

    /** Tags `options`, for a create or an update, with a deadline `deadlineMs` from now. */
    function withDeadline<T extends object>(options: T, deadlineMs: number | undefined): T {
        return deadlineMs == null ? options : { ...options, [RENDER_DEADLINE]: performance.now() + deadlineMs };
    }

    function chartOptions(
        formatter?: ReturnType<typeof slowFormatter>,
        series?: Partial<AgBarSeriesOptions>
    ): AgCartesianChartOptions {
        return prepareTestOptions(
            {
                data: Array.from({ length: formatter ? 400 : 3 }, (_, i) => ({ x: `c${i}`, y: i })),
                series: [{ type: 'bar', xKey: 'x', yKey: 'y', ...series }],
                axes: { x: { type: 'category', label: { formatter } }, y: { type: 'number' } },
            },
            document.body.appendChild(document.createElement('div'))
        );
    }

    function createWith(options: AgChartOptions, deadlineMs?: number): AgChartInstance {
        const proxy = AgCharts.create(withDeadline(options, deadlineMs));
        proxies.push(proxy);
        return proxy;
    }

    function create(deadlineMs: number | undefined, formatter?: ReturnType<typeof slowFormatter>) {
        const options = chartOptions(formatter);
        return { proxy: createWith(options, deadlineMs), container: options.container! };
    }

    const imageOf = (proxy: AgChartInstance) => deproxy(proxy).getCanvasDataURL();

    const hasRendered = (container: HTMLElement) => container.querySelector('[data-scene-renders]') != null;

    it.each([
        { other: 'a long deadline', otherMs: 60_000, shortFirst: true },
        { other: 'a long deadline', otherMs: 60_000, shortFirst: false },
        { other: 'no deadline', otherMs: undefined, shortFirst: true },
        { other: 'no deadline', otherMs: undefined, shortFirst: false },
    ])(
        'rejects only the chart whose deadline passed, beside one with $other (short first: $shortFirst)',
        async ({ otherMs, shortFirst }) => {
            const formatter = slowFormatter();
            const before = shortFirst ? undefined : create(otherMs);
            const short = create(60, formatter);
            const other = before ?? create(otherMs);

            await Promise.all([
                expect(short.proxy.waitForUpdate()).rejects.toThrow('Render deadline exceeded'),
                expect(other.proxy.waitForUpdate()).resolves.toBeUndefined(),
            ]);

            expect(formatter.mock.calls.length).toBeLessThan(100);
            expect(hasRendered(short.container)).toBe(false);
            expect(hasRendered(other.container)).toBe(true);
        }
    );

    it('stops at the next update stage when no loop inside a stage checks it', async () => {
        const deadlineMs = 1000;
        const itemStyler = vi.fn(() => {
            busyWait(deadlineMs);
            return undefined;
        });
        const options = chartOptions(undefined, { itemStyler });

        await expect(createWith(options, deadlineMs).waitForUpdate()).rejects.toThrow('Render deadline exceeded');

        expect(itemStyler).toHaveBeenCalled();
        expect(hasRendered(options.container!)).toBe(false);
    });

    it('applies in development mode, where the options are cloned', async () => {
        const restoreDebug = setAgChartsDebug('dev');
        try {
            await expect(create(60, slowFormatter()).proxy.waitForUpdate()).rejects.toThrow('Render deadline exceeded');
        } finally {
            restoreDebug();
        }
    });

    describe('an update after one that timed out', () => {
        const deadlineMs = 300;
        // Each times out in a different stage: while laying out the axes, and while updating the series.
        const slowCallbacks: [string, Mock, (callback: Mock) => AgCartesianChartOptions][] = [
            ['layout', slowFormatter(), (formatter) => chartOptions(formatter)],
            [
                'the series update',
                vi.fn(() => void busyWait(deadlineMs)),
                (itemStyler) => chartOptions(undefined, { itemStyler }),
            ],
        ];
        const nextOptions = (container: HTMLElement | null | undefined): AgCartesianChartOptions => ({
            ...chartOptions(undefined, { label: { enabled: true } }),
            title: { text: 'Next' },
            container,
        });

        async function expectSameAsFresh(proxy: AgChartInstance) {
            const image = imageOf(proxy);
            const fresh = createWith(nextOptions(document.body.appendChild(document.createElement('div'))));
            await fresh.waitForUpdate();
            expect(image).toBe(imageOf(fresh));
        }

        describe.each(slowCallbacks)('in %s', (_stage, callback, slowOptions) => {
            it.each([
                ['none', undefined],
                ['a new deadline', 60_000],
            ])('renders as a fresh chart does, given %s', async (_name, nextDeadlineMs) => {
                callback.mockClear();
                const options = slowOptions(callback);
                const proxy = createWith(options, deadlineMs);
                await expect(proxy.waitForUpdate()).rejects.toThrow('Render deadline exceeded');
                expect(callback).toHaveBeenCalled();

                await proxy.update(withDeadline(nextOptions(options.container), nextDeadlineMs));

                await expectSameAsFresh(proxy);
            });
        });

        it('redoes the work that was lost, when it asks for only a repaint', async () => {
            const options = nextOptions(document.body.appendChild(document.createElement('div')));
            const proxy = createWith(chartOptions());
            await proxy.waitForUpdate();
            await expect(proxy.update(withDeadline(options, 0))).rejects.toThrow('Render deadline exceeded');

            deproxy(proxy).update(ChartUpdateType.SCENE_RENDER);
            await proxy.waitForUpdate();

            await expectSameAsFresh(proxy);
        });
    });

    it('rejects the caller of the update that timed out, not of one queued behind it', async () => {
        let queued: Promise<void> | undefined;
        const formatter = slowFormatter();
        const { proxy, container } = create(300, formatter);
        formatter.mockImplementationOnce(() => {
            queued = proxy.update({ ...chartOptions(), container });
            return '';
        });

        await expect(proxy.waitForUpdate()).rejects.toThrow('Render deadline exceeded');
        expect(queued).toBeDefined();
        await expect(queued).resolves.toBeUndefined();
        await expect(proxy.waitForUpdate()).resolves.toBeUndefined();
    });

    it('keeps rejecting for a timed-out update until there is another', async () => {
        const { proxy } = create(0);
        await expect(proxy.waitForUpdate()).rejects.toThrow('Render deadline exceeded');
        await expect(proxy.waitForUpdate()).rejects.toThrow('Render deadline exceeded');

        await expect(proxy.applyTransaction({ add: [{ x: 'new', y: 1 }] })).resolves.toBeUndefined();
        await expect(proxy.waitForUpdate()).resolves.toBeUndefined();
    });

    it('does not reach the work that follows an update that met its deadline', async () => {
        const deadlineMs = 2000;
        const { proxy } = create(deadlineMs);
        await proxy.waitForUpdate();
        const clock = vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 2 * deadlineMs);

        try {
            await expect(proxy.applyTransaction({ add: [{ x: 'new', y: 1 }] })).resolves.toBeUndefined();
            await expect(proxy.updateDelta({ title: { text: 'Later' } })).resolves.toBeUndefined();
        } finally {
            clock.mockRestore();
        }
    });

    it('gives the redo passes of an update no more time, and does not count them against the next one', async () => {
        const deadlineMs = 600;
        const maxRedoPasses = 3;
        let passes = 0;
        let isTimingOut = true;
        const itemStyler = () => {
            passes++;
            if (isTimingOut) busyWait(deadlineMs / 2.5);
            if (isTimingOut || passes <= maxRedoPasses) deproxy(proxy).update(ChartUpdateType.FULL);
            return undefined;
        };
        const options = chartOptions(undefined, { itemStyler });
        options.data = options.data!.slice(0, 1);
        const proxy = createWith(options, deadlineMs);
        const onComplete = vi.fn();
        deproxy(proxy).ctx.eventsHub.on('update:settled', ({ wasShortcut }) => {
            if (!wasShortcut) onComplete();
        });

        await expect(proxy.waitForUpdate()).rejects.toThrow('Render deadline exceeded');
        await waitForUpdateQueueDrain(proxy);
        expect(passes).toBeGreaterThan(1);
        expect(onComplete).not.toHaveBeenCalled();
        expect(options.container!.querySelector('[data-update-pending="false"]')).not.toBeNull();

        // One redo pass more would log a warning, which fails the test.
        isTimingOut = false;
        passes = 0;
        await proxy.update({ ...options, title: { text: 'Next' } });
        expect(passes).toBe(maxRedoPasses + 1);
    });

    describe('given to an update', () => {
        it.each<[string, (proxy: AgChartInstance, options: AgCartesianChartOptions) => Promise<void>]>([
            ['update()', (proxy, options) => proxy.update(withDeadline(options, 60))],
            ['updateDelta()', (proxy, { data, axes }) => proxy.updateDelta(withDeadline({ data, axes }, 60))],
        ])('reaches the axes the chart already has, through %s', async (_name, update) => {
            const { proxy, container } = create(undefined);
            await proxy.waitForUpdate();
            const axis = findAxis(proxy, 'x');
            const formatter = slowFormatter();

            await expect(update(proxy, { ...chartOptions(formatter), container })).rejects.toThrow(
                'Render deadline exceeded'
            );

            expect(findAxis(proxy, 'x')).toBe(axis);
            expect(formatter.mock.calls.length).toBeLessThan(100);
        });

        it('reaches the chart built for a new chart type', async () => {
            const { proxy, container } = create(undefined);
            await proxy.waitForUpdate();
            const deadlineMs = 1000;
            const itemStyler = vi.fn(() => void busyWait(deadlineMs));
            const pie: AgChartOptions = {
                data: [{ y: 1 }, { y: 2 }],
                series: [{ type: 'pie', angleKey: 'y', itemStyler }],
                container,
            };

            await expect(proxy.update(withDeadline(pie, deadlineMs))).rejects.toThrow('Render deadline exceeded');
            expect(itemStyler).toHaveBeenCalled();
        });
    });

    it('is not carried over by a pooled chart', async () => {
        const createSparkline = (deadlineMs?: number) => {
            const container = document.body.appendChild(document.createElement('div'));
            return AgCharts.__createSparkline(withDeadline({ type: 'line', data: [1, 3, 2], container }, deadlineMs));
        };
        const timedOut = createSparkline(0);
        const pooled = deproxy(timedOut);
        await expect(timedOut.waitForUpdate()).rejects.toThrow('Render deadline exceeded');
        timedOut.destroy();

        const reused = createSparkline();
        proxies.push(reused);

        expect(deproxy(reused)).toBe(pooled);
        await expect(reused.waitForUpdate()).resolves.toBeUndefined();
    });
});

describe('validations.throwOn — runtime errors', () => {
    setupMockConsole();
    setupMockCanvas();

    let chart: Chart;
    afterEach(() => {
        vi.restoreAllMocks();
        if (chart != null) {
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    const RUNTIME_ERROR_MESSAGE = 'chart.test.ts runtime boom';

    const INITIAL_DATA = [
        { x: 'A', y: 10 },
        { x: 'B', y: 20 },
    ];
    const UPDATED_DATA = [
        { x: 'A', y: 30 },
        { x: 'B', y: 40 },
    ];

    function throwOnOptions(validations?: AgChartValidationsOptions, data = INITIAL_DATA) {
        return prepareTestOptions({
            width: 400,
            height: 300,
            data,
            series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
            ...(validations == null ? {} : { validations }),
        } as AgCartesianChartOptions);
    }

    // Throws from inside tryPerformUpdate's try block, the one path that reaches its catch rather
    // than the swallowed-callback safeCall path.
    function armProcessDataThrow(target: Chart) {
        const proto = Object.getPrototypeOf(target);
        return vi.spyOn(proto, 'processData').mockImplementationOnce(() => {
            throw new Error(RUNTIME_ERROR_MESSAGE);
        });
    }

    // setupMockConsole()'s afterEach fails the test if console.error was left with unread calls,
    // so every case that provokes one must drain it before finishing.
    function drainErrorLog() {
        const mock = console.error as Mock;
        const calls = mock.mock.calls;
        mock.mockClear();
        return calls;
    }

    // Bespoke: most tests arm a `processData` stub between `create()` and the first update, and `throwOnOptions`
    // already prepares the options that `update()` also receives, so `createChart` cannot stand in.
    it('throwOn: error resolves waitForUpdate() and update(), and throws the caught runtime error uncaught', async () => {
        const proxy = AgCharts.create(throwOnOptions({ throwOn: ['error'] })) as AgChartProxy;
        chart = deproxy(proxy);
        armProcessDataThrow(chart);

        const capture = captureUncaught();
        try {
            await expect(proxy.waitForUpdate()).resolves.toBeUndefined();
            await capture.settle();
            expect(drainErrorLog()).toHaveLength(1);
            expect(capture.uncaught.map(String)).toEqual([
                expect.stringMatching(/^Error: AG Charts - validations\.throwOn: error - .*runtime boom/),
            ]);

            armProcessDataThrow(chart);
            await expect(proxy.update(throwOnOptions({ throwOn: ['error'] }, UPDATED_DATA))).resolves.toBeUndefined();
            await capture.settle();
            expect(drainErrorLog()).toHaveLength(1);
            expect(capture.uncaught).toHaveLength(2);

            // processData is left unmocked for this pass, so nothing new escapes.
            await expect(proxy.update(throwOnOptions({ throwOn: ['error'] }, INITIAL_DATA))).resolves.toBeUndefined();
            await capture.settle();
            expect(capture.uncaught).toHaveLength(2);
        } finally {
            capture.restore();
        }
    });

    it('writes the console record and records the overlay issue as well as throwing — fail-fast suppresses nothing', async () => {
        const proxy = AgCharts.create(throwOnOptions({ throwOn: ['error'], showOverlayOn: ['error'] })) as AgChartProxy;
        chart = deproxy(proxy);
        armProcessDataThrow(chart);

        const capture = captureUncaught();
        try {
            await proxy.waitForUpdate();
            await capture.settle();
        } finally {
            capture.restore();
        }
        expect(capture.uncaught).toHaveLength(1);

        const errorCalls = drainErrorLog();
        expect(errorCalls).toHaveLength(1);
        expect(errorCalls[0].some((arg) => String(arg).includes(RUNTIME_ERROR_MESSAGE))).toBe(true);

        expect(chart.ctx.validations.hasVisibleIssues()).toBe(true);
        const visible = chart.ctx.validations.getVisibleIssues();
        expect(visible.error.some((issue) => issue.message.includes(RUNTIME_ERROR_MESSAGE))).toBe(true);
    });

    it('leaves default (empty throwOn) behaviour unchanged — waitForUpdate() resolves through a caught runtime error', async () => {
        const proxy = AgCharts.create(throwOnOptions()) as AgChartProxy;
        chart = deproxy(proxy);
        armProcessDataThrow(chart);

        const capture = captureUncaught();
        try {
            await expect(proxy.waitForUpdate()).resolves.toBeUndefined();
            await capture.settle();
        } finally {
            capture.restore();
        }
        expect(capture.uncaught).toHaveLength(0);
        expect(drainErrorLog()).toHaveLength(1);
    });

    it('prefixes, logs and throws uncaught for a datum getter that throws on a warm updateDelta', async () => {
        let boom = false;
        const rows = [
            { x: 'A', y: 10 },
            {
                x: 'B',
                get y() {
                    if (boom) throw new Error(RUNTIME_ERROR_MESSAGE);
                    return 20;
                },
            },
        ];

        const proxy = AgCharts.create(throwOnOptions({ throwOn: ['error'] }, rows)) as AgChartProxy;
        chart = deproxy(proxy);
        await proxy.waitForUpdate();
        drainErrorLog();

        const capture = captureUncaught();
        try {
            boom = true;
            await expect(proxy.updateDelta({ data: rows.slice() })).resolves.toBeUndefined();
            boom = false;
            await capture.settle();
        } finally {
            capture.restore();
        }
        expect(capture.uncaught.map(String)).toEqual([
            expect.stringMatching(/^Error: AG Charts - validations\.throwOn: error - .*runtime boom/),
        ]);

        const errorCalls = drainErrorLog();
        expect(errorCalls.length).toBeGreaterThan(0);
        expect(errorCalls.some((call) => call.some((arg) => String(arg).includes(RUNTIME_ERROR_MESSAGE)))).toBe(true);
    });
});

describe('validations.issueRaised', () => {
    setupMockConsole();
    setupMockCanvas();

    let chart: Chart;
    afterEach(() => {
        chart?.destroy();
    });

    it('fires for a runtime error caught in tryPerformUpdate(), regardless of consoleOn/showOverlayOn', async () => {
        const issueRaised = vi.fn();
        const thrownError = new Error('processData boom');

        // Bespoke: unprepared options, which `createChart` would prepare.
        const proxy = AgCharts.create({
            container: document.body,
            data: [
                { x: 'A', y: 10 },
                { x: 'B', y: 20 },
            ],
            series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
            validations: {
                consoleOn: [],
                showOverlayOn: [],
                issueRaised,
            },
        }) as AgChartProxy;
        chart = deproxy(proxy);
        await waitForChartStability(chart);

        const chartProto = Object.getPrototypeOf(chart);
        vi.spyOn(chartProto, 'processData').mockImplementationOnce(() => {
            throw thrownError;
        });

        chart.update(ChartUpdateType.FULL);
        await waitForChartStability(chart);

        expect(issueRaised).toHaveBeenCalledWith({ severity: 'error', message: thrownError.message });
    });
});

describe('AG-17830 QA — validations.issueRaised', () => {
    setupMockConsole();
    setupMockCanvas();

    const created: AgChartProxy[] = [];
    let capture: ReturnType<typeof captureUncaught>;
    beforeEach(() => {
        capture = captureUncaught();
    });
    afterEach(() => {
        capture.restore();
        for (const proxy of created.splice(0)) proxy.destroy();
    });

    // Bespoke: creates synchronously without `prepareTestOptions` or a stability wait, to observe failures raised
    // during `AgCharts.create` itself.
    // Every chart a test creates, including those a listener creates re-entrantly, so all are destroyed.
    function create(options: AgCartesianChartOptions) {
        const proxy = AgCharts.create(options) as AgChartProxy;
        created.push(proxy);
        return proxy;
    }

    const failFastWarnings = (count: number) =>
        Array.from({ length: count }, () => expect.stringMatching(/^Error: AG Charts - validations\.throwOn: warning/));

    // AC 3: the listener is never gated by a severity selection, and `throwOn` is one.
    it('fires on create() for an issue that also trips throwOn, which is thrown after create() returns', async () => {
        const issueRaised = vi.fn();

        const proxy = create({
            container: document.body,
            data: [{ x: 'A', y: 10 }],
            series: [{ type: 'bar', xKey: 'x', yKey: 'y', strokeWidth: INVALID_STROKE_WIDTH }],
            validations: { throwOn: ['warning'], issueRaised },
        });
        expect(capture.uncaught).toHaveLength(0);
        await proxy.waitForUpdate();
        await capture.settle();

        expect(issueRaised).toHaveBeenCalledWith({
            severity: 'warning',
            message: expect.stringContaining('series[0].strokeWidth'),
        });
        expect(capture.uncaught.map(String)).toEqual(failFastWarnings(1));
        expectWarningsCalls().toHaveLength(1);
    });

    // The dropped-module issue is reported to the console by `processModuleOptions` alone.
    it('fires for a dropped-module error that trips throwOn', async () => {
        const issueRaised = vi.fn();

        const proxy = create({
            container: document.body,
            data: [{ x: 'A', y: 10 }],
            series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
            zoom: { enabled: true },
            validations: { throwOn: ['error'], issueRaised },
        } as AgCartesianChartOptions);
        await proxy.waitForUpdate();
        await capture.settle();

        const errorMock = console.error as Mock;
        expect(issueRaised).toHaveBeenCalledWith({
            severity: 'error',
            message: expect.stringContaining('required modules are not registered'),
        });
        expect(errorMock).toHaveBeenCalledTimes(1);
        errorMock.mockClear();
        expect(capture.uncaught.map(String)).toEqual([
            expect.stringMatching(
                /^Error: AG Charts - validations\.throwOn: error - required modules are not registered/
            ),
        ]);
    });

    it('fires on update() for an issue that also trips throwOn', async () => {
        const issueRaised = vi.fn();
        const options: AgCartesianChartOptions = {
            container: document.body,
            data: [{ x: 'A', y: 10 }],
            series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
            validations: { throwOn: ['warning'], issueRaised },
        };
        const proxy = create(options);
        await waitForChartStability(deproxy(proxy));
        issueRaised.mockClear();

        await expect(
            proxy.update({
                ...options,
                series: [{ type: 'bar', xKey: 'x', yKey: 'y', strokeWidth: INVALID_STROKE_WIDTH }],
            })
        ).resolves.toBeUndefined();
        await capture.settle();

        expect(issueRaised).toHaveBeenCalledWith({
            severity: 'warning',
            message: expect.stringContaining('series[0].strokeWidth'),
        });
        expect(capture.uncaught.map(String)).toEqual(failFastWarnings(1));
        expectWarningsCalls().toHaveLength(1);
    });

    it('a throwing consumer callback does not displace the fail-fast error', async () => {
        const issueRaised = vi.fn(() => {
            throw new Error('consumer boom');
        });

        const proxy = create({
            container: document.body,
            data: [{ x: 'A', y: 10 }],
            series: [{ type: 'bar', xKey: 'x', yKey: 'y', strokeWidth: INVALID_STROKE_WIDTH }],
            validations: { throwOn: ['warning'], issueRaised },
        });
        await proxy.waitForUpdate();
        await capture.settle();

        expect(issueRaised).toHaveBeenCalled();
        expectWarningsCalls().toHaveLength(1);
        const errorMock = console.error as Mock;
        expect(errorMock).toHaveBeenCalledWith('AG Charts - validations.issueRaised threw an error', expect.any(Error));
        errorMock.mockClear();
        expect(capture.uncaught.map(String)).toEqual(failFastWarnings(1));
    });

    // A second chart is a separate listener registration, so it must still be told about its own
    // issues while the first chart's listener is on the stack.
    it('reports to a second chart listener from inside the first listener', async () => {
        const innerListener = vi.fn();
        const outerListener = vi.fn(() => {
            create({
                container: document.body,
                data: [{ x: 'A', y: 10 }],
                series: [{ type: 'bar', xKey: 'x', yKey: 'y', strokeWidth: INVALID_STROKE_WIDTH }],
                validations: { throwOn: ['warning'], issueRaised: innerListener },
            });
        });

        const proxy = create({
            container: document.body,
            data: [{ x: 'A', y: 10 }],
            series: [{ type: 'bar', xKey: 'x', yKey: 'y', strokeWidth: INVALID_STROKE_WIDTH }],
            validations: { throwOn: ['warning'], issueRaised: outerListener },
        });
        await proxy.waitForUpdate();
        await capture.settle();

        expect(outerListener).toHaveBeenCalledTimes(1);
        expect(innerListener).toHaveBeenCalledWith({
            severity: 'warning',
            message: expect.stringContaining('series[0].strokeWidth'),
        });
        expectWarningsCalls().toHaveLength(2);
        // Each chart throws its own; neither unwinds through the outer listener.
        expect(capture.uncaught.map(String)).toEqual(failFastWarnings(2));
    });

    // The same listener re-entering is the runaway case the guard exists for: one dispatch only.
    it('does not recurse when the listener re-applies the same failing options', async () => {
        const failingOptions = (): AgCartesianChartOptions => ({
            container: document.body,
            data: [{ x: 'A', y: 10 }],
            series: [{ type: 'bar', xKey: 'x', yKey: 'y', strokeWidth: INVALID_STROKE_WIDTH }],
            validations: { throwOn: ['warning'], issueRaised },
        });
        const issueRaised = vi.fn(() => {
            create(failingOptions());
        });

        const proxy = create(failingOptions());
        await proxy.waitForUpdate();
        await capture.settle();

        expect(issueRaised).toHaveBeenCalledTimes(1);
        expectWarningsCalls().toHaveLength(2);
        expect(capture.uncaught.map(String)).toEqual(failFastWarnings(2));
    });

    // The Angular wrapper hands a freshly bound listener to every options pass, so listener identity
    // alone cannot bound the recursion.
    it('stops recursion from a listener whose identity changes on every pass', async () => {
        const calls: unknown[] = [];
        const recurse = () =>
            create({
                container: document.body,
                data: [{ x: 'A', y: 10 }],
                series: [{ type: 'bar', xKey: 'x', yKey: 'y', strokeWidth: INVALID_STROKE_WIDTH }],
                validations: {
                    throwOn: ['warning'],
                    issueRaised: (event) => {
                        calls.push(event);
                        recurse();
                    },
                },
            });

        const proxy = recurse();
        await proxy.waitForUpdate();
        await capture.settle();

        // A fresh closure per pass defeats the listener-identity guard, so this case falls to the depth
        // backstop. Asserted as a bound rather than a count: the exact value is a safety limit, not a
        // contract, and the point is that it terminates well short of the stack.
        expect(calls.length).toBeGreaterThan(1);
        expect(calls.length).toBeLessThanOrEqual(32);
        expectWarningsCalls().toHaveLength(calls.length + 1);
        expect(capture.uncaught.map(String)).toEqual(failFastWarnings(calls.length + 1));
    });

    // An error escaping option processing bypasses `Chart.tryPerformUpdate()`'s catch, so nothing else
    // can tell the listener about it.
    it('reports an error that escapes option processing under an armed throwOn', async () => {
        const issueRaised = vi.fn();
        let boom = false;
        const rows = [
            { x: 'A', y: 10 },
            {
                x: 'B',
                get y() {
                    if (boom) throw new Error('datum exploded');
                    return 20;
                },
            },
        ];
        const options = (): AgCartesianChartOptions => ({
            container: document.body,
            width: 400,
            height: 300,
            data: rows.slice(),
            series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
            validations: { throwOn: ['error'], issueRaised },
        });

        const proxy = create(options());
        await proxy.waitForUpdate();
        issueRaised.mockClear();
        (console.error as Mock).mockClear();

        boom = true;
        await expect(proxy.updateDelta({ data: rows.slice() })).resolves.toBeUndefined();
        boom = false;
        await capture.settle();

        expect(issueRaised).toHaveBeenCalledWith({ severity: 'error', message: 'datum exploded' });
        expect(capture.uncaught.map(String)).toEqual([
            expect.stringMatching(/^Error: AG Charts - validations\.throwOn: error - datum exploded/),
        ]);
        (console.error as Mock).mockClear();
    });

    it('reports a callback that throws on the first render to both the overlay and the listener', async () => {
        const issueRaised = vi.fn();

        const proxy = create({
            container: document.body,
            data: [
                { x: 'A', y: 10 },
                { x: 'B', y: 20 },
            ],
            series: [
                {
                    type: 'bar',
                    xKey: 'x',
                    yKey: 'y',
                    itemStyler: () => {
                        throw new Error('itemStyler boom');
                    },
                },
            ],
            validations: { showOverlayOn: ['warning'], issueRaised },
        });
        const chart = deproxy(proxy);
        await waitForChartStability(chart);

        expect(issueRaised).toHaveBeenCalledWith({
            severity: 'warning',
            message: expect.stringContaining('Uncaught exception in user callback'),
        });
        expect(chart.ctx.validations.hasVisibleIssues()).toBe(true);
        expectWarningsCalls().toHaveLength(1);
    });
});
