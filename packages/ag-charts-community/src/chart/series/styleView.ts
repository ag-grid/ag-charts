import {
    type Callback,
    type PlainObject,
    isEmptyObject,
    isPlainObject,
    isPlainResult,
    mergeDefaults,
    objectsEqual,
} from 'ag-charts-core';

import type { PartialDerivation } from '../../module/optionsGraph';
import {
    type HighlightStyleOptionKey,
    type SelectionStyleOptionKey,
    getHighlightStyle,
    getSelectionStyle,
    stagedSelectionState,
} from './seriesProperties';
import { HighlightState, SelectionState } from './seriesTypes';

/** The options graph a {@link StyleView} resolves styles through. */
export interface StyleViewGraph {
    readonly viewGeneration: number;
    resolvePartial(
        path: string[],
        partial: PlainObject,
        options: { pick: false; derivation?: PartialDerivation } & ItemResolveOptions
    ): PlainObject | undefined;
}

/** The options a {@link StyleView} reads from a series. */
export interface StyleViewOptions {
    readonly highlight?: { readonly [K in HighlightStyleOptionKey]?: object };
    readonly selection?: { readonly [K in SelectionStyleOptionKey]?: object };
    readonly styler?: Callback;
}

/** The series a {@link StyleView} styles. */
export interface StyleViewSource<TStyle extends PlainObject, TState extends number = HighlightState> {
    readonly options: StyleViewOptions;
    /** Where the series options sit in the options graph. */
    readonly optionsPath: string[];
    /** The keys of the series' own style, read from its `styler` result, else from its options. */
    readonly styleKeys: ReadonlyArray<keyof TStyle & string>;
    /** Values under the series' own style that its options do not hold. */
    readonly styleDefaults?: Partial<TStyle>;
    /** The options the style keys read, where they are not the series options themselves. */
    readonly styleOptions?: PlainObject;
    /** Where the style sits in the series `styler` result, when it is nested there, as a marker style is. */
    readonly stylerPath?: ReadonlyArray<string>;
    /** The series' own style in a state, where it is not built from {@link styleKeys}. */
    readonly baseStyle?: (
        highlightState: TState | HighlightState.None,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined,
        applyStyler: boolean,
        dependents: PlainObject | undefined
    ) => TStyle;
    /** The highlight style by state, for a series with highlight states of its own; else the `highlight` option's. */
    readonly highlightStyle?: (highlightState: TState) => PlainObject | undefined;
    /** Merges styles, the left-most value of each key winning; `mergeDefaults` where unset. */
    readonly merge?: (...styles: Array<PlainObject | undefined>) => TStyle;
    /** Whether {@link merge} takes each key's first defined value whole, never merging nested objects. */
    readonly flatMerge?: boolean;
    /** Nested styles that take each listed key from the style around them when they have none. */
    readonly inherits?: { readonly [K in keyof TStyle & string]?: ReadonlyArray<keyof TStyle & string> };
    /** The params of the series `styler`, for a series that has one. */
    readonly stylerParams?: (
        highlightState: TState | HighlightState.None,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined
    ) => object;
    /** Calls the stylers in the series' context. */
    readonly series: StyleViewCallbacks;
}

/** How a {@link StyleView} calls a series' stylers, and looks up the states of an item drawn outside a known state. */
export interface StyleViewCallbacks {
    cachedCallWithContext(fn: Callback, params: object): unknown;
    callWithContext(fn: Callback, params: object): unknown;
    cachedDatumCallback<T>(id: unknown, fn: () => T): T | undefined;
    getHighlightStyle(isHighlight?: boolean, datumIndex?: number, highlightState?: HighlightState): object | undefined;
    getSelectionStyle(
        datumIndex?: number,
        selectionState?: SelectionState,
        candidateState?: SelectionState
    ): object | undefined;
}

/** How an item styler result resolves: `proxyPaths` resolves a returned key as if it sat at another path. */
export interface ItemResolveOptions {
    readonly proxyPaths?: Record<string, string[]>;
}

/** An item styler result: the keys it returned, and the style keys the options graph derived from them. */
export interface ItemOverrides {
    readonly overrides: PlainObject;
    readonly dependents?: PlainObject;
}

