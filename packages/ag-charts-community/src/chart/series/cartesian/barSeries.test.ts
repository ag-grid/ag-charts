import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type BandScale, ChartAxisDirection, type Rect, Transformable } from 'ag-charts-core';
import { Caster } from 'ag-charts-test';
import type {
    AgBarSeriesItemStylerParams,
    AgBarSeriesLabelPlacement,
    AgBarSeriesOptions,
    AgBarSeriesStyle,
    AgBarSeriesStylerParams,
    AgBarSeriesTooltipRendererParams,
    AgCartesianChartOptions,
    AgChartInstance,
    AgChartOptions,
    AgPatternColor,
    Padding,
} from 'ag-charts-types';

import { AgCharts } from '../../../api/agCharts';
import { buildLogAxisTestCase } from '../../test/axisTestCases';
import {
    BIG,
    HIGH_VOLUME_COUNT,
    HIGH_VOLUME_SIGNALS,
    NEG_BIG,
    STRIPPED_NUMBER_AXES,
    STRIPPED_TIME_AXES,
    expectPixelIdenticalAcrossMagnitude,
    expectPixelIdenticalAcrossUpdate,
    isoEpochPair,
    magnitudePair,
    scaleToBigIntFinite,
} from '../../test/bigintExamples';
import {
    type BarNodeDatum,
    getBarSeriesContextNodeData,
    getFilteredValueExceedUnfiltered,
    getSeriesLabelObstacles,
    getVisibleLabelTextNodes,
    withUndocumentedChartOptions,
    withUndocumentedOptions,
} from '../../test/communitySeriesAccessors';
import { COMMUNITY_SERIES_FIXTURES } from '../../test/conformance/communitySeriesFixtures';
import { describeSeriesConformance } from '../../test/conformance/describeSeriesConformance';
import {
    DATA_FRACTIONAL_LOG_AXIS,
    DATA_INVALID_DOMAIN_LOG_AXIS,
    DATA_NEGATIVE_LOG_AXIS,
    DATA_POSITIVE_LOG_AXIS,
    DATA_ZERO_EXTENT_LOG_AXIS,
} from '../../test/data';
import * as examples from '../../test/examples';
import { type MockBarStyler, newFreezableMock } from '../../test/freezableMock';
import { HARD_GLOW } from '../../test/glowRender';
import { testLegendItemName } from '../../test/legendItemName';
import { getSeriesContextNodeData, getSeriesOptions, getSeriesSelectionNodes } from '../../test/seriesAccessors';
import type { CartesianOrPolarTestCase, SceneFrameInvariant, SceneNodeExpectation } from '../../test/utils';
import {
    CATEGORY_CENTRE_GRIDLINE_AXES,
    IMAGE_SNAPSHOT_DEFAULTS,
    MIN_UNHIGHLIGHT_DELAY,
    PATTERN_SNAPSHOT_DEFAULTS,
    SINGLE_HIGHLIGHT_SHARED_TOOLTIP,
    type SceneGeometrySample,
    axisReflowSpec,
    cartesianChartAssertions,
    chartPixelAt,
    clickAction,
    compareImageSnapshot,
    countChartPixels,
    createChart,
    createSceneGeometrySampler,
    deproxy,
    expectAnimatedEndpointsMatchStatic,
    expectBarCentresOnCategoryGridlines,
    expectBarCentresRenderedOnCategoryGridlines,
    expectNoAnimation,
    expectRedrawWithSameDataIsStable,
    expectSceneSamplesMatch,
    expectSceneTrajectory,
    expectWarningsCalls,
    focusIndicatorContainsCanvasPoint,
    getAxisBand,
    getAxisCoordinate,
    getSeriesAggregationInternals,
    getSwapChainText,
    hoverAction,
    mixinReversedAxesCases,
    pixelMatches,
    prepareTestOptions,
    pressKey,
    repeat,
    setupMockCanvas,
    setupMockConsole,
    spyOnAnimationFrames,
    spyOnAnimationManager,
    tabIntoChart,
    waitForChartStability,
} from '../../test/utils';
import { BarSeries } from './barSeries';

const EXAMPLES: Record<string, CartesianOrPolarTestCase> = {
    ...mixinReversedAxesCases({
        COLUMN_NUMBER_X_AXIS_NUMBER_Y_AXIS: {
            options: examples.COLUMN_NUMBER_X_AXIS_NUMBER_Y_AXIS,
            assertions: cartesianChartAssertions({ axisTypes: { x: 'number', y: 'number' }, seriesTypes: ['bar'] }),
        },
        COLUMN_TIME_X_AXIS_NUMBER_Y_AXIS: {
            options: examples.COLUMN_TIME_X_AXIS_NUMBER_Y_AXIS,
            assertions: cartesianChartAssertions({ axisTypes: { x: 'unit-time', y: 'number' }, seriesTypes: ['bar'] }),
        },
        STACKED_COLUMN_NUMBER_X_AXIS_NUMBER_Y_AXIS: {
            options: examples.STACKED_COLUMN_NUMBER_X_AXIS_NUMBER_Y_AXIS,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'number', y: 'number' },
                seriesTypes: repeat('bar', 4),
            }),
        },
        GROUPED_COLUMN_NUMBER_X_AXIS_NUMBER_Y_AXIS: {
            options: examples.GROUPED_COLUMN_NUMBER_X_AXIS_NUMBER_Y_AXIS,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'number', y: 'number' },
                seriesTypes: repeat('bar', 4),
            }),
        },
        BAR_NUMBER_X_AXIS_NUMBER_Y_AXIS: {
            options: examples.BAR_NUMBER_X_AXIS_NUMBER_Y_AXIS,
            assertions: cartesianChartAssertions({ axisTypes: { x: 'number', y: 'number' }, seriesTypes: ['bar'] }),
        },
        BAR_TIME_X_AXIS_NUMBER_Y_AXIS: {
            options: examples.BAR_TIME_X_AXIS_NUMBER_Y_AXIS,
            assertions: cartesianChartAssertions({ axisTypes: { x: 'number', y: 'unit-time' }, seriesTypes: ['bar'] }),
        },
        STACKED_BAR_NUMBER_X_AXIS_NUMBER_Y_AXIS: {
            options: examples.STACKED_BAR_NUMBER_X_AXIS_NUMBER_Y_AXIS,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'number', y: 'number' },
                seriesTypes: repeat('bar', 4),
            }),
        },
        STACKED_NORMALISED_SINGLE_BAR_COLUMN_NUMBER_Y_AXIS: {
            options: {
                ...examples.STACKED_BAR_NUMBER_X_AXIS_NUMBER_Y_AXIS,
                series: [
                    {
                        ...(examples.STACKED_BAR_NUMBER_X_AXIS_NUMBER_Y_AXIS.series?.[0] as AgBarSeriesOptions),
                        type: 'bar',
                        normalizedTo: 100,
                    },
                ],
            } satisfies AgCartesianChartOptions,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'number', y: 'number' },
                seriesTypes: repeat('bar', 1),
            }),
        },
        UNSTACKED_NORMALISED_SINGLE_BAR_COLUMN_NUMBER_Y_AXIS: {
            options: {
                ...examples.STACKED_BAR_NUMBER_X_AXIS_NUMBER_Y_AXIS,
                series: [
                    {
                        ...(examples.STACKED_BAR_NUMBER_X_AXIS_NUMBER_Y_AXIS.series?.[0] as AgBarSeriesOptions),
                        type: 'bar',
                        stacked: false,
                        normalizedTo: 100,
                    },
                ],
            } satisfies AgCartesianChartOptions,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'number', y: 'number' },
                seriesTypes: repeat('bar', 1),
            }),
        },
        STACKED_BAR_NUMBER_X_AXIS_NEGATIVE_NUMBER_Y_AXIS: {
            options: examples.STACKED_BAR_NUMBER_X_AXIS_NEGATIVE_NUMBER_Y_AXIS,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'category', y: 'number' },
                seriesTypes: repeat('bar', 4),
            }),
        },
        GROUPED_BAR_NUMBER_X_AXIS_NUMBER_Y_AXIS: {
            options: examples.GROUPED_BAR_NUMBER_X_AXIS_NUMBER_Y_AXIS,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'number', y: 'number' },
                seriesTypes: repeat('bar', 4),
            }),
        },
        COLUMN_CATEGORY_X_AXIS_POSITIVE_LOG_Y_AXIS: buildLogAxisTestCase('bar', DATA_POSITIVE_LOG_AXIS),
        COLUMN_CATEGORY_X_AXIS_NEGATIVE_LOG_Y_AXIS: buildLogAxisTestCase('bar', DATA_NEGATIVE_LOG_AXIS),
        COLUMN_CATEGORY_X_AXIS_FRACTIONAL_LOG_Y_AXIS: buildLogAxisTestCase('bar', DATA_FRACTIONAL_LOG_AXIS),
        COLUMN_CATEGORY_X_AXIS_ZERO_EXTENT_LOG_Y_AXIS: buildLogAxisTestCase('bar', DATA_ZERO_EXTENT_LOG_AXIS, {
            warnings: [
                'AG Charts - The log axis domain contains a value of 0, the chart data cannot be rendered. See log axis documentation for more information.',
            ],
            skipWarningsReversed: false,
        }),
        COLUMN_SINGLE_DATE_CATEGORY_AXIS: {
            options: examples.COLUMN_SINGLE_DATE_CATEGORY_AXIS,
            assertions: cartesianChartAssertions({ axisTypes: { x: 'category', y: 'number' }, seriesTypes: ['bar'] }),
        },
        COLUMN_SINGLE_DATE_TIME_AXIS: {
            options: examples.COLUMN_SINGLE_DATE_TIME_AXIS,
            assertions: cartesianChartAssertions({ axisTypes: { x: 'unit-time', y: 'number' }, seriesTypes: ['bar'] }),
        },
        GROUPED_COLUMN_CATEGORY_DATA_PER_SERIES: {
            options: examples.GROUPED_COLUMN_CATEGORY_DATA_PER_SERIES,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'category', y: 'number' },
                seriesTypes: repeat('bar', 5),
            }),
        },
        STACKED_COLUMN_CATEGORY_DATA_PER_SERIES: {
            options: examples.STACKED_COLUMN_CATEGORY_DATA_PER_SERIES,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'category', y: 'number' },
                seriesTypes: repeat('bar', 5),
            }),
        },
        STACKED_COLUMN_CATEGORY_DATA_PER_SERIES_CLASHING: {
            options: examples.STACKED_COLUMN_CATEGORY_DATA_PER_SERIES_CLASHING,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'category', y: 'number' },
                seriesTypes: repeat('bar', 5),
            }),
        },
        GROUPED_COLUMN_CATEGORY_DATA_PER_SERIES_DIFFERENT_CATEGORIES: {
            options: examples.GROUPED_COLUMN_CATEGORY_DATA_PER_SERIES_DIFFERENT_CATEGORIES,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'category', y: 'number' },
                seriesTypes: repeat('bar', 2),
            }),
        },
        STACKED_COLUMN_CATEGORY_DATA_PER_SERIES_DIFFERENT_CATEGORIES: {
            options: examples.STACKED_COLUMN_CATEGORY_DATA_PER_SERIES_DIFFERENT_CATEGORIES,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'category', y: 'number' },
                seriesTypes: repeat('bar', 2),
            }),
        },
        STACKED_NORMALIZED_COLUMN_CATEGORY_DATA_PER_SERIES_DIFFERENT_CATEGORIES: {
            options: examples.STACKED_NORMALIZED_COLUMN_CATEGORY_DATA_PER_SERIES_DIFFERENT_CATEGORIES,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'category', y: 'number' },
                seriesTypes: repeat('bar', 4),
            }),
        },
        STACKED_COLUMN_GRADIENT_FILL: {
            options: examples.STACKED_COLUMN_GRADIENT_FILL,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'category', y: 'number' },
                seriesTypes: repeat('bar', 4),
            }),
        },
        STACKED_COLUMN_HORIZONTAL_GRADIENT_FILL: {
            options: examples.STACKED_COLUMN_HORIZONTAL_GRADIENT_FILL,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'category', y: 'number' },
                seriesTypes: repeat('bar', 4),
            }),
        },
        STACKED_COLUMN_SERIES_BOUND_VERTICAL_GRADIENT_FILL: {
            options: examples.STACKED_COLUMN_SERIES_BOUND_VERTICAL_GRADIENT_FILL,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'category', y: 'number' },
                seriesTypes: repeat('bar', 4),
            }),
        },
        STACKED_COLUMN_SERIES_BOUND_HORIZONTAL_GRADIENT_FILL: {
            options: examples.STACKED_COLUMN_SERIES_BOUND_HORIZONTAL_GRADIENT_FILL,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'category', y: 'number' },
                seriesTypes: repeat('bar', 4),
            }),
        },
        STACKED_COLUMN_AXES_BOUND_VERTICAL_GRADIENT_FILL: {
            options: examples.STACKED_COLUMN_AXES_BOUND_VERTICAL_GRADIENT_FILL,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'category', y: 'number' },
                seriesTypes: repeat('bar', 4),
            }),
        },
        STACKED_COLUMN_AXES_BOUND_HORIZONTAL_GRADIENT_FILL: {
            options: examples.STACKED_COLUMN_AXES_BOUND_HORIZONTAL_GRADIENT_FILL,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'category', y: 'number' },
                seriesTypes: repeat('bar', 4),
            }),
        },
        GROUPED_COLUMN_GRADIENT_FILL: {
            options: examples.GROUPED_COLUMN_GRADIENT_FILL,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'category', y: 'number' },
                seriesTypes: repeat('bar', 4),
            }),
        },
        GROUPED_COLUMN_HORIZONTAL_GRADIENT_FILL: {
            options: examples.GROUPED_COLUMN_HORIZONTAL_GRADIENT_FILL,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'category', y: 'number' },
                seriesTypes: repeat('bar', 4),
            }),
        },
        GROUPED_COLUMN_SERIES_BOUND_VERTICAL_GRADIENT_FILL: {
            options: examples.GROUPED_COLUMN_SERIES_BOUND_VERTICAL_GRADIENT_FILL,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'category', y: 'number' },
                seriesTypes: repeat('bar', 4),
            }),
        },
        GROUPED_COLUMN_SERIES_BOUND_HORIZONTAL_GRADIENT_FILL: {
            options: examples.GROUPED_COLUMN_SERIES_BOUND_HORIZONTAL_GRADIENT_FILL,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'category', y: 'number' },
                seriesTypes: repeat('bar', 4),
            }),
        },
        GROUPED_COLUMN_AXES_BOUND_VERTICAL_GRADIENT_FILL: {
            options: examples.GROUPED_COLUMN_AXES_BOUND_VERTICAL_GRADIENT_FILL,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'category', y: 'number' },
                seriesTypes: repeat('bar', 4),
            }),
        },
        GROUPED_COLUMN_AXES_BOUND_HORIZONTAL_GRADIENT_FILL: {
            options: examples.GROUPED_COLUMN_AXES_BOUND_HORIZONTAL_GRADIENT_FILL,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'category', y: 'number' },
                seriesTypes: repeat('bar', 4),
            }),
        },
        STACKED_COLUMN_PATTERN_FILL: {
            options: examples.STACKED_COLUMN_PATTERN_FILL,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'category', y: 'number' },
                seriesTypes: repeat('bar', 4),
            }),
            imageSnapshotDefaults: PATTERN_SNAPSHOT_DEFAULTS,
        },
        GROUPED_COLUMN_PATTERN_FILL: {
            options: examples.GROUPED_COLUMN_PATTERN_FILL,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'category', y: 'number' },
                seriesTypes: repeat('bar', 4),
            }),
            imageSnapshotDefaults: PATTERN_SNAPSHOT_DEFAULTS,
        },
        GROUPED_COLUMN_SMALL_PATTERN_FILL: {
            options: examples.GROUPED_COLUMN_SMALL_PATTERN_FILL,
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'category', y: 'number' },
                seriesTypes: repeat('bar', 4),
            }),
            imageSnapshotDefaults: PATTERN_SNAPSHOT_DEFAULTS,
        },
    }),
    BAR_NULL_CATEGORY_KEY: {
        options: examples.BAR_NULL_CATEGORY_KEY_EXAMPLE,
        assertions: cartesianChartAssertions({ axisTypes: { x: 'category', y: 'number' }, seriesTypes: ['bar'] }),
        warnings: [['AG Charts - invalid value of type [object] for [BarSeries-1 / xValue] ignored:', '[null]']],
    },
    BAR_NULL_CATEGORY_KEY_ALLOWED: {
        options: examples.BAR_NULL_CATEGORY_KEY_ALLOWED_EXAMPLE,
        assertions: cartesianChartAssertions({ axisTypes: { x: 'category', y: 'number' }, seriesTypes: ['bar'] }),
    },
    BAR_UNDEFINED_CATEGORY_KEY: {
        options: examples.BAR_UNDEFINED_CATEGORY_KEY_EXAMPLE,
        assertions: cartesianChartAssertions({ axisTypes: { x: 'category', y: 'number' }, seriesTypes: ['bar'] }),
        warnings: [
            ['AG Charts - invalid value of type [undefined] for [BarSeries-1 / xValue] ignored:', '[undefined]'],
        ],
    },
    BAR_UNDEFINED_CATEGORY_KEY_ALLOWED: {
        options: examples.BAR_UNDEFINED_CATEGORY_KEY_ALLOWED_EXAMPLE,
        assertions: cartesianChartAssertions({ axisTypes: { x: 'category', y: 'number' }, seriesTypes: ['bar'] }),
    },
    BAR_NULL_AND_UNDEFINED_KEYS: {
        options: examples.BAR_NULL_AND_UNDEFINED_KEYS_EXAMPLE,
        assertions: cartesianChartAssertions({ axisTypes: { x: 'category', y: 'number' }, seriesTypes: ['bar'] }),
    },
};

const INVALID_DATA_EXAMPLES: Record<string, CartesianOrPolarTestCase> = {
    COLUMN_CATEGORY_X_AXIS_INVALID_DOMAIN_LOG_Y_AXIS: buildLogAxisTestCase('bar', DATA_INVALID_DOMAIN_LOG_AXIS),
};

