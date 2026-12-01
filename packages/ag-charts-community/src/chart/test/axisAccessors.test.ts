import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    BBox,
    ChartAxisDirection,
    ChartUpdateType,
    Line,
    LinearScale,
    OrdinalTimeScale,
    getDocument,
} from 'ag-charts-core';
import type { AgCartesianChartOptions, AgChartInstance, AgNumericValue } from 'ag-charts-types';

import { AgCharts } from '../../api/agCharts';
import { generateTicks } from '../axis/generateTicks';
import {
    findAxis,
    getAxisBandExtent,
    getAxisBandwidth,
    getAxisDomain,
    getAxisGridGroupById,
    getAxisLabelNodes,
    getAxisLabelSource,
    getAxisLabelTexts,
    getAxisLayoutState,
    getAxisLinePosition,
    getAxisSizeLimit,
    getAxisTitleText,
    getLabelSegmentAlignments,
    getLabelText,
    getSeriesRect,
    numericBandsOf,
    pickAxisValue,
    spyOnNumericBandsBuild,
    tickGenerationParams,
    tickLabel,
} from './axisAccessors';
import {
    createChart,
    deproxy,
    emitFontLoad,
    errorFrom,
    resizeChartContainer,
    setupMockCanvas,
    setupMockConsole,
    spyOnAxisA11YTickData,
    spyOnAxisTickLayout,
    waitForChartStability,
} from './utils';

