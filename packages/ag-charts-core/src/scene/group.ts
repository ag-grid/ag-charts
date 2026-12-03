import { toIterable } from '../data/iterators';
import { clamp } from '../data/numbers';
import { canRenderTextOffscreen } from '../rendering/canvasUtil';
import { DeclaredSceneChangeDetection, SceneChangeDetection } from '../rendering/changeDetectable';
import { alignBefore } from '../rendering/pixel';
import type { SerializedGroupProps, SerializedNodeState } from '../types/scene';
import { BBox } from './bbox';
import { HdpiOffscreenCanvas } from './canvas/hdpiOffscreenCanvas';
import type { ChildNodeCounts, IScene, RenderContext } from './node';
import { Node, PointerEvents } from './node';
import { type CollectedFrame, ShadowCollector } from './shadowCollector';
import { renderChildrenWithShadowBatches, renderChildrenWithSuppressedShadows } from './shadowCompositor';
import { castsCutOnly, getBatchedShadow, getRootShadow, releaseShadowScratch } from './shadowEngine';
import { shadowPass } from './shadowPass';
import type { ShadowCover } from './shadowRoot';
import { castGlowOverlay, castRootShadows, releaseShadowRoot } from './shadowRoot';
import { type CanvasContext, Shape } from './shape/shape';
import {
    Rotatable,
    type RotatableType,
    Scalable,
    type ScalableType,
    Transformable,
    Translatable,
    type TranslatableType,
} from './transformable';
import { type ZIndex, compareZIndex } from './zIndex';

interface OffscreenImageBitmap {
    bitmap: ImageBitmap;
    x: number;
    y: number;
    width: number;
    height: number;
}

let sharedOffscreenCanvas: HdpiOffscreenCanvas | undefined;

/** Past this share of a layer's area, a clipped partial repaint costs more than repainting the layer whole. */
const PARTIAL_REPAINT_MAX_AREA_SHARE = 0.5;

/** How far the layer's transform may be from `scale(pixelRatio)` plus a translation before it counts as different. */
const TRANSFORM_EPSILON = 1e-9;

type Dirtiness = 'clean' | 'partial' | 'full';

const NO_GROUPS: readonly Group[] = [];

/** Whether the node casts in either slot of its shape, a shadow or a glow, through the nearest of `castOf`. */
function castsInEitherSlot(node: Node, castOf: typeof getRootShadow): boolean {
    return castOf(node) != null || castOf(node, 'glow') != null;
}

/** A child that casts a shadow or glow the group batches, or, if `shared`, that its root casts, see {@link getCasterKinds}. */
const CASTER = 1;
/** A child whose glow the root casts in its overlay. */
const GLOW_CASTER = 2;
/** A child that casts no glow and only cuts its footprint out of the overlay. */
const CUT_CASTER = 4;

/**
 * Which of a group's caster counts a visible child adds to, with its glow looked up once. A cutout is counted as a caster
 * whether or not the group is in a layer, as that is known only when the root gathers its frames.
 */
function getCasterKinds(child: Node, shared: boolean, glows: boolean): number {
    const rootGlow = shared || glows ? getRootShadow(child, 'glow') : undefined;
    const casts = shared
        ? rootGlow != null || getRootShadow(child) != null
        : castsInEitherSlot(child, getBatchedShadow);
    if (glows && rootGlow != null) return casts ? CASTER | GLOW_CASTER : GLOW_CASTER;
    return (casts ? CASTER : 0) | (castsCutOnly(child) ? CUT_CASTER : 0);
}

/** Whether a child has a shadow or glow set, without which {@link getCasterKinds} finds it casts nothing. */
function mayCast(node: Node): boolean {
    return node instanceof Shape && (node.__fillShadow != null || node.__fillGlow != null);
}

/** The children that a group has the root cast for: see {@link Group.batchShadows}. Cuts of the overlay are not casts. */
function rootCasterTotal(shared: boolean, glows: boolean, casters: number, glowCasters: number): number {
    if (shared) return casters;
    return glows ? glowCasters : 0;
}

export class Group<TDatum = unknown> extends Node<TDatum> {
    static override readonly className: string = 'Group';

    static is(value: unknown): value is Group {
        return value instanceof Group;
    }

    static computeChildrenBBox(nodes: Iterable<Node>, skipInvisible = true) {
        return BBox.merge(Node.extractBBoxes(nodes, skipInvisible));
    }

    private static compareChildren(this: void, a: Node, b: Node) {
        const zIndexOrder = compareZIndex(a.__zIndex, b.__zIndex);
        return zIndexOrder === 0 ? a.serialNumber - b.serialNumber : zIndexOrder;
    }

    private readonly childNodes = new Set<Node>();
    /**
     * Whether a child may have a shadow or glow set. It is cleared only by a {@link preRender} that finds none, and set again
     * as a child gains one or a child that has one is appended.
     */
    private childMayCast = true;

    public dirty = false;
    /** Whether the group changed in a way {@link regionSources} don't bound. */
    private fullDirty = true;
    /** The descendants that marked only a region dirty since the layer was last painted, if this group owns a layer. */
    private regionSources: Set<Node> | undefined = undefined;
    /** Whether the layer's bitmap holds exactly what a full repaint of the last frame produced. */
    private layerValid = false;
    private layerRenderFailed = false;
    /** The transform the layer was last painted with. */
    private layerTransform: DOMMatrix | undefined = undefined;
    private dirtyZIndex: boolean = false;
    private clipRect: BBox | undefined = undefined;

    @SceneChangeDetection({ convertor: (v: number) => clamp(0, v, 1) })
    opacity: number = 1;

    /**
     * Whether each run of children that share their shadow is drawn as a batch: the silhouettes of the run are blurred
     * once, beneath all of the run's items, rather than each child casting a blurred shadow of its own. A group whose
     * children cast no shadow is not affected. See {@link renderChildrenWithShadowBatches}.
     *
     * `'by-layer'` also ends a batch at a change of the children's `zIndex`, so that the shadow of a child on an upper
     * layer still lands on the lower one, as the depths of a treemap do. A group whose children's `zIndex` only orders
     * them, as the markers of an aggregated scatter do, uses `true`, so that they stay one batch.
     *
     * `'shared'` casts the shadows through the nearest {@link shadowRoot} above the group, beneath the items of every group
     * that does, and batches them itself only if the root can't cast. A `'by-layer'` group casts only its glows through the root.
     */
    @SceneChangeDetection()
    batchShadows: boolean | 'by-layer' | 'shared' = false;