// Bespoke: the bare `AgCharts.create` calls in this suite either pass prepared options that a later `chart.update` reuses,
// or set the size after preparation, which `createChart` would overwrite with the default.
describe('BarSeries', () => {
    setupMockConsole();

    let chart: AgChartInstance;

    afterEach(() => {
        if (chart != null) {
            chart.destroy();
            (chart as unknown) = undefined;
        }
        vi.restoreAllMocks();
    });

    const ctx = setupMockCanvas();

    const compare = async (defaults = IMAGE_SNAPSHOT_DEFAULTS) => {
        await compareImageSnapshot(chart, ctx, defaults);
    };

    describe('#create', () => {
        beforeEach(() => {
            console.warn = vi.fn();
        });

        test('no data', async () => {
            chart = await createChart({ data: [], series: [{ type: 'bar', xKey: 'x', yKey: 'y' }] });
            await compare();
        });

        it.each(Object.entries(EXAMPLES))(
            'for %s it should create chart instance as expected',
            async (_exampleName, example) => {
                const options: AgChartOptions = { ...example.options };
                chart = await createChart(options);
                await example.assertions(chart);

                if (example.warnings) {
                    for (const [index, message] of example.warnings.entries()) {
                        expect(console.warn).toHaveBeenNthCalledWith(
                            index + 1,
                            ...(Array.isArray(message) ? message : [message])
                        );
                    }
                }
                if (example.warnings == null || example.warnings.length === 0) {
                    expect(console.warn).not.toHaveBeenCalled();
                }
            }
        );

        it.each(Object.entries(EXAMPLES))(
            'for %s it should render to canvas as expected',
            async (_exampleName, example) => {
                const options: AgChartOptions = { ...example.options };
                chart = await createChart(options);
                await compare(example.imageSnapshotDefaults);

                if (example.extraScreenshotActions) {
                    await example.extraScreenshotActions(chart);
                    await compare(example.imageSnapshotDefaults);
                }
            }
        );

        it('should handle missing values in stacked bar charts without rendering spurious bars', async () => {
            const options: AgCartesianChartOptions = {
                data: [
                    {
                        quarter: "Q1'18",
                        iphone: 140,
                        mac: 16,
                        ipad: 14,
                        wearables: 12,
                        services: 20,
                    },
                    {
                        quarter: "Q2'18",
                        iphone: 124,
                        mac: 20,
                        ipad: 14,
                        wearables: 12,
                        services: 30,
                    },
                    {
                        quarter: "Q3'18",
                        iphone: 112,
                        mac: 20,
                        ipad: 18,
                        wearables: 14,
                        services: null, // Missing value - should not render a bar
                    },
                    {
                        quarter: "Q4'18",
                        iphone: 118,
                        mac: 24,
                        ipad: 14,
                        wearables: null, // Missing value - should not render a bar
                        services: 36,
                    },
                ],
                series: [
                    { type: 'bar', xKey: 'quarter', yKey: 'iphone', yName: 'iPhone', stacked: true },
                    { type: 'bar', xKey: 'quarter', yKey: 'mac', yName: 'Mac', stacked: true },
                    { type: 'bar', xKey: 'quarter', yKey: 'ipad', yName: 'iPad', stacked: true },
                    { type: 'bar', xKey: 'quarter', yKey: 'wearables', yName: 'Wearables', stacked: true },
                    { type: 'bar', xKey: 'quarter', yKey: 'services', yName: 'Services', stacked: true },
                ],
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
            };

            chart = await createChart(options);

            // Visual snapshot to ensure no spurious bars are rendered
            await compare();
        });

        it('should handle missing properties in stacked bar charts without rendering spurious bars', async () => {
            const options: AgCartesianChartOptions = {
                data: [
                    {
                        quarter: "Q1'18",
                        iphone: 140,
                        mac: 16,
                        ipad: 14,
                        wearables: 12,
                        services: 20,
                    },
                    {
                        quarter: "Q2'18",
                        iphone: 124,
                        mac: 20,
                        ipad: 14,
                        wearables: 12,
                        services: 30,
                    },
                    {
                        quarter: "Q3'18",
                        iphone: 112,
                        mac: 20,
                        ipad: 18,
                        wearables: 14,
                        // services: null, // Missing property - should not render a bar
                    },
                    {
                        quarter: "Q4'18",
                        iphone: 118,
                        mac: 24,
                        ipad: 14,
                        // wearables: null, // Missing property - should not render a bar
                        services: 36,
                    },
                ],
                series: [
                    { type: 'bar', xKey: 'quarter', yKey: 'iphone', yName: 'iPhone', stacked: true },
                    { type: 'bar', xKey: 'quarter', yKey: 'mac', yName: 'Mac', stacked: true },
                    { type: 'bar', xKey: 'quarter', yKey: 'ipad', yName: 'iPad', stacked: true },
                    { type: 'bar', xKey: 'quarter', yKey: 'wearables', yName: 'Wearables', stacked: true },
                    { type: 'bar', xKey: 'quarter', yKey: 'services', yName: 'Services', stacked: true },
                ],
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
            };

            chart = await createChart(options);

            // Visual snapshot to ensure no spurious bars are rendered
            await compare();
        });
    });

    // Initial-load reveals and data add/remove animations are pinned per-frame by the trajectory CASEs below.

    describe('update animation', () => {
        const animate = spyOnAnimationManager();

        // Update-animation trajectories are pinned by spike CASE 1 and the 'sanity: randomise'
        // endpoint guard; no per-ratio snapshots remain for the plain update.

        // Re-add paint fidelity only — palette and label pixels are invisible to the geometry sampler, and
        // CASE 10 already pins the full toggle trajectory.
        for (const ratio of [1.5, 2]) {
            it(`for BAR_STACKED_AND_GROUPED_NUMBER_CRT_950 should animate at ${ratio * 100}%`, async () => {
                animate(1200, 1);

                const options: AgChartOptions = { ...examples.BAR_STACKED_AND_GROUPED_NUMBER_CRT_950 };
                prepareTestOptions(options);
                const optionsSeries = options.series;
                const reducedSeries = [...(optionsSeries?.slice(0, 2) ?? [])];

                if (ratio > 1) {
                    options.series = reducedSeries;
                }

                chart = AgCharts.create(options);
                await waitForChartStability(chart);

                const testRatio = ratio > 1 ? ratio - 1 : ratio;
                animate(1200, testRatio);

                if (ratio > 1) {
                    options.series = optionsSeries;
                } else {
                    options.series = reducedSeries;
                }

                await chart.update(options);

                await waitForChartStability(chart);
                await compare();
            });
        }
    });

    // Frame-trajectory invariants: step the animation frame-by-frame and assert structural invariants over the
    // whole trajectory rather than pixel-comparing frozen ratios. See spyOnAnimationFrames in chart/test/utils.ts.
    describe('animation frame-trajectory (spike)', () => {
        const frames = spyOnAnimationFrames();

        // The pinned 0-100 y-domain makes data updates within it provably non-scale-affecting.
        const columnOptions = (data: Array<{ x: string; y: number }>): AgChartOptions => {
            return {
                data,
                series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left', min: 0, max: 100 },
                },
            };
        };

        // CASE 1 — non-scale-affecting data update on a vertical (column) series. The changed bar should
        // grow/shrink in one dimension only, while sibling bars and the changed bar's x/width stay put.
        it('CASE 1: column data-update animates height only, monotonically, without disturbing siblings', async () => {
            chart = await createChart(
                columnOptions([
                    { x: 'A', y: 100 },
                    { x: 'B', y: 40 },
                    { x: 'C', y: 70 },
                ])
            );
            await frames.runToEnd(chart);
            const sampleScene = createSceneGeometrySampler(chart);
            const before = sampleScene();
            expect([...before.keys()].filter((k) => k.startsWith('series[0]/rect'))).toHaveLength(3);

            await chart.updateDelta({
                data: [
                    { x: 'A', y: 100 },
                    { x: 'B', y: 20 },
                    { x: 'C', y: 70 },
                ],
            });
            const trajectory = await frames.captureAnimationFrames(chart, sampleScene);
            await frames.runToEnd(chart);
            const after = sampleScene();

            // Endpoints: first frame is the before-state, last frame is the after-state.
            expectSceneSamplesMatch(trajectory[0], before);
            expectSceneSamplesMatch(trajectory.at(-1)!, after);

            // Bar B shrinks in height only (top edge rises, x/width/opacity implicitly constant);
            // EVERYTHING else in the scene — sibling bars, both axes, gridlines, labels — must not move.
            expectSceneTrajectory(trajectory, {
                'series[0]/rect[B]': {
                    height: { during: 'update', expect: ['decreases', 'progresses', 'bounded'] },
                    y: { during: 'update', expect: ['increases', 'bounded'] },
                },
            });
        });

        // CASE 2 — add + remove. Rebalancing the bands moves siblings and the category axis horizontally, but
        // sibling HEIGHTS and the whole value axis must not move.
        it('CASE 2: added bar grows in and removed bar collapses, monotonically', async () => {
            // ADD: A,B,C -> A,B,C,D.
            chart = await createChart(
                columnOptions([
                    { x: 'A', y: 100 },
                    { x: 'B', y: 40 },
                    { x: 'C', y: 70 },
                ])
            );
            await frames.runToEnd(chart);
            const sampleScene = createSceneGeometrySampler(chart);

            await chart.updateDelta({
                data: [
                    { x: 'A', y: 100 },
                    { x: 'B', y: 40 },
                    { x: 'C', y: 70 },
                    { x: 'D', y: 50 },
                ],
            });
            const addTrajectory = await frames.captureAnimationFrames(chart, sampleScene);
            await frames.runToEnd(chart);
            const added = sampleScene();
            expect([...added.keys()].filter((k) => k.startsWith('series[0]/rect'))).toHaveLength(4);

            // Adding D narrows every band, so existing bars shift left and narrow during update while D only
            // grows in vertically; axis labels/ticks may shift left, and D's may only fade in.
            const shiftLeftAndNarrow = {
                x: { during: 'update', expect: ['decreases', 'progresses'] },
                width: { during: 'update', expect: ['decreases', 'progresses'] },
            } as const;
            expectSceneTrajectory(addTrajectory, {
                'series[0]/rect[D]': {
                    height: { during: 'add', expect: ['increases', 'progresses', 'bounded'] },
                    y: { during: 'add', expect: ['decreases', 'bounded'] },
                },
                'series[0]/rect[A]': shiftLeftAndNarrow,
                'series[0]/rect[B]': shiftLeftAndNarrow,
                'series[0]/rect[C]': shiftLeftAndNarrow,
                ...axisReflowSpec('bottom', { shift: 'left' }),
            });
            expect(addTrajectory[0].get('series[0]/rect[D]')?.height ?? 0).toBeLessThanOrEqual(0.001);

            // REMOVE: A,B,C,D -> A,B,C. D collapses to 0 and leaves the scene.
            await chart.updateDelta({
                data: [
                    { x: 'A', y: 100 },
                    { x: 'B', y: 40 },
                    { x: 'C', y: 70 },
                ],
            });
            const removeTrajectory = await frames.captureAnimationFrames(chart, sampleScene);
            await frames.runToEnd(chart);
            expect([...sampleScene().keys()].filter((k) => k.startsWith('series[0]/rect'))).toHaveLength(3);

            // Mirror image of the add: bars shift right and widen during update while D collapses during
            // remove, and the axis labels/ticks shift right with the bands.
            const shiftRightAndWiden = {
                x: { during: 'update', expect: ['increases', 'progresses'] },
                width: { during: 'update', expect: ['increases', 'progresses'] },
            } as const;
            expectSceneTrajectory(removeTrajectory, {
                'series[0]/rect[D]': {
                    height: { during: 'remove', expect: ['decreases', 'progresses'] },
                    y: { during: 'remove', expect: 'increases' },
                },
                'series[0]/rect[A]': shiftRightAndWiden,
                'series[0]/rect[B]': shiftRightAndWiden,
                'series[0]/rect[C]': shiftRightAndWiden,
                ...axisReflowSpec('bottom', { shift: 'right' }),
            });
            expect(removeTrajectory[0].get('series[0]/rect[D]')!.height).toBeGreaterThan(1);
            expect(removeTrajectory.at(-1)!.get('series[0]/rect[D]')?.height ?? 0).toBeLessThanOrEqual(0.001);
        });

        // CASE 5 — scale-affecting update (the LIMIT case). Growing one datum rescales every bar and widens the
        // y-axis gutter, so dimension ISOLATION does not hold; only directional constraints do.
        it('CASE 5: scale-affecting update rescales all bars monotonically (isolation does not hold)', async () => {
            const options: AgChartOptions = {
                data: [
                    { x: 'A', y: 50 },
                    { x: 'B', y: 40 },
                    { x: 'C', y: 70 },
                ],
                series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                // No pinned max — the domain grows with the data, rescaling every bar.
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left', min: 0 },
                },
            };
            chart = await createChart(options);
            await frames.runToEnd(chart);
            const sampleScene = createSceneGeometrySampler(chart);
            const before = sampleScene();

            await chart.updateDelta({
                data: [
                    { x: 'A', y: 50 },
                    { x: 'B', y: 200 },
                    { x: 'C', y: 70 },
                ],
            });
            const trajectory = await frames.captureAnimationFrames(chart, sampleScene);
            await frames.runToEnd(chart);
            const after = sampleScene();

            // Endpoint equality holds for the bars only: the domain change churns axis tick-label nodes, so
            // whole-scene equality is not a valid invariant for a scale-affecting update.
            const rectsOf = (sample: SceneGeometrySample) =>
                new Map([...sample].filter(([key]) => key.startsWith('series[0]/rect')));
            expectSceneSamplesMatch(rectsOf(trajectory[0]), rectsOf(before));
            expectSceneSamplesMatch(rectsOf(trajectory.at(-1)!), rectsOf(after));

            // B rises while fixed-value A and C shrink as the domain expands beneath them; the wider tick labels
            // widen the y-axis gutter, compressing the plot leftwards, and the old y tick set is swapped out.
            const rescales = (heightDirection: 'increases' | 'decreases') =>
                ({
                    height: { during: 'update', expect: [heightDirection, 'progresses'] },
                    y: { during: 'update', expect: heightDirection === 'increases' ? 'decreases' : 'increases' },
                    x: { during: 'update', expect: 'decreases' },
                    width: { during: 'update', expect: 'decreases' },
                }) as const;
            expectSceneTrajectory(trajectory, {
                'series[0]/rect[B]': rescales('increases'),
                'series[0]/rect[A]': rescales('decreases'),
                'series[0]/rect[C]': rescales('decreases'),
                ...axisReflowSpec('bottom', { shift: 'left', translate: 'right' }),
                ...axisReflowSpec('left', { shift: 'up', translate: 'right', plotEdge: 'shrinks', grid: true }),
            });
        });

        // The stacked layers must tile contiguously on EVERY frame — a cross-node invariant that
        // only `frameInvariants` can express.
        it('CASE 10 (CRT-950): stacked layers stay contiguous while a sibling series is removed and re-added', async () => {
            const stackedContiguous: SceneFrameInvariant = {
                name: 'stack tiles contiguously',
                check: (frame) => {
                    const iphone = frame.get("series[0]/rect[Q1'18]");
                    const mac = frame.get("series[1]/rect[Q1'18]");
                    if (iphone == null || mac == null) return undefined;
                    const gap = Math.abs(mac.x - (iphone.x + iphone.width));
                    return gap > 1
                        ? `mac near edge (${mac.x.toFixed(2)}) != iphone far edge (${(iphone.x + iphone.width).toFixed(2)})`
                        : undefined;
                },
            };
            const bandReflow = (height: 'increases' | 'decreases') =>
                ({
                    'series[*]/rect[*]': {
                        height: { during: 'update', expect: [height, 'bounded'] },
                        width: { during: 'update', expect: 'bounded' },
                        x: { during: 'update', expect: 'bounded' },
                        y: { during: 'update', expect: 'bounded' },
                        // A re-added series' bars fade in at full size rather than growing.
                        opacity: {
                            during: ['update', 'add', 'trailing'],
                            expect: ['increases', 'bounded'],
                            settlesAt: 1,
                        },
                    },
                    'series[*]/labels/text[*]': {
                        opacity: {
                            during: ['update', 'add', 'trailing'],
                            expect: ['increases', 'bounded'],
                            settlesAt: 1,
                        },
                        x: { during: 'update', expect: 'bounded' },
                        y: { during: 'update', expect: 'bounded' },
                    },
                }) as const;

            const options: AgChartOptions = { ...examples.BAR_STACKED_AND_GROUPED_NUMBER_CRT_950 };
            prepareTestOptions(options);
            const allSeries = options.series!;
            chart = AgCharts.create(options);
            await frames.runToEnd(chart);
            const sampleScene = createSceneGeometrySampler(chart);

            // A removed series leaves chart.series immediately, so its exit is invisible to the sampler.
            await chart.update({ ...options, series: allSeries.slice(0, 2) });
            const removeTrajectory = await frames.captureAnimationFrames(chart, sampleScene);
            expectSceneTrajectory(removeTrajectory, bandReflow('increases'), {
                frameInvariants: [stackedContiguous],
            });

            await chart.update({ ...options, series: allSeries });
            const addTrajectory = await frames.captureAnimationFrames(chart, sampleScene);
            expectSceneTrajectory(addTrajectory, bandReflow('decreases'), {
                frameInvariants: [stackedContiguous],
            });
        });
    });

    // One CASE per control on the bar-series-test page, in standalone and integrated modes.
    describe('animation -test page actions', () => {
        const frames = spyOnAnimationFrames();

        const groupedSeries = (): NonNullable<AgCartesianChartOptions['series']> => [
            { type: 'bar', xKey: 'quarter', yKey: 'iphone' },
            { type: 'bar', xKey: 'quarter', yKey: 'mac' },
            { type: 'bar', xKey: 'quarter', yKey: 'services' },
        ];
        // The pinned 0-160 y-domain makes the data updates below provably non-scale-affecting.
        const groupedOptions = (mode?: 'integrated'): AgCartesianChartOptions => {
            const options: AgCartesianChartOptions = {
                data: [
                    { quarter: 'Q1', iphone: 140, mac: 16, services: 20 },
                    { quarter: 'Q2', iphone: 124, mac: 20, services: 30 },
                ],
                series: groupedSeries(),
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left', min: 0, max: 160 },
                },
            };
            if (mode != null) {
                (options as AgChartOptions & { mode: string }).mode = mode;
            }
            return options;
        };
        const preparedGroupedOptions = (mode?: 'integrated') => prepareTestOptions(groupedOptions(mode));

        const rectCount = (sample: SceneGeometrySample) =>
            [...sample.keys()].filter((k) => /^series\[\d+\]\/rect/.test(k)).length;

        const groupedCategoryOptions = (): AgChartOptions => ({
            ...examples.INTEGRATED_CHARTS_GROUPED_CATEGORY_AXIS_EXAMPLE,
        });

        // The initial-load reveal: bars grow from the baseline along the value axis while their
        // bands land immediately (the crisp-pixel snap moves band coords by <1px, so 'bounded').
        const revealFromBaseline = (
            dim: 'height' | 'width',
            { progresses = true }: { progresses?: boolean } = {}
        ): Record<string, SceneNodeExpectation> => {
            const grow = {
                during: 'initial',
                expect: progresses
                    ? (['increases', 'progresses', 'bounded'] as const)
                    : (['increases', 'bounded'] as const),
            } as const;
            const holds = { during: ['initial', 'trailing'], expect: 'bounded' } as const;
            return {
                'series[*]/rect[*]':
                    dim === 'height'
                        ? {
                              height: grow,
                              y: { during: 'initial', expect: ['decreases', 'bounded'] },
                              x: holds,
                              width: holds,
                          }
                        : { width: grow, x: holds, y: holds, height: holds },
            };
        };

        const expectStartsCollapsed = (frame: SceneGeometrySample, key: string, dim: 'height' | 'width') => {
            const node = frame.get(key);
            expect(node, key).toBeDefined();
            expect(node![dim]).toBeLessThanOrEqual(0.1);
        };

        // Anti-vacuous guard for snap tests: the change must actually have landed in the scene.
        const expectSceneShifted = (before: SceneGeometrySample, after: SceneGeometrySample) => {
            const shifted = [...after].some(([key, props]) => {
                const prev = before.get(key);
                return (
                    prev != null &&
                    ['x', 'y', 'width', 'height'].some(
                        (p) => prev[p] != null && props[p] != null && Math.abs(props[p] - prev[p]) > 1
                    )
                );
            });
            expect(shifted).toBe(true);
        };

        // "Remove Series" — only the survivors' reflow is observable (the removed series' exit is not).
        it('remove series: surviving bars widen monotonically into the vacated band', async () => {
            const options = preparedGroupedOptions();
            const allSeries = options.series!;
            chart = AgCharts.create(options);
            const sampleScene = createSceneGeometrySampler(chart);

            const { trajectory, before, after } = await frames.captureUpdate(chart, sampleScene, () =>
                chart.update({ ...options, series: allSeries.slice(0, 2) })
            );
            expect(rectCount(before)).toBe(6);
            expect(rectCount(after)).toBe(4);
            expectSceneTrajectory(trajectory, {
                'series[*]/rect[*]': {
                    width: { during: 'update', expect: ['increases', 'progresses'] },
                    height: { during: 'update', expect: 'bounded' },
                    y: { during: 'update', expect: 'bounded' },
                    x: { during: 'update', expect: 'bounded' },
                },
            });
        });

        // "Add Series" — survivors narrow; the entering series fades in at full size.
        it('add series: existing bars narrow and entering bars fade in at full size', async () => {
            const options = preparedGroupedOptions();
            const allSeries = options.series!;
            options.series = allSeries.slice(0, 2);
            chart = AgCharts.create(options);
            const sampleScene = createSceneGeometrySampler(chart);

            const { trajectory, after } = await frames.captureUpdate(chart, sampleScene, () =>
                chart.update({ ...options, series: allSeries })
            );
            expect(rectCount(after)).toBe(6);
            // The settling crisp-pixel snap moves heights by <1px, so 'bounded' rather than 'constant'.
            const narrow = {
                width: { during: 'update', expect: ['decreases', 'progresses'] },
                x: { during: 'update', expect: 'bounded' },
                height: { during: ['update', 'trailing'], expect: 'bounded' },
                y: { during: ['update', 'trailing'], expect: 'bounded' },
            } as const;
            expectSceneTrajectory(trajectory, {
                'series[0]/rect[*]': narrow,
                'series[1]/rect[*]': narrow,
                // The entering series spawns directly at its final band geometry and only fades in.
                'series[2]/rect[*]': {
                    width: { during: ['update', 'trailing'], expect: 'bounded' },
                    x: { during: ['update', 'trailing'], expect: 'bounded' },
                    height: { during: ['update', 'trailing'], expect: 'bounded' },
                    y: { during: ['update', 'trailing'], expect: 'bounded' },
                    opacity: {
                        during: ['update', 'add', 'trailing'],
                        expect: ['increases', 'progresses', 'bounded'],
                        settlesAt: 1,
                    },
                },
            });
            expect(trajectory[0].get('series[2]/rect[Q1]')?.opacity ?? 1).toBeLessThanOrEqual(0.001);
        });

        // "Randomise" — bars tween height only; bands and axes hold because the domain is pinned.
        it('randomise: all bars tween height only, monotonically toward their new values', async () => {
            chart = await createChart(groupedOptions());
            const sampleScene = createSceneGeometrySampler(chart);

            const { trajectory } = await frames.captureUpdate(chart, sampleScene, () =>
                chart.updateDelta({
                    data: [
                        { quarter: 'Q1', iphone: 100, mac: 40, services: 60 },
                        { quarter: 'Q2', iphone: 150, mac: 10, services: 15 },
                    ],
                })
            );
            expectSceneTrajectory(trajectory, {
                'series[*]/rect[*]': {
                    height: { during: 'update', expect: ['monotonic', 'progresses', 'bounded'] },
                    y: { during: 'update', expect: ['monotonic', 'bounded'] },
                },
            });
        });

        // "Remove Data" — leaving bars collapse while the surviving band widens to fill the axis.
        it('remove data: last category collapses and the surviving band widens', async () => {
            chart = await createChart(groupedOptions());
            const sampleScene = createSceneGeometrySampler(chart);

            const { trajectory, after } = await frames.captureUpdate(chart, sampleScene, () =>
                chart.updateDelta({ data: [{ quarter: 'Q1', iphone: 140, mac: 16, services: 20 }] })
            );
            expect(rectCount(after)).toBe(3);
            expectSceneTrajectory(trajectory, {
                'series[*]/rect[Q2]': {
                    height: { during: 'remove', expect: ['decreases', 'progresses'] },
                    y: { during: 'remove', expect: 'increases' },
                },
                'series[*]/rect[Q1]': {
                    width: { during: 'update', expect: ['increases', 'progresses'] },
                    x: { during: 'update', expect: 'bounded' },
                    height: { during: 'update', expect: 'bounded' },
                    y: { during: 'update', expect: 'bounded' },
                },
                // The surviving band recentres on the axis, so Q1's tick/label move right.
                ...axisReflowSpec('bottom', { shift: 'right' }),
            });
        });

        // A grouping switch re-creates the series (no grouped<->stacked morph exists), so it
        // replays the initial-load reveal.
        it('grouped -> stacked -> grouped: switch re-creates series with an initial-load reveal', async () => {
            // Re-created series bump the sampler's duplicate-key suffix (rect[Q1#2]) — match by prefix.
            const tileKey = (sample: SceneGeometrySample, i: number, quarter: string) => {
                const pattern = new RegExp(`^series\\[${i}\\]/rect\\[${quarter}(#\\d+)?\\]$`);
                const matches = [...sample.keys()].filter((k) => pattern.test(k));
                expect(matches, `series[${i}]/rect[${quarter}]`).toHaveLength(1);
                return sample.get(matches[0])!;
            };

            const options = preparedGroupedOptions();
            const allSeries = options.series! as AgBarSeriesOptions[];
            chart = AgCharts.create(options);
            const sampleScene = createSceneGeometrySampler(chart);

            // Mutated in place: fresh series objects would diff as removed+added, not a grouping change.
            for (const s of allSeries) s.stacked = true;
            const { trajectory: toStacked, after: stacked } = await frames.captureUpdate(chart, sampleScene, () =>
                chart.update({ ...options, series: allSeries })
            );
            expectSceneTrajectory(toStacked, revealFromBaseline('height'));
            expectStartsCollapsed(toStacked[0], 'series[0]/rect[Q1#2]', 'height');
            for (const quarter of ['Q1', 'Q2']) {
                const [s0, s1, s2] = [0, 1, 2].map((i) => tileKey(stacked, i, quarter));
                // Stacked layers share the band x and tile bottom-up from the baseline.
                expect(Math.abs(s1.x - s0.x), quarter).toBeLessThanOrEqual(1);
                expect(Math.abs(s2.x - s0.x), quarter).toBeLessThanOrEqual(1);
                expect(Math.abs(s1.y + s1.height - s0.y), quarter).toBeLessThanOrEqual(1);
                expect(Math.abs(s2.y + s2.height - s1.y), quarter).toBeLessThanOrEqual(1);
            }

            for (const s of allSeries) delete s.stacked;
            const { trajectory: toGrouped, after: grouped } = await frames.captureUpdate(chart, sampleScene, () =>
                chart.update({ ...options, series: allSeries })
            );
            expectSceneTrajectory(toGrouped, revealFromBaseline('height'));
            for (const quarter of ['Q1', 'Q2']) {
                const [s0, s1, s2] = [0, 1, 2].map((i) => tileKey(grouped, i, quarter));
                // Grouped bars partition the band left-to-right without overlap.
                expect(s1.x, quarter).toBeGreaterThanOrEqual(s0.x + s0.width - 1);
                expect(s2.x, quarter).toBeGreaterThanOrEqual(s1.x + s1.width - 1);
            }
        });

        // A direction flip re-creates the series: widths re-reveal from the left baseline.
        it('switch direction: bars re-reveal along the new value axis', async () => {
            const options = preparedGroupedOptions();
            // Default axes: explicit positions cannot follow the direction flip.
            delete options.axes;
            const allSeries = options.series! as AgBarSeriesOptions[];
            chart = AgCharts.create(options);
            await frames.runToEnd(chart);
            const sampleScene = createSceneGeometrySampler(chart);

            for (const s of allSeries) s.direction = 'horizontal';
            const { trajectory } = await frames.captureUpdate(chart, sampleScene, () =>
                chart.update({ ...options, series: allSeries })
            );
            expectSceneTrajectory(trajectory, revealFromBaseline('width'));
            expectStartsCollapsed(trajectory[0], 'series[0]/rect[Q1#2]', 'width');
        });

        // Integrated mode: initial load must animate exactly as standalone does.
        it('integrated mode: initial load reveals bars from the baseline', async () => {
            chart = await createChart(groupedOptions('integrated'));
            const sampleScene = createSceneGeometrySampler(chart);
            const trajectory = await frames.captureAnimationFrames(chart, sampleScene);
            expectSceneTrajectory(trajectory, revealFromBaseline('height'));
            expectStartsCollapsed(trajectory[0], 'series[0]/rect[Q1]', 'height');
        });

        // Integrated chart-type switches call resetAnimations() first: bars must re-grow from the
        // baseline instead of tweening from their old heights.
        it('integrated mode: resetAnimations before a data update replays the initial reveal', async () => {
            chart = await createChart(groupedOptions('integrated'));
            await frames.runToEnd(chart);
            const sampleScene = createSceneGeometrySampler(chart);

            // Not captureUpdate: the reset snaps survivors to the baseline before frame 0.
            chart.resetAnimations();
            await chart.updateDelta({
                data: [
                    { quarter: 'Q1', iphone: 100, mac: 40, services: 60 },
                    { quarter: 'Q2', iphone: 150, mac: 10, services: 15 },
                ],
            });
            const trajectory = await frames.captureAnimationFrames(chart, sampleScene);
            expectSceneTrajectory(trajectory, revealFromBaseline('height'));
            // Without the reset this would tween from the old height (140-worth of pixels).
            expectStartsCollapsed(trajectory[0], 'series[0]/rect[Q1]', 'height');
        });

        // A legend move must always snap: the product skips the batch when the layout rect changes.
        it('integrated mode: legend move snaps without tweening', async () => {
            const options = preparedGroupedOptions('integrated');
            options.legend = { position: 'bottom' };
            chart = AgCharts.create(options);
            await frames.runToEnd(chart);
            const sampleScene = createSceneGeometrySampler(chart);

            // Not captureUpdate: a skipped batch lands the whole change before frame 0.
            const before = sampleScene();
            chart.skipAnimations();
            await chart.update({ ...options, legend: { position: 'right' } });
            const trajectory = await frames.captureAnimationFrames(chart, sampleScene);
            expectNoAnimation(trajectory);
            expectSceneShifted(before, trajectory.at(-1)!);
        });

        // The create-time reveal in standalone mode (the integrated variants below re-run it via
        // resetAnimations; this pins the plain first render).
        it('standalone: initial load reveals bars from the baseline', async () => {
            chart = await createChart(groupedOptions());
            const sampleScene = createSceneGeometrySampler(chart);
            const trajectory = await frames.captureAnimationFrames(chart, sampleScene);
            expectSceneTrajectory(trajectory, revealFromBaseline('height'));
            expectStartsCollapsed(trajectory[0], 'series[0]/rect[Q1]', 'height');
        });

        // The grouped-category axis is what AG Grid integrated charts use for row groups.
        it('integrated mode: grouped-category chart reveals bars from the baseline on initial load', async () => {
            chart = await createChart(groupedCategoryOptions());
            const sampleScene = createSceneGeometrySampler(chart);
            const trajectory = await frames.captureAnimationFrames(chart, sampleScene);
            expectSceneTrajectory(trajectory, revealFromBaseline('height', { progresses: false }));
        });

        // Standalone has no skipAnimations() call — the layout-rect-change skip must cover it.
        it('standalone: legend move snaps without tweening', async () => {
            const options = preparedGroupedOptions();
            options.legend = { position: 'bottom' };
            chart = AgCharts.create(options);
            await frames.runToEnd(chart);
            const sampleScene = createSceneGeometrySampler(chart);

            const before = sampleScene();
            await chart.update({ ...options, legend: { position: 'right' } });
            const trajectory = await frames.captureAnimationFrames(chart, sampleScene);
            expectNoAnimation(trajectory);
            expectSceneShifted(before, trajectory.at(-1)!);
        });

        // "Change Theme" — a restyle, not a data change: like the legend move it must snap.
        it('standalone: theme change snaps without tweening', async () => {
            const options = preparedGroupedOptions();
            options.theme = 'ag-default';
            chart = AgCharts.create(options);
            await frames.runToEnd(chart);
            const sampleScene = createSceneGeometrySampler(chart);

            const fillOf = () => getSeriesOptions<AgBarSeriesOptions>(chart).fill;
            const fillBefore = fillOf();
            await chart.update({ ...options, theme: 'ag-sheets' });
            const trajectory = await frames.captureAnimationFrames(chart, sampleScene);
            expectNoAnimation(trajectory);
            // The sampler reads geometry only, so the palette swap is the change-landed signal.
            expect(fillOf()).not.toBe(fillBefore);
        });

        // Grouped-category data updates snap (no tween runs); the contract is post-snap alignment
        // of labels and bars within the reflowed bands.
        it('integrated mode: grouped-category remove data snaps with labels aligned to their bands', async () => {
            chart = await createChart(groupedCategoryOptions());
            await frames.runToEnd(chart);
            const sampleScene = createSceneGeometrySampler(chart);

            const data = examples.INTEGRATED_CHARTS_GROUPED_CATEGORY_AXIS_EXAMPLE.data!;
            const before = sampleScene();
            await chart.updateDelta({ data: data.slice(0, 7) });
            const trajectory = await frames.captureAnimationFrames(chart, sampleScene);
            expectNoAnimation(trajectory);

            const after = trajectory.at(-1)!;
            // The removed group's separator nodes linger zero-width; the visible contract is its
            // labels leave.
            const labelKeys = (sample: SceneGeometrySample) =>
                [...sample.keys()].filter((key) => key.startsWith('axis[bottom]/text['));
            expect(labelKeys(before).some((k) => k.includes('Nebulon'))).toBe(true);
            expect(labelKeys(after).some((k) => k.includes('Nebulon'))).toBe(false);
            expect(rectCount(after)).toBeLessThan(rectCount(before));

            // The grid band rects give the reflowed category bands.
            const bands = [...after]
                .filter(([key]) => /^axis\[bottom\]\/grid\/rect\[\d+___.+\]$/.test(key))
                .map(([, state]) => state as { x: number; width: number });
            expect(bands.length).toBeGreaterThan(0);
            const labelXs = [...after]
                .filter(([key]) => /^axis\[bottom\]\/text\[\d{4}(_\d+)?\]$/.test(key))
                .map(([, state]) => (state as { x: number }).x);
            expect(labelXs.length).toBeGreaterThan(0);
            for (const labelX of labelXs) {
                const distances = bands.map((b) => Math.abs(b.x + b.width / 2 - labelX));
                expect(Math.min(...distances), `label at x=${labelX}`).toBeLessThanOrEqual(1);
            }
            for (const [key, state] of after) {
                if (!/^series\[\d+\]\/rect\[/.test(key)) continue;
                const { x, width } = state as { x: number; width: number };
                const cx = x + width / 2;
                expect(
                    bands.some((b) => cx >= b.x - 0.5 && cx <= b.x + b.width + 0.5),
                    `${key} centre ${cx} outside all bands`
                ).toBe(true);
            }
        });

        // A series toggle snaps structurally at frame 0, which trips captureUpdate's whole-scene start anchor,
        // so the toggle CASEs hand-roll the capture and keep only the end anchor.
        const captureToggle = (create: AgCartesianChartOptions, action: () => Promise<void> | void) => {
            chart = AgCharts.create(create);
            return frames.captureSnap(chart, createSceneGeometrySampler(chart), action);
        };

        // Survivors of a series toggle re-share the category band: width tweens during update while
        // the value dimension holds (bounded absorbs the crisp-pixel settle).
        const survivorBands = (width: 'increases' | 'decreases'): SceneNodeExpectation =>
            ({
                width: { during: 'update', expect: [width, 'progresses'] },
                x: { during: 'update', expect: 'bounded' },
                height: 'bounded',
                y: 'bounded',
            }) as const;

        // Two-beat exit: toggled-off bars collapse to the baseline, then survivors widen into the vacated band.
        it('legend hide: toggled-off bars collapse to the baseline before survivors widen', async () => {
            const options = preparedGroupedOptions();
            const { trajectory, after } = await captureToggle(options, () =>
                chart.update({
                    ...options,
                    series: options.series!.map((s, i) => (i === 1 ? { ...s, visible: false } : s)),
                })
            );
            // Anti-vacuity: the toggled-off bar starts at full height and must genuinely collapse.
            expect(trajectory[0].get('series[1]/rect[Q1]')!.height).toBeGreaterThan(40);
            expectSceneTrajectory(trajectory, {
                'series[1]/rect[*]': {
                    height: { during: 'remove', expect: ['decreases', 'bounded'], settlesAt: 0 },
                    y: { during: 'remove', expect: ['increases', 'bounded'] },
                },
                'series[0]/rect[*]': survivorBands('increases'),
                'series[2]/rect[*]': survivorBands('increases'),
            });
            expect(after.get('series[1]/rect[Q1]')!.height).toBe(0);
        });

        // "Toggle series back on" — the exit in reverse: survivors narrow to re-make room (update
        // phase), then the re-shown bars grow back from the baseline (add phase) — a grow, not a fade.
        it('legend show: survivors narrow before the re-shown bars grow from the baseline', async () => {
            const options = preparedGroupedOptions();
            const hidden = {
                ...options,
                series: options.series!.map((s, i) => (i === 1 ? { ...s, visible: false } : s)),
            };
            const { trajectory, after } = await captureToggle(hidden, () => chart.update(options));
            expectStartsCollapsed(trajectory[0], 'series[1]/rect[Q1]', 'height');
            expectSceneTrajectory(trajectory, {
                'series[1]/rect[*]': {
                    height: { during: 'add', expect: ['increases', 'bounded'] },
                    y: { during: 'add', expect: ['decreases', 'bounded'] },
                },
                'series[0]/rect[*]': survivorBands('decreases'),
                'series[2]/rect[*]': survivorBands('decreases'),
            });
            expect(after.get('series[1]/rect[Q1]')!.height).toBeGreaterThan(40);
        });

        // A stacked legend toggle animates as one coordinated update: the toggled-off layer collapses at the
        // baseline while survivors slide into its place, tiling contiguously on every frame.
        it('CRT-1040 stacked toggle: survivors slide in the coordinated update phase, tiling contiguously', async () => {
            const options: AgCartesianChartOptions = {
                data: [
                    { category: 'A', v1: 10, v2: 20, v3: 15 },
                    { category: 'B', v1: 30, v2: 40, v3: 25 },
                    { category: 'C', v1: 20, v2: 10, v3: 35 },
                ],
                series: [
                    { type: 'bar', xKey: 'category', yKey: 'v1', stacked: true },
                    { type: 'bar', xKey: 'category', yKey: 'v2', stacked: true },
                    { type: 'bar', xKey: 'category', yKey: 'v3', stacked: true },
                ],
                // Pinned so the toggle is non-scale-affecting: survivors slide, nothing rescales.
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left', min: 0, max: 110 },
                },
            };
            prepareTestOptions(options);
            const { trajectory, after } = await captureToggle(options, () =>
                chart.update({
                    ...options,
                    series: options.series!.map((s, i) => (i === 0 ? { ...s, visible: false } : s)),
                })
            );
            const slideDown: SceneNodeExpectation = {
                y: { during: 'update', expect: ['increases', 'progresses', 'bounded'] },
                height: { during: 'update', expect: 'bounded' },
                x: { during: 'update', expect: 'bounded' },
                width: { during: 'update', expect: 'bounded' },
            };
            const stackedContiguous: SceneFrameInvariant = {
                name: 'stack tiles contiguously above the collapsing layer',
                check: (frame) => {
                    for (const cat of ['A', 'B', 'C']) {
                        const [v1, v2, v3] = [0, 1, 2].map((i) => frame.get(`series[${i}]/rect[${cat}]`));
                        if (v1 == null || v2 == null || v3 == null) return `missing rects for category ${cat}`;
                        const gaps = [Math.abs(v2.y + v2.height - v1.y), Math.abs(v3.y + v3.height - v2.y)];
                        if (gaps.some((gap) => gap > 1)) {
                            return `stack gap at category ${cat}: [${gaps.map((g) => g.toFixed(2)).join(', ')}]`;
                        }
                    }
                    return undefined;
                },
            };
            expect(trajectory[0].get('series[0]/rect[A]')!.height).toBeGreaterThan(40);
            expectSceneTrajectory(
                trajectory,
                {
                    'series[0]/rect[*]': {
                        height: { during: 'update', expect: ['decreases', 'bounded'], settlesAt: 0 },
                        y: { during: 'update', expect: ['increases', 'bounded'] },
                    },
                    'series[1]/rect[*]': slideDown,
                    'series[2]/rect[*]': slideDown,
                },
                { frameInvariants: [stackedContiguous] }
            );
            expect(after.get('series[0]/rect[A]')!.height).toBe(0);
        });

        // Endpoint sanity guards: the animated route must settle at exactly the pixels a snapped
        // render of the same options produces (see expectAnimatedEndpointsMatchStatic).
        it('sanity: randomise endpoints match static renders', async () => {
            const options = preparedGroupedOptions();
            chart = AgCharts.create(options);
            await expectAnimatedEndpointsMatchStatic(frames, () => ctx.snapshot(), chart, options, {
                ...options,
                data: [
                    { quarter: 'Q1', iphone: 70, mac: 40, services: 110 },
                    { quarter: 'Q2', iphone: 90, mac: 140, services: 15 },
                ],
            });
        });

        it('sanity: remove series endpoints match static renders', async () => {
            const options = preparedGroupedOptions();
            chart = AgCharts.create(options);
            await expectAnimatedEndpointsMatchStatic(frames, () => ctx.snapshot(), chart, options, {
                ...options,
                series: options.series!.slice(0, 2),
            });
        });

        it('sanity: series re-add endpoints match static renders', async () => {
            const full = prepareTestOptions({ ...examples.BAR_STACKED_AND_GROUPED_NUMBER_CRT_950 });
            const reduced = { ...full, series: full.series!.slice(0, 2) };
            chart = AgCharts.create(reduced);
            await expectAnimatedEndpointsMatchStatic(frames, () => ctx.snapshot(), chart, reduced, full);
        });

        // Meta-tests: the endpoint guard must fail loudly in both comparison directions.
        describe('endpoint sanity guard validation', () => {
            it('rejects when a static render diverges from the animated settle', async () => {
                const options = preparedGroupedOptions();
                chart = AgCharts.create(options);
                const divergedStart = {
                    ...options,
                    data: options.data!.map((d) => ({ ...d, iphone: d.iphone / 2 })),
                };
                const grownEnd = {
                    ...options,
                    data: [...options.data!, { quarter: 'Q3', iphone: 80, mac: 40, services: 50 }],
                };
                await expect(
                    expectAnimatedEndpointsMatchStatic(frames, () => ctx.snapshot(), chart, divergedStart, grownEnd, {
                        writeDiff: false,
                    })
                ).rejects.toThrow(/pixels different/);
            });

            it('rejects a transition that changes no pixels', async () => {
                const options = preparedGroupedOptions();
                chart = AgCharts.create(options);
                await expect(
                    expectAnimatedEndpointsMatchStatic(frames, () => ctx.snapshot(), chart, options, { ...options })
                ).rejects.toThrow(/pixels different/);
            });
        });
    });

    // Legend toggle animations are pinned per-frame by the 'legend hide'/'legend show' trajectory
    // CASEs in 'animation -test page actions'.

    // Invisible stacked series must still populate nodeData so animation uses the coordinated 'update'
    // phase rather than the out-of-sync 'remove'/'add' phases.
    describe('category axis with unsorted keys (AG-18952)', () => {
        type BarNode = { datumIndex: number; x: number; y: number; width: number; height: number };

        // Unique categories in an order unrelated to their value, with the bar length falling with row order, as when
        // rows are sorted by the bar value rather than the category. 7919 is prime, so the keys stay unique.
        const unsortedCategoryRows = (count: number) =>
            Array.from({ length: count }, (_, i) => ({ high: 100 + ((i * 7919) % count), low: 269.55 - i * 0.18 }));

        const horizontalOptions = (data: object[], series: object = {}, categoryAxis: object = {}) => ({
            data,
            series: [{ type: 'bar' as const, direction: 'horizontal' as const, xKey: 'high', yKey: 'low', ...series }],
            axes: { x: { type: 'number' as const }, y: { type: 'category' as const, ...categoryAxis } },
        });

        const getNodes = (seriesIndex = 0) =>
            (getSeriesAggregationInternals(chart, seriesIndex).contextNodeData?.nodeData ?? []) as BarNode[];

        // Asserts one shape per bucket in data order, each within a few bands, inside the series area and not
        // overlapping its neighbours, with `longestDatum` drawn at the start (or end) of the category axis.
        const expectBarsInBands = (
            count: number,
            {
                horizontal = true,
                longestDatum = 0,
                longestAtStart = true,
                reversed = false,
                seriesIndex = 0,
            }: {
                horizontal?: boolean;
                longestDatum?: number;
                longestAtStart?: boolean;
                reversed?: boolean;
                seriesIndex?: number;
            } = {}
        ) => {
            const { width: seriesWidth, height: seriesHeight } = deproxy(chart).seriesRect!;
            const categoryLength = horizontal ? seriesHeight : seriesWidth;
            const valueLength = horizontal ? seriesWidth : seriesHeight;
            const nodes = getNodes(seriesIndex).map((d) => ({
                datumIndex: d.datumIndex,
                start: horizontal ? d.y : d.x,
                size: horizontal ? d.height : d.width,
                valueStart: horizontal ? d.x : d.y,
                valueSize: horizontal ? d.width : d.height,
            }));
            const epsilon = 0.5;

            expect(nodes.length).toBeGreaterThan(0);
            expect(new Set(nodes.map((d) => d.datumIndex)).size).toBe(nodes.length);

            const bandStep = categoryLength / count;
            for (const { start, size, valueStart, valueSize } of nodes) {
                expect(size).toBeLessThanOrEqual(Math.max(3 * bandStep, 1));
                expect(start).toBeGreaterThanOrEqual(-epsilon);
                expect(start + size).toBeLessThanOrEqual(categoryLength + epsilon);
                expect(valueStart).toBeGreaterThanOrEqual(-epsilon);
                expect(valueStart + valueSize).toBeLessThanOrEqual(valueLength + epsilon);
            }

            const byPosition = nodes.toSorted((a, b) => a.start - b.start);
            for (let i = 1; i < byPosition.length; i++) {
                expect(byPosition[i].start).toBeGreaterThanOrEqual(
                    byPosition[i - 1].start + byPosition[i - 1].size - epsilon
                );
                const ascending = byPosition[i].datumIndex > byPosition[i - 1].datumIndex;
                expect(ascending).toBe(!reversed);
            }

            const longest = nodes.find((d) => d.datumIndex === longestDatum);
            expect(longest).toBeDefined();
            if (longestAtStart) {
                expect(longest!.start).toBeLessThan(2);
            } else {
                expect(longest!.start + longest!.size).toBeGreaterThan(categoryLength - 2);
            }
        };

        it.each([999, 1000, 1001, 1456])('draws every bar of %i unsorted categories within its band', async (count) => {
            chart = await createChart(horizontalOptions(unsortedCategoryRows(count)));
            expectBarsInBands(count);
        });

        it('draws the longest bar at the bottom when rows are in ascending order', async () => {
            const count = 1456;
            chart = await createChart(horizontalOptions(unsortedCategoryRows(count).reverse()));
            expectBarsInBands(count, { longestDatum: count - 1, longestAtStart: false });
        });

        it.each([
            ['ascending', 1],
            ['descending', -1],
        ])('draws every bar of sorted %s categories', async (_, direction) => {
            const count = 1456;
            const data = unsortedCategoryRows(count)
                .map(({ low }, i) => ({ high: 100 + direction * i, low }))
                .toSorted((a, b) => direction * (a.high - b.high));
            chart = await createChart(horizontalOptions(data));
            expectBarsInBands(count);
        });

        it('draws every bar of string categories', async () => {
            const count = 1456;
            const data = unsortedCategoryRows(count).map(({ high, low }) => ({ high: String(high), low }));
            chart = await createChart(horizontalOptions(data));
            expectBarsInBands(count);
        });

        it('draws every bar of a single stacked series', async () => {
            const count = 1456;
            chart = await createChart(horizontalOptions(unsortedCategoryRows(count), { stacked: true }));
            expectBarsInBands(count);
        });

        it('draws every bar on a reversed category axis', async () => {
            const count = 1456;
            chart = await createChart(horizontalOptions(unsortedCategoryRows(count), {}, { reverse: true }));
            expectBarsInBands(count, { longestAtStart: false, reversed: true });
        });

        it('draws every bar of vertical bars', async () => {
            const count = 1456;
            chart = await createChart({
                data: unsortedCategoryRows(count),
                series: [{ type: 'bar', xKey: 'high', yKey: 'low' }],
                axes: { x: { type: 'category' }, y: { type: 'number' } },
            });
            expectBarsInBands(count, { horizontal: false });
        });

        it.each([false, true])('draws every bar of two series with stacked: %s', async (stacked) => {
            const count = 1456;
            const data = unsortedCategoryRows(count).map((d) => ({ ...d, other: d.low / 2 }));
            chart = await createChart({
                data,
                series: [
                    { type: 'bar', direction: 'horizontal', xKey: 'high', yKey: 'low', stacked },
                    { type: 'bar', direction: 'horizontal', xKey: 'high', yKey: 'other', stacked },
                ],
                axes: { x: { type: 'number' }, y: { type: 'category' } },
            });
            expectBarsInBands(count, { seriesIndex: 0 });
            expectBarsInBands(count, { seriesIndex: 1 });
        });

        it('draws positive and negative bars of mixed-sign values once each', async () => {
            const count = 1456;
            const data = unsortedCategoryRows(count).map(({ high, low }, i) => ({
                high,
                low: i % 2 === 0 ? low : -low,
            }));
            chart = await createChart(horizontalOptions(data));

            const nodes = getNodes();
            const datumIndices = new Set(nodes.map((d) => d.datumIndex));
            expect(datumIndices.size).toBe(nodes.length);
            expect(datumIndices.has(0)).toBe(true);
            expect(nodes.some((d) => d.datumIndex % 2 === 1)).toBe(true);
        });

        it('groups only neighbouring categories into one bucket', async () => {
            const count = 1456;
            chart = await createChart(horizontalOptions(unsortedCategoryRows(count)));

            const readRange = getSeriesAggregationInternals(chart).ensureBucketLookupFeature()!.getRangeReader()!;
            for (const { datumIndex } of getNodes()) {
                const [start, end] = readRange(datumIndex)!;
                expect(start).toBeLessThanOrEqual(datumIndex);
                expect(end).toBeGreaterThanOrEqual(datumIndex);
                expect(end - start).toBeLessThan(8);
            }
        });

        it('draws the first bar of descending keys when it sits at the edge of the x axis range', async () => {
            const count = 1456;
            // The x axis starts at 1400 and ends at the largest key, 1456, which is the first datum. Only the 57 bars
            // inside that range are in view, so the visible-range search decides whether the first datum is kept.
            chart = await createChart({
                data: Array.from({ length: count }, (_, i) => ({ x: count - i, y: 269.55 - i * 0.18 })),
                series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                axes: { x: { type: 'number', min: 1400 }, y: { type: 'number' } },
            });

            const datumIndices = getNodes()
                .map((d) => d.datumIndex)
                .toSorted((a, b) => a - b);
            expect(datumIndices).toEqual(Array.from({ length: 57 }, (_, i) => i));
        });

        it('keeps date order for newest-first dates on a unit-time axis', async () => {
            const count = 1456;
            chart = await createChart({
                data: Array.from({ length: count }, (_, i) => ({
                    date: new Date(Date.UTC(2020, 0, 1 + count - i)),
                    y: 269.55 - i * 0.18,
                })),
                series: [{ type: 'bar', xKey: 'date', yKey: 'y' }],
                axes: { x: { type: 'unit-time' }, y: { type: 'number' } },
            });

            const nodes = getNodes().toSorted((a, b) => a.x - b.x);
            expect(nodes.some((d) => d.datumIndex === 0)).toBe(true);
            for (let i = 1; i < nodes.length; i++) {
                expect(nodes[i].datumIndex).toBeLessThan(nodes[i - 1].datumIndex);
            }
        });

        describe('when another series sets the category order', () => {
            const ascending = ['A', 'B', 'C', 'D', 'E'];
            const values: Record<string, number> = { A: 10, B: 20, C: 30, D: 40, E: 50 };
            const twoSeriesOptions = (order: string[]) => ({
                series: [
                    { type: 'bar' as const, xKey: 'x', yKey: 'y', data: ascending.map((x) => ({ x, y: 1 })) },
                    { type: 'bar' as const, xKey: 'x', yKey: 'y', data: order.map((x) => ({ x, y: values[x] })) },
                ],
                axes: { x: { type: 'category' as const }, y: { type: 'number' as const } },
            });

            // The value range of the second series over the bands of categories A and B.
            const visibleRangeOfAB = () => {
                const series = deproxy(chart).series[1];
                const scale = series.axes[ChartAxisDirection.X]!.scale as BandScale<string>;
                return series.getRange(ChartAxisDirection.Y, [
                    scale.convert('A'),
                    scale.convert('B') + scale.bandwidth,
                ]);
            };

            it.each([
                ['reversed', ['E', 'D', 'C', 'B', 'A']],
                ['shuffled', ['C', 'A', 'E', 'B', 'D']],
            ])('autoscales to the visible categories of a series listing them %s', async (_, order) => {
                chart = await createChart(twoSeriesOptions(order));
                expect(visibleRangeOfAB()).toEqual([0, 20]);
            });

            it('autoscales to the visible categories after the data order changes', async () => {
                chart = await createChart(twoSeriesOptions(ascending));
                expect(visibleRangeOfAB()).toEqual([0, 20]);

                await chart.update(prepareTestOptions(twoSeriesOptions(ascending.toReversed())));
                expect(visibleRangeOfAB()).toEqual([0, 20]);
            });
        });

        it('converges on the same bars when updated in place across the aggregation threshold', async () => {
            const rows = unsortedCategoryRows(1456);
            chart = await createChart(horizontalOptions(rows));
            expectBarsInBands(1456);

            for (const count of [1000, 999, 1200, 1456]) {
                await chart.updateDelta({ data: rows.slice(0, count) });
                expectBarsInBands(count);
            }
        });
    });

    describe('stacked bar legend toggle nodeData (CRT-1040)', () => {
        const animate = spyOnAnimationManager();

        it('should populate nodeData for invisible stacked series after legend toggle', async () => {
            animate(1200, 1);

            const options: AgChartOptions = {
                data: [
                    { category: 'A', v1: 10, v2: 20 },
                    { category: 'B', v1: 30, v2: 40 },
                ],
                series: [
                    { type: 'bar', xKey: 'category', yKey: 'v1', stacked: true },
                    { type: 'bar', xKey: 'category', yKey: 'v2', stacked: true },
                ],
            };
            prepareTestOptions(options);

            chart = AgCharts.create(options);
            await waitForChartStability(chart);

            // Toggle second series invisible (simulates legend click)
            animate(1200, 0.5);
            (options.series![1] as AgBarSeriesOptions).visible = false;
            await chart.update(options);
            await waitForChartStability(chart);

            const { nodeData } = getSeriesContextNodeData<BarNodeDatum>(chart, 1);

            expect(nodeData).toHaveLength(2);
            for (const datum of nodeData) {
                expect(datum.yValue).toBe(0);
            }
        });
    });

    describe('invalid data domain', () => {
        it.each(Object.entries(INVALID_DATA_EXAMPLES))(
            'for %s it should create chart instance as expected',
            async (_exampleName, example) => {
                const options: AgChartOptions = { ...example.options };
                chart = await createChart(options);
                await example.assertions(chart);

                expectWarningsCalls().toEqual([
                    [
                        'AG Charts - The log axis domain crosses zero, the chart data cannot be rendered. See log axis documentation for more information.',
                    ],
                ]);
            }
        );

        it.each(Object.entries(INVALID_DATA_EXAMPLES))(
            'for %s it should render to canvas as expected',
            async (_exampleName, example) => {
                const options: AgChartOptions = { ...example.options };
                chart = await createChart(options);
                await compare();

                if (example.extraScreenshotActions) {
                    await example.extraScreenshotActions(chart);
                    await compare();
                }

                expectWarningsCalls().toEqual([
                    [
                        'AG Charts - The log axis domain crosses zero, the chart data cannot be rendered. See log axis documentation for more information.',
                    ],
                ]);
            }
        );
    });

    describe('label placement', () => {
        describe.each(['inside-start', 'inside-end', 'outside-start', 'outside-end'] as const)(
            'renders label placement %s',
            (placement) => {
                it.each(['horizontal', 'vertical'] as const)('direction %s', async (direction) => {
                    const options: AgChartOptions = {
                        data: [
                            { x: 'a', y: 100 },
                            { x: 'b', y: -100 },
                            { x: 'c', y: 200 },
                            { x: 'd', y: -200 },
                        ],
                        series: [
                            {
                                type: 'bar',
                                direction,
                                xKey: 'x',
                                yKey: 'y',
                                label: {
                                    placement,
                                    spacing: 10,
                                    color: 'black',
                                },
                            },
                        ],
                    };

                    chart = await createChart(options);
                    await compare();
                });
            }
        );

        it('keeps a truncated vertical inside-end label the same distance from the bar end as a whole one', async () => {
            const LONG_TEXT = 'a label far too long to fit inside its bar';
            chart = await createChart({
                data: [
                    { x: 'a', y: 100, text: 'short' },
                    { x: 'b', y: 30, text: LONG_TEXT },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y',
                        label: {
                            placement: 'inside-end',
                            orientation: 'vertical',
                            truncate: true,
                            formatter: ({ datum }) => datum.text,
                        },
                    },
                ],
            });
            const bars = getBarSeriesContextNodeData(chart).nodeData;
            const labels = getVisibleLabelTextNodes(chart);
            const gaps = labels.map((node, i) => Transformable.toCanvas(node).y - bars[i].y);

            expect(labels[1].text).not.toBe(LONG_TEXT);
            expect(gaps[1]).toBeCloseTo(gaps[0]);
        });
    });

    describe('beside label placement', () => {
        const besideData = [
            { x: 'a', y: 100 },
            { x: 'b', y: -100 },
            { x: 'c', y: 200 },
            { x: 'd', y: -200 },
        ];

        // A beside label with a drawn box must reserve the whole box beyond `spacing`, so the box's outer edge —
        // not the text — sits `spacing` clear of the bar. The single placement and the array cascade differ.
        const SPACING = 20;
        it.each(['single', 'array'] as const)('reserves the full box beside the bar (%s placement)', async (mode) => {
            const placement: AgBarSeriesLabelPlacement | AgBarSeriesLabelPlacement[] =
                mode === 'array' ? ['beside-after-center', 'inside-center'] : 'beside-after-center';
            const options: AgChartOptions = {
                data: [{ x: 'a', y: 100 }],
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y',
                        label: {
                            placement,
                            spacing: SPACING,
                            color: 'black',
                            fill: '#ffe08a',
                            padding: 12,
                            border: { enabled: true, stroke: 'red', strokeWidth: 8 },
                        },
                    },
                ],
            };

            chart = await createChart(options);
            await compare();

            // The text anchor clears the bar by more than `spacing`: the extra is the padding + border the
            // box reserves toward the bar. A bare `spacing` gap (no box reserved) would fail this.
            const { nodeData, labelData } = getSeriesContextNodeData<BarNodeDatum, BarNodeDatum>(chart);
            const barRight = nodeData[0].x + nodeData[0].width;
            const labelX = labelData[0].label!.x;
            expect(labelX - barRight).toBeGreaterThan(SPACING);
        });

        // A beside label's collision footprint must match its drawn box, or a hideable label collides with the
        // next bar a whole box-extent before its drawn box reaches it.
        it('aligns a beside label collision box with its drawn box (zero threshold)', async () => {
            const options: AgChartOptions = {
                data: [{ x: 'a', y: 100 }],
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y',
                        label: {
                            placement: 'beside-after-center',
                            spacing: SPACING,
                            color: 'black',
                            fill: '#ffe08a',
                            padding: 12,
                            border: { enabled: true, stroke: 'red', strokeWidth: 8 },
                            collision: { threshold: 0, alwaysShow: false },
                        },
                    },
                ],
            };

            chart = await createChart(options);
            await compare();

            const { nodeData, labelData } = getSeriesContextNodeData<BarNodeDatum, BarNodeDatum>(chart);
            const barRight = nodeData[0].x + nodeData[0].width;
            const box = labelData[0].label!.candidates![0].box;
            // beside-after sits the label to the right of the bar, so the box's left edge faces it and must be
            // `spacing` clear of the bar, not `spacing + boxExtent`.
            expect(box.x - barRight).toBeCloseTo(SPACING);
        });

        // Columns: `before`/`after` sit left/right, `start`/`center`/`end` position along the value axis.
        describe.each([
            'beside-before-start',
            'beside-before-center',
            'beside-before-end',
            'beside-after-start',
            'beside-after-center',
            'beside-after-end',
        ] as const)('renders placement %s (vertical bars)', (placement) => {
            it('places the label beside its segment', async () => {
                const options: AgChartOptions = {
                    data: besideData,
                    series: [{ type: 'bar', xKey: 'x', yKey: 'y', label: { placement, spacing: 10, color: 'black' } }],
                };

                chart = await createChart(options);
                await compare();
            });
        });

        // Horizontal bars map `before`/`after` to above/below rather than left/right.
        it.each(['beside-before-center', 'beside-after-center'] as const)(
            'renders placement %s (horizontal bars)',
            async (placement) => {
                const options: AgChartOptions = {
                    data: besideData,
                    series: [
                        {
                            type: 'bar',
                            direction: 'horizontal',
                            xKey: 'x',
                            yKey: 'y',
                            label: { placement, spacing: 10, color: 'black' },
                        },
                    ],
                };

                chart = await createChart(options);
                await compare();
            }
        );

        // A reversed category axis flips a column's left/right, so `before`/`after` keep their physical
        // meaning relative to the category direction — `after` now sits on the left.
        it('flips before/after when the category axis is reversed', async () => {
            const options: AgChartOptions = {
                data: besideData,
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y',
                        label: { placement: 'beside-after-center', spacing: 10, color: 'black' },
                    },
                ],
                axes: {
                    x: { type: 'category', position: 'bottom', reverse: true },
                    y: { type: 'number', position: 'left' },
                },
            };

            chart = await createChart(options);
            await compare();
        });

        // A reversed value axis continues to govern start/end via `isUpward`, matching inside-* behaviour.
        it('resolves start/end against a reversed value axis', async () => {
            const options: AgChartOptions = {
                data: besideData,
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y',
                        label: { placement: 'beside-before-start', spacing: 10, color: 'black' },
                    },
                ],
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left', reverse: true },
                },
            };

            chart = await createChart(options);
            await compare();
        });

        // A descriptive label per segment, wider than the tiny middle/top segments, so it cannot fit
        // inside them and the cascade is forced past `inside-center` — the large base still fits inside.
        const stackedLabel = (text: string) => ({
            placement: ['inside-center', 'outside-end', 'beside-after-center'] as AgBarSeriesLabelPlacement[],
            spacing: 10,
            color: 'black',
            formatter: () => text,
        });
        const stackedCascadeOptions = (
            direction: 'horizontal' | 'vertical',
            hideTop = false
        ): AgCartesianChartOptions => {
            return {
                // Room on every side (collision boundary grows with seriesArea padding) so the beside and
                // outside labels of edge bars have space, rather than being rejected off the plot.
                seriesArea: { padding: { top: 60, bottom: 60, left: 60, right: 60 } },
                data: [
                    { x: 'a', bottom: 100, middle: 3, top: 3 },
                    { x: 'b', bottom: 120, middle: 3, top: 3 },
                    { x: 'c', bottom: 90, middle: 3, top: 3 },
                    { x: 'd', bottom: 140, middle: 3, top: 3 },
                ],
                series: [
                    { type: 'bar', direction, xKey: 'x', yKey: 'bottom', stacked: true, label: stackedLabel('base') },
                    { type: 'bar', direction, xKey: 'x', yKey: 'middle', stacked: true, label: stackedLabel('mid') },
                    {
                        type: 'bar',
                        direction,
                        xKey: 'x',
                        yKey: 'top',
                        stacked: true,
                        label: stackedLabel('top'),
                        visible: !hideTop,
                    },
                ],
            };
        };

        // Three-segment stack, fallback `[inside, outside, beside]`: the sandwiched middle has `outside-end`
        // rejected because a stacked neighbour would be mislabelled, while the outermost top keeps it.
        it.each(['horizontal', 'vertical'] as const)(
            'rejects outside labels that would point into a stacked neighbour (%s bars)',
            async (direction) => {
                const options = stackedCascadeOptions(direction);

                chart = await createChart(options);
                await compare();
            }
        );

        // With the top segment hidden the middle is outermost, so nothing rejects its `outside-end` and the
        // label sits above the stack rather than falling back to beside.
        it('accepts an outside label once the stacked neighbour beyond it is hidden', async () => {
            const options = stackedCascadeOptions('vertical', true);

            chart = await createChart(options);
            await compare();
        });
    });

    // Hideable labels (`collision.alwaysShow: false`) route even a single placement through the placement engine
    // so an unfittable label is dropped; the default (`alwaysShow: true`) keeps the fast-path bake.
    describe('alwaysShow single-placement hiding', () => {
        const visibleLabelCounts = async (options: AgChartOptions) => {
            chart = await createChart(options);
            return deproxy(chart).series.map((_, index) => getVisibleLabelTextNodes(chart, index).length);
        };
        const visibleLabelCount = async (options: AgChartOptions) => (await visibleLabelCounts(options))[0];

        // Twelve tall, narrow bars: an inside-center label forced wide by the formatter overflows the
        // bar on the cross (width) axis while fitting comfortably on the value axis.
        const wideLabelData = Array.from({ length: 12 }, (_, i) => ({ x: `c${i}`, y: 100 }));
        const wideLabel = (alwaysShow?: boolean): AgChartOptions => ({
            data: wideLabelData,
            legend: { enabled: false },
            series: [
                {
                    type: 'bar',
                    xKey: 'x',
                    yKey: 'y',
                    label: {
                        placement: 'inside-center',
                        formatter: () => 'WWWWWWWWWW',
                        color: 'black',
                        ...(alwaysShow == null ? {} : { collision: { alwaysShow } }),
                    },
                },
            ],
        });

        it('hides an inside-center label wider than its bar when alwaysShow is false', async () => {
            const count = await visibleLabelCount(wideLabel(false));
            expect(count).toBeLessThan(wideLabelData.length);
        });

        it('keeps the same label under the default alwaysShow (fast path)', async () => {
            const count = await visibleLabelCount(wideLabel(true));
            expect(count).toBe(wideLabelData.length);
        });

        it('restores hidden labels when alwaysShow is toggled back on', async () => {
            const hiddenOptions = wideLabel(false);
            chart = await createChart(hiddenOptions);
            const visible = () => getVisibleLabelTextNodes(chart).length;
            expect(visible()).toBeLessThan(wideLabelData.length);

            const shownOptions = wideLabel(true);
            prepareTestOptions(shownOptions);
            await chart.update(shownOptions);
            await waitForChartStability(chart);
            expect(visible()).toBe(wideLabelData.length);
        });

        // A beside-after-center label sits to the right of its bar; with many closely-spaced bars it
        // lands on the neighbouring bar (a real shape collision) and, being hideable, is dropped.
        const besideData = Array.from({ length: 10 }, (_, i) => ({ x: `c${i}`, y: 100 }));
        const beside = (alwaysShow: boolean): AgChartOptions => ({
            data: besideData,
            legend: { enabled: false },
            series: [
                {
                    type: 'bar',
                    xKey: 'x',
                    yKey: 'y',
                    label: {
                        placement: 'beside-after-center',
                        formatter: () => 'WWWW',
                        spacing: 5,
                        color: 'black',
                        collision: { alwaysShow },
                    },
                },
            ],
        });

        it('hides a beside label that lands on a neighbouring bar when alwaysShow is false', async () => {
            const count = await visibleLabelCount(beside(false));
            expect(count).toBeLessThan(besideData.length);
        });

        it('keeps beside labels overlapping neighbours under the default alwaysShow', async () => {
            const count = await visibleLabelCount(beside(true));
            expect(count).toBe(besideData.length);
        });

        it('is unchanged for a normal chart whose labels fit', async () => {
            const count = await visibleLabelCount({
                data: [
                    { x: 'a', y: 100 },
                    { x: 'b', y: 200 },
                    { x: 'c', y: 150 },
                ],
                legend: { enabled: false },
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y',
                        label: { placement: 'inside-center', color: 'black', collision: { alwaysShow: false } },
                    },
                ],
            });
            expect(count).toBe(3);
        });

        // A middle stacked segment offered only `outside-end` has it rejected — it points into the segment
        // above — so the hideable label is dropped, while the unaffected base segment keeps its label.
        const stackedData = [
            { x: 'a', bottom: 100, middle: 3, top: 3 },
            { x: 'b', bottom: 120, middle: 3, top: 3 },
            { x: 'c', bottom: 90, middle: 3, top: 3 },
        ];
        const stackedSeries = (yKey: string, label: object) => ({
            type: 'bar' as const,
            xKey: 'x',
            yKey,
            stacked: true,
            label: { color: 'black', formatter: () => yKey, ...label },
        });

        it('hides a stacked segment label whose only placement points into a stacked neighbour', async () => {
            const counts = await visibleLabelCounts({
                data: stackedData,
                legend: { enabled: false },
                series: [
                    stackedSeries('bottom', {
                        placement: ['beside-before-center'],
                        spacing: 5,
                        collision: { alwaysShow: true },
                    }),
                    stackedSeries('middle', { placement: ['outside-end'], collision: { alwaysShow: false } }),
                    stackedSeries('top', { placement: ['inside-center'] }),
                ],
            } as AgChartOptions);
            expect(counts[1]).toBe(0);
            expect(counts[0]).toBe(stackedData.length);
        });

        it('keeps that label when alwaysShow is true', async () => {
            const counts = await visibleLabelCounts({
                data: stackedData,
                legend: { enabled: false },
                series: [
                    stackedSeries('bottom', { placement: ['beside-before-center'], spacing: 5 }),
                    stackedSeries('middle', { placement: 'outside-end', collision: { alwaysShow: true } }),
                    stackedSeries('top', { placement: ['inside-center'] }),
                ],
            } as AgChartOptions);
            expect(counts[1]).toBe(stackedData.length);
        });

        it('restores that label once the stacked neighbour above it is hidden', async () => {
            const counts = await visibleLabelCounts({
                data: stackedData,
                legend: { enabled: false },
                series: [
                    stackedSeries('bottom', { placement: ['beside-before-center'], spacing: 5 }),
                    stackedSeries('middle', { placement: ['outside-end'], collision: { alwaysShow: false } }),
                    { ...stackedSeries('top', { placement: ['inside-center'] }), visible: false },
                ],
            } as AgChartOptions);
            expect(counts[1]).toBe(stackedData.length);
        });

        it('still rejects the placement when only the neighbour on the far side is hidden', async () => {
            const counts = await visibleLabelCounts({
                data: stackedData,
                legend: { enabled: false },
                series: [
                    { ...stackedSeries('bottom', { placement: ['beside-before-center'], spacing: 5 }), visible: false },
                    stackedSeries('middle', { placement: ['outside-end'], collision: { alwaysShow: false } }),
                    stackedSeries('top', { placement: ['inside-center'] }),
                ],
            } as AgChartOptions);
            expect(counts[1]).toBe(0);
        });
    });

    describe('label placement cascade', () => {
        // A placement array cascades per datum: small bars fall through to outside while large bars keep the
        // label inside, so a single render exercises both the fit and the fallback paths.
        const cascadeOptions = (direction: 'horizontal' | 'vertical'): AgChartOptions => ({
            data: [
                { x: 'a', y: 100 },
                { x: 'b', y: -100 },
                { x: 'c', y: 3 },
                { x: 'd', y: -2 },
            ],
            series: [
                {
                    type: 'bar',
                    direction,
                    xKey: 'x',
                    yKey: 'y',
                    label: {
                        placement: ['inside-center', 'outside-end'],
                        orientation: ['horizontal', 'vertical'],
                        formatter: () => 'Category label',
                        color: 'black',
                    },
                },
            ],
        });

        it.each(['horizontal', 'vertical'] as const)(
            'cascades a long label across placement/orientation candidates (%s bars)',
            async (direction) => {
                const options = cascadeOptions(direction);
                chart = await createChart(options);
                await compare();
            }
        );

        // A value-axis min that opens a band beyond the bars' origin lets an `outside-start` label point off the
        // plot, so the cascade must reject it and drop the base label inside.
        it('rejects an outside label that would overflow the plot into the axis-label area', async () => {
            const data = [
                { x: 'Q1', base: 90, mid: 30, top: 20 },
                { x: 'Q2', base: 100, mid: 35, top: 22 },
                { x: 'Q3', base: 95, mid: 28, top: 18 },
                { x: 'Q4', base: 110, mid: 32, top: 25 },
            ];
            const options: AgChartOptions = {
                data,
                axes: { y: { type: 'number', min: -1 }, x: { type: 'category' } },
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'base',
                        stacked: true,
                        label: { placement: ['outside-start', 'inside-center'], color: 'black' },
                    },
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'mid',
                        stacked: true,
                        label: { placement: ['outside-end', 'inside-center'], color: 'black' },
                    },
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'top',
                        stacked: true,
                        label: { placement: ['outside-end', 'inside-center'], color: 'black' },
                    },
                ],
            };

            chart = await createChart(options);
            await compare();
        });

        // seriesArea padding is legitimate label space, so the collision boundary grows with it: enough bottom
        // padding lets the same `outside-start` label fit below the bars instead of falling back to inside.
        it('keeps an outside label that fits within the seriesArea padding', async () => {
            const data = [
                { x: 'Q1', base: 90, mid: 30, top: 20 },
                { x: 'Q2', base: 100, mid: 35, top: 22 },
                { x: 'Q3', base: 95, mid: 28, top: 18 },
                { x: 'Q4', base: 110, mid: 32, top: 25 },
            ];
            const options: AgChartOptions = {
                data,
                seriesArea: { padding: { bottom: 60 } },
                axes: { y: { type: 'number', min: -1 }, x: { type: 'category' } },
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'base',
                        stacked: true,
                        label: { placement: ['outside-start', 'inside-center'], color: 'black' },
                    },
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'mid',
                        stacked: true,
                        label: { placement: ['outside-end', 'inside-center'], color: 'black' },
                    },
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'top',
                        stacked: true,
                        label: { placement: ['outside-end', 'inside-center'], color: 'black' },
                    },
                ],
            };

            chart = await createChart(options);
            await compare();
        });

        // Neither label may sit on the visible part of the other bar: the front bar is drawn over the back one.
        it('moves a label off the edge of an overlapping bar from another series', async () => {
            const collision = { alwaysShow: true, threshold: 0, collideWith: { shapes: false, labels: false } };
            const options: AgChartOptions = {
                data: [
                    { x: 'Q1', back: 100, front: 50 },
                    { x: 'Q2', back: 80, front: 40 },
                    { x: 'Q3', back: 110, front: 55 },
                    { x: 'Q4', back: 90, front: 45 },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'back',
                        grouped: false,
                        label: { placement: ['inside-center', 'outside-end'], color: 'black', collision },
                    },
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'front',
                        grouped: false,
                        label: { placement: ['outside-end', 'inside-center'], color: 'black', collision },
                    },
                ],
            };

            chart = await createChart(options);
            await compare();
        });

        // Aggregated stack segments get nested boxes, so the label overhanging its short segment crosses its sibling's top.
        // The columns are narrower than their labels, which would otherwise give way to their neighbours' labels.
        it('keeps an aggregated stacked label inside the segment that crosses its sibling bar', async () => {
            const rows = HIGH_VOLUME_COUNT;
            const label = {
                placement: ['inside-center', 'outside-end'] as AgBarSeriesLabelPlacement[],
                collision: { threshold: -3, collideWith: { labels: true } },
            };
            chart = await createChart({
                data: Array.from({ length: rows }, (_, i) => ({ x: i, low: 50 + (i % 7) * 10, high: 2 + (i % 5) })),
                axes: { x: { type: 'number', position: 'bottom' }, y: { type: 'number', position: 'left' } },
                series: [
                    { type: 'bar', xKey: 'x', yKey: 'low', stacked: true, itemPadding: 0, label },
                    { type: 'bar', xKey: 'x', yKey: 'high', stacked: true, itemPadding: 0, label },
                ],
            });

            const upper = getBarSeriesContextNodeData(chart, 1).nodeData;
            // Guards the premise: fewer nodes than rows means the bars were aggregated.
            expect(upper.length).toBeLessThan(rows);
            const placements = upper.map(({ label: placed }) => (placed?.hidden ? 'hidden' : placed?.placement));
            expect(new Set(placements)).toEqual(new Set(['inside-center']));
        });

        // The shorter bar's first choice crosses the taller bar's top, where the taller bar's label would ignore it.
        it('never trades two labels onto each other', async () => {
            chart = await createChart({
                data: [
                    { x: 'a', y: 64 },
                    { x: 'b', y: 17 },
                    { x: 'b', y: 15.4 },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y',
                        label: {
                            placement: ['outside-end', 'inside-end'],
                            collision: { collideWith: { shapes: true } },
                        },
                    },
                ],
            });
            const boxes = getVisibleLabelTextNodes(chart).map((node) => [node.text, node.getBBox()] as const);
            const [taller, shorter] = boxes.filter(([text]) => text !== '64').map(([, box]) => box);

            expect(boxes.map(([text]) => text)).toEqual(['64', '17', '15.4']);
            expect(shorter.y).toBeGreaterThanOrEqual(taller.y + taller.height);
        });

        // The later bar is painted over the earlier one, so the earlier bar does not block a label on it.
        it.each([
            ['shorter bar first', [16, 17]],
            ['taller bar first', [17, 16]],
        ])('places the labels of both overlapping bars (%s)', async (_, values) => {
            chart = await createChart({
                data: [{ x: 'a', y: 64 }, ...values.map((y) => ({ x: 'b', y }))],
                series: [{ type: 'bar', xKey: 'x', yKey: 'y', label: { placement: ['outside-end', 'inside-end'] } }],
            });

            expect(getVisibleLabelTextNodes(chart).map((node) => node.text)).toEqual(['64', ...values.map(String)]);
        });
    });

    describe('item styler', () => {
        it('calculates first, last, min, max values', async () => {
            const options: AgChartOptions = {
                data: [
                    { x: 'a', y: 100 },
                    { x: 'b', y: -100 },
                    { x: 'c', y: 200 },
                    { x: 'd', y: 100 },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y',
                        itemStyler: (params) => {
                            if (params.first) return { fill: 'red' };
                            if (params.min) return { fill: 'yellow' };
                            if (params.max) return { fill: 'green' };
                            if (params.last) return { fill: 'blue' };
                        },
                    },
                ],
            };

            chart = await createChart(options);
            await compare();
        });

        it('complex fills', async () => {
            const options: AgChartOptions = {
                data: [
                    { x: 'a', y: 100 },
                    { x: 'b', y: -100 },
                    { x: 'c', y: 200 },
                    { x: 'd', y: 100 },
                    { x: 'e', y: 150 },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y',
                        itemStyler: (params) => {
                            if (params.first) return { fill: { type: 'gradient' } };
                            if (params.min) return { fill: { type: 'pattern' } };
                            if (params.max) return { fill: { type: 'pattern', pattern: 'squares' } };
                            if (params.last) {
                                return {
                                    fill: { type: 'gradient', colorStops: [{ color: 'red' }, { color: 'blue' }] },
                                };
                            }
                            return { fill: { type: 'gradient' } };
                        },
                    },
                ],
            };

            chart = await createChart(options);
            await compare();
        });

        it('complex fills over default fill', async () => {
            const options: AgChartOptions = {
                data: [
                    { x: 'a', y: 100 },
                    { x: 'b', y: -100 },
                    { x: 'c', y: 200 },
                    { x: 'd', y: 100 },
                    { x: 'e', y: 150 },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y',
                        fill: 'red',
                        itemStyler: (params) => {
                            if (params.first) return { fill: { type: 'gradient' } };
                            if (params.min) return { fill: { type: 'pattern' } };
                            if (params.max) return { fill: { type: 'pattern', pattern: 'squares' } };
                            if (params.last) {
                                return {
                                    fill: { type: 'gradient', colorStops: [{ color: 'red' }, { color: 'blue' }] },
                                };
                            }
                            return { fill: { type: 'gradient' } };
                        },
                    },
                ],
            };

            chart = await createChart(options);
            await compare();
        });
    });

    describe('theme operators', () => {
        const data = [{ x: 'a', y: 1, c: JSON.parse('{"$ref":"foregroundColor"}') }];
        const series = { type: 'bar', xKey: 'x', yKey: 'y' } as const;

        const defaultFill = async () => {
            chart = await createChart({ data, series: [series] });
            const fill = getSeriesOptions<{ fill: unknown }>(chart).fill;
            chart.destroy();
            return fill;
        };

        it('ignores a theme operator in series options', async () => {
            const fill = await defaultFill();
            chart = await createChart({ data, series: [{ ...series, fill: { $path: '/data/0/c' } as any }] });

            expect(getSeriesOptions<{ fill: unknown }>(chart).fill).toEqual(fill);
            expectWarningsCalls().not.toHaveLength(0);
        });

        it('ignores a theme operator returned by an itemStyler', async () => {
            const fill = await defaultFill();
            chart = await createChart({
                data,
                series: [
                    { ...series, itemStyler: ({ datum }: { datum: (typeof data)[number] }) => ({ fill: datum.c }) },
                ],
            });

            expect(getBarSeriesContextNodeData(chart).nodeData[0].style?.fill).toEqual(fill);
            expectWarningsCalls().not.toHaveLength(0);
        });

        it('resolves theme operators in user theme overrides', async () => {
            chart = await createChart({
                data,
                series: [series],
                theme: {
                    params: { foregroundColor: '#123456' },
                    overrides: { bar: { series: { fill: { $ref: 'foregroundColor' }, stroke: { $path: './fill' } } } },
                },
            } as unknown as AgChartOptions);

            expect(getSeriesOptions<{ fill: unknown; stroke: unknown }>(chart)).toMatchObject({
                fill: '#123456',
                stroke: '#123456',
            });
            expectWarningsCalls().toHaveLength(0);
        });
    });

    describe('AG-8290', () => {
        async function testCase(labelOpts: { placement: AgBarSeriesLabelPlacement; spacing?: number }, name: string) {
            chart = await createChart({
                data: [
                    { x: '1', y: 140 },
                    { x: '2', y: 124 },
                    { x: '3', y: 112 },
                    { x: '4', y: 118 },
                ],
                series: [{ type: 'bar', xKey: 'x', yKey: 'y', label: { ...labelOpts } }],
            });
            await compare({ failureThreshold: 0, failureThresholdType: 'percent', customSnapshotIdentifier: name });
        }
        describe('spacing sets the gap between the bar and the label', () => {
            test('inside-start', async () => {
                await testCase({ placement: 'inside-start', spacing: 30 }, 'AG-8290-bar-label-spacing-inside-start');
            });
            test('inside-end', async () => {
                await testCase({ placement: 'inside-end', spacing: 30 }, 'AG-8290-bar-label-spacing-inside-end');
            });
            test('outside-start', async () => {
                await testCase({ placement: 'outside-start', spacing: 30 }, 'AG-8290-bar-label-spacing-outside-start');
            });
            test('outside-end', async () => {
                await testCase({ placement: 'outside-end', spacing: 30 }, 'AG-8290-bar-label-spacing-outside-end');
            });
        });
    });

    describe('AG-15448', () => {
        const DATA1 = [
            { year: '2016', visitors: 46636720, status: 1 },
            { year: '2017', visitors: 48772922, status: 1 },
            { year: '2018', visitors: 50800193, status: 1 },
            { year: '2019', visitors: 48023342, status: 2 },
            { year: '2022', visitors: 49441678, status: 2 }, // This overlaps with the DATA2 dataset and can render in the wrong color.
            { year: '2023', visitors: 50368190, status: 1 },
        ];

        const DATA2 = [
            { year: '2020', visitors: 48772922, status: 2 },
            { year: '2021', visitors: 47155093, status: 1 },
            { year: '2022', visitors: 48772982, status: 2 },
        ];

        const EXAMPLE_OPTIONS: AgCartesianChartOptions<
            { year: string; visitors: number; status: number },
            { colors: Record<number, string> }
        > = {
            context: { colors: { 1: 'orange', 2: 'green' } },
            data: DATA1,
            series: [
                {
                    type: 'bar',
                    xKey: 'year',
                    yKey: 'visitors',
                    label: { formatter: ({ datum, context }) => context?.colors[datum.status] ?? 'none' },
                    itemStyler: ({ datum, context }) => ({
                        fill: context?.colors[datum.status] ?? 'none',
                    }),
                },
            ],
        };

        it('should render updated data in the itemStyler specified colors', async () => {
            const options = { ...EXAMPLE_OPTIONS };

            chart = await createChart(options);
            await chart.updateDelta({ data: DATA2 });
            await compare();
        });
    });

    describe('AG-11673 styler', () => {
        type D = unknown;
        type C = unknown;
        type M = MockBarStyler<D, C>;
        let styler: ReturnType<typeof newFreezableMock<D, C, M>>;
        const data = [
            { month: 'January', sales: 1200, expenses: 800 },
            { month: 'February', sales: 1500, expenses: 950 },
            { month: 'March', sales: 1700, expenses: 1100 },
        ];
        beforeEach(() => {
            styler = newFreezableMock<D, C, M>(
                (params: AgBarSeriesStylerParams<D, C>): AgBarSeriesStyle | undefined => {
                    if (params.yKey === 'sales')
                        return {
                            fill: 'cyan',
                            lineDash: [3, 3],
                            lineDashOffset: 5,
                            stroke: 'blue',
                            strokeWidth: 7,
                        };
                    else if (params.yKey === 'expenses')
                        return {
                            fill: 'magenta',
                            fillOpacity: 0.5,
                            cornerRadius: 15,
                        };
                    return {};
                }
            );
        });
        describe('init', () => {
            let c1: C;
            let c2: C;
            beforeEach(async () => {
                c1 = { name: 'sales context' };
                c2 = { name: 'expenses context' };
                chart = await createChart({
                    data,
                    series: [
                        { type: 'bar', xKey: 'month', yKey: 'sales', styler: styler.frozen, context: c1 },
                        { type: 'bar', xKey: 'month', yKey: 'expenses', styler: styler.frozen, context: c2 },
                    ],
                });
            });
            test('snapshot', async () => {
                await compare();
            });
            describe('callbacks', () => {
                test('context', () => {
                    styler.expect().nthCalledWithContext(0, c1);
                    styler.expect().nthCalledWithContext(1, c2);
                    styler.expect().toHaveBeenCalledTimes(2);
                });
                test('params', () => {
                    expect(styler.mock.mock.calls).toMatchSnapshot();
                });
            });
        });
        describe('priorities', () => {
            beforeEach(async () => {
                const itemStyler = (params: AgBarSeriesItemStylerParams<D, C>): AgBarSeriesStyle => {
                    if (params.xValue === 'February') {
                        if (params.yKey === 'sales') {
                            return { fill: 'gold', cornerRadius: 0 };
                        } else {
                            return { fill: 'grey', cornerRadius: 0 };
                        }
                    }
                    return {};
                };
                chart = await createChart({
                    data,
                    series: [
                        {
                            type: 'bar',
                            xKey: 'month',
                            yKey: 'sales',
                            fill: 'lime', // ignored
                            cornerRadius: 45, // ignored only for February
                            itemStyler,
                            styler: styler.frozen,
                        },
                        {
                            type: 'bar',
                            xKey: 'month',
                            yKey: 'expenses',
                            fill: 'olive', // ignored
                            stroke: 'navy', // not ignored
                            strokeWidth: 3, // not ignored
                            itemStyler,
                            styler: styler.frozen,
                        },
                    ],
                });
            });
            test('snapshot', async () => {
                await compare();
            });
        });
        describe('gradient-pattern', () => {
            beforeEach(async () => {
                chart = await createChart({
                    data,
                    series: [
                        {
                            type: 'bar',
                            xKey: 'month',
                            yKey: 'sales',
                            styler: () => {
                                return { fill: { type: 'gradient' } };
                            },
                        },
                        {
                            type: 'bar',
                            xKey: 'month',
                            yKey: 'expenses',
                            styler: () => {
                                return { fill: { type: 'pattern' } };
                            },
                        },
                    ],
                });
            });
            test('snapshot', async () => {
                await compare();
            });
        });
        describe('stroke-strokeWidth-defaults', () => {
            beforeEach(async () => {
                chart = await createChart({
                    data,
                    series: [
                        {
                            type: 'bar',
                            xKey: 'month',
                            yKey: 'sales',
                            styler: () => {
                                // check that default `strokeWidth: 2` is resolved.
                                return { stroke: 'lime' };
                            },
                        },
                        {
                            type: 'bar',
                            xKey: 'month',
                            yKey: 'expenses',
                            styler: () => {
                                // check that theme-default `stroke` is resolved.
                                return { strokeWidth: 4 };
                            },
                        },
                    ],
                });
            });
            test('snapshot', async () => {
                await compare();
            });
        });
        describe('item-styler-stroke-strokeWidth-defaults', () => {
            beforeEach(async () => {
                const february =
                    (style: object) =>
                    ({ xValue }: { xValue: string }) =>
                        xValue === 'February' ? style : {};
                chart = await createChart({
                    data,
                    series: [
                        // The February bar takes the theme `strokeWidth: 2` a stroke gives; the others stay unstroked.
                        { type: 'bar', xKey: 'month', yKey: 'sales', itemStyler: february({ stroke: 'lime' }) },
                        // The February bar takes the theme stroke under its own strokeWidth.
                        { type: 'bar', xKey: 'month', yKey: 'expenses', itemStyler: february({ strokeWidth: 4 }) },
                    ],
                });
            });
            test('snapshot', async () => {
                await compare();
            });
        });
        test('calls the styler again on a data update', async () => {
            const RED = [255, 0, 0, 255];
            const BLUE = [0, 0, 255, 255];
            let fill = 'red';
            chart = await createChart({
                data,
                series: [{ type: 'bar', xKey: 'month', yKey: 'sales', styler: () => ({ fill }) }],
            });
            expect(countChartPixels(chart, RED)).toBeGreaterThan(0);

            fill = 'blue';
            await chart.updateDelta({ data: [...data] });

            expect(countChartPixels(chart, RED)).toBe(0);
            expect(countChartPixels(chart, BLUE)).toBeGreaterThan(0);
        });
        const febStroke = ({ xValue }: { xValue: string }) => (xValue === 'February' ? { stroke: 'red' } : {});
        const strokeWidths = async (seriesOptions: object) => {
            chart = await createChart({
                data,
                series: [{ type: 'bar', xKey: 'month', yKey: 'sales', ...seriesOptions, itemStyler: febStroke }],
            });
            const [january, february] = getSeriesSelectionNodes<Rect>(chart, 'datumSelection');
            expect(february.stroke).toBe('red');
            return [january.strokeWidth, february.strokeWidth];
        };
        test('a stroke-only item styler gives the bar the theme strokeWidth', async () => {
            expect(await strokeWidths({})).toEqual([0, 2]);
        });
        test('a stroke-only item styler keeps the series strokeWidth', async () => {
            expect(await strokeWidths({ strokeWidth: 5 })).toEqual([5, 5]);
        });
        test('a stroke-only item styler keeps the strokeWidth the series styler gives', async () => {
            expect(await strokeWidths({ styler: () => ({ strokeWidth: 3 }) })).toEqual([3, 3]);
        });
        test('a stroke-only item styler under a fill-only series styler gives the bar the theme strokeWidth', async () => {
            expect(await strokeWidths({ styler: () => ({ fill: 'blue' }) })).toEqual([0, 2]);
        });
        test('every bar with its own stroke from an item styler takes the strokeWidth its theme gives', async () => {
            const strokes: Record<string, string> = { January: 'red', February: 'green', March: 'blue' };
            chart = await createChart({
                data,
                series: [
                    {
                        type: 'bar',
                        xKey: 'month',
                        yKey: 'sales',
                        itemStyler: ({ xValue }) => ({ stroke: strokes[xValue] }),
                    },
                ],
            });

            const nodes = getSeriesSelectionNodes<Rect>(chart, 'datumSelection');
            expect(nodes.map((node) => [node.stroke, node.strokeWidth])).toEqual([
                ['red', 2],
                ['green', 2],
                ['blue', 2],
            ]);
        });
        test('a highlight strokeWidth outranks the one a stroke from an item styler gives a bar', async () => {
            chart = await createChart({
                data,
                series: [
                    {
                        type: 'bar',
                        id: 'sales',
                        xKey: 'month',
                        yKey: 'sales',
                        highlight: { highlightedItem: { strokeWidth: 7 } },
                        itemStyler: () => ({ stroke: 'red' }),
                    },
                ],
                initialState: { active: { activeItem: { type: 'series-node', seriesId: 'sales', itemId: 1 } } },
            });

            const [highlighted] = getSeriesSelectionNodes<Rect>(chart, 'highlightSelection').filter((n) => n.visible);
            expect(highlighted.stroke).toBe('red');
            expect(highlighted.strokeWidth).toBe(7);
        });
        describe('highlights', () => {
            beforeEach(async () => {
                chart = await createChart({
                    ...SINGLE_HIGHLIGHT_SHARED_TOOLTIP,
                    data,
                    series: [
                        {
                            type: 'bar',
                            xKey: 'month',
                            yKey: 'sales',
                            highlight: { highlightedSeries: { fill: 'yellow' } },
                            styler: styler.frozen,
                        },
                        {
                            type: 'bar',
                            xKey: 'month',
                            yKey: 'expenses',
                            styler: styler.frozen,
                        },
                    ],
                });
            });

            const miss = { x: 300, y: 150 } as const;
            const series0datum0 = { x: 133, y: 333 } as const;
            const series0datum2 = { x: 620, y: 333 } as const;
            const series1datum0 = { x: 222, y: 400 } as const;
            const legendItem0 = { x: 360, y: 570 } as const;
            const legendItem1 = { x: 440, y: 570 } as const;

            describe('single', () => {
                async function testHover(p: { readonly x: number; readonly y: number }) {
                    await hoverAction(p.x, p.y)(chart);
                    expect(styler.mock.mock.calls).toMatchSnapshot();
                }
                test('miss', async () => testHover(miss));
                test('series[0].datum[0]', async () => testHover(series0datum0));
                test('series[0].datum[2]', async () => testHover(series0datum2));
                test('series[1].datum[0]', async () => testHover(series1datum0));
                test('legendItem[0]', async () => testHover(legendItem0));
                test('legendItem[1]', async () => testHover(legendItem1));
            });
            describe('sequenced', () => {
                async function hover(p: { readonly x: number; readonly y: number }) {
                    await hoverAction(p.x, p.y)(chart);
                    // Flush pending delayed unhighlights so each captured styler-call set is deterministic.
                    await waitForChartStability(chart, MIN_UNHIGHLIGHT_DELAY);
                }
                function popCalls() {
                    const result = [...styler.mock.mock.calls];
                    styler.mock.mockClear();
                    return result;
                }
                test('1', async () => {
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
                    expect(popCalls()).toMatchSnapshot();
                });
            });
        });
        test('the tooltip of a hovered bar has the styler style of no highlight state', async () => {
            const fills: Record<string, string> = {
                none: 'red',
                'highlighted-item': 'blue',
                'unhighlighted-item': 'green',
                'highlighted-series': 'yellow',
                'unhighlighted-series': 'grey',
            };
            const renderer = vi.fn((_params: AgBarSeriesTooltipRendererParams<D>) => ({}));
            chart = await createChart({
                ...SINGLE_HIGHLIGHT_SHARED_TOOLTIP,
                data,
                series: [
                    {
                        type: 'bar',
                        xKey: 'month',
                        yKey: 'sales',
                        styler: ({ highlightState }) => ({ fill: fills[highlightState ?? 'none'] }),
                        tooltip: { renderer },
                    },
                    { type: 'bar', xKey: 'month', yKey: 'expenses' },
                ],
            });

            await hoverAction(133, 333)(chart);

            expect(renderer.mock.lastCall?.[0].fill).toBe('red');
        });
    });

    describe('segmentation', () => {
        it('should render bar series with segmentation styling on x-axis', async () => {
            const options: AgCartesianChartOptions = {
                data: [
                    { x: 'A', y: 10 },
                    { x: 'B', y: 20 },
                    { x: 'C', y: 15 },
                    { x: 'D', y: 25 },
                    { x: 'E', y: 30 },
                    { x: 'F', y: 35 },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y',
                        segmentation: {
                            key: 'x',
                            segments: [
                                { start: 'A', stop: 'C', fill: 'red', stroke: 'darkred', strokeWidth: 2 },
                                { start: 'C', stop: 'E', fill: 'blue', stroke: 'darkblue', strokeWidth: 2 },
                                { start: 'E', fill: 'green', stroke: 'darkgreen', strokeWidth: 2 },
                            ],
                        },
                    },
                ],
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
            };

            chart = await createChart(options);
            await compare();
        });

        it('should render bar series with segmentation styling on y-axis', async () => {
            const options: AgCartesianChartOptions = {
                data: [
                    { x: 'A', y: 10 },
                    { x: 'B', y: 20 },
                    { x: 'C', y: 15 },
                    { x: 'D', y: 25 },
                    { x: 'E', y: 30 },
                    { x: 'F', y: 35 },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y',
                        segmentation: {
                            key: 'y',
                            segments: [
                                {
                                    start: 10,
                                    stop: 20,
                                    fill: 'orange',
                                    stroke: 'darkorange',
                                    strokeWidth: 1,
                                },
                                {
                                    start: 20,
                                    stop: 30,
                                    fill: 'purple',
                                    stroke: 'indigo',
                                    strokeWidth: 1,
                                },
                                {
                                    start: 30,
                                    fill: 'cyan',
                                    stroke: 'teal',
                                    strokeWidth: 1,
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

            chart = await createChart(options);
            await compare();
        });

        it('should render grouped bar series with segmentation', async () => {
            const options: AgCartesianChartOptions = {
                data: [
                    { x: 'Q1', y1: 100, y2: 150 },
                    { x: 'Q2', y1: 200, y2: 180 },
                    { x: 'Q3', y1: 150, y2: 220 },
                    { x: 'Q4', y1: 250, y2: 200 },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y1',
                        segmentation: {
                            key: 'y',
                            segments: [
                                { start: 100, stop: 200, fill: 'lightcoral', stroke: 'red', strokeWidth: 1 },
                                { start: 200, fill: 'lightblue', stroke: 'blue', strokeWidth: 1 },
                            ],
                        },
                    },
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y2',
                        segmentation: {
                            key: 'y',
                            segments: [
                                { start: 150, stop: 200, fill: 'lightgreen', stroke: 'green', strokeWidth: 1 },
                                { start: 200, fill: 'lightyellow', stroke: 'gold', strokeWidth: 1 },
                            ],
                        },
                    },
                ],
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
            };

            chart = await createChart(options);
            await compare();
        });

        it('should render stacked bar series with segmentation', async () => {
            const options: AgCartesianChartOptions = {
                data: [
                    { x: 'Q1', y1: 50, y2: 30 },
                    { x: 'Q2', y1: 70, y2: 40 },
                    { x: 'Q3', y1: 60, y2: 50 },
                    { x: 'Q4', y1: 80, y2: 35 },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y1',
                        stacked: true,
                        segmentation: {
                            key: 'x',
                            segments: [
                                {
                                    start: 'Q1',
                                    stop: 'Q3',
                                    fill: 'pink',
                                    stroke: 'red',
                                    strokeWidth: 1,
                                },
                                { start: 'Q3', fill: 'purple', stroke: 'blue', strokeWidth: 1 },
                            ],
                        },
                    },
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y2',
                        stacked: true,
                        segmentation: {
                            key: 'x',
                            segments: [
                                {
                                    start: 'Q1',
                                    stop: 'Q2',
                                    fill: 'green',
                                    stroke: 'green',
                                    strokeWidth: 1,
                                },
                                {
                                    start: 'Q2',
                                    fill: 'lavender',
                                    stroke: 'purple',
                                    strokeWidth: 1,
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

            chart = await createChart(options);
            await compare();
        });

        it('should render horizontal bar series with segmentation', async () => {
            const options: AgCartesianChartOptions = {
                data: [
                    { x: 'Category A', y: 100 },
                    { x: 'Category B', y: 150 },
                    { x: 'Category C', y: 120 },
                    { x: 'Category D', y: 180 },
                ],
                series: [
                    {
                        type: 'bar',
                        direction: 'horizontal',
                        xKey: 'x',
                        yKey: 'y',
                        segmentation: {
                            key: 'y',
                            segments: [
                                { start: 100, stop: 140, fill: 'gold', stroke: 'orange', strokeWidth: 2 },
                                { start: 140, fill: 'mediumpurple', stroke: 'purple', strokeWidth: 2 },
                            ],
                        },
                    },
                ],
                axes: {
                    x: { type: 'category', position: 'left' },
                    y: { type: 'number', position: 'bottom' },
                },
            };

            chart = await createChart(options);
            await compare();
        });

        it('should render bar series with pattern fill segmentation', async () => {
            const options: AgCartesianChartOptions = {
                data: [
                    { x: 'A', y: 25 },
                    { x: 'B', y: 35 },
                    { x: 'C', y: 30 },
                    { x: 'D', y: 40 },
                    { x: 'E', y: 45 },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y',
                        segmentation: {
                            key: 'y',
                            segments: [
                                {
                                    start: 25,
                                    stop: 35,
                                    fill: {
                                        type: 'pattern',
                                        pattern: 'forward-slanted-lines',
                                    },
                                    stroke: 'red',
                                    strokeWidth: 2,
                                },
                                {
                                    start: 35,
                                    stop: 42,
                                    fill: {
                                        type: 'pattern',
                                        pattern: 'squares',
                                    },
                                    stroke: 'blue',
                                    strokeWidth: 2,
                                },
                                {
                                    start: 42,
                                    fill: {
                                        type: 'pattern',
                                        pattern: 'stars',
                                    },
                                    stroke: 'green',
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

            chart = await createChart(options);
            await compare(PATTERN_SNAPSHOT_DEFAULTS);
        });

        it('should render the new stock fill patterns', async () => {
            const patterns = [
                'vertical-dashed-lines',
                'horizontal-dashed-lines',
                'waves',
                'crosshatch',
                'zigzag',
                'hollow-circles',
                'polka-dots',
            ] as const;
            const options: AgCartesianChartOptions = {
                data: [{ x: 'A', p0: 40, p1: 40, p2: 40, p3: 40, p4: 40, p5: 40, p6: 40 }],
                series: patterns.map((pattern, index) => ({
                    type: 'bar',
                    xKey: 'x',
                    yKey: `p${index}`,
                    fill: { type: 'pattern', pattern, fill: 'black', stroke: 'black' },
                    stroke: 'black',
                    strokeWidth: 1,
                })),
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
            };

            chart = await createChart(options);
            await compare(PATTERN_SNAPSHOT_DEFAULTS);
        });

        it('should paint curved pattern shapes solid out to the outer edge of a wide stroke', async () => {
            const patterns = ['circles', 'polka-dots', 'hearts'] as const;
            const options: AgCartesianChartOptions = {
                data: [{ x: 'A', p0: 40, p1: 40, p2: 40 }],
                series: patterns.map((pattern, index) => ({
                    type: 'bar',
                    xKey: 'x',
                    yKey: `p${index}`,
                    fill: {
                        type: 'pattern',
                        pattern,
                        width: 20,
                        height: 20,
                        scale: 5,
                        fill: 'green',
                        stroke: 'red',
                        strokeWidth: 20,
                    },
                    strokeWidth: 0,
                })),
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
            };

            chart = await createChart(options);
            const internal = deproxy(chart);
            const { pixelRatio } = internal.ctx.scene.canvas;
            const [bar] = getSeriesContextNodeData<{ x: number; y: number; width: number }>(internal).nodeData;
            expect(bar.width).toBeGreaterThan(100);
            // One 100px tile is anchored at the bar's corner; this point is inside its circle's stroke but outside its fill.
            const x = internal.seriesRect!.x + bar.x + 50;
            const y = internal.seriesRect!.y + bar.y + 25;
            expect(chartPixelAt(chart, x * pixelRatio, y * pixelRatio)).toEqual([255, 0, 0, 255]);
            await compare(PATTERN_SNAPSHOT_DEFAULTS);
        });

        it('should default the polka-dots tile to 8x8 and the waves tile to 14x10', async () => {
            const patternBars = (
                polka: Partial<AgPatternColor>,
                waves: Partial<AgPatternColor>
            ): AgCartesianChartOptions => ({
                data: [{ x: 'A', polka: 40, waves: 40 }],
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'polka',
                        fill: { type: 'pattern', pattern: 'polka-dots', fill: 'black', stroke: 'black', ...polka },
                    },
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'waves',
                        fill: { type: 'pattern', pattern: 'waves', fill: 'black', stroke: 'black', ...waves },
                    },
                ],
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
            });

            await expectPixelIdenticalAcrossUpdate(
                ctx,
                createChart,
                patternBars({}, {}),
                patternBars({ width: 8, height: 8 }, { width: 14, height: 10 })
            );
        });

        it('should render Apple revenue by product with gradient fill segmentation', async () => {
            const options: AgCartesianChartOptions = {
                title: {
                    text: "Apple's Revenue by Product Category",
                },
                subtitle: {
                    text: 'In Billion U.S. Dollars',
                },
                data: [
                    {
                        quarter: "Q1'18",
                        iphone: 140,
                        mac: 16,
                        ipad: 14,
                        wearables: 12,
                        services: 20,
                    },
                    {
                        quarter: "Q2'18",
                        iphone: 124,
                        mac: 20,
                        ipad: 14,
                        wearables: 12,
                        services: 30,
                    },
                    {
                        quarter: "Q3'18",
                        iphone: 112,
                        mac: 20,
                        ipad: 18,
                        wearables: 14,
                        services: 36,
                    },
                    {
                        quarter: "Q4'18",
                        iphone: 118,
                        mac: 24,
                        ipad: 14,
                        wearables: 14,
                        services: 36,
                    },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'quarter',
                        yKey: 'iphone',
                        yName: 'iPhone',
                        fill: { type: 'gradient' },
                        segmentation: {
                            key: 'y',
                            segments: [
                                {
                                    start: 50,
                                    stop: 100,
                                    fillOpacity: 0.8,
                                },
                                {
                                    start: 100,
                                    fillOpacity: 0.5,
                                },
                            ],
                        },
                    },
                ],
            };

            chart = await createChart(options);
            await compare();
        });

        it('should render Apple revenue single quarter bar chart with segmentation', async () => {
            const options: AgCartesianChartOptions = {
                title: {
                    text: "Apple's Revenue by Product Category",
                },
                subtitle: {
                    text: 'In Billion U.S. Dollars',
                },
                data: [
                    {
                        quarter: "Q1'18",
                        iphone: 140,
                        mac: 16,
                        ipad: 14,
                        wearables: 12,
                        services: 20,
                    },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'quarter',
                        yKey: 'iphone',
                        yName: 'iPhone',
                        fill: { type: 'gradient' },
                        strokeWidth: 10,
                        stroke: 'yellow',
                        segmentation: {
                            key: 'y',
                            segments: [
                                {
                                    start: 100,
                                    fillOpacity: 0.6,
                                },
                            ],
                        },
                    },
                ],
            };

            chart = await createChart(options);
            await compare();
        });

        it('should render bar series with missing start values in segmentation', async () => {
            const options: AgCartesianChartOptions = {
                data: [
                    { x: 'Q1', y: 150 },
                    { x: 'Q2', y: 200 },
                    { x: 'Q3', y: 180 },
                    { x: 'Q4', y: 220 },
                    { x: 'Q5', y: 250 },
                    { x: 'Q6', y: 275 },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y',
                        segmentation: {
                            key: 'x',
                            segments: [
                                { start: 'Q1', stop: 'Q2', fill: 'crimson', stroke: 'darkred', strokeWidth: 2 },
                                { stop: 'Q4', fill: 'royalblue', stroke: 'darkblue', strokeWidth: 3 }, // Missing start - should use 'Q2'
                                { stop: 'Q6', fill: 'forestgreen', stroke: 'darkgreen', strokeWidth: 2 }, // Missing start - should use 'Q4'
                            ],
                        },
                    },
                ],
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
            };

            chart = await createChart(options);
            await compare();
        });

        it('should render bar series with missing stop values in segmentation', async () => {
            const options: AgCartesianChartOptions = {
                data: [
                    { x: 'Jan', y: 100 },
                    { x: 'Feb', y: 120 },
                    { x: 'Mar', y: 110 },
                    { x: 'Apr', y: 140 },
                    { x: 'May', y: 160 },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y',
                        segmentation: {
                            key: 'x',
                            segments: [
                                { start: 'Jan', fill: '#ff6b6b', stroke: '#e55555', strokeWidth: 2 }, // Missing stop - should use 'Feb'
                                { start: 'Feb', fill: '#4ecdc4', stroke: '#3db5ac', strokeWidth: 2 }, // Missing stop - should use 'May'
                                { start: 'May', stop: 'May', fill: '#45b7d1', stroke: '#3a9bc1', strokeWidth: 2 },
                            ],
                        },
                    },
                ],
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
            };

            chart = await createChart(options);
            await compare();
        });

        it('should render bar series with Y-axis segmentation and missing values', async () => {
            const options: AgCartesianChartOptions = {
                data: [
                    { x: 'Product A', y: 50 },
                    { x: 'Product B', y: 150 },
                    { x: 'Product C', y: 250 },
                    { x: 'Product D', y: 350 },
                    { x: 'Product E', y: 450 },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y',
                        segmentation: {
                            key: 'y',
                            segments: [
                                { start: 0, stop: 200, fill: 'orange', stroke: 'darkorange', strokeWidth: 1 },
                                { stop: 400, fill: 'purple', stroke: 'darkmagenta', strokeWidth: 2 }, // Missing start - should use 200
                                { start: 400, fill: 'gold', stroke: 'darkgoldenrod', strokeWidth: 1 }, // Missing stop - should extend to max
                            ],
                        },
                    },
                ],
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
            };

            chart = await createChart(options);
            await compare();
        });

        it('should render bar series with complex missing values pattern', async () => {
            const options: AgCartesianChartOptions = {
                data: [
                    { x: 'Week 1', y: 80 },
                    { x: 'Week 2', y: 120 },
                    { x: 'Week 3', y: 100 },
                    { x: 'Week 4', y: 140 },
                    { x: 'Week 5', y: 160 },
                    { x: 'Week 6', y: 180 },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y',
                        segmentation: {
                            key: 'x',
                            segments: [
                                {
                                    start: 'Week 1',
                                    stop: 'Week 2',
                                    fill: 'lightcoral',
                                    stroke: 'indianred',
                                    strokeWidth: 2,
                                },
                                { fill: 'lightblue', stroke: 'steelblue', strokeWidth: 2 }, // Missing both start/stop - should bridge from 'Week 2' to 'Week 4'
                                { start: 'Week 4', fill: 'lightgreen', stroke: 'forestgreen', strokeWidth: 2 }, // Missing stop - should extend to end
                            ],
                        },
                    },
                ],
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
            };

            chart = await createChart(options);
            await compare();
        });

        it('should render horizontal bar series with missing segmentation values', async () => {
            const options: AgCartesianChartOptions = {
                data: [
                    { x: 'Alpha', y: 85 },
                    { x: 'Beta', y: 125 },
                    { x: 'Gamma', y: 105 },
                    { x: 'Delta', y: 145 },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y',
                        direction: 'horizontal',
                        segmentation: {
                            key: 'y',
                            segments: [
                                { start: 80, stop: 110, fill: 'mediumorchid', stroke: 'darkorchid', strokeWidth: 2 },
                                { stop: 150, fill: 'mediumseagreen', stroke: 'seagreen', strokeWidth: 2 }, // Missing start - should use 110
                            ],
                        },
                    },
                ],
                axes: {
                    x: { type: 'category', position: 'left' },
                    y: { type: 'number', position: 'bottom' },
                },
            };

            chart = await createChart(options);
            await compare();
        });

        it('should render grouped bar series with missing segmentation values', async () => {
            const options: AgCartesianChartOptions = {
                data: [
                    { x: 'A', y1: 30, y2: 50 },
                    { x: 'B', y1: 40, y2: 60 },
                    { x: 'C', y1: 35, y2: 55 },
                    { x: 'D', y1: 45, y2: 65 },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y1',
                        segmentation: {
                            key: 'x',
                            segments: [
                                { start: 'A', stop: 'B', fill: 'tomato', stroke: 'darkred', strokeWidth: 1 },
                                { stop: 'D', fill: 'dodgerblue', stroke: 'darkblue', strokeWidth: 1 }, // Missing start - should use 'B'
                            ],
                        },
                    },
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y2',
                        segmentation: {
                            key: 'x',
                            segments: [
                                { start: 'A', fill: 'limegreen', stroke: 'darkgreen', strokeWidth: 1 }, // Missing stop - should extend to end
                            ],
                        },
                    },
                ],
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
            };

            chart = await createChart(options);
            await compare();
        });
    });

    describe('cutout drawing mode', () => {
        it('should render bar series with cutout highlight drawing mode', async () => {
            const highlight = {
                highlightedItem: {
                    fillOpacity: 0.1,
                    stroke: 'black',
                    fill: 'black',
                },
            };
            const options: AgCartesianChartOptions = {
                data: [
                    { quarter: 'Q1', sales: 120, expenses: 80 },
                    { quarter: 'Q2', sales: 100, expenses: 70 },
                    { quarter: 'Q3', sales: 140, expenses: 90 },
                    { quarter: 'Q4', sales: 160, expenses: 110 },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'quarter',
                        yKey: 'sales',
                        yName: 'Sales',
                        highlight,
                    },
                    {
                        type: 'bar',
                        xKey: 'quarter',
                        yKey: 'expenses',
                        yName: 'Expenses',
                        highlight,
                    },
                ],
                highlight: {
                    mode: 'single',
                    drawingMode: 'cutout',
                },
                tooltip: { mode: 'shared' },
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
            };

            chart = await createChart(options);

            await hoverAction(135, 330)(chart);
            await compare();
        });
    });

    describe('AG-15743 legendItemName', () => {
        testLegendItemName({
            create: async (o) => (chart = await createChart(o)),
            compare,
            chartOptions: {
                data: [{ x: 'Value', s1: 100, s2: 200, s3: 300 }],
                series: [
                    { type: 'bar', xKey: 'x', yKey: 's1', yName: 'series 1' },
                    { type: 'bar', xKey: 'x', yKey: 's2', yName: 'series 2' },
                    { type: 'bar', xKey: 'x', yKey: 's3', yName: 'series 3' },
                ],
            },
        });
    });

    describe('horizontal bar with property-based formatter', () => {
        it('should apply correct formatter to axis labels based on series orientation', async () => {
            const options: AgCartesianChartOptions = {
                title: {
                    text: "Apple's Revenue by Product Category",
                },
                subtitle: {
                    text: 'In Billion U.S. Dollars',
                },
                data: [
                    { quarter: 'Q1', iphone: 140.01 },
                    { quarter: 'Q2', iphone: 124.32 },
                    { quarter: 'Q3', iphone: 112.12 },
                    { quarter: 'Q4', iphone: 96.39 },
                ],
                series: [
                    {
                        type: 'bar',
                        direction: 'horizontal',
                        xKey: 'quarter',
                        yKey: 'iphone',
                        yName: 'iPhone',
                    },
                ],
                formatter: {
                    x: ({ value }) => `x${value}x`,
                    y: ({ value }) => `y${value}y`,
                },
            };

            chart = await createChart(options);
            await compare();
        });

        it('should apply correct formatter in combo chart with horizontal bars and line series', async () => {
            const options: AgCartesianChartOptions = {
                title: {
                    text: 'Revenue and Growth',
                },
                data: [
                    { quarter: 'Q1', revenue: 140.01, growth: 15.5 },
                    { quarter: 'Q2', revenue: 124.32, growth: 12.3 },
                    { quarter: 'Q3', revenue: 112.12, growth: 8.7 },
                    { quarter: 'Q4', revenue: 96.39, growth: 5.2 },
                ],
                series: [
                    {
                        type: 'line',
                        xKey: 'growth',
                        yKey: 'quarter',
                        yName: 'Growth %',
                    },
                    {
                        type: 'bar',
                        direction: 'horizontal',
                        xKey: 'quarter',
                        yKey: 'revenue',
                        yName: 'Revenue',
                    },
                ],
                formatter: {
                    x: ({ value }) => `x${value}x`,
                    y: ({ value }) => `y${value}y`,
                },
                axes: {
                    x: {
                        type: 'number',
                    },
                    y: {
                        type: 'category',
                    },
                },
            };

            chart = await createChart(options);
            await compare();
        });
    });

    describe('incremental updates with aggregation', () => {
        it('should enable incremental updates when aggregation is active', async () => {
            // Create data with >1000 points to trigger aggregation (MAX_ANIMATABLE_NODES = 1000)
            const largeData = Array.from({ length: 1500 }, (_, i) => ({
                x: i,
                y: Math.random() * 100,
            }));

            const options: AgChartOptions = {
                data: largeData,
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y',
                    },
                ],
            };

            chart = await createChart(options);

            // Get initial node data references
            const { nodeData: initialNodeData } = getSeriesContextNodeData(chart);
            expect(initialNodeData.length).toBeGreaterThan(0);

            // Store references to some nodes
            const firstNode = initialNodeData[0];
            const middleNode = initialNodeData[Math.floor(initialNodeData.length / 2)];

            // Update data (same structure, different values) - this should trigger incremental update
            const updatedData = largeData.map((d) => ({
                ...d,
                y: d.y * 1.1, // Slight change to values
            }));

            await chart.update(
                prepareTestOptions({
                    ...options,
                    data: updatedData,
                })
            );
            await waitForChartStability(chart);

            // Verify nodes were reused (same object references)
            const { nodeData: updatedNodeData } = getSeriesContextNodeData(chart);
            expect(updatedNodeData.length).toBe(initialNodeData.length);

            // With aggregation active, incremental updates should reuse node objects
            // Check that at least some nodes are reused (they should be the same references)
            expect(updatedNodeData[0]).toBe(firstNode);
            expect(updatedNodeData[Math.floor(updatedNodeData.length / 2)]).toBe(middleNode);

            chart.destroy();
        });
    });

    describe('fixed width', () => {
        const data = [
            { quarter: "Q1'18", iphone: 40, mac: 16, ipad: 14, wearables: 12 },
            { quarter: "Q2'18", iphone: 24, mac: 20, ipad: 14, wearables: 12 },
            { quarter: "Q3'18", iphone: 12, mac: 20, ipad: 18, wearables: 14 },
            { quarter: "Q4'18", iphone: 18, mac: 24, ipad: 14, wearables: 14 },
        ];

        const zeroPadding = { paddingInner: 0, paddingOuter: 0, groupPaddingInner: 0 };

        const cases: [string, any, any][] = [
            ['single series', [{ type: 'bar', xKey: 'quarter', yKey: 'iphone', width: 20 }], zeroPadding],
            [
                'grouped series',
                [
                    { type: 'bar', xKey: 'quarter', yKey: 'iphone', width: 20 },
                    { type: 'bar', xKey: 'quarter', yKey: 'mac', width: 40 },
                ],
                zeroPadding,
            ],
            [
                'grouped series with groupPaddingInner',
                [
                    { type: 'bar', xKey: 'quarter', yKey: 'iphone', width: 20 },
                    { type: 'bar', xKey: 'quarter', yKey: 'mac', width: 40 },
                ],
                { ...zeroPadding, groupPaddingInner: 0.5 },
            ],
            [
                'grouped series with unfixed width at start',
                [
                    { type: 'bar', xKey: 'quarter', yKey: 'iphone' },
                    { type: 'bar', xKey: 'quarter', yKey: 'mac', width: 40 },
                    { type: 'bar', xKey: 'quarter', yKey: 'ipad', width: 30 },
                    { type: 'bar', xKey: 'quarter', yKey: 'wearables', width: 20 },
                ],
                zeroPadding,
            ],
            [
                'grouped series with unfixed width in middle',
                [
                    { type: 'bar', xKey: 'quarter', yKey: 'iphone', width: 20 },
                    { type: 'bar', xKey: 'quarter', yKey: 'mac' },
                    { type: 'bar', xKey: 'quarter', yKey: 'ipad', width: 30 },
                    { type: 'bar', xKey: 'quarter', yKey: 'wearables', width: 20 },
                ],
                zeroPadding,
            ],
            [
                'grouped series with unfixed width at end',
                [
                    { type: 'bar', xKey: 'quarter', yKey: 'iphone', width: 20 },
                    { type: 'bar', xKey: 'quarter', yKey: 'mac', width: 40 },
                    { type: 'bar', xKey: 'quarter', yKey: 'ipad', width: 30 },
                    { type: 'bar', xKey: 'quarter', yKey: 'wearables' },
                ],
                zeroPadding,
            ],
            [
                'grouped series with unfixed widths and groupPaddingInner',
                [
                    { type: 'bar', xKey: 'quarter', yKey: 'iphone', width: 20 },
                    { type: 'bar', xKey: 'quarter', yKey: 'mac' },
                    { type: 'bar', xKey: 'quarter', yKey: 'ipad', width: 30 },
                    { type: 'bar', xKey: 'quarter', yKey: 'wearables' },
                ],
                { ...zeroPadding, groupPaddingInner: 0.5 },
            ],
            [
                'grouped series with unfixed widths and default padding',
                [
                    { type: 'bar', xKey: 'quarter', yKey: 'iphone', width: 20 },
                    { type: 'bar', xKey: 'quarter', yKey: 'mac' },
                    { type: 'bar', xKey: 'quarter', yKey: 'ipad', width: 30 },
                    { type: 'bar', xKey: 'quarter', yKey: 'wearables' },
                ],
                {},
            ],
            [
                'stacked series',
                [
                    { type: 'bar', xKey: 'quarter', yKey: 'iphone', width: 20, stackGroup: 'one' },
                    { type: 'bar', xKey: 'quarter', yKey: 'mac', width: 40, stackGroup: 'one' },
                    { type: 'bar', xKey: 'quarter', yKey: 'ipad', width: 30, stackGroup: 'two' },
                    { type: 'bar', xKey: 'quarter', yKey: 'wearables', width: 20, stackGroup: 'two' },
                ],
                {},
            ],
            [
                'stacked series with unfixed widths',
                [
                    { type: 'bar', xKey: 'quarter', yKey: 'iphone', width: 20, stackGroup: 'one' },
                    { type: 'bar', xKey: 'quarter', yKey: 'mac', stackGroup: 'one' },
                    { type: 'bar', xKey: 'quarter', yKey: 'ipad', stackGroup: 'two' },
                    { type: 'bar', xKey: 'quarter', yKey: 'wearables', width: 20, stackGroup: 'two' },
                ],
                {},
            ],
            [
                'stacked series with one unfixed width',
                [
                    { type: 'bar', xKey: 'quarter', yKey: 'iphone', width: 20, stackGroup: 'one' },
                    { type: 'bar', xKey: 'quarter', yKey: 'mac', width: 10, stackGroup: 'one' },
                    { type: 'bar', xKey: 'quarter', yKey: 'ipad', stackGroup: 'two' },
                    { type: 'bar', xKey: 'quarter', yKey: 'wearables', width: 30, stackGroup: 'two' },
                ],
                {},
            ],
            [
                'ungrouped series',
                [
                    { type: 'bar', xKey: 'quarter', yKey: 'iphone', grouped: false },
                    { type: 'bar', xKey: 'quarter', yKey: 'mac', width: 40, grouped: false },
                ],
                {},
            ],
            [
                'ungrouped series width ratio',
                [
                    { type: 'bar', xKey: 'quarter', yKey: 'iphone', grouped: false },
                    { type: 'bar', xKey: 'quarter', yKey: 'mac', widthRatio: 0.5, grouped: false },
                ],
                {},
            ],
            [
                'ungrouped series width and width ratio',
                [
                    { type: 'bar', xKey: 'quarter', yKey: 'iphone', grouped: false },
                    { type: 'bar', xKey: 'quarter', yKey: 'mac', width: 40, widthRatio: 0.5, grouped: false },
                ],
                {},
            ],
            [
                'grouped series width ratio',
                [
                    { type: 'bar', xKey: 'quarter', yKey: 'iphone' },
                    { type: 'bar', xKey: 'quarter', yKey: 'mac', widthRatio: 0.5 },
                    { type: 'bar', xKey: 'quarter', yKey: 'ipad' },
                ],
                {},
            ],
            [
                'mixed grouped and ungrouped series width ratio',
                [
                    { type: 'bar', xKey: 'quarter', yKey: 'iphone', stacked: true },
                    { type: 'bar', xKey: 'quarter', yKey: 'mac', widthRatio: 0.75, grouped: false },
                    { type: 'bar', xKey: 'quarter', yKey: 'ipad', stacked: true },
                    { type: 'bar', xKey: 'quarter', yKey: 'wearables', widthRatio: 0.5, grouped: false },
                ],
                {},
            ],
            [
                'axis align start',
                [
                    { type: 'bar', xKey: 'quarter', yKey: 'iphone', width: 20 },
                    { type: 'bar', xKey: 'quarter', yKey: 'mac', width: 40 },
                ],
                { bandAlignment: 'start' },
            ],
            [
                'axis align center',
                [
                    { type: 'bar', xKey: 'quarter', yKey: 'iphone', width: 20 },
                    { type: 'bar', xKey: 'quarter', yKey: 'mac', width: 40 },
                ],
                { bandAlignment: 'center' },
            ],
            [
                'axis align end',
                [
                    { type: 'bar', xKey: 'quarter', yKey: 'iphone', width: 20 },
                    { type: 'bar', xKey: 'quarter', yKey: 'mac', width: 40 },
                ],
                {
                    bandAlignment: 'end',
                },
            ],
            [
                'axis align justify',
                [
                    { type: 'bar', xKey: 'quarter', yKey: 'iphone', width: 20 },
                    { type: 'bar', xKey: 'quarter', yKey: 'mac', width: 40 },
                ],
                { bandAlignment: 'justify' },
            ],
            [
                'horizontal',
                [
                    { type: 'bar', xKey: 'quarter', yKey: 'iphone', width: 20, direction: 'horizontal' },
                    { type: 'bar', xKey: 'quarter', yKey: 'mac', direction: 'horizontal' },
                    { type: 'bar', xKey: 'quarter', yKey: 'ipad', width: 30, direction: 'horizontal' },
                    { type: 'bar', xKey: 'quarter', yKey: 'wearables', direction: 'horizontal' },
                ],
                { ...zeroPadding, groupPaddingInner: 0.5 },
            ],
        ];

        it.each(cases)('%s', async (_, seriesOptions, axisOptions) => {
            const options: AgCartesianChartOptions = {
                data: data,
                series: seriesOptions,
                axes: {
                    x: axisOptions,
                },
            };
            chart = await createChart(options);
            await compare();
        });

        it('changing width', async () => {
            const options: AgCartesianChartOptions = {
                data: data,
                series: [
                    { type: 'bar' as const, xKey: 'quarter', yKey: 'iphone', width: 20 },
                    { type: 'bar' as const, xKey: 'quarter', yKey: 'mac' },
                    { type: 'bar' as const, xKey: 'quarter', yKey: 'ipad', width: 30 },
                    { type: 'bar' as const, xKey: 'quarter', yKey: 'wearables' },
                ],
            };
            chart = await createChart(options);
            (options.series![0] as AgBarSeriesOptions).width = 40;
            await chart.update(prepareTestOptions(options));
            await compare();
        });

        it('fits and clips when total fixed width exceeds the plot area', async () => {
            const fixedWidth = 60;
            const manyCategories = Array.from({ length: 20 }, (_, i) => ({
                quarter: `C${i}`,
                iphone: 10 + (i % 5),
            }));
            const options: AgCartesianChartOptions = {
                data: manyCategories,
                series: [{ type: 'bar', xKey: 'quarter', yKey: 'iphone', width: fixedWidth }],
            };
            chart = await createChart(options);

            const instance = deproxy(chart);
            const categoryAxis = instance.axes.find((axis) => axis.type === 'category')!;

            // A narrowed visibleRange is what spreads the bands to their fixed width and clips; [0, 1] means neither happened.
            expect(categoryAxis.visibleRange[0]).toBe(0);
            expect(categoryAxis.visibleRange[1]).toBeLessThan(1);

            const { nodeData } = getSeriesContextNodeData<BarNodeDatum>(chart);
            expect(nodeData).toHaveLength(manyCategories.length);
            for (const datum of nodeData) {
                expect(datum.width).toBe(fixedWidth);
            }
        });

        describe('width ratio centring', () => {
            // A pixel of slack for the whole-pixel rounding of band widths.
            const TOLERANCE = 1;

            // The stacks of a category share its band equally, as `groupPaddingInner` is zero.
            const expectBarsCentredInSlots = (stackOfSeries: number[], stackCount: number) => {
                for (const [seriesIndex, stack] of stackOfSeries.entries()) {
                    const { nodeData } = getBarSeriesContextNodeData(chart, seriesIndex);
                    expect(nodeData).toHaveLength(data.length);
                    for (const [categoryIndex, datum] of nodeData.entries()) {
                        const band = getAxisBand(chart, 'bottom', data[categoryIndex].quarter);
                        const slotCentre = band.start + (stack + 0.5) * (band.width / stackCount);
                        expect(
                            Math.abs(datum.x + datum.width / 2 - slotCentre),
                            `series ${seriesIndex}, category ${categoryIndex}: bar [${datum.x}, ${datum.x + datum.width}] in slot centred on ${slotCentre}`
                        ).toBeLessThanOrEqual(TOLERANCE);
                    }
                }
            };

            const createStackedChart = async (series: AgBarSeriesOptions[]) => {
                chart = await createChart({
                    data,
                    series,
                    axes: { x: { type: 'category', paddingInner: 0, paddingOuter: 0, groupPaddingInner: 0 } },
                });
                await compare();
            };

            it.each([
                ['without widthRatio', undefined],
                ['with widthRatio', 0.5],
            ])('centres a single stack %s', async (_, widthRatio) => {
                await createStackedChart([
                    { type: 'bar', xKey: 'quarter', yKey: 'iphone', stacked: true, widthRatio },
                    { type: 'bar', xKey: 'quarter', yKey: 'mac', stacked: true, widthRatio },
                ]);
                expectBarsCentredInSlots([0, 0], 1);
            });

            it.each([
                ['without widthRatio', undefined],
                ['with widthRatio', 0.5],
            ])('centres each of two stacks in its slot %s', async (_, widthRatio) => {
                await createStackedChart([
                    { type: 'bar', xKey: 'quarter', yKey: 'iphone', stackGroup: 'one', widthRatio },
                    { type: 'bar', xKey: 'quarter', yKey: 'mac', stackGroup: 'one', widthRatio },
                    { type: 'bar', xKey: 'quarter', yKey: 'ipad', stackGroup: 'two', widthRatio },
                    { type: 'bar', xKey: 'quarter', yKey: 'wearables', stackGroup: 'two', widthRatio },
                ]);
                expectBarsCentredInSlots([0, 0, 1, 1], 2);
            });

            it('centres a single stack with a fixed width and widthRatio', async () => {
                await createStackedChart([
                    { type: 'bar', xKey: 'quarter', yKey: 'iphone', stacked: true, width: 40, widthRatio: 0.5 },
                    { type: 'bar', xKey: 'quarter', yKey: 'mac', stacked: true, width: 40, widthRatio: 0.5 },
                ]);
                expectBarsCentredInSlots([0, 0], 1);
            });

            it('centres unstacked grouped bars with widthRatio in their slots', async () => {
                await createStackedChart([
                    { type: 'bar', xKey: 'quarter', yKey: 'iphone', widthRatio: 0.5 },
                    { type: 'bar', xKey: 'quarter', yKey: 'mac', widthRatio: 0.5 },
                ]);
                expectBarsCentredInSlots([0, 1], 2);
            });

            const barCentre = ({ x, width }: { x: number; width: number }) => x + width / 2;

            const expectBarsCentredOnDatum = (seriesCount: number, datumCount: number) => {
                for (const seriesIndex of Array.from({ length: seriesCount }, (_, index) => index)) {
                    const { nodeData } = getBarSeriesContextNodeData(chart, seriesIndex);
                    expect(nodeData).toHaveLength(datumCount);
                    for (const datum of nodeData) {
                        const datumCentre = getAxisCoordinate(chart, 'bottom', datum.xValue);
                        expect(
                            Math.abs(barCentre(datum) - datumCentre),
                            `series ${seriesIndex}, x ${datum.xValue}: bar [${datum.x}, ${datum.x + datum.width}] on datum at ${datumCentre}`
                        ).toBeLessThanOrEqual(TOLERANCE);
                    }
                }
            };

            describe('on a number axis', () => {
                const numberData = data.map((row, index) => ({ ...row, x: (index + 1) * 10 }));
                const numberAxes: AgCartesianChartOptions['axes'] = { x: { type: 'number' }, y: { type: 'number' } };

                const createNumberAxisChart = async (series: AgBarSeriesOptions[]) => {
                    chart = await createChart({ data: numberData, series, axes: numberAxes });
                    await compare();
                };

                it.each([
                    ['without widthRatio', undefined],
                    ['with widthRatio', 0.5],
                ])('centres a single stack on its datum %s', async (_, widthRatio) => {
                    await createNumberAxisChart([
                        { type: 'bar', xKey: 'x', yKey: 'iphone', stacked: true, widthRatio },
                        { type: 'bar', xKey: 'x', yKey: 'mac', stacked: true, widthRatio },
                    ]);
                    expectBarsCentredOnDatum(2, numberData.length);
                });

                it('centres the bars of a stack with different widths on one another', async () => {
                    chart = await createChart({
                        data: numberData,
                        series: [
                            { type: 'bar', xKey: 'x', yKey: 'iphone', stacked: true, width: 20 },
                            { type: 'bar', xKey: 'x', yKey: 'mac', stacked: true, width: 40 },
                        ],
                        axes: numberAxes,
                    });
                    const narrow = getBarSeriesContextNodeData(chart, 0).nodeData;
                    const wide = getBarSeriesContextNodeData(chart, 1).nodeData;
                    expect(narrow).toHaveLength(numberData.length);
                    expect(wide).toHaveLength(numberData.length);
                    for (const [index, datum] of narrow.entries()) {
                        expect(datum.width).toBeLessThan(wide[index].width);
                        expect(Math.abs(barCentre(datum) - barCentre(wide[index]))).toBeLessThanOrEqual(TOLERANCE);
                    }
                });

                it('keeps the centre of each of two stacks when widthRatio is set', async () => {
                    const createStacks = async (widthRatio: number | undefined) => {
                        const series: AgBarSeriesOptions[] = [
                            { type: 'bar', xKey: 'x', yKey: 'iphone', stackGroup: 'one', widthRatio },
                            { type: 'bar', xKey: 'x', yKey: 'mac', stackGroup: 'one', widthRatio },
                            { type: 'bar', xKey: 'x', yKey: 'ipad', stackGroup: 'two', widthRatio },
                            { type: 'bar', xKey: 'x', yKey: 'wearables', stackGroup: 'two', widthRatio },
                        ];
                        const created = await createChart({ data: numberData, series, axes: numberAxes });
                        const centres = series.map((_, seriesIndex) =>
                            getBarSeriesContextNodeData(created, seriesIndex).nodeData.map(barCentre)
                        );
                        created.destroy();
                        return centres;
                    };

                    const withoutWidthRatio = await createStacks(undefined);
                    const withWidthRatio = await createStacks(0.5);

                    for (const [seriesIndex, centres] of withoutWidthRatio.entries()) {
                        expect(centres).toHaveLength(numberData.length);
                        for (const [index, centre] of centres.entries()) {
                            expect(
                                Math.abs(withWidthRatio[seriesIndex][index] - centre),
                                `series ${seriesIndex}, datum ${index}`
                            ).toBeLessThanOrEqual(TOLERANCE);
                        }
                    }
                });
            });

            describe('on a time axis', () => {
                const timeData = data.map((row, index) => ({ ...row, x: new Date(2018, index * 3, 1) }));

                it('centres a single stack on its datum with widthRatio', async () => {
                    chart = await createChart({
                        data: timeData,
                        series: [
                            { type: 'bar', xKey: 'x', yKey: 'iphone', stacked: true, widthRatio: 0.5 },
                            { type: 'bar', xKey: 'x', yKey: 'mac', stacked: true, widthRatio: 0.5 },
                        ],
                        axes: { x: { type: 'time' }, y: { type: 'number' } },
                    });
                    expectBarsCentredOnDatum(2, timeData.length);
                });
            });
        });
    });

    describe('null category key', () => {
        it('should reject null category key with warning', async () => {
            const options: AgChartOptions = examples.BAR_NULL_CATEGORY_KEY_EXAMPLE;
            chart = await createChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`
              [
                [
                  "AG Charts - invalid value of type [object] for [BarSeries-1 / xValue] ignored:",
                  "[null]",
                ],
              ]
            `);
            await compare();
        });

        it('should accept null category key when allowNullKeys is true', async () => {
            const options: AgChartOptions = examples.BAR_NULL_CATEGORY_KEY_ALLOWED_EXAMPLE;
            chart = await createChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`[]`);
            await compare();
        });

        it('should accept undefined category key when allowNullKeys is true', async () => {
            const options: AgChartOptions = examples.BAR_UNDEFINED_CATEGORY_KEY_ALLOWED_EXAMPLE;
            chart = await createChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`[]`);
            await compare();
        });

        it('should treat null and undefined as distinct categories when allowNullKeys is true', async () => {
            const options: AgChartOptions = examples.BAR_NULL_AND_UNDEFINED_KEYS_EXAMPLE;
            chart = await createChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`[]`);
            await compare();
        });

        it('should accept null category key in stacked bar when allowNullKeys is true', async () => {
            const options: AgChartOptions = examples.STACKED_BAR_NULL_CATEGORY_KEY_ALLOWED_EXAMPLE;
            chart = await createChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`[]`);
            await compare();
        });
    });

    describe('nodeClick with null category', () => {
        it('should fire seriesNodeClick with null xValue datum', async () => {
            const clicks: Array<Record<string, unknown>> = [];
            const options: AgCartesianChartOptions = {
                data: [
                    { x: null, y: 10 },
                    { x: 'A', y: 20 },
                    { x: 'B', y: 15 },
                ],
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
                series: [
                    withUndocumentedOptions<AgBarSeriesOptions>(
                        {
                            type: 'bar',
                            xKey: 'x',
                            yKey: 'y',
                            listeners: {
                                seriesNodeClick: (event) => {
                                    clicks.push(event.datum);
                                },
                            },
                        },
                        { allowNullKeys: true }
                    ),
                ],
            };
            chart = await createChart(options);

            // Click on the first bar (null category) - approximate center
            await clickAction(130, 300)(chart);
            await waitForChartStability(chart);

            expect(clicks.length).toBeGreaterThan(0);
            expect(clicks[0].x).toBeNull();
        });
    });

    describe('skip null bars', () => {
        const data = [
            { quarter: "Q1'24", software: 5100, hardware: 3400, services: 3500, investments: undefined },
            { quarter: "Q2'24", software: 5400, hardware: null, services: 3200, investments: 3100 },
            { quarter: "Q3'24", software: null, hardware: 3800, investments: 2500 },
            { quarter: "Q4'24", software: 5700, hardware: null, services: undefined, investments: null },
        ];

        const directions = ['horizontal', 'vertical'] as const;

        it.each(directions)('%s', async (direction) => {
            const options: AgCartesianChartOptions = {
                data,
                series: [
                    { type: 'bar', direction, xKey: 'quarter', yKey: 'software' },
                    { type: 'bar', direction, xKey: 'quarter', yKey: 'hardware' },
                    { type: 'bar', direction, xKey: 'quarter', yKey: 'services' },
                    { type: 'bar', direction, xKey: 'quarter', yKey: 'investments' },
                ],
                axes: {
                    [direction === 'horizontal' ? 'y' : 'x']: {
                        type: 'category',
                        skipNullBars: true,
                    },
                },
            };
            chart = await createChart(options);
            await compare();
        });

        it.each(directions)('per-series data arrays %s', async (direction) => {
            const options: AgCartesianChartOptions = {
                series: [
                    {
                        type: 'bar',
                        direction,
                        xKey: 'quarter',
                        yKey: 'value',
                        data: [
                            { quarter: "Q1'24", value: 5100 },
                            { quarter: "Q2'24", value: 5400 },
                            { quarter: "Q4'24", value: 5700 },
                        ],
                    },
                    {
                        type: 'bar',
                        direction,
                        xKey: 'quarter',
                        yKey: 'value',
                        data: [
                            { quarter: "Q2'24", value: 3400 },
                            { quarter: "Q3'24", value: 3800 },
                        ],
                    },
                    {
                        type: 'bar',
                        direction,
                        xKey: 'quarter',
                        yKey: 'value',
                        data: [
                            { quarter: "Q1'24", value: 3500 },
                            { quarter: "Q3'24", value: 2500 },
                            { quarter: "Q4'24", value: 3100 },
                        ],
                    },
                ],
                axes: {
                    [direction === 'horizontal' ? 'y' : 'x']: {
                        type: 'category',
                        skipNullBars: true,
                    },
                },
            };
            chart = await createChart(options);
            await compare();
        });

        it('per-series data arrays render identically to equivalent shared-data nulls', async () => {
            const axes: AgCartesianChartOptions['axes'] = {
                x: { type: 'category', skipNullBars: true },
                y: { type: 'number' },
            };
            const perSeriesData: AgCartesianChartOptions = {
                legend: { enabled: false },
                series: [
                    {
                        type: 'bar',
                        xKey: 'quarter',
                        yKey: 'value',
                        data: [
                            { quarter: "Q1'24", value: 5100 },
                            { quarter: "Q2'24", value: 5400 },
                            { quarter: "Q3'24", value: 4900 },
                            { quarter: "Q4'24", value: 5700 },
                        ],
                    },
                    {
                        type: 'bar',
                        xKey: 'quarter',
                        yKey: 'value',
                        data: [
                            { quarter: "Q1'24", value: 3500 },
                            { quarter: "Q3'24", value: 2500 },
                        ],
                    },
                    {
                        type: 'bar',
                        xKey: 'quarter',
                        yKey: 'value',
                        data: [
                            { quarter: "Q2'24", value: 3400 },
                            { quarter: "Q4'24", value: 3100 },
                        ],
                    },
                ],
                axes,
            };
            const sharedDataNulls: AgCartesianChartOptions = {
                legend: { enabled: false },
                data: [
                    { quarter: "Q1'24", a: 5100, b: 3500, c: null },
                    { quarter: "Q2'24", a: 5400, b: null, c: 3400 },
                    { quarter: "Q3'24", a: 4900, b: 2500, c: null },
                    { quarter: "Q4'24", a: 5700, b: null, c: 3100 },
                ],
                series: [
                    { type: 'bar', xKey: 'quarter', yKey: 'a' },
                    { type: 'bar', xKey: 'quarter', yKey: 'b' },
                    { type: 'bar', xKey: 'quarter', yKey: 'c' },
                ],
                axes,
            };

            await expectPixelIdenticalAcrossUpdate(ctx, createChart, perSeriesData, sharedDataNulls);
        });

        it.each(directions)('stacked %s', async (direction) => {
            const options: AgCartesianChartOptions = {
                data,
                series: [
                    { type: 'bar', direction, xKey: 'quarter', yKey: 'software', stackGroup: 'one' },
                    { type: 'bar', direction, xKey: 'quarter', yKey: 'hardware', stackGroup: 'one' },
                    { type: 'bar', direction, xKey: 'quarter', yKey: 'services', stackGroup: 'two' },
                    { type: 'bar', direction, xKey: 'quarter', yKey: 'investments', stackGroup: 'two' },
                ],
                axes: {
                    [direction === 'horizontal' ? 'y' : 'x']: {
                        type: 'category',
                        skipNullBars: true,
                    },
                },
            };
            chart = await createChart(options);
            await compare();
        });

        it('fixed width', async () => {
            const options: AgCartesianChartOptions = {
                data,
                series: [
                    { type: 'bar', xKey: 'quarter', yKey: 'software' },
                    { type: 'bar', xKey: 'quarter', yKey: 'hardware', width: 10 },
                    { type: 'bar', xKey: 'quarter', yKey: 'services' },
                    { type: 'bar', xKey: 'quarter', yKey: 'investments', width: 50 },
                ],
                axes: {
                    x: {
                        type: 'category',
                        skipNullBars: true,
                    },
                },
            };
            chart = await createChart(options);
            await compare();
        });

        describe('width ratio', () => {
            const groupings = ['grouped', 'ungrouped'] as const;

            it.each(groupings)('%s', async (grouping) => {
                const grouped = grouping === 'grouped';

                const options: AgCartesianChartOptions = {
                    data,
                    series: [
                        { type: 'bar', xKey: 'quarter', yKey: 'software', widthRatio: 0.3, grouped },
                        { type: 'bar', xKey: 'quarter', yKey: 'hardware', widthRatio: 0.7, grouped },
                        { type: 'bar', xKey: 'quarter', yKey: 'services' },
                        { type: 'bar', xKey: 'quarter', yKey: 'investments' },
                    ],
                    axes: {
                        x: {
                            type: 'category',
                            skipNullBars: true,
                        },
                    },
                };
                chart = await createChart(options);
                await compare();
            });
        });
    });

    describe('crossfiltering', () => {
        const filterLargerData = [
            { x: 'A', y: 10, yFilter: 20 },
            { x: 'B', y: 5, yFilter: 15 },
        ];
        const filterSmallerData = [
            { x: 'A', y: 20, yFilter: 10 },
            { x: 'B', y: 15, yFilter: 5 },
        ];

        it('unstacked: yKey less than yFilterKey', async () => {
            // For unstacked bars, filterValidation is not used; phantom nodes always exist.
            // node.yValue is set to the filter value (yFilter > y in this case).
            const options = {
                data: filterLargerData,
                series: [
                    withUndocumentedOptions<AgBarSeriesOptions>(
                        { type: 'bar', xKey: 'x', yKey: 'y' },
                        { yFilterKey: 'yFilter' }
                    ),
                ],
            };
            chart = await createChart(options);

            await compare();
        });

        it('unstacked: yKey greater than yFilterKey', async () => {
            // For unstacked bars, filterValidation is not used; phantom nodes always exist.
            // node.yValue is set to the filter value (yFilter < y in this case).
            const options = {
                data: filterSmallerData,
                series: [
                    withUndocumentedOptions<AgBarSeriesOptions>(
                        { type: 'bar', xKey: 'x', yKey: 'y' },
                        { yFilterKey: 'yFilter' }
                    ),
                ],
            };
            chart = await createChart(options);

            await compare();
        });

        it('stacked: yKey less than yFilterKey', async () => {
            const stackData = [
                { x: 'A', y1: 10, y2: 5, yFilter1: 20, yFilter2: 8 },
                { x: 'B', y1: 8, y2: 7, yFilter1: 15, yFilter2: 12 },
            ];
            const options = {
                data: stackData,
                series: [
                    withUndocumentedOptions<AgBarSeriesOptions>(
                        { type: 'bar', xKey: 'x', yKey: 'y1', stacked: true },
                        { yFilterKey: 'yFilter1' }
                    ),
                    withUndocumentedOptions<AgBarSeriesOptions>(
                        { type: 'bar', xKey: 'x', yKey: 'y2', stacked: true },
                        { yFilterKey: 'yFilter2' }
                    ),
                ],
            };
            chart = await createChart(options);

            await compare();
        });

        it('stacked: yKey greater than yFilterKey', async () => {
            const stackData = [
                { x: 'A', y1: 20, y2: 15, yFilter1: 10, yFilter2: 8 },
                { x: 'B', y1: 18, y2: 12, yFilter1: 9, yFilter2: 6 },
            ];
            const options = {
                data: stackData,
                series: [
                    withUndocumentedOptions<AgBarSeriesOptions>(
                        { type: 'bar', xKey: 'x', yKey: 'y1', stacked: true },
                        { yFilterKey: 'yFilter1' }
                    ),
                    withUndocumentedOptions<AgBarSeriesOptions>(
                        { type: 'bar', xKey: 'x', yKey: 'y2', stacked: true },
                        { yFilterKey: 'yFilter2' }
                    ),
                ],
            };
            chart = await createChart(options);

            await compare();
        });

        const normalizedFilterData = [
            { quarter: 'Q1', a: 300, b: 700, aFiltered: 200, bFiltered: 300 },
            { quarter: 'Q2', a: 500, b: 500, aFiltered: 300, bFiltered: 100 },
            { quarter: 'Q3', a: 800, b: 200, aFiltered: 400, bFiltered: 100 },
        ];
        const normalizedFilterOptions = (data: any[] = normalizedFilterData) => ({
            data,
            series: [
                withUndocumentedOptions<AgBarSeriesOptions>(
                    { type: 'bar', xKey: 'quarter', yKey: 'a', stacked: true, normalizedTo: 100 },
                    { yFilterKey: 'aFiltered' }
                ),
                withUndocumentedOptions<AgBarSeriesOptions>(
                    { type: 'bar', xKey: 'quarter', yKey: 'b', stacked: true, normalizedTo: 100 },
                    { yFilterKey: 'bFiltered' }
                ),
            ],
        });

        it('normalizedTo: y-axis domain stays [0, normalizedTo] when yFilterKey is set', async () => {
            // Filter values all sit below their base values, so only the raw-column domain union can stretch the axis.
            chart = await createChart(normalizedFilterOptions());

            const { axes } = deproxy(chart);
            const yAxis = axes.find((a) => a.direction === ChartAxisDirection.Y);
            expect(yAxis!.dataDomain.domain).toEqual([0, 100]);
        });

        it('normalizedTo: filtered overlay is drawn as its true proportion of the bar', async () => {
            chart = await createChart(normalizedFilterOptions());

            expect(getFilteredValueExceedUnfiltered(chart)).toBe(false);
            const seriesCount = deproxy(chart).series.length;

            const expectedRatios: Array<Record<string, number>> = [
                { Q1: 200 / 300, Q2: 300 / 500, Q3: 400 / 800 },
                { Q1: 300 / 700, Q2: 100 / 500, Q3: 100 / 200 },
            ];

            for (const [seriesIndex, ratios] of expectedRatios.entries()) {
                const { nodeData, phantomNodeData } = getBarSeriesContextNodeData(chart, seriesIndex);
                expect(nodeData).toHaveLength(3);
                expect(phantomNodeData).toHaveLength(3);

                for (const [xValue, ratio] of Object.entries(ratios)) {
                    const filtered = nodeData.find((d) => d.xValue === xValue);
                    const unfiltered = phantomNodeData.find((d) => d.xValue === xValue);
                    // clipBBox is the drawn segment; `height` is the whole-stack bbox and is equal for every segment.
                    expect(filtered!.clipBBox!.height / unfiltered!.clipBBox!.height).toBeCloseTo(ratio, 5);
                }
            }

            // The unfiltered segments of one x stack fill the whole normalised bar.
            const stackHeights = [0, 1, 2].map((datumIndex) =>
                Array.from({ length: seriesCount }, (_, seriesIndex) => seriesIndex).reduce(
                    (total, seriesIndex) =>
                        total +
                        getBarSeriesContextNodeData(chart, seriesIndex).phantomNodeData[datumIndex].clipBBox!.height,
                    0
                )
            );
            const fullHeight = Math.max(...stackHeights);
            for (const stackHeight of stackHeights) {
                expect(stackHeight).toBeCloseTo(fullHeight, 5);
            }

            await compare();
        });

        it('normalizedTo: a null filter value produces no NaN geometry', async () => {
            const data = normalizedFilterData.map((d, i) => (i === 1 ? { ...d, aFiltered: null } : d));
            chart = await createChart(normalizedFilterOptions(data));

            const { nodeData, phantomNodeData } = getBarSeriesContextNodeData(chart);
            // The null-filter datum is dropped upstream by the data model, so it contributes no node at all.
            expect(nodeData.map((d) => d.xValue)).toEqual(['Q1', 'Q3']);

            for (const datum of [...nodeData, ...phantomNodeData]) {
                const { x, y, width, height } = datum.clipBBox!;
                for (const value of [x, y, width, height]) {
                    expect(Number.isNaN(value)).toBe(false);
                }
            }

            for (const [xValue, ratio] of Object.entries({ Q1: 200 / 300, Q3: 400 / 800 })) {
                const filtered = nodeData.find((d) => d.xValue === xValue);
                const unfiltered = phantomNodeData.find((d) => d.xValue === xValue);
                expect(filtered!.clipBBox!.height / unfiltered!.clipBBox!.height).toBeCloseTo(ratio, 5);
            }
        });
        it('normalizedTo: a stack mixing filtered and unfiltered series keeps the normalised domain', async () => {
            const options: AgCartesianChartOptions = {
                data: normalizedFilterData,
                series: [
                    withUndocumentedOptions<AgBarSeriesOptions>(
                        { type: 'bar', xKey: 'quarter', yKey: 'a', stacked: true, normalizedTo: 100 },
                        { yFilterKey: 'aFiltered' }
                    ),
                    { type: 'bar', xKey: 'quarter', yKey: 'b', stacked: true, normalizedTo: 100 },
                ],
            };
            chart = await createChart(options);

            const { axes } = deproxy(chart);
            const yAxis = axes.find((a) => a.direction === ChartAxisDirection.Y);
            expect(yAxis!.dataDomain.domain).toEqual([0, 100]);

            const { nodeData, phantomNodeData } = getBarSeriesContextNodeData(chart);
            for (const [xValue, ratio] of Object.entries({ Q1: 200 / 300, Q2: 300 / 500, Q3: 400 / 800 })) {
                const filtered = nodeData.find((d) => d.xValue === xValue);
                const unfiltered = phantomNodeData.find((d) => d.xValue === xValue);
                expect(filtered!.clipBBox!.height / unfiltered!.clipBBox!.height).toBeCloseTo(ratio, 5);
            }
        });
    });

    describe('AG-16933 reverse + bandAlignment', () => {
        it('should maintain reversed domain when processDomains is called multiple times', async () => {
            const options: AgCartesianChartOptions = {
                data: [
                    { category: 'A', value: 1 },
                    { category: 'B', value: 2 },
                    { category: 'C', value: 3 },
                ],
                axes: {
                    x: { type: 'category', position: 'bottom', reverse: true, bandAlignment: 'start' },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
            };
            chart = await createChart(options);

            const chartObj = deproxy(chart);
            const categoryAxis = chartObj.axes.find((a) => a.type === 'category')!;
            expect(categoryAxis.scale.domain).toEqual(['C', 'B', 'A']);

            // Simulate what happens when resize triggers PROCESS_DOMAIN:
            // processDomains() re-calls axis.processData() → axis.setDomains()
            await chartObj.processDomains();

            // Domain must remain reversed after the second processDomains() call
            expect(categoryAxis.dataDomain.domain).toEqual(['C', 'B', 'A']);
        });
    });

    describe('bigint values (AG-16608)', () => {
        const categoryNumberAxes = { x: { type: 'category' as const }, y: { type: 'number' as const } };

        it('renders a plain bar series with out-of-safe-range bigint values', async () => {
            chart = await createChart({
                data: [
                    { x: 'a', y: BIG },
                    { x: 'b', y: BIG * 2n },
                    { x: 'c', y: NEG_BIG },
                ],
                series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                axes: categoryNumberAxes,
            });
            await compare();
        });

        it('renders a grouped bar series with bigint values', async () => {
            chart = await createChart({
                data: [
                    { x: 'a', a: BIG, b: BIG * 2n },
                    { x: 'b', a: BIG * 3n, b: BIG },
                ],
                series: [
                    { type: 'bar', xKey: 'x', yKey: 'a', grouped: true },
                    { type: 'bar', xKey: 'x', yKey: 'b', grouped: true },
                ],
                axes: categoryNumberAxes,
            });
            await compare();
        });

        it('renders a stacked bar series with bigint values', async () => {
            chart = await createChart({
                data: [
                    { x: 'a', a: BIG, b: BIG * 2n },
                    { x: 'b', a: BIG * 3n, b: BIG },
                ],
                series: [
                    { type: 'bar', xKey: 'x', yKey: 'a', stacked: true },
                    { type: 'bar', xKey: 'x', yKey: 'b', stacked: true },
                ],
                axes: categoryNumberAxes,
            });
            await compare();
        });

        it('renders a 100%-stacked bar series with bigint values (normalizedTo degrades to Number)', async () => {
            chart = await createChart({
                data: [
                    { x: 'a', a: BIG, b: BIG * 2n },
                    { x: 'b', a: BIG * 3n, b: BIG },
                ],
                series: [
                    { type: 'bar', xKey: 'x', yKey: 'a', stacked: true, normalizedTo: 100 },
                    { type: 'bar', xKey: 'x', yKey: 'b', stacked: true, normalizedTo: 100 },
                ],
                axes: categoryNumberAxes,
            });
            await compare();
        });

        it('does not throw when a bigint series is stacked with a fractional Number series', async () => {
            // addAccumulated's BigInt() path would throw on a fractional Number; the mixed stack must degrade.
            chart = await createChart({
                data: [
                    { x: 'a', a: 1000n, b: 1.5 },
                    { x: 'b', a: 2000n, b: 2.5 },
                ],
                series: [
                    { type: 'bar', xKey: 'x', yKey: 'a', stacked: true },
                    { type: 'bar', xKey: 'x', yKey: 'b', stacked: true },
                ],
                axes: categoryNumberAxes,
            });
            expect(chart).toBeDefined();
        });
    });

    describe('ISO datetime (AG-16654)', () => {
        it('renders a bar series with ISO-8601 datetime-string x values on a time axis', async () => {
            chart = await createChart({
                data: [
                    { time: '2024-01-15T09:00:00Z', y: 12 },
                    { time: '2024-01-15T10:00:00Z', y: 15 },
                    { time: '2024-01-15T11:00:00Z', y: 11 },
                    { time: '2024-01-15T12:00:00Z', y: 18 },
                ],
                series: [{ type: 'bar', xKey: 'time', yKey: 'y' }],
                // Bars need a banded time axis, so `unit-time` stands in for the continuous `time` type.
                axes: { x: { type: 'unit-time' }, y: { type: 'number' } },
            });
            await compare();
        });
    });

    // Above AGGREGATION_THRESHOLD, a bigint series must render identically to its Number baseline.
    describe('bigint high-volume aggregation invariance (AG-16608)', () => {
        const N = HIGH_VOLUME_COUNT;

        it.each(HIGH_VOLUME_SIGNALS)(
            'renders a %s high-volume bigint bar identically to its Number baseline',
            async (_label, sig) => {
                await expectPixelIdenticalAcrossMagnitude(
                    ctx,
                    createChart,
                    magnitudePair(
                        { series: [{ type: 'bar', xKey: 'x', yKey: 'y' }], axes: STRIPPED_NUMBER_AXES },
                        (toValue) => Array.from({ length: N }, (_, i) => ({ x: i + 1, y: toValue(sig(i)) })),
                        scaleToBigIntFinite
                    )
                );
            }
        );

        it('renders high-volume ISO-string x identically to numeric epoch x on a time axis', async () => {
            await expectPixelIdenticalAcrossMagnitude(
                ctx,
                createChart,
                isoEpochPair({ series: [{ type: 'bar', xKey: 'x', yKey: 'y' }], axes: STRIPPED_TIME_AXES }, N)
            );
        });
    });

    describe('bigint magnitude invariance (AG-16608)', () => {
        const single = (ys: number[]) => (toValue: (v: number) => number | bigint) =>
            ys.map((y, i) => ({ x: i + 1, y: toValue(y) }));
        const paired = (rows: Array<[number, number]>) => (toValue: (v: number) => number | bigint) =>
            rows.map(([a, b], i) => ({ x: i + 1, a: toValue(a), b: toValue(b) }));

        it('positions a non-stacked bar series identically when scaled beyond Number.MAX_VALUE', async () => {
            await expectPixelIdenticalAcrossMagnitude(
                ctx,
                createChart,
                magnitudePair(
                    { series: [{ type: 'bar', xKey: 'x', yKey: 'y' }], axes: STRIPPED_NUMBER_AXES },
                    single([3, 4, 5])
                )
            );
        });

        it('positions a straddling-zero bar series identically when scaled beyond Number.MAX_VALUE', async () => {
            await expectPixelIdenticalAcrossMagnitude(
                ctx,
                createChart,
                magnitudePair(
                    { series: [{ type: 'bar', xKey: 'x', yKey: 'y' }], axes: STRIPPED_NUMBER_AXES },
                    single([-3, 4, -5])
                )
            );
        });

        it('positions a grouped bar series identically when scaled beyond Number.MAX_VALUE', async () => {
            await expectPixelIdenticalAcrossMagnitude(
                ctx,
                createChart,
                magnitudePair(
                    {
                        series: [
                            { type: 'bar', xKey: 'x', yKey: 'a', grouped: true },
                            { type: 'bar', xKey: 'x', yKey: 'b', grouped: true },
                        ],
                        axes: STRIPPED_NUMBER_AXES,
                    },
                    paired([
                        [1, 2],
                        [2, 2],
                        [2, 3],
                    ])
                )
            );
        });

        it('positions a stacked bar series identically when scaled beyond Number.MAX_VALUE', async () => {
            await expectPixelIdenticalAcrossMagnitude(
                ctx,
                createChart,
                magnitudePair(
                    {
                        series: [
                            { type: 'bar', xKey: 'x', yKey: 'a', stacked: true },
                            { type: 'bar', xKey: 'x', yKey: 'b', stacked: true },
                        ],
                        axes: STRIPPED_NUMBER_AXES,
                    },
                    paired([
                        [1, 2],
                        [2, 2],
                        [2, 3],
                    ])
                )
            );
        });
    });

    describe('object-valued category data', () => {
        it('should resolve object-valued category data without a data-type warning', async () => {
            const category = (label: string) => ({ id: label, label, toString: () => label });
            chart = await createChart({
                data: [
                    { x: category('A'), y: 10 },
                    { x: category('B'), y: 20 },
                    { x: category('C'), y: 15 },
                ],
                series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
            });

            expectWarningsCalls().toEqual([]);
        });
    });

    // The crosshair label reads `cumulativeValueExact` to keep full bigint precision; the narrowed
    // `cumulativeValue` is float64-rounded and used only for geometry/error-bar maths.
    describe('bigint cumulativeValueExact', () => {
        it('should retain the exact bigint plotted value alongside the narrowed cumulativeValue', async () => {
            const options: AgChartOptions = {
                data: [
                    { x: 'A', y: BIG },
                    { x: 'B', y: BIG + 2n },
                ],
                series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
            };
            chart = await createChart(options);

            const { nodeData } = getBarSeriesContextNodeData(chart);

            expect(nodeData).toHaveLength(2);
            expect(nodeData[0].cumulativeValueExact).toBe(BIG);
            // Geometry value narrows to float64, losing the final digit.
            expect(nodeData[0].cumulativeValue).toBe(Number(BIG));
            expect(BigInt(nodeData[0].cumulativeValue)).not.toBe(BIG);
        });
    });

    describe('getLabelObstacles', () => {
        it('contributes a shape rect obstacle per bar', async () => {
            const options: AgChartOptions = {
                data: [
                    { x: 'A', y: 3 },
                    { x: 'B', y: 5 },
                ],
                series: [{ id: 'bars', type: 'bar', xKey: 'x', yKey: 'y' }],
            };
            chart = await createChart(options);

            const { nodeData } = getBarSeriesContextNodeData(chart);
            const obstacles = getSeriesLabelObstacles(chart);

            expect(nodeData).toHaveLength(2);
            expect(obstacles).toEqual(
                nodeData.map(({ x, y, width, height, datumIndex }) => ({
                    kind: 'rect',
                    box: { x, y, width, height },
                    category: 'shape',
                    sourceId: 'bars',
                    entityIndex: datumIndex,
                }))
            );
        });
    });

    // A per-side `label.padding` object must offset a bar label by the facing-side padding exactly as an
    // equivalent scalar does. Mixed positive/negative data exercises the facing-side flip.
    describe('per-side padding offset', () => {
        const paddingData = [
            { cat: 'A', value: 60 },
            { cat: 'B', value: -40 },
            { cat: 'C', value: 70 },
        ];

        const visibleLabelPositions = async (
            padding: Padding,
            placement: 'outside-end' | 'outside-start',
            direction: 'vertical' | 'horizontal'
        ) => {
            const vertical = direction === 'vertical';
            const options: AgCartesianChartOptions = {
                data: paddingData,
                legend: { enabled: false },
                axes: {
                    x: { type: 'category', position: vertical ? 'bottom' : 'left' },
                    y: { type: 'number', position: vertical ? 'left' : 'bottom' },
                },
                series: [
                    {
                        type: 'bar',
                        direction,
                        xKey: 'cat',
                        yKey: 'value',
                        label: { enabled: true, placement, fill: '#eeeeee', padding, collision: { alwaysShow: true } },
                    },
                ],
            };
            chart = await createChart(options);
            const nodes = getVisibleLabelTextNodes(chart);
            expect(nodes.length).toBe(paddingData.length);
            return nodes.map((node) => ({ x: node.x, y: node.y }));
        };

        const expectPerSideMatchesScalar = async (
            placement: 'outside-end' | 'outside-start',
            direction: 'vertical' | 'horizontal',
            perSidePadding: Padding
        ) => {
            const scalar = await visibleLabelPositions(10, placement, direction);
            chart.destroy();
            const perSide = await visibleLabelPositions(perSidePadding, placement, direction);
            const axis = direction === 'vertical' ? 'y' : 'x';
            for (let i = 0; i < perSide.length; i++) {
                expect(perSide[i][axis]).toBeCloseTo(scalar[i][axis]);
            }
        };

        it('offsets vertical outside-end labels by the facing padding, matching scalar padding', async () => {
            await expectPerSideMatchesScalar('outside-end', 'vertical', { top: 10, bottom: 10, left: 0, right: 0 });
        });

        it('offsets vertical outside-start labels by the facing padding, matching scalar padding', async () => {
            await expectPerSideMatchesScalar('outside-start', 'vertical', { top: 10, bottom: 10, left: 0, right: 0 });
        });

        it('offsets horizontal outside-end labels by the facing padding, matching scalar padding', async () => {
            await expectPerSideMatchesScalar('outside-end', 'horizontal', { top: 0, bottom: 0, left: 10, right: 10 });
        });

        // A rotated label's box turns a quarter-turn about its own centre, so per-side padding must not move the
        // box: constant along-axis gap from the bar, box still centred cross-axis.
        const rotatedLabelGeometry = async (padding: Padding, fit: { truncate?: boolean; wrapping?: 'on-space' }) => {
            const options: AgCartesianChartOptions = {
                data: [{ cat: 'A', value: 60 }],
                legend: { enabled: false },
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    // Headroom keeps the label inside the series area, where a hideable fitted label must fit.
                    y: { type: 'number', position: 'left', max: 100 },
                },
                series: [
                    {
                        type: 'bar',
                        direction: 'vertical',
                        xKey: 'cat',
                        yKey: 'value',
                        label: {
                            enabled: true,
                            placement: 'outside-end',
                            fill: '#eeeeee',
                            padding,
                            orientation: 'vertical',
                            collision: { alwaysShow: true },
                            ...fit,
                        },
                    },
                ],
            };
            chart = await createChart(options);
            const [node] = getVisibleLabelTextNodes(chart);
            expect(node, 'label drawn').toBeDefined();
            const bar = getBarSeriesContextNodeData(chart).nodeData[0];
            const box = node.getTextMeasureBBox();
            // Box rotates about its centre; at ±90° its bar-facing (vertical) extent is the box width.
            const boxBottom = box.y + box.height / 2 + Math.abs(box.width / 2);
            return { clearance: bar.y - boxBottom, boxOffset: box.x + box.width / 2 - (bar.x + bar.width / 2) };
        };

        it.each([
            ['without fit options', {}],
            ['with truncate', { truncate: true }],
            ['with wrapping', { wrapping: 'on-space' as const }],
        ])(
            'keeps a rotated outside-end label clear of and centred on the bar for any per-side padding %s',
            async (_name, fit) => {
                const scalar = await rotatedLabelGeometry(10, fit);
                chart.destroy();
                const wideLeft = await rotatedLabelGeometry({ top: 0, bottom: 0, left: 50, right: 10 }, fit);
                chart.destroy();
                const wideRight = await rotatedLabelGeometry({ top: 0, bottom: 0, left: 10, right: 50 }, fit);
                chart.destroy();
                const tallAsym = await rotatedLabelGeometry({ top: 40, bottom: 4, left: 50, right: 10 }, fit);
                for (const variant of [scalar, wideLeft, wideRight, tallAsym]) {
                    // Clear of the bar by the same gap as scalar padding...
                    expect(variant.clearance).toBeCloseTo(scalar.clearance, 0);
                    // ...and the box stays centred on the bar regardless of padding distribution.
                    expect(variant.boxOffset).toBeCloseTo(0, 0);
                }
            }
        );

        // The drawn box is what reads as the label, so asymmetric padding must centre the box, not the glyph.
        const boxCentreOffsets = async (
            direction: 'vertical' | 'horizontal',
            placement: AgBarSeriesLabelPlacement,
            orientation: 'horizontal' | 'vertical',
            fit: { truncate?: boolean }
        ) => {
            chart = await createChart({
                data: [{ cat: 'A', value: 60 }],
                legend: { enabled: false },
                axes: {
                    x: { type: 'category', position: direction === 'vertical' ? 'bottom' : 'left' },
                    // Room on both sides of the bar keeps outside labels inside the series area.
                    y: { type: 'number', position: direction === 'vertical' ? 'left' : 'bottom', min: -100, max: 160 },
                },
                series: [
                    {
                        type: 'bar',
                        direction,
                        xKey: 'cat',
                        yKey: 'value',
                        label: {
                            enabled: true,
                            placement,
                            orientation,
                            fill: 'khaki',
                            padding: { top: 30, bottom: 4, left: 40, right: 6 },
                            ...fit,
                        },
                    },
                ],
            } satisfies AgCartesianChartOptions);
            const [node] = getVisibleLabelTextNodes(chart);
            expect(node, 'label drawn').toBeDefined();
            const bar = getBarSeriesContextNodeData(chart).nodeData[0];
            // Rotation pivots about the box centre, so the untransformed box centre is the rendered one.
            const box = node.getTextMeasureBBox();
            const dx = box.x + box.width / 2 - (bar.x + bar.width / 2);
            const dy = box.y + box.height / 2 - (bar.y + bar.height / 2);
            return direction === 'vertical' ? { cross: dx, value: dy } : { cross: dy, value: dx };
        };

        const CENTRED_PLACEMENTS: AgBarSeriesLabelPlacement[] = [
            'inside-start',
            'inside-center',
            'inside-end',
            'outside-start',
            'outside-end',
        ];
        it.each(
            (['vertical', 'horizontal'] as const).flatMap((direction) =>
                CENTRED_PLACEMENTS.flatMap((placement) =>
                    (['horizontal', 'vertical'] as const).flatMap((orientation) =>
                        [{}, { truncate: true }].map((fit) => [direction, placement, orientation, fit] as const)
                    )
                )
            )
        )(
            'centres an asymmetrically padded label box on a %s bar (%s, %s text, fit %o)',
            async (direction, placement, orientation, fit) => {
                const { cross, value } = await boxCentreOffsets(direction, placement, orientation, fit);
                expect(cross).toBeCloseTo(0, 0);
                if (placement === 'inside-center') expect(value).toBeCloseTo(0, 0);
            }
        );
    });
    describe('AG-14101 ArrowDown into a series with a missing datum', () => {
        function twoSeriesOptions(data: Array<{ x: number; y1: number; y2?: number }>): AgCartesianChartOptions {
            return {
                data,
                animation: { enabled: false },
                tooltip: { mode: 'shared' },
                series: [
                    { id: 'y1', type: 'bar', xKey: 'x', yKey: 'y1' },
                    { id: 'y2', type: 'bar', xKey: 'x', yKey: 'y2' },
                ],
            };
        }

        function getBarCentre(seriesIndex: number, datumIndex: number) {
            const series = new Caster(deproxy(chart))
                .accessProperty('series')
                .accessProperty(`${seriesIndex}`)
                .cast(BarSeries).value;
            const node = series.getNodeData()?.find((datum) => datum.datumIndex === datumIndex);
            expect(node).toBeDefined();
            return Transformable.toCanvasPoint(
                series.contentGroup,
                node!.x + node!.width / 2,
                node!.y + node!.height / 2
            );
        }

        function getActiveItem() {
            return chart.getState().active?.activeItem;
        }

        describe('missing middle datum', () => {
            beforeEach(async () => {
                chart = await createChart(
                    twoSeriesOptions([
                        { x: 0, y1: 10, y2: 12 },
                        { x: 1, y1: 11 }, // y2 missing
                        { x: 3, y1: 12, y2: 16 },
                        { x: 4, y1: 13, y2: 18 },
                    ])
                );
            });

            it('ArrowDown from y1 x:1 focuses y2 x:0', async () => {
                await tabIntoChart(chart);
                expect(focusIndicatorContainsCanvasPoint(chart, getBarCentre(0, 0))).toBe(true);
                // Tabbing in does not activate an item, so there is no `activeItem` to check yet.
                expect(getSwapChainText()).toBe('0; y1; 10; y2; 12');

                await pressKey(chart, 'ArrowRight');
                expect(focusIndicatorContainsCanvasPoint(chart, getBarCentre(0, 1))).toBe(true);
                expect(getActiveItem()).toEqual({ type: 'series-node', seriesId: 'y1', itemId: 1 });
                expect(getSwapChainText()).toBe('1; y1; 11');

                await pressKey(chart, 'ArrowDown');
                expect(focusIndicatorContainsCanvasPoint(chart, getBarCentre(1, 0))).toBe(true);
                expect(getActiveItem()).toEqual({ type: 'series-node', seriesId: 'y2', itemId: 0 });
                expect(getSwapChainText()).toBe('0; y1; 10; y2; 12');
            });
        });

        describe('missing first datum', () => {
            beforeEach(async () => {
                chart = await createChart(
                    twoSeriesOptions([
                        { x: 0, y1: 10 }, // y2 missing
                        { x: 1, y1: 11, y2: 14 },
                        { x: 3, y1: 12, y2: 16 },
                        { x: 4, y1: 13, y2: 18 },
                    ])
                );
            });

            it('ArrowDown from y1 x:0 focuses y2 x:1', async () => {
                await tabIntoChart(chart);
                expect(focusIndicatorContainsCanvasPoint(chart, getBarCentre(0, 0))).toBe(true);
                // Tabbing in does not activate an item, so there is no `activeItem` to check yet.
                expect(getSwapChainText()).toBe('0; y1; 10');

                await pressKey(chart, 'ArrowDown');
                expect(focusIndicatorContainsCanvasPoint(chart, getBarCentre(1, 1))).toBe(true);
                expect(getActiveItem()).toEqual({ type: 'series-node', seriesId: 'y2', itemId: 1 });
                expect(getSwapChainText()).toBe('1; y1; 11; y2; 14');
            });
        });

        describe('missing last datum', () => {
            beforeEach(async () => {
                chart = await createChart(
                    twoSeriesOptions([
                        { x: 0, y1: 10, y2: 12 },
                        { x: 1, y1: 11, y2: 14 },
                        { x: 3, y1: 12, y2: 16 },
                        { x: 4, y1: 13 }, // y2 missing
                    ])
                );
            });

            it('ArrowDown from y1 x:4 focuses y2 x:3', async () => {
                await tabIntoChart(chart);
                expect(focusIndicatorContainsCanvasPoint(chart, getBarCentre(0, 0))).toBe(true);
                // Tabbing in does not activate an item, so there is no `activeItem` to check yet.
                expect(getSwapChainText()).toBe('0; y1; 10; y2; 12');

                await pressKey(chart, 'ArrowRight');
                await pressKey(chart, 'ArrowRight');
                await pressKey(chart, 'ArrowRight');
                expect(focusIndicatorContainsCanvasPoint(chart, getBarCentre(0, 3))).toBe(true);
                expect(getActiveItem()).toEqual({ type: 'series-node', seriesId: 'y1', itemId: 3 });
                expect(getSwapChainText()).toBe('4; y1; 13');

                await pressKey(chart, 'ArrowDown');
                expect(focusIndicatorContainsCanvasPoint(chart, getBarCentre(1, 2))).toBe(true);
                expect(getActiveItem()).toEqual({ type: 'series-node', seriesId: 'y2', itemId: 2 });
                expect(getSwapChainText()).toBe('3; y1; 12; y2; 16');
            });
        });
    });
    describe('AG-18978 missing value', () => {
        const QUARTERS = [`Q1'18`, `Q2'18`, `Q3'18`, `Q4'18`];

        it('should draw the other categories and leave a gap for a row without the yKey property', async () => {
            const data = QUARTERS.map((quarter, index) => ({ quarter, iphone: 140 + index, ipad: 14 + index }));
            delete (data[3] as Partial<(typeof data)[number]>).ipad;
            chart = await createChart({
                data,
                series: ['iphone', 'ipad'].map((yKey) => ({ type: 'bar' as const, xKey: 'quarter', yKey })),
            });

            const { nodeData } = getBarSeriesContextNodeData(chart, 1);
            expect(nodeData.map((nodeDatum) => nodeDatum.xValue)).toEqual(QUARTERS.slice(0, 3));
        });
    });
});

