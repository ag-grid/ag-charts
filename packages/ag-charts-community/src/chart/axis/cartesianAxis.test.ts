import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Transformable, axisLabelsOverlap, getDocument, rotatePoint, toRadians } from 'ag-charts-core';
import type {
    AgBaseChartThemeOptions,
    AgCartesianAxisCrossAt,
    AgCartesianChartOptions,
    AgCategoryAxisOptions,
    AgChartInstance,
    AgGroupedCategoryDepthOptions,
    AgNumberAxisOptions,
    TextAlign,
    VerticalAlign,
} from 'ag-charts-types';

import { AgCharts } from '../../api/agCharts';
import {
    type AxisLabelNode,
    findAxis,
    getAxisBandExtent,
    getAxisBandwidth,
    getAxisLabelNodes,
    getAxisLabelTexts,
    getAxisLinePosition,
    getAxisSizeLimit,
    getAxisTitleRotation,
    getAxisTitleText,
    getLabelSegmentAlignments,
    getLabelText,
    getSeriesRect,
    pickAxisValue,
} from '../test/axisAccessors';
import { BIG, expectPixelIdenticalAcrossUpdate, expectPixelsChangeAcrossUpdate } from '../test/bigintExamples';
import { drawnLineBoxes } from '../test/drawnLines';
import {
    IMAGE_SNAPSHOT_DEFAULTS,
    compareImageSnapshot,
    createChart,
    deproxy,
    expectWarningsCalls,
    getAxisTickLayout,
    getAxisTickLayoutLabelTexts,
    getAxisTickLayouts,
    prepareTestOptions,
    resizeChartContainer,
    setupMockCanvas,
    setupMockConsole,
    spyOnAxisPrimitiveDomainWalks,
    spyOnAxisTickLayout,
    waitForChartStability,
} from '../test/utils';

const NUMERIC_DATA = [
    { x: -10, y: -8 },
    { x: -5, y: -3 },
    { x: 0, y: 0 },
    { x: 5, y: 4 },
    { x: 10, y: 9 },
];

const CATEGORY_DATA = [
    { category: 'A', value: -4 },
    { category: 'B', value: 2 },
    { category: 'C', value: 5 },
];

const LOG_DATA = [
    { x2: -1, y2: 10 },
    { x2: 2, y2: 100 },
    { x2: 3, y2: 1000 },
    { x2: 4, y2: 2500 },
    { x2: 5, y2: 5000 },
];

const TIME_DATA = [
    { date: new Date('2024-01-01T00:00:00Z'), value: -4 },
    { date: new Date('2024-01-02T00:00:00Z'), value: 1 },
    { date: new Date('2024-01-03T00:00:00Z'), value: 4 },
    { date: new Date('2024-01-04T00:00:00Z'), value: 6 },
];

const GROUPED_CATEGORY_DATA = [
    {
        location: ['Europe', 'United Kingdom', 'London'],
        gold: 27,
        silver: 23,
        bronze: 17,
    },
    {
        location: ['Europe', 'United Kingdom', 'Manchester'],
        gold: 12,
        silver: 8,
        bronze: 10,
    },
    {
        location: ['Europe', 'Germany', 'Berlin'],
        gold: 17,
        silver: 10,
        bronze: 15,
    },
    {
        location: ['Asia', 'China', 'Beijing'],
        gold: 38,
        silver: 32,
        bronze: 18,
    },
    {
        location: ['Asia', 'China', 'Shanghai'],
        gold: 20,
        silver: 15,
        bronze: 12,
    },
    { location: ['Asia', 'Japan', 'Tokyo'], gold: 27, silver: 14, bronze: 17 },
    {
        location: ['North America', 'United States', 'Los Angeles'],
        gold: 46,
        silver: 37,
        bronze: 38,
    },
    {
        location: ['North America', 'United States', 'New York'],
        gold: 30,
        silver: 28,
        bronze: 25,
    },
    {
        location: ['North America', 'Canada', 'Toronto'],
        gold: 8,
        silver: 6,
        bronze: 10,
    },
    {
        location: ['South America', 'Brazil', 'Rio de Janeiro'],
        gold: 7,
        silver: 6,
        bronze: 6,
    },
    {
        location: ['Africa', 'South Africa', 'Cape Town'],
        gold: 4,
        silver: 4,
        bronze: 6,
    },
    {
        location: ['Oceania', 'Australia', 'Sydney'],
        gold: 17,
        silver: 7,
        bronze: 22,
    },
    {
        location: ['Oceania', 'New Zealand', 'Auckland'],
        gold: 10,
        silver: 5,
        bronze: 8,
    },
];

const ROTATED_CATEGORY_DATA = [
    { category: 'International Freight', value: 12 },
    { category: 'Long Distance Transport', value: 9 },
    { category: 'Domestic Distribution', value: 6 },
    { category: 'Customs Clearance', value: 4 },
];

type OptionsFactory = () => AgCartesianChartOptions;

type Scenario = {
    name: string;
    optionsFactory: OptionsFactory;
};

const THEME: AgBaseChartThemeOptions<AgCartesianChartOptions> = {
    overrides: {
        common: {
            axes: {
                number: { line: { enabled: true, stroke: 'black' } },
                category: { line: { enabled: true, stroke: 'black' } },
                log: { line: { enabled: true, stroke: 'black' } },
                'unit-time': { line: { enabled: true, stroke: 'black' } },
            },
        },
    },
};

const validScenarios: Scenario[] = [
    {
        name: 'bottom-number-cross-at-zero',
        optionsFactory: () => ({
            data: NUMERIC_DATA,
            theme: THEME,
            axes: {
                x: { type: 'number', position: 'bottom', crossAt: { value: 0 } },
                y: { type: 'number', position: 'left' },
            },
            series: [
                {
                    type: 'line',
                    xKey: 'x',
                    yKey: 'y',
                },
            ],
        }),
    },
    {
        name: 'left-number-cross-at-zero',
        optionsFactory: () => ({
            data: NUMERIC_DATA,
            theme: THEME,
            axes: {
                x: { type: 'number', position: 'bottom' },
                y: { type: 'number', position: 'left', crossAt: { value: 0 } },
            },
            series: [
                {
                    type: 'line',
                    xKey: 'x',
                    yKey: 'y',
                },
            ],
        }),
    },
    {
        name: 'left-number-cross-at-near-boundary',
        optionsFactory: () => ({
            data: NUMERIC_DATA,
            theme: THEME,
            axes: {
                x: { type: 'number', position: 'bottom' },
                y: {
                    type: 'number',
                    position: 'left',
                    crossAt: { value: -9.5 },
                    tick: { size: 20, stroke: 'black' },
                },
            },
            series: [
                {
                    type: 'line',
                    xKey: 'x',
                    yKey: 'y',
                },
            ],
        }),
    },
    {
        name: 'bottom-number-cross-at-near-boundary',
        optionsFactory: () => ({
            data: NUMERIC_DATA,
            theme: THEME,
            axes: {
                x: {
                    type: 'number',
                    position: 'bottom',
                    crossAt: { value: -9.5 },
                    tick: { size: 20, stroke: 'black' },
                },
                y: {
                    type: 'number',
                    position: 'left',
                },
            },
            series: [
                {
                    type: 'line',
                    xKey: 'x',
                    yKey: 'y',
                },
            ],
        }),
    },
    {
        name: 'top-number-cross-at-near-boundary',
        optionsFactory: () => ({
            data: NUMERIC_DATA,
            theme: THEME,
            axes: {
                x: { type: 'number', position: 'top', crossAt: { value: 10 }, tick: { size: 20, stroke: 'black' } },
                y: {
                    type: 'number',
                    position: 'left',
                },
            },
            series: [
                {
                    type: 'line',
                    xKey: 'x',
                    yKey: 'y',
                },
            ],
        }),
    },
    {
        name: 'right-number-cross-at-near-boundary',
        optionsFactory: () => ({
            data: NUMERIC_DATA,
            theme: THEME,
            axes: {
                x: { type: 'number', position: 'top' },
                y: {
                    type: 'number',
                    position: 'right',
                    crossAt: { value: 9.5 },
                    tick: { size: 20, stroke: 'black' },
                },
            },
            series: [
                {
                    type: 'line',
                    xKey: 'x',
                    yKey: 'y',
                },
            ],
        }),
    },
    {
        name: 'right-log-cross-at-zero',
        optionsFactory: () => ({
            theme: THEME,
            data: LOG_DATA,
            axes: {
                x: { type: 'number', position: 'bottom' },
                y: { type: 'log', position: 'right', crossAt: { value: 0 } },
            },
            series: [
                {
                    type: 'line',
                    xKey: 'x2',
                    yKey: 'y2',
                },
            ],
        }),
    },
    {
        name: 'bottom-number-cross-at-log-100',
        optionsFactory: () => ({
            theme: THEME,
            data: LOG_DATA,
            axes: {
                x: { type: 'number', position: 'bottom', crossAt: { value: 100 } },
                y: { type: 'log', position: 'right' },
            },
            series: [
                {
                    type: 'line',
                    xKey: 'x2',
                    yKey: 'y2',
                },
            ],
        }),
    },
    {
        name: 'top-unit-time-cross-at-two',
        optionsFactory: () => ({
            data: TIME_DATA,
            theme: THEME,
            axes: {
                x: { type: 'unit-time', position: 'top', crossAt: { value: 2 } },
                y: { type: 'number', position: 'left' },
            },
            series: [
                {
                    type: 'line',
                    xKey: 'date',
                    yKey: 'value',
                },
            ],
        }),
    },
    {
        name: 'left-number-cross-at-unit-time',
        optionsFactory: () => ({
            data: TIME_DATA,
            theme: THEME,
            axes: {
                x: { type: 'unit-time', position: 'top' },
                y: { type: 'number', position: 'left', crossAt: { value: new Date('2024-01-03T00:00:00Z') } },
            },
            series: [
                {
                    type: 'line',
                    xKey: 'date',
                    yKey: 'value',
                },
            ],
        }),
    },
    {
        name: 'bottom-category-cross-at-zero',
        optionsFactory: () => ({
            data: CATEGORY_DATA,
            theme: THEME,
            axes: {
                x: { type: 'category', position: 'bottom', crossAt: { value: 0 } },
                y: { type: 'number', position: 'left' },
            },
            series: [
                {
                    type: 'bar',
                    xKey: 'category',
                    yKey: 'value',
                },
            ],
            legend: { enabled: false },
        }),
    },
    {
        name: 'left-number-cross-at-category',
        optionsFactory: () => ({
            data: CATEGORY_DATA,
            theme: THEME,
            axes: {
                x: { type: 'category', position: 'bottom' },
                y: { type: 'number', position: 'left', crossAt: { value: 'B' } },
            },
            series: [
                {
                    type: 'bar',
                    xKey: 'category',
                    yKey: 'value',
                },
            ],
        }),
    },
    {
        name: 'grouped-category-cross-at-array-value',
        optionsFactory: () => ({
            data: GROUPED_CATEGORY_DATA,
            theme: THEME,
            axes: {
                x: {
                    type: 'grouped-category',
                    position: 'bottom',
                    depthOptions: [{}, { label: { fontWeight: 'bold' } }, { label: { fontSize: 10 } }],
                    crossAt: { value: 40 },
                },
                y: {
                    type: 'number',
                    position: 'left',
                    crossAt: { value: ['North America', 'United States', 'New York'] },
                },
            },
            series: [
                {
                    type: 'bar',
                    xKey: 'location',
                    xName: 'Location',
                    yKey: 'gold',
                    yName: 'Gold',
                },
            ],
        }),
    },
];

const outOfDomainScenarios: Scenario[] = [
    {
        name: 'bottom-number-cross-at-outside-domain',
        optionsFactory: () => ({
            data: NUMERIC_DATA,
            theme: THEME,
            axes: {
                x: { type: 'number', position: 'bottom', crossAt: { value: 999 } },
                y: { type: 'number', position: 'left' },
            },
            series: [
                {
                    type: 'line',
                    xKey: 'x',
                    yKey: 'y',
                },
            ],
        }),
    },
];

const invalidValueScenarios: Scenario[] = [
    {
        name: 'bottom-number-cross-at-invalid-value',
        optionsFactory: () => ({
            data: NUMERIC_DATA,
            theme: THEME,
            axes: {
                x: { type: 'number', position: 'bottom', crossAt: { value: 'invalid' } },
                y: { type: 'number', position: 'left' },
            },
            series: [
                {
                    type: 'line',
                    xKey: 'x',
                    yKey: 'y',
                },
            ],
        }),
    },
    {
        name: 'left-number-cross-at-missing-category',
        optionsFactory: () => ({
            data: CATEGORY_DATA,
            theme: THEME,
            axes: {
                x: { type: 'category', position: 'bottom' },
                y: { type: 'number', position: 'left', crossAt: { value: 'Z' } },
            },
            series: [
                {
                    type: 'bar',
                    xKey: 'category',
                    yKey: 'value',
                },
            ],
        }),
    },
];