    /** Whether the group casts the shadows of the groups below it that share them, before any of them draws. */
    readonly shadowRoot: boolean;

    /** The series that the glows cast below this group belong to, see {@link cutsOwnGlows}. */
    glowOwner: object | undefined = undefined;

    /** Whether the shapes of the group cut their footprint out of the glows of their {@link glowOwner} alone. */
    @DeclaredSceneChangeDetection()
    cutsOwnGlows!: boolean;
    declare __cutsOwnGlows: boolean; // optimised field accessor

    /**
     * Whether the shapes of the child groups of a {@link cutsOwnGlows} group cut in its frame, so that a group per datum, such as
     * an error bar, makes none of its own. Those child groups must not transform, clip or fade what they hold, nor cast.
     */
    @DeclaredSceneChangeDetection()
    cutsGroupedShapes!: boolean;
    declare __cutsGroupedShapes: boolean; // optimised field accessor

    /** Whether the groups at or below this one hold the hovered item, whose glows the root casts above its overlay. */
    @DeclaredSceneChangeDetection()
    castsHoveredGlows!: boolean;
    declare __castsHoveredGlows: boolean; // optimised field accessor

    /** Whether this group or one above it {@link castsHoveredGlows}, which {@link preRender} sets before the group's counts. */
    private inHoveredLayer = false;

    /** Whether the group holds the highlight copies of hovered items, which cut a no-`gap` glow where they paint see-through. */
    readonly holdsHighlight: boolean;

    /** Whether this group or one above it {@link holdsHighlight}, which {@link preRender} sets before the group's counts. */
    private inHighlight = false;

    /** Whether this group or one above it {@link cutsOwnGlows}, which {@link preRender} sets before the group's counts. */
    private inOwnCuts = false;

    /**
     * On a shadow root, the groups whose shadows its last cast drew, which draw without them. Each maps to whether the cover
     * includes the group's cutouts, which it does only for a group inside a layer of its own.
     */
    private sharedShadowCover: ReadonlyMap<Group, ShadowCover> | undefined = undefined;

    /** On a shadow root, the level its overlay casts the glows of the `shared` groups at: before the first child at or above it. */
    private readonly glowOverlayZIndex: ZIndex | undefined;

    /** On a shadow root, what its overlay's cast is kept under, or undefined while it has none. */
    private glowOverlayUser: object | undefined = undefined;

    /** On a shadow root, the groups whose glows the overlay of this render casts, or undefined if it casts none. */
    private glowOverlayFrames: readonly CollectedFrame<Group>[] | undefined = undefined;

    /** The children that cast a batched shadow, counted by {@link preRender}, or -1 until then. */
    private shadowCasterCount = -1;
    /** The children of a `shared` group that cast a glow through the root, which is -1 until counted. */
    private glowCasterCount = -1;
    /** The children that cut their footprint out of the root's glow overlay, which is -1 until counted. */
    private cutCasterCount = -1;
    /** The children that cut their footprint out of the root's glow overlay, in this group and the visible groups below it. */
    private sharedCutCount = -1;
    /** The glows cast through the root by this group and the visible groups below it, or -1 until counted. */
    private sharedGlowCasterCount = -1;

    /** The children that are groups, or undefined until they are listed, which is until the group is next marked dirty. */
    private childGroups: readonly Group[] | undefined = undefined;

    /** The children that cast through a shadow root in this group and the visible groups below it, or -1 until counted. */
    private sharedCasterCount = -1;

    /** Counts the times that the group, or anything below it, was marked dirty, so that a cache can tell it is unchanged. */
    private shadowVersion = 0;

    override serialize(): SerializedNodeState {
        return { type: 'group', props: this.serializeProps() };
    }

    protected override serializeProps(): SerializedGroupProps {
        return { ...super.serializeProps(), opacity: this.opacity };
    }

    private _childFontDirty = true;
    private _cachedChildFont: string | undefined;

    renderToOffscreenCanvas: boolean;
    optimizeForInfrequentRedraws: boolean;

    // Used when renderToOffscreenCanvas: true
    private layer: HdpiOffscreenCanvas | undefined = undefined; // optimizeForInfrequentRedraws: false
    private image: OffscreenImageBitmap | undefined = undefined; // optimizeForInfrequentRedraws: true

    // Consistency with the rest of the scene outweighs the compositing optimisation.
    private get useOffscreenCanvas() {
        return this.renderToOffscreenCanvas && canRenderTextOffscreen();
    }

    constructor(opts?: {
        readonly name?: string;
        readonly zIndex?: ZIndex;
        readonly renderToOffscreenCanvas?: boolean;
        readonly optimizeForInfrequentRedraws?: boolean;
        readonly batchShadows?: boolean | 'by-layer' | 'shared';
        readonly cutsOwnGlows?: boolean;
        readonly cutsGroupedShapes?: boolean;
        readonly castsHoveredGlows?: boolean;
        readonly holdsHighlight?: boolean;
        readonly shadowRoot?: boolean;
        readonly glowOverlayZIndex?: ZIndex;
    }) {
        super(opts);
        this.isContainerNode = true;
        this.renderToOffscreenCanvas = opts?.renderToOffscreenCanvas === true;
        this.optimizeForInfrequentRedraws = opts?.optimizeForInfrequentRedraws === true;
        this.batchShadows = opts?.batchShadows ?? false;
        // Set without their setters, as a new group is already dirty and a chart can make tens of thousands of groups.
        this.__cutsOwnGlows = opts?.cutsOwnGlows === true;
        this.__cutsGroupedShapes = opts?.cutsGroupedShapes === true;
        this.__castsHoveredGlows = opts?.castsHoveredGlows === true;
        this.holdsHighlight = opts?.holdsHighlight === true;
        this.shadowRoot = opts?.shadowRoot === true;
        this.glowOverlayZIndex = opts?.shadowRoot === true ? opts.glowOverlayZIndex : undefined;
    }