// Bespoke: width, height and overrideDevicePixelRatio are set after preparation, which `createChart` would overwrite.
describe('BarSeries category/gridline pixel alignment', () => {
    setupMockCanvas();

    let chart: AgChartInstance | undefined;

    afterEach(() => {
        chart?.destroy();
        chart = undefined;
    });

    const CATEGORIES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    const DATA = CATEGORIES.map((c, i) => ({ cat: c, value: 40 + i * 7 }));
    const DPRS = [1, 1.75, 2, 2.5];
    const WIDTHS = [300, 641, 799, 1000];
    // `undefined` = band-filling width; `9` = a fixed odd-pixel width, which exposes the device-pixel
    // snap divergence a band-filling (often even) width can mask.
    const BAR_WIDTHS: Array<number | undefined> = [undefined, 9];

    for (const dpr of DPRS) {
        for (const width of WIDTHS) {
            for (const barWidth of BAR_WIDTHS) {
                it(`every bar renders on a gridline (dpr ${dpr}, width ${width}, bar ${barWidth ?? 'auto'})`, async () => {
                    const options = prepareTestOptions<AgCartesianChartOptions>({
                        data: DATA,
                        series: [
                            {
                                type: 'bar',
                                xKey: 'cat',
                                yKey: 'value',
                                ...(barWidth == null ? {} : { width: barWidth }),
                            },
                        ],
                        axes: CATEGORY_CENTRE_GRIDLINE_AXES,
                    });
                    // The device pixel ratio override is a test hook the public options do not declare.
                    Object.assign(options, { width, height: 400, overrideDevicePixelRatio: dpr });

                    chart = AgCharts.create(options);
                    await waitForChartStability(chart);

                    expectBarCentresOnCategoryGridlines(chart, CATEGORIES.length);
                    expectBarCentresRenderedOnCategoryGridlines(chart, dpr, CATEGORIES.length);
                });
            }
        }
    }
});

