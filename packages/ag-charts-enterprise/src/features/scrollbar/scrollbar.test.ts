import { afterEach, describe, expect, it, vi } from 'vitest';

import { AgCharts } from 'ag-charts-community';
import {
    type Chart,
    type ChartOrProxy,
    IMAGE_SNAPSHOT_DEFAULTS,
    clickAction,
    compareImageSnapshot,
    deproxy,
    extractImageData,
    getAxisLabelNodes,
    getAxisLabelTexts,
    getAxisLayoutState,
    getAxisTickLayouts,
    getSeriesRect,
    resizeChartContainer,
    scrollAction,
    setupMockCanvas,
    setupMockConsole,
    waitForChartStability,
} from 'ag-charts-community-test';
import { Transformable } from 'ag-charts-core';
import {
    CANVAS_HEIGHT,
    CANVAS_WIDTH,
    WheelDeltaMode,
    dispatchEvent,
    makeMockEvent,
    mouseEnterEvent,
} from 'ag-charts-test';
import type { AgCartesianAxisPosition, AgCartesianChartOptions } from 'ag-charts-types';

import {
    getAxisGrantedLabelWidth,
    getAxisLabelThickness,
    getScrollbarState,
    setScrollbarHovered,
} from '../../test/featureAccessors';
import { createEnterpriseChart, prepareEnterpriseTestOptions } from '../../test/utils';

const DATA = Array.from({ length: 12 }, (_, index) => ({
    x: index,
    y: 30 + Math.sin(index / 2) * 10,
    y2: 28 + Math.cos(index / 3) * 8,
}));

const TICK_SPACING_WIDE = 30;
const TICK_SIZE = 8;

const SCROLLBAR_PLACEMENT_BASE = {
    enabled: true,
    visible: 'always' as const,
};

function getZoomManager(chart: ChartOrProxy<any>) {
    const { zoomManager } = deproxy(chart).ctx;
    expect(zoomManager).toBeDefined();
    return zoomManager!;
}

type SnapshotResult = {
    imageData: Buffer;
    snapshot: ImageData;
};

type ChartRef = {
    current?: ChartOrProxy<any>;
};

type AxisCase = {
    position: AgCartesianAxisPosition;
    orientation: 'horizontal' | 'vertical';
    axisKey: 'x' | 'y';
    xPosition: AgCartesianAxisPosition;
    yPosition: AgCartesianAxisPosition;
};

const AXIS_CASES: AxisCase[] = [
    { position: 'top', orientation: 'horizontal', axisKey: 'x', xPosition: 'top', yPosition: 'left' },
    { position: 'bottom', orientation: 'horizontal', axisKey: 'x', xPosition: 'bottom', yPosition: 'left' },
    { position: 'left', orientation: 'vertical', axisKey: 'y', xPosition: 'bottom', yPosition: 'left' },
    { position: 'right', orientation: 'vertical', axisKey: 'y', xPosition: 'bottom', yPosition: 'right' },
];

const SCROLLBAR_SHARED = {
    enabled: true,
    placement: 'inner' as const,
    visible: 'always' as const,
    thickness: 12,
    spacing: 4,
    tickSpacing: TICK_SPACING_WIDE,
};

function buildScrollbarOptions(
    orientation: AxisCase['orientation'],
    position: AgCartesianAxisPosition,
    enabled: boolean
) {
    if (!enabled) {
        return {
            ...SCROLLBAR_SHARED,
            enabled: false,
            horizontal: { ...SCROLLBAR_SHARED, enabled: false },
            vertical: { ...SCROLLBAR_SHARED, enabled: false },
        };
    }

    return {
        ...SCROLLBAR_SHARED,
        horizontal:
            orientation === 'horizontal'
                ? { ...SCROLLBAR_SHARED, position: position as 'top' | 'bottom' }
                : { enabled: false },
        vertical:
            orientation === 'vertical'
                ? { ...SCROLLBAR_SHARED, position: position as 'left' | 'right' }
                : { enabled: false },
    };
}

function buildOptions(axisCase: AxisCase, scrollbarEnabled: boolean): AgCartesianChartOptions {
    const tickBase = { enabled: true, size: TICK_SIZE };

    return {
        data: DATA,
        series: [{ type: 'line', xKey: 'x', yKey: 'y', marker: { enabled: false } }],
        axes: {
            x: {
                type: 'number',
                position: axisCase.xPosition,
                tick: tickBase,
            },
            y: {
                type: 'number',
                position: axisCase.yPosition,
                tick: tickBase,
            },
        },
        scrollbar: buildScrollbarOptions(axisCase.orientation, axisCase.position, scrollbarEnabled),
        legend: { enabled: false },
    };
}

async function renderSnapshot(
    ctx: ReturnType<typeof setupMockCanvas>,
    options: AgCartesianChartOptions,
    chartRef: ChartRef
): Promise<SnapshotResult> {
    chartRef.current = await createEnterpriseChart(options);
    const snapshot = ctx.snapshot();
    const imageData = extractImageData(ctx);
    chartRef.current.destroy();
    chartRef.current = undefined;
    return { imageData, snapshot };
}

function destroyChartRef(chartRef: ChartRef) {
    if (chartRef.current) {
        chartRef.current.destroy();
        chartRef.current = undefined;
    }
}

describe('Axis Tick Spacing with Scrollbar', () => {
    setupMockConsole();

    const chartRef: ChartRef = {};
    const ctx = setupMockCanvas();

    afterEach(() => destroyChartRef(chartRef));

    for (const axisCase of AXIS_CASES) {
        describe(`${axisCase.position} axis`, () => {
            it('ignores tick spacing when scrollbar is disabled', async () => {
                const options = await renderSnapshot(ctx, buildOptions(axisCase, false), chartRef);
                expect(options.imageData).toMatchImageSnapshot({
                    ...IMAGE_SNAPSHOT_DEFAULTS,
                    customSnapshotIdentifier: `tick-spacing-${axisCase.position}-no-scrollbar`,
                });
            });

            it('applies tick spacing when scrollbar is enabled', async () => {
                const options = await renderSnapshot(ctx, buildOptions(axisCase, true), chartRef);
                expect(options.imageData).toMatchImageSnapshot({
                    ...IMAGE_SNAPSHOT_DEFAULTS,
                    customSnapshotIdentifier: `tick-spacing-${axisCase.position}-scrollbar-wide`,
                });
            });
        });
    }
});