/** A series styler result: resolved whole, and split at the style of a {@link StyleView} like an item result. */
export interface StylerSources extends ItemOverrides {
    readonly result: PlainObject;
}

/**
 * Splits an item styler `result`, `resolved` with `pick: false`, into the keys it returned and the `styleKeys`
 * whose resolved value it changed from `options`, such as a theme default that follows a returned key.
 */
export function splitItemResult(
    result: PlainObject,
    resolved: PlainObject,
    styleKeys: ReadonlyArray<string>,
    options: PlainObject
): ItemOverrides {
    const overrides: PlainObject = {};
    for (const key of Object.keys(result)) {
        overrides[key] = resolved[key];
    }
    let dependents: PlainObject | undefined;
    for (const key of styleKeys) {
        if (key in result || !(key in resolved) || objectsEqual(resolved[key], options[key])) continue;
        dependents ??= {};
        dependents[key] = resolved[key];
    }
    return { overrides, dependents };
}

/** The object at `path` in `value`, or an empty one. */
function returnsProxiedKey(result: PlainObject, proxyPaths: ItemResolveOptions['proxyPaths']): boolean {
    for (const key in proxyPaths) {
        if (key in result) return true;
    }
    return false;
}

function nestedObject(value: PlainObject, path: ReadonlyArray<string>): PlainObject {
    let nested: unknown = value;
    for (const key of path) {
        nested = isPlainObject(nested) ? nested[key] : undefined;
    }
    return isPlainObject(nested) ? nested : {};
}

/**
 * Plain results by their keys in order, and whether one with those keys passes through the options graph unchanged,
 * with the `dependents` every such result derives.
 */
interface KeySetNode {
    readonly next: Map<string, KeySetNode>;
    passthrough?: boolean;
    dependents?: PlainObject;
}

// Enough for the few distinct `dependents` a styler derives; past it, one derived per datum resolves unshared.
const SHARED_DEPENDENTS_MAX = 16;

// A view's own highlight states, such as a hierarchy series', must also number below this.
const HIGHLIGHT_STATES = HighlightState.OtherItem + 1;
// One slot per `SelectionState`, and one for a series without data selection.
const SELECTION_SLOTS = SelectionState.OtherSeries + 2;

function selectionSlot(state: SelectionState | undefined): number {
    return state ?? SelectionState.OtherSeries + 1;
}

/** How many states {@link styleStateIndex} numbers. */
export const STYLE_STATE_COUNT = HIGHLIGHT_STATES * SELECTION_SLOTS * SELECTION_SLOTS;

/** A number for each combination of states, to index a cache of styles by state. */
export function styleStateIndex(
    highlightState: HighlightState,
    selectionState: SelectionState | undefined,
    candidateState: SelectionState | undefined
): number {
    return (
        (highlightState * SELECTION_SLOTS + selectionSlot(selectionState)) * SELECTION_SLOTS +
        selectionSlot(candidateState)
    );
}

/** Whether a `datumStyle` value would merge with a nested object in the state or layered style. */
function mergesNested(datumStyle: PlainObject, stateStyle: PlainObject, layered: PlainObject): boolean {
    for (const key in datumStyle) {
        if (isPlainObject(datumStyle[key]) && isPlainObject(stateStyle[key] ?? layered[key])) return true;
    }
    return false;
}

/**
 * Item styles by the one precedence rule: item styler result, selection, highlight, then the series' styled style.
 * Each state resolves once, until the options or callback results change.
 */
export class StyleView<TStyle extends PlainObject, TState extends number = HighlightState> {
    private layers: Array<TStyle | undefined> = new Array(STYLE_STATE_COUNT);
    private styles: Array<TStyle | undefined> = new Array(STYLE_STATE_COUNT);
    // The selection and highlight styles, and the series' own style, by state, which a datum style layers between.
    private stateStyles: Array<PlainObject | undefined> = new Array(STYLE_STATE_COUNT);
    private ownStyles: Array<TStyle | undefined> = new Array(STYLE_STATE_COUNT);
    // The series styler result by state, which an item that derives keys layers under afresh.
    private stylers: Array<StylerSources | null | undefined> = new Array(STYLE_STATE_COUNT);
    // Plain results are shared between equal returns, so one resolve serves every item that returned the same values.
    private plainItems = new WeakMap<object, ItemOverrides | null>();
    private plainKeySets: KeySetNode = { next: new Map() };
    // Equal `dependents` share one object, with their layered styles by state.
    private sharedDependents: PlainObject[] = [];
    private dependentLayers = new WeakMap<PlainObject, Map<number, TStyle>>();
    private options: StyleViewOptions | undefined;
    private generation = -1;

