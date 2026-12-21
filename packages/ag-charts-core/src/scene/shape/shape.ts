import type {
    AgDrawingMode,
    AgImageFill,
    AgPatternColor,
    AgSolidColor,
    CssColor,
    StrokeOptions,
} from 'ag-charts-types';

import { clamp } from '../../data/numbers';
import { objectsEqual } from '../../data/object';
import { isFiniteNumber, isString } from '../../data/typeGuards';
import { Color } from '../../format/color';
import { boxesEqual } from '../../geometry/boxBounds';
import { isGradientFill, isImageFill, isPatternFill, isSolidFill, solidFillColour } from '../../geometry/fill';
import { generateUUID } from '../../identity/id';
import type { Logger } from '../../logging/logger';
import type {
    ColorSpace,
    InternalAgGradientColor,
    NormalisedDropShadowOptions,
    ResolvedDropShadowOptions,
} from '../../options/normalised/normalisedCommonOptions';
import {
    DeclaredSceneChangeDetection,
    DeclaredSceneObjectChangeDetection,
    SceneArrayChangeDetection,
    SceneObjectChangeDetection,
    TRIPLE_EQ,
} from '../../rendering/changeDetectable';
import type { ResolvedLineDashOptions } from '../../rendering/lineDash';
import type { AlignedInterval } from '../../rendering/pixel';
import { align, alignCentre, centreSnapApplies, deviceDimension } from '../../rendering/pixel';
import { parseSvg } from '../../rendering/svg';
import { setSvgLineDashAttributes, setSvgStrokeAttributes } from '../../rendering/svgUtil';
import type { SerializedNodeState, SerializedShapeProps } from '../../types/scene';
import type { BBox } from '../bbox';
import { getShadowSource, getSpreadCanvas, tryGetSpreadCanvas } from '../canvas/spreadCanvas';
import { ConicGradient } from '../gradient/conicGradient';
import { Gradient, type GradientParams } from '../gradient/gradient';
import { LinearGradient } from '../gradient/linearGradient';
import { RadialGradient } from '../gradient/radialGradient';
import { getColorStops } from '../gradient/stops';
import { Image } from '../image/image';
import type { MatrixFrame } from '../matrix';
import { Node } from '../node';
import { Pattern } from '../pattern/pattern';
import { STROKE_ONLY_PATTERNS } from '../pattern/patterns';
import {
    canTintShadows,
    getColourAlpha,
    getOpaqueColour,
    getShadowColour,
    getSolidColour,
    withShadowFill,
} from '../shadowColour';
import { type ShadowSlot, dilatesShadow, getShadowSpread, shadowPass } from '../shadowPass';

export type ShapeLineCap = 'butt' | 'round' | 'square';
export type ShapeLineJoin = 'round' | 'bevel' | 'miter';

/** The miter limit of a dilation that doesn't follow the item's own join: it bevels vertices under about 57°. */
const DILATION_MITER_LIMIT = 2.1;

/** The most a gapped glow's dilation mitres a vertex, which is the canvas default limit, so the glow and its cast region stay bounded. */
const GAP_MITER_LIMIT_CAP = 10;

/** The alpha of a plain colour, which a shadow cast from an opaque copy of the shape has to follow. */
function colourAlpha(colour: unknown): number {
    if (!isString(colour)) return 1;
    if (colour === 'none' || colour === '') return 0;
    try {
        return Color.fromString(colour).a;
    } catch {
        return 1;
    }
}

function paintAlpha(colour: string, opacity: number): number {
    return colourAlpha(colour) * opacity;
}

/** The most that a gradient paints: the alpha of its strongest resolved stop, where a stop without a colour has the last one's. */
function gradientAlpha(gradient: Gradient): number {
    const { stops } = gradient;
    // A gradient without stops paints the default black.
    return stops.length === 0 ? 1 : Math.max(...stops.map((stop) => colourAlpha(stop.color)));
}

/**
 * The most that a pattern paints. Its background, fill and stroke are drawn over one another, and where all three
 * overlap they composite, so that is `1 - (1 - a)(1 - b)(1 - c)`. `Pattern` paints nothing for a background or a fill that it
 * was not given, and draws no stroke of 0px. The stroke-only patterns paint no fill either,
 * unless a custom `path` replaces the segments, which it does only if it parses.
 */
function patternAlpha(pattern: Pattern): number {
    // A tile too small to draw is replaced by the plain fill.
    if (!pattern.drawable) return paintAlpha(pattern.fill, pattern.fillOpacity);

    const { fill, fillOpacity, backgroundFill, backgroundFillOpacity, stroke, strokeOpacity, strokeWidth } = pattern;
    const customPath = pattern.path != null && pattern.path !== '' && parseSvg(pattern.path) != null;
    const fillsNothing = STROKE_ONLY_PATTERNS.has(pattern.pattern) && !customPath;
    const parts = [
        backgroundFill === 'none' ? 0 : paintAlpha(backgroundFill, backgroundFillOpacity),
        fill === 'none' || fillsNothing ? 0 : paintAlpha(fill, fillOpacity),
        strokeWidth === 0 || Number.isNaN(strokeWidth) ? 0 : paintAlpha(stroke, strokeOpacity),
    ];
    return 1 - parts.reduce((clear, alpha) => clear * (1 - alpha), 1);
}

/** Whether a gradient has only opaque stops, a pattern or an image an opaque background, or a pattern too small to draw an opaque fill. */
function paintIsOpaque(paint: Gradient | Pattern | Image): boolean {
    if (paint instanceof Pattern && paint.drawable === false) return paintAlpha(paint.fill, paint.fillOpacity) >= 1;
    if (paint instanceof Pattern || paint instanceof Image) {
        return paint.backgroundFill !== 'none' && paintAlpha(paint.backgroundFill, paint.backgroundFillOpacity) >= 1;
    }
    return paint.stops.every((stop) => colourAlpha(stop.color) >= 1);
}

interface SpreadBounds {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    canvasWidth?: number;
    canvasHeight?: number;
    shadowX: number;
    shadowY: number;
    blur: number;
}

/** Device-space bounds, as {@link Shape.getShadowSilhouetteBounds} writes them. */
export interface SilhouetteBounds {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}

/** The device-space bounds of a silhouette that was just measured, reused to avoid a per-shape allocation. */
const silhouetteBounds: SilhouetteBounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };

const silhouetteFrame: MatrixFrame = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

/** A vertex where two straight edges meet, with their angles from it. The angle of `end` is greater than `start`'s, by under a half turn. */
export interface MitreApex {
    x: number;
    y: number;
    start: number;
    end: number;
}

const mitreApex: MitreApex = { x: 0, y: 0, start: 0, end: 0 };

/** The device-space bounds of the shape whose spread shadow is being drawn, reused to avoid a per-shape allocation. */
const spreadBounds: SpreadBounds = {
    minX: 0,
    minY: 0,
    maxX: 0,
    maxY: 0,
    canvasWidth: undefined,
    canvasHeight: undefined,
    shadowX: 0,
    shadowY: 0,
    blur: 0,
};

/** The region of the layer that the spread shadow being drawn needs, reused to avoid a per-shape allocation. */
const spreadRegion = { x: 0, y: 0, width: 0, height: 0, maxWidth: 0, maxHeight: 0 };

/**
 * Sets the region of the layer that a spread shadow has to draw: only the part of the silhouette whose shadow can land
 * on the canvas. Returns false when there is none.
 */
function setSpreadRegion(): boolean {
    const { minX, minY, maxX, maxY, canvasWidth, canvasHeight, shadowX, shadowY, blur } = spreadBounds;
    const blurReach = Math.ceil(blur * 1.5);
    const left = Math.floor(canvasWidth == null ? minX : Math.max(minX, -shadowX - blurReach));
    const top = Math.floor(canvasHeight == null ? minY : Math.max(minY, -shadowY - blurReach));
    const right = Math.ceil(canvasWidth == null ? maxX : Math.min(maxX, canvasWidth - shadowX + blurReach));
    const bottom = Math.ceil(canvasHeight == null ? maxY : Math.min(maxY, canvasHeight - shadowY + blurReach));
    // Not capped to the canvas: the region can be `2 × blurReach` larger, so the blurred edge falls off the canvas.
    const width = right - left;
    const height = bottom - top;
    if (!(isFiniteNumber(width) && isFiniteNumber(height) && width > 0 && height > 0)) return false;

    spreadRegion.x = left;
    spreadRegion.y = top;
    spreadRegion.width = width;
    spreadRegion.height = height;
    // The region never exceeds the canvas plus the blur margin on each side, so that is the largest scratch canvas needed.
    spreadRegion.maxWidth = canvasWidth == null ? width : canvasWidth + 2 * blurReach;
    spreadRegion.maxHeight = canvasHeight == null ? height : canvasHeight + 2 * blurReach;
    return true;
}

/** The region of the layer that the spread shadow being drawn can land on, which a glow's gap is cut out of. */
const gapRegion = { x: 0, y: 0, width: 0, height: 0, maxWidth: 0, maxHeight: 0 };

/** Sets the part of the canvas that the shadow of the {@link spreadRegion} lands on. Returns false when none of it does. */
function setGapRegion(): boolean {
    const { canvasWidth, canvasHeight, shadowX, shadowY, blur } = spreadBounds;
    const blurReach = Math.ceil(blur * 1.5);
    const left = Math.floor(spreadRegion.x + shadowX - blurReach);
    const top = Math.floor(spreadRegion.y + shadowY - blurReach);
    const right = Math.ceil(spreadRegion.x + spreadRegion.width + shadowX + blurReach);
    const bottom = Math.ceil(spreadRegion.y + spreadRegion.height + shadowY + blurReach);
    const x = canvasWidth == null ? left : Math.max(0, left);
    const y = canvasHeight == null ? top : Math.max(0, top);
    const width = (canvasWidth == null ? right : Math.min(canvasWidth, right)) - x;
    const height = (canvasHeight == null ? bottom : Math.min(canvasHeight, bottom)) - y;
    if (!(isFiniteNumber(width) && isFiniteNumber(height) && width > 0 && height > 0)) return false;

    gapRegion.x = x;
    gapRegion.y = y;
    gapRegion.width = width;
    gapRegion.height = height;
    gapRegion.maxWidth = canvasWidth ?? width;
    gapRegion.maxHeight = canvasHeight ?? height;
    return true;
}

/** The shadow that {@link Shape.getCastShadow} resolved, with the shadow and paint that it resolved it from. */
interface CastMemo {
    shadow: NormalisedDropShadowOptions;
    fill: unknown;
    fillOpacity: number;
    stroke: unknown;
    strokeOpacity: number;
    resolved: ResolvedDropShadowOptions | undefined;
    /** The colour of the shadow with no alpha, which a batch draws the silhouette in, as the alpha is its strength. */
    tint: string;
    /** The alpha that the shadow's colour has, which a batch casts the silhouette at, as a shadow drawn by the shape does. */
    tintAlpha: number;
}

