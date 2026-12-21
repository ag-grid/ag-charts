import {
    type AgCartesianAxisOptions,
    type AgChartInstance,
    type AgChartOptions,
    AgCharts,
    type AgGaugeOptions,
} from 'ag-charts-community';
import {
    type ChartOrProxy,
    type PhasedPropertyExpectation,
    type SceneGeometrySample,
    type SceneNodeExpectation,
    type ScenePropertyExpectation,
    type TrajectoryExpectation,
    deproxy,
    extractImageData,
    mockCssColors,
    prepareTestOptions,
    setupMockCanvas,
    waitForChartStability,
} from 'ag-charts-community-test';
import { Group, Rect, Shape } from 'ag-charts-core';
import { testLogger } from 'ag-charts-test';

import type { InsetNumberAxisOptions } from '../axes/inset-number/insetNumberAxisTypes';
import { DEFAULT_CONTEXT_MENU_CLASS } from '../features/context-menu/contextMenuStyles';
import { HeatmapCellBatch } from '../series/heatmap/heatmapCellBatch';
import { setupEnterpriseModules } from '../setup';

setupEnterpriseModules();

// Frame-trajectory spec fragments shared by the funnel-family suites (funnel, cone-funnel, pyramid).

// Non-vacuous only alongside a frame-0 collapsed guard (see funnelLabelOpacities).
export const funnelLabelFadeIn: PhasedPropertyExpectation = {
    during: ['add', 'trailing'],
    expect: ['increases', 'bounded'],
    settlesAt: 1,
};

// A path revealing from a collapsed edge; omit `during` to check across the whole trajectory.
export function funnelPathReveal(during?: PhasedPropertyExpectation['during']): SceneNodeExpectation {
    const phase = (expectation: readonly TrajectoryExpectation[]): ScenePropertyExpectation =>
        during == null ? expectation : { during, expect: expectation };
    return {
        width: phase(['increases', 'progresses', 'bounded']),
        x: phase(['decreases', 'bounded']),
        'top@0': phase(['degenerate']),
        'top@1': phase(['degenerate']),
        'top@2': phase(['degenerate']),
        'top@3': phase(['degenerate']),
        'top@4': phase(['degenerate']),
    };
}

// Opacities of the labels matched by `isLabelKey` on a single frame, for guarding funnelLabelFadeIn
// against vacuous passes. Kept `expect`-free since enterprise `src/test` is linted as shippable source.
export function funnelLabelOpacities(frame: SceneGeometrySample, isLabelKey: (key: string) => boolean): number[] {
    return [...frame].filter(([key]) => isLabelKey(key)).map(([, props]) => props.opacity);
}

export function prepareEnterpriseTestOptions<T extends AgChartOptions<any, any>>(
    options: T,
    container?: HTMLElement
): T;
export function prepareEnterpriseTestOptions<T extends AgGaugeOptions>(options: T, container?: HTMLElement): T;
export function prepareEnterpriseTestOptions<T extends AgChartOptions<any, any> | AgGaugeOptions>(
    options: T,
    container = document.body
) {
    options.animation ??= { enabled: false };
    return prepareTestOptions(options as any, container);
}

/** The open context menu's item whose text contains `label`; throws when there is none. */
export function findContextMenuItem(label: string): HTMLElement {
    const items = Array.from(
        document.body.getElementsByClassName(`${DEFAULT_CONTEXT_MENU_CLASS}__item`) as HTMLCollectionOf<HTMLElement>
    );
    const item = items.find(({ textContent }) => textContent?.includes(label));
    if (item == null) {
        throw new Error(`no context menu item labelled "${label}"`);
    }
    return item;
}

/**
 * The canonical enterprise chart factory for tests. Returns the public `AgChartInstance`; wrap the result in `deproxy()`
 * where a test needs chart internals, so that the internal access is visible at the call site.
 */