    constructor(
        private readonly graph: StyleViewGraph,
        private readonly source: StyleViewSource<TStyle, TState>
    ) {}

    /** The style in a state, which callers must not modify. */
    get(
        highlightState: TState,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined
    ): TStyle {
        const key = this.stateKey(highlightState, selectionState, candidateState);
        let style = this.styles[key];
        if (style === undefined) {
            style = this.finish(this.layered(highlightState, selectionState, candidateState));
            this.styles[key] = style;
        }
        return style;
    }

    /** The style in a state before {@link StyleViewSource.inherits} applies, which item styler results go over. */
    layered(
        highlightState: TState,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined
    ): TStyle {
        const key = this.stateKey(highlightState, selectionState, candidateState);
        let style = this.layers[key];
        if (style === undefined) {
            style = this.layerAfresh(highlightState, selectionState, candidateState);
            this.layers[key] = style;
        }
        return style;
    }

    /** `style` with each nested style of {@link StyleViewSource.inherits} filled from the style around it. */
    finish(style: TStyle): TStyle {
        const { inherits } = this.source;
        if (inherits == null) return style;
        const finished: PlainObject = { ...style };
        for (const nested of Object.keys(inherits) as Array<keyof typeof inherits>) {
            const around: PlainObject = {};
            for (const key of inherits[nested] ?? []) {
                around[key] = style[key];
            }
            finished[nested] = mergeDefaults(style[nested] as PlainObject | undefined, around);
        }
        return finished as TStyle;
    }

    private stateKey(
        highlightState: HighlightState,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined
    ): number {
        this.sync();
        return styleStateIndex(highlightState, selectionState, candidateState);
    }

    private sync() {
        const { graph, source } = this;
        if (this.generation === graph.viewGeneration && this.options === source.options) return;
        this.layers = new Array(STYLE_STATE_COUNT);
        this.styles = new Array(STYLE_STATE_COUNT);
        this.stateStyles = new Array(STYLE_STATE_COUNT);
        this.ownStyles = new Array(STYLE_STATE_COUNT);
        this.stylers = new Array(STYLE_STATE_COUNT);
        this.plainItems = new WeakMap();
        this.plainKeySets = { next: new Map() };
        this.sharedDependents = [];
        this.dependentLayers = new WeakMap();
        this.generation = graph.viewGeneration;
        this.options = source.options;
    }

    /**
     * The style in a state with any `dependents` in place of the series options they differ from, and any `datumStyle`,
     * such as a colour-scale fill, over the series' own style and under the state styles; callers must not modify it.
     */
    layer(
        highlightState: TState,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined,
        dependents?: PlainObject,
        datumStyle?: PlainObject
    ): TStyle {
        if (dependents == null || datumStyle != null) {
            return this.layerAfresh(highlightState, selectionState, candidateState, dependents, datumStyle);
        }
        const key = this.stateKey(highlightState, selectionState, candidateState);
        const layers = this.dependentLayers.get(dependents);
        if (layers == null) return this.layerAfresh(highlightState, selectionState, candidateState, dependents);
        let style = layers.get(key);
        if (style === undefined) {
            style = this.layerAfresh(highlightState, selectionState, candidateState, dependents);
            layers.set(key, style);
        }
        return style;
    }