type ScrollbarOrientation = 'horizontal' | 'vertical';
type ScrollbarScenario = {
    id: string;
    label: string;
    horizontal: {
        xAxes: Array<'top' | 'bottom'>;
        scrollbarPosition: 'top' | 'bottom';
    };
    vertical: {
        yAxes: Array<'left' | 'right'>;
        scrollbarPosition: 'left' | 'right';
    };
};

const SCROLLBAR_SCENARIOS: ScrollbarScenario[] = [
    {
        id: 'opposite-single-axis',
        label: 'opposite side with single axis',
        horizontal: { xAxes: ['bottom'], scrollbarPosition: 'top' },
        vertical: { yAxes: ['left'], scrollbarPosition: 'right' },
    },
    {
        id: 'same-side-single-axis',
        label: 'same side with single axis',
        horizontal: { xAxes: ['bottom'], scrollbarPosition: 'bottom' },
        vertical: { yAxes: ['left'], scrollbarPosition: 'left' },
    },
    {
        id: 'same-side-secondary-same-side',
        label: 'same side with secondary axis on same side',
        horizontal: { xAxes: ['bottom', 'bottom'], scrollbarPosition: 'bottom' },
        vertical: { yAxes: ['left', 'left'], scrollbarPosition: 'left' },
    },
    {
        id: 'opposite-secondary-opposite',
        label: 'opposite side with secondary axis on opposite side',
        horizontal: { xAxes: ['bottom', 'top'], scrollbarPosition: 'top' },
        vertical: { yAxes: ['left', 'right'], scrollbarPosition: 'right' },
    },
    {
        id: 'opposite-no-secondary-opposite',
        label: 'opposite side with secondary axis on same side',
        horizontal: { xAxes: ['bottom', 'bottom'], scrollbarPosition: 'top' },
        vertical: { yAxes: ['left', 'left'], scrollbarPosition: 'right' },
    },
];

function buildPlacementScrollbarOptions(
    orientation: ScrollbarOrientation,
    position: 'top' | 'bottom' | 'left' | 'right',
    placement?: 'inner' | 'outer'
) {
    const base = placement == null ? { ...SCROLLBAR_PLACEMENT_BASE } : { ...SCROLLBAR_PLACEMENT_BASE, placement };
    return {
        ...base,
        horizontal:
            orientation === 'horizontal' ? { ...base, position: position as 'top' | 'bottom' } : { enabled: false },
        vertical: orientation === 'vertical' ? { ...base, position: position as 'left' | 'right' } : { enabled: false },
    };
}

function buildPlacementOptions(
    orientation: ScrollbarOrientation,
    scenario: ScrollbarScenario,
    placement?: 'inner' | 'outer'
): AgCartesianChartOptions {
    const tickBase = { enabled: true, size: TICK_SIZE };
    const axes: Record<string, any> = {};
    const series: AgCartesianChartOptions['series'] = [];

    if (orientation === 'horizontal') {
        axes.xPrimary = { type: 'number', position: scenario.horizontal.xAxes[0], tick: tickBase };
        if (scenario.horizontal.xAxes[1] != null) {
            axes.xSecondary = { type: 'number', position: scenario.horizontal.xAxes[1], tick: tickBase };
        }
        axes.y = { type: 'number', position: 'left', tick: tickBase };

        series.push({
            type: 'line',
            xKey: 'x',
            yKey: 'y',
            xKeyAxis: 'xPrimary',
            yKeyAxis: 'y',
            marker: { enabled: false },
        });

        if (scenario.horizontal.xAxes[1] != null) {
            series.push({
                type: 'line',
                xKey: 'x',
                yKey: 'y2',
                xKeyAxis: 'xSecondary',
                yKeyAxis: 'y',
                marker: { enabled: false },
            });
        }
    } else {
        axes.x = { type: 'number', position: 'bottom', tick: tickBase };
        axes.yPrimary = { type: 'number', position: scenario.vertical.yAxes[0], tick: tickBase };
        if (scenario.vertical.yAxes[1] != null) {
            axes.ySecondary = { type: 'number', position: scenario.vertical.yAxes[1], tick: tickBase };
        }

        series.push({
            type: 'line',
            xKey: 'x',
            yKey: 'y',
            xKeyAxis: 'x',
            yKeyAxis: 'yPrimary',
            marker: { enabled: false },
        });

        if (scenario.vertical.yAxes[1] != null) {
            series.push({
                type: 'line',
                xKey: 'x',
                yKey: 'y2',
                xKeyAxis: 'x',
                yKeyAxis: 'ySecondary',
                marker: { enabled: false },
            });
        }
    }

    const position =
        orientation === 'horizontal' ? scenario.horizontal.scrollbarPosition : scenario.vertical.scrollbarPosition;

    return {
        data: DATA,
        series,
        axes,
        scrollbar: buildPlacementScrollbarOptions(orientation, position, placement),
        legend: { enabled: false },
    };
}

describe('Scrollbar Placement with Multiple Axes', () => {
    setupMockConsole();

    const chartRef: ChartRef = {};
    const ctx = setupMockCanvas();

    afterEach(() => destroyChartRef(chartRef));

    for (const scenario of SCROLLBAR_SCENARIOS) {
        describe(scenario.label, () => {
            for (const orientation of ['horizontal', 'vertical'] as const) {
                for (const placement of [undefined, 'inner'] as const) {
                    const placementSuffix = placement == null ? '' : `-${placement}`;
                    const label =
                        placement == null ? `${orientation} scrollbar` : `${orientation} scrollbar (${placement})`;
                    it(`renders ${label} on the correct side`, async () => {
                        const options = await renderSnapshot(
                            ctx,
                            buildPlacementOptions(orientation, scenario, placement),
                            chartRef
                        );
                        expect(options.imageData).toMatchImageSnapshot({
                            ...IMAGE_SNAPSHOT_DEFAULTS,
                            customSnapshotIdentifier: `scrollbar-position-${scenario.id}-${orientation}${placementSuffix}`,
                        });
                    });
                }
            }
        });
    }
});

