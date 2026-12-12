import { afterEach, describe, expect, it } from 'vitest';

import type { AgChartInstance, AgChartLegendPosition, AgChartOptions } from 'ag-charts-community';
import {
    IMAGE_SNAPSHOT_DEFAULTS,
    compareImageSnapshot,
    deproxy,
    expectLegendBackgroundRules,
    expectWarningsCalls,
    hoverAction,
    setupMockCanvas,
    setupMockConsole,
    waitForChartStability,
} from 'ag-charts-community-test';
import { Text } from 'ag-charts-core';

import { findSceneNodes } from '../test/featureAccessors';
import { createEnterpriseChart, prepareEnterpriseTestOptions } from '../test/utils';

describe('GradientLegend', () => {
    setupMockConsole();

    let chart: AgChartInstance;
    const ctx = setupMockCanvas();

    afterEach(() => {
        if (chart != null) {
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    const EXAMPLE_OPTIONS: AgChartOptions = {
        data: [
            { year: '2020', person: 'Florian', spending: 10 },
            { year: '2020', person: 'Julian', spending: 20 },
            { year: '2020', person: 'Martian', spending: 30 },
            { year: '2021', person: 'Florian', spending: 20 },
            { year: '2021', person: 'Julian', spending: 30 },
            { year: '2021', person: 'Martian', spending: 40 },
            { year: '2022', person: 'Florian', spending: 30 },
            { year: '2022', person: 'Julian', spending: 40 },
            { year: '2022', person: 'Martian', spending: 50 },
        ],
        series: [
            {
                type: 'heatmap',
                xKey: 'year',
                yKey: 'person',
                colorKey: 'spending',
                colorScale: {
                    fills: [
                        { color: 'white' },
                        { color: 'yellow' },
                        { color: 'red' },
                        { color: 'blue' },
                        { color: 'black' },
                    ],
                },
            },
        ],
        legend: {
            enabled: true,
        },
        gradientLegend: {
            gradient: {
                preferredLength: 200,
            },
        },
    };

    const compare = async () => {
        await compareImageSnapshot(chart, ctx, IMAGE_SNAPSHOT_DEFAULTS);
    };

    describe('AG-7868 gradientLegend.position', () => {
        async function testPosition(position: AgChartLegendPosition) {
            const options: AgChartOptions = { ...EXAMPLE_OPTIONS };
            options.gradientLegend!.position = position;
            chart = await createEnterpriseChart(options);
            await compare();
        }

        test('top', async () => {
            await testPosition('top');
        });
        test('top-right', async () => {
            await testPosition('top-right');
        });
        test('top-left', async () => {
            await testPosition('top-left');
        });
        test('bottom', async () => {
            await testPosition('bottom');
        });
        test('bottom-right', async () => {
            await testPosition('bottom-right');
        });
        test('bottom-left', async () => {
            await testPosition('bottom-left');
        });
        test('right', async () => {
            await testPosition('right');
        });
        test('right-top', async () => {
            await testPosition('right-top');
        });
        test('right-bottom', async () => {
            await testPosition('right-bottom');
        });
        test('left', async () => {
            await testPosition('left');
        });
        test('left-top', async () => {
            await testPosition('left-top');
        });
        test('left-bottom', async () => {
            await testPosition('left-bottom');
        });
    });

    describe('CRT-1108 top-position label placement', () => {
        it('should position labels below the gradient bar for top placement', async () => {
            const options: AgChartOptions = { ...EXAMPLE_OPTIONS };
            options.gradientLegend!.position = 'top';
            chart = await createEnterpriseChart(options);

            const chartInstance = deproxy(chart);
            const gradientLegend: any = chartInstance.modulesManager.getModule('gradientLegend');
            const axisTicks = gradientLegend.axisTicks[0];
            const gradientRect = gradientLegend.gradientRectSelection.at(0);

            expect(axisTicks.translationY).toBeGreaterThanOrEqual(gradientRect.y + gradientRect.height);
        });

        it('should position labels below the gradient bar for bottom placement', async () => {
            const options: AgChartOptions = { ...EXAMPLE_OPTIONS };
            options.gradientLegend!.position = 'bottom';
            chart = await createEnterpriseChart(options);

            const chartInstance = deproxy(chart);
            const gradientLegend: any = chartInstance.modulesManager.getModule('gradientLegend');
            const axisTicks = gradientLegend.axisTicks[0];
            const gradientRect = gradientLegend.gradientRectSelection.at(0);

            expect(axisTicks.translationY).toBeGreaterThanOrEqual(gradientRect.y + gradientRect.height);
        });
    });

    describe('scale label collision', () => {
        const scaleLabels = async (label: object, position: AgChartLegendPosition = 'bottom') => {
            chart?.destroy();
            chart = await createEnterpriseChart({
                ...EXAMPLE_OPTIONS,
                gradientLegend: {
                    position,
                    gradient: { preferredLength: 120 },
                    scale: { label, interval: { step: 2, minSpacing: 1 } },
                },
            });
            return findSceneNodes(
                chart,
                (node): node is Text => node instanceof Text && node.parentNode?.name?.endsWith('-AxisTicks') === true
            ).map((node) => node.text);
        };

        it.each(['bottom', 'top-right', 'left'] as const)(
            'removes colliding labels unless collision.alwaysShow is set at %s',
            async (position) => {
                const thinned = await scaleLabels({}, position);
                const all = await scaleLabels({ collision: { alwaysShow: true } }, position);

                expect(thinned.length).toBeGreaterThan(1);
                expect(thinned.length).toBeLessThan(all.length);
            }
        );

        it('treats labels closer than collision.threshold as colliding', async () => {
            const narrow = await scaleLabels({ collision: { threshold: 0 } });
            const wide = await scaleLabels({ collision: { threshold: 30 } });

            expect(wide.length).toBeLessThan(narrow.length);
        });

        it('renders labels thinned by collision.threshold', async () => {
            chart = await createEnterpriseChart({
                ...EXAMPLE_OPTIONS,
                gradientLegend: {
                    gradient: { preferredLength: 200 },
                    scale: { label: { collision: { threshold: 30 } }, interval: { step: 5, minSpacing: 1 } },
                },
            });
            await compare();
        });

        it('maps the deprecated minSpacing onto collision.threshold', async () => {
            const defaults = await scaleLabels({});
            const expected = await scaleLabels({ collision: { threshold: 30 } });
            const labels = await scaleLabels({ minSpacing: 30 });

            expect(expected).not.toEqual(defaults);
            expect(labels).toEqual(expected);
            expectWarningsCalls().toEqual([
                [expect.stringContaining('gradientLegend.scale.label.minSpacing` is deprecated')],
            ]);
        });
    });

    it('should render fill and border as expected', async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            gradientLegend: {
                ...EXAMPLE_OPTIONS.gradientLegend,
                position: 'bottom',
                border: { stroke: 'green', strokeWidth: 10 },
                fill: 'red',
                fillOpacity: 0.2,
                cornerRadius: 14,
                padding: 50,
            },
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it('legendBackgroundColor fills a floating gradient legend by default, and every gradient legend once it is set', async () => {
        await expectLegendBackgroundRules(
            ctx,
            { create: createEnterpriseChart, prepare: prepareEnterpriseTestOptions },
            {
                key: 'gradientLegend',
                options: {
                    data: EXAMPLE_OPTIONS.data,
                    series: EXAMPLE_OPTIONS.series,
                    gradientLegend: { gradient: { preferredLength: 200 } },
                },
                floating: { placement: 'right-top', floating: true, xOffset: -120, yOffset: 60 },
            }
        );
    });

    it('AG-17925 shows arrow when highlight.enabled is false (supersedes AG-16729 arrow gating)', async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            series: [
                {
                    type: 'heatmap',
                    xKey: 'year',
                    yKey: 'person',
                    colorKey: 'spending',
                    colorScale: {
                        fills: [
                            { color: 'white' },
                            { color: 'yellow' },
                            { color: 'red' },
                            { color: 'blue' },
                            { color: 'black' },
                        ],
                    },
                    highlight: { enabled: false },
                },
            ],
        };
        chart = await createEnterpriseChart(options);

        const chartInstance = deproxy(chart);
        const gradientLegend: any = chartInstance.modulesManager.getModule('gradientLegend');

        // Before hover - arrow should be hidden
        expect(gradientLegend?.arrowSelection.at(0)?.visible).toBe(false);

        // Hover over a heatmap cell (center of chart)
        await hoverAction(300, 200)(chart);
        await waitForChartStability(chart);

        // After hover - arrow shows even though highlight.enabled is false: the
        // gradient-legend indicator is independent of node-highlight rendering.
        expect(gradientLegend?.arrowSelection.at(0)?.visible).toBe(true);
    });

    it('AG-17925 indicates a hovered sunburst node on the gradient legend when highlight.enabled is false', async () => {
        const options: AgChartOptions = {
            data: [
                {
                    name: 'Group A',
                    children: [
                        { name: 'A1', size: 6, temp: 15 },
                        { name: 'A2', size: 4, temp: 35 },
                    ],
                },
                { name: 'Group B', children: [{ name: 'B1', size: 5, temp: 25 }] },
            ],
            series: [
                {
                    type: 'sunburst',
                    labelKey: 'name',
                    sizeKey: 'size',
                    colorKey: 'temp',
                    colorScale: { fills: [{ color: 'blue' }, { color: 'yellow' }, { color: 'red' }] },
                    highlight: { enabled: false },
                },
            ],
            gradientLegend: { gradient: { preferredLength: 200 } },
        };
        chart = await createEnterpriseChart(options);

        const chartInstance = deproxy(chart);
        const gradientLegend: any = chartInstance.modulesManager.getModule('gradientLegend');
        const series: any = chartInstance.series[0];

        // Arrow hidden before any node is highlighted.
        expect(gradientLegend?.arrowSelection.at(0)?.visible).toBe(false);

        // Sunburst sectors do not hit-test in jsdom, so drive the highlight directly with a real node datum.
        const datum = series.rootNode.children[0].children[0];
        expect(datum?.colorValue).not.toBeNull();
        chartInstance.ctx.highlightManager.updateHighlight(chartInstance.id, datum);
        await waitForChartStability(chart);

        // The arrow indicates the hovered node, matching treemap.
        expect(gradientLegend?.arrowSelection.at(0)?.visible).toBe(true);
    });

    describe('gradient.preferredLength default', () => {
        // Narrow structural view of the legend's gradient bar, avoiding `any` when reading its laid-out size.
        type GradientBarAccessor = {
            gradientRectSelection: { at(index: number): { width: number; height: number } | undefined };
        };

        async function getBarSize(gradientLegend: AgChartOptions['gradientLegend']) {
            chart = await createEnterpriseChart({
                width: 1000,
                height: 800,
                data: EXAMPLE_OPTIONS.data,
                series: [{ type: 'heatmap', xKey: 'year', yKey: 'person', colorKey: 'spending' }],
                gradientLegend,
            });
            const module = deproxy(chart).modulesManager.getModule<GradientBarAccessor>('gradientLegend')!;
            const { width, height } = module.gradientRectSelection.at(0)!;
            return { width, height };
        }

        it.each(['top', 'bottom'] as const)('should be 240 for a horizontal legend (%s)', async (position) => {
            expect((await getBarSize({ position })).width).toBe(240);
        });

        it.each(['left', 'right'] as const)('should be 240 for a vertical legend (%s)', async (position) => {
            expect((await getBarSize({ position })).height).toBe(240);
        });

        it('should use an explicit preferredLength in either orientation', async () => {
            expect((await getBarSize({ gradient: { preferredLength: 150 } })).width).toBe(150);
            chart.destroy();
            expect((await getBarSize({ position: 'right', gradient: { preferredLength: 150 } })).height).toBe(150);
        });
    });

    describe('AG-16045 named stop labels', () => {
        const HEATMAP_SERIES = {
            type: 'heatmap' as const,
            xKey: 'year',
            yKey: 'person',
            colorKey: 'spending',
        };
        const GRADIENT_LEGEND = { gradient: { preferredLength: 200 } };

        it('should render named labels for continuous colorScale', async () => {
            const options: AgChartOptions = {
                data: EXAMPLE_OPTIONS.data,
                series: [
                    {
                        ...HEATMAP_SERIES,
                        colorScale: {
                            fills: [
                                { color: 'red', stop: 10, name: 'Low' },
                                { color: 'yellow', stop: 30, name: 'Mid' },
                                { color: 'green', name: 'High' },
                            ],
                        },
                    },
                ],
                gradientLegend: GRADIENT_LEGEND,
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render named labels for discrete colorScale', async () => {
            const options: AgChartOptions = {
                data: EXAMPLE_OPTIONS.data,
                series: [
                    {
                        ...HEATMAP_SERIES,
                        colorScale: {
                            fills: [
                                { color: 'red', stop: 20, name: 'Low' },
                                { color: 'yellow', stop: 35, name: 'Medium' },
                                { color: 'green', name: 'High' },
                            ],
                            mode: 'discrete' as const,
                        },
                    },
                ],
                legend: { enabled: false },
                gradientLegend: { ...GRADIENT_LEGEND, enabled: true },
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render only named labels (partial names)', async () => {
            const options: AgChartOptions = {
                data: EXAMPLE_OPTIONS.data,
                series: [
                    {
                        ...HEATMAP_SERIES,
                        colorScale: {
                            fills: [
                                { color: 'red', stop: 10, name: 'Negative' },
                                { color: 'red' },
                                { color: 'ivory', stop: 30, name: 'Neutral' },
                                { color: 'green', name: 'Positive' },
                            ],
                        },
                    },
                ],
                gradientLegend: GRADIENT_LEGEND,
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render named labels in vertical position', async () => {
            const options: AgChartOptions = {
                data: EXAMPLE_OPTIONS.data,
                series: [
                    {
                        ...HEATMAP_SERIES,
                        colorScale: {
                            fills: [
                                { color: 'red', stop: 10, name: 'Low' },
                                { color: 'yellow', stop: 30, name: 'Mid' },
                                { color: 'green', name: 'High' },
                            ],
                        },
                    },
                ],
                gradientLegend: {
                    ...GRADIENT_LEGEND,
                    position: 'right',
                },
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });
    });

    it('AG-16729 should show arrow when highlight.enabled is true (default)', async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
        };
        chart = await createEnterpriseChart(options);

        const chartInstance = deproxy(chart);
        const gradientLegend: any = chartInstance.modulesManager.getModule('gradientLegend');

        // Before hover - arrow should be hidden
        expect(gradientLegend?.arrowSelection.at(0)?.visible).toBe(false);

        // Hover over a heatmap cell (center of chart)
        await hoverAction(300, 200)(chart);
        await waitForChartStability(chart);

        expect(gradientLegend?.arrowSelection.at(0)?.visible).toBe(true);
    });

    it('AG-9758 should hide arrow when hovered value is outside colorScale.domain', async () => {
        // With an explicit domain of [45, 100] the centre cell (value 30) falls outside the visible axis
        // range, so the highlight arrow must not render.
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            series: [
                {
                    type: 'heatmap',
                    xKey: 'year',
                    yKey: 'person',
                    colorKey: 'spending',
                    colorScale: {
                        fills: [{ color: 'white' }, { color: 'black' }],
                        domain: [45, 100],
                    },
                },
            ],
        };
        chart = await createEnterpriseChart(options);

        const chartInstance = deproxy(chart);
        const gradientLegend: any = chartInstance.modulesManager.getModule('gradientLegend');

        await hoverAction(300, 200)(chart);
        await waitForChartStability(chart);

        expect(gradientLegend?.arrowSelection.at(0)?.visible).toBe(false);
    });

    describe('AG-16048 multi-series gradient legend', () => {
        const SCATTER_DATA = [
            { x: 1, y1: 10, y2: 12, temp: 5, pressure: 100 },
            { x: 2, y1: 20, y2: 22, temp: 15, pressure: 200 },
            { x: 3, y1: 30, y2: 32, temp: 25, pressure: 300 },
            { x: 4, y1: 40, y2: 42, temp: 35, pressure: 400 },
            { x: 5, y1: 50, y2: 52, temp: 45, pressure: 500 },
        ];

        it('should render two gradient bars for two scatter series (bottom)', async () => {
            const options: AgChartOptions = {
                data: SCATTER_DATA,
                series: [
                    {
                        type: 'scatter' as const,
                        xKey: 'x',
                        yKey: 'y1',
                        colorKey: 'temp',
                        colorScale: {
                            fills: [
                                { color: 'blue', stop: 5 },
                                { color: 'red', stop: 45 },
                            ],
                        },
                    },
                    {
                        type: 'scatter' as const,
                        xKey: 'x',
                        yKey: 'y2',
                        colorKey: 'pressure',
                        colorScale: {
                            fills: [
                                { color: 'green', stop: 100 },
                                { color: 'yellow', stop: 500 },
                            ],
                        },
                    },
                ],
                gradientLegend: { enabled: true, gradient: { preferredLength: 150 } },
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render two gradient bars for two scatter series (right)', async () => {
            const options: AgChartOptions = {
                data: SCATTER_DATA,
                series: [
                    {
                        type: 'scatter' as const,
                        xKey: 'x',
                        yKey: 'y1',
                        colorKey: 'temp',
                        colorScale: {
                            fills: [
                                { color: 'blue', stop: 5 },
                                { color: 'red', stop: 45 },
                            ],
                        },
                    },
                    {
                        type: 'scatter' as const,
                        xKey: 'x',
                        yKey: 'y2',
                        colorKey: 'pressure',
                        colorScale: {
                            fills: [
                                { color: 'green', stop: 100 },
                                { color: 'yellow', stop: 500 },
                            ],
                        },
                    },
                ],
                gradientLegend: { enabled: true, position: 'right', gradient: { preferredLength: 150 } },
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render gradient bars for scatter and bubble with different domains', async () => {
            const options: AgChartOptions = {
                data: SCATTER_DATA,
                series: [
                    {
                        type: 'scatter' as const,
                        xKey: 'x',
                        yKey: 'y1',
                        colorKey: 'temp',
                        colorScale: {
                            fills: [
                                { color: 'blue', stop: 5 },
                                { color: 'red', stop: 45 },
                            ],
                        },
                    },
                    {
                        type: 'bubble' as const,
                        xKey: 'x',
                        yKey: 'y2',
                        sizeKey: 'pressure',
                        colorKey: 'pressure',
                        colorScale: {
                            fills: [
                                { color: 'white', stop: 100 },
                                { color: 'purple', stop: 500 },
                            ],
                        },
                    },
                ],
                gradientLegend: { enabled: true, gradient: { preferredLength: 150 } },
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render a single gradient bar when only one series has colorKey', async () => {
            const options: AgChartOptions = {
                data: SCATTER_DATA,
                series: [
                    {
                        type: 'scatter' as const,
                        xKey: 'x',
                        yKey: 'y1',
                        colorKey: 'temp',
                        colorScale: {
                            fills: [
                                { color: 'blue', stop: 5 },
                                { color: 'red', stop: 45 },
                            ],
                        },
                    },
                    {
                        type: 'scatter' as const,
                        xKey: 'x',
                        yKey: 'y2',
                    },
                ],
                gradientLegend: { enabled: true, gradient: { preferredLength: 150 } },
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render named labels per gradient bar for multiple series', async () => {
            const options: AgChartOptions = {
                data: SCATTER_DATA,
                series: [
                    {
                        type: 'scatter' as const,
                        xKey: 'x',
                        yKey: 'y1',
                        colorKey: 'temp',
                        colorScale: {
                            fills: [
                                { color: 'blue', stop: 5, name: 'Cold' },
                                { color: 'red', stop: 45, name: 'Hot' },
                            ],
                        },
                    },
                    {
                        type: 'scatter' as const,
                        xKey: 'x',
                        yKey: 'y2',
                        colorKey: 'pressure',
                        colorScale: {
                            fills: [
                                { color: 'green', stop: 100, name: 'Low' },
                                { color: 'yellow', stop: 500, name: 'High' },
                            ],
                        },
                    },
                ],
                gradientLegend: { enabled: true, gradient: { preferredLength: 150 } },
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should only render gradient bar for continuous series when mixed with discrete', async () => {
            const options: AgChartOptions = {
                data: SCATTER_DATA,
                series: [
                    {
                        type: 'scatter' as const,
                        xKey: 'x',
                        yKey: 'y1',
                        colorKey: 'temp',
                        colorScale: {
                            fills: [
                                { color: 'blue', stop: 5 },
                                { color: 'red', stop: 45 },
                            ],
                            mode: 'discrete' as const,
                        },
                    },
                    {
                        type: 'scatter' as const,
                        xKey: 'x',
                        yKey: 'y2',
                        colorKey: 'pressure',
                        colorScale: {
                            fills: [
                                { color: 'green', stop: 100 },
                                { color: 'yellow', stop: 500 },
                            ],
                        },
                    },
                ],
                gradientLegend: { enabled: true, gradient: { preferredLength: 150 } },
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should auto-enable gradient legend when series[0] has no colorKey but later series does', async () => {
            const options: AgChartOptions = {
                data: SCATTER_DATA,
                series: [
                    {
                        type: 'scatter' as const,
                        xKey: 'x',
                        yKey: 'y1',
                        // No colorKey on series[0]
                    },
                    {
                        type: 'scatter' as const,
                        xKey: 'x',
                        yKey: 'y2',
                        colorKey: 'pressure',
                        colorScale: {
                            fills: [
                                { color: 'green', stop: 100 },
                                { color: 'yellow', stop: 500 },
                            ],
                        },
                    },
                ],
                // NOT setting gradientLegend.enabled — relying on theme auto-enable
                gradientLegend: { gradient: { preferredLength: 150 } },
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should show arrow on correct gradient bar when hovering series data', async () => {
            const options: AgChartOptions = {
                data: SCATTER_DATA,
                series: [
                    {
                        type: 'scatter' as const,
                        xKey: 'x',
                        yKey: 'y1',
                        colorKey: 'temp',
                        colorScale: {
                            fills: [
                                { color: 'blue', stop: 5 },
                                { color: 'red', stop: 45 },
                            ],
                        },
                    },
                    {
                        type: 'scatter' as const,
                        xKey: 'x',
                        yKey: 'y2',
                        colorKey: 'pressure',
                        colorScale: {
                            fills: [
                                { color: 'green', stop: 100 },
                                { color: 'yellow', stop: 500 },
                            ],
                        },
                    },
                ],
                gradientLegend: { enabled: true, gradient: { preferredLength: 150 } },
            };
            chart = await createEnterpriseChart(options);

            // Hover over a data point to trigger the arrow indicator.
            await hoverAction(300, 200)(chart);
            await waitForChartStability(chart);

            await compare();
        });

        // An empty user-supplied `colorScale: {}` must still pick up the theme's diverging palette for
        // `fills` via the `$map` theme expression, not the ColorScale constructor defaults.
        it('AG-16048 should apply the theme fills palette when user supplies an empty colorScale', async () => {
            const options: AgChartOptions = {
                data: SCATTER_DATA,
                series: [
                    {
                        type: 'scatter' as const,
                        xKey: 'x',
                        yKey: 'y1',
                        colorKey: 'temp',
                        colorScale: {},
                    },
                ],
            };
            chart = await createEnterpriseChart(options);

            const chartInstance = deproxy(chart);
            const series: any = chartInstance.series[0];
            expect(series.colorScale.range).toHaveLength(3);
            expect(series.colorScale.range).not.toEqual(['red', 'blue']);
        });
    });
});