    private layerAfresh(
        highlightState: TState,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined,
        dependents?: PlainObject,
        datumStyle?: PlainObject
    ): TStyle {
        const key = this.stateKey(highlightState, selectionState, candidateState);
        const stateStyle = this.stateStyle(key, highlightState, selectionState, candidateState);
        if (datumStyle != null && dependents == null) {
            const spliced = this.spliceDatumStyle(highlightState, selectionState, candidateState, datumStyle, true);
            if (spliced !== undefined) return spliced;
        }
        let ownStyle = dependents == null ? this.ownStyles[key] : undefined;
        if (ownStyle === undefined) {
            ownStyle = this.seriesStyle(highlightState, selectionState, candidateState, true, dependents);
            if (dependents == null) this.ownStyles[key] = ownStyle;
        }
        return this.merge(stateStyle, datumStyle, ownStyle);
    }

    /**
     * As {@link layer} with a `datumStyle`, but the state's shared {@link layered} style, which callers must not modify,
     * where no datum value changes it.
     */
    datumLayered(
        highlightState: TState,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined,
        datumStyle: PlainObject
    ): TStyle {
        return (
            this.spliceDatumStyle(highlightState, selectionState, candidateState, datumStyle, false) ??
            this.layer(highlightState, selectionState, candidateState, undefined, datumStyle)
        );
    }

    /** Whether the state styles set `key`, so a datum value for it would never show. */
    stateSets(
        key: string,
        highlightState: TState,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined
    ): boolean {
        const stateKey = this.stateKey(highlightState, selectionState, candidateState);
        return this.stateStyle(stateKey, highlightState, selectionState, candidateState)[key] != null;
    }

    private stateStyle(
        key: number,
        highlightState: TState,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined
    ): PlainObject {
        let stateStyle = this.stateStyles[key];
        if (stateStyle === undefined) {
            const { options, highlightStyle } = this.source;
            const staged = stagedSelectionState(selectionState, candidateState);
            const selectionStyle = staged === undefined ? undefined : getSelectionStyle(options.selection, staged);
            stateStyle = this.merge(
                selectionStyle,
                highlightStyle == null
                    ? getHighlightStyle(options.highlight, highlightState)
                    : highlightStyle(highlightState)
            );
            this.stateStyles[key] = stateStyle;
        }
        return stateStyle;
    }

    /**
     * The merge of the state styles over `datumStyle` over the series' own style, from the cached {@link layered} style:
     * each datum value no state style sets replaces its value there, in a copy when `copy` is set or a value changes.
     * None where the merge would combine nested objects, or is the series' own.
     */
    private spliceDatumStyle(
        highlightState: TState,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined,
        datumStyle: PlainObject,
        copy: boolean
    ): TStyle | undefined {
        const { flatMerge = false, merge } = this.source;
        if (merge != null && !flatMerge) return;
        const layered = this.layered(highlightState, selectionState, candidateState);
        const stateKey = this.stateKey(highlightState, selectionState, candidateState);
        const stateStyle = this.stateStyle(stateKey, highlightState, selectionState, candidateState);
        if (!flatMerge && mergesNested(datumStyle, stateStyle, layered)) return;
        let spliced: PlainObject | undefined;
        for (const key in datumStyle) {
            const value = datumStyle[key];
            if (flatMerge ? value === undefined : value == null) continue;
            const stateValue = stateStyle[key];
            const stateSets = flatMerge ? stateValue !== undefined : stateValue != null;
            if (stateSets || layered[key] === value) continue;
            spliced ??= { ...layered };
            spliced[key] = value;
        }
        return (spliced ?? (copy ? { ...layered } : layered)) as TStyle;
    }

    /** The series' own style in a state: with `applyStyler`, its `styler` result, over `dependents`, over its options. */
    seriesStyle(
        highlightState: TState | HighlightState.None,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined,
        applyStyler = true,
        dependents?: PlainObject
    ): TStyle {
        const { options, styleOptions = options, styleKeys, styleDefaults, baseStyle } = this.source;
        if (baseStyle != null) {
            return baseStyle(highlightState, selectionState, candidateState, applyStyler, dependents);
        }
        const styled = applyStyler ? this.styler(highlightState, selectionState, candidateState) : undefined;
        const style: PlainObject = { ...styleDefaults };
        for (const key of styleKeys) {
            style[key] =
                styled?.overrides[key] ??
                dependents?.[key] ??
                styled?.dependents?.[key] ??
                (styleOptions as PlainObject)[key] ??
                style[key];
        }
        return style as TStyle;
    }

