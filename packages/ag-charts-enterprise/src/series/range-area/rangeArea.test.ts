import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    type AgCartesianChartOptions,
    type AgChartOptions,
    AgCharts,
    type AgRangeAreaSeriesLabelPlacement,
    type AgRangeAreaSeriesOptions,
    type AgRangeAreaSeriesStyle,
    type AgRangeAreaSeriesStylerParams,
    type AgSeriesMarkerStyle,
    type AgSeriesMarkerStylerParams,
} from 'ag-charts-community';
import {
    BIG,
    type ChartOrProxy,
    HIGH_VOLUME_COUNT,
    HIGH_VOLUME_SIGNALS,
    IMAGE_SNAPSHOT_DEFAULTS,
    type MockRangeAreaStyler,
    NEG_BIG,
    STRIPPED_NUMBER_AXES,
    STRIPPED_UNIT_TIME_AXES,
    type SceneNodeExpectation,
    clickAction,
    compareImageSnapshot,
    createSceneGeometrySampler,
    deproxy,
    describeSeriesConformance,
    expectAnimatedEndpointsMatchStatic,
    expectMonotonic,
    expectPixelIdenticalAcrossMagnitude,
    expectProgresses,
    expectSceneTrajectory,
    expectTrajectoryMirroredX,
    expectWarningsCalls,
    getSeriesAt,
    getSeriesNodeData,
    getSeriesOptions,
    getSeriesSelectionNodes,
    hoverAction,
    isoEpochPair,
    magnitudePair,
    newFreezableMock,
    scaleToBigIntFinite,
    setupMockCanvas,
    setupMockConsole,
    shadowAt,
    spyOnAnimationFrames,
    testLegendItemName,
    useFailedRootCast,
    waitForChartStability,
    withUndocumentedOptions,
} from 'ag-charts-community-test';
import { type Shape, Transformable } from 'ag-charts-core';

import { ENTERPRISE_SERIES_FIXTURES } from '../../test/conformance/enterpriseSeriesFixtures';
import { destroyChart } from '../../test/enterpriseSeriesAccessors';
import {
    createEnterpriseChart,
    createStockThemedChart,
    pixelAt,
    prepareEnterpriseTestOptions,
    renderEnterpriseChartImage,
} from '../../test/utils';
import type { RangeAreaMarkerDatum } from './rangeAreaUtil';

const RED = [255, 0, 0];
const HALF_BLACK = [128, 128, 128];

// The test data rows are keyed by `month`; the datum type keeps its row opaque.
type ClickableMarkerDatum = RangeAreaMarkerDatum & { datum: { month: string | Date } };