export async function createEnterpriseChart<T extends AgChartOptions<any, any>>(
    options: T,
    container?: HTMLElement
): Promise<AgChartInstance> {
    options = prepareEnterpriseTestOptions({ ...options }, container);
    const chart = AgCharts.create(options as any);
    await waitForChartStability(chart);
    return chart;
}

/** Like `createEnterpriseChart`, but without the test theme, so the stock `theme` reaches the series unchanged. */
export async function createStockThemedChart(
    options: AgChartOptions,
    theme: NonNullable<AgChartOptions['theme']>
): Promise<AgChartInstance> {
    const chart = AgCharts.create({ width: 600, height: 400, animation: { enabled: false }, ...options, theme });
    await waitForChartStability(chart);
    return chart;
}

// Call at most once per test: the mock canvas only tracks the first chart created per test.
export async function renderEnterpriseChartImage(
    ctx: Parameters<typeof extractImageData>[0],
    options: AgChartOptions
): Promise<ReturnType<typeof extractImageData>> {
    const chart = await createEnterpriseChart(options);
    const image = extractImageData(ctx);
    chart.destroy();
    return image;
}

/**
 * Sets up the two jsdom shims a CSS-variable itemStyler test needs, and returns one restore function
 * that undoes both:
 *
 * 1. jsdom's `CSSStyleDeclaration` rejects `var(--x)` for colour-typed properties, whereas real
 *    browsers accept the syntax and defer resolution to computed-style time. Options validation
 *    (`isColor` in ag-charts-core, via `Option().style.color`) relies on that leniency, so without it
 *    the raw `var()` string is rejected before CSS-variable resolution ever runs.
 * 2. jsdom cannot compute what a `var(--x)` colour resolves to; `vars` supplies the colour of each variable.
 *
 * A detached `container` is attached for the duration, as a colour only resolves against an attached one.
 */
export function mockCssVarColorSupport(container: HTMLElement, vars: Record<string, string>): () => void {
    const descriptor = Object.getOwnPropertyDescriptor(CSSStyleDeclaration.prototype, 'color')!;
    const varColors = new WeakMap<CSSStyleDeclaration, string>();

    Object.defineProperty(CSSStyleDeclaration.prototype, 'color', {
        configurable: true,
        get(this: CSSStyleDeclaration) {
            return varColors.get(this) ?? descriptor.get!.call(this);
        },
        set(this: CSSStyleDeclaration, value: string) {
            if (typeof value === 'string' && value.startsWith('var(')) {
                varColors.set(this, value);
            } else {
                varColors.delete(this);
                descriptor.set!.call(this, value);
            }
        },
    });

    const attached = !container.isConnected;
    if (attached) document.body.append(container);

    const colors: Record<string, string> = {};
    for (const name of Object.keys(vars)) {
        colors[`var(${name})`] = vars[name];
    }
    const probe = mockCssColors(colors);

    return () => {
        Object.defineProperty(CSSStyleDeclaration.prototype, 'color', descriptor);
        probe.mockRestore();
        if (attached) container.remove();
    };
}

/** The `Rect` each cell of a batch stands in for, which holds what the cell paints. */
function pushBatchCellRects(batch: HeatmapCellBatch, rects: Shape[]) {
    for (let index = 0; index < batch.size; index++) {
        const { x, y, width, height, fill, opacity } = batch.readCell(index);
        const rect = new Rect();
        Object.assign(rect, { x, y, width, height, fill, fillOpacity: opacity, crisp: batch.crisp });
        rects.push(rect);
    }
}

/**
 * Every `Shape` under `root`, for checking the drop shadow a series applies to its drawn shapes, with one `Rect` for
 * each cell of a batched node. Kept `expect`-free since enterprise `src/test` is linted as shippable source.
 */
export function collectShapes(root: Group): Shape[] {
    const shapes: Shape[] = [];
    for (const node of root.descendants()) {
        if (node instanceof Shape) {
            shapes.push(node);
        } else if (node instanceof HeatmapCellBatch && node.visible) {
            // A loop rather than a spread, since a large batch has more cells than a call can take as arguments.
            pushBatchCellRects(node, shapes);
        }
    }
    return shapes;
}