/**
 * Which part of a shape casts its {@link Shape.fillShadow}: `fill` (default), `stroke`, or `silhouette` (both).
 * `silhouette` isn't a true union: overlapping fill and stroke shadows stack. `Path`, `Line` and `Marker` support it;
 * `Rect` and `BarShape` fall back to `fill`.
 */
export type ShapeShadowMode = 'fill' | 'stroke' | 'silhouette';

export type CanvasContext = CanvasFillStrokeStyles &
    CanvasCompositing &
    CanvasDrawImage &
    CanvasShadowStyles &
    CanvasPathDrawingStyles &
    CanvasDrawPath &
    CanvasPath &
    CanvasRect &
    CanvasTransform &
    CanvasState;

function hasCanvas(ctx: CanvasContext): ctx is CanvasContext & { canvas: { width: number; height: number } } {
    return 'canvas' in ctx;
}

/** Nodes with their own transform matrix, whose `getBBox()` is in parent space rather than the space they draw in. */
function hasLocalTransform(node: Node): node is Node & {
    computeBBoxWithoutTransforms(): BBox | undefined;
    composeTransform(parent: Readonly<MatrixFrame>, out: MatrixFrame): void;
} {
    return 'computeBBoxWithoutTransforms' in node;
}

export type ShapeGradientColor = Omit<InternalAgGradientColor, 'bounds'> & { colorSpace?: ColorSpace };

export type ShapeColor = CssColor | AgSolidColor | ShapeGradientColor | AgPatternColor | AgImageFill;

type SvgAttributes = StrokeOptions & ResolvedLineDashOptions;

export abstract class Shape<TDatum = unknown> extends Node<TDatum> {
    @DeclaredSceneChangeDetection()
    drawingMode: AgDrawingMode = 'overlay';
    declare __drawingMode: AgDrawingMode; // optimised field accessor

    @DeclaredSceneChangeDetection()
    fillOpacity: number = 1;
    declare __fillOpacity: number; // optimised field accessor

    /** The item's `opacity` that is folded into `fillOpacity` and `strokeOpacity`, which a glow or shadow at its own strength follows. */
    @DeclaredSceneChangeDetection()
    styleOpacity: number = 1;
    declare __styleOpacity: number; // optimised field accessor

    @DeclaredSceneChangeDetection()
    strokeOpacity: number = 1;
    declare __strokeOpacity: number; // optimised field accessor

    @DeclaredSceneObjectChangeDetection({
        equals: objectsEqual,
        changeCb: Shape.handleFillChange,
    })
    fill: ShapeColor | undefined = 'black';
    declare __fill: ShapeColor | undefined; // optimised field accessor

    private getGradient(fill: ShapeColor | undefined) {
        if (isGradientFill(fill)) return this.createGradient(fill);
    }

    private createGradient(fill: ShapeGradientColor) {
        const { colorSpace = 'rgb', gradient = 'linear', colorStops, rotation = 0, reverse = false } = fill;
        if (colorStops == null) return;

        let stops = getColorStops(colorStops, ['black'], [0, 1]);
        if (reverse) {
            stops = stops.map((s) => ({ color: s.color, stop: 1 - s.stop })).reverse();
        }

        switch (gradient) {
            case 'linear':
                return new LinearGradient(colorSpace, stops, rotation);
            case 'radial':
                return new RadialGradient(colorSpace, stops);
            case 'conic':
                return new ConicGradient(colorSpace, stops, rotation);
        }
    }

    private getSolid(fill: ShapeColor | undefined) {
        if (!isSolidFill(fill)) return;
        const colour = solidFillColour(fill);
        return colour == null || colour === 'none' ? 'transparent' : colour;
    }

    private getPattern(fill: ShapeColor | undefined) {
        if (isPatternFill(fill)) return this.createPattern(fill);
    }

    private createPattern(fill: AgPatternColor) {
        return new Pattern(fill);
    }

    private getImage(fill: ShapeColor | undefined) {
        if (isImageFill(fill)) return this.createImage(fill);
    }

    private createImage(fill: AgImageFill) {
        return new Image(this.imageLoader, fill);
    }

    /** The alpha of {@link _alphaFill}, so a spread shadow doesn't re-parse an unchanged fill on every render. */
    private _alphaFill?: ShapeColor;
    private _fillAlpha: number = 1;
    private getFillAlpha(fill: ShapeColor): number {
        if (fill !== this._alphaFill) {
            this._alphaFill = fill;
            this._fillAlpha = colourAlpha(fill);
        }
        return this._fillAlpha;
    }

    private _paintAlphaSource?: Gradient | Pattern;
    private _paintAlpha: number = 1;

    /**
     * The most that a fill can contribute to a shadow mask: the alpha of a colour, of the strongest resolved stop of a
     * gradient, or of what a pattern composites to. Anything else (e.g. an image) counts as opaque, because it can't be told
     * without drawing. A plain colour's alpha, and that of a gradient or pattern, is cached.
     */
    private getMaxFillAlpha(fill: ShapeColor): number {
        if (typeof fill === 'string') return this.getFillAlpha(fill);
        if (this.fillSolid != null) return this.getFillAlpha(this.fillSolid);

        const paint = this.fillGradient ?? this.fillPattern;
        if (paint == null) return 1;
        if (paint !== this._paintAlphaSource) {
            this._paintAlphaSource = paint;
            this._paintAlpha = paint instanceof Pattern ? patternAlpha(paint) : gradientAlpha(paint);
        }
        return this._paintAlpha;
    }

    private _opaquePaintSource?: Gradient | Pattern | Image;
    private _opaquePaint = true;

    /**
     * Whether the fill paints every pixel of the shape at alpha 1 before `fillOpacity`: a gradient or pattern, or an image, can't.
     * A solid object fill counts by the alpha it resolves to, as a plain colour does.
     */
    private hasOpaquePaint(fill: ShapeColor): boolean {
        if (typeof fill === 'string') return this.getFillAlpha(fill) >= 1;
        if (this.fillSolid != null) return this.getFillAlpha(this.fillSolid) >= 1;

        const paint = this.fillGradient ?? this.fillPattern ?? this.fillImage;
        if (paint == null) return true;
        if (paint !== this._opaquePaintSource) {
            this._opaquePaintSource = paint;
            this._opaquePaint = paintIsOpaque(paint);
        }
        return this._opaquePaint;
    }

    /** The alpha of {@link _alphaStroke}, cached like {@link _fillAlpha}. */
    private _alphaStroke?: ShapeColor;
    private _strokeAlpha: number = 1;
    private getStrokeAlpha(stroke: ShapeColor | undefined): number {
        if (stroke !== this._alphaStroke) {
            this._alphaStroke = stroke;
            this._strokeAlpha = colourAlpha(stroke);
        }
        return this._strokeAlpha;
    }

    private _cachedFill?: ShapeColor;
    protected onFillChange() {
        if (typeof this.fill === 'object') {
            if (objectsEqual(this._cachedFill ?? {}, this.fill)) {
                return;
            }
        }

        this.fillSolid = this.getSolid(this.fill);
        this.fillGradient = this.getGradient(this.fill);
        this.fillPattern = this.getPattern(this.fill);
        this.fillImage = this.getImage(this.fill);
        this._cachedFill = this.fill;
    }

    protected fillSolid: CssColor | undefined;
    protected fillGradient: Gradient | undefined;
    protected fillPattern: Pattern | undefined;
    protected fillImage: Image | undefined;

    /**
     * Note that `strokeStyle = null` means invisible stroke,
     * while `lineWidth = 0` means no stroke, and sometimes this can mean different things.
     * For example, a rect shape with an invisible stroke may not align to the pixel grid
     * properly because the stroke affects the rules of alignment, and arc shapes forming
     * a pie chart will have a gap between them if they have an invisible stroke, whereas
     * there would be not gap if there was no stroke at all.
     * The preferred way of making the stroke invisible is setting the `lineWidth` to zero,
     * unless specific looks that is achieved by having an invisible stroke is desired.
     */
    @SceneObjectChangeDetection({ equals: objectsEqual, changeCb: Shape.handleStrokeChange })
    stroke?: ShapeColor;
    declare __stroke: ShapeColor | undefined; // optimised field accessor

    protected onStrokeChange() {
        this.strokeGradient = this.getGradient(this.stroke);
    }

    protected strokeGradient?: Gradient;

    @DeclaredSceneChangeDetection()
    strokeWidth: number = 0;
    declare __strokeWidth: number; // optimised field accessor

    /**
     * Returns a device-pixel aligned coordinate (or length if length is supplied).
     *
     * NOTE: Not suitable for strokes, since the stroke needs to be offset to the middle
     * of a device pixel.
     */
    align(start: number, length?: number) {
        return align(this.layerManager?.canvas?.pixelRatio ?? 1, start, length);
    }

    /**
     * Device-pixel aligns an edge-pair while preserving its centre. See {@link alignCentre}.
     */
    alignCentre(start: number, length: number, out?: AlignedInterval) {
        return alignCentre(this.layerManager?.canvas?.pixelRatio ?? 1, start, length, out);
    }

    /** Whether {@link alignCentre} centre-snaps a bar of this length rather than edge-snapping it. */
    centreSnapApplies(length: number) {
        return centreSnapApplies(this.layerManager?.canvas?.pixelRatio ?? 1, length);
    }

    @SceneArrayChangeDetection()
    lineDash?: readonly number[];
    declare __lineDash: readonly number[] | undefined; // optimised field accessor

    @DeclaredSceneChangeDetection()
    lineDashOffset: number = 0;
    declare __lineDashOffset: number; // optimised field accessor

    @DeclaredSceneChangeDetection()
    lineCap?: ShapeLineCap;
    declare __lineCap: ShapeLineCap | undefined; // optimised field accessor

    @DeclaredSceneChangeDetection()
    lineJoin?: ShapeLineJoin;
    declare __lineJoin: ShapeLineJoin | undefined; // optimised field accessor

    @DeclaredSceneChangeDetection()
    miterLimit?: number;
    declare __miterLimit: number | undefined; // optimised field accessor

    @DeclaredSceneChangeDetection({ convertor: (v: number) => clamp(0, v ?? 1, 1) })
    opacity: number = 1;
    declare __opacity: number; // optimised field accessor

    /** Every concrete shape must declare which {@link SerializedNodeState} variant it serialises as. */
    abstract override serialize(): SerializedNodeState;