// A scrollbar-only chart must count as having viewport support, otherwise chart.update()
// resets the zoom to full extent and auto-hides the scrollbar (span === 1).
describe('Scrollbar preserves zoom across chart.update', () => {
    setupMockConsole();
    setupMockCanvas();

    let proxy: ReturnType<typeof AgCharts.create> | undefined;
    afterEach(() => {
        proxy?.destroy();
        proxy = undefined;
    });

    function createOptions(verticalPosition: 'left' | 'right'): AgCartesianChartOptions {
        return {
            width: 400,
            height: 300,
            data: DATA,
            series: [{ type: 'line', xKey: 'x', yKey: 'y', marker: { enabled: false } }],
            axes: { x: { type: 'number' }, y: { type: 'number' } },
            scrollbar: { enabled: true, vertical: { position: verticalPosition } },
            initialState: { zoom: { ratioY: { start: 0.2, end: 0.75 } } },
        };
    }

    function getZoomY() {
        return deproxy(proxy!).ctx.chartState.getValue('zoom')?.y;
    }

    function getVerticalLayoutRect() {
        return getScrollbarState(proxy!, 'vertical').layoutRect;
    }

    it('keeps the vertical scrollbar when switching position from right to left', async () => {
        proxy = await createEnterpriseChart(createOptions('right'));
        expect(getZoomY()).toEqual({ min: 0.2, max: 0.75 });
        expect(getVerticalLayoutRect()).toBeDefined();

        await proxy.update(prepareEnterpriseTestOptions(createOptions('left')));
        await waitForChartStability(proxy);
        expect(getZoomY()).toEqual({ min: 0.2, max: 0.75 });
        expect(getVerticalLayoutRect()).toBeDefined();
    });

    it('keeps the zoom on an unrelated update', async () => {
        proxy = await createEnterpriseChart(createOptions('right'));

        await proxy.update(prepareEnterpriseTestOptions({ ...createOptions('right'), title: { text: 'changed' } }));
        await waitForChartStability(proxy);
        expect(getZoomY()).toEqual({ min: 0.2, max: 0.75 });
        expect(getVerticalLayoutRect()).toBeDefined();
    });
});

const BAR_DATA = [
    { category: 'A', value: 10 },
    { category: 'B', value: 20 },
    { category: 'C', value: 30 },
    { category: 'D', value: 15 },
    { category: 'E', value: 25 },
    { category: 'F', value: 35 },
    { category: 'G', value: 12 },
    { category: 'H', value: 28 },
];

describe('Scrollbar visibility on barWidth change', () => {
    setupMockConsole();

    const ctx = setupMockCanvas();
    let proxy: ReturnType<typeof AgCharts.create> | undefined;

    afterEach(() => {
        proxy?.destroy();
        proxy = undefined;
    });

    // getState().zoom is only populated when navigator/zoom modules are enabled, not for scrollbar-only
    // charts. Use deproxy() for zoom assertions (internal state reads for assertions are level 3 per testing guide).
    function getZoomX() {
        return deproxy(proxy!).ctx.chartState.getValue('zoom')?.x;
    }

    function createOptions(seriesOverrides?: Record<string, unknown>): AgCartesianChartOptions {
        return {
            width: 400,
            height: 300,
            data: BAR_DATA,
            series: [{ type: 'bar', xKey: 'category', yKey: 'value', ...seriesOverrides }],
            scrollbar: { enabled: true },
        };
    }

    // Changing barWidth at runtime should trigger the scrollbar when bars overflow.
    it('shows scrollbar after increasing barWidth beyond available space', async () => {
        const options = createOptions({ width: 10 });

        proxy = await createEnterpriseChart(options);

        expect(getZoomX()?.min).toBe(0);
        expect(getZoomX()?.max).toBe(1);

        // Increase barWidth so total required width exceeds the chart width.
        await proxy.update(
            prepareEnterpriseTestOptions({
                ...options,
                series: [{ type: 'bar', xKey: 'category', yKey: 'value', width: 80 }],
            })
        );
        await waitForChartStability(proxy);

        expect(getZoomX()?.max).toBeLessThan(1);

        await compareImageSnapshot(proxy, ctx, {
            ...IMAGE_SNAPSHOT_DEFAULTS,
            customSnapshotIdentifier: 'ag-17008-scrollbar-after-barwidth-increase',
        });
    });

    // Successive barWidth changes should each update the zoom correctly.
    it('updates zoom on each successive barWidth change', async () => {
        const options = createOptions();

        proxy = await createEnterpriseChart(options);

        // No fixed width → bars fit → no scrollbar.
        expect(getZoomX()?.max).toBe(1);

        // First change: set width=10 → still fits.
        await proxy.update(
            prepareEnterpriseTestOptions({
                ...options,
                series: [{ type: 'bar', xKey: 'category', yKey: 'value', width: 10 }],
            })
        );
        await waitForChartStability(proxy);
        expect(getZoomX()?.max).toBe(1);

        // Second change: set width=80 → overflows → scrollbar should appear.
        await proxy.update(
            prepareEnterpriseTestOptions({
                ...options,
                series: [{ type: 'bar', xKey: 'category', yKey: 'value', width: 80 }],
            })
        );
        await waitForChartStability(proxy);
        expect(getZoomX()?.max).toBeLessThan(1);

        await compareImageSnapshot(proxy, ctx, {
            ...IMAGE_SNAPSHOT_DEFAULTS,
            customSnapshotIdentifier: 'ag-17008-scrollbar-successive-barwidth-changes',
        });
    });

    // At full extent a scrollbar pan is a no-op; skipping the zoom update keeps the span at exactly 1 so
    // floating-point re-anchoring can't drop it below 1 and reveal the scrollbar.
    it('does not issue a zoom update when wheel-scrolling an axis already at its extent', async () => {
        const options: AgCartesianChartOptions = {
            width: 400,
            height: 300,
            data: BAR_DATA,
            series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
            scrollbar: { enabled: true },
            zoom: { enabled: false, enableScrolling: true },
        };

        proxy = await createEnterpriseChart(options);

        // Bars fit → full extent.
        expect(getZoomX()?.min).toBe(0);
        expect(getZoomX()?.max).toBe(1);

        const cx = CANVAS_WIDTH / 2;
        const cy = CANVAS_HEIGHT / 2;
        await clickAction(cx, cy)(proxy);

        const updateZoomSpy = vi.spyOn(getZoomManager(proxy), 'updateZoom');

        // Sustained horizontal scroll in one direction, then partially back — the reported gesture.
        await scrollAction(cx, cy, 0, 50, WheelDeltaMode.Pixels, 30)(proxy);
        await scrollAction(cx, cy, 0, 50, WheelDeltaMode.Pixels, 30)(proxy);
        await scrollAction(cx, cy, 0, 50, WheelDeltaMode.Pixels, -10)(proxy);
        await scrollAction(cx, cy, 0, 50, WheelDeltaMode.Pixels, 30)(proxy);
        await waitForChartStability(proxy);

        // No zoom update is issued at the extent, so no dirty span can reach the scrollbar.
        expect(updateZoomSpy).not.toHaveBeenCalled();
        expect(getZoomX()?.min).toBe(0);
        expect(getZoomX()?.max).toBe(1);
    });
});

