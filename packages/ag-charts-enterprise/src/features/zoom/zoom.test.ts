import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    type AgCartesianChartOptions,
    type AgCartesianCrossLineOptions,
    type AgChartInstance,
    type AgChartOptions,
    type AgChartState,
    type AgInitialStateZoomOptions,
    type AgZoomOptions,
    _ModuleSupport,
} from 'ag-charts-community';
import {
    clickAction,
    compareImageSnapshot,
    delay,
    deproxy,
    doubleClickAction,
    doubleTapAction,
    dragAction,
    findChartTarget,
    focusIndicatorContainsCanvasPoint,
    getAggregatedMarkerXValues,
    getAxisLabelDatums,
    getAxisPickTickData,
    getCrossLinesPlugin,
    getSeriesNodeData,
    getSeriesRect,
    getSeriesSelectionNodes,
    getSwapChainText,
    hoverAction,
    hoverLegendItem,
    isTooltipVisible,
    mouseDownAction,
    mouseMoveAction,
    mouseUpAction,
    pressKey,
    scrollAction,
    setupMockCanvas,
    setupMockConsole,
    tabIntoChart,
    twoFingerEnd,
    twoFingerMove,
    twoFingerStart,
    waitForChartStability,
} from 'ag-charts-community-test';
import {
    ChartAxisDirection,
    type DeepReadonly,
    type Shape,
    Transformable,
    type TransformableText,
} from 'ag-charts-core';
import { CANVAS_HEIGHT, CANVAS_WIDTH, Caster, WheelDeltaMode, dispatchEvent, wheelEvent } from 'ag-charts-test';
import type { AgNumericValue } from 'ag-charts-types';

import { createEnterpriseChart, insetNumberAxis } from '../../test/utils';

