import { afterEach, describe, expect, it } from 'vitest';

import type {
    AgBaseChartOptions,
    AgCartesianAxisType,
    AgCartesianChartOptions,
    AgChartInstance,
} from 'ag-charts-community';
import type { ChartOrProxy } from 'ag-charts-community-test';
import {
    applyIntervalBetween,
    applyIntervalOn,
    cartesianChartAssertions,
    compareAxisSnapshots,
    compareImageSnapshot,
    deproxy,
    expectWarningsCalls,
    getAxisLabelNodes,
    getAxisLabelTexts,
    getLabelText,
    getResolvedAxisLabelOptions,
    mixinDerivedCases,
    setupMockCanvas,
    setupMockConsole,
    spyOnAxisPrimitiveDomainWalks,
    spyOnAxisTickLayout,
    waitForChartStability,
} from 'ag-charts-community-test';

import { getCrossLineLabelNodes } from '../../test/polarCrossLines';
import { createEnterpriseChart, prepareEnterpriseTestOptions } from '../../test/utils';

const DATA = [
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
    {
        date: new Date('Friday, August 18, 2023'),
        open: 4344.88,
    },
    {
        date: new Date('Monday, August 21, 2023'),
        open: 4380.28,
    },
    {
        date: new Date('Tuesday, August 22, 2023'),
        open: 4415.33,
    },
    {
        date: new Date('Wednesday, August 23, 2023'),
        open: 4396.44,
    },
    {
        date: new Date('Thursday, August 24, 2023'),
        open: 4455.16,
    },
];