const FEATURE_DATA = Array.from({ length: 10 }, (_, index) => ({ feature: `Feature ${index + 1}`, value: 10 + index }));

describe('Scrollbar visibility after deferred (detached -> attached) resize', () => {
    setupMockConsole();
    setupMockCanvas();

    let proxy: ReturnType<typeof AgCharts.create> | undefined;

    afterEach(() => {
        proxy?.destroy();
        proxy = undefined;
        document.body.innerHTML = '';
        vi.restoreAllMocks();
    });

    function setupMeasurableContainer() {
        const size = { width: 0, height: 0 };
        const container = document.createElement('div');
        Object.defineProperty(container, 'clientWidth', { get: () => size.width });
        Object.defineProperty(container, 'clientHeight', { get: () => size.height });
        vi.spyOn(globalThis, 'getComputedStyle').mockReturnValue({
            paddingLeft: '0px',
            paddingRight: '0px',
            paddingTop: '0px',
            paddingBottom: '0px',
        } as CSSStyleDeclaration);
        const attach = (width: number, height: number) => {
            size.width = width;
            size.height = height;
            document.body.appendChild(container);
        };
        return { container, attach };
    }

    function createOptions(container: HTMLElement): AgCartesianChartOptions {
        return {
            container,
            animation: { enabled: false },
            minWidth: 0,
            minHeight: 0,
            data: FEATURE_DATA,
            series: [{ type: 'bar', direction: 'horizontal', xKey: 'feature', yKey: 'value', width: 14 }],
            scrollbar: { enabled: true },
        };
    }

    // Horizontal bars → the category axis is the cross (Y) axis; the scrollbar is shown when its zoom span < 1.
    function spanY() {
        const zoom = deproxy(proxy!).ctx.chartState.getValue('zoom')?.y;
        return zoom ? zoom.max - zoom.min : 1;
    }

    it('shows the scrollbar once attached to a container smaller than the fixed-width bars need', async () => {
        const { container, attach } = setupMeasurableContainer();

        // Bespoke: the chart is created in a detached container with no test preparation, and its size is measured from
        // that container once it is attached.
        // Create + update on the detached (0x0) container: it lays out at the scene default (600x300),
        // where the ten 14px bars fit, so the cross-axis stays at full range and no scrollbar shows.
        proxy = AgCharts.create(createOptions(container));
        await proxy.waitForUpdate();
        expect(spanY()).toBe(1);

        // Deferred resize: attach to a 500x200 parent where the bars overflow the category axis.
        attach(500, 200);
        await new Promise((resolve) => setTimeout(resolve, 50));
        await proxy.waitForUpdate();

        const chart = deproxy(proxy);
        expect([chart.ctx.scene.width, chart.ctx.scene.height]).toEqual([500, 200]);
        expect(spanY()).toBeLessThan(1);
    });
});

describe('Scrollbar thumb hoverStyle.strokeWidth', () => {
    setupMockConsole();
    setupMockCanvas();

    const chartRef: ChartRef = {};
    afterEach(() => destroyChartRef(chartRef));

    it('applies the hover strokeWidth on hover and restores it on un-hover', async () => {
        chartRef.current = deproxy(
            await createEnterpriseChart({
                data: DATA,
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                scrollbar: {
                    enabled: true,
                    visible: 'always',
                    thumb: { strokeWidth: 1, hoverStyle: { strokeWidth: 3 } },
                },
                initialState: { zoom: { ratioX: { start: 0.2, end: 0.6 } } },
            })
        );
        const { thumb } = getScrollbarState(chartRef.current, 'horizontal');

        expect(thumb.strokeWidth).toBe(1);

        setScrollbarHovered(chartRef.current, 'horizontal', true);
        expect(thumb.strokeWidth).toBe(3);

        setScrollbarHovered(chartRef.current, 'horizontal', false);
        expect(thumb.strokeWidth).toBe(1);
    });
});

// The horizontal scrollbar track at the default chart size, and the centre of its thumb at the zoom range 0.2 to 0.6.
const TRACK_BOUNDS = { x: 91, y: 550, width: 689, height: 30 };
const THUMB_CENTRE = { x: 367, y: 565 };

function hoverHorizontalThumb() {
    const container = document.querySelector<HTMLElement>('.ag-charts-proxy-scrollbar-horizontal')!;
    const { x, y, width, height } = TRACK_BOUNDS;
    container.getBoundingClientRect = () =>
        ({ x, y, width, height, left: x, top: y, right: x + width, bottom: y + height }) as DOMRect;

    const target = makeMockEvent({
        target: container.querySelector<HTMLElement>('.ag-charts-proxy-scrollbar-slider')!,
        offsetX: THUMB_CENTRE.x - x,
        offsetY: THUMB_CENTRE.y - y,
        clientX: THUMB_CENTRE.x,
        clientY: THUMB_CENTRE.y,
    });
    dispatchEvent(target, mouseEnterEvent(target, THUMB_CENTRE.x, THUMB_CENTRE.y));
}

