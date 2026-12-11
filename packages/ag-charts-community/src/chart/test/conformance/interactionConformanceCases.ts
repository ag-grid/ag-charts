import { expect } from 'vitest';

import {
    type CanvasPoint,
    Color,
    Group,
    ModuleRegistry,
    type Node,
    Shape,
    Text,
    Transformable,
    toPlainText,
} from 'ag-charts-core';
import type { AgChartInstance, AgChartOptions } from 'ag-charts-types';

import type { HighlightNodeDatum } from '../../../core/eventsHub';
import {
    getActiveHighlight,
    getFocusedDatumCanvasPoint,
    getLegendItemNodes,
    getSeriesAt,
    getSeriesNodeData,
    getSeriesOptions,
} from '../seriesAccessors';
import {
    type ChartOrProxy,
    clickElementAction,
    compareImageSnapshot,
    deproxy,
    expectSceneSamplesMatch,
    expectWarningsCalls,
    focusIndicatorContainsCanvasPoint,
    focusOutsideChartAction,
    getFocusIndicatorCanvasBBox,
    getLegendItemCursors,
    getLegendItemStates,
} from '../utils';
import {
    type FreshCaseContext,
    type FreshConformanceCase,
    type SharedCaseContext,
    type SharedConformanceCase,
    sceneSampler,
} from './conformanceCase';
import type { ConformanceDriver } from './conformanceDriver';
import type { SeriesConformanceFixture, SeriesConformanceFixtureOptions } from './seriesConformanceFixture';

// Scoped to the chart, because a chart another test leaves behind keeps its own tooltip in the page.
function chartTooltip(chart: ChartOrProxy<any>) {
    const tooltip = deproxy(chart).ctx.domManager.getParent('tooltip-container').querySelector('.ag-charts-tooltip');
    expect(tooltip, 'tooltip element').not.toBeNull();
    const presented = tooltip!.hasAttribute('data-presented-as-popover');
    // A hidden tooltip keeps the content it last showed, which is not on screen.
    return {
        presented,
        text: presented ? (tooltip!.textContent ?? '') : '',
        rowLabels: Array.from(
            presented ? tooltip!.querySelectorAll('.ag-charts-tooltip-row .ag-charts-tooltip-label') : [],
            (label) => (label.textContent ?? '').trim()
        ),
    };
}

/**
 * Where to point at the datum keyboard focus is on: the shared focused-datum point where the datum's drawn shape covers
 * it, else a point in the focus box that the shape covers (a map-line road misses the box centre, and a treemap
 * group's midpoint sits on its edge).
 */
function focusedDatumPoint(chart: ChartOrProxy<any>): CanvasPoint {
    const [canvasX, canvasY] = getFocusedDatumCanvasPoint(chart);
    const active = getActiveHighlight(chart)!;
    const series = getSeriesAt(chart, seriesIndexOf(chart, active.series.id));
    const shapes = series.getRenderGroups().flatMap((group) => datumShapes(group, active.datumIndex));
    const point = { canvasX, canvasY };
    if (shapes.length === 0 || covers(shapes, point)) return point;
    return pointCoveredBy(shapes, getFocusIndicatorCanvasBBox(chart)) ?? point;
}

function datumShapes(root: Node, datumIndex: unknown, into: Shape[] = []) {
    if (!root.visible) return into;
    if (root instanceof Shape && (root.datum as { datumIndex?: unknown } | undefined)?.datumIndex === datumIndex) {
        into.push(root);
    }
    if (root instanceof Group) for (const child of root.children()) datumShapes(child, datumIndex, into);
    return into;
}

const covers = (shapes: Shape[], point: CanvasPoint) =>
    shapes.some((shape) => {
        const { x, y } = Transformable.fromCanvasPoint(shape, point);
        return shape.containsPoint(x, y);
    });

/** Scans the box on a grid, centre outwards, for a point the shapes cover. */
function pointCoveredBy(shapes: Shape[], box: { x: number; y: number; width: number; height: number }) {
    if (shapes.length === 0) return;
    const steps = 16;
    const offsets = Array.from({ length: steps + 1 }, (_, i) => i / steps).sort(
        (a, b) => Math.abs(a - 0.5) - Math.abs(b - 0.5)
    );
    for (const fx of offsets) {
        for (const fy of offsets) {
            const point = { canvasX: box.x + fx * box.width, canvasY: box.y + fy * box.height };
            if (covers(shapes, point)) return point;
        }
    }
}

