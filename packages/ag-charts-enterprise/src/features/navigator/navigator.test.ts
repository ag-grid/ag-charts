import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type {
    AgBarSeriesOptions,
    AgCartesianChartOptions,
    AgChartInstance,
    AgLineSeriesOptions,
    AgNavigatorHandleOptions,
} from 'ag-charts-community';
import { AgCharts, BarSeriesModule, CategoryAxisModule, LineSeriesModule, NumberAxisModule } from 'ag-charts-community';
import {
    type BarNodeDatum,
    CROSSLINE_EXAMPLES,
    type CartesianTestCase,
    type UndocumentedSeriesOptions,
    cartesianChartAssertions,
    compareImageSnapshot,
    expectWarningsCalls,
    getBarSeriesContextNodeData,
    getSeriesAt,
    prepareFinancialTestOptions,
    repeat,
    runLayoutListeners,
    setupMockCanvas,
    setupMockConsole,
    waitForChartStability,
    withUndocumentedOptions,
} from 'ag-charts-community-test';
import { ChartAxisDirection, type Group, type ModuleDefinition, ModuleRegistry } from 'ag-charts-core';
import { CANVAS_WIDTH } from 'ag-charts-test';

import { getStockData } from '../../preset/test/stockData';
import { BoxPlotNode } from '../../series/box-plot/boxPlotNode';
import {
    findSceneNodes,
    getMiniChart,
    getMiniChartSeriesNodeData,
    getMiniChartSeriesOptions,
    getNavigator,
    getSeriesPlacedLabels,
} from '../../test/featureAccessors';
import { SHADOW, collectShapes, createEnterpriseChart, prepareEnterpriseTestOptions } from '../../test/utils';
import { NavigatorModule } from './navigatorModule';

const xyData = (ys: number[], key = 'y') => ys.map((y, x) => ({ x, [key]: y }));

const NAVIGATOR_MINICHART_EXAMPLES: Record<string, CartesianTestCase> = {
    SINGLE_LINE_SERIES: {
        options: {
            series: [
                {
                    type: 'line',
                    xKey: 'x',
                    yKey: 'y',
                    data: xyData([5, 7, 8, 3, 0, 2, 6, 8, 10, 9, 6]),
                },
            ],
            navigator: {
                miniChart: {},
            },
        },
        assertions: cartesianChartAssertions({ axisTypes: { x: 'category', y: 'number' }, seriesTypes: ['line'] }),
    },
    BAR_SERIES: {
        options: {
            series: [
                {
                    type: 'bar',
                    xKey: 'x',
                    yKey: 'y',
                    data: xyData([5, 7, 8, 3, 0, 2, 6, 8, 10, 9, 6]),
                },
            ],
            navigator: {
                miniChart: {},
            },
        },
        assertions: cartesianChartAssertions({ axisTypes: { x: 'category', y: 'number' }, seriesTypes: ['bar'] }),
    },
    DASHED_SERIES: {
        options: {
            series: [
                {
                    type: 'bar',
                    xKey: 'x',
                    yKey: 'bar',
                    stroke: 'black',
                    strokeWidth: 2,
                    lineDash: 'dash',
                    data: xyData([2, 3, 4, 2, 1, 1, 3, 4, 5, 4, 3], 'bar'),
                },
                {
                    type: 'line',
                    xKey: 'x',
                    yKey: 'thick',
                    strokeWidth: 5,
                    lineDash: 'dash',
                    marker: { enabled: false },
                    data: xyData([5, 7, 8, 3, 0, 2, 6, 8, 10, 9, 6], 'thick'),
                },
                {
                    type: 'line',
                    xKey: 'x',
                    yKey: 'dotted',
                    lineDash: [1, 3],
                    marker: { enabled: false },
                    data: xyData([9, 8, 6, 7, 9, 10, 9, 5, 4, 6, 8], 'dotted'),
                },
            ],
            navigator: {
                height: 80,
                miniChart: {},
            },
        },
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'category', y: 'number' },
            seriesTypes: ['bar', 'line', 'line'],
        }),
    },
    HORIZONTAL_BAR_SERIES: {
        options: {
            series: [
                {
                    type: 'bar',
                    direction: 'horizontal',
                    xKey: 'x',
                    yKey: 'y',
                    data: xyData([5, 7, 8, 3, 0, 2, 6, 8, 10, 9, 6]),
                },
            ],
            navigator: {
                miniChart: {},
            },
        },
        assertions: cartesianChartAssertions({ axisTypes: { x: 'number', y: 'category' }, seriesTypes: ['bar'] }),
    },
    MINI_CHART_WITH_CROSSLINES: {
        options: {
            series: [
                {
                    type: 'line',
                    xKey: 'x',
                    yKey: 'y',
                    data: xyData([5, 7, 8, 3, 0, 2, 6, 8, 10, 9, 6]),
                },
            ],
            navigator: {
                miniChart: {},
            },
            axes: {
                y: {
                    type: 'number',
                    position: 'left',
                    crossLines: [
                        {
                            type: 'range',
                            range: [3, 7],
                            fill: 'blue',
                            fillOpacity: 0.2,
                        },
                        {
                            type: 'line',
                            value: 5,
                            stroke: 'green',
                            strokeWidth: 2,
                        },
                    ],
                },
                x: {
                    type: 'category',
                    position: 'bottom',
                    crossLines: [
                        {
                            type: 'line',
                            value: 5,
                            stroke: 'red',
                            strokeWidth: 2,
                        },
                        {
                            type: 'range',
                            range: [3, 7],
                            fill: 'yellow',
                            fillOpacity: 0.2,
                        },
                    ],
                },
            },
        },
        assertions: cartesianChartAssertions({ axisTypes: { x: 'category', y: 'number' }, seriesTypes: ['line'] }),
    },
    LINE_AREA_SERIES: {
        options: {
            series: [
                {
                    type: 'line',
                    xKey: 'x',
                    yKey: 'y',
                    data: xyData([5, 7, 8, 3, 3, 2, 6, 8, 10, 9, 6]),
                },
                {
                    type: 'area',
                    xKey: 'x',
                    yKey: 'y',
                    data: xyData([3, 2, 1, 1, 1, 0, 2, 3, 4, 3, 4]),
                },
            ],
            navigator: {
                miniChart: {},
            },
        },
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'category', y: 'number' },
            seriesTypes: ['line', 'area'],
        }),
    },
    MINI_CHART_SERIES_OVERRIDE: {
        options: {
            series: [
                {
                    type: 'line',
                    xKey: 'x',
                    yKey: 'y',
                    data: xyData([5, 7, 8, 3, 0, 2, 6, 8, 10, 9, 6]),
                    strokeWidth: 3,
                },
                {
                    type: 'line',
                    xKey: 'x',
                    yKey: 'z',
                    data: xyData([3, 2, 1, 1, 1, 0, 2, 3, 4, 3, 4], 'z'),
                    marker: { enabled: true },
                },
            ],
            navigator: {
                miniChart: {
                    series: [{ strokeWidth: 1, stroke: 'blue' }, { stroke: 'green' }],
                },
            },
        },
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'category', y: 'number' },
            seriesTypes: ['line', 'line'],
        }),
    },
    MINI_CHART_NAVIGATOR_HANDLES: {
        options: {
            series: [
                {
                    type: 'line',
                    xKey: 'x',
                    yKey: 'y',
                    data: xyData([5, 7, 8, 3, 3, 2, 6, 8, 10, 9, 6]),
                },
                {
                    type: 'area',
                    xKey: 'x',
                    yKey: 'y',
                    data: xyData([3, 2, 1, 1, 1, 0, 2, 3, 4, 3, 4]),
                },
            ],
            navigator: {
                miniChart: {},
            },
            initialState: {
                zoom: {
                    ratioX: {
                        start: 0.2,
                        end: 0.7,
                    },
                },
            },
        },
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'category', y: 'number' },
            seriesTypes: ['line', 'area'],
        }),
    },
};