/**
 * How `shapes` draw their stroke: the `lineDash` values still left as something other than an array, which the canvas
 * rejects, and the distinct dashed arrays among the rest, each as its `on,off,...` string. Kept `expect`-free as above.
 */
export function drawnLineDashes(shapes: Shape[]): { unresolved: unknown[]; drawn: Set<string> } {
    const unresolved: unknown[] = [];
    const drawn = new Set<string>();
    for (const shape of shapes) {
        const dash: unknown = shape.lineDash;
        if (Array.isArray(dash)) {
            if (dash.some((length) => length > 0)) drawn.add(dash.join());
        } else if (dash != null) {
            unresolved.push(dash);
        }
    }
    return { unresolved, drawn };
}

/** The theme-resolved `shadow` defaults of a fill series: present but disabled. */
export const DEFAULT_DISABLED_SHADOW = {
    enabled: false,
    xOffset: 3,
    yOffset: 3,
    blur: 5,
    fill: '#000',
    fillOpacity: 0.5,
};

/** The shadow the series tests turn on. */
export const SHADOW = { enabled: true, fill: 'rgba(0, 0, 0, 0.6)', xOffset: 6, yOffset: 6, blur: 8 };

/** A smaller shadow than `SHADOW`, for the tests that turn on a second, distinct shadow (flow-proportion, map-shape, waterfall). */
export const SMALL_SHADOW = { enabled: true, fill: 'rgba(0, 0, 0, 0.6)', xOffset: 4, yOffset: 4, blur: 6 };

/** A red shadow with no offset or blur, so a node test sees the shadow as exactly the node's own pixels. */
export const RED_SHADOW = { enabled: true, fill: 'rgba(255, 0, 0, 1)', xOffset: 0, yOffset: 0, blur: 0 };

export const shadowedShapes = (group: Group) => collectShapes(group).filter((shape) => shape.fillShadow?.enabled);

/** A box-plot or candlestick item, whose whisker path and direction are private to the node class. */
export interface WhiskerItemNode extends Shape {
    readonly wickPath: { isEmpty(): boolean };
    readonly horizontal?: boolean;
}

/** The drawn item nodes of the first series; `TNode` names the node class's fields a test reads beyond `Shape`. */
export function itemNodes<TNode extends Shape = Shape>(chartOrProxy: ChartOrProxy<any>): TNode[] {
    return collectShapes(deproxy(chartOrProxy).series[0].contentGroup) as TNode[];
}

type MockCanvas = ReturnType<typeof setupMockCanvas>;

/** Renders `node` over a white background, at `pixelRatio` when the mock canvas is sized in device pixels. */
export function renderNode(canvasCtx: MockCanvas, node: Shape, pixelRatio = 1) {
    const { width, height } = canvasCtx.nodeCanvas;
    const ctx = canvasCtx.getRenderContext2D();
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, width, height);

    if (pixelRatio !== 1) {
        const layerManager = { canvas: { pixelRatio, width: width / pixelRatio, height: height / pixelRatio } };
        Object.defineProperty(node, 'layerManager', { get: () => layerManager, configurable: true });
    }

    const renderCtx = {
        ctx,
        direction: 'ltr' as const,
        width,
        height,
        devicePixelRatio: pixelRatio,
        logger: testLogger,
        debugNodes: {},
    };
    ctx.save();
    ctx.scale(pixelRatio, pixelRatio);
    node.preRender(renderCtx);
    node.render(renderCtx);
    ctx.restore();
}

/**
 * Renders `nodes` over a white background as one batch of a group that casts its shadows with a single blur, `draws`
 * times, so that a draw after the first can blit the shadows that the group kept.
 */
