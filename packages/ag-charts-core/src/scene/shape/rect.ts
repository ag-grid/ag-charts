import type { AgDrawingMode } from 'ag-charts-types';

import { type DistantObject } from '../../data/nearest';
import { isNumberEqual } from '../../data/numbers';
import { boxesEqual } from '../../geometry/boxBounds';
import type { Logger } from '../../logging/logger';
import type { NormalisedDropShadowOptions } from '../../options/normalised/normalisedCommonOptions';
import { DeclaredSceneChangeDetection } from '../../rendering/changeDetectable';
import type { SerializedNodeState, SerializedRectProps } from '../../types/scene';
import { BBox } from '../bbox';
import { ExtendedPath2D } from '../extendedPath2D';
import { shadowPass } from '../shadowPass';
import { type Corner, drawCorner } from '../util/corner';
import { Path } from './path';
import { type CanvasContext } from './shape';

export interface CornerRadii {
    topLeft: number;
    topRight: number;
    bottomRight: number;
    bottomLeft: number;
}

function cornerEdges(
    leadingEdge: number,
    trailingEdge: number,
    leadingInset: number,
    trailingInset: number,
    cornerRadius: number
) {
    let leadingClipped = false;
    let trailingClipped = false;
    let leading0 = trailingInset - Math.sqrt(Math.max(cornerRadius ** 2 - leadingInset ** 2, 0));
    let leading1 = 0;
    let trailing0 = 0;
    let trailing1 = leadingInset - Math.sqrt(Math.max(cornerRadius ** 2 - trailingInset ** 2, 0));

    if (leading0 > leadingEdge) {
        leadingClipped = true;
        leading0 = leadingEdge;
        leading1 = leadingInset - Math.sqrt(Math.max(cornerRadius ** 2 - (trailingInset - leadingEdge) ** 2));
    } else if (isNumberEqual(leading0, 0)) {
        leading0 = 0;
    }

    if (trailing1 > trailingEdge) {
        trailingClipped = true;
        trailing0 = trailingInset - Math.sqrt(Math.max(cornerRadius ** 2 - (leadingInset - trailingEdge) ** 2));
        trailing1 = trailingEdge;
    } else if (isNumberEqual(trailing1, 0)) {
        trailing1 = 0;
    }

    return { leading0, leading1, trailing0, trailing1, leadingClipped, trailingClipped };
}