describe('Scrollbar thumb hover derives from the per-chart thumb style', () => {
    const ctx = setupMockCanvas();
    setupMockConsole();

    const chartRef: ChartRef = {};
    afterEach(() => destroyChartRef(chartRef));

    async function hoverSnapshot(scrollbar: Record<string, unknown>, identifier: string) {
        chartRef.current = await createEnterpriseChart({
            data: DATA,
            series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            scrollbar: { enabled: true, visible: 'always', thickness: 30, ...scrollbar },
            initialState: { zoom: { ratioX: { start: 0.2, end: 0.6 } } },
        });
        hoverHorizontalThumb();
        await waitForChartStability(chartRef.current);
        await compareImageSnapshot(chartRef.current, ctx, {
            ...IMAGE_SNAPSHOT_DEFAULTS,
            customSnapshotIdentifier: identifier,
        });
    }

    it('keeps the horizontal thumb strokeWidth of 0 on hover', async () => {
        await hoverSnapshot({ horizontal: { thumb: { strokeWidth: 0 } } }, 'thumb-hover-horizontal-stroke-width-0');
    });

    it('keeps a per-chart thumb strokeWidth on hover', async () => {
        await hoverSnapshot({ thumb: { strokeWidth: 3 } }, 'thumb-hover-stroke-width-3');
    });

    it('tints the hover fill and stroke from the per-chart thumb colours', async () => {
        await hoverSnapshot({ thumb: { fill: '#0000ff', stroke: '#000000' } }, 'thumb-hover-derived-colours');
    });

    it('prefers an explicit hoverStyle over the per-chart thumb style', async () => {
        await hoverSnapshot(
            { thumb: { fill: '#0000ff', strokeWidth: 3, hoverStyle: { fill: '#ff0000', strokeWidth: 5 } } },
            'thumb-hover-explicit-hover-style'
        );
    });
});