const BASIC_ORDINAL_TIME_AXIS_EXAMPLE: AgCartesianChartOptions = {
    data: DATA,
    axes: {
        x: { type: 'ordinal-time', position: 'bottom', interval: { step: { unit: 'day', step: 7 } } },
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

const ORDINAL_TIME_AXIS_TICK_VALUES: AgCartesianChartOptions = {
    data: DATA,
    axes: {
        x: {
            type: 'ordinal-time',
            position: 'bottom',
            interval: {
                values: [
                    new Date('Wednesday, August 09, 2023'),
                    new Date('Friday, August 18, 2023'),
                    new Date('Wednesday, August 23, 2023'),
                ],
            },
        },
        y: {
            type: 'number',
            position: 'left',
        },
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

const ORDINAL_TIME_AXIS_TICK_MIN_SPACING: AgCartesianChartOptions = {
    data: DATA,
    axes: {
        x: {
            type: 'ordinal-time',
            position: 'bottom',
            interval: {
                minSpacing: 300,
            },
        },
        y: {
            type: 'number',
            position: 'left',
        },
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

const ORDINAL_TIME_AXIS_TIME_STAMP_DATA: AgCartesianChartOptions = {
    data: [
        {
            date: 1646058600000,
            open: 163.06,
        },
        {
            date: 1646145000000,
            open: 164.7,
        },
        {
            date: 1646231400000,
            open: 164.39,
        },
        {
            date: 1646317800000,
            open: 168.47,
        },
        {
            date: 1646404200000,
            open: 164.49,
        },
        {
            date: 1646663400000,
            open: 163.36,
        },
        {
            date: 1646749800000,
            open: 158.82,
        },
        {
            date: 1646836200000,
            open: 161.48,
        },
        {
            date: 1646922600000,
            open: 160.2,
        },
        {
            date: 1647009000000,
            open: 158.93,
        },
        {
            date: 1647264600000,
            open: 151.45,
        },
        {
            date: 1647351000000,
            open: 150.9,
        },
        {
            date: 1647437400000,
            open: 157.05,
        },
        {
            date: 1647523800000,
            open: 158.61,
        },
        {
            date: 1647610200000,
            open: 160.51,
        },
        {
            date: 1647869400000,
            open: 163.51,
        },
        {
            date: 1647955800000,
            open: 165.51,
        },
        {
            date: 1648042200000,
            open: 167.99,
        },
        {
            date: 1648128600000,
            open: 171.06,
        },
        {
            date: 1648215000000,
            open: 173.88,
        },
        {
            date: 1648474200000,
            open: 172.17,
        },
        {
            date: 1648560600000,
            open: 176.69,
        },
        {
            date: 1648647000000,
            open: 178.55,
        },
        {
            date: 1648733400000,
            open: 177.84,
        },
    ],
    axes: {
        x: {
            type: 'ordinal-time',
            position: 'bottom',
        },
        y: {
            type: 'number',
            position: 'left',
        },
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

const ORDINAL_TIME_AXIS_YEARLY_DATA: AgCartesianChartOptions = {
    // yearly data not aligned with the start of the year (1st of January)
    data: [
        {
            x: new Date(2023, 3, 5),
            y: 10,
        },
        {
            x: new Date(2024, 3, 5),
            y: 10,
        },
        {
            x: new Date(2025, 3, 5),
            y: 10,
        },
    ],
    axes: {
        x: {
            type: 'ordinal-time',
            position: 'bottom',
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
};
const ORDINAL_TIME_AXIS_TIME_ZONE_OFFSET_DATA: AgCartesianChartOptions = {
    // yearly data with time zone offset
    data: [
        {
            quarter: 1577836800000, // 1 Jan 2020
            iphone: 140,
            mac: 16,
            ipad: 14,
            wearables: 12,
            services: 20,
        },
        {
            quarter: 1580515200000, //1 Feb 2020
            iphone: 124,
            mac: 20,
            ipad: 14,
            wearables: 12,
            services: 30,
        },
        {
            quarter: 1583020800000, //1 Mar 2020
            iphone: 112,
            mac: 20,
            ipad: 18,
            wearables: 14,
            services: 36,
        },
        {
            quarter: 1585695600000, //1 Apr 2020
            iphone: 118,
            mac: 24,
            ipad: 14,
            wearables: 14,
            services: 36,
        },
    ],
    axes: {
        x: {
            type: 'ordinal-time',
            position: 'bottom',
        },
        y: {
            type: 'number',
            position: 'left',
        },
    },
    series: [
        {
            type: 'bar',
            xKey: 'quarter',
            yKey: 'iphone',
            yName: 'iPhone',
        },
        {
            type: 'bar',
            xKey: 'quarter',
            yKey: 'mac',
            yName: 'Mac',
        },
    ],
};
const ORDINAL_TIME_AXIS_IRREGULAR_TIME_INTERVAL_DATA: AgCartesianChartOptions = {
    ...ORDINAL_TIME_AXIS_TIME_ZONE_OFFSET_DATA,
    // Monthly data with missing value for April, May, June
    data: [
        {
            quarter: 1577836800000, // 1 Jan 2020
            iphone: 140,
            mac: 16,
            ipad: 14,
            wearables: 12,
            services: 20,
        },
        {
            quarter: 1580515200000, //1 Feb 2020
            iphone: 124,
            mac: 20,
            ipad: 14,
            wearables: 12,
            services: 30,
        },
        {
            quarter: 1583020800000, //1 Mar 2020
            iphone: 112,
            mac: 20,
            ipad: 18,
            wearables: 14,
            services: 36,
        },
        {
            quarter: 1593561600000, //1 July 2020
            iphone: 118,
            mac: 24,
            ipad: 14,
            wearables: 14,
            services: 36,
        },
    ],
};

const ORDINAL_TIME_AXIS_REVERSED_ZOOM_END: AgCartesianChartOptions = {
    data: DATA,
    axes: {
        x: { type: 'ordinal-time', reverse: true },
    },
    series: [
        {
            type: 'line',
            xKey: 'date',
            yKey: 'open',
        },
    ],
    zoom: {},
    initialState: { zoom: { ratioX: { start: 0.7, end: 1 } } },
};

type TestCase<T extends AgBaseChartOptions = AgCartesianChartOptions> = {
    options: T;
    assertions: (chart: ChartOrProxy) => Promise<void> | void;
    extraScreenshotActions?: (chart: ChartOrProxy) => Promise<void>;
    compare?: AgCartesianAxisType[];
};
const EXAMPLES: Record<string, TestCase> = {
    ...mixinDerivedCases<TestCase>({
        BASIC_ORDINAL_TIME_AXIS_EXAMPLE: {
            options: BASIC_ORDINAL_TIME_AXIS_EXAMPLE,
            compare: ['ordinal-time'],
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'ordinal-time', y: 'number' },
                seriesTypes: ['bar'],
            }),
        },
        ORDINAL_TIME_AXIS_TICK_MIN_SPACING: {
            options: ORDINAL_TIME_AXIS_TICK_MIN_SPACING,
            compare: ['ordinal-time'],
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'ordinal-time', y: 'number' },
                seriesTypes: ['bar'],
            }),
        },
        ORDINAL_TIME_AXIS_TICK_VALUES: {
            options: ORDINAL_TIME_AXIS_TICK_VALUES,
            compare: ['ordinal-time'],
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'ordinal-time', y: 'number' },
                seriesTypes: ['bar'],
            }),
        },
        ORDINAL_TIME_AXIS_TIME_STAMP_DATA: {
            options: ORDINAL_TIME_AXIS_TIME_STAMP_DATA,
            compare: ['ordinal-time'],
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'ordinal-time', y: 'number' },
                seriesTypes: ['bar'],
            }),
        },
        ORDINAL_TIME_AXIS_YEARLY_DATA: {
            options: ORDINAL_TIME_AXIS_YEARLY_DATA,
            compare: ['ordinal-time'],
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'ordinal-time', y: 'number' },
                seriesTypes: ['line'],
            }),
        },
        ORDINAL_TIME_AXIS_TIME_ZONE_OFFSET_DATA: {
            options: ORDINAL_TIME_AXIS_TIME_ZONE_OFFSET_DATA,
            compare: ['ordinal-time'],
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'ordinal-time', y: 'number' },
                seriesTypes: ['bar', 'bar'],
            }),
        },
        ORDINAL_TIME_AXIS_IRREGULAR_TIME_INTERVAL_DATA: {
            options: ORDINAL_TIME_AXIS_IRREGULAR_TIME_INTERVAL_DATA,
            compare: ['ordinal-time'],
            assertions: cartesianChartAssertions({
                axisTypes: { x: 'ordinal-time', y: 'number' },
                seriesTypes: ['bar', 'bar'],
            }),
        },
    }),
};