export function clippedRoundRect(
    path: ExtendedPath2D,
    x: number,
    y: number,
    width: number,
    height: number,
    cornerRadii: CornerRadii,
    clipBBox: BBox | undefined
) {
    let {
        topLeft: topLeftCornerRadius,
        topRight: topRightCornerRadius,
        bottomRight: bottomRightCornerRadius,
        bottomLeft: bottomLeftCornerRadius,
    } = cornerRadii;

    const maxVerticalCornerRadius = Math.max(
        topLeftCornerRadius + bottomLeftCornerRadius,
        topRightCornerRadius + bottomRightCornerRadius
    );
    const maxHorizontalCornerRadius = Math.max(
        topLeftCornerRadius + topRightCornerRadius,
        bottomLeftCornerRadius + bottomRightCornerRadius
    );
    if (maxVerticalCornerRadius <= 0 && maxHorizontalCornerRadius <= 0) {
        if (clipBBox == null) {
            path.rect(x, y, width, height);
        } else {
            const x0 = Math.max(x, clipBBox.x);
            const x1 = Math.min(x + width, clipBBox.x + clipBBox.width);
            const y0 = Math.max(y, clipBBox.y);
            const y1 = Math.min(y + height, clipBBox.y + clipBBox.height);

            path.rect(x0, y0, x1 - x0, y1 - y0);
        }
        return;
    } else if (
        clipBBox == null &&
        topLeftCornerRadius === topRightCornerRadius &&
        topLeftCornerRadius === bottomRightCornerRadius &&
        topLeftCornerRadius === bottomLeftCornerRadius
    ) {
        path.roundRect(x, y, width, height, topLeftCornerRadius);
        return;
    }

    if (width < 0) {
        x += width;
        width = Math.abs(width);
    }

    if (height < 0) {
        y += height;
        height = Math.abs(height);
    }

    if (width <= 0 || height <= 0) return;

    if (clipBBox == null) {
        clipBBox = new BBox(x, y, width, height);
    } else {
        const x0 = Math.max(x, clipBBox.x);
        const x1 = Math.min(x + width, clipBBox.x + clipBBox.width);
        const y0 = Math.max(y, clipBBox.y);
        const y1 = Math.min(y + height, clipBBox.y + clipBBox.height);

        clipBBox = new BBox(x0, y0, x1 - x0, y1 - y0);
    }

    const borderScale = Math.max(maxVerticalCornerRadius / height, maxHorizontalCornerRadius / width, 1);

    if (borderScale > 1) {
        topLeftCornerRadius /= borderScale;
        topRightCornerRadius /= borderScale;
        bottomRightCornerRadius /= borderScale;
        bottomLeftCornerRadius /= borderScale;
    }

    let drawTopLeftCorner = true;
    let drawTopRightCorner = true;
    let drawBottomRightCorner = true;
    let drawBottomLeftCorner = true;

    let topLeftCorner: Corner | undefined;
    let topRightCorner: Corner | undefined;
    let bottomRightCorner: Corner | undefined;
    let bottomLeftCorner: Corner | undefined;

    if (drawTopLeftCorner) {
        const nodes = cornerEdges(
            clipBBox.height,
            clipBBox.width,
            Math.max(x + topLeftCornerRadius - clipBBox.x, 0),
            Math.max(y + topLeftCornerRadius - clipBBox.y, 0),
            topLeftCornerRadius
        );

        if (nodes.leadingClipped) drawBottomLeftCorner = false;
        if (nodes.trailingClipped) drawTopRightCorner = false;

        const x0 = Math.max(clipBBox.x + nodes.leading1, clipBBox.x);
        const y0 = Math.max(clipBBox.y + nodes.leading0, clipBBox.y);
        const x1 = Math.max(clipBBox.x + nodes.trailing1, clipBBox.x);
        const y1 = Math.max(clipBBox.y + nodes.trailing0, clipBBox.y);
        const cx = x + topLeftCornerRadius;
        const cy = y + topLeftCornerRadius;
        topLeftCorner = { x0, y0, x1, y1, cx, cy };
    }

    if (drawTopRightCorner) {
        const nodes = cornerEdges(
            clipBBox.width,
            clipBBox.height,
            Math.max(y + topRightCornerRadius - clipBBox.y, 0),
            Math.max(clipBBox.x + clipBBox.width - (x + width - topRightCornerRadius), 0),
            topRightCornerRadius
        );

        if (nodes.leadingClipped) drawTopLeftCorner = false;
        if (nodes.trailingClipped) drawBottomRightCorner = false;

        const x0 = Math.min(clipBBox.x + clipBBox.width - nodes.leading0, clipBBox.x + clipBBox.width);
        const y0 = Math.max(clipBBox.y + nodes.leading1, clipBBox.y);
        const x1 = Math.min(clipBBox.x + clipBBox.width - nodes.trailing0, clipBBox.x + clipBBox.width);
        const y1 = Math.max(clipBBox.y + nodes.trailing1, clipBBox.y);
        const cx = x + width - topRightCornerRadius;
        const cy = y + topRightCornerRadius;
        topRightCorner = { x0, y0, x1, y1, cx, cy };
    }

    if (drawBottomRightCorner) {
        const nodes = cornerEdges(
            clipBBox.height,
            clipBBox.width,
            Math.max(clipBBox.x + clipBBox.width - (x + width - bottomRightCornerRadius), 0),
            Math.max(clipBBox.y + clipBBox.height - (y + height - bottomRightCornerRadius), 0),
            bottomRightCornerRadius
        );

        if (nodes.leadingClipped) drawTopRightCorner = false;
        if (nodes.trailingClipped) drawBottomLeftCorner = false;

        const x0 = Math.min(clipBBox.x + clipBBox.width - nodes.leading1, clipBBox.x + clipBBox.width);
        const y0 = Math.min(clipBBox.y + clipBBox.height - nodes.leading0, clipBBox.y + clipBBox.height);
        const x1 = Math.min(clipBBox.x + clipBBox.width - nodes.trailing1, clipBBox.x + clipBBox.width);
        const y1 = Math.min(clipBBox.y + clipBBox.height - nodes.trailing0, clipBBox.y + clipBBox.height);
        const cx = x + width - bottomRightCornerRadius;
        const cy = y + height - bottomRightCornerRadius;
        bottomRightCorner = { x0, y0, x1, y1, cx, cy };
    }

    if (drawBottomLeftCorner) {
        const nodes = cornerEdges(
            clipBBox.width,
            clipBBox.height,
            Math.max(clipBBox.y + clipBBox.height - (y + height - bottomLeftCornerRadius), 0),
            Math.max(x + bottomLeftCornerRadius - clipBBox.x, 0),
            bottomLeftCornerRadius
        );

        if (nodes.leadingClipped) drawBottomRightCorner = false;
        if (nodes.trailingClipped) drawTopLeftCorner = false;

        const x0 = Math.max(clipBBox.x + nodes.leading0, clipBBox.x);
        const y0 = Math.min(clipBBox.y + clipBBox.height - nodes.leading1, clipBBox.y + clipBBox.height);
        const x1 = Math.max(clipBBox.x + nodes.trailing0, clipBBox.x);
        const y1 = Math.min(clipBBox.y + clipBBox.height - nodes.trailing1, clipBBox.y + clipBBox.height);
        const cx = x + bottomLeftCornerRadius;
        const cy = y + height - bottomLeftCornerRadius;
        bottomLeftCorner = { x0, y0, x1, y1, cx, cy };
    }

    let didMove = false;
    if (drawTopLeftCorner && topLeftCorner != null) {
        drawCorner(path, topLeftCorner, topLeftCornerRadius, !didMove);
        didMove ||= true;
    }
    if (drawTopRightCorner && topRightCorner != null) {
        drawCorner(path, topRightCorner, topRightCornerRadius, !didMove);
        didMove ||= true;
    }
    if (drawBottomRightCorner && bottomRightCorner != null) {
        drawCorner(path, bottomRightCorner, bottomRightCornerRadius, !didMove);
        didMove ||= true;
    }
    if (drawBottomLeftCorner && bottomLeftCorner != null) {
        drawCorner(path, bottomLeftCorner, bottomLeftCornerRadius, !didMove);
    }
    path.closePath();
}