    protected override serializeProps(): SerializedShapeProps {
        return {
            ...super.serializeProps(),
            opacity: this.opacity,
            drawingMode: this.drawingMode,
            hasFill: this.fill != null,
            hasStroke: this.stroke != null,
        };
    }

    @SceneObjectChangeDetection({ equals: TRIPLE_EQ })
    fillShadow: NormalisedDropShadowOptions | undefined;
    declare __fillShadow: NormalisedDropShadowOptions | undefined; // optimised field accessor

    /**
     * A second shadow that the shape casts, beside its {@link fillShadow}, so that it can cast a shadow and a glow together.
     * Only a shadow root or batch casts it, after the shadows of every shape beneath it, except for a cutout, which casts
     * its own glow after its own shadow.
     */
    @SceneObjectChangeDetection({ equals: TRIPLE_EQ })
    fillGlow: NormalisedDropShadowOptions | undefined;
    declare __fillGlow: NormalisedDropShadowOptions | undefined; // optimised field accessor

    /** Whether the shape only casts its {@link fillGlow}, and paints nothing: the glow of an item that is drawn elsewhere. */
    @DeclaredSceneChangeDetection()
    glowOnly: boolean = false;
    declare __glowOnly: boolean; // optimised field accessor

    @DeclaredSceneChangeDetection({ changeCb: (s: Shape) => s.onShadowModeChange() })
    shadowMode: ShapeShadowMode = 'fill';
    declare __shadowMode: ShapeShadowMode; // optimised field accessor

    /** What {@link getCastShadow} resolved, one memo per slot, so that a shape that casts both can ask each often. */
    private castShadowMemo?: CastMemo;
    private castGlowMemo?: CastMemo;

    /** How much wider than the shape the spread shadow's stroke is drawn. Zero except while that stroke is drawn. */
    protected shadowStrokeGrowth: number = 0;

    /** True while the pre-pass draws the shape off-canvas, where neither the fill nor the stroke casts a shadow inline. */
    private drawingShadowPrePass = false;

    /** Lets a shape that can't honour every {@link ShapeShadowMode} fall back to a supported one. */
    protected onShadowModeChange() {
        // Nothing to do by default.
    }

    @DeclaredSceneObjectChangeDetection({ equals: boxesEqual, changeCb: (s) => s.onFillChange() })
    fillBBox?: BBox;
    declare __fillBBox: BBox | undefined; // optimised field accessor

    @DeclaredSceneObjectChangeDetection({ equals: objectsEqual, changeCb: (s) => s.onFillChange() })
    fillParams?: GradientParams;
    declare __fillParams: GradientParams | undefined; // optimised field accessor

    private cachedDefaultGradientFillBBox?: BBox;

    /** Counts the changes marked on the shape, so that a cache of what it drew can tell when to draw it again. */
    revision = 0;

    override markDirty(property?: string): void {
        // Setters in the base constructors run this before `revision = 0` is assigned; `undefined + 1` would be NaN.
        this.revision = (this.revision ?? 0) + 1;
        super.markDirty(property);
        this.cachedDefaultGradientFillBBox = undefined;
    }

    protected fillStroke(
        ctx: CanvasContext,
        logger: Logger,
        path?: Path2D,
        bboxOverride?: BBox,
        fillBBoxOverride?: BBox
    ) {
        if (shadowPass.state === 'mask') {
            this.renderShadowMask(shadowPass.slot, ctx, logger, path, bboxOverride, fillBBoxOverride);
            return;
        }
        if (this.__glowOnly) return;

        if (this.__drawingMode === 'cutout') {
            // Opaque, so a sibling's fill style left on the context can't weaken the cutout.
            ctx.fillStyle = '#000';
            ctx.globalCompositeOperation = 'destination-out';
            this.executeFill(ctx, path);
            ctx.globalCompositeOperation = 'source-over';
        }

        if (path != null) {
            if (this.castsShadowFromPrePass('shadow')) {
                this.renderShadowPrePass('shadow', ctx, logger, path, bboxOverride, fillBBoxOverride);
            }
            if (this.castsShadowFromPrePass('glow')) {
                this.renderShadowPrePass('glow', ctx, logger, path, bboxOverride, fillBBoxOverride);
            }
        }

        this.renderFill(ctx, logger, path, bboxOverride, fillBBoxOverride);
        this.renderStroke(ctx, path, bboxOverride);
    }

    /**
     * Whether the slot is cast by the off-canvas pre-pass rather than inline with the fill or stroke. That is the
     * `silhouette` mode, a `spread` or `gap`, which have to dilate a copy of the shape, and a stroke-coloured glow. Without a Path2D
     * (e.g. Line) the pre-pass can't be moved by the transform, so the stroke casts the shadow inline instead. The fill and
     * stroke have one canvas shadow to cast inline, which is cast after anything cast by the pre-pass, so a shadow beside a
     * glow is cast by the pre-pass too, to come before it as the batches order them. The glow then takes the inline one.
     */
    private castsShadowFromPrePass(slot: ShadowSlot): boolean {
        const shadow = this.getSlot(slot);
        if (shadow == null || !this.castsOwnShadow(slot)) return false;

        return this.needsShadowPrePass(slot, shadow) || (slot === 'shadow' && this.castsOwnShadow('glow'));
    }

    private needsShadowPrePass(slot: ShadowSlot, shadow: NormalisedDropShadowOptions): boolean {
        const mode = this.__shadowMode;
        return (
            mode === 'silhouette' ||
            dilatesShadow(shadow) ||
            this.castsOverFillAlpha(slot) ||
            this.cutsSeeThroughGlow(slot) ||
            (mode === 'fill' && this.getShadowMode(slot) === 'stroke')
        );
    }

    /** The slot that the fill and stroke cast inline, with the canvas shadow, or undefined if neither does. */
    private getInlineShadowSlot(path?: Path2D): ShadowSlot | undefined {
        if (this.drawingShadowPrePass) return;
        if (this.castsOwnShadow('shadow') && (path == null || !this.castsShadowFromPrePass('shadow'))) return 'shadow';
        if (this.castsOwnShadow('glow') && (path == null || !this.castsShadowFromPrePass('glow'))) return 'glow';
    }

    /** The options of a slot: {@link fillShadow} or {@link fillGlow}, enabled or not. */
    private getSlot(slot: ShadowSlot): NormalisedDropShadowOptions | undefined {
        return slot === 'glow' ? this.__fillGlow : this.__fillShadow;
    }

    /** Whether the slot casts at its own `fillOpacity`, not scaled by the fill's alpha: a glow, or a shadow whose `fillOpacity` is set. */
    private castsAtOwnAlpha(slot: ShadowSlot): boolean {
        const shadow = this.getSlot(slot);
        return shadow?.glow === true || shadow?._fillOpacitySet === true;
    }

    /** Whether the glow this item casts itself is cut by its footprint: a hovered copy, with no `gap`, that paints see-through. */
    private cutsSeeThroughGlow(slot: ShadowSlot): boolean {
        return (
            slot === 'glow' &&
            shadowPass.highlight &&
            this.__drawingMode === 'cutout' &&
            this.getSlot(slot)?.gap == null &&
            this.paintsSeeThrough()
        );
    }

    /** Whether the slot casts at its own alpha over a fill that is not uniformly opaque, so its silhouette is cast solid instead. */
    private castsOverFillAlpha(slot: ShadowSlot): boolean {
        if (!this.castsAtOwnAlpha(slot) || !this.castsShadowFromFill(slot)) return false;

        const { __styleOpacity: styleOpacity, __fillOpacity: fillOpacity = 1 } = this;
        return !(styleOpacity > 0 && fillOpacity >= styleOpacity) || !this.hasOpaquePaint(this.__fill!);
    }

    /** A glow with no `fill` takes the shape's fill, else its stroke; kept per shadow and paint, as it is asked often. */
    getCastShadow(slot: ShadowSlot = 'shadow'): ResolvedDropShadowOptions | undefined {
        const shadow = this.getSlot(slot);
        if (shadow?.enabled !== true || shadow.cutOnly === true) return;
        if (shadow.fill != null) return shadow as ResolvedDropShadowOptions;

        const { __fillOpacity: fillOpacity, __stroke: stroke, __strokeOpacity: strokeOpacity } = this;
        const fill = this.fillSolid ?? this.__fill;
        let cast = slot === 'glow' ? this.castGlowMemo : this.castShadowMemo;
        if (
            cast?.shadow !== shadow ||
            cast.fill !== fill ||
            cast.fillOpacity !== fillOpacity ||
            cast.stroke !== stroke ||
            cast.strokeOpacity !== strokeOpacity
        ) {
            const fillColour = getSolidColour(fill, fillOpacity);
            const ownAlpha = fillColour != null && this.castsAtOwnAlpha(slot) && getColourAlpha(fillColour) < 1;
            const colour = ownAlpha
                ? getOpaqueColour(fillColour)
                : (fillColour ?? getSolidColour(stroke, strokeOpacity));
            const resolved = colour == null ? undefined : withShadowFill(shadow, colour);
            const tint = colour == null ? '#000' : getOpaqueColour(colour);
            const tintAlpha = colour == null ? 1 : getColourAlpha(colour);
            cast = {
                shadow,
                fill,
                fillOpacity,
                stroke,
                strokeOpacity,
                resolved,
                tint,
                tintAlpha,
            };
            if (slot === 'glow') {
                this.castGlowMemo = cast;
            } else {
                this.castShadowMemo = cast;
            }
        }
        return cast.resolved;
    }

    /** Whether the shape casts no glow, and only cuts its footprint out of the glow overlay of the shadow root. */
    cutsGlowOverlay(): boolean {
        return this.__fillGlow?.cutOnly === true;
    }

    /**
     * The shadow that a batch keys this shape by. A glow with no `fill` is keyed without one, so that the glows of items
     * of every colour share a mask and a blur: each silhouette is drawn in its colour, see {@link getCastTint}.
     */
    getBatchShadow(slot: ShadowSlot = 'shadow'): NormalisedDropShadowOptions | undefined {
        const shadow = this.getSlot(slot);
        if (shadow?.enabled !== true) return;

        return this.isBatchTinted(slot) ? shadow : this.getCastShadow(slot);
    }

    /**
     * Whether a batch casts this shape's glow in the shape's own colour, rather than keyed by it. A tinted mask draws one
     * solid silhouette, so a shape whose ordinary mask draws its real paint is keyed by its colour and draws that paint.
     */
    private isBatchTinted(slot: ShadowSlot): boolean {
        return (
            this.getSlot(slot)?.fill == null &&
            this.getCastShadow(slot) != null &&
            canTintShadows() &&
            !this.drawsRealPaintWithoutSpread(slot)
        );
    }