describe('BarSeries redraw with identical data', () => {
    const ctx = setupMockCanvas();

    let chart: AgChartInstance | undefined;

    afterEach(() => {
        chart?.destroy();
        chart = undefined;
    });

    const makeData = (count: number) =>
        Array.from({ length: count }, (_, i) => ({
            cat: `C${i}`,
            value: i % 3 === 0 ? -(5 + (i % 17)) : 10 + (i % 17),
        }));

    const createBarChart = async (
        count: number,
        {
            width = 800,
            dpr = 2,
            ...series
        }: { width?: number; dpr?: number; crisp?: boolean; direction?: 'horizontal' } = {}
    ) => {
        const horizontal = series.direction === 'horizontal';
        const options: any = prepareTestOptions({
            data: makeData(count),
            animation: { enabled: false },
            series: [{ type: 'bar', xKey: 'cat', yKey: 'value', ...series }],
            legend: { enabled: false },
            axes: {
                x: { type: 'category', position: horizontal ? 'left' : 'bottom' },
                y: { type: 'number', position: horizontal ? 'bottom' : 'left' },
            },
        });
        options.overrideDevicePixelRatio = dpr;
        options.width = width;
        options.height = 600;

        chart = AgCharts.create(options);
        await waitForChartStability(chart);
        return chart;
    };

    const getNodeDataXs = (c: AgChartInstance) =>
        ((getSeriesAggregationInternals(c).contextNodeData?.nodeData ?? []) as ReadonlyArray<{ x: number }>)
            .map((d) => d.x)
            .sort((a, b) => a - b);

    const getRectXs = (c: AgChartInstance) =>
        [...createSceneGeometrySampler(c)()]
            .filter(([key]) => key.startsWith('series[0]/rect'))
            .map(([, { x }]) => x)
            .sort((a, b) => a - b);

    const NON_CRISP = [
        { name: '50 bars, crisp: false', count: 50, options: { crisp: false } },
        { name: '500 bars, crisp auto', count: 500, options: { width: 1600 } },
        { name: '50 horizontal bars, crisp: false', count: 50, options: { crisp: false, direction: 'horizontal' } },
    ] as const;

    for (const { name, count, options } of NON_CRISP) {
        it(`changes no pixels or node geometry for non-crisp bars (${name})`, async () => {
            const c = await createBarChart(count, options);

            await expectRedrawWithSameDataIsStable(c, ctx, makeData(count), { crisp: false });
        });
    }

    // Crisp bars at dpr 2 change pixels on redraw (a separate known gap), so these controls run at dpr 1.
    for (const { name, count, options } of [
        { name: '50 bars, crisp: true, dpr 1', count: 50, options: { crisp: true, dpr: 1 } },
        { name: '5 wide bars, crisp auto, dpr 1', count: 5, options: { dpr: 1 } },
    ]) {
        it(`changes no pixels for crisp bars (${name})`, async () => {
            const c = await createBarChart(count, options);

            await expectRedrawWithSameDataIsStable(c, ctx, makeData(count), { crisp: true });
        });
    }

    it('draws non-crisp bars at their exact x on the first frame', async () => {
        const c = await createBarChart(50, { crisp: false });
        const expected = getNodeDataXs(c);
        expect(expected.some((x) => Math.abs(x * 2 - Math.round(x * 2)) > 1e-3)).toBe(true);

        const actual = getRectXs(c);
        expect(actual).toHaveLength(expected.length);
        for (const [i, x] of actual.entries()) {
            expect(x).toBeCloseTo(expected[i], 6);
        }
    });

    it('still snaps crisp bars on the first frame', async () => {
        const c = await createBarChart(50, { crisp: true });
        const expected = getNodeDataXs(c);

        const actual = getRectXs(c);
        expect(actual).toHaveLength(expected.length);
        expect(actual.some((x, i) => Math.abs(x - expected[i]) > 1e-3)).toBe(true);
    });
});