describe('Scrollbar stays within the chart when a long axis label widens the axis', () => {
    setupMockConsole();
    const CHART_WIDTH = 500;
    const CHART_HEIGHT = 300;
    const ctx = setupMockCanvas({ width: CHART_WIDTH, height: CHART_HEIGHT });

    const chartRef: ChartRef = {};
    afterEach(() => destroyChartRef(chartRef));

    // Every 50th category label is long enough to push the axis past its `maxThicknessRatio` cap.
    const LONG_LABEL = 'test50testtesttesttesttesttest';
    const LONG_LABEL_DATA = Array.from({ length: 200 }, (_, index) => ({
        x: `test${index}${index > 1 && index % 50 === 0 ? 'testtesttesttesttesttest' : ''}`,
        y: (index * 37) % 1000,
        y2: (index * 53) % 1000,
    }));
    const LONG_LABEL_INDEX = LONG_LABEL_DATA.findIndex(({ x }) => x === LONG_LABEL);

    // Bespoke: the size must override the default canvas size that `prepareEnterpriseTestOptions` applies, which the
    // shared `createEnterpriseChart` would re-apply over it.
    async function createSizedChart(options: AgCartesianChartOptions) {
        const proxy = AgCharts.create({
            ...prepareEnterpriseTestOptions(options),
            width: CHART_WIDTH,
            height: CHART_HEIGHT,
        });
        chartRef.current = deproxy(proxy);
        await waitForChartStability(chartRef.current);
        return chartRef.current;
    }

    type LongLabelCase = {
        position: AgCartesianAxisPosition;
        axis?: Record<string, unknown>;
        scrollbar?: Record<string, unknown>;
        stacked?: boolean;
    };

    function isVerticalPosition(position: AgCartesianAxisPosition) {
        return position === 'left' || position === 'right';
    }

    async function createLongLabelChart({ position, axis, scrollbar, stacked }: LongLabelCase) {
        const vertical = isVerticalPosition(position);
        const categoryKey = vertical ? 'y' : 'x';
        const label = vertical ? {} : { rotation: 90 };
        const axes: Record<string, any> = {
            [categoryKey]: { type: 'category', position, label, ...axis },
        };
        const direction = vertical ? 'horizontal' : 'vertical';
        // Fixed-width bars overflow the chart, so the scrollbar zooms in to a window of readable labels.
        const series: any[] = [{ type: 'bar', direction, xKey: 'x', yKey: 'y', width: 20 }];
        if (stacked) {
            axes[`${categoryKey}Stacked`] = { type: 'category', position, label };
            series.push({ ...series[0], yKey: 'y2', xKeyAxis: `${categoryKey}Stacked` });
        }

        return createSizedChart({
            data: LONG_LABEL_DATA,
            series,
            axes,
            scrollbar: { enabled: true, ...scrollbar },
            legend: { enabled: false },
        });
    }

    function getPositionScrollbarState(chart: Chart, position: AgCartesianAxisPosition) {
        return getScrollbarState(chart, isVerticalPosition(position) ? 'vertical' : 'horizontal');
    }

    // The id of the axis the scrollbar at `position` scrolls: the stacked axis shares its position, so it is the id
    // that tells the two apart.
    function getScrollbarAxisId(chart: Chart, position: AgCartesianAxisPosition) {
        const { axisId } = getPositionScrollbarState(chart, position);
        expect(axisId).toBeDefined();
        return axisId!;
    }

    async function scrollLongLabelIntoView(chart: Chart, position: AgCartesianAxisPosition) {
        const vertical = isVerticalPosition(position);
        const zoom = chart.ctx.chartState.getValue('zoom')!;
        const { min, max } = vertical ? zoom.y! : zoom.x!;
        const span = max - min;
        // The vertical category axis runs top to bottom, so its first category sits at ratio 1.
        const ratio = (LONG_LABEL_INDEX + 0.5) / LONG_LABEL_DATA.length;
        const centre = vertical ? 1 - ratio : ratio;
        const window = { min: centre - span / 2, max: centre + span / 2 };
        getZoomManager(chart).updateZoom(
            { source: 'user-interaction', sourceDetail: 'scrollbar' },
            vertical ? { y: window } : { x: window }
        );
        await waitForChartStability(chart);
    }

    function findLongLabelNode(chart: Chart, position: AgCartesianAxisPosition) {
        const node = getAxisLabelNodes(chart, getScrollbarAxisId(chart, position), { visibleOnly: false }).find(
            (n) => n.datum.textUntruncated === LONG_LABEL || n.text === LONG_LABEL
        );
        expect(node).toBeDefined();
        return node!;
    }

    /** Distance from the series edge to the near and far sides of the track. */
    function getTrackExtent(chart: Chart, position: AgCartesianAxisPosition) {
        const layoutRect = getPositionScrollbarState(chart, position).layoutRect!;
        const seriesRect = getSeriesRect(chart);
        switch (position) {
            case 'left':
                return { near: seriesRect.x - layoutRect.x - layoutRect.width, far: seriesRect.x - layoutRect.x };
            case 'right':
                return {
                    near: layoutRect.x - seriesRect.x - seriesRect.width,
                    far: layoutRect.x + layoutRect.width - seriesRect.x - seriesRect.width,
                };
            case 'top':
                return { near: seriesRect.y - layoutRect.y - layoutRect.height, far: seriesRect.y - layoutRect.y };
            case 'bottom':
                return {
                    near: layoutRect.y - seriesRect.y - seriesRect.height,
                    far: layoutRect.y + layoutRect.height - seriesRect.y - seriesRect.height,
                };
        }
    }

    /** Distance from the series edge to the chart's padding edge on the axis side. */
    function getRoomToPaddingEdge(chart: Chart, position: AgCartesianAxisPosition) {
        const padding = chart.ctx.chartState.getValue('options', 'padding');
        const seriesRect = getSeriesRect(chart);
        switch (position) {
            case 'left':
                return seriesRect.x - padding.left;
            case 'right':
                return CHART_WIDTH - padding.right - seriesRect.x - seriesRect.width;
            case 'top':
                return seriesRect.y - padding.top;
            case 'bottom':
                return CHART_HEIGHT - padding.bottom - seriesRect.y - seriesRect.height;
        }
    }

    function expectTrackBetweenSeriesAndPaddingEdge(chart: Chart, position: AgCartesianAxisPosition) {
        const { group } = getPositionScrollbarState(chart, position);
        const { near, far } = getTrackExtent(chart, position);
        expect(group.visible).toBe(true);
        expect(near).toBeGreaterThanOrEqual(0);
        expect(far).toBeLessThanOrEqual(getRoomToPaddingEdge(chart, position));
    }

    it.each<AgCartesianAxisPosition>(['left', 'right', 'top', 'bottom'])(
        'keeps a %s scrollbar clear of a long label as it scrolls into view',
        async (position) => {
            const chart = await createLongLabelChart({ position });
            const { spacing } = getPositionScrollbarState(chart, position).properties;

            expect(getTrackExtent(chart, position).near).toBeCloseTo(
                getAxisLabelThickness(chart, getScrollbarAxisId(chart, position)) + spacing,
                0
            );

            await scrollLongLabelIntoView(chart, position);

            expect(findLongLabelNode(chart, position).datum.textUntruncated).toBe(LONG_LABEL);
            expect(getLongLabelExtent(chart, position).far).toBeLessThanOrEqual(
                getTrackExtent(chart, position).near + 0.5
            );
            expectTrackBetweenSeriesAndPaddingEdge(chart, position);
            if (position === 'left') {
                await compareImageSnapshot(chart, ctx, {
                    ...IMAGE_SNAPSHOT_DEFAULTS,
                    customSnapshotIdentifier: 'ag-18832-scrollbar-long-label-in-view',
                });
            }
        }
    );

    function getLongLabelExtent(chart: Chart, position: AgCartesianAxisPosition) {
        const { x, y, width, height } = Transformable.toCanvas(findLongLabelNode(chart, position));
        const seriesRect = getSeriesRect(chart);
        switch (position) {
            case 'left':
                return { near: seriesRect.x - x - width, far: seriesRect.x - x };
            case 'right':
                return { near: x - seriesRect.x - seriesRect.width, far: x + width - seriesRect.x - seriesRect.width };
            case 'top':
                return { near: seriesRect.y - y - height, far: seriesRect.y - y };
            case 'bottom':
                return {
                    near: y - seriesRect.y - seriesRect.height,
                    far: y + height - seriesRect.y - seriesRect.height,
                };
        }
    }

    it.each<{ position: AgCartesianAxisPosition; limit: Record<string, number> }>([
        { position: 'left', limit: { maxWidth: 120 } },
        { position: 'right', limit: { maxWidth: 120 } },
        { position: 'top', limit: { maxWidth: 120 } },
        { position: 'bottom', limit: { maxWidth: 120 } },
        { position: 'left', limit: { maxHeight: 20 } },
        { position: 'right', limit: { maxHeight: 20 } },
        { position: 'top', limit: { maxHeight: 20 } },
        { position: 'bottom', limit: { maxHeight: 20 } },
        { position: 'left', limit: { minimumFontSize: 6 } },
        { position: 'right', limit: { minimumFontSize: 6 } },
        { position: 'top', limit: { minimumFontSize: 6 } },
        { position: 'bottom', limit: { minimumFontSize: 6 } },
    ])('keeps a fitted label clear of a $position scrollbar with $limit', async ({ position, limit }) => {
        const vertical = isVerticalPosition(position);
        const label = { ...(vertical ? {} : { rotation: 90 }), ...limit };
        const chart = await createLongLabelChart({ position, axis: { label } });

        await scrollLongLabelIntoView(chart, position);

        const track = getTrackExtent(chart, position);
        const fitted = getLongLabelExtent(chart, position);
        expect(fitted.far).toBeLessThanOrEqual(track.near + 0.5);
        expectTrackBetweenSeriesAndPaddingEdge(chart, position);
        if (position === 'left' && limit.maxWidth != null) {
            await compareImageSnapshot(chart, ctx, {
                ...IMAGE_SNAPSHOT_DEFAULTS,
                customSnapshotIdentifier: 'ag-18833-scrollbar-long-label-fitted',
            });
        }
        if (position === 'left' && limit.minimumFontSize != null) {
            await compareImageSnapshot(chart, ctx, {
                ...IMAGE_SNAPSHOT_DEFAULTS,
                customSnapshotIdentifier: 'ag-18833-scrollbar-long-label-shrunk',
            });
        }
    });

    it('keeps a grouped-category scrollbar within an explicit axis thickness thinner than its labels', async () => {
        const axisThickness = 30;
        const chart = await createSizedChart({
            data: LONG_LABEL_DATA.map(({ x, y }, index) => ({ x: [`group${Math.floor(index / 10)}`, x], y })),
            series: [{ type: 'bar', direction: 'horizontal', xKey: 'x', yKey: 'y', width: 20 }],
            axes: {
                y: { type: 'grouped-category', position: 'left', thickness: axisThickness, label: { truncate: false } },
            },
            scrollbar: { enabled: true },
            legend: { enabled: false },
        });

        const { spacing, thickness } = getPositionScrollbarState(chart, 'left').properties;
        expect(getAxisLabelThickness(chart, getScrollbarAxisId(chart, 'left')) + spacing + thickness).toBeGreaterThan(
            axisThickness
        );
        const { near, far } = getTrackExtent(chart, 'left');
        expect(near).toBeGreaterThanOrEqual(0);
        expect(far).toBeCloseTo(axisThickness, 0);
    });

    it.each<{ limit: Record<string, number> }>([{ limit: { maxWidth: 120 } }, { limit: { minimumFontSize: 6 } }])(
        'keeps a fitted grouped-category label clear of the scrollbar with $limit',
        async ({ limit }) => {
            const chart = await createSizedChart({
                data: LONG_LABEL_DATA.map(({ x, y }, index) => ({ x: [`group${Math.floor(index / 10)}`, x], y })),
                series: [{ type: 'bar', direction: 'horizontal', xKey: 'x', yKey: 'y', width: 20 }],
                axes: { y: { type: 'grouped-category', position: 'left', label: limit } },
                scrollbar: { enabled: true },
                legend: { enabled: false },
            });

            await scrollLongLabelIntoView(chart, 'left');

            const track = getTrackExtent(chart, 'left');
            const fitted = getLongLabelExtent(chart, 'left');
            expect(fitted.far).toBeLessThanOrEqual(track.near + 0.5);
            expectTrackBetweenSeriesAndPaddingEdge(chart, 'left');
            if (limit.maxWidth != null) {
                await compareImageSnapshot(chart, ctx, {
                    ...IMAGE_SNAPSHOT_DEFAULTS,
                    customSnapshotIdentifier: 'ag-18833-scrollbar-grouped-long-label-fitted',
                });
            }
        }
    );

    it('keeps the scrollbar inside the chart when two category axes are stacked on its side', async () => {
        const chart = await createLongLabelChart({ position: 'left', stacked: true });

        await scrollLongLabelIntoView(chart, 'left');

        expect(findLongLabelNode(chart, 'left').datum.textUntruncated).toBe(LONG_LABEL);
        // The room to the padding edge spans both axes, so measure the track against the scrollbar axis's own width.
        const axisId = getScrollbarAxisId(chart, 'left');
        const grantedWidth = getAxisGrantedLabelWidth(chart, axisId);

        const { group } = getPositionScrollbarState(chart, 'left');
        const layoutRect = getPositionScrollbarState(chart, 'left').layoutRect!;
        const axisLine = getAxisLayoutState(chart, axisId).translation.x;
        expect(group.visible).toBe(true);
        expect(getLongLabelExtent(chart, 'left').far).toBeLessThanOrEqual(getTrackExtent(chart, 'left').near + 0.5);
        expect(axisLine - layoutRect.x - layoutRect.width).toBeGreaterThanOrEqual(0);
        expect(axisLine - layoutRect.x).toBeLessThanOrEqual(grantedWidth);
    });

    it('leaves an inner scrollbar where it was when a long label scrolls into view', async () => {
        const chart = await createLongLabelChart({ position: 'left', scrollbar: { placement: 'inner' } });
        const before = getTrackExtent(chart, 'left');

        await scrollLongLabelIntoView(chart, 'left');

        findLongLabelNode(chart, 'left');
        expect(getTrackExtent(chart, 'left')).toEqual(before);
        expect(before.near).toBeCloseTo(getPositionScrollbarState(chart, 'left').properties.spacing);
    });

    it('keeps the scrollbar within an explicit axis thickness', async () => {
        const thickness = 60;
        const chart = await createLongLabelChart({ position: 'left', axis: { thickness } });

        await scrollLongLabelIntoView(chart, 'left');

        const { near, far } = getTrackExtent(chart, 'left');
        expect(findLongLabelNode(chart, 'left').datum.textUntruncated).toBe(LONG_LABEL);
        expect(getLongLabelExtent(chart, 'left').far).toBeLessThanOrEqual(near + 0.5);
        expect(near).toBeGreaterThan(0);
        expect(far).toBeLessThanOrEqual(thickness);
    });

    it('keeps the track outside the series area when the axis is thinner than the scrollbar', async () => {
        const chart = await createLongLabelChart({
            position: 'left',
            axis: { thickness: 4, label: { truncate: false } },
        });

        await scrollLongLabelIntoView(chart, 'left');
        findLongLabelNode(chart, 'left');

        const { thickness } = getPositionScrollbarState(chart, 'left').properties;
        expect(thickness).toBeGreaterThan(4);
        expect(getTrackExtent(chart, 'left')).toEqual({ near: 0, far: thickness });
    });
});