/** The change-detected properties of a rect that only change how its path is painted, never the path itself. */
const PAINT_ONLY_PROPERTIES: ReadonlySet<string> = new Set([
    '__fill',
    '__fillOpacity',
    '__stroke',
    '__strokeOpacity',
    '__opacity',
    '__fillShadow',
    '__fillGlow',
    '__shadowMode',
    '__fillBBox',
    '__fillParams',
    '__lineDash',
    '__lineDashOffset',
    '__lineCap',
    '__lineJoin',
    '__miterLimit',
]);

export class Rect<D = unknown> extends Path<D> implements DistantObject {
    static override readonly className: string = 'Rect';

    readonly borderPath = new ExtendedPath2D();

    @DeclaredSceneChangeDetection()
    x: number = 0;
    declare __x: number; // optimised field accessor

    @DeclaredSceneChangeDetection()
    y: number = 0;
    declare __y: number; // optimised field accessor

    @DeclaredSceneChangeDetection()
    width: number = 10;
    declare __width: number; // optimised field accessor

    @DeclaredSceneChangeDetection()
    height: number = 10;
    declare __height: number; // optimised field accessor

    @DeclaredSceneChangeDetection()
    topLeftCornerRadius: number = 0;
    declare __topLeftCornerRadius: number; // optimised field accessor

    @DeclaredSceneChangeDetection()
    topRightCornerRadius: number = 0;
    declare __topRightCornerRadius: number; // optimised field accessor

    @DeclaredSceneChangeDetection()
    bottomRightCornerRadius: number = 0;
    declare __bottomRightCornerRadius: number; // optimised field accessor

    @DeclaredSceneChangeDetection()
    bottomLeftCornerRadius: number = 0;
    declare __bottomLeftCornerRadius: number; // optimised field accessor

    override serialize(): SerializedNodeState {
        return { type: 'rect', props: this.serializeProps(), svgPath: this.serializeSvgPath() };
    }