// Bespoke: the bare `AgCharts.create` calls in this suite set the width or height after preparation, which `createChart`
// would overwrite with the default, or skip preparation to take the auto-size path.
describe('CartesianAxis', () => {
    setupMockConsole();
    const compare = async (snapshotId: string) => {
        await compareImageSnapshot(chart, ctx, {
            ...IMAGE_SNAPSHOT_DEFAULTS,
            customSnapshotIdentifier: snapshotId,
        });
    };

    let chart: AgChartInstance;

    afterEach(() => {
        if (chart != null) {
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    const ctx = setupMockCanvas();

    const renderAndSnapshot = async (factory: OptionsFactory, snapshotId: string) => {
        chart = await createChart(factory());
        await compare(snapshotId);
    };

    describe('crossAt', () => {
        describe('valid values', () => {
            it.each(validScenarios)('%s', async ({ name, optionsFactory }) => {
                await renderAndSnapshot(optionsFactory, `cartesian-axis-${name}`);
            });
        });

        describe('out-of-domain values', () => {
            it.each(outOfDomainScenarios)('%s', async ({ name, optionsFactory }) => {
                await renderAndSnapshot(optionsFactory, `cartesian-axis-${name}`);
            });
        });

        describe('invalid values', () => {
            it.each(invalidValueScenarios)('%s', async ({ name, optionsFactory }) => {
                await renderAndSnapshot(optionsFactory, `cartesian-axis-${name}`);
            });
        });

        describe('sticky property', () => {
            const stickyScenarios: Scenario[] = [
                {
                    name: 'cross-at-outside-number-domain-sticky-true',
                    optionsFactory: () => ({
                        data: NUMERIC_DATA,
                        theme: THEME,
                        axes: {
                            x: { type: 'number', position: 'bottom', crossAt: { value: 15, sticky: true } },
                            y: { type: 'number', position: 'left' },
                        },
                        series: [
                            {
                                type: 'line',
                                xKey: 'x',
                                yKey: 'y',
                            },
                        ],
                    }),
                },
                {
                    name: 'cross-at-outside-number-domain-sticky-false',
                    optionsFactory: () => ({
                        data: NUMERIC_DATA,
                        theme: THEME,
                        axes: {
                            x: { type: 'number', position: 'bottom', crossAt: { value: 15, sticky: false } },
                            y: { type: 'number', position: 'left' },
                        },
                        series: [
                            {
                                type: 'line',
                                xKey: 'x',
                                yKey: 'y',
                            },
                        ],
                    }),
                },
                {
                    name: 'cross-at-outside-category-domain-sticky-true',
                    optionsFactory: () => ({
                        data: CATEGORY_DATA,
                        theme: THEME,
                        axes: {
                            x: { type: 'category', position: 'bottom' },
                            y: { type: 'number', position: 'left', crossAt: { value: 'Z', sticky: true } },
                        },
                        series: [
                            {
                                type: 'bar',
                                xKey: 'category',
                                yKey: 'value',
                            },
                        ],
                    }),
                },
                {
                    name: 'cross-at-outside-category-domain-sticky-false',
                    optionsFactory: () => ({
                        data: CATEGORY_DATA,
                        theme: THEME,
                        axes: {
                            x: { type: 'category', position: 'bottom' },
                            y: { type: 'number', position: 'left', crossAt: { value: 'Z', sticky: false } },
                        },
                        series: [
                            {
                                type: 'bar',
                                xKey: 'category',
                                yKey: 'value',
                            },
                        ],
                    }),
                },
                {
                    name: 'cross-at-outside-log-domain-sticky-true',
                    optionsFactory: () => ({
                        theme: THEME,
                        data: LOG_DATA,
                        axes: {
                            x: { type: 'number', position: 'bottom', crossAt: { value: 200000, sticky: true } },
                            y: { type: 'log', position: 'left' },
                        },
                        series: [
                            {
                                type: 'line',
                                xKey: 'x2',
                                yKey: 'y2',
                            },
                        ],
                    }),
                },
                {
                    name: 'cross-at-outside-log-domain-sticky-false',
                    optionsFactory: () => ({
                        theme: THEME,
                        data: LOG_DATA,
                        axes: {
                            x: { type: 'number', position: 'bottom', crossAt: { value: 200000, sticky: false } },
                            y: { type: 'log', position: 'left' },
                        },
                        series: [
                            {
                                type: 'line',
                                xKey: 'x2',
                                yKey: 'y2',
                            },
                        ],
                    }),
                },
                {
                    name: 'cross-at-outside-time-domain-sticky-true',
                    optionsFactory: () => ({
                        data: TIME_DATA,
                        theme: THEME,
                        axes: {
                            x: { type: 'unit-time', position: 'bottom' },
                            y: {
                                type: 'number',
                                position: 'left',
                                crossAt: { value: new Date('2025-01-01T00:00:00Z'), sticky: true },
                            },
                        },
                        series: [
                            {
                                type: 'line',
                                xKey: 'date',
                                yKey: 'value',
                            },
                        ],
                    }),
                },
                {
                    name: 'cross-at-outside-time-domain-sticky-false',
                    optionsFactory: () => ({
                        data: TIME_DATA,
                        theme: THEME,
                        axes: {
                            x: { type: 'unit-time', position: 'bottom' },
                            y: {
                                type: 'number',
                                position: 'left',
                                crossAt: { value: new Date('2025-01-01T00:00:00Z'), sticky: false },
                            },
                        },
                        series: [
                            {
                                type: 'line',
                                xKey: 'date',
                                yKey: 'value',
                            },
                        ],
                    }),
                },
            ];

            it.each(stickyScenarios)('%s', async ({ name, optionsFactory }) => {
                await renderAndSnapshot(optionsFactory, `cartesian-axis-${name}`);
            });
        });

        describe('removal', () => {
            const optionsWithCrossAt = (crossAt?: AgCartesianAxisCrossAt): AgCartesianChartOptions => ({
                data: NUMERIC_DATA,
                theme: THEME,
                axes: {
                    x: { type: 'number', position: 'bottom', crossAt },
                    y: { type: 'number', position: 'left', crossAt },
                },
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            });

            it.each([
                ['in-domain', { value: 0 }],
                // Out of domain with `sticky: false` hides the axis, so this also covers visibility.
                ['out-of-domain and not sticky', { value: 15, sticky: false }],
            ] as const)(
                'should restore the uncrossed render after adding then removing %s crossAt',
                async (_name, crossAt) => {
                    await expectPixelIdenticalAcrossUpdate(
                        ctx,
                        createChart,
                        optionsWithCrossAt(),
                        optionsWithCrossAt(crossAt),
                        optionsWithCrossAt()
                    );
                }
            );
        });

        describe('jira examples', () => {
            const dataNeg = [];
            for (let x = -6; x <= -0.1; x += 0.05) dataNeg.push({ x, y: 1 / x });

            const dataPos = [];
            for (let x = 0.1; x <= 6; x += 0.05) dataPos.push({ x, y: 1 / x });

            const data = [...dataNeg, { x: 0, y: null }, ...dataPos];

            it('should render a line chart with both axes crossing at 0', async () => {
                const options: AgCartesianChartOptions = {
                    title: { text: 'Axes crossing at 0', fontWeight: 'bold' },
                    data,
                    axes: {
                        x: {
                            type: 'number',
                            position: 'bottom',
                            min: -6,
                            max: 6,
                            line: {
                                stroke: 'black',
                            },
                            tick: {
                                size: 12,
                                stroke: 'black',
                            },
                            crossAt: { value: 0 },
                        },
                        y: {
                            type: 'number',
                            position: 'left',
                            min: -6,
                            max: 6,
                            line: {
                                stroke: 'black',
                            },
                            crossAt: { value: 0 },
                        },
                    },
                    legend: {
                        enabled: true,
                    },
                    series: [
                        {
                            type: 'line',
                            xKey: 'x',
                            yKey: 'y',
                            yName: 'Function plot',
                            strokeWidth: 3,
                            marker: { size: 0 },
                        },
                    ],
                };

                await renderAndSnapshot(() => options, 'cartesian-axes-cross-at-0-example');
            });

            it('should render a line chart with one axis crossing at 0', async () => {
                const options: AgCartesianChartOptions = {
                    title: { text: 'x Axis crossing at 0', fontWeight: 'bold' },
                    data,
                    axes: {
                        x: {
                            type: 'number',
                            position: 'bottom',
                            min: -6,
                            max: 6,
                            line: {
                                stroke: 'black',
                            },
                            tick: {
                                size: 12,
                                stroke: 'black',
                            },
                            crossAt: { value: 0 },
                        },
                        y: {
                            type: 'number',
                            position: 'left',
                            min: -6,
                            max: 6,
                            line: {
                                stroke: 'black',
                            },
                        },
                    },
                    series: [
                        {
                            type: 'line',
                            xKey: 'x',
                            yKey: 'y',
                            yName: 'Function plot',
                            strokeWidth: 3,
                            marker: { size: 0 },
                        },
                    ],
                    legend: {
                        enabled: true,
                    },
                };

                await renderAndSnapshot(() => options, 'cartesian-axis-cross-at-0-example');
            });

            it('should render a bar chart with x axis crossing at 10 and all axis labels and ticks rendered under bars', async () => {
                const options: AgCartesianChartOptions = {
                    data: [
                        { x: 0, y: 15 },
                        { x: 1, y: -3 },
                        { x: 2, y: 3 },
                        { x: 3, y: -15 },
                        { x: 4, y: 2 },
                    ],
                    axes: {
                        x: {
                            type: 'number',
                            position: 'bottom',
                            crossAt: { value: 10 },
                            line: {
                                stroke: 'black',
                            },
                            tick: {
                                size: 12,
                                stroke: 'black',
                            },
                            interval: {
                                values: [0, 1, 2, 3, 4],
                            },
                        },
                        y: { type: 'number', position: 'left', min: -20, max: 20 },
                    },
                    series: [
                        {
                            type: 'bar',
                            direction: 'vertical',
                            xKey: 'x',
                            yKey: 'y',
                            cornerRadius: 14,
                            fill: '#22b8ff',
                        },
                    ],
                };

                await renderAndSnapshot(() => options, 'cartesian-axis-cross-at-10-example');
            });
        });

        describe('title and labels', () => {
            const dataNeg = [];
            for (let x = -6; x <= -0.1; x += 0.05) dataNeg.push({ x, y: 1 / x });

            const dataPos = [];
            for (let x = 0.1; x <= 6; x += 0.05) dataPos.push({ x, y: 1 / x });

            const data = [...dataNeg, { x: 0, y: null }, ...dataPos];

            const optionsFactory =
                (
                    crossAt: AgCartesianAxisCrossAt,
                    xPosition: 'bottom' | 'top' = 'bottom',
                    yPosition: 'left' | 'right' = 'left'
                ): OptionsFactory =>
                () => ({
                    title: { text: 'Axes crossing at 0', fontWeight: 'bold' },
                    data,
                    theme: THEME,
                    axes: {
                        x: {
                            type: 'number',
                            position: xPosition,
                            min: -6,
                            max: 6,
                            title: { text: 'X Axis Title' },
                            crossAt,
                            tick: { size: 12, stroke: 'black' },
                        },
                        y: {
                            type: 'number',
                            position: yPosition,
                            min: -6,
                            max: 6,
                            title: { text: 'Y Axis Title' },
                            crossAt,
                            tick: { size: 12, stroke: 'black' },
                        },
                    },
                    series: [{ type: 'line', xKey: 'x', yKey: 'y', marker: { size: 0 } }],
                });

            it('should render the title at the edge', async () => {
                await renderAndSnapshot(
                    optionsFactory({ value: 0, titlePlacement: 'edge' }),
                    'cartesian-axes-cross-at-0-title-at-edge'
                );
            });

            it('should render the labels at the edge', async () => {
                await renderAndSnapshot(
                    optionsFactory({ value: 0, titlePlacement: 'crossing', labelPlacement: 'edge' }),
                    'cartesian-axes-cross-at-0-labels-at-edge'
                );
            });

            it('should render the title and labels at the edge', async () => {
                await renderAndSnapshot(
                    optionsFactory({ value: 0, titlePlacement: 'edge', labelPlacement: 'edge' }),
                    'cartesian-axes-cross-at-0-title-and-labels-at-edge'
                );
            });

            it('should render the title at the crossing point', async () => {
                await renderAndSnapshot(
                    optionsFactory({ value: 0, titlePlacement: 'crossing' }),
                    'cartesian-axes-cross-at-0-title-at-crossing'
                );
            });

            it('should render the title at the top and right edges by default', async () => {
                await renderAndSnapshot(
                    optionsFactory({ value: 0 }, 'top', 'right'),
                    'cartesian-axes-cross-at-0-title-default-top-right'
                );
            });

            describe.each([
                { name: 'bottom and left', x: 'bottom', y: 'left' },
                { name: 'top and right', x: 'top', y: 'right' },
            ] as const)('on $name axes', ({ x, y }) => {
                const options = (crossAt: AgCartesianAxisCrossAt) => optionsFactory(crossAt, x, y)();

                it('should default the title placement to the edge', async () => {
                    await expectPixelIdenticalAcrossUpdate(
                        ctx,
                        createChart,
                        options({ value: 0 }),
                        options({ value: 0, titlePlacement: 'edge' })
                    );
                });

                it('should render the default title placement differently from the crossing point', async () => {
                    await expectPixelsChangeAcrossUpdate(
                        ctx,
                        createChart,
                        options({ value: 0 }),
                        options({ value: 0, titlePlacement: 'crossing' })
                    );
                });

                it('should default the label placement to the crossing point', async () => {
                    await expectPixelIdenticalAcrossUpdate(
                        ctx,
                        createChart,
                        options({ value: 0, titlePlacement: 'edge' }),
                        options({ value: 0, titlePlacement: 'edge', labelPlacement: 'crossing' })
                    );
                });
            });
        });

        describe('bigint values (AG-18313)', () => {
            const bigintDomainOptions = (value: AgCartesianAxisCrossAt['value']): AgCartesianChartOptions => ({
                data: [
                    { x: -10, y: BIG },
                    { x: 10, y: BIG + 4n },
                ],
                theme: THEME,
                axes: {
                    x: { type: 'number', position: 'bottom', crossAt: { value } },
                    y: { type: 'number', position: 'left', min: BIG, max: BIG + 4n, nice: false },
                },
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            });

            // Where the axis line is drawn, as the scene places it, and the series rect it was placed against.
            const crossPositionY = async (value: AgCartesianAxisCrossAt['value']) => {
                chart = await createChart(bigintDomainOptions(value));
                const { y: translationY } = getAxisLinePosition(chart, 'bottom');
                const { y, height } = getSeriesRect(chart);
                chart.destroy();
                (chart as unknown) = undefined;
                return { translationY, bottom: y + height, height };
            };

            // The axis moves with the cross position: one at the domain minimum sits on the edge, and makes room for
            // its labels, so the offsets stay inside the domain to compare positions under one series rect.
            it('resolves adjacent bigints beyond MAX_SAFE_INTEGER to distinct cross positions', async () => {
                const offsets = [1n, 2n, 3n];
                const positions = [];
                for (const offset of offsets) {
                    positions.push(await crossPositionY(BIG + offset));
                }

                expect(new Set(positions.map((position) => position.translationY)).size).toBe(3);
                // The domain is BIG to BIG + 4, so each step moves the axis a quarter of the height. The rendered
                // translation is floored, so it lands within a pixel below the exact position.
                for (const [i, { translationY, bottom, height }] of positions.entries()) {
                    expect(Math.abs(translationY - (bottom - ((i + 1) * height) / 4))).toBeLessThanOrEqual(1);
                }
            });

            it('renders a bigint crossAt value identically to the equivalent number', async () => {
                const options = (value: AgCartesianAxisCrossAt['value']): AgCartesianChartOptions => ({
                    data: NUMERIC_DATA,
                    theme: THEME,
                    axes: {
                        x: { type: 'number', position: 'bottom', crossAt: { value } },
                        y: { type: 'number', position: 'left' },
                    },
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                });

                await expectPixelIdenticalAcrossUpdate(ctx, createChart, options(0), options(0n), options(0));
            });

            it('accepts a bigint crossAt value on a log axis without warning', async () => {
                const options: AgCartesianChartOptions = {
                    data: [
                        { x: 1, y: 10 },
                        { x: 2, y: 1000 },
                    ],
                    theme: THEME,
                    axes: {
                        x: { type: 'number', position: 'bottom', crossAt: { value: 100n } },
                        y: { type: 'log', position: 'left' },
                    },
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                };
                chart = await createChart(options);
                expectWarningsCalls().toHaveLength(0);
            });

            it('degrades to the uncrossed fallback for a bigint crossAt value on a category axis', async () => {
                const options = (crossAt?: AgCartesianAxisCrossAt): AgCartesianChartOptions => ({
                    data: CATEGORY_DATA,
                    theme: THEME,
                    axes: {
                        x: { type: 'category', position: 'bottom' },
                        y: { type: 'number', position: 'left', ...(crossAt ? { crossAt } : {}) },
                    },
                    series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
                });

                await expectPixelIdenticalAcrossUpdate(ctx, createChart, options({ value: 1n }), options());
                expectWarningsCalls().toHaveLength(0);
            });
        });
    });

    describe('spacing', () => {
        const leftAxesOptions = (inner: object, outer: object): AgCartesianChartOptions => ({
            data: [
                { x: 1, a: 1, b: 10 },
                { x: 2, a: 2, b: 20 },
            ],
            series: [
                { type: 'line', xKey: 'x', yKey: 'a', yKeyAxis: 'inner' },
                { type: 'line', xKey: 'x', yKey: 'b', yKeyAxis: 'outer' },
            ],
            axes: {
                x: { type: 'number', position: 'bottom' },
                inner: { type: 'number', position: 'left', thickness: 40, ...inner },
                outer: { type: 'number', position: 'left', thickness: 40, ...outer },
            },
        });

        const seriesLeft = async (options: AgCartesianChartOptions) => {
            chart?.destroy();
            chart = await createChart(options);
            return getSeriesRect(chart).x;
        };

        it('should space stacked axes by the inner axis spacing, not from the series area', async () => {
            const defaultLeft = await seriesLeft(leftAxesOptions({}, {}));

            expect(await seriesLeft(leftAxesOptions({ spacing: 40 }, {}))).toBe(defaultLeft + 25);
            expect(await seriesLeft(leftAxesOptions({ spacing: 0 }, {}))).toBe(defaultLeft - 15);
            expect(await seriesLeft(leftAxesOptions({}, { spacing: 40 }))).toBe(defaultLeft);
        });
    });

    describe('line', () => {
        const options = (line: AgCartesianChartOptions['axes']): AgCartesianChartOptions => ({
            data: NUMERIC_DATA,
            axes: line,
            series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
        });

        it('renders a fainter axis line with strokeOpacity', async () => {
            await renderAndSnapshot(
                () =>
                    options({
                        x: { type: 'number', position: 'bottom', line: { stroke: 'black', strokeOpacity: 0.2 } },
                        y: { type: 'number', position: 'left', line: { stroke: 'black', strokeOpacity: 0.2 } },
                    }),
                'cartesian-axis-line-stroke-opacity'
            );
        });

        it('renders a dashed axis line with lineDash', async () => {
            await renderAndSnapshot(
                () =>
                    options({
                        x: { type: 'number', position: 'bottom', line: { stroke: 'black', lineDash: [4, 4] } },
                        y: { type: 'number', position: 'left', line: { stroke: 'black', lineDash: [4, 4] } },
                    }),
                'cartesian-axis-line-dash'
            );
        });
    });

    describe('label wrapping', () => {
        it('should avoid premature truncation for rotated category labels', async () => {
            const options: AgCartesianChartOptions = {
                data: ROTATED_CATEGORY_DATA,
                axes: {
                    x: {
                        type: 'category',
                        position: 'bottom',
                        label: {
                            rotation: 90,
                            truncate: true,
                            wrapping: 'never',
                        },
                    },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
                seriesArea: {
                    padding: { right: 600 },
                },
            };

            chart = await createChart(options);
            await compare('cartesian-axis-rotated-category-label-wrap');
        });
    });

    const renderChart = async (options: AgCartesianChartOptions, width?: number) => {
        if (chart != null) {
            chart.destroy();
            (chart as unknown) = undefined;
        }
        prepareTestOptions(options);
        if (width != null) options.width = width;
        chart = AgCharts.create(options);
        await waitForChartStability(chart);
        return chart;
    };

    describe('CRT-1336 wrapped labels in a band narrower than a word', () => {
        const players = ['Cristiano Ronaldo', 'Lionel Messi', 'Kylian Mbappé', 'Erling Haaland', 'Mohamed Salah'];
        const options = (truncate: boolean, fit?: AgCategoryAxisOptions['label']): AgCartesianChartOptions => ({
            data: players.map((player, i) => ({ player, goals: i + 1 })),
            axes: {
                x: {
                    type: 'category',
                    position: 'bottom',
                    label: { rotation: 0, truncate, collision: { alwaysShow: true }, ...fit },
                },
                y: { type: 'number', position: 'left' },
            },
            series: [{ type: 'bar', xKey: 'player', yKey: 'goals' }],
        });

        const fits = [{}, { maxWidth: 200 }, { minimumFontSize: 8 }];
        it.each([500, 300, 200].flatMap((width) => fits.map((fit) => [width, fit] as const)))(
            'keeps labels wrapped at width %d with %o',
            async (width, fit) => {
                await renderChart(options(false, fit), width);

                expect(getAxisLabelTexts(chart, 'bottom')).toEqual(players.map((player) => player.replace(' ', '\n')));
            }
        );

        it.each([{ maxHeight: 20 }, { maxWidth: 30 }])('still keeps labels within %o', async (cap) => {
            await renderChart(options(false, { ...cap, minimumFontSize: 12 }), 200);

            for (const node of getAxisLabelNodes(chart, 'bottom')) {
                const { width, height } = getLocalBox(node);
                expect(width).toBeLessThanOrEqual(cap.maxWidth ?? Infinity);
                expect(height).toBeLessThanOrEqual(cap.maxHeight ?? Infinity);
            }
        });

        it.each([false, true])('renders the docs example labels with truncate %s', async (truncate) => {
            const sportStars = [
                'Usain Bolt',
                'Serena Williams',
                'Michael Phelps',
                'Simone Biles',
                'Lionel Messi',
                'Roger Federer',
                'Katie Ledecky',
                'Cristiano Ronaldo',
                'Naomi Osaka',
                'LeBron James',
                'Max Verstappen',
            ];
            await renderChart(
                {
                    data: sportStars.map((sportStar, i) => ({ sportStar, value: ((i + 3) * 397) % 1000 })),
                    axes: {
                        x: {
                            type: 'category',
                            position: 'bottom',
                            label: { rotation: 0, truncate, collision: { alwaysShow: true } },
                        },
                        y: { type: 'number', position: 'left' },
                    },
                    series: [{ type: 'bar', xKey: 'sportStar', yKey: 'value' }],
                },
                600
            );

            await compare(`crt-1336-always-shown-labels-truncate-${truncate}`);
        });

        it('truncates labels to clear their neighbours when truncate is true', async () => {
            await renderChart(options(true), 300);

            const nodes = getAxisLabelNodes(chart, 'bottom');
            expect(nodes).toHaveLength(players.length);
            expect(nodes.map(getLabelText).some((text) => text.includes('…'))).toBe(true);
            const boxes = nodes.map((node) => Transformable.toCanvas(node));
            for (let i = 1; i < boxes.length; i++) {
                expect(boxes[i - 1].x + boxes[i - 1].width).toBeLessThanOrEqual(boxes[i].x);
            }
        });
    });

    describe('AG-18833 label maxWidth / maxHeight', () => {
        const LONG_NO_SPACES = `test${'x'.repeat(50)}`;
        const LONG_WITH_SPACES = 'one two three four five six seven eight nine ten';

        const leftCategoryOptions = (
            label: Record<string, unknown>,
            labels: string[],
            thickness?: number
        ): AgCartesianChartOptions => ({
            data: labels.map((category, i) => ({ category, value: i + 1 })),
            axes: {
                x: { type: 'category', position: 'left', label, ...(thickness != null && { thickness }) },
                y: { type: 'number', position: 'bottom' },
            },
            series: [{ type: 'bar', direction: 'horizontal', xKey: 'category', yKey: 'value' }],
        });

        // `AgTimeAxisParentLevel.label` omits the fitting options, so the validation tests pass them through a
        // `Record<string, unknown>` to assert the warning without casting.
        const timeOptionsWithParentLevelLabel = (
            parentLevelLabel: Record<string, unknown>,
            label?: Record<string, unknown>
        ): AgCartesianChartOptions => ({
            data: TIME_DATA,
            axes: {
                x: { type: 'time', position: 'bottom', label, parentLevel: { enabled: true, label: parentLevelLabel } },
                y: { type: 'number', position: 'left' },
            },
            series: [{ type: 'line', xKey: 'date', yKey: 'value' }],
        });

        const bottomCategoryOptions = (label: Record<string, unknown>, labels: string[]): AgCartesianChartOptions => ({
            data: labels.map((category, i) => ({ category, value: i + 1 })),
            axes: {
                x: { type: 'category', position: 'bottom', label },
                y: { type: 'number', position: 'left' },
            },
            series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
        });

        const getAxisThickness = (position: string): number => {
            const box = findAxis(chart, position).getBBox();
            return position === 'left' || position === 'right' ? box.width : box.height;
        };

        const findLongNode = (position: string, prefix: string) => {
            const node = getAxisLabelNodes(chart, position).find((n) =>
                getLabelText(n).replaceAll('\n', '').startsWith(prefix)
            );
            expect(node).toBeDefined();
            return node!;
        };

        describe('validation', () => {
            const axisOptions: Record<string, () => AgCartesianChartOptions> = {
                number: () => ({
                    data: NUMERIC_DATA,
                    axes: {
                        x: { type: 'number', position: 'bottom', label: { maxWidth: 50 } },
                        y: { type: 'number', position: 'left' },
                    },
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                }),
                log: () => ({
                    data: LOG_DATA,
                    axes: {
                        x: { type: 'number', position: 'bottom' },
                        y: { type: 'log', position: 'left', label: { maxWidth: 50 } },
                    },
                    series: [{ type: 'line', xKey: 'x2', yKey: 'y2' }],
                }),
                time: () => ({
                    data: TIME_DATA,
                    axes: {
                        x: { type: 'time', position: 'bottom', label: { maxWidth: 50 } },
                        y: { type: 'number', position: 'left' },
                    },
                    series: [{ type: 'line', xKey: 'date', yKey: 'value' }],
                }),
                'unit-time': () => ({
                    data: TIME_DATA,
                    axes: {
                        x: { type: 'unit-time', position: 'bottom', label: { maxWidth: 50 } },
                        y: { type: 'number', position: 'left' },
                    },
                    series: [{ type: 'bar', xKey: 'date', yKey: 'value' }],
                }),
                category: () => ({
                    data: CATEGORY_DATA,
                    axes: {
                        x: { type: 'category', position: 'bottom', label: { maxWidth: 50 } },
                        y: { type: 'number', position: 'left' },
                    },
                    series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
                }),
            };

            it.each(Object.keys(axisOptions))('accepts label.maxWidth on a %s axis without warning', async (type) => {
                await renderChart(axisOptions[type]());
                expect(
                    getAxisLabelNodes(chart, 'bottom').length + getAxisLabelNodes(chart, 'left').length
                ).toBeGreaterThan(0);
                expectWarningsCalls().toEqual([]);
            });

            it.each(Object.keys(axisOptions))(
                'accepts label.minimumFontSize on a %s axis without warning',
                async (type) => {
                    const options = axisOptions[type]();
                    for (const axis of Object.values(options.axes as Record<string, any>)) {
                        if (axis.label != null) axis.label = { minimumFontSize: 8 };
                    }
                    await renderChart(options);
                    expect(
                        getAxisLabelNodes(chart, 'bottom').length + getAxisLabelNodes(chart, 'left').length
                    ).toBeGreaterThan(0);
                    expectWarningsCalls().toEqual([]);
                }
            );

            it('warns for maxWidth on a time axis parentLevel label', async () => {
                await renderChart(timeOptionsWithParentLevelLabel({ maxWidth: 50 }, { maxWidth: 50 }));
                expectWarningsCalls().toEqual([[expect.stringContaining('parentLevel.label.maxWidth')]]);
            });

            it('accepts the fitting options on a grouped-category axis label and depthOptions label', async () => {
                await renderChart({
                    data: GROUPED_CATEGORY_DATA,
                    axes: {
                        x: {
                            type: 'grouped-category',
                            position: 'bottom',
                            label: { maxWidth: 50, maxHeight: 40, minimumFontSize: 8 },
                            depthOptions: [{}, { label: { maxWidth: 80, maxHeight: 30, minimumFontSize: 6 } }],
                        },
                        y: { type: 'number', position: 'left' },
                    },
                    series: [{ type: 'bar', xKey: 'location', yKey: 'gold' }],
                } as AgCartesianChartOptions);
                expect(getAxisLabelNodes(chart, 'bottom').length).toBeGreaterThan(0);
                expectWarningsCalls().toEqual([]);
            });
        });

        describe('left category axis', () => {
            const labels = ['A', LONG_NO_SPACES, LONG_WITH_SPACES];

            it('truncates a long unbreakable label to maxWidth with an ellipsis', async () => {
                await renderChart(leftCategoryOptions({ maxWidth: 80 }, labels));

                const nodes = getAxisLabelNodes(chart, 'left');
                expect(nodes).toHaveLength(3);
                for (const node of nodes) {
                    expect(Transformable.toCanvas(node).width).toBeLessThanOrEqual(80.5);
                }
                expect(getLabelText(findLongNode('left', 'test')).endsWith('…')).toBe(true);
                expectWarningsCalls().toEqual([]);
            });

            it('wraps a long label within maxWidth when wrapping is always', async () => {
                await renderChart(leftCategoryOptions({ maxWidth: 80, wrapping: 'always' }, labels));

                const node = findLongNode('left', 'one');
                const lines = getLabelText(node).split('\n');
                expect(lines.length).toBeGreaterThan(1);
                expect(getLabelText(node).endsWith('…')).toBe(false);
                for (const n of getAxisLabelNodes(chart, 'left')) {
                    expect(Transformable.toCanvas(n).width).toBeLessThanOrEqual(80.5);
                }
            });

            it('truncates wrapped text to maxHeight with an ellipsis', async () => {
                await renderChart(leftCategoryOptions({ maxWidth: 60, maxHeight: 20, wrapping: 'always' }, labels));

                const node = findLongNode('left', 'one');
                expect(Transformable.toCanvas(node).height).toBeLessThanOrEqual(20.5);
                expect(getLabelText(node).endsWith('…')).toBe(true);
            });

            it('hides an overflowing label when truncate is false', async () => {
                await renderChart(leftCategoryOptions({ maxWidth: 30, truncate: false }, labels));

                for (const node of getAxisLabelNodes(chart, 'left')) {
                    expect(getLabelText(node)).not.toContain('test');
                    expect(getLabelText(node)).not.toContain('one');
                }
                expect(getAxisLabelNodes(chart, 'left').some((n) => getLabelText(n) === 'A')).toBe(true);
            });

            it('still truncates when alwaysShow is true', async () => {
                await renderChart(leftCategoryOptions({ maxWidth: 80, collision: { alwaysShow: true } }, labels));

                const node = findLongNode('left', 'test');
                expect(getLabelText(node).endsWith('…')).toBe(true);
                expect(Transformable.toCanvas(node).width).toBeLessThanOrEqual(80.5);
            });

            it('does not grow the axis to maxWidth when labels are short', async () => {
                const shortLabels = ['A', 'BB', 'CCC'];
                await renderChart(leftCategoryOptions({}, shortLabels));
                const unfitted = getAxisThickness('left');

                await renderChart(leftCategoryOptions({ maxWidth: 500 }, shortLabels));
                expect(getAxisThickness('left')).toBeCloseTo(unfitted, 5);
                expect(getAxisThickness('left')).toBeLessThan(100);
            });
        });

        describe('auto-rotated bottom category axis', () => {
            const labels = [
                'International Freight Services',
                'Long Distance Transport Links',
                'Domestic Distribution Centres',
                'Customs Clearance Operations',
                'Warehousing And Storage',
            ];

            it('truncates rotated labels and shrinks the axis', async () => {
                await renderChart(bottomCategoryOptions({ wrapping: 'never' }, labels), 300);
                const unfittedThickness = getAxisThickness('bottom');
                expect(getAxisLabelNodes(chart, 'bottom').every((n) => n.datum.rotation !== 0)).toBe(true);

                await renderChart(bottomCategoryOptions({ maxWidth: 100, wrapping: 'never' }, labels), 300);
                const nodes = getAxisLabelNodes(chart, 'bottom');
                expect(nodes.length).toBeGreaterThan(0);
                for (const node of nodes) {
                    expect(node.datum.rotation).not.toBe(0);
                    expect(getLabelText(node).endsWith('…')).toBe(true);
                }
                expect(getAxisThickness('bottom')).toBeLessThan(unfittedThickness);
            });

            it('re-fits labels wrapped to two lines onto one line using the full room once rotated', async () => {
                const mixed = [
                    'Ops',
                    'Logistics Operations',
                    'Freight Forwarding',
                    'Supercalifragilisticexpialidocious',
                ];
                const options = bottomCategoryOptions({ maxWidth: 200, wrapping: 'on-space' }, mixed);
                options.height = 160;
                await renderChart(options, 340);

                const nodes = getAxisLabelNodes(chart, 'bottom');
                expect(nodes.map(getLabelText)).toEqual(mixed);
                for (const node of nodes) expect(node.datum.rotation).not.toBe(0);
            });
        });

        describe('grouped-category axis', () => {
            const groupedOptions = (
                position: 'left' | 'bottom',
                label: Record<string, unknown>,
                depthOptions?: AgGroupedCategoryDepthOptions[],
                leaves = [LONG_WITH_SPACES, 'B', LONG_NO_SPACES],
                thickness?: number
            ): AgCartesianChartOptions => ({
                data: [
                    { location: ['Northern Hemisphere Region', leaves[0]], value: 3 },
                    { location: ['Northern Hemisphere Region', leaves[1]], value: 5 },
                    { location: ['Southern Hemisphere Region', leaves[2]], value: 4 },
                ],
                axes: {
                    x: {
                        type: 'grouped-category',
                        position,
                        label,
                        depthOptions,
                        ...(thickness != null && { thickness }),
                    },
                    y: { type: 'number', position: position === 'left' ? 'bottom' : 'left' },
                },
                series: [
                    {
                        type: 'bar',
                        direction: position === 'left' ? 'horizontal' : 'vertical',
                        xKey: 'location',
                        yKey: 'value',
                    },
                ],
            });

            // Unfitted long leaves on a bottom axis fill the axis cap and leave no room for the group depth.
            const SHORT_LEAVES = ['A', 'B', 'C'];
            const leafNode = (position: string, prefix: string) => findLongNode(position, prefix);

            it.each([
                ['bottom', 0, 270],
                ['left', 270, 0],
            ] as const)(
                'draws the %s axis group row at %s degrees and its leaves at %s',
                async (position, groupAngle, leafAngle) => {
                    await renderChart(groupedOptions(position, {}, undefined, SHORT_LEAVES));

                    expect(leafNode(position, 'A').datum.rotation).toBeCloseTo(toRadians(leafAngle));
                    expect(leafNode(position, 'North').datum.rotation).toBeCloseTo(toRadians(groupAngle));
                }
            );

            it('truncates a group label to its group rather than hiding it', async () => {
                const depthOptions = [{}, { label: { wrapping: 'never' } }] as AgGroupedCategoryDepthOptions[];
                await renderChart(groupedOptions('bottom', {}, depthOptions, SHORT_LEAVES), 300);

                const node = leafNode('bottom', 'South');
                const text = getLabelText(node);
                expect(text.endsWith('…')).toBe(true);
                expect('Southern Hemisphere Region'.startsWith(text.slice(0, -1))).toBe(true);
                expect(Transformable.toCanvas(node).width).toBeLessThanOrEqual(getSeriesRect(chart).width / 3);
            });

            it('truncates leaf labels to maxWidth on a vertical axis', async () => {
                await renderChart(groupedOptions('left', { maxWidth: 80, wrapping: 'never' }));

                const node = leafNode('left', 'test');
                expect(getLabelText(node).endsWith('…')).toBe(true);
                expect(Transformable.toCanvas(node).width).toBeLessThanOrEqual(80.5);
                expect(getAxisLabelNodes(chart, 'left').some((n) => getLabelText(n) === 'B')).toBe(true);
                expectWarningsCalls().toEqual([]);
            });

            it('applies depthOptions limits to their own depth only', async () => {
                await renderChart(
                    groupedOptions('bottom', {}, [{}, { label: { maxWidth: 60, wrapping: 'never' } }], SHORT_LEAVES)
                );

                const group = leafNode('bottom', 'Northern');
                expect(getLabelText(group).endsWith('…')).toBe(true);
                expect(Transformable.toCanvas(group).width).toBeLessThanOrEqual(60.5);
                expect(getAxisLabelNodes(chart, 'bottom').some((n) => getLabelText(n) === 'B')).toBe(true);
            });

            it('shrinks a group label towards its depth minimumFontSize', async () => {
                await renderChart(
                    groupedOptions(
                        'bottom',
                        {},
                        [{}, { label: { maxWidth: 140, minimumFontSize: 6, wrapping: 'never' } }],
                        SHORT_LEAVES
                    )
                );

                const group = leafNode('bottom', 'Northern');
                expect(getLabelText(group)).toBe('Northern Hemisphere Region');
                expect(group.datum.fontSize).toBeLessThan(12);
                expect(Transformable.toCanvas(group).width).toBeLessThanOrEqual(140.5);
            });

            it.each([false, true])(
                'CRT-1324 shrinks leaves towards minimumFontSize to fit their bands with alwaysShow %s',
                async (alwaysShow) => {
                    const data = ['North', 'South', 'East', 'West', 'Central'].flatMap((group) =>
                        Array.from({ length: 12 }, (_, i) => ({ location: [group, `M${i + 1}`], value: i + 1 }))
                    );
                    await renderChart({
                        data,
                        axes: {
                            y: {
                                type: 'grouped-category',
                                position: 'left',
                                label: { collision: { alwaysShow }, minimumFontSize: 3 },
                                depthOptions: [{}, { label: { rotation: 0 } }],
                            },
                            x: { type: 'number', position: 'bottom' },
                        },
                        series: [{ type: 'bar', direction: 'horizontal', xKey: 'location', yKey: 'value' }],
                    });

                    const leaves = getAxisLabelNodes(chart, 'left').filter((node) =>
                        getLabelText(node).startsWith('M')
                    );
                    expect(leaves).toHaveLength(data.length);
                    for (const leaf of leaves) expect(leaf.datum.fontSize).toBeLessThan(12);
                    expect(axisLabelsOverlap(leaves.map((leaf) => Transformable.toCanvas(leaf)))).toBe(false);
                }
            );

            it('hides a label that does not fit when truncate is false', async () => {
                await renderChart(groupedOptions('left', { maxWidth: 30, wrapping: 'never', truncate: false }));

                const texts = getAxisLabelNodes(chart, 'left').map(getLabelText);
                expect(texts).toContain('B');
                expect(texts.some((text) => text.startsWith('test'))).toBe(false);
            });

            it('fits every depth within the room the axis has', async () => {
                const label = { minimumFontSize: 4, wrapping: 'never', spacing: 10 };
                await renderChart(groupedOptions('left', label), 400);
                const sizeLimit = getAxisSizeLimit(chart, 'left');

                expect(getAxisThickness('left')).toBeLessThanOrEqual(sizeLimit + label.spacing + 1);
                expect(getAxisLabelNodes(chart, 'left').some((n) => n.datum.fontSize < 12)).toBe(true);
            });

            it('counts the label spacing once when fitting to the room the axis has', async () => {
                const label = { minimumFontSize: 4, wrapping: 'never', spacing: 40, rotation: 0 };
                await renderChart(groupedOptions('left', label, [{}, { label: { spacing: 5 } }]), 400);
                const sizeLimit = getAxisSizeLimit(chart, 'left');

                expect(getAxisThickness('left')).toBeLessThanOrEqual(sizeLimit + label.spacing + 1);
                expect(getAxisThickness('left')).toBeGreaterThan(sizeLimit + label.spacing - 10);
            });

            it('keeps a rotated leaf label whole when its rotated extent fits the room', async () => {
                const leaves = ['Cargo', 'Depot', 'Yard'];
                await renderChart(groupedOptions('left', { maxWidth: 100, rotation: 30 }, undefined, leaves, 70));

                const texts = getAxisLabelNodes(chart, 'left').map(getLabelText);
                expect(leaves.every((leaf) => texts.includes(leaf))).toBe(true);
                expect(getAxisThickness('left')).toBeLessThanOrEqual(70);
            });

            it('lets labels overflow their band when alwaysShow is true', async () => {
                const leaves = ['Freight Hub', 'Cargo Depot', 'Supply Yard'];
                const label = {
                    maxWidth: 120,
                    wrapping: 'never',
                    collision: { alwaysShow: true },
                    truncate: false,
                    rotation: 0,
                };
                await renderChart(groupedOptions('bottom', label, undefined, leaves), 200);

                expect(getAxisLabelNodes(chart, 'bottom').map(getLabelText)).toEqual(leaves);
            });
        });

        describe('rotated labels', () => {
            it('keeps a rotated label whole when its rotated extent fits the room', async () => {
                const labels = ['A', 'Cargo', 'Depot'];
                await renderChart(leftCategoryOptions({ maxWidth: 100, rotation: 30 }, labels, 60));

                const nodes = getAxisLabelNodes(chart, 'left');
                expect(nodes.map(getLabelText)).toEqual(labels);
                for (const node of nodes) {
                    expect(Transformable.toCanvas(node).width).toBeLessThanOrEqual(getAxisSizeLimit(chart, 'left'));
                }
            });
        });

        describe('minimumFontSize', () => {
            const MEDIUM = 'Regional Operations Centre';
            const getFontSize = (node: AxisLabelNode) => node.datum.fontSize;

            it('shrinks a label that does not fit maxWidth instead of truncating it', async () => {
                await renderChart(
                    leftCategoryOptions({ maxWidth: 120, minimumFontSize: 8, wrapping: 'never' }, ['A', MEDIUM])
                );

                const node = findLongNode('left', 'Regional');
                expect(getLabelText(node)).toBe(MEDIUM);
                expect(getFontSize(node)).toBeLessThan(12);
                expect(getFontSize(node)).toBeGreaterThanOrEqual(8);
                expect(Transformable.toCanvas(node).width).toBeLessThanOrEqual(120.5);
                expect(getFontSize(getAxisLabelNodes(chart, 'left').find((n) => getLabelText(n) === 'A')!)).toBe(12);
                expectWarningsCalls().toEqual([]);
            });

            it('truncates at minimumFontSize when the label still does not fit', async () => {
                await renderChart(
                    leftCategoryOptions({ maxWidth: 80, minimumFontSize: 10, wrapping: 'never' }, [LONG_NO_SPACES])
                );

                const node = findLongNode('left', 'test');
                expect(getFontSize(node)).toBe(10);
                expect(getLabelText(node).endsWith('…')).toBe(true);
                expect(Transformable.toCanvas(node).width).toBeLessThanOrEqual(80.5);
            });

            it('hides a label that does not fit at minimumFontSize when truncate is false', async () => {
                await renderChart(
                    leftCategoryOptions({ maxWidth: 80, minimumFontSize: 10, wrapping: 'never', truncate: false }, [
                        'A',
                        LONG_NO_SPACES,
                    ])
                );

                expect(getAxisLabelNodes(chart, 'left').map(getLabelText)).toEqual(['A']);
            });

            it('wraps before shrinking when wrapping is enabled', async () => {
                await renderChart(
                    leftCategoryOptions({ maxWidth: 120, minimumFontSize: 8, wrapping: 'on-space' }, [MEDIUM])
                );

                const node = findLongNode('left', 'Regional');
                expect(getFontSize(node)).toBe(12);
                expect(getLabelText(node).split('\n').length).toBeGreaterThan(1);
            });

            it('shrinks to the room in the axis cap with only minimumFontSize set', async () => {
                const label = `${'Operations '.repeat(5)}Centre`;
                await renderChart(leftCategoryOptions({ minimumFontSize: 4, wrapping: 'never' }, ['A', label]), 600);

                const node = findLongNode('left', 'Operations');
                expect(getLabelText(node)).toBe(label);
                expect(getFontSize(node)).toBeLessThan(12);
                expect(getAxisThickness('left')).toBeLessThan(600 / 2);
            });

            it('keeps the label font size when labels fit', async () => {
                await renderChart(leftCategoryOptions({ maxWidth: 200, minimumFontSize: 8 }, ['A', 'BB', 'CCC']));

                for (const node of getAxisLabelNodes(chart, 'left')) {
                    expect(getFontSize(node)).toBe(12);
                }
            });

            it('shrinks labels into their category band before auto-rotating them', async () => {
                const labels = ['Freight Hub', 'Cargo Depot', 'Supply Yard', 'Rail Siding', 'Dock Gate'];
                await renderChart(bottomCategoryOptions({ minimumFontSize: 6, wrapping: 'never' }, labels), 400);

                const nodes = getAxisLabelNodes(chart, 'bottom');
                expect(nodes.map(getLabelText)).toEqual(labels);
                for (const node of nodes) {
                    expect(node.datum.rotation).toBe(0);
                    expect(getFontSize(node)).toBeLessThan(12);
                }
            });

            it('warns for minimumFontSize larger than fontSize', async () => {
                await renderChart(leftCategoryOptions({ minimumFontSize: 20 }, ['A']));
                expectWarningsCalls().toEqual([[expect.stringContaining('minimumFontSize')]]);
            });

            it('warns for minimumFontSize on a time axis parentLevel label', async () => {
                await renderChart(timeOptionsWithParentLevelLabel({ minimumFontSize: 8 }));
                expectWarningsCalls().toEqual([[expect.stringContaining('parentLevel.label.minimumFontSize')]]);
            });
        });

        describe('itemStyler', () => {
            const MEDIUM = 'Regional Operations Centre';
            const styled = (label: Record<string, unknown>) => ({
                ...label,
                wrapping: 'never',
                itemStyler: ({ value }: { value: string }) => (value === MEDIUM ? { fontSize: 24 } : undefined),
            });

            it('fits a label to maxWidth at the font size its itemStyler sets', async () => {
                await renderChart(leftCategoryOptions(styled({ maxWidth: 120 }), ['A', MEDIUM]));

                const node = findLongNode('left', 'Regional');
                expect(node.datum.fontSize).toBe(24);
                expect(getLabelText(node).endsWith('…')).toBe(true);
                expect(Transformable.toCanvas(node).width).toBeLessThanOrEqual(120.5);
            });

            it('shrinks from the font size its itemStyler sets towards minimumFontSize', async () => {
                await renderChart(leftCategoryOptions(styled({ maxWidth: 200, minimumFontSize: 8 }), ['A', MEDIUM]));

                const node = findLongNode('left', 'Regional');
                expect(getLabelText(node)).toBe(MEDIUM);
                expect(node.datum.fontSize).toBeLessThan(24);
                expect(node.datum.fontSize).toBeGreaterThan(12);
                expect(Transformable.toCanvas(node).width).toBeLessThanOrEqual(200.5);
            });
        });
    });

    describe('label lineHeight', () => {
        const seriesAreaHeight = async (label: object, parentLabel: object) => {
            chart = await createChart({
                data: [
                    { date: new Date(2023, 10, 1), value: 2 },
                    { date: new Date(2024, 0, 1), value: 3 },
                    { date: new Date(2024, 2, 1), value: 2 },
                ],
                series: [{ type: 'bar', xKey: 'date', yKey: 'value' }],
                axes: {
                    x: {
                        type: 'time',
                        position: 'bottom',
                        label,
                        parentLevel: { enabled: true, label: { enabled: true, ...parentLabel } },
                    },
                    y: { type: 'number', position: 'left' },
                },
            });
            const { height } = deproxy(chart).seriesRect!;
            chart.destroy();
            return height;
        };

        it('reserves axis size by the lineHeight of the parent level labels', async () => {
            const natural = await seriesAreaHeight({ enabled: false }, { format: '%Y' });
            const tall = await seriesAreaHeight({ enabled: false }, { format: '%Y', lineHeight: 100 });
            expect(natural - tall).toBeGreaterThan(50);
        });
    });

    // Auto-rotation must trigger when category labels would collide on a narrow chart.
    describe('CRT-1048 axis label collision', () => {
        it('should detect overlap when three labels collide with padding', () => {
            const labels = [
                { x: 0, y: 0, width: 40, height: 20 },
                { x: 60, y: 0, width: 40, height: 20 },
                { x: 45, y: 0, width: 40, height: 20 },
            ];
            expect(axisLabelsOverlap(labels, 15)).toBe(true);
        });

        it('should not report overlap for well-spaced labels', () => {
            const labels = [
                { x: 0, y: 0, width: 40, height: 20 },
                { x: 80, y: 0, width: 40, height: 20 },
                { x: 160, y: 0, width: 40, height: 20 },
            ];
            expect(axisLabelsOverlap(labels, 15)).toBe(false);
        });

        it('should detect overlap without padding', () => {
            const labels = [
                { x: 0, y: 0, width: 50, height: 20 },
                { x: 30, y: 0, width: 50, height: 20 },
            ];
            expect(axisLabelsOverlap(labels)).toBe(true);
        });

        it('should auto-rotate labels to avoid collision on narrow chart', async () => {
            const options: AgCartesianChartOptions = {
                data: [
                    { category: 'Corp Tax', value: 150 },
                    { category: 'Council Tax', value: 120 },
                    { category: 'Income Tax', value: 200 },
                    { category: 'VAT', value: 180 },
                    { category: 'Capital Gains', value: 90 },
                    { category: 'Stamp Duty', value: 60 },
                ],
                series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
            };

            prepareTestOptions(options);
            options.width = 300;
            chart = AgCharts.create(options);
            await waitForChartStability(chart);

            // Every node the axis drew, so the visible subset below is a real selection from it.
            expect(getAxisLabelNodes(chart, 'bottom', { visibleOnly: false }).length).toBeGreaterThan(0);
            const visibleLabels = getAxisLabelNodes(chart, 'bottom');
            expect(visibleLabels.length).toBeGreaterThan(0);
            for (const node of visibleLabels) {
                expect(node.datum.rotation).not.toBe(0);
            }

            await compareImageSnapshot(chart, ctx, {
                ...IMAGE_SNAPSHOT_DEFAULTS,
                customSnapshotIdentifier: 'cartesian-axis-label-auto-rotation-narrow',
            });
        });
    });

    describe('label rotation list', () => {
        // No spaces, so wrapping cannot fit it to its band.
        const longLabel = 'InternationalBusinessMachinesCorporationHoldingsAndSubsidiariesWorldwideLimited';
        const categories = [longLabel, 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta'];

        it('truncates a single long label to the chart rather than removing labels', async () => {
            chart = await createChart({
                data: categories.map((category, i) => ({ category, value: i + 1 })),
                axes: { x: { type: 'category', position: 'bottom' }, y: { type: 'number', position: 'left' } },
                series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
            });

            const nodes = getAxisLabelNodes(chart, 'bottom');
            for (const node of nodes) expect(node.datum.rotation).toBe(0);
            const [first, ...rest] = nodes.map(getLabelText);
            expect(first.endsWith('…')).toBe(true);
            expect(longLabel.startsWith(first.slice(0, -1))).toBe(true);
            expect(rest).toEqual(categories.slice(1));
            expect(Transformable.toCanvas(nodes[0]).x).toBeGreaterThanOrEqual(0);

            await compare('cartesian-axis-label-truncates-long-first-label');
        });

        it('centres labels on their band at the fallback rotation they settle on', async () => {
            const teams = [
                'Customer Support Operations',
                'Research and Development',
                'International Sales',
                'Finance and Accounting',
                'Human Resources',
                'Marketing Communications',
                'Legal and Compliance',
                'Information Technology',
                'Procurement and Supply Chain',
                'Corporate Strategy',
            ];
            chart = await createChart({
                data: teams.map((team, i) => ({ team, value: i + 1 })),
                axes: {
                    x: { type: 'category', position: 'bottom', label: { rotation: [0, 335, 270] } },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'team', yKey: 'value' }],
            });

            const nodes = getAxisLabelNodes(chart, 'bottom');
            expect(nodes).toHaveLength(teams.length);
            for (const node of nodes) {
                expect(node.datum.rotation).toBeCloseTo(toRadians(270));
                expect(node.datum.textBaseline).toBe('middle');
            }

            await compare('cartesian-axis-label-fallback-rotation-centred');
        });

        it.each(['bottom', 'top'] as const)(
            'centres %s labels that fall back from a turned first rotation to level',
            async (position) => {
                // Too many for the line height at 90 degrees, so the labels settle on level.
                const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'];
                chart = await createChart({
                    data: letters.map((letter, i) => ({ letter, value: i + 1 })),
                    axes: {
                        x: { type: 'category', position, label: { rotation: [90, 0], collision: { threshold: 0 } } },
                        y: { type: 'number', position: 'left' },
                    },
                    series: [{ type: 'bar', xKey: 'letter', yKey: 'value' }],
                });

                const nodes = getAxisLabelNodes(chart, position);
                expect(nodes).toHaveLength(letters.length);
                for (const node of nodes) {
                    expect(Math.cos(node.datum.rotation)).toBeCloseTo(1);
                    expect(node.datum.textAlign).toBe('center');
                }
            }
        );

        it('keeps a long edge label within the chart at its configured alignment', async () => {
            chart = await createChart({
                data: categories.map((category, i) => ({ category, value: i + 1 })),
                axes: {
                    x: { type: 'category', position: 'bottom', label: { textAlign: 'right' } },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
            });

            const [first] = getAxisLabelNodes(chart, 'bottom');
            expect(getLabelText(first).endsWith('…')).toBe(true);
            expect(Transformable.toCanvas(first).x).toBeGreaterThanOrEqual(0);
        });

        it('keeps labels clear of each other at their configured alignment', async () => {
            // Clear when centred, but right-aligned the long labels reach back over the short ones.
            const labels = Array.from({ length: 7 }, (_, i) => (i % 2 === 1 ? `Long${i}abcdefghijklmnopq` : `S${i}`));
            chart = await createChart({
                data: labels.map((category, i) => ({ category, value: i + 1 })),
                axes: {
                    x: { type: 'category', position: 'bottom', label: { textAlign: 'right', rotation: [0] } },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
            });

            const boxes = getAxisLabelNodes(chart, 'bottom').map((node) => Transformable.toCanvas(node));
            for (let i = 1; i < boxes.length; i++) {
                expect(boxes[i - 1].x + boxes[i - 1].width).toBeLessThanOrEqual(boxes[i].x);
            }
        });

        it('shifts an edge label inward rather than truncating it when it stays clear of its neighbour', async () => {
            const platforms = ['Windows Server', 'macOS', 'Linux'];
            chart = await createChart({
                data: platforms.map((platform, i) => ({ platform, value: i + 1 })),
                axes: { x: { type: 'category', position: 'bottom' }, y: { type: 'number', position: 'right' } },
                series: [{ type: 'area', xKey: 'platform', yKey: 'value' }],
            });

            const nodes = getAxisLabelNodes(chart, 'bottom');
            expect(nodes.map(getLabelText)).toEqual(platforms);
            const [first] = nodes;
            expect(first.datum.rotation).toBe(0);
            expect(Transformable.toCanvas(first).x).toBeGreaterThanOrEqual(0);
            const band = getAxisBandExtent(chart, 'bottom', platforms[0]);
            expect(first.datum.x).toBeGreaterThan((band.start + band.end) / 2);

            await compare('cartesian-axis-label-shifts-edge-label');
        });

        it('shifts the last label inward rather than hiding both end labels when it stays clear of its neighbour', async () => {
            chart = await createChart({
                data: [0, 100].map((x) => ({ x, y: x })),
                axes: {
                    x: { type: 'number', position: 'bottom', interval: { step: 25 }, label: { fontSize: 30 } },
                    y: { type: 'number', position: 'right' },
                },
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            });

            const nodes = getAxisLabelNodes(chart, 'bottom');
            expect(nodes.map(getLabelText)).toEqual(['0', '25', '50', '75', '100']);
            const last = Transformable.toCanvas(nodes.at(-1)!);
            const seriesRect = deproxy(chart).seriesRect!;
            expect(last.x + last.width / 2).toBeLessThan(seriesRect.x + seriesRect.width);
        });

        it('slides an end label only while it stays clear of the nearest visible label', async () => {
            chart = await createChart({
                data: [0, 100].map((x) => ({ x, y: x })),
                axes: {
                    x: {
                        type: 'number',
                        position: 'bottom',
                        interval: { step: 25 },
                        label: { fontSize: 30, formatter: ({ value }) => `Value ${value} units total` },
                    },
                    y: { type: 'number', position: 'right' },
                },
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            });

            const boxes = getAxisLabelNodes(chart, 'bottom')
                .map((node) => Transformable.toCanvas(node))
                .sort((a, b) => a.x - b.x);
            expect(boxes.length).toBeGreaterThan(0);
            for (let i = 1; i < boxes.length; i++) {
                expect(boxes[i - 1].x + boxes[i - 1].width).toBeLessThanOrEqual(boxes[i].x);
            }
        });

        it('thins fixed ticks only as far as a negative threshold requires', async () => {
            chart = await createChart({
                data: [0, 100].map((x) => ({ x, y: x })),
                axes: {
                    x: {
                        type: 'number',
                        position: 'bottom',
                        interval: { step: 10 },
                        label: {
                            rotation: [0],
                            fontSize: 40,
                            collision: { threshold: -20 },
                            formatter: ({ value }) => `Items ${value}`,
                        },
                    },
                    y: { type: 'number', position: 'right' },
                },
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            });

            // Neighbours overlap by more than the 20px the threshold shrinks each label by; every other label by less.
            const values = getAxisLabelNodes(chart, 'bottom').map((node) =>
                Number(/\d+$/.exec(getLabelText(node))![0])
            );
            expect(values.length).toBeGreaterThan(1);
            expect(values.slice(1).map((value, i) => value - values[i])).toEqual(values.slice(1).map(() => 20));
        });

        it('measures turned end labels as drawn before hiding them', async () => {
            const first = 'Opening balance';
            chart = await createChart({
                data: [0, 100].map((x) => ({ x, y: x })),
                axes: {
                    x: {
                        type: 'number',
                        position: 'bottom',
                        interval: { step: 25 },
                        label: { rotation: 90, formatter: ({ value }) => (value === 0 ? first : String(value)) },
                    },
                    y: { type: 'number', position: 'right' },
                },
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            });

            expect(getAxisLabelNodes(chart, 'bottom').map(getLabelText)).toEqual([first, '25', '50', '75', '100']);
        });

        it('keeps a centred first label within the chart', async () => {
            chart = await createChart({
                data: [26, 24, 29, 31, 22].map((price, i) => ({ date: new Date(2024, 0, 1 + i), price })),
                axes: { x: { type: 'time', position: 'bottom' }, y: { type: 'number', position: 'right' } },
                series: [{ type: 'bar', xKey: 'date', yKey: 'price' }],
            });

            const { width } = deproxy(chart).ctx.scene;
            const boxes = getAxisLabelNodes(chart, 'bottom').map((node) => Transformable.toCanvas(node));
            expect(boxes.length).toBeGreaterThan(0);
            for (const box of boxes) {
                expect(box.x).toBeGreaterThanOrEqual(0);
                expect(box.x + box.width).toBeLessThanOrEqual(width);
            }
        });

        it('keeps the whole label box, border included, within the chart', async () => {
            const strokeWidth = 4;
            chart = await createChart({
                data: [1, 2, 3, 4, 5, 6, 10, 11, 12].map((month, value) => ({
                    date: new Date(2024, month - 1, 1),
                    value,
                })),
                axes: {
                    x: {
                        type: 'time',
                        position: 'bottom',
                        label: { border: { strokeWidth, stroke: 'red' }, fill: 'pink', padding: 8 },
                    },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'date', yKey: 'value' }],
            });

            const { width } = deproxy(chart).ctx.scene;
            for (const node of getAxisLabelNodes(chart, 'bottom')) {
                const box = Transformable.toCanvas(node);
                expect(box.x - strokeWidth / 2).toBeGreaterThanOrEqual(0);
                expect(box.x + box.width + strokeWidth / 2).toBeLessThanOrEqual(width);
            }
        });

        it('truncates colliding labels at the last rotation before removing any', async () => {
            const departments = Array.from({ length: 12 }, (_, i) => `Department ${i + 1}`);
            chart = await createChart({
                data: departments.map((category, i) => ({ category, value: i + 1 })),
                axes: {
                    x: { type: 'category', position: 'bottom', label: { rotation: [0] } },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
            });

            const nodes = getAxisLabelNodes(chart, 'bottom');
            const texts = nodes.map(getLabelText);
            expect(texts).toHaveLength(departments.length);
            for (const [i, text] of texts.entries()) {
                expect(text.endsWith('…')).toBe(true);
                expect(departments[i].startsWith(text.slice(0, -1))).toBe(true);
            }
            const boxes = nodes.map(getLocalBox);
            for (let i = 1; i < boxes.length; i++) {
                expect(boxes[i - 1].x + boxes[i - 1].width).toBeLessThanOrEqual(boxes[i].x);
            }

            await compare('cartesian-axis-label-truncates-before-removing');
        });

        it('truncates only the labels that collide when clearing their neighbours', async () => {
            const labels = [
                'A',
                'B',
                'Accountancy',
                'Administration',
                'C',
                'D',
                'Engineering',
                'E',
                'F',
                'G',
                'H',
                'I',
            ];
            chart = await createChart({
                data: labels.map((category, i) => ({ category, value: i + 1 })),
                axes: {
                    x: { type: 'category', position: 'bottom', label: { rotation: [0] } },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
            });

            const nodes = getAxisLabelNodes(chart, 'bottom');
            const texts = nodes.map(getLabelText);
            expect(texts.map((text) => text.endsWith('…'))).toEqual(labels.map((_, i) => i === 2 || i === 3));
            expect(texts.filter((_, i) => i !== 2 && i !== 3)).toEqual(labels.filter((_, i) => i !== 2 && i !== 3));
            const boxes = nodes.map(getLocalBox);
            for (let i = 1; i < boxes.length; i++) {
                expect(boxes[i - 1].x + boxes[i - 1].width).toBeLessThanOrEqual(boxes[i].x);
            }
        });

        it('keeps rotated labels whole that stack line to line across the text', async () => {
            const months = [
                'January',
                'February',
                'March',
                'April',
                'May',
                'June',
                'July',
                'August',
                'September',
                'October',
                'November',
                'December',
            ].map((month) => `${month} 2025`);
            chart = await createChart({
                data: months.map((category, i) => ({ category, value: 20 + ((i * 7) % 25) })),
                axes: {
                    x: { type: 'category', position: 'bottom', label: { rotation: 335 } },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
            });

            const texts = getAxisLabelTexts(chart, 'bottom').map((text) => text.replaceAll('\n', ' '));
            expect(texts).toEqual(months);
        });

        describe('with rotated labels spaced by their line height', () => {
            const items = Array.from({ length: 24 }, (_, i) => `Item ${i + 100}`);
            const rotatedLabelTexts = async (label: AgCategoryAxisOptions['label']) => {
                chart = await createChart({
                    data: items.map((category, i) => ({ category, value: i })),
                    axes: {
                        x: { type: 'category', position: 'bottom', label: { rotation: 335, lineHeight: 36, ...label } },
                        y: { type: 'number', position: 'left' },
                    },
                    series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
                });
                return getAxisLabelTexts(chart, 'bottom');
            };

            it('lets plain labels overlap the leading above and below their glyphs', async () => {
                expect(await rotatedLabelTexts({})).toEqual(items);
            });

            it.each<[string, AgCategoryAxisOptions['label']]>([
                ['boxed by their itemStyler', { itemStyler: () => ({ fill: 'lightgrey', padding: 0 }) }],
                [
                    'with a taller rich-text segment',
                    { formatter: ({ value }) => [{ text: String(value) }, { text: '.', fontSize: 36 }] },
                ],
            ])('shortens labels %s to clear each other', async (_, label) => {
                for (const text of await rotatedLabelTexts(label)) expect(text).toMatch(/…$/);
            });
        });

        it('keeps the collision threshold along the text of rotated labels', async () => {
            const ages = Array.from({ length: 71 }, (_, i) => String(15 + i));
            chart = await createChart({
                data: ages.map((age, i) => ({ age, value: i })),
                axes: {
                    x: { type: 'category', position: 'bottom', label: { collision: { threshold: 30 } } },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'line', xKey: 'age', yKey: 'value' }],
            });

            expect(getAxisLabelTexts(chart, 'bottom')).toEqual(ages.filter((_, i) => i % 4 === 1));
            for (const node of getAxisLabelNodes(chart, 'bottom')) {
                expect(node.datum.rotation).toBeCloseTo(toRadians(335));
            }
        });

        it('truncates rotated labels at the edge of the chart on a single line', async () => {
            const dates = Array.from(
                { length: 12 },
                (_, i) => `Mon ${String(i + 1).padStart(2, '0')} 2004 00:00:00 GMT`
            );
            chart = await createChart({
                data: dates.map((category, i) => ({ category, value: i + 1 })),
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
            });

            const texts = getAxisLabelTexts(chart, 'bottom');
            expect(texts).toHaveLength(dates.length);
            expect(texts[0].endsWith('…')).toBe(true);
            for (const text of texts) expect(text).not.toContain('\n');
        });

        it('keeps unrotated labels wrapped at the edge of the chart on a vertical axis', async () => {
            const regions = [`North ${'region sales and marketing '.repeat(8).trim()}`, 'South'];
            chart = await createChart({
                data: regions.map((category, i) => ({ category, value: i + 1 })),
                axes: {
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'category', position: 'left', label: { maxWidth: 60 } },
                },
                series: [{ type: 'bar', direction: 'horizontal', xKey: 'category', yKey: 'value' }],
            });

            expect(getAxisLabelTexts(chart, 'left')[0]).toContain('\n');
        });

        it('keeps rotated labels on one line while shortening them to clear their neighbours', async () => {
            const dates = Array.from(
                { length: 28 },
                (_, i) => `Thu Apr ${i + 1} 2004 00:00:00 GMT+0000 (Coordinated Universal Time)`
            );
            chart = await createChart({
                data: dates.map((category, i) => ({ category, value: i + 1 })),
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
            });

            const texts = getAxisLabelTexts(chart, 'bottom');
            expect(texts.length).toBeGreaterThan(1);
            expect(texts.filter((text) => text.includes('\n'))).toEqual([]);
        });

        it('thins wrapped labels rather than narrowing them onto more lines to clear their neighbours', async () => {
            const data = Array.from({ length: 36 }, (_, i) => ({
                key: `${2022 + Math.floor(i / 12)}|${new Date(Date.UTC(2022, i)).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' })}`,
                revenue: 12000 + ((i * 370) % 1900),
            }));
            chart = await createChart({
                data,
                axes: {
                    x: {
                        type: 'category',
                        position: 'bottom',
                        label: {
                            maxWidth: 60,
                            formatter: ({ value }: { value: string }) => value.replace('|', ' > '),
                        },
                    },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'key', yKey: 'revenue' }],
            });

            const texts = getAxisLabelTexts(chart, 'bottom');
            expect(texts.length).toBeGreaterThan(1);
            expect(texts.filter((text) => text.includes('…') || !/^\d{4} >\n\w+$/.test(text))).toEqual([]);
            await compare('category-axis-wrapped-labels-thinned-not-narrowed');
        });

        it('still turns to a later rotation when labels are always shown', async () => {
            const departments = Array.from({ length: 12 }, (_, i) => `Department ${i + 1}`);
            chart = await createChart({
                data: departments.map((category, i) => ({ category, value: i + 1 })),
                axes: {
                    x: { type: 'category', position: 'bottom', label: { collision: { alwaysShow: true } } },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
            });

            const nodes = getAxisLabelNodes(chart, 'bottom');
            expect(nodes.map(getLabelText)).toEqual(departments);
            for (const node of nodes) expect(node.datum.rotation).toBeCloseTo(toRadians(335));
        });

        describe('always shown and truncated at the last rotation', () => {
            const teamsOptions = (count: number): AgCartesianChartOptions => ({
                data: Array.from({ length: count }, (_, i) => ({
                    team: i % 2 === 0 ? `Marketing Communications ${i}` : `Customer Support Operations ${i}`,
                    value: i + 1,
                })),
                axes: {
                    x: { type: 'category', position: 'bottom', label: { collision: { alwaysShow: true } } },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'team', yKey: 'value' }],
            });

            it('truncates every label below the usual floor rather than overlapping them', async () => {
                chart = await createChart(teamsOptions(10));
                await chart.updateDelta({ width: 320 });
                await waitForChartStability(chart);

                const nodes = getAxisLabelNodes(chart, 'bottom');
                const kept = nodes.map((node) => getLabelText(node).replace('…', ''));
                expect(kept).toHaveLength(10);
                expect(kept.filter((text) => text.length === 0)).toEqual([]);
                expect(Math.min(...kept.map((text) => text.length))).toBeLessThan(3);
                for (const node of nodes) expect(node.datum.rotation).toBeCloseTo(toRadians(335));
            });

            it('shows every nth label when a label cannot keep one character', async () => {
                chart = await createChart(teamsOptions(32));

                const nodes = getAxisLabelNodes(chart, 'bottom');
                const texts = nodes.map(getLabelText);
                expect(texts.length).toBeLessThan(32);
                expect(texts.filter((text) => text.replace('…', '').length === 0)).toEqual([]);
                await compare('category-axis-always-shown-labels-truncated');
            });
        });

        it('keeps unrotated labels the collision threshold apart, turning them rather than removing any', async () => {
            const quarters = ['Q1', 'Q2', 'Q3', 'Q4'];
            const options = (threshold?: number): AgCartesianChartOptions => ({
                data: quarters.map((category, i) => ({ category, value: i + 1 })),
                axes: {
                    x: { type: 'category', position: 'bottom', label: { collision: { threshold } } },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
            });

            chart = await createChart(options());
            expect(getAxisLabelTexts(chart, 'bottom')).toEqual(quarters);
            for (const node of getAxisLabelNodes(chart, 'bottom')) expect(node.datum.rotation).toBe(0);
            chart.destroy();

            chart = await createChart(options(300));
            expect(getAxisLabelTexts(chart, 'bottom')).toEqual(quarters);
            for (const node of getAxisLabelNodes(chart, 'bottom')) {
                expect(node.datum.rotation).toBeCloseTo(toRadians(335));
            }
        });

        it('applies the collision threshold to labels turned back to horizontal', async () => {
            // Tall and narrow, so only unrotated labels clear each other, and then not by the threshold.
            const tallLabels = Array.from({ length: 8 }, (_, i) => Array.from({ length: 8 }, () => i).join('\n'));
            chart = await createChart({
                data: tallLabels.map((category, i) => ({ category, value: i + 1 })),
                axes: {
                    x: {
                        type: 'category',
                        position: 'bottom',
                        label: { rotation: [90, 0], collision: { threshold: 300 } },
                    },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
            });

            expect(getAxisLabelTexts(chart, 'bottom')).toEqual(tallLabels.filter((_, i) => i % 2 === 0));
            for (const node of getAxisLabelNodes(chart, 'bottom')) expect(node.datum.rotation).toBeCloseTo(Math.PI / 2);
        });

        describe('with ticks fixed by the interval', () => {
            const options = (label: AgNumberAxisOptions['label']): AgCartesianChartOptions => ({
                data: NUMERIC_DATA,
                axes: {
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'number', position: 'left', min: 0, max: 20, interval: { step: 1 }, label },
                },
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            });
            const allValues = Array.from({ length: 21 }, (_, i) => String(i));

            it('labels every nth tick that keeps the collision threshold, keeping every tick', async () => {
                chart = await createChart(options({ collision: { threshold: 30 } }));
                const nodes = getAxisLabelNodes(chart, 'left');
                const values = nodes.map((node) => Number(getLabelText(node)));
                const stride = values[1] - values[0];
                expect(stride).toBeGreaterThan(1);
                expect(values).toEqual(Array.from(values, (_, i) => values[0] + i * stride));
                expect(getAxisTickLayout(chart, 'left').gridLines).toHaveLength(allValues.length);
                const boxes = nodes.map((node) => Transformable.toCanvas(node)).sort((a, b) => a.y - b.y);
                for (let i = 1; i < boxes.length; i++) {
                    expect(boxes[i].y - (boxes[i - 1].y + boxes[i - 1].height)).toBeGreaterThanOrEqual(30);
                }
            });

            it('labels every nth tick that clears overlapping labels, keeping every tick', async () => {
                chart = await createChart(options({ fontSize: 30 }));
                const values = getAxisLabelTexts(chart, 'left').map(Number);
                const stride = values[1] - values[0];
                expect(values[0]).toBe(0);
                expect(stride).toBeGreaterThan(1);
                expect(values).toEqual(Array.from(values, (_, i) => i * stride));
                expect(getAxisTickLayout(chart, 'left').gridLines).toHaveLength(allValues.length);
            });

            it('labels every tick when labels are always shown', async () => {
                chart = await createChart(options({ fontSize: 30, collision: { alwaysShow: true } }));
                expect(getAxisLabelTexts(chart, 'left')).toEqual(allValues);
            });

            it('keeps horizontal labels 5px apart by default', async () => {
                const horizontalOptions: AgCartesianChartOptions = {
                    data: NUMERIC_DATA,
                    axes: {
                        x: {
                            type: 'number',
                            position: 'bottom',
                            min: 0,
                            max: 20,
                            interval: { step: 1 },
                            label: { rotation: 0 },
                        },
                        y: { type: 'number', position: 'left' },
                    },
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                };
                const gaps = () => {
                    const boxes = getAxisLabelNodes(chart, 'bottom')
                        .map((node) => Transformable.toCanvas(node))
                        .sort((a, b) => a.x - b.x);
                    return boxes.slice(1).map((box, i) => box.x - (boxes[i].x + boxes[i].width));
                };
                const resize = async (width: number) => {
                    await chart.updateDelta({ width });
                    await waitForChartStability(chart);
                };

                chart = await createChart(horizontalOptions);
                await resize(500);
                expect(getAxisLabelTexts(chart, 'bottom')).toEqual(allValues);
                expect(Math.min(...gaps())).toBeGreaterThanOrEqual(5);
                expect(Math.min(...gaps())).toBeLessThan(10);

                await resize(440);
                expect(getAxisLabelTexts(chart, 'bottom')).toEqual(allValues.filter((_, i) => i % 2 === 0));

                await chart.updateDelta({ axes: { x: { label: { collision: { threshold: 10 } } } } });
                await resize(500);
                expect(getAxisLabelTexts(chart, 'bottom')).toEqual(allValues.filter((_, i) => i % 2 === 0));
            });
        });
    });

    describe('title text wrap', () => {
        it('should wrap a long axis title to fit within the axis length', async () => {
            const options: AgCartesianChartOptions = {
                data: NUMERIC_DATA,
                axes: {
                    x: {
                        type: 'number',
                        position: 'bottom',
                        title: {
                            enabled: true,
                            text: 'This Is A Very Long Axis Title That Should Be Wrapped Across Multiple Lines',
                        },
                    },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            };

            prepareTestOptions(options);
            options.width = 300;
            chart = AgCharts.create(options);
            await compare('cartesian-axis-title-text-wrap');
        });

        it('should respect title maxWidth', async () => {
            const options: AgCartesianChartOptions = {
                data: NUMERIC_DATA,
                axes: {
                    x: {
                        type: 'number',
                        position: 'bottom',
                        title: {
                            enabled: true,
                            text: 'This Is A Very Long Axis Title That Should Be Wrapped',
                            maxWidth: 150,
                        },
                    },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            };

            chart = await createChart(options);
            await compare('cartesian-axis-title-max-width');
        });

        it('should respect title maxHeight to truncate wrapped text', async () => {
            const options: AgCartesianChartOptions = {
                data: NUMERIC_DATA,
                axes: {
                    x: {
                        type: 'number',
                        position: 'bottom',
                        title: {
                            enabled: true,
                            text: 'This Is A Very Long Axis Title That Should Be Truncated After A Certain Height',
                            maxWidth: 150,
                            maxHeight: 30,
                        },
                    },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            };

            chart = await createChart(options);
            await compare('cartesian-axis-title-max-height');
        });

        it('should clip wrapped title lines by the lineHeight within maxHeight', async () => {
            chart = await createChart({
                data: NUMERIC_DATA,
                axes: {
                    x: {
                        type: 'number',
                        position: 'bottom',
                        title: {
                            enabled: true,
                            text: 'This Is A Very Long Axis Title That Should Be Truncated After A Certain Height',
                            fontSize: 20,
                            lineHeight: 60,
                            maxWidth: 150,
                            maxHeight: 130,
                        },
                    },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            });

            const lines = getAxisTitleText(chart, 'bottom').split('\n');
            expect(lines).toHaveLength(2);
            expect(lines[1]).toContain('\u2026');
        });

        it('refills the last line of a clipped title before its ellipsis, but not across a line break', async () => {
            chart = await createChart({
                data: NUMERIC_DATA,
                title: { text: 'Quarterly Spending On Information Technology', maxWidth: 220, maxHeight: 30 },
                axes: {
                    x: {
                        type: 'number',
                        position: 'bottom',
                        title: { text: 'Information Technology Budget', maxWidth: 160, maxHeight: 20 },
                    },
                    y: {
                        type: 'number',
                        position: 'left',
                        title: { text: 'Spending\nIn Millions Of Pounds', maxWidth: 160, maxHeight: 20 },
                    },
                },
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            });

            expect(getAxisTitleText(chart, 'bottom')).toBe('Information Technology B\u2026');
            expect(getAxisTitleText(chart, 'left')).toBe('Spending\u2026');
            await compare('cartesian-axis-title-max-height-refill');
        });

        it('should not wrap title when wrapping is "never"', async () => {
            const options: AgCartesianChartOptions = {
                data: NUMERIC_DATA,
                axes: {
                    x: {
                        type: 'number',
                        position: 'bottom',
                        title: {
                            enabled: true,
                            text: 'This Is A Very Long Axis Title That Should Not Be Wrapped',
                            wrapping: 'never',
                        },
                    },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            };

            prepareTestOptions(options);
            options.width = 300;
            chart = AgCharts.create(options);
            await compare('cartesian-axis-title-wrap-never');
        });

        it('should wrap title on left axis (vertical)', async () => {
            const options: AgCartesianChartOptions = {
                data: NUMERIC_DATA,
                axes: {
                    x: { type: 'number', position: 'bottom' },
                    y: {
                        type: 'number',
                        position: 'left',
                        title: {
                            enabled: true,
                            text: 'This Is A Very Long Y-Axis Title That Should Be Wrapped',
                        },
                    },
                },
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            };

            prepareTestOptions(options);
            options.height = 300;
            chart = AgCharts.create(options);
            await compare('cartesian-axis-title-wrap-vertical');
        });

        it('should hyphenate title when wrapping is "hyphenate"', async () => {
            const options: AgCartesianChartOptions = {
                data: NUMERIC_DATA,
                axes: {
                    x: {
                        type: 'number',
                        position: 'bottom',
                        title: {
                            enabled: true,
                            text: 'Electroencephalography Measurements',
                            wrapping: 'hyphenate',
                            maxWidth: 100,
                        },
                    },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            };

            chart = await createChart(options);
            await compare('cartesian-axis-title-wrap-hyphenate');
        });

        it('should only wrap on spaces when wrapping is "on-space"', async () => {
            const options: AgCartesianChartOptions = {
                data: NUMERIC_DATA,
                axes: {
                    x: {
                        type: 'number',
                        position: 'bottom',
                        title: {
                            enabled: true,
                            text: 'Electroencephalography Measurements Over Time',
                            wrapping: 'on-space',
                            maxWidth: 100,
                        },
                    },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            };

            chart = await createChart(options);
            await compare('cartesian-axis-title-wrap-on-space');
        });

        describe('small chart', () => {
            const createSmallChart = async (title: AgNumberAxisOptions['title']) => {
                const options: AgCartesianChartOptions = {
                    title: { text: 'Fuel prices' },
                    footnote: { text: 'Source: fuel price statistics' },
                    data: NUMERIC_DATA,
                    axes: {
                        x: { type: 'number', position: 'bottom', title: { text: 'Date' } },
                        y: { type: 'number', position: 'left', title },
                    },
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                };
                prepareTestOptions(options);
                options.width = 300;
                options.height = 200;
                chart = AgCharts.create(options);
                await waitForChartStability(chart);
            };

            it.each<NonNullable<AgNumberAxisOptions['title']>>([
                { text: 'Price in pence' },
                { text: 'Temperature' },
                { text: 'Temperature', truncate: false, maxWidth: 40 },
            ])('truncates instead of splitting a word by default: %j', async (title) => {
                await createSmallChart(title);
                expect(getAxisTitleText(chart, 'left')).toMatch(/^\S+\u2026$/);
            });

            it('splits a word when wrapping is "always"', async () => {
                await createSmallChart({ text: 'Temperature', wrapping: 'always' });
                const lines = getAxisTitleText(chart, 'left').split('\n');
                expect(lines.length).toBeGreaterThan(1);
                expect(lines.join('')).toBe('Temperature');
            });
        });
    });

    describe('title orientation', () => {
        const orientationScenarios: Scenario[] = [
            {
                // A vertical y-axis title rendered horizontally.
                name: 'title-orientation-horizontal-left',
                optionsFactory: () => ({
                    data: NUMERIC_DATA,
                    axes: {
                        x: { type: 'number', position: 'bottom' },
                        y: {
                            type: 'number',
                            position: 'left',
                            title: { enabled: true, text: 'Temperature', orientation: 'horizontal' },
                        },
                    },
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                }),
            },
            {
                name: 'title-orientation-horizontal-right',
                optionsFactory: () => ({
                    data: NUMERIC_DATA,
                    axes: {
                        x: { type: 'number', position: 'bottom' },
                        y: {
                            type: 'number',
                            position: 'right',
                            title: { enabled: true, text: 'Temperature', orientation: 'horizontal' },
                        },
                    },
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                }),
            },
            {
                // The right y-axis title flipped from its default vertical direction.
                name: 'title-orientation-vertical-reversed-right',
                optionsFactory: () => ({
                    data: NUMERIC_DATA,
                    axes: {
                        x: { type: 'number', position: 'bottom' },
                        y: {
                            type: 'number',
                            position: 'right',
                            title: { enabled: true, text: 'Temperature', orientation: 'vertical-reversed' },
                        },
                    },
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                }),
            },
            {
                name: 'title-orientation-vertical-reversed-left',
                optionsFactory: () => ({
                    data: NUMERIC_DATA,
                    axes: {
                        x: { type: 'number', position: 'bottom' },
                        y: {
                            type: 'number',
                            position: 'left',
                            title: { enabled: true, text: 'Temperature', orientation: 'vertical-reversed' },
                        },
                    },
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                }),
            },
            {
                name: 'title-orientation-vertical-reversed-bottom',
                optionsFactory: () => ({
                    data: NUMERIC_DATA,
                    axes: {
                        x: {
                            type: 'number',
                            position: 'bottom',
                            title: { enabled: true, text: 'Distance', orientation: 'vertical-reversed' },
                        },
                        y: { type: 'number', position: 'left' },
                    },
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                }),
            },
            {
                name: 'title-orientation-vertical-top',
                optionsFactory: () => ({
                    data: NUMERIC_DATA,
                    axes: {
                        x: {
                            type: 'number',
                            position: 'top',
                            title: { enabled: true, text: 'Distance', orientation: 'vertical' },
                        },
                        y: { type: 'number', position: 'left' },
                    },
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                }),
            },
        ];

        it.each(orientationScenarios)('$name', async ({ name, optionsFactory }) => {
            await renderAndSnapshot(optionsFactory, `cartesian-axis-${name}`);
        });

        it('reads left and right y-axis titles in the same direction by default', async () => {
            chart = await createChart({
                data: [
                    { x: 0, y: 1, y2: 10 },
                    { x: 1, y: 2, y2: 20 },
                ],
                axes: {
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'number', position: 'left', title: { text: 'Left' } },
                    y2: { type: 'number', position: 'right', title: { text: 'Right' } },
                },
                series: [
                    { type: 'line', xKey: 'x', yKey: 'y' },
                    { type: 'line', xKey: 'x', yKey: 'y2', yKeyAxis: 'y2' },
                ],
            });

            expect(getAxisTitleRotation(chart, 'left')).toBe(-Math.PI / 2);
            expect(getAxisTitleRotation(chart, 'right')).toBe(-Math.PI / 2);
        });
    });

    // Only truncated (ellipsised) labels get a tooltip; wrapped multi-line labels must not.
    describe('CRT-1055 wrapped label tooltip', () => {
        it('should not mark wrapped labels as truncated', async () => {
            const options: AgCartesianChartOptions = {
                data: [
                    { category: 'First Category Label', value: 100 },
                    { category: 'Second Category Label', value: 200 },
                    { category: 'Third Category Label', value: 150 },
                    { category: 'Fourth Category Label', value: 120 },
                ],
                axes: {
                    x: {
                        type: 'category',
                        position: 'bottom',
                        label: {
                            wrapping: 'always',
                        },
                    },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
            };

            prepareTestOptions(options);
            options.width = 300;
            chart = AgCharts.create(options);
            await compare('cartesian-axis-wrapped-label-not-truncated');

            // A hidden label would pass the check vacuously, so read every node the axis drew.
            const labelNodes = getAxisLabelNodes(chart, 'bottom', { visibleOnly: false });
            expect(labelNodes.length).toBeGreaterThan(0);
            for (const node of labelNodes) {
                expect(node.datum.textUntruncated).toBeUndefined();
            }
        });

        it('should mark truncated labels with textUntruncated', async () => {
            const options: AgCartesianChartOptions = {
                data: [
                    { category: 'A Very Long Category Label That Must Be Truncated With Ellipsis', value: 100 },
                    { category: 'Another Extremely Long Category Label That Overflows Band', value: 200 },
                ],
                axes: {
                    x: {
                        type: 'category',
                        position: 'bottom',
                        label: {
                            wrapping: 'never',
                            truncate: true,
                        },
                    },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
            };

            prepareTestOptions(options);
            options.width = 400;
            chart = AgCharts.create(options);
            await waitForChartStability(chart);

            const labelNodes = getAxisLabelNodes(chart, 'bottom', { visibleOnly: false });
            expect(labelNodes.length).toBeGreaterThan(0);
            const truncatedNodes = labelNodes.filter((node) => node.datum.textUntruncated != null);
            expect(truncatedNodes.length).toBeGreaterThan(0);
        });

        it('should truncate labels in bands thinner than a line', async () => {
            const options: AgCartesianChartOptions = {
                data: Array.from({ length: 60 }, (_, i) => ({
                    category: `A very long category label that cannot fit ${i}`,
                    value: i,
                })),
                axes: {
                    x: {
                        type: 'category',
                        position: 'bottom',
                        label: { rotation: 90, truncate: true, wrapping: 'never' },
                    },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
                seriesArea: { padding: { right: 600 } },
            };

            chart = await createChart(options);

            const labelNodes = getAxisLabelNodes(chart, 'bottom', { visibleOnly: false });
            expect(labelNodes.length).toBeGreaterThan(0);
            for (const node of labelNodes) {
                expect(node.datum.textUntruncated).toBeDefined();
            }
        });
    });

    // At a fractional DPR a resizing axis must not oscillate; a sawtooth position is the 1px jitter.
    describe('axis position stability at fractional DPR', () => {
        const PIXEL_RATIO = 2.2;

        let container: HTMLElement;

        beforeEach(() => {
            container = getDocument().createElement('div');
            getDocument().body.append(container);
        });

        afterEach(() => container.remove());

        // Drive the auto-size path; explicit width/height would short-circuit the device-pixel offset.
        const resizeTo = (width: number, height: number) =>
            resizeChartContainer(chart, { width, height, pixelRatio: PIXEL_RATIO });

        // A sweep that never resizes the chart would pass every stability check below, so each one asserts the series
        // rect followed the container.
        const expectResized = (sizes: number[]) => expect(new Set(sizes).size).toBeGreaterThan(1);

        const createAutoSizedChart = () => {
            const options: AgCartesianChartOptions = {
                container,
                data: [
                    { x: 'A', y: 1 },
                    { x: 'B', y: 4 },
                    { x: 'C', y: 2 },
                ],
                series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
            };
            chart = AgCharts.create(options);
        };

        it('keeps the bottom axis Y position fixed as the container width grows', async () => {
            createAutoSizedChart();

            const positions = new Set<number>();
            const sizes: number[] = [];
            for (let width = 300; width <= 320; width++) {
                await resizeTo(width, 200);
                positions.add(getAxisLinePosition(chart, 'bottom').y);
                sizes.push(getSeriesRect(chart).width);
            }

            expectResized(sizes);
            expect(positions.size).toBe(1);
        });

        it('keeps the left axis X position fixed as the container height grows', async () => {
            createAutoSizedChart();

            const positions = new Set<number>();
            const sizes: number[] = [];
            for (let height = 300; height <= 320; height++) {
                await resizeTo(400, height);
                positions.add(getAxisLinePosition(chart, 'left').x);
                sizes.push(getSeriesRect(chart).height);
            }

            expectResized(sizes);
            expect(positions.size).toBe(1);
        });

        // Resizing along the axis's own depth direction moves it monotonically; a reversal is the jitter.
        const directionReversals = (sequence: number[]) => {
            let reversals = 0;
            let previousDirection = 0;
            for (let i = 1; i < sequence.length; i++) {
                const direction = Math.sign(Math.round((sequence[i] - sequence[i - 1]) * 1000));
                if (direction !== 0) {
                    if (previousDirection !== 0 && direction !== previousDirection) reversals++;
                    previousDirection = direction;
                }
            }
            return reversals;
        };

        it('moves the left axis X position monotonically as the container width grows', async () => {
            createAutoSizedChart();

            const positions: number[] = [];
            const sizes: number[] = [];
            for (let width = 300; width <= 320; width++) {
                await resizeTo(width, 200);
                positions.push(getAxisLinePosition(chart, 'left').x);
                sizes.push(getSeriesRect(chart).width);
            }

            expectResized(sizes);
            expect(directionReversals(positions)).toBe(0);
        });

        it('moves the bottom axis Y position monotonically as the container height grows', async () => {
            createAutoSizedChart();

            const positions: number[] = [];
            const sizes: number[] = [];
            for (let height = 300; height <= 320; height++) {
                await resizeTo(400, height);
                positions.push(getAxisLinePosition(chart, 'bottom').y);
                sizes.push(getSeriesRect(chart).height);
            }

            expectResized(sizes);
            expect(directionReversals(positions)).toBe(0);
        });
    });

    describe('AG-17541 toggling axis labels off removes them', () => {
        const baseOptions = (labelEnabled: boolean): AgCartesianChartOptions => ({
            data: CATEGORY_DATA,
            axes: {
                x: { type: 'category', position: 'bottom', label: { enabled: labelEnabled } },
                y: { type: 'number', position: 'left' },
            },
            series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
        });

        // Every node in the scene graph: a visible-only count would pass when the labels were merely hidden.
        const bottomAxisLabelNodes = () => getAxisLabelNodes(chart, 'bottom', { visibleOnly: false });

        it('removes the label nodes when labels are disabled at runtime', async () => {
            const options = baseOptions(true);
            chart = await createChart(options);

            expect(bottomAxisLabelNodes().length).toBeGreaterThan(0);

            const disabled = baseOptions(false);
            prepareTestOptions(disabled);
            await chart.update(disabled);
            await waitForChartStability(chart);

            expect(bottomAxisLabelNodes()).toHaveLength(0);
        });

        it('renders no label nodes when labels are disabled from the initial options', async () => {
            const options = baseOptions(false);
            chart = await createChart(options);

            expect(bottomAxisLabelNodes()).toHaveLength(0);
        });
    });

    describe('AG-17637 picked index matches the label formatter index', () => {
        const REVERSE_DATA = [
            { category: 'Jan', value: 8 },
            { category: 'Mar', value: 6 },
            { category: 'Jun', value: 18 },
            { category: 'Aug', value: 14 },
        ];

        // Drive the real label formatter and record the index it reports for each tick value (last write wins,
        // since the formatter runs once per layout pass).
        const formatterIndexByValue = new Map<number, number>();
        const baseOptions = (reverse: boolean): AgCartesianChartOptions => ({
            data: REVERSE_DATA,
            series: [{ type: 'line', xKey: 'category', yKey: 'value' }],
            axes: {
                x: { type: 'category', position: 'bottom' },
                y: {
                    type: 'number',
                    position: 'left',
                    reverse,
                    label: {
                        formatter: (p) => {
                            formatterIndexByValue.set(p.value, p.index);
                            return String(p.value);
                        },
                    },
                },
            },
        });

        beforeEach(() => formatterIndexByValue.clear());

        const expectPickIndexMatchesFormatter = async (reverse: boolean) => {
            const options = baseOptions(reverse);
            chart = await createChart(options);

            expect(formatterIndexByValue.size).toBeGreaterThan(0);

            for (const [value, formatterIndex] of formatterIndexByValue) {
                const pick = pickAxisValue(chart, 'left', value);
                expect(pick).toBeDefined();
                expect(pick!.index).toBe(formatterIndex);
            }
        };

        it('matches for a normal axis', async () => {
            await expectPickIndexMatchesFormatter(false);
        });

        it('matches for a reversed axis', async () => {
            await expectPickIndexMatchesFormatter(true);

            // On a reversed axis the lowest-value tick must still be index 0, not a negative offset.
            const [minValue] = [...formatterIndexByValue.keys()].sort((a, b) => a - b);
            expect(formatterIndexByValue.get(minValue)).toBe(0);
        });
    });

    // Shared by `axis label textAlign` and `axis label verticalAlign` below: both suites re-anchor
    // labels within the band/column the axis reserved, so they share fixtures and axis-node helpers.
    type TextAlignLabelOptions = {
        rotation?: number;
        textAlign?: TextAlign;
        verticalAlign?: VerticalAlign;
        wrapping?: 'always' | 'never' | 'on-space';
        collision?: { alwaysShow?: boolean };
        formatter?: NonNullable<AgCategoryAxisOptions['label']>['formatter'];
    };

    // Deliberately unequal label widths: a right-positioned category axis is the only vertical
    // axis whose ticks routinely differ in text length.
    const TEXT_ALIGN_CATEGORY_DATA = [
        { category: 'A', value: 10 },
        { category: 'BBBBBBBBBB', value: 20 },
        { category: 'CCC', value: 15 },
    ];

    // Long words so their combined width overflows the ~170px band width at `width: 300`, forcing
    // `wrapping: 'always'` to wrap them onto differing numbers of lines.
    const WRAPPED_HEIGHT_CATEGORY_DATA = [
        { category: 'Elephant', value: 10 },
        { category: 'Elephant Rhinoceros Buffalo', value: 20 },
        { category: 'Elephant Rhinoceros Buffalo Salamander Chimpanzee', value: 15 },
    ];

    const wrappedBottomAxisOptions = (label?: TextAlignLabelOptions): AgCartesianChartOptions => ({
        data: WRAPPED_HEIGHT_CATEGORY_DATA,
        width: 300,
        axes: {
            x: { type: 'category', position: 'bottom', label: { wrapping: 'always', ...(label ?? {}) } },
            y: { type: 'number', position: 'left' },
        },
        series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
    });

    const rightAxisOptions = (label?: TextAlignLabelOptions): AgCartesianChartOptions => ({
        data: TEXT_ALIGN_CATEGORY_DATA,
        axes: {
            x: { type: 'number', position: 'bottom' },
            y: { type: 'category', position: 'right', ...(label ? { label } : {}) },
        },
        series: [{ type: 'bar', direction: 'horizontal', xKey: 'category', yKey: 'value' }],
    });

    const bottomAxisOptions = (label?: TextAlignLabelOptions): AgCartesianChartOptions => ({
        data: TEXT_ALIGN_CATEGORY_DATA,
        axes: {
            x: { type: 'category', position: 'bottom', ...(label ? { label } : {}) },
            y: { type: 'number', position: 'left' },
        },
        series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
    });

    const topAxisOptions = (label?: TextAlignLabelOptions): AgCartesianChartOptions => ({
        data: TEXT_ALIGN_CATEGORY_DATA,
        axes: {
            x: { type: 'category', position: 'top', ...(label ? { label } : {}) },
            y: { type: 'number', position: 'left' },
        },
        series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
    });

    const leftAxisOptions = (label?: TextAlignLabelOptions): AgCartesianChartOptions => ({
        data: NUMERIC_DATA,
        axes: {
            x: { type: 'number', position: 'bottom' },
            y: { type: 'number', position: 'left', ...(label ? { label } : {}) },
        },
        series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
    });

    // The label's own glyph box, before the axis group's transforms.
    const getLocalBox = (node: AxisLabelNode) => {
        const box = node.computeBBoxWithoutTransforms();
        expect(box).toBeDefined();
        return box!;
    };

    // Anchors captured from one chart, keyed by label text so a second chart's nodes (which may
    // come back in a different Selection order) can be compared without relying on array order.
    const captureAnchorsByText = (nodes: AxisLabelNode[]) =>
        new Map(
            nodes.map((n) => [
                getLabelText(n),
                {
                    x: n.datum.x,
                    y: n.datum.y,
                    rotationCenterX: n.datum.rotationCenterX,
                    rotationCenterY: n.datum.rotationCenterY,
                    textBaseline: n.datum.textBaseline,
                    textAlign: n.datum.textAlign,
                },
            ])
        );

    // `axis.label.textAlign` re-anchors unrotated vertical-axis labels within their column, so long
    // labels cannot grow back over the axis line into the series area.
    describe('axis label textAlign', () => {
        it('computes "left" as the natural alignment for an unconfigured right-positioned axis', async () => {
            const options = rightAxisOptions();
            chart = await createChart(options);

            const nodes = getAxisLabelNodes(chart, 'right');
            expect(nodes.map(getLabelText).sort((a, b) => a.localeCompare(b))).toEqual(['A', 'BBBBBBBBBB', 'CCC']);
            for (const node of nodes) {
                expect(node.datum.textAlign).toBe('left');
            }
        });

        it('AC1: "right" textAlign flushes label right edges while left edges keep differing', async () => {
            const options = rightAxisOptions({ textAlign: 'right' });
            chart = await createChart(options);

            const nodes = getAxisLabelNodes(chart, 'right');
            expect(nodes.map(getLabelText).sort((a, b) => a.localeCompare(b))).toEqual(['A', 'BBBBBBBBBB', 'CCC']);

            const boxes = nodes.map((n) => Transformable.toCanvas(n));
            const rightEdges = boxes.map((b) => b.x + b.width);
            const leftEdges = boxes.map((b) => b.x);

            expect(Math.max(...rightEdges) - Math.min(...rightEdges)).toBeLessThanOrEqual(1);
            // Anti-vacuous: the fixture's unequal label widths must still show up as unequal left
            // edges, otherwise the flush right edge would hold trivially for any alignment.
            expect(Math.max(...leftEdges) - Math.min(...leftEdges)).toBeGreaterThan(1);
        });

        it('AC1: "right" textAlign keeps every label clear of the plot area', async () => {
            const options = rightAxisOptions({ textAlign: 'right' });
            chart = await createChart(options);

            const nodes = getAxisLabelNodes(chart, 'right');
            const seriesRect = getSeriesRect(chart);
            const plotBoundary = seriesRect.x + seriesRect.width;

            for (const node of nodes) {
                const box = Transformable.toCanvas(node);
                expect(box.x).toBeGreaterThanOrEqual(plotBoundary - 1);
            }
        });

        it("AC2: textAlign matching the axis's natural alignment produces identical anchors", async () => {
            const naturalOptions = rightAxisOptions();
            chart = await createChart(naturalOptions);
            const naturalAnchors = captureAnchorsByText(getAxisLabelNodes(chart, 'right'));

            chart.destroy();
            (chart as unknown) = undefined;

            const explicitOptions = rightAxisOptions({ textAlign: 'left' });
            chart = await createChart(explicitOptions);
            const explicitNodes = getAxisLabelNodes(chart, 'right');

            expect(explicitNodes.length).toBe(naturalAnchors.size);
            for (const node of explicitNodes) {
                const natural = naturalAnchors.get(getLabelText(node));
                expect(natural).toBeDefined();
                expect(node.datum.x).toBeCloseTo(natural!.x, 5);
                expect(node.datum.rotationCenterX).toBeCloseTo(natural!.rotationCenterX, 5);
            }
        });

        it('TC1: a rotated label aligns within its own bounding box, clear of the series area', async () => {
            const options = rightAxisOptions({ rotation: 45, textAlign: 'right' });
            chart = await createChart(options);

            const nodes = getAxisLabelNodes(chart, 'right');
            expect(nodes.length).toBe(3);

            const seriesRect = getSeriesRect(chart);
            const seriesRight = seriesRect.x + seriesRect.width;
            const boxes = nodes.map((n) => Transformable.toCanvas(n));

            // Rotating the glyphs must not carry them back over the axis line: the series paints on
            // top of the plot area, so a label that reaches into it is partly erased.
            for (const box of boxes) {
                expect(box.x).toBeGreaterThanOrEqual(seriesRight);
            }

            // The alignment still acts on the rotated boxes - their right edges are flush while
            // their differing widths leave the left edges ragged.
            const rightEdges = boxes.map((b) => b.x + b.width);
            for (const edge of rightEdges) {
                expect(edge).toBeCloseTo(rightEdges[0], 5);
            }
            expect(new Set(boxes.map((b) => Math.round(b.width))).size).toBeGreaterThan(1);
        });

        // `'start'`/`'end'` name a side of the paragraph rather than a side of the canvas, so the
        // side they land on has to follow the chart's direction.
        describe('direction-relative alignments', () => {
            const renderRightAxis = async (enableRtl: boolean, label?: TextAlignLabelOptions) => {
                if (chart != null) {
                    chart.destroy();
                    (chart as unknown) = undefined;
                }
                const options: AgCartesianChartOptions = { ...rightAxisOptions(label), enableRtl };
                chart = await createChart(options);
                return chart;
            };

            const expectAnchorsMatch = (nodes: AxisLabelNode[], expected: ReturnType<typeof captureAnchorsByText>) => {
                expect(nodes.length).toBe(expected.size);
                for (const node of nodes) {
                    const anchor = expected.get(getLabelText(node));
                    expect(anchor).toBeDefined();
                    expect(node.datum.x).toBeCloseTo(anchor!.x, 5);
                    expect(node.datum.rotationCenterX).toBeCloseTo(anchor!.rotationCenterX, 5);
                }
            };

            it.each([
                ['start', 'left'],
                ['end', 'right'],
            ] as const)('AC3: resolves "%s" to "%s" in a left-to-right chart', async (textAlign, resolved) => {
                await renderRightAxis(false, { textAlign: resolved });
                const resolvedAnchors = captureAnchorsByText(getAxisLabelNodes(chart, 'right'));
                expect(resolvedAnchors.size).toBe(3);

                await renderRightAxis(false, { textAlign });
                const nodes = getAxisLabelNodes(chart, 'right');
                for (const node of nodes) {
                    expect(node.datum.textAlign).toBe(resolved);
                }
                expectAnchorsMatch(nodes, resolvedAnchors);
            });

            it.each([
                ['start', 'right'],
                ['end', 'left'],
            ] as const)('AC3: resolves "%s" to "%s" in a right-to-left chart', async (textAlign, resolved) => {
                await renderRightAxis(true, { textAlign: resolved });
                const resolvedAnchors = captureAnchorsByText(getAxisLabelNodes(chart, 'right'));
                expect(resolvedAnchors.size).toBe(3);

                await renderRightAxis(true, { textAlign });
                const nodes = getAxisLabelNodes(chart, 'right');
                for (const node of nodes) {
                    expect(node.datum.textAlign).toBe(resolved);
                }
                expectAnchorsMatch(nodes, resolvedAnchors);
            });

            // Anti-vacuous cover for the two cases above: the mapping is only meaningful because the
            // same configured value lands on opposite sides in the two directions.
            it.each(['start', 'end'] as const)(
                'sends "%s" to opposite sides in the two directions',
                async (textAlign) => {
                    await renderRightAxis(false, { textAlign });
                    const ltr = getAxisLabelNodes(chart, 'right').map((n) => n.datum.textAlign);

                    await renderRightAxis(true, { textAlign });
                    const rtl = getAxisLabelNodes(chart, 'right').map((n) => n.datum.textAlign);

                    expect(new Set(ltr).size).toBe(1);
                    expect(new Set(rtl).size).toBe(1);
                    expect(ltr[0]).not.toBe(rtl[0]);
                }
            );

            // The natural alignment of a right-positioned axis is `'left'` whichever way the chart
            // runs, so under RTL it is `'end'` that must leave the anchors untouched.
            it('AC2: an RTL "end" matching the axis\'s natural alignment produces identical anchors', async () => {
                await renderRightAxis(true);
                const naturalNodes = getAxisLabelNodes(chart, 'right');
                for (const node of naturalNodes) {
                    expect(node.datum.textAlign).toBe('left');
                }
                const naturalAnchors = captureAnchorsByText(naturalNodes);
                expect(naturalAnchors.size).toBe(3);

                await renderRightAxis(true, { textAlign: 'end' });
                expectAnchorsMatch(getAxisLabelNodes(chart, 'right'), naturalAnchors);
            });

            it.each([[false], [true]])('AC4: accepts "start" without warning (enableRtl %j)', async (enableRtl) => {
                await renderRightAxis(enableRtl, { textAlign: 'start' });

                expect(getAxisLabelNodes(chart, 'right').length).toBe(3);
                expectWarningsCalls().toEqual([]);
            });
        });

        // A banded scale puts each tick in the middle of its band, so on a horizontal axis the tick
        // position is not an edge anything can align to - the band's own edges are.
        describe('band-scale horizontal axes', () => {
            const renderBottomAxis = async (label?: TextAlignLabelOptions) => {
                if (chart != null) {
                    chart.destroy();
                    (chart as unknown) = undefined;
                }
                const options = bottomAxisOptions(label);
                chart = await createChart(options);
                return chart;
            };

            it('anchors an aligned label on its band edge instead of the tick', async () => {
                await renderBottomAxis();
                const bandwidth = getAxisBandwidth(chart, 'bottom');
                // Anti-vacuous: a zero bandwidth would make every shift below trivially satisfied.
                expect(bandwidth).toBeGreaterThan(1);
                const tickAnchors = captureAnchorsByText(getAxisLabelNodes(chart, 'bottom'));
                expect(tickAnchors.size).toBe(3);

                await renderBottomAxis({ textAlign: 'right' });
                for (const node of getAxisLabelNodes(chart, 'bottom')) {
                    const atTick = tickAnchors.get(getLabelText(node));
                    expect(atTick).toBeDefined();
                    expect(node.datum.x).toBeCloseTo(atTick!.x + bandwidth / 2, 5);
                    expect(node.datum.rotationCenterX).toBeCloseTo(atTick!.x + bandwidth / 2, 5);
                }

                await renderBottomAxis({ textAlign: 'left' });
                for (const node of getAxisLabelNodes(chart, 'bottom')) {
                    const atTick = tickAnchors.get(getLabelText(node));
                    expect(node.datum.x).toBeCloseTo(atTick!.x - bandwidth / 2, 5);
                }

                // `'center'` means the middle of the band, which is where the tick already is.
                await renderBottomAxis({ textAlign: 'center' });
                for (const node of getAxisLabelNodes(chart, 'bottom')) {
                    const atTick = tickAnchors.get(getLabelText(node));
                    expect(node.datum.x).toBeCloseTo(atTick!.x, 5);
                }
            });

            it('renders "right"-aligned labels flush with the right edge of their band', async () => {
                await renderBottomAxis({ textAlign: 'right' });
                const nodes = getAxisLabelNodes(chart, 'bottom');
                expect(nodes.length).toBe(3);

                // A band runs from where the scale places its category to one bandwidth beyond, so
                // the closed form is what the anchor must land on - not a delta off the tick.
                const renderedRightEdges = new Set<number>();
                for (const node of nodes) {
                    const bandRightEdge = getAxisBandExtent(chart, 'bottom', node.datum.text).end;
                    expect(node.datum.x).toBeCloseTo(bandRightEdge, 5);

                    // `'right'` anchors the glyphs' right edge, so the rendered box must end on the
                    // anchor - offset only by the axis group's own placement, which is shared.
                    const box = Transformable.toCanvas(node);
                    renderedRightEdges.add(Math.round((box.x + box.width - node.datum.x) * 10) / 10);
                }
                expect(renderedRightEdges.size).toBe(1);
            });

            it('leaves a continuous horizontal axis anchored on its ticks', async () => {
                const continuousOptions = (label?: TextAlignLabelOptions): AgCartesianChartOptions => ({
                    data: TEXT_ALIGN_CATEGORY_DATA,
                    axes: {
                        x: { type: 'number', position: 'bottom', ...(label ? { label } : {}) },
                        y: { type: 'number', position: 'left' },
                    },
                    series: [{ type: 'scatter', xKey: 'value', yKey: 'value' }],
                });

                const naturalOptions = continuousOptions();
                chart = await createChart(naturalOptions);
                const tickAnchors = captureAnchorsByText(getAxisLabelNodes(chart, 'bottom'));
                expect(tickAnchors.size).toBeGreaterThan(1);

                chart.destroy();
                (chart as unknown) = undefined;

                const alignedOptions = continuousOptions({ textAlign: 'right' });
                chart = await createChart(alignedOptions);

                for (const node of getAxisLabelNodes(chart, 'bottom')) {
                    const natural = tickAnchors.get(getLabelText(node));
                    expect(natural).toBeDefined();
                    expect(node.datum.x).toBeCloseTo(natural!.x, 5);
                }
            });

            // Overflow removal only measures label edges on a horizontal continuous axis, so this is
            // the one fixture whose alignment reaches the edge arithmetic rather than the anchoring.
            it('measures overflow against the resolved alignment on a continuous horizontal axis', async () => {
                const continuousOptions = (textAlign: TextAlign): AgCartesianChartOptions => ({
                    data: TEXT_ALIGN_CATEGORY_DATA,
                    enableRtl: true,
                    axes: {
                        x: { type: 'number', position: 'bottom', label: { textAlign } },
                        y: { type: 'number', position: 'left' },
                    },
                    series: [{ type: 'scatter', xKey: 'value', yKey: 'value' }],
                });

                const render = async (textAlign: TextAlign) => {
                    if (chart != null) {
                        chart.destroy();
                        (chart as unknown) = undefined;
                    }
                    const options = continuousOptions(textAlign);
                    chart = await createChart(options);
                    return getAxisLabelNodes(chart, 'bottom');
                };

                const resolvedAnchors = captureAnchorsByText(await render('left'));
                expect(resolvedAnchors.size).toBeGreaterThan(1);

                const nodes = await render('end');
                expect(nodes.length).toBe(resolvedAnchors.size);
                for (const node of nodes) {
                    expect(node.datum.textAlign).toBe('left');
                    const resolved = resolvedAnchors.get(getLabelText(node));
                    expect(resolved).toBeDefined();
                    expect(node.datum.x).toBeCloseTo(resolved!.x, 5);
                }
            });
        });

        // A top axis reserves its band on the opposite side of the axis line from a bottom one.
        it('keeps rotated labels out of the series area on a top-positioned axis', async () => {
            const options: AgCartesianChartOptions = {
                data: TEXT_ALIGN_CATEGORY_DATA,
                axes: {
                    x: { type: 'category', position: 'top', label: { rotation: -30, textAlign: 'left' } },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
            };
            chart = await createChart(options);

            const nodes = getAxisLabelNodes(chart, 'top');
            expect(nodes.length).toBe(3);

            const seriesTop = getSeriesRect(chart).y;
            for (const node of nodes) {
                const box = Transformable.toCanvas(node);
                expect(box.y + box.height).toBeLessThanOrEqual(seriesTop);
                expect(box.y).toBeGreaterThanOrEqual(0);
            }
        });
    });

    // `axis.label.verticalAlign` is the vertical transpose of `textAlign` above: on a horizontal axis
    // it re-anchors labels within the reserved band, outward of the axis line; on a vertical axis it
    // overrides the label's own baseline (and, on a banded scale, the band edge it anchors against).
    describe('axis label verticalAlign', () => {
        it.each([
            ['bottom', 'top'],
            ['top', 'bottom'],
            ['left', 'middle'],
            ['right', 'middle'],
        ] as const)('AC1: the natural, unconfigured baseline for a "%s" axis is "%s"', async (position, expected) => {
            const factory = {
                bottom: bottomAxisOptions,
                top: topAxisOptions,
                left: leftAxisOptions,
                right: rightAxisOptions,
            }[position];
            const options = factory();
            chart = await createChart(options);

            const nodes = getAxisLabelNodes(chart, position);
            expect(nodes.length).toBeGreaterThan(0);
            for (const node of nodes) {
                expect(node.datum.textBaseline).toBe(expected);
            }
        });

        describe('AC1: differing-height bottom axis labels', () => {
            const measuredHeights = (nodes: AxisLabelNode[]) => nodes.map((n) => Transformable.toCanvas(n).height);

            it('flushes glyph edges while the opposite edges keep differing', async () => {
                const naturalOptions = wrappedBottomAxisOptions();
                chart = await createChart(naturalOptions);
                const naturalHeights = measuredHeights(getAxisLabelNodes(chart, 'bottom'));
                // Anti-vacuous: the fixture's unequal word counts must produce a genuine spread of
                // wrapped label heights, otherwise a flush edge would hold trivially for any align.
                expect(Math.max(...naturalHeights) - Math.min(...naturalHeights)).toBeGreaterThan(1);

                chart.destroy();
                (chart as unknown) = undefined;

                const bottomOptions = wrappedBottomAxisOptions({ verticalAlign: 'bottom' });
                chart = await createChart(bottomOptions);
                const bottomNodes = getAxisLabelNodes(chart, 'bottom');
                const bottomBoxes = bottomNodes.map((n) => Transformable.toCanvas(n));
                const bottomEdges = bottomBoxes.map((b) => b.y + b.height);
                const topEdgesUnderBottomAlign = bottomBoxes.map((b) => b.y);
                expect(Math.max(...bottomEdges) - Math.min(...bottomEdges)).toBeLessThanOrEqual(1);
                expect(Math.max(...topEdgesUnderBottomAlign) - Math.min(...topEdgesUnderBottomAlign)).toBeGreaterThan(
                    1
                );

                chart.destroy();
                (chart as unknown) = undefined;

                const topOptions = wrappedBottomAxisOptions({ verticalAlign: 'top' });
                chart = await createChart(topOptions);
                const topNodes = getAxisLabelNodes(chart, 'bottom');
                const topBoxes = topNodes.map((n) => Transformable.toCanvas(n));
                const topEdges = topBoxes.map((b) => b.y);
                const bottomEdgesUnderTopAlign = topBoxes.map((b) => b.y + b.height);
                expect(Math.max(...topEdges) - Math.min(...topEdges)).toBeLessThanOrEqual(1);
                expect(Math.max(...bottomEdgesUnderTopAlign) - Math.min(...bottomEdgesUnderTopAlign)).toBeGreaterThan(
                    1
                );
            });

            it('flushes segmented labels on an unrotated axis, leaving each segment on its own baseline', async () => {
                const segmentedOptions = (label?: TextAlignLabelOptions) =>
                    wrappedBottomAxisOptions({
                        ...label,
                        formatter: ({ value }) => [
                            { text: String(value).slice(0, 2), fontSize: 18 },
                            { text: ` ${String(value)}`, fontSize: 10, verticalAlign: 'top' as const },
                        ],
                    });

                const naturalOptions = segmentedOptions();
                chart = await createChart(naturalOptions);
                const naturalHeights = measuredHeights(getAxisLabelNodes(chart, 'bottom'));
                expect(Math.max(...naturalHeights) - Math.min(...naturalHeights)).toBeGreaterThan(1);

                chart.destroy();
                (chart as unknown) = undefined;

                const bottomOptions = segmentedOptions({ verticalAlign: 'bottom' });
                chart = await createChart(bottomOptions);
                const nodes = getAxisLabelNodes(chart, 'bottom');
                const boxes = nodes.map((n) => Transformable.toCanvas(n));
                const bottomEdges = boxes.map((b) => b.y + b.height);
                expect(Math.max(...bottomEdges) - Math.min(...bottomEdges)).toBeLessThanOrEqual(1);
                expect(Math.max(...boxes.map((b) => b.y)) - Math.min(...boxes.map((b) => b.y))).toBeGreaterThan(1);

                for (const node of nodes) {
                    const [first, ...rest] = getLabelSegmentAlignments(node);
                    expect(rest.length).toBeGreaterThan(0);
                    expect(first).toBeUndefined();
                    for (const alignment of rest) {
                        expect(alignment).toBe('top');
                    }
                }
            });
        });

        it.each(['bottom', 'top'] as const)(
            'AC1: every verticalAlign on a "%s" axis keeps labels clear of the series area',
            async (position) => {
                const factory = position === 'bottom' ? bottomAxisOptions : topAxisOptions;
                for (const verticalAlign of ['top', 'middle', 'bottom'] as const) {
                    if (chart != null) {
                        chart.destroy();
                        (chart as unknown) = undefined;
                    }
                    const options = factory({ verticalAlign });
                    chart = await createChart(options);

                    const nodes = getAxisLabelNodes(chart, position);
                    expect(nodes.length).toBeGreaterThan(0);
                    const seriesRect = getSeriesRect(chart);
                    const seriesTop = seriesRect.y;
                    const seriesBottom = seriesRect.y + seriesRect.height;
                    for (const node of nodes) {
                        const box = Transformable.toCanvas(node);
                        if (position === 'bottom') {
                            expect(box.y).toBeGreaterThanOrEqual(seriesBottom - 1);
                        } else {
                            expect(box.y + box.height).toBeLessThanOrEqual(seriesTop + 1);
                        }
                    }
                }
            }
        );

        it('AC1: a banded right axis anchors "top"/"bottom" to band edges and stays inside the band', async () => {
            const getBandExtent = (chartInstance: AgChartInstance, text: string) =>
                getAxisBandExtent(chartInstance, 'right', text);

            // The rendered box sits in canvas space, offset from the datum's local `y` anchor by the
            // axis group's own placement - shared across every label on the axis, so it cancels out
            // of a same-axis comparison rather than being predicted from the raw scale value. A
            // `'top'`-baseline box's top edge sits at the anchor; a `'bottom'`-baseline box's bottom
            // edge does, so the edge to read the offset from depends on the baseline.
            const groupOffsetY = (nodes: AxisLabelNode[], edge: (box: { y: number; height: number }) => number) => {
                const offsets = new Set(
                    nodes.map((n) => Math.round((edge(Transformable.toCanvas(n)) - n.datum.y) * 10))
                );
                expect(offsets.size).toBe(1);
                return [...offsets][0] / 10;
            };
            const topEdge = (box: { y: number; height: number }) => box.y;
            const bottomEdge = (box: { y: number; height: number }) => box.y + box.height;

            const topOptions = rightAxisOptions({ verticalAlign: 'top' });
            chart = await createChart(topOptions);
            const topNodes = getAxisLabelNodes(chart, 'right');
            const topOffset = groupOffsetY(topNodes, topEdge);
            for (const node of topNodes) {
                const { start, end, bandwidth } = getBandExtent(chart, getLabelText(node));
                expect(bandwidth).toBeGreaterThan(1);
                const box = Transformable.toCanvas(node);
                expect(box.y).toBeCloseTo(start + topOffset, 1);
                expect(box.y).toBeGreaterThanOrEqual(start + topOffset - 1);
                expect(box.y + box.height).toBeLessThanOrEqual(end + topOffset + 1);
            }

            chart.destroy();
            (chart as unknown) = undefined;

            const bottomOptions = rightAxisOptions({ verticalAlign: 'bottom' });
            chart = await createChart(bottomOptions);
            const bottomNodes = getAxisLabelNodes(chart, 'right');
            const bottomOffset = groupOffsetY(bottomNodes, bottomEdge);
            for (const node of bottomNodes) {
                const { start, end } = getBandExtent(chart, getLabelText(node));
                const box = Transformable.toCanvas(node);
                expect(box.y + box.height).toBeCloseTo(end + bottomOffset, 1);
                expect(box.y).toBeGreaterThanOrEqual(start + bottomOffset - 1);
                expect(box.y + box.height).toBeLessThanOrEqual(end + bottomOffset + 1);
            }
        });

        it("AC1: 'middle' on a horizontal axis centres the glyph box within the reserved band", async () => {
            const topAlignOptions = wrappedBottomAxisOptions({ verticalAlign: 'top' });
            chart = await createChart(topAlignOptions);
            const topBoxes = getAxisLabelNodes(chart, 'bottom').map((n) => Transformable.toCanvas(n));
            const bandTop = Math.min(...topBoxes.map((b) => b.y));

            chart.destroy();
            (chart as unknown) = undefined;

            const bottomAlignOptions = wrappedBottomAxisOptions({ verticalAlign: 'bottom' });
            chart = await createChart(bottomAlignOptions);
            const bottomBoxes = getAxisLabelNodes(chart, 'bottom').map((n) => Transformable.toCanvas(n));
            const bandBottom = Math.max(...bottomBoxes.map((b) => b.y + b.height));

            chart.destroy();
            (chart as unknown) = undefined;

            const middleOptions = wrappedBottomAxisOptions({ verticalAlign: 'middle' });
            chart = await createChart(middleOptions);
            const middleBoxes = getAxisLabelNodes(chart, 'bottom').map((n) => Transformable.toCanvas(n));
            const bandCentre = (bandTop + bandBottom) / 2;
            for (const box of middleBoxes) {
                const boxCentre = box.y + box.height / 2;
                expect(boxCentre).toBeCloseTo(bandCentre, 0);
            }
        });

        describe('AC2: unset leaves every datum unchanged', () => {
            const scaleFixtures = {
                category: {
                    data: TEXT_ALIGN_CATEGORY_DATA,
                    primaryKey: 'category',
                    secondaryKey: 'value',
                    seriesType: 'bar' as const,
                },
                number: { data: NUMERIC_DATA, primaryKey: 'x', secondaryKey: 'y', seriesType: 'line' as const },
                time: { data: TIME_DATA, primaryKey: 'date', secondaryKey: 'value', seriesType: 'line' as const },
            };

            const scaleOptions = (
                scaleType: keyof typeof scaleFixtures,
                position: 'bottom' | 'top' | 'left' | 'right',
                label?: TextAlignLabelOptions
            ): AgCartesianChartOptions => {
                const { data, primaryKey, secondaryKey, seriesType } = scaleFixtures[scaleType];
                const horizontal = position === 'bottom' || position === 'top';
                const primaryAxis: any = { type: scaleType, position, ...(label ? { label } : {}) };
                const secondaryAxis: any = { type: 'number', position: horizontal ? 'left' : 'bottom' };
                const series: any = horizontal
                    ? { type: seriesType, xKey: primaryKey, yKey: secondaryKey }
                    : {
                          type: seriesType,
                          xKey: secondaryKey,
                          yKey: primaryKey,
                          ...(seriesType === 'bar' ? { direction: 'horizontal' } : {}),
                      };
                return {
                    data,
                    axes: horizontal ? { x: primaryAxis, y: secondaryAxis } : { x: secondaryAxis, y: primaryAxis },
                    series: [series],
                };
            };

            // Keyed by `tickId` rather than label text: a time axis routinely repeats a formatted
            // value (e.g. midnight) across several ticks, which `captureAnchorsByText` would collapse.
            const captureAnchorsByTickId = (nodes: AxisLabelNode[]) =>
                new Map(
                    nodes.map((n) => [
                        n.datum.tickId,
                        {
                            x: n.datum.x,
                            y: n.datum.y,
                            rotationCenterX: n.datum.rotationCenterX,
                            rotationCenterY: n.datum.rotationCenterY,
                            textBaseline: n.datum.textBaseline,
                            textAlign: n.datum.textAlign,
                        },
                    ])
                );

            const positions = ['bottom', 'top', 'left', 'right'] as const;
            const scaleTypes = ['category', 'number', 'time'] as const;

            it.each(scaleTypes.flatMap((scaleType) => positions.map((position) => [scaleType, position] as const)))(
                'produces byte-identical datums for a "%s" scale at position "%s"',
                async (scaleType, position) => {
                    const omittedOptions = scaleOptions(scaleType, position);
                    chart = await createChart(omittedOptions);
                    const omittedAnchors = captureAnchorsByTickId(getAxisLabelNodes(chart, position));
                    expect(omittedAnchors.size).toBeGreaterThan(0);

                    chart.destroy();
                    (chart as unknown) = undefined;

                    const explicitOptions = scaleOptions(scaleType, position, { verticalAlign: undefined });
                    chart = await createChart(explicitOptions);
                    const explicitNodes = getAxisLabelNodes(chart, position);

                    expect(explicitNodes.length).toBe(omittedAnchors.size);
                    for (const node of explicitNodes) {
                        const omitted = omittedAnchors.get(node.datum.tickId);
                        expect(omitted).toBeDefined();
                        expect(node.datum).toMatchObject(omitted!);
                    }
                }
            );
        });

        it('TC1: rotation 45 on a bottom axis follows the rotated glyph box, clear of the series area', async () => {
            const options = bottomAxisOptions({ rotation: 45, verticalAlign: 'bottom' });
            chart = await createChart(options);

            const nodes = getAxisLabelNodes(chart, 'bottom');
            expect(nodes.length).toBe(3);

            const seriesRect = getSeriesRect(chart);
            const seriesBottom = seriesRect.y + seriesRect.height;
            const boxes = nodes.map((n) => Transformable.toCanvas(n));
            for (const box of boxes) {
                expect(box.y).toBeGreaterThanOrEqual(seriesBottom - 1);
            }

            const bottomEdges = boxes.map((b) => b.y + b.height);
            for (const edge of bottomEdges) {
                expect(edge).toBeCloseTo(bottomEdges[0], 0);
            }
        });

        const canvasBoxesByText = (position: string) =>
            new Map(getAxisLabelNodes(chart, position).map((n) => [getLabelText(n), Transformable.toCanvas(n)]));

        // On a horizontal axis the value the axis computes for itself already flushes the labels to
        // that edge of the band, so asking for it again has nothing left to move.
        describe('AC2: a verticalAlign equal to the computed baseline is a no-op', () => {
            it.each([
                ['bottom', 'top', 'middle'],
                ['top', 'bottom', 'middle'],
            ] as const)(
                'leaves single-line "%s" axis labels untouched under "%s"',
                async (position, computed, moving) => {
                    const factory = position === 'bottom' ? bottomAxisOptions : topAxisOptions;

                    await renderChart(factory());
                    const naturalAnchors = captureAnchorsByText(getAxisLabelNodes(chart, position));
                    expect(naturalAnchors.size).toBe(3);

                    await renderChart(factory({ verticalAlign: computed }));
                    const matchedNodes = getAxisLabelNodes(chart, position);
                    expect(matchedNodes.length).toBe(3);
                    for (const node of matchedNodes) {
                        const natural = naturalAnchors.get(getLabelText(node));
                        expect(natural).toBeDefined();
                        expect(node.datum).toMatchObject(natural!);
                    }

                    // Anti-vacuous: the comparison must be able to see a move, so a different value
                    // on the same fixture has to shift the anchors it just found identical.
                    await renderChart(factory({ verticalAlign: moving }));
                    const movedYs = getAxisLabelNodes(chart, position).map((n) => n.datum.y);
                    expect(movedYs.some((y, i) => y !== [...naturalAnchors.values()][i].y)).toBe(true);
                }
            );

            it('leaves wrapped, differing-height bottom axis labels untouched under "top"', async () => {
                await renderChart(wrappedBottomAxisOptions());
                const naturalAnchors = captureAnchorsByText(getAxisLabelNodes(chart, 'bottom'));
                const naturalBoxes = canvasBoxesByText('bottom');
                const naturalHeights = [...naturalBoxes.values()].map((b) => b.height);
                // Anti-vacuous: without a genuine spread of label heights every alignment collapses
                // onto the same anchors and the no-op would hold trivially.
                expect(Math.max(...naturalHeights) - Math.min(...naturalHeights)).toBeGreaterThan(1);

                await renderChart(wrappedBottomAxisOptions({ verticalAlign: 'top' }));
                const nodes = getAxisLabelNodes(chart, 'bottom');
                expect(nodes.length).toBe(naturalAnchors.size);
                for (const node of nodes) {
                    const natural = naturalAnchors.get(getLabelText(node));
                    expect(natural).toBeDefined();
                    expect(node.datum).toMatchObject(natural!);

                    const naturalBox = naturalBoxes.get(getLabelText(node));
                    expect(naturalBox).toBeDefined();
                    const box = Transformable.toCanvas(node);
                    expect(box.y).toBeCloseTo(naturalBox!.y, 5);
                    expect(box.height).toBeCloseTo(naturalBox!.height, 5);
                }
            });
        });

        // A continuous vertical axis aligns each label around its own tick anchor, not within a band.
        it('AC1: a continuous vertical axis moves each label around its own tick anchor', async () => {
            await renderChart(leftAxisOptions());
            // Anti-vacuous for "own anchor": a continuous scale has no band whose edges a label
            // could have been flushed to instead.
            expect(getAxisBandwidth(chart, 'left')).toBe(0);

            const naturalAnchors = captureAnchorsByText(getAxisLabelNodes(chart, 'left'));
            const naturalBoxes = canvasBoxesByText('left');
            expect(naturalBoxes.size).toBeGreaterThan(1);

            await renderChart(leftAxisOptions({ verticalAlign: 'middle' }));
            for (const node of getAxisLabelNodes(chart, 'left')) {
                const natural = naturalAnchors.get(getLabelText(node));
                expect(natural).toBeDefined();
                expect(node.datum).toMatchObject(natural!);
            }

            for (const [verticalAlign, textBaseline, direction] of [
                ['top', 'bottom', -1],
                ['bottom', 'top', 1],
            ] as const) {
                await renderChart(leftAxisOptions({ verticalAlign }));
                const nodes = getAxisLabelNodes(chart, 'left');
                expect(nodes.length).toBe(naturalBoxes.size);
                for (const node of nodes) {
                    const natural = naturalAnchors.get(getLabelText(node));
                    const naturalBox = naturalBoxes.get(getLabelText(node));
                    expect(naturalBox).toBeDefined();
                    // The anchor stays on the tick; only the baseline the glyphs hang from changes.
                    expect(node.datum.y).toBeCloseTo(natural!.y, 5);
                    expect(node.datum.textBaseline).toBe(textBaseline);

                    const box = Transformable.toCanvas(node);
                    expect(box.y).toBeCloseTo(naturalBox!.y + (direction * naturalBox!.height) / 2, 1);
                }
            }
        });

        it('TC1: rotation 45 on a left axis keeps every verticalAlign inside the axis column', async () => {
            const innerEdgesByAlign = new Map<string, number[]>();
            const anchorsByAlign = new Map<string, number>();

            for (const verticalAlign of ['top', 'middle', 'bottom'] as const) {
                await renderChart(leftAxisOptions({ rotation: 45, verticalAlign }));
                const nodes = getAxisLabelNodes(chart, 'left');
                expect(nodes.length).toBeGreaterThan(1);
                for (const node of nodes) {
                    expect(node.datum.rotation).not.toBe(0);
                }

                // The series paints over the series area, so on a vertical axis it is the label's
                // x extent - not its y extent - that a rotation can push into it.
                const seriesLeft = getSeriesRect(chart).x;
                const boxes = nodes.map((n) => Transformable.toCanvas(n));
                for (const box of boxes) {
                    expect(box.x + box.width).toBeLessThanOrEqual(seriesLeft + 1);
                    expect(box.x).toBeGreaterThanOrEqual(0);
                }

                innerEdgesByAlign.set(
                    verticalAlign,
                    boxes.map((b) => b.x + b.width)
                );
                anchorsByAlign.set(verticalAlign, nodes[0].datum.x);
            }

            // The correction pins the column's inner edge whatever the alignment does along the axis.
            const allInnerEdges = [...innerEdgesByAlign.values()].flat();
            expect(Math.max(...allInnerEdges) - Math.min(...allInnerEdges)).toBeLessThanOrEqual(1);
            // Anti-vacuous: the three alignments must genuinely place different anchors, otherwise
            // the shared inner edge says nothing.
            expect(new Set([...anchorsByAlign.values()].map((x) => Math.round(x))).size).toBe(3);
        });

        describe('TC1: textAlign and verticalAlign set together on a rotated axis', () => {
            it('lets each option own its own direction on a horizontal axis', async () => {
                await renderChart(bottomAxisOptions({ rotation: 45, verticalAlign: 'bottom' }));
                const verticalOnly = captureAnchorsByText(getAxisLabelNodes(chart, 'bottom'));
                const verticalOnlyBoxes = canvasBoxesByText('bottom');

                await renderChart(bottomAxisOptions({ rotation: 45, textAlign: 'right' }));
                const horizontalOnly = captureAnchorsByText(getAxisLabelNodes(chart, 'bottom'));

                await renderChart(bottomAxisOptions({ rotation: 45, textAlign: 'right', verticalAlign: 'bottom' }));
                const nodes = getAxisLabelNodes(chart, 'bottom');
                expect(nodes.length).toBe(3);
                for (const node of nodes) {
                    const alongAxis = horizontalOnly.get(getLabelText(node));
                    const acrossAxis = verticalOnly.get(getLabelText(node));
                    const acrossAxisBox = verticalOnlyBoxes.get(getLabelText(node));
                    expect(alongAxis).toBeDefined();
                    expect(acrossAxis).toBeDefined();
                    expect(acrossAxisBox).toBeDefined();

                    expect(node.datum.x).toBeCloseTo(alongAxis!.x, 5);
                    // The flush is a statement about the glyphs, and `textAlign` moves those
                    // relative to the anchor, so the rendered edge is what has to survive the
                    // second option - an anchor comparison cannot see the box move.
                    const box = Transformable.toCanvas(node);
                    expect(box.y + box.height).toBeCloseTo(acrossAxisBox!.y + acrossAxisBox!.height, 1);
                    // Anti-vacuous: neither single-option layout already produces the combined one,
                    // so the two coordinates come from different sources.
                    expect(node.datum.y).not.toBeCloseTo(alongAxis!.y, 1);
                    expect(node.datum.x).not.toBeCloseTo(acrossAxis!.x, 1);
                }
            });

            it('keeps the band flush and re-baselines along the axis on a vertical axis', async () => {
                await renderChart(rightAxisOptions({ rotation: 45, textAlign: 'right' }));
                const horizontalOnly = captureAnchorsByText(getAxisLabelNodes(chart, 'right'));
                const horizontalOnlyBoxes = canvasBoxesByText('right');

                await renderChart(rightAxisOptions({ rotation: 45, textAlign: 'right', verticalAlign: 'bottom' }));
                const nodes = getAxisLabelNodes(chart, 'right');
                expect(nodes.length).toBe(3);
                for (const node of nodes) {
                    const flushed = horizontalOnly.get(getLabelText(node));
                    const flushedBox = horizontalOnlyBoxes.get(getLabelText(node));
                    expect(flushed).toBeDefined();
                    expect(flushedBox).toBeDefined();

                    // `textAlign` owns the cross-axis direction: the rendered flush is untouched by
                    // the verticalAlign, which acts along the axis instead. The anchor itself moves
                    // with the baseline, so it is the glyph box that has to land in the same column.
                    const box = Transformable.toCanvas(node);
                    expect(box.x).toBeCloseTo(flushedBox!.x, 1);
                    expect(box.x + box.width).toBeCloseTo(flushedBox!.x + flushedBox!.width, 1);
                    expect(node.datum.textBaseline).toBe('bottom');
                    expect(node.datum.x).not.toBeCloseTo(flushed!.x, 1);
                    expect(box.y).not.toBeCloseTo(flushedBox!.y, 1);
                }
            });
        });

        // The frame `axisLabelsOverlap` compares in: every label shares one rotation, and each is
        // rotated about its own anchor, so rotating the whole layout back by that rotation leaves
        // every glyph box axis-aligned again. Backing a rendered box out of the shared rotation
        // gives `glyph - anchor + rotate(anchor, -rotation)`, so the glyph box has to be taken
        // RELATIVE to its anchor - `computeBBoxWithoutTransforms()` is measured at `node.x`/`node.y`
        // and already carries it, and adding the rotated anchor without subtracting it counts the
        // anchor twice and reports rotated neighbours as clear.
        const collidingPairs = (nodes: AxisLabelNode[]) => {
            const boxes = nodes.map((node) => {
                const local = getLocalBox(node);
                const anchor = rotatePoint(node.x, node.y, -node.rotation);
                return {
                    x: local.x - node.x + anchor.x,
                    y: local.y - node.y + anchor.y,
                    w: local.width,
                    h: local.height,
                };
            });
            let count = 0;
            for (let i = 0; i < boxes.length; i += 1) {
                for (let j = i + 1; j < boxes.length; j += 1) {
                    const a = boxes[i];
                    const b = boxes[j];
                    if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) count += 1;
                }
            }
            return count;
        };

        // The band a rotated horizontal axis flushes into is reconstructed from where the axis's own
        // computed alignment would have put the glyphs, so both of these are about that
        // reconstruction rather than about the flush itself.
        describe('the reserved band on a rotated horizontal axis', () => {
            it('derives the band from the natural placement when textAlign is also set', async () => {
                await renderChart(bottomAxisOptions({ rotation: 45, textAlign: 'right', verticalAlign: 'bottom' }));
                const nodes = getAxisLabelNodes(chart, 'bottom');
                expect(nodes.length).toBe(3);

                const seriesRect = getSeriesRect(chart);
                const seriesBottom = seriesRect.y + seriesRect.height;
                for (const node of nodes) {
                    // The rendered glyphs, not the anchor: a band derived from the overridden
                    // horizontal alignment moves the whole box, which an anchor comparison misses.
                    const box = Transformable.toCanvas(node);
                    expect(box.y).toBeGreaterThanOrEqual(seriesBottom - 1);
                }
            });

            it('flushes labels of differing heights to one common edge', async () => {
                // A per-label font size is the cheapest way to get genuinely differing label heights
                // under rotation, where the available width no longer forces a wrap.
                const sizedLabel: NonNullable<TextAlignLabelOptions['formatter']> = ({ value }) => [
                    { text: String(value), fontSize: String(value).length > 3 ? 36 : 12 },
                ];

                await renderChart(bottomAxisOptions({ rotation: 45, verticalAlign: 'bottom', formatter: sizedLabel }));
                const nodes = getAxisLabelNodes(chart, 'bottom');
                expect(nodes.length).toBe(3);
                const boxes = nodes.map((n) => Transformable.toCanvas(n));
                // Anti-vacuous: the labels must really differ in height, otherwise one common edge
                // holds for any band origin.
                const unrotatedHeights = nodes.map((n) => {
                    const { text } = n.datum;
                    const first = Array.isArray(text) ? text[0] : undefined;
                    return first != null && 'fontSize' in first ? (first.fontSize ?? 0) : 0;
                });
                expect(Math.max(...unrotatedHeights) - Math.min(...unrotatedHeights)).toBeGreaterThan(1);

                const bottomEdges = boxes.map((b) => b.y + b.height);
                expect(Math.max(...bottomEdges) - Math.min(...bottomEdges)).toBeLessThanOrEqual(1);
            });

            // The flush moves each label across the axis by a different amount, and under rotation a
            // cross-axis move is partly along the label's own text direction - so collision
            // avoidance has to run against the flushed geometry, not the anchor it starts from.
            describe('collision avoidance', () => {
                // Alternating short and long labels: a uniform tier flushes as one block, so only
                // differing sizes can pull neighbours into each other.
                const denseOptions = (
                    verticalAlign?: VerticalAlign,
                    avoidCollisions = true
                ): AgCartesianChartOptions => ({
                    data: Array.from({ length: 30 }, (_, i) => ({
                        category: i % 2 === 0 ? `A${i}` : `ABCDE${i}`,
                        value: i,
                    })),
                    width: 600,
                    height: 400,
                    axes: {
                        x: {
                            type: 'category',
                            position: 'bottom',
                            label: {
                                rotation: 45,
                                collision: { alwaysShow: !avoidCollisions },
                                truncate: avoidCollisions,
                                ...(verticalAlign == null ? {} : { verticalAlign }),
                            },
                        },
                        y: { type: 'number', position: 'left' },
                    },
                    series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
                });

                // The suite's verdicts are all "no collisions", which a probe that under-reports
                // would satisfy for free - so prove the probe can see an overlap in exactly this
                // geometry before trusting it to say there is none.
                it('reports the overlaps the same axis has with collision avoidance off', async () => {
                    await renderChart(denseOptions('middle', false));
                    const nodes = getAxisLabelNodes(chart, 'bottom');
                    expect(nodes.length).toBe(30);
                    expect(collidingPairs(nodes)).toBeGreaterThan(0);
                });

                it.each(['top', 'middle', 'bottom'] as VerticalAlign[])(
                    'keeps rotated labels of differing sizes clear of each other under verticalAlign "%s"',
                    async (verticalAlign) => {
                        await renderChart(denseOptions());
                        const baseline = getAxisLabelNodes(chart, 'bottom');
                        // Anti-vacuous: the unaligned axis must itself be collision-free and actually
                        // be labelling something, otherwise the aligned run proves nothing.
                        expect(baseline.length).toBeGreaterThan(1);
                        expect(collidingPairs(baseline)).toBe(0);

                        await renderChart(denseOptions(verticalAlign));
                        const nodes = getAxisLabelNodes(chart, 'bottom');
                        expect(nodes.length).toBeGreaterThan(1);
                        expect(collidingPairs(nodes)).toBe(0);
                    }
                );
            });
        });

        describe('rotated label spacing from the axis line', () => {
            const STACKED_DATA = [
                { category: 'Ant', value: 10 },
                { category: 'Ant Bee', value: 20 },
                { category: 'Ant Bee Cricket', value: 15 },
            ];

            const multiline = ({ value }: { value: unknown }) => String(value).split(' ').join('\n');
            const labelVariants = {
                plain: { formatter: multiline },
                segmented: {
                    formatter: ({ value }: { value: unknown }) =>
                        String(value)
                            .split(' ')
                            .map((word, i) => ({ text: i === 0 ? word : `\n${word}`, fontSize: i === 0 ? 18 : 10 })),
                },
                boxed: { formatter: multiline, fill: 'lightgrey', padding: { top: 4, right: 12, bottom: 8, left: 2 } },
                styled: {
                    formatter: multiline,
                    itemStyler: () => ({ fill: 'lightgrey', padding: { top: 4, right: 12, bottom: 8, left: 2 } }),
                },
            };
            type Position = 'bottom' | 'left' | 'top' | 'right';

            const stackedOptions = (
                position: Position,
                variant: keyof typeof labelVariants,
                rotation: number,
                alignment: object = {}
            ): AgCartesianChartOptions => {
                const horizontal = position === 'bottom' || position === 'top';
                const categoryAxis: any = {
                    type: 'category',
                    position,
                    label: { rotation, collision: { alwaysShow: true }, ...labelVariants[variant], ...alignment },
                };
                const valueAxis: any = { type: 'number', position: horizontal ? 'left' : 'bottom' };
                return {
                    data: STACKED_DATA,
                    width: 600,
                    height: 400,
                    axes: horizontal ? { x: categoryAxis, y: valueAxis } : { x: valueAxis, y: categoryAxis },
                    series: [
                        horizontal
                            ? { type: 'bar', xKey: 'category', yKey: 'value' }
                            : { type: 'bar', direction: 'horizontal', xKey: 'category', yKey: 'value' },
                    ],
                };
            };

            // How far the edge of each label's rendered box nearest the axis line sits from the series area.
            const innerGaps = (nodes: AxisLabelNode[], position: Position) => {
                const seriesRect = getSeriesRect(chart);
                return nodes.map((n) => {
                    const box = Transformable.toCanvas(n);
                    switch (position) {
                        case 'bottom':
                            return box.y - (seriesRect.y + seriesRect.height);
                        case 'top':
                            return seriesRect.y - (box.y + box.height);
                        case 'left':
                            return seriesRect.x - (box.x + box.width);
                        case 'right':
                            return box.x - (seriesRect.x + seriesRect.width);
                    }
                });
            };

            it.each(
                (['bottom', 'left', 'top', 'right'] as const).flatMap((position) =>
                    (['plain', 'segmented', 'boxed', 'styled'] as const).flatMap((variant) =>
                        [-30, 45].map((rotation) => [position, variant, rotation] as const)
                    )
                )
            )(
                'keeps every %s axis label box at the unrotated gap (%s text, rotation %d)',
                async (position, variant, rotation) => {
                    await renderChart(stackedOptions(position, variant, 0));
                    const unrotated = innerGaps(getAxisLabelNodes(chart, position), position);
                    expect(unrotated.length).toBe(3);
                    expect(Math.max(...unrotated) - Math.min(...unrotated)).toBeLessThanOrEqual(1);

                    await renderChart(stackedOptions(position, variant, rotation));
                    const nodes = getAxisLabelNodes(chart, position);
                    // Anti-vacuous: the labels must differ in line count, or a common edge holds for any anchor.
                    const heights = nodes.map((n) => getLocalBox(n).height);
                    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(10);

                    for (const gap of innerGaps(nodes, position)) {
                        expect(gap).toBeCloseTo(unrotated[0], 0);
                    }
                }
            );

            // The alignment that already holds for an unrotated label must leave its drawn box alone.
            it.each([
                ['bottom', { verticalAlign: 'top' }],
                ['top', { verticalAlign: 'bottom' }],
                ['left', { textAlign: 'right' }],
                ['right', { textAlign: 'left' }],
            ] as const)('keeps an unrotated boxed %s axis label box in place under %o', async (position, alignment) => {
                await renderChart(stackedOptions(position, 'boxed', 0));
                const natural = innerGaps(getAxisLabelNodes(chart, position), position);

                await renderChart(stackedOptions(position, 'boxed', 0, alignment));
                const aligned = innerGaps(getAxisLabelNodes(chart, position), position);
                expect(aligned.length).toBe(3);
                for (const [i, gap] of aligned.entries()) {
                    expect(gap).toBeCloseTo(natural[i], 0);
                }
            });

            // The pin moves labels of differing line counts by differing amounts, so collision
            // avoidance has to see the move on a vertical axis too.
            describe('collision avoidance on a rotated vertical axis', () => {
                // Five line counts cycling, so whichever ticks thinning keeps, neighbours still differ.
                const LINES = ['A', 'B C', 'D E F G', 'H I', 'J K L M N'];
                const denseOptions = (
                    count: number,
                    rotation: number,
                    avoidCollisions: boolean,
                    variant: 'plain' | 'boxed'
                ): AgCartesianChartOptions => ({
                    data: Array.from({ length: count }, (_, i) => ({ category: `${LINES[i % 5]}${i}`, value: i })),
                    width: 600,
                    height: 400,
                    axes: {
                        x: { type: 'number', position: 'bottom' },
                        y: {
                            type: 'category',
                            position: 'left',
                            label: {
                                rotation,
                                collision: { alwaysShow: !avoidCollisions },
                                truncate: avoidCollisions,
                                ...labelVariants[variant],
                            },
                        },
                    },
                    series: [{ type: 'bar', direction: 'horizontal', xKey: 'category', yKey: 'value' }],
                });
                // Each drawn line, backed out of the rotation the labels share as `collidingPairs` does their boxes.
                const collidingLinePairs = (nodes: AxisLabelNode[]) => {
                    const lines = nodes.map((node) => {
                        const anchor = rotatePoint(node.x, node.y, -node.rotation);
                        return drawnLineBoxes(node).map((line) =>
                            line.clone().translate(anchor.x - node.x, anchor.y - node.y)
                        );
                    });
                    let count = 0;
                    for (let i = 0; i < lines.length; i += 1) {
                        for (let j = i + 1; j < lines.length; j += 1) {
                            if (lines[i].some((a) => lines[j].some((b) => a.collidesBBox(b)))) count += 1;
                        }
                    }
                    return count;
                };

                it.each([
                    [40, 60],
                    [60, 45],
                ])('leaves no overlapping pair of %d boxed labels at rotation %d', async (count, rotation) => {
                    await renderChart(denseOptions(count, rotation, false, 'boxed'));
                    // Anti-vacuous: without avoidance this geometry really does overlap.
                    expect(collidingPairs(getAxisLabelNodes(chart, 'left'))).toBeGreaterThan(0);

                    await renderChart(denseOptions(count, rotation, true, 'boxed'));
                    const nodes = getAxisLabelNodes(chart, 'left');
                    expect(nodes.length).toBeGreaterThan(1);
                    expect(collidingPairs(nodes)).toBe(0);
                });

                it.each([
                    [40, 60],
                    [60, 45],
                ])('interleaves %d unboxed labels at rotation %d by their lines', async (count, rotation) => {
                    await renderChart(denseOptions(count, rotation, false, 'plain'));
                    expect(collidingLinePairs(getAxisLabelNodes(chart, 'left'))).toBeGreaterThan(0);

                    await renderChart(denseOptions(count, rotation, true, 'plain'));
                    const nodes = getAxisLabelNodes(chart, 'left');
                    expect(collidingPairs(nodes)).toBeGreaterThan(0);
                    expect(collidingLinePairs(nodes)).toBe(0);
                });
            });
        });

        // The offsets collision avoidance measures are read off the label nodes, which carry the
        // rotation the axis RENDERS with - not the frame the overlap check compares in, which a
        // parallel axis lays out a quarter turn from it. An unrotated horizontal axis flushes purely
        // across the row, so it cannot change the separation along the row: the tick set has to be
        // the one the unaligned axis produces, and measuring the wrong frame turns differing label
        // WIDTHS into band depths and invents a flush that is not there.
        describe('collision avoidance on an unrotated horizontal axis', () => {
            // Alternating short and long labels, so any width-derived offset differs per label.
            const unequalWidthOptions = (verticalAlign?: VerticalAlign): AgCartesianChartOptions => ({
                data: Array.from({ length: 12 }, (_, i) => ({
                    category: i % 2 === 0 ? `A${i}` : `Category ${i} with a much longer label`,
                    value: i,
                })),
                width: 600,
                height: 400,
                axes: {
                    x: {
                        type: 'category',
                        position: 'bottom',
                        label: {
                            collision: { alwaysShow: false },
                            rotation: 0,
                            truncate: false,
                            ...(verticalAlign == null ? {} : { verticalAlign }),
                        },
                    },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
            });

            it.each(['top', 'middle', 'bottom'] as VerticalAlign[])(
                'reduces to the same tick set as the unaligned axis under verticalAlign "%s"',
                async (verticalAlign) => {
                    await renderChart(unequalWidthOptions());
                    const baseline = getAxisLabelNodes(chart, 'bottom');
                    // Anti-vacuous: the axis must be unrotated, labelling, and itself clean -
                    // otherwise the aligned run below proves nothing.
                    expect(baseline.length).toBeGreaterThan(1);
                    for (const node of baseline) {
                        expect(node.datum.rotation).toBe(0);
                    }
                    expect(collidingPairs(baseline)).toBe(0);
                    // Anti-vacuous: collision avoidance must actually be dropping labels, so a
                    // spurious offset has room to drop a different number of them.
                    expect(baseline.length).toBeLessThan(12);

                    await renderChart(unequalWidthOptions(verticalAlign));
                    const nodes = getAxisLabelNodes(chart, 'bottom');
                    expect(nodes.map((n) => n.datum.text)).toEqual(baseline.map((n) => n.datum.text));
                    expect(collidingPairs(nodes)).toBe(0);
                }
            );
        });

        // The exact geometry the r12 review raised: a long label followed by a short one, at a tick
        // spacing where the flush displacement is comparable to the gap. The claim was that
        // subtracting the flush from the cross-axis offset before applying the rotation lets a
        // colliding pair through; the frame the overlap check compares in is what decides.
        describe('collision avoidance with one long label beside one short one', () => {
            // 24 bands across 600px puts the ticks ~30px apart, and the ~10-vs-3 character
            // alternation makes neighbouring labels differ in width by tens of pixels: measured
            // 30.6px spacings against label widths of 62.7px and 14.7px.
            const longBesideShortOptions = (
                verticalAlign?: VerticalAlign,
                avoidCollisions = true
            ): AgCartesianChartOptions => ({
                data: Array.from({ length: 24 }, (_, i) => ({
                    category: i % 2 === 0 ? `LongLabel${i}` : `S${i}`,
                    value: i,
                })),
                width: 600,
                height: 400,
                axes: {
                    x: {
                        type: 'category',
                        position: 'bottom',
                        label: {
                            rotation: 45,
                            collision: { alwaysShow: !avoidCollisions },
                            truncate: avoidCollisions,
                            ...(verticalAlign == null ? {} : { verticalAlign }),
                        },
                    },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
            });

            it('is the geometry the finding describes: ~30px ticks, widths differing by tens of px', async () => {
                await renderChart(longBesideShortOptions('bottom', false));
                const nodes = getAxisLabelNodes(chart, 'bottom');
                expect(nodes.length).toBe(24);

                const spacings = nodes
                    .slice(1)
                    .map((node, i) => Math.abs(node.datum.x - nodes[i].datum.x))
                    .filter((d) => d > 0);
                expect(Math.min(...spacings)).toBeGreaterThan(25);
                expect(Math.max(...spacings)).toBeLessThan(36);

                const widths = nodes.map((node) => getLocalBox(node).width);
                expect(Math.max(...widths) - Math.min(...widths)).toBeGreaterThan(40);
                // Anti-vacuous: with avoidance off this geometry really does overlap, so the
                // verdicts below are about the check and not about a layout that cannot collide.
                expect(collidingPairs(nodes)).toBeGreaterThan(0);
            });

            it.each(['top', 'middle', 'bottom'] as VerticalAlign[])(
                'leaves no overlapping pair under verticalAlign "%s"',
                async (verticalAlign) => {
                    await renderChart(longBesideShortOptions(verticalAlign));
                    const nodes = getAxisLabelNodes(chart, 'bottom');
                    expect(nodes.length).toBeGreaterThan(1);
                    expect(collidingPairs(nodes)).toBe(0);
                }
            );
        });

        // A vertical axis cannot flush `verticalAlign` away: the baseline moves each label by its
        // own height, so a tall label below a short one overlaps it only when both sit above their ticks.
        describe('collision avoidance on a vertical axis with unequal-height neighbours', () => {
            // A number axis, so no band caps the label height; the lowest tick carries the tall label.
            const unequalHeightOptions = (
                verticalAlign?: VerticalAlign,
                avoidCollisions = true
            ): AgCartesianChartOptions => ({
                data: [
                    { x: 0, y: 0 },
                    { x: 1, y: 10 },
                ],
                axes: {
                    x: { type: 'number', position: 'bottom' },
                    y: {
                        type: 'number',
                        position: 'left',
                        label: {
                            collision: { alwaysShow: !avoidCollisions },
                            ...(verticalAlign == null ? {} : { verticalAlign }),
                            formatter: ({ value, index }: { value: unknown; index: number }) => [
                                { text: String(value), fontSize: index === 0 ? 100 : 10 },
                            ],
                        },
                    },
                },
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            });

            const nodesByPosition = (position: string) =>
                getAxisLabelNodes(chart, position).sort((a, b) => a.datum.y - b.datum.y);

            it('is the geometry the finding describes: a tall label one tick below a short one', async () => {
                await renderChart(unequalHeightOptions('top', false));
                const nodes = nodesByPosition('left');
                expect(nodes.length).toBeGreaterThan(2);
                expect(nodes[0].datum.textBaseline).toBe('bottom');

                const [tall, short] = nodes.slice(-2).reverse();
                const tallHeight = Transformable.toCanvas(tall).height;
                const shortHeight = Transformable.toCanvas(short).height;
                expect(tallHeight).toBeGreaterThan(shortHeight + 20);

                const spacing = tall.datum.y - short.datum.y;
                // Clear of the shorter label's own height, so a tick-anchored check accepts the pair,
                // yet inside the taller one's height, so hanging both from the bottom overlaps them.
                expect(spacing).toBeGreaterThan(shortHeight + 10);
                expect(spacing).toBeLessThan(tallHeight);
                // Anti-vacuous: the verdicts below are about the check, not a layout that cannot collide.
                expect(collidingPairs(nodes)).toBeGreaterThan(0);
            });

            it('keeps every label on the default baseline, where the same ticks are clear', async () => {
                await renderChart(unequalHeightOptions(undefined, false));
                const unchecked = nodesByPosition('left').map((n) => n.datum.tickId);

                await renderChart(unequalHeightOptions());
                const nodes = nodesByPosition('left');
                expect(nodes.map((n) => n.datum.tickId)).toEqual(unchecked);
                expect(collidingPairs(nodes)).toBe(0);
            });

            it.each(['top', 'middle', 'bottom'] as VerticalAlign[])(
                'leaves no overlapping pair under verticalAlign "%s"',
                async (verticalAlign) => {
                    await renderChart(unequalHeightOptions(verticalAlign));
                    const nodes = nodesByPosition('left');
                    expect(nodes.length).toBeGreaterThan(1);
                    expect(collidingPairs(nodes)).toBe(0);
                }
            );
        });

        it.each(['baseline', 'centre'] as string[])(
            'warns for the unsupported value "%s" and keeps the computed alignment',
            async (unsupported) => {
                await renderChart(bottomAxisOptions({ verticalAlign: unsupported as VerticalAlign }));

                const nodes = getAxisLabelNodes(chart, 'bottom');
                expect(nodes.length).toBe(3);
                for (const node of nodes) {
                    expect(node.datum.textBaseline).toBe('top');
                }
                expectWarningsCalls().toEqual([
                    [
                        `AG Charts - Option \`axes.x.label.verticalAlign\` cannot be set to \`"${unsupported}"\`; expecting a keyword such as 'top', 'middle' or 'bottom', ignoring.`,
                    ],
                ]);
            }
        );

        it('leaves an unrotated textAlign-only horizontal axis on its computed baseline', async () => {
            await renderChart(bottomAxisOptions());
            const naturalAnchors = captureAnchorsByText(getAxisLabelNodes(chart, 'bottom'));
            const naturalBoxes = canvasBoxesByText('bottom');

            await renderChart(bottomAxisOptions({ textAlign: 'right' }));
            const nodes = getAxisLabelNodes(chart, 'bottom');
            expect(nodes.length).toBe(naturalAnchors.size);
            for (const node of nodes) {
                const natural = naturalAnchors.get(getLabelText(node));
                const naturalBox = naturalBoxes.get(getLabelText(node));
                expect(natural).toBeDefined();
                expect(naturalBox).toBeDefined();

                expect(node.datum.y).toBeCloseTo(natural!.y, 5);
                expect(node.datum.rotationCenterY).toBeCloseTo(natural!.rotationCenterY, 5);
                expect(node.datum.textBaseline).toBe(natural!.textBaseline);
                expect(Transformable.toCanvas(node).y).toBeCloseTo(naturalBox!.y, 5);
                // Anti-vacuous: the same render must still be moving the labels along the axis.
                expect(node.datum.x).not.toBeCloseTo(natural!.x, 1);
            }
        });

        describe('auto-rotated horizontal axis', () => {
            const AUTO_ROTATE_DATA = [
                { category: 'Corp Tax', value: 150 },
                { category: 'Council Tax', value: 120 },
                { category: 'Income Tax', value: 200 },
                { category: 'VAT', value: 180 },
                { category: 'Capital Gains', value: 90 },
                { category: 'Stamp Duty', value: 60 },
            ];

            // Narrow enough that the labels collide and the axis rotates them itself, with no
            // `label.rotation` to opt into the rotated path explicitly.
            const autoRotateOptions = (label?: TextAlignLabelOptions): AgCartesianChartOptions => ({
                data: AUTO_ROTATE_DATA,
                series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
                axes: {
                    x: { type: 'category', position: 'bottom', ...(label ? { label } : {}) },
                    y: { type: 'number', position: 'left' },
                },
            });

            it('centres unaligned labels on their tick and flushes aligned ones to the reserved band', async () => {
                await renderChart(autoRotateOptions(), 300);
                const naturalNodes = getAxisLabelNodes(chart, 'bottom');
                expect(naturalNodes.length).toBeGreaterThan(1);
                for (const node of naturalNodes) {
                    // Anti-vacuous: the rotation fallback must have fired, or this is the unrotated case again.
                    expect(node.datum.rotation).not.toBe(0);
                    expect(node.datum.textBaseline).toBe('middle');
                }

                await renderChart(autoRotateOptions({ verticalAlign: 'top' }), 300);
                const topNodes = getAxisLabelNodes(chart, 'bottom');
                for (const node of topNodes) {
                    expect(node.datum.textBaseline).toBe('top');
                }
                const topEdges = topNodes.map((n) => Transformable.toCanvas(n).y);
                expect(Math.max(...topEdges) - Math.min(...topEdges)).toBeLessThanOrEqual(1);

                await renderChart(autoRotateOptions({ verticalAlign: 'bottom' }), 300);
                const bottomNodes = getAxisLabelNodes(chart, 'bottom');
                const bottomBoxes = bottomNodes.map((n) => Transformable.toCanvas(n));
                const bottomEdges = bottomBoxes.map((b) => b.y + b.height);
                expect(Math.max(...bottomEdges) - Math.min(...bottomEdges)).toBeLessThanOrEqual(1);
                for (const node of bottomNodes) {
                    expect(node.datum.textBaseline).toBe('bottom');
                }
                // Anti-vacuous: the two flushes are only distinguishable because the rotated boxes
                // differ in depth, so a "middle" fallback could not satisfy both.
                const depths = bottomBoxes.map((b) => b.height);
                expect(Math.max(...depths) - Math.min(...depths)).toBeGreaterThan(1);
            });
        });

        it('AC1: a verticalAlign on one label tier leaves the other tier alone', async () => {
            const TIER_DATA = [
                { date: new Date(2023, 10, 1), value: 2 },
                { date: new Date(2023, 11, 1), value: 5 },
                { date: new Date(2024, 0, 1), value: 3 },
                { date: new Date(2024, 1, 1), value: 1 },
                { date: new Date(2024, 2, 1), value: 2 },
            ];
            const tierOptions = (leaf?: VerticalAlign, parent?: VerticalAlign): AgCartesianChartOptions => ({
                data: TIER_DATA,
                series: [{ type: 'bar', xKey: 'date', yKey: 'value' }],
                axes: {
                    x: {
                        type: 'time',
                        position: 'bottom',
                        label: leaf == null ? {} : { verticalAlign: leaf },
                        parentLevel: {
                            enabled: true,
                            label: { enabled: true, ...(parent == null ? {} : { verticalAlign: parent }) },
                        },
                    },
                    y: { type: 'number', position: 'left' },
                },
            });
            const isParentTier = (text: string) => /^\d{4}$/.test(text);

            await renderChart(tierOptions());
            const naturalAnchors = captureAnchorsByText(getAxisLabelNodes(chart, 'bottom'));
            const naturalTexts = [...naturalAnchors.keys()];
            // Anti-vacuous: both tiers must actually be on the axis for independence to mean anything.
            expect(naturalTexts.filter(isParentTier).length).toBe(1);
            expect(naturalTexts.filter((t) => !isParentTier(t)).length).toBeGreaterThan(1);

            await renderChart(tierOptions('bottom'));
            for (const node of getAxisLabelNodes(chart, 'bottom')) {
                const natural = naturalAnchors.get(getLabelText(node))!;
                if (isParentTier(getLabelText(node))) {
                    expect(node.datum).toMatchObject(natural);
                } else {
                    expect(node.datum.textBaseline).toBe('bottom');
                    expect(node.datum.y).not.toBeCloseTo(natural.y, 1);
                }
            }

            await renderChart(tierOptions(undefined, 'bottom'));
            for (const node of getAxisLabelNodes(chart, 'bottom')) {
                const natural = naturalAnchors.get(getLabelText(node))!;
                if (isParentTier(getLabelText(node))) {
                    expect(node.datum.textBaseline).toBe('bottom');
                    expect(node.datum.y).not.toBeCloseTo(natural.y, 1);
                } else {
                    expect(node.datum).toMatchObject(natural);
                }
            }
        });

        // Vertical axes trim nothing along their own direction, so an extreme-tick label's overhang
        // is whatever the chart padding happens to leave: this records the measured behaviour.
        it.each(['left', 'right'] as const)(
            'keeps extreme-tick labels within the chart bounds on a "%s" axis',
            async (position) => {
                const factory = position === 'left' ? leftAxisOptions : rightAxisOptions;

                for (const verticalAlign of ['top', 'middle', 'bottom'] as const) {
                    const options = factory({ verticalAlign });
                    await renderChart(options);
                    const { width, height } = options;
                    expect(width).toBeGreaterThan(0);
                    expect(height).toBeGreaterThan(0);

                    const nodes = getAxisLabelNodes(chart, position);
                    expect(nodes.length).toBeGreaterThan(1);
                    // The left fixture is continuous, the right one banded.
                    const flipped = { top: 'bottom', middle: 'middle', bottom: 'top' }[verticalAlign];
                    expect(nodes[0].datum.textBaseline).toBe(position === 'left' ? flipped : verticalAlign);
                    for (const node of nodes) {
                        const box = Transformable.toCanvas(node);
                        expect(box.y).toBeGreaterThanOrEqual(0);
                        expect(box.y + box.height).toBeLessThanOrEqual(height!);
                        expect(box.x).toBeGreaterThanOrEqual(0);
                        expect(box.x + box.width).toBeLessThanOrEqual(width!);
                    }
                }
            }
        );

        // `verticalAlign` has to behave identically when a label formatter returns rich-text
        // segments, and it aligns the label as a whole - it never reaches inside the segments, which
        // carry a `verticalAlign` of their own.
        describe('AC1: rich-text (segmented) labels', () => {
            // One plain text segment renders exactly the glyphs the unformatted label does, so any
            // difference in placement is the segmented measurement path rather than the text.
            const plainSegment = ({ value }: { value: unknown }) => [{ text: String(value) }];
            // Deliberately mixed: a large leading segment and a small `verticalAlign`-carrying one
            // make the label's own extents differ from any single segment's, which is what the
            // segmented measurement has to get right.
            const richSegment = ({ value }: { value: unknown }) => [
                { text: String(value).slice(0, 2), fontSize: 20 },
                { text: ` ${String(value)}`, fontSize: 10, verticalAlign: 'top' as const },
            ];

            const boxesByText = (nodes: AxisLabelNode[]) =>
                new Map(nodes.map((n) => [getLabelText(n), Transformable.toCanvas(n)]));
            // Anti-vacuous: the formatter must actually put the label on the segmented measurement
            // path, otherwise every assertion below holds because nothing rich was ever rendered.
            const expectSegmented = (nodes: AxisLabelNode[]) => {
                expect(nodes.length).toBeGreaterThan(0);
                for (const node of nodes) expect(Array.isArray(node.datum.text)).toBe(true);
            };

            it.each(['top', 'middle', 'bottom'] as const)(
                'places a "%s"-aligned segmented label where the equivalent plain-text label goes, on a horizontal axis',
                async (verticalAlign) => {
                    await renderChart(wrappedBottomAxisOptions({ verticalAlign }));
                    const plain = boxesByText(getAxisLabelNodes(chart, 'bottom'));
                    expect(plain.size).toBe(3);

                    await renderChart(wrappedBottomAxisOptions({ verticalAlign, formatter: plainSegment }));
                    const nodes = getAxisLabelNodes(chart, 'bottom');
                    expectSegmented(nodes);
                    const segmented = boxesByText(nodes);
                    const byText = (a: string, b: string) => a.localeCompare(b);
                    expect([...segmented.keys()].sort(byText)).toEqual([...plain.keys()].sort(byText));
                    for (const [text, box] of segmented) {
                        const expected = plain.get(text)!;
                        expect(box.y).toBeCloseTo(expected.y, 1);
                        expect(box.y + box.height).toBeCloseTo(expected.y + expected.height, 1);
                    }
                }
            );

            it.each(['top', 'middle', 'bottom'] as const)(
                'places a "%s"-aligned segmented label where the equivalent plain-text label goes, on a banded vertical axis',
                async (verticalAlign) => {
                    await renderChart(rightAxisOptions({ verticalAlign }));
                    const plain = boxesByText(getAxisLabelNodes(chart, 'right'));
                    expect(plain.size).toBe(3);

                    await renderChart(rightAxisOptions({ verticalAlign, formatter: plainSegment }));
                    const nodes = getAxisLabelNodes(chart, 'right');
                    expectSegmented(nodes);
                    const segmented = boxesByText(nodes);
                    const byText = (a: string, b: string) => a.localeCompare(b);
                    expect([...segmented.keys()].sort(byText)).toEqual([...plain.keys()].sort(byText));
                    for (const [text, box] of segmented) {
                        const expected = plain.get(text)!;
                        expect(box.y).toBeCloseTo(expected.y, 1);
                        expect(box.y + box.height).toBeCloseTo(expected.y + expected.height, 1);
                    }
                }
            );

            // A rotated label's glyph box is measured under the requested baseline and then rotated,
            // so a baseline-blind measurement puts the two flushes in different bands - the failure
            // this pins is `'bottom'` stopping short of the edge `'top'` measured the band from.
            it.each([0, 45])(
                'flushes rich segments to one band on a bottom axis rotated %s degrees',
                async (rotation) => {
                    await renderChart(bottomAxisOptions({ rotation, verticalAlign: 'top', formatter: richSegment }));
                    const topNodes = getAxisLabelNodes(chart, 'bottom');
                    expectSegmented(topNodes);
                    const topBoxes = topNodes.map((n) => Transformable.toCanvas(n));
                    const bandTop = Math.min(...topBoxes.map((b) => b.y));
                    const bandDepth = Math.max(...topBoxes.map((b) => b.height));
                    expect(Math.max(...topBoxes.map((b) => b.y)) - bandTop).toBeLessThanOrEqual(1);

                    await renderChart(bottomAxisOptions({ rotation, verticalAlign: 'bottom', formatter: richSegment }));
                    const bottomNodes = getAxisLabelNodes(chart, 'bottom');
                    expectSegmented(bottomNodes);
                    const bottomBoxes = bottomNodes.map((n) => Transformable.toCanvas(n));
                    const bottomEdges = bottomBoxes.map((b) => b.y + b.height);
                    expect(Math.max(...bottomEdges) - Math.min(...bottomEdges)).toBeLessThanOrEqual(1);
                    expect(Math.max(...bottomEdges)).toBeCloseTo(bandTop + bandDepth, 0);
                }
            );

            // On a vertical axis the alignment acts along the axis, so what has to hold across the
            // three values is the column: the reserved width is sized for one placement only.
            it('keeps rich segments in one column on a rotated right axis', async () => {
                const columns: number[] = [];
                for (const verticalAlign of ['top', 'middle', 'bottom'] as const) {
                    await renderChart(rightAxisOptions({ rotation: 45, verticalAlign, formatter: richSegment }));
                    const nodes = getAxisLabelNodes(chart, 'right');
                    expectSegmented(nodes);
                    const boxes = nodes.map((n) => Transformable.toCanvas(n));
                    const inner = Math.min(...boxes.map((b) => b.x));
                    expect(Math.max(...boxes.map((b) => b.x)) - inner).toBeLessThanOrEqual(1);
                    expect(inner).toBeGreaterThanOrEqual(getSeriesRect(chart).x + getSeriesRect(chart).width - 1);
                    columns.push(inner);
                }
                for (const column of columns) expect(column).toBeCloseTo(columns[0], 0);
            });

            // Ido, 2026-09-07: unlike `fontSize`, this option is not a default the segments inherit -
            // the segments keep aligning against their own line, and the label moves as one block.
            // A banded vertical axis is the fixture where the three values genuinely separate: the
            // band is far deeper than one label, so the anchor has somewhere to go.
            it("moves the label as a block and leaves the segments' own alignment alone", async () => {
                const segmentAligned = (segmentAlign: 'top' | 'bottom') => (params: { value: unknown }) => [
                    { text: String(params.value).slice(0, 2), fontSize: 20 },
                    { text: ` ${String(params.value)}`, fontSize: 10, verticalAlign: segmentAlign },
                ];

                const boxes: { x: number; y: number; width: number; height: number }[] = [];
                for (const verticalAlign of ['top', 'middle', 'bottom'] as const) {
                    await renderChart(rightAxisOptions({ verticalAlign, formatter: segmentAligned('top') }));
                    const nodes = getAxisLabelNodes(chart, 'right');
                    expectSegmented(nodes);
                    for (const node of nodes) {
                        // The label node still takes the axis alignment as its own baseline; what
                        // must not happen is that value reaching the segments, which keep the
                        // `verticalAlign` the formatter gave them - `'top'` here, not the axis's.
                        expect(node.datum.textBaseline).toBe(verticalAlign);
                        expect(getLabelSegmentAlignments(node)).toEqual([undefined, 'top']);
                    }
                    boxes.push(Transformable.toCanvas(nodes[0]));
                }
                // Same glyphs laid out the same way, at three different offsets: the label is a rigid
                // block that the alignment moves, not a container whose contents it re-flows.
                for (const box of boxes) {
                    expect(box.width).toBeCloseTo(boxes[0].width, 1);
                    expect(box.height).toBeCloseTo(boxes[0].height, 1);
                }
                // Anti-vacuous: the three renders must actually differ, or an unchanged shape says
                // nothing about whether the option reached the segments.
                const [top, , bottom] = boxes;
                expect(bottom.y).toBeGreaterThan(top.y + 1);
            });
        });
    });

    describe('tick layout across a data update', () => {
        type Row = { x: number | string; y: number };
        const numberAxes = {
            x: { type: 'number', position: 'bottom', nice: false },
            y: { type: 'number', position: 'left' },
        };
        const categoryAxes = {
            x: { type: 'category', position: 'bottom' },
            y: { type: 'number', position: 'left' },
        };
        const series = [{ type: 'line', xKey: 'x', yKey: 'y' }];

        const sequence = (from: number, count: number, y: (i: number) => number = (i) => i): Row[] =>
            Array.from({ length: count }, (_, i) => ({ x: from + i, y: y(from + i) }));
        const categories = (from: number, count: number, y: (i: number) => number = (i) => i): Row[] =>
            Array.from({ length: count }, (_, i) => ({ x: `Item ${from + i}`, y: y(from + i) }));
        const alternating = (shift: number) => (i: number) => ((i + shift) % 2) * 10;

        type Size = { width: number; height: number };

        const freshCharts: AgChartInstance[] = [];
        const autoSizedContainers: HTMLElement[] = [];
        afterEach(() => {
            for (const fresh of freshCharts.splice(0)) fresh.destroy();
            for (const container of autoSizedContainers.splice(0)) container.remove();
        });

        const create = (options: Record<string, unknown>) =>
            createChart({ series, animation: { enabled: false }, ...options } as AgCartesianChartOptions);

        const update = async (delta: Record<string, unknown>) => {
            await chart.updateDelta(delta);
            await waitForChartStability(chart);
        };

        // Bespoke: no explicit width/height, so the chart takes the auto-size path that a container resize drives.
        // `updateDelta({ width })` would drop the layout cache; only this path reaches the cache key's range check.
        const createAutoSized = async (options: Record<string, unknown>, size: { width: number; height: number }) => {
            const container = getDocument().createElement('div');
            getDocument().body.append(container);
            autoSizedContainers.push(container);
            const instance = AgCharts.create({
                container,
                series,
                animation: { enabled: false },
                ...options,
            } as AgCartesianChartOptions);
            freshCharts.push(instance);
            await resizeContainer(instance, size);
            return instance;
        };

        const resizeContainer = async (instance: AgChartInstance, { width, height }: Size) => {
            const internal = deproxy(instance);
            internal.ctx.domManager.containerSize = { width, height, pixelRatio: 1 };
            internal.ctx.eventsHub.emit('dom:resize', null);
            await waitForChartStability(instance);
        };

        /**
         * Asserts the chart is indistinguishable from one created from `options`, which never reused a layout. The test
         * canvas fixes a created chart's size, so a different `size` is applied after creation, which drops its layouts.
         */
        const expectMatchesFresh = async (
            options: Record<string, unknown>,
            size?: { width: number; height?: number }
        ) => {
            const fresh = await create(options);
            freshCharts.push(fresh);
            if (size != null) {
                await fresh.updateDelta(size);
                await waitForChartStability(fresh);
            }
            expect(getAxisTickLayouts(chart)).toEqual(getAxisTickLayouts(fresh));
        };

        it.each([
            { name: 'number axes', axes: numberAxes, rows: sequence },
            { name: 'category x axis', axes: categoryAxes, rows: categories },
        ])('matches a fresh chart after a row is added ($name)', async ({ axes, rows }) => {
            const data = (count: number) => rows(0, count, (i) => i * 7);
            chart = await create({ axes, data: data(10) });
            const before = getAxisTickLayouts(chart);

            await update({ data: data(11) });

            await expectMatchesFresh({ axes, data: data(11) });
            expect(getAxisTickLayouts(chart)).not.toEqual(before);
        });

        it('extends the y axis when an added row lies outside its range', async () => {
            const data = [...sequence(0, 10), { x: 10, y: 1000 }];
            chart = await create({ axes: numberAxes, data: sequence(0, 10) });
            expect(getAxisTickLayoutLabelTexts(chart, 'left')).toEqual(['10', '8', '6', '4', '2', '0']);

            await update({ data });

            await expectMatchesFresh({ axes: numberAxes, data });
            expect(getAxisTickLayoutLabelTexts(chart, 'left')[0]).toBe('1000');
        });

        it.each([
            { name: 'number axes', axes: numberAxes, rows: sequence },
            { name: 'category x axis', axes: categoryAxes, rows: categories },
        ])('matches a fresh chart on every tick of a rolling window ($name)', async ({ axes, rows }) => {
            const y = (i: number) => (i * 37) % 50;
            chart = await create({ axes, data: rows(0, 12, y) });

            for (let from = 1; from <= 6; from++) {
                await update({ data: rows(from, 12, y) });
                await expectMatchesFresh({ axes, data: rows(from, 12, y) });
            }
        });

        it('does not recalculate the y ticks while the y domain is unchanged, and does when it changes', async () => {
            chart = await create({ axes: numberAxes, data: sequence(0, 10, alternating(0)) });
            const before = getAxisTickLayout(chart, 'left');
            const yTickLayout = spyOnAxisTickLayout(chart, 'left');

            await update({ data: sequence(0, 10, alternating(1)) });

            expect(yTickLayout).not.toHaveBeenCalled();
            expect(getAxisTickLayout(chart, 'left')).toEqual(before);

            await update({ data: sequence(0, 10, (i) => (i % 2) * 100) });

            expect(yTickLayout).toHaveBeenCalled();
            expect(getAxisTickLayoutLabelTexts(chart, 'left')).toContain('100');
        });

        it('keeps the y ticks when a row is added within the y range, and recalculates the x ticks', async () => {
            chart = await create({ axes: numberAxes, data: sequence(0, 10, alternating(0)) });
            const yTickLayout = spyOnAxisTickLayout(chart, 'left');
            const xTickLayout = spyOnAxisTickLayout(chart, 'bottom');

            await update({ data: sequence(0, 11, alternating(0)) });

            expect(yTickLayout).not.toHaveBeenCalled();
            expect(xTickLayout).toHaveBeenCalled();
            await expectMatchesFresh({ axes: numberAxes, data: sequence(0, 11, alternating(0)) });
        });

        it('keeps the category x ticks when only the values change', async () => {
            chart = await create({ axes: categoryAxes, data: categories(0, 8, alternating(0)) });
            const xTickLayout = spyOnAxisTickLayout(chart, 'bottom');

            await update({ data: categories(0, 8, alternating(1)) });

            expect(xTickLayout).not.toHaveBeenCalled();
            await expectMatchesFresh({ axes: categoryAxes, data: categories(0, 8, alternating(1)) });
        });

        describe('primitive domain check', () => {
            afterEach(() => {
                vi.restoreAllMocks();
            });

            it('does not walk the domain of an axis whose tick layout depends on the data', async () => {
                const timeAxes = {
                    x: { type: 'time', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                };
                const data = (count: number) =>
                    Array.from({ length: count }, (_, i) => ({ x: new Date(2020, 0, 1 + i), y: i }));
                chart = await create({ axes: timeAxes, data: data(10) });
                const xTickLayout = spyOnAxisTickLayout(chart, 'bottom');
                const domainWalks = spyOnAxisPrimitiveDomainWalks(chart);

                await update({ data: data(11) });

                expect(xTickLayout).toHaveBeenCalled();
                expect(domainWalks.walks('bottom')).toBe(0);
                // Anti-vacuous: the number y axis can retain its layout across data, so it does walk its domain.
                expect(domainWalks.walks('left')).toBeGreaterThan(0);
            });

            it('walks each cached domain once, however many data updates reuse it', async () => {
                chart = await create({ axes: categoryAxes, data: categories(0, 8, alternating(0)) });
                const xTickLayout = spyOnAxisTickLayout(chart, 'bottom');
                const domainWalks = spyOnAxisPrimitiveDomainWalks(chart);

                await update({ data: categories(0, 8, alternating(1)) });
                const afterFirstUpdate = domainWalks.walks('bottom');
                await update({ data: categories(0, 8, alternating(0)) });
                await update({ data: categories(0, 8, alternating(1)) });

                expect(xTickLayout).not.toHaveBeenCalled();
                // Anti-vacuous: the first update must have walked, or the later counts say nothing about memoising.
                expect(afterFirstUpdate).toBeGreaterThan(0);
                expect(domainWalks.walks('bottom')).toBe(afterFirstUpdate);
            });

            it('does not walk the domain of a category axis that has a label formatter', async () => {
                const axes = {
                    x: { type: 'category', position: 'bottom', label: { formatter: ({ value }: any) => `${value}!` } },
                    y: { type: 'number', position: 'left' },
                };
                chart = await create({ axes, data: categories(0, 8, alternating(0)) });
                const domainWalks = spyOnAxisPrimitiveDomainWalks(chart);

                await update({ data: categories(0, 8, alternating(1)) });

                expect(domainWalks.walks('bottom')).toBe(0);
                // Anti-vacuous: the y axis has no formatter and a stable layout, so it does walk its domain.
                expect(domainWalks.walks('left')).toBeGreaterThan(0);
            });

            // A single in-place object among primitives is enough to make comparing by identity unsound.
            it.each([
                { name: 'only objects', objectAt: [0, 1, 2] },
                { name: 'a single object after primitives', objectAt: [2] },
                { name: 'a single object before primitives', objectAt: [0] },
            ])('relabels on every update when the domain has $name mutated in place', async ({ objectAt }) => {
                const items = [0, 1, 2].map((i) => ({ name: `Item ${i}`, toString: () => items[i].name }));
                const category = (i: number) => (objectAt.includes(i) ? items[i] : `Item ${i}`);
                const data = () => [0, 1, 2].map((i) => ({ x: category(i), y: i }));
                chart = await create({ axes: categoryAxes, data: data() });

                for (const name of ['Renamed', 'Renamed again']) {
                    items[objectAt[0]].name = name;
                    await update({ data: data() });

                    expect(getAxisTickLayoutLabelTexts(chart, 'bottom')[objectAt[0]]).toBe(name);
                }
            });

            it('detects object categories that replace a primitive domain', async () => {
                const items = [0, 1, 2].map((i) => ({ name: `Item ${i}`, toString: () => items[i].name }));
                chart = await create({ axes: categoryAxes, data: categories(0, 3, alternating(0)) });
                // Let the primitive domain's cache entry be read once, so any stale answer would be remembered.
                await update({ data: categories(0, 3, alternating(1)) });

                await update({ data: items.map((item, i) => ({ x: item, y: i })) });
                expect(getAxisTickLayoutLabelTexts(chart, 'bottom')).toEqual(['Item 0', 'Item 1', 'Item 2']);

                items[1].name = 'Renamed';
                await update({ data: items.map((item, i) => ({ x: item, y: i })) });

                expect(getAxisTickLayoutLabelTexts(chart, 'bottom')).toEqual(['Item 0', 'Renamed', 'Item 2']);
            });
        });

        it('follows a new category order', async () => {
            chart = await create({ axes: categoryAxes, data: categories(0, 4) });

            await update({ data: categories(0, 4).reverse() });

            expect(getAxisTickLayoutLabelTexts(chart, 'bottom')).toEqual(['Item 3', 'Item 2', 'Item 1', 'Item 0']);
        });

        it('re-runs a label formatter on a data update that leaves the domain unchanged', async () => {
            let suffix = 'a';
            const formatter = ({ value }: { value: unknown }) => `${String(value)}${suffix}`;
            const axes = {
                x: { type: 'category', position: 'bottom', label: { formatter } },
                y: { type: 'number', position: 'left', label: { formatter } },
            };
            chart = await create({ axes, data: categories(0, 3, alternating(0)) });
            expect(getAxisTickLayoutLabelTexts(chart, 'bottom')).toEqual(['Item 0a', 'Item 1a', 'Item 2a']);

            suffix = 'b';
            await update({ data: categories(0, 3, alternating(1)) });

            expect(getAxisTickLayoutLabelTexts(chart, 'bottom')).toEqual(['Item 0b', 'Item 1b', 'Item 2b']);
            expect(getAxisTickLayoutLabelTexts(chart, 'left').every((text) => text.endsWith('b'))).toBe(true);
        });

        it('re-runs a label itemStyler on a data update that leaves the domain unchanged', async () => {
            let color = 'red';
            const axes = {
                x: { type: 'category', position: 'bottom', label: { itemStyler: () => ({ color }) } },
                y: { type: 'number', position: 'left' },
            };
            chart = await create({ axes, data: categories(0, 3, alternating(0)) });
            const bottomFills = () => getAxisTickLayout(chart, 'bottom').labels.map((label) => label.fill);
            expect(bottomFills()).toEqual(['red', 'red', 'red']);

            color = 'blue';
            await update({ data: categories(0, 3, alternating(1)) });

            expect(bottomFills()).toEqual(['blue', 'blue', 'blue']);
        });

        it('relabels object categories mutated in place', async () => {
            const items = Array.from({ length: 3 }, (_, i) => ({ name: `Item ${i}`, toString: () => items[i].name }));
            const data = () => items.map((item, i) => ({ x: item, y: i }));
            chart = await create({ axes: categoryAxes, data: data() });
            expect(getAxisTickLayoutLabelTexts(chart, 'bottom')).toEqual(['Item 0', 'Item 1', 'Item 2']);

            items[1].name = 'Renamed';
            await update({ data: data() });

            expect(getAxisTickLayoutLabelTexts(chart, 'bottom')).toEqual(['Item 0', 'Renamed', 'Item 2']);
        });

        it.each([
            { name: 'a reversed axis', axisOptions: { reverse: true } },
            { name: 'a changed category padding', axisOptions: { paddingInner: 0.8, paddingOuter: 0.4 } },
        ])('applies $name after a data update that kept the domain', async ({ axisOptions }) => {
            chart = await create({ axes: categoryAxes, data: categories(0, 4, alternating(0)) });
            await update({ data: categories(0, 4, alternating(1)) });

            await update({ axes: { x: axisOptions } });

            await expectMatchesFresh({
                axes: { ...categoryAxes, x: { ...categoryAxes.x, ...axisOptions } },
                data: categories(0, 4, alternating(1)),
            });
        });

        // A container resize never drops the layout cache, so only the range in the cache key can catch it.
        it.each([
            {
                name: 'a resize after a data update',
                steps: [{ data: categories(0, 6, alternating(1)) }, { size: { width: 400, height: 300 } }],
            },
            {
                name: 'a resize and a data update together',
                steps: [{ data: categories(0, 6, alternating(1)), size: { width: 400, height: 300 } }],
            },
            {
                name: 'resizes between data updates',
                steps: [
                    { size: { width: 300, height: 300 } },
                    { data: categories(0, 6, alternating(1)) },
                    { size: { width: 900, height: 300 } },
                    { data: categories(0, 6, alternating(0)) },
                ],
            },
        ])('has no stale axis after $name', async ({ steps }) => {
            const initial = { width: 600, height: 400 };
            const options = { axes: categoryAxes, data: categories(0, 6, alternating(0)) };
            const instance = await createAutoSized(options, initial);
            const before = getAxisTickLayouts(instance);

            let data: Row[] = options.data;
            let size: Size = initial;
            for (const step of steps) {
                data = step.data ?? data;
                size = step.size ?? size;
                if (step.data != null) await instance.updateDelta({ data });
                if (step.size != null) await resizeContainer(instance, step.size);
                await waitForChartStability(instance);
            }

            const fresh = await createAutoSized({ ...options, data }, size);
            expect(getAxisTickLayouts(instance)).toEqual(getAxisTickLayouts(fresh));
            expect(getAxisTickLayouts(instance)).not.toEqual(before);
        });

        describe('with a band-aligned axis and a fixed-width series', () => {
            const options = (y: (i: number) => number) => ({
                axes: {
                    x: { type: 'category', position: 'bottom', bandAlignment: 'end' },
                    y: { type: 'number', position: 'left' },
                },
                series: [{ type: 'bar', xKey: 'x', yKey: 'y', width: 20 }],
                data: categories(0, 5, y),
            });
            const wide = (i: number) => (i + 1) * 100_000;

            it('has no stale axis when the y labels widen, which moves the range without resizing it', async () => {
                chart = await create(options((i) => i));
                const before = getAxisTickLayouts(chart);

                await update({ data: categories(0, 5, wide) });

                await expectMatchesFresh(options(wide));
                expect(getAxisTickLayouts(chart)).not.toEqual(before);
            });

            it('has no stale axis when the container is resized and then the y labels widen', async () => {
                const instance = await createAutoSized(
                    options((i) => i),
                    { width: 600, height: 400 }
                );

                await resizeContainer(instance, { width: 900, height: 400 });
                await instance.updateDelta({ data: categories(0, 5, wide) });
                await waitForChartStability(instance);

                const fresh = await createAutoSized(options(wide), { width: 900, height: 400 });
                expect(getAxisTickLayouts(instance)).toEqual(getAxisTickLayouts(fresh));
            });
        });

        describe('with an input other than the domain and range', () => {
            const stable = sequence(0, 9, alternating(0));
            const moved = sequence(0, 9, alternating(1));

            it.each([
                { name: 'alone', data: stable },
                { name: 'with a data update', data: moved },
            ])('matches a fresh chart after a chart formatter is added ($name)', async ({ data }) => {
                const formatter = { y: ({ value }: { value: unknown }) => `${String(value)}!` };
                chart = await create({ axes: numberAxes, data: stable });

                await update({ formatter, data });

                await expectMatchesFresh({ axes: numberAxes, data, formatter });
                expect(getAxisTickLayoutLabelTexts(chart, 'left')[0]).toBe('10!');
            });

            it('matches a fresh chart after a chart formatter is removed', async () => {
                const formatter = { y: ({ value }: { value: unknown }) => `${String(value)}!` };
                chart = await create({ axes: numberAxes, data: stable, formatter });

                await update({ formatter: undefined });

                await expectMatchesFresh({ axes: numberAxes, data: stable });
                expect(getAxisTickLayoutLabelTexts(chart, 'left')[0]).toBe('10');
            });

            it('re-runs a chart formatter on a data update that leaves the domain unchanged', async () => {
                let suffix = 'a';
                const formatter = { y: ({ value }: { value: unknown }) => `${String(value)}${suffix}` };
                chart = await create({ axes: numberAxes, data: stable, formatter });
                expect(getAxisTickLayoutLabelTexts(chart, 'left')[0]).toBe('10a');

                suffix = 'b';
                await update({ data: moved });

                await expectMatchesFresh({ axes: numberAxes, data: moved, formatter });
                expect(getAxisTickLayoutLabelTexts(chart, 'left')[0]).toBe('10b');
            });

            it('re-measures an axis title whose formatter changes text on a data update that leaves the domain unchanged', async () => {
                let text = 'Short';
                const axes = {
                    ...numberAxes,
                    y: { ...numberAxes.y, title: { text: 'Title', formatter: () => text } },
                };
                chart = await create({ axes, data: stable });

                text = 'Three\nlines\nof text';
                await update({ data: moved });

                const fresh = await create({ axes, data: moved });
                freshCharts.push(fresh);
                expect(deproxy(chart).seriesRect).toEqual(deproxy(fresh).seriesRect);
                expect(getAxisTickLayouts(chart)).toEqual(getAxisTickLayouts(fresh));
            });

            it.each([
                { name: 'alone', data: stable },
                { name: 'with a data update', data: moved },
            ])('matches a fresh chart after the direction becomes right-to-left ($name)', async ({ data }) => {
                const axes = {
                    ...numberAxes,
                    x: { ...numberAxes.x, label: { textAlign: 'start' } },
                };
                chart = await create({ axes, data: stable });

                await update({ enableRtl: true, data });

                await expectMatchesFresh({ axes, data, enableRtl: true });
            });

            it.each([
                { name: 'alone', data: stable },
                { name: 'with a data update', data: moved },
            ])('moves the edge label that the padding no longer fits ($name)', async ({ data }) => {
                const axes = {
                    ...numberAxes,
                    x: { ...numberAxes.x, label: { fontSize: 40 } },
                };
                const roomOnRight = { left: 0, right: 80, top: 20, bottom: 20 };
                const roomOnLeft = { left: 80, right: 0, top: 20, bottom: 20 };
                chart = await create({ axes, data: stable, padding: roomOnRight });
                const lastLabel = () =>
                    getAxisTickLayout(chart, 'bottom').labels.findLast((label) => label.text !== '');
                const before = lastLabel();

                await update({ padding: roomOnLeft, data });

                await expectMatchesFresh({ axes, data, padding: roomOnLeft });
                expect(lastLabel()).not.toEqual(before);
            });
        });
    });
});
