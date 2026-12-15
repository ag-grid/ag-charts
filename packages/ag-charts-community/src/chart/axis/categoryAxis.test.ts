import type { Image as SkiaImage } from 'skia-canvas';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import type { AgBaseChartOptions, AgCartesianAxisType, AgCartesianChartOptions } from 'ag-charts-types';

import { AgCharts } from '../../api/agCharts';
import { getAxisLabelNodes, getLabelText } from '../test/axisAccessors';
import { applyIntervalBetween, applyIntervalOn } from '../test/axisTestCases';
import { DOCS_EXAMPLES } from '../test/examples';
import type { ChartOrProxy } from '../test/utils';
import {
    cartesianChartAssertions,
    compareImageSnapshot,
    createChart,
    deproxy,
    iconSvg,
    preloadImages,
    prepareTestOptions,
    repeat,
    setupMockCanvas,
    setupMockConsole,
    stubChartImageLoader,
} from '../test/utils';

const DATA = [
    {
        date: new Date('Wednesday, July 28, 2023'),
        open: 4344.88,
    },
    {
        date: new Date('Thursday, July 27, 2023'),
        open: 4380.28,
    },
    {
        date: new Date('Friday, July 28, 2023'),
        open: 4415.33,
    },
    {
        date: new Date('Saturday, July 29, 2023'),
        open: 4396.44,
    },
    {
        date: new Date('Sunday, July 30, 2023'),
        open: 4455.16,
    },
    {
        date: new Date('Monday, July 31, 2023'),
        open: 4584.82,
    },
    {
        date: new Date('Tuesday, August 01, 2023'),
        open: 4578.83,
    },
    {
        date: new Date('Wednesday, August 02, 2023'),
        open: 4550.93,
    },
    {
        date: new Date('Thursday, August 03, 2023'),
        open: 4494.27,
    },
    {
        date: new Date('Friday, August 04, 2023'),
        open: 4513.96,
    },
    {
        date: new Date('Monday, August 07, 2023'),
        open: 4491.58,
    },
    {
        date: new Date('Tuesday, August 08, 2023'),
        open: 4498.03,
    },
    {
        date: new Date('Wednesday, August 09, 2023'),
        open: 4501.57,
    },
    {
        date: new Date('Thursday, August 10, 2023'),
        open: 4487.16,
    },
    {
        date: new Date('Friday, August 11, 2023'),
        open: 4450.69,
    },
    {
        date: new Date('Monday, August 14, 2023'),
        open: 4458.13,
    },
    {
        date: new Date('Tuesday, August 15, 2023'),
        open: 4478.87,
    },
    {
        date: new Date('Wednesday, August 16, 2023'),
        open: 4433.79,
    },
    {
        date: new Date('Thursday, August 17, 2023'),
        open: 4416.32,
    },
];

const BASIC_TIME_AXIS_EXAMPLE: AgCartesianChartOptions = {
    data: DATA,
    axes: {
        x: { type: 'unit-time', position: 'bottom', unit: 'day' },
        y: { type: 'number', position: 'left' },
    },
    series: [
        {
            xKey: 'date',
            xName: 'Date',
            yKey: 'open',
            yName: 'Open Price',
            type: 'bar',
        },
    ],
};

type TestCase<T extends AgBaseChartOptions = AgCartesianChartOptions> = {
    options: T;
    assertions: (chart: ChartOrProxy) => Promise<void> | void;
    extraScreenshotActions?: (chart: ChartOrProxy) => Promise<void>;
    compare?: AgCartesianAxisType[];
};

