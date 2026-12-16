import { type Mock, afterEach, describe, expect, it, vi } from 'vitest';

import {
    BBox,
    CROSS_LINE_TYPES,
    ChartUpdateType,
    type CrossLineLabelOverflow,
    type CrossLineLabelPosition,
    type CrossLineType,
    type DynamicContext,
    LinearScale,
    type NormalisedAxisCrossLineLabelOptions,
    type NormalisedAxisCrossLineOptions,
    Transformable,
    type TransformableText,
    cachedTextMeasurer,
    getDocument,
    mapValues,
} from 'ag-charts-core';
import { CANVAS_HEIGHT, CANVAS_WIDTH, expectWarningsCalls } from 'ag-charts-test';
import type {
    AgCartesianAxisOptions,
    AgCartesianChartOptions,
    AgCartesianCrossLineLabelOptions,
    AgCartesianCrossLineLabelPlacement,
    AgCartesianCrossLineOptions,
    AgCartesianRangeCrossLineOptions,
    AgCrossLineClickEvent,
    AgCrossLineClickParams,
    AgCrossLineListeners,
    AgNumberAxisOptions,
    AgSeriesLabelCollideWithOptions,
} from 'ag-charts-types';

import { AgCharts } from '../../api/agCharts';
import type { Chart } from '../chart';
import { getAxisLabelNodes, getSeriesRect } from '../test/axisAccessors';
import { expectPixelIdenticalAcrossUpdate } from '../test/bigintExamples';
import { drawnCanvasLineBoxes } from '../test/drawnLines';
import { prepareProcessedOptions } from '../test/prepareOptions';
import { getSeriesSelectionNodes } from '../test/seriesAccessors';
import type { CartesianTestCase } from '../test/utils';
import {
    IMAGE_SNAPSHOT_DEFAULTS,
    cartesianChartAssertions,
    clickAction,
    compareImageSnapshot,
    createChart,
    deproxy,
    doubleClickAction,
    emitFontLoad,
    expectWarningMessages,
    prepareTestOptions,
    repeat,
    resizeChartContainer,
    setupMockCanvas,
    setupMockConsole,
    waitForChartStability,
} from '../test/utils';
import { CartesianCrossLine } from './cartesianCrossLine';
import type { CrossLinesRegistry } from './crossLinesRegistry';
import { getCrossLineFittedLabel, getCrossLineLabelNode, getCrossLinesPlugin } from './test/crossLineAccessors';
import * as examples from './test/examples';

type ViFn = ReturnType<typeof vi.fn>;

// `overflow` is undocumented, so it is cast in rather than typed on the options.
const undocumentedLabel = (label: AgCartesianCrossLineLabelOptions & { overflow?: CrossLineLabelOverflow }) =>
    label as AgCartesianCrossLineLabelOptions;

const labelPositions: CrossLineLabelPosition[] = [
    'top',
    'left',
    'right',
    'bottom',
    'top-left',
    'top-right',
    'bottom-left',
    'bottom-right',
    'inside',
    'inside-left',
    'inside-right',
    'inside-top',
    'inside-bottom',
    'inside-top-left',
    'inside-bottom-left',
    'inside-top-right',
    'inside-bottom-right',
];

const X_AXIS_RANGE_CORNER_PLACEMENTS: Partial<Record<CrossLineLabelPosition, AgCartesianCrossLineLabelPlacement>> = {
    'top-left': 'left-top',
    'top-right': 'right-top',
    'bottom-left': 'left-bottom',
    'bottom-right': 'right-bottom',
};

const flipCrossLinesRange = (crossLineOptions: AgCartesianCrossLineOptions): AgCartesianCrossLineOptions => {
    if (crossLineOptions.type !== 'range') return crossLineOptions;
    const [from, to] = crossLineOptions.range ?? [];
    return { ...crossLineOptions, range: [to, from] };
};

const applyCrossLinesLabelPlacement = (
    crossLineOptions: AgCartesianCrossLineOptions,
    placement: AgCartesianCrossLineLabelPlacement
): AgCartesianCrossLineOptions => {
    return {
        ...crossLineOptions,
        label: {
            ...crossLineOptions.label,
            placement,
        },
    };
};

const applyCrossLinesLabelPlacementFilled = (
    crossLineOptions: AgCartesianCrossLineOptions,
    placement: AgCartesianCrossLineLabelPlacement
): AgCartesianCrossLineOptions => {
    return {
        ...crossLineOptions,
        label: {
            ...crossLineOptions.label,
            placement,
            fill: 'red',
            padding: { top: 10, right: 10, bottom: 30, left: 30 },
        },
    };
};

const mixinFlippedRangeCases = (
    baseRangeCases: Record<string, CartesianTestCase>
): Record<string, CartesianTestCase> => {
    const result: Record<string, CartesianTestCase> = { ...baseRangeCases };

    const examplesToFlip = Object.entries(baseRangeCases).slice(0, -2);

    for (const [name, example] of examplesToFlip) {
        const prefix = name.substring(0, name.indexOf('_'));
        const suffix = name.substring(name.indexOf('_'));
        result[`${prefix}_FLIPPED${suffix}`] = {
            ...example,
            options: {
                ...example.options,
                axes: mapValues(example.options.axes ?? {}, (axis: any) =>
                    axis.crossLines ? { ...axis, crossLines: axis.crossLines.map(flipCrossLinesRange) } : axis
                ),
            },
        };
    }

    return result;
};

const mixinLabelPositionCases = (example: CartesianTestCase): Record<string, CartesianTestCase> => {
    const result: Record<string, CartesianTestCase> = { DEFAULT_LABEL_POSITION_CROSSLINES: { ...example } };

    for (const position of labelPositions) {
        result[`${position}_LABEL_POSITION_CROSSLINES`] = {
            ...example,
            options: {
                ...example.options,
                axes: mapValues(example.options.axes ?? {}, (axis: any, key) =>
                    axis.crossLines
                        ? {
                              ...axis,
                              crossLines: axis.crossLines.map((c: AgCartesianCrossLineOptions) =>
                                  applyCrossLinesLabelPlacement(
                                      c,
                                      (key === 'x' ? X_AXIS_RANGE_CORNER_PLACEMENTS[position] : undefined) ?? position
                                  )
                              ),
                          }
                        : axis
                ),
            },
        };
    }

    for (const placement of ['top', 'right', 'bottom', 'left'] as const) {
        result[`${placement}_filled_LABEL_POSITION_CROSSLINES`] = {
            ...example,
            options: {
                ...example.options,
                axes: mapValues(example.options.axes ?? {}, (axis: any) =>
                    axis.crossLines
                        ? {
                              ...axis,
                              crossLines: axis.crossLines.map((c: AgCartesianCrossLineOptions) =>
                                  applyCrossLinesLabelPlacementFilled(c, placement)
                              ),
                          }
                        : axis
                ),
            },
        };
    }

    return result;
};

const LABEL_POSITION_EXAMPLES = mixinLabelPositionCases({
    options: examples.DEFAULT_LABEL_POSITION_CROSSLINES,
    assertions: cartesianChartAssertions({
        axisTypes: { x: 'unit-time', y: 'number' },
        seriesTypes: repeat('line', 2),
    }),
});

const CROSSLINES_RANGE_EXAMPLES: Record<string, CartesianTestCase> = mixinFlippedRangeCases({
    VALID_RANGE_CROSSLINES: {
        options: examples.VALID_RANGE_CROSSLINES,
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number' },
            seriesTypes: repeat('line', 2),
        }),
    },
    RANGE_OUTSIDE_DOMAIN_MAX_CROSSLINES: {
        options: examples.RANGE_OUTSIDE_DOMAIN_MAX_CROSSLINES,
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number' },
            seriesTypes: repeat('line', 2),
        }),
    },
    RANGE_OUTSIDE_DOMAIN_MIN_CROSSLINES: {
        options: examples.RANGE_OUTSIDE_DOMAIN_MIN_CROSSLINES,
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number' },
            seriesTypes: repeat('line', 2),
        }),
    },
    RANGE_OUTSIDE_DOMAIN_MIN_MAX_CROSSLINES: {
        options: examples.RANGE_OUTSIDE_DOMAIN_MIN_MAX_CROSSLINES,
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number' },
            seriesTypes: repeat('line', 2),
        }),
    },
    RANGE_OUTSIDE_DOMAIN_CROSSLINES: {
        options: examples.RANGE_OUTSIDE_DOMAIN_CROSSLINES,
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number' },
            seriesTypes: repeat('line', 2),
        }),
    },
});

const EXAMPLES: Record<string, CartesianTestCase> = {
    ...CROSSLINES_RANGE_EXAMPLES,
    ...LABEL_POSITION_EXAMPLES,
    SCATTER_CROSSLINES: {
        options: examples.SCATTER_CROSSLINES,
        assertions: cartesianChartAssertions({ axisTypes: { x: 'number', y: 'number' }, seriesTypes: ['scatter'] }),
    },
    LINE_CROSSLINES: {
        options: examples.LINE_CROSSLINES,
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'category', y: 'number' },
            seriesTypes: repeat('line', 16),
        }),
    },
    AREA_CROSSLINES: {
        options: examples.AREA_CROSSLINES,
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'category', y: 'number' },
            seriesTypes: repeat('area', 5),
        }),
    },
    COLUMN_CROSSLINES: {
        options: examples.COLUMN_CROSSLINES,
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'category', y: 'number' },
            seriesTypes: repeat('bar', 7),
        }),
    },
    BAR_CROSSLINES: {
        options: examples.BAR_CROSSLINES,
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'number', y: 'category' },
            seriesTypes: repeat('bar', 2),
        }),
    },
    DOMAIN_EXTREME_LINE_CROSSLINES: {
        options: examples.DOMAIN_EXTREME_LINE_CROSSLINES,
        assertions: cartesianChartAssertions({ axisTypes: { x: 'time', y: 'number' }, seriesTypes: ['line'] }),
    },
    OUTSIDE_DOMAIN_LINE_CROSSLINES: {
        options: examples.OUTSIDE_DOMAIN_LINE_CROSSLINES,
        assertions: cartesianChartAssertions({ axisTypes: { x: 'time', y: 'number' }, seriesTypes: ['line'] }),
    },
    DUAL_LEFT_AXES_CROSSLINE_LINE: {
        options: examples.DUAL_LEFT_AXES_CROSSLINE_LINE,
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number', __AXIS_ID_2: 'number' },
            seriesTypes: repeat('line', 2),
        }),
    },
    DUAL_LEFT_AXES_CROSSLINE_RANGE: {
        options: examples.DUAL_LEFT_AXES_CROSSLINE_RANGE,
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number', __AXIS_ID_2: 'number' },
            seriesTypes: repeat('line', 2),
        }),
    },
    LEFT_RIGHT_AXES_CROSSLINE: {
        options: examples.LEFT_RIGHT_AXES_CROSSLINE,
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number', __AXIS_ID_2: 'number' },
            seriesTypes: repeat('line', 2),
        }),
    },
    DUAL_RIGHT_AXES_CROSSLINE: {
        options: examples.DUAL_RIGHT_AXES_CROSSLINE,
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number', __AXIS_ID_2: 'number' },
            seriesTypes: repeat('line', 2),
        }),
    },
    DUAL_BOTTOM_AXES_CROSSLINE: {
        options: examples.DUAL_BOTTOM_AXES_CROSSLINE,
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number', __AXIS_ID_2: 'unit-time' },
            seriesTypes: repeat('line', 2),
        }),
    },
};

const INVALID_EXAMPLES: Record<string, CartesianTestCase & { warningMessages: string[] }> = {
    INVALID_RANGE_CROSSLINES: {
        options: examples.INVALID_RANGE_VALUE_CROSSLINE,
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number' },
            seriesTypes: repeat('line', 2),
        }),
        warningMessages: [
            'AG Charts - Option `axes.y.crossLines[0][type=range].range` cannot be set to `[null,134]`; expecting a number or bigint array and an array of exactly 2 items, ignoring.',
        ],
    },
    INVALID_RANGE_LENGTH_CROSSLINE: {
        options: examples.INVALID_RANGE_LENGTH_CROSSLINE,
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number' },
            seriesTypes: repeat('line', 2),
        }),
        warningMessages: [
            'AG Charts - Option `axes.y.crossLines[0][type=range].range` cannot be set to `[128,134,135]`; expecting a number or bigint array and an array of exactly 2 items, ignoring.',
        ],
    },
    INVALID_RANGE_WITHOUT_TYPE_CROSSLINE: {
        options: examples.INVALID_RANGE_WITHOUT_TYPE_CROSSLINE,
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number' },
            seriesTypes: repeat('line', 2),
        }),
        warningMessages: [
            "AG Charts - Option `axes.y.crossLines[0].type` is required and has not been provided; expecting a keyword such as 'line' or 'range', ignoring.",
        ],
    },
    INVALID_LINE_VALUE_CROSSLINES: {
        options: examples.INVALID_LINE_VALUE_CROSSLINES,
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number' },
            seriesTypes: repeat('line', 2),
        }),
        warningMessages: [
            'AG Charts - Option `axes.y.crossLines[0][type=line].value` cannot be set to `"a string instead of number"`; expecting a number or bigint, ignoring.',
        ],
    },
    INVALID_RANGE_WITH_LINE_TYPE_CROSSLINE: {
        options: examples.INVALID_RANGE_WITH_LINE_TYPE_CROSSLINE,
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number' },
            seriesTypes: repeat('line', 2),
        }),
        warningMessages: [
            'AG Charts - Option `axes.y.crossLines[0][type=line].value` is required and has not been provided; expecting a number or bigint, ignoring.',
            'AG Charts - Unknown option `axes.y.crossLines[0][type=line].range`; Did you mean `value`? Ignoring.',
        ],
    },
    INVALID_LINE_WITHOUT_TYPE_CROSSLINE: {
        options: examples.INVALID_LINE_WITHOUT_TYPE_CROSSLINE,
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number' },
            seriesTypes: repeat('line', 2),
        }),
        warningMessages: [
            "AG Charts - Option `axes.y.crossLines[0].type` is required and has not been provided; expecting a keyword such as 'line' or 'range', ignoring.",
        ],
    },
    INVALID_LINE_WITH_RANGE_TYPE_CROSSLINE: {
        options: examples.INVALID_LINE_WITH_RANGE_TYPE_CROSSLINE,
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number' },
            seriesTypes: repeat('line', 2),
        }),
        warningMessages: [
            'AG Charts - Option `axes.y.crossLines[0][type=range].range` is required and has not been provided; expecting a number or bigint array and an array of exactly 2 items, ignoring.',
            'AG Charts - Unknown option `axes.y.crossLines[0][type=range].value`; Did you mean `range`? Ignoring.',
        ],
    },
};

// The cross-line itself is valid and renders; only the extra unknown options are stripped with a warning.
const UNKNOWN_OPTION_EXAMPLES: Record<string, CartesianTestCase & { warningMessages: string[] }> = {
    INVALID_FILL_ON_LINE_TYPE_CROSSLINE: {
        options: examples.INVALID_FILL_ON_LINE_TYPE_CROSSLINE,
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number' },
            seriesTypes: repeat('line', 2),
        }),
        warningMessages: [
            'AG Charts - Unknown option `axes.y.crossLines[0][type=line].fill`, ignoring.',
            'AG Charts - Unknown option `axes.y.crossLines[0][type=line].fillOpacity`, ignoring.',
        ],
    },
};

// A cross line spanning the whole y domain covers the entire series area, so a click at the centre of
// the canvas is guaranteed to land on it without depending on the resolved axis layout.
const FULL_RANGE: [number, number] = [0, 10];

const CENTRE_X = 400;
const CENTRE_Y = 300;

function fullRangeOptions(overrides: Partial<AgCartesianChartOptions> = {}): AgCartesianChartOptions {
    return {
        data: [
            { x: 'Jan', y: 2 },
            { x: 'Feb', y: 8 },
        ],
        series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
        axes: {
            x: { type: 'category' },
            y: { type: 'number', min: FULL_RANGE[0], max: FULL_RANGE[1] },
        },
        ...overrides,
    };
}

function rangeCrossLine(listeners?: AgCrossLineListeners, id?: string) {
    return { id, type: 'range' as const, range: FULL_RANGE, listeners };
}

/**
 * The label is positioned relative to the resolved axis layout, so its canvas position is read back
 * from the rendered node rather than hard-coded.
 */
function crossLineLabelCentre(chart: Chart, axisId: string): { x: number; y: number } {
    const [crossLine] = crossLineInstancesOf(chart, axisId);
    const bbox = Transformable.toCanvas(crossLine.labelGroup);
    return { x: bbox.x + bbox.width / 2, y: bbox.y + bbox.height / 2 };
}

/** The text the cross line actually rendered, which `'clip-text'` may have truncated. */
function crossLineLabelText(chart: Chart, axisId: string): string {
    return String(crossLineLabelNode(chart, axisId).text ?? '');
}

function crossLineLabelNode(chart: Chart, axisId: string): TransformableText {
    const node = getCrossLineLabelNode(chart.axes.findById(axisId)!);
    expect(node).toBeDefined();
    return node!;
}