/** The middle datum of the first visible series, away from the edges and slivers, where the series exposes node data. */
function middleDatum(chart: ChartOrProxy<any>) {
    const seriesIndex = deproxy(chart).series.findIndex((series) => series.visible);
    const series = getSeriesAt(chart, Math.max(seriesIndex, 0)) as { getNodeData?: () => unknown };
    if (seriesIndex < 0 || typeof series.getNodeData !== 'function') return;
    const nodeData = getSeriesNodeData<HighlightNodeDatum>(chart, seriesIndex);
    const datum = nodeData[Math.floor(nodeData.length / 2)];
    if (datum?.midPoint == null) return;
    const point = getSeriesAt(chart, seriesIndex).toCanvasFromMidPoint(datum);
    return { seriesId: getSeriesAt(chart, seriesIndex).id, datumIndex: datum.datumIndex, point };
}

/** A datum to point at: the middle one where the series exposes it, else the first that keyboard focus reaches. */
async function datumTarget(chart: AgChartInstance<any>, driver: ConformanceDriver) {
    const middle = middleDatum(chart);
    if (middle) return middle;
    await driver.tabIn();
    await driver.pressKey('ArrowRight');
    const target = { ...highlighted(chart), point: focusedDatumPoint(chart) };
    await leaveKeyboardFocus(chart, driver);
    return target;
}

function highlighted(chart: ChartOrProxy<any>) {
    const active = getActiveHighlight(chart);
    return { seriesId: active?.series?.id, datumIndex: active?.datumIndex };
}

const hoverAt = (driver: ConformanceDriver, { canvasX, canvasY }: CanvasPoint) => driver.hover(canvasX, canvasY);
const clickAt = (driver: ConformanceDriver, { canvasX, canvasY }: CanvasPoint) => driver.click(canvasX, canvasY);

async function expectClearedBy(chart: AgChartInstance<any>, leave: () => Promise<void>) {
    await leave();
    expect(getActiveHighlight(chart)).toBeUndefined();
    expect(chartTooltip(chart).presented).toBe(false);
}

// A series with a tooltip or keyboard focus responds to the pointer; the background map series do neither.
const isInteractive = ({ capabilities }: SeriesConformanceFixture) => capabilities.tooltip || capabilities.keyboard;

const C4_HOVER: SharedConformanceCase = {
    name: 'C4 hover shows the highlight, the tooltip and the series cursor',
    applies: isInteractive,
    run: async ({ fixture, chart, canvas, driver }: SharedCaseContext) => {
        const target = await datumTarget(chart, driver);
        await hoverAt(driver, target.point);

        expect(highlighted(chart).seriesId).toBe(target.seriesId);
        const tooltip = chartTooltip(chart);
        expect(tooltip.presented).toBe(fixture.capabilities.tooltip);
        if (fixture.capabilities.tooltip) expect(tooltip.text.trim()).not.toBe('');
        // A datum a click acts on (an organization node collapses) offers the pointer, whatever the series cursor.
        const { cursor = 'default' } = getSeriesOptions<{ cursor?: string }>(
            chart,
            seriesIndexOf(chart, target.seriesId)
        );
        expect(deproxy(chart).ctx.domManager.getCursor()).toBe(fixture.capabilities.clickAction ? 'pointer' : cursor);
        await compareImageSnapshot(chart, canvas, fixture.imageSnapshotDefaults);

        await expectClearedBy(chart, () => driver.leave());
        expect(deproxy(chart).ctx.domManager.getCursor()).toBe('default');
    },
};

