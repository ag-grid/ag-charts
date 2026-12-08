import { afterEach, describe, expect, it } from 'vitest';

import { BBox, mapValues } from 'ag-charts-core';
import type {
    AgBaseChartOptions,
    AgCartesianAxisType,
    AgCartesianChartOptions,
    AgPolarChartOptions,
} from 'ag-charts-types';

import { getAxisLabelNodes, getAxisLabelSource, getAxisLabelTexts, getAxisLayoutState } from '../test/axisAccessors';
import { EXAMPLE_GRID_LINE, applyRotationWithoutCollisionAvoidance, mixinDerivedCases } from '../test/axisTestCases';
import {
    DATA_GROUPED_MULTIPLE_NULLS,
    DATA_GROUPED_NULL_FIRST_LEVEL,
    DATA_GROUPED_NULL_LAST_LEVEL,
    DATA_GROUPED_NULL_MIDDLE_LEVEL,
    DATA_GROUPED_NULL_VS_STRING_NULL,
} from '../test/data';
import * as examples from '../test/examples';
import * as axesExamples from '../test/examples-axes';
import type { ChartOrProxy, SceneGeometrySample } from '../test/utils';
import {
    cartesianChartAssertions,
    compareImageSnapshot,
    createChart,
    createSceneGeometrySampler,
    deproxy,
    prepareTestOptions,
    repeat,
    setupMockCanvas,
    setupMockConsole,
    waitForChartStability,
} from '../test/utils';

function disableLabelsDepth0<T extends AgCartesianChartOptions | AgPolarChartOptions>(opts: T): T {
    return {
        ...opts,
        axes: mapValues(opts.axes ?? {}, (axis) =>
            axis.type === 'grouped-category'
                ? {
                      ...axis,
                      depthOptions: axis.depthOptions?.map((depthOpts, i) =>
                          i === 0 ? { ...depthOpts, label: { enabled: false } } : depthOpts
                      ),
                  }
                : axis
        ),
    };
}

function applyGridLineStyle<T extends AgCartesianChartOptions>(opts: T): T {
    return {
        ...opts,
        axes:
            mapValues(opts.axes ?? {}, (axis) =>
                axis.type === 'grouped-category'
                    ? {
                          ...axis,
                          gridLine: EXAMPLE_GRID_LINE,
                      }
                    : axis
            ) ?? undefined,
    };
}

type TestCase<T extends AgBaseChartOptions = AgCartesianChartOptions> = {
    options: T;
    assertions: (chart: ChartOrProxy) => Promise<void> | void;
    extraScreenshotActions?: (chart: ChartOrProxy) => Promise<void>;
    compare?: AgCartesianAxisType[];
};

const EXAMPLES: Record<string, TestCase> = {
    ...mixinDerivedCases<TestCase>(
        {
            GROUPED_CATEGORY_AXIS: {
                options: axesExamples.GROUPED_CATEGORY_AXIS_EXAMPLE,
                assertions: cartesianChartAssertions({
                    axisTypes: { x: 'grouped-category', y: 'number' },
                    seriesTypes: ['bar'],
                }),
                compare: ['grouped-category'],
            },
            INTEGRATED_CHARTS_GROUPED_CATEGORY_AXIS_EXAMPLE: {
                options: examples.INTEGRATED_CHARTS_GROUPED_CATEGORY_AXIS_EXAMPLE,
                assertions: cartesianChartAssertions({
                    axisTypes: { x: 'grouped-category', y: 'number' },
                    seriesTypes: repeat('bar', 3),
                }),
                compare: ['grouped-category'],
            },
            GROUPED_CATEGORY_AXIS_DEPTH_OPTIONS_EXAMPLE: {
                options: examples.GROUPED_CATEGORY_CHART_EXAMPLE,
                assertions: cartesianChartAssertions({
                    axisTypes: { x: 'grouped-category', y: 'number' },
                    seriesTypes: repeat('bar', 3),
                }),
                compare: ['grouped-category'],
            },
            GROUPED_CATEGORY_AXIS_DEPTH_OPTIONS_EXAMPLE_LABELS_DISABLED: {
                options: disableLabelsDepth0(examples.GROUPED_CATEGORY_CHART_EXAMPLE),
                assertions: cartesianChartAssertions({
                    axisTypes: { x: 'grouped-category', y: 'number' },
                    seriesTypes: repeat('bar', 3),
                }),
                compare: ['grouped-category'],
            },
            GROUPED_CATEGORY_AXIS_WITH_CROSSLINES: {
                options: axesExamples.GROUPED_CATEGORY_AXIS_EXAMPLE_WITH_CROSSLINES,
                assertions: cartesianChartAssertions({
                    axisTypes: { x: 'grouped-category', y: 'number' },
                    seriesTypes: ['bar'],
                }),
                compare: ['grouped-category'],
            },
        },
        applyRotationWithoutCollisionAvoidance
    ),
    INTEGRATED_CHARTS_OVERLAPPING_GROUPED_CATEGORY_AXIS_EXAMPLE: {
        options: examples.INTEGRATED_CHARTS_OVERLAPPING_GROUPED_CATEGORY_AXIS_EXAMPLE,
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'grouped-category', y: 'number' },
            seriesTypes: repeat('bar', 21),
        }),
        compare: ['grouped-category'],
    },
    GROUPED_CATEGORY_AXIS_FILLS: {
        options: applyGridLineStyle(axesExamples.GROUPED_CATEGORY_AXIS_EXAMPLE),
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'grouped-category', y: 'number' },
            seriesTypes: ['bar'],
        }),
        compare: ['grouped-category'],
    },
};