    protected override serializeProps(): SerializedRectProps {
        const { x, y, width, height, clipBBox } = this;
        const props: SerializedRectProps = { ...super.serializeProps(), x, y, width, height };
        // Expose the clip window (a rect's reveal mask) so trajectory tests can read the sweep; emit it
        // only when a clipBBox is set, leaving static rects' serialized state unchanged.
        if (clipBBox != null) {
            props.clipX0 = clipBBox.x;
            props.clipY0 = clipBBox.y;
            props.clipX1 = clipBBox.x + clipBBox.width;
            props.clipY1 = clipBBox.y + clipBBox.height;
        }
        return props;
    }

    set cornerRadius(cornerRadius: number) {
        this.topLeftCornerRadius = cornerRadius;
        this.topRightCornerRadius = cornerRadius;
        this.bottomRightCornerRadius = cornerRadius;
        this.bottomLeftCornerRadius = cornerRadius;
    }

    @DeclaredSceneChangeDetection({ equals: boxesEqual })
    clipBBox?: BBox = undefined;
    declare __clipBBox: BBox | undefined; // optimised field accessor

    /**
     * If `true`, the rect is aligned to the pixel grid for crisp looking lines.
     * Animated rects may not look nice with this option enabled, for example
     * when a rect is translated by a sub-pixel value on each frame.
     */
    @DeclaredSceneChangeDetection()
    crisp: boolean = false;
    declare __crisp: boolean; // optimised field accessor

    /**
     * When crisp, snaps this dimension's edge-pair centre-preservingly so the rect's centre stays on
     * its datum coordinate (see {@link Shape.alignCentre}). Used by bars for the category dimension so
     * they align with axis gridlines; `undefined` keeps the independent per-edge snap.
     */
    @DeclaredSceneChangeDetection()
    crispCentreDirection: 'x' | 'y' | undefined = undefined;
    declare __crispCentreDirection: 'x' | 'y' | undefined; // optimised field accessor

    private readonly crispCentreScratch = { start: 0, length: 0 };

    private borderClipPath?: ExtendedPath2D;
    private readonly cornerRadiiScratch: CornerRadii = { topLeft: 0, topRight: 0, bottomRight: 0, bottomLeft: 0 };

    /** Whether the stroke covers the rect and leaves no fill path, so its glow is cast from {@link paintedByStroke}. */
    protected coveredByStroke = false;
    private paintedByStroke?: ExtendedPath2D;
    private paintedByStrokeStale = false;
    private readonly paintedByStrokeRect = { x: 0, y: 0, width: 0, height: 0 };

    private lastUpdatePathStrokeWidth: number = this.__strokeWidth;

    /** The stroke width is written without marking the path dirty (see `setStyleProperties`), so check it here. */
    protected override isDirtyPath() {
        return this.lastUpdatePathStrokeWidth !== this.__strokeWidth;
    }

    protected override affectsPath(property: string): boolean {
        return !PAINT_ONLY_PROPERTIES.has(property);
    }

    private effectiveStrokeWidth: number = this.__strokeWidth;

    /** Set by `updatePath` when the corners are square, so hit testing and distance can use the bbox, not the path. */
    private squareCorners = false;

    /** Set by `updatePath` when just a square rect is filled. Subclasses with own paths clear it. */
    protected plainRect = false;
    private plainRectX = 0;
    private plainRectY = 0;
    private plainRectWidth = 0;
    private plainRectHeight = 0;

    // The clip's values as last applied: a series may edit the clip object it handed over in place, so comparing
    // objects can't tell that it moved. Scalars, as an array would allocate on every animation frame.
    private hasAppliedClip = false;
    private appliedClipX = 0;
    private appliedClipY = 0;
    private appliedClipWidth = 0;
    private appliedClipHeight = 0;

    /**
     * When the rectangle's width or height is less than a pixel
     * and crisp mode is on, the rectangle will still fit into the pixel,
     * but will be less opaque to make an effect of holding less space.
     */
    protected microPixelEffectOpacity: number = 1;