const C5_CLICK_IN_PLACE: SharedConformanceCase = {
    name: 'C5 a click with no pointer move keeps the hover state',
    // A click that acts (an organization node collapses) moves the datum from under the pointer: C5_CLICK_ACTION.
    applies: (fixture) => isInteractive(fixture) && !fixture.capabilities.clickAction,
    run: async ({ fixture, chart, driver }: SharedCaseContext) => {
        const target = await datumTarget(chart, driver);
        await hoverAt(driver, target.point);
        const hovered = highlighted(chart);
        const tooltip = chartTooltip(chart);
        expect(hovered.seriesId).toBeDefined();
        expect(tooltip.presented).toBe(fixture.capabilities.tooltip);

        // A stale pick can survive two clicks and drop the hover only on the third.
        for (const click of [1, 2, 3]) {
            await clickAt(driver, target.point);
            expect(highlighted(chart), `click ${click}`).toEqual(hovered);
            expect(chartTooltip(chart), `click ${click}`).toEqual(tooltip);
        }

        await expectClearedBy(chart, () => driver.leave());
    },
};

/**
 * A click that acts changes the chart, and a second click on the datum where it now is undoes it. It runs on a chart of
 * its own, as the second click re-anchors the layout on the datum, so the viewport does not return to where it was.
 */
const C5_CLICK_ACTION: FreshConformanceCase = {
    name: 'C5 a click on a datum with a click action acts, and a second click on the datum undoes it',
    applies: ({ capabilities }) => capabilities.clickAction === true,
    run: async ({ fixture, create, driver: driverFor }: FreshCaseContext) => {
        const chart = await create(fixture.options);
        const driver = driverFor(chart);
        const target = await datumTarget(chart, driver);
        const drawnNodes = () => [...sceneSampler(chart)().keys()];
        const [nodes, state] = [drawnNodes(), chart.getState()];

        await clickAt(driver, target.point);
        expect(drawnNodes(), 'the click acts').not.toEqual(nodes);

        // The layout moves the datum from under the pointer, so keyboard focus finds where it is now.
        await driver.tabIn();
        expect(highlighted(chart), 'keyboard focus on the clicked datum').toEqual({
            seriesId: target.seriesId,
            datumIndex: target.datumIndex,
        });
        const moved = focusedDatumPoint(chart);
        await leaveKeyboardFocus(chart, driver);
        await clickAt(driver, moved);
        expect(drawnNodes(), 'a second click restores the drawn nodes').toEqual(nodes);
        // The zoom state is the viewport, which re-anchors on the datum.
        expect({ ...chart.getState(), zoom: undefined }).toEqual({ ...state, zoom: undefined });
    },
};

function seriesIndexOf(chart: ChartOrProxy<any>, seriesId: string | undefined) {
    const index = deproxy(chart).series.findIndex(({ id }) => id === seriesId);
    expect(index, `series ${seriesId}`).toBeGreaterThanOrEqual(0);
    return index;
}

// The driver's leave() removes the exit delays, so the blur's unhighlight is not left pending on a timer.
async function leaveKeyboardFocus(chart: AgChartInstance<any>, driver: ConformanceDriver) {
    await driver.leave();
    await focusOutsideChartAction()(chart);
    await driver.leave();
}

const C6_KEYBOARD_FOCUS: SharedConformanceCase = {
    name: 'C6 keyboard focus reaches a datum, and the tooltip and focus box agree with it',
    applies: ({ capabilities }) => capabilities.keyboard,
    run: async ({ fixture, chart, driver }: SharedCaseContext) => {
        await driver.tabIn();
        await driver.pressKey('ArrowRight');

        const keyboard = highlighted(chart);
        expect(keyboard.seriesId).toBeDefined();
        expect(getSeriesAt(chart, seriesIndexOf(chart, keyboard.seriesId)).visible).toBe(true);
        const point = focusedDatumPoint(chart);
        expect(focusIndicatorContainsCanvasPoint(chart, point)).toBe(true);

        const keyboardTooltip = chartTooltip(chart);
        expect(keyboardTooltip.presented).toBe(fixture.capabilities.tooltip);

        await hoverAt(driver, point);
        const hovered = highlighted(chart);
        if (hovered.seriesId === keyboard.seriesId && hovered.datumIndex === keyboard.datumIndex) {
            expect(chartTooltip(chart).text).toBe(keyboardTooltip.text);
        } else {
            // Overlapping markers: the pick takes the top one, which must then sit under the focus box as well.
            expect(
                focusIndicatorContainsCanvasPoint(chart, focusedDatumPoint(chart)),
                'hover picks a datum outside the focus box'
            ).toBe(true);
        }

        await leaveKeyboardFocus(chart, driver);
        expect(getActiveHighlight(chart)).toBeUndefined();
    },
};