describe('CrossLine', () => {
    setupMockConsole();

    let chart: Chart;

    afterEach(() => {
        if (chart != null) {
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    const ctx = setupMockCanvas();

    const compare = async () => {
        await compareImageSnapshot(chart, ctx, IMAGE_SNAPSHOT_DEFAULTS);
    };

    describe('#create', () => {
        it.each(Object.entries(EXAMPLES))(
            'for %s it should create chart instance as expected',
            async (_exampleName, example) => {
                chart = deproxy(await createChart({ ...example.options }));
                await example.assertions(chart);
            }
        );

        it.each(Object.entries(EXAMPLES))(
            'for %s it should render to canvas as expected',
            async (_exampleName, example) => {
                chart = deproxy(await createChart({ ...example.options }));
                await compare();
            }
        );
    });

    describe('#invalid options', () => {
        it.each(Object.entries(INVALID_EXAMPLES))(
            'for %s it should render to canvas without crossLines and show warning',
            async (_exampleName, example) => {
                chart = deproxy(await createChart({ ...example.options }));
                await compare();

                expectWarningMessages(example.warningMessages);
            }
        );
    });

    describe('#unknown options', () => {
        it.each(Object.entries(UNKNOWN_OPTION_EXAMPLES))(
            'for %s it should render to canvas with crossLines and show warning',
            async (_exampleName, example) => {
                chart = deproxy(await createChart({ ...example.options }));
                await compare();

                expectWarningMessages(example.warningMessages);
            }
        );
    });

    describe('#disabled options', () => {
        // A crossline disabled via `enabled: false` is stripped to `{ enabled: false }` before the second
        // validation pass; `setupMockConsole`'s afterEach fails on any warning about the removed keys.
        it('does not warn for crosslines disabled via enabled: false', async () => {
            const options: AgCartesianChartOptions = {
                ...examples.LINE_CROSSLINES,
                axes: mapValues(examples.LINE_CROSSLINES.axes ?? {}, (axis: any) =>
                    axis.crossLines
                        ? { ...axis, crossLines: axis.crossLines.map((c: any) => ({ ...c, enabled: false })) }
                        : axis
                ),
            };
            chart = deproxy(await createChart(options));
        });
    });

    // Value-preserving widening checks: the same cross-line value supplied as `number`
    // and as `bigint` must render pixel-identically and without validation warnings.
    describe('#bigint values (AG-16608)', () => {
        const buildOptions = (crossLines: AgCartesianCrossLineOptions[]): AgCartesianChartOptions => ({
            data: [
                { x: 0, y: 10 },
                { x: 1, y: 60 },
                { x: 2, y: 35 },
                { x: 3, y: 90 },
            ],
            series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            axes: {
                x: { type: 'number', position: 'bottom' },
                y: { type: 'number', position: 'left', crossLines },
            },
        });

        const compareVariants = (
            numberCrossLines: AgCartesianCrossLineOptions[],
            bigintCrossLines: AgCartesianCrossLineOptions[]
        ) =>
            expectPixelIdenticalAcrossUpdate(
                ctx,
                createChart,
                buildOptions(numberCrossLines),
                buildOptions(bigintCrossLines)
            );

        it('renders a bigint line value identically to a number value', async () => {
            await compareVariants(
                [{ type: 'line', value: 50, label: { text: 'th' } }],
                [{ type: 'line', value: 50n, label: { text: 'th' } }]
            );
        });

        it('renders a bigint range identically to a number range', async () => {
            await compareVariants([{ type: 'range', range: [30, 70] }], [{ type: 'range', range: [30n, 70n] }]);
        });
    });

    describe('cross-line level listeners', () => {
        it('AC1: clicking a cross line fires `click` with the cross-line params', async () => {
            const click = vi.fn();
            chart = deproxy(
                await createChart(
                    fullRangeOptions({
                        axes: {
                            x: { type: 'category' },
                            y: {
                                type: 'number',
                                min: FULL_RANGE[0],
                                max: FULL_RANGE[1],
                                crossLines: [rangeCrossLine({ click }, 'band')],
                            },
                        },
                    })
                )
            );

            await clickAction(CENTRE_X, CENTRE_Y)(chart);

            expect(click).toHaveBeenCalledTimes(1);
            expect(click).toHaveBeenCalledWith(
                expect.objectContaining({
                    type: 'crossLineClick',
                    crossLineId: 'band',
                    axisId: 'y',
                    direction: 'y',
                    crossLineType: 'range',
                    value: undefined,
                    range: FULL_RANGE,
                }) satisfies AgCrossLineClickEvent
            );
        });

        it.each(['common', 'line'] as const)(
            'fires an axis `crossLineClick` set through a positional %s theme override',
            async (namespace) => {
                const crossLineClick = vi.fn();
                chart = deproxy(
                    await createChart(
                        fullRangeOptions({
                            axes: {
                                x: { type: 'category' },
                                y: {
                                    type: 'number',
                                    min: FULL_RANGE[0],
                                    max: FULL_RANGE[1],
                                    crossLines: [rangeCrossLine()],
                                },
                            },
                            theme: {
                                overrides: {
                                    [namespace]: { axes: { number: { left: { listeners: { crossLineClick } } } } },
                                },
                            },
                        })
                    )
                );

                await clickAction(CENTRE_X, CENTRE_Y)(chart);

                expect(crossLineClick).toHaveBeenCalledTimes(1);
            }
        );

        it('leaves the plugin off for an axis with listeners but no cross lines', async () => {
            chart = deproxy(
                await createChart(
                    fullRangeOptions({
                        axes: {
                            x: { type: 'category' },
                            y: {
                                type: 'number',
                                listeners: { crossLineClick: vi.fn(), crossLineDoubleClick: vi.fn() },
                            },
                        },
                    })
                )
            );

            expect(chart.axes.map((axis) => getCrossLinesPlugin(axis))).toEqual([undefined, undefined]);
        });

        it('AC2: double-clicking a cross line fires `doubleClick`', async () => {
            const click = vi.fn();
            const doubleClick = vi.fn();
            chart = deproxy(
                await createChart(
                    fullRangeOptions({
                        axes: {
                            x: { type: 'category' },
                            y: {
                                type: 'number',
                                min: FULL_RANGE[0],
                                max: FULL_RANGE[1],
                                crossLines: [rangeCrossLine({ click, doubleClick })],
                            },
                        },
                    })
                )
            );

            await doubleClickAction(CENTRE_X, CENTRE_Y)(chart);

            expect(doubleClick).toHaveBeenCalledTimes(1);
            expect(doubleClick).toHaveBeenCalledWith(
                expect.objectContaining({ type: 'crossLineDoubleClick', crossLineType: 'range' })
            );
            // A double click is preceded by two single clicks, matching the chart-level click semantics.
            expect(click).toHaveBeenCalledTimes(2);
        });

        it('AC3: an unset `id` falls back to an internally generated identifier', async () => {
            const click = vi.fn();
            chart = deproxy(
                await createChart(
                    fullRangeOptions({
                        axes: {
                            x: { type: 'category' },
                            y: {
                                type: 'number',
                                min: FULL_RANGE[0],
                                max: FULL_RANGE[1],
                                crossLines: [rangeCrossLine({ click })],
                            },
                        },
                    })
                )
            );

            await clickAction(CENTRE_X, CENTRE_Y)(chart);

            expect(click).toHaveBeenCalledWith(
                expect.objectContaining({ crossLineId: expect.stringMatching(/^CrossLine-/) })
            );
        });

        it('AC5: overlapping cross lines each fire their own listener', async () => {
            const clickY = vi.fn();
            const clickX = vi.fn();
            chart = deproxy(
                await createChart(
                    fullRangeOptions({
                        axes: {
                            x: {
                                type: 'category',
                                crossLines: [
                                    {
                                        id: 'x-band',
                                        type: 'range',
                                        range: ['Jan', 'Feb'],
                                        listeners: { click: clickX },
                                    },
                                ],
                            },
                            y: {
                                type: 'number',
                                min: FULL_RANGE[0],
                                max: FULL_RANGE[1],
                                crossLines: [rangeCrossLine({ click: clickY }, 'y-band')],
                            },
                        },
                    })
                )
            );

            await clickAction(CENTRE_X, CENTRE_Y)(chart);

            expect(clickX).toHaveBeenCalledWith(
                expect.objectContaining({ crossLineId: 'x-band', axisId: 'x', direction: 'x' })
            );
            expect(clickY).toHaveBeenCalledWith(
                expect.objectContaining({ crossLineId: 'y-band', axisId: 'y', direction: 'y' })
            );
        });

        it('AC6: with no listener registered the click falls through to the chart', async () => {
            const chartClick = vi.fn();
            chart = deproxy(
                await createChart(
                    fullRangeOptions({
                        listeners: { click: chartClick },
                        axes: {
                            x: { type: 'category' },
                            y: {
                                type: 'number',
                                min: FULL_RANGE[0],
                                max: FULL_RANGE[1],
                                crossLines: [rangeCrossLine()],
                            },
                        },
                    })
                )
            );

            await clickAction(CENTRE_X, CENTRE_Y)(chart);

            expect(chartClick).toHaveBeenCalledTimes(1);
        });

        it('AC4: clicking a cross line label fires `click`', async () => {
            const click = vi.fn();
            const build = (labelText?: string) =>
                fullRangeOptions({
                    axes: {
                        x: { type: 'category' },
                        y: {
                            type: 'number',
                            min: FULL_RANGE[0],
                            max: FULL_RANGE[1],
                            crossLines: [
                                {
                                    id: 'threshold',
                                    type: 'line',
                                    value: 5,
                                    label: { text: labelText, placement: 'top' },
                                    listeners: { click },
                                },
                            ],
                        },
                    },
                });

            chart = deproxy(await createChart(build('Threshold')));

            const { x, y } = crossLineLabelCentre(chart, 'y');
            await clickAction(x, y)(chart);

            expect(click).toHaveBeenCalledTimes(1);
            expect(click).toHaveBeenCalledWith(
                expect.objectContaining({ crossLineId: 'threshold', crossLineType: 'line', value: 5 })
            );

            // Proves the hit came from the label rather than the line: without label text the same
            // point sits outside the cross line's hit region.
            click.mockClear();
            await chart.publicApi!.update(build());
            await clickAction(x, y)(chart);

            expect(click).not.toHaveBeenCalled();
        });

        it('AC4: clicking a cross line label outside the series-area fires `click`', async () => {
            const click = vi.fn();
            const build = (labelText?: string) =>
                fullRangeOptions({
                    axes: {
                        x: { type: 'category' },
                        y: {
                            type: 'number',
                            min: FULL_RANGE[0],
                            max: FULL_RANGE[1],
                            crossLines: [
                                {
                                    id: 'threshold',
                                    type: 'line',
                                    value: 5,
                                    label: { text: labelText, placement: 'right' },
                                    listeners: { click },
                                },
                            ],
                        },
                    },
                });

            chart = deproxy(await createChart(build('Threshold')));

            const { x, y } = crossLineLabelCentre(chart, 'y');
            await clickAction(x, y)(chart);

            expect(click).toHaveBeenCalledTimes(1);
            expect(click).toHaveBeenCalledWith(
                expect.objectContaining({ crossLineId: 'threshold', crossLineType: 'line', value: 5 })
            );
        });

        it('a thick line widens its hit region to half the stroke width', async () => {
            const click = vi.fn();
            const build = (strokeWidth: number) =>
                fullRangeOptions({
                    axes: {
                        x: { type: 'category' },
                        y: {
                            type: 'number',
                            min: FULL_RANGE[0],
                            max: FULL_RANGE[1],
                            crossLines: [{ type: 'line', value: 5, strokeWidth, listeners: { click } }],
                        },
                    },
                });

            chart = deproxy(await createChart(build(20)));

            const axis = chart.axes.findById('y')!;
            const [crossLine] = getCrossLinesPlugin(axis)!.getInstances();
            const line = Transformable.toCanvas(crossLine.lineGroup);
            const y = line.y + line.height / 2 - 8;
            await clickAction(CENTRE_X, y)(chart);

            expect(click).toHaveBeenCalledTimes(1);

            click.mockClear();
            await chart.publicApi!.update(build(1));
            await clickAction(CENTRE_X, y)(chart);

            expect(click).not.toHaveBeenCalled();
        });

        it('clicking outside every cross line fires nothing', async () => {
            const click = vi.fn();
            chart = deproxy(
                await createChart(
                    fullRangeOptions({
                        axes: {
                            x: { type: 'category' },
                            y: {
                                type: 'number',
                                min: FULL_RANGE[0],
                                max: FULL_RANGE[1],
                                crossLines: [{ id: 'band', type: 'range', range: [0, 1], listeners: { click } }],
                            },
                        },
                    })
                )
            );

            await clickAction(CENTRE_X, 60)(chart);

            expect(click).not.toHaveBeenCalled();
        });

        describe('overlapping crosslines allMatchedParams', () => {
            let chartClick: ViFn;
            let chartCrossLineClick: ViFn;
            let chartCrossLineDoubleClick: ViFn;
            let chartSeriesNodeClick: ViFn;
            let seriesSeriesNodeClick: ViFn;
            beforeEach(async () => {
                chartClick = vi.fn();
                chartCrossLineClick = vi.fn();
                chartCrossLineDoubleClick = vi.fn();
                chartSeriesNodeClick = vi.fn();
                seriesSeriesNodeClick = vi.fn();
                chart = deproxy(
                    await createChart({
                        data: [
                            { x: 'Jan', y: 8 },
                            { x: 'Mar', y: 6 },
                            { x: 'May', y: 3 },
                            { x: 'Jul', y: 9 },
                        ],
                        series: [
                            {
                                type: 'bar',
                                xKey: 'x',
                                yKey: 'y',
                                listeners: { seriesNodeClick: seriesSeriesNodeClick },
                            },
                        ],
                        axes: {
                            myX: {
                                type: 'category',
                                crossAt: { value: 0 },
                                crossLines: [
                                    { id: 'blue-line', type: 'line', value: 'May', stroke: 'blue', strokeWidth: 2 },
                                    { id: 'grey-range', type: 'range', range: ['Mar', 'Jul'], strokeWidth: 2 },
                                ],
                            },
                            myY: {
                                type: 'number',
                                // No user-option `id`; Use auto-generated id.
                                crossLines: [{ type: 'line', value: 8, stroke: 'lime', strokeWidth: 2 }],
                            },
                        },
                        listeners: {
                            click: chartClick,
                            crossLineClick: chartCrossLineClick,
                            crossLineDoubleClick: chartCrossLineDoubleClick,
                            seriesNodeClick: chartSeriesNodeClick,
                        },
                    })
                );
            });
            it('click where all 3 cross-lines overlap', async () => {
                await clickAction(505, 130)(chart);
                expect(chartCrossLineClick).toHaveBeenCalledWith(
                    expect.objectContaining({
                        crossLineId: 'blue-line',
                        axisId: 'myX',
                        direction: 'x',
                        value: 'May',
                        // TODO: add AG-17613 `coordinated`
                        allMatchedParams: [
                            expect.objectContaining({
                                type: 'crossLineClick',
                                crossLineId: 'blue-line',
                                axisId: 'myX',
                                direction: 'x',
                                value: 'May',
                            }),
                            expect.objectContaining({
                                type: 'crossLineClick',
                                crossLineId: 'grey-range',
                                axisId: 'myX',
                                direction: 'x',
                                range: ['Mar', 'Jul'],
                            }),
                            expect.objectContaining({
                                type: 'crossLineClick',
                                crossLineId: 'CrossLine-3',
                                axisId: 'myY',
                                direction: 'y',
                                value: 8,
                            }),
                        ],
                    })
                );
                expect(chartClick).toHaveBeenCalledTimes(0);
                expect(chartCrossLineClick).toHaveBeenCalledTimes(1);
                expect(chartSeriesNodeClick).toHaveBeenCalledTimes(0);
                expect(seriesSeriesNodeClick).toHaveBeenCalledTimes(0);
            });
            it('TC7: a double-click brands the root and every entry with the double-click type', async () => {
                await doubleClickAction(505, 130)(chart);
                expect(chartCrossLineDoubleClick).toHaveBeenCalledWith(
                    expect.objectContaining({
                        // Entries track `event.type`, so they read `crossLineDoubleClick` here, not `crossLineClick`.
                        type: 'crossLineDoubleClick',
                        crossLineId: 'blue-line',
                        allMatchedParams: [
                            expect.objectContaining({ type: 'crossLineDoubleClick', crossLineId: 'blue-line' }),
                            expect.objectContaining({ type: 'crossLineDoubleClick', crossLineId: 'grey-range' }),
                            expect.objectContaining({ type: 'crossLineDoubleClick', crossLineId: 'CrossLine-3' }),
                        ],
                    })
                );
            });
            it('a series node under the pointer wins over the cross lines it overlaps', async () => {
                // The May bar sits under the blue line and inside the grey range band.
                await clickAction(505, 470)(chart);
                const expected = expect.objectContaining({
                    type: 'seriesNodeClick',
                    datum: { x: 'May', y: 3 },
                    allMatchedParams: [
                        expect.objectContaining({ type: 'seriesNodeClick', datum: { x: 'May', y: 3 } }),
                        expect.objectContaining({ type: 'crossLineClick', crossLineId: 'blue-line', value: 'May' }),
                        expect.objectContaining({
                            type: 'crossLineClick',
                            crossLineId: 'grey-range',
                            range: ['Mar', 'Jul'],
                        }),
                    ],
                });
                expect(seriesSeriesNodeClick).toHaveBeenCalledWith(expected);
                expect(chartSeriesNodeClick).toHaveBeenCalledWith(expected);
                expect(chartCrossLineClick).toHaveBeenCalledTimes(0);
                expect(chartClick).toHaveBeenCalledTimes(0);
            });
            it('a cross line wins over a series node under the pointer that nothing listens to', async () => {
                chart.destroy();
                chart = deproxy(
                    await createChart({
                        data: [{ x: 'May', y: 3 }],
                        series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                        axes: {
                            myX: {
                                type: 'category',
                                crossLines: [{ id: 'blue-line', type: 'line', value: 'May', strokeWidth: 2 }],
                            },
                            myY: { type: 'number' },
                        },
                        listeners: { crossLineClick: chartCrossLineClick },
                    })
                );
                const { x, y, width, height } = chart.seriesRect!;
                await clickAction(x + width / 2, y + height - 10)(chart);
                expect(chartCrossLineClick).toHaveBeenCalledWith(
                    expect.objectContaining({
                        type: 'crossLineClick',
                        crossLineId: 'blue-line',
                        allMatchedParams: [
                            expect.objectContaining({ type: 'crossLineClick', crossLineId: 'blue-line' }),
                            expect.objectContaining({ type: 'seriesNodeClick', datum: { x: 'May', y: 3 } }),
                        ],
                    })
                );
            });
            it.each([
                { gesture: 'double-click', nodeListener: 'seriesNodeClick', crossLineListener: 'crossLineDoubleClick' },
                { gesture: 'click', nodeListener: 'seriesNodeDoubleClick', crossLineListener: 'crossLineClick' },
            ] as const)(
                'a cross line wins a $gesture over a series node that only has a $nodeListener listener',
                async ({ gesture, nodeListener, crossLineListener }) => {
                    const crossLineListenerFn = vi.fn();
                    chart.destroy();
                    chart = deproxy(
                        await createChart({
                            data: [{ x: 'May', y: 3 }],
                            series: [{ type: 'bar', xKey: 'x', yKey: 'y', listeners: { [nodeListener]: vi.fn() } }],
                            axes: {
                                myX: {
                                    type: 'category',
                                    crossLines: [{ id: 'blue-line', type: 'line', value: 'May', strokeWidth: 2 }],
                                },
                                myY: { type: 'number' },
                            },
                            listeners: { [crossLineListener]: crossLineListenerFn },
                        })
                    );
                    const { x, y, width, height } = chart.seriesRect!;
                    const action = gesture === 'click' ? clickAction : doubleClickAction;
                    await action(x + width / 2, y + height - 10)(chart);
                    expect(crossLineListenerFn).toHaveBeenCalledWith(
                        expect.objectContaining({ type: crossLineListener, crossLineId: 'blue-line' })
                    );
                }
            );
            it('a cross line wins over a series node only within `nodeClickRange`', async () => {
                chart.destroy();
                chart = deproxy(
                    await createChart({
                        data: [
                            { x: 'Jan', y: 8 },
                            { x: 'Mar', y: 6 },
                            { x: 'May', y: 3 },
                            { x: 'Jul', y: 9 },
                        ],
                        series: [
                            {
                                type: 'bar',
                                xKey: 'x',
                                yKey: 'y',
                                nodeClickRange: 'nearest',
                                listeners: { seriesNodeClick: seriesSeriesNodeClick },
                            },
                        ],
                        axes: {
                            myX: {
                                type: 'category',
                                crossAt: { value: 0 },
                                crossLines: [
                                    { id: 'blue-line', type: 'line', value: 'May', stroke: 'blue', strokeWidth: 2 },
                                ],
                            },
                            myY: { type: 'number' },
                        },
                        listeners: { crossLineClick: chartCrossLineClick, seriesNodeClick: chartSeriesNodeClick },
                    })
                );
                // Above the May bar, on the blue line.
                await clickAction(505, 130)(chart);
                expect(chartCrossLineClick).toHaveBeenCalledWith(
                    expect.objectContaining({
                        type: 'crossLineClick',
                        crossLineId: 'blue-line',
                        allMatchedParams: [
                            expect.objectContaining({ type: 'crossLineClick', crossLineId: 'blue-line' }),
                            expect.objectContaining({ type: 'seriesNodeClick' }),
                        ],
                    })
                );
                expect(chartSeriesNodeClick).toHaveBeenCalledTimes(0);
                expect(seriesSeriesNodeClick).toHaveBeenCalledTimes(0);
            });
            it('clicking Jan bar fires series-node click listeners', async () => {
                await clickAction(140, 255)(chart);
                expect(chartClick).toHaveBeenCalledTimes(0);
                expect(chartCrossLineClick).toHaveBeenCalledTimes(0);
                expect(chartSeriesNodeClick).toHaveBeenCalledTimes(1);
                expect(seriesSeriesNodeClick).toHaveBeenCalledTimes(1);
            });
            it('clicking empty series-area point fire chart click listener', async () => {
                await clickAction(140, 60)(chart);
                expect(chartClick).toHaveBeenCalledTimes(1);
                expect(chartCrossLineClick).toHaveBeenCalledTimes(0);
                expect(chartSeriesNodeClick).toHaveBeenCalledTimes(0);
                expect(seriesSeriesNodeClick).toHaveBeenCalledTimes(0);
            });
        });

        describe('non-interactive cross-lines fire chart and series-node click', () => {
            let seriesSeriesNodeClick: ViFn;
            let chartSeriesNodeClick: ViFn;
            let chartClick: ViFn;

            beforeEach(async () => {
                seriesSeriesNodeClick = vi.fn();
                chartSeriesNodeClick = vi.fn();
                chartClick = vi.fn();

                chart = deproxy(
                    await createChart({
                        data: [
                            { x: 'Jan', y: 8 },
                            { x: 'Mar', y: 6 },
                            { x: 'May', y: 3 },
                            { x: 'Jul', y: 9 },
                        ],
                        series: [
                            {
                                type: 'bar',
                                xKey: 'x',
                                yKey: 'y',
                                listeners: { seriesNodeClick: seriesSeriesNodeClick },
                            },
                        ],
                        axes: {
                            myX: {
                                type: 'category',
                                crossAt: { value: 0 },
                                crossLines: [
                                    { id: 'blue-line', type: 'line', value: 'May', stroke: 'blue', strokeWidth: 2 },
                                    { id: 'grey-range', type: 'range', range: ['Mar', 'Jul'], strokeWidth: 2 },
                                ],
                            },
                            myY: {
                                type: 'number',
                                // No user-option `id`; Use auto-generated id.
                                crossLines: [{ type: 'line', value: 8, stroke: 'lime', strokeWidth: 2 }],
                            },
                        },
                        listeners: {
                            click: chartClick,
                            seriesNodeClick: chartSeriesNodeClick,
                            // `crossLineClick` omitted
                        },
                    })
                );
            });
            it('click Jan bar', async () => {
                await clickAction(140, 255)(chart);
                expect(seriesSeriesNodeClick).toHaveBeenCalledTimes(1);
                expect(chartSeriesNodeClick).toHaveBeenCalledTimes(1);
                expect(chartClick).toHaveBeenCalledTimes(0);
            });
            it('click chart on lime cross-line', async () => {
                await clickAction(209, 127)(chart);
                expect(seriesSeriesNodeClick).toHaveBeenCalledTimes(0);
                expect(chartSeriesNodeClick).toHaveBeenCalledTimes(0);
                expect(chartClick).toHaveBeenCalledTimes(1);
            });
            it('click May bar on blue cross-line', async () => {
                await clickAction(505, 470)(chart);
                expect(seriesSeriesNodeClick).toHaveBeenCalledTimes(1);
                expect(chartSeriesNodeClick).toHaveBeenCalledTimes(1);
                expect(chartClick).toHaveBeenCalledTimes(0);
            });
            it('AC4i: a series-node win reports the cross lines it overlaps', async () => {
                await clickAction(505, 470)(chart);
                const expected = expect.objectContaining({
                    // The series node still wins the event, so it carries the root params.
                    type: 'seriesNodeClick',
                    datum: { x: 'May', y: 3 },
                    allMatchedParams: [
                        expect.objectContaining({
                            type: 'seriesNodeClick',
                            datum: { x: 'May', y: 3 },
                        }),
                        expect.objectContaining({
                            type: 'crossLineClick',
                            crossLineId: 'blue-line',
                            value: 'May',
                        }),
                        expect.objectContaining({
                            type: 'crossLineClick',
                            crossLineId: 'grey-range',
                            range: ['Mar', 'Jul'],
                        }),
                    ],
                });
                expect(seriesSeriesNodeClick).toHaveBeenCalledWith(expected);
                expect(chartSeriesNodeClick).toHaveBeenCalledWith(expected);
                // TC7: no entry carries the old `clickedOn` discriminant.
                const [event] = seriesSeriesNodeClick.mock.calls[0];
                for (const params of [event, ...event.allMatchedParams]) {
                    expect(params).not.toHaveProperty('clickedOn');
                }
            });
            it('AC4ii: a series-node click clear of any cross line reports only itself', async () => {
                await clickAction(140, 255)(chart);
                const expected = expect.objectContaining({
                    type: 'seriesNodeClick',
                    datum: { x: 'Jan', y: 8 },
                    allMatchedParams: [expect.objectContaining({ type: 'seriesNodeClick', datum: { x: 'Jan', y: 8 } })],
                });
                expect(seriesSeriesNodeClick).toHaveBeenCalledWith(expected);
                expect(chartSeriesNodeClick).toHaveBeenCalledWith(expected);
            });
        });
    });

    describe('TC1: secondary axes', () => {
        it('a cross line on a secondary axis reports that axis key', async () => {
            const click = vi.fn();
            chart = deproxy(
                await createChart({
                    data: [
                        { x: 'Jan', y: 2, y2: 400 },
                        { x: 'Feb', y: 8, y2: 700 },
                    ],
                    series: [
                        { type: 'line', xKey: 'x', yKey: 'y' },
                        { type: 'line', xKey: 'x', yKey: 'y2', yKeyAxis: 'ySecondary' },
                    ],
                    axes: {
                        x: { type: 'category' },
                        y: { type: 'number', position: 'left' },
                        ySecondary: {
                            type: 'number',
                            position: 'right',
                            min: 0,
                            max: 1000,
                            crossLines: [{ id: 'volume-band', type: 'range', range: [0, 1000], listeners: { click } }],
                        },
                    },
                })
            );

            await clickAction(CENTRE_X, CENTRE_Y)(chart);

            expect(click).toHaveBeenCalledWith(
                expect.objectContaining({ crossLineId: 'volume-band', axisId: 'ySecondary', direction: 'y' })
            );
        });
    });

    describe('AC7: axis-level and chart-level listeners', () => {
        it('the same event reaches the cross line, the axis and the chart', async () => {
            const crossLineClick = vi.fn();
            const axisClick = vi.fn();
            const chartClick = vi.fn();
            chart = deproxy(
                await createChart(
                    fullRangeOptions({
                        listeners: { crossLineClick: chartClick },
                        axes: {
                            x: { type: 'category' },
                            y: {
                                type: 'number',
                                min: FULL_RANGE[0],
                                max: FULL_RANGE[1],
                                listeners: { crossLineClick: axisClick },
                                crossLines: [rangeCrossLine({ click: crossLineClick }, 'band')],
                            },
                        },
                    })
                )
            );

            await clickAction(CENTRE_X, CENTRE_Y)(chart);

            const expected = expect.objectContaining({ type: 'crossLineClick', crossLineId: 'band' });

            expect(crossLineClick).toHaveBeenCalledTimes(1);
            expect(crossLineClick).toHaveBeenCalledWith(expected);

            expect(axisClick).toHaveBeenCalledTimes(1);
            expect(axisClick).toHaveBeenCalledWith(expected);

            expect(chartClick).toHaveBeenCalledTimes(1);
            expect(chartClick).toHaveBeenCalledWith(expected);
        });

        it('axis-level `crossLineDoubleClick` fires on double click', async () => {
            const axisDoubleClick = vi.fn();
            chart = deproxy(
                await createChart(
                    fullRangeOptions({
                        axes: {
                            x: { type: 'category' },
                            y: {
                                type: 'number',
                                min: FULL_RANGE[0],
                                max: FULL_RANGE[1],
                                listeners: { crossLineDoubleClick: axisDoubleClick },
                                crossLines: [rangeCrossLine()],
                            },
                        },
                    })
                )
            );

            await doubleClickAction(CENTRE_X, CENTRE_Y)(chart);

            expect(axisDoubleClick).toHaveBeenCalledTimes(1);
        });
    });

    describe('callback context', () => {
        it('the axis context wins over the chart context', async () => {
            const click = vi.fn();
            chart = deproxy(
                await createChart(
                    fullRangeOptions({
                        context: 'chart-context',
                        axes: {
                            x: { type: 'category' },
                            y: {
                                type: 'number',
                                min: FULL_RANGE[0],
                                max: FULL_RANGE[1],
                                context: 'axis-context',
                                crossLines: [rangeCrossLine({ click })],
                            },
                        },
                    })
                )
            );

            await clickAction(CENTRE_X, CENTRE_Y)(chart);

            expect(click).toHaveBeenCalledWith(expect.objectContaining({ context: 'axis-context' }));
        });

        it('the chart context is used when the axis has none', async () => {
            const click = vi.fn();
            chart = deproxy(
                await createChart(
                    fullRangeOptions({
                        context: 'chart-context',
                        axes: {
                            x: { type: 'category' },
                            y: {
                                type: 'number',
                                min: FULL_RANGE[0],
                                max: FULL_RANGE[1],
                                crossLines: [rangeCrossLine({ click })],
                            },
                        },
                    })
                )
            );

            await clickAction(CENTRE_X, CENTRE_Y)(chart);

            expect(click).toHaveBeenCalledWith(expect.objectContaining({ context: 'chart-context' }));
        });

        it('the chart listener gets the axis context with no other listener registered', async () => {
            const chartClick = vi.fn();
            chart = deproxy(
                await createChart(
                    fullRangeOptions({
                        context: 'chart-context',
                        listeners: { crossLineClick: chartClick },
                        axes: {
                            x: { type: 'category' },
                            y: {
                                type: 'number',
                                min: FULL_RANGE[0],
                                max: FULL_RANGE[1],
                                context: 'axis-context',
                                crossLines: [rangeCrossLine()],
                            },
                        },
                    })
                )
            );

            await clickAction(CENTRE_X, CENTRE_Y)(chart);

            expect(chartClick).toHaveBeenCalledWith(expect.objectContaining({ context: 'axis-context' }));
        });
    });

    describe('option updates', () => {
        it('a replaced listener is invoked instead of the previous one', async () => {
            const first = vi.fn();
            const second = vi.fn();
            const build = (click: () => void) =>
                fullRangeOptions({
                    axes: {
                        x: { type: 'category' },
                        y: {
                            type: 'number',
                            min: FULL_RANGE[0],
                            max: FULL_RANGE[1],
                            crossLines: [rangeCrossLine({ click })],
                        },
                    },
                });

            chart = deproxy(await createChart(build(first)));
            await chart.publicApi!.update(build(second));

            await clickAction(CENTRE_X, CENTRE_Y)(chart);

            expect(first).not.toHaveBeenCalled();
            expect(second).toHaveBeenCalledTimes(1);
        });
    });

    describe('range clamped to the domain', () => {
        const MONTHS = Array.from({ length: 6 }, (_, i) => new Date(2026, i, 1));

        async function createBandChart(...ranges: Array<[Date, Date]>) {
            chart = deproxy(
                await createChart({
                    data: MONTHS.map((date, i) => ({ date, value: i + 1 })),
                    series: [{ type: 'bar', xKey: 'date', yKey: 'value' }],
                    axes: {
                        x: {
                            type: 'unit-time',
                            position: 'bottom',
                            paddingOuter: 0,
                            crossLines: ranges.map((range) => ({
                                type: 'range' as const,
                                range,
                                label: { text: 'Range' },
                            })),
                        },
                        y: { type: 'number', position: 'left' },
                    },
                })
            );
            const [crossLine] = getCrossLinesPlugin(chart.axes.findById('x')!)!.getInstances();
            return crossLine;
        }

        it('renders ranges clamped at both ends of the domain', async () => {
            await createBandChart([new Date(2025, 10, 1), MONTHS[0]], [new Date(2026, 5, 5), new Date(2026, 5, 20)]);
            await compare();
        });

        it('keeps the first band of a range that starts before the domain', async () => {
            const crossLine = await createBandChart([new Date(2025, 10, 1), MONTHS[0]]);

            expect(crossLine.rangeGroup.visible).toBe(true);
            const [rangeNode] = crossLine.rangeGroup.children();
            const box = Transformable.toCanvas(rangeNode);
            expect(box.x).toBeCloseTo(chart.seriesRect!.x);
            expect(box.width).toBeGreaterThanOrEqual(crossLine.scale!.bandwidth!);
        });

        it('keeps a range that lies inside the last band', async () => {
            const crossLine = await createBandChart([new Date(2026, 5, 5), new Date(2026, 5, 20)]);

            expect(crossLine.rangeGroup.visible).toBe(true);
            const [rangeNode] = crossLine.rangeGroup.children();
            const box = Transformable.toCanvas(rangeNode);
            expect(box.x + box.width).toBeCloseTo(chart.seriesRect!.x + chart.seriesRect!.width);
            expect(box.width).toBeGreaterThanOrEqual(crossLine.scale!.bandwidth!);
        });

        it('hides a range that ends before the domain', async () => {
            const crossLine = await createBandChart([new Date(2025, 9, 1), new Date(2025, 10, 1)]);

            expect(crossLine.rangeGroup.visible).toBe(false);
            expect(crossLine.labelGroup.visible).toBe(false);
        });
    });

    describe('AG-7486: label overflow', () => {
        const xAxisLinePlacements: AgCartesianCrossLineLabelPlacement[] = [
            'top',
            'bottom',
            'left',
            'right',
            'left-top',
            'left-bottom',
            'right-top',
            'right-bottom',
            'inside',
            'inside-top',
            'inside-bottom',
        ];
        const xAxisPlacements: Record<CrossLineType, AgCartesianCrossLineLabelPlacement[]> = {
            line: xAxisLinePlacements,
            range: [
                ...xAxisLinePlacements,
                'top-left',
                'top-right',
                'bottom-left',
                'bottom-right',
                'inside-left',
                'inside-right',
                'inside-top-left',
                'inside-top-right',
                'inside-bottom-left',
                'inside-bottom-right',
            ],
        };

        function crossLineOptions(
            type: CrossLineType,
            label: Partial<NormalisedAxisCrossLineLabelOptions>
        ): NormalisedAxisCrossLineOptions {
            const style = { enabled: true, stroke: 'black', strokeWidth: 1 };
            const fullLabel: NormalisedAxisCrossLineLabelOptions = {
                enabled: true,
                text: 'A long enough label',
                fontSize: 12,
                fontFamily: 'sans-serif',
                fontWeight: 'normal',
                padding: 5,
                spacing: 5,
                color: 'black',
                cornerRadius: 0,
                ...label,
            };
            return type === 'line'
                ? { ...style, type, value: 0, label: fullLabel }
                : { ...style, type, range: [0, 1], label: fullLabel };
        }

        function unitCrossLine() {
            const axisCtx = {
                domManager: { isRtl: false },
                logger: { warnOnce() {} },
                parent: { position: 'bottom' },
            };
            // A stub of the context members the unit under test reads, not a full axis context.
            const crossLine = new CartesianCrossLine(axisCtx as unknown as DynamicContext<CrossLinesRegistry>);
            crossLine.scale = new LinearScale();
            crossLine.scale.domain = [0, 10];
            crossLine.scale.range = [0, 100];
            crossLine.gridLength = 100;
            return crossLine;
        }

        function crossLineWith(
            overflow: CrossLineLabelOverflow,
            placement: AgCartesianCrossLineLabelPlacement,
            type: CrossLineType
        ) {
            const crossLine = unitCrossLine();
            crossLine.applyOptions(crossLineOptions(type, { overflow, placement }));
            crossLine.calculateLayout(true);
            return crossLine;
        }

        function paddingFor(
            overflow: CrossLineLabelOverflow,
            placement: AgCartesianCrossLineLabelPlacement,
            type: CrossLineType
        ) {
            const into: Partial<Record<CrossLineLabelPosition, number>> = {};
            crossLineWith(overflow, placement, type).calculatePadding(into);
            return into;
        }

        it.each(['line', 'range'] as const)(
            'pad-chart reserves space for an outside label on a %s cross line',
            (type) => {
                const reserved = xAxisPlacements[type].filter((placement) => {
                    const into = paddingFor('pad-chart', placement, type);
                    return Object.values(into).some((v) => (v ?? 0) > 0);
                });

                // Guards against a vacuous realign/clip assertion below: pad-chart must actually pad somewhere.
                expect(reserved.length).toBeGreaterThan(0);
            }
        );

        it('an unset overflow pads as pad-chart does', () => {
            const crossLine = unitCrossLine();
            crossLine.applyOptions(crossLineOptions('line', { placement: 'top' }));
            crossLine.calculateLayout(true);

            const into: Partial<Record<CrossLineLabelPosition, number>> = {};
            crossLine.calculatePadding(into);

            expect(into).toEqual(paddingFor('pad-chart', 'top', 'line'));
            expect(Object.values(into).some((v) => (v ?? 0) > 0)).toBe(true);
        });

        it.each(['realign-text', 'clip-text'] as const)('%s reserves no space at any label placement', (overflow) => {
            for (const type of ['line', 'range'] as const) {
                for (const placement of xAxisPlacements[type]) {
                    expect({ overflow, type, placement, padding: paddingFor(overflow, placement, type) }).toEqual({
                        overflow,
                        type,
                        placement,
                        padding: {},
                    });
                }
            }
        });

        it('realign-text leaves the series area larger than pad-chart', async () => {
            const build = (overflow: CrossLineLabelOverflow): AgCartesianChartOptions => ({
                ...examples.LINE_CROSSLINES,
                axes: mapValues(examples.LINE_CROSSLINES.axes ?? {}, (axis: any) =>
                    axis.crossLines
                        ? {
                              ...axis,
                              crossLines: axis.crossLines.map((c: any) => ({
                                  ...c,
                                  label: { ...c.label, text: 'A long enough label', placement: 'top', overflow },
                              })),
                          }
                        : axis
                ),
            });

            chart = deproxy(await createChart(build('pad-chart')));
            const padded = getSeriesRect(chart).clone();

            await chart.publicApi!.update(build('realign-text'));
            const realigned = getSeriesRect(chart);

            expect(realigned.height).toBeGreaterThan(padded.height);
        });

        it('pad-chart reserves only the label extent the series area padding does not cover', async () => {
            const build = (labelEnabled: boolean, top: number): AgCartesianChartOptions => ({
                ...examples.LINE_CROSSLINES,
                seriesArea: { padding: { top } },
                axes: {
                    ...examples.LINE_CROSSLINES.axes,
                    x: {
                        ...examples.LINE_CROSSLINES.axes!.x,
                        crossLines: [
                            {
                                type: 'line',
                                value: 13,
                                label: { enabled: labelEnabled, text: 'Label', placement: 'top' },
                            },
                        ],
                    },
                },
            });
            const reservedFor = async (top: number) => {
                await chart.publicApi!.update(build(false, top));
                const withoutLabel = getSeriesRect(chart).y;
                await chart.publicApi!.update(build(true, top));
                return getSeriesRect(chart).y - withoutLabel;
            };

            chart = deproxy(await createChart(build(false, 0)));
            const labelExtent = await reservedFor(0);

            expect(labelExtent).toBeGreaterThan(10);
            expect(await reservedFor(10)).toBeCloseTo(labelExtent - 10);
            expect(await reservedFor(labelExtent + 10)).toBeCloseTo(0);
        });

        it('renders the chart when a label demands more room than is spare', async () => {
            // `placement: 'left'` on the left-hand axis pads horizontally, so a very wide label is what
            // outgrows the space available.
            const veryLongLabel = 'A'.repeat(400);
            const { x, y } = examples.LINE_CROSSLINES_AXES;

            chart = deproxy(
                await createChart({
                    ...examples.LINE_CROSSLINES,
                    axes: {
                        x,
                        y: {
                            ...y,
                            crossLines: [
                                { type: 'line', value: 0.87, label: { text: veryLongLabel, placement: 'left' } },
                            ],
                        },
                    },
                })
            );

            const seriesRect = getSeriesRect(chart);

            expect(chart.seriesRoot.visible).toBe(true);
            expect(seriesRect.width).toBeGreaterThan(0);
            expect(seriesRect.height).toBeGreaterThan(0);
        });

        it('clip-text truncates a label that would run past the container edge', async () => {
            const veryLongLabel = 'A cross line label far too long to fit the chart it is drawn on';
            const { x, y } = examples.LINE_CROSSLINES_AXES;
            const build = (overflow: CrossLineLabelOverflow): AgCartesianChartOptions => ({
                ...examples.LINE_CROSSLINES,
                axes: {
                    x,
                    y: {
                        ...y,
                        crossLines: [
                            {
                                type: 'line',
                                value: 0.87,
                                label: undocumentedLabel({ text: veryLongLabel, placement: 'left', overflow }),
                            },
                        ],
                    },
                },
            });

            chart = deproxy(await createChart(build('clip-text')));
            const clipped = crossLineLabelText(chart, 'y');

            expect(clipped).not.toEqual(veryLongLabel);
            expect(clipped.endsWith('\u2026')).toBe(true);
            expect(veryLongLabel.startsWith(clipped.slice(0, -1))).toBe(true);

            // Guards against the assertion above passing because the label never fits under any mode.
            await chart.publicApi!.update(build('realign-text'));

            expect(crossLineLabelText(chart, 'y')).toEqual(veryLongLabel);
        });

        it('clip-text shortens monotonically as the room runs out, ending at an ellipsis', async () => {
            // A rotated label extends along the axis's short side, which is the only direction whose room
            // a label spacing can exhaust; upright text is bounded by the far wider horizontal extent.
            const { x, y } = examples.LINE_CROSSLINES_AXES;
            const build = (spacing: number): AgCartesianChartOptions => ({
                ...examples.LINE_CROSSLINES,
                axes: {
                    y,
                    x: {
                        ...x,
                        crossLines: [
                            {
                                type: 'line',
                                value: 5,
                                label: undocumentedLabel({
                                    text: 'A cross line label',
                                    placement: 'top',
                                    overflow: 'clip-text',
                                    rotation: 90,
                                    spacing,
                                }),
                            },
                        ],
                    },
                },
            });

            chart = deproxy(await createChart(build(0)));
            const rendered = [crossLineLabelText(chart, 'x')];
            for (const spacing of [20, 40, 60, 200]) {
                await chart.publicApi!.update(build(spacing));
                rendered.push(crossLineLabelText(chart, 'x'));
            }

            // Room only ever shrinks, so neither may the text — a bound that stopped applying once the
            // room went negative would show up here as a jump back to the full label.
            const lengths = rendered.map((text) => text.length);
            expect(lengths).toEqual([...lengths].sort((a, b) => b - a));
            expect(rendered[0]).not.toEqual('\u2026');
            expect(rendered.at(-1)).toEqual('\u2026');
        });

        // Only `left`/`right` on a vertical axis and `top`/`bottom` on a horizontal one sit outside the
        // cross line, so these four cover every padding branch and all four anchor tables at once.
        type OverflowCase = { overflow: CrossLineLabelOverflow; label?: string };

        function overflowChart(
            xLine: OverflowCase,
            xRange: OverflowCase,
            yLine: OverflowCase,
            yRange: OverflowCase
        ): AgCartesianChartOptions {
            return {
                data: Array.from({ length: 11 }, (_, i) => ({ x: i, y: Math.sin(i / 2) * 40 + 50 })),
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                axes: {
                    x: {
                        type: 'number',
                        position: 'bottom',
                        crossLines: [
                            {
                                type: 'line',
                                value: 3,
                                stroke: 'red',
                                strokeWidth: 1,
                                label: undocumentedLabel({
                                    text: xLine.label ?? 'x line top',
                                    placement: 'top',
                                    fontSize: 24,
                                    overflow: xLine.overflow,
                                }),
                            },
                            {
                                type: 'range',
                                range: [6, 8],
                                stroke: 'green',
                                strokeWidth: 1,
                                fill: 'green',
                                fillOpacity: 0.2,
                                label: undocumentedLabel({
                                    text: xRange.label ?? 'x range bottom',
                                    placement: 'bottom',
                                    fontSize: 24,
                                    overflow: xRange.overflow,
                                }),
                            },
                        ],
                    },
                    y: {
                        type: 'number',
                        position: 'left',
                        crossLines: [
                            {
                                type: 'line',
                                value: 20,
                                stroke: 'blue',
                                strokeWidth: 1,
                                label: undocumentedLabel({
                                    text: yLine.label ?? 'y-axis line cross line',
                                    placement: 'left',
                                    overflow: yLine.overflow,
                                }),
                            },
                            {
                                type: 'range',
                                range: [70, 85],
                                stroke: 'orange',
                                strokeWidth: 1,
                                fill: 'orange',
                                fillOpacity: 0.2,
                                label: undocumentedLabel({
                                    text: yRange.label ?? 'y-axis range cross line',
                                    placement: 'right',
                                    overflow: yRange.overflow,
                                }),
                            },
                        ],
                    },
                },
            };
        }

        it('renders every padding branch under pad-chart', async () => {
            const padChart: OverflowCase = { overflow: 'pad-chart' };
            chart = deproxy(await createChart(overflowChart(padChart, padChart, padChart, padChart)));
            await compare();
        });

        it('renders every padding branch under realign-text', async () => {
            const realign: OverflowCase = { overflow: 'realign-text' };
            chart = deproxy(await createChart(overflowChart(realign, realign, realign, realign)));
            await compare();
        });

        it('renders mixed overflow modes alongside a label larger than the space available', async () => {
            chart = deproxy(
                await createChart(
                    overflowChart(
                        { overflow: 'pad-chart' },
                        { overflow: 'realign-text', label: 'x range underneath' },
                        { overflow: 'pad-chart', label: 'A'.repeat(400) },
                        { overflow: 'realign-text' }
                    )
                )
            );
            await compare();
        });
    });

    describe('label collision', () => {
        type SmallLabel = Parameters<typeof undocumentedLabel>[0];

        // Two labels above the same x value: a small one, and a large one that overlaps it and pads the
        // chart further.
        function collisionChart({
            alwaysShow = false,
            defaultPlacement = false,
            overlapAxisLabels = false,
            stroke = 'blue',
            small = {},
            values: [smallValue, largeValue] = [5, 5],
        }: {
            alwaysShow?: boolean;
            defaultPlacement?: boolean;
            overlapAxisLabels?: boolean;
            stroke?: string;
            small?: Partial<SmallLabel>;
            values?: [number, number];
        } = {}): AgCartesianChartOptions {
            return {
                data: Array.from({ length: 11 }, (_, i) => ({ x: i, y: i })),
                series: [{ type: 'line', xKey: 'x', yKey: 'y', stroke }],
                axes: {
                    x: {
                        type: 'number',
                        position: 'bottom',
                        crossLines: [
                            {
                                type: 'line',
                                value: smallValue,
                                label: undocumentedLabel({ text: 'A', fontSize: 10, ...small }),
                            },
                            {
                                type: 'line',
                                value: largeValue,
                                label: undocumentedLabel({
                                    text: 'LARGE LABEL',
                                    fontSize: 40,
                                    placement: defaultPlacement ? undefined : 'top',
                                    collision: { alwaysShow, collideWith: { axisLabels: overlapAxisLabels } },
                                }),
                            },
                        ],
                    },
                    y: { type: 'number', position: 'left' },
                },
            };
        }

        function labelsShown(axisId = 'x') {
            const axis = chart.axes.findById(axisId)!;
            return (getCrossLinesPlugin(axis)?.getInstances() ?? []).map((crossLine) => {
                const [crossLineLabel] = crossLine.labelGroup.children();
                return crossLineLabel.visible;
            });
        }

        it('hides a colliding label and releases the space it padded', async () => {
            chart = deproxy(await createChart(collisionChart({ alwaysShow: true })));
            const shownTop = chart.seriesRect!.y;
            expect(labelsShown()).toEqual([true, true]);

            await chart.publicApi!.update(collisionChart());

            expect(labelsShown()).toEqual([true, false]);
            expect(chart.seriesRect!.y).toBeLessThan(shownTop);
        });

        it('renders a colliding label hidden without the space it would pad', async () => {
            chart = deproxy(await createChart(collisionChart()));
            await compare();
        });

        it('moves a colliding label to the bottom by default when it may overlap the axis labels', async () => {
            chart = deproxy(await createChart(collisionChart({ defaultPlacement: true, overlapAxisLabels: true })));

            expect(labelsShown()).toEqual([true, true]);
            const [, large] = crossLineInstancesOf(chart, 'x');
            const { y } = Transformable.toCanvas(large.labelGroup);
            expect(y).toBeGreaterThan(chart.seriesRect!.y + chart.seriesRect!.height);
        });

        it('keeps a label outside the series area when nothing collides with it', async () => {
            chart = deproxy(await createChart(collisionChart({ small: { enabled: false } })));

            expect(labelsShown()[1]).toBe(true);
        });

        it('hides a label behind another droppable cross line label', async () => {
            chart = deproxy(await createChart(collisionChart({ small: { collision: { alwaysShow: false } } })));

            expect(labelsShown()).toEqual([true, false]);
        });

        it('hides a label behind a series label that is always shown', async () => {
            const seriesLabelChart = (enabled: boolean): AgCartesianChartOptions => ({
                data: Array.from({ length: 11 }, (_, i) => ({ x: i, y: 50 })),
                series: [
                    {
                        type: 'line',
                        xKey: 'x',
                        yKey: 'y',
                        marker: { enabled: false },
                        label: { enabled, collision: { alwaysShow: true } },
                    },
                ],
                axes: {
                    x: { type: 'number', position: 'bottom' },
                    y: {
                        type: 'number',
                        position: 'left',
                        crossLines: [
                            {
                                type: 'line',
                                value: 50,
                                label: undocumentedLabel({
                                    placement: 'inside',
                                    text: 'CROSSLINE LABEL',
                                    fontSize: 40,
                                    collision: { alwaysShow: false },
                                }),
                            },
                        ],
                    },
                },
            });

            chart = deproxy(await createChart(seriesLabelChart(false)));
            expect(labelsShown('y')).toEqual([true]);
            chart.destroy();

            chart = deproxy(await createChart(seriesLabelChart(true)));
            expect(labelsShown('y')).toEqual([false]);
        });

        it('settles on the same result when laid out again', async () => {
            chart = deproxy(await createChart(collisionChart()));
            await chart.publicApi!.update(collisionChart({ stroke: 'red' }));
            const settled = { top: chart.seriesRect!.y, shown: labelsShown() };

            await chart.publicApi!.update(collisionChart({ stroke: 'green' }));

            expect({ top: chart.seriesRect!.y, shown: labelsShown() }).toEqual(settled);
        });

        it('lets a label hidden by the re-layout keep the space it was padded', async () => {
            chart = deproxy(await createChart(collisionChart({ alwaysShow: true })));
            const [, crossLine] = getCrossLinesPlugin(chart.axes.findById('x')!)!.getInstances();

            crossLine.holdLabelPlacement!(true);
            crossLine.applyLabelPlacement!(true);
            crossLine.holdLabelPlacement!(false);

            // A hover re-applies the same solve, which must not read as a flip needing another layout.
            expect(crossLine.applyLabelPlacement!(true)).toBe(false);
        });

        it('lays a hidden label out once when it keeps its verdict', async () => {
            async function updateLabelsCallsOnLayout(options: AgCartesianChartOptions) {
                chart = deproxy(await createChart(options));
                const updateLabels = vi.spyOn(chart.ctx.labelManager, 'updateLabels');
                chart.update(ChartUpdateType.PERFORM_LAYOUT);
                await waitForChartStability(chart);
                return { calls: updateLabels.mock.calls.length, shown: labelsShown() };
            }

            const shown = await updateLabelsCallsOnLayout(collisionChart({ alwaysShow: true }));
            chart.destroy();
            const hidden = await updateLabelsCallsOnLayout(collisionChart());

            expect(hidden.shown).toEqual([true, false]);
            expect(hidden.calls).toBe(shown.calls);
        });

        it('shows a hidden label again once a resize clears what it collided with', async () => {
            const container = getDocument().createElement('div');
            getDocument().body.append(container);
            const options = prepareTestOptions(collisionChart({ values: [4.5, 6] }), container);
            delete options.width;
            delete options.height;
            // Bespoke: custom container, and the size is removed after preparation.
            chart = deproxy(AgCharts.create(options));

            const resizeTo = (width: number) => resizeChartContainer(chart, { width, height: 400, pixelRatio: 1 });

            try {
                await resizeTo(400);
                expect(labelsShown()).toEqual([true, false]);
                const hiddenTop = chart.seriesRect!.y;

                await resizeTo(1200);
                expect(labelsShown()).toEqual([true, true]);
                expect(chart.seriesRect!.y).toBeGreaterThan(hiddenTop);
            } finally {
                container.remove();
            }
        });

        const revenueTargetChart = (label: object): AgCartesianChartOptions => ({
            data: [182, 175, 198, 204, 221, 246, 268, 259, 231, 214, 205, 240].map((revenue, month) => ({
                month: new Date(2025, month, 1),
                revenue,
            })),
            series: [{ type: 'line', xKey: 'month', yKey: 'revenue', marker: { enabled: false } }],
            axes: {
                x: {
                    type: 'time',
                    crossLines: [
                        {
                            type: 'line',
                            value: new Date(2025, 2, 1),
                            stroke: 'red',
                            label: {
                                text: 'Annual Revenue Target: £250k per Month, reviewed quarterly by the finance team and then by the board of directors',
                                ...label,
                            },
                        },
                    ],
                },
                y: { type: 'number', label: { fontSize: 16 } },
            },
        });
        const shownTargetLabel = () => {
            const node = getCrossLineLabelNode(chart.axes.findById('x')!);
            expect(node?.visible).toBe(true);
            return node!;
        };
        const topAxisLabelBoxes = () => getAxisLabelNodes(chart, 'left').map((label) => Transformable.toCanvas(label));

        it('keeps the placement least buried by the axis labels when every placement collides', async () => {
            // Boxed, it collides by its box, which overlaps the top y-axis label at every placement, `top` the least.
            const boxedAt = (placement: AgCartesianCrossLineLabelPlacement[]) =>
                revenueTargetChart({ placement, border: { enabled: true } });

            chart = deproxy(await createChart(boxedAt(['left-top', 'top'])));
            const box = Transformable.toCanvas(shownTargetLabel());
            expect(box.y + box.height).toBeLessThanOrEqual(chart.seriesRect!.y);
            expect(topAxisLabelBoxes().some((label) => box.collidesBBox(label))).toBe(true);

            // The same placement either way round: centred where it was, not hung to one side of the line.
            await chart.publicApi!.update(boxedAt(['top', 'left-top']));
            const reordered = Transformable.toCanvas(shownTargetLabel());
            expect(reordered.x + reordered.width / 2).toBeCloseTo(box.x + box.width / 2, 0);
            expect(reordered.y).toBeCloseTo(box.y, 0);
        });

        it('shows a wrapped label whose lines clear the axis labels its box overlaps', async () => {
            // The box of each placement overlaps the top y-axis label; only `top`'s lines clear it.
            const unboxedAt = (placement: AgCartesianCrossLineLabelPlacement[]) =>
                revenueTargetChart({ placement, collision: { alwaysShow: false } });
            const expectLinesClearOverlappedAxisLabel = () => {
                const node = shownTargetLabel();
                const box = Transformable.toCanvas(node);
                expect(box.y + box.height).toBeLessThanOrEqual(chart.seriesRect!.y);
                const axisLabels = topAxisLabelBoxes();
                expect(axisLabels.some((label) => box.collidesBBox(label))).toBe(true);
                const lines = drawnCanvasLineBoxes(node);
                expect(lines.length).toBeGreaterThan(1);
                expect(lines.some((line) => axisLabels.some((label) => line.collidesBBox(label)))).toBe(false);
            };

            chart = deproxy(await createChart(unboxedAt(['left-top', 'top'])));
            expectLinesClearOverlappedAxisLabel();
            await compare();

            await chart.publicApi!.update(unboxedAt(['top', 'left-top']));
            expectLinesClearOverlappedAxisLabel();
        });

        it.each([
            ['overlap it', { value: 50, threshold: 0 }],
            ['sit within its threshold', { value: 54, threshold: 20 }],
        ])('falls back clear of the series labels placed after it that %s', async (_name, { value, threshold }) => {
            chart = deproxy(
                await createChart({
                    data: [18, 26, 47, 49, 48, 33, 24, 20].map((costs, month) => ({ month: `M${month}`, costs })),
                    series: [
                        {
                            type: 'bar',
                            xKey: 'month',
                            yKey: 'costs',
                            // Series labels may overlap the cross-line label, so only the cross-line label can move.
                            label: { placement: 'outside-end', collision: { collideWith: { crossLineLabels: true } } },
                        },
                    ],
                    axes: {
                        x: { type: 'category' },
                        y: {
                            type: 'number',
                            max: 60,
                            crossLines: [
                                {
                                    type: 'line',
                                    value,
                                    label: {
                                        text: 'Target Threshold',
                                        placement: ['inside', 'top', 'top-left'],
                                        collision: { threshold },
                                    },
                                },
                            ],
                        },
                    },
                })
            );

            const node = getCrossLineLabelNode(chart.axes.findById('y')!);
            expect(node?.visible).toBe(true);
            const box = Transformable.toCanvas(node!).grow(threshold);
            const seriesLabels = getSeriesSelectionNodes(chart, 'labelSelection')
                .filter((label) => label.visible)
                .map((label) => Transformable.toCanvas(label));
            expect(seriesLabels.length).toBeGreaterThan(0);
            expect(seriesLabels.filter((label) => box.collidesBBox(label))).toEqual([]);
            await compare();
        });
    });

    describe('label placement', () => {
        type PlacedLabelOptions = Parameters<typeof undocumentedLabel>[0];

        // Blockers sit on the same y-axis line, so the label under test must avoid them.
        function placementChart(
            placed: PlacedLabelOptions | undefined,
            blockers: PlacedLabelOptions['placement'][] = []
        ): AgCartesianChartOptions {
            const blockerLines = blockers.map((placement) => ({
                type: 'line' as const,
                value: 5,
                label: undocumentedLabel({ text: 'BLOCKER', fontSize: 20, placement }),
            }));
            const placedLine = placed == null ? [] : [{ type: 'line' as const, value: 5, label: placed }];
            return {
                data: Array.from({ length: 11 }, (_, i) => ({ x: i, y: i })),
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                axes: {
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'number', position: 'left', crossLines: [...blockerLines, ...placedLine] },
                },
            };
        }

        function placedLabelBox() {
            const crossLines = getCrossLinesPlugin(chart.axes.findById('y')!)!.getInstances();
            return crossLines.at(-1)!.getLabelBox?.();
        }

        it.each([
            ['dropped', { alwaysShow: false }],
            ['kept', { alwaysShow: true }],
        ])('moves a %s label to the next placement when the first collides', async (_, collision) => {
            chart = deproxy(
                await createChart(
                    placementChart({ text: 'PLACED', fontSize: 20, placement: ['right', 'inside-left'], collision }, [
                        'right',
                    ])
                )
            );

            const box = placedLabelBox();
            const seriesRect = chart.seriesRect!;
            expect(box).toBeDefined();
            expect(box!.x).toBeGreaterThanOrEqual(seriesRect.x);
            expect(box!.x + box!.width).toBeLessThan(seriesRect.x + seriesRect.width / 2);
        });

        it('pads the chart for the placement chosen', async () => {
            chart = deproxy(await createChart(placementChart(undefined, ['inside-left'])));
            const unpaddedWidth = chart.seriesRect!.width;
            chart.destroy();

            chart = deproxy(
                await createChart(
                    placementChart({ text: 'PLACED', fontSize: 20, placement: ['inside-left', 'right'] }, [
                        'inside-left',
                    ])
                )
            );

            const box = placedLabelBox();
            const seriesRect = chart.seriesRect!;
            expect(box).toBeDefined();
            expect(seriesRect.width).toBeLessThan(unpaddedWidth);
            expect(box!.x).toBeGreaterThanOrEqual(seriesRect.x + seriesRect.width);
            expect(box!.x + box!.width).toBeLessThanOrEqual(chart.ctx.scene.width);
        });

        it('keeps a label equally blocked at every placement at its first', async () => {
            chart = deproxy(
                await createChart(
                    placementChart({ text: 'PLACED', fontSize: 20, placement: ['inside-left', 'inside-right'] }, [
                        'inside-left',
                        'inside-right',
                    ])
                )
            );

            const box = placedLabelBox();
            const seriesRect = chart.seriesRect!;
            expect(box).toBeDefined();
            expect(box!.x + box!.width).toBeLessThan(seriesRect.x + seriesRect.width / 2);
        });

        it('keeps a label that fits nowhere at its least blocked placement', async () => {
            const blocker = (text: string, fontSize: number, placement: 'inside-left' | 'inside-right') => ({
                type: 'line' as const,
                value: 5,
                label: undocumentedLabel({ text, fontSize, placement }),
            });
            const options = placementChart({
                text: 'PLACED',
                fontSize: 20,
                placement: ['inside-left', 'inside-right'],
            });
            // `options.axes.y` is declared as a union of every axis type; this chart's y axis is the number axis.
            const y = options.axes!.y as AgNumberAxisOptions;
            chart = deproxy(
                await createChart({
                    ...options,
                    axes: {
                        ...options.axes,
                        y: {
                            ...y,
                            crossLines: [
                                blocker('BLOCKER BLOCKER', 20, 'inside-left'),
                                blocker('B', 8, 'inside-right'),
                                ...y.crossLines!,
                            ],
                        },
                    },
                })
            );

            const box = placedLabelBox();
            const seriesRect = chart.seriesRect!;
            expect(box).toBeDefined();
            expect(box!.x).toBeGreaterThan(seriesRect.x + seriesRect.width / 2);
        });

        it('tests a clip-text fallback with the text it renders at that placement', async () => {
            const label = {
                text: 'A cross line label far too long to fit beside the chart',
                overflow: 'clip-text',
            } as const;
            chart = deproxy(
                await createChart(placementChart(undocumentedLabel({ ...label, placement: 'inside-left' })))
            );
            const rendered = placedLabelBox()!;
            chart.destroy();

            chart = deproxy(
                await createChart(placementChart(undocumentedLabel({ ...label, placement: ['right', 'inside-left'] })))
            );
            const seriesRect = chart.seriesRect!;
            const crossLine = getCrossLinesPlugin(chart.axes.findById('y')!)!.getInstances().at(-1)!;
            const [atRight, atInsideLeft] = crossLine.getLabelDatum!(seriesRect)!.positionedCandidates!;

            expect(atRight.box.width).toBeLessThan(rendered.width);
            expect(atInsideLeft.box.x + seriesRect.x).toBeCloseTo(rendered.x);
            expect(atInsideLeft.box.width).toBeCloseTo(rendered.width);
        });

        it('settles on the same placement when laid out again', async () => {
            const options = placementChart({ text: 'PLACED', fontSize: 20, placement: ['inside-left', 'right'] }, [
                'inside-left',
            ]);
            chart = deproxy(await createChart(options));
            const settled = { seriesRect: chart.seriesRect!.clone(), box: placedLabelBox() };

            await chart.publicApi!.update(prepareTestOptions({ ...options, title: { text: 'Again' } }));
            const again = placedLabelBox();

            expect(again!.x - chart.seriesRect!.x).toBeCloseTo(settled.box!.x - settled.seriesRect.x);
            expect(chart.seriesRect!.width).toBeCloseTo(settled.seriesRect.width);
        });

        it('moves a label off another axis label that has a single placement', async () => {
            // Both labels sit above the middle of the series area, so one of them has to give way.
            const label = (placement: PlacedLabelOptions['placement']) =>
                undocumentedLabel({ text: 'PLACED', fontSize: 20, placement });
            chart = deproxy(
                await createChart({
                    padding: { top: 40 },
                    data: Array.from({ length: 11 }, (_, i) => ({ x: i, y: i })),
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    axes: {
                        x: {
                            type: 'number',
                            position: 'bottom',
                            crossLines: [{ type: 'line', value: 5, label: label(['top', 'bottom']) }],
                        },
                        y: {
                            type: 'number',
                            position: 'left',
                            crossLines: [{ type: 'line', value: 10, label: label('top') }],
                        },
                    },
                })
            );

            const box = (axisId: string) =>
                getCrossLinesPlugin(chart.axes.findById(axisId)!)!.getInstances()[0].getLabelBox?.();
            const seriesRect = chart.seriesRect!;
            expect(box('y')!.y + box('y')!.height).toBeLessThanOrEqual(seriesRect.y);
            expect(box('x')!.y).toBeGreaterThanOrEqual(seriesRect.y + seriesRect.height);
            await compare();
        });

        it('places an `end` label right of the series area in a left-to-right chart', async () => {
            chart = deproxy(await createChart(placementChart({ text: 'PLACED', placement: 'end' })));

            const box = placedLabelBox();
            expect(box).toBeDefined();
            expect(box!.x).toBeGreaterThanOrEqual(chart.seriesRect!.x + chart.seriesRect!.width);
        });

        it('places an `end` label left of the series area in a right-to-left chart', async () => {
            chart = deproxy(
                await createChart({ ...placementChart({ text: 'PLACED', placement: 'end' }), enableRtl: true })
            );

            const box = placedLabelBox();
            expect(box).toBeDefined();
            expect(box!.x + box!.width).toBeLessThanOrEqual(chart.seriesRect!.x);
        });

        it('resolves a placement array supplied through a theme override', async () => {
            const options = placementChart({ text: 'PLACED', fontSize: 20 }, ['right']);
            chart = deproxy(
                await createChart({
                    ...options,
                    axes: { ...options.axes, x: { ...options.axes!.x, crossLines: [] } },
                    theme: {
                        overrides: {
                            common: {
                                axes: { number: { crossLines: { label: { placement: ['right', 'inside-left'] } } } },
                            },
                        },
                    },
                })
            );

            const box = placedLabelBox();
            const seriesRect = chart.seriesRect!;
            expect(box).toBeDefined();
            expect(box!.x).toBeGreaterThanOrEqual(seriesRect.x);
            expect(box!.x + box!.width).toBeLessThan(seriesRect.x + seriesRect.width / 2);
        });

        it('places a label by the physical side whichever way the axis runs', async () => {
            const options = placementChart({ text: 'PLACED', placement: 'right' });
            chart = deproxy(
                await createChart({
                    ...options,
                    axes: { ...options.axes, x: { ...options.axes!.x, reverse: true } },
                })
            );

            const box = placedLabelBox();
            expect(box).toBeDefined();
            expect(box!.x).toBeGreaterThanOrEqual(chart.seriesRect!.x + chart.seriesRect!.width);
        });

        it('keeps the fallback placement across layouts when the first overflows the chart', async () => {
            chart = deproxy(
                await createChart({
                    data: Array.from({ length: 11 }, (_, i) => ({ x: i, y: i })),
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    axes: {
                        x: {
                            type: 'number',
                            position: 'bottom',
                            crossLines: [
                                {
                                    type: 'line',
                                    value: 0,
                                    label: {
                                        text: 'A LONG CROSS LINE LABEL',
                                        fontSize: 20,
                                        wrapping: 'never',
                                        truncate: false,
                                        placement: ['top', 'right-top'],
                                    },
                                },
                            ],
                        },
                        y: { type: 'number', position: 'left' },
                    },
                })
            );
            const labelBox = () => getCrossLinesPlugin(chart.axes.findById('x')!)!.getInstances()[0].getLabelBox?.();
            const settled = labelBox();
            expect(settled).toBeDefined();
            expect(settled!.x).toBeGreaterThanOrEqual(chart.seriesRect!.x);

            for (let layout = 0; layout < 2; layout++) {
                chart.update(ChartUpdateType.PERFORM_LAYOUT);
                await waitForChartStability(chart);
                const again = labelBox();
                expect(again!.x).toBeCloseTo(settled!.x);
                expect(again!.y).toBeCloseTo(settled!.y);
            }
        });

        it('ignores a placement that does not apply to the axis, with a warning', async () => {
            chart = deproxy(await createChart(placementChart({ text: 'PLACED', placement: ['left-top', 'right'] })));

            const box = placedLabelBox();
            expect(box!.x).toBeGreaterThanOrEqual(chart.seriesRect!.x + chart.seriesRect!.width);
            expectWarningsCalls().toEqual([
                [
                    expect.stringMatching(
                        /^AG Charts - Placement `left-top` does not apply to a line cross line on a y axis and is ignored; expecting one of `top`/
                    ),
                ],
            ]);
        });

        it.each([
            ['x', 'left-top'],
            ['y', 'top-left'],
        ] as const)('keeps a %s-axis placement on the same side when the axis is reversed', async (axis, placement) => {
            const labelBox = async (reverse: boolean) => {
                const crossLines = [{ type: 'line' as const, value: 5, label: { text: 'PLACED', placement } }];
                chart = deproxy(
                    await createChart({
                        data: Array.from({ length: 11 }, (_, i) => ({ x: i, y: i })),
                        series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                        axes: {
                            x: { type: 'number', position: 'bottom', ...(axis === 'x' && { reverse, crossLines }) },
                            y: { type: 'number', position: 'left', ...(axis === 'y' && { reverse, crossLines }) },
                        },
                    })
                );
                const box = getCrossLinesPlugin(chart.axes.findById(axis)!)!.getInstances()[0].getLabelBox?.();
                chart.destroy();
                return box;
            };

            const box = await labelBox(false);
            expect(box).toBeDefined();
            expect(await labelBox(true)).toEqual(box);
        });
    });

    describe('series labels avoiding cross line labels', () => {
        // Every datum shares a y value, so the series labels form one row across the cross line's own
        // position, which puts them in the way whenever they may overlap the cross line label.
        function reservationChart(
            label: Partial<AgCartesianCrossLineLabelOptions>,
            avoided: boolean,
            collideWith: AgSeriesLabelCollideWithOptions = { crossLineLabels: !avoided }
        ): AgCartesianChartOptions {
            return {
                data: Array.from({ length: 11 }, (_, i) => ({ x: i, y: 50 })),
                series: [
                    {
                        type: 'line',
                        xKey: 'x',
                        yKey: 'y',
                        label: {
                            enabled: true,
                            placement: ['bottom', 'top'],
                            collision: { collideWith },
                        },
                    },
                ],
                axes: {
                    x: { type: 'number', position: 'bottom' },
                    y: {
                        type: 'number',
                        position: 'left',
                        crossLines: [
                            {
                                type: 'line',
                                value: 50,
                                label: { placement: 'inside', ...label },
                            },
                        ],
                    },
                },
            };
        }

        function crossLineLabelBox(axisId: string) {
            return Transformable.toCanvas(crossLineLabelNode(chart, axisId));
        }

        function shownSeriesLabelBoxes() {
            return getSeriesSelectionNodes(chart, 'labelSelection')
                .filter((node) => node.visible)
                .map((node) => Transformable.toCanvas(node));
        }

        it('keeps series labels clear of a cross line label unless they may overlap it', async () => {
            const build = (avoided: boolean) => reservationChart({ text: 'CROSSLINE LABEL', fontSize: 40 }, avoided);

            const clearOfCrossLine = () => {
                const crossLineBox = crossLineLabelBox('y');
                const shown = shownSeriesLabelBoxes();
                return {
                    shown: shown.length,
                    overlapping: shown.filter((box) => box.collidesBBox(crossLineBox)).length,
                };
            };

            chart = deproxy(await createChart(build(false)));
            const off = clearOfCrossLine();
            await chart.publicApi!.update(build(true));
            const on = clearOfCrossLine();

            // The reserved box is read back off the drawn node, so a relayout must reserve the same space.
            await chart.publicApi!.update({ ...build(true), title: { text: 'relayout' } });
            const relaidOut = clearOfCrossLine();

            // Guards the assertions below: when allowed to overlap, the labels must genuinely be in the way.
            expect(off.overlapping).toBeGreaterThan(0);
            expect(on.overlapping).toBe(0);
            expect(on.shown).toBeGreaterThan(0);
            expect(relaidOut.overlapping).toBe(0);
        });

        it('keeps series labels clear of a cross line label when they may overlap other labels', async () => {
            chart = deproxy(
                await createChart(reservationChart({ text: 'CROSSLINE LABEL', fontSize: 40 }, true, { labels: true }))
            );

            const crossLineBox = crossLineLabelBox('y');
            const shown = shownSeriesLabelBoxes();
            expect(shown.length).toBeGreaterThan(0);
            expect(shown.filter((box) => box.collidesBBox(crossLineBox))).toHaveLength(0);
        });

        it('moves a bar label off a cross line label drawn over its own bar', async () => {
            const barChart = (crossLineLabels: boolean): AgCartesianChartOptions => ({
                data: [{ x: 'A', y: 50 }],
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y',
                        label: {
                            enabled: true,
                            placement: ['inside-center', 'outside-end'],
                            collision: { collideWith: { crossLineLabels } },
                        },
                    },
                ],
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: {
                        type: 'number',
                        position: 'left',
                        min: 0,
                        max: 100,
                        crossLines: [
                            { type: 'line', value: 25, label: { text: 'CROSSLINE LABEL', placement: 'inside' } },
                        ],
                    },
                },
            });
            const barLabelOverlaps = () => {
                const [label] = shownSeriesLabelBoxes();
                expect(label).toBeDefined();
                return label.collidesBBox(crossLineLabelBox('y'));
            };

            chart = deproxy(await createChart(barChart(true)));
            const allowed = barLabelOverlaps();
            await chart.publicApi!.update(barChart(false));

            expect(allowed).toBe(true);
            expect(barLabelOverlaps()).toBe(false);
        });

        it('reserves a rotated label the space it actually occupies', async () => {
            const build = (avoided: boolean) =>
                reservationChart({ text: 'ROTATED CROSSLINE LABEL', fontSize: 30, rotation: 90 }, avoided);

            const geometry = () => {
                const drawn = crossLineLabelBox('y');
                // What the engine would reserve if the already-rotated footprint were handed to it with
                // its rotation still attached: at 90 degrees the extent transposes about the same origin.
                const transposed = new BBox(drawn.x, drawn.y, drawn.height, drawn.width);
                const shown = shownSeriesLabelBoxes();
                return {
                    drawn,
                    transposed,
                    labelRowY: Math.min(...shown.map((box) => box.y)),
                    overlappingDrawn: shown.filter((box) => box.collidesBBox(drawn)).length,
                };
            };

            chart = deproxy(await createChart(build(false)));
            const off = geometry();
            await chart.publicApi!.update(build(true));
            const on = geometry();

            // Guards the assertion below, and is what makes it discriminating: the series labels sit
            // within the drawn footprint's vertical span but clear of the transposed one's, so reserving
            // the transposed box would have left them free to stay where they overlap the real label.
            expect(on.labelRowY).toBeGreaterThan(on.transposed.y + on.transposed.height);
            expect(on.labelRowY).toBeLessThan(on.drawn.y + on.drawn.height);
            expect(off.overlappingDrawn).toBeGreaterThan(0);

            expect(on.overlappingDrawn).toBe(0);
        });

        it('reserves nothing while the cross line is hidden by an overflowing layout', async () => {
            chart = deproxy(await createChart(reservationChart({ text: 'CROSSLINE LABEL', fontSize: 40 }, true)));

            const axis = chart.axes.findById('y')!;
            const plugin = getCrossLinesPlugin(axis)!;

            expect(plugin.labelSources[0].getLabelData(BBox.zero)).toMatchObject([
                { obstacleCategory: 'crossLineLabel' },
            ]);

            const version = plugin.nodeDataVersion;
            await chart.publicApi!.update({
                ...prepareTestOptions(reservationChart({ text: 'CROSSLINE LABEL', fontSize: 40 }, true)),
                width: 20,
                height: 20,
            });
            await waitForChartStability(chart);

            expect(axis.seriesAreaVisible).toBe(false);
            expect(plugin.labelSources[0].getLabelData(BBox.zero)).toHaveLength(0);
            expect(plugin.nodeDataVersion).toBeGreaterThan(version);
        });

        // One chart per avoidance state, each carrying two upright labels and a rotated one on a range
        // cross line on the other axis.
        function packedReservationChart(avoided: boolean): AgCartesianChartOptions {
            const collision = { collideWith: { crossLineLabels: !avoided } };
            return {
                data: Array.from({ length: 11 }, (_, i) => ({ x: i, y: 50, y2: Math.sin(i / 2) * 15 + 80 })),
                series: [
                    {
                        type: 'line',
                        xKey: 'x',
                        yKey: 'y',
                        label: { enabled: true, placement: ['bottom', 'top'], collision },
                    },
                    {
                        type: 'line',
                        xKey: 'x',
                        yKey: 'y2',
                        label: { enabled: true, placement: ['top', 'bottom'], collision },
                    },
                ],
                axes: {
                    x: {
                        type: 'number',
                        position: 'bottom',
                        crossLines: [
                            {
                                type: 'range',
                                range: [3.5, 5.5],
                                stroke: 'green',
                                strokeWidth: 1,
                                fill: 'green',
                                fillOpacity: 0.1,
                                label: {
                                    text: 'ROTATED',
                                    fontSize: 40,
                                    rotation: 90,
                                    placement: 'inside-top',
                                },
                            },
                        ],
                    },
                    y: {
                        // A fixed domain keeps the reserved cross line amid the series labels.
                        type: 'number',
                        position: 'left',
                        min: 0,
                        max: 100,
                        crossLines: [
                            {
                                type: 'line',
                                value: 50,
                                stroke: 'red',
                                strokeWidth: 1,
                                label: { text: 'UPRIGHT', fontSize: 40, placement: 'inside' },
                            },
                            {
                                type: 'line',
                                value: 80,
                                stroke: 'blue',
                                strokeWidth: 1,
                                label: { text: 'SECOND', fontSize: 24, placement: 'inside' },
                            },
                        ],
                    },
                },
            };
        }

        it('renders series labels clear of every cross line label', async () => {
            chart = deproxy(await createChart(packedReservationChart(true)));
            await compare();
        });

        it('renders series labels over cross line labels with collideWith.crossLineLabels', async () => {
            chart = deproxy(await createChart(packedReservationChart(false)));
            await compare();
        });
    });

    // `nice: false` and explicit `min`/`max` pin the domain to the data extremes, so a cross line on an
    // extreme converts to exactly the pixel boundary cross lines are culled against.
    describe('AG-18387: cross lines at the axis extremes', () => {
        const X_MIN = new Date(Date.UTC(2024, 0, 1));
        const X_MAX = new Date(Date.UTC(2024, 11, 1));
        const BEFORE_X_MIN = new Date(Date.UTC(2023, 11, 1));
        const AFTER_X_MAX = new Date(Date.UTC(2025, 0, 1));
        const Y_MIN = 1;
        const Y_MAX = 5;
        const RULER = 'ruler';

        let crossLineClick: Mock<(event: AgCrossLineClickEvent) => void>;

        const createExtremesChart = async (direction: 'x' | 'y', crossLines: AgCartesianCrossLineOptions[]) => {
            const ruler: AgCartesianCrossLineOptions =
                direction === 'x'
                    ? { id: RULER, type: 'range', range: [X_MIN, X_MAX] }
                    : { id: RULER, type: 'range', range: [Y_MIN, Y_MAX] };
            const withCrossLines = { crossLines: [ruler, ...crossLines] };

            crossLineClick = vi.fn();
            chart = deproxy(
                await createChart({
                    data: [
                        { date: X_MIN, value: 2 },
                        { date: new Date(Date.UTC(2024, 5, 1)), value: Y_MAX },
                        { date: X_MAX, value: Y_MIN },
                    ],
                    series: [{ type: 'line', xKey: 'date', yKey: 'value' }],
                    listeners: { crossLineClick },
                    axes: {
                        x: { position: 'bottom', type: 'time', nice: false, ...(direction === 'x' && withCrossLines) },
                        y: {
                            position: 'left',
                            type: 'number',
                            min: Y_MIN,
                            max: Y_MAX,
                            ...(direction === 'y' && withCrossLines),
                        },
                    },
                })
            );
        };

        /** Canvas points on the axis's min and max, read off the ruler rather than a cross line under test. */
        const axisExtremePoints = (direction: 'x' | 'y') => {
            const axis = chart.axes.findById(direction)!;
            const ruler = (getCrossLinesPlugin(axis)?.getInstances() ?? []).find(({ id }) => id === RULER);
            expect(ruler).toBeDefined();

            const box = Transformable.toCanvas(ruler!.rangeGroup);
            expect(box.width * box.height).toBeGreaterThan(0);

            // Nudged inside the series area so the click registers; a cross line drawn on the edge is
            // still within the cross-line hit tolerance of these points.
            const inset = 2;
            const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
            return direction === 'x'
                ? { min: { x: box.x + inset, y: centre.y }, max: { x: box.x + box.width - inset, y: centre.y } }
                : { min: { x: centre.x, y: box.y + box.height - inset }, max: { x: centre.x, y: box.y + inset } };
        };

        /** The ids of every cross line the click reported hitting, as the public event lists them. */
        const clickAxisExtreme = async (direction: 'x' | 'y', extreme: 'min' | 'max') => {
            const { x, y } = axisExtremePoints(direction)[extreme];
            await clickAction(x, y)(chart);

            expect(crossLineClick).toHaveBeenCalled();
            const [event] = crossLineClick.mock.lastCall!;
            return event.allMatchedParams
                .filter((params): params is AgCrossLineClickParams => params.type === 'crossLineClick')
                .map(({ crossLineId }) => crossLineId)
                .sort((a, b) => a.localeCompare(b));
        };

        it('reports a line cross line on the time axis min', async () => {
            await createExtremesChart('x', [{ id: 'first', type: 'line', value: X_MIN, strokeWidth: 1 }]);

            expect(await clickAxisExtreme('x', 'min')).toEqual(['first', RULER]);
        });

        it('reports a line cross line on the time axis max', async () => {
            await createExtremesChart('x', [{ id: 'last', type: 'line', value: X_MAX, strokeWidth: 1 }]);

            expect(await clickAxisExtreme('x', 'max')).toEqual(['last', RULER]);
        });

        it('reports a line cross line on the number axis min', async () => {
            await createExtremesChart('y', [{ id: 'floor', type: 'line', value: Y_MIN, strokeWidth: 1 }]);

            expect(await clickAxisExtreme('y', 'min')).toEqual(['floor', RULER]);
        });

        it('reports a line cross line on the number axis max', async () => {
            await createExtremesChart('y', [{ id: 'ceiling', type: 'line', value: Y_MAX, strokeWidth: 1 }]);

            expect(await clickAxisExtreme('y', 'max')).toEqual(['ceiling', RULER]);
        });

        it('reports nothing for a line cross line before the time axis min', async () => {
            await createExtremesChart('x', [{ id: 'before-first', type: 'line', value: BEFORE_X_MIN, strokeWidth: 1 }]);

            expect(await clickAxisExtreme('x', 'min')).toEqual([RULER]);
        });

        it('reports nothing for a line cross line after the time axis max', async () => {
            await createExtremesChart('x', [{ id: 'after-last', type: 'line', value: AFTER_X_MAX, strokeWidth: 1 }]);

            expect(await clickAxisExtreme('x', 'max')).toEqual([RULER]);
        });

        it('reports nothing for a line cross line below the number axis min', async () => {
            await createExtremesChart('y', [{ id: 'below-floor', type: 'line', value: Y_MIN - 1, strokeWidth: 1 }]);

            expect(await clickAxisExtreme('y', 'min')).toEqual([RULER]);
        });

        it('reports nothing for a line cross line above the number axis max', async () => {
            await createExtremesChart('y', [{ id: 'above-ceiling', type: 'line', value: Y_MAX + 1, strokeWidth: 1 }]);

            expect(await clickAxisExtreme('y', 'max')).toEqual([RULER]);
        });

        it('reports a range cross line that starts on the number axis min', async () => {
            await createExtremesChart('y', [{ id: 'from-floor', type: 'range', range: [Y_MIN, 3] }]);

            expect(await clickAxisExtreme('y', 'min')).toEqual(['from-floor', RULER]);
        });

        it('reports nothing for a range cross line that only reaches the number axis min', async () => {
            await createExtremesChart('y', [{ id: 'up-to-floor', type: 'range', range: [Y_MIN - 1, Y_MIN] }]);

            expect(await clickAxisExtreme('y', 'min')).toEqual([RULER]);
        });
    });
});