describe('axis test accessors', () => {
    setupMockConsole();
    setupMockCanvas();

    let chart: AgChartInstance;

    afterEach(() => {
        if (chart != null) {
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    const options: AgCartesianChartOptions = {
        data: [
            { category: 'A', value: 10 },
            { category: 'B', value: 20 },
            { category: 'C', value: 15 },
        ],
        axes: {
            x: {
                type: 'category',
                position: 'bottom',
                title: { enabled: true, text: 'Letters' },
                // An empty label is laid out as a hidden node: it stays in the scene graph, undrawn.
                label: { formatter: ({ value }) => (value === 'B' ? '' : String(value)) },
            },
            y: { type: 'number', position: 'left' },
        },
        series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
    };

    describe('findAxis', () => {
        it('finds an axis by position and by id', async () => {
            chart = await createChart(options);

            expect(findAxis(chart, 'bottom').type).toBe('category');
            expect(findAxis(chart, 'left').type).toBe('number');
            expect(findAxis(chart, 'x')).toBe(findAxis(chart, 'bottom'));
            expect(findAxis(chart, 'y')).toBe(findAxis(chart, 'left'));
        });

        it('fails for an axis the chart does not have', async () => {
            chart = await createChart(options);

            expect(errorFrom(() => findAxis(chart, 'top'))?.name).toBe('AssertionError');
        });
    });

    describe('getAxisLabelNodes', () => {
        it('returns the drawn label nodes by default', async () => {
            chart = await createChart(options);

            const nodes = getAxisLabelNodes(chart, 'bottom');
            expect(nodes.map((node) => node.datum.text)).toEqual(['A', 'C']);
            expect(nodes.every((node) => node.datum.visible)).toBe(true);
        });

        it('returns the hidden label nodes too with `visibleOnly: false`', async () => {
            chart = await createChart(options);

            const nodes = getAxisLabelNodes(chart, 'bottom', { visibleOnly: false });
            expect(nodes.map((node) => node.datum.text)).toEqual(['A', '', 'C']);
            expect(nodes.filter((node) => !node.datum.visible)).toHaveLength(1);
        });

        it('returns no nodes when the labels are disabled', async () => {
            chart = await createChart({
                ...options,
                axes: { ...options.axes, x: { type: 'category', position: 'bottom', label: { enabled: false } } },
            });

            expect(getAxisLabelNodes(chart, 'bottom', { visibleOnly: false })).toHaveLength(0);
        });
    });

    describe('getAxisLabelTexts', () => {
        it('returns the rendered text of the labels, in both modes', async () => {
            chart = await createChart(options);

            expect(getAxisLabelTexts(chart, 'bottom')).toEqual(['A', 'C']);
            expect(getAxisLabelTexts(chart, 'bottom', { visibleOnly: false })).toEqual(['A', 'C']);
            expect(getAxisLabelTexts(chart, 'left').length).toBeGreaterThan(1);
        });

        it('joins the segments of a rich-text label', async () => {
            chart = await createChart({
                ...options,
                axes: {
                    ...options.axes,
                    x: {
                        type: 'category',
                        position: 'bottom',
                        label: {
                            formatter: ({ value }) => [
                                { text: `<${String(value)}`, fontSize: 20 },
                                { text: '>', fontSize: 10, verticalAlign: 'top' },
                            ],
                        },
                    },
                },
            });

            expect(getAxisLabelTexts(chart, 'bottom')).toEqual(['<A>', '<B>', '<C>']);
            const [node] = getAxisLabelNodes(chart, 'bottom');
            expect(getLabelText(node)).toBe('<A>');
            expect(getLabelSegmentAlignments(node)).toEqual([undefined, 'top']);
        });
    });

    describe('getAxisTitleText', () => {
        it('returns the title as laid out', async () => {
            chart = await createChart(options);

            expect(getAxisTitleText(chart, 'bottom')).toBe('Letters');
        });
    });

    describe('getSeriesRect', () => {
        it('returns the laid out series rect', async () => {
            chart = await createChart(options);

            const { width, height } = getSeriesRect(chart);
            expect(width).toBeGreaterThan(0);
            expect(height).toBeGreaterThan(0);
        });
    });

    describe('band accessors', () => {
        it('reports the bandwidth of a category axis and none for a continuous one', async () => {
            chart = await createChart(options);

            expect(getAxisBandwidth(chart, 'bottom')).toBeGreaterThan(1);
            expect(getAxisBandwidth(chart, 'left')).toBe(0);
        });

        it('reports the extent of the band a value sits in', async () => {
            chart = await createChart(options);

            const bandwidth = getAxisBandwidth(chart, 'bottom');
            const a = getAxisBandExtent(chart, 'bottom', 'A');
            const c = getAxisBandExtent(chart, 'bottom', 'C');
            expect(a.bandwidth).toBe(bandwidth);
            expect(a.end - a.start).toBeCloseTo(bandwidth, 5);
            expect(c.start).toBeGreaterThan(a.end);
        });

        it('places the bands in reverse on a reversed axis', async () => {
            chart = await createChart({
                ...options,
                axes: { ...options.axes, x: { type: 'category', position: 'bottom', reverse: true } },
            });

            const a = getAxisBandExtent(chart, 'bottom', 'A');
            const c = getAxisBandExtent(chart, 'bottom', 'C');
            expect(a.bandwidth).toBeGreaterThan(1);
            expect(a.end - a.start).toBeCloseTo(a.bandwidth, 5);
            // Unreversed, A is the first band and C the last (see above); reversed, A comes after C.
            expect(a.start).toBeGreaterThanOrEqual(c.end);
        });
    });

    describe('getAxisDomain', () => {
        it('returns the domain of a category and of a number axis', async () => {
            chart = await createChart(options);

            expect(getAxisDomain(chart, 'bottom')).toEqual(['A', 'B', 'C']);
            const [min, max] = getAxisDomain(chart, 'left').map(Number);
            expect(min).toBe(0);
            expect(max).toBeGreaterThanOrEqual(20);
        });

        it('returns a copy that cannot move the scale', async () => {
            chart = await createChart(options);

            getAxisDomain(chart, 'bottom').push('D');
            expect(getAxisDomain(chart, 'bottom')).toEqual(['A', 'B', 'C']);
        });
    });

    describe('pickAxisValue', () => {
        it('picks the datum the axis draws at a value', async () => {
            chart = await createChart(options);

            for (const [index, value] of ['A', 'B', 'C'].entries()) {
                const pick = pickAxisValue(chart, 'bottom', value);
                expect(pick).toMatchObject({ value, index });
            }
        });

        it('picks along the vertical direction of a vertical axis', async () => {
            chart = await createChart(options);

            const pick = pickAxisValue(chart, 'left', 10);
            expect(pick).toBeDefined();
            expect(pick!.axisId).toBe(findAxis(chart, 'left').id);
            expect(Number(pick!.value)).toBeCloseTo(10, 0);
        });

        it('picks the same datum on a reversed axis', async () => {
            chart = await createChart({
                ...options,
                axes: { ...options.axes, x: { type: 'category', position: 'bottom', reverse: true } },
            });

            // The index counts from the first tick drawn, so it runs the other way here.
            expect(pickAxisValue(chart, 'bottom', 'A')).toMatchObject({ value: 'A', index: 2 });
            expect(pickAxisValue(chart, 'bottom', 'C')).toMatchObject({ value: 'C', index: 0 });
        });
    });

    describe('getAxisLabelSource', () => {
        it('returns the source contributing the drawn labels as obstacles', async () => {
            chart = await createChart(options);

            const obstacles = getAxisLabelSource(chart, 'bottom').getLabelObstacles(BBox.zero);
            expect(obstacles).toHaveLength(getAxisLabelNodes(chart, 'bottom').length);
            expect(obstacles.length).toBeGreaterThan(0);
        });
    });

    describe('getAxisLayoutState', () => {
        it('returns the layout the axis reports for its position', async () => {
            chart = await createChart(options);

            const layout = getAxisLayoutState(chart, 'bottom');
            expect(layout.id).toBe(findAxis(chart, 'bottom').id);
            expect(layout.position).toBe('bottom');
            expect(layout.rect.width).toBeGreaterThan(0);
            expect(getAxisLayoutState(chart, 'left').position).toBe('left');
        });
    });

    describe('getAxisSizeLimit', () => {
        it('returns the thickness the chart gave the axis, less its label spacing', async () => {
            chart = await createChart({
                ...options,
                axes: {
                    x: { type: 'category', position: 'bottom', thickness: 60, label: { spacing: 10 } },
                    y: { type: 'number', position: 'left', thickness: 90, label: { spacing: 5 } },
                },
            });

            expect(getAxisSizeLimit(chart, 'bottom')).toBe(50);
            expect(getAxisSizeLimit(chart, 'left')).toBe(85);
        });

        it('fails for an axis the chart does not have', async () => {
            chart = await createChart(options);

            expect(errorFrom(() => getAxisSizeLimit(chart, 'top'))?.name).toBe('AssertionError');
        });
    });

    describe('getAxisLinePosition', () => {
        it('returns where the scene draws the line of a horizontal and of a vertical axis', async () => {
            chart = await createChart({ ...options, width: 600, height: 400 });

            const { x, y, height } = getSeriesRect(chart);
            const bottom = getAxisLinePosition(chart, 'bottom');
            const left = getAxisLinePosition(chart, 'left');

            // The rendered translation is floored, so it lands within a pixel below the exact position.
            expect(bottom.y).toBeGreaterThan(0);
            expect(Math.abs(bottom.y - (y + height))).toBeLessThanOrEqual(1);
            expect(left.x).toBeGreaterThan(0);
            expect(Math.abs(left.x - x)).toBeLessThanOrEqual(1);
        });

        it('fails for an axis the chart does not have', async () => {
            chart = await createChart(options);

            expect(errorFrom(() => getAxisLinePosition(chart, 'top'))?.name).toBe('AssertionError');
        });
    });

    describe('getAxisGridGroupById', () => {
        it('returns the group holding the grid lines of the axis with the id', async () => {
            chart = await createChart({
                ...options,
                axes: {
                    x: { ...options.axes!.x, gridLine: { enabled: false } },
                    y: { type: 'number', position: 'left', gridLine: { enabled: true } },
                },
            });

            const gridLines = (id: string) =>
                Array.from(getAxisGridGroupById(chart, id).descendants()).filter((node) => node instanceof Line);
            expect(gridLines('y')).toHaveLength(getAxisLabelNodes(chart, 'left').length);
            expect(gridLines('x')).toHaveLength(0);
        });

        it('fails for an axis the chart does not have', async () => {
            chart = await createChart(options);

            expect(errorFrom(() => getAxisGridGroupById(chart, 'missing'))?.name).toBe('AssertionError');
        });
    });

    describe('spyOnAxisTickLayout', () => {
        it('records the tick layouts of the axis at the position, and not of another', async () => {
            chart = await createChart(options);
            const bottom = spyOnAxisTickLayout(chart, 'bottom');
            const left = spyOnAxisTickLayout(chart, 'left');
            expect(bottom).not.toHaveBeenCalled();
            expect(left).not.toHaveBeenCalled();

            // The tick layout is cached while the domain, range and fonts stay as they are.
            deproxy(chart).update(ChartUpdateType.PERFORM_LAYOUT);
            await waitForChartStability(chart);
            expect(bottom).not.toHaveBeenCalled();
            expect(left).not.toHaveBeenCalled();

            // Fonts change the measured text, so every axis lays its ticks out again.
            await emitFontLoad(chart);
            expect(bottom).toHaveBeenCalled();
            expect(left).toHaveBeenCalled();
            expect(bottom.mock.contexts.every((axis) => axis === findAxis(chart, 'bottom'))).toBe(true);
            expect(left.mock.contexts.every((axis) => axis === findAxis(chart, 'left'))).toBe(true);
        });
    });

    describe('spyOnAxisA11YTickData', () => {
        it('records the tick measurements of the axis at the position, and not of another', async () => {
            chart = await createChart(options);
            const bottom = spyOnAxisA11YTickData(chart, 'bottom');
            const left = spyOnAxisA11YTickData(chart, 'left');

            const bottomTicks = deproxy(chart)
                .ctx.axisManager.getAxisContext(ChartAxisDirection.X)[0]
                .getA11YTickData();

            expect(bottom).toHaveBeenCalledTimes(1);
            expect(bottom.mock.results[0].value).toBe(bottomTicks);
            expect(bottomTicks).toHaveLength(3);
            expect(left).not.toHaveBeenCalled();
        });
    });

    describe('harness actions', () => {
        let container: HTMLElement;

        beforeEach(() => {
            container = getDocument().createElement('div');
            getDocument().body.append(container);
        });

        afterEach(() => container.remove());

        it('resizeChartContainer resizes an auto-sized chart to the container size', async () => {
            // Bespoke: no width or height, so the chart follows the container.
            chart = AgCharts.create({ ...options, container });
            await waitForChartStability(chart);

            await resizeChartContainer(chart, { width: 300, height: 200, pixelRatio: 1 });
            const small = { ...getSeriesRect(chart) };
            await resizeChartContainer(chart, { width: 600, height: 400, pixelRatio: 1 });
            const large = getSeriesRect(chart);

            expect(large.width).toBeGreaterThan(small.width + 100);
            expect(large.height).toBeGreaterThan(small.height + 100);
            expect(deproxy(chart).ctx.domManager.containerSize).toEqual({ width: 600, height: 400, pixelRatio: 1 });
        });
    });
});

describe('tick generation helpers', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    const linearScale = () => {
        const scale = new LinearScale();
        scale.domain = [0, 100];
        scale.range = [0, 600];
        return scale;
    };

    describe('tickLabel', () => {
        it('enables the label and applies the overrides over the defaults', () => {
            expect(tickLabel()).toMatchObject({ enabled: true, collision: { alwaysShow: false }, fontSize: 12 });
            expect(tickLabel({ fontSize: 20, lineHeight: 40 })).toMatchObject({ fontSize: 20, lineHeight: 40 });
        });
    });

    describe('tickGenerationParams', () => {
        it('describes a pass that generates ticks over the scale it is given', () => {
            const { tickData } = generateTicks(
                tickGenerationParams<LinearScale, AgNumericValue>({
                    scale: linearScale(),
                    domain: [0, 100],
                    range: [0, 600],
                })
            );

            expect(tickData.ticks.length).toBeGreaterThan(1);
        });

        it('lets the overrides replace a default', () => {
            const { tickData } = generateTicks(
                tickGenerationParams<LinearScale, AgNumericValue>({
                    scale: linearScale(),
                    domain: [0, 100],
                    range: [0, 600],
                    tickFormatter: () => () => 'formatted',
                })
            );

            expect(tickData.ticks.map((tick) => tick.tickLabel)).toEqual(tickData.ticks.map(() => 'formatted'));
        });
    });

    describe('numericBandsOf', () => {
        const dates = Array.from({ length: 5 }, (_, i) => new Date(2024, 0, 1 + i));

        it('returns the bands of the scale as numbers', () => {
            const scale = new OrdinalTimeScale();
            scale.domain = dates;

            expect(numericBandsOf(scale)).toEqual(dates.map((d) => d.valueOf()));
        });

        it('returns the cached array on every read', () => {
            const scale = new OrdinalTimeScale();
            scale.domain = dates;

            expect(numericBandsOf(scale)).toBe(numericBandsOf(scale));
        });
    });

    describe('spyOnNumericBandsBuild', () => {
        const scaleOf = () => {
            const scale = new OrdinalTimeScale();
            scale.domain = Array.from({ length: 5 }, (_, i) => new Date(2024, 0, 1 + i));
            return scale;
        };

        it('records a read of the numeric bands', () => {
            const builds = spyOnNumericBandsBuild();

            numericBandsOf(scaleOf());

            expect(builds).toHaveBeenCalledTimes(1);
        });

        it('records nothing while the numeric bands are left unread', () => {
            const builds = spyOnNumericBandsBuild();

            // Reading `bands` and `domain` does not need the numeric form.
            const { bands } = scaleOf();

            expect(bands).toHaveLength(5);
            expect(builds).not.toHaveBeenCalled();
        });
    });
});