    /**
     * Whether, without a `spread` or `gap`, the mask draws the shape's real paint rather than a solid silhouette: a stroke (which may
     * be dashed) or extras drawn over the fill, or a fill with alpha that varies across the shape (a gradient, pattern or image).
     */
    private drawsRealPaintWithoutSpread(slot: ShadowSlot): boolean {
        const shadow = this.getSlot(slot);
        if (shadow != null && dilatesShadow(shadow)) return false;
        if (this.castsOverFillAlpha(slot)) return false;

        return (
            this.castsShadowFromStroke(slot) ||
            this.castsShadowFromExtras(slot) ||
            (this.castsShadowFromFill(slot) && typeof this.__fill !== 'string' && this.fillSolid == null)
        );
    }

    /** What {@link getCastShadow} last resolved for the slot, or undefined if the slot casts nothing. */
    private getCastMemo(slot: ShadowSlot): CastMemo | undefined {
        if (this.getCastShadow(slot) == null) return;

        return slot === 'glow' ? this.castGlowMemo : this.castShadowMemo;
    }

    /** The alpha that the colour of this shape's glow has. */
    private getCastAlpha(slot: ShadowSlot): number {
        return this.getCastMemo(slot)?.tintAlpha ?? 1;
    }

    /** The colour that this shape draws its silhouette in, in a mask whose shadow takes the colour of each caster. */
    private getCastTint(slot: ShadowSlot): string {
        return this.getCastMemo(slot)?.tint ?? '#000';
    }

    /**
     * The mode that the shadow is cast in. A glow around an item with no visible fill casts from the item's stroke, whatever
     * the source of the glow's colour. A drop shadow does not: it casts nothing around an item that has no fill.
     */
    private getShadowMode(slot: ShadowSlot): ShapeShadowMode {
        const mode = this.__shadowMode;
        const shadow = this.getSlot(slot);
        if (mode !== 'fill' || shadow?.enabled !== true || shadow.glow !== true) return mode;

        return !this.hasCastableFill() && this.hasCastableStroke() ? 'stroke' : mode;
    }

    /** Whether the fill has any alpha to cast a shadow from. */
    private hasCastableFill(): boolean {
        const { __fill: fill, __fillOpacity: fillOpacity = 1 } = this;
        return fill != null && fill !== 'none' && fillOpacity > 0 && this.getMaxFillAlpha(fill) > 0;
    }

    /** Whether the stroke is visible and has any alpha to cast a shadow from. */
    private hasCastableStroke(): boolean {
        return this.hasVisibleStroke() && this.getStrokeAlpha(this.__stroke) > 0;
    }

    /** Whether a glow beneath the shape shows through its fill (a gradient or pattern may fade in part), stroke or `opacity`. */
    paintsSeeThrough(): boolean {
        const { __opacity: opacity = 1, __fillOpacity: fillOpacity = 1, __strokeOpacity: strokeOpacity = 1 } = this;
        const fillPainted = this.hasCastableFill();
        const strokePainted = this.hasCastableStroke();
        if (!fillPainted && !strokePainted) return false;

        return (
            opacity < 1 ||
            (fillPainted && (fillOpacity < 1 || !this.hasOpaquePaint(this.__fill!))) ||
            (strokePainted && (strokeOpacity < 1 || this.getStrokeAlpha(this.__stroke) < 1))
        );
    }

    /**
     * False while a layer shadow batch casts the slot for this shape, instead of the shape itself. A cutout casts its own,
     * as the engine's would be erased inside its footprint; every other shape's glow is cast by the batch or root alone.
     */
    private castsOwnShadow(slot: ShadowSlot): boolean {
        if (
            slot === 'glow' &&
            (this.__fillGlow == null || this.__drawingMode !== 'cutout' || shadowPass.hoveredGlowsCast)
        ) {
            return false;
        }

        return shadowPass.state === 'none' && this.getCastShadow(slot) != null;
    }

    /** True while the shape is drawing into a layer shadow batch's mask, where {@link renderSilhouetteExtras} is drawn. */
    protected isDrawingShadowMask(): boolean {
        return shadowPass.state === 'mask';
    }

    /**
     * Draws the silhouette that casts this shape's shadow into the scratch canvas of a layer shadow batch, which blurs
     * the silhouettes of the whole batch once. The silhouette is drawn with the shape's real paint, so a fully
     * transparent gradient, pattern or stroke casts nothing, and a translucent one casts a weaker shadow. Strokes cast
     * only in the `stroke` and `silhouette` modes. With a `spread` or `gap` see {@link renderSpreadMask}. A pass that erases
     * a glow's `gap` draws the footprint instead, see {@link eraseFootprint}.
     */
    private renderShadowMask(
        slot: ShadowSlot,
        ctx: CanvasContext,
        logger: Logger,
        path?: Path2D,
        bboxOverride?: BBox,
        fillBBoxOverride?: BBox
    ) {
        const paintedByStroke = slot === 'glow' ? this.getGlowPathPaintedByStroke() : undefined;
        path = paintedByStroke ?? path;

        // A label or error bar that cuts its series' glows has no glow of its own, but still has a footprint.
        if (shadowPass.erase != null) {
            this.eraseFootprint(slot, ctx, path, shadowPass.erase, shadowPass.erasePainted);
            return;
        }

        const shadow = this.getSlot(slot);
        if (shadow?.enabled !== true) return;

        const spread = getShadowSpread(shadow);
        const drawsFill = this.castsShadowFromFill(slot);
        const drawsStroke = this.castsShadowFromStroke(slot);
        const hasExtras = this.castsShadowFromExtras(slot);

        if (
            (dilatesShadow(shadow) || shadowPass.opaque || shadowPass.tinted || this.castsOverFillAlpha(slot)) &&
            path != null
        ) {
            this.renderSpreadMask(
                slot,
                ctx,
                path,
                spread,
                drawsFill,
                drawsStroke,
                hasExtras,
                paintedByStroke != null,
                bboxOverride
            );
            return;
        }

        // The paint is drawn as it is, with its own alpha, so a tinted batch casts the alpha of the glow's colour on top of it.
        const maskAlpha = ctx.globalAlpha;
        if (shadowPass.tinted) ctx.globalAlpha *= this.getCastAlpha(slot);

        if (drawsFill) {
            this.renderFill(ctx, logger, path, bboxOverride, fillBBoxOverride);
        }
        if (drawsStroke) {
            if (spread > 0) {
                // Without a Path2D there is no silhouette to dilate, so the stroke itself is drawn wider.
                const globalAlpha = ctx.globalAlpha;
                this.applyStrokeAndAlpha(ctx, bboxOverride);
                this.setDilationStyle(slot, ctx, spread, true, true);
                this.shadowStrokeGrowth = spread * 2;
                try {
                    this.executeStroke(ctx, path);
                } finally {
                    this.shadowStrokeGrowth = 0;
                }
                ctx.globalAlpha = globalAlpha;
            } else {
                this.renderStroke(ctx, path, bboxOverride);
            }
        }
        if (hasExtras) {
            this.renderSilhouetteExtras(ctx);
        }
        ctx.globalAlpha = maskAlpha;
    }

    /** Whether the fill is part of the silhouette that casts the shadow. A fill with no alpha casts nothing. */
    private castsShadowFromFill(slot: ShadowSlot): boolean {
        return this.getShadowMode(slot) !== 'stroke' && this.hasCastableFill();
    }

    /** Whether the stroke is part of the silhouette that casts the shadow. A transparent stroke colour casts nothing. */
    private castsShadowFromStroke(slot: ShadowSlot): boolean {
        return this.getShadowMode(slot) !== 'fill' && this.hasCastableStroke();
    }

    /** Whether the extras, such as a candlestick's wicks, are part of the silhouette that casts the shadow. */
    private castsShadowFromExtras(slot: ShadowSlot): boolean {
        return this.getShadowMode(slot) !== 'fill' && this.getSilhouetteExtrasOpacity() > 0;
    }

    /**
     * The strength that a spread shadow's silhouette casts at, before the alpha of the layer it is drawn into: the fill's
     * strongest alpha, else the stroke's, else the extras', or 0 if the shape casts nothing. A silhouette drawn for a
     * tinted batch also casts at the alpha of its colour, which the colour of a shadow that the shape casts itself keeps.
     */
    private getSpreadStrength(
        slot: ShadowSlot,
        drawsFill: boolean,
        drawsStroke: boolean,
        hasExtras: boolean,
        tinted: boolean
    ): number {
        const { __opacity: opacity = 1, __fillOpacity: fillOpacity = 1, __strokeOpacity: strokeOpacity = 1 } = this;
        let strength: number;
        if (drawsFill) {
            strength = this.castsAtOwnAlpha(slot)
                ? opacity * this.__styleOpacity
                : this.getMaxFillAlpha(this.__fill!) * fillOpacity * opacity;
        } else if (drawsStroke) {
            strength = this.getStrokeAlpha(this.__stroke) * strokeOpacity * opacity;
        } else if (hasExtras) {
            strength = this.getSilhouetteExtrasOpacity() * opacity;
        } else {
            return 0;
        }
        strength *= this.getPaintOpacityScale();
        return tinted ? strength * this.getCastAlpha(slot) : strength;
    }

    /**
     * The strength that this shape casts its shadow at in a layer shadow batch's mask, before the alpha of the layer, or 0
     * if it casts none. Returns undefined if the shape draws its silhouette some other way, which does not follow this
     * strength. A batch whose casters all share a strength draws their silhouettes solid, and casts its one shadow at that
     * strength, rather than each caster adding its silhouette at its own. Without a `spread` that is only so for a shape
     * that casts from a plain colour alone, as a stroke or extras drawn over the fill add to it, and the alpha of a
     * gradient, pattern or image varies across the shape, where its strongest alpha is not that of every pixel.
     */
    getSpreadMaskStrength(slot: ShadowSlot = 'shadow'): number | undefined {
        const shadow = this.getSlot(slot);
        if (shadow?.enabled !== true || !this.hasSpreadMaskPath()) return;

        if (this.drawsRealPaintWithoutSpread(slot)) return;

        const drawsFill = this.castsShadowFromFill(slot);
        const drawsStroke = this.castsShadowFromStroke(slot);
        const hasExtras = this.castsShadowFromExtras(slot);
        const strength = this.getSpreadStrength(slot, drawsFill, drawsStroke, hasExtras, this.isBatchTinted(slot));
        return isFiniteNumber(strength) ? strength : undefined;
    }

    /** Whether `fillStroke()` is given a Path2D to dilate by a `spread`. A shape that has none widens its stroke instead. */
    protected hasSpreadMaskPath(): boolean {
        return false;
    }

    /** What the stroke paints, when it covers the item and leaves its path empty: every glow is cast from it as a fill. */
    protected getGlowPathPaintedByStroke(): Path2D | undefined {
        return undefined;
    }