function crossLineInstancesOf(chart: Chart, axisId: string) {
    const axis = chart.axes.findById(axisId);
    const plugin = axis ? getCrossLinesPlugin(axis) : undefined;
    return plugin?.getInstances() ?? [];
}

describe('CrossLine theme colour references', () => {
    setupMockConsole();
    setupMockCanvas();

    const PARAMS = { foregroundColor: '#ff0000', backgroundColor: '#00ff00', fontFamily: 'Verdana, sans-serif' };

    let chart: Chart;

    afterEach(() => {
        if (chart != null) {
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    const chartOptions = (
        crossLines: AgCartesianCrossLineOptions[],
        theme?: AgCartesianChartOptions['theme']
    ): AgCartesianChartOptions => ({
        data: [
            { x: 'a', y: 1 },
            { x: 'b', y: 3 },
        ],
        series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
        axes: {
            x: { type: 'category' },
            y: { type: 'number', min: 0, max: 4, crossLines },
        },
        theme: theme ?? { params: PARAMS },
    });

    it('resolves a plain param reference on a range fill', async () => {
        chart = deproxy(
            await createChart(chartOptions([{ type: 'range', range: [1, 3], fill: { ref: 'foregroundColor' } }]))
        );

        expect(crossLineInstancesOf(chart, 'y').map((c) => c.fill)).toEqual(['#ff0000']);
    });

    it('resolves a reference blended onto another param', async () => {
        chart = deproxy(
            await createChart(
                chartOptions([
                    {
                        type: 'range',
                        range: [1, 3],
                        fill: { ref: 'foregroundColor', mix: 0.2, onto: 'backgroundColor' },
                    },
                ])
            )
        );

        expect(crossLineInstancesOf(chart, 'y').map((c) => c.fill)).toEqual(['#33cc00']);
    });

    it('resolves a reference blended onto a literal colour', async () => {
        chart = deproxy(
            await createChart(
                chartOptions([
                    { type: 'range', range: [1, 3], fill: { ref: 'foregroundColor', mix: 0.25, ontoColor: '#00ff00' } },
                ])
            )
        );

        expect(crossLineInstancesOf(chart, 'y').map((c) => c.fill)).toEqual(['#40bf00']);
    });

    it('resolves references on the stroke of both cross line variants', async () => {
        chart = deproxy(
            await createChart(
                chartOptions([
                    { type: 'range', range: [1, 3], stroke: { ref: 'backgroundColor' } },
                    { type: 'line', value: 2, stroke: { ref: 'foregroundColor', mix: 0.5 } },
                ])
            )
        );

        expect(crossLineInstancesOf(chart, 'y').map((c) => c.stroke)).toEqual(['#00ff00', 'rgba(255, 0, 0, 0.5)']);
    });

    it('resolves a reference supplied through a theme override', async () => {
        chart = deproxy(
            await createChart(
                chartOptions([{ type: 'range', range: [1, 3] }], {
                    params: PARAMS,
                    overrides: { common: { axes: { number: { crossLines: { fill: { ref: 'foregroundColor' } } } } } },
                })
            )
        );

        expect(crossLineInstancesOf(chart, 'y').map((c) => c.fill)).toEqual(['#ff0000']);
    });

    it('re-resolves the fill when the referenced param changes', async () => {
        const crossLines: AgCartesianCrossLineOptions[] = [
            { type: 'range', range: [1, 3], fill: { ref: 'foregroundColor' } },
        ];
        chart = deproxy(await createChart(chartOptions(crossLines)));

        expect(crossLineInstancesOf(chart, 'y').map((c) => c.fill)).toEqual(['#ff0000']);

        await chart.publicApi!.update(
            prepareTestOptions(chartOptions(crossLines, { params: { ...PARAMS, foregroundColor: '#0000ff' } }))
        );

        expect(crossLineInstancesOf(chart, 'y').map((c) => c.fill)).toEqual(['#0000ff']);
    });

    it('ignores malformed reference members and still resolves the reference', async () => {
        chart = deproxy(
            await createChart(
                chartOptions([
                    // `mix` and `ratio` are deliberately not valid reference members, so the typed options reject it.
                    {
                        type: 'range',
                        range: [1, 3],
                        fill: { ref: 'foregroundColor', mix: 'backgroundColor', ratio: 0.2 },
                    } as unknown as AgCartesianCrossLineOptions,
                ])
            )
        );

        expectWarningMessages([
            'AG Charts - Option `axes.y.crossLines[0][type=range].fill.mix` cannot be set to `"backgroundColor"`; expecting a number greater than or equal to 0, ignoring.',
            'AG Charts - Unknown option `axes.y.crossLines[0][type=range].fill.ratio`, ignoring.',
        ]);
        expect(crossLineInstancesOf(chart, 'y').map((c) => c.fill)).toEqual(['#ff0000']);
    });
});

describe('CrossLine theme overrides', () => {
    setupMockConsole();
    setupMockCanvas();

    let chart: Chart;

    afterEach(() => {
        chart?.destroy();
        (chart as unknown) = undefined;
    });

    it('styles only the axes that have cross lines', async () => {
        chart = deproxy(
            await createChart({
                data: [
                    { x: 1, y: 1 },
                    { x: 2, y: 2 },
                ],
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                axes: {
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'number', position: 'left', crossLines: [{ type: 'line', value: 1 }] },
                },
                theme: { overrides: { common: { axes: { number: { crossLines: { label: { color: 'red' } } } } } } },
            })
        );

        expect(crossLineInstancesOf(chart, 'x')).toHaveLength(0);
        expect(crossLineInstancesOf(chart, 'y').map((c) => c.label.color)).toEqual(['red']);
    });

    const typedChart = (
        crossLines: AgCartesianCrossLineOptions[],
        crossLineOverrides: object,
        namespace: 'common' | 'line' = 'common'
    ): AgCartesianChartOptions => ({
        data: [
            { x: 1, y: 1 },
            { x: 2, y: 3 },
        ],
        series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
        axes: {
            x: { type: 'number', position: 'bottom' },
            y: { type: 'number', position: 'left', min: 0, max: 4, crossLines },
        },
        theme: { overrides: { [namespace]: { axes: { number: { crossLines: crossLineOverrides } } } } },
    });

    const LINE_AND_RANGE: AgCartesianCrossLineOptions[] = [
        { type: 'line', value: 2 },
        { type: 'range', range: [1, 3] },
    ];

    it('styles each cross line by its type ahead of the shared options', async () => {
        chart = deproxy(
            await createChart(
                typedChart(LINE_AND_RANGE, {
                    stroke: 'red',
                    strokeWidth: 3,
                    line: { stroke: 'blue' },
                    range: { stroke: 'green', fill: 'yellow' },
                })
            )
        );

        const instances = crossLineInstancesOf(chart, 'y');
        expect(instances.map((c) => c.stroke)).toEqual(['blue', 'green']);
        expect(instances.map((c) => c.strokeWidth)).toEqual([3, 3]);
        expect(instances[1].fill).toBe('yellow');
    });

    it('lets the options of a cross line beat its type', async () => {
        chart = deproxy(
            await createChart(
                typedChart([{ type: 'range', range: [1, 3], stroke: 'black' }], { range: { stroke: 'green' } })
            )
        );

        expect(crossLineInstancesOf(chart, 'y').map((c) => c.stroke)).toEqual(['black']);
    });

    it('styles by type from the series-type namespace', async () => {
        chart = deproxy(await createChart(typedChart(LINE_AND_RANGE, { line: { strokeWidth: 5 } }, 'line')));

        expect(crossLineInstancesOf(chart, 'y').map((c) => c.strokeWidth)).toEqual([5, 1]);
    });

    it('merges the label options of a type with the shared label options', async () => {
        chart = deproxy(
            await createChart(
                typedChart(LINE_AND_RANGE, {
                    label: { fontSize: 20, color: 'red' },
                    range: { label: { color: 'blue' } },
                })
            )
        );

        const labels = crossLineInstancesOf(chart, 'y').map((c) => c.label);
        expect(labels.map((l) => l.color)).toEqual(['red', 'blue']);
        expect(labels.map((l) => l.fontSize)).toEqual([20, 20]);
    });

    it('lets a type in either namespace beat the shared options of both', async () => {
        chart = deproxy(
            await createChart({
                ...typedChart(LINE_AND_RANGE, {}),
                theme: {
                    overrides: {
                        common: { axes: { number: { crossLines: { line: { stroke: 'blue' } } } } },
                        line: { axes: { number: { crossLines: { stroke: 'red', range: { stroke: 'green' } } } } },
                    },
                },
            })
        );

        expect(crossLineInstancesOf(chart, 'y').map((c) => c.stroke)).toEqual(['blue', 'green']);
    });

    it('styles by every cross line type', () => {
        const types: Record<AgCartesianCrossLineOptions['type'], true> = { line: true, range: true };

        expect(new Set(CROSS_LINE_TYPES)).toEqual(new Set(Object.keys(types)));
    });

    it('rejects a fill on line cross lines', async () => {
        chart = deproxy(await createChart(typedChart(LINE_AND_RANGE, { line: { fill: 'red' } })));

        expectWarningMessages([
            'AG Charts - Unknown option `theme.overrides.common.axes.number.crossLines.line.fill`; Did you mean `stroke`? Ignoring.',
        ]);
        expect(crossLineInstancesOf(chart, 'y')[0].fill).not.toBe('red');
    });

    it('pads range cross lines through the options of their type', () => {
        const { processedOptions } = prepareProcessedOptions(typedChart(LINE_AND_RANGE, { range: { padding: 6 } }));
        const crossLines = (processedOptions as AgCartesianChartOptions).axes!.y!.crossLines!;

        expect(crossLines.map((c) => (c.type === 'range' ? c.padding : 'padding' in c))).toEqual([false, 6]);
    });

    it('rejects padding on line cross lines and in the shared options', async () => {
        const crossLines: AgCartesianCrossLineOptions[] = [{ type: 'line', value: 2, padding: 4 } as never];
        chart = deproxy(await createChart(typedChart(crossLines, { padding: 4, line: { padding: 4 } })));

        expectWarningMessages([
            'AG Charts - Unknown option `theme.overrides.common.axes.number.crossLines.line.padding`, ignoring.',
            'AG Charts - Unknown option `theme.overrides.common.axes.number.crossLines.padding`, ignoring.',
            'AG Charts - Unknown option `axes.y.crossLines[0][type=line].padding`, ignoring.',
        ]);
    });

    it.each([
        ['the shared options', { label: { maxWidth: 40 } }, 'common'],
        ['the shared options of the series type', { label: { maxWidth: 40 } }, 'line'],
        ['the options of a type', { line: { label: { maxWidth: 40 } }, range: { label: { maxWidth: 40 } } }, 'common'],
    ] as const)('fits a label bounded through %s', async (_, overrides, namespace) => {
        chart = deproxy(await createChart(typedChart(LINE_AND_RANGE, overrides, namespace)));

        const labels = crossLineInstancesOf(chart, 'y').map((c) => c.label);
        expect(labels.map((l) => [l.maxWidth, l.wrapping, l.truncate])).toEqual([
            [40, 'on-space', true],
            [40, 'on-space', true],
        ]);
    });
});

describe('CrossLine label fitting', () => {
    setupMockConsole();
    const ctx = setupMockCanvas();

    let chart: Chart;

    afterEach(() => {
        chart?.destroy();
        (chart as unknown) = undefined;
    });

    const LONG_TEXT = 'A cross line label long enough to need fitting';
    const ONE_TRUNCATED_LINE = expect.stringMatching(/^A[^\n]*…$/);

    type AxisOverrides = Partial<AgNumberAxisOptions>;

    function fitChart(
        crossLine: AgCartesianCrossLineOptions,
        axisId: 'x' | 'y' = 'y',
        { theme, x, y }: { theme?: AgCartesianChartOptions['theme']; x?: AxisOverrides; y?: AxisOverrides } = {}
    ): AgCartesianChartOptions {
        return prepareTestOptions({
            data: Array.from({ length: 11 }, (_, i) => ({ x: i, y: i })),
            series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            axes: {
                x: { type: 'number', position: 'bottom', crossLines: axisId === 'x' ? [crossLine] : [], ...x },
                y: { type: 'number', position: 'left', crossLines: axisId === 'y' ? [crossLine] : [], ...y },
            },
            theme,
        });
    }

    const lineWith = (label: AgCartesianCrossLineLabelOptions): AgCartesianCrossLineOptions => ({
        type: 'line',
        value: 5,
        label: { text: LONG_TEXT, ...label },
    });

    function renderedLabel(axisId: 'x' | 'y' = 'y') {
        const [crossLine] = crossLineInstancesOf(chart, axisId);
        const node = crossLineLabelNode(chart, axisId);
        const { width, height } = node.getBBox();
        return {
            text: String(node.text),
            fontSize: node.fontSize,
            width,
            height,
            footprint: Transformable.toCanvas(crossLine.labelGroup),
            crossLine,
        };
    }

    it.each<[string, AgCartesianCrossLineLabelOptions]>([
        ['nothing', {}],
        ['an array placement', { placement: ['left', 'right'] }],
    ])('renders the label whole with %s set', async (_, label) => {
        chart = deproxy(await createChart(fitChart(lineWith(label))));

        const rendered = renderedLabel();
        expect(rendered.text).toBe(LONG_TEXT);
        expect(rendered.fontSize).toBe(12);
    });

    it.each<[string, 'x' | 'y', AgCartesianCrossLineOptions]>([
        ['line', 'y', lineWith({ maxWidth: 80 })],
        ['range', 'x', { type: 'range', range: [2, 4], label: { text: LONG_TEXT, maxWidth: 80 } }],
    ])('wraps a %s label within maxWidth', async (_, axisId, crossLine) => {
        chart = deproxy(await createChart(fitChart(crossLine, axisId)));

        const rendered = renderedLabel(axisId);
        expect(rendered.text.split('\n').length).toBeGreaterThan(1);
        expect(rendered.text.replaceAll('\n', ' ')).toBe(LONG_TEXT);
        expect(rendered.width).toBeLessThanOrEqual(80);
    });

    it.each(['always', 'hyphenate', 'on-space', 'never'] as const)(
        'keeps a label wrapped %s within maxWidth',
        async (wrapping) => {
            chart = deproxy(await createChart(fitChart(lineWith({ maxWidth: 80, wrapping }))));

            const rendered = renderedLabel();
            expect(rendered.width).toBeLessThanOrEqual(80);
            expect(rendered.text.includes('\n')).toBe(wrapping !== 'never');
        }
    );

    it.each<[string, AgCartesianCrossLineLabelOptions]>([
        ['maxWidth', { maxWidth: 80, wrapping: 'never' }],
        ['maxHeight', { maxWidth: 80, maxHeight: 20 }],
    ])('ellipsises a label bounded by %s', async (_, label) => {
        chart = deproxy(await createChart(fitChart(lineWith({ ...label, truncate: true }))));

        const rendered = renderedLabel();
        expect(rendered.text.endsWith('…')).toBe(true);
        expect(rendered.width).toBeLessThanOrEqual(80);
        expect(rendered.height).toBeLessThanOrEqual(label.maxHeight ?? Infinity);
    });

    it.each<[AgCartesianCrossLineLabelOptions, Pick<AgCartesianCrossLineLabelOptions, 'wrapping' | 'truncate'>]>([
        [{}, {}],
        [{ maxWidth: 40 }, {}],
        [{ maxHeight: 40 }, {}],
        [{ minimumFontSize: 8 }, {}],
        [{ placement: ['bottom', 'top'] }, {}],
        [{ wrapping: 'never' }, { wrapping: 'never' }],
        [{ truncate: false }, { truncate: false }],
    ])('resolves the label defaults independently of %o', (label, changed) => {
        const { processedOptions } = prepareProcessedOptions(fitChart(lineWith(label)));
        const [crossLine] = (processedOptions as AgCartesianChartOptions).axes!.y!.crossLines!;
        const { wrapping, truncate } = crossLine.label!;

        expect({ wrapping, truncate }).toEqual({ wrapping: 'on-space', truncate: true, ...changed });
    });

    it('lets a label that does not fit overflow when truncate is disabled', async () => {
        chart = deproxy(await createChart(fitChart(lineWith({ maxWidth: 80, wrapping: 'never', truncate: false }))));

        const rendered = renderedLabel();
        expect(rendered.text).toBe(LONG_TEXT);
        expect(rendered.width).toBeGreaterThan(80);
    });

    it.each<[string, AgCartesianCrossLineLabelOptions]>([
        ['maxWidth', { maxWidth: 80, wrapping: 'never' }],
        ['maxHeight', { maxWidth: 80, maxHeight: 20 }],
    ])('hides a label overflowing %s when truncate is disabled and alwaysShow is false', async (_, label) => {
        chart = deproxy(
            await createChart(fitChart(lineWith({ ...label, truncate: false, collision: { alwaysShow: false } })))
        );

        expect(renderedLabel().text).toBe('');
    });

    it('shrinks a label towards minimumFontSize before truncating it', async () => {
        const text = 'Target value';
        const label = { text, fontSize: 20, wrapping: 'never', minimumFontSize: 8 } as const;
        chart = deproxy(await createChart(fitChart(lineWith({ ...label, maxWidth: 1e3 }))));
        const fullWidth = renderedLabel().width;
        chart.destroy();

        chart = deproxy(await createChart(fitChart(lineWith({ ...label, maxWidth: fullWidth * 0.75 }))));
        const shrunk = renderedLabel();
        expect(shrunk.text).toBe(text);
        expect(shrunk.fontSize).toBeLessThan(20);
        expect(shrunk.fontSize).toBeGreaterThanOrEqual(8);
        chart.destroy();

        chart = deproxy(await createChart(fitChart(lineWith({ ...label, maxWidth: fullWidth * 0.2 }))));
        const truncated = renderedLabel();
        expect(truncated.fontSize).toBe(8);
        expect(truncated.text.endsWith('…')).toBe(true);
    });

    it('bounds the label before rotating it', async () => {
        chart = deproxy(await createChart(fitChart(lineWith({ maxWidth: 80, rotation: 90, spacing: 0 }), 'x')));

        const rendered = renderedLabel('x');
        expect(rendered.text.includes('\n')).toBe(true);
        expect(rendered.footprint.height).toBeLessThanOrEqual(80 + 1);
    });

    describe('AG-18119: label spacing', () => {
        const BOXING: Record<string, AgCartesianCrossLineLabelOptions> = {
            unboxed: {},
            bordered: { border: { enabled: true } },
            'fill-only': { fill: '#eeeeee' },
        };

        /** Distance from the horizontal line up to the bottom edge of the drawn label, box included. */
        function labelGap() {
            const [crossLine] = crossLineInstancesOf(chart, 'y');
            const line = Transformable.toCanvas(crossLine.lineGroup);
            const label = Transformable.toCanvas(crossLineLabelNode(chart, 'y'));
            return line.y + line.height / 2 - (label.y + label.height);
        }

        it.each(Object.keys(BOXING).flatMap((boxing) => [-20, 0, 20].map((spacing) => [boxing, spacing] as const)))(
            'places a %s label `spacing` %spx from the line',
            async (boxing, spacing) => {
                chart = deproxy(
                    await createChart(
                        fitChart(lineWith({ text: 'Label', placement: 'top', ...BOXING[boxing], spacing }))
                    )
                );

                expect(labelGap()).toBeCloseTo(spacing, 0);
            }
        );

        it.each([
            ['unboxed', 5, {}],
            ['fill-only', 0, { fill: '#eeeeee' }],
            ['bordered', 0, { border: { enabled: true } }],
        ])('defaults the spacing of a %s label to %ipx', async (_, expected, boxing) => {
            chart = deproxy(await createChart(fitChart(lineWith({ text: 'Label', placement: 'top', ...boxing }))));

            expect(labelGap()).toBeCloseTo(expected, 0);
        });

        it('defaults the spacing to 0 when a theme override boxes the label', async () => {
            const theme = {
                overrides: { common: { axes: { number: { crossLines: { label: { fill: '#eeeeee' } } } } } },
            };
            chart = deproxy(await createChart(fitChart(lineWith({ text: 'Label', placement: 'top' }), 'y', { theme })));

            expect(labelGap()).toBeCloseTo(0, 0);
        });

        it('does not move an unboxed label when its padding changes', async () => {
            const build = (padding: number) => fitChart(lineWith({ text: 'Label', placement: 'top', padding }));
            chart = deproxy(await createChart(build(0)));
            const before = labelGap();

            await chart.publicApi!.update(build(40));

            expect(labelGap()).toBeCloseTo(before, 5);
        });
    });

    it('pads the chart for the fitted label', async () => {
        const options = (label: AgCartesianCrossLineLabelOptions) =>
            fitChart(lineWith({ placement: 'left', ...label }));
        chart = deproxy(await createChart(options({})));
        const unfittedWidth = chart.seriesRect!.width;
        chart.destroy();

        chart = deproxy(await createChart(options({ maxWidth: 80 })));

        const into: Partial<Record<CrossLineLabelPosition, number>> = {};
        renderedLabel().crossLine.calculatePadding!(into);
        expect(chart.seriesRect!.width).toBeGreaterThan(unfittedWidth);
        expect(into.left).toBeLessThanOrEqual(80 + 10);
    });

    it.each<[string, AgCartesianCrossLineLabelOptions, unknown]>([
        ['whole', { maxHeight: 4 }, LONG_TEXT],
        ['to one line within maxWidth', { maxHeight: 4, maxWidth: 40 }, ONE_TRUNCATED_LINE],
    ])('keeps a label %s at a maxHeight below one line', async (_, bounds, text) => {
        chart = deproxy(await createChart(fitChart(lineWith({ placement: 'left', ...bounds }))));

        const rendered = renderedLabel();
        expect(rendered.text).toEqual(text);
        expect(rendered.width).toBeLessThanOrEqual(bounds.maxWidth ?? Infinity);
    });

    it('keeps a label to its first character at a maxWidth narrower than one', async () => {
        chart = deproxy(await createChart(fitChart(lineWith({ placement: 'left', maxWidth: 2, wrapping: 'never' }))));

        expect(renderedLabel().text).toBe('A…');
    });

    it('neither pads the chart nor collides for a label erased by a maxHeight below one line', async () => {
        const label = { placement: 'left', maxHeight: 4, collision: { alwaysShow: false } } as const;
        chart = deproxy(await createChart(fitChart(lineWith(label))));

        const rendered = renderedLabel();
        const into: Partial<Record<CrossLineLabelPosition, number>> = {};
        rendered.crossLine.calculatePadding!(into);
        expect(rendered.text).toBe('');
        expect(into.left).toBeUndefined();
        expect(rendered.crossLine.getLabelDatum!(chart.seriesRect!)).toBeUndefined();
    });

    it('refits the label once a web font loads', async () => {
        chart = deproxy(await createChart(fitChart(lineWith({ maxWidth: 80 }))));
        const { crossLine } = renderedLabel();
        const fittedBeforeLoad = getCrossLineFittedLabel(crossLine);

        cachedTextMeasurer.clear();
        await emitFontLoad(chart);

        expect(getCrossLineFittedLabel(crossLine)).not.toBe(fittedBeforeLoad);
    });

    it('ellipsises a wrapped clip-text label once, within the chart', async () => {
        const label = undocumentedLabel({
            text: `${LONG_TEXT} ${LONG_TEXT}`,
            placement: 'left',
            overflow: 'clip-text',
            maxWidth: 2000,
            wrapping: 'always',
        });
        chart = deproxy(await createChart({ ...fitChart(lineWith(label)), width: 300, height: 300 }));

        const rendered = renderedLabel();
        expect(rendered.text.split('…')).toHaveLength(2);
        expect(rendered.text.endsWith('…')).toBe(true);
        expect(rendered.footprint.x).toBeGreaterThanOrEqual(0);
    });

    it('collapses a wrapped clip-text label taller than the chart to one line', async () => {
        const label = undocumentedLabel({
            text: LONG_TEXT,
            placement: 'top',
            overflow: 'clip-text',
            maxWidth: 30,
            wrapping: 'always',
        });
        chart = deproxy(await createChart({ ...fitChart(lineWith(label), 'x'), width: 300, height: 120 }));

        const rendered = renderedLabel('x');
        expect(rendered.text.includes('\n')).toBe(false);
        expect(rendered.footprint.y).toBeGreaterThanOrEqual(0);
    });

    it('moves a fitted range label out of its band once the band is too narrow for it', async () => {
        const options = (max: number) =>
            fitChart(
                {
                    type: 'range',
                    range: [4, 5],
                    label: { text: 'Target band', maxWidth: 60, placement: ['inside-top', 'top'] },
                },
                'x',
                { x: { min: 3, max } }
            );
        const labelInsideBand = () => {
            const { crossLine, footprint } = renderedLabel('x');
            const band = Transformable.toCanvas(crossLine.rangeGroup);
            return footprint.y >= band.y;
        };

        chart = deproxy(await createChart(options(6)));
        const zoomedIn = renderedLabel('x').text;
        expect(labelInsideBand()).toBe(true);

        await chart.publicApi!.update(options(100));
        expect(labelInsideBand()).toBe(false);
        expect(renderedLabel('x').text).toBe(zoomedIn);
    });

    describe('bounded by the band', () => {
        const rangeWith = (
            label: AgCartesianCrossLineLabelOptions,
            range: [number, number] = [4, 5]
        ): AgCartesianRangeCrossLineOptions => ({
            type: 'range',
            range,
            label: { text: LONG_TEXT, ...label },
        });

        function bandAndLabel(axisId: 'x' | 'y') {
            const { crossLine, footprint, text } = renderedLabel(axisId);
            return { band: Transformable.toCanvas(crossLine.rangeGroup), label: footprint, text };
        }

        it('fits the label to the band without a fit option', async () => {
            chart = deproxy(await createChart(fitChart(rangeWith({ placement: 'inside-top' }), 'x')));

            const { band, label, text } = bandAndLabel('x');
            expect(text).not.toBe(LONG_TEXT);
            expect(label.width).toBeLessThanOrEqual(band.width);
        });

        it.each<[AgCartesianCrossLineLabelOptions, unknown, number]>([
            [{}, LONG_TEXT, 14],
            [{ minimumFontSize: 6 }, LONG_TEXT, 6],
            [{ maxWidth: 40 }, ONE_TRUNCATED_LINE, 14],
            [{ maxWidth: 40, minimumFontSize: 6 }, ONE_TRUNCATED_LINE, 6],
        ])('keeps a label to one line in a band too short for one, given %o', async (label, text, fontSize) => {
            const crossLine = rangeWith({ placement: 'inside', fontSize: 14, ...label }, [4, 4.05]);
            chart = deproxy(await createChart(fitChart(crossLine, 'y')));

            const rendered = renderedLabel('y');
            expect(rendered).toMatchObject({ text, fontSize });
            expect(rendered.width).toBeLessThanOrEqual(label.maxWidth ?? Infinity);
        });

        it('hides a label in a band too short for one line when alwaysShow is false', async () => {
            const crossLine = rangeWith({ placement: 'inside', collision: { alwaysShow: false } }, [4, 4.05]);
            chart = deproxy(await createChart(fitChart(crossLine, 'y')));

            expect(renderedLabel('y').text).toBe('');
        });

        it('renders the label whole past the band with wrapping and truncation off', async () => {
            const crossLine = rangeWith({ placement: 'inside-top', wrapping: 'never', truncate: false });
            chart = deproxy(await createChart(fitChart(crossLine, 'x')));

            const { band, label, text } = bandAndLabel('x');
            expect(text).toBe(LONG_TEXT);
            expect(label.width).toBeGreaterThan(band.width);
        });

        it.each<['x' | 'y', AgCartesianCrossLineLabelOptions, 'width' | 'height']>([
            ['x', { placement: 'inside-top' }, 'width'],
            ['y', { placement: 'inside', fontSize: 30, minimumFontSize: 8 }, 'height'],
        ])('bounds a %s-axis %o label in %s', async (axisId, label, dimension) => {
            const crossLine = rangeWith({ ...label, truncate: true }, [4, 4.5]);
            chart = deproxy(await createChart(fitChart(crossLine, axisId)));

            const { band, label: footprint } = bandAndLabel(axisId);
            expect(footprint[dimension]).toBeLessThanOrEqual(band[dimension]);
        });

        it.each<['x' | 'y', AgCartesianCrossLineLabelPlacement, 'width' | 'height']>([
            ['x', 'top', 'width'],
            ['y', 'left', 'height'],
            ['y', 'top', 'height'],
        ])('leaves a %s-axis %s label unbounded in %s', async (axisId, placement, dimension) => {
            chart = deproxy(await createChart(fitChart(rangeWith({ placement, truncate: true }, [4, 4.1]), axisId)));

            const { band, label, text } = bandAndLabel(axisId);
            expect(text).toBe(LONG_TEXT);
            expect(label[dimension]).toBeGreaterThan(band[dimension]);
        });

        it('keeps an inside label clear of the band edge it is anchored to', async () => {
            chart = deproxy(
                await createChart(fitChart(rangeWith({ placement: 'inside-left', truncate: true, spacing: 10 }), 'x'))
            );

            const { band, label } = bandAndLabel('x');
            expect(label.x).toBeGreaterThanOrEqual(band.x + 10 - 0.5);
            expect(label.x + label.width).toBeLessThanOrEqual(band.x + band.width);
        });

        describe('padding', () => {
            /** Gaps from the band's left edge and the series area's top edge to an `inside-top-left` label. */
            async function insideTopLeftGaps(crossLine: Partial<AgCartesianRangeCrossLineOptions>, spacing: number) {
                const options = { ...rangeWith({ placement: 'inside-top-left', spacing }), ...crossLine };
                chart = deproxy(await createChart(fitChart(options, 'x')));
                const { band, label } = bandAndLabel('x');
                return { x: label.x - band.x, y: label.y - band.y };
            }

            it('holds an inside label `padding` clear of every edge of the band', async () => {
                const padding = 10;
                chart = deproxy(await createChart(fitChart({ ...rangeWith({ placement: 'inside' }), padding }, 'x')));

                const { band, label, text } = bandAndLabel('x');
                expect(text).not.toBe(LONG_TEXT);
                expect(label.x).toBeGreaterThanOrEqual(band.x + padding - 0.5);
                expect(label.x + label.width).toBeLessThanOrEqual(band.x + band.width - padding + 0.5);
            });

            it.each([
                ['the larger padding', 12, 4, 12],
                ['the larger spacing', 4, 12, 12],
                ['a negative spacing over padding', 12, -6, -6],
            ])('keeps %s from the edges an inside label is anchored to', async (_, padding, spacing, gap) => {
                const gaps = await insideTopLeftGaps({ padding }, spacing);

                expect(gaps.x).toBeCloseTo(gap, 0);
                expect(gaps.y).toBeCloseTo(gap, 0);
            });

            it('holds an inside label clear of a range line, but not of an edge without one', async () => {
                const gaps = await insideTopLeftGaps({ padding: 0, strokeWidth: 10 }, 0);

                expect(gaps.x).toBeCloseTo(5, 0);
                expect(gaps.y).toBeCloseTo(0, 0);
            });

            it('does not move a label placed outside the band', async () => {
                const options = (padding: number) => fitChart({ ...rangeWith({ placement: 'top' }), padding }, 'x');
                chart = deproxy(await createChart(options(0)));
                const before = bandAndLabel('x').label;

                await chart.publicApi!.update(options(40));

                expect(bandAndLabel('x').label).toEqual(before);
            });
        });

        it('lets an explicit maxWidth replace the band bound, even when wider', async () => {
            chart = deproxy(
                await createChart(fitChart(rangeWith({ placement: 'inside-top', truncate: true, maxWidth: 400 }), 'x'))
            );

            const { band, label, text } = bandAndLabel('x');
            expect(text).toBe(LONG_TEXT);
            expect(label.width).toBeGreaterThan(band.width);
        });

        it.each<[string, AgCartesianCrossLineLabelOptions]>([
            ['maxWidth', { maxWidth: 400 }],
            ['maxHeight', { maxHeight: 200 }],
            ['maxWidth and maxHeight', { maxWidth: 400, maxHeight: 200 }],
        ])('lets an explicit %s replace the band bound on an oblique label', async (_, bounds) => {
            const crossLine = rangeWith({ placement: 'inside', rotation: 45, ...bounds });
            chart = deproxy(await createChart(fitChart(crossLine, 'x')));

            const { band, label, text } = bandAndLabel('x');
            expect(text.replaceAll('\n', ' ')).toBe(LONG_TEXT);
            expect(label.width).toBeGreaterThan(band.width);
            expect(renderedLabel('x').width).toBeLessThanOrEqual(bounds.maxWidth ?? band.width * Math.SQRT2);
        });

        it('refits the label as the visible band changes', async () => {
            const options = (min: number, max: number) =>
                fitChart(rangeWith({ placement: 'inside-top', truncate: true }), 'x', { x: { min, max } });
            chart = deproxy(await createChart(options(3.5, 5.5)));
            const wide = bandAndLabel('x');
            expect(wide.text).toBe(LONG_TEXT);

            await chart.publicApi!.update(options(0, 20));

            const narrow = bandAndLabel('x');
            expect(narrow.text).not.toBe(LONG_TEXT);
            expect(narrow.label.width).toBeLessThanOrEqual(narrow.band.width);
        });

        it('reserves the space a wrapped outer label takes after a resize', async () => {
            const options = (width: number) => ({
                ...fitChart(rangeWith({ placement: 'top', wrapping: 'on-space' }, [3, 4]), 'x'),
                width,
            });
            chart = deproxy(await createChart(options(800)));
            const expected = chart.seriesRect?.clone();
            chart.destroy();

            chart = deproxy(await createChart(options(800)));
            await chart.publicApi!.update(options(300));
            await chart.publicApi!.update(options(800));

            expect(chart.seriesRect).toEqual(expected);
        });

        it.each([90, 45])('bounds a label rotated %i° by its rotated footprint', async (rotation) => {
            chart = deproxy(await createChart(fitChart(rangeWith({ placement: 'inside', truncate: true, rotation }))));

            const { band, label } = bandAndLabel('y');
            expect(label.width).toBeLessThanOrEqual(band.width + 0.5);
            expect(label.height).toBeLessThanOrEqual(band.height + 0.5);
        });

        it('keeps explicit lines of a tilted label inside the band', async () => {
            const text = 'First line of text\nSecond line of text\nThird line of text';
            const crossLine = rangeWith({ text, placement: 'inside', rotation: 45, truncate: true });
            chart = deproxy(await createChart(fitChart(crossLine, 'x')));

            const { band, label } = bandAndLabel('x');
            expect(label.width).toBeLessThanOrEqual(band.width + 0.5);
        });

        const CONTAINER_OVERFLOWING_TEXT = Array.from({ length: 8 }, () => LONG_TEXT).join(' ');

        it('keeps a label clipped to its container inside the band', async () => {
            const label = undocumentedLabel({
                text: CONTAINER_OVERFLOWING_TEXT,
                placement: 'inside-top',
                maxHeight: 2000,
                overflow: 'clip-text',
            });
            chart = deproxy(await createChart(fitChart(rangeWith(label, [4, 4.6]), 'x')));

            const { band, label: footprint, text } = bandAndLabel('x');
            const { containerBox } = renderedLabel('x').crossLine;
            expect(text).toMatch(/^A.*…$/);
            expect(text).not.toContain('\n');
            expect(footprint.width).toBeLessThanOrEqual(band.width + 0.5);
            expect(footprint.height).toBeLessThanOrEqual(containerBox?.height ?? 0);
        });

        it('keeps a label clipped to its container in a band too short for one line', async () => {
            const label = undocumentedLabel({
                text: CONTAINER_OVERFLOWING_TEXT,
                placement: 'inside',
                overflow: 'clip-text',
            });
            chart = deproxy(await createChart(fitChart(rangeWith(label, [4, 4.05]), 'y')));

            const { text, footprint, crossLine } = renderedLabel('y');
            expect(text).not.toBe('');
            expect(footprint.width).toBeLessThanOrEqual(crossLine.containerBox?.width ?? 0);
        });

        it('keeps an oblique label to its first character in a band too short for one line', async () => {
            const crossLine = rangeWith(
                { text: CONTAINER_OVERFLOWING_TEXT, placement: 'inside', rotation: 45 },
                [4, 4.05]
            );
            chart = deproxy(await createChart(fitChart(crossLine, 'y')));

            const { band, label, text } = bandAndLabel('y');
            expect(text).toBe('A…');
            expect(label.width).toBeLessThanOrEqual(band.width);
        });

        it.each([
            ['its first character', true, 'A…'],
            ['nothing', false, ''],
        ])(
            'shows %s of a label in a band narrower than an ellipsis when alwaysShow is %s',
            async (_, alwaysShow, text) => {
                const label: AgCartesianCrossLineLabelOptions = {
                    placement: 'inside',
                    wrapping: 'never',
                    collision: { alwaysShow },
                };
                chart = deproxy(await createChart(fitChart(rangeWith(label, [4, 4.05]), 'x')));

                expect(renderedLabel('x').text).toBe(text);
            }
        );

        it('fits each placement to its own bound', async () => {
            const label: AgCartesianCrossLineLabelOptions = {
                placement: ['inside', 'top'],
                wrapping: 'never',
                truncate: false,
                collision: { alwaysShow: false },
            };
            const crossLine = rangeWith(label, [0, 0.1]);
            chart = deproxy(await createChart(fitChart(crossLine)));

            const { band, label: footprint, text } = bandAndLabel('y');
            expect(text).toBe(LONG_TEXT);
            expect(footprint.y + footprint.height).toBeLessThanOrEqual(band.y);
        });

        it.each([
            ['labels', 'top', 'right'],
            ['inside labels', 'inside-bottom', 'inside-right'],
        ] as const)('renders %s bounded by their bands', async (_, xPlacement, yPlacement) => {
            const xCrossLines: AgCartesianCrossLineOptions[] = [
                { type: 'range', range: [1, 2], label: { text: LONG_TEXT, placement: 'inside-top', truncate: true } },
                {
                    type: 'range',
                    range: [3, 4],
                    label: { text: LONG_TEXT, placement: xPlacement, wrapping: 'on-space' },
                },
                {
                    type: 'range',
                    range: [6, 7],
                    label: { text: LONG_TEXT, placement: 'inside', rotation: 90, truncate: true, fill: 'lightyellow' },
                },
            ];
            const yCrossLines: AgCartesianCrossLineOptions[] = [
                {
                    type: 'range',
                    range: [5, 8],
                    label: {
                        text: LONG_TEXT,
                        placement: yPlacement,
                        rotation: 90,
                        wrapping: 'on-space',
                        truncate: true,
                    },
                },
            ];
            chart = deproxy(
                await createChart(
                    fitChart(xCrossLines[0], 'x', { x: { crossLines: xCrossLines }, y: { crossLines: yCrossLines } })
                )
            );

            await compareImageSnapshot(chart, ctx, IMAGE_SNAPSHOT_DEFAULTS);
        });

        it('renders oblique labels with explicit bounds past their bands', async () => {
            const oblique = (
                range: [number, number],
                label: AgCartesianCrossLineLabelOptions
            ): AgCartesianCrossLineOptions =>
                rangeWith({ placement: 'inside', rotation: 45, fill: 'lightyellow', ...label }, range);
            const xCrossLines = [
                oblique([0.5, 1.5], {}),
                oblique([3, 4], { maxWidth: 200 }),
                oblique([5.5, 6.5], { maxHeight: 60 }),
                oblique([8, 9], { maxWidth: 150, maxHeight: 40 }),
            ];
            const yCrossLines = [oblique([8.5, 9.8], { rotation: -20, maxWidth: 300 })];
            chart = deproxy(
                await createChart(
                    fitChart(xCrossLines[0], 'x', { x: { crossLines: xCrossLines }, y: { crossLines: yCrossLines } })
                )
            );

            await compareImageSnapshot(chart, ctx, IMAGE_SNAPSHOT_DEFAULTS);
        });

        it('renders inside labels held `padding` clear of their bands', async () => {
            const padded = (
                range: [number, number],
                padding: number,
                label: AgCartesianCrossLineLabelOptions = {}
            ): AgCartesianRangeCrossLineOptions => ({
                ...rangeWith({ placement: 'inside', ...label }, range),
                padding,
            });
            const cornered = { placement: 'inside-top-left', spacing: 0 } as const;
            const xCrossLines = [
                padded([0.5, 2], 0),
                rangeWith({ placement: 'inside' }, [2.5, 4]),
                padded([4.5, 6], 12),
                { ...padded([6.5, 8], 0, cornered), strokeWidth: 8 },
                { ...padded([8.5, 10], -3, cornered), strokeWidth: 8 },
            ];
            const yCrossLines = [
                padded([1, 2.5], 6, { placement: 'inside-bottom-right', spacing: 12, fill: 'lightyellow' }),
            ];
            chart = deproxy(
                await createChart(
                    fitChart(xCrossLines[0], 'x', { x: { crossLines: xCrossLines }, y: { crossLines: yCrossLines } })
                )
            );

            await compareImageSnapshot(chart, ctx, IMAGE_SNAPSHOT_DEFAULTS);
        });
    });

    it.each(['number', 'log', 'category', 'time', 'unit-time', 'grouped-category'] as const)(
        'fits a label bounded through a %s axis theme override',
        async (axisType) => {
            const isCategory = axisType === 'category' || axisType === 'grouped-category';
            const isTime = axisType === 'time' || axisType === 'unit-time';
            const xValue = (i: number) => {
                if (isCategory) return `C${i}`;
                if (isTime) return new Date(Date.UTC(2024, 0, i + 1));
                return i + 1;
            };
            const value = xValue(2);
            const options: AgCartesianChartOptions = {
                data: Array.from({ length: 5 }, (_, i) => ({ x: xValue(i), y: i })),
                series: [{ type: axisType === 'log' ? 'line' : 'bar', xKey: 'x', yKey: 'y' }],
                axes: {
                    // `axisType` is a union, which the discriminated axis options cannot express.
                    x: {
                        type: axisType,
                        position: 'bottom',
                        crossLines: [{ type: 'line', value }],
                    } as AgCartesianAxisOptions,
                    y: { type: 'number', position: 'left' },
                },
                theme: {
                    overrides: {
                        common: {
                            axes: { [axisType]: { crossLines: { label: { text: LONG_TEXT, maxWidth: 40 } } } },
                        },
                    },
                },
            };
            chart = deproxy(await createChart(options));

            const rendered = renderedLabel('x');
            expect(rendered.text.includes('\n')).toBe(true);
            expect(rendered.width).toBeLessThanOrEqual(40);
        }
    );

    it.each<[string, AgCartesianChartOptions['theme']]>([
        [
            'a cross line type key',
            { overrides: { common: { axes: { number: { crossLines: { line: { label: { maxWidth: 40 } } } } } } } },
        ],
        [
            'a series type and cross line type key',
            { overrides: { line: { axes: { number: { crossLines: { line: { label: { maxWidth: 40 } } } } } } } },
        ],
    ])('fits a label bounded through %s in the theme', async (_, theme) => {
        chart = deproxy(await createChart(fitChart(lineWith({}), 'y', { theme })));

        const rendered = renderedLabel();
        expect(rendered.text.includes('\n')).toBe(true);
        expect(rendered.width).toBeLessThanOrEqual(40);
    });

    describe('minimumFontSize validation', () => {
        const MINIMUM_FONT_SIZE_WARNING =
            'AG Charts - Option `axes.y.crossLines[0][type=line].label.minimumFontSize` cannot be set to `14`; expecting a number greater than 0 and the value to be less than or equal to `fontSize`, ignoring.';

        it('warns when minimumFontSize exceeds the label fontSize', async () => {
            chart = deproxy(await createChart(fitChart(lineWith({ fontSize: 10, minimumFontSize: 14, maxWidth: 80 }))));

            expectWarningMessages([MINIMUM_FONT_SIZE_WARNING]);
        });

        it('warns when minimumFontSize exceeds the themed fontSize', async () => {
            chart = deproxy(await createChart(fitChart(lineWith({ minimumFontSize: 14, maxWidth: 80 }))));

            expectWarningMessages([MINIMUM_FONT_SIZE_WARNING]);
        });

        it('accepts a minimumFontSize below a themed fontSize', async () => {
            const theme = { overrides: { common: { axes: { number: { crossLines: { label: { fontSize: 30 } } } } } } };
            chart = deproxy(
                await createChart(fitChart(lineWith({ minimumFontSize: 20, maxWidth: 80 }), 'y', { theme }))
            );

            expect(renderedLabel().fontSize).toBeLessThanOrEqual(30);
        });

        it('accepts a minimumFontSize below a fontSize themed through a cross line type key', async () => {
            const theme = {
                overrides: { common: { axes: { number: { crossLines: { line: { label: { fontSize: 30 } } } } } } },
            };
            chart = deproxy(
                await createChart(fitChart(lineWith({ minimumFontSize: 20, maxWidth: 80 }), 'y', { theme }))
            );

            expect(renderedLabel().fontSize).toBeLessThanOrEqual(30);
        });
    });

    it('renders fitted labels', async () => {
        const xCrossLines: AgCartesianCrossLineOptions[] = [
            { type: 'range', range: [1, 3], label: { text: LONG_TEXT, maxWidth: 70, placement: 'inside-top' } },
            {
                type: 'line',
                value: 7,
                label: { text: LONG_TEXT, maxWidth: 90, rotation: 90, fill: 'lightyellow', placement: 'left' },
            },
        ];
        const yCrossLines: AgCartesianCrossLineOptions[] = [
            { type: 'line', value: 8, label: { text: LONG_TEXT, maxWidth: 90, wrapping: 'never' } },
            {
                type: 'line',
                value: 4,
                label: { text: LONG_TEXT, fontSize: 16, maxWidth: 120, maxHeight: 24, minimumFontSize: 9 },
            },
        ];
        chart = deproxy(
            await createChart(
                fitChart(xCrossLines[0], 'x', { x: { crossLines: xCrossLines }, y: { crossLines: yCrossLines } })
            )
        );

        await compareImageSnapshot(chart, ctx, IMAGE_SNAPSHOT_DEFAULTS);
    });

    describe('series-area bound', () => {
        const LONG_WORDS = 'Quarterly revenue forecast review '.repeat(30).trim();
        const rangeWith = (label: AgCartesianCrossLineLabelOptions): AgCartesianCrossLineOptions => ({
            type: 'range',
            range: [2, 4],
            label: { text: LONG_WORDS, ...label },
        });
        const longLine = (label: AgCartesianCrossLineLabelOptions) => lineWith({ text: LONG_WORDS, ...label });

        // Labels pad the chart, so the series length is read from a chart without them.
        const unpaddedSeriesLength = async (rotation: number | undefined) => {
            const reference = deproxy(await createChart(fitChart(longLine({}), 'x', { x: { crossLines: [] } })));
            const { width, height } = getSeriesRect(reference);
            reference.destroy();
            return rotation === 90 ? height : width;
        };

        it.each<[string, 'x' | 'y', AgCartesianCrossLineOptions, number | undefined]>([
            ['a vertical line at top', 'x', longLine({ placement: 'top' }), undefined],
            ['a vertical line at inside', 'x', longLine({ placement: 'inside' }), undefined],
            ['a horizontal line at left', 'y', longLine({ placement: 'left' }), undefined],
            ['a horizontal line at inside', 'y', longLine({ placement: 'inside' }), undefined],
            ['a rotated vertical line', 'x', longLine({ placement: 'top', rotation: 90 }), 90],
            ['a vertical line at 45°', 'x', longLine({ placement: 'top', rotation: 45 }), undefined],
            ['a horizontal line at 45°', 'y', longLine({ placement: 'left', rotation: 45 }), undefined],
            ['a range at top', 'x', rangeWith({ placement: 'top' }), undefined],
            ['a range at bottom', 'x', rangeWith({ placement: 'bottom' }), undefined],
            ['a range at left', 'y', rangeWith({ placement: 'left' }), undefined],
            ['a range at top-left', 'x', rangeWith({ placement: 'top-left' }), undefined],
            ['a rotated range at top', 'x', rangeWith({ placement: 'top', rotation: 90 }), 90],
        ])('fits %s label to the series area', async (_, axisId, crossLine, rotation) => {
            const limit = await unpaddedSeriesLength(rotation);
            chart = deproxy(await createChart(fitChart(crossLine, axisId)));

            const rendered = renderedLabel(axisId);
            expect(rendered.text.replaceAll('\n', ' ').startsWith('Quarterly revenue')).toBe(true);
            expect(rendered.text.includes('\n') || rendered.text.endsWith('\u2026')).toBe(true);
            // The bbox is turned, so a label on its side runs along its height.
            expect(rotation === 90 ? rendered.height : rendered.width).toBeLessThanOrEqual(limit + 1);
            const { footprint } = rendered;
            expect(footprint.x).toBeGreaterThanOrEqual(0);
            expect(footprint.y).toBeGreaterThanOrEqual(0);
            expect(footprint.x + footprint.width).toBeLessThanOrEqual(CANVAS_WIDTH);
            expect(footprint.y + footprint.height).toBeLessThanOrEqual(CANVAS_HEIGHT);
        });

        it('lets a label at the series-area edge reach over the axis and no further', async () => {
            const chartPadding = 40;
            const options = fitChart({ type: 'line', value: 0, label: { text: LONG_WORDS, placement: 'top' } }, 'x');
            chart = deproxy(await createChart({ ...options, padding: { left: chartPadding } }));

            const { text, footprint } = renderedLabel('x');
            expect(text).toMatch(/^Quarterly.*\u2026$/s);
            expect(footprint.x).toBeLessThan(getSeriesRect(chart).x);
            expect(footprint.x).toBeGreaterThanOrEqual(chartPadding - 1);
        });

        it('pads for a rotated boxed label the room it is fitted to', async () => {
            const label = {
                text: 'Peak',
                placement: 'top',
                rotation: 90,
                fill: 'lightgrey',
                padding: { top: 0, bottom: 0, left: 20, right: 20 },
            } as const;
            chart = deproxy(await createChart(fitChart({ type: 'line', value: 5, label }, 'x')));

            const { text, footprint } = renderedLabel('x');
            expect(text).toBe('Peak');
            expect(footprint.y).toBeGreaterThanOrEqual(0);
            expect(footprint.y + footprint.height).toBeLessThanOrEqual(getSeriesRect(chart).y);
        });

        it.each<['x' | 'y', AgCartesianCrossLineLabelOptions, AgCartesianCrossLineLabelOptions]>([
            ['y', { placement: 'left' }, { placement: 'right' }],
            ['x', { placement: 'top', rotation: 90 }, { placement: 'bottom', rotation: 90 }],
        ])('fits labels padding opposite sides of a %s axis on the canvas', async (axisId, first, second) => {
            const crossLines = [
                { ...longLine(first), value: 3 },
                { ...longLine(second), value: 7 },
            ];
            chart = deproxy(await createChart(fitChart(crossLines[0], axisId, { [axisId]: { crossLines } })));

            for (const crossLine of crossLineInstancesOf(chart, axisId)) {
                const footprint = Transformable.toCanvas(crossLine.labelGroup);
                const [start, length, canvasLength] =
                    axisId === 'y'
                        ? [footprint.x, footprint.width, CANVAS_WIDTH]
                        : [footprint.y, footprint.height, CANVAS_HEIGHT];
                expect(start).toBeGreaterThanOrEqual(0);
                expect(start + length).toBeLessThanOrEqual(canvasLength);
            }
        });

        it('lets an explicit maxWidth beyond the series area replace the bound', async () => {
            const maxWidth = 3000;
            chart = deproxy(await createChart(fitChart(longLine({ placement: 'top', maxWidth }), 'x')));

            const rendered = renderedLabel('x');
            expect(rendered.width).toBeGreaterThan(getSeriesRect(chart).width);
            expect(rendered.width).toBeLessThanOrEqual(maxWidth);
        });

        it('does not lift the bound for a maxHeight alone', async () => {
            chart = deproxy(await createChart(fitChart(longLine({ placement: 'top', maxHeight: 400 }), 'x')));

            expect(renderedLabel('x').width).toBeLessThanOrEqual(getSeriesRect(chart).width + 1);
        });

        it('renders the full text when wrapping and truncation are off', async () => {
            chart = deproxy(
                await createChart(fitChart(longLine({ placement: 'top', wrapping: 'never', truncate: false }), 'x'))
            );

            const rendered = renderedLabel('x');
            expect(rendered.text).toBe(LONG_WORDS);
            expect(rendered.width).toBeGreaterThan(getSeriesRect(chart).width);
        });

        it('keeps fitting a range label inside its band to the band', async () => {
            chart = deproxy(await createChart(fitChart(rangeWith({ placement: 'inside' }), 'x')));

            const rendered = renderedLabel('x');
            const band = Transformable.toCanvas(rendered.crossLine.rangeGroup).width;
            expect(band).toBeLessThan(getSeriesRect(chart).width / 2);
            expect(rendered.text.includes('\n') || rendered.text.endsWith('\u2026')).toBe(true);
            expect(rendered.width).toBeLessThanOrEqual(band + 1);
        });

        it('renders wrapped line and outside range labels', async () => {
            const xCrossLines: AgCartesianCrossLineOptions[] = [
                longLine({ placement: 'top' }),
                rangeWith({ placement: 'bottom', fill: 'lightyellow' }),
            ];
            const yCrossLines: AgCartesianCrossLineOptions[] = [longLine({ placement: 'inside' })];
            chart = deproxy(
                await createChart(
                    fitChart(xCrossLines[0], 'x', { x: { crossLines: xCrossLines }, y: { crossLines: yCrossLines } })
                )
            );

            await compareImageSnapshot(chart, ctx, IMAGE_SNAPSHOT_DEFAULTS);
        });
    });
});