describe('Scrollbar border theme params', () => {
    setupMockConsole();
    const ctx = setupMockCanvas();

    const chartRef: ChartRef = {};
    afterEach(() => destroyChartRef(chartRef));

    const chartOptions = (params: object): AgCartesianChartOptions => ({
        data: DATA,
        series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
        scrollbar: { enabled: true, visible: 'always' },
        initialState: { zoom: { ratioX: { start: 0.2, end: 0.6 } } },
        theme: { params },
    });

    const create = async (params: object) => {
        chartRef.current = await createEnterpriseChart(chartOptions(params));
        return getScrollbarState(chartRef.current, 'horizontal');
    };

    const BASE = { borderColor: '#112233', borderWidth: 2 };

    it('follows borderWidth for a true border', async () => {
        chartRef.current = await createEnterpriseChart(
            chartOptions({
                borderColor: 'red',
                borderWidth: 4,
                scrollbarThickness: 20,
                scrollbarTrackBorder: true,
                scrollbarThumbBorder: true,
            })
        );
        await compareImageSnapshot(chartRef.current, ctx);
    });

    it('follows borderWidth for a true hover border on a thumb without a border', async () => {
        chartRef.current = await createEnterpriseChart(
            chartOptions({
                borderColor: 'red',
                borderWidth: 4,
                scrollbarThickness: 30,
                scrollbarThumbBorder: false,
                scrollbarThumbHoverBorder: true,
            })
        );
        hoverHorizontalThumb();
        await compareImageSnapshot(chartRef.current, ctx);
    });

    it('uses no width for a false border', async () => {
        const { track, thumb } = await create({
            ...BASE,
            scrollbarTrackBorder: false,
            scrollbarThumbBorder: false,
        });
        expect([track.strokeWidth, thumb.strokeWidth]).toEqual([0, 0]);
    });

    it('uses the colour and width of an object border', async () => {
        const { track, thumb } = await create({
            scrollbarTrackBorder: { color: '#445566', width: 3 },
            scrollbarThumbBorder: { color: '#778899', width: 4 },
        });
        expect([track.stroke, track.strokeWidth]).toEqual(['#445566', 3]);
        expect([thumb.stroke, thumb.strokeWidth]).toEqual(['#778899', 4]);
    });

    it('takes the hover border from scrollbarThumbHoverBorder', async () => {
        const { thumb } = await create({ scrollbarThumbHoverBorder: { color: '#aabbcc', width: 5 } });

        setScrollbarHovered(chartRef.current!, 'horizontal', true);
        expect([thumb.stroke, thumb.strokeWidth]).toEqual(['#aabbcc', 5]);
    });

    it('hides the hover border for a false scrollbarThumbHoverBorder, and keeps the thumb width for a true one', async () => {
        const hidden = await create({ scrollbarThumbHoverBorder: false });
        setScrollbarHovered(chartRef.current!, 'horizontal', true);
        expect(hidden.thumb.strokeWidth).toBe(0);
        destroyChartRef(chartRef);

        const shown = await create({ ...BASE, scrollbarThumbBorder: true, scrollbarThumbHoverBorder: true });
        setScrollbarHovered(chartRef.current!, 'horizontal', true);
        expect(shown.thumb.strokeWidth).toBe(2);
    });
});