    // We consider a group to be boundless, thus any point belongs to it.
    override containsPoint(_x: number, _y: number): boolean {
        return true;
    }

    protected override computeBBox(): BBox | undefined {
        return Group.computeChildrenBBox(this.children());
    }

    private computeSafeClippingBBox(pixelRatio: number): BBox | undefined {
        const bbox = this.computeBBox();
        if (bbox?.isFinite() !== true) return;

        let strokeWidth = 0;
        const strokeMiterAmount = 4;
        for (const child of this.descendants()) {
            if (child instanceof Shape) {
                strokeWidth = Math.max(strokeWidth, child.strokeWidth);
            }
        }

        // Align bbox to pixels, and pad.
        const padding = Math.max(
            // Account for anti-aliasing artefacts
            1,
            // Account for strokes (incl. miters) - this may not be the best place to include this
            (strokeWidth / 2) * strokeMiterAmount
        );
        const { canvasX: originX, canvasY: originY } = Transformable.toCanvasPoint(this, 0, 0);
        const x = alignBefore(pixelRatio, originX + bbox.x - padding) - originX;
        const y = alignBefore(pixelRatio, originY + bbox.y - padding) - originY;
        const width = Math.ceil(bbox.x + bbox.width - x + padding);
        const height = Math.ceil(bbox.y + bbox.height - y + padding);

        return new BBox(x, y, width, height);
    }

    private prepareSharedCanvas(width: number, height: number, pixelRatio: number) {
        if (sharedOffscreenCanvas?.pixelRatio === pixelRatio) {
            sharedOffscreenCanvas.resize(width, height, pixelRatio);
        } else {
            sharedOffscreenCanvas = new HdpiOffscreenCanvas({ width, height, pixelRatio });
        }

        return sharedOffscreenCanvas;
    }

    override setScene(scene?: IScene) {
        const previousScene = this.scene;
        super.setScene(scene);

        if (previousScene !== scene) {
            releaseShadowScratch(previousScene, this);
            this.releaseGlowOverlay(previousScene);
            // Through the cover's setter, so that the groups it covered repaint if the root casts for them no more.
            if (this.shadowRoot) this.coverSharedShadows(undefined);
        }

        if (this.layer && previousScene && previousScene !== scene) {
            previousScene.layersManager.removeLayer(this.layer);
            this.layer = undefined;
            this.layerValid = false;
        }

        for (const child of this.children()) {
            child.setScene(scene);
        }
    }

    override resolveFont(): string | undefined {
        // Offscreen layer groups render to their own context, so returning undefined makes the parent's
        // resolveChildFont() skip past this group; renderInContext() still pre-sets the offscreen font.
        if (this.useOffscreenCanvas) return undefined;
        return this.resolveChildFont();
    }

    private resolveChildFont(): string | undefined {
        if (this._childFontDirty) {
            this._cachedChildFont = undefined;
            for (const child of this.children()) {
                const font = child.resolveFont();
                if (font != null) {
                    this._cachedChildFont = font;
                    break;
                }
            }
            this._childFontDirty = false;
        }
        return this._cachedChildFont;
    }

    override markDirty(property?: string): void {
        this.dirty = true;
        this.fullDirty = true;
        this._childFontDirty = true;
        this.shadowCasterCount = -1;
        this.glowCasterCount = -1;
        this.cutCasterCount = -1;
        this.sharedCutCount = -1;
        this.sharedGlowCasterCount = -1;
        this.childGroups = undefined;
        this.sharedCasterCount = -1;
        this.shadowVersion++;
        super.markDirty(property);
    }

    /** Only the nearest layer owner records the source; anything that can't repaint in part takes an ordinary mark. */
    override markDirtyRegionOf(source: Node): void {
        if (this.batchLevel > 0) {
            super.markDirtyRegionOf(source);
            return;
        }

        if (!this.renderToOffscreenCanvas) {
            this.dirty = true;
            this.cachedBBox = undefined;
            this.parentNode?.markDirtyRegionOf(source);
            return;
        }

        if (this.layer == null || this.optimizeForInfrequentRedraws) {
            this.markDirty();
            return;
        }

        this.regionSources ??= new Set();
        this.regionSources.add(source);
        this.dirty = true;
        this.cachedBBox = undefined;
        this.parentNode?.markDirty();
    }

    protected override invalidateLayerOnRenderError(): void {
        if (this.layer == null) {
            super.invalidateLayerOnRenderError();
            return;
        }
        this.layerValid = false;
        this.layerRenderFailed = true;
    }

    override markDirtyChildrenOrder(): void {
        super.markDirtyChildrenOrder();
        this.dirtyZIndex = true;
        this.markDirty();
    }

    /**
     * Appends one or more new node instances to this parent.
     * If one needs to:
     * - move a child to the end of the list of children
     * - move a child from one parent to another (including parents in other scenes)
     * one should use the {@link insertBefore} method instead.
     * @param nodes A node or nodes to append.
     */
    append(nodes: Iterable<Node> | Node) {
        for (const node of toIterable(nodes)) {
            node.remove();
            this.childNodes.add(node);
            if (mayCast(node)) this.childMayCast = true;

            node.parentNode = this;
            node.setScene(this.scene);
        }

        this.markDirtyChildrenOrder();
        this.markDirty();
    }

    appendChild<T extends Node>(node: T): T {
        this.append(node);
        return node;
    }

    override noteChildMayCast() {
        this.childMayCast = true;
    }

    override removeChild(node: Node) {
        if (!this.childNodes?.delete(node)) {
            throw new Error(
                `AG Charts - internal error, unknown child node ${node.name ?? node.id} in $${this.name ?? this.id}`
            );
        }

        node.parentNode = undefined;
        node.setScene();

        this.markDirtyChildrenOrder();
        this.markDirty();
    }

    clear() {
        for (const child of this.children()) {
            delete child.parentNode;
            child.setScene();
        }
        this.childNodes?.clear();
        this.markDirty();
    }

