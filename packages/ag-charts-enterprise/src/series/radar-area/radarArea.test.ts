import type { MatchImageSnapshotOptions } from 'jest-image-snapshot';
import { afterEach, describe, expect, it } from 'vitest';

import {
    type AgChartOptions,
    AgCharts,
    type AgMarkerShapeFn,
    type AgPolarChartOptions,
    type AgRadarAreaSeriesOptions,
    type AgRadarAreaSeriesStyle,
} from 'ag-charts-community';
import {
    BIG,
    type ChartOrProxy,
    MIN_UNHIGHLIGHT_DELAY,
    type MockRadarAreaStyler,
    SINGLE_HIGHLIGHT_SHARED_TOOLTIP,
    type SceneNodeExpectation,
    compareImageSnapshot,
    createSceneGeometrySampler,
    deproxy,
    describeSeriesConformance,
    expectAnimatedEndpointsMatchStatic,
    expectMonotonic,
    expectProgresses,
    expectSceneTrajectory,
    expectWarningsCalls,
    getSeriesOptions,
    hoverAction,
    looserSnapshotDefaults,
    newFreezableMock,
    setupMockCanvas,
    setupMockConsole,
    spyOnAnimationFrames,
    testLegendItemName,
    waitForChartStability,
    withUndocumentedOptions,
} from 'ag-charts-community-test';
import type { NonNullablePath } from 'ag-charts-core';

import { ENTERPRISE_SERIES_FIXTURES } from '../../test/conformance/enterpriseSeriesFixtures';
import { destroyChart, getRadarAreaGroups } from '../../test/enterpriseSeriesAccessors';
import {
    DEFAULT_DISABLED_SHADOW,
    SHADOW,
    collectShapes,
    createEnterpriseChart,
    createStockThemedChart,
    prepareEnterpriseTestOptions,
    shadowedShapes,
} from '../../test/utils';

