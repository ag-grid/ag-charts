// F-<n> ids are findings listed in AG-19872 (https://ag-grid.atlassian.net/browse/AG-19872), awaiting Product review.
import { expect } from 'vitest';

import {
    BBox,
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
import { expectWarningMessages } from 'ag-charts-test';
import type { AgChartInstance, AgChartOptions } from 'ag-charts-types';

import type { HighlightNodeDatum } from '../../../core/eventsHub';
import {
    getActiveHighlight,
    getAllSeries,
    getFocusedDatumCanvasPoint,
    getLegendItemNodes,
    getSeriesAt,
    getSeriesMidPointCanvas,
    getSeriesNodeData,
    getSeriesOptions,
    getSeriesRenderGroups,
    hasSeriesNodeData,
} from '../seriesAccessors';
import {
    type ChartOrProxy,
    chartHasViewportSupport,
    clickElementAction,
    compareImageSnapshot,
    deproxy,
    dispatchPointerLeaveEvents,
    focusIndicatorContainsCanvasPoint,
    getCanvasProxyElement,
    getCursor,
    getFocusIndicatorCanvasBBox,
    getLegendItemCursors,
    getLegendItemStates,
    getTooltipElement,
} from '../utils';
import {
    type FreshCaseContext,
    type FreshConformanceCase,
    type SharedCaseContext,
    type SharedConformanceCase,
    expectUnchangedBy,
    sceneSampler,
} from './conformanceCase';
import type { ConformanceDriver } from './conformanceDriver';
import type { SeriesConformanceFixture, SeriesConformanceFixtureOptions } from './seriesConformanceFixture';

// Hover picking, highlight dimming, the cursor and the series' resolved options have no public API, and a pixel cannot
// say which datum lit up, so the cases read them through the accessors in `chart/test`.

function chartTooltip(chart: ChartOrProxy<any>) {
    const tooltip = getTooltipElement(deproxy(chart));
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
 * Where to point at the datum keyboard focus is on: the shared focused-datum point where both the datum's drawn shape
 * and the focus box cover it, else a point in the focus box that the shape covers (a map-line road misses the box
 * centre, and the inset focus outline of a thin sunburst wedge starts well outside its apex). Points that a shape drawn
 * over the datum also covers are avoided where possible: a treemap group's tiles sit on top of the group's own rect.
 */
function focusedDatumPoint(chart: ChartOrProxy<any>): CanvasPoint {
    const [canvasX, canvasY] = getFocusedDatumCanvasPoint(chart);
    const active = getActiveHighlight(chart)!;
    const drawn = getSeriesRenderGroups(chart, seriesIndexOf(chart, active.series.id)).flatMap((group) =>
        datumShapes(group, undefined, [], true)
    );
    const shapes = drawn.filter((shape) => sameIndex(datumIndexOf(shape), active.datumIndex));
    const above = drawn.slice(drawn.indexOf(shapes[0]) + 1).filter((shape) => !shapes.includes(shape));
    const box = getFocusIndicatorCanvasBBox(chart);
    const preferred = { canvasX, canvasY };
    const topmost = (point: CanvasPoint) => covers(shapes, point) && !covers(above, point);
    if (box.containsPoint(canvasX, canvasY) && topmost(preferred)) return preferred;
    const uncovered = pointWhere(topmost, box);
    if (uncovered) return uncovered;
    if (box.containsPoint(canvasX, canvasY)) return pointOnShapes(shapes, preferred, box);
    return pointCoveredBy(shapes, box) ?? preferred;
}

const datumIndexOf = (shape: Shape) => (shape.datum as { datumIndex?: unknown } | undefined)?.datumIndex;

type ItemRef = { seriesId?: string; datumIndex?: unknown };

// A datum index can be a path (hierarchy series) that each read rebuilds.
const sameIndex = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const sameItem = (a: ItemRef, b: ItemRef) => a.seriesId === b.seriesId && sameIndex(a.datumIndex, b.datumIndex);

/** The shapes a datum draws, labels aside, across every group its series paints into. */
function datumShapesOf(chart: ChartOrProxy<any>, { seriesId, datumIndex }: ItemRef) {
    return getSeriesRenderGroups(chart, seriesIndexOf(chart, seriesId)).flatMap((group) =>
        datumShapes(group, datumIndex)
    );
}

/** The visible shapes, labels aside, of the datum at `datumIndex`, or every one where `allShapes` is set. */
function datumShapes(root: Node, datumIndex: unknown, into: Shape[] = [], allShapes = false) {
    if (!root.visible) return into;
    const index = (root.datum as { datumIndex?: unknown } | undefined)?.datumIndex;
    const matches = allShapes || sameIndex(index, datumIndex);
    if (root instanceof Shape && !(root instanceof Text) && matches) into.push(root);
    if (root instanceof Group) for (const child of root.children()) datumShapes(child, datumIndex, into, allShapes);
    return into;
}

/** `preferred` where the shapes cover it, else a point in `box` they cover: a thin datum's midpoint can sit on its edge. */
function pointOnShapes(shapes: Shape[], preferred: CanvasPoint, box: BBox) {
    if (shapes.length === 0 || covers(shapes, preferred)) return preferred;
    return pointCoveredBy(shapes, box) ?? preferred;
}

const covers = (shapes: Shape[], point: CanvasPoint) =>
    shapes.some((shape) => {
        const { x, y } = Transformable.fromCanvasPoint(shape, point);
        return shape.containsPoint(x, y);
    });

/** Scans the box on a grid, centre outwards, for a point the shapes cover. */
function pointCoveredBy(shapes: Shape[], box: { x: number; y: number; width: number; height: number }) {
    if (shapes.length === 0) return;
    return pointWhere((point) => covers(shapes, point), box);
}

/** Scans the box on a grid, centre outwards, for a point that passes `test`. */
function pointWhere(
    test: (point: CanvasPoint) => boolean,
    box: { x: number; y: number; width: number; height: number }
) {
    const steps = 16;
    const offsets = Array.from({ length: steps + 1 }, (_, i) => i / steps).sort(
        (a, b) => Math.abs(a - 0.5) - Math.abs(b - 0.5)
    );
    for (const fx of offsets) {
        for (const fy of offsets) {
            const point = { canvasX: box.x + fx * box.width, canvasY: box.y + fy * box.height };
            if (test(point)) return point;
        }
    }
}

/** The middle datum of the first visible series, away from the edges and slivers, where the series exposes node data. */
function middleDatum(chart: ChartOrProxy<any>) {
    const seriesIndex = getAllSeries(chart).findIndex((series) => series.visible);
    if (seriesIndex < 0 || !hasSeriesNodeData(chart, seriesIndex)) return;
    const nodeData = getSeriesNodeData<HighlightNodeDatum>(chart, seriesIndex);
    const datum = nodeData[Math.floor(nodeData.length / 2)];
    if (datum?.midPoint == null) return;
    const { id: seriesId } = getSeriesAt(chart, seriesIndex);
    const shapes = datumShapesOf(chart, { seriesId, datumIndex: datum.datumIndex });
    const box = BBox.merge(shapes.map((shape) => Transformable.toCanvas(shape)));
    const point = pointOnShapes(shapes, getSeriesMidPointCanvas(chart, seriesIndex, datum), box);
    return { seriesId, datumIndex: datum.datumIndex, point };
}

/** A datum to point at: the middle one where the series exposes it, else the first that keyboard focus reaches. */
async function datumTarget(chart: AgChartInstance<any>, driver: ConformanceDriver) {
    const middle = middleDatum(chart);
    if (middle) return middle;
    await driver.tabIn();
    // Tabbing in resumes where an earlier case left keyboard focus, so start from the first datum. Home pans a
    // chart with a viewport (organization) instead.
    if (!chartHasViewportSupport(chart)) await driver.pressKey('Home');
    await driver.pressKey('ArrowRight');
    const target = { ...highlighted(chart), point: focusedDatumPoint(chart) };
    await leaveKeyboardFocus(driver);
    return target;
}

function highlighted(chart: ChartOrProxy<any>): ItemRef {
    const active = getActiveHighlight(chart);
    return { seriesId: active?.series?.id, datumIndex: active?.datumIndex };
}

const canvasXY = ({ canvasX, canvasY }: CanvasPoint): [number, number] => [canvasX, canvasY];
const hoverAt = (driver: ConformanceDriver, { canvasX, canvasY }: CanvasPoint) => driver.hover(canvasX, canvasY);
const clickAt = (driver: ConformanceDriver, { canvasX, canvasY }: CanvasPoint) => driver.click(canvasX, canvasY);

async function expectClearedBy(chart: AgChartInstance<any>, leave: () => Promise<void>) {
    await leave();
    expect(getActiveHighlight(chart)).toBeUndefined();
    expect(chartTooltip(chart).presented).toBe(false);
}

// A series with a tooltip or keyboard focus responds to the pointer; the background map series do neither.
const isInteractive = ({ capabilities }: SeriesConformanceFixture) => capabilities.tooltip || capabilities.keyboard;

/** Whether the hover picked `target`, or a datum drawn over it at the pointer (overlapping scatter markers). */
function picksTarget(chart: ChartOrProxy<any>, target: ItemRef & { point: CanvasPoint }) {
    const picked = highlighted(chart);
    if (sameItem(picked, target)) return true;
    return (
        picked.seriesId != null &&
        covers(datumShapesOf(chart, picked), target.point) &&
        covers(datumShapesOf(chart, target), target.point)
    );
}

type ShapeAlpha = { opacity: number; fillOpacity: number; strokeOpacity: number };
/** A hierarchy datum's path of child indices from the root, whose first entry names its branch. */
type DatumPath = { path?: number[] };

const branchOf = (shape: Shape | undefined) => (shape?.datum as DatumPath | undefined)?.path;

// A shape with no datum (an area fill, the one path of an HLC series) stands for its series as a whole.
const WHOLE_SERIES = 'whole series';

const compositedOpacity = (node: Node) => {
    let opacity = 1;
    for (const ancestor of node.traverseUp(true)) opacity *= (ancestor as { opacity?: number }).opacity ?? 1;
    return opacity;
};

/** The opacity each drawn shape is composited at, with its fill and stroke opacity, keyed by shape. */
function datumAlphas(chart: ChartOrProxy<any>) {
    const alphas = new Map<Node, ShapeAlpha & ItemRef & DatumPath>();
    for (const [index, series] of getAllSeries(chart).entries()) {
        for (const group of getSeriesRenderGroups(chart, index)) {
            for (const shape of datumShapes(group, undefined, [], true)) {
                const datumIndex = (shape.datum as { datumIndex?: unknown } | undefined)?.datumIndex ?? WHOLE_SERIES;
                const { fillOpacity, strokeOpacity } = shape;
                const path = branchOf(shape);
                const alpha = { seriesId: series.id, datumIndex, path, fillOpacity, strokeOpacity };
                alphas.set(shape, { ...alpha, opacity: compositedOpacity(shape) });
            }
        }
    }
    return alphas;
}

const isDimmed = (before: ShapeAlpha, after: ShapeAlpha) =>
    after.opacity < before.opacity - 1e-6 ||
    after.fillOpacity < before.fillOpacity - 1e-6 ||
    after.strokeOpacity < before.strokeOpacity - 1e-6;

const itemKey = ({ seriesId, datumIndex }: ItemRef) => `${seriesId}[${JSON.stringify(datumIndex)}]`;

/** Whether the dimming of `item` is judged: the hovered series as a whole has no single bucket. */
const isJudged = (item: ItemRef, target: ItemRef) =>
    !sameItem(item, target) && !(item.datumIndex === WHOLE_SERIES && item.seriesId === target.seriesId);

/**
 * The items other than `target` whose shapes the hover dimmed, as `seriesId[datumIndex]`. Dimming read from opacity,
 * fill opacity and stroke opacity: a highlight style that dims through the alpha of a fill colour would not register.
 */
function dimmedItems(before: Map<Node, ShapeAlpha & ItemRef>, after: Map<Node, ShapeAlpha & ItemRef>, target: ItemRef) {
    const dimmed = new Set<string>();
    for (const [node, alpha] of after) {
        const previous = before.get(node);
        if (previous == null || !isJudged(alpha, target) || !isDimmed(previous, alpha)) continue;
        dimmed.add(itemKey(alpha));
    }
    return [...dimmed].sort((a, b) => a.localeCompare(b));
}

type HighlightBucket = 'unhighlightedItem' | 'unhighlightedBranch' | 'unhighlightedSeries';
type HighlightOpacities = {
    highlight?: Partial<Record<HighlightBucket, { opacity?: number; fillOpacity?: number; strokeOpacity?: number }>>;
};

/**
 * The highlight bucket that styles `item` while `target` is hovered: another series takes `unhighlightedSeries`; in a
 * hierarchy series an item under another branch takes `unhighlightedBranch`, one in the same branch `unhighlightedItem`
 * and the root none; elsewhere another item of the series takes `unhighlightedItem`.
 */
function bucketOf(item: ItemRef & DatumPath, target: ItemRef & DatumPath): HighlightBucket | undefined {
    if (item.seriesId !== target.seriesId) return 'unhighlightedSeries';
    if (item.path == null || target.path == null) return 'unhighlightedItem';
    if (item.path.length === 0 || target.path.length === 0) return;
    return item.path[0] === target.path[0] ? 'unhighlightedItem' : 'unhighlightedBranch';
}

/** The drawn items other than `target` that the resolved highlight options dim, as `seriesId[datumIndex]`. */
function itemsOptionsDim(
    chart: ChartOrProxy<any>,
    alphas: Map<Node, ShapeAlpha & ItemRef & DatumPath>,
    hovered: ItemRef
) {
    const [hoveredShape] = datumShapesOf(chart, hovered);
    const target = { ...hovered, path: branchOf(hoveredShape) };
    const hoversGroup = ((hoveredShape?.datum as { children?: unknown[] } | undefined)?.children?.length ?? 0) > 0;
    type Parts = HighlightOpacities & { tile?: HighlightOpacities; group?: HighlightOpacities };
    const dims = (item: ItemRef) => {
        const bucket = bucketOf(item, target);
        if (bucket == null) return false;
        const options = getSeriesOptions<Parts>(chart, seriesIndexOf(chart, item.seriesId));
        // A treemap styles every item from `group.highlight` while a group is hovered, else from `tile.highlight`.
        const highlight = (hoversGroup ? options.group : undefined) ?? options.tile ?? options;
        const { opacity = 1, fillOpacity = 1, strokeOpacity = 1 } = highlight.highlight?.[bucket] ?? {};
        return Math.min(opacity, fillOpacity, strokeOpacity) < 1;
    };
    const expected = new Set<string>();
    for (const item of alphas.values()) {
        if (isJudged(item, target) && dims(item)) expected.add(itemKey(item));
    }
    return [...expected].sort((a, b) => a.localeCompare(b));
}

/** One-series fixtures whose other items the scene does not draw as shapes with a datum, so no dimming is judged. */
const NO_DIMMING_TO_JUDGE: Record<string, string> = {
    heatmap: 'its cells are not shapes',
    hlc: 'one path',
    'linear-gauge': 'one datum',
    organization: 'its cards carry no datum',
    'radar-area': 'one path',
    'radial-gauge': 'one datum',
    'range-area': 'one path',
};

const C4_HOVER: SharedConformanceCase = {
    name: 'C4 hover shows the highlight, the tooltip and the series cursor',
    applies: isInteractive,
    run: async ({ fixture, chart, canvas, driver }: SharedCaseContext) => {
        await resetInput(chart, driver);
        const target = await datumTarget(chart, driver);
        expect(target.seriesId, 'a datum to hover').toBeDefined();
        const alphas = datumAlphas(chart);
        const judged = [...alphas.values()].filter((item) => isJudged(item, target));
        expect(judged.length === 0, 'no item whose dimming is judged').toBe(fixture.seriesType in NO_DIMMING_TO_JUDGE);
        await hoverAt(driver, target.point);

        expect(
            picksTarget(chart, target),
            `hover picks ${JSON.stringify(highlighted(chart))}, not ${JSON.stringify(target)} or a datum drawn over it`
        ).toBe(true);
        expect(dimmedItems(alphas, datumAlphas(chart), target), 'the items the hover dims').toEqual(
            itemsOptionsDim(chart, alphas, target)
        );
        const tooltip = chartTooltip(chart);
        expect(tooltip.presented).toBe(fixture.capabilities.tooltip);
        expect(tooltip.text.trim() !== '', 'tooltip text').toBe(fixture.capabilities.tooltip);
        // A datum a click acts on (an organization node collapses) offers the pointer, whatever the series cursor.
        const { cursor = 'default' } = getSeriesOptions<{ cursor?: string }>(
            chart,
            seriesIndexOf(chart, target.seriesId)
        );
        expect(getCursor(chart)).toBe(fixture.capabilities.clickAction ? 'pointer' : cursor);
        await compareImageSnapshot(chart, canvas, fixture.imageSnapshotDefaults);

        // Three clicks in place keep the hover: a stale pick can survive two and drop it on the third.
        if (!fixture.capabilities.clickAction) {
            const hovered = highlighted(chart);
            for (const click of [1, 2, 3]) {
                await clickAt(driver, target.point);
                expect(highlighted(chart), `click ${click}`).toEqual(hovered);
                expect(chartTooltip(chart), `click ${click}`).toEqual(tooltip);
            }
        }

        await expectClearedBy(chart, () => driver.leave());
        expect(getCursor(chart)).toBe('default');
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
        await resetInput(chart, driver);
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
        await leaveKeyboardFocus(driver);
        await clickAt(driver, moved);
        expect(drawnNodes(), 'a second click restores the drawn nodes').toEqual(nodes);
        // The zoom state is the viewport, which re-anchors on the datum.
        expect({ ...chart.getState(), zoom: undefined }).toEqual({ ...state, zoom: undefined });
    },
};

function seriesIndexOf(chart: ChartOrProxy<any>, seriesId: string | undefined) {
    const index = getAllSeries(chart).findIndex(({ id }) => id === seriesId);
    expect(index, `series ${seriesId}`).toBeGreaterThanOrEqual(0);
    return index;
}

// The driver's leave() removes the exit delays, so the blur's unhighlight is not left pending on a timer.
async function leaveKeyboardFocus(driver: ConformanceDriver) {
    await driver.leave();
    await driver.tabOut();
    await driver.leave();
}

/** Starts a case with no hover, no keyboard focus and the pointer off the chart, whatever an earlier case left. */
async function resetInput(chart: ChartOrProxy<any>, driver: ConformanceDriver) {
    await leaveKeyboardFocus(driver);
    dispatchPointerLeaveEvents(chart);
    await driver.settle();
}

const C6_KEYBOARD_FOCUS: SharedConformanceCase = {
    name: 'C6 keyboard focus reaches a datum, and the tooltip and focus box agree with it',
    applies: ({ capabilities }) => capabilities.keyboard,
    run: async ({ fixture, chart, driver }: SharedCaseContext) => {
        await resetInput(chart, driver);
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
        expect(highlighted(chart), 'hover at the focused datum picks it').toEqual(keyboard);
        expect(chartTooltip(chart), 'hover tooltip').toEqual(keyboardTooltip);

        await leaveKeyboardFocus(driver);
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
    const ids = getAllSeries(chart)
        .map((series, index) => ({ series, index }))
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
        await resetInput(chart, chartDriver);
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
    for (const group of getSeriesRenderGroups(chart, seriesIndexOf(chart, seriesId))) {
        shapePaints(group, paints);
    }
    return paints;
}

/** What an item legend entry's own datum draws, or the whole series for a series legend entry. */
function legendItemPaints(chart: ChartOrProxy<any>, { seriesId, itemId }: { seriesId?: string; itemId?: unknown }) {
    if (typeof itemId !== 'number') return seriesPaints(chart, seriesId!);
    return new Set(datumShapesOf(chart, { seriesId, datumIndex: itemId }).flatMap(paintsOf));
}

// Scoped to the chart, as a chart another test leaves behind keeps its own legend buttons in the page.
function legendButtons(chart: ChartOrProxy<any>) {
    return Array.from(
        getCanvasProxyElement(chart).querySelectorAll<HTMLButtonElement>('.ag-charts-proxy-legend-toolbar button')
    );
}

/** Toggles a legend item from the keyboard, so that focus leaves the series area as it does for a keyboard user. */
async function toggleLegendItemByKeyboard(chart: AgChartInstance<any>, index: number) {
    const button = legendButtons(chart)[index];
    expect(button, `legend button ${index}`).toBeDefined();
    button.focus();
    await clickElementAction(button)(chart);
}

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

/** Legend items whose swatches are known not to match what their datum draws, by series type and finding id. */
const SWATCH_MISMATCH_FINDINGS: Partial<Record<string, { finding: string; labels: string[] }>> = {
    // F-14: cone-funnel draws its stages as one band fewer, so the last stage's swatch colour is drawn nowhere.
    'cone-funnel': { finding: 'F-14', labels: ['Paid'] },
};

// Keyboard focus enters on the first datum, and ArrowRight takes it to the datum of this data row.
const FOCUSED_ROW = 1;

/**
 * Drops the second series' value in the focused row, so that hiding the first series leaves focus on an index the next
 * series has no datum at.
 */
function withGapInNextSeries(options: SeriesConformanceFixtureOptions) {
    const { data, series = [] } = options as { data?: object[]; series?: Array<{ yKey?: string; data?: unknown }> };
    const yKey = series[1]?.yKey;
    if (!Array.isArray(data) || data.length <= FOCUSED_ROW + 1 || yKey == null || series.some((s) => s.data != null)) {
        return options;
    }
    const withoutValue = (row: object) => {
        const copy: Record<string, unknown> = { ...row };
        delete copy[yKey];
        return copy;
    };
    return { ...options, data: data.map((row, index) => (index === FOCUSED_ROW ? withoutValue(row) : row)) };
}

const C7_LEGEND_TOGGLE: FreshConformanceCase = {
    name: 'C7 a legend toggle hides the item from the tooltip, picking and focus, and toggling back restores the chart',
    // A static legend shows its items and their swatches, but they do not toggle.
    applies: ({ capabilities }) => ['series', 'item', 'static'].includes(capabilities.legend),
    run: async ({ fixture, canvas, create, driver: driverFor }: FreshCaseContext) => {
        const chart = await create(withLegend(withGapInNextSeries(fixture.options), { tooltip: { mode: 'shared' } }));
        const driver = driverFor(chart);
        await resetInput(chart, driver);
        const items = legendItems(chart);
        expect(items.length).toBeGreaterThan(0);

        const undrawn: Array<{ label: string; paints: string[] }> = [];
        for (const item of items) {
            const swatch = swatchPaints(item.node);
            expect(swatch.size, `${item.label} swatch`).toBeGreaterThan(0);
            const paints = legendItemPaints(chart, item);
            const missing = [...swatch].filter((paint) => !paints.has(paint));
            if (missing.length > 0) undrawn.push({ label: item.label, paints: missing });
        }
        // A finding is exempt only for its own items and only while it reproduces, so fixing it fails here until its
        // entry is removed.
        const known = SWATCH_MISMATCH_FINDINGS[fixture.seriesType];
        expect(
            undrawn.map(({ label }) => label),
            `swatch colours their item does not draw: ${JSON.stringify(undrawn)}, known: ${JSON.stringify(known ?? null)}`
        ).toEqual(known?.labels ?? []);
        const toggles = fixture.capabilities.legend !== 'static';
        expect(getLegendItemCursors(chart)).toEqual(items.map(() => (toggles ? 'pointer' : 'default')));
        if (!toggles) return;

        const states = getLegendItemStates(chart);
        await expectUnchangedBy({ chart, canvas }, () => hideAndRestore(chart, driver, items));
        expect(getLegendItemStates(chart)).toEqual(states);
    },
};

async function hideAndRestore(
    chart: AgChartInstance<any>,
    driver: ConformanceDriver,
    items: ReturnType<typeof legendItems>
) {
    await driver.tabIn();
    await driver.pressKey('ArrowRight');
    const focused = highlighted(chart);
    const focusedPoint = focusedDatumPoint(chart);
    const hiddenIndex = items.findIndex((item) => isOnHidden(focused, item));
    expect(hiddenIndex, 'the legend item of the focused datum').toBeGreaterThanOrEqual(0);
    const hidden = items[hiddenIndex];

    await toggleLegendItemByKeyboard(chart, hiddenIndex);
    expect(getLegendItemStates(chart)[hiddenIndex]).toMatchObject({ enabled: false, checked: false });

    // Shift+Tab from the legend back to the series area, which refreshes the focus in place rather than stepping.
    await driver.tabIn();
    // With the only series hidden there is nothing left to focus.
    const anyVisible = getAllSeries(chart).some((series) => series.visible);
    const active = keyboardActive(chart);
    expect(active != null, 'keyboard focus reaches a visible item').toBe(anyVisible);
    expect(isOnHidden(active ?? {}, hidden), 'keyboard focus on the hidden item').toBe(false);
    expect(chartTooltip(chart).rowLabels).not.toContain(hidden.label);
    const box = anyVisible ? getFocusIndicatorCanvasBBox(chart) : undefined;
    expect(box?.containsPoint(...canvasXY(focusedDatumPoint(chart))) ?? true, 'focus box on the datum').toBe(true);
    // Another item takes the space of a hidden pie sector, so only a hidden series leaves its point empty.
    const hidesSeries = typeof hidden.itemId !== 'number';
    expect(hidesSeries && box?.containsPoint(...canvasXY(focusedPoint)), 'focus box on the hidden series').not.toBe(
        true
    );
    for (const key of ['ArrowRight', 'ArrowDown']) {
        await driver.pressKey(key);
        expect(isOnHidden(keyboardActive(chart) ?? {}, hidden), `${key} onto the hidden item`).toBe(false);
    }
    await leaveKeyboardFocus(driver);

    await hoverAt(driver, focusedPoint);
    expect(isOnHidden(highlighted(chart), hidden), 'hover on the hidden item').toBe(false);
    expect(chartTooltip(chart).rowLabels).not.toContain(hidden.label);
    await driver.leave();

    await toggleLegendItemByKeyboard(chart, hiddenIndex);
    await leaveKeyboardFocus(driver);
}

const SHARED_NAME = 'Shared';
const OWN_NAME = 'Own';

const supportsLegendItemName = ({ seriesType }: SeriesConformanceFixture) =>
    'legendItemName' in (ModuleRegistry.getSeriesModule(seriesType)?.options ?? {});

/**
 * Whether the first two series of each fixture give their legend markers the same fill. Items sharing a name are
 * expected to share it, so a chart whose two differ warns once. Pinned per fixture: palette colours differ by series,
 * the scatter fixture sets one colour on every series, and map-line draws no marker fill.
 */
const SHARED_LEGEND_FILL: Record<string, 'same' | 'different'> = {
    area: 'different',
    bar: 'different',
    'box-plot': 'different',
    bubble: 'different',
    hlc: 'different',
    line: 'different',
    'map-line': 'same',
    'map-marker': 'different',
    nightingale: 'different',
    'radar-area': 'different',
    'radar-line': 'different',
    'radial-bar': 'different',
    'radial-column': 'different',
    'range-area': 'different',
    'range-bar': 'different',
    scatter: 'same',
};

const C7_LEGEND_ITEM_NAME: FreshConformanceCase = {
    name: 'C7 series sharing a legendItemName show it on their legend items and toggle together',
    applies: (fixture) =>
        fixture.kind === 'chart' && fixture.capabilities.legend === 'series' && supportsLegendItemName(fixture),
    run: async ({ fixture, create, driver }: FreshCaseContext) => {
        const options = fixture.options as AgChartOptions;
        const [first, second = first, third = first, ...rest] = options.series ?? [];
        const names = [SHARED_NAME, SHARED_NAME, OWN_NAME];
        const series = [first, second, third, ...rest].map((s, index) =>
            index < names.length ? { ...s, legendItemName: names[index] } : s
        );
        expect(SHARED_LEGEND_FILL[fixture.seriesType], `${fixture.seriesType} in SHARED_LEGEND_FILL`).toBeDefined();
        const chart = await create(withLegend({ ...options, series } as AgChartOptions));
        await resetInput(chart, driver(chart));

        const items = legendItems(chart);
        expect(items.slice(0, 3).map(({ label }) => label)).toEqual(names);
        expectWarningMessages(
            SHARED_LEGEND_FILL[fixture.seriesType] === 'same'
                ? []
                : [
                      `AG Charts - legend item '${SHARED_NAME}' has multiple fill colours, this may cause unexpected behaviour.`,
                  ]
        );

        const buttons = legendButtons(chart);
        const count = buttons.length;
        expect(buttons.slice(0, 3).map((button) => button.textContent)).toEqual(
            names.map((name, index) => `${name}, Legend item ${index + 1} of ${count}`)
        );

        const checked = () => buttons.map((button) => button.getAttribute('aria-checked'));
        const visible = () => getAllSeries(chart).map((s) => s.visible);
        const before = { checked: checked(), visible: visible() };
        expect(before.checked.slice(0, 3)).toEqual(['true', 'true', 'true']);

        await clickElementAction(buttons[0])(chart);
        expect(checked()).toEqual(['false', 'false', ...before.checked.slice(2)]);
        expect(visible()).toEqual([false, false, ...before.visible.slice(2)]);

        await clickElementAction(buttons[0])(chart);
        expect({ checked: checked(), visible: visible() }).toEqual(before);
    },
};

export const INTERACTION_SHARED_CASES: SharedConformanceCase[] = [C4_HOVER, C6_KEYBOARD_FOCUS];

export const INTERACTION_FRESH_CASES: FreshConformanceCase[] = [
    C4_SHARED_TOOLTIP,
    C5_CLICK_ACTION,
    C7_LEGEND_TOGGLE,
    C7_LEGEND_ITEM_NAME,
];