    /**
     * Hit testing method.
     * Recursively checks if the given point is inside this node or any of its children.
     * Returns the first matching node or `undefined`.
     * Nodes that render later (show on top) are hit tested first.
     */
    override pickNode(x: number, y: number): Node | undefined {
        if (!this.visible || this.pointerEvents === PointerEvents.None || !this.containsPoint(x, y)) {
            return;
        }

        if (this.childNodes != null && this.childNodes.size !== 0) {
            const children = [...this.children()];
            // Nodes added later should be hit-tested first,
            // as they are rendered on top of the previously added nodes.
            for (let i = children.length - 1; i >= 0; i--) {
                const child = children[i];
                const hit = child.pickNode(x, y);
                if (hit != null) {
                    return hit;
                }
            }
        } else if (!this.isContainerNode) {
            // a leaf node, but not a container leaf
            return this;
        }
    }

    override pickNodes(x: number, y: number, into: Node[] = []): Node[] {
        if (!this.visible || this.pointerEvents === PointerEvents.None || !this.containsPoint(x, y)) {
            return into;
        }

        if (!this.isContainerNode) {
            into.push(this);
        }

        for (const child of this.children()) {
            child.pickNodes(x, y, into);
        }

        return into;
    }

    private _lastWidth = Number.NaN;
    private _lastHeight = Number.NaN;
    private _lastDevicePixelRatio = Number.NaN;
    private resolveDirtiness(renderCtx: RenderContext): Dirtiness {
        const { width, height, devicePixelRatio } = renderCtx;
        const { dirty, fullDirty, layer } = this;
        const layerResized = layer != null && (this._lastWidth !== width || this._lastHeight !== height);
        const pixelRatioChanged = this._lastDevicePixelRatio !== devicePixelRatio;
        this._lastWidth = width;
        this._lastHeight = height;
        this._lastDevicePixelRatio = devicePixelRatio;

        if (fullDirty || layerResized || pixelRatioChanged) return 'full';
        if (!dirty) return 'clean';
        return layer != null && this.layerValid && (this.regionSources?.size ?? 0) > 0 ? 'partial' : 'full';
    }

    /** The device-pixel region to repaint when the sources bound everything that changed, else `undefined`. */
    private resolveDirtyRegion(renderCtx: RenderContext, transform: DOMMatrix): BBox | undefined {
        const { layerTransform: last, regionSources } = this;
        const { width, height, devicePixelRatio: pixelRatio } = renderCtx;
        if (last == null || regionSources == null) return;

        // The region is found in canvas space and scaled, so the layer has to be placed in it by that scale alone.
        const { a, b, c, d, e, f } = transform;
        if (
            Math.abs(a - pixelRatio) > TRANSFORM_EPSILON ||
            Math.abs(d - pixelRatio) > TRANSFORM_EPSILON ||
            Math.abs(b) > TRANSFORM_EPSILON ||
            Math.abs(c) > TRANSFORM_EPSILON ||
            Math.abs(e - last.e) > TRANSFORM_EPSILON ||
            Math.abs(f - last.f) > TRANSFORM_EPSILON ||
            Math.abs(a - last.a) > TRANSFORM_EPSILON ||
            Math.abs(d - last.d) > TRANSFORM_EPSILON ||
            Math.abs(b - last.b) > TRANSFORM_EPSILON ||
            Math.abs(c - last.c) > TRANSFORM_EPSILON
        ) {
            return;
        }
        const { canvasX: originX, canvasY: originY } = Transformable.toCanvasPoint(this, 0, 0);
        if (Math.abs(e - originX * pixelRatio) > 1e-6 || Math.abs(f - originY * pixelRatio) > 1e-6) return;

        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const source of regionSources) {
            const local = source.getDirtyRegion();
            if (local?.isFinite() !== true || local.width <= 0 || local.height <= 0) return;
            const canvas = Transformable.toCanvas(source, local);
            if (!canvas.isFinite()) return;
            minX = Math.min(minX, canvas.x);
            minY = Math.min(minY, canvas.y);
            maxX = Math.max(maxX, canvas.x + canvas.width);
            maxY = Math.max(maxY, canvas.y + canvas.height);
        }

        // Grow by a device pixel for anti-aliasing at the edges, then round outwards to whole device pixels.
        const layerWidth = Math.ceil(width * pixelRatio);
        const layerHeight = Math.ceil(height * pixelRatio);
        const x0 = Math.max(0, Math.floor(minX * pixelRatio) - 1);
        const y0 = Math.max(0, Math.floor(minY * pixelRatio) - 1);
        const x1 = Math.min(layerWidth, Math.ceil(maxX * pixelRatio) + 1);
        const y1 = Math.min(layerHeight, Math.ceil(maxY * pixelRatio) + 1);
        if (x1 <= x0 || y1 <= y0) return;
        if ((x1 - x0) * (y1 - y0) > layerWidth * layerHeight * PARTIAL_REPAINT_MAX_AREA_SHARE) return;