const { VALID_RANGE_CROSSLINES } = CROSSLINE_EXAMPLES;

const NAVIGATOR_ZOOM_EXAMPLES: Record<string, CartesianTestCase> = {
    NAV_ZOOMED_CROSSLINES: {
        options: {
            ...VALID_RANGE_CROSSLINES,
            navigator: { enabled: true },
            initialState: { zoom: { ratioX: { start: 0.4, end: 0.6 } } },
        },
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number' },
            seriesTypes: repeat('line', 2),
        }),
    },
    NAV_ZOOMED_NO_CROSSLINES: {
        options: {
            ...VALID_RANGE_CROSSLINES,
            navigator: { enabled: true },
            initialState: { zoom: { ratioX: { start: 0, end: 0.05 } } },
        },
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number' },
            seriesTypes: repeat('line', 2),
        }),
    },
    NAV_ZOOMED_NO_CROSSLINES_2: {
        options: {
            ...VALID_RANGE_CROSSLINES,
            navigator: { enabled: true },
            initialState: { zoom: { ratioX: { start: 0.95, end: 1 } } },
        },
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number' },
            seriesTypes: repeat('line', 2),
        }),
    },
    NAV_ZOOMED_CLIPPED_CROSSLINES_1: {
        options: {
            ...VALID_RANGE_CROSSLINES,
            navigator: { enabled: true },
            initialState: { zoom: { ratioX: { start: 0, end: 0.5 } } },
        },
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number' },
            seriesTypes: repeat('line', 2),
        }),
    },
    NAV_ZOOMED_CLIPPED_CROSSLINES_2: {
        options: {
            ...VALID_RANGE_CROSSLINES,
            navigator: { enabled: true },
            initialState: { zoom: { ratioX: { start: 0.5, end: 1 } } },
        },
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number' },
            seriesTypes: repeat('line', 2),
        }),
    },
    NAV_ZOOMED_INSIDE_CROSSLINES_1: {
        options: {
            ...VALID_RANGE_CROSSLINES,
            navigator: { enabled: true },
            initialState: { zoom: { ratioX: { start: 0.4, end: 0.6 } } },
        },
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number' },
            seriesTypes: repeat('line', 2),
        }),
    },
    NAV_ZOOMED_INSIDE_CROSSLINES_2: {
        options: {
            ...VALID_RANGE_CROSSLINES,
            navigator: { enabled: true },
            initialState: { zoom: { ratioX: { start: 0.51, end: 0.55 } } },
        },
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number' },
            seriesTypes: repeat('line', 2),
        }),
    },
    NAV_ZOOMED_EDGE_CROSSLINES_1: {
        options: {
            ...VALID_RANGE_CROSSLINES,
            navigator: { enabled: true },
            initialState: { zoom: { ratioX: { start: 0.14661198412976173, end: 0.3286788694841538 } } },
        },
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number' },
            seriesTypes: repeat('line', 2),
        }),
    },
    NAV_ZOOMED_EDGE_CROSSLINES_2: {
        options: {
            ...VALID_RANGE_CROSSLINES,
            navigator: { enabled: true },
            initialState: { zoom: { ratioX: { start: 0.15, end: 0.3286788694841538 + 0.001 } } },
        },
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number' },
            seriesTypes: repeat('line', 2),
        }),
    },
    NAV_ZOOMED_EDGE_CROSSLINES_3: {
        options: {
            ...VALID_RANGE_CROSSLINES,
            navigator: { enabled: true },
            initialState: { zoom: { ratioX: { start: 1 - 0.3286788694841538, end: 1 - 0.14661198412976173 } } },
        },
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number' },
            seriesTypes: repeat('line', 2),
        }),
    },
    NAV_ZOOMED_EDGE_CROSSLINES_4: {
        options: {
            ...VALID_RANGE_CROSSLINES,
            navigator: { enabled: true },
            initialState: { zoom: { ratioX: { start: 1 - 0.3286788694841538 - 0.006, end: 0.85 } } },
        },
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number' },
            seriesTypes: repeat('line', 2),
        }),
    },
};