    override updatePath() {
        const {
            path,
            borderPath,
            __crisp: crisp,
            __topLeftCornerRadius: topLeft,
            __topRightCornerRadius: topRight,
            __bottomRightCornerRadius: bottomRight,
            __bottomLeftCornerRadius: bottomLeft,
        } = this;
        let { __x: x, __y: y, __width: w, __height: h, __strokeWidth: strokeWidth, __clipBBox: clipBBox } = this;
        const pixelRatio = this.layerManager?.canvas.pixelRatio ?? 1;
        const pixelSize = 1 / pixelRatio;
        const squareCorners = topLeft === 0 && topRight === 0 && bottomRight === 0 && bottomLeft === 0;
        let microPixelEffectOpacity = 1;

        path.clear();
        // Skip `clear()` on an empty border path: it allocates a new Path2D.
        if (!borderPath.isEmpty()) {
            borderPath.clear();
        }
        this.plainRect = false;
        this.coveredByStroke = false;

        if (w === 0 || h === 0) {
            this.effectiveStrokeWidth = 0;
            this.lastUpdatePathStrokeWidth = 0;
            this.microPixelEffectOpacity = 0;
            this.borderClipPath = undefined;
            return;
        }

        if (crisp) {
            if (w <= pixelSize) {
                microPixelEffectOpacity *= w / pixelSize;
            }
            if (h <= pixelSize) {
                microPixelEffectOpacity *= h / pixelSize;
            }
            const centreDirection = this.__crispCentreDirection;
            if (centreDirection === 'x') {
                ({ start: x, length: w } = this.alignCentre(x, w, this.crispCentreScratch));
            } else {
                w = this.align(x, w);
                x = this.align(x);
            }
            if (centreDirection === 'y') {
                ({ start: y, length: h } = this.alignCentre(y, h, this.crispCentreScratch));
            } else {
                h = this.align(y, h);
                y = this.align(y);
            }

            if (clipBBox == null) {
                clipBBox = undefined;
            } else if (centreDirection === 'x') {
                // The clip must use the body's centre-snap, or an animated bar settles off a static one.
                const { start: cx, length: cw } = this.alignCentre(clipBBox.x, clipBBox.width, this.crispCentreScratch);
                clipBBox = new BBox(cx, this.align(clipBBox.y), cw, this.align(clipBBox.y, clipBBox.height));
            } else if (centreDirection === 'y') {
                const { start: cy, length: ch } = this.alignCentre(
                    clipBBox.y,
                    clipBBox.height,
                    this.crispCentreScratch
                );
                clipBBox = new BBox(this.align(clipBBox.x), cy, this.align(clipBBox.x, clipBBox.width), ch);
            } else {
                clipBBox = new BBox(
                    this.align(clipBBox.x),
                    this.align(clipBBox.y),
                    this.align(clipBBox.x, clipBBox.width),
                    this.align(clipBBox.y, clipBBox.height)
                );
            }
        }

        if (strokeWidth > 0) {
            let visibleW = w;
            let visibleH = h;
            if (clipBBox != null) {
                visibleW = Math.min(x + w, clipBBox.x + clipBBox.width) - Math.max(x, clipBBox.x);
                visibleH = Math.min(y + h, clipBBox.y + clipBBox.height) - Math.max(y, clipBBox.y);
            }

            if (w < pixelSize) {
                // Too narrow, draw a vertical stroke
                const lx = x + pixelSize / 2;
                borderPath.moveTo(lx, y);
                borderPath.lineTo(lx, y + h);
                strokeWidth = pixelSize;
                this.borderClipPath = undefined;
                this.setPaintedByStroke(x, y, pixelSize, h);
            } else if (h < pixelSize) {
                // Too narrow, draw a horizontal stroke
                const ly = y + pixelSize / 2;
                borderPath.moveTo(x, ly);
                borderPath.lineTo(x + w, ly);
                strokeWidth = pixelSize;
                this.borderClipPath = undefined;
                this.setPaintedByStroke(x, y, w, pixelSize);
            } else if (strokeWidth < visibleW && strokeWidth < visibleH) {
                const halfStrokeWidth = strokeWidth / 2;
                x += halfStrokeWidth;
                y += halfStrokeWidth;
                w -= strokeWidth;
                h -= strokeWidth;

                const adjustedClipBBox = clipBBox?.clone().shrink(halfStrokeWidth);

                const cornerRadii: CornerRadii = {
                    topLeft: topLeft > 0 ? topLeft - strokeWidth : 0,
                    topRight: topRight > 0 ? topRight - strokeWidth : 0,
                    bottomRight: bottomRight > 0 ? bottomRight - strokeWidth : 0,
                    bottomLeft: bottomLeft > 0 ? bottomLeft - strokeWidth : 0,
                };

                // Clipping not needed in this case; fill to center of stroke.
                this.borderClipPath = undefined;

                if (
                    w > 0 &&
                    h > 0 &&
                    (adjustedClipBBox == null || (adjustedClipBBox?.width > 0 && adjustedClipBBox?.height > 0))
                ) {
                    clippedRoundRect(path, x, y, w, h, cornerRadii, adjustedClipBBox);
                    clippedRoundRect(borderPath, x, y, w, h, cornerRadii, adjustedClipBBox);
                }
            } else {
                // Skip the fill and just render the stroke, which is drawn along this clip.
                this.borderClipPath ??= new ExtendedPath2D();
                if (!this.borderClipPath.isEmpty()) {
                    this.borderClipPath.clear();
                }
                if (visibleW > 0 && visibleH > 0) {
                    const cornerRadii = this.cornerRadiiScratch;
                    cornerRadii.topLeft = topLeft;
                    cornerRadii.topRight = topRight;
                    cornerRadii.bottomRight = bottomRight;
                    cornerRadii.bottomLeft = bottomLeft;
                    clippedRoundRect(this.borderClipPath, x, y, w, h, cornerRadii, clipBBox);
                    this.coveredByStroke = true;
                }
            }
        } else {
            const cornerRadii: CornerRadii = { topLeft, topRight, bottomRight, bottomLeft };
            // No borderPath needed, and thus no clipPath needed either. Fill to full extent of
            // Rect.
            this.borderClipPath = undefined;
            clippedRoundRect(path, x, y, w, h, cornerRadii, clipBBox);

            if (clipBBox == null && squareCorners) {
                this.plainRect = true;
                this.plainRectX = x;
                this.plainRectY = y;
                this.plainRectWidth = w;
                this.plainRectHeight = h;
            }
        }

        // Path's isPointInPath and distanceSquared are expensive, so use the BBox if the corners aren't rounded.
        this.squareCorners = squareCorners;

        this.effectiveStrokeWidth = strokeWidth;
        this.lastUpdatePathStrokeWidth = strokeWidth;
        this.microPixelEffectOpacity = microPixelEffectOpacity;
    }