const EXAMPLES: Record<string, TestCase> = {
    CATEGORY_AXIS_INTERVAL_ON: {
        options: applyIntervalOn(DOCS_EXAMPLES['grouped-column']),
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'category', y: 'number' },
            seriesTypes: repeat('bar', 7),
        }),
    },
    CATEGORY_AXIS_INTERVAL_BETWEEN: {
        options: applyIntervalBetween(DOCS_EXAMPLES['grouped-column']),
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'category', y: 'number' },
            seriesTypes: repeat('bar', 7),
        }),
    },
    CATEGORY_AXIS_HORIZONTAL_INTERVAL_ON: {
        options: applyIntervalOn(DOCS_EXAMPLES['grouped-bar']),
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'number', y: 'category' },
            seriesTypes: ['bar', 'bar'],
        }),
    },
    CATEGORY_AXIS_HORIZONTAL_INTERVAL_BETWEEN: {
        options: applyIntervalBetween(DOCS_EXAMPLES['grouped-bar']),
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'number', y: 'category' },
            seriesTypes: ['bar', 'bar'],
        }),
    },
    UNIT_TIME_AXIS_INTERVAL_ON: {
        options: applyIntervalOn(BASIC_TIME_AXIS_EXAMPLE),
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number' },
            seriesTypes: ['bar'],
        }),
    },
    UNIT_TIME_INTERVAL_BETWEEN: {
        options: applyIntervalBetween(BASIC_TIME_AXIS_EXAMPLE),
        assertions: cartesianChartAssertions({
            axisTypes: { x: 'unit-time', y: 'number' },
            seriesTypes: ['bar'],
        }),
    },
};