export function renderShadowBatch(canvasCtx: MockCanvas, nodes: readonly Shape[], draws = 1) {
    const { width, height } = canvasCtx.nodeCanvas;
    const ctx = canvasCtx.getRenderContext2D();

    const group = new Group({ name: 'shadow-batch' });
    group.batchShadows = true;
    for (const node of nodes) group.appendChild(node);

    const renderCtx = {
        ctx,
        direction: 'ltr' as const,
        width,
        height,
        devicePixelRatio: 1,
        logger: testLogger,
        debugNodes: {},
    };
    for (let i = 0; i < draws; i++) {
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, width, height);
        group.preRender(renderCtx);
        group.render(renderCtx);
    }
    // The group keeps a scratch canvas for the batch, which it gives up once it has no casters.
    for (const node of nodes) node.fillShadow = undefined;
    group.preRender(renderCtx);
}

/** The device-pixel columns that hold at least one opaque black pixel. */
export function blackColumns(canvasCtx: MockCanvas) {
    const { width, height } = canvasCtx.nodeCanvas;
    const { data } = canvasCtx.getRenderContext2D().getImageData(0, 0, width, height);
    const columns = new Set<number>();
    for (let i = 0; i < data.length; i += 4) {
        if (data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 0 && data[i + 3] === 255) {
            columns.add((i / 4) % width);
        }
    }
    return [...columns].sort((a, b) => a - b);
}

/** Whether the leftmost `columns` device-pixel columns are all still the opaque white background. */
export function leftEdgeIsWhite(canvasCtx: MockCanvas, columns = 2) {
    const { width, height } = canvasCtx.nodeCanvas;
    const { data } = canvasCtx.getRenderContext2D().getImageData(0, 0, width, height);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < columns; x++) {
            const i = (y * width + x) * 4;
            if (data[i] !== 255 || data[i + 1] !== 255 || data[i + 2] !== 255 || data[i + 3] !== 255) return false;
        }
    }
    return true;
}

/** Whether every device pixel is still the opaque white background. */
export function allWhite(canvasCtx: MockCanvas) {
    return leftEdgeIsWhite(canvasCtx, canvasCtx.nodeCanvas.width);
}

/**
 * The RGBA of the device pixel at (`x`, `y`). The mock canvas is the render target of the first chart a test creates,
 * so a test that recreates its chart passes the canvas of the live chart instead.
 */
export function pixelAt(canvasCtx: Pick<MockCanvas, 'getRenderContext2D'>, x: number, y: number) {
    return [...canvasCtx.getRenderContext2D().getImageData(x, y, 1, 1).data];
}

/** A sankey or chord flow of three links, shared by the series glow suites. */
export const FLOW_DATA = [
    { from: 'A', to: 'C', size: 8 },
    { from: 'A', to: 'D', size: 4 },
    { from: 'B', to: 'C', size: 5 },
];
export const WATERFALL_DATA = [
    { x: 'Start', y: 10 },
    { x: 'Down', y: -4 },
    { x: 'Up', y: 6 },
];
export const OHLC_DATA = [
    { x: 'Q1', open: 6, high: 7, low: 3, close: 4 },
    { x: 'Q2', open: 5, high: 7, low: 4, close: 6 },
    { x: 'Q3', open: 4, high: 5, low: 4, close: 4.5 },
];

/** A `Root > A, B > leaves` hierarchy with sizes, shared by the treemap and sunburst shadow suites. */
export const HIERARCHY_SHADOW_DATA = [
    {
        name: 'Root',
        children: [
            {
                name: 'A',
                children: [
                    { name: 'A1', size: 10 },
                    { name: 'A2', size: 6 },
                ],
            },
            {
                name: 'B',
                children: [
                    { name: 'B1', size: 8 },
                    { name: 'B2', size: 4 },
                ],
            },
        ],
    },
];

/** An `inset-number` axis typed as a public axis option, which the axis is not. */
export function insetNumberAxis(options: InsetNumberAxisOptions): AgCartesianAxisOptions {
    return options as unknown as AgCartesianAxisOptions;
}