    /**
     * The style of an item without an item styler. An item in a known state, with both a `datumIndex` and a
     * `highlightState`, shares that state's style; for any other caller the series looks the states up.
     */
    itemStyle(
        datumIndex: number | undefined,
        isHighlight: boolean,
        highlightState: TState | undefined,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined
    ): TStyle {
        if (datumIndex !== undefined && highlightState !== undefined) {
            return this.get(highlightState, selectionState, candidateState);
        }
        return this.finish(this.itemLayered(datumIndex, isHighlight, highlightState, selectionState, candidateState));
    }

    /** The {@link itemStyle} of an item before it is finished, which its item styler result goes over. */
    itemLayered(
        datumIndex: number | undefined,
        isHighlight: boolean,
        highlightState: TState | undefined,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined,
        dependents?: PlainObject,
        datumStyle?: PlainObject
    ): TStyle {
        if (datumIndex !== undefined && highlightState !== undefined) {
            return dependents == null && datumStyle == null
                ? this.layered(highlightState, selectionState, candidateState)
                : this.layer(highlightState, selectionState, candidateState, dependents, datumStyle);
        }
        const { series } = this.source;
        return this.merge(
            series.getSelectionStyle(datumIndex, selectionState, candidateState),
            series.getHighlightStyle(isHighlight, datumIndex, highlightState),
            datumStyle,
            this.seriesStyle(
                highlightState ?? HighlightState.None,
                selectionState,
                candidateState,
                datumIndex !== undefined,
                dependents
            )
        );
    }

    /** An item's `layered` style, from {@link itemLayered}, under its item styler result, finished. */
    styleItem(
        item: ItemOverrides | undefined,
        layered: TStyle,
        datumIndex: number | undefined,
        isHighlight: boolean,
        highlightState: TState | undefined,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined,
        datumStyle?: PlainObject
    ): TStyle {
        const style =
            item?.dependents == null
                ? layered
                : this.itemLayered(
                      datumIndex,
                      isHighlight,
                      highlightState,
                      selectionState,
                      candidateState,
                      item.dependents,
                      datumStyle
                  );
        return this.withItem(item, style);
    }

    /** As {@link styleItem}, for an item whose `layered` style came from {@link layer} in the states given. */
    layerItem(
        item: ItemOverrides | undefined,
        layered: TStyle,
        highlightState: TState,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined,
        datumStyle?: PlainObject
    ): TStyle {
        const style =
            item?.dependents == null
                ? layered
                : this.layer(highlightState, selectionState, candidateState, item.dependents, datumStyle);
        return this.withItem(item, style);
    }

    /** The result of `itemStyler` for one item, resolved once per item; see {@link styleItem}. */
    itemOverrides(
        itemStyler: Callback,
        itemId: unknown,
        params: () => object,
        resolveOptions?: ItemResolveOptions
    ): ItemOverrides | undefined {
        const { series } = this.source;
        return series.cachedDatumCallback(itemId, () =>
            this.itemResult(series.callWithContext(itemStyler, params()) as PlainObject | undefined, resolveOptions)
        );
    }

    /** `style` under an item's overrides, finished; layer the item's `dependents` into `style` first. */
    withItem(item: ItemOverrides | undefined, style: TStyle): TStyle {
        return this.finish(item == null ? style : this.merge(item.overrides, style));
    }

    /**
     * An item styler `result` resolved through the options graph, for a caller that calls the styler itself. A plain
     * result, which only a `rememberResults` styler such as heatmap's returns, takes the cached fast path.
     */
    itemResult(result: PlainObject | undefined, resolveOptions?: ItemResolveOptions): ItemOverrides | undefined {
        if (result == null || isEmptyObject(result)) return;
        // Each item resolves a proxied key at its own path, so equal results cannot share a resolve.
        const proxied = returnsProxiedKey(result, resolveOptions?.proxyPaths);
        if (proxied || !isPlainResult(result)) {
            return this.resolveItem(result, proxied ? resolveOptions : undefined);
        }
        this.sync();
        let item = this.plainItems.get(result);
        if (item === undefined) {
            item = this.resolvePlainItem(result) ?? null;
            this.plainItems.set(result, item);
        }
        return item ?? undefined;
    }