    /**
     * Draws the silhouette that casts a shape's shadow into a shadow batch's mask when it has a `spread`, or when the batch
     * casts all its casters at one strength: what {@link castSpreadShadow} blits for the shape without the blur. That is
     * the fill, the dilated stroke and the dilated extras, drawn solid at a single strength. Only that strength follows
     * the paint: the fill's strongest alpha, else the stroke's, else the extras'. An opaque shape is drawn straight into
     * the mask, where its parts can only cover each other fully. A translucent one is drawn opaque off to the side and
     * added once at its strength, so that where its parts overlap they don't darken the shadow.
     */
    private renderSpreadMask(
        slot: ShadowSlot,
        ctx: CanvasContext,
        path: Path2D,
        spread: number,
        drawsFill: boolean,
        drawsStroke: boolean,
        hasExtras: boolean,
        paintedByStroke: boolean,
        bboxOverride?: BBox
    ) {
        const base = this.getSpreadStrength(slot, drawsFill, drawsStroke, hasExtras, shadowPass.tinted);
        // A batch that casts at its casters' shared strength draws each silhouette solid. See `getSpreadMaskStrength`.
        const strength = shadowPass.opaque && base > 0 ? 1 : base * ctx.globalAlpha;
        if (strength <= 0 || !isFiniteNumber(strength)) return;

        if (drawsStroke && paintedByStroke) {
            drawsFill = true;
            drawsStroke = false;
        }

        if (strength >= 1) {
            ctx.save();
            try {
                this.drawSpreadSilhouette(slot, ctx, path, spread, drawsFill, drawsStroke);
            } finally {
                ctx.restore();
            }
            return;
        }

        const matrix = ctx.getTransform();
        const canvas = hasCanvas(ctx) ? ctx.canvas : undefined;
        if (!this.measureSilhouette(slot, matrix, spread, silhouetteBounds, bboxOverride)) return;
        const left = Math.max(0, Math.floor(silhouetteBounds.minX));
        const top = Math.max(0, Math.floor(silhouetteBounds.minY));
        const right = Math.min(canvas?.width ?? Infinity, Math.ceil(silhouetteBounds.maxX));
        const bottom = Math.min(canvas?.height ?? Infinity, Math.ceil(silhouetteBounds.maxY));
        const width = right - left;
        const height = bottom - top;
        if (!(isFiniteNumber(width) && isFiniteNumber(height) && width > 0 && height > 0)) return;

        const { canvas: spreadCanvas, context: scratch } = getSpreadCanvas(
            ctx,
            width,
            height,
            canvas?.width ?? width,
            canvas?.height ?? height
        );
        scratch.setTransform(1, 0, 0, 1, 0, 0);
        scratch.clearRect(0, 0, width, height);
        scratch.save();
        scratch.setTransform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e - left, matrix.f - top);
        this.drawSpreadSilhouette(slot, scratch, path, spread, drawsFill, drawsStroke);
        scratch.restore();