describe('Category Axis', () => {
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
            await compare();
        });
    }

    describe('block image labels', () => {
        // Axis label formatters may return `ContentSegment[]`, so `block: true` image segments reach the same Text shape.
        const ICONS: Record<string, string> = {
            Mon: iconSvg('#1f77b4', 'square'),
            Tue: iconSvg('#ff7f0e', 'square'),
            Wed: iconSvg('#2ca02c', 'square'),
            Thu: iconSvg('#d62728', 'square'),
            inline: iconSvg('#9467bd', 'square'),
        };

        let preloaded: Record<string, SkiaImage> = {};
        beforeAll(async () => {
            preloaded = await preloadImages(Object.values(ICONS));
        });

        const DAY_DATA = [
            { day: 'Mon', value: 4 },
            { day: 'Tue', value: 7 },
            { day: 'Wed', value: 3 },
            { day: 'Thu', value: 6 },
        ];

        // Bespoke: the image loader must be stubbed before the first render, so it cannot follow `createChart`'s wait.
        async function createStubbedChart(options: AgCartesianChartOptions) {
            chart = deproxy(AgCharts.create(prepareTestOptions({ ...options })));
            stubChartImageLoader(chart, preloaded);
            await compare();
        }

        const blockLabelAxes = (rotation?: number): AgCartesianChartOptions['axes'] => ({
            x: {
                type: 'category',
                position: 'bottom',
                label: {
                    rotation,
                    formatter: ({ value }) => [
                        { type: 'image', url: ICONS[value as string], width: 28, height: 28, block: true },
                        { text: `${value}` },
                    ],
                },
            },
            y: { type: 'number', position: 'left' },
        });

        it('renders block image labels on a horizontal category axis', async () => {
            await createStubbedChart({
                data: DAY_DATA,
                series: [{ type: 'bar', xKey: 'day', yKey: 'value' }],
                axes: blockLabelAxes(),
            });
        });

        it('renders block image labels rotated 45 degrees', async () => {
            await createStubbedChart({
                data: DAY_DATA,
                series: [{ type: 'bar', xKey: 'day', yKey: 'value' }],
                axes: blockLabelAxes(45),
            });
        });

        it('renders a block + inline image mix in an axis label', async () => {
            await createStubbedChart({
                data: DAY_DATA,
                series: [{ type: 'bar', xKey: 'day', yKey: 'value' }],
                axes: {
                    x: {
                        type: 'category',
                        position: 'bottom',
                        label: {
                            formatter: ({ value }) => [
                                { type: 'image', url: ICONS[value as string], width: 26, height: 26, block: true },
                                { text: `${value} ` },
                                { type: 'image', url: ICONS.inline, width: 16, height: 16, verticalAlign: 'middle' },
                            ],
                        },
                    },
                    y: { type: 'number', position: 'left' },
                },
            });
        });
    });

    describe('segmented labels on separate lines', () => {
        const segmentedLabelOptions = (
            label: Record<string, unknown>,
            position: 'left' | 'right' = 'left'
        ): AgCartesianChartOptions => ({
            data: [
                { label: 'Q1', value: 4 },
                { label: 'Q2', value: 7 },
                { label: 'Q3', value: 3 },
            ],
            series: [{ type: 'bar', direction: 'horizontal', xKey: 'label', yKey: 'value' }],
            axes: {
                y: {
                    type: 'category',
                    position,
                    label: {
                        ...label,
                        formatter: ({ value }: { value: unknown }) => [
                            { text: `label 1 ${String(value)}`, fontSize: 22 },
                            { text: `\nlabel 2 ${String(value)}`, fontSize: 8 },
                        ],
                    },
                },
                x: { type: 'number', position: 'bottom' },
            },
        });

        it.each(['left', 'center', 'right'] as const)('aligns every line to textAlign=%s', async (textAlign) => {
            chart = await createChart(segmentedLabelOptions({ textAlign }));
            await compare();
        });

        it.each(['left', 'right'] as const)(
            'aligns every line to the default textAlign on a %s axis',
            async (position) => {
                chart = await createChart(segmentedLabelOptions({}, position));
                await compare();
            }
        );
    });

    describe('on a narrow chart', () => {
        const width = 460;
        const height = 340;
        const narrowCtx = setupMockCanvas({ width, height });

        it('does not wrap a thinned label shorter than one drawn on a single line', async () => {
            const regions = [
                'North America',
                'South America',
                'Western Europe',
                'Eastern Europe',
                'Northern Africa',
                'Southern Africa',
                'Middle East',
                'Central Asia',
                'South Asia',
                'East Asia',
                'South-East Asia',
                'Oceania',
                'Caribbean',
                'Central America',
                'Scandinavia',
                'Baltic States',
                'Iberian Peninsula',
                'British Isles',
            ];
            const options = prepareTestOptions<AgCartesianChartOptions>({
                title: { text: 'rotation: 335' },
                subtitle: { maxHeight: 60, text: 'Fixed 335° rotation, narrow enough that the labels are thinned' },
                data: regions.map((region, i) => ({ region, sales: 20 + i })),
                series: [{ type: 'bar', xKey: 'region', yKey: 'sales' }],
                axes: {
                    x: { type: 'category', position: 'bottom', label: { rotation: 335 } },
                    y: { type: 'number', position: 'left' },
                },
            });
            chart = deproxy(AgCharts.create({ ...options, width, height }));
            await compareImageSnapshot(chart, narrowCtx);

            const labels = getAxisLabelNodes(chart, 'bottom').map(getLabelText);
            expect(labels.length).toBeLessThan(regions.length);
            const oneLine = labels.filter((text) => !text.includes('\n'));
            const longestOneLine = Math.max(0, ...oneLine.map((text) => text.length));
            expect(labels.filter((text) => text.includes('\n') && text.length < longestOneLine)).toEqual([]);
        });
    });

    it('should keep nice disabled after an axis options update', async () => {
        const options = (title: string): AgCartesianChartOptions =>
            prepareTestOptions({
                data: [
                    { year: '2020', value: 5 },
                    { year: '2021', value: 10 },
                ],
                series: [{ type: 'bar', xKey: 'year', yKey: 'value' }],
                axes: {
                    x: { type: 'category', position: 'bottom', title: { text: title } },
                    y: { type: 'number', position: 'left' },
                },
            });
        const instance = await createChart(options('Year'));
        chart = instance;
        const categoryAxis = () => deproxy(instance).axes.find((axis) => axis.id === 'x')!;
        expect(categoryAxis().nice).toBe(false);

        await instance.update(options('Years'));

        expect(categoryAxis().nice).toBe(false);
    });
});
