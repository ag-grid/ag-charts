import { objectsEqual } from '../data/object';
import { createSvgElement } from '../dom/domElements';
import { createId } from '../identity/id';
import { Logger } from '../logging/logger';
import { DeclaredSceneChangeDetection } from '../rendering/changeDetectable';
// The serialised-state type family lives in ag-charts-core so the Node-portable scene sampler
// (in ag-charts-test, used by both unit and e2e capture) can type against it without depending on
// this package.
import type { SerializedNodeProps, SerializedNodeState } from '../types/scene';
import { BBox } from './bbox';
import type { ImageLoader } from './image/imageLoader';
import type { LayersManager } from './layersManager';
import type { ShadowCollector } from './shadowCollector';
import { type ZIndex } from './zIndex';

export enum PointerEvents {
    All,
    None,
}

export type RenderContext = {
    ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
    direction: CanvasDirection;
    width: number;
    height: number;
    devicePixelRatio: number;
    logger: Logger;
    clipBBox?: BBox;
    /**
     * Set while a layer repaints only part of itself: the region of the layer's canvas, in device pixels, that has been
     * cleared and is clipped to, so a node may skip anything it paints that falls entirely outside it. Painting more
     * than the region is always correct, as the clip bounds it.
     */
    dirtyRegion?: BBox;
    stats?: {
        opsPerformed: number;
        opsSkipped: number;
        nodesRendered: number;
        nodesSkipped: number;
        layersRendered: number;
        /** Of `layersRendered`, the layers that repainted only the dirty region of their sources. */
        layersPartiallyRendered: number;
        layersSkipped: number;
    };
    debugNodeSearch?: (string | RegExp)[];
    debugNodes: Record<string, Node>;
    // Tracks the last `ctx.font` written, to avoid the canonicalising getter.
    currentFont?: string;
};

export interface NodeOptions {
    name?: string;
    tag?: number;
    zIndex?: ZIndex;
    debugDirty?: boolean;
    scene?: IScene;
}

export type NodeWithOpacity<D> = Node<D> & { opacity: number };

export type ChildNodeCounts = {
    groups: number;
    nonGroups: number;
    thisComplexity: number;
    complexity: number;
};

export interface IScene {
    layersManager: LayersManager;
    imageLoader: ImageLoader;
    isRtl: boolean;
}

const MAX_ERROR_COUNT = 5;

/**
 * Abstract scene graph node.
 * Each node can have zero or one parent and belong to zero or one scene.
 */
export abstract class Node<TDatum = unknown> {
    static readonly className: string = 'AbstractNode';

    private static _nextSerialNumber = 0;
    public static _debugEnabled = false;

    static toSVG(node: Node, width: number, height: number) {
        const svg = node?.toSVG();

        if (svg == null || (svg.elements.length === 0 && (svg.defs?.length ?? 0) === 0)) return;

        const root = createSvgElement('svg');
        root.setAttribute('width', String(width));
        root.setAttribute('height', String(height));
        root.setAttribute('viewBox', `0 0 ${width} ${height}`);
        root.setAttribute('overflow', 'visible');

        if (svg.defs != null && svg.defs.length > 0) {
            const defs = createSvgElement('defs');
            defs.append(...svg.defs);
            root.append(defs);
        }

        root.append(...svg.elements);

        return root.outerHTML;
    }

    static *extractBBoxes(nodes: Iterable<Node>, skipInvisible?: boolean) {
        for (const n of nodes) {
            if (!skipInvisible || (n.visible && !n.transitionOut)) {
                const bbox = n.getBBox();
                if (bbox != null) yield bbox;
            }
        }
    }

    /** Unique number to allow creation order to be easily determined. */
    readonly serialNumber = Node._nextSerialNumber++;
    readonly childNodeCounts: ChildNodeCounts = { groups: 0, nonGroups: 0, thisComplexity: 0, complexity: 0 };

    /** Unique node ID in the form `ClassName-NaturalNumber`. */
    readonly id = createId(this);
    readonly name: string | undefined = undefined;

    /**
     * Some number to identify this node, typically within a `Group` node.
     * Usually this will be some enum value used as a selector.
     */
    tag: number;
    transitionOut: boolean | undefined = undefined;
    pointerEvents: PointerEvents = PointerEvents.All;

    protected _datum: TDatum | undefined = undefined;
    protected _previousDatum: TDatum | undefined = undefined;

    protected scene: IScene | undefined = undefined;
    private readonly _debugDirtyProperties: Map<string, string[]> | undefined = undefined;

    parentNode: Node | undefined = undefined;

    protected cachedBBox: BBox | undefined = undefined;