const isMultiSeriesChart = (fixture: SeriesConformanceFixture) =>
    fixture.kind === 'chart' && (fixture.options.series?.length ?? 0) > 1;

function legendItems(chart: ChartOrProxy<any>) {
    return getLegendItemNodes(chart).map((item) => ({
        node: item,
        seriesId: item.datum?.seriesId,
        itemId: item.datum?.itemId,
        label: toPlainText(item.label.text),
    }));
}

function valueKey(value: unknown) {
    return value instanceof Date ? value.getTime() : value;
}

/** The legend labels of the visible series with a datum at the x value of `datum`. */
function seriesLabelsAt(chart: ChartOrProxy<any>, datum: HighlightNodeDatum & { xValue?: unknown }) {
    const xValue = valueKey(datum.xValue);
    const ids = deproxy(chart)
        .series.map((series, index) => ({ series, index }))
        .filter(({ series }) => series.visible)
        .filter(({ index }) =>
            getSeriesNodeData<{ xValue?: unknown }>(chart, index).some((d) => valueKey(d.xValue) === xValue)
        )
        .map(({ series }) => series.id);
    return legendItems(chart)
        .filter(({ seriesId }) => ids.includes(seriesId!))
        .map(({ label }) => label);
}

function withLegend(options: SeriesConformanceFixtureOptions, extra: Partial<AgChartOptions> = {}) {
    const chartOptions = options as AgChartOptions;
    return { ...chartOptions, legend: { ...chartOptions.legend, enabled: true }, ...extra } as AgChartOptions;
}

const C4_SHARED_TOOLTIP: FreshConformanceCase = {
    name: 'C4 a shared tooltip lists every visible series at the hovered category',
    applies: (fixture) =>
        fixture.capabilities.tooltip && fixture.capabilities.legend === 'series' && isMultiSeriesChart(fixture),
    run: async ({ fixture, create, driver }: FreshCaseContext) => {
        const chart = await create(withLegend(fixture.options, { tooltip: { mode: 'shared' } }));
        const chartDriver = driver(chart);
        await hoverAt(chartDriver, (await datumTarget(chart, chartDriver)).point);

        const active = getActiveHighlight(chart);
        expect(active).toBeDefined();
        const expected = seriesLabelsAt(chart, active!);
        expect(expected.length).toBeGreaterThan(1);
        const byName = (a: string, b: string) => a.localeCompare(b);
        expect(chartTooltip(chart).rowLabels.toSorted(byName)).toEqual(expected.toSorted(byName));
    },
};

// A gradient swatch (candlestick, HLC) blends the series' colours, so its colour stops are matched; patterns are not.
// Colours are compared by hue alone, as a swatch may fade the series colour (an HLC gradient stop at 0.3 alpha).
function opaque(colour: string) {
    if (!Color.validColorString(colour)) return colour;
    const { r, g, b } = Color.fromString(colour);
    return new Color(r, g, b).toHexString();
}
const paintColours = (paint: unknown): string[] => {
    if (typeof paint === 'string') return [opaque(paint)];
    const stops = (paint as { colorStops?: Array<{ color?: unknown }> } | undefined)?.colorStops ?? [];
    return stops
        .map(({ color }) => color)
        .filter((color): color is string => typeof color === 'string')
        .map(opaque);
};
const paintsOf = (node: Shape) => [node.fill, node.stroke].flatMap(paintColours);

function shapePaints(root: Node | undefined, into = new Set<string>()) {
    if (!root?.visible) return into;
    if (root instanceof Shape && !(root instanceof Text)) {
        for (const paint of paintsOf(root)) into.add(paint);
    }
    if (root instanceof Group) for (const child of root.children()) shapePaints(child, into);
    return into;
}

