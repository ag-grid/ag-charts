import { getOffscreenCanvas } from '../../dom/globalsProxy';

export interface SpreadCanvas {
    readonly canvas: OffscreenCanvas;
    readonly context: OffscreenCanvasRenderingContext2D;
}

const MIN_DIMENSION = 64;

/** Which scratch canvas of a context: the silhouette that a shape dilates, or the canvas that a glow's gap is cut out of. */
export type SpreadCanvasKind = 'silhouette' | 'gap';

const spreadCanvases: Record<SpreadCanvasKind, WeakMap<object, Map<number, SpreadCanvas>>> = {
    silhouette: new WeakMap(),
    gap: new WeakMap(),
};

function bucket(dimension: number, max: number): number {
    return Math.min(Math.max(MIN_DIMENSION, 2 ** Math.ceil(Math.log2(dimension))), Math.max(max, dimension));
}

/**
 * The scratch canvas a shadow `spread` draws its dilated silhouette into. There is one per context (so per layer) and
 * size class, each created the first time a shape of that size is drawn on the context. A canvas that has just been
 * drawn from is copied whole when it is next drawn to, so a canvas as large as the layer would make every shape pay
 * for the layer.
 */
export function getSpreadCanvas(
    ctx: object,
    width: number,
    height: number,
    maxWidth: number,
    maxHeight: number,
    kind: SpreadCanvasKind = 'silhouette'
): SpreadCanvas {
    return getSpreadCanvasOrUndefined(ctx, width, height, maxWidth, maxHeight, kind, true)!;
}

/** As {@link getSpreadCanvas}, but undefined when the browser refuses the canvas's context. Nothing is cached then. */
export function tryGetSpreadCanvas(
    ctx: object,
    width: number,
    height: number,
    maxWidth: number,
    maxHeight: number,
    kind: SpreadCanvasKind = 'silhouette'
): SpreadCanvas | undefined {
    return getSpreadCanvasOrUndefined(ctx, width, height, maxWidth, maxHeight, kind, false);
}

function getSpreadCanvasOrUndefined(
    ctx: object,
    width: number,
    height: number,
    maxWidth: number,
    maxHeight: number,
    kind: SpreadCanvasKind,
    assertContext: boolean
): SpreadCanvas | undefined {
    const store = spreadCanvases[kind];
    let sizes = store.get(ctx);
    if (sizes == null) {
        sizes = new Map();
        store.set(ctx, sizes);
    }

    const canvasWidth = bucket(width, maxWidth);
    const canvasHeight = bucket(height, maxHeight);
    const key = canvasWidth * 0x10000 + canvasHeight;
    let spreadCanvas = sizes.get(key);
    if (spreadCanvas == null) {
        if (assertContext) {
            const OffscreenCanvasCtor = getOffscreenCanvas();
            const canvas = new OffscreenCanvasCtor(canvasWidth, canvasHeight);
            spreadCanvas = { canvas, context: canvas.getContext('2d')! };
        } else {
            spreadCanvas = allocateCanvas(canvasWidth, canvasHeight);
            if (spreadCanvas == null) return;
        }
        sizes.set(key, spreadCanvas);
    }
    return spreadCanvas;
}

/** A canvas and its context, or undefined if the browser can't allocate them. */
export function allocateCanvas(width: number, height: number): SpreadCanvas | undefined {
    const OffscreenCanvasCtor = getOffscreenCanvas();
    const canvas = new OffscreenCanvasCtor(width, height);
    const context = canvas.getContext('2d');
    if (context == null) {
        disposeCanvas(canvas);
        return;
    }
    return { canvas, context };
}

/** Workaround memory allocation quirks in iOS Safari, as for the layer canvases. */
export function disposeCanvas(canvas: OffscreenCanvas) {
    canvas.width = 0;
    canvas.height = 0;
    const copy = partCopies.get(canvas);
    if (copy != null) {
        partCopies.delete(canvas);
        disposeCanvas(copy.canvas);
    }
}

/** The canvas that each canvas has a part copied into, where a part of a canvas casts no shadow. */
const partCopies = new WeakMap<OffscreenCanvas, SpreadCanvas>();

let shadowOfPart: boolean | undefined;

/** Makes {@link getShadowSource} take `casts` as whether a part of a canvas casts a shadow, or probe again if it is undefined. */
export function overrideShadowOfPart(casts?: boolean) {
    shadowOfPart = casts;
}

/**
 * Whether a part of a canvas, drawn outside the canvas that it is drawn on, casts a shadow onto it. Safari clips the draw of a
 * part to where the part lands, which clips its shadow away too.
 */
function castsShadowOfPart(): boolean {
    if (shadowOfPart == null) {
        try {
            const OffscreenCanvasCtor = getOffscreenCanvas();
            const source = new OffscreenCanvasCtor(8, 8);
            source.getContext('2d')!.fillRect(0, 0, 4, 4);
            const context = new OffscreenCanvasCtor(8, 8).getContext('2d')!;
            context.shadowColor = '#000';
            context.shadowBlur = 1;
            context.shadowOffsetX = 16;
            context.drawImage(source, 0, 0, 4, 4, -14, 2, 4, 4);
            // The alpha at the centre of where the shadow lands.
            shadowOfPart = context.getImageData(4, 4, 1, 1).data[3] > 0;
        } catch {
            shadowOfPart = true;
        }
    }
    return shadowOfPart;
}

/**
 * What to draw the part of `canvas` at (`x`, `y`) from, for it to cast a shadow: `canvas`, or where a part casts none, a copy of
 * the part, which is drawn whole, from (0, 0).
 */
export function getShadowSource(
    canvas: OffscreenCanvas,
    x: number,
    y: number,
    width: number,
    height: number
): OffscreenCanvas {
    const whole = x === 0 && y === 0 && width === canvas.width && height === canvas.height;
    if (whole || castsShadowOfPart()) return canvas;

    let copy = partCopies.get(canvas);
    if (copy == null) {
        copy = allocateCanvas(width, height);
        if (copy == null) return canvas;
        partCopies.set(canvas, copy);
    } else if (copy.canvas.width === width && copy.canvas.height === height) {
        copy.context.clearRect(0, 0, width, height);
    } else {
        // Resizing a canvas clears it.
        copy.canvas.width = width;
        copy.canvas.height = height;
    }
    copy.context.drawImage(canvas, x, y, width, height, 0, 0, width, height);
    return copy.canvas;
}

export function releaseSpreadCanvas(ctx: object) {
    for (const store of Object.values(spreadCanvases)) {
        const sizes = store.get(ctx);
        if (sizes == null) continue;

        for (const { canvas } of sizes.values()) disposeCanvas(canvas);
        store.delete(ctx);
    }
}