        return new BBox(x0, y0, x1 - x0, y1 - y0);
    }

    override preRender(renderCtx: RenderContext): ChildNodeCounts {
        let counts: ChildNodeCounts;
        if (this.dirty) {
            counts = super.preRender(renderCtx, 0);

            // Runs for every dirty group in every frame, so each flag is read once, through its backing field.
            const parent = this.parentNode;
            const parentGroup = parent instanceof Group ? parent : undefined;
            this.inHoveredLayer = this.__castsHoveredGlows || parentGroup?.inHoveredLayer === true;
            this.inHighlight = this.holdsHighlight || parentGroup?.inHighlight === true;
            this.inOwnCuts = this.__cutsOwnGlows || parentGroup?.inOwnCuts === true;
            const ownCuts = this.inOwnCuts;
            const countCasters = this.batchShadows !== false;
            // OPTIMIZATION: a child with no shadow or glow set casts nothing, so the children are classified only if one may.
            const classify = countCasters && this.childMayCast;
            let anyMayCast = false;
            const shared = countCasters && this.sharesShadows();
            const glows = countCasters && this.sharesGlows();
            const cutsGroupedShapes = this.__cutsGroupedShapes;
            let casters = 0;
            let glowCasters = 0;
            let cuts = 0;
            let sharedBelow = 0;
            for (const child of this.children()) {
                const childCounts = child.preRender(renderCtx);
                counts.groups += childCounts.groups;
                counts.nonGroups += childCounts.nonGroups;
                counts.complexity += childCounts.complexity;
                if (classify && !anyMayCast) anyMayCast = mayCast(child);
                if (countCasters && child.visible) {
                    if (classify) {
                        const kinds = getCasterKinds(child, shared, glows);
                        if ((kinds & CASTER) !== 0) casters++;
                        if ((kinds & GLOW_CASTER) !== 0) glowCasters++;
                        if ((kinds & CUT_CASTER) !== 0) cuts++;
                    }
                } else if (ownCuts && child.visible && this.cutsOwn(child)) {
                    cuts++;
                }
                // Only a group has groups in its counts, so a datum is not tested. The child groups of a group that cuts their
                // shapes in its frame do not cast.
                if (!cutsGroupedShapes && childCounts.groups > 0 && child.visible && child instanceof Group) {
                    sharedBelow += child.getSharedCasterCount();
                }
            }
            if (classify) this.childMayCast = anyMayCast;
            this.shadowCasterCount = casters;
            this.glowCasterCount = glowCasters;
            this.cutCasterCount = cuts;
            this.sharedCasterCount = rootCasterTotal(shared, glows, casters, glowCasters) + sharedBelow;
            this.sharedCutCount = -1;
            if (casters === 0 && !this.shadowRoot) {
                // Nothing to batch, so the group gives up the scene's scratch canvas and the shadows its casts kept.
                releaseShadowScratch(this.scene, this);
            }

            // Correct counts for this group.
            counts.groups += 1;
            counts.nonGroups -= 1;
        } else {
            counts = this.childNodeCounts;
        }

        // A group that isn't drawn holds no shadows, as a hidden series would otherwise keep them until it is shown.
        if ((this.batchShadows !== false || this.shadowRoot) && !this.getVisibility()) {
            releaseShadowRoot(this.scene, this);
            this.coverSharedShadows(undefined);
            this.releaseGlowOverlay(this.scene);
        }

        if (
            this.useOffscreenCanvas &&
            !this.optimizeForInfrequentRedraws &&
            counts.nonGroups > 0 &&
            this.getVisibility()
        ) {
            if (this.layer == null) {
                this.layer = this.layerManager?.addLayer({ name: this.name });
                // Detaching from the scene destroys the layer, so a clean group can arrive here with
                // a fresh, empty one - it has to be rendered into before it is composited.
                if (this.layer != null) {
                    this.dirty = true;
                    this.fullDirty = true;
                    this.layerValid = false;
                }
            }
        } else if (this.layer != null) {
            this.layerManager?.removeLayer(this.layer);
            this.layer = undefined;
            this.layerValid = false;
        }

        return counts;
    }

    override render(renderCtx: RenderContext) {
        const { layer, useOffscreenCanvas } = this;
        const childRenderCtx: RenderContext = { ...renderCtx };

        let dirtiness = this.resolveDirtiness(renderCtx);
        const { ctx, stats, devicePixelRatio: pixelRatio } = renderCtx;
        let layerTransform: DOMMatrix | undefined;
        let dirtyRegion: BBox | undefined;
        if (useOffscreenCanvas && layer && dirtiness !== 'clean') {
            layerTransform = ctx.getTransform();
            if (dirtiness === 'partial') {
                dirtyRegion = this.resolveDirtyRegion(renderCtx, layerTransform);
                if (dirtyRegion == null) dirtiness = 'full';
            }
        }
        this.dirty = false;
        this.fullDirty = false;
        this.regionSources?.clear();

        if (!useOffscreenCanvas) {
            this.renderInContext(childRenderCtx);
            super.render(childRenderCtx); // Calls markClean().
            return;
        }

        let { image } = this;
        if (dirtiness !== 'clean') {
            image?.bitmap.close();
            image = undefined;

            const bbox = layer ? undefined : this.computeSafeClippingBBox(pixelRatio);

            const renderOffscreen = (
                offscreenCanvas: HdpiOffscreenCanvas,
                region: BBox | undefined,
                ...transform: [DOMMatrix] | [number, number, number, number, number, number]
            ) => {
                const offscreenCtx = offscreenCanvas.context;
                offscreenCtx.direction = childRenderCtx.direction;
                childRenderCtx.ctx = offscreenCtx;
                // Offscreen canvas has its own font state — clear tracker.
                childRenderCtx.currentFont = undefined;
                // The region is of this canvas alone, so it doesn't carry over to a layer nested inside.
                childRenderCtx.dirtyRegion = region;

                if (region == null) offscreenCanvas.clear();
                offscreenCtx.save();
                try {
                    if (region != null) {
                        // Only the region is cleared, and then painted: the clip keeps the rest of the layer as it was.
                        const { x, y, width, height } = region;
                        offscreenCtx.resetTransform();
                        offscreenCtx.beginPath();
                        offscreenCtx.rect(x, y, width, height);
                        offscreenCtx.clip();
                        offscreenCtx.clearRect(x, y, width, height);
                    }
                    offscreenCtx.setTransform(...(transform as any[]));
                    offscreenCtx.globalAlpha = 1;
                    this.renderInContext(childRenderCtx);
                } finally {
                    offscreenCtx.restore();
                    offscreenCtx.verifyDepthZero?.(); // Check for save/restore depth of zero!
                }
            };

            if (layer) {
                this.layerValid = false;
                this.layerRenderFailed = false;
                renderOffscreen(layer, dirtyRegion, layerTransform!);
                this.layerValid = !this.layerRenderFailed;
                this.layerTransform = layerTransform;
            } else if (bbox) {
                const { x, y, width, height } = bbox;

                // Canvas dimensions are floored, so skip if scaled dimensions would be < 1px
                const scaledWidth = Math.floor(width * pixelRatio);
                const scaledHeight = Math.floor(height * pixelRatio);

                if (scaledWidth > 0 && scaledHeight > 0) {
                    const canvas = this.prepareSharedCanvas(width, height, pixelRatio);
                    renderOffscreen(canvas, undefined, pixelRatio, 0, 0, pixelRatio, -x * pixelRatio, -y * pixelRatio);

                    image = { bitmap: canvas.transferToImageBitmap(), x, y, width, height };
                }
            }

            this.image = image;

            if (stats) {
                stats.layersRendered++;
                if (dirtyRegion) stats.layersPartiallyRendered++;
            }
        } else if (stats) {
            stats.layersSkipped++;
        }

        const { globalAlpha } = ctx;
        ctx.globalAlpha = globalAlpha * this.opacity;
        if (layer) {
            ctx.save();
            try {
                ctx.resetTransform();
                layer.drawImage(ctx);
            } finally {
                ctx.restore();
            }
        } else if (image) {
            const { bitmap, x, y, width, height } = image;
            ctx.drawImage(bitmap, 0, 0, width * pixelRatio, height * pixelRatio, x, y, width, height);
        }
        ctx.globalAlpha = globalAlpha;

        super.render(childRenderCtx); // Calls markClean().
    }

    protected applyClip(ctx: CanvasContext, clipRect: BBox) {
        const { x, y, width, height } = clipRect;

        ctx.beginPath();
        ctx.rect(x, y, width, height);
        ctx.clip();
    }

    protected renderInContext(childRenderCtx: RenderContext) {
        const { ctx } = childRenderCtx;

        this.sortChildrenIfDirty();

        ctx.save();

        try {
            ctx.globalAlpha *= this.opacity;

            // Pre-set the font so children's isolatedRender save/restore doesn't force Chrome to re-resolve
            // it per Text node; comparing against the tracker avoids the ctx.font getter's re-parse.
            const childFont = this.resolveChildFont();
            if (childFont != null && childRenderCtx.currentFont !== childFont) {
                ctx.font = childFont;
                childRenderCtx.currentFont = childFont;
            }

            if (this.clipRect != null) {
                // clipRect is in the group's coordinate space
                this.applyClip(ctx, this.clipRect);

                // clipBBox is in the canvas coordinate space,
                // when we hit a layer we apply the new clipping
                // at which point there are no transforms in play
                childRenderCtx.clipBBox = Transformable.toCanvas(this, this.clipRect);
            }

            if (this.shadowRoot) this.coverSharedShadows(this.castSharedShadows(childRenderCtx));

            this.renderChildren(childRenderCtx);
        } finally {
            ctx.restore();
        }
    }

    /** Fails open: if the root can't cast, nothing of it is drawn and every group casts its own shadows. */
    private castSharedShadows(renderCtx: RenderContext): ReadonlyMap<Group, ShadowCover> | undefined {
        const { ctx } = renderCtx;
        try {
            let frames: readonly CollectedFrame<Group>[] = [];
            const overlay = this.getSharedGlowCasterCount() > 0;
            // Nothing is gathered unless something casts through the root: a cut of the overlay alone casts nothing.
            if (this.getSharedCasterCount() > 0) {
                const collector = new ShadowCollector<Group>(ctx, ctx.globalAlpha, overlay);
                this.gatherShadowChildren(collector);
                frames = collector.frames;
            }
            // The glows are cast later, in the overlay, from these frames. With none, the root holds no overlay.
            this.glowOverlayFrames = overlay ? frames : undefined;
            if (!overlay) this.releaseGlowOverlay(this.scene);
            const cover = castRootShadows(frames, this.scene, this, renderCtx, overlay);
            // If the cast failed, every group casts its own glows, so the overlay would cast them twice.
            if (cover == null) this.glowOverlayFrames = undefined;
            return cover;
        } catch (e) {
            this.glowOverlayFrames = undefined;
            renderCtx.logger.warnOnce('Error during the shadow root pass', e);
            return;
        }
    }

    /** Records the cover of the root's cast, and repaints the groups, and the layers of them, that it changed for. */
    private coverSharedShadows(cover: ReadonlyMap<Group, ShadowCover> | undefined) {
        const previous = this.sharedShadowCover;
        this.sharedShadowCover = cover;
        if (cover === previous) return;

        for (const [group, layered] of cover ?? []) {
            if (previous?.get(group) !== layered) group.invalidateUpTo(this);
        }
        for (const group of previous?.keys() ?? []) {
            if (cover?.has(group) !== true) group.invalidateUpTo(this);
        }
    }

    private invalidateUpTo(root: Group) {
        for (let node: Node | undefined = this; node != null && node !== root; node = node.parentNode) {
            if (node instanceof Group) {
                node.dirty = true;
                node.fullDirty = true;
            }
        }
    }

    /** Whether the group casts its shadows through the nearest shadow root, rather than through batches of its own. */
    private sharesShadows(): boolean {
        return this.batchShadows === 'shared';
    }

    /** Whether the group casts its glows through the overlay of the nearest shadow root, with its shadows batched or not. */
    private sharesGlows(): boolean {
        const { batchShadows } = this;
        return (
            batchShadows === 'shared' || batchShadows === 'by-layer' || (batchShadows === true && this.inHoveredLayer)
        );
    }

    /** Pushes the clips that the group draws its children into, in device pixels. A group that clips them overrides it. */
    protected gatherShadowClips(_collector: ShadowCollector): void {
        // Nothing to push by default.
    }

    /** Records the groups at or below this one that cast through the root, without rendering. */
    override gatherShadows(collector: ShadowCollector): void {
        const { alpha, owner } = collector;
        if (this.glowOwner != null) collector.owner = this.glowOwner;
        const clipCount = collector.clips.length;
        // A layer applies the opacity of its group to what it draws, and again as it is composited.
        const layered = this.layer != null && this.useOffscreenCanvas;
        collector.alpha = alpha * this.opacity * (layered ? this.opacity : 1);
        if (layered) collector.layers++;
        try {
            if (this.clipRect != null) {
                const { x, y, width, height } = this.clipRect;
                collector.pushRect(x, y, width, height);
            }
            this.gatherShadowClips(collector);
            this.gatherShadowChildren(collector);
        } finally {
            if (layered) collector.layers--;
            collector.alpha = alpha;
            collector.owner = owner;
            collector.clips.length = clipCount;
        }
    }

    /** Public only so that tests can count the walks of the root, which they can reach no other way. */
    gatherShadowChildren(collector: ShadowCollector): void {
        this.sortChildrenIfDirty();

        // A group with no caster or cut below it is not visited, so the root costs the groups that cast through it.
        // Cuts matter only to the overlay, so without one the walk makes no frame for them.
        const { cuts } = collector;
        if (this.countRootCasters() + (cuts ? this.cutCasterCount : 0) > 0)
            collector.addFrame(
                this,
                this.shadowVersion,
                !this.sharesShadows(),
                !this.sharesGlows(),
                this.inOwnCuts,
                this.inHoveredLayer,
                this.cutsGroupedShapes
            );

        // The child groups of a group that cuts their shapes in its frame have none of their own.
        if (this.cutsGroupedShapes) return;

        for (const child of this.getChildGroups()) {
            if (child.visible && child.getSharedCasterCount() + (cuts ? child.getSharedCutCount() : 0) > 0) {
                child.gatherShadows(collector);
            }
        }
    }

    /** Whether the nearest shadow root covers the group, and if so, whether its cutouts are covered too. */
    private getSharedShadowCover(): ShadowCover | undefined {
        // A group that batches nothing shares nothing, which is most groups in most renders.
        if (this.batchShadows === false) return;
        // A group that shares only its glows is covered only where the root holds an overlay, so without one the walk is skipped.
        if (!this.sharesShadows() && !(this.sharesGlows() && this.getSharedCasterCount() > 0)) return;

        for (const node of this.traverseUp()) {
            if (node instanceof Group && node.shadowRoot) return node.sharedShadowCover?.get(this);
        }
    }

    /** Renders the children in order, with each run that shares a shadow batched if {@link batchShadows} is on. */
    protected renderChildren(childRenderCtx: RenderContext) {
        const previous = shadowPass.highlight;
        shadowPass.highlight = this.inHighlight;
        try {
            this.renderChildrenInOrder(childRenderCtx);
        } finally {
            shadowPass.highlight = previous;
        }
    }

    private renderChildrenInOrder(childRenderCtx: RenderContext) {
        const { stats } = childRenderCtx;

        const covered = this.getSharedShadowCover();
        if (covered === 'glow') {
            // The root casts the glows in its overlay, and the group batches its shadows by layer without them.
            const previous = shadowPass.hoveredGlowsCast;
            shadowPass.hoveredGlowsCast = this.inHoveredLayer;
            try {
                renderChildrenWithShadowBatches(this.children(), this.scene, this, childRenderCtx, 'layer', true);
            } finally {
                shadowPass.hoveredGlowsCast = previous;
            }
            return;
        }
        if (covered != null) {
            // The root casts for the group, so what its own casts kept would only hold canvases that nothing blits.
            releaseShadowScratch(this.scene, this);
            const shadowOf = covered ? getRootShadow : getBatchedShadow;
            renderChildrenWithSuppressedShadows(this.children(), childRenderCtx, (node) =>
                castsInEitherSlot(node, shadowOf)
            );
            return;
        }

        if (this.hasBatchedShadows()) {
            renderChildrenWithShadowBatches(
                this.children(),
                this.scene,
                this,
                childRenderCtx,
                this.batchShadows === 'by-layer' ? 'layer' : 'run',
                false,
                this.inHighlight
            );
            return;
        }

        const overlayZIndex = this.glowOverlayZIndex;
        let overlayDue = this.glowOverlayFrames != null;
        for (const child of this.children()) {
            // The overlay lies above every child that is before its level, and beneath the rest.
            if (overlayDue && overlayZIndex != null && compareZIndex(child.__zIndex, overlayZIndex) >= 0) {
                overlayDue = false;
                this.castGlowOverlay(childRenderCtx);
            }

            // Skip invisible children, but make sure their dirty flag is reset.
            if (!child.visible) {
                if (stats) {
                    stats.nodesSkipped += child.childNodeCounts.nonGroups + child.childNodeCounts.groups;
                    stats.opsSkipped += child.childNodeCounts.complexity;
                }
                continue;
            }

            // Render marks this node (and children) as clean - no need to explicitly markClean().
            child.isolatedRender(childRenderCtx);
        }
        if (overlayDue) this.castGlowOverlay(childRenderCtx);
    }

    /** Whether the child cuts its footprint out of the glows of the series, in the frame of this group. */
    private cutsOwn(child: Node): boolean {
        return child instanceof Shape || (this.cutsGroupedShapes && child instanceof Group);
    }

    /** Whether the group batches the shadows of its children, and has any child that casts one. */
    protected hasBatchedShadows(): boolean {
        return this.batchShadows !== false && this.countShadowCasters() > 0;
    }

    /** The children of the group that the root casts for: their shadows and glows if it shares shadows, otherwise their glows. */
    private countRootCasters(): number {
        const casters = this.countShadowCasters();
        return rootCasterTotal(this.sharesShadows(), this.sharesGlows(), casters, this.glowCasterCount);
    }

    /** The number of children that cast a batched shadow, which is cached until the group is next marked dirty. */
    private countShadowCasters(): number {
        if (this.shadowCasterCount < 0) {
            const shared = this.sharesShadows();
            const glows = this.sharesGlows();
            let casters = 0;
            let glowCasters = 0;
            let cuts = 0;
            const countCasters = this.batchShadows !== false;
            for (const child of this.children()) {
                if (!child.visible) continue;

                if (!countCasters) {
                    if (this.inOwnCuts && this.cutsOwn(child)) cuts++;
                    continue;
                }
                const kinds = getCasterKinds(child, shared, glows);
                if ((kinds & CASTER) !== 0) casters++;
                if ((kinds & GLOW_CASTER) !== 0) glowCasters++;
                if ((kinds & CUT_CASTER) !== 0) cuts++;
            }
            this.shadowCasterCount = casters;
            this.glowCasterCount = glowCasters;
            this.cutCasterCount = cuts;
        }
        return this.shadowCasterCount;
    }

    /**
     * The children of the `shared` groups at or below this group that cast a glow through the root.
     * A group with no shared caster below it is not walked, so a chart with nothing cast allocates nothing here.
     */
    private getSharedGlowCasterCount(): number {
        return this.getSharedCasterCount() > 0 ? this.countGlowCasters() : 0;
    }

    /** The children that cut their footprint out of the root's overlay, in this group and the visible groups below it. */
    private getSharedCutCount(): number {
        if (this.sharedCutCount < 0) {
            this.countShadowCasters();
            let count = this.cutCasterCount;
            // The shapes of the child groups of a group that cuts them in its frame are counted in its own cuts.
            if (!this.cutsGroupedShapes) {
                for (const child of this.getChildGroups()) {
                    if (child.visible) count += child.getSharedCutCount();
                }
            }
            this.sharedCutCount = count;
        }
        return this.sharedCutCount;
    }

    private countGlowCasters(): number {
        if (this.sharedGlowCasterCount < 0) {
            let count = 0;
            if (this.sharesGlows()) {
                this.countShadowCasters();
                count = this.glowCasterCount;
            }
            if (!this.cutsGroupedShapes) {
                for (const child of this.getChildGroups()) {
                    if (child.visible && child.getSharedCasterCount() > 0) count += child.countGlowCasters();
                }
            }
            this.sharedGlowCasterCount = count;
        }
        return this.sharedGlowCasterCount;
    }

    /** Casts the glows of the groups below the root as one overlay, above everything that the root has drawn so far. */
    private castGlowOverlay(renderCtx: RenderContext) {
        const frames = this.glowOverlayFrames;
        if (frames == null) return;

        try {
            this.glowOverlayUser ??= {};
            // The groups have drawn without their glows by now, so a glow that can't be cast is dropped for the frame.
            castGlowOverlay(frames, this.scene, this.glowOverlayUser, renderCtx);
        } catch (e) {
            renderCtx.logger.warnOnce('Error during the glow overlay pass', e);
        }
    }

    private releaseGlowOverlay(scene: IScene | undefined) {
        this.glowOverlayFrames = undefined;
        if (this.glowOverlayUser == null) return;

        releaseShadowRoot(scene, this.glowOverlayUser);
        this.glowOverlayUser = undefined;
    }

    private collectChildGroups(): readonly Group[] {
        let groups: Group[] | undefined;
        for (const child of this.children()) {
            if (!(child instanceof Group)) continue;
            groups ??= [];
            groups.push(child);
        }
        return groups ?? NO_GROUPS;
    }

    /** The children that are groups, in the order that they are drawn, which is cached until the group is next marked dirty. */
    private getChildGroups(): readonly Group[] {
        // The count includes this group, so a group with no child groups counts 1.
        this.childGroups ??= this.childNodeCounts.groups === 1 ? NO_GROUPS : this.collectChildGroups();
        return this.childGroups;
    }

    /** The children that cast through a shadow root, in this group and the visible groups below it. Cached like the others. */
    protected getSharedCasterCount(): number {
        if (this.sharedCasterCount < 0) {
            let count = this.countRootCasters();
            // The child groups of a group that cuts their shapes in its frame do not cast, so they are not walked.
            if (!this.cutsGroupedShapes) {
                for (const child of this.getChildGroups()) {
                    if (child.visible) count += child.getSharedCasterCount();
                }
            }
            this.sharedCasterCount = count;
        }
        return this.sharedCasterCount;
    }

    private sortChildrenIfDirty() {
        if (!this.dirtyZIndex) return;

        this.sortChildren(Group.compareChildren);
        this.dirtyZIndex = false;
    }

    private sortChildren(compareFn?: (a: Node, b: Node) => number) {
        // Sort children, and re-add in new order (Set preserves insertion order).
        const sortedChildren = [...this.childNodes].sort(compareFn);
        this.childGroups = undefined;
        this.childNodes.clear();
        for (const child of sortedChildren) {
            this.childNodes.add(child);
        }
    }

    *children(): Generator<Node, void, undefined> {
        yield* this.childNodes;
    }

    *excludeChildren(exclude: { instance?: any; name?: string }) {
        for (const child of this.children()) {
            if (
                (exclude.instance && !(child instanceof exclude.instance)) ||
                (exclude.name != null && exclude.name !== '' && child.name !== exclude.name)
            ) {
                yield child;
            }
        }
    }

    *descendants(): Generator<Node, void, undefined> {
        for (const child of this.children()) {
            yield child;
            if (child instanceof Group) {
                yield* child.descendants();
            }
        }
    }

    /**
     * Transforms bbox given in the canvas coordinate space to bbox in this group's coordinate space and
     * sets this group's clipRect to the transformed bbox.
     * @param bbox clipRect bbox in the canvas coordinate space.
     */
    setClipRect(bbox?: BBox) {
        this.clipRect = bbox ? Transformable.fromCanvas(this, bbox) : undefined;
    }

    /**
     * Set the clip rect within the canvas coordinate space.
     * @param bbox clipRect bbox in the canvas coordinate space.
     */
    setClipRectCanvasSpace(bbox?: BBox) {
        this.clipRect = bbox;
    }

    private getVisibility() {
        for (const node of this.traverseUp(true)) {
            if (!node.visible) {
                return false;
            }
        }
        return true;
    }

    override toSVG(): { elements: SVGElement[]; defs?: SVGElement[] } | undefined {
        if (!this.visible) return;

        const defs: SVGElement[] = [];
        const elements: SVGElement[] = [];

        for (const child of this.children()) {
            const svg = child.toSVG();
            if (svg != null) {
                elements.push(...svg.elements);

                if (svg.defs != null) {
                    defs.push(...svg.defs);
                }
            }
        }

        return { elements, defs };
    }
}

export type ScalableGroup<D = unknown> = ScalableType<Group<D>>;
export type RotatableGroup<D = unknown> = RotatableType<Group<D>>;
export type TranslatableGroup<D = unknown> = TranslatableType<Group<D>>;
export type TransformableGroup<D = unknown> = RotatableType<TranslatableType<Group<D>>>;

type P = ConstructorParameters<typeof Group>[0];
// eslint-disable-next-line @typescript-eslint/no-redeclare
export const ScalableGroup: new <D = unknown>(p?: P) => ScalableGroup<D> = Scalable(Group<any>);
// eslint-disable-next-line @typescript-eslint/no-redeclare
export const RotatableGroup: new <D = unknown>(p?: P) => RotatableGroup<D> = Rotatable(Group<any>);
// eslint-disable-next-line @typescript-eslint/no-redeclare
export const TranslatableGroup: new <D = unknown>(p?: P) => TranslatableGroup<D> = Translatable(Group<any>);
// eslint-disable-next-line @typescript-eslint/no-redeclare
export const TransformableGroup: new <D = unknown>(p?: P) => TransformableGroup<D> = Rotatable(
    Translatable(Group<any>)
);