function swatchPaints(item: Node & { label: unknown }) {
    const paints = new Set<string>();
    for (const child of item instanceof Group ? item.children() : []) {
        if (child === item.label) continue;
        shapePaints(child, paints);
    }
    return paints;
}

function seriesPaints(chart: ChartOrProxy<any>, seriesId: string) {
    const paints = new Set<string>();
    for (const group of getSeriesAt(chart, seriesIndexOf(chart, seriesId)).getRenderGroups()) {
        shapePaints(group, paints);
    }
    return paints;
}

// Scoped to the chart, as a chart another test leaves behind keeps its own legend buttons in the page.
function legendButtons(chart: ChartOrProxy<any>) {
    const proxies = deproxy(chart).ctx.domManager.getParent('canvas-proxy');
    return Array.from(proxies.querySelectorAll<HTMLButtonElement>('.ag-charts-proxy-legend-toolbar button'));
}

/** Toggles a legend item from the keyboard, so that focus leaves the series area as it does for a keyboard user. */
async function toggleLegendItemByKeyboard(chart: AgChartInstance<any>, index: number) {
    const button = legendButtons(chart)[index];
    expect(button, `legend button ${index}`).toBeDefined();
    button.focus();
    await clickElementAction(button)(chart);
}

type ItemRef = { seriesId?: string; datumIndex?: unknown };

function isOnHidden(item: ItemRef, hidden: { seriesId?: string; itemId?: unknown }) {
    return (
        item.seriesId === hidden.seriesId && (typeof hidden.itemId !== 'number' || item.datumIndex === hidden.itemId)
    );
}

/** The datum keyboard focus is on, as the public state reports it. */
function keyboardActive(chart: AgChartInstance<any>): ItemRef | undefined {
    const item = chart.getState().active?.activeItem;
    return item?.type === 'series-node' ? { seriesId: item.seriesId, datumIndex: item.itemId } : undefined;
}

/** Series types whose legend swatches are known not to match what the series draws, by finding id. */
const SWATCH_MISMATCH_FINDINGS: Record<string, string> = {
    // F-14: cone-funnel draws its stages as one band fewer, so the last stage's swatch colour is drawn nowhere.
    'cone-funnel': 'F-14',
};

const C7_LEGEND_TOGGLE: FreshConformanceCase = {
    name: 'C7 a legend toggle hides the item from the tooltip, picking and focus, and toggling back restores the chart',
    // A static legend shows its items and their swatches, but they do not toggle.
    applies: ({ capabilities }) => ['series', 'item', 'static'].includes(capabilities.legend),
    run: async ({ fixture, canvas, create, driver: driverFor }: FreshCaseContext) => {
        const chart = await create(withLegend(fixture.options, { tooltip: { mode: 'shared' } }));
        const driver = driverFor(chart);
        const items = legendItems(chart);
        expect(items.length).toBeGreaterThan(0);

        for (const item of items) {
            const swatch = swatchPaints(item.node);
            expect(swatch.size, `${item.label} swatch`).toBeGreaterThan(0);
            const paints = [...seriesPaints(chart, item.seriesId!)];
            if (SWATCH_MISMATCH_FINDINGS[fixture.seriesType] == null) {
                for (const paint of swatch) expect(paints, `${item.label} swatch`).toContain(paint);
            }
        }
        const toggles = fixture.capabilities.legend !== 'static';
        expect(getLegendItemCursors(chart)).toEqual(items.map(() => (toggles ? 'pointer' : 'default')));
        if (!toggles) return;

        const sample = sceneSampler(chart);
        const scene = sample();
        const image = canvas.snapshot();
        const states = getLegendItemStates(chart);

        await driver.tabIn();
        await driver.pressKey('ArrowRight');
        const focused = highlighted(chart);
        const focusedPoint = focusedDatumPoint(chart);
        const hiddenIndex = items.findIndex((item) => isOnHidden(focused, item));
        expect(hiddenIndex, 'the legend item of the focused datum').toBeGreaterThanOrEqual(0);
        const hidden = items[hiddenIndex];

        await toggleLegendItemByKeyboard(chart, hiddenIndex);
        expect(getLegendItemStates(chart)[hiddenIndex]).toMatchObject({ enabled: false, checked: false });
        // A focused legend item highlights its own series, so leave the legend before looking at series-area focus.
        await leaveKeyboardFocus(chart, driver);

        // Re-entry refreshes the focus in place rather than stepping, so it must itself move off the hidden item.
        await driver.tabIn();
        // With the only series hidden there is nothing left to focus.
        const anyVisible = deproxy(chart).series.some((series) => series.visible);
        const active = keyboardActive(chart);
        expect(active != null, 'keyboard focus reaches a visible item').toBe(anyVisible);
        expect(isOnHidden(active ?? {}, hidden), 'keyboard focus on the hidden item').toBe(false);
        expect(chartTooltip(chart).rowLabels).not.toContain(hidden.label);
        await leaveKeyboardFocus(chart, driver);

        await hoverAt(driver, focusedPoint);
        expect(isOnHidden(highlighted(chart), hidden), 'hover on the hidden item').toBe(false);
        expect(chartTooltip(chart).rowLabels).not.toContain(hidden.label);
        await driver.leave();

        await toggleLegendItemByKeyboard(chart, hiddenIndex);
        await leaveKeyboardFocus(chart, driver);
        expect(getLegendItemStates(chart)).toEqual(states);
        expectSceneSamplesMatch(sample(), scene);
        expect(canvas.snapshot()).toMatchImage(image);
    },
};