    /**
     * To simplify the type system (especially in Selections) we don't have the `Parent` node
     * (one that has children). Instead, we mimic HTML DOM, where any node can have children.
     * But we still need to distinguish regular leaf nodes from container leafs somehow.
     */
    protected isContainerNode: boolean = false;

    @DeclaredSceneChangeDetection()
    visible: boolean = true;
    declare __visible: boolean; // optimised field accessor

    @DeclaredSceneChangeDetection({
        equals: objectsEqual,
        changeCb: Node.handleNodeZIndexChange,
    })
    zIndex: ZIndex = 0;
    declare __zIndex: ZIndex;

    protected batchLevel = 0;
    private batchDirty = false;
    /** Sources of {@link markDirtyRegion} marks that arrived during a batch, to be passed on when it ends. */
    private batchRegionSources: Set<Node> | undefined = undefined;

    constructor(options?: NodeOptions) {
        this.name = options?.name;
        this.tag = options?.tag ?? Number.NaN;
        this.zIndex = options?.zIndex ?? 0;
        this.scene = options?.scene;

        if (options?.debugDirty ?? Node._debugEnabled) {
            this._debugDirtyProperties = new Map([['__first__', []]]);
        }
    }

    /**
     * Some arbitrary data bound to the node.
     */
    get datum(): TDatum | undefined {
        return this._datum;
    }

    set datum(datum: TDatum | undefined) {
        if (this._datum !== datum) {
            this._previousDatum = this._datum;
            this._datum = datum;
        }
    }

    get previousDatum(): TDatum | undefined {
        return this._previousDatum;
    }

    /** @deprecated do not use unsafe non-null assertion (`datum!`), used typed `datum` */
    get unsafeNonNullDatum(): TDatum {
        return this.datum!;
    }
    /** @deprecated do not use `any`, used typed `datum` */
    get unsafeDatum(): any {
        return this.datum;
    }
    /** @deprecated do not use `any`, used typed `datum` */
    set unsafeDatum(datum: any) {
        this.datum = datum;
    }
    /** @deprecated do not use `any`, used typed `previousDatum` */
    get unsafePreviousDatum(): any {
        return this.previousDatum;
    }

    get layerManager(): LayersManager | undefined {
        return this.scene?.layersManager;
    }

    protected get imageLoader(): ImageLoader | undefined {
        return this.scene?.imageLoader;
    }

    closestDatum(): unknown {
        for (const { datum } of this.traverseUp(true)) {
            if (datum != null) {
                return datum;
            }
        }
    }

    /** @deprecated do not use `any` */
    unsafeClosestDatum(): any {
        return this.closestDatum();
    }

    /** Perform any pre-rendering initialization. */
    preRender(_renderCtx: RenderContext, thisComplexity = 1): ChildNodeCounts {
        this.childNodeCounts.groups = 0;
        this.childNodeCounts.nonGroups = 1; // Assume this node isn't a group.
        this.childNodeCounts.complexity = thisComplexity;
        this.childNodeCounts.thisComplexity = thisComplexity;

        if (this.batchLevel > 0 || this.batchDirty) {
            throw new Error('AG Charts - illegal rendering state; batched update in progress');
        }

        return this.childNodeCounts;
    }

    /** Whether {@link isolatedRender} saves and restores the context. False only if `render` just sets `fillStyle`. */
    protected needsIsolatedState(): boolean {
        return true;
    }

    /**
     * Isolated render - the context is returned to its prior state, even if `render` fails, unless
     * {@link needsIsolatedState} is false. Then there is no save and restore, so a failed render can leak
     * state, and later siblings must set their own fill style. Returns false if `render` failed.
     */
    isolatedRender(renderCtx: RenderContext): boolean {
        const isolate = this.needsIsolatedState();
        // Snapshot alongside ctx.save() — restore() reverts ctx.font, so tracker must too.
        const savedFont = renderCtx.currentFont;
        if (isolate) {
            renderCtx.ctx.save();
        }
        try {
            this.render(renderCtx);
            return true;
        } catch (e: any) {
            // The failed node may have left the layer's bitmap half painted, so it can't be repainted in part.
            this.invalidateLayerOnRenderError();

            const errorCount = e.errorCount ?? 1;

            // If there are multiple failures, fail faster since raising errors is expensive and
            // could therefore manifest as a performance issue rather than a bug.
            if (errorCount >= MAX_ERROR_COUNT) {
                e.errorCount = errorCount;
                throw e;
            }

            renderCtx.logger.warnOnce('Error during rendering', e, e.stack);
            return false;
        } finally {
            if (isolate) {
                renderCtx.ctx.restore();
                renderCtx.currentFont = savedFont;
            }
        }
    }