    private setPaintedByStroke(x: number, y: number, width: number, height: number) {
        const painted = this.paintedByStrokeRect;
        this.coveredByStroke = true;
        if (painted.x === x && painted.y === y && painted.width === width && painted.height === height) return;
        painted.x = x;
        painted.y = y;
        painted.width = width;
        painted.height = height;
        this.paintedByStrokeStale = true;
    }

    protected override getGlowPathPaintedByStroke(): Path2D | undefined {
        if (!this.coveredByStroke || !super.hasStrokeOutline()) return;
        if (this.borderClipPath != null) return this.borderClipPath.getPath2D();
        this.paintedByStroke ??= new ExtendedPath2D();
        if (this.paintedByStrokeStale) {
            const { x, y, width, height } = this.paintedByStrokeRect;
            this.paintedByStroke.clear();
            this.paintedByStroke.rect(x, y, width, height);
            this.paintedByStrokeStale = false;
        }
        return this.paintedByStroke.getPath2D();
    }

    /** A stroke that covers the rect paints no outline past it, so a glow and its `gap` are measured from what it paints. */
    protected override hasStrokeOutline(): boolean {
        return !this.coveredByStroke && super.hasStrokeOutline();
    }

    protected override computeBBox(): BBox {
        const { __x: x, __y: y, __width: width, __height: height, __clipBBox: clipBBox } = this;
        return clipBBox?.clone() ?? new BBox(x, y, width, height);
    }

    override isPointInPath(x: number, y: number): boolean {
        if (this.squareCorners) {
            return this.getBBox().containsPoint(x, y);
        }
        const hitPath = this.hitPath();
        return hitPath.closedPath && hitPath.isPointInPath(x, y);
    }