    /**
     * Resolves the first plain result with each set of keys; when the graph returns it unchanged and derives no style
     * from its values, later plain results with the same keys skip the graph and share its `dependents`.
     */
    private resolvePlainItem(result: PlainObject): ItemOverrides | undefined {
        let keySet = this.plainKeySets;
        for (const key in result) {
            let next = keySet.next.get(key);
            if (next == null) {
                next = { next: new Map() };
                keySet.next.set(key, next);
            }
            keySet = next;
        }
        if (keySet.passthrough != null) {
            return keySet.passthrough ? { overrides: result, dependents: keySet.dependents } : this.resolveItem(result);
        }
        // A first result can match the options by chance, and its dependents can follow its values, so the resolve must
        // also show no style reads the returned keys.
        const derivation: PartialDerivation = { keys: [...this.source.styleKeys, ...Object.keys(result)] };
        const item = this.resolveItem(result, undefined, derivation);
        keySet.passthrough = item != null && derivation.derives !== true && objectsEqual(item.overrides, result);
        if (keySet.passthrough) keySet.dependents = item?.dependents;
        return item;
    }

    private resolveItem(
        result: PlainObject,
        resolveOptions?: ItemResolveOptions,
        derivation?: PartialDerivation
    ): ItemOverrides | undefined {
        const { graph, source } = this;
        const proxyPaths = resolveOptions?.proxyPaths;
        // The graph moves each proxied key of the partial it is given, so `result` keeps the keys it returned.
        const resolved =
            proxyPaths == null
                ? graph.resolvePartial(source.optionsPath, result, { pick: false, derivation })
                : graph.resolvePartial(source.optionsPath, { ...result }, { pick: false, proxyPaths });
        if (resolved == null) return;
        const { overrides, dependents } = splitItemResult(
            result,
            resolved,
            source.styleKeys,
            source.styleOptions ?? source.options
        );
        return { overrides, dependents: dependents && this.shareDependents(dependents) };
    }

    /** The shared object equal to `dependents`, so items deriving the same values share their layered styles. */
    private shareDependents(dependents: PlainObject): PlainObject {
        this.sync();
        for (const shared of this.sharedDependents) {
            if (objectsEqual(shared, dependents)) return shared;
        }
        if (this.sharedDependents.length < SHARED_DEPENDENTS_MAX) {
            this.sharedDependents.push(dependents);
            this.dependentLayers.set(dependents, new Map());
        }
        return dependents;
    }

    private merge(...styles: Array<PlainObject | undefined>): TStyle {
        const { merge } = this.source;
        return merge == null ? mergeDefaults<TStyle>(...(styles as TStyle[])) : merge(...styles);
    }

    /** The series `styler` result in a state, resolved once per state; none for an empty result. */
    styler(
        highlightState: TState | HighlightState.None,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined
    ): StylerSources | undefined {
        const { source } = this;
        const { styler } = source.options;
        if (styler == null) return;
        const key = this.stateKey(highlightState, selectionState, candidateState);
        let styled = this.stylers[key];
        if (styled === undefined) {
            const params = source.stylerParams?.(highlightState, selectionState, candidateState) ?? {};
            const result = source.series.cachedCallWithContext(styler, params) as PlainObject | undefined;
            styled = (result == null || isEmptyObject(result) ? undefined : this.resolveStyler(result)) ?? null;
            this.stylers[key] = styled;
        }
        return styled ?? undefined;
    }

    /** Resolves a series styler `result` at the series options, and splits out the style at {@link stylerPath}. */
    private resolveStyler(result: PlainObject): StylerSources | undefined {
        const { graph, source } = this;
        const { optionsPath, stylerPath = [] } = source;
        const resolved = graph.resolvePartial(optionsPath.slice(0, optionsPath.length - stylerPath.length), result, {
            pick: false,
        });
        if (resolved == null) return;
        const split = splitItemResult(
            nestedObject(result, stylerPath),
            nestedObject(resolved, stylerPath),
            source.styleKeys,
            source.styleOptions ?? source.options
        );
        return { result: resolved, overrides: split.overrides, dependents: split.dependents };
    }
}