describe('BarSeries dense bars on a time axis', () => {
    const DPR = 2;
    setupMockCanvas({ width: 800 * DPR, height: 600 * DPR });

    let chart: AgChartInstance | undefined;

    afterEach(() => {
        chart?.destroy();
        chart = undefined;
    });

    it('renders with no gap columns between neighbouring bars', async () => {
        const BAR_COLOUR = [37, 99, 235, 255];
        const isBar = (pixel: number[]) => pixelMatches(pixel, BAR_COLOUR);
        const HALF_HOUR = 30 * 60 * 1000;
        const options: AgCartesianChartOptions = {
            data: Array.from({ length: 336 }, (_, index) => ({
                time: new Date(Date.UTC(2026, 9, 23) + index * HALF_HOUR),
                count: 40 + ((index * 7) % 20),
            })),
            series: [{ type: 'bar', xKey: 'time', yKey: 'count', fill: '#2563eb', strokeWidth: 0 }],
            axes: { x: { type: 'time' }, y: { type: 'number' } },
            animation: { enabled: false },
        };
        chart = await createChart(withUndocumentedChartOptions(options, { overrideDevicePixelRatio: DPR }));

        const { seriesRect } = deproxy(chart);
        expect(seriesRect).toBeDefined();
        const rowY = (seriesRect!.y + seriesRect!.height * 0.95) * DPR;
        const row = Array.from({ length: Math.round(seriesRect!.width * DPR) }, (_, index) =>
            chartPixelAt(chart!, seriesRect!.x * DPR + index, rowY)
        );
        const barSpan = row.slice(row.findIndex(isBar), row.findLastIndex(isBar) + 1);
        expect(barSpan.length).toBeGreaterThan(seriesRect!.width);
        expect(barSpan.filter((pixel) => !isBar(pixel))).toHaveLength(0);
    });
});