const EXAMPLES_CLIPPING: Record<string, TestCase> = {
    ...mixinDerivedCases<TestCase>(
        {
            GROUPED_CATEGORY_AXIS_GRIDLINE_TICKLINE_CLIPPING: {
                options: axesExamples.GROUPED_CATEGORY_AXIS_GRIDLINE_TICKLINE_CLIPPING,
                assertions: cartesianChartAssertions({
                    axisTypes: { x: 'grouped-category', y: 'number' },
                    seriesTypes: ['bar'],
                }),
                compare: ['grouped-category'],
            },
        },
        applyRotationWithoutCollisionAvoidance
    ),
};

describe('Grouped Category Axis Examples', () => {
    setupMockConsole();

    let chart: ChartOrProxy;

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

    for (const [exampleName, example] of Object.entries(EXAMPLES)) {
        it(`for ${exampleName} it should create chart instance as expected`, async () => {
            chart = await createChart(example.options);
            await example.assertions(chart);
        });

        it(`for ${exampleName} it should render to canvas as expected`, async () => {
            chart = await createChart(example.options);
            await compareImageSnapshot(chart, ctx);
        });
    }

    describe('grid and tick line clipping cases', () => {
        for (const [exampleName, example] of Object.entries(EXAMPLES_CLIPPING)) {
            it(`for ${exampleName} it should create chart instance as expected`, async () => {
                chart = await createChart(example.options);
                await example.assertions(chart);
            });

            it(`for ${exampleName} it should render to canvas as expected`, async () => {
                chart = await createChart(example.options);
                await compare();

                if (example.extraScreenshotActions) {
                    await example.extraScreenshotActions(chart);
                    await compare();
                }
            });
        }
    });

    describe('axis label obstacles', () => {
        it('contributes its drawn labels and invalidates them on update', async () => {
            chart = await createChart({ ...axesExamples.GROUPED_CATEGORY_AXIS_EXAMPLE });
            const labelSource = getAxisLabelSource(chart, 'bottom');
            const obstacles = labelSource.getLabelObstacles(BBox.zero);
            expect(obstacles.length).toBeGreaterThan(0);
            expect(obstacles.length).toBe(getAxisLabelNodes(chart, 'bottom', { visibleOnly: false }).length);

            const version = labelSource.nodeDataVersion;
            await deproxy(chart).publicApi!.update(
                prepareTestOptions({ ...axesExamples.GROUPED_CATEGORY_AXIS_EXAMPLE, width: 700 })
            );
            await waitForChartStability(chart);
            expect(labelSource.nodeDataVersion).toBeGreaterThan(version);
        });
    });

    describe('when toggling all series off', () => {
        it('should render correctly', async () => {
            const options = { ...axesExamples.GROUPED_CATEGORY_AXIS_EXAMPLE };
            chart = await createChart(options);

            await chart.updateDelta({ series: options.series?.map((s) => ({ ...s, visible: false })) });
            await compare();
        });
    });

    describe('AG-15223', () => {
        it('handles lazy data', async () => {
            const options: AgCartesianChartOptions = {
                axes: {
                    x: {
                        type: 'time',
                        position: 'bottom',
                    },
                    y: {
                        type: 'grouped-category',
                        position: 'left',
                    },
                },
                series: [
                    {
                        type: 'scatter',
                        xKey: 'actualStartDateMs',
                        yKey: 'dataGroup',
                    },
                ],
            };
            chart = await createChart(options);

            const data = [
                { dataGroup: ['PGM1', 'IR'], actualStartDateMs: 1658289600000 },
                { dataGroup: ['PGM1', 'IR'], actualStartDateMs: 1681358400000 },
                { dataGroup: ['PGM1', 'IR'], actualStartDateMs: 1607576400000 },
                { dataGroup: ['PGM1', 'IR'], actualStartDateMs: 1656561600000 },
                { dataGroup: ['PGM1', 'IR'], actualStartDateMs: 1718856000000 },
                { dataGroup: ['PGM1', 'IR'], actualStartDateMs: 1747195200000 },
                { dataGroup: ['PGM1', 'IR'], actualStartDateMs: 1742443200000 },
                { dataGroup: ['PGM1', 'IR'], actualStartDateMs: 1798434000000 },
            ];

            await chart.updateDelta({ data });
            await waitForChartStability(chart);

            await compare();
        });
    });

    describe('AG-17795', () => {
        it('removing the last top-level group drops its grid and separator nodes', async () => {
            chart = await createChart({ ...examples.INTEGRATED_CHARTS_GROUPED_CATEGORY_AXIS_EXAMPLE });

            const sampleScene = createSceneGeometrySampler(chart);
            const removedGroup = 'Nebulon';
            const gridRects = (s: SceneGeometrySample) =>
                [...s.keys()].filter((k) => /^axis\[bottom\]\/grid\/rect\[/.test(k));
            const gridLines = (s: SceneGeometrySample) =>
                [...s.keys()].filter((k) => /^axis\[bottom\]\/grid\/line\[/.test(k));
            const separators = (s: SceneGeometrySample) =>
                [...s.keys()].filter((k) => /^axis\[bottom\]\/line\[/.test(k));

            const before = sampleScene();
            // Anti-vacuous: the removed group must own grid/separator nodes before the update.
            expect(gridRects(before).some((k) => k.includes(removedGroup))).toBe(true);

            const data = examples.INTEGRATED_CHARTS_GROUPED_CATEGORY_AXIS_EXAMPLE.data!;
            await chart.updateDelta({ data: data.slice(0, 7) });
            await waitForChartStability(chart);
            const after = sampleScene();

            expect(gridRects(after).some((k) => k.includes(removedGroup))).toBe(false);
            expect(gridLines(after).some((k) => k.includes(removedGroup))).toBe(false);
            expect(separators(after).some((k) => k.includes(removedGroup))).toBe(false);
        });
    });

    describe('collision threshold', () => {
        const data = ['North', 'South'].flatMap((group) =>
            ['a', 'b', 'c'].map((leaf, i) => ({ grouping: [group, leaf], value: i + 1 }))
        );
        const options = (axisThreshold?: number, leafThreshold?: number): AgCartesianChartOptions => ({
            data,
            axes: {
                x: {
                    type: 'grouped-category',
                    position: 'bottom',
                    label: { collision: { threshold: axisThreshold } },
                    depthOptions: [{ label: { rotation: [0], collision: { threshold: leafThreshold } } }],
                },
                y: { type: 'number', position: 'left' },
            },
            series: [{ type: 'bar', xKey: 'grouping', yKey: 'value' }],
        });

        it('labels every band by default', async () => {
            chart = await createChart(options());
            expect(getAxisLabelTexts(chart, 'bottom')).toEqual(expect.arrayContaining(['a', 'b', 'c', 'North']));
        });

        it.each([
            ['the axis', options(200)],
            ['a depth', options(undefined, 200)],
        ])('removes labels the threshold does not fit in their band, set on %s', async (_, chartOptions) => {
            chart = await createChart(chartOptions);
            const texts = getAxisLabelTexts(chart, 'bottom');
            expect(texts).toEqual(expect.arrayContaining(['North', 'South']));
            expect(texts).not.toEqual(expect.arrayContaining(['a']));
        });
    });

    it('provides full text for truncated labels', async () => {
        const longLabel = 'Extremely long grouped-category axis label that forces truncation';
        const data = Array.from({ length: 6 }, (_, index) => ({
            grouping: [`Group ${index}`, `${longLabel} ${index}`],
            totalWinnings: 500 + index * 10,
        }));

        const options: AgCartesianChartOptions = {
            data,
            axes: {
                x: {
                    type: 'grouped-category',
                    position: 'bottom',
                    label: {
                        collision: { alwaysShow: false },
                    },
                    depthOptions: [
                        { label: { truncate: true, wrapping: 'never' } },
                        { label: { truncate: true, wrapping: 'never' } },
                    ],
                },
                y: { type: 'number', position: 'left' },
            },
            series: [
                {
                    type: 'bar',
                    xKey: 'grouping',
                    yKey: 'totalWinnings',
                    grouped: true,
                },
            ],
        };

        chart = await createChart(options);

        // Every node the axis drew: a truncated label can be one the layout hid.
        const nodes = getAxisLabelNodes(chart, 'bottom', { visibleOnly: false });
        expect(nodes.some((node) => node.datum.textUntruncated?.includes(longLabel))).toBe(true);
    });

    it('AG-14639 label boxing', async () => {
        chart = await createChart({
            data: [
                { location: ['Europe', 'United Kingdom', 'London'], gold: 27, silver: 23, bronze: 17 },
                { location: ['Europe', 'United Kingdom', 'Manchester'], gold: 12, silver: 8, bronze: 10 },
                { location: ['Europe', 'Germany', 'Berlin'], gold: 17, silver: 10, bronze: 15 },
                { location: ['Asia', 'China', 'Beijing'], gold: 38, silver: 32, bronze: 18 },
                { location: ['Asia', 'China', 'Shanghai'], gold: 20, silver: 15, bronze: 12 },
                { location: ['Asia', 'Japan', 'Tokyo'], gold: 27, silver: 14, bronze: 17 },
                { location: ['North America', 'United States', 'Los Angeles'], gold: 46, silver: 37, bronze: 38 },
                { location: ['North America', 'United States', 'New York'], gold: 30, silver: 28, bronze: 25 },
                { location: ['North America', 'Canada', 'Toronto'], gold: 8, silver: 6, bronze: 10 },
                { location: ['South America', 'Brazil', 'Rio de Janeiro'], gold: 7, silver: 6, bronze: 6 },
                { location: ['Africa', 'South Africa', 'Cape Town'], gold: 4, silver: 4, bronze: 6 },
                { location: ['Oceania', 'Australia', 'Sydney'], gold: 17, silver: 7, bronze: 22 },
                { location: ['Oceania', 'New Zealand', 'Auckland'], gold: 10, silver: 5, bronze: 8 },
            ],
            axes: {
                x: {
                    type: 'grouped-category',
                    position: 'bottom',
                    label: {
                        color: 'purple',
                        border: { strokeWidth: 2, stroke: 'red' },
                        fill: 'pink',
                    },
                    depthOptions: [
                        {},
                        { label: { fontWeight: 'bold', fill: 'cyan' } },
                        { label: { fontSize: 10, fill: 'lime' } },
                    ],
                },
                y: { type: 'number', position: 'left' },
            },
            series: [
                { type: 'bar', xKey: 'location', yKey: 'gold' },
                { type: 'bar', xKey: 'location', yKey: 'silver' },
                { type: 'bar', xKey: 'location', yKey: 'bronze' },
            ],
        });
        await compare();
    });

    describe('reversed range tick filtering', () => {
        it('should render reversed axis with wide spacing', async () => {
            const data = Array.from({ length: 12 }, (_, i) => ({
                grouping: [`Group ${Math.floor(i / 3)}`, `Item ${i}`],
                value: 100 + i * 10,
            }));
            chart = await createChart({
                data,
                axes: {
                    x: { type: 'grouped-category', position: 'bottom', reverse: true },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'grouping', yKey: 'value' }],
            });
            await compare();
        });

        it('should render reversed axis with dense spacing', async () => {
            const data = Array.from({ length: 200 }, (_, i) => ({
                grouping: [`G${Math.floor(i / 10)}`, `I${i}`],
                value: 100 + i,
            }));
            chart = await createChart({
                data,
                axes: {
                    x: { type: 'grouped-category', position: 'bottom', reverse: true },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'grouping', yKey: 'value' }],
            });
            await compare();
        });
    });

    describe('AG-16613 null values in grouped categories', () => {
        it('handles null at first level of grouped category', async () => {
            chart = await createChart({
                data: DATA_GROUPED_NULL_FIRST_LEVEL,
                axes: {
                    x: { type: 'grouped-category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'grouping', yKey: 'value' }],
            });
            await compare();
        });

        it('handles null at middle level of grouped category', async () => {
            chart = await createChart({
                data: DATA_GROUPED_NULL_MIDDLE_LEVEL,
                axes: {
                    x: { type: 'grouped-category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'grouping', yKey: 'value' }],
            });
            await compare();
        });

        it('handles null at last level of grouped category', async () => {
            chart = await createChart({
                data: DATA_GROUPED_NULL_LAST_LEVEL,
                axes: {
                    x: { type: 'grouped-category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'grouping', yKey: 'value' }],
            });
            await compare();
        });

        it('handles multiple nulls in same grouping', async () => {
            chart = await createChart({
                data: DATA_GROUPED_MULTIPLE_NULLS,
                axes: {
                    x: { type: 'grouped-category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'grouping', yKey: 'value' }],
            });
            await compare();
        });

        it('distinguishes null from "null" string in grouped categories', async () => {
            chart = await createChart({
                data: DATA_GROUPED_NULL_VS_STRING_NULL,
                axes: {
                    x: { type: 'grouped-category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'grouping', yKey: 'value' }],
            });
            await compare();
        });
    });

    describe('label lineHeight', () => {
        const groupLabels = async (label: object) => {
            const group =
                'Alpha Bravo Charlie Delta Echo Foxtrot Golf Hotel India Juliet Kilo Lima Mike November Oscar Papa Quebec Romeo Sierra Tango Uniform Victor Whiskey Xray Yankee Zulu Alpha Bravo Charlie';
            chart = await createChart({
                data: [
                    { name: [group, 'One'], value: 1 },
                    { name: [group, 'Two'], value: 2 },
                ],
                series: [{ type: 'bar', xKey: 'name', yKey: 'value' }],
                axes: {
                    x: { type: 'grouped-category', position: 'bottom', thickness: 100, label },
                    y: { type: 'number', position: 'left' },
                },
            });
            return getAxisLabelTexts(chart, 'bottom', { visibleOnly: false });
        };

        it('wraps group labels to the thickness by their lineHeight', async () => {
            expect((await groupLabels({})).some((text) => text.includes('\n'))).toBe(true);
            chart.destroy();
            expect((await groupLabels({ lineHeight: 60 })).some((text) => text.includes('\n'))).toBe(false);
        });
    });

    it('CRT-1324 shrinks always-shown labels towards minimumFontSize', async () => {
        chart = await createChart({
            data: ['North', 'South', 'East', 'West', 'Central'].flatMap((group, g) =>
                Array.from({ length: 12 }, (_, i) => ({
                    category: [group, `M${i + 1}`],
                    a: 10 + ((g * 7 + i * 3) % 11),
                    b: 8 + ((g * 5 + i * 4) % 9),
                }))
            ),
            axes: {
                x: { type: 'number', position: 'bottom' },
                y: {
                    type: 'grouped-category',
                    position: 'left',
                    label: { collision: { alwaysShow: true }, minimumFontSize: 3 },
                    depthOptions: [{}, { label: { rotation: 0 } }],
                },
            },
            series: ['a', 'b'].map((yKey) => ({
                type: 'bar' as const,
                direction: 'horizontal' as const,
                stacked: true,
                xKey: 'category',
                yKey,
            })),
        });
        await compare();
    });

    describe('AG-18182 boxed tick labels', () => {
        // `CartesianAxis` reports a `label.boxOffset` so that anything placed in the label column
        // from the axis layout - an annotation's axis label - lands on the same offset the axis gave
        // its own boxed tick labels. A grouped-category axis lays its labels out in its own
        // `computeLayout`, which never runs that code and corrects for a box geometrically instead
        // (the label is centred, so a taller box moves its centre out). It must therefore keep
        // reporting `0`, rather than an offset from the inherited `CartesianAxis` override that its
        // labels never took.
        const groupedCategoryLabelLayout = async (label: object) => {
            chart = await createChart({
                ...examples.GROUPED_CATEGORY_AXIS_EXAMPLE,
                axes: {
                    x: { type: 'grouped-category', position: 'bottom', label },
                    y: { type: 'number', position: 'left' },
                },
            } as AgCartesianChartOptions);
            const { label: layout } = getAxisLayoutState(chart, 'bottom');
            chart.destroy();
            (chart as unknown) = undefined;
            return layout;
        };

        it('reports no box offset for a filled or bordered label', async () => {
            const unboxed = await groupedCategoryLabelLayout({});
            const filled = await groupedCategoryLabelLayout({ fill: 'pink', padding: 6 });
            const bordered = await groupedCategoryLabelLayout({
                border: { enabled: true, stroke: 'red', strokeWidth: 1 },
                padding: 7,
            });

            expect(unboxed.boxOffset).toBe(0);
            expect(filled).toEqual(unboxed);
            expect(bordered).toEqual(unboxed);
        });
    });
});