    render(renderCtx: RenderContext): void {
        const { stats } = renderCtx;

        this.debugDirtyProperties(renderCtx.logger);

        if (renderCtx.debugNodeSearch) {
            const idOrName = this.name ?? this.id;
            if (renderCtx.debugNodeSearch.some((v) => (typeof v === 'string' ? v === idOrName : v.test(idOrName)))) {
                renderCtx.debugNodes[this.name ?? this.id] = this;
            }
        }

        if (stats) {
            stats.nodesRendered++;
            stats.opsPerformed += this.childNodeCounts.thisComplexity;
        }
    }

    setScene(scene?: IScene) {
        this.scene = scene;
    }

    /** Records the groups at or below the node that cast through a shadow root, without rendering. Only groups have any. */
    gatherShadows(_collector: ShadowCollector): void {
        // Nothing to do by default.
    }

    *traverseUp(includeSelf?: boolean): Generator<Node, void, unknown> {
        if (includeSelf) {
            yield this;
        }
        let node = this.parentNode;
        while (node) {
            yield node;
            node = node.parentNode;
        }
    }

    /**
     * Checks if the node is the root (has no parent).
     */
    isRoot() {
        return !this.parentNode;
    }

    removeChild(node: Node) {
        throw new Error(
            `AG Charts - internal error, unknown child node ${node.name ?? node.id} in $${this.name ?? this.id}`
        );
    }

    remove() {
        // eslint-disable-next-line unicorn/prefer-dom-node-remove
        this.parentNode?.removeChild(this);
    }

    destroy(): void {
        if (this.parentNode) {
            this.remove();
        }
    }

    /** Ends one level of batching and, at the outermost, makes the dirty marks that the batch held back. */
    private endBatchLevel() {
        this.batchLevel--;
        if (this.batchLevel !== 0) return;

        const { batchRegionSources } = this;
        if (this.batchDirty) {
            this.markDirty();
            this.batchDirty = false;
            batchRegionSources?.clear();
        } else if (batchRegionSources != null && batchRegionSources.size > 0) {
            // A batch with no ordinary mark keeps the bounds of its region marks.
            const sources = [...batchRegionSources];
            batchRegionSources.clear();
            for (const source of sources) {
                if (source === this) {
                    this.markDirtyRegion();
                } else {
                    this.markDirtyRegionOf(source);
                }
            }
        }
    }

    batchedUpdate(fn: () => void) {
        this.batchLevel++;
        try {
            fn();
        } finally {
            this.endBatchLevel();
        }
    }

    setProperties<T extends Node>(this: T, styles: { [K in keyof T]?: T[K] }) {
        this.batchLevel++;
        try {
            // Direct assignment beats assignIfNotStrictlyEqual: change-detection setters already short-circuit unchanged values.
            const target = this as unknown as Record<string, unknown>;
            const source = styles as Record<string, unknown>;
            const keys = Object.keys(source);
            for (let i = 0, n = keys.length; i < n; i++) {
                const key = keys[i];
                target[key] = source[key];
            }
        } finally {
            this.endBatchLevel();
        }
        return this;
    }

    setPropertiesWithKeys<T extends Node>(this: T, styles: { [K in keyof T]?: T[K] }, keys: readonly string[]) {
        this.batchLevel++;
        try {
            // Direct assignment — see setProperties for rationale.
            const target = this as unknown as Record<string, unknown>;
            const source = styles as Record<string, unknown>;
            for (let i = 0, n = keys.length; i < n; i++) {
                const key = keys[i];
                target[key] = source[key];
            }
        } finally {
            this.endBatchLevel();
        }
        return this;
    }

    containsPoint(_x: number, _y: number): boolean {
        return false;
    }

    distanceSquared(_x: number, _y: number): number {
        return Infinity;
    }

    pickNode(x: number, y: number): Node | undefined {
        if (!this.visible || this.pointerEvents === PointerEvents.None) {
            return;
        }
        if (this.containsPoint(x, y)) {
            return this;
        }
    }

    pickNodes(x: number, y: number, into: Node<any>[] = []): Node<any>[] {
        if (!this.visible || this.pointerEvents === PointerEvents.None) {
            return into;
        }
        if (this.containsPoint(x, y)) {
            into.push(this);
        }
        return into;
    }

    getBBox(): BBox {
        this.cachedBBox ??= Object.freeze(this.computeBBox()) as BBox;
        return this.cachedBBox;
    }