describe('BarSeries stacked stroke wider than the visible segment', () => {
    const ctx = setupMockCanvas();

    let chart: AgChartInstance | undefined;

    afterEach(() => {
        chart?.destroy();
        chart = undefined;
    });

    const STROKE = [255, 0, 0, 255];
    const GLOW = [0, 255, 0, 255];

    const thinTopSegments = (top: object): AgCartesianChartOptions => ({
        data: [
            { q: 'Q1', a: 42, b: 3 },
            { q: 'Q2', a: 35, b: 4 },
        ],
        series: [
            { type: 'bar', xKey: 'q', yKey: 'a', stacked: true, fill: 'blue', strokeWidth: 0 },
            { type: 'bar', xKey: 'q', yKey: 'b', stacked: true, fill: 'green', stroke: 'red', ...top },
        ],
        axes: { x: { type: 'category' }, y: { type: 'number', max: 90 } },
        animation: { enabled: false },
    });

    it.each([
        { name: 'wider than the segment', strokeWidth: 30 },
        { name: 'wider than the bar', strokeWidth: 1000 },
    ])('fills only the visible rounded segment with a stroke $name', async ({ strokeWidth }) => {
        chart = await createChart(thinTopSegments({ strokeWidth, cornerRadius: 10 }));

        const { seriesRect } = deproxy(chart);
        const { nodeData } = getBarSeriesContextNodeData(chart, 1);
        expect(nodeData).toHaveLength(2);
        for (const { clipBBox } of nodeData) {
            const { x, y, width, height } = clipBBox!;
            const left = seriesRect!.x + x;
            const top = seriesRect!.y + y;
            expect(pixelMatches(chartPixelAt(chart, left + width / 2, top + height / 2), STROKE)).toBe(true);
            expect(pixelMatches(chartPixelAt(chart, left + width / 2, top + height + 3), STROKE)).toBe(false);
            expect(pixelMatches(chartPixelAt(chart, left + 1, top + 1), STROKE)).toBe(false);
        }
    });

    it('casts the glow of a segment drawn by its stroke alone from its rounded visible area', async () => {
        const options = (cornerRadius: number) =>
            thinTopSegments({ strokeWidth: 30, cornerRadius, glow: { ...HARD_GLOW, fill: '#00ff00', spread: 8 } });
        chart = await createChart(options(10));
        const roundedGlow = countChartPixels(chart, GLOW);

        await chart.update(prepareTestOptions(options(0)));
        await waitForChartStability(chart);
        const squareGlow = countChartPixels(chart, GLOW);

        expect(roundedGlow).toBeGreaterThan(0);
        expect(roundedGlow).toBeLessThan(squareGlow);
    });

    it('draws only the visible part of each segment when its stroke is wider than the segment or the bar', async () => {
        const groups = [30, 100, 120].map((strokeWidth) =>
            [
                { yKey: 'hardware', fill: 'steelblue' },
                { yKey: 'services', fill: 'orange', stroke: 'red', strokeWidth },
                { yKey: 'software', fill: 'seagreen' },
            ].map((series) => ({
                type: 'bar' as const,
                xKey: 'quarter',
                stacked: true,
                stackGroup: `${strokeWidth}`,
                ...series,
            }))
        );
        chart = await createChart({
            data: [
                { quarter: 'Q2', hardware: 35, software: 31, services: 9 },
                { quarter: 'Q3', hardware: 29, software: 33, services: 2 },
            ],
            series: groups.flat(),
            legend: { enabled: false },
            axes: { x: { type: 'category' }, y: { type: 'number', max: 90 } },
            animation: { enabled: false },
        });

        await compareImageSnapshot(chart, ctx);
    });
});

describeSeriesConformance(COMMUNITY_SERIES_FIXTURES.bar, AgCharts);