    protected override distanceSquaredTransformedPoint(x: number, y: number): number {
        const hitPath = this.hitPath();
        if (hitPath.closedPath && hitPath.isPointInPath(x, y)) {
            return 0;
        }
        return hitPath.distanceSquared(x, y);
    }

    /** A rect drawn by its stroke alone has an empty fill path, so it is hit where its stroke paints. */
    private hitPath(): ExtendedPath2D {
        this.updatePathIfDirty();
        const { path, borderClipPath } = this;
        return borderClipPath != null && path.isEmpty() ? borderClipPath : path;
    }

    get midPoint(): { x: number; y: number } {
        return { x: this.__x + this.__width / 2, y: this.__y + this.__height / 2 };
    }

    /**
     * High-performance static property setter that bypasses the decorator system entirely.
     * Writes directly to backing fields (__propertyName) to avoid:
     * - Decorator setter chains and equality checks
     * - Multiple onChangeDetection calls per property
     * - Object.keys() iteration in assignIfNotStrictlyEqual
     * - Object allocation overhead
     *
     * A single markDirty() call at the end ensures the scene graph is properly invalidated.
     * WARNING: Only use for hot paths where performance is critical and properties don't need
     * individual change detection (e.g., when updating many nodes in a loop).
     */
    setStaticProperties(
        drawingMode: AgDrawingMode,
        topLeftCornerRadius: number,
        topRightCornerRadius: number,
        bottomRightCornerRadius: number,
        bottomLeftCornerRadius: number,
        visible: boolean,
        crisp: boolean,
        fillShadow: NormalisedDropShadowOptions | undefined,
        fillGlow: NormalisedDropShadowOptions | undefined
    ): boolean {
        // Only what shapes the path needs it rebuilt, and nothing needs the scene redrawn when nothing changed.
        const pathChanged =
            this.__topLeftCornerRadius !== topLeftCornerRadius ||
            this.__topRightCornerRadius !== topRightCornerRadius ||
            this.__bottomRightCornerRadius !== bottomRightCornerRadius ||
            this.__bottomLeftCornerRadius !== bottomLeftCornerRadius ||
            this.__crisp !== crisp;
        const changed =
            pathChanged ||
            this.__drawingMode !== drawingMode ||
            this.__visible !== visible ||
            this.__fillShadow !== fillShadow ||
            this.__fillGlow !== fillGlow;
        if (!changed) return false;

        // Direct backing field writes bypass SceneChangeDetection decorators
        this.__drawingMode = drawingMode;
        this.__topLeftCornerRadius = topLeftCornerRadius;
        this.__topRightCornerRadius = topRightCornerRadius;
        this.__bottomRightCornerRadius = bottomRightCornerRadius;
        this.__bottomLeftCornerRadius = bottomLeftCornerRadius;
        this.__visible = visible;
        this.__crisp = crisp;
        this.__fillShadow = fillShadow;
        this.__fillGlow = fillGlow;
        this.onCastChange();

        if (pathChanged) {
            this.dirtyPath = true;
        }

        // Single dirty notification for the batch
        this.markDirty();
        return true;
    }

    private clipUnchanged(clipBBox: BBox | undefined) {
        const held = this.__clipBBox;
        if (!this.hasAppliedClip || clipBBox == null || held == null) {
            return !this.hasAppliedClip && clipBBox == null && held == null;
        }
        return this.isAppliedClip(clipBBox) && this.isAppliedClip(held);
    }

    private isAppliedClip({ x, y, width, height }: BBox) {
        return (
            x === this.appliedClipX &&
            y === this.appliedClipY &&
            width === this.appliedClipWidth &&
            height === this.appliedClipHeight
        );
    }