describe('RadarAreaSeries', () => {
    setupMockConsole();
    let chart: ChartOrProxy<any>;
    const ctx = setupMockCanvas();

    afterEach(() => {
        chart = destroyChart(chart);
    });

    const EXAMPLE_OPTIONS: AgPolarChartOptions = {
        data: [
            { subject: 'Maths', gradeA: 7, gradeB: 4.2 },
            { subject: 'Physics', gradeA: 4.3, gradeB: 8.5 },
            { subject: 'Biology', gradeA: 3, gradeB: 3 },
            { subject: 'History', gradeA: 6.5, gradeB: 4.3 },
            { subject: 'P.E.', gradeA: 9.8, gradeB: 6.4 },
        ],
        series: [
            {
                type: 'radar-area',
                angleKey: 'subject',
                radiusKey: 'gradeA',
            },
            {
                type: 'radar-area',
                angleKey: 'subject',
                radiusKey: 'gradeB',
            },
        ],
        legend: {
            enabled: true,
        },
    };

    const compare = async (options?: MatchImageSnapshotOptions) => {
        await compareImageSnapshot(chart, ctx, options);
    };

    it(`should render polar chart as expected`, async () => {
        const options: AgChartOptions = { ...EXAMPLE_OPTIONS };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render polar chart as expected with reversed circle axes`, async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            axes: {
                angle: {
                    type: 'angle-category',
                    shape: 'circle',
                    reverse: true,
                },
                radius: {
                    type: 'radius-number',
                    reverse: true,
                },
            },
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render polar chart as expected with reversed polygon axes`, async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            axes: {
                angle: {
                    type: 'angle-category',
                    shape: 'polygon',
                    reverse: true,
                },
                radius: {
                    type: 'radius-number',
                    reverse: true,
                },
            },
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render polar chart with circle axes as expected`, async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            axes: { angle: { type: 'angle-category', shape: 'circle' }, radius: { type: 'radius-number' } },
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should avoid polar chart label collisions`, async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            data: Array.from({ length: 95 }).map((_, i) => ({
                subject: `Subject ${i}`,
                gradeA: 2 * ((i % 5) + 1),
                gradeB: 2 * (((i + 3) % 5) + 1),
            })),
            axes: {
                angle: { type: 'angle-category', label: { collision: { alwaysShow: false, threshold: 2 } } },
                radius: { type: 'radius-number' },
            },
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render polar chart with invalid data disconnected`, async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            data: [
                { subject: 'Maths', gradeA: 7, gradeB: 4.2 },
                { subject: 'Physics', gradeA: undefined, gradeB: 8.5 },
                { subject: 'Biology', gradeA: 3, gradeB: 3 },
                { subject: 'History', gradeA: 6.5, gradeB: 4.3 },
                { subject: 'P.E.', gradeA: 9.8, gradeB: 6.4 },
            ],
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render polar chart with invalid data connected`, async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            data: [
                { subject: 'Maths', gradeA: 7, gradeB: 4.2 },
                { subject: 'Physics', gradeA: undefined, gradeB: 8.5 },
                { subject: 'Biology', gradeA: 3, gradeB: 3 },
                { subject: 'History', gradeA: 6.5, gradeB: 4.3 },
                { subject: 'P.E.', gradeA: 9.8, gradeB: 6.4 },
            ],
            series: EXAMPLE_OPTIONS.series!.map((series) => ({
                ...series,
                connectMissingData: true,
            })),
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should support legend.item.showSeriesStroke`, async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            legend: { item: { showSeriesStroke: true } },
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    // Each series' fill and line path grows from the polar centre while data labels fade in at the tail of the reveal.
    describe('initial animation', () => {
        const frames = spyOnAnimationFrames();

        const pathKeys = (sample: ReadonlyMap<string, unknown>) =>
            [...sample.keys()].filter((key) => /^series\[\d+\]\/path\[/.test(key));

        it('series grow from the polar centre (path bbox 0 -> full, labels fade in) on the initial reveal', async () => {
            chart = await createEnterpriseChart({ ...EXAMPLE_OPTIONS });
            const sampler = createSceneGeometrySampler(chart);
            const trajectory = await frames.captureAnimationFrames(chart, sampler);
            await frames.runToEnd(chart);

            const keys = pathKeys(trajectory.at(-1)!);
            expect(keys, 'one fill + one line path per series').toHaveLength(4);

            for (const key of keys) {
                const width = trajectory.map((frame) => frame.get(key)!.width);
                const height = trajectory.map((frame) => frame.get(key)!.height);
                expect(width[0], `${key} width at frame 0`).toBeLessThanOrEqual(0.01);
                expect(width.at(-1)!, `${key} width settled`).toBeGreaterThan(1);
                expectMonotonic(width, 'increasing');
                expectProgresses(width);
                expect(height[0], `${key} height at frame 0`).toBeLessThanOrEqual(0.01);
                expectMonotonic(height, 'increasing');
            }

            const labelKeys = [...trajectory.at(-1)!.keys()].filter((key) => /\/labels\/text\[/.test(key));
            expect(labelKeys.length, 'sampled data labels').toBeGreaterThan(0);
            for (const key of labelKeys) {
                const opacity = trajectory
                    .map((frame) => frame.get(key)?.opacity)
                    .filter((v): v is number => v != null);
                expect(opacity[0], `${key} opacity at frame 0`).toBeLessThanOrEqual(0.001);
                expect(opacity.at(-1)!, `${key} opacity settled`).toBeCloseTo(1, 2);
            }

            const spec: Record<string, SceneNodeExpectation> = {
                'series[*]/path[*]': {
                    width: ['increases', 'progresses'],
                    height: ['increases', 'progresses'],
                    // The bbox grows about the fixed polar centre, so its top-left corner drifts with the reveal.
                    x: 'any',
                    y: 'any',
                    // Per-station top-y crossings are non-finite while the path is collapsed.
                    'top@0': 'degenerate',
                    'top@1': 'degenerate',
                    'top@2': 'degenerate',
                    'top@3': 'degenerate',
                    'top@4': 'degenerate',
                },
                'series[*]/labels/text[*]': { opacity: ['increases'] },
                // Static polar grid rings whose per-station tops carry NaN unrelated to the reveal.
                'axis[*]/grid/path[*]': 'any',
            };
            expectSceneTrajectory(trajectory, spec);
        });

        it('reveal endpoints match a static render', async () => {
            const options: AgChartOptions = { ...EXAMPLE_OPTIONS };
            prepareEnterpriseTestOptions(options);
            // Rescale each radius (all still positive) so the transition reshapes both polar areas.
            const rescaled: AgChartOptions = {
                ...options,
                data: EXAMPLE_OPTIONS.data!.map((d) => ({ ...d, gradeA: d.gradeA * 0.5, gradeB: d.gradeB * 1.2 })),
            };

            // Bespoke: the prepared options are reused by the update inside `expectAnimatedEndpointsMatchStatic`.
            chart = AgCharts.create(options);
            await expectAnimatedEndpointsMatchStatic(frames, () => ctx.snapshot(), chart, options, rescaled);
        });
    });

    describe('gradient fill', () => {
        it('should render radar area series with a default gradient fill', async () => {
            const options: AgChartOptions = {
                ...EXAMPLE_OPTIONS,
                series: [
                    {
                        type: 'radar-area',
                        angleKey: 'subject',
                        radiusKey: 'gradeA',
                        fill: {
                            type: 'gradient',
                        },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render radar area series with a gradient fill', async () => {
            const options: AgChartOptions = {
                ...EXAMPLE_OPTIONS,
                series: [
                    {
                        type: 'radar-area',
                        angleKey: 'subject',
                        radiusKey: 'gradeA',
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
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render radar area series with a linear gradient fill', async () => {
            const fill = withUndocumentedOptions(
                {
                    type: 'gradient' as const,
                    colorStops: [{ color: 'green' }, { color: 'white' }],
                },
                { gradient: 'linear' }
            );
            const options: AgChartOptions = {
                ...EXAMPLE_OPTIONS,
                series: [{ type: 'radar-area', angleKey: 'subject', radiusKey: 'gradeA', fill }],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render radar area series with a series bound linear gradient fill', async () => {
            const fill = withUndocumentedOptions(
                {
                    type: 'gradient' as const,
                    colorStops: [{ color: 'green' }, { color: 'white' }],
                },
                { gradient: 'linear', bounds: 'series' }
            );
            const options: AgChartOptions = {
                ...EXAMPLE_OPTIONS,
                series: [{ type: 'radar-area', angleKey: 'subject', radiusKey: 'gradeA', fill }],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });
    });

    it('AG-8290 label boxing', async () => {
        const options: AgChartOptions = {
            data: [
                { department: 'Sales', quality: 40, efficiency: 75 },
                { department: 'Engineering', quality: 45, efficiency: 90 },
                { department: 'HR', quality: 80, efficiency: 60 },
                { department: 'Marketing', quality: 80, efficiency: 60 },
                { department: 'Finance', quality: 85, efficiency: 50 },
            ],
            series: [
                {
                    type: 'radar-area',
                    angleKey: 'department',
                    radiusKey: 'quality',
                    label: {
                        fontWeight: 'bold',
                        padding: 5,
                        border: { strokeWidth: 3, stroke: 'lightblue' },
                        fill: 'lightgrey',
                        fillOpacity: 0.7,
                        cornerRadius: 10,
                    },
                },
            ],
        };

        chart = await createEnterpriseChart(options);
        await compare();
    });

    describe('AG-15782 styler', () => {
        type D = { tank: number; damage: number; healer: number; trait: string };
        type C = unknown;
        type O = AgPolarChartOptions<D, C>;
        type M = MockRadarAreaStyler<D, C>;
        let styler: ReturnType<typeof newFreezableMock<D, C, M>>;
        let data: D[];

        beforeEach(() => {
            const shieldPath: AgMarkerShapeFn = ({ path, x, y, size }) => {
                const s = size / 2;
                path.clear();
                path.moveTo(x + s * 0.7, y - s);
                path.lineTo(x + s * 0.7, y + s * 0.3);
                path.lineTo(x, y + s);
                path.lineTo(x - s * 0.7, y + s * 0.3);
                path.lineTo(x - s * 0.7, y - s);
                path.closePath();
            };
            data = [
                { tank: 90, damage: 70, healer: 40, trait: 'Strength' },
                { tank: 40, damage: 85, healer: 50, trait: 'Agility' },
                { tank: 35, damage: 60, healer: 95, trait: 'Intelligence' },
                { tank: 95, damage: 60, healer: 70, trait: 'Vitality' },
                { tank: 50, damage: 55, healer: 90, trait: 'Spirit' },
                { tank: 60, damage: 75, healer: 65, trait: 'Luck' },
            ];
            styler = newFreezableMock<D, C, M>((params): AgRadarAreaSeriesStyle | undefined => {
                switch (params.radiusKey) {
                    case 'tank':
                        return {
                            stroke: '#3b82f6',
                            strokeWidth: 3,
                            fill: '#93c5fd',
                            fillOpacity: 0.16,
                            marker: {
                                fill: '#3b82f6',
                                fillOpacity: 0.9,
                                shape: shieldPath,
                                size: 18,
                                stroke: '#1e3a8a',
                                strokeWidth: 1.5,
                            },
                        };
                    case 'damage':
                        return {
                            stroke: '#ef4444',
                            strokeWidth: 2.5,
                            strokeOpacity: 0.85,
                            lineDash: [6, 4],
                            fill: '#fca5a5',
                            fillOpacity: 0.13,
                            marker: {
                                fill: '#ef4444',
                                fillOpacity: 0.85,
                                size: 14,
                                stroke: '#7f1d1d',
                                strokeWidth: 1.2,
                            },
                        };
                    case 'healer':
                        return {
                            stroke: '#10b981',
                            strokeWidth: 3,
                            strokeOpacity: 0.9,
                            lineDash: [3, 3],
                            fill: '#6ee7b7',
                            fillOpacity: 0.15,
                            marker: {
                                fill: '#10b981',
                                fillOpacity: 0.9,
                                shape: 'plus',
                                size: 18,
                                stroke: '#065f46',
                                strokeWidth: 1.5,
                            },
                        };
                    default:
                        break;
                }
            });
        });
        describe('init', () => {
            let c1: C;
            let c2: C;
            beforeEach(async () => {
                c1 = { name: 'healer - magic powers' };
                c2 = { name: 'tank - heavy armor' };
                chart = await createEnterpriseChart<O>({
                    data,
                    series: [
                        {
                            type: 'radar-area',
                            context: c1,
                            angleKey: 'trait',
                            radiusKey: 'healer',
                            stroke: 'limegreen', // ignored
                            strokeWidth: 30, // ignored
                            strokeOpacity: 0.3, // ignored
                            lineDash: [7, 7, 4, 4], // ignored
                            fill: 'lime', // ignored
                            fillOpacity: 1, // ignored
                            marker: {
                                fill: 'mediumseagreen', // ignored
                                fillOpacity: 0.2, // ignored
                                shape: 'heart', // ignored
                                size: 40, // ignored
                                stroke: 'seagreen', // ignored
                                strokeWidth: 5, // ignored
                            },
                            styler: styler.frozen,
                        },
                        {
                            type: 'radar-area',
                            context: c2,
                            angleKey: 'trait',
                            radiusKey: 'tank',
                            stroke: 'fuchsia', // ignored
                            strokeWidth: 3, // not ignored
                            strokeOpacity: 0.9, // not ignored
                            // marker should be enabled
                            styler: styler.frozen,
                        },
                        {
                            type: 'radar-area',
                            angleKey: 'trait',
                            radiusKey: 'damage',
                            // should use all style properties from the styler
                            marker: {}, // should be enabled, but with the styler's styling
                            styler: styler.frozen,
                        },
                    ],
                    legend: {
                        position: 'bottom',
                        item: { line: { length: 40 } },
                    },
                });
            });
            it('snapshot', async () => {
                await compare();
            });
            describe('callbacks', () => {
                it('context', () => {
                    styler.expect().nthCalledWithContext(0, c1);
                    styler.expect().nthCalledWithContext(1, c2);
                    styler.expect().nthCalledWithoutContext(2);
                    styler.expect().toHaveBeenCalledTimes(3);
                });
                it('params', () => {
                    expect(styler.mock.mock.calls).toMatchSnapshot();
                });
            });
        });
        describe('priorities', () => {
            beforeEach(async () => {
                const itemStyler: NonNullablePath<AgRadarAreaSeriesOptions, 'marker', 'itemStyler'> = (params) => {
                    if (params.radiusKey === 'healer' && params.datum['trait'] === 'Intelligence') {
                        return { fill: 'gold', size: 30, stroke: 'lime' };
                    }
                    if (params.radiusKey === 'tank' && params.datum['trait'] === 'Vitality') {
                        return { fill: 'gold', size: 36, stroke: 'mediumblue' };
                    }
                    if (params.radiusKey === 'damage' && params.datum['trait'] === 'Agility') {
                        return { fill: 'gold', size: 32, strokeWidth: 3, shape: 'star' };
                    }
                };

                chart = await createEnterpriseChart<O>({
                    data,
                    series: [
                        {
                            type: 'radar-area',
                            angleKey: 'trait',
                            radiusKey: 'healer',
                            stroke: 'limegreen', // ignored
                            strokeWidth: 30, // ignored
                            strokeOpacity: 0.3, // ignored
                            lineDash: [7, 7, 4, 4], // ignored
                            fill: 'lime', // ignored
                            fillOpacity: 1, // ignored
                            marker: {
                                itemStyler,
                                fill: 'mediumseagreen', // ignored
                                fillOpacity: 0.2, // ignored
                                shape: 'heart', // ignored
                                size: 40, // ignored
                                stroke: 'seagreen', // ignored
                                strokeWidth: 5, // ignored
                            },
                            styler: styler.frozen,
                        },
                        {
                            type: 'radar-area',
                            angleKey: 'trait',
                            radiusKey: 'tank',
                            stroke: 'fuchsia', // ignored
                            strokeWidth: 3, // not ignored
                            strokeOpacity: 0.9, // not ignored
                            styler: styler.frozen,
                            marker: { itemStyler },
                        },
                        {
                            type: 'radar-area',
                            angleKey: 'trait',
                            radiusKey: 'damage',
                            // should use all style properties from the styler
                            styler: styler.frozen,
                            marker: { itemStyler },
                        },
                    ],
                    legend: {
                        position: 'bottom',
                        item: { line: { length: 40 } },
                    },
                });
            });
            it('snapshot', async () => {
                await compare();
            });
        });
        describe('gradient-pattern', () => {
            beforeEach(async () => {
                chart = await createEnterpriseChart<O>({
                    data,
                    series: [
                        {
                            type: 'radar-area',
                            angleKey: 'trait',
                            radiusKey: 'healer',
                            marker: { size: 30 },
                            styler: (): AgRadarAreaSeriesStyle | undefined => {
                                return {
                                    fill: { type: 'gradient' },
                                    marker: { fill: { type: 'pattern' } },
                                };
                            },
                        },
                        {
                            type: 'radar-area',
                            angleKey: 'trait',
                            radiusKey: 'tank',
                            marker: { size: 30 },
                            styler: (): AgRadarAreaSeriesStyle | undefined => {
                                return {
                                    fill: { type: 'pattern' },
                                    marker: { fill: { type: 'gradient' } },
                                };
                            },
                        },
                    ],
                });
            });
            it('snapshot', async () => {
                // The 'pattern' fill type renders slightly differently on GitHub CI, imperceptible without an image-diff aid.
                await compare(looserSnapshotDefaults(0.08));
            });
        });
        describe('highlights', () => {
            beforeEach(async () => {
                chart = await createEnterpriseChart<O>({
                    data,
                    ...SINGLE_HIGHLIGHT_SHARED_TOOLTIP,
                    series: [
                        {
                            type: 'radar-area',
                            angleKey: 'trait',
                            radiusKey: 'healer',
                            styler: styler.frozen,
                        },
                        {
                            type: 'radar-area',
                            angleKey: 'trait',
                            radiusKey: 'tank',
                            strokeWidth: 3,
                            strokeOpacity: 0.9,
                            styler: styler.frozen,
                        },
                        {
                            type: 'radar-area',
                            angleKey: 'trait',
                            radiusKey: 'damage',
                            styler: styler.frozen,
                        },
                    ],
                    legend: {
                        position: 'bottom',
                        item: { line: { length: 40 } },
                    },
                });
            });

            const miss = { x: 10, y: 10 } as const;
            const series0datum0 = { x: 400, y: 186 } as const;
            const series0datum2 = { x: 587, y: 385 } as const;
            const series1datum0 = { x: 400, y: 70 } as const;
            const legendItem0 = { x: 300, y: 572 } as const;
            const legendItem1 = { x: 400, y: 572 } as const;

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

    it('should dim non-highlight markers with cutout in multi-series radar area', async () => {
        const options: AgPolarChartOptions = {
            ...SINGLE_HIGHLIGHT_SHARED_TOOLTIP,
            data: [
                { subject: 'Maths', gradeA: 7, gradeB: 4.2 },
                { subject: 'Physics', gradeA: 4.3, gradeB: 8.5 },
                { subject: 'Biology', gradeA: 3, gradeB: 3 },
                { subject: 'History', gradeA: 6.5, gradeB: 4.3 },
                { subject: 'P.E.', gradeA: 9.8, gradeB: 6.4 },
            ],
            series: [
                {
                    type: 'radar-area',
                    angleKey: 'subject',
                    radiusKey: 'gradeA',
                    strokeWidth: 5,
                    marker: { enabled: true, size: 28 },
                },
                {
                    type: 'radar-area',
                    angleKey: 'subject',
                    radiusKey: 'gradeB',
                    strokeWidth: 5,
                    marker: { enabled: true, size: 28 },
                },
            ],
        };

        chart = await createEnterpriseChart(options);

        await hoverAction(300, 200)(chart);
        await waitForChartStability(chart);
        await compare();
    });

    describe('AG-15743 legendItemName', () => {
        testLegendItemName({
            create: async (o) => (chart = await createEnterpriseChart(o)),
            compare,
            chartOptions: {
                data: [
                    { x: 0, s1: 100, s2: 200, s3: 300 },
                    { x: 1, s1: 100, s2: 200, s3: 300 },
                    { x: 3, s1: 100, s2: 200, s3: 300 },
                ],
                series: [
                    { type: 'radar-area', angleKey: 'x', radiusKey: 's1', radiusName: 'series 1' },
                    { type: 'radar-area', angleKey: 'x', radiusKey: 's2', radiusName: 'series 2' },
                    { type: 'radar-area', angleKey: 'x', radiusKey: 's3', radiusName: 'series 3' },
                ],
            },
        });
    });

    describe('null category key', () => {
        const RADAR_AREA_NULL_CATEGORY_KEY_DATA = [
            { subject: 'Maths', gradeA: 7 },
            { subject: null, gradeA: 4.3 },
            { subject: 'Biology', gradeA: 3 },
        ];

        const RADAR_AREA_NULL_CATEGORY_KEY_OPTIONS: AgChartOptions = {
            data: RADAR_AREA_NULL_CATEGORY_KEY_DATA,
            series: [
                {
                    type: 'radar-area',
                    angleKey: 'subject',
                    radiusKey: 'gradeA',
                },
            ],
        };

        it('should reject null category key with warning', async () => {
            const options: AgChartOptions = { ...RADAR_AREA_NULL_CATEGORY_KEY_OPTIONS };
            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - invalid value of type [object] for [RadarAreaSeries-1 / angleValue] ignored:",
    "[null]",
  ],
]
`);
            await compare();
        });

        it('should accept null category key when allowNullKeys is true', async () => {
            const series = withUndocumentedOptions(RADAR_AREA_NULL_CATEGORY_KEY_OPTIONS.series![0], {
                allowNullKeys: true,
            });
            const options: AgChartOptions = { ...RADAR_AREA_NULL_CATEGORY_KEY_OPTIONS, series: [series] };
            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`[]`);
            await compare();
        });
    });

    describe('undefined category key', () => {
        const RADAR_AREA_UNDEFINED_CATEGORY_KEY_DATA = [
            { subject: 'Maths', gradeA: 7 },
            { subject: undefined, gradeA: 4.3 },
            { subject: 'Biology', gradeA: 3 },
        ];

        const RADAR_AREA_NULL_AND_UNDEFINED_KEYS_DATA = [
            { subject: 'Maths', gradeA: 7 },
            { subject: null, gradeA: 4.3 },
            { subject: undefined, gradeA: 5 },
            { subject: 'Biology', gradeA: 3 },
        ];

        const RADAR_AREA_UNDEFINED_CATEGORY_KEY_OPTIONS: AgChartOptions = {
            data: RADAR_AREA_UNDEFINED_CATEGORY_KEY_DATA,
            series: [
                {
                    type: 'radar-area',
                    angleKey: 'subject',
                    radiusKey: 'gradeA',
                },
            ],
        };

        const RADAR_AREA_NULL_AND_UNDEFINED_KEYS_OPTIONS: AgChartOptions = {
            data: RADAR_AREA_NULL_AND_UNDEFINED_KEYS_DATA,
            series: [
                {
                    type: 'radar-area',
                    angleKey: 'subject',
                    radiusKey: 'gradeA',
                },
            ],
        };

        it('should reject undefined category key with warning', async () => {
            const options: AgChartOptions = { ...RADAR_AREA_UNDEFINED_CATEGORY_KEY_OPTIONS };
            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - invalid value of type [undefined] for [RadarAreaSeries-1 / angleValue] ignored:",
    "[undefined]",
  ],
]
`);
            await compare();
        });

        it('should accept undefined category key when allowNullKeys is true', async () => {
            const series = withUndocumentedOptions(RADAR_AREA_UNDEFINED_CATEGORY_KEY_OPTIONS.series![0], {
                allowNullKeys: true,
            });
            const options: AgChartOptions = { ...RADAR_AREA_UNDEFINED_CATEGORY_KEY_OPTIONS, series: [series] };
            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`[]`);
            await compare();
        });

        it('should treat null and undefined as distinct categories', async () => {
            const series = withUndocumentedOptions(RADAR_AREA_NULL_AND_UNDEFINED_KEYS_OPTIONS.series![0], {
                allowNullKeys: true,
            });
            const options: AgChartOptions = { ...RADAR_AREA_NULL_AND_UNDEFINED_KEYS_OPTIONS, series: [series] };
            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`[]`);
            await compare();
        });
    });

    describe('bigint values (AG-16608)', () => {
        // Out-of-safe-range bigint radius values that would lose precision if narrowed to Number.
        const plainData = [
            { subject: 'Maths', grade: BIG },
            { subject: 'Physics', grade: BIG * 2n },
            { subject: 'Biology', grade: BIG * 3n },
        ];

        it('renders a radar-area series with out-of-safe-range bigint radius values', async () => {
            const options: AgChartOptions = {
                data: plainData,
                series: [{ type: 'radar-area', angleKey: 'subject', radiusKey: 'grade' }],
                axes: { angle: { type: 'angle-category' }, radius: { type: 'radius-number' } },
            };
            chart = await createEnterpriseChart(options);
            await compare();
            expectWarningsCalls().toMatchInlineSnapshot(`[]`);
        });
    });

    describe('shadow', () => {
        const shadowOptions = (seriesShadow?: typeof SHADOW): AgChartOptions => ({
            data: EXAMPLE_OPTIONS.data,
            series: [{ type: 'radar-area', angleKey: 'subject', radiusKey: 'gradeA', shadow: seriesShadow }],
            legend: { enabled: false },
        });

        it('defaults to a disabled shadow', async () => {
            const options = shadowOptions();
            chart = await createEnterpriseChart(options);

            expect(getSeriesOptions<AgRadarAreaSeriesOptions>(chart).shadow).toEqual(DEFAULT_DISABLED_SHADOW);
        });

        it('shadows nothing when no shadow is set', async () => {
            const options = shadowOptions();
            chart = await createEnterpriseChart(options);

            const { contentGroup } = deproxy(chart).series[0];
            expect(collectShapes(contentGroup).length).toBeGreaterThan(0);
            expect(shadowedShapes(contentGroup)).toEqual([]);
        });

        it('shadows the fill but not the line', async () => {
            const options = shadowOptions(SHADOW);
            chart = await createEnterpriseChart(options);

            const { contentGroup } = deproxy(chart).series[0];
            const { areaGroup, lineGroup } = getRadarAreaGroups(chart);
            const areaShapes = collectShapes(areaGroup);
            expect(areaShapes).toHaveLength(1);
            expect(areaShapes[0].fillShadow).toMatchObject(SHADOW);

            const lineShapes = collectShapes(lineGroup);
            expect(lineShapes).toHaveLength(1);
            expect(shadowedShapes(lineGroup)).toEqual([]);
            expect(shadowedShapes(contentGroup)).toEqual(areaShapes);
        });

        it('renders with the shadow enabled', async () => {
            const options = shadowOptions(SHADOW);
            chart = await createEnterpriseChart(options);
            await compare();
        });
    });

    describe('all series hidden', () => {
        it('should not warn when every series is toggled off', async () => {
            const options: AgChartOptions = {
                ...EXAMPLE_OPTIONS,
                series: EXAMPLE_OPTIONS.series?.map((series) => ({
                    ...series,
                    visible: false,
                })),
            };
            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`[]`);
        });
    });

    it.each([
        ['matches the area while markers are off', false],
        ['is solid while markers are on', true],
    ])('ag-opal legend marker %s', async (_name, enabled) => {
        chart = deproxy(
            await createStockThemedChart(
                {
                    data: [
                        { k: 'a', v1: 1, v2: 2 },
                        { k: 'b', v1: 2, v2: 3 },
                        { k: 'c', v1: 3, v2: 1 },
                    ],
                    series: ['v1', 'v2'].map((radiusKey) => ({
                        type: 'radar-area',
                        angleKey: 'k',
                        radiusKey,
                        marker: { enabled },
                    })),
                },
                'ag-opal'
            )
        );

        const { fill, marker } = getSeriesOptions<{ fill: unknown; marker: { fill: unknown } }>(chart, 1);
        expect(fill).toMatchObject({ type: 'pattern' });
        expect(marker.fill).toEqual(enabled ? expect.stringMatching(/^#[0-9a-f]{6}$/) : fill);
    });
});

describeSeriesConformance(ENTERPRISE_SERIES_FIXTURES['radar-area'], AgCharts);