const SHARED_NAME = 'Shared';

const supportsLegendItemName = ({ seriesType }: SeriesConformanceFixture) =>
    'legendItemName' in (ModuleRegistry.getSeriesModule(seriesType)?.options ?? {});

const C7_LEGEND_ITEM_NAME: FreshConformanceCase = {
    name: 'C7 series sharing a legendItemName show it on their legend items and toggle together',
    applies: (fixture) =>
        fixture.kind === 'chart' && fixture.capabilities.legend === 'series' && supportsLegendItemName(fixture),
    run: async ({ fixture, create }: FreshCaseContext) => {
        const options = fixture.options as AgChartOptions;
        const [first, second = first, ...rest] = options.series ?? [];
        const series = [first, second, ...rest].map((s, index) =>
            index < 2 ? { ...s, legendItemName: SHARED_NAME } : s
        );
        const chart = await create(withLegend({ ...options, series } as AgChartOptions));

        // The fill warning depends on whether the two series take different colours, which this case does not check.
        const fillWarning = `AG Charts - legend item '${SHARED_NAME}' has multiple fill colours, this may cause unexpected behaviour.`;
        expectWarningsCalls().toEqual({
            asymmetricMatch: (calls: unknown[][]) => calls.every(([message]) => message === fillWarning),
            toString: () => `no warning other than "${fillWarning}"`,
        });

        expect(
            legendItems(chart)
                .slice(0, 2)
                .map(({ label }) => label)
        ).toEqual([SHARED_NAME, SHARED_NAME]);

        const buttons = legendButtons(chart);
        const count = buttons.length;
        expect(buttons.slice(0, 2).map((button) => button.textContent)).toEqual([
            `${SHARED_NAME}, Legend item 1 of ${count}`,
            `${SHARED_NAME}, Legend item 2 of ${count}`,
        ]);

        const checked = () => buttons.map((button) => button.getAttribute('aria-checked'));
        const visible = () => deproxy(chart).series.map((s) => s.visible);
        const before = { checked: checked(), visible: visible() };

        await clickElementAction(buttons[0])(chart);
        expect(checked()).toEqual(['false', 'false', ...before.checked.slice(2)]);
        expect(visible()).toEqual([false, false, ...before.visible.slice(2)]);

        await clickElementAction(buttons[0])(chart);
        expect({ checked: checked(), visible: visible() }).toEqual(before);
    },
};

export const INTERACTION_SHARED_CASES: SharedConformanceCase[] = [C4_HOVER, C5_CLICK_IN_PLACE, C6_KEYBOARD_FOCUS];

export const INTERACTION_FRESH_CASES: FreshConformanceCase[] = [
    C4_SHARED_TOOLTIP,
    C5_CLICK_ACTION,
    C7_LEGEND_TOGGLE,
    C7_LEGEND_ITEM_NAME,
];