describe('Scrollbar beside a y axis across a container resize', () => {
    setupMockConsole();
    setupMockCanvas();

    const charts: ChartOrProxy<any>[] = [];
    afterEach(() => {
        for (const chart of charts.splice(0)) chart.destroy();
    });

    // Wide enough that the axis width granted at the narrow widths clamps the track.
    const data = DATA.map(({ x, y }) => ({ x, y: y * 1e6 }));
    const widths = [600, 400, 300, 260, 200, 260, 300, 400, 600];

    // Bespoke: no explicit width or height, so the chart takes the auto-size path that a container resize drives.
    async function createAutoSized(width: number) {
        const options = prepareEnterpriseTestOptions<AgCartesianChartOptions>({
            data,
            series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            axes: { y: { type: 'number', position: 'left' }, x: { type: 'number', position: 'bottom' } },
            scrollbar: { ...SCROLLBAR_PLACEMENT_BASE },
            legend: { enabled: false },
        });
        delete options.width;
        delete options.height;
        const chart = AgCharts.create(options);
        charts.push(chart);
        await resizeChartContainer(chart, { width, height: 400, pixelRatio: 1 });
        return chart;
    }

    const layoutOf = (chart: ChartOrProxy<any>) => ({
        ticks: getAxisTickLayouts(chart),
        seriesRect: getSeriesRect(chart),
        track: getScrollbarState(chart, 'vertical').layoutRect,
    });

    it('matches a fresh chart at every width as the axis width starts and stops clamping the track', async () => {
        const chart = await createAutoSized(widths[0]);
        for (const width of widths.slice(1)) {
            await resizeChartContainer(chart, { width, height: 400, pixelRatio: 1 });
            const fresh = await createAutoSized(width);
            expect(layoutOf(chart), `at width ${width}`).toEqual(layoutOf(fresh));
        }
    });
});

describe('Scrolled category axis with long rotated labels', () => {
    setupMockConsole();
    const ctx = setupMockCanvas();

    let proxy: ChartOrProxy<any> | undefined;
    afterEach(() => proxy?.destroy());

    const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    // As a `Date` category prints, in a fixed time zone so the snapshot does not depend on the machine's.
    const dateLabel = (date: Date) =>
        `${WEEKDAYS[date.getUTCDay()]} ${MONTHS[date.getUTCMonth()]} 01 ${date.getUTCFullYear()} 00:00:00 GMT+0000 (Coordinated Universal Time)`;

    it('shows every label on a single line, truncating rather than thinning wrapped labels', async () => {
        const data = Array.from({ length: 81 }, (_, i) => ({
            date: dateLabel(new Date(Date.UTC(2004, 3 + i, 1))),
            modern: 300_000 + ((i * 37_123) % 220_000),
            britain: 60_000 + ((i * 17_321) % 190_000),
        }));
        proxy = await createEnterpriseChart({
            title: { text: 'Museum Visitors' },
            data,
            series: [
                { type: 'bar', xKey: 'date', yKey: 'modern', yName: 'Tate Modern', width: 12 },
                { type: 'bar', xKey: 'date', yKey: 'britain', yName: 'Tate Britain', width: 12 },
            ],
            axes: { x: { type: 'category' }, y: { type: 'number' } },
            scrollbar: { enabled: true },
        });

        const texts = getAxisLabelTexts(proxy, 'bottom');
        expect(texts.length).toBeGreaterThan(1);
        expect(texts.map((text) => text.slice(0, 7))).toEqual(
            data.slice(0, texts.length).map((d) => d.date.slice(0, 7))
        );
        expect(texts.filter((text) => text.includes('\n'))).toEqual([]);
        expect(texts[0].endsWith('…')).toBe(true);
        await compareImageSnapshot(proxy, ctx, {
            ...IMAGE_SNAPSHOT_DEFAULTS,
            customSnapshotIdentifier: 'scrolled-category-axis-long-rotated-labels',
        });
    });
});