    /**
     * High-performance animation reset that bypasses the decorator system entirely.
     * Writes directly to backing fields (__x, __y, etc.) to avoid:
     * - Decorator setter chains and equality checks
     * - Multiple onChangeDetection calls
     * - Object.keys() iteration
     *
     * A single markDirty() call at the end ensures the scene graph is properly invalidated.
     * WARNING: Only use for animation hot paths where performance is critical.
     */
    resetAnimationProperties(
        x: number,
        y: number,
        width: number,
        height: number,
        opacity: number,
        clipBBox: BBox | undefined
    ): void {
        // A rect left where it was needs neither its path rebuilt nor the scene redrawn.
        if (
            this.clipUnchanged(clipBBox) &&
            this.__x === x &&
            this.__y === y &&
            this.__width === width &&
            this.__height === height &&
            this.__opacity === opacity
        ) {
            return;
        }

        // Direct backing field writes bypass SceneChangeDetection decorators
        this.__x = x;
        this.__y = y;
        this.__width = width;
        this.__height = height;
        this.__opacity = opacity;
        this.__clipBBox = clipBBox;
        this.hasAppliedClip = clipBBox != null;
        if (clipBBox != null) {
            this.appliedClipX = clipBBox.x;
            this.appliedClipY = clipBBox.y;
            this.appliedClipWidth = clipBBox.width;
            this.appliedClipHeight = clipBBox.height;
        }
        this.dirtyPath = true;

        // Single dirty notification for the batch
        this.markDirty();
    }

    override distanceSquared(x: number, y: number): number {
        if (this.squareCorners) {
            return this.getBBox().distanceSquared(x, y);
        }
        return this.distanceSquaredTransformedPoint(x, y);
    }

    protected override applyFillAndAlpha(
        ctx: CanvasContext,
        logger: Logger,
        bboxOverride?: BBox,
        fillBBoxOverride?: BBox
    ) {
        super.applyFillAndAlpha(ctx, logger, bboxOverride, fillBBoxOverride);
        if (this.microPixelEffectOpacity !== 1) {
            ctx.globalAlpha *= this.microPixelEffectOpacity;
        }
    }

    protected override getPaintOpacityScale(): number {
        return this.microPixelEffectOpacity;
    }

    /** `Rect` has its own stroke pass, so only the `fill` shadow mode works. */
    protected override onShadowModeChange() {
        this.__shadowMode = 'fill';
    }

    protected override applyStrokeAndAlpha(ctx: CanvasContext): void {
        super.applyStrokeAndAlpha(ctx);
        if (this.microPixelEffectOpacity !== 1) {
            ctx.globalAlpha *= this.microPixelEffectOpacity;
        }
    }

    /** Whether the rect is one `fillRect` of a plain colour: no shadow, cutout, gradient, pattern, image or clip. */
    private fillsDirectly(): boolean {
        return (
            this.plainRect &&
            shadowPass.state === 'none' &&
            this.__fillShadow?.enabled !== true &&
            this.__drawingMode !== 'cutout' &&
            !this.clip &&
            this.fillImage == null &&
            this.fillGradient == null &&
            this.fillPattern == null
        );
    }

    /** A directly filled rect only sets the fill style and restores `globalAlpha`, so it needs no save and restore. */
    protected override needsIsolatedState(): boolean {
        return !this.fillsDirectly();
    }

    override drawPath(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, logger: Logger): void {
        if (this.fillsDirectly()) {
            // No path: `executeFill` fills the rect itself, and a plain rect has no stroke to draw.
            this.fillStroke(ctx, logger);
        } else {
            super.drawPath(ctx, logger);
        }
    }

    protected override executeFill(ctx: CanvasContext, path?: Path2D) {
        if (path == null && this.plainRect) {
            ctx.fillRect(this.plainRectX, this.plainRectY, this.plainRectWidth, this.plainRectHeight);
        } else {
            super.executeFill(ctx, path);
        }
    }

    protected override renderStroke(
        ctx: CanvasRenderingContext2D & { setLineDash(lineDash: readonly number[]): void }
    ) {
        const { stroke, effectiveStrokeWidth } = this;

        if (stroke != null && stroke !== '' && effectiveStrokeWidth > 0) {
            const { globalAlpha } = ctx;
            const { lineDash, lineDashOffset, lineCap, lineJoin, borderPath, borderClipPath } = this;

            if (borderClipPath) {
                ctx.clip(borderClipPath.getPath2D());
            }

            this.applyStrokeAndAlpha(ctx);
            ctx.lineWidth = effectiveStrokeWidth;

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

            ctx.stroke((borderClipPath ?? borderPath).getPath2D());
            ctx.globalAlpha = globalAlpha;
        }
    }
}