describe('Zoom', () => {
    setupMockConsole();

    let chart: AgChartInstance;
    const ctx = setupMockCanvas();

    const EXAMPLE_OPTIONS: AgChartOptions = {
        data: [
            { x: 0, y: 0 },
            { x: 1, y: 50 },
            { x: 2, y: 25 },
            { x: 3, y: 75 },
            { x: 4, y: 50 },
            { x: 5, y: 25 },
            { x: 6, y: 50 },
            { x: 7, y: 75 },
        ],
        series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
        zoom: {
            enabled: true,
            axes: 'xy',
            scrollingStep: 0.5, // Make sure we zoom enough in a single step so we can detect it
            minVisibleItems: 1,
        },
    };

    const ORDINAL_EXAMPLE_OPTIONS: AgChartOptions = {
        data: [
            { date: new Date('2024-04-19'), value: 60 }, // Monday
            // Skipping Saturday and Sunday
            { date: new Date('2024-04-22'), value: 10 }, // Monday
            { date: new Date('2024-04-23'), value: 20 }, // Tuesday
            { date: new Date('2024-04-24'), value: 30 }, // Wednesday
            { date: new Date('2024-04-25'), value: 40 }, // Thursday
            { date: new Date('2024-04-26'), value: 50 }, // Friday
            // Skipping Saturday and Sunday
            { date: new Date('2024-04-29'), value: 60 }, // Monday
        ],
        series: [{ type: 'bar', xKey: 'date', yKey: 'value' }],
        axes: {
            x: {
                type: 'ordinal-time',
                position: 'bottom',
                parentLevel: {
                    // Force more labels to show
                    enabled: true,
                },
            },
            y: { type: 'number', position: 'left' },
        },
    };

    const TIME_EXAMPLE_OPTIONS: AgChartOptions = {
        data: [
            { date: new Date('2024-04-19'), value: 60 }, // Monday
            // Skipping Saturday and Sunday
            { date: new Date('2024-04-22'), value: 10 }, // Monday
            { date: new Date('2024-04-23'), value: 20 }, // Tuesday
            { date: new Date('2024-04-24'), value: 30 }, // Wednesday
            { date: new Date('2024-04-25'), value: 40 }, // Thursday
            { date: new Date('2024-04-26'), value: 50 }, // Friday
            // Skipping Saturday and Sunday
            { date: new Date('2024-04-29'), value: 60 }, // Monday
        ],
        series: [{ type: 'bar', xKey: 'date', yKey: 'value' }],
        axes: {
            x: { type: 'time', position: 'bottom' },
            y: { type: 'number', position: 'left' },
        },
    };

    const CATEGORY_EXAMPLE_OPTIONS: AgChartOptions = {
        data: [
            { x: 'zero', y: 0 },
            { x: 'one', y: 50 },
            { x: 'two', y: 25 },
            { x: 'three', y: 75 },
            { x: 'four', y: 50 },
            { x: 'five', y: 25 },
            { x: 'six', y: 50 },
            { x: 'seven', y: 75 },
        ],
        series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
        zoom: { enabled: true, axes: 'x' },
    };

    let cx: number = 0;
    let cy: number = 0;

    async function prepareChart(
        zoomOptions?: AgChartOptions['zoom'],
        initialState?: NonNullable<AgChartOptions['initialState']>['zoom'],
        baseOptions = EXAMPLE_OPTIONS,
        clickAfterCreate = true
    ) {
        const options: AgChartOptions = {
            ...baseOptions,
            initialState: { zoom: initialState },
            zoom: { ...baseOptions.zoom, ...(zoomOptions ?? {}) },
        };
        cx = CANVAS_WIDTH / 2;
        cy = CANVAS_HEIGHT / 2;

        chart = await createEnterpriseChart(options);

        // Click once in the chart to ensure the chart is active / mouse is over it to ensure the first scroll wheel
        // event is triggered.
        if (clickAfterCreate) {
            await clickAction(cx, cy)(chart);
        }
    }

    async function prepareHorizontalBarChart(zoomOptions?: AgChartOptions['zoom']) {
        await prepareChart(zoomOptions, undefined, {
            ...EXAMPLE_OPTIONS,
            series: [{ type: 'bar', xKey: 'x', yKey: 'y', direction: 'horizontal' }],
        } as AgChartOptions);
    }

    afterEach(() => {
        if (chart != null) {
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    // Set the customSnapshotIdentifier string to check for behavioural equivalence
    // E.g. double-clicking (mouse) or double-tapping (touch) should generate the same 'reset' image-snapshot.
    const compare = async (customSnapshotIdentifier?: string) => {
        await compareImageSnapshot(chart, ctx, {
            failureThreshold: 0,
            failureThresholdType: 'percent',
            customSnapshotIdentifier,
        });
    };

    it('names each zoom button from its ariaLabel or tooltip', async () => {
        await prepareChart({
            buttons: {
                enabled: true,
                visible: 'always',
                buttons: [
                    { icon: 'zoom-in', value: 'zoom-in', section: 'scale', ariaLabel: 'Magnify' },
                    { icon: 'zoom-out', value: 'zoom-out', section: 'scale', tooltip: 'Shrink' },
                    { icon: 'reset', value: 'reset', section: 'reset' },
                ],
            },
        });

        const names = Array.from(
            deproxy(chart).ctx.agDocument.body.querySelectorAll('.ag-charts-zoom-buttons .ag-charts-toolbar__button'),
            (button) => button.getAttribute('aria-label')
        );
        expect(names).toEqual(['Magnify', 'Shrink', 'Reset the zoom']);
    });

    describe('tick datums across a data update', () => {
        const rows = (shift = 0, maxX = 20) =>
            Array.from({ length: 11 }, (_, i) => ({ x: (i * maxX) / 10, y: ((i + shift) % 2) * 10 }));
        const lineOptions = (data: object[], xAxis: object = {}): AgCartesianChartOptions => ({
            data,
            series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            axes: {
                x: { type: 'number', position: 'bottom', ...xAxis },
                y: { type: 'number', position: 'left' },
            },
            zoom: { enabled: true, axes: 'x' },
        });
        const pickedTicks = (instance: AgChartInstance) => getAxisPickTickData(instance, 'bottom');

        const freshCharts: AgChartInstance[] = [];
        const createFresh = async (options: AgCartesianChartOptions, zoom?: object) => {
            const fresh = await createEnterpriseChart(
                (zoom == null ? options : { ...options, initialState: { zoom } }) as AgChartOptions
            );
            freshCharts.push(fresh);
            return fresh;
        };
        afterEach(() => {
            for (const fresh of freshCharts.splice(0)) fresh.destroy();
        });

        it('gives a zoomed axis new label datums, so its animated labels update rather than fade in', async () => {
            await prepareChart(
                undefined,
                { ratioX: { start: 0.1, end: 0.7 } },
                lineOptions(rows(), { nice: false }),
                false
            );
            await waitForChartStability(chart);
            const before = getAxisLabelDatums(chart, 'bottom');
            expect(before.length).toBeGreaterThan(0);

            await chart.updateDelta({ data: rows(1) });
            await waitForChartStability(chart);

            const after = getAxisLabelDatums(chart, 'bottom');
            expect(after).toHaveLength(before.length);
            expect(after.filter((datum) => before.includes(datum))).toEqual([]);
        });

        it('keeps the picked ticks of a zoomed axis when the raw domain changes but the nice domain does not', async () => {
            const zoom = { ratioX: { start: 0.2, end: 0.6 } };
            await prepareChart(undefined, zoom, lineOptions(rows(0, 50)), false);
            await waitForChartStability(chart);
            const before = pickedTicks(chart);

            await chart.updateDelta({ data: rows(0, 48) });
            await waitForChartStability(chart);

            const fresh = await createFresh(lineOptions(rows(0, 48)), zoom);
            expect(pickedTicks(chart)).toEqual(pickedTicks(fresh));
            expect(pickedTicks(chart)).toEqual(before);
        });

        it('keeps the picked ticks of an axis whose zoom is reset before a data update that leaves its domain unchanged', async () => {
            await prepareChart(undefined, { ratioX: { start: 0.2, end: 0.4 } }, lineOptions(rows(0)), false);
            await waitForChartStability(chart);
            await chart.setState({ ...chart.getState(), zoom: { ratioX: { start: 0, end: 1 } } });
            await waitForChartStability(chart);
            await chart.updateDelta({ data: rows(1) });
            await waitForChartStability(chart);

            const fresh = await createFresh(lineOptions(rows(1)));
            expect(pickedTicks(chart)).toEqual(pickedTicks(fresh));
        });
    });

    describe('visibleDomain', () => {
        it('should match the zoomed domain for cartesian number axes', async () => {
            let lastVisibleDomain: [AgNumericValue, AgNumericValue] | undefined;
            const baseOptions: AgCartesianChartOptions = {
                data: [
                    { x: 0, y: 0 },
                    { x: 10, y: 5 },
                    { x: 20, y: 10 },
                    { x: 30, y: 15 },
                    { x: 40, y: 20 },
                ],
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                axes: {
                    x: {
                        type: 'number',
                        position: 'bottom',
                        nice: false,
                        label: {
                            formatter: (params) => {
                                lastVisibleDomain = params.visibleDomain;
                                return String(params.value);
                            },
                        },
                    },
                    y: { type: 'number', position: 'left', nice: false },
                },
                zoom: { enabled: true, axes: 'x' },
            };
            const initialState: AgInitialStateZoomOptions = {
                ratioX: { start: 0.2, end: 0.6 },
            };

            await prepareChart(undefined, initialState, baseOptions, false);
            await waitForChartStability(chart);

            const axes = deproxy(chart).axes;
            const xAxis = axes.find((axis) => axis.direction === ChartAxisDirection.X && axis.type === 'number');
            expect(xAxis).toBeDefined();
            if (xAxis == null) return;

            const domain = xAxis.scale.domain;
            const length = domain[1] - domain[0];
            const ratioX = chart.getState().zoom?.ratioX;
            const ratioStart = ratioX?.start ?? 0;
            const ratioEnd = ratioX?.end ?? 1;
            const expectedVisibleDomain: [number, number] = [
                domain[0] + ratioStart * length,
                domain[1] - (1 - ratioEnd) * length,
            ];

            expect(lastVisibleDomain).toEqual(expectedVisibleDomain);
        });
    });

    describe('inset axes', () => {
        const insetOptions = (yInset: object = {}): AgCartesianChartOptions => ({
            ...EXAMPLE_OPTIONS,
            series: [
                { type: 'line', xKey: 'x', yKey: 'y' },
                { type: 'line', xKey: 'x', yKey: 'y', yName: 'Inset', yKeyAxis: 'yInset' },
            ],
            axes: {
                x: { type: 'number', position: 'bottom' },
                y: { type: 'number', position: 'left' },
                yInset: insetNumberAxis({ type: 'inset-number', position: 'right', lengthRatio: 0.5, ...yInset }),
            },
        });

        it('should keep the whole domain of an inset axis in view when zoomed', async () => {
            await prepareChart(
                undefined,
                { ratioX: { start: 0.25, end: 0.75 }, ratioY: { start: 0.25, end: 0.75 } },
                insetOptions(),
                false
            );

            const { axes, seriesRect } = deproxy(chart);
            const insetAxis = axes.find((axis) => axis.userKey === 'yInset');
            expect(insetAxis).toBeDefined();
            expect(seriesRect).toBeDefined();
            const { scale } = insetAxis!;
            const [min, max] = scale.domain as number[];

            expect(scale.convert(min)).toBeCloseTo(seriesRect!.height);
            expect(scale.convert(max)).toBeCloseTo(seriesRect!.height * 0.5);
        });

        describe('axis gestures', () => {
            async function prepareInsetChart(zoomOptions: AgChartOptions['zoom']) {
                await prepareChart(
                    { axes: 'xy', ...zoomOptions },
                    { ratioX: { start: 0.25, end: 0.75 }, ratioY: { start: 0.25, end: 0.75 } },
                    insetOptions({ label: { enabled: true } })
                );
                const { seriesRect } = deproxy(chart);
                return { x: seriesRect!.x + seriesRect!.width + 10, y: seriesRect!.y + seriesRect!.height * 0.75 };
            }

            it('should not zoom when dragging an inset axis', async () => {
                const from = await prepareInsetChart({ enableAxisDragging: true });
                const before = chart.getState().zoom;

                await hoverAction(from.x, from.y)(chart);
                await dragAction(from, { x: from.x, y: from.y - 50 })(chart);
                await waitForChartStability(chart);

                expect(chart.getState().zoom).toEqual(before);
            });

            it('should not zoom when scrolling over an inset axis', async () => {
                const at = await prepareInsetChart({ enableAxisScrolling: true });
                const before = chart.getState().zoom;

                const target = findChartTarget(deproxy(chart), at.x, at.y);
                dispatchEvent(
                    target,
                    wheelEvent(target, { deltaX: 0, deltaY: -100, deltaMode: WheelDeltaMode.Pixels })
                );
                await delay(50);
                await waitForChartStability(chart);

                expect(chart.getState().zoom).toEqual(before);
            });
        });
    });

    describe('scrolling', () => {
        it('should zoom in', async () => {
            await prepareChart();
            await scrollAction(cx, cy, -1)(chart);
            await compare();
        });

        it('should zoom in then out', async () => {
            await prepareChart();
            await scrollAction(cx, cy, -1)(chart);
            await scrollAction(cx, cy, 1)(chart);
            await compare();
        });

        it('should handle infinite zoom cases', async () => {
            await prepareChart();
            await scrollAction(cx, cy, -10000)(chart);
            // Should not zoom in
            // TODO: we should zoom in as far as possible
            await compare();
        });

        describe('scrollingMode is pan', () => {
            it('should pan vertically', async () => {
                await prepareChart({ scrollingMode: 'pan' }, { ratioY: { start: 0.3, end: 0.7 } });
                await scrollAction(cx, cy, -1)(chart);
                await compare();
            });
        });
    });

    describe('pixel scrolling', () => {
        it('should zoom in then out', async () => {
            await prepareChart();
            await scrollAction(cx, cy, -70, 50, WheelDeltaMode.Pixels)(chart);
            await compare();
            await scrollAction(cx, cy, 50, 50, WheelDeltaMode.Pixels)(chart);
            await compare();
        });
    });

    describe('horizontal scrolling', () => {
        it('should pan', async () => {
            // Initialise zoom
            await prepareChart();
            await scrollAction(cx, cy, -1)(chart);
            // Pan left
            await scrollAction(cx, cy, 0, 50, WheelDeltaMode.Pixels, -400)(chart);
            await compare();
            // Pan right
            await scrollAction(cx, cy, 0, 50, WheelDeltaMode.Pixels, 250)(chart);
            await compare();
        });
    });

    describe('anchor', () => {
        it('should zoom at the start', async () => {
            await prepareChart({ anchorPointX: 'start', anchorPointY: 'start' });
            await scrollAction(cx, cy, -1)(chart);
            await compare();
        });

        it('should zoom in the middle', async () => {
            await prepareChart({ anchorPointX: 'middle', anchorPointY: 'middle' });
            await scrollAction(cx, cy, -1)(chart);
            await compare();
        });

        it('should zoom at the end', async () => {
            await prepareChart({ anchorPointX: 'end', anchorPointY: 'end' });
            await scrollAction(cx, cy, -1)(chart);
            await compare();
        });

        it('should zoom on the pointer', async () => {
            await prepareChart({ anchorPointX: 'pointer', anchorPointY: 'pointer' });
            await scrollAction(cx, cy, -1)(chart);
            await compare();
        });
    });

    describe('min visible items', () => {
        it('should not zoom past the minimum visible items', async () => {
            await prepareChart({ minVisibleItems: 3, scrollingStep: 0.1 });
            await scrollAction(cx, cy, -1)(chart);
            await scrollAction(cx, cy, -1)(chart);
            await scrollAction(cx, cy, -1)(chart);
            await scrollAction(cx, cy, -1)(chart); // This is the limit
            await scrollAction(cx, cy, -1)(chart);
            await compare();
        });

        it('should not warn when zooming a large-x-value bar chart fully in', async () => {
            // x-values at/above Number.MAX_SAFE_INTEGER lose float64 precision, so full zoom-in yields a fitted
            // bar window with a ratio marginally above 1. Offsets are applied at runtime to keep literals exact.
            const base = Number.MAX_SAFE_INTEGER;
            const revenues = [120, 150, 130, 170, 160];
            const largeXBarOptions: AgChartOptions = {
                data: revenues.map((revenue, i) => ({ x: base + i, revenue })),
                series: [{ type: 'bar', xKey: 'x', yKey: 'revenue' }],
                axes: {
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
            };
            await prepareChart({ scrollingStep: 0.5 }, undefined, largeXBarOptions);

            // Scroll fully in until the bars reach their minimum width. The assertion is implicit:
            // setupMockConsole() fails the test on any "invalid ratio" warning at the zoom limit.
            for (let i = 0; i < 12; i++) {
                await scrollAction(cx, cy, -1)(chart);
            }
            await waitForChartStability(chart);
        });
    });

    describe('double click', () => {
        it('should reset the zoom', async () => {
            await prepareChart();
            await scrollAction(cx, cy, -1)(chart);
            await doubleClickAction(cx, cy)(chart);
            await compare('reset');
        });
        it('should reset the X axis zoom', async () => {
            await prepareChart();
            await scrollAction(cx, cy, -1)(chart);
            await doubleClickAction(400, 578)(chart);
            await compare('dblclick-x');
        });
        it('should reset the Y axis zoom', async () => {
            await prepareChart();
            await scrollAction(cx, cy, -1)(chart);
            await doubleClickAction(32, 300)(chart);
            await compare('dblclick-y');
        });
    });

    describe('double tap', () => {
        it('should reset the zoom', async () => {
            await prepareChart();
            await scrollAction(cx, cy, -1)(chart);
            await doubleTapAction(cx, cy)(chart);
            await compare('reset');
        });
        it('should reset the X axis zoom', async () => {
            await prepareChart();
            await scrollAction(cx, cy, -1)(chart);
            await doubleTapAction(400, 578)(chart);
            await compare('dblclick-x');
        });
        it('should reset the Y axis zoom', async () => {
            await prepareChart();
            await scrollAction(cx, cy, -1)(chart);
            await doubleTapAction(32, 300)(chart);
            await compare('dblclick-y');
        });
    });

    describe('panning', () => {
        it('should pan both axes', async () => {
            await prepareChart();
            await scrollAction(cx, cy, -1)(chart);
            await dragAction({ x: cx / 2, y: cy / 2 }, { x: cx + cx / 2, y: cy + cy / 2 })(chart);
            await compare();
        });

        it('AG-17205 should toggle series-area touch-action so touch pans the chart only when zoomed in, otherwise pass to the page', async () => {
            await prepareChart();
            const seriesEl = document.querySelector<HTMLElement>('.ag-charts-series-area')!;
            expect(seriesEl).not.toBeNull();
            expect(seriesEl.style.touchAction).toBe('pan-y');

            await scrollAction(cx, cy, -1)(chart);
            await waitForChartStability(chart);
            expect(seriesEl.style.touchAction).toBe('none');

            await chart.update({ ...EXAMPLE_OPTIONS, zoom: { enabled: false } });
            await waitForChartStability(chart);
            expect(seriesEl.style.touchAction).toBe('');
        });
    });

    describe('select', () => {
        describe('x axis', () => {
            const a = { x: 200, y: 300 };
            const b = { x: 600, y: 300 };
            beforeEach(async () => {
                await prepareChart({ axes: 'x', enableSelecting: true });
                await mouseDownAction(a.x, a.y)(chart);
                await delay(500);
                await mouseMoveAction(a.x, a.y)(chart);
                await mouseMoveAction(b.x, b.y)(chart);
            });

            it('should render the selection', async () => {
                await compare();
            });

            it('should zoom on mouseup', async () => {
                await mouseUpAction(b.x, b.y)(chart);
                await compare();
            });
        });

        describe('y axis', () => {
            const a = { x: 400, y: 100 };
            const b = { x: 400, y: 400 };
            beforeEach(async () => {
                await prepareChart({ axes: 'y', enableSelecting: true });
                await mouseDownAction(a.x, a.y)(chart);
                await delay(500);
                await mouseMoveAction(a.x, a.y)(chart);
                await mouseMoveAction(b.x, b.y)(chart);
            });

            it('should render the selection', async () => {
                await compare();
            });

            it('should zoom on mouseup', async () => {
                await mouseUpAction(b.x, b.y)(chart);
                await compare();
            });
        });

        describe('invalid', () => {
            const a = { x: 200, y: 300 };
            const b = { x: 300, y: 300 };
            beforeEach(async () => {
                await prepareChart({ axes: 'x', enableSelecting: true, minVisibleItems: 2 });
                await mouseDownAction(a.x, a.y)(chart);
                await delay(500);
                await mouseMoveAction(a.x, a.y)(chart);
                await mouseMoveAction(b.x, b.y)(chart);
            });

            it('should render the invalid selection', async () => {
                await compare();
            });

            // TODO: This test is flaky, so we skip it for now
            it.skip('should not zoom on mouseup', async () => {
                await mouseUpAction(b.x, b.y)(chart);
                await compare('reset');
            });
        });
    });

    describe('axis dragging', () => {
        it('should zoom the x-axis from the end', async () => {
            await prepareChart();

            const from = { x: cx, y: cy * 2 - 30 };
            const to = { x: from.x - cx / 2, y: from.y };

            await hoverAction(from.x, from.y)(chart);
            await dragAction(from, to)(chart);

            await compare();
        });

        it('should zoom the y-axis from the middle', async () => {
            await prepareChart();

            const from = { x: 30, y: cy };
            const to = { x: from.x, y: from.y - cy / 2 };

            await hoverAction(from.x, from.y)(chart);
            await dragAction(from, to)(chart);

            await compare();
        });

        describe('with two y-axes', () => {
            const twoAxesOptions: AgChartOptions = {
                data: [
                    { x: 0, y: 0, y2: 700 },
                    { x: 1, y: 50, y2: 800 },
                    { x: 2, y: 25, y2: 1000 },
                    { x: 3, y: 75, y2: 600 },
                    { x: 4, y: 50, y2: 750 },
                    { x: 5, y: 25, y2: 900 },
                    { x: 6, y: 50, y2: 400 },
                    { x: 7, y: 75, y2: 800 },
                ],
                series: [
                    { type: 'line', xKey: 'x', yKey: 'y' },
                    { type: 'line', xKey: 'x', yKey: 'y2', yKeyAxis: 'ySecondary' },
                ],
                axes: {
                    x: { position: 'bottom', type: 'number' },
                    y: { position: 'left', type: 'number' },
                    ySecondary: { position: 'right', type: 'number' },
                },
                zoom: {
                    enabled: true,
                    axes: 'xy',
                    scrollingStep: 0.5, // Make sure we zoom enough in a single step so we can detect it
                    minVisibleItems: 1,
                },
            };

            it('should zoom both axes together', async () => {
                await prepareChart(undefined, undefined, twoAxesOptions);

                const from = { x: 30, y: cy };
                const to = { x: from.x, y: from.y - cy / 2 };

                await hoverAction(from.x, from.y)(chart);
                await dragAction(from, to)(chart);

                await compare();
            });

            it('should allow independent axis zooming', async () => {
                await prepareChart(undefined, undefined, {
                    ...twoAxesOptions,
                    // `enableIndependentAxes` is set by the price-volume preset and is not a public zoom option.
                    zoom: {
                        ...twoAxesOptions.zoom,
                        enableIndependentAxes: true,
                    } as AgZoomOptions,
                });

                const from = { x: 30, y: cy };
                const to = { x: from.x, y: from.y - cy / 2 };

                await hoverAction(from.x, from.y)(chart);
                await dragAction(from, to)(chart);

                await compare();
            });
        });

        describe('dragging to the series area edge', () => {
            // minVisibleItems: 0 removes the item-count floor so the assertion isolates the pointer/anchor
            // math from the (separate) minimum-visible-items clamp.
            const stepsPerLeg = 5;

            function span(axis: 'x' | 'y'): number {
                const ratio = axis === 'x' ? chart.getState().zoom?.ratioX : chart.getState().zoom?.ratioY;
                return (ratio?.end ?? 1) - (ratio?.start ?? 0);
            }

            async function stepTo(from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
                for (let i = 1; i <= stepsPerLeg; i++) {
                    const x = from.x + ((to.x - from.x) * i) / stepsPerLeg;
                    const y = from.y + ((to.y - from.y) * i) / stepsPerLeg;
                    await mouseMoveAction(x, y)(chart);
                    await waitForChartStability(chart);
                }
            }

            // Captures the zoomed span before, at and past the series area edge: the zoom must keep updating right up
            // to the axis end and stop there.
            async function dragToEdge(
                axis: 'x' | 'y',
                grab: { x: number; y: number },
                edge: { x: number; y: number },
                past: { x: number; y: number }
            ): Promise<{ spanNearEdge: number; spanAtEdge: number; spanPastEdge: number }> {
                const nearEdge = {
                    x: grab.x + (edge.x - grab.x) * 0.8,
                    y: grab.y + (edge.y - grab.y) * 0.8,
                };

                await mouseDownAction(grab.x, grab.y)(chart);
                await mouseMoveAction(grab.x, grab.y)(chart);
                await stepTo(grab, nearEdge);
                const spanNearEdge = span(axis);
                await stepTo(nearEdge, edge);
                const spanAtEdge = span(axis);
                await stepTo(edge, past);
                const spanPastEdge = span(axis);
                await mouseUpAction(past.x, past.y)(chart);
                return { spanNearEdge, spanAtEdge, spanPastEdge };
            }

            it('stops zooming the x-axis when the pointer reaches the axis end', async () => {
                await prepareChart({ minVisibleItems: 0 });
                const seriesLeft = getSeriesRect(chart).x;
                const axisY = cy * 2 - 30;

                const { spanNearEdge, spanAtEdge, spanPastEdge } = await dragToEdge(
                    'x',
                    { x: cx * 1.5, y: axisY },
                    { x: seriesLeft, y: axisY },
                    { x: seriesLeft - 100, y: axisY }
                );

                expect(spanAtEdge).toBeLessThan(spanNearEdge);
                expect(spanPastEdge).toBeCloseTo(spanAtEdge);
            });

            it('stops zooming the y-axis when the pointer reaches the series area edge', async () => {
                await prepareChart({ minVisibleItems: 0 });
                const seriesTop = getSeriesRect(chart).y;
                const axisX = 30;

                const { spanNearEdge, spanAtEdge, spanPastEdge } = await dragToEdge(
                    'y',
                    { x: axisX, y: cy * 1.5 },
                    { x: axisX, y: seriesTop },
                    { x: axisX, y: seriesTop - 100 }
                );

                expect(spanAtEdge).toBeLessThan(spanNearEdge);
                expect(spanPastEdge).toBeCloseTo(spanAtEdge);
            });
        });
    });

    describe('axis panning', () => {
        it('should pan the x-axis', async () => {
            await prepareChart(
                { axisDraggingMode: 'pan', enableAxisDragging: true, enablePanning: false },
                { ratioX: { start: 0, end: 0.7 } }
            );

            const from = { x: cx, y: cy * 2 - 30 };
            const to = { x: from.x - cx / 2, y: from.y };

            await hoverAction(from.x, from.y)(chart);
            await dragAction(from, to)(chart);

            await compare();
        });

        it('should pan the y-axis', async () => {
            await prepareChart(
                { axisDraggingMode: 'pan', enableAxisDragging: true, enablePanning: false },
                { ratioX: { start: 0, end: 0.7 }, ratioY: { start: 0.3, end: 1 } }
            );

            const from = { x: 30, y: cy };
            const to = { x: from.x, y: from.y - cy / 2 };

            await hoverAction(from.x, from.y)(chart);
            await dragAction(from, to)(chart);

            await compare();
        });
    });

    describe('flipped axes', () => {
        it('should zoom on the flipped axis', async () => {
            await prepareHorizontalBarChart({ axes: 'x' });
            await scrollAction(cx, cy, -1)(chart);
            await compare();
        });

        it('should zoom to minimum visible items', async () => {
            await prepareHorizontalBarChart({ axes: 'x', minVisibleItems: 3, scrollingStep: 0.1 });
            await scrollAction(cx, cy, -1)(chart);
            await scrollAction(cx, cy, -1)(chart);
            await scrollAction(cx, cy, -1)(chart);
            await scrollAction(cx, cy, -1)(chart);
            await scrollAction(cx, cy, -1)(chart);
            await scrollAction(cx, cy, -1)(chart);
            await scrollAction(cx, cy, -1)(chart);
            await scrollAction(cx, cy, -1)(chart);
            await scrollAction(cx, cy, -1)(chart); // This is the limit
            await scrollAction(cx, cy, -1)(chart);
            await compare();
        });

        it('should aggregate the zoomed window at the reversed end of the data domain', async () => {
            const options: AgCartesianChartOptions = {
                data: Array.from({ length: 300 }, (_, i) => ({ x: i, y: (i * 7) % 100 })),
                series: [{ type: 'scatter', xKey: 'x', yKey: 'y', maxRenderedItems: 200 }],
                axes: {
                    x: { type: 'number', position: 'bottom', reverse: true },
                    y: { type: 'number', position: 'left' },
                },
                zoom: { enabled: true, axes: 'x' },
                initialState: { zoom: { ratioX: { start: 0.2, end: 0.4 } } },
                legend: { enabled: false },
            };
            chart = await createEnterpriseChart(options);

            const xValues = getAggregatedMarkerXValues(chart);

            expect(xValues.length).toBeGreaterThan(0);
            // On a reversed axis the 0.2-0.4 zoom ratio addresses the HIGH end of the data domain;
            // a window derived from the unreversed domain would mirror it onto the low end.
            expect(Math.min(...xValues)).toBeGreaterThan(150);
            expect(Math.max(...xValues)).toBeLessThan(270);
        });

        it('should draw styled bubbles at their re-aggregated size when zooming into individual markers', async () => {
            chart = await createEnterpriseChart({
                data: Array.from({ length: 600 }, (_, i) => ({ x: (i * 37) % 211, y: (i * 53) % 97, s: 1 + (i % 7) })),
                series: [
                    {
                        type: 'bubble',
                        xKey: 'x',
                        yKey: 'y',
                        sizeKey: 's',
                        sizeDomain: [0, 8],
                        maxRenderedItems: 80,
                        labelKey: 's',
                        itemStyler: () => ({ stroke: 'red' }),
                        label: { enabled: true },
                    },
                ],
                zoom: { enabled: true },
                legend: { enabled: false },
            });
            const sizesAtFullView = getSeriesNodeData<{ point: { size: number } }>(chart).map((d) => d.point.size);

            await clickAction(CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2)(chart);
            for (let i = 0; i < 12; i++) {
                await scrollAction(CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2, -1)(chart);
            }
            await hoverAction(1, 1)(chart);
            await waitForChartStability(chart);

            type BubbleMarker = Shape<{ point: { size: number } }> & { readonly size: number };
            const markers = getSeriesSelectionNodes<BubbleMarker>(chart, 'datumSelection');
            expect(markers.map((m) => m.size)).not.toEqual(sizesAtFullView);
            for (const marker of markers) {
                expect(marker.size).toBe(marker.datum?.point.size);
            }
        });
    });

    describe('twoFingers', () => {
        beforeEach(async () => {
            await prepareChart({ axes: 'y', enableSelecting: true });
            await twoFingerStart(1, cx - 50, cy - 50, 2, cx + 50, cy + 50)(chart);
            await twoFingerMove(1, cx - 150, cy - 150, 2, cx + 150, cy + 150)(chart);
            await twoFingerEnd(1, cx - 150, cy - 150, 2, cx + 150, cy + 150)(chart);
        });

        it('init zoomed in', async () => {
            await compare('two-fingers-init');
        });

        it('zoom back out', async () => {
            await twoFingerStart(3, cx - 100, cy - 100, 4, cx + 100, cy + 100)(chart);
            await twoFingerMove(3, cx - 50, cy - 50, 4, cx + 50, cy + 50)(chart);
            await twoFingerEnd(3, cx - 50, cy - 50, 4, cx + 50, cy + 50)(chart);
            await compare();
        });

        it('zoom out clipped', async () => {
            await twoFingerStart(3, cx - 250, cy - 250, 4, cx + 250, cy + 250)(chart);
            await twoFingerMove(3, cx - 10, cy - 10, 4, cx + 10, cy + 10)(chart);
            await twoFingerEnd(3, cx - 10, cy - 10, 4, cx + 10, cy + 10)(chart);
            await compare('reset');
        });

        it('zoom and pan', async () => {
            await twoFingerStart(3, cx - 50, cy - 50, 4, cx + 50, cy + 50)(chart);
            await twoFingerMove(3, cx - 150, cy - 80, 4, cx, cy + 80)(chart);
            await twoFingerEnd(3, cx - 150, cy - 80, 4, cx, cy + 80)(chart);
            await compare();
        });

        it('x overlap', async () => {
            await twoFingerStart(3, cx - 5, cy - 50, 4, cx + 5, cy + 50)(chart);

            await twoFingerMove(3, cx - 100, cy - 50, 4, cx + 100, cy + 50)(chart);
            await compare('two-fingers-init'); // no change (clientX average unchanged)

            await twoFingerMove(3, cx + 20, cy - 50, 4, cx + 100, cy + 50)(chart);
            await compare(); // pans left

            await twoFingerMove(3, cx + 20, cy - 65, 4, cx + 100, cy + 20)(chart);
            await compare(); // zoompans y axis
        });

        it('y overlap', async () => {
            await twoFingerStart(3, cx - 50, cy - 5, 4, cx + 50, cy + 5)(chart);
            await twoFingerMove(3, cx - 50, cy - 100, 4, cx + 50, cy + 100)(chart);
            await compare('two-fingers-init'); // no change (clientY average unchanged)

            await twoFingerMove(3, cx - 50, cy + 20, 4, cx + 50, cy + 100)(chart);
            await compare(); // pans down

            await twoFingerMove(3, cx - 150, cy + 20, 4, cx + 35, cy + 100)(chart);
            await compare(); // zoompans x axis
        });
    });

    describe('initialState', () => {
        it('should start with the given range', async () => {
            await prepareChart({}, { rangeX: { start: 3, end: 6 }, rangeY: { start: 30, end: 70 } });
            await compare();
        });

        it('should extend the range to the start', async () => {
            await prepareChart({}, { rangeX: { start: undefined, end: 6 } });
            await compare();
        });

        it('should extend the range to the end', async () => {
            await prepareChart({}, { rangeX: { start: 3, end: undefined } });
            await compare();
        });

        it('should handle ranges where the start value is not in the ordinal time axis', async () => {
            await prepareChart(
                {},
                { rangeX: { start: { __type: 'date', value: '2024-04-28' } } },
                ORDINAL_EXAMPLE_OPTIONS
            );
            await compare();
        });

        it('should handle ranges where the end value is not in the ordinal time axis', async () => {
            await prepareChart(
                {},
                { rangeX: { end: { __type: 'date', value: '2024-04-20' } } },
                ORDINAL_EXAMPLE_OPTIONS
            );
            await compare();
        });

        it('should handle ranges where neither value is in the ordinal time axis', async () => {
            await prepareChart(
                {},
                {
                    rangeX: {
                        start: { __type: 'date', value: '2024-04-20' },
                        end: { __type: 'date', value: '2024-04-28' },
                    },
                },
                ORDINAL_EXAMPLE_OPTIONS
            );
            await compare();
        });

        it('should handle numbers on time axes without crashing', async () => {
            await prepareChart({}, { rangeX: { start: 0.2, end: 0.8 } }, TIME_EXAMPLE_OPTIONS);
            await waitForChartStability(chart);
        });

        it('should start with the given ratioX', async () => {
            await prepareChart({}, { ratioX: { start: 0.2, end: 0.8 } });
            await compare();
        });

        it('should start with the given ratioX and ratioY', async () => {
            await prepareChart({}, { ratioX: { start: 0.2, end: 0.8 }, ratioY: { start: 0.3, end: 0.7 } });
            await compare();
        });

        it('should start with the given ratioX for bar series', async () => {
            await prepareChart(
                {},
                { ratioX: { start: 0.2, end: 0.8 } },
                { ...ORDINAL_EXAMPLE_OPTIONS, zoom: { enabled: true } }
            );
            await compare();
        });

        it('should start with the given ratioX for area series', async () => {
            await prepareChart(
                {},
                { ratioX: { start: 0.2, end: 0.8 } },
                {
                    ...EXAMPLE_OPTIONS,
                    series: [{ type: 'area', xKey: 'x', yKey: 'y' }],
                }
            );
            await compare();
        });
    });

    describe('listeners', () => {
        it('should fire series click listeners', async () => {
            let clickCount: number = 0;
            await prepareChart({}, undefined, { ...EXAMPLE_OPTIONS, listeners: { click: () => clickCount++ } });
            expect(clickCount).toBe(1);
            await scrollAction(cx, cy, -1)(chart);
            await clickAction(cx, cy)(chart);
            expect(clickCount).toBe(2);
        });

        it('should fire series dblclick listeners', async () => {
            let dblclickCount: number = 0;
            await prepareChart({}, undefined, {
                ...EXAMPLE_OPTIONS,
                listeners: { doubleClick: () => dblclickCount++ },
            });
            await scrollAction(cx, cy, -1)(chart);
            await doubleClickAction(cx, cy)(chart);
            expect(dblclickCount).toBe(1);
        });

        it('should not zoom out when double clicking a node', async () => {
            await prepareChart();
            await scrollAction(cx, cy, -1)(chart);
            await doubleClickAction(148, 154)(chart); // this is the position of the 1st visible node
            await compare(); // this should be a zoomed-in snapshot
        });

        it('should not fire zoom listeners for a sub-tolerance zoom change', async () => {
            let zoomCount: number = 0;
            await prepareChart(
                {},
                { ratioX: { start: 0.25, end: 1 } },
                {
                    ...EXAMPLE_OPTIONS,
                    listeners: { zoom: () => zoomCount++ },
                }
            );
            await waitForChartStability(chart);
            const baseline = zoomCount;
            const saved = chart.getState();

            await chart.setState({ ...saved, zoom: { ratioX: { start: 0.25 + 1e-15, end: 1 } } });
            await waitForChartStability(chart);
            expect(zoomCount).toBe(baseline);

            await chart.setState({ ...saved, zoom: { ratioX: { start: 0.5, end: 1 } } });
            await waitForChartStability(chart);
            expect(zoomCount).toBe(baseline + 1);
        });
    });

    describe('data changes during zoom', () => {
        it('should update the data and zoom as expected', async () => {
            const data = [
                { x: { id: 0, value: 'a', toString: () => 'a' }, y: 50 },
                { x: { id: 1, value: 'b', toString: () => 'b' }, y: 30 },
                { x: { id: 2, value: 'c', toString: () => 'c' }, y: 10 },
                { x: { id: 3, value: 'd', toString: () => 'd' }, y: 30 },
                { x: { id: 4, value: 'e', toString: () => 'e' }, y: 50 },
            ];
            const options: AgCartesianChartOptions = {
                ...EXAMPLE_OPTIONS,
                animation: { enabled: false },
                data,
            };
            await prepareChart(undefined, undefined, options);
            await scrollAction(cx, cy, -1)(chart);
            await chart.updateDelta({
                data: data.map((d) => ({ x: { ...d.x }, y: d.y + 10 })),
            });
            // Chart should not be blank
            await compare();
        });

        it('CRT-1117 should reset zoom on an axis whose scale type changes', async () => {
            const boxPlotOptions: AgChartOptions = {
                data: [
                    { department: 'Sales', min: 1052, q1: 4465, median: 5765, q3: 8834, max: 14852 },
                    { department: 'R&D', min: 1009, q1: 2741, median: 4377, q3: 7725, max: 14814 },
                    { department: 'HR', min: 1555, q1: 2696, median: 4071, q3: 9756, max: 19717 },
                ],
                series: [
                    {
                        type: 'box-plot',
                        xKey: 'department',
                        minKey: 'min',
                        q1Key: 'q1',
                        medianKey: 'median',
                        q3Key: 'q3',
                        maxKey: 'max',
                    },
                ],
                zoom: { enabled: true, scrollingStep: 0.1 },
            };
            await prepareChart(undefined, { ratioX: { start: 0.1, end: 1 } }, boxPlotOptions, false);
            await waitForChartStability(chart);

            await chart.update({
                ...boxPlotOptions,
                data: Array.from({ length: 200 }, (_, i) => ({ age: 17 + (i % 17) })),
                series: [{ type: 'histogram', xKey: 'age' }],
                axes: {
                    x: { type: 'number' },
                    y: { type: 'number' },
                },
            } as AgChartOptions);
            await waitForChartStability(chart);

            const xZoom = chart.getState().zoom?.ratioX;
            expect(xZoom).toEqual({ start: 0, end: 1 });
        });

        it('CRT-1117 should not collapse x zoom via preserveDomain when only x axis type changes', async () => {
            const boxPlotOptions: AgChartOptions = {
                data: [
                    { department: 'Sales', min: 1052, q1: 4465, median: 5765, q3: 8834, max: 14852 },
                    { department: 'R&D', min: 1009, q1: 2741, median: 4377, q3: 7725, max: 14814 },
                    { department: 'HR', min: 1555, q1: 2696, median: 4071, q3: 9756, max: 19717 },
                ],
                series: [
                    {
                        type: 'box-plot',
                        xKey: 'department',
                        minKey: 'min',
                        q1Key: 'q1',
                        medianKey: 'median',
                        q3Key: 'q3',
                        maxKey: 'max',
                    },
                ],
                zoom: { enabled: true, scrollingStep: 0.1 },
            };
            await prepareChart(
                undefined,
                { ratioX: { start: 0.1, end: 1 }, ratioY: { start: 0, end: 0.5 } },
                boxPlotOptions,
                false
            );
            await waitForChartStability(chart);

            await chart.update({
                ...boxPlotOptions,
                data: Array.from({ length: 200 }, (_, i) => ({ age: 17 + (i % 17) })),
                series: [{ type: 'histogram', xKey: 'age' }],
                axes: {
                    x: { type: 'number' },
                    y: { type: 'number' },
                },
            } as AgChartOptions);
            await waitForChartStability(chart);

            const { ratioX, ratioY } = chart.getState().zoom ?? {};
            expect(ratioX).toEqual({ start: 0, end: 1 });
            expect(ratioY).toEqual({ start: 0, end: 0.5 });
        });
    });

    describe('preserveDomain on discrete time axes', () => {
        const day = 24 * 60 * 60 * 1000;
        const unitTimeOptions = (): AgChartOptions => ({
            data: Array.from({ length: 10 }, (_, i) => ({ date: new Date(Date.UTC(2024, 0, 1) + i * day), value: i })),
            series: [{ type: 'line', xKey: 'date', yKey: 'value' }],
            axes: { x: { type: 'unit-time' }, y: { type: 'number' } },
            zoom: { enabled: true, onDataChange: { strategy: 'preserveDomain' } },
        });

        it('keeps a fractional window across a data update that leaves the domain unchanged', async () => {
            const options = unitTimeOptions();
            await prepareChart(undefined, { ratioX: { start: 0.23, end: 0.77 } }, options, false);
            await waitForChartStability(chart);

            await chart.update({
                ...options,
                data: options.data!.map((d: any) => ({ ...d, value: d.value + 1 })),
            } as AgChartOptions);
            await waitForChartStability(chart);

            const { start, end } = chart.getState().zoom?.ratioX ?? {};
            expect(start).toBeCloseTo(0.23, 3);
            expect(end).toBeCloseTo(0.77, 3);
        });
    });

    describe('autoScaling', () => {
        it('should auto scale the y axis on a continuous x axis', async () => {
            const options: AgCartesianChartOptions = {
                ...EXAMPLE_OPTIONS,
                zoom: {
                    autoScaling: { enabled: true },
                    axes: 'x',
                    anchorPointX: 'middle',
                },
                animation: { enabled: false },
                axes: {
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
            };
            await prepareChart(undefined, undefined, options);
            await scrollAction(cx, cy, -2)(chart);

            await compare();
        });

        it('should auto scale the y axis on a category x axis', async () => {
            const options: AgCartesianChartOptions = {
                ...EXAMPLE_OPTIONS,
                zoom: {
                    autoScaling: { enabled: true },
                    axes: 'x',
                    anchorPointX: 'middle',
                },
                animation: { enabled: false },
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
            };
            await prepareChart(undefined, undefined, options);
            await scrollAction(cx, cy, -2)(chart);

            await compare();
        });
    });

    describe('AG-16394 reset to initialState', () => {
        const resetZoomState = {
            rangeX: {
                end: { __type: 'date', value: '2022-06-30T23:00:00.000Z' },
                // FIXME: rangeX.start behaves differently in Node.js (not reproducible in Chrome).
                // start: { __type: 'date', value: '2021-01-01T00:00:00.000Z' },
            },
            rangeY: {
                start: 0,
                end: 193931.85,
            },
            ratioX: {
                start: 0.8000000000000002,
                end: 1,
            },
            ratioY: {
                start: 0,
                end: 0.9696592500000001,
            },
            autoScaledAxes: ['y'],
        } as const satisfies DeepReadonly<AgChartState['zoom']>;

        beforeEach(async () => {
            const initialState: AgInitialStateZoomOptions = {
                rangeX: {
                    start: {
                        __type: 'date',
                        value: new Date('2021-01-01').getTime(),
                    },
                },
            };
            const baseOptions: AgCartesianChartOptions = {
                data: [
                    { date: new Date(2015, 0, 1), Cost: 103268 },
                    { date: new Date(2015, 6, 1), Cost: 107487 },
                    { date: new Date(2016, 0, 1), Cost: 107297 },
                    { date: new Date(2016, 6, 1), Cost: 152988 },
                    { date: new Date(2017, 0, 1), Cost: 129825 },
                    { date: new Date(2017, 6, 1), Cost: 118553 },
                    { date: new Date(2018, 0, 1), Cost: 150835 },
                    { date: new Date(2018, 6, 1), Cost: 116414 },
                    { date: new Date(2019, 0, 1), Cost: 102183 },
                    { date: new Date(2019, 6, 1), Cost: 172169 },
                    { date: new Date(2020, 0, 1), Cost: 195021 },
                    { date: new Date(2020, 6, 1), Cost: 176255 },
                    { date: new Date(2021, 0, 1), Cost: 118050 },
                    { date: new Date(2021, 6, 1), Cost: 109300 },
                    { date: new Date(2022, 0, 1), Cost: 107878 },
                    { date: new Date(2022, 6, 1), Cost: 184697 },
                ],
                series: [
                    {
                        type: 'area',
                        xKey: 'date',
                        yKey: 'Cost',
                    },
                ],
                axes: {
                    x: {
                        type: 'unit-time',
                        position: 'bottom',
                    },
                },
                zoom: {
                    enabled: true,
                },
            };
            await prepareChart(undefined, initialState, baseOptions);
        });

        it('dblclick', async () => {
            let state: AgChartState;

            state = chart.getState();
            expect(state.zoom).toMatchObject(resetZoomState);

            await scrollAction(cx, cy, -2)(chart);
            await waitForChartStability(chart);
            state = chart.getState();
            expect(state.zoom).not.toMatchObject(resetZoomState);

            await doubleClickAction(cx, cy)(chart);
            await waitForChartStability(chart);
            state = chart.getState();
            expect(state.zoom).toMatchObject(resetZoomState);
        });
    });

    describe('navigator-minichart-sync', () => {
        type TDatum = { date: Date; price: number };

        function createSeededRng(seed: number) {
            let state = seed;
            return () => {
                state = (state * 1664525 + 1013904223) % 0xffffffff;
                return state / 0xffffffff;
            };
        }

        function getData(): TDatum[] {
            const startDate = new Date('2024-01-01');
            const data = [];
            const rand = createSeededRng(12345);

            for (let i = 0; i < 30; i++) {
                const date = new Date(startDate);
                date.setDate(startDate.getDate() + i);
                data.push({
                    date,
                    price: 100 + Math.sin(i / 5) * 20 + rand() * 10,
                });
            }

            return data;
        }

        function minichartOptions(
            initialState: NonNullable<AgChartOptions['initialState']>['zoom'],
            myOptions: AgCartesianChartOptions<TDatum>
        ): AgCartesianChartOptions<TDatum> {
            return {
                data: getData(),
                series: [{ type: 'line', xKey: 'date', yKey: 'price', marker: { enabled: true } }],
                axes: {
                    x: {
                        type: 'time',
                        position: 'bottom',
                        nice: false,
                    },
                    y: {
                        type: 'number',
                        position: 'left',
                        title: { text: 'Price' },
                        min: 80,
                        max: 130,
                    },
                },
                ...myOptions,
                initialState: { zoom: initialState },
            };
        }

        it('should stay in sync with series-area', async () => {
            chart = await createEnterpriseChart(
                minichartOptions(
                    { ratioX: { start: 0, end: 0.25 } },
                    {
                        zoom: {
                            enabled: true,
                            autoScaling: {
                                enabled: false,
                            },
                            onDataChange: {
                                strategy: 'preserveRatios',
                            },
                        },
                        navigator: {
                            enabled: true,
                            miniChart: {
                                enabled: true,
                            },
                        },
                    }
                )
            );
            await compare();

            await chart.updateDelta({ data: getData().slice(4) });
            await compare();
        });

        describe('AG-8627 TC10', () => {
            it('should clamp navigator handles when removing from start', async () => {
                chart = await createEnterpriseChart(
                    minichartOptions(
                        { ratioX: { start: 0, end: 0.25 } },
                        {
                            zoom: {
                                enabled: true,
                                minVisibleItems: 0,
                                autoScaling: {
                                    enabled: false,
                                },
                                onDataChange: {
                                    strategy: 'preserveDomain',
                                },
                            },
                            navigator: {
                                enabled: true,
                                miniChart: {
                                    enabled: true,
                                },
                                minHandle: {
                                    fill: 'yellow',
                                },
                                maxHandle: {
                                    fill: 'cyan',
                                },
                            },
                        }
                    )
                );
                await compare();

                await chart.updateDelta({ data: getData().slice(10) });
                await compare();
            });

            it('should clamp navigator handles when removing from end', async () => {
                chart = await createEnterpriseChart(
                    minichartOptions(
                        { ratioX: { start: 0.75, end: 1 } },
                        {
                            zoom: {
                                enabled: true,
                                minVisibleItems: 0,
                                autoScaling: {
                                    enabled: false,
                                },
                                onDataChange: {
                                    strategy: 'preserveDomain',
                                },
                            },
                            navigator: {
                                enabled: true,
                                miniChart: {
                                    enabled: true,
                                },
                                minHandle: {
                                    fill: 'yellow',
                                },
                                maxHandle: {
                                    fill: 'cyan',
                                },
                            },
                        }
                    )
                );
                await compare();

                await chart.updateDelta({ data: getData().slice(0, -10) });
                await compare();
            });

            it('should keep minVisibleItems 2 when removing from start', async () => {
                chart = await createEnterpriseChart(
                    minichartOptions(
                        { ratioX: { start: 0, end: 0.25 } },
                        {
                            zoom: {
                                enabled: true,
                                minVisibleItems: 2,
                                autoScaling: {
                                    enabled: false,
                                },
                                onDataChange: {
                                    strategy: 'preserveDomain',
                                },
                            },
                            navigator: {
                                enabled: true,
                                miniChart: {
                                    enabled: true,
                                },
                                minHandle: {
                                    fill: 'yellow',
                                },
                                maxHandle: {
                                    fill: 'cyan',
                                },
                            },
                        }
                    )
                );
                await chart.updateDelta({ data: getData().slice(10) });
                await compare();
            });

            it('should keep minVisibleItems 2 when removing from end', async () => {
                chart = await createEnterpriseChart(
                    minichartOptions(
                        { ratioX: { start: 0.75, end: 1 } },
                        {
                            zoom: {
                                enabled: true,
                                minVisibleItems: 2,
                                autoScaling: {
                                    enabled: true,
                                },
                                onDataChange: {
                                    strategy: 'preserveDomain',
                                },
                            },
                            navigator: {
                                enabled: true,
                                miniChart: {
                                    enabled: true,
                                },
                                minHandle: {
                                    fill: 'yellow',
                                },
                                maxHandle: {
                                    fill: 'cyan',
                                },
                            },
                        }
                    )
                );
                await chart.updateDelta({ data: getData().slice(0, -10) });
                await compare();
            });
        });
    });

    // Scrolling the mousewheel on an axis area should zoom and call preventDefault; non-cancelable wheel
    // events (trackpad inertia) should be ignored on axes.
    describe('CRT-1042/1050 axis wheel zoom', () => {
        it('should zoom the y-axis via wheel scroll and call preventDefault (CRT-1042)', async () => {
            await prepareChart({
                enabled: true,
                axes: 'xy',
                enableAxisScrolling: true,
                scrollingStep: 0.5,
                minVisibleItems: 1,
            });

            const stateBefore = chart.getState().zoom;
            const target = findChartTarget(deproxy(chart), 30, cy);
            const event = wheelEvent(target, { deltaX: 0, deltaY: -100, deltaMode: WheelDeltaMode.Pixels });
            const preventDefaultSpy = vi.spyOn(event, 'preventDefault');
            dispatchEvent(target, event);
            await delay(50);
            await waitForChartStability(chart);
            const stateAfter = chart.getState().zoom;

            expect(stateAfter!.ratioY).not.toEqual(stateBefore?.ratioY);
            expect(preventDefaultSpy).toHaveBeenCalled();
            await compare();
        });

        it('should zoom the x-axis via wheel scroll and call preventDefault (CRT-1042)', async () => {
            await prepareChart({
                enabled: true,
                axes: 'xy',
                enableAxisScrolling: true,
                scrollingStep: 0.5,
                minVisibleItems: 1,
            });

            const stateBefore = chart.getState().zoom;
            const target = findChartTarget(deproxy(chart), cx, cy * 2 - 30);
            const event = wheelEvent(target, { deltaX: 0, deltaY: -100, deltaMode: WheelDeltaMode.Pixels });
            const preventDefaultSpy = vi.spyOn(event, 'preventDefault');
            dispatchEvent(target, event);
            await delay(50);
            await waitForChartStability(chart);
            const stateAfter = chart.getState().zoom;

            expect(stateAfter!.ratioX).not.toEqual(stateBefore?.ratioX);
            expect(preventDefaultSpy).toHaveBeenCalled();
            await compare();
        });

        it('should ignore non-cancelable wheel events on axes (CRT-1050)', async () => {
            await prepareChart({
                enabled: true,
                axes: 'xy',
                enableAxisScrolling: true,
                scrollingStep: 0.5,
                minVisibleItems: 1,
            });

            const stateBefore = chart.getState().zoom;
            const target = findChartTarget(deproxy(chart), 30, cy);
            const event = wheelEvent(target, {
                deltaX: 0,
                deltaY: -100,
                deltaMode: WheelDeltaMode.Pixels,
                cancelable: false,
            });
            const preventDefaultSpy = vi.spyOn(event, 'preventDefault');
            dispatchEvent(target, event);
            await delay(50);
            await waitForChartStability(chart);

            const stateAfter = chart.getState().zoom;
            expect(stateAfter).toEqual(stateBefore);
            expect(preventDefaultSpy).not.toHaveBeenCalled();
        });
    });

    describe('bigint axis domains (AG-16608)', () => {
        // Out-of-safe-range y-values: zoom and state round-trips must flow bigint domains without error.
        const BIG = 9_007_199_254_740_993n; // Number.MAX_SAFE_INTEGER + 2
        const BIGINT_EXAMPLE_OPTIONS: AgChartOptions = {
            data: [
                { x: 0, y: BIG },
                { x: 1, y: BIG * 3n },
                { x: 2, y: BIG * 2n },
                { x: 3, y: BIG * 4n },
            ],
            series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            axes: {
                x: { type: 'number', position: 'bottom' },
                y: { type: 'number', position: 'left' },
            },
            zoom: { enabled: true, axes: 'xy' },
        };

        it('should scroll-zoom a bigint-axis chart without error', async () => {
            await prepareChart(undefined, undefined, BIGINT_EXAMPLE_OPTIONS);
            await scrollAction(cx, cy, -1)(chart);
            await waitForChartStability(chart);

            expect(chart.getState().zoom).toBeDefined();
        });

        it('should round-trip getState/setState on a bigint-axis chart', async () => {
            await prepareChart(undefined, { ratioX: { start: 0.2, end: 0.6 } }, BIGINT_EXAMPLE_OPTIONS, false);
            await waitForChartStability(chart);

            const saved = chart.getState();
            await chart.setState(saved);
            await waitForChartStability(chart);

            // The bigint-derived zoom range must survive the encode/decode round-trip exactly (the float
            // ratio can drift by 1 ULP, which is pre-existing and unrelated to bigint).
            expect(chart.getState().zoom?.rangeY).toEqual(saved.zoom?.rangeY);
        });

        // The same zoom range endpoints supplied as `number` and as `bigint` must produce the
        // same zoom state.
        it('should produce the same zoom for bigint and number rangeX endpoints', async () => {
            // Explicit number axes: on the default category x-axis a bigint is a type-distinct
            // category key, which is out of scope for the continuous-axis range widening.
            const numberAxesOptions: AgChartOptions = {
                ...EXAMPLE_OPTIONS,
                axes: {
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
            };

            await prepareChart(undefined, { rangeX: { start: 3, end: 6 } }, numberAxesOptions, false);
            await waitForChartStability(chart);
            const numberZoom = chart.getState().zoom;
            chart.destroy();

            // Provided state must be pre-encoded (the memento contract), so bigint endpoints arrive in
            // the `{ __type: 'bigint' }` form and decode back to bigints before the zoom range applies.
            const encodedBigint = (value: string) => ({ __type: 'bigint', value }) as never;
            await prepareChart(
                undefined,
                { rangeX: { start: encodedBigint('3'), end: encodedBigint('6') } },
                numberAxesOptions,
                false
            );
            await waitForChartStability(chart);
            const bigintZoom = chart.getState().zoom;

            // A working rangeX yields a strict sub-range zoom; guard against both variants silently
            // falling back to the full [0, 1] range.
            expect(numberZoom?.ratioX).toBeDefined();
            expect(numberZoom?.ratioX).not.toEqual({ start: 0, end: 1 });
            expect(bigintZoom).toEqual(numberZoom);
        });

        it('should preserve the domain across a data update on a bigint axis without error', async () => {
            // The zoomOnDataChange preserveDomain interpolation must narrow a bigint domain to
            // Number without reporting "Unexpected range types".
            await prepareChart(
                { onDataChange: { strategy: 'preserveDomain' } },
                { ratioX: { start: 0.2, end: 0.6 } },
                BIGINT_EXAMPLE_OPTIONS,
                false
            );
            await waitForChartStability(chart);

            await chart.updateDelta({ data: [...BIGINT_EXAMPLE_OPTIONS.data!, { x: 4, y: BIG * 5n }] });
            await waitForChartStability(chart);

            expect(chart.getState().zoom?.ratioX).toBeDefined();
        });

        it('should serialize bigint zoom state', async () => {
            await prepareChart(
                undefined,
                { rangeX: { start: { __type: 'bigint', value: '9007199254740994' } } },
                {
                    data: [
                        { x: 9007199254740990n, y: 1 },
                        { x: 9007199254740992n, y: 2 },
                        { x: 9007199254740994n, y: 3 },
                        { x: 9007199254740996n, y: 4 },
                        { x: 9007199254740998n, y: 3 },
                    ],
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    axes: {
                        x: { type: 'number', position: 'bottom' },
                        y: { type: 'number', position: 'left' },
                    },
                    zoom: { enabled: true, axes: 'x' },
                },
                false
            );
            await waitForChartStability(chart);

            const state = chart.getState().zoom;
            expect(state).toMatchObject({
                rangeX: {
                    start: { __type: 'bigint', value: '9007199254740994' },
                    end: { __type: 'bigint', value: '9007199254740998' },
                },
            });
        });
    });

    describe('category axes', () => {
        it('should zoom on a category axis', async () => {
            await prepareChart(
                {},
                {
                    rangeX: {
                        start: { value: 'three', groupPercentage: 0 },
                        end: { value: 'five', groupPercentage: 0.6 },
                    },
                },
                CATEGORY_EXAMPLE_OPTIONS
            );
            await compare();
        });

        it('should report a sub-category groupPercentage when zoomed mid-band', async () => {
            await prepareChart(
                {},
                {
                    rangeX: {
                        start: { value: 'three', groupPercentage: 0.2 },
                        end: { value: 'five', groupPercentage: 0.6 },
                    },
                },
                CATEGORY_EXAMPLE_OPTIONS
            );
            await waitForChartStability(chart);

            const { rangeX } = chart.getState().zoom ?? {};
            const start = rangeX?.start as { value: string; groupPercentage: number } | undefined;
            const end = rangeX?.end as { value: string; groupPercentage: number } | undefined;

            expect(start).toBeDefined();
            expect(start!.value).toBe('three');
            expect(start!.groupPercentage).toBeCloseTo(0.2);

            expect(end).toBeDefined();
            expect(end!.value).toBe('five');
            expect(end!.groupPercentage).toBeCloseTo(0.6);
        });
    });

    describe('CRT-1193 legend hover during a series-area drag', () => {
        const activeChange = vi.fn();

        const LEGEND_EXAMPLE_OPTIONS: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            data: [
                { x: 0, y: 0, y2: 10 },
                { x: 1, y: 50, y2: 20 },
                { x: 2, y: 25, y2: 30 },
                { x: 3, y: 75, y2: 40 },
                { x: 4, y: 50, y2: 50 },
                { x: 5, y: 25, y2: 60 },
                { x: 6, y: 50, y2: 70 },
                { x: 7, y: 75, y2: 80 },
            ],
            series: [
                { id: 'series-y', type: 'line', xKey: 'x', yKey: 'y', yName: 'Series Y' },
                { id: 'series-y2', type: 'line', xKey: 'x', yKey: 'y2', yName: 'Series Y2' },
            ],
            // Shows the legend item tooltip on every hover, so a hover the legend acts on is visible.
            legend: { enabled: true, item: { tooltip: { visible: 'always' } } },
            listeners: { activeChange },
        } as AgChartOptions;

        beforeEach(async () => {
            await prepareChart({ axes: 'x', enableSelecting: true }, undefined, LEGEND_EXAMPLE_OPTIONS);
            await waitForChartStability(chart);
            activeChange.mockClear();
        });

        it('should highlight a hovered legend item when nothing is dragging', async () => {
            await hoverLegendItem(chart, 0);

            expect(isTooltipVisible(deproxy(chart))).toBe(true);
            expect(activeChange).toHaveBeenLastCalledWith(
                expect.objectContaining({
                    activeItem: expect.objectContaining({ type: 'legend', seriesId: 'series-y' }),
                })
            );
        });

        it('should not highlight a legend item hovered while a series-area drag is held', async () => {
            // Mouse down inside the series area, then two moves without a mouse up, which leaves the chart mid-drag.
            const { x, y, width, height } = getSeriesRect(chart);
            const from = { x: x + width * 0.25, y: y + height * 0.5 };
            const to = { x: x + width * 0.75, y: y + height * 0.5 };
            await mouseDownAction(from.x, from.y)(chart);
            await delay(500);
            await mouseMoveAction(from.x, from.y)(chart);
            await mouseMoveAction(to.x, to.y)(chart);
            activeChange.mockClear();

            await hoverLegendItem(chart, 1);

            expect(isTooltipVisible(deproxy(chart))).toBe(false);
            expect(activeChange).not.toHaveBeenCalled();

            await mouseUpAction(to.x, to.y)(chart);
        });
    });

    describe('range cross lines on band axes', () => {
        const WEEKS = Array.from({ length: 52 }, (_, i) => new Date(2019, 0, 7 + i * 7));
        const WINDOW = 0.17;

        async function prepareCrossLineChart(
            axisType: 'unit-time' | 'category',
            start: number,
            ranges: Array<[number, number]> = [[16, 25]]
        ) {
            const toKey = (date: Date) => (axisType === 'category' ? date.toISOString() : date);
            const options: AgCartesianChartOptions = {
                data: WEEKS.map((date, i) => ({ date: toKey(date), value: i % 7 })),
                series: [{ type: 'line', xKey: 'date', yKey: 'value' }],
                axes: {
                    x: {
                        type: axisType,
                        position: 'bottom',
                        crossLines: ranges.map(([from, to]) => ({
                            type: 'range' as const,
                            range: [toKey(WEEKS[from]), toKey(WEEKS[to])],
                            label: { text: 'Peak' },
                        })),
                    },
                    y: { type: 'number', position: 'left' },
                },
            };
            await prepareChart({ axes: 'x' }, { ratioX: { start, end: start + WINDOW } }, options, false);
            await waitForChartStability(chart);

            const instance = deproxy(chart);
            const [crossLine] = getCrossLinesPlugin(instance.axes.findById('x')!)!.getInstances();
            return { crossLine, seriesRect: instance.seriesRect! };
        }

        describe.each(['unit-time', 'category'] as const)('%s axis', (axisType) => {
            it('renders ranges clipped by both edges', async () => {
                await prepareCrossLineChart(axisType, 0.492, [
                    [16, 25],
                    [34, 40],
                ]);
                await compare();
            });

            it.each([
                ['left', 0.492],
                ['right', 0.14],
            ])('keeps a range clipped by the %s edge visible', async (_edge, start) => {
                const { crossLine, seriesRect } = await prepareCrossLineChart(axisType, start);

                expect(crossLine.rangeGroup.visible).toBe(true);
                expect(crossLine.labelGroup.visible).toBe(true);

                const [rangeNode] = crossLine.rangeGroup.children();
                const box = Transformable.toCanvas(rangeNode);
                expect(box.width).toBeGreaterThan(0);
                expect(box.x).toBeGreaterThanOrEqual(seriesRect.x);
                expect(box.x + box.width).toBeLessThanOrEqual(seriesRect.x + seriesRect.width);
            });

            it.each([
                ['left', 0.52],
                ['right', 0.125],
            ])('hides a range fully beyond the %s edge', async (_edge, start) => {
                const { crossLine } = await prepareCrossLineChart(axisType, start);

                expect(crossLine.rangeGroup.visible).toBe(false);
                expect(crossLine.labelGroup.visible).toBe(false);
            });
        });
    });

    describe('line cross line label fitting', () => {
        const LABEL = 'Quarterly revenue forecast review '.repeat(30).trim();

        async function renderedLabelText(ratioX: { start: number; end: number }) {
            const options: AgCartesianChartOptions = {
                data: Array.from({ length: 101 }, (_, i) => ({ x: i, y: i % 7 })),
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                axes: {
                    x: {
                        type: 'number',
                        position: 'bottom',
                        crossLines: [{ type: 'line', value: 50, label: { text: LABEL, placement: 'top' } }],
                    },
                    y: { type: 'number', position: 'left' },
                },
            };
            await prepareChart({ axes: 'x' }, { ratioX }, options, false);
            await waitForChartStability(chart);

            const [crossLine] = getCrossLinesPlugin(deproxy(chart).axes.findById('x')!)!.getInstances();
            const [label] = crossLine.labelGroup.children();
            expect(crossLine.labelGroup.visible).toBe(true);
            return String((label as TransformableText).text);
        }

        it('wraps the label the same when zoomed and panned off-centre', async () => {
            const full = await renderedLabelText({ start: 0, end: 1 });
            chart.destroy();
            const zoomed = await renderedLabelText({ start: 0.45, end: 0.65 });

            expect(full.includes('\n')).toBe(true);
            expect(zoomed).toBe(full);
        });
    });

    describe('cross line label reserveSpace', () => {
        const CROSS_LINES: Record<'line' | 'range', AgCartesianCrossLineOptions> = {
            line: { type: 'line', value: 50 },
            range: { type: 'range', range: [45, 55] },
        };

        async function seriesRectY(
            type: keyof typeof CROSS_LINES,
            reserveSpace: boolean | undefined,
            ratioX: { start: number; end: number }
        ) {
            const options: AgCartesianChartOptions = {
                data: Array.from({ length: 101 }, (_, i) => ({ x: i, y: i % 7 })),
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                axes: {
                    x: {
                        type: 'number',
                        position: 'bottom',
                        crossLines: [
                            { ...CROSS_LINES[type], label: { text: 'Target', placement: 'top', reserveSpace } },
                        ],
                    },
                    y: { type: 'number', position: 'left' },
                },
            };
            await prepareChart({ axes: 'x' }, { ratioX }, options, false);
            await waitForChartStability(chart);
            const { y } = getSeriesRect(chart);
            chart.destroy();
            return y;
        }

        it.each([
            ['line', true, true],
            ['range', true, true],
            ['line', undefined, false],
            ['range', undefined, false],
        ] as const)(
            '%s label with reserveSpace %s keeps its space out of view: %s',
            async (type, reserveSpace, keeps) => {
                const inView = await seriesRectY(type, reserveSpace, { start: 0, end: 1 });
                const outOfView = await seriesRectY(type, reserveSpace, { start: 0, end: 0.3 });

                expect(outOfView === inView).toBe(keeps);
            }
        );
    });

    describe('keyboard navigation panning', () => {
        it('pans up to a focused datum above the viewport when autoScaling is disabled', async () => {
            const options: AgCartesianChartOptions = {
                data: Array.from({ length: 2000 }, (_v, index) => ({ x: index, y: index % 10 })),
                animation: { enabled: false },
                zoom: { enabled: true, axes: 'x', autoScaling: { enabled: false } },
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                initialState: {
                    zoom: { ratioX: { start: 0, end: 0.005 }, ratioY: { start: 0, end: 0.25 } },
                },
            };
            chart = await createEnterpriseChart(options);

            // Datums 0 to 2 are in the viewport, datum 3 (y = 3) is above its top edge.
            await tabIntoChart(chart);
            for (let i = 0; i < 3; i++) {
                await pressKey(chart, 'ArrowRight');
            }

            const { start = Number.NaN, end = Number.NaN } = chart.getState().zoom?.ratioY ?? {};
            expect(start).toBeGreaterThan(0);
            expect(end).toBeGreaterThan(0.25);
            expect(end - start).toBeCloseTo(0.25, 10);
        });

        it('fires the zoom event after activeChange when panning a map to the focused shape', async () => {
            const square = (lon: number, lat: number) => [
                [
                    [lon, lat],
                    [lon + 1, lat],
                    [lon + 1, lat + 1],
                    [lon, lat + 1],
                    [lon, lat],
                ],
            ];
            const events: string[] = [];
            chart = await createEnterpriseChart({
                animation: { enabled: false },
                data: [{ name: 'a' }, { name: 'b' }],
                topology: {
                    type: 'FeatureCollection',
                    features: ['a', 'b'].map((name, index) => ({
                        type: 'Feature',
                        properties: { name },
                        geometry: { type: 'Polygon', coordinates: square(index * 10, 0) },
                    })),
                },
                zoom: { enabled: true },
                initialState: { zoom: { ratioX: { start: 0, end: 0.2 }, ratioY: { start: 0, end: 1 } } },
                series: [{ type: 'map-shape', idKey: 'name' }],
                listeners: {
                    activeChange: () => events.push('activeChange'),
                    zoom: () => events.push('zoom'),
                },
            });

            await tabIntoChart(chart);
            events.length = 0;
            await pressKey(chart, 'ArrowRight');
            await waitForChartStability(chart);

            expect(events).toEqual(['activeChange', 'zoom']);
        });

        describe('AG-14101 ArrowDown into a series whose datum is outside the viewport', () => {
            function getBarCentre(seriesIndex: number, datumIndex: number) {
                const series = new Caster(deproxy(chart))
                    .accessProperty('series')
                    .accessProperty(`${seriesIndex}`)
                    .cast(_ModuleSupport.AbstractBarSeries).value;
                const node = series.getNodeData()?.find((datum) => datum.datumIndex === datumIndex) as
                    { x: number; y: number; width: number; height: number } | undefined;
                expect(node).toEqual(
                    expect.objectContaining({
                        x: expect.any(Number),
                        y: expect.any(Number),
                        width: expect.any(Number),
                        height: expect.any(Number),
                    })
                );
                return Transformable.toCanvasPoint(
                    series.contentGroup,
                    node!.x + node!.width / 2,
                    node!.y + node!.height / 2
                );
            }

            beforeEach(async () => {
                // Each series has 1,000 records, so the bar series only creates nodes inside the viewport. Series 'b'
                // is shifted 500 to the left of series 'a', so the same datum index is at a different x in each one.
                const options: AgCartesianChartOptions = {
                    animation: { enabled: false },
                    axes: {
                        x: { type: 'number', position: 'bottom', min: 0, max: 1500 },
                        y: { type: 'number', position: 'left' },
                    },
                    tooltip: { mode: 'shared' },
                    series: [
                        {
                            id: 'a',
                            type: 'bar',
                            xKey: 'x',
                            yKey: 'y1',
                            data: Array.from({ length: 1000 }, (_v, index) => ({
                                x: index + 500,
                                y1: 10 + (index % 7),
                            })),
                        },
                        {
                            id: 'b',
                            type: 'bar',
                            xKey: 'x',
                            yKey: 'y2',
                            data: Array.from({ length: 1000 }, (_v, index) => ({ x: index, y2: 5 + (index % 5) })),
                        },
                    ],
                    zoom: { enabled: true, axes: 'x' },
                    initialState: { zoom: { ratioX: { start: 0.3, end: 0.4 } } },
                };
                chart = await createEnterpriseChart(options);
            });

            it('pans to the datum with the same index in the other series', async () => {
                // Series 'a' datum 0 (x = 500) is in the viewport; series 'b' datum 0 (x = 0) is to its left.
                await tabIntoChart(chart);
                expect(focusIndicatorContainsCanvasPoint(chart, getBarCentre(0, 0))).toBe(true);
                // Tabbing in does not activate an item, so there is no `activeItem` to check yet.
                expect(getSwapChainText()).toBe('500; y1; 10; y2; 5');

                await pressKey(chart, 'ArrowDown');
                const { start = Number.NaN, end = Number.NaN } = chart.getState().zoom?.ratioX ?? {};
                expect(start).toBeLessThan(0.3);
                expect(end - start).toBeCloseTo(0.1, 10);
                expect(focusIndicatorContainsCanvasPoint(chart, getBarCentre(1, 0))).toBe(true);
                expect(chart.getState().active?.activeItem).toEqual({ type: 'series-node', seriesId: 'b', itemId: 0 });
                expect(getSwapChainText()).toBe('0; y2; 5');
            });
        });
    });
});