describe('Navigator', () => {
    setupMockConsole();

    let chart: AgChartInstance;

    afterEach(() => {
        if (chart != null) {
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    const ctx = setupMockCanvas();

    const compare = async () => {
        await compareImageSnapshot(chart, ctx);
    };

    describe('keyboard focus', () => {
        let host: HTMLElement | undefined;

        afterEach(() => {
            host?.remove();
            host = undefined;
        });

        it('should not retain focus override on previous handle after arrow key navigation (CRT-1107)', async () => {
            const options: AgCartesianChartOptions = {
                series: [{ type: 'line', xKey: 'x', yKey: 'y', data: xyData([5, 7, 8, 3, 0, 2]) }],
                navigator: { enabled: true },
            };
            chart = await createEnterpriseChart(options);

            const toolbar = document.querySelector('.ag-charts-proxy-navigator-toolbar');
            expect(toolbar).not.toBeNull();

            const sliders = toolbar!.querySelectorAll<HTMLInputElement>('input[type="range"]');
            expect(sliders.length).toBe(3);

            const slider = sliders[0];
            slider.focus();
            expect(document.activeElement).toBe(slider);

            slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', bubbles: true }));

            expect(slider.getAttribute('data-focus-override')).not.toBe('true');
            expect(document.activeElement).not.toBe(slider);
        });

        it('restores the focus indicator on keydown inside a shadow root', async () => {
            host = document.createElement('div');
            document.body.appendChild(host);
            const container = document.createElement('div');
            host.attachShadow({ mode: 'open' }).appendChild(container);
            const options: AgCartesianChartOptions = {
                series: [{ type: 'line', xKey: 'x', yKey: 'y', data: xyData([5, 7, 8, 3, 0, 2]) }],
                navigator: { enabled: true },
            };
            chart = await createEnterpriseChart(options, container);

            const slider = container.querySelector<HTMLInputElement>(
                '.ag-charts-proxy-navigator-toolbar input[type="range"]'
            );
            expect(slider).not.toBeNull();
            slider!.focus();
            slider!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', code: 'ShiftLeft', bubbles: true }));

            expect(slider!.getAttribute('data-focus-override')).toBe('true');
        });
    });

    describe('#create', () => {
        it.each(Object.entries(NAVIGATOR_ZOOM_EXAMPLES))(
            'for %s it should create chart instance as expected',
            async (_exampleName, example) => {
                const options: AgCartesianChartOptions = { ...example.options };
                chart = await createEnterpriseChart(options);
                await example.assertions(chart);

                expectWarningsCalls().toEqual([]);
            }
        );

        it.each(Object.entries(NAVIGATOR_ZOOM_EXAMPLES))(
            'for %s it should render to canvas as expected',
            async (_exampleName, example) => {
                const options: AgCartesianChartOptions = { ...example.options };
                chart = await createEnterpriseChart(options);
                await compare();

                expectWarningsCalls().toEqual([]);
            }
        );

        it.each(Object.entries(NAVIGATOR_MINICHART_EXAMPLES))(
            'for %s it should create chart instance as expected',
            async (_exampleName, example) => {
                const options: AgCartesianChartOptions = { ...example.options };
                chart = await createEnterpriseChart(options);
                await example.assertions(chart);

                if (example.warnings) expectWarningsCalls().toEqual(example.warnings);
            }
        );

        it.each(Object.entries(NAVIGATOR_MINICHART_EXAMPLES))(
            'for %s it should render to canvas as expected',
            async (_exampleName, example) => {
                const options: AgCartesianChartOptions = { ...example.options };
                chart = await createEnterpriseChart(options);
                await compare();

                if (example.warnings) expectWarningsCalls().toEqual(example.warnings);
            }
        );
    });

    describe('mini chart cross lines', () => {
        it('gives keyboard proxies to the main chart cross lines only', async () => {
            chart = await createEnterpriseChart({
                ...NAVIGATOR_MINICHART_EXAMPLES.SINGLE_LINE_SERIES.options,
                axes: {
                    x: { type: 'category', position: 'bottom', crossLines: [{ type: 'line', value: 4 }] },
                    y: { type: 'number', position: 'left' },
                },
                listeners: { crossLineClick: () => {} },
            });

            expect(document.querySelectorAll('.ag-charts-proxy-cross-lines button').length).toBe(1);
        });
    });

    describe('mini chart toggling', () => {
        it('disables and re-enables the mini chart without errors', async () => {
            const base: AgCartesianChartOptions = {
                ...NAVIGATOR_MINICHART_EXAMPLES.SINGLE_LINE_SERIES.options,
                navigator: { enabled: true, miniChart: { enabled: true } },
            };
            chart = await createEnterpriseChart(base);
            const miniChart = getMiniChart(chart);
            expect(miniChart.axes.length).toBeGreaterThan(0);

            await chart.update(
                prepareEnterpriseTestOptions({ ...base, navigator: { enabled: true, miniChart: { enabled: false } } })
            );
            await waitForChartStability(chart);
            expect(miniChart.axes.length).toBe(0);
            expect(miniChart.series.length).toBe(0);

            await chart.update(
                prepareEnterpriseTestOptions({ ...base, navigator: { enabled: true, miniChart: { enabled: true } } })
            );
            await waitForChartStability(chart);
            expect(miniChart.axes.length).toBeGreaterThan(0);
            expectWarningsCalls().toEqual([]);
        });

        it('gives a mini chart enabled by updateDelta() its node data', async () => {
            const options: AgCartesianChartOptions = {
                data: xyData([5, 7, 8, 3, 0, 2, 6, 8, 10, 9]),
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            };
            chart = await createEnterpriseChart(options);

            await chart.updateDelta({ navigator: { enabled: true, miniChart: { enabled: true } } });
            await waitForChartStability(chart);

            expect(getMiniChartSeriesNodeData(chart)).toHaveLength(10);
        });

        it('keeps the main axis labels as label obstacles while the mini chart shares their axis ids', async () => {
            const options = (miniChartEnabled: boolean): AgCartesianChartOptions => ({
                data: [
                    { x: 0, y: 10 },
                    { x: 2, y: 0 },
                    { x: 4, y: 0 },
                    { x: 6, y: 0 },
                    { x: 8, y: -10 },
                ],
                axes: {
                    x: { position: 'bottom', type: 'number', crossAt: { value: 0 }, interval: { step: 2 } },
                    y: { position: 'left', type: 'number' },
                },
                series: [
                    {
                        type: 'line',
                        xKey: 'x',
                        yKey: 'y',
                        label: {
                            enabled: true,
                            formatter: ({ datum }: { datum: { x: number } }) => `x${datum.x}`,
                            placement: ['bottom', 'top'],
                            collision: { alwaysShow: false, collideWith: { axisLabels: false } },
                            truncate: false,
                        },
                    } as AgLineSeriesOptions,
                ],
                navigator: { enabled: true, miniChart: { enabled: miniChartEnabled } },
            });
            const placementsOnAxis = () =>
                getSeriesPlacedLabels<{ datum: { y: number } }>(chart)
                    .filter((label) => label.datum.datum.y === 0)
                    .map((label) => label.placement);

            const base = options(true);
            chart = await createEnterpriseChart(base);
            expect(placementsOnAxis()).toEqual(['top', 'top', 'top']);

            await chart.update(prepareEnterpriseTestOptions(options(false)));
            await waitForChartStability(chart);
            expect(placementsOnAxis()).toEqual(['top', 'top', 'top']);
        });
    });

    describe('mini chart axis padding', () => {
        it('reserves room for the axis labels by their lineHeight', async () => {
            const options: AgCartesianChartOptions = {
                ...NAVIGATOR_MINICHART_EXAMPLES.SINGLE_LINE_SERIES.options,
                navigator: { enabled: true, miniChart: { enabled: true, label: { enabled: true, lineHeight: 60 } } },
            };
            chart = await createEnterpriseChart(options);
            expect(getMiniChart(chart).computeAxisPadding().bottom).toBeGreaterThanOrEqual(60);
        });
    });

    describe('mini chart label collision', () => {
        it.each([
            ['accepts collision', { collision: { alwaysShow: true, threshold: 4 } }, []],
            [
                'warns that avoidCollisions is deprecated',
                { avoidCollisions: false },
                [[expect.stringContaining('navigator.miniChart.label.avoidCollisions` is deprecated')]],
            ],
        ])('%s', async (_name, label, warnings) => {
            const options: AgCartesianChartOptions = {
                ...NAVIGATOR_MINICHART_EXAMPLES.SINGLE_LINE_SERIES.options,
                navigator: { enabled: true, miniChart: { enabled: true, label } },
            };
            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toEqual(warnings);
        });
    });

    describe('mini chart series validation', () => {
        it('validates an untyped mini chart series against the type the theme fills in', async () => {
            const options: AgCartesianChartOptions = {
                ...NAVIGATOR_MINICHART_EXAMPLES.MINI_CHART_SERIES_OVERRIDE.options,
                // The invalid value is the point of the test, so the options type has to be bypassed.
                navigator: { miniChart: { series: [{ strokeWidth: 'thick' } as unknown as AgLineSeriesOptions] } },
            };
            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toEqual([[expect.stringContaining('.strokeWidth` cannot be set to `"thick"`')]]);
        });

        it('accepts a typed partial mini chart series whose keys the theme inherits', async () => {
            const options: AgCartesianChartOptions = {
                ...NAVIGATOR_MINICHART_EXAMPLES.MINI_CHART_SERIES_OVERRIDE.options,
                navigator: { miniChart: { series: [{ type: 'line', strokeWidth: 1 }] } },
            };
            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toEqual([]);
            expect(getMiniChartSeriesOptions<AgLineSeriesOptions>(chart).strokeWidth).toBe(1);
        });

        describe('with only some series modules registered', () => {
            let registeredModules: ModuleDefinition[];

            beforeEach(() => {
                registeredModules = [...ModuleRegistry.listModules()];
                ModuleRegistry.reset();
                ModuleRegistry.registerModules([
                    LineSeriesModule,
                    NumberAxisModule,
                    CategoryAxisModule,
                    NavigatorModule,
                ]);
            });

            afterEach(() => {
                chart?.destroy();
                (chart as unknown) = undefined;
                ModuleRegistry.reset();
                ModuleRegistry.registerModules(registeredModules);
            });

            it('validates a series type registered on the chart instance', async () => {
                const options: AgCartesianChartOptions = {
                    data: xyData([5, 7, 8, 3]),
                    series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                    // The invalid value is the point of the test, so the options type has to be bypassed.
                    navigator: { miniChart: { series: [{ type: 'bar', strokeWidth: 'thick' as unknown as number }] } },
                };
                // Bespoke: instance modules are passed as `AgCharts.create` params.
                chart = AgCharts.create(prepareEnterpriseTestOptions(options), { modules: [BarSeriesModule] });
                await waitForChartStability(chart);

                expectWarningsCalls().toEqual([
                    [expect.stringContaining('[type=bar].strokeWidth` cannot be set to `"thick"`')],
                ]);
            });

            it('ignores mini chart series of an unregistered type', async () => {
                const options: AgCartesianChartOptions = {
                    ...NAVIGATOR_MINICHART_EXAMPLES.SINGLE_LINE_SERIES.options,
                    navigator: { miniChart: { series: [{ type: 'area', xKey: 'x', yKey: 'y' }] } },
                };
                chart = await createEnterpriseChart(options);

                expectWarningsCalls().toEqual([
                    [expect.stringContaining('Option `navigator.miniChart.series` cannot be set to')],
                ]);
            });
        });
    });

    describe('mini chart stacked bar gap', () => {
        const stackedBars = (gap: number, miniGap?: number): AgCartesianChartOptions => ({
            data: Array.from({ length: 4 }, (_, i) => ({ x: `c${i}`, a: 40, b: 10 + i, c: 30 })),
            series: (['a', 'b', 'c'] as const).map((yKey) =>
                withUndocumentedOptions<AgBarSeriesOptions>({ type: 'bar', xKey: 'x', yKey, stacked: true }, { gap })
            ),
            navigator: {
                enabled: true,
                miniChart: {
                    enabled: true,
                    series: miniGap == null ? undefined : [0, 1, 2].map(() => ({ type: 'bar', gap: miniGap })),
                },
            },
        });

        const segmentLengths = (index: number, series: 'main' | 'mini') => {
            const nodeData =
                series === 'main'
                    ? getBarSeriesContextNodeData(chart, index).nodeData
                    : (getMiniChartSeriesNodeData(chart, index) as BarNodeDatum[]);
            return nodeData.map((datum) => datum.clipBBox?.height);
        };

        it('draws the mini chart segments as if `gap` were not set', async () => {
            chart = await createEnterpriseChart(stackedBars(0));
            const withoutGap = { main: segmentLengths(1, 'main'), mini: segmentLengths(1, 'mini') };
            chart.destroy();

            chart = await createEnterpriseChart(stackedBars(6));
            expect(segmentLengths(1, 'main')).not.toEqual(withoutGap.main);
            expect(segmentLengths(1, 'mini')).toEqual(withoutGap.mini);
            expect(getMiniChartSeriesOptions<AgBarSeriesOptions & UndocumentedSeriesOptions>(chart, 1).gap).toBe(0);
        });

        it('insets the mini chart segments by `gap` set on `navigator.miniChart.series`, with no warning', async () => {
            chart = await createEnterpriseChart(stackedBars(0));
            const withoutGap = { main: segmentLengths(1, 'main'), mini: segmentLengths(1, 'mini') };
            chart.destroy();

            // The middle segment has a neighbour at both ends, so a gap of 2 takes 1 from each.
            chart = await createEnterpriseChart(stackedBars(0, 2));
            expectWarningsCalls().toEqual([]);
            expect(getMiniChartSeriesOptions<AgBarSeriesOptions & UndocumentedSeriesOptions>(chart, 1).gap).toBe(2);
            expect(segmentLengths(1, 'mini')).toEqual(withoutGap.mini.map((length) => length! - 2));
            expect(segmentLengths(1, 'main')).toEqual(withoutGap.main);
        });
    });

    describe('theme validation', () => {
        const createWithTheme = async (navigatorTheme: unknown) => {
            const options: AgCartesianChartOptions = {
                ...NAVIGATOR_MINICHART_EXAMPLES.SINGLE_LINE_SERIES.options,
                theme: { overrides: { common: { navigator: navigatorTheme } } } as AgCartesianChartOptions['theme'],
            };
            chart = await createEnterpriseChart(options);
        };

        it('validates navigator theme overrides against the module theme schema', async () => {
            await createWithTheme({ height: 'tall' });

            expectWarningsCalls().toEqual([
                [expect.stringContaining('`theme.overrides.common.navigator.height` cannot be set to `"tall"`')],
            ]);
        });

        it('accepts theme operators nested inside navigator theme overrides', async () => {
            await createWithTheme({ track: { fill: { $ref: 'foregroundColor' } }, height: { $if: [true, 20, 30] } });

            expectWarningsCalls().toEqual([]);
        });
    });

    describe('theme params', () => {
        const BASE_PARAMS = {
            foregroundColor: 'red',
            borderColor: 'blue',
            chartBackgroundColor: 'green',
            borderRadius: 7,
        };

        const PARAM_CASES: Record<string, { params: object; navigator?: object; baseTheme?: string }> = {
            'defaults from the base params': { params: BASE_PARAMS },
            'dark theme defaults': { params: {}, baseTheme: 'ag-default-dark' },
            'defaults with a border width': { params: { borderWidth: 3 } },
            'every param': {
                params: {
                    navigatorTrackBackgroundColor: 'red',
                    navigatorTrackBorder: { color: 'blue', width: 3 },
                    navigatorTrackBorderRadius: 2,
                    navigatorThumbBackgroundColor: 'yellow',
                    navigatorHandleBackgroundColor: 'green',
                    navigatorHandleBorder: { color: 'purple', width: 2 },
                    navigatorHandleBorderRadius: 5,
                },
            },
            'true borders': {
                params: { borderColor: 'blue', navigatorTrackBorder: true, navigatorHandleBorder: true },
            },
            'true borders with a border width': {
                params: {
                    borderColor: 'blue',
                    borderWidth: 4,
                    navigatorTrackBorder: true,
                    navigatorHandleBorder: true,
                },
            },
            'false borders': {
                params: { borderColor: 'blue', navigatorTrackBorder: false, navigatorHandleBorder: false },
            },
            'navigator options over the params': {
                params: {
                    navigatorTrackBackgroundColor: 'red',
                    navigatorThumbBackgroundColor: 'red',
                    navigatorHandleBorderRadius: 5,
                },
                navigator: { track: { fill: 'blue' }, thumb: { fill: 'blue' }, minHandle: { cornerRadius: 1 } },
            },
        };

        const render = async (params: object, navigator: object = {}, baseTheme = 'ag-default') => {
            const options: AgCartesianChartOptions = {
                ...NAVIGATOR_MINICHART_EXAMPLES.SINGLE_LINE_SERIES.options,
                navigator: { enabled: true, miniChart: {}, ...navigator },
                initialState: { zoom: { ratioX: { start: 0.2, end: 0.7 } } },
                theme: { baseTheme, params } as AgCartesianChartOptions['theme'],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        };

        it.each(Object.entries(PARAM_CASES))(
            'for %s it should render to canvas as expected',
            async (_name, { params, navigator, baseTheme }) => {
                await render(params, navigator, baseTheme);

                expectWarningsCalls().toEqual([]);
            }
        );
    });

    describe('handle grip', () => {
        const GRIP_CASES: Record<string, AgNavigatorHandleOptions> = {
            'a 36x36 handle': { width: 36, height: 36 },
            'a tall and narrow handle': { width: 8, height: 40 },
            'a rounded handle with a thick border': { width: 100, height: 100, cornerRadius: 50, strokeWidth: 30 },
        };

        it.each(Object.entries(GRIP_CASES))('for %s it should render to canvas as expected', async (_name, handle) => {
            const options: AgCartesianChartOptions = {
                ...NAVIGATOR_MINICHART_EXAMPLES.SINGLE_LINE_SERIES.options,
                navigator: { enabled: true, miniChart: {}, minHandle: handle, maxHandle: handle },
                initialState: { zoom: { ratioX: { start: 0.2, end: 0.7 } } },
            };
            chart = await createEnterpriseChart(options);
            await compare();

            expectWarningsCalls().toEqual([]);
        });
    });

    describe('room for the handles beside the series area', () => {
        // The least space the layout keeps beside each handle.
        const HANDLE_GAP = 4;
        // The annotations toolbar's 10px spacing and 20px padding.
        const TOOLBAR_GAP = 10 + 20;
        // The 3px spacing and 6px thickness the gutter tests give the vertical scrollbar.
        const SCROLLBAR_COLUMN = 3 + 6;

        const financialChart = (baseTheme: 'ag-financial' | 'ag-opal-financial') => async () => {
            chart = AgCharts.createFinancialChart(
                prepareFinancialTestOptions({
                    data: getStockData().slice(0, 60),
                    navigator: true,
                    toolbar: false,
                    // `prepareFinancialTestOptions` only pins the test font when the theme has `params`.
                    theme: { baseTheme, params: {} },
                })
            ) as AgChartInstance;
            await waitForChartStability(chart);
        };
        const chartWithoutPadding = (options: AgCartesianChartOptions) => async () => {
            chart = await createEnterpriseChart({
                ...NAVIGATOR_MINICHART_EXAMPLES.SINGLE_LINE_SERIES.options,
                padding: { left: 0, right: 0 },
                ...options,
            });
        };
        const legendRightEdge = () => {
            const [legend] = findSceneNodes(chart, (node) => node.name === 'legend' && node.visible);
            const { x, width } = legend.getBBox();
            return x + width;
        };

        it.each([
            ['a financial chart with no chart padding', financialChart('ag-financial'), 'chart edge'],
            ['an Opal financial chart with wider handles', financialChart('ag-opal-financial'), 'chart edge'],
            [
                'wide handles beside a legend',
                chartWithoutPadding({
                    axes: { x: { type: 'category', position: 'bottom' }, y: { type: 'number', position: 'right' } },
                    legend: { enabled: true, position: 'left', spacing: 0 },
                    navigator: { miniChart: {}, minHandle: { width: 30 }, maxHandle: { width: 30 } },
                }),
                'legend',
            ],
            [
                'a gradient legend beside the series area',
                chartWithoutPadding({
                    data: [
                        { x: 'A', y: 'P', value: 1 },
                        { x: 'B', y: 'P', value: 5 },
                        { x: 'A', y: 'Q', value: 3 },
                        { x: 'B', y: 'Q', value: 9 },
                    ],
                    series: [{ type: 'heatmap', xKey: 'x', yKey: 'y', colorKey: 'value' }],
                    axes: { x: { type: 'category', position: 'bottom' }, y: { type: 'category', position: 'right' } },
                    gradientLegend: { enabled: true, position: 'left', spacing: 0 },
                    navigator: { enabled: true },
                }),
                'legend',
            ],
            [
                'a cross-line label on the side opposite a handle overhang',
                chartWithoutPadding({
                    axes: {
                        x: { type: 'category', position: 'bottom' },
                        y: {
                            type: 'number',
                            position: 'left',
                            crossLines: [
                                {
                                    type: 'line',
                                    value: 5,
                                    label: {
                                        text: 'A VERY LONG CROSS LINE LABEL THAT WRAPS IN TOO LITTLE ROOM',
                                        fontSize: 16,
                                        placement: 'left',
                                    },
                                },
                            ],
                        },
                    },
                    navigator: { enabled: true },
                }),
                'chart edge',
            ],
            [
                'a vertical scrollbar beside the series area',
                chartWithoutPadding({
                    scrollbar: {
                        enabled: true,
                        visible: 'always',
                        horizontal: { enabled: false },
                        vertical: { position: 'right' },
                    },
                }),
                'chart edge',
            ],
        ] as const)('for %s it should draw both handles in full', async (_name, create, leftNeighbour) => {
            await create();
            await compare();

            // Only the chart edge is ever to the right of the max handle in these cases.
            const leftEdge = leftNeighbour === 'legend' ? legendRightEdge() : 0;
            const { minHandle, maxHandle } = getNavigator(chart);
            const min = minHandle.getBBox();
            const max = maxHandle.getBBox();
            expect(min.x - leftEdge).toBeGreaterThanOrEqual(HANDLE_GAP);
            expect(CANVAS_WIDTH - (max.x + max.width)).toBeGreaterThanOrEqual(HANDLE_GAP);

            expectWarningsCalls().toEqual([]);
        });

        // Each element that takes a side of the layout box must update the gutter, so a missed update or a reordered
        // listener changes these totals.
        it.each([
            [
                'left',
                {
                    axes: { x: { type: 'category', position: 'bottom' }, y: { type: 'number', position: 'right' } },
                    legend: { enabled: true, position: 'left', spacing: 5 },
                    scrollbar: { enabled: true, horizontal: { enabled: false }, vertical: { position: 'left' } },
                },
                { left: TOOLBAR_GAP + SCROLLBAR_COLUMN, right: 0 },
            ],
            [
                'right',
                {
                    axes: { x: { type: 'category', position: 'bottom' }, y: { type: 'number', position: 'left' } },
                    legend: { enabled: true, position: 'right', spacing: 5 },
                    scrollbar: { enabled: true, horizontal: { enabled: false }, vertical: { position: 'right' } },
                },
                { left: TOOLBAR_GAP, right: 5 + SCROLLBAR_COLUMN },
            ],
        ] as const)(
            'with the toolbar on the left and a legend and scrollbar on the %s it should leave the innermost gutters',
            async (_side, options, gutters) => {
                await chartWithoutPadding({
                    ...options,
                    annotations: { enabled: true },
                    scrollbar: { ...options.scrollbar, visible: 'always', thickness: 6, spacing: 3 },
                    navigator: { enabled: true },
                })();

                expect(runLayoutListeners(chart).gutters).toEqual(gutters);
            }
        );
    });

    describe('track and thumb options', () => {
        const create = async (navigator: object) => {
            const options: AgCartesianChartOptions = {
                ...NAVIGATOR_MINICHART_EXAMPLES.SINGLE_LINE_SERIES.options,
                navigator: { enabled: true, ...navigator },
            };
            chart = await createEnterpriseChart(options);
            return getNavigator(chart).track;
        };

        it('styles the track from `track`', async () => {
            const track = await create({ track: { fill: 'red', fillOpacity: 0.5, strokeWidth: 3 } });
            expect([track.fill, track.fillOpacity, track.strokeWidth]).toEqual(['red', 0.5, 3]);
        });

        it('styles the selected range from `thumb`', async () => {
            const track = await create({ thumb: { fill: 'green', fillOpacity: 0.4 } });
            expect([track.thumbFill, track.thumbFillOpacity]).toEqual(['green', 0.4]);
        });

        it('includes the thumb fill in the SVG export', async () => {
            const track = await create({ thumb: { fill: 'green', fillOpacity: 0.3 } });
            const svg = track.toSVG();
            expect(svg).toBeDefined();
            const paths = svg!.elements;
            expect(paths).toHaveLength(2);
            expect([paths[1].getAttribute('fill'), paths[1].getAttribute('fill-opacity')]).toEqual(['green', '0.3']);
        });

        describe('rendering', () => {
            const THUMB_CASES: Record<string, object> = {
                'thumb fill': { thumb: { fill: 'green' } },
                'thumb fill and fill opacity': { thumb: { fill: 'green', fillOpacity: 0.3 } },
                'thumb with zero fill opacity': { thumb: { fill: 'green', fillOpacity: 0 } },
                'track and thumb': {
                    track: { fill: 'red', fillOpacity: 0.2, stroke: 'darkred', strokeWidth: 2 },
                    thumb: { fill: 'green', fillOpacity: 0.3 },
                },
            };

            it.each(Object.entries(THUMB_CASES))(
                'for %s it should render to canvas as expected',
                async (_name, navigator) => {
                    const options: AgCartesianChartOptions = {
                        ...NAVIGATOR_MINICHART_EXAMPLES.SINGLE_LINE_SERIES.options,
                        navigator: { enabled: true, miniChart: {}, ...navigator },
                        initialState: { zoom: { ratioX: { start: 0.2, end: 0.7 } } },
                    };
                    chart = await createEnterpriseChart(options);
                    await compare();

                    expectWarningsCalls().toEqual([]);
                }
            );
        });
    });

    describe('mini chart box plot whiskers', () => {
        const boxPlot = {
            type: 'box-plot',
            xKey: 'x',
            minKey: 'y',
            q1Key: 'y',
            medianKey: 'y',
            q3Key: 'y',
            maxKey: 'y',
        };
        const data = Array.from({ length: 4 }, (_, i) => ({ x: `c${i}`, y: i + 1 }));

        it.each([
            ['follow the box of the mini chart series', {}, { stroke: 'green', strokeWidth: 1, strokeOpacity: 0.5 }],
            [
                'keep a whisker set on the main series',
                { whisker: { stroke: 'black' } },
                { stroke: 'black', strokeWidth: 1, strokeOpacity: 0.5 },
            ],
        ])('%s', async (_name, main, expected) => {
            chart = await createEnterpriseChart({
                data,
                series: [{ ...boxPlot, stroke: 'red', strokeWidth: 5, strokeOpacity: 0.5, ...main }],
                navigator: {
                    enabled: true,
                    miniChart: { enabled: true, series: [{ ...boxPlot, stroke: 'green', strokeWidth: 1 }] },
                },
            } as AgCartesianChartOptions);
            expect(getMiniChartSeriesOptions<{ whisker: object }>(chart).whisker).toMatchObject(expected);
        });

        it('draws a whisker set on the mini chart series', async () => {
            chart = await createEnterpriseChart({
                data,
                series: [{ ...boxPlot, stroke: 'red' }],
                navigator: {
                    enabled: true,
                    miniChart: {
                        enabled: true,
                        series: [{ ...boxPlot, stroke: 'green', whisker: { stroke: 'black' } }],
                    },
                },
            } as AgCartesianChartOptions);
            const wicks = collectShapes(getMiniChart(chart).root).map(
                (shape) => (shape as { wickStroke?: string }).wickStroke
            );
            expect(wicks.filter((stroke) => stroke != null)).toEqual(['black', 'black', 'black', 'black']);
        });

        it.each([
            ['whisker', { whisker: { stroke: 'black' } }, '#aa4520'],
            ['box plot', { stroke: 'black' }, 'black'],
        ])('resolves a styler of the %s against the mini chart series options', async (_name, style, stroke) => {
            chart = await createEnterpriseChart({
                data,
                series: [{ ...boxPlot, strokeWidth: 9 }],
                navigator: {
                    enabled: true,
                    miniChart: { enabled: true, series: [{ ...boxPlot, strokeWidth: 1, styler: () => style }] },
                },
            } as AgCartesianChartOptions);
            const boxes = collectShapes(getMiniChart(chart).root).filter((shape) => shape instanceof BoxPlotNode);
            expect(boxes.map((box) => [box.stroke, box.strokeWidth, box.wickStroke, box.wickStrokeWidth])).toEqual(
                Array(4).fill([stroke, 1, 'black', 1])
            );
        });
    });

    describe('mini chart shadow inheritance', () => {
        const ohlcData = Array.from({ length: 8 }, (_, i) => ({
            date: new Date(2024, 0, i + 1),
            open: 10 + i,
            high: 15 + i,
            low: 8 + i,
            close: 12 + i,
        }));
        const candleKeys = { xKey: 'date', openKey: 'open', highKey: 'high', lowKey: 'low', closeKey: 'close' };
        const barData = Array.from({ length: 8 }, (_, i) => ({ x: `c${i}`, y: i + 1 }));

        const create = async (options: AgCartesianChartOptions) => {
            chart = await createEnterpriseChart(options);
            return getMiniChart(chart);
        };

        const castingNodes = (root: Group, key: 'fillShadow' | 'fillGlow') =>
            collectShapes(root)
                .filter((shape) => shape[key]?.enabled)
                .map((shape) => shape.constructor.name);
        const shadowedNodes = (root: Group) => castingNodes(root, 'fillShadow');

        // Neither slot is inherited by the mini chart. An area fill, unlike its markers, has a shadow and no glow.
        const SLOTS = [
            { slot: 'shadow', key: 'fillShadow', option: SHADOW, hasFill: true },
            { slot: 'glow', key: 'fillGlow', option: { enabled: true }, hasFill: false },
        ] as const;

        describe.each(SLOTS)('$slot', ({ slot, key, option, hasFill }) => {
            const set = { [slot]: option };
            const seriesCases: [string, object][] = [
                ['candlestick', { type: 'candlestick', ...candleKeys, data: ohlcData, ...set }],
                ['ohlc', { type: 'ohlc', ...candleKeys, data: ohlcData, ...set }],
                ['bar', { type: 'bar', xKey: 'x', yKey: 'y', data: barData, ...set }],
                [
                    'area',
                    {
                        type: 'area',
                        xKey: 'x',
                        yKey: 'y',
                        data: barData,
                        ...(hasFill ? set : {}),
                        marker: { enabled: true, ...set },
                    },
                ],
                ['line', { type: 'line', xKey: 'x', yKey: 'y', data: barData, marker: { enabled: true, ...set } }],
                [
                    'range-area',
                    {
                        type: 'range-area',
                        xKey: 'x',
                        yHighKey: 'yHigh',
                        yLowKey: 'yLow',
                        data: barData.map((d) => ({ ...d, yHigh: d.y + 2, yLow: d.y - 2 })),
                        ...(hasFill ? set : {}),
                        marker: { enabled: true, ...set },
                    },
                ],
                [
                    'hlc',
                    {
                        type: 'hlc',
                        xKey: 'date',
                        highKey: 'high',
                        lowKey: 'low',
                        closeKey: 'close',
                        data: ohlcData,
                        marker: { enabled: true, ...set },
                    },
                ],
                ['scatter', { type: 'scatter', xKey: 'y', yKey: 'y', data: barData, ...set }],
                [
                    'waterfall',
                    {
                        type: 'waterfall',
                        xKey: 'x',
                        yKey: 'y',
                        data: barData.map((d, i) => ({ ...d, y: i % 2 === 0 ? d.y : -d.y })),
                        item: { positive: set, negative: set, total: set },
                    },
                ],
            ];

            it.each(seriesCases)(
                'does not draw the %s series ' + slot + ' in the mini chart',
                async (_type, series) => {
                    const miniChart = await create({
                        series: [series],
                        navigator: { enabled: true, miniChart: { enabled: true } },
                    } as AgCartesianChartOptions);

                    expect(miniChart.series.length).toBe(1);
                    expect(castingNodes(miniChart.root, key).join()).toBe('');
                    expectWarningsCalls().toEqual([]);
                }
            );

            it.each(seriesCases)('still draws the %s ' + slot + ' in the main chart', async (_type, series) => {
                await create({
                    series: [series],
                    navigator: { enabled: true, miniChart: { enabled: true } },
                } as AgCartesianChartOptions);

                expect(castingNodes(getSeriesAt(chart).contentGroup, key).length).toBeGreaterThan(0);
            });
        });

        it('honours an explicit navigator.miniChart.series shadow', async () => {
            const miniChart = await create({
                series: [{ type: 'bar', xKey: 'x', yKey: 'y', data: barData, shadow: SHADOW }],
                navigator: { enabled: true, miniChart: { enabled: true, series: [{ type: 'bar', shadow: SHADOW }] } },
            } as AgCartesianChartOptions);

            expect(shadowedNodes(miniChart.root).length).toBeGreaterThan(0);
            expectWarningsCalls().toEqual([]);
        });
    });

    describe('AG-17456 mini-chart axis nice', () => {
        const getMiniChartAxes = (c: AgChartInstance) => {
            const miniChart = getMiniChart(c);
            const findByDirection = (d: 'x' | 'y') => {
                const axis = miniChart.axes.find(
                    (candidate) => candidate.direction === (d === 'x' ? ChartAxisDirection.X : ChartAxisDirection.Y)
                );
                expect(axis, `mini chart ${d} axis`).toBeDefined();
                return axis!;
            };
            return { x: findByDirection('x'), y: findByDirection('y') };
        };

        it('propagates main axis nice=true (default) to the mini chart x-axis', async () => {
            const options: AgCartesianChartOptions = {
                series: [{ type: 'line', xKey: 'x', yKey: 'y', data: xyData([5, 7, 8, 3, 0, 2]) }],
                axes: {
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
                navigator: { miniChart: {} },
            };
            chart = await createEnterpriseChart(options);

            const { x: miniX } = getMiniChartAxes(chart);
            expect(miniX.nice).toBe(true);
        });

        it('propagates main axis nice=false to the mini chart x-axis', async () => {
            const options: AgCartesianChartOptions = {
                series: [{ type: 'line', xKey: 'x', yKey: 'y', data: xyData([5, 7, 8, 3, 0, 2]) }],
                axes: {
                    x: { type: 'number', position: 'bottom', nice: false },
                    y: { type: 'number', position: 'left' },
                },
                navigator: { miniChart: {} },
            };
            chart = await createEnterpriseChart(options);

            const { x: miniX } = getMiniChartAxes(chart);
            expect(miniX.nice).toBe(false);
        });

        it('keeps nice=false on the mini chart cross axis even when the main cross axis is nice', async () => {
            const options: AgCartesianChartOptions = {
                series: [{ type: 'line', xKey: 'x', yKey: 'y', data: xyData([5, 7, 8, 3, 0, 2]) }],
                axes: {
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
                navigator: { miniChart: {} },
            };
            chart = await createEnterpriseChart(options);

            const { y: miniY } = getMiniChartAxes(chart);
            expect(miniY.nice).toBe(false);
        });

        it('on a flipped (horizontal) bar chart, propagates nice to the y-direction mini-chart axis only', async () => {
            const options: AgCartesianChartOptions = {
                series: [
                    { type: 'bar', direction: 'horizontal', xKey: 'x', yKey: 'y', data: xyData([5, 7, 8, 3, 0, 2]) },
                ],
                axes: {
                    x: { type: 'number', position: 'left' },
                    y: { type: 'number', position: 'bottom' },
                },
                navigator: { miniChart: {} },
            };
            chart = await createEnterpriseChart(options);

            const { x: miniX, y: miniY } = getMiniChartAxes(chart);
            expect(miniY.nice).toBe(true);
            expect(miniX.nice).toBe(false);
        });
    });
});