describe('Ordinal Time Axis Examples', () => {
    setupMockConsole();
    let chart: any;
    const ctx = setupMockCanvas();

    afterEach(() => {
        if (chart) {
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    for (const [exampleName, example] of Object.entries(EXAMPLES)) {
        it(`for ${exampleName} it should create chart instance as expected`, async () => {
            chart = deproxy(await createEnterpriseChart(example.options));
            await example.assertions(chart);
        });

        it(`for ${exampleName} it should render to canvas as expected`, async () => {
            const axisCompare = () => compareAxisSnapshots(chart, ctx, { types: example.compare });

            chart = deproxy(await createEnterpriseChart(example.options));
            await axisCompare();

            if (example.extraScreenshotActions) {
                await example.extraScreenshotActions(chart);
                await axisCompare();
            }
        });
    }

    describe('Parent level', () => {
        it('should render a parent level where the interval is larger than the minimum interval', async () => {
            const data = Array.from({ length: 1e3 }, (_, i) => {
                const timestamp = new Date(2024, 0, 1, -i).getTime();

                return { timestamp, price: 1 };
            }).reverse();

            chart = deproxy(
                await createEnterpriseChart<AgCartesianChartOptions>({
                    data,
                    series: [
                        {
                            type: 'line',
                            xKey: 'timestamp',
                            yKey: 'price',
                            marker: { enabled: false },
                        },
                    ],
                    axes: {
                        y: { type: 'number', position: 'left' },
                        x: {
                            type: 'ordinal-time',
                            position: 'bottom',
                            parentLevel: { enabled: true },
                        },
                    },
                })
            );

            await compareAxisSnapshots(chart, ctx, { types: ['ordinal-time'] });
        });

        const weekdays = (start: Date, days: number) =>
            Array.from(
                { length: days },
                (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)
            ).filter((date) => date.getDay() !== 0 && date.getDay() !== 6);
        const yearOfWeekdays = weekdays(new Date(2023, 3, 25), 367);
        const twoWeeksOfHalfHours = weekdays(new Date(2024, 2, 4), 12).flatMap((day) =>
            Array.from(
                { length: 13 },
                (_, slot) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), 9, 30 + slot * 30)
            )
        );

        it.each(
            [
                {
                    name: 'weekday data by month when a day step only reaches month starts',
                    dates: yearOfWeekdays,
                    width: 1150,
                    labels: ['May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', '2024', 'Feb', 'Mar', 'Apr'],
                },
                {
                    name: 'weekday data by fewer months on a narrow chart',
                    dates: yearOfWeekdays,
                    width: 500,
                    labels: ['May', 'Jul', 'Sep', 'Nov', '2024', 'Mar'],
                },
                {
                    name: 'half-hourly data by day',
                    dates: twoWeeksOfHalfHours,
                    width: 800,
                    labels: [' 5', ' 6', ' 7', ' 8', '11', '12', '13', '14', '15'],
                },
                {
                    name: 'uniform hourly data by week',
                    dates: Array.from({ length: 1489 }, (_, hour) => new Date(2023, 11, 31, 20 + hour)),
                    width: 1000,
                    labels: ['Jan', ' 8', '15', '22', 'Feb', ' 8', '15', '22', 'Mar', ' 2'],
                },
            ].flatMap((row) => [false, true].map((reverse) => ({ ...row, reverse })))
        )('labels $name (reverse: $reverse)', async ({ dates, width, labels, reverse }) => {
            chart = await createEnterpriseChart<AgCartesianChartOptions>({
                data: dates.map((date) => ({ date, price: 1 })),
                series: [{ type: 'line', xKey: 'date', yKey: 'price' }],
                axes: {
                    y: { type: 'number', position: 'left' },
                    x: { type: 'ordinal-time', position: 'bottom', reverse, parentLevel: { enabled: true } },
                },
            });
            // The test harness fixes the canvas width, so resize after creation.
            await chart.updateDelta({ width });
            await waitForChartStability(chart);

            expect(getAxisLabelTexts(chart, 'bottom')).toEqual(labels);
        });
    });

    it('renders only the parent tier when base labels are disabled', async () => {
        const data = Array.from({ length: 1e3 }, (_, i) => ({
            timestamp: new Date(2024, 0, 1, -i).getTime(),
            price: 1,
        })).reverse();

        const baseLabelOptions = (labelEnabled: boolean): AgCartesianChartOptions => ({
            data,
            series: [{ type: 'line', xKey: 'timestamp', yKey: 'price', marker: { enabled: false } }],
            axes: {
                y: { type: 'number', position: 'left' },
                x: {
                    type: 'ordinal-time',
                    position: 'bottom',
                    label: { enabled: labelEnabled },
                    parentLevel: { enabled: true, label: { enabled: true } },
                },
            },
        });

        // Every node in the scene graph: a base tier that was merely hidden would otherwise pass as removed.
        const labelTexts = (chartInstance: Parameters<typeof getAxisLabelTexts>[0]): string[] =>
            getAxisLabelTexts(chartInstance, 'bottom', { visibleOnly: false });

        const isParentTier = (text: string) => /[A-Za-z]/.test(text);

        chart = deproxy(await createEnterpriseChart(baseLabelOptions(true)));
        const withBase = labelTexts(chart);
        // Base (numeric day) and parent (month name) tiers both present initially.
        expect(withBase.some((t) => !isParentTier(t))).toBe(true);
        expect(withBase.some(isParentTier)).toBe(true);

        await chart.publicApi!.update(prepareEnterpriseTestOptions(baseLabelOptions(false)));
        await waitForChartStability(chart);
        const parentOnly = labelTexts(chart);

        // Base tier removed; parent (month) tier retained.
        expect(parentOnly.length).toBeGreaterThan(0);
        expect(parentOnly.every(isParentTier)).toBe(true);
    });

    it('does not repeat a month label when two ticks fall in one month', async () => {
        chart = await createEnterpriseChart<AgCartesianChartOptions>({
            data: Array.from({ length: 547 }, (_, day) => ({ date: new Date(2023, 0, 1 + day), price: 1 })),
            series: [{ type: 'line', xKey: 'date', yKey: 'price' }],
            axes: {
                y: { type: 'number', position: 'left' },
                x: { type: 'ordinal-time', position: 'bottom' },
            },
        });
        await chart.updateDelta({ width: 1400 });
        await waitForChartStability(chart);

        expect(getAxisLabelTexts(chart, 'bottom')).toEqual([
            'Jan 2023',
            'Feb 2023',
            'Mar 2023',
            'Apr 2023',
            'May 2023',
            'Jun 2023',
            'Jul 2023',
            'Aug 2023',
            'Sep 2023',
            'Oct 2023',
            'Nov 2023',
            'Dec 2023',
            'Jan 2024',
            'Feb 2024',
            'Mar 2024',
            'Apr 2024',
            'May 2024',
            'Jun 2024',
        ]);
    });

    it('should render interval on as expected', async () => {
        const options = applyIntervalOn(BASIC_ORDINAL_TIME_AXIS_EXAMPLE, ['ordinal-time']);
        chart = await createEnterpriseChart(options);
        await compareImageSnapshot(chart, ctx);
    });

    it('should render interval between as expected', async () => {
        const options = applyIntervalBetween(BASIC_ORDINAL_TIME_AXIS_EXAMPLE, ['ordinal-time']);
        chart = await createEnterpriseChart(options);
        await compareImageSnapshot(chart, ctx);
    });

    it('should render reversed ordinal-time axis zoomed to end as expected', async () => {
        chart = await createEnterpriseChart(ORDINAL_TIME_AXIS_REVERSED_ZOOM_END);
        await compareImageSnapshot(chart, ctx);
    });

    // Tick generation must exit its overlap loop in O(log n) iterations, so a deeply zoomed large
    // dataset cannot hang.
    it('should not hang when deeply zoomed with a large dataset', async () => {
        const largeData = Array.from({ length: 5000 }, (_, i) => ({
            date: new Date(2023, 0, 1, 0, i),
            open: 100 + Math.sin(i / 100) * 50,
        }));

        chart = deproxy(
            await createEnterpriseChart({
                width: 300,
                height: 200,
                data: largeData,
                axes: { x: { type: 'ordinal-time' }, y: { type: 'number' } },
                series: [{ type: 'line', xKey: 'date', yKey: 'open' }],
                zoom: {},
                initialState: { zoom: { ratioX: { start: 0.499, end: 0.501 } } },
            })
        );

        expect(chart).toBeDefined();
    });

    // Zooming rebuilds the tick layout on every step, and nothing reads whether the domain holds only primitives there.
    it('does not walk the domain for primitives while zooming a large dataset', async () => {
        const largeData = Array.from({ length: 5000 }, (_, i) => ({
            date: new Date(2023, 0, 1, 0, i),
            open: 100 + Math.sin(i / 100) * 50,
        }));
        chart = await createEnterpriseChart({
            width: 600,
            height: 300,
            data: largeData,
            axes: { x: { type: 'ordinal-time', position: 'bottom' }, y: { type: 'number', position: 'left' } },
            series: [{ type: 'line', xKey: 'date', yKey: 'open' }],
            zoom: {},
        });
        const xTickLayout = spyOnAxisTickLayout(chart, 'bottom');
        const domainWalks = spyOnAxisPrimitiveDomainWalks(chart);
        try {
            for (const [start, end] of [
                [0.2, 0.8],
                [0.3, 0.6],
                [0.4, 0.5],
            ]) {
                await chart.updateDelta({ initialState: { zoom: { ratioX: { start, end } } } });
                await waitForChartStability(chart);
            }

            // Anti-vacuous: the zoom steps must have rebuilt the layout, or there was no write to avoid the walk on.
            expect(xTickLayout).toHaveBeenCalled();

            // Anti-vacuous: new data makes the number y axis, which can retain its layout across data, walk its domain.
            await chart.updateDelta({ data: largeData.slice(0, 4999) });
            await waitForChartStability(chart);
            expect(domainWalks.walks('left')).toBeGreaterThan(0);
            expect(domainWalks.walks('bottom')).toBe(0);
        } finally {
            domainWalks.restore();
        }
    });

    it('fits a label bounded through an ordinal-time axis theme override', async () => {
        const text = 'A cross line label long enough to need fitting';
        chart = deproxy(
            await createEnterpriseChart({
                data: DATA,
                series: [{ type: 'line', xKey: 'date', yKey: 'open' }],
                axes: {
                    x: {
                        type: 'ordinal-time',
                        position: 'bottom',
                        crossLines: [{ type: 'line', value: DATA[2].date }],
                    },
                    y: { type: 'number', position: 'left' },
                },
                theme: {
                    overrides: {
                        common: { axes: { 'ordinal-time': { crossLines: { label: { text, maxWidth: 40 } } } } },
                    },
                },
            })
        );

        const [node] = getCrossLineLabelNodes(chart, 'x');
        expect(node).toBeDefined();
        expect(node.text).toContain('\n');
        expect(node.getBBox().width).toBeLessThanOrEqual(40);
    });

    it('resolves the label fit and collision threshold defaults', async () => {
        chart = await createEnterpriseChart({
            data: DATA.slice(0, 3),
            series: [{ type: 'line', xKey: 'date', yKey: 'open' }],
            axes: { x: { type: 'ordinal-time', position: 'bottom' }, y: { type: 'number', position: 'left' } },
        });

        expect(getResolvedAxisLabelOptions(chart, 'ordinal-time')).toMatchObject({
            rotation: 0,
            wrapping: 'never',
            truncate: true,
            collision: { alwaysShow: false },
        });
    });

    it('thins crowded labels rather than truncating them to clear their neighbours', async () => {
        const daily = Array.from({ length: 800 }, (_, i) => ({ date: new Date(2022, 0, 1 + i), open: i % 17 }));
        chart = await createEnterpriseChart({
            width: 300,
            data: daily,
            series: [{ type: 'line', xKey: 'date', yKey: 'open' }],
            axes: { x: { type: 'ordinal-time', position: 'bottom' }, y: { type: 'number', position: 'left' } },
        });

        const texts = getAxisLabelTexts(chart, 'bottom');
        expect(texts.length).toBeGreaterThan(1);
        for (const text of texts) expect(text.endsWith('…')).toBe(false);
    });

    it('accepts label.maxWidth and truncates a long formatted label', async () => {
        chart = await createEnterpriseChart({
            data: DATA.slice(0, 3),
            series: [{ type: 'line', xKey: 'date', yKey: 'open' }],
            axes: {
                x: {
                    type: 'ordinal-time',
                    position: 'bottom',
                    label: {
                        maxWidth: 60,
                        wrapping: 'never',
                        truncate: true,
                        formatter: () => 'A formatted ordinal time label that is far too long',
                    },
                },
                y: { type: 'number', position: 'left' },
            },
        });

        const nodes = getAxisLabelNodes(chart, 'bottom');
        expect(nodes.length).toBeGreaterThan(0);
        for (const node of nodes) {
            expect(getLabelText(node).endsWith('…')).toBe(true);
            expect(node.getBBox().width).toBeLessThanOrEqual(60.5);
        }
        expectWarningsCalls().toEqual([]);
    });

    it('shrinks a formatted label towards label.minimumFontSize to fit maxWidth', async () => {
        chart = await createEnterpriseChart({
            data: DATA.slice(0, 3),
            series: [{ type: 'line', xKey: 'date', yKey: 'open' }],
            axes: {
                x: {
                    type: 'ordinal-time',
                    position: 'bottom',
                    label: {
                        maxWidth: 60,
                        minimumFontSize: 6,
                        wrapping: 'never',
                        formatter: () => 'Formatted label',
                    },
                },
                y: { type: 'number', position: 'left' },
            },
        });

        const nodes = getAxisLabelNodes(chart, 'bottom');
        expect(nodes.length).toBeGreaterThan(0);
        for (const node of nodes) {
            expect(getLabelText(node)).toBe('Formatted label');
            expect(node.datum.fontSize).toBeLessThan(12);
            expect(node.getBBox().width).toBeLessThanOrEqual(60.5);
        }
        expectWarningsCalls().toEqual([]);
    });
});

describe('Ordinal Time Axis wide labels', () => {
    setupMockConsole();
    const ctx = setupMockCanvas({ width: 1400, height: 400 });
    let chart: AgChartInstance | undefined;

    afterEach(() => {
        chart?.destroy();
        chart = undefined;
    });

    it('should render a reversed uniform axis and two ticks in one month as expected', async () => {
        const hourly = Array.from({ length: 1489 }, (_, hour) => ({
            hour: new Date(2023, 11, 31, 20 + hour),
            price: 60 + 20 * Math.sin(hour / 120),
        }));
        const daily = Array.from({ length: 547 }, (_, day) => ({
            day: new Date(2023, 0, 1 + day),
            price: 40 + 20 * Math.sin(day / 45),
        }));
        chart = await createEnterpriseChart<AgCartesianChartOptions>({
            series: [
                {
                    type: 'line',
                    data: hourly,
                    xKey: 'hour',
                    yKey: 'price',
                    xKeyAxis: 'hourly',
                    yName: 'Hourly',
                    marker: { enabled: false },
                },
                {
                    type: 'line',
                    data: daily,
                    xKey: 'day',
                    yKey: 'price',
                    xKeyAxis: 'daily',
                    yName: 'Daily',
                    marker: { enabled: false },
                },
            ],
            axes: {
                y: { type: 'number', position: 'left' },
                hourly: { type: 'ordinal-time', position: 'top', reverse: true, parentLevel: { enabled: true } },
                daily: { type: 'ordinal-time', position: 'bottom' },
            },
        });
        await chart.updateDelta({ width: 1400, height: 400 });
        await waitForChartStability(chart);

        await compareImageSnapshot(chart, ctx);
    });
});