        ctx.save();
        try {
            ctx.resetTransform();
            ctx.globalAlpha = strength;
            ctx.drawImage(spreadCanvas, 0, 0, width, height, left, top, width, height);
        } finally {
            ctx.restore();
        }
    }

    /**
     * Measures, into `out`, the device-space bounds of what the shape casts a shadow from, through `matrix`. Returns false
     * when the shape has no bounds to measure.
     */
    private measureSilhouette(
        slot: ShadowSlot,
        matrix: Readonly<MatrixFrame>,
        spread: number,
        out: SilhouetteBounds,
        bboxOverride?: BBox
    ): boolean {
        const localBBox: BBox | undefined = bboxOverride ?? this.getSilhouetteBBox();
        if (localBBox == null) return false;

        const { a, b, c, d, e, f } = matrix;
        const strokeReach = this.getShadowStrokeReach(slot, spread);
        const halfWidth = localBBox.width / 2 + strokeReach;
        const halfHeight = localBBox.height / 2 + strokeReach;
        const centreX = localBBox.x + localBBox.width / 2;
        const centreY = localBBox.y + localBBox.height / 2;
        const deviceCentreX = a * centreX + c * centreY + e;
        const deviceCentreY = b * centreX + d * centreY + f;
        // A crisp shape can snap up to a device pixel past its bounds, so pad it even without a stroke. That is
        // a device pixel whatever the shape's own transform, so it is added after the bounds are transformed.
        const crispPad = this.isCrisp() ? 1 : 0;
        const reachX = Math.abs(a) * halfWidth + Math.abs(c) * halfHeight + crispPad;
        const reachY = Math.abs(b) * halfWidth + Math.abs(d) * halfHeight + crispPad;
        out.minX = deviceCentreX - reachX;
        out.maxX = deviceCentreX + reachX;
        out.minY = deviceCentreY - reachY;
        out.maxY = deviceCentreY + reachY;
        return true;
    }

    /**
     * Sets the stroke that dilates the shape by `spread`: joined as the item's own stroke if it `followsStroke`, and, when it
     * `cutsGap`, butt-capped where {@link strokeButtEnds} can draw the gap past a butt end.
     */
    private setDilationStyle(
        slot: ShadowSlot,
        ctx: CanvasContext,
        spread: number,
        drawsStroke: boolean,
        followsStroke: boolean,
        cutsGap: boolean = false
    ) {
        const lineCap = this.__lineCap;
        const buttCap = lineCap == null || lineCap === 'butt';
        let dilationCap: ShapeLineCap = buttCap ? 'square' : lineCap;
        if (cutsGap && buttCap && this.hasButtEnds()) {
            dilationCap = 'butt';
        } else if (!(cutsGap && drawsStroke) && this.getShadowMode(slot) === 'fill') {
            dilationCap = 'round';
        }
        ctx.lineCap = dilationCap;
        ctx.lineJoin = followsStroke ? (this.__lineJoin ?? 'miter') : 'miter';
        ctx.miterLimit = this.getDilationMiterLimit(followsStroke, cutsGap || this.getSlot(slot)?.gap != null);
        ctx.lineWidth = (drawsStroke ? this.__strokeWidth : 0) + spread * 2;
    }

    /** The miter limit of a dilation: the item's own if it `followsStroke`, up to a cap when `gapped`, else {@link DILATION_MITER_LIMIT}. */
    private getDilationMiterLimit(followsStroke: boolean, gapped: boolean): number {
        if (!followsStroke) return DILATION_MITER_LIMIT;
        const miterLimit = this.__miterLimit ?? 10;
        return gapped ? Math.min(miterLimit, GAP_MITER_LIMIT_CAP) : miterLimit;
    }

    /** Whether the item's own mitred spikes can be longer than a gapped dilation's, which is capped at {@link GAP_MITER_LIMIT_CAP}. */
    private paintsLongerMitres(): boolean {
        return (this.__lineJoin ?? 'miter') === 'miter' && (this.__miterLimit ?? 10) > GAP_MITER_LIMIT_CAP;
    }

    /**
     * The length of the spike that the item's own stroke paints at a sharp vertex, past where a gapped dilation's capped mitre
     * bevels, from the vertex in {@link mitreApex}. Zero if it paints none: a vertex the capped mitre covers, or one the item bevels too.
     */
    private getMitreSpikeLength(): number {
        if (!this.paintsLongerMitres() || !this.hasStrokeOutline() || !this.getMitreApex(mitreApex)) return 0;

        const halfSweep = (mitreApex.end - mitreApex.start) / 2;
        const ratio = 1 / Math.sin(halfSweep);
        const sharp = halfSweep > 0 && ratio > GAP_MITER_LIMIT_CAP && ratio <= (this.__miterLimit ?? 10);
        return sharp ? (this.__strokeWidth / 2) * ratio : 0;
    }

    /** Draws the spike from {@link getMitreSpikeLength}, dilated by `reach` and round at its tip, which the capped mitre of a dilation bevels off. */
    private dilateMitreSpike(ctx: CanvasContext, reach: number) {
        const length = this.getMitreSpikeLength();
        if (length <= 0) return;

        const { x, y, start, end } = mitreApex;
        const halfStroke = this.__strokeWidth / 2;
        const away = (start + end) / 2 + Math.PI;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + halfStroke * Math.cos(start - Math.PI / 2), y + halfStroke * Math.sin(start - Math.PI / 2));
        ctx.lineTo(x + length * Math.cos(away), y + length * Math.sin(away));
        ctx.lineTo(x + halfStroke * Math.cos(end + Math.PI / 2), y + halfStroke * Math.sin(end + Math.PI / 2));
        ctx.closePath();
        ctx.fill();
        if (reach > 0) {
            ctx.lineJoin = 'round';
            ctx.lineWidth = reach * 2;
            ctx.stroke();
        }
    }

    /** Sets into `out` the vertex of the item, if it has a sharp one, at which its stroke's mitre can outgrow a gapped dilation's, and returns true. */
    protected getMitreApex(_out: MitreApex): boolean {
        return false;
    }

    /** How much further a dilation of the fill alone grows, to reach as far past the stroke's outer edge as the `gap` cut does. */
    private getGlowStrokeGrowth(slot: ShadowSlot): number {
        if (slot !== 'glow' || !this.hasStrokeOutline()) return 0;
        const shadow = this.getSlot(slot);
        if (shadow == null || !dilatesShadow(shadow) || this.getShadowMode(slot) !== 'fill') return 0;
        return this.__strokeWidth / 2;
    }

    /** Whether the item has a stroke whose outline, with its own join, miter limit and cap, a glow's `gap` is kept clear of. */
    protected hasStrokeOutline(): boolean {
        const { __stroke: stroke, __strokeWidth: strokeWidth = 0 } = this;
        return stroke != null && stroke !== 'none' && stroke !== '' && strokeWidth > 0;
    }

    /**
     * Draws the shape, dilated by `spread`, opaque and in one solid colour: its fill, its stroke widened by the spread (or
     * the fill's outline stroked by it) and its extras. Where those overlap they only cover each other.
     *
     * With a `gap`, a stroked item is dilated with its own join and miter limit (up to 10), and an unstroked one by a mitre and a round
     * join, so that corners stay square and sharp points are still `gap` clear. Where the item's own mitre is longer than that
     * limit allows, the spike it paints is dilated too, round at its tip.
     */
    private drawSpreadSilhouette(
        slot: ShadowSlot,
        ctx: CanvasContext,
        path: Path2D | undefined,
        spread: number,
        drawsFill: boolean,
        drawsStroke: boolean,
        footprint: boolean = false,
        painted: boolean = false
    ) {
        const clipped = slot === 'glow' && this.clipGlowEnds(ctx, spread);
        if (!footprint) spread += this.getGlowStrokeGrowth(slot);
        try {
            const tint = shadowPass.tinted ? this.getCastTint(slot) : '#000';
            ctx.fillStyle = tint;
            ctx.strokeStyle = tint;
            const cutsGap = footprint && !painted;
            const gapped = cutsGap || (!footprint && this.getSlot(slot)?.gap != null);
            const followsStroke = (drawsStroke && !(footprint && painted)) || (gapped && this.hasStrokeOutline());
            this.setDilationStyle(slot, ctx, spread, drawsStroke, followsStroke, cutsGap);

            if (drawsFill) {
                this.executeFill(ctx, path);
            }
            if (drawsStroke) {
                this.shadowStrokeGrowth = spread * 2;
                try {
                    this.executeStroke(ctx, path);
                } finally {
                    this.shadowStrokeGrowth = 0;
                }
                // A butt-capped stroke ends where the item's does, so draw the `gap` past it.
                if (cutsGap && ctx.lineCap === 'butt') this.strokeButtEnds(ctx, spread);
                // The capped mitre leaves the spikes that the item's own join paints at sharp vertices, which are in its footprint.
                if (painted || (cutsGap && this.paintsLongerMitres())) this.executeOwnStroke(ctx, path);
            } else if (drawsFill && spread > 0 && path != null) {
                this.dilateFill(ctx, path);
                if (gapped && !followsStroke) {
                    ctx.lineJoin = 'round';
                    this.dilateFill(ctx, path);
                }
            }
            // A set gap casts the extras at any dilation, as the real paint of an ungapped glow does. A footprint has them always.
            const shadow = this.getSlot(slot);
            if (
                footprint ||
                (this.getShadowMode(slot) !== 'fill' &&
                    shadow != null &&
                    (dilatesShadow(shadow) || this.castsOverFillAlpha(slot)))
            ) {
                this.dilateSilhouetteExtras(ctx, spread * 2);
            }
            // The glow's outer edge and its cut follow the spike that the item's own stroke paints, so the ring is round at its tip.
            // A dilation of the fill alone is measured from the path, a half-stroke inside the outline that the spike has.
            if (gapped && !painted) this.dilateMitreSpike(ctx, drawsStroke ? spread : spread - this.__strokeWidth / 2);
        } finally {
            if (clipped) ctx.restore();
        }
    }

    /**
     * Saves `ctx` and clips it to where this shape's glow, or its `gap` cut, may reach, `reach` past its stroke. Returns true if
     * it did, for the caller to restore. A shape's glow reaches everywhere around it unless it says otherwise.
     */
    protected clipGlowEnds(_ctx: CanvasContext, _reach: number): boolean {
        return false;
    }

    /** Strokes the path as the item paints it, with its own width and join. */
    private executeOwnStroke(ctx: CanvasContext, path: Path2D | undefined) {
        ctx.lineJoin = this.__lineJoin ?? 'miter';
        ctx.miterLimit = this.__miterLimit ?? 10;
        ctx.lineWidth = this.__strokeWidth;
        this.executeStroke(ctx, path);
    }

    /** Whether {@link strokeButtEnds} draws the ends of the item's stroke, which only a shape that knows where its open ends are can. */
    protected hasButtEnds(): boolean {
        return false;
    }

    /**
     * Strokes `reach` further along each open end of the item, with the width and butt cap that the context has, so that the
     * dilation of a stroke with butt caps ends `reach` past them, as its sides are `reach` clear, instead of a half-stroke further.
     */
    protected strokeButtEnds(_ctx: CanvasContext, _reach: number) {
        // Nothing to do by default.
    }

    /** Erases the geometry of the item, dilated by a glow's `gap`, or, if `painted`, only what it paints. A `Line` has no fill. */
    private eraseFootprint(
        slot: ShadowSlot,
        ctx: CanvasContext,
        path: Path2D | undefined,
        gap: number,
        painted: boolean = false
    ) {
        if (ctx.globalAlpha <= 0 || (this.__opacity ?? 1) <= 0) return;
        // An opaque item hides the glow beneath it, and its anti-aliased edge would lose the glow that shows there.
        if (shadowPass.eraseSeeThroughOnly && !this.paintsSeeThrough()) return;

        const drawsStroke = this.hasStrokeOutline() && (!painted || this.hasCastableStroke());
        const drawsFill =
            (path != null || this.fillsWithoutPath()) &&
            this.__shadowMode !== 'stroke' &&
            (!painted || this.hasCastableFill());
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = shadowPass.eraseOp;
        this.drawSpreadSilhouette(slot, ctx, path, gap, drawsFill, drawsStroke, true, painted);
    }

    /** Whether {@link executeFill} paints the fill without a `Path2D`, as text does with its glyphs. */
    protected fillsWithoutPath(): boolean {
        return false;
    }

    /** True when the shape paints a stroke, which {@link renderStroke} skips otherwise. */
    private hasVisibleStroke(): boolean {
        const { __stroke: stroke, __strokeWidth: strokeWidth = 0, __strokeOpacity: strokeOpacity = 1 } = this;
        return stroke != null && stroke !== 'none' && strokeWidth > 0 && strokeOpacity > 0;
    }

    /**
     * Writes into `out` the device-space bounds of what the shape casts a shadow from, drawn in a parent whose transform is
     * `parent`: the same measurement the shadow's mask is cleared by. Returns false if the bounds can't be told, or are
     * not fixed by the shape and its transform.
     */
    getShadowSilhouetteBounds(
        parent: Readonly<MatrixFrame>,
        spread: number,
        out: SilhouetteBounds,
        slot: ShadowSlot = 'shadow'
    ): boolean {
        if (!this.hasBoundedSilhouette()) return false;

        let frame = parent;
        if (hasLocalTransform(this)) {
            this.composeTransform(parent, silhouetteFrame);
            frame = silhouetteFrame;
        }
        return this.measureSilhouette(slot, frame, spread, out);
    }

    /** How far the pre-pass's strokes reach past the shape's bounds, in the shape's own units. */
    private getShadowStrokeReach(slot: ShadowSlot, spread: number): number {
        const fillOnly = this.getShadowMode(slot) === 'fill';
        const gapped = this.getSlot(slot)?.gap != null;
        const halfStroke = (fillOnly ? this.getGlowStrokeGrowth(slot) : this.getSilhouetteStrokeWidth() / 2) + spread;
        // A glow's gap dilates the fill of a stroked item with the join of its stroke.
        const ownJoin = !fillOnly || (gapped && this.hasStrokeOutline());
        // A miter join reaches up to `miterLimit` half-strokes past a vertex (canvas default limit is 10).
        const miterLimit = this.getDilationMiterLimit(ownJoin, gapped);
        const joinReach = !ownJoin || (this.__lineJoin ?? 'miter') === 'miter' ? halfStroke * miterLimit : halfStroke;
        // A square cap reaches a half-stroke along the diagonal. A spread dilation caps its open strokes too.
        const squareCap = spread > 0 || (!fillOnly && this.__lineCap === 'square');
        const reach = squareCap ? Math.max(joinReach, halfStroke * Math.SQRT2) : joinReach;
        // A gapped glow follows the spike that the item's own stroke paints, which is as long as it paints it.
        const spike = gapped ? this.getMitreSpikeLength() : 0;
        return spike > 0 ? Math.max(reach, spike + spread) : reach;
    }

    /** Draws the shape off-canvas and shifts only its shadow back, so the stroke's shadow never lands on the fill. */
    private renderShadowPrePass(
        slot: ShadowSlot,
        ctx: CanvasContext,
        logger: Logger,
        path: Path2D,
        bboxOverride?: BBox,
        fillBBoxOverride?: BBox
    ) {
        const { __fill: fill, __fillOpacity: fillOpacity = 1 } = this;
        const shadow = this.getSlot(slot);
        if (shadow?.enabled !== true) return;

        const layerCanvas = this.layerManager?.canvas;
        const pixelRatio = layerCanvas?.pixelRatio ?? 1;
        let canvasWidth: number | undefined;
        let canvasHeight: number | undefined;
        if (layerCanvas != null) {
            canvasWidth = deviceDimension(pixelRatio, layerCanvas.width);
            canvasHeight = deviceDimension(pixelRatio, layerCanvas.height);
        } else if (hasCanvas(ctx)) {
            canvasWidth = ctx.canvas.width;
            canvasHeight = ctx.canvas.height;
        }
        const reach = shadow.blur * pixelRatio;
        const shadowX = shadow.xOffset * pixelRatio;
        const shadowY = shadow.yOffset * pixelRatio;
        const spread = getShadowSpread(shadow);

        // `ctx` already has the shape's own transform, so the local bbox is taken to device space through it.
        const matrix = ctx.getTransform();
        const { a, b, c, d, e, f } = matrix;
        // Without bounds, the canvas width plus the dilation is as far right as a shape on the canvas can reach.
        let minX = 0;
        let minY = 0;
        let maxX = (canvasWidth ?? 0) + spread * pixelRatio;
        let maxY = canvasHeight ?? 0;
        if (this.measureSilhouette(slot, matrix, spread, silhouetteBounds, bboxOverride)) {
            ({ minX, minY, maxX, maxY } = silhouetteBounds);

            if (canvasWidth != null && canvasHeight != null) {
                // The visible blur extends to about 1.5 × `blur`.
                const blurReach = reach * 1.5;
                const offCanvas =
                    maxX + shadowX + blurReach < 0 ||
                    minX + shadowX - blurReach > canvasWidth ||
                    maxY + shadowY + blurReach < 0 ||
                    minY + shadowY - blurReach > canvasHeight;
                if (offCanvas) return;
            }
        }

        // The source copy is never blurred; `reach` is only slack to keep it clear of the left edge.
        const distance = Math.max(0, Math.ceil(maxX + reach));
        if (
            !isFiniteNumber(reach) ||
            !isFiniteNumber(distance) ||
            !isFiniteNumber(shadowX) ||
            !isFiniteNumber(shadowY) ||
            !isFiniteNumber(spread)
        ) {
            return;
        }

        if (dilatesShadow(shadow) || this.castsOverFillAlpha(slot) || this.cutsSeeThroughGlow(slot)) {
            spreadBounds.minX = minX;
            spreadBounds.minY = minY;
            spreadBounds.maxX = maxX;
            spreadBounds.maxY = maxY;
            spreadBounds.canvasWidth = canvasWidth;
            spreadBounds.canvasHeight = canvasHeight;
            spreadBounds.shadowX = shadowX;
            spreadBounds.shadowY = shadowY;
            spreadBounds.blur = reach;
            if (setSpreadRegion()) {
                this.castSpreadShadow(
                    slot,
                    ctx,
                    logger,
                    path,
                    matrix,
                    spread,
                    distance,
                    bboxOverride,
                    fillBBoxOverride
                );
            }
            return;
        }

        ctx.save();
        ctx.setTransform(a, b, c, d, e - distance, f);
        this.applyShadow(ctx, slot);
        ctx.shadowOffsetX += distance;

        const mode = this.getShadowMode(slot);
        if (fill != null && fill !== 'none' && fillOpacity > 0 && mode !== 'stroke') {
            const globalAlpha = ctx.globalAlpha;
            this.applyFillAndAlpha(ctx, logger, bboxOverride, fillBBoxOverride);
            this.executeFill(ctx, path);
            ctx.globalAlpha = globalAlpha;
        }
        if (mode !== 'fill') {
            this.drawingShadowPrePass = true;
            try {
                this.renderStroke(ctx, path, bboxOverride);
                this.renderSilhouetteExtras(ctx);
            } finally {
                this.drawingShadowPrePass = false;
            }
        }

        ctx.restore();
    }

    /**
     * Draws the shape, dilated by `spread`, opaque into the layer's scratch canvas, then blits that off-canvas so that
     * a single draw casts the shadow. Two draws (fill, then a stroke) would stack their shadows where they overlap.
     */
    private castSpreadShadow(
        slot: ShadowSlot,
        ctx: CanvasContext,
        logger: Logger,
        path: Path2D,
        matrix: DOMMatrix,
        spread: number,
        distance: number,
        bboxOverride?: BBox,
        fillBBoxOverride?: BBox
    ) {
        const { __fill: fill, __fillOpacity: fillOpacity = 1, fillPattern } = this;
        const mode = this.getShadowMode(slot);
        const { x, y, width, height, maxWidth, maxHeight } = spreadRegion;

        // The strength is worked out as it is for a shadow batch's mask, so that paint casting nothing there casts nothing here.
        const fillAlpha =
            mode === 'stroke' || fill == null || fill === 'none' || fillOpacity <= 0 ? 0 : this.getMaxFillAlpha(fill);
        let drawsFill = fillAlpha > 0;
        // A transparent stroke colour casts nothing, so it must not suppress the extras' shadow below.
        const strokeAlpha = mode !== 'fill' && this.hasVisibleStroke() ? this.getStrokeAlpha(this.__stroke) : 0;
        let drawsStroke = strokeAlpha > 0;
        const extrasOpacity = mode === 'fill' ? 0 : this.getSilhouetteExtrasOpacity();
        if (!drawsFill && !drawsStroke && extrasOpacity <= 0) return;

        // The shadow is as strong as what casts it, as it is without a spread.
        const globalAlpha = ctx.globalAlpha;
        let strength = 1;
        if (drawsFill && this.castsAtOwnAlpha(slot)) {
            ctx.globalAlpha *= (this.__opacity ?? 1) * this.__styleOpacity * this.getPaintOpacityScale();
        } else if (drawsFill) {
            this.applyFillAndAlpha(ctx, logger, bboxOverride, fillBBoxOverride);
            // The plain fill that replaces an undrawable pattern has its opacity in the context's alpha already.
            strength = fillPattern?.drawable === false ? fillAlpha / fillPattern.fillOpacity : fillAlpha;
        } else if (drawsStroke) {
            this.applyStrokeAndAlpha(ctx, bboxOverride);
            strength = strokeAlpha;
        } else {
            strength = extrasOpacity * (this.__opacity ?? 1) * this.getPaintOpacityScale();
        }
        strength *= ctx.globalAlpha;
        ctx.globalAlpha = globalAlpha;
        if (strength <= 0) return;

        const paintedByStroke = slot === 'glow' ? this.getGlowPathPaintedByStroke() : undefined;
        if (paintedByStroke != null) {
            path = paintedByStroke;
            drawsFill ||= drawsStroke;
            drawsStroke = false;
        }

        const { canvas, context: scratch } = getSpreadCanvas(ctx, width, height, maxWidth, maxHeight);
        scratch.setTransform(1, 0, 0, 1, 0, 0);
        scratch.clearRect(0, 0, width, height);
        scratch.save();
        scratch.setTransform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e - x, matrix.f - y);
        this.drawSpreadSilhouette(slot, scratch, path, spread, drawsFill, drawsStroke);
        scratch.restore();

        const { gap } = this.getSlot(slot)!;
        const cutsPainted = gap == null && this.cutsSeeThroughGlow(slot);
        if (
            (gap != null || cutsPainted) &&
            this.castGappedShadow(slot, ctx, path, matrix, gap ?? 0, distance, strength, canvas, cutsPainted)
        ) {
            return;
        }

        ctx.save();
        ctx.resetTransform();
        this.applyShadow(ctx, slot);
        ctx.shadowOffsetX += distance;
        ctx.globalAlpha = strength;
        ctx.drawImage(
            getShadowSource(canvas, 0, 0, width, height),
            0,
            0,
            width,
            height,
            x - distance,
            y,
            width,
            height
        );
        ctx.restore();
    }

    /**
     * Casts the silhouette onto a canvas of its own, cuts the footprint out of it, then draws that on the layer.
     * Returns false, having drawn nothing, when the browser refuses that canvas, for the caller to cast the glow uncut.
     */
    private castGappedShadow(
        slot: ShadowSlot,
        ctx: CanvasContext,
        path: Path2D,
        matrix: DOMMatrix,
        gap: number,
        distance: number,
        strength: number,
        silhouette: OffscreenCanvas,
        painted: boolean
    ): boolean {
        const { x, y, width, height } = spreadRegion;
        if (!setGapRegion()) return true;

        const { x: left, y: top, width: landWidth, height: landHeight, maxWidth, maxHeight } = gapRegion;
        const gapCanvas = tryGetSpreadCanvas(ctx, landWidth, landHeight, maxWidth, maxHeight, 'gap');
        if (gapCanvas == null) return false;

        const { canvas, context: land } = gapCanvas;
        land.setTransform(1, 0, 0, 1, 0, 0);
        land.clearRect(0, 0, landWidth, landHeight);

        land.save();
        this.applyShadow(land, slot);
        land.shadowOffsetX += distance;
        land.globalAlpha = strength;
        const source = getShadowSource(silhouette, 0, 0, width, height);
        land.drawImage(source, 0, 0, width, height, x - distance - left, y - top, width, height);
        land.restore();

        land.save();
        land.setTransform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e - left, matrix.f - top);
        this.eraseFootprint(slot, land, path, gap, painted);
        land.restore();

        ctx.save();
        ctx.resetTransform();
        ctx.globalAlpha = 1;
        ctx.drawImage(canvas, 0, 0, landWidth, landHeight, left, top, landWidth, landHeight);
        ctx.restore();
        return true;
    }

    /** Strokes the filled geometry as a solid line, to dilate it. Open subpaths the fill does not paint are skipped. */
    protected dilateFill(ctx: CanvasContext, path: Path2D) {
        ctx.stroke(path);
    }

    /** Draws strokes the shape paints apart from its main path, so the silhouette pre-pass casts them too. */
    protected renderSilhouetteExtras(_ctx: CanvasContext) {
        // Nothing to do by default.
    }

    /** Strokes the paths the shape paints apart from its main one as a solid line `growth` wider, to dilate the shadow. */
    protected dilateSilhouetteExtras(_ctx: CanvasContext, _growth: number) {
        // Nothing to do by default.
    }

    /** What the shape's own {@link applyFillAndAlpha} and {@link applyStrokeAndAlpha} scale the opacity by, beyond its opacities. */
    protected getPaintOpacityScale(): number {
        return 1;
    }

    /** The alpha of a colour, for a shape to tell whether the paint of its extra paths casts a shadow. */
    protected getColourAlpha(colour: unknown): number {
        return colourAlpha(colour);
    }

    /** The opacity the shape strokes its extra paths with, or 0 when it paints none, so they cast no shadow. */
    protected getSilhouetteExtrasOpacity(): number {
        return 0;
    }

    /** Whether the shape snaps its geometry to the device pixel grid, which can move it up to a pixel past its bounds. */
    protected isCrisp(): boolean {
        return false;
    }

    /** The local bounds that the shadow pre-pass measures the shape's silhouette from. */
    protected getSilhouetteBBox(): BBox | undefined {
        return hasLocalTransform(this) ? this.computeBBoxWithoutTransforms() : this.getBBox();
    }

    /** Whether everything the shape draws lies within its bounds and stroke reach. False where its path can go past them. */
    protected hasBoundedSilhouette(): boolean {
        return true;
    }

    /** The widest stroke cast into the silhouette shadow, which the shape's off-canvas pre-pass has to clear. */
    protected getSilhouetteStrokeWidth(): number {
        return this.__strokeWidth;
    }

    protected renderFill(
        ctx: CanvasContext,
        logger: Logger,
        path?: Path2D,
        bboxOverride?: BBox,
        fillBBoxOverride?: BBox
    ) {
        const { __fill: fill, __fillOpacity: fillOpacity = 1, fillImage } = this;
        if (fill != null && fill !== 'none' && fillOpacity > 0) {
            const globalAlpha = ctx.globalAlpha;
            if (fillImage) {
                // image pattern background fill
                ctx.globalAlpha = fillImage.backgroundFillOpacity;
                ctx.fillStyle = fillImage.backgroundFill;
                this.executeFill(ctx, path);
                ctx.globalAlpha = globalAlpha;
            }

            this.applyFillAndAlpha(ctx, logger, bboxOverride, fillBBoxOverride);
            const slot = this.getInlineShadowSlot(path);
            const shadowed = slot != null && this.getShadowMode(slot) === 'fill';
            if (shadowed) {
                this.applyShadow(ctx, slot);
            }
            this.executeFill(ctx, path);
            ctx.globalAlpha = globalAlpha;
            if (shadowed) {
                ctx.shadowColor = 'rgba(0, 0, 0, 0)';
            }
        }
    }

    protected executeFill(ctx: CanvasContext, path?: Path2D) {
        if (path) {
            ctx.fill(path);
        } else {
            ctx.fill();
        }
    }

    protected applyFillAndAlpha(ctx: CanvasContext, logger: Logger, bboxOverride?: BBox, fillBBoxOverride?: BBox) {
        const {
            __fill: fill,
            fillSolid,
            fillGradient,
            fillPattern,
            fillImage,
            __fillOpacity: fillOpacity = 1,
            __opacity: opacity = 1,
        } = this;

        const combinedOpacity = opacity * fillOpacity;
        if (combinedOpacity !== 1) {
            ctx.globalAlpha *= combinedOpacity;
        }

        if (fillSolid != null) {
            ctx.fillStyle = fillSolid;
        } else if (fillGradient) {
            const fillBBox =
                fillBBoxOverride ??
                this.fillBBox ??
                this.getDefaultGradientFillBBox() ??
                bboxOverride ??
                this.getBBox();
            const { fillParams } = this;
            ctx.fillStyle = fillGradient.createGradient(ctx as any, fillBBox, fillParams) ?? 'black';
        } else if (fillPattern) {
            const { x, y } = bboxOverride ?? this.getBBox();
            const pixelRatio = this.layerManager?.canvas?.pixelRatio ?? 1;
            const pattern = fillPattern.createPattern(ctx as any, pixelRatio, logger);
            fillPattern.setPatternTransform(pattern, pixelRatio, x, y);
            if (pattern) {
                ctx.fillStyle = pattern;
            } else {
                ctx.fillStyle = fillPattern.fill === 'none' ? 'transparent' : fillPattern.fill;
                ctx.globalAlpha *= fillPattern.fillOpacity;
            }
        } else if (fillImage) {
            const bbox = bboxOverride ?? this.getBBox();
            const image = fillImage.createPattern(ctx as any, bbox.width, bbox.height, this, logger);
            fillImage.setImageTransform(image, bbox);
            ctx.fillStyle = image ?? 'transparent';
        } else {
            ctx.fillStyle = typeof fill === 'string' ? fill : 'black';
        }
    }

    protected applyStrokeAndAlpha(ctx: CanvasContext, bboxOverride?: BBox) {
        const { __stroke: stroke, __strokeOpacity: strokeOpacity = 1, strokeGradient, __opacity: opacity = 1 } = this;

        ctx.strokeStyle =
            strokeGradient?.createGradient(ctx as any, bboxOverride ?? this.getBBox()) ??
            (typeof stroke === 'string' ? stroke : undefined) ??
            'black';

        const combinedOpacity = opacity * strokeOpacity;
        if (combinedOpacity !== 1) {
            ctx.globalAlpha *= combinedOpacity;
        }
    }

    protected applyShadow(ctx: CanvasContext, slot: ShadowSlot = 'shadow') {
        // The canvas context scaling (depends on the device's pixel ratio)
        // has no effect on shadows, so we have to account for the pixel ratio
        // manually here.
        const pixelRatio = this.layerManager?.canvas.pixelRatio ?? 1;
        const fillShadow = this.getSlot(slot);
        if (fillShadow?.enabled) {
            const shadow = this.getCastShadow(slot);
            ctx.shadowColor = shadow == null ? 'rgba(0, 0, 0, 0)' : getShadowColour(shadow);
            ctx.shadowOffsetX = fillShadow.xOffset * pixelRatio;
            ctx.shadowOffsetY = fillShadow.yOffset * pixelRatio;
            ctx.shadowBlur = fillShadow.blur * pixelRatio;
        }
    }

    protected renderStroke(
        ctx: CanvasContext & { setLineDash(lineDash: readonly number[]): void },
        path?: Path2D,
        bboxOverride?: BBox
    ) {
        const {
            __stroke: stroke,
            __strokeWidth: strokeWidth = 0,
            __strokeOpacity: strokeOpacity = 1,
            __lineDash: lineDash,
            __lineDashOffset: lineDashOffset,
            __lineCap: lineCap,
            __lineJoin: lineJoin,
            __miterLimit: miterLimit,
        } = this;
        if (stroke != null && stroke !== 'none' && strokeWidth > 0 && strokeOpacity > 0) {
            const { globalAlpha } = ctx;
            this.applyStrokeAndAlpha(ctx, bboxOverride);

            ctx.lineWidth = strokeWidth;
            if (lineDash) {
                ctx.setLineDash(lineDash);
            }
            if (lineDashOffset !== 0) {
                ctx.lineDashOffset = lineDashOffset;
            }
            if (lineCap != null) {
                ctx.lineCap = lineCap;
            }
            if (lineJoin != null) {
                ctx.lineJoin = lineJoin;
            }
            if (miterLimit != null) {
                ctx.miterLimit = miterLimit;
            }

            // Silhouette mode without a Path2D has no pre-pass, so the stroke casts the shadow.
            const slot = this.getInlineShadowSlot(path);
            const shadowed = slot != null && this.getShadowMode(slot) !== 'fill';
            if (shadowed) {
                this.applyShadow(ctx, slot);
            }
            this.executeStroke(ctx, path);
            ctx.globalAlpha = globalAlpha;
            if (shadowed) {
                ctx.shadowColor = 'rgba(0, 0, 0, 0)';
            }
        }
    }

    protected executeStroke(ctx: CanvasContext, path?: Path2D) {
        if (path) {
            ctx.stroke(path);
        } else {
            ctx.stroke();
        }
    }

    getDefaultGradientFillBBox(): BBox {
        this.cachedDefaultGradientFillBBox ??= Object.freeze(this.computeDefaultGradientFillBBox()) as BBox;
        return this.cachedDefaultGradientFillBBox;
    }

    protected computeDefaultGradientFillBBox(): BBox | undefined {
        return;
    }

    override containsPoint(x: number, y: number): boolean {
        return this.isPointInPath(x, y);
    }

    abstract isPointInPath(x: number, y: number): boolean;

    protected applySvgFillAttributes(element: SVGElement, defs?: SVGElement[]) {
        const { fill, fillOpacity } = this;

        if (typeof fill === 'string') {
            element.setAttribute('fill', fill);
        } else if (isSolidFill(fill)) {
            element.setAttribute('fill', this.fillSolid ?? 'none');
        } else if (isGradientFill(fill) && this.fillGradient) {
            defs ??= [];

            const gradient = this.fillGradient.toSvg(this.fillBBox ?? this.getBBox());

            const id = generateUUID();
            gradient.setAttribute('id', id);

            defs.push(gradient);

            element.setAttribute('fill', `url(#${id})`);
        } else if (isPatternFill(fill) && this.fillPattern) {
            defs ??= [];

            const pattern = this.fillPattern.toSvg();

            const id = generateUUID();
            pattern.setAttribute('id', id);

            defs.push(pattern);

            element.setAttribute('fill', `url(#${id})`);
        } else if (isImageFill(fill) && this.fillImage) {
            defs ??= [];

            const pixelRatio = this.layerManager?.canvas?.pixelRatio ?? 1;
            const pattern = this.fillImage.toSvg(this.getBBox(), pixelRatio);

            const id = generateUUID();
            pattern.setAttribute('id', id);

            defs.push(pattern);

            element.setAttribute('fill', `url(#${id})`);
        } else {
            element.setAttribute('fill', 'none');
        }

        element.setAttribute('fill-opacity', String(fillOpacity));

        return defs;
    }

    protected applySvgStrokeAttributes(element: SVGElement) {
        const { stroke, strokeOpacity, strokeWidth, lineDash, lineDashOffset } = this as SvgAttributes;
        setSvgStrokeAttributes(element, { stroke: isString(stroke) ? stroke : undefined, strokeOpacity, strokeWidth });
        setSvgLineDashAttributes(element, { lineDash, lineDashOffset });
    }

    private static handleFillChange(this: void, shape: Shape): void {
        shape.onFillChange();
    }

    private static handleStrokeChange(this: void, shape: Shape): void {
        shape.onStrokeChange();
    }

    /**
     * Sets style properties on the shape, optimizing by writing directly to __ prefix fields
     * where possible to avoid setter overhead.
     */
    setStyleProperties(
        style?: Partial<
            Pick<
                Shape,
                | 'fill'
                | 'fillOpacity'
                | 'stroke'
                | 'strokeOpacity'
                | 'strokeWidth'
                | 'lineDash'
                | 'lineDashOffset'
                | 'opacity'
            >
        >,
        fillBBox?: { series: BBox; axis: BBox },
        fillParams?: GradientParams
    ): void {
        // Opacity is managed by animation - so don't set it on the shape
        const opacity = style?.opacity ?? 1;
        const fill = style?.fill;

        // Write directly to __ prefix fields for fields with @DeclaredSceneChangeDetection/@SceneArrayChangeDetection
        // to avoid setter overhead. Fields with change callbacks (fill, stroke, fillBBox, fillParams) must use setters.
        const computedFillOpacity = (style?.fillOpacity ?? 1) * opacity;
        const computedStrokeOpacity = (style?.strokeOpacity ?? 1) * opacity;
        const computedStrokeWidth = style?.strokeWidth ?? 0;
        const computedLineDashOffset = style?.lineDashOffset ?? 0;

        let hasDirectChanges = false;
        if (this.__styleOpacity !== opacity) {
            this.__styleOpacity = opacity;
            hasDirectChanges = true;
        }
        if (this.__fillOpacity !== computedFillOpacity) {
            this.__fillOpacity = computedFillOpacity;
            hasDirectChanges = true;
        }
        if (this.__strokeOpacity !== computedStrokeOpacity) {
            this.__strokeOpacity = computedStrokeOpacity;
            hasDirectChanges = true;
        }
        if (this.__strokeWidth !== computedStrokeWidth) {
            this.__strokeWidth = computedStrokeWidth;
            hasDirectChanges = true;
        }
        if (this.__lineDashOffset !== computedLineDashOffset) {
            this.__lineDashOffset = computedLineDashOffset;
            hasDirectChanges = true;
        }
        if (this.__lineDash !== style?.lineDash) {
            this.__lineDash = style?.lineDash;
            hasDirectChanges = true;
        }

        // fillBBox and fillParams are decorated (@SceneObjectChangeDetection), so we need to use setters
        // to trigger their change callbacks (onFillChange)
        this.setFillProperties(fill, fillBBox, fillParams);
        if (fill !== this.fill) {
            this.fill = fill;
        }
        if (style?.stroke !== this.stroke) {
            this.stroke = style?.stroke;
        }

        // Ensure node is marked dirty if direct field writes changed values
        if (hasDirectChanges) {
            this.markDirty();
        }
    }

    /**
     * Sets fill-related properties (fillBBox and fillParams) on the shape.
     * Used for gradient fills that need bounding box information.
     */
    setFillProperties(
        fill: ShapeColor | undefined,
        fillBBox?: { series: BBox; axis: BBox },
        fillParams?: GradientParams
    ): void {
        const computedFillBBox =
            fillBBox == null || !isGradientFill(fill) || fill.bounds == null || fill.bounds === 'item'
                ? undefined
                : fillBBox[fill.bounds];

        let hasDirectChanges = false;
        if (this.__fillBBox !== computedFillBBox) {
            this.__fillBBox = computedFillBBox;
            hasDirectChanges = true;
        }
        if (this.__fillParams !== fillParams) {
            this.__fillParams = fillParams;
            hasDirectChanges = true;
        }

        if (hasDirectChanges) {
            this.onFillChange();
            this.markDirty();
        }
    }
}