    /**
     * Serialise this node's rendered state to plain data, so consumers (tests, debug tooling) can
     * inspect scene state without reaching into shape internals. Each subclass returns its own
     * {@link SerializedNodeState} variant, accumulating inherited property contributions (including
     * the transform mixins') via {@link serializeProps}.
     */
    serialize(): SerializedNodeState {
        return { type: 'node', props: this.serializeProps() };
    }

    protected serializeProps(): SerializedNodeProps {
        return { visible: this.visible };
    }

    protected computeBBox(): BBox | undefined {
        return;
    }

    onChangeDetection(property: string): void {
        this.markDirty(property);
    }

    markDirtyChildrenOrder() {
        this.cachedBBox = undefined;
    }

    /** Called by a child shape as it gains a shadow or glow, for a group that skips classifying casters while none has one. */
    noteChildMayCast(): void {
        // For override by Group.
    }

    markDirty(property?: string) {
        if (this.batchLevel > 0) {
            this.batchDirty = true;
            return;
        }

        if (property != null && this._debugDirtyProperties) {
            this.markDebugProperties(property);
        }

        this.cachedBBox = undefined;
        this.parentNode?.markDirty();
    }

    /**
     * Marks the node dirty when only the region it reports from {@link getDirtyRegion} changed, so a layer that holds
     * it may repaint that region alone. Parents are marked dirty as usual for the render pass to reach the node, but
     * the first one to own a persistent layer records the node instead of being fully dirtied. A node that calls this
     * must paint nothing outside its reported region, and reproduce the same pixels inside it as a full repaint would.
     *
     * Every other change must call {@link markDirty}: a region is only ever painted in addition to the dirty marks of
     * the same frame, and any ordinary mark in the layer's subtree repaints the whole layer.
     */
    markDirtyRegion() {
        if (this.batchLevel > 0) {
            this.batchRegionSources ??= new Set();
            this.batchRegionSources.add(this);
            return;
        }

        this.cachedBBox = undefined;
        this.parentNode?.markDirtyRegionOf(this);
    }

    /**
     * Records that a descendant changed within its dirty region. A node that is not a group has no descendants, so this
     * is only called on groups, which forward it to the first persistent layer. Anything else is an ordinary mark.
     * @internal
     */
    markDirtyRegionOf(source: Node) {
        if (this.batchLevel > 0) {
            this.batchRegionSources ??= new Set();
            this.batchRegionSources.add(source);
            return;
        }
        this.markDirty();
    }

    /**
     * The region the node repainted last, in its own coordinate space, for a node that calls {@link markDirtyRegion}.
     * It must cover every pixel the change touched, including the pixels the node held before it. Returning
     * `undefined` or an empty box repaints the whole layer.
     */
    getDirtyRegion(): BBox | undefined {
        return undefined;
    }

    /** Invalidates the layer that holds this node, if any, after a render error. Overridden by groups with a layer. */
    protected invalidateLayerOnRenderError() {
        this.parentNode?.invalidateLayerOnRenderError();
    }

    private markDebugProperties(property: string) {
        const sources = this._debugDirtyProperties?.get(property) ?? [];
        const caller =
            new Error('Stack trace for property change tracking').stack?.split('\n').filter((line) => {
                return (
                    line !== 'Error' &&
                    !line.includes('.markDebugProperties') &&
                    !line.includes('.markDirty') &&
                    !line.includes('Object.assign ') &&
                    !line.includes(`${this.constructor.name}.`)
                );
            }) ?? 'unknown';
        sources.push(caller[0].replace(' at ', '').trim());
        this._debugDirtyProperties?.set(property, sources);
    }

    private debugDirtyProperties(logger: Logger) {
        if (this._debugDirtyProperties == null) return;

        if (!this._debugDirtyProperties.has('__first__')) {
            // Construction cases aren't interesting - we only really care about update cases.
            for (const [property, sources] of this._debugDirtyProperties.entries()) {
                if (sources.length > 1) {
                    logger.logGroup(
                        `Property changed multiple times before render: ${this.constructor.name}.${property} (${sources.length}x)`,
                        () => {
                            for (const source of sources) {
                                logger.log(source);
                            }
                        }
                    );
                }
            }
        }
        this._debugDirtyProperties.clear();
    }

    private static handleNodeZIndexChange(this: void, target: Node): void {
        target.onZIndexChange();
    }

    protected onZIndexChange() {
        this.parentNode?.markDirtyChildrenOrder();
    }

    /** Override in subclasses that carry a font (Text) or contain font-bearing children (Group). */
    resolveFont(): string | undefined {
        return undefined;
    }

    toSVG(): { elements: SVGElement[]; defs?: SVGElement[] } | undefined {
        return;
    }
}