describe('RangeAreaSeries', () => {
    setupMockConsole();

    let chart: ChartOrProxy<any>;
    const ctx = setupMockCanvas();

    function lowAndHigh<T>(p: T): { low: T; high: T } {
        return { low: p, high: p };
    }

    afterEach(() => {
        chart = destroyChart(chart);
    });

    const CATEGORY_DATA: { month: string | Date; high: number; low: number; average: number }[] = [
        {
            month: 'Jan',
            high: 9,
            low: 4,
            average: 6,
        },
        {
            month: 'Feb',
            high: 9,
            low: 4,
            average: 6,
        },
        {
            month: 'Mar',
            high: 11,
            low: 5,
            average: 8,
        },
        {
            month: 'Apr',
            high: 14,
            low: 7,
            average: 11,
        },
        {
            month: 'May',
            high: 17,
            low: 10,
            average: 14,
        },
        {
            month: 'June',
            high: 20,
            low: 13,
            average: 17,
        },
        {
            month: 'July',
            high: 23,
            low: 15,
            average: 19,
        },
        {
            month: 'Aug',
            high: 22,
            low: 15,
            average: 19,
        },
        {
            month: 'Sept',
            high: 19,
            low: 13,
            average: 16,
        },
        {
            month: 'Oct',
            high: 15,
            low: 10,
            average: 13,
        },
        {
            month: 'Nov',
            high: 11,
            low: 7,
            average: 9,
        },
        {
            month: 'Dec',
            high: 9,
            low: 5,
            average: 7,
        },
    ];
    const CONTINUOUS_DATA = CATEGORY_DATA.map(
        (datum: { month: string | Date; low: number; high: number; average: number }, i: number) => ({
            ...datum,
            month: new Date(2022, i, 15),
        })
    );

    const RANGE_AREA_OPTIONS: AgChartOptions = {
        data: CATEGORY_DATA,
        series: [
            {
                type: 'range-area',
                xKey: 'month',
                yLowKey: 'low',
                yHighKey: 'high',
                label: {
                    enabled: true,
                    formatter: ({ value }) => `${value}°C`,
                },
                fill: '#E7E8E9',
                item: lowAndHigh({
                    strokeWidth: 2,
                    stroke: '#2A5783',
                    marker: {
                        enabled: true,
                    },
                }),
            },
        ],
    };

    const compare = async (options = { ...IMAGE_SNAPSHOT_DEFAULTS, failureThreshold: 0 }) => {
        await compareImageSnapshot(chart, ctx, options);
    };

    it(`should render a range-area chart as expected`, async () => {
        const options: AgChartOptions = { ...RANGE_AREA_OPTIONS };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it.each([
        ['ag-default', 0.5],
        ['ag-default-dark', 1],
    ])('should default the series and marker shadow fill for %s', async (theme, fillOpacity) => {
        chart = await createEnterpriseChart({
            ...RANGE_AREA_OPTIONS,
            theme,
            series: [
                {
                    ...RANGE_AREA_OPTIONS.series?.[0],
                    shadow: { enabled: true },
                    marker: { shadow: { enabled: true } },
                },
            ],
        } as AgCartesianChartOptions);

        const series = getSeriesOptions<AgRangeAreaSeriesOptions>(chart);
        expect(series.shadow).toMatchObject({ fill: '#000', fillOpacity });
        expect(series.marker?.shadow).toMatchObject({ fill: '#000', fillOpacity });
    });

    describe('node interactions with markers disabled (AG-10226)', () => {
        const seriesNodeClick = vi.fn();

        const rangeAreaOptions = (low: boolean, high: boolean): AgCartesianChartOptions => ({
            ...RANGE_AREA_OPTIONS,
            series: [
                {
                    type: 'range-area',
                    xKey: 'month',
                    yLowKey: 'low',
                    yHighKey: 'high',
                    item: {
                        low: { marker: { enabled: low } },
                        high: { marker: { enabled: high } },
                    },
                    listeners: { seriesNodeClick },
                },
            ],
        });

        const clickNode = async (month: string) => {
            const node = getSeriesNodeData<ClickableMarkerDatum>(chart).find((d) => d.datum.month === month);
            expect(node).toBeDefined();
            const { canvasX, canvasY } = Transformable.toCanvasPoint(
                getSeriesAt(chart).contentGroup,
                node!.point.x,
                node!.point.y
            );
            await clickAction(canvasX, canvasY)(chart);
            await waitForChartStability(chart);
        };

        beforeEach(() => {
            seriesNodeClick.mockReset();
        });

        it('fires nodeClick when neither side renders markers', async () => {
            chart = await createEnterpriseChart(rangeAreaOptions(false, false));
            await clickNode('Feb');

            expect(seriesNodeClick).toHaveBeenCalledTimes(1);
            expect(seriesNodeClick.mock.calls[0][0].datum).toEqual(CATEGORY_DATA[1]);
        });

        it('fires nodeClick when only the low side renders markers', async () => {
            chart = await createEnterpriseChart(rangeAreaOptions(true, false));
            await clickNode('Feb');

            expect(seriesNodeClick).toHaveBeenCalledTimes(1);
            expect(seriesNodeClick.mock.calls[0][0].datum).toEqual(CATEGORY_DATA[1]);
        });

        it('fires nodeClick when only the high side renders markers', async () => {
            chart = await createEnterpriseChart(rangeAreaOptions(false, true));
            await clickNode('Feb');

            expect(seriesNodeClick).toHaveBeenCalledTimes(1);
            expect(seriesNodeClick.mock.calls[0][0].datum).toEqual(CATEGORY_DATA[1]);
        });
    });

    it(`should render a range-area chart with inverted high and low values`, async () => {
        const options: AgChartOptions = {
            ...RANGE_AREA_OPTIONS,
            data: CATEGORY_DATA.map((datum) => ({
                ...datum,
                low: datum.high,
                high: datum.low,
            })),
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render a range-area chart with some inverted high and low values`, async () => {
        const invertedDataIndices = [2, 5, 9];

        const options: AgChartOptions = {
            ...RANGE_AREA_OPTIONS,
            data: CATEGORY_DATA.map((datum, index) => ({
                ...datum,
                low: invertedDataIndices.includes(index) ? datum.high : datum.low,
                high: invertedDataIndices.includes(index) ? datum.low : datum.high,
            })),
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render a range-area chart with missing and invalid y values`, async () => {
        const invalidDataIndices = [2, 5, 9];
        const options: AgChartOptions = {
            ...RANGE_AREA_OPTIONS,
            data: CATEGORY_DATA.map((datum, index) => ({
                ...datum,
                low: invalidDataIndices.includes(index) ? `invalid` : datum.low,
                high: invalidDataIndices.includes(index) ? `invalid` : datum.high,
            })),
        };
        chart = await createEnterpriseChart(options);
        await compare();
        expectWarningsCalls().toMatchInlineSnapshot(`[]`);
    });

    it(`AG-17099 should render gaps in aggregated mode with a large null block`, async () => {
        const data = Array.from({ length: 2100 }, (_, i) => ({
            x: i,
            high: i < 200 || i >= 1900 ? Math.sin(i / 20) * 10 + 25 : null,
            low: i < 200 || i >= 1900 ? Math.sin(i / 20) * 10 + 10 : null,
        }));
        const options: AgCartesianChartOptions = {
            data,
            series: [{ type: 'range-area', xKey: 'x', yHighKey: 'high', yLowKey: 'low' }],
            axes: {
                x: { type: 'number', position: 'bottom' },
                y: { type: 'number', position: 'left' },
            },
            width: 400,
            height: 300,
        };
        chart = await createEnterpriseChart(options);
        await compare();
        expectWarningsCalls().toMatchInlineSnapshot(`[]`);
    });

    it(`AG-17099 should render a gap in aggregated mode with a single null row`, async () => {
        const highValue = (i: number) => {
            if (i === 2000) return null;
            return i < 2000 ? 30 : 60;
        };
        const lowValue = (i: number) => {
            if (i === 2000) return null;
            return i < 2000 ? 10 : 40;
        };
        const data = Array.from({ length: 5000 }, (_, i) => ({
            x: i,
            high: highValue(i),
            low: lowValue(i),
        }));
        const options: AgCartesianChartOptions = {
            data,
            series: [{ type: 'range-area', xKey: 'x', yHighKey: 'high', yLowKey: 'low' }],
            axes: {
                x: { type: 'number', position: 'bottom' },
                y: { type: 'number', position: 'left' },
            },
            width: 400,
            height: 300,
        };
        chart = await createEnterpriseChart(options);
        await compare();
        expectWarningsCalls().toMatchInlineSnapshot(`[]`);
    });

    it(`should render a range-area chart with reversed axes`, async () => {
        const options: AgChartOptions = {
            ...RANGE_AREA_OPTIONS,
            axes: {
                y: {
                    position: 'left',
                    type: 'number',
                    reverse: true,
                },
                x: {
                    position: 'bottom',
                    type: 'category',
                    reverse: true,
                },
            },
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render a range-area chart with a unit time x-axis`, async () => {
        const options: AgChartOptions = {
            ...RANGE_AREA_OPTIONS,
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
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render a range-area chart with reversed unit time x-axis`, async () => {
        const options: AgChartOptions = {
            ...RANGE_AREA_OPTIONS,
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
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render a range-area chart with a number x-axis`, async () => {
        const invalidDataIndices = [2, 5, 9];
        const options: AgChartOptions = {
            ...RANGE_AREA_OPTIONS,
            data: CONTINUOUS_DATA.map((datum, index) => ({
                ...datum,
                month: invalidDataIndices.includes(index) ? `invalid` : datum.month,
            })),
            axes: {
                y: {
                    position: 'left',
                    type: 'number',
                },
                x: {
                    position: 'bottom',
                    type: 'number',
                },
            },
        };
        chart = await createEnterpriseChart(options);
        await compare();
        expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - invalid value of type [string] for [RangeAreaSeries-1 / xValue] ignored:",
    "[invalid]",
  ],
]
`);
    });

    it(`should render a range-area chart with reversed number x-axis`, async () => {
        const invalidDataIndices = [2, 5, 9];
        const options: AgChartOptions = {
            ...RANGE_AREA_OPTIONS,
            data: CONTINUOUS_DATA.map((datum, index) => ({
                ...datum,
                month: invalidDataIndices.includes(index) ? `invalid` : datum.month,
            })),
            axes: {
                y: {
                    position: 'left',
                    type: 'number',
                },
                x: {
                    position: 'bottom',
                    type: 'number',
                    reverse: true,
                },
            },
        };
        chart = await createEnterpriseChart(options);
        await compare();
        expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - invalid value of type [string] for [RangeAreaSeries-1 / xValue] ignored:",
    "[invalid]",
  ],
]
`);
    });

    it(`should render a range-area chart with missing and invalid x values`, async () => {
        const options: AgChartOptions = {
            ...RANGE_AREA_OPTIONS,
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
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render the legend shape as expected`, async () => {
        const options: AgChartOptions = {
            data: [
                { x: 'q1', fHi: 22, fLo: 18, gHi: 15, gLo: 14, kHi: 7, kLo: 4 },
                { x: 'q2', fHi: 24, fLo: 19, gHi: 18, gLo: 17, kHi: 11, kLo: 6 },
                { x: 'q3', fHi: 21, fLo: 18, gHi: 17, gLo: 16, kHi: 13, kLo: 7 },
                { x: 'q4', fHi: 20, fLo: 17, gHi: 14, gLo: 13, kHi: 9, kLo: 5 },
            ],
            series: [
                {
                    type: 'range-area',
                    xKey: 'x',
                    yHighKey: 'fHi',
                    yLowKey: 'fLo',
                    marker: { shape: 'cross', enabled: false }, // should draw a circle
                },
                {
                    type: 'range-area',
                    xKey: 'x',
                    yHighKey: 'gHi',
                    yLowKey: 'gLo',
                    marker: { shape: 'triangle', enabled: true },
                },
                {
                    type: 'range-area',
                    xKey: 'x',
                    yHighKey: 'kHi',
                    yLowKey: 'kLo',
                    marker: { shape: 'circle', enabled: true },
                },
            ],
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    // Initial load: the band and its stroke lines reveal via a left-to-right clip swipe, markers scale in from zero, labels fade in.
    describe('reversed x axis animation', () => {
        const frames = spyOnAnimationFrames();
        const data = [1, 3, 2, 5, 4, 6].map((y, i) => ({ x: i * 50, low: y, high: y + 3 }));
        const updates = {
            unchanged: data.map((d) => ({ ...d })),
            changed: data.map(({ x, low }) => ({ x, low: low + 2, high: low + 4 })),
        };

        it.each(['unchanged', 'changed'] as const)(
            'should animate as the mirror image of a normal x axis (%s data)',
            async (update) => {
                const capture = async (reverse: boolean) => {
                    chart = await createEnterpriseChart({
                        data,
                        series: [
                            {
                                type: 'range-area',
                                xKey: 'x',
                                yLowKey: 'low',
                                yHighKey: 'high',
                                marker: { enabled: false },
                            },
                        ],
                        axes: {
                            x: { type: 'number', position: 'bottom', reverse },
                            y: { type: 'number', position: 'left' },
                        },
                    });
                    await frames.runToEnd(chart);
                    const sampler = createSceneGeometrySampler(chart);
                    await chart.updateDelta({ data: updates[update] });
                    const trajectory = await frames.captureAnimationFrames(chart, sampler);
                    chart = destroyChart(chart);
                    return trajectory;
                };

                expectTrajectoryMirroredX(await capture(false), await capture(true));
            }
        );
    });

    describe('initial animation', () => {
        const frames = spyOnAnimationFrames();

        // clip:x is only present during the sweep — it drops to 0 once the mask lifts.
        const swipeReveal = (): SceneNodeExpectation => ({
            'clip:x': ['increases', 'progresses', 'bounded'],
            clip: 'any',
        });

        it('reveal by a left-to-right swipe with markers scaling in on the initial load', async () => {
            chart = await createEnterpriseChart({ ...RANGE_AREA_OPTIONS });
            const sampler = createSceneGeometrySampler(chart);
            const trajectory = await frames.captureAnimationFrames(chart, sampler);
            await frames.runToEnd(chart);

            // path reader: the clip window sweeps from collapsed to the full plot width.
            const pathKeys = [...trajectory.at(-1)!.keys()].filter((key) => /^series\[0\]\/path\[/.test(key));
            expect(pathKeys, 'fill + high/low stroke paths').toHaveLength(3);
            for (const key of pathKeys) {
                const clipX = trajectory
                    .map((frame) => frame.get(key)?.['clip:x'])
                    .filter((v): v is number => v != null);
                // Anti-vacuity: the clip starts collapsed and sweeps across, so the specs cannot pass flat.
                expect(clipX[0], `${key} clip:x at frame 0`).toBeLessThanOrEqual(0.01);
                expectMonotonic(clipX, 'increasing');
                expectProgresses(clipX);
            }

            // marker reader: markers scale in from zero size (opacity holds at 1), centre fixed.
            const markerKeys = [...trajectory.at(-1)!.keys()].filter((key) => /^series\[0\]\/marker\[/.test(key));
            expect(markerKeys.length, 'one marker per low + high datum').toBe(CATEGORY_DATA.length * 2);
            for (const key of markerKeys) {
                const width = trajectory.map((frame) => frame.get(key)!.width);
                expect(width[0], `${key} width at frame 0`).toBeLessThanOrEqual(0.01);
                expect(width.at(-1)!, `${key} width settled`).toBeGreaterThan(1);
                expectMonotonic(width, 'increasing');
            }

            // Anti-vacuity for the label fade below: each datum label starts hidden and settles opaque.
            const labelKeys = [...trajectory.at(-1)!.keys()].filter((key) => /\/labels\/text\[/.test(key));
            expect(labelKeys.length, 'sampled data labels').toBeGreaterThan(0);
            for (const key of labelKeys) {
                const opacity = trajectory
                    .map((frame) => frame.get(key)?.opacity)
                    .filter((v): v is number => v != null);
                expect(opacity[0], `${key} opacity at frame 0`).toBeLessThanOrEqual(0.001);
                expect(opacity.at(-1)!, `${key} opacity settled`).toBeCloseTo(1, 2);
            }

            expectSceneTrajectory(trajectory, {
                'series[0]/path[*]': swipeReveal(),
                'series[0]/marker[*]': {
                    width: ['increases', 'bounded'],
                    height: ['increases', 'bounded'],
                    // Markers scale about their fixed data position: top-left drifts, translation holds.
                    x: 'any',
                    y: 'any',
                    translationX: 'constant',
                    translationY: 'constant',
                },
                'series[0]/labels/text[*]': { opacity: ['increases'] },
            });
        });

        it('reveal endpoints match a static render', async () => {
            const options: AgChartOptions = { ...RANGE_AREA_OPTIONS };
            prepareEnterpriseTestOptions(options);
            // Widen each band (low stays below high) so the transition reshapes the render with valid data.
            const widened: AgChartOptions = {
                ...options,
                data: CATEGORY_DATA.map((d) => ({ ...d, low: d.low - 1, high: d.high + 1 })),
            };

            // Bespoke: the prepared options are reused by the update inside `expectAnimatedEndpointsMatchStatic`.
            chart = AgCharts.create(options);
            await expectAnimatedEndpointsMatchStatic(frames, () => ctx.snapshot(), chart, options, widened);
        });
    });

    describe('gradient fill', () => {
        it('should render range area series with a default gradient fill', async () => {
            const options: AgChartOptions = {
                ...RANGE_AREA_OPTIONS,
                series: [
                    {
                        type: 'range-area',
                        xKey: 'month',
                        yLowKey: 'low',
                        yHighKey: 'high',
                        fill: {
                            type: 'gradient',
                        },
                    },
                ],
            };

            chart = await createEnterpriseChart(options);

            await compare();
        });

        it('should render range area series with a gradient fill', async () => {
            const options: AgChartOptions = {
                ...RANGE_AREA_OPTIONS,
                series: [
                    {
                        type: 'range-area',
                        xKey: 'month',
                        yLowKey: 'low',
                        yHighKey: 'high',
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
    });

    describe('AG-8290', () => {
        async function testCase(
            labelOpts: { placement: AgRangeAreaSeriesLabelPlacement; spacing?: number },
            name: string
        ) {
            chart = await createEnterpriseChart({
                data: [
                    { x: '1', yL: 140, yH: 160 },
                    { x: '2', yL: 124, yH: 141 },
                    { x: '3', yL: 112, yH: 165 },
                    { x: '4', yL: 118, yH: 132 },
                ],
                series: [{ type: 'range-area', xKey: 'x', yLowKey: 'yL', yHighKey: 'yH', label: { ...labelOpts } }],
            });
            await compare({ failureThreshold: 0, failureThresholdType: 'percent', customSnapshotIdentifier: name });
        }
        describe('spacing sets the gap between the bar and the label', () => {
            it('inside', async () => {
                await testCase({ placement: 'inside', spacing: 30 }, 'AG-8290-range-area-label-spacing-inside');
            });
            it('outside', async () => {
                await testCase({ placement: 'outside', spacing: 30 }, 'AG-8290-range-area-label-spacing-outside');
            });
        });
    });

    describe('segmentation', () => {
        it('should render range-area series with segmentation styling on x-axis', async () => {
            const options: AgChartOptions = {
                data: [
                    { x: 0, high: 20, low: 10 },
                    { x: 1, high: 25, low: 15 },
                    { x: 2, high: 18, low: 8 },
                    { x: 3, high: 30, low: 20 },
                    { x: 4, high: 35, low: 25 },
                    { x: 5, high: 28, low: 18 },
                ],
                series: [
                    {
                        type: 'range-area',
                        xKey: 'x',
                        yLowKey: 'low',
                        yHighKey: 'high',
                        segmentation: {
                            key: 'x',
                            segments: [
                                { start: 0, stop: 2, fill: 'rgba(255, 0, 0, 0.3)', stroke: 'red', strokeWidth: 2 },
                                { start: 2, stop: 4, fill: 'rgba(0, 0, 255, 0.3)', stroke: 'blue', strokeWidth: 3 },
                                { start: 4, fill: 'rgba(0, 255, 0, 0.3)', stroke: 'green', strokeWidth: 2 },
                            ],
                        },
                    },
                ],
                axes: {
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
            };
            chart = await createEnterpriseChart(options);
            await compareImageSnapshot(chart, ctx);
        });

        it('should render range-area series with segmentation styling on y-axis', async () => {
            const options: AgChartOptions = {
                data: [
                    { category: 'A', high: 20, low: 10 },
                    { category: 'B', high: 35, low: 25 },
                    { category: 'C', high: 28, low: 18 },
                    { category: 'D', high: 42, low: 32 },
                    { category: 'E', high: 30, low: 20 },
                ],
                series: [
                    {
                        type: 'range-area',
                        xKey: 'category',
                        yLowKey: 'low',
                        yHighKey: 'high',
                        segmentation: {
                            key: 'y',
                            segments: [
                                {
                                    start: 10,
                                    stop: 25,
                                    fill: 'rgba(255, 165, 0, 0.3)',
                                    stroke: 'orange',
                                    strokeWidth: 2,
                                    lineDash: [5, 5],
                                },
                                {
                                    start: 25,
                                    stop: 35,
                                    fill: 'rgba(128, 0, 128, 0.3)',
                                    stroke: 'purple',
                                    strokeWidth: 3,
                                },
                                {
                                    start: 35,
                                    fill: 'rgba(0, 255, 255, 0.3)',
                                    stroke: 'cyan',
                                    strokeWidth: 4,
                                    lineDash: [10, 2],
                                },
                            ],
                        },
                    },
                ],
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
            };
            chart = await createEnterpriseChart(options);
            await compareImageSnapshot(chart, ctx);
        });

        it('should render multiple range-area series with different segmentation', async () => {
            const options: AgChartOptions = {
                data: [
                    { x: 0, high1: 20, low1: 10, high2: 25, low2: 5 },
                    { x: 1, high1: 25, low1: 15, high2: 30, low2: 10 },
                    { x: 2, high1: 18, low1: 8, high2: 35, low2: 15 },
                    { x: 3, high1: 30, low1: 20, high2: 28, low2: 18 },
                    { x: 4, high1: 35, low1: 25, high2: 40, low2: 20 },
                ],
                series: [
                    {
                        type: 'range-area',
                        xKey: 'x',
                        yLowKey: 'low1',
                        yHighKey: 'high1',
                        segmentation: {
                            key: 'x',
                            segments: [
                                { start: 0, stop: 2.5, fill: 'rgba(255, 0, 0, 0.2)', stroke: 'red', strokeWidth: 2 },
                                { start: 2.5, fill: 'rgba(0, 0, 255, 0.2)', stroke: 'blue', strokeWidth: 3 },
                            ],
                        },
                    },
                    {
                        type: 'range-area',
                        xKey: 'x',
                        yLowKey: 'low2',
                        yHighKey: 'high2',
                        segmentation: {
                            key: 'x',
                            segments: [
                                {
                                    start: 0,
                                    stop: 3,
                                    fill: 'rgba(0, 255, 0, 0.2)',
                                    stroke: 'green',
                                    strokeWidth: 2,
                                    lineDash: [3, 3],
                                },
                                { start: 3, fill: 'rgba(255, 255, 0, 0.2)', stroke: 'gold', strokeWidth: 3 },
                            ],
                        },
                    },
                ],
                axes: {
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
            };
            chart = await createEnterpriseChart(options);
            await compareImageSnapshot(chart, ctx);
        });

        it('should render range-area series with pattern fill segmentation', async () => {
            const options: AgCartesianChartOptions = {
                data: [
                    { category: 'A', high: 20, low: 10 },
                    { category: 'B', high: 25, low: 15 },
                    { category: 'C', high: 18, low: 8 },
                    { category: 'D', high: 30, low: 20 },
                ],
                series: [
                    {
                        type: 'range-area',
                        xKey: 'category',
                        yLowKey: 'low',
                        yHighKey: 'high',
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
                                    start: 'B',
                                    stop: 'C',
                                    fill: {
                                        type: 'pattern',
                                        pattern: 'horizontal-lines',
                                        strokeWidth: 2,
                                    },
                                    stroke: '#4ecdc4',
                                    strokeWidth: 3,
                                },
                                {
                                    start: 'C',
                                    fill: {
                                        type: 'pattern',
                                        pattern: 'forward-slanted-lines',
                                        strokeWidth: 2,
                                    },
                                    stroke: '#45b7d1',
                                    strokeWidth: 2,
                                },
                            ],
                        },
                    },
                ],
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
            };
            chart = await createEnterpriseChart(options);
            await compareImageSnapshot(chart, ctx);
        });

        it('should render range-area series with gradient fill segmentation', async () => {
            const options: AgCartesianChartOptions = {
                data: [
                    { x: 0, high: 20, low: 10 },
                    { x: 1, high: 25, low: 15 },
                    { x: 2, high: 18, low: 8 },
                    { x: 3, high: 30, low: 20 },
                    { x: 4, high: 35, low: 25 },
                ],
                series: [
                    {
                        type: 'range-area',
                        xKey: 'x',
                        yLowKey: 'low',
                        yHighKey: 'high',
                        segmentation: {
                            key: 'x',
                            segments: [
                                {
                                    start: 0,
                                    stop: 2,
                                    fill: {
                                        type: 'gradient',
                                    },
                                    stroke: '#ff6b6b',
                                    strokeWidth: 2,
                                },
                                {
                                    start: 2,
                                    stop: 4,
                                    fill: {
                                        type: 'gradient',
                                    },
                                    stroke: '#4ecdc4',
                                    strokeWidth: 3,
                                },
                            ],
                        },
                    },
                ],
                axes: {
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
            };
            chart = await createEnterpriseChart(options);
            await compareImageSnapshot(chart, ctx);
        });
    });

    describe('AG-15782 styler', () => {
        type D = { month: string; gain_low: number; gain_high: number; loss_low: number; loss_high: number };
        type C = unknown;
        type M = MockRangeAreaStyler<D, C>;
        let styler: ReturnType<typeof newFreezableMock<D, C, M>>;
        const data = [
            { month: 'January', gain_low: 1200, gain_high: 1500, loss_low: 800, loss_high: 1100 },
            { month: 'February', gain_low: 1500, gain_high: 1650, loss_low: 950, loss_high: 1450 },
            { month: 'March', gain_low: 1700, gain_high: 1920, loss_low: 1600, loss_high: 1815 },
        ];

        beforeEach(() => {
            styler = newFreezableMock<D, C, M>(
                (params: AgRangeAreaSeriesStylerParams<D, C>): AgRangeAreaSeriesStyle | undefined => {
                    if (params.yLowKey === 'gain_low')
                        return {
                            fill: 'cyan',
                            item: lowAndHigh({
                                lineDash: [4, 4],
                                lineDashOffset: 5,
                                stroke: 'blue',
                                strokeWidth: 2.5,
                                marker: {},
                            }),
                        };
                    else if (params.yLowKey === 'loss_low')
                        return {
                            fill: 'magenta',
                            fillOpacity: 0.5,
                            item: lowAndHigh({
                                marker: {
                                    fill: 'indigo',
                                    strokeWidth: 2.5,
                                    size: 20,
                                },
                            }),
                        };
                    return {};
                }
            );
        });
        describe('init', () => {
            let c1: C;
            let c2: C;
            beforeEach(async () => {
                c1 = { name: 'gain context' };
                c2 = { name: 'loss context' };
                chart = await createEnterpriseChart({
                    data,
                    series: [
                        {
                            type: 'range-area',
                            context: c1,
                            xKey: 'month',
                            yName: 'Gain',
                            yLowKey: 'gain_low',
                            yHighKey: 'gain_high',
                            fill: 'cyan',
                            styler: styler.frozen,
                        },
                        {
                            type: 'range-area',
                            context: c2,
                            xKey: 'month',
                            yName: 'Loss',
                            yLowKey: 'loss_low',
                            yHighKey: 'loss_high',
                            styler: styler.frozen,
                            item: lowAndHigh({
                                marker: {
                                    fill: 'lime', // ignored
                                    fillOpacity: 0.5, // not ignored
                                },
                            }),
                        },
                    ],
                });
            });
            it('snapshot', async () => {
                await compare();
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
                const itemStyler = (params: AgSeriesMarkerStylerParams<D, C>): AgSeriesMarkerStyle => {
                    if (params.datum.month === 'February') {
                        if (params.seriesId === 'gain-series') {
                            return { fill: 'gold' };
                        } else {
                            return { fill: 'grey' };
                        }
                    }
                    return {};
                };
                chart = await createEnterpriseChart<AgCartesianChartOptions<D, C>>({
                    data,
                    series: [
                        {
                            type: 'range-area',
                            id: 'gain-series',
                            xKey: 'month',
                            yName: 'Gain',
                            yLowKey: 'gain_low',
                            yHighKey: 'gain_high',
                            fill: 'lime', // ignored
                            marker: {
                                itemStyler,
                            },
                            item: lowAndHigh({
                                marker: {
                                    size: 15,
                                },
                            }),
                            styler: styler.frozen,
                        },
                        {
                            type: 'range-area',
                            id: 'loss-series',
                            xKey: 'month',
                            yName: 'Loss',
                            yLowKey: 'loss_low',
                            yHighKey: 'loss_high',
                            fill: 'olive', // ignored
                            marker: {
                                itemStyler,
                            },
                            item: lowAndHigh({
                                stroke: 'navy', // not ignored
                                strokeWidth: 7, // not ignored
                                marker: {
                                    fill: 'lime', // ignored
                                    fillOpacity: 0.5, // not ignored
                                },
                            }),
                            styler: styler.frozen,
                        },
                    ],
                });
            });
            it('snapshot', async () => {
                await compare();
            });
        });
        describe('gradient-pattern', () => {
            beforeEach(async () => {
                chart = await createEnterpriseChart({
                    data,
                    series: [
                        {
                            type: 'range-area',
                            xKey: 'month',
                            yName: 'Gain',
                            yLowKey: 'gain_low',
                            yHighKey: 'gain_high',
                            styler: () => {
                                return { fill: { type: 'gradient' } };
                            },
                        },
                        {
                            type: 'range-area',
                            xKey: 'month',
                            yName: 'Loss',
                            yLowKey: 'loss_low',
                            yHighKey: 'loss_high',
                            styler: () => {
                                return { fill: { type: 'pattern' } };
                            },
                        },
                    ],
                });
            });
            it('snapshot', async () => {
                await compare();
            });
        });
    });

    describe('invertedSegments with invertedStyle', () => {
        it('should render range-area series with invertedStyle for segments that start inverted', async () => {
            const options: AgChartOptions = {
                data: [
                    { x: 'Jan', high: 10, low: 20 }, // starts inverted (high < low)
                    { x: 'Feb', high: 15, low: 25 },
                    { x: 'Mar', high: 25, low: 15 }, // crosses over (high > low)
                    { x: 'Apr', high: 30, low: 10 },
                    { x: 'May', high: 20, low: 30 }, // inverts again (high < low)
                ],
                series: [
                    {
                        type: 'range-area',
                        xKey: 'x',
                        yLowKey: 'low',
                        yHighKey: 'high',
                        invertedStyle: {
                            fill: 'rgb(255, 87, 87)',
                            fillOpacity: 0.8,
                        },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render range-area series with invertedStyle for segments that start normal', async () => {
            const options: AgChartOptions = {
                data: [
                    { x: 'Jan', high: 20, low: 10 }, // starts normal (high > low)
                    { x: 'Feb', high: 25, low: 15 },
                    { x: 'Mar', high: 15, low: 25 }, // crosses over (high < low)
                    { x: 'Apr', high: 10, low: 30 },
                    { x: 'May', high: 30, low: 20 }, // back to normal (high > low)
                ],
                series: [
                    {
                        type: 'range-area',
                        xKey: 'x',
                        yLowKey: 'low',
                        yHighKey: 'high',
                        invertedStyle: {
                            fill: 'rgb(255, 87, 87)',
                            fillOpacity: 0.8,
                        },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render range-area series with invertedStyle and gradient fills', async () => {
            const options: AgChartOptions = {
                data: [
                    { x: 0, high: 5, low: 15 }, // starts inverted
                    { x: 1, high: 10, low: 20 },
                    { x: 2, high: 20, low: 10 }, // crosses over
                    { x: 3, high: 25, low: 5 },
                    { x: 4, high: 15, low: 25 }, // inverts again
                    { x: 5, high: 10, low: 30 },
                ],
                series: [
                    {
                        type: 'range-area',
                        xKey: 'x',
                        yLowKey: 'low',
                        yHighKey: 'high',
                        fill: {
                            type: 'gradient',
                            colorStops: [{ color: '#4A90E2' }, { color: '#E3F2FD' }],
                        },
                        invertedStyle: {
                            enabled: true,
                            fill: {
                                type: 'gradient',
                                colorStops: [{ color: '#FF5757' }, { color: '#FFE5E5' }],
                            },
                            fillOpacity: 0.8,
                        },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render range-area series with invertedStyle and smooth interpolation', async () => {
            const options: AgChartOptions = {
                data: [
                    { x: 0, high: 10, low: 30 }, // starts inverted
                    { x: 1, high: 15, low: 25 },
                    { x: 2, high: 25, low: 15 }, // crosses to normal
                    { x: 3, high: 30, low: 10 },
                    { x: 4, high: 20, low: 25 }, // crosses to inverted
                    { x: 5, high: 15, low: 30 },
                    { x: 6, high: 28, low: 18 }, // crosses to normal
                    { x: 7, high: 35, low: 12 },
                    { x: 8, high: 18, low: 32 }, // crosses to inverted
                    { x: 9, high: 12, low: 35 },
                ],
                series: [
                    {
                        type: 'range-area',
                        xKey: 'x',
                        yLowKey: 'low',
                        yHighKey: 'high',
                        invertedStyle: {
                            fill: 'rgb(255, 87, 87)',
                            fillOpacity: 0.8,
                        },
                        interpolation: {
                            type: 'smooth',
                        },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render range-area series with invertedStyle and step interpolation', async () => {
            const options: AgChartOptions = {
                data: [
                    { x: 0, high: 10, low: 30 }, // starts inverted
                    { x: 1, high: 15, low: 25 },
                    { x: 2, high: 25, low: 15 }, // crosses to normal
                    { x: 3, high: 30, low: 10 },
                    { x: 4, high: 20, low: 25 }, // crosses to inverted
                    { x: 5, high: 15, low: 30 },
                    { x: 6, high: 28, low: 18 }, // crosses to normal
                    { x: 7, high: 35, low: 12 },
                    { x: 8, high: 18, low: 32 }, // crosses to inverted
                    { x: 9, high: 12, low: 35 },
                ],
                series: [
                    {
                        type: 'range-area',
                        xKey: 'x',
                        yLowKey: 'low',
                        yHighKey: 'high',
                        invertedStyle: {
                            fill: 'rgb(255, 87, 87)',
                            fillOpacity: 0.8,
                        },
                        interpolation: {
                            type: 'step',
                        },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render range-area series with invertedStyle with time and smooth interpolation', async () => {
            const continuousData = [
                { date: new Date(2023, 0, 1), high: 8, low: 18 }, // starts inverted
                { date: new Date(2023, 0, 15), high: 12, low: 22 },
                { date: new Date(2023, 1, 1), high: 20, low: 15 }, // crosses over
                { date: new Date(2023, 1, 15), high: 25, low: 10 },
                { date: new Date(2023, 2, 1), high: 22, low: 28 }, // crosses back
                { date: new Date(2023, 2, 15), high: 18, low: 32 },
                { date: new Date(2023, 3, 1), high: 30, low: 20 }, // crosses over again
                { date: new Date(2023, 3, 15), high: 35, low: 15 },
            ];

            const options: AgChartOptions = {
                data: continuousData,
                series: [
                    {
                        type: 'range-area',
                        xKey: 'date',
                        yLowKey: 'low',
                        yHighKey: 'high',
                        invertedStyle: {
                            fill: 'rgb(255, 87, 87)',
                            fillOpacity: 0.8,
                        },
                        interpolation: {
                            type: 'smooth',
                        },
                    },
                ],
                axes: {
                    x: { type: 'time', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render range-area series with invertedStyle inherited from series styles', async () => {
            const options: AgChartOptions = {
                data: [
                    { category: 'A', high: 12, low: 22 }, // starts inverted
                    { category: 'B', high: 18, low: 28 },
                    { category: 'C', high: 28, low: 18 }, // crosses over
                    { category: 'D', high: 32, low: 12 },
                    { category: 'E', high: 20, low: 30 }, // inverts again
                ],
                series: [
                    {
                        type: 'range-area',
                        xKey: 'category',
                        yLowKey: 'low',
                        yHighKey: 'high',
                        invertedStyle: {
                            fillOpacity: 0.1,
                        },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render range-area series with invertedStyle that never inverts', async () => {
            const options: AgChartOptions = {
                data: [
                    { x: 0, high: 25, low: 15 },
                    { x: 1, high: 30, low: 20 },
                    { x: 2, high: 28, low: 18 },
                    { x: 3, high: 35, low: 25 },
                    { x: 4, high: 32, low: 22 },
                ],
                series: [
                    {
                        type: 'range-area',
                        xKey: 'x',
                        yLowKey: 'low',
                        yHighKey: 'high',
                        invertedStyle: {
                            fill: 'rgb(255, 87, 87)',
                        },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render range-area series with invertedStyle that is always inverted', async () => {
            const options: AgChartOptions = {
                data: [
                    { x: 0, high: 15, low: 25 },
                    { x: 1, high: 20, low: 30 },
                    { x: 2, high: 18, low: 28 },
                    { x: 3, high: 25, low: 35 },
                    { x: 4, high: 22, low: 32 },
                ],
                series: [
                    {
                        type: 'range-area',
                        xKey: 'x',
                        yLowKey: 'low',
                        yHighKey: 'high',
                        invertedStyle: {
                            fill: 'rgb(255, 87, 87)',
                        },
                    },
                ],
                axes: {
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });
    });

    describe('AG-15773 itemStyler itemType', () => {
        it('should render high and low markers differently', async () => {
            type D = { month: string; low: number; high: number };
            const options: AgChartOptions<D> = {
                data: [
                    { month: 'January', low: 1200, high: 1500 },
                    { month: 'February', low: 1500, high: 1650 },
                    { month: 'March', low: 1700, high: 1920 },
                    { month: 'April', low: 1800, high: 2100 },
                    { month: 'May', low: 2000, high: 2300 },
                    { month: 'June', low: 2450, high: 2100 },
                    { month: 'July', low: 2600, high: 2300 },
                    { month: 'August', low: 2200, high: 2550 },
                    { month: 'September', low: 2000, high: 2400 },
                    { month: 'October', low: 1900, high: 2250 },
                    { month: 'November', low: 1750, high: 2100 },
                    { month: 'December', low: 1600, high: 1950 },
                ],
                legend: { item: { line: { length: 50 } } },
                series: [
                    {
                        type: 'range-area',
                        xKey: 'month',
                        yLowKey: 'low',
                        yHighKey: 'high',
                        marker: {
                            size: 25,
                            itemStyler: (params) => {
                                switch (params.itemType) {
                                    case 'high':
                                        return { fill: 'lime', stroke: 'forestgreen', shape: 'star' };
                                    case 'low':
                                        return { fill: 'fuchsia', stroke: 'purple', shape: 'heart' };
                                    default:
                                        return {};
                                }
                            },
                        },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('marker enabled', async () => {
            type Ks = 'a' | 'A' | 'b' | 'B' | 'c' | 'C' | 'd' | 'D' | 'e' | 'E' | 'f' | 'F' | 'g' | 'G';
            type D = { x: string } & { [K in Ks]: number };
            const data: D[] = [
                { x: 'West', a: 1, A: 2, b: 3, B: 4, c: 5, C: 6, d: 7, D: 8, e: 9, E: 10, f: 11, F: 12, g: 13, G: 14 },
                { x: 'East', a: 1, A: 2, b: 3, B: 4, c: 5, C: 6, d: 7, D: 8, e: 9, E: 10, f: 11, F: 12, g: 13, G: 14 },
            ];
            const opts: AgChartOptions<D> = {
                data,
                series: [
                    {
                        type: 'range-area',
                        xKey: 'x',
                        yLowKey: 'a',
                        yHighKey: 'A',
                        yName: 'default',
                    },
                    {
                        type: 'range-area',
                        xKey: 'x',
                        yLowKey: 'b',
                        yHighKey: 'B',
                        yName: 'high markers only',
                        item: { high: { marker: { enabled: true } } },
                    },
                    {
                        type: 'range-area',
                        xKey: 'x',
                        yLowKey: 'c',
                        yHighKey: 'C',
                        yName: 'low markers only',
                        item: { low: { marker: { enabled: true } } },
                    },
                    {
                        type: 'range-area',
                        xKey: 'x',
                        yLowKey: 'd',
                        yHighKey: 'D',
                        yName: 'both (implied)',
                        marker: {},
                    },
                    {
                        type: 'range-area',
                        xKey: 'x',
                        yLowKey: 'e',
                        yHighKey: 'E',
                        yName: 'both (explicit)',
                        marker: { enabled: true },
                    },
                    {
                        type: 'range-area',
                        xKey: 'x',
                        yLowKey: 'f',
                        yHighKey: 'F',
                        yName: 'none (explicit)',
                        marker: { enabled: false },
                    },
                    {
                        type: 'range-area',
                        xKey: 'x',
                        yLowKey: 'g',
                        yHighKey: 'G',
                        yName: 'override off',
                        marker: { enabled: true },
                        item: { low: { marker: { enabled: false } } },
                    },
                ],
            };
            chart = await createEnterpriseChart(opts);
            await compare();
        });
    });

    it('should dim non-highlight markers with cutout in range area', async () => {
        const options: AgChartOptions = {
            data: [
                { category: 'Jan', low: 1, high: 5 },
                { category: 'Feb', low: 2, high: 7 },
                { category: 'Mar', low: 3, high: 6 },
                { category: 'Apr', low: 4, high: 8 },
            ],
            series: [
                {
                    type: 'range-area',
                    xKey: 'category',
                    yLowKey: 'low',
                    yHighKey: 'high',
                    item: {
                        low: { marker: { enabled: true, size: 28 } },
                        high: { marker: { enabled: true, size: 28 } },
                    },
                    highlight: {
                        unhighlightedItem: {
                            fillOpacity: 0.4,
                            strokeOpacity: 0.4,
                        },
                    },
                },
            ],
        };

        chart = await createEnterpriseChart(options);

        await hoverAction(200, 220)(chart);
        await waitForChartStability(chart);
        await compare();
    });

    describe('AG-15743 legendItemName', () => {
        testLegendItemName({
            create: async (o) => (chart = await createEnterpriseChart(o)),
            compare,
            chartOptions: {
                data: [
                    { x: 'West', s1L: 0, s1H: 1, s2L: 2, s2H: 3, s3L: 4, s3H: 5 },
                    { x: 'East', s1L: 0, s1H: 1, s2L: 2, s2H: 3, s3L: 4, s3H: 5 },
                ],
                series: [
                    { type: 'range-area', xKey: 'x', yLowKey: 's1L', yHighKey: 's1H', yName: 'series 1' },
                    { type: 'range-area', xKey: 'x', yLowKey: 's2L', yHighKey: 's2H', yName: 'series 2' },
                    { type: 'range-area', xKey: 'x', yLowKey: 's3L', yHighKey: 's3H', yName: 'series 3' },
                ],
            },
        });
    });

    describe('null category key', () => {
        const RANGE_AREA_NULL_CATEGORY_KEY_DATA = [
            { month: 'Jan', high: 9, low: 4 },
            { month: null, high: 11, low: 5 },
            { month: 'Mar', high: 14, low: 7 },
        ];

        const RANGE_AREA_NULL_CATEGORY_KEY_OPTIONS: AgChartOptions = {
            data: RANGE_AREA_NULL_CATEGORY_KEY_DATA,
            axes: {
                x: { type: 'category', position: 'bottom' },
                y: { type: 'number', position: 'left' },
            },
            series: [
                {
                    type: 'range-area',
                    xKey: 'month',
                    yLowKey: 'low',
                    yHighKey: 'high',
                },
            ],
        };

        it('should reject null category key with warning', async () => {
            const options: AgChartOptions = { ...RANGE_AREA_NULL_CATEGORY_KEY_OPTIONS };
            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - invalid value of type [object] for [RangeAreaSeries-1 / xValue] ignored:",
    "[null]",
  ],
]
`);
            await compare();
        });

        it('should accept null category key when allowNullKeys is true', async () => {
            const series = withUndocumentedOptions(RANGE_AREA_NULL_CATEGORY_KEY_OPTIONS.series![0], {
                allowNullKeys: true,
            });
            const options: AgChartOptions = { ...RANGE_AREA_NULL_CATEGORY_KEY_OPTIONS, series: [series] };
            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`[]`);
            await compare();
        });
    });

    describe('undefined category key', () => {
        const RANGE_AREA_UNDEFINED_CATEGORY_KEY_DATA = [
            { month: 'Jan', high: 9, low: 4 },
            { month: undefined, high: 11, low: 5 },
            { month: 'Mar', high: 14, low: 7 },
        ];

        const RANGE_AREA_NULL_AND_UNDEFINED_KEYS_DATA = [
            { month: 'Jan', high: 9, low: 4 },
            { month: null, high: 10, low: 5 },
            { month: undefined, high: 11, low: 5 },
            { month: 'Apr', high: 14, low: 7 },
        ];

        const RANGE_AREA_UNDEFINED_CATEGORY_KEY_OPTIONS: AgChartOptions = {
            data: RANGE_AREA_UNDEFINED_CATEGORY_KEY_DATA,
            axes: {
                x: { type: 'category', position: 'bottom' },
                y: { type: 'number', position: 'left' },
            },
            series: [
                {
                    type: 'range-area',
                    xKey: 'month',
                    yLowKey: 'low',
                    yHighKey: 'high',
                },
            ],
        };

        const RANGE_AREA_NULL_AND_UNDEFINED_KEYS_OPTIONS: AgChartOptions = {
            data: RANGE_AREA_NULL_AND_UNDEFINED_KEYS_DATA,
            axes: {
                x: { type: 'category', position: 'bottom' },
                y: { type: 'number', position: 'left' },
            },
            series: [
                {
                    type: 'range-area',
                    xKey: 'month',
                    yLowKey: 'low',
                    yHighKey: 'high',
                },
            ],
        };

        it('should reject undefined category key with warning', async () => {
            const options: AgChartOptions = { ...RANGE_AREA_UNDEFINED_CATEGORY_KEY_OPTIONS };
            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - invalid value of type [undefined] for [RangeAreaSeries-1 / xValue] ignored:",
    "[undefined]",
  ],
]
`);
            await compare();
        });

        it('should accept undefined category key when allowNullKeys is true', async () => {
            const series = withUndocumentedOptions(RANGE_AREA_UNDEFINED_CATEGORY_KEY_OPTIONS.series![0], {
                allowNullKeys: true,
            });
            const options: AgChartOptions = { ...RANGE_AREA_UNDEFINED_CATEGORY_KEY_OPTIONS, series: [series] };
            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`[]`);
            await compare();
        });

        it('should treat null and undefined as distinct categories when allowNullKeys is true', async () => {
            const series = withUndocumentedOptions(RANGE_AREA_NULL_AND_UNDEFINED_KEYS_OPTIONS.series![0], {
                allowNullKeys: true,
            });
            const options: AgChartOptions = { ...RANGE_AREA_NULL_AND_UNDEFINED_KEYS_OPTIONS, series: [series] };
            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`[]`);
            await compare();
        });
    });

    describe('bigint values (AG-16608)', () => {
        it('renders a plain range-area series with out-of-safe-range bigint values', async () => {
            expect(
                await renderEnterpriseChartImage(ctx, {
                    data: [
                        { x: 1, lo: NEG_BIG, hi: BIG },
                        { x: 2, lo: NEG_BIG * 2n, hi: BIG * 2n },
                        { x: 3, lo: NEG_BIG, hi: BIG * 3n },
                    ],
                    series: [{ type: 'range-area', xKey: 'x', yLowKey: 'lo', yHighKey: 'hi' }],
                    axes: { x: { type: 'number' }, y: { type: 'number' } },
                })
            ).toMatchImageSnapshot(IMAGE_SNAPSHOT_DEFAULTS);
        });
    });

    describe('ISO datetime (AG-16654)', () => {
        it('renders a range-area series with ISO-8601 datetime-string x values on a time axis', async () => {
            expect(
                await renderEnterpriseChartImage(ctx, {
                    data: [
                        { time: '2024-01-15T09:00:00Z', lo: 4, hi: 12 },
                        { time: '2024-01-15T10:00:00Z', lo: 6, hi: 15 },
                        { time: '2024-01-15T11:00:00Z', lo: 3, hi: 11 },
                        { time: '2024-01-15T12:00:00Z', lo: 8, hi: 18 },
                    ],
                    series: [{ type: 'range-area', xKey: 'time', yLowKey: 'lo', yHighKey: 'hi' }],
                    axes: { x: { type: 'time' }, y: { type: 'number' } },
                })
            ).toMatchImageSnapshot(IMAGE_SNAPSHOT_DEFAULTS);
        });
    });

    describe('bigint high-volume aggregation invariance (AG-16608)', () => {
        const N = HIGH_VOLUME_COUNT;
        const row = (toValue: (v: number) => number | bigint, base: number, i: number) => ({
            x: i + 1,
            lo: toValue(base - 5),
            hi: toValue(base + 5),
        });

        it.each(HIGH_VOLUME_SIGNALS)(
            'renders a %s high-volume bigint range-area identically to its Number baseline',
            async (_label, sig) => {
                await expectPixelIdenticalAcrossMagnitude(
                    ctx,
                    createEnterpriseChart,
                    magnitudePair(
                        {
                            series: [{ type: 'range-area', xKey: 'x', yLowKey: 'lo', yHighKey: 'hi' }],
                            axes: STRIPPED_NUMBER_AXES,
                        },
                        (toValue) => Array.from({ length: N }, (_, i) => row(toValue, sig(i), i)),
                        scaleToBigIntFinite
                    )
                );
            }
        );

        it('renders high-volume ISO-string x identically to numeric epoch x on a time axis', async () => {
            await expectPixelIdenticalAcrossMagnitude(
                ctx,
                createEnterpriseChart,
                isoEpochPair(
                    {
                        series: [{ type: 'range-area', xKey: 'x', yLowKey: 'lo', yHighKey: 'hi' }],
                        axes: STRIPPED_UNIT_TIME_AXES,
                    },
                    N,
                    (x, i) => ({ x, lo: Math.sin(i / 10) - 1, hi: Math.sin(i / 10) + 1 })
                )
            );
        });
    });

    describe('bigint magnitude invariance (AG-16608)', () => {
        const ranges = (rows: Array<[number, number]>) => (toValue: (v: number) => number | bigint) =>
            rows.map(([lo, hi], i) => ({ x: i + 1, lo: toValue(lo), hi: toValue(hi) }));

        it('positions a plain range-area series identically when scaled beyond Number.MAX_VALUE', async () => {
            await expectPixelIdenticalAcrossMagnitude(
                ctx,
                createEnterpriseChart,
                magnitudePair(
                    {
                        series: [{ type: 'range-area', xKey: 'x', yLowKey: 'lo', yHighKey: 'hi' }],
                        axes: STRIPPED_NUMBER_AXES,
                    },
                    ranges([
                        [-3, 3],
                        [-6, 6],
                        [-3, 9],
                    ])
                )
            );
        });
    });

    describe('shadow root', () => {
        const FILLS = { fillOpacity: 1, strokeWidth: 0, marker: { enabled: false } };
        const data = [
            { x: 1, lowA: 2, highA: 8, lowB: 3, highB: 6 },
            { x: 4, lowA: 2, highA: 8, lowB: 3, highB: 6 },
        ];

        const options = (series: AgRangeAreaSeriesOptions[]): AgCartesianChartOptions => ({
            legend: { enabled: false },
            data,
            axes: {
                x: { ...STRIPPED_NUMBER_AXES.x, type: 'number' },
                y: { ...STRIPPED_NUMBER_AXES.y, type: 'number' },
            },
            series,
        });
        const rangeArea = (suffix: 'A' | 'B', extra: Partial<AgRangeAreaSeriesOptions>): AgRangeAreaSeriesOptions => ({
            type: 'range-area',
            xKey: 'x',
            yLowKey: `low${suffix}`,
            yHighKey: `high${suffix}`,
            ...FILLS,
            ...extra,
        });

        /** The number of pixels of the canvas whose colour is `[red, green, blue]`, give or take a channel. */
        const countPixels = (colour: number[]) => {
            const { scene } = deproxy(chart).ctx;
            const { width, height } = scene.canvas;
            const { data: pixels } = scene.canvas.context.getImageData(0, 0, width, height);
            let count = 0;
            for (let i = 0; i < pixels.length; i += 4) {
                if (colour.every((channel, c) => Math.abs(pixels[i + c] - channel) <= 2)) count++;
            }
            return count;
        };

        const failRootCast = useFailedRootCast();

        /** Creates the chart with the root unable to cast, if `rootCasts` is false, so that each series casts its own. */
        const render = async (series: AgRangeAreaSeriesOptions[], rootCasts: boolean) => {
            if (!rootCasts) failRootCast();
            chart = await createEnterpriseChart(options(series));
        };

        it('should not draw the shadow of a later range-area over an earlier one', async () => {
            // The shadow of the later area falls up, onto the part of the earlier area that shows above it.
            const series = [
                rangeArea('A', { fill: 'red' }),
                rangeArea('B', { fill: 'blue', shadow: shadowAt(0, -30) }),
            ];
            const DARKENED_RED = [128, 0, 0];

            await render(series, true);
            expect(countPixels(RED)).toBeGreaterThan(0);
            expect(countPixels(DARKENED_RED)).toBe(0);

            chart = destroyChart(chart);
            await render(series, false);
            expect(countPixels(DARKENED_RED)).toBeGreaterThan(0);
        });

        it('should cast the shadow once where the shadows of two range-areas overlap, not stack them', async () => {
            // To the right of both areas, the shadows of the two overlap over the lower part of the taller one.
            const series = [
                rangeArea('A', { fill: 'red', shadow: shadowAt(40) }),
                rangeArea('B', { fill: 'blue', shadow: shadowAt(40) }),
            ];
            const STACKED = [64, 64, 64];

            await render(series, true);
            expect(countPixels(HALF_BLACK)).toBeGreaterThan(0);
            expect(countPixels(STACKED)).toBe(0);

            chart = destroyChart(chart);
            await render(series, false);
            expect(countPixels(STACKED)).toBeGreaterThan(0);
        });

        it('should cast the shadow of translucent range-areas once where they overlap, as it is cast for one of them', async () => {
            // The fill opacity is the default of the theme, which is translucent. The second area is within the first, so
            // its shadow adds nothing to that of the first, whose pixels are the greys of the canvas.
            const first = rangeArea('A', { fill: 'red', shadow: shadowAt(40) });
            const second = rangeArea('B', { fill: 'blue', shadow: shadowAt(40) });
            const greys = () => {
                const { scene } = deproxy(chart).ctx;
                const { width, height } = scene.canvas;
                const { data: pixels } = scene.canvas.context.getImageData(0, 0, width, height);
                const counts = new Map<number, number>();
                for (let i = 0; i < pixels.length; i += 4) {
                    const grey = pixels[i];
                    if (grey < 255 && grey === pixels[i + 1] && grey === pixels[i + 2]) {
                        counts.set(grey, (counts.get(grey) ?? 0) + 1);
                    }
                }
                return counts;
            };
            const withDefaultOpacity = (area: AgRangeAreaSeriesOptions) => ({ ...area, fillOpacity: undefined });

            await render([withDefaultOpacity(first), withDefaultOpacity(second)], true);
            const both = greys();
            expect(both.size).toBeGreaterThan(0);
            chart = destroyChart(chart);
            await render([withDefaultOpacity(first)], true);

            expect(greys()).toEqual(both);
        });

        it('should draw the shadows of its markers beneath its own fill, not over it', async () => {
            // Half black over a fill of 0.8 red is [128, 26, 26]; beneath it, the fill leaves [230, 26, 26].
            const series = [
                rangeArea('A', {
                    fill: 'red',
                    fillOpacity: 0.8,
                    marker: { enabled: true, size: 8, fill: 'blue', shadow: shadowAt(0, 20) },
                }),
            ];
            const SHADOW_OVER_FILL = [128, 26, 26];
            const SHADOW_BENEATH_FILL = [230, 26, 26];

            await render(series, true);
            expect(countPixels(SHADOW_BENEATH_FILL)).toBeGreaterThan(0);
            expect(countPixels(SHADOW_OVER_FILL)).toBe(0);

            chart = destroyChart(chart);
            await render(series, false);
            expect(countPixels(SHADOW_OVER_FILL)).toBeGreaterThan(0);
        });

        describe('while a highlight dims the series', () => {
            const dimmed = (shadow: ReturnType<typeof shadowAt>): AgCartesianChartOptions => ({
                ...options([
                    rangeArea('A', {
                        fill: 'red',
                        marker: { enabled: true, size: 8, fill: 'blue', fillOpacity: 1, shadow },
                    }),
                    rangeArea('B', { fill: 'green', marker: { enabled: false } }),
                ]),
                highlight: { drawingMode: 'cutout' },
            });
            const SOLID = { ...shadowAt(0, 20), fill: 'black' };

            // The mock canvas only backs the first chart a test creates, and this test compares two.
            const chartCanvas = { getRenderContext2D: () => deproxy(chart).ctx.scene.canvas.context };

            /** The markers of the first series, once a highlight on the second has dimmed it, and a pixel beneath one. */
            const dim = async (shadow: ReturnType<typeof shadowAt>) => {
                chart = await createEnterpriseChart(dimmed(shadow));
                await waitForChartStability(chart);
                const markers = getSeriesSelectionNodes<Shape>(chart, 'datumSelection', 0).filter(
                    (node) => node.visible
                );
                const [{ x, y, width, height }] = markers.map((node) => Transformable.toCanvas(node));

                const [datum] = getSeriesNodeData(chart, 1);
                deproxy(chart).ctx.highlightManager.updateHighlight(deproxy(chart).id, datum);
                await waitForChartStability(chart);

                expect(markers.map((node) => node.drawingMode)).toContain('cutout');
                return { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
            };

            it('should draw the shadows of its markers beneath its own fill', async () => {
                const { x, y } = await dim(SOLID);
                const through = pixelAt(chartCanvas, x, y + 20);

                chart = destroyChart(chart);
                failRootCast();
                await dim(SOLID);
                const local = pixelAt(chartCanvas, x, y + 20);

                // Beneath a translucent red fill, a black shadow lets more red through than the same shadow over it.
                expect(through[0]).toBeLessThan(255);
                expect(through[0]).toBeGreaterThan(local[0]);
            });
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
                        { x: 'a', lo1: 1, hi1: 2, lo2: 2, hi2: 4 },
                        { x: 'b', lo1: 2, hi1: 3, lo2: 3, hi2: 5 },
                    ],
                    series: ['1', '2'].map((n) => ({
                        type: 'range-area',
                        xKey: 'x',
                        yLowKey: `lo${n}`,
                        yHighKey: `hi${n}`,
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

describeSeriesConformance(ENTERPRISE_SERIES_FIXTURES['range-area'], AgCharts);
