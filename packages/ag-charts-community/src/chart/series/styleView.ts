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
    readonly optionsGeneration: number;
    resolvePartial(
        path: string[],
        partial: PlainObject,
        options: { pick: false; shared?: boolean; derivation?: PartialDerivation } & ItemResolveOptions
    ): PlainObject | undefined;
    /** The keys under `path` that the options at `path` and `keys` derive from; `undefined` for every key. */
    derivationSources(path: string[], keys: ReadonlyArray<string>): ReadonlySet<string> | undefined;
}

/** The options a {@link StyleView} reads from a series. */
export interface StyleViewOptions {
    readonly highlight?: { readonly [K in HighlightStyleOptionKey]?: object };
    readonly selection?: { readonly [K in SelectionStyleOptionKey]?: object };
    readonly styler?: Callback;
}

/**
 * The series a {@link StyleView} styles. A series builds its source with `Object.create` over a spec, which a spread
 * would drop, so read its fields rather than copy it.
 */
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
    /** The params of the series `styler`, for a series that has one. */
    readonly stylerParams?: (
        highlightState: TState | HighlightState.None,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined
    ) => object;
    /** Calls the stylers in the series' context. */
    readonly series: StyleViewCallbacks;
}

/** What a {@link StyleView} asks of its series: to call its stylers, and whether its items can be selected. */
export interface StyleViewCallbacks {
    isSelectionEnabled(): boolean;
    cachedCallWithContext(fn: Callback, params: object): unknown;
    callWithContext(fn: Callback, params: object): unknown;
    cachedDatumCallback<T>(id: unknown, fn: () => T): T | undefined;
}

/** How an item styler result resolves: `proxyPaths` resolves a returned key as if it sat at another path. */
export interface ItemResolveOptions {
    readonly proxyPaths?: Record<string, string[]>;
}

/** An item styler result: the keys it returned, and the style keys the options graph derived from them. */
export interface ItemOverrides {
    readonly overrides: PlainObject;
    readonly dependents?: PlainObject;
    /** The values the result set, as resolved, which the layers under it derive with; none where they resolve elsewhere. */
    readonly returned?: PlainObject;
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

function returnsProxiedKey(result: PlainObject, proxyPaths: ItemResolveOptions['proxyPaths']): boolean {
    for (const key in proxyPaths) {
        if (key in result) return true;
    }
    return false;
}

/** The object at `path` in `value`, or an empty one. */
function nestedObject(value: PlainObject, path: ReadonlyArray<string>): PlainObject {
    let nested: unknown = value;
    for (const key of path) {
        nested = isPlainObject(nested) ? nested[key] : undefined;
    }
    return isPlainObject(nested) ? nested : {};
}

/** The `overrides` of a `result`, each nested object holding only the fields the result set in it. */
function ownValues(result: PlainObject, overrides: PlainObject): PlainObject {
    let own: PlainObject | undefined;
    for (const key in result) {
        const value = result[key];
        const resolved = overrides[key];
        if (!isPlainObject(value) || !isPlainObject(resolved)) continue;
        const nested: PlainObject = {};
        for (const field in value) {
            if (value[field] !== undefined && field in resolved) nested[field] = resolved[field];
        }
        own ??= { ...overrides };
        own[key] = nested;
    }
    return own ?? overrides;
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

const SELECTION_STATES = [
    undefined,
    SelectionState.None,
    SelectionState.Item,
    SelectionState.OtherItem,
    SelectionState.OtherSeries,
];
// Without data selection, the selection and candidate states of an item are always undefined.
const UNSELECTABLE_STATES = [undefined];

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

/** The states an item is styled in, shared between every item in them; see {@link itemStates}. */
export interface ItemStates<TState extends number = HighlightState> {
    readonly highlightState: TState;
    readonly selectionState: SelectionState | undefined;
    readonly candidateState: SelectionState | undefined;
    /** Whether the series `styler` applies, which it does not for a style outside the series' items. */
    readonly applyStyler: boolean;
    /** The highlight state of the series' own style and `styler`: none where the caller did not know the item's. */
    readonly ownState: TState | HighlightState.None;
    /** The {@link styleStateIndex} of the states. */
    readonly key: number;
    /** Where styles in these states sit in a {@link StyleView}'s caches. */
    readonly slot: number;
}

const itemStatesBySlot: Array<ItemStates<number> | undefined> = [];
// Whether the styler applies, by whether the own style is in the item's highlight state or in none.
const ITEM_VARIANTS = 4;

/** The shared {@link ItemStates} of an item in these states; with `ownNone`, its own style is in none. */
export function itemStates<TState extends number>(
    highlightState: TState,
    selectionState: SelectionState | undefined,
    candidateState: SelectionState | undefined,
    applyStyler = true,
    ownNone = false
): ItemStates<TState> {
    const key = styleStateIndex(highlightState, selectionState, candidateState);
    const ownState = ownNone ? HighlightState.None : highlightState;
    // Interleaved, as a series with highlight states of its own numbers keys past `STYLE_STATE_COUNT`.
    const slot = key * ITEM_VARIANTS + (ownState === highlightState ? 0 : 2) + (applyStyler ? 0 : 1);
    let states = itemStatesBySlot[slot];
    if (states === undefined) {
        states = { highlightState, selectionState, candidateState, applyStyler, ownState, key, slot };
        itemStatesBySlot[slot] = states;
    }
    // A slot numbers its highlight state, so the states cached there hold this very value.
    return states as ItemStates<TState>;
}

const ITEM_SLOT_COUNT = STYLE_STATE_COUNT * ITEM_VARIANTS;

/** What derives from a series styler result and the values of the derivation sources; see {@link StyleView.derivation}. */
interface DerivationNode {
    next?: Map<unknown, DerivationNode>;
    derived?: PlainObject | null;
}

// The value of a derivation source that no explicit layer sets.
const UNSET = Symbol('unset');
const NO_STYLER = Symbol('noStyler');
// Bracket the fields of an object value, so that no sequence of values takes the path of another.
const OBJECT_START = Symbol('objectStart');
const OBJECT_END = Symbol('objectEnd');

function childDerivation(node: DerivationNode, key: unknown): DerivationNode {
    node.next ??= new Map();
    let child = node.next.get(key);
    if (child == null) {
        child = {};
        node.next.set(key, child);
    }
    return child;
}

/** The node under `node` for `value`; an object value by its fields, as each generation builds equal ones afresh. */
function nextDerivation(node: DerivationNode, value: unknown): DerivationNode {
    if (typeof value !== 'object' || value === null) return childDerivation(node, value);
    node = childDerivation(node, OBJECT_START);
    for (const field in value) {
        node = nextDerivation(childDerivation(node, field), (value as PlainObject)[field]);
    }
    return childDerivation(node, OBJECT_END);
}

/** Whether a `datumStyle` value would merge with a nested object in the state or layered style. */
function mergesNested(datumStyle: PlainObject, stateStyle: PlainObject, layered: PlainObject): boolean {
    for (const key in datumStyle) {
        const value = datumStyle[key];
        if (typeof value !== 'object' || value === null) continue;
        if (isPlainObject(value) && isPlainObject(stateStyle[key] ?? layered[key])) return true;
    }
    return false;
}

/** Whether `sources`, the keys that options derive from, holds a key `style` sets; `undefined` holds every key. */
function readsAny(sources: ReadonlySet<string> | undefined, style: PlainObject | undefined): boolean {
    if (style == null) return false;
    for (const key in style) {
        if (style[key] !== undefined && (sources == null || sources.has(key))) return true;
    }
    return false;
}

function hasNestedObject(style: PlainObject): boolean {
    for (const key in style) {
        if (isPlainObject(style[key])) return true;
    }
    return false;
}

/** What a datum style splices into in one state; see {@link StyleView.spliceDatumStyle}. */
interface SpliceBase {
    readonly layered: PlainObject;
    readonly stateStyle: PlainObject;
    /** Whether either style holds a nested object a datum value could merge with. */
    readonly nested: boolean;
}

/**
 * Item styles by the one precedence rule: item styler result, selection, highlight, then the series' styled style.
 * Each state resolves once, until the options or callback results change.
 */
export class StyleView<TStyle extends PlainObject, TState extends number = HighlightState> {
    private layers: Array<TStyle | undefined> = new Array(ITEM_SLOT_COUNT);
    private styles: Array<TStyle | undefined> = new Array(ITEM_SLOT_COUNT);
    // The selection and highlight styles, and the series' own style, by state, which a datum style layers between.
    private stateStyles: Array<PlainObject | undefined> = new Array(STYLE_STATE_COUNT);
    private ownStyles: Array<TStyle | undefined> = new Array(ITEM_SLOT_COUNT);
    private spliceBases: Array<SpliceBase | undefined> = new Array(ITEM_SLOT_COUNT);
    // The series styler result by state, which an item that derives keys layers under afresh.
    private stylers: Array<StylerSources | null | undefined> = new Array(STYLE_STATE_COUNT);
    // Plain results are shared between equal returns, so one resolve serves every item that returned the same values.
    private plainItems = new WeakMap<object, ItemOverrides | null>();
    private plainKeySets: KeySetNode = { next: new Map() };
    // Equal `dependents` share one object, with their layered styles by state.
    private sharedDependents: PlainObject[] = [];
    private dependentLayers = new WeakMap<PlainObject, Array<TStyle | undefined>>();
    // The style of each item whose result layers over what derives, in the states it was styled in.
    private derivedItems = new WeakMap<PlainObject, Map<number, TStyle>>();
    // The styles that derive from the explicit layers, by series styler result then by the values they set for each
    // source; kept until the options change, as the options graph they resolve through may since have cleared.
    private derivations: DerivationNode = {};
    private derivedLayers: Array<TStyle | undefined> = new Array(ITEM_SLOT_COUNT);
    private sources: { readonly keys: ReadonlySet<string> | undefined; readonly ordered: string[] } | undefined;
    private readonly sourceValues: unknown[] = [];
    private options: StyleViewOptions | undefined;
    private generation = -1;
    private optionsGeneration = -1;
    private readonly flatMerge: boolean;
    // A bespoke merge that is not flat can combine a datum value with anything, so it cannot be spliced.
    private readonly splices: boolean;

    constructor(
        private readonly graph: StyleViewGraph,
        private readonly source: StyleViewSource<TStyle, TState>
    ) {
        this.flatMerge = source.flatMerge === true;
        this.splices = source.merge == null || this.flatMerge;
    }

    /** The style in a state, which callers must not modify. */
    get(
        highlightState: TState,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined
    ): TStyle {
        return this.itemStyle(itemStates(highlightState, selectionState, candidateState));
    }

    /** The style in a state that item styler results go over. */
    layered(
        highlightState: TState,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined
    ): TStyle {
        return this.itemLayered(itemStates(highlightState, selectionState, candidateState));
    }

    private sync() {
        const { graph, source } = this;
        const optionsChanged = this.options !== source.options;
        if (optionsChanged || this.optionsGeneration !== graph.optionsGeneration) {
            this.derivations = {};
            this.sources = undefined;
            this.optionsGeneration = graph.optionsGeneration;
        }
        if (this.generation === graph.viewGeneration && !optionsChanged) return;
        // A graph with a series styler is never cleared, and its results are new, so what derives resolves again.
        if (source.options.styler != null) this.derivations = {};
        this.layers = new Array(ITEM_SLOT_COUNT);
        this.styles = new Array(ITEM_SLOT_COUNT);
        this.stateStyles = new Array(STYLE_STATE_COUNT);
        this.ownStyles = new Array(ITEM_SLOT_COUNT);
        this.spliceBases = new Array(ITEM_SLOT_COUNT);
        this.stylers = new Array(STYLE_STATE_COUNT);
        this.plainItems = new WeakMap();
        this.plainKeySets = { next: new Map() };
        this.sharedDependents = [];
        this.dependentLayers = new WeakMap();
        this.derivedItems = new WeakMap();
        this.derivedLayers = new Array(ITEM_SLOT_COUNT);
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
        this.sync();
        return this.layerShared(itemStates(highlightState, selectionState, candidateState), dependents, datumStyle);
    }

    // The private methods below read the caches without syncing them: each public method syncs once first.

    /** As {@link layerStates}, cached by state for shared `dependents` without a `datumStyle`. */
    private layerShared(states: ItemStates<TState>, dependents?: PlainObject, datumStyle?: PlainObject): TStyle {
        const layers = dependents == null || datumStyle != null ? undefined : this.dependentLayers.get(dependents);
        if (layers == null) return this.layerStates(states, dependents, datumStyle);
        let style = layers[states.slot];
        if (style === undefined) {
            style = this.layerStates(states, dependents);
            layers[states.slot] = style;
        }
        return style;
    }

    private layerStates(states: ItemStates<TState>, dependents?: PlainObject, datumStyle?: PlainObject): TStyle {
        if (datumStyle != null && dependents == null) {
            const spliced = this.spliceDatumStyle(states, datumStyle, true);
            if (spliced !== undefined) return spliced;
        }
        const derived = dependents == null ? this.derivation(states, undefined, datumStyle) : undefined;
        if (derived != null && datumStyle == null) return this.derivedLayer(states, derived);
        return this.merge(this.stateStyle(states), datumStyle, derived, this.ownStyle(states, dependents));
    }

    private ownStyle(states: ItemStates<TState>, dependents?: PlainObject): TStyle {
        const { slot } = states;
        let ownStyle = dependents == null ? this.ownStyles[slot] : undefined;
        if (ownStyle === undefined) {
            const { ownState, selectionState, candidateState, applyStyler } = states;
            ownStyle = this.seriesStyle(ownState, selectionState, candidateState, applyStyler, dependents);
            if (dependents == null) this.ownStyles[slot] = ownStyle;
        }
        return ownStyle;
    }

    /** The state styles over `derived`, what the layers of a state derive, over the series' own style. */
    private derivedLayer(states: ItemStates<TState>, derived: PlainObject): TStyle {
        let style = this.derivedLayers[states.slot];
        if (style === undefined) {
            style = this.merge(this.stateStyle(states), derived, this.ownStyle(states));
            this.derivedLayers[states.slot] = style;
        }
        return style;
    }

    /** Resolves what the state styles derive in every state, while the options graph still holds it. */
    resolveStates() {
        this.sync();
        if (this.derivationSources()?.size === 0) return;
        const selectionStates = this.source.series.isSelectionEnabled() ? SELECTION_STATES : UNSELECTABLE_STATES;
        for (let highlightState = 0; highlightState < HIGHLIGHT_STATES; highlightState++) {
            for (const selectionState of selectionStates) {
                for (const candidateState of selectionStates) {
                    this.derivation(itemStates(highlightState as TState, selectionState, candidateState));
                }
            }
        }
    }

    /** The keys under the series options that its style keys derive from, found once per options generation. */
    private derivationSources(): ReadonlySet<string> | undefined {
        return this.derivationKeys().keys;
    }

    private derivationKeys() {
        const { graph, source } = this;
        if (this.sources == null) {
            const keys = graph.derivationSources(source.optionsPath, source.styleKeys);
            this.sources = { keys, ordered: keys == null ? [...source.styleKeys] : [...keys] };
        }
        return this.sources;
    }

    /**
     * The style keys that derive from the explicit layers of an item in `states`, each over the ones after it: its
     * item styler result as `returned`, the state styles, `datumStyle` and the series styler result. A derived value
     * follows only the values of its sources, so it resolves once per series styler result and the values the other
     * layers set for them; none where each layer already resolves alone.
     */
    private derivation(
        states: ItemStates<TState>,
        returned?: PlainObject,
        datumStyle?: PlainObject
    ): PlainObject | undefined {
        const { keys, ordered } = this.derivationKeys();
        if (keys?.size === 0) return;
        const stateStyle = this.stateStyle(states);
        const stylerReturned = this.stylerReturned(states);
        const values = this.sourceValues;
        let statesSet = false;
        let returnedSet = false;
        for (let index = 0; index < ordered.length; index++) {
            const key = ordered[index];
            let value = returned?.[key];
            if (value == null) {
                value = stateStyle[key] ?? datumStyle?.[key];
                if (value != null) statesSet = true;
            } else {
                returnedSet = true;
            }
            values[index] = value ?? UNSET;
        }
        // A lone item or series styler result already resolves over the options.
        const resultsSet =
            returned != null && stylerReturned != null && (returnedSet || readsAny(keys, stylerReturned));
        if (!statesSet && !resultsSet) return;

        let node = childDerivation(this.derivations, stylerReturned ?? NO_STYLER);
        for (let index = 0; index < ordered.length; index++) {
            node = nextDerivation(node, values[index]);
        }
        if (node.derived === undefined) node.derived = this.resolveDerivation(ordered, stylerReturned) ?? null;
        return node.derived ?? undefined;
    }

    /** Resolves the {@link sourceValues} the explicit layers set over the series styler result. */
    private resolveDerivation(ordered: string[], stylerReturned: PlainObject | undefined): PlainObject | undefined {
        const partial: PlainObject = {};
        for (let index = 0; index < ordered.length; index++) {
            const value = this.sourceValues[index];
            if (value !== UNSET) partial[ordered[index]] = value;
        }
        const { graph, source } = this;
        const explicit = stylerReturned == null ? partial : mergeDefaults(partial, stylerReturned);
        const resolved = graph.resolvePartial(source.optionsPath, explicit, { pick: false, shared: true });
        return resolved == null ? undefined : this.derivedStyle(resolved, stylerReturned);
    }

    /** The style keys whose value in `resolved` differs from the series options, and each the series styler returned. */
    private derivedStyle(resolved: PlainObject, stylerReturned: PlainObject | undefined): PlainObject | undefined {
        const { styleKeys, styleOptions, options } = this.source;
        const own = (styleOptions ?? options) as PlainObject;
        let derived: PlainObject | undefined;
        for (const key of styleKeys) {
            if (!(key in resolved)) continue;
            if (!(stylerReturned != null && key in stylerReturned) && objectsEqual(resolved[key], own[key])) continue;
            derived ??= {};
            derived[key] = resolved[key];
        }
        return derived;
    }

    private stylerReturned(states: ItemStates<TState>): PlainObject | undefined {
        if (!states.applyStyler) return;
        return this.styler(states.ownState, states.selectionState, states.candidateState)?.returned;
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
        this.sync();
        const states = itemStates(highlightState, selectionState, candidateState);
        return this.spliceDatumStyle(states, datumStyle, false) ?? this.layerStates(states, undefined, datumStyle);
    }

    /** Whether the state styles set `key`, so a datum value for it would never show. */
    stateSets(
        key: string,
        highlightState: TState,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined
    ): boolean {
        this.sync();
        return this.stateStyle(itemStates(highlightState, selectionState, candidateState))[key] != null;
    }

    private stateStyle(states: ItemStates<TState>): PlainObject {
        let stateStyle = this.stateStyles[states.key];
        if (stateStyle === undefined) {
            const { options, highlightStyle } = this.source;
            const { highlightState, selectionState, candidateState } = states;
            const staged = stagedSelectionState(selectionState, candidateState);
            const selectionStyle = staged === undefined ? undefined : getSelectionStyle(options.selection, staged);
            stateStyle = this.merge(
                selectionStyle,
                highlightStyle == null
                    ? getHighlightStyle(options.highlight, highlightState)
                    : highlightStyle(highlightState)
            );
            this.stateStyles[states.key] = stateStyle;
        }
        return stateStyle;
    }

    /**
     * The merge of the state styles over `datumStyle` over the series' own style, from the cached {@link layered} style:
     * each datum value no state style sets replaces its value there, in a copy when `copy` is set or a value changes.
     * None where the merge would combine nested objects, or is the series' own.
     */
    private spliceDatumStyle(states: ItemStates<TState>, datumStyle: PlainObject, copy: boolean): TStyle | undefined {
        if (!this.splices || readsAny(this.derivationSources(), datumStyle)) return;
        const { flatMerge } = this;
        const { layered, stateStyle, nested } = this.spliceBase(states);
        if (nested && !flatMerge && mergesNested(datumStyle, stateStyle, layered)) return;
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

    private spliceBase(states: ItemStates<TState>): SpliceBase {
        let base = this.spliceBases[states.slot];
        if (base === undefined) {
            const layered = this.layeredStyle(states);
            const stateStyle = this.stateStyle(states);
            base = { layered, stateStyle, nested: hasNestedObject(layered) || hasNestedObject(stateStyle) };
            this.spliceBases[states.slot] = base;
        }
        return base;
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

    /** The style of an item in `states` without an item styler, which callers must not modify without a `datumStyle`. */
    itemStyle(states: ItemStates<TState>, datumStyle?: PlainObject): TStyle {
        this.sync();
        if (datumStyle != null) return this.layerStates(states, undefined, datumStyle);
        let style = this.styles[states.slot];
        if (style === undefined) {
            style = this.layeredStyle(states);
            this.styles[states.slot] = style;
        }
        return style;
    }

    /**
     * The style of an item with an item styler: its {@link itemStyle} under the result of `itemStyler`, which is called
     * once per `itemId` with the `params` of the item's style before the result goes over it.
     */
    styledItem(
        itemStyler: Callback,
        itemId: unknown,
        params: (layered: TStyle) => object,
        states: ItemStates<TState>,
        datumStyle?: PlainObject
    ): TStyle {
        const layered = this.itemLayered(states, datumStyle);
        const { series } = this.source;
        const item = series.cachedDatumCallback(itemId, () =>
            this.itemResult(series.callWithContext(itemStyler, params(layered)) as PlainObject | undefined)
        );
        return this.layerItem(item, layered, states, datumStyle);
    }

    /** The {@link itemStyle} of an item, which its item styler result goes over. */
    itemLayered(states: ItemStates<TState>, datumStyle?: PlainObject): TStyle {
        this.sync();
        return datumStyle == null ? this.layeredStyle(states) : this.layerStates(states, undefined, datumStyle);
    }

    private layeredStyle(states: ItemStates<TState>): TStyle {
        let style = this.layers[states.slot];
        if (style === undefined) {
            style = this.layerStates(states);
            this.layers[states.slot] = style;
        }
        return style;
    }

    /** An item's `layered` style, from {@link itemLayered}, under its item styler result. */
    layerItem(
        item: ItemOverrides | undefined,
        layered: TStyle,
        states: ItemStates<TState>,
        datumStyle?: PlainObject
    ): TStyle {
        if (item == null) return layered;
        this.sync();
        const derived = item.returned == null ? undefined : this.derivation(states, item.returned, datumStyle);
        if (derived != null) {
            if (datumStyle == null) return this.derivedItem(item, states, derived);
            const overrides = this.derivedOverrides(item, derived);
            return this.merge(overrides, this.stateStyle(states), datumStyle, derived, this.ownStyle(states));
        }
        if (item.dependents == null) return this.withItem(item, layered);
        return this.withItem(item, this.layerShared(states, item.dependents, datumStyle));
    }

    /** An item result over what derives with it in `states`, once per result and state. */
    private derivedItem(item: ItemOverrides, states: ItemStates<TState>, derived: PlainObject): TStyle {
        let bySlot = this.derivedItems.get(item.overrides);
        if (bySlot == null) {
            bySlot = new Map();
            this.derivedItems.set(item.overrides, bySlot);
        }
        let style = bySlot.get(states.slot);
        if (style === undefined) {
            const overrides = this.derivedOverrides(item, derived);
            style = this.merge(overrides, this.stateStyle(states), derived, this.ownStyle(states));
            bySlot.set(states.slot, style);
        }
        return style;
    }

    /** An item's `overrides`, with each nested derivation source as `derived` resolved it with the other layers. */
    private derivedOverrides({ overrides }: ItemOverrides, derived: PlainObject): PlainObject {
        const { keys } = this.derivationKeys();
        let derivedOverrides: PlainObject | undefined;
        for (const key in overrides) {
            if (derived[key] === undefined || !isPlainObject(overrides[key]) || keys?.has(key) === false) continue;
            derivedOverrides ??= { ...overrides };
            derivedOverrides[key] = derived[key];
        }
        return derivedOverrides ?? overrides;
    }

    /** The result of `itemStyler` for one item, resolved once per item; see {@link layerItem}. */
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

    /** `style` under an item's overrides; layer the item's `dependents` into `style` first. */
    withItem(item: ItemOverrides | undefined, style: TStyle): TStyle {
        return item == null ? style : this.merge(item.overrides, style);
    }

    /**
     * An item styler `result` resolved through the options graph, for a caller that calls the styler itself. A plain
     * result, which only a `rememberResults` styler such as heatmap's returns, takes the cached fast path.
     */
    itemResult(result: PlainObject | undefined, resolveOptions?: ItemResolveOptions): ItemOverrides | undefined {
        if (result == null) return;
        // Each item resolves a proxied key at its own path, so equal results cannot share a resolve.
        if (returnsProxiedKey(result, resolveOptions?.proxyPaths)) return this.resolveItem(result, resolveOptions);
        if (!isPlainResult(result)) return isEmptyObject(result) ? undefined : this.resolveItem(result);
        // Equal plain results are one object, so the emptiness check runs once per distinct result.
        this.sync();
        let item = this.plainItems.get(result);
        if (item === undefined) {
            item = isEmptyObject(result) ? null : (this.resolvePlainItem(result) ?? null);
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
            return keySet.passthrough
                ? { overrides: result, dependents: keySet.dependents, returned: result }
                : this.resolveItem(result);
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
                ? graph.resolvePartial(source.optionsPath, result, { pick: false, shared: true, derivation })
                : graph.resolvePartial(source.optionsPath, { ...result }, { pick: false, proxyPaths });
        if (resolved == null) return;
        const { overrides, dependents } = splitItemResult(
            result,
            resolved,
            source.styleKeys,
            source.styleOptions ?? source.options
        );
        const returned = proxyPaths == null ? ownValues(result, overrides) : undefined;
        return { overrides, dependents: dependents && this.shareDependents(dependents), returned };
    }

    /** The shared object equal to `dependents`, so items deriving the same values share their layered styles. */
    private shareDependents(dependents: PlainObject): PlainObject {
        this.sync();
        for (const shared of this.sharedDependents) {
            if (objectsEqual(shared, dependents)) return shared;
        }
        if (this.sharedDependents.length < SHARED_DEPENDENTS_MAX) {
            this.sharedDependents.push(dependents);
            this.dependentLayers.set(dependents, new Array(ITEM_SLOT_COUNT));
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
        this.sync();
        const key = styleStateIndex(highlightState, selectionState, candidateState);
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
            shared: true,
        });
        if (resolved == null) return;
        const split = splitItemResult(
            nestedObject(result, stylerPath),
            nestedObject(resolved, stylerPath),
            source.styleKeys,
            source.styleOptions ?? source.options
        );
        const returned = nestedObject(result, stylerPath);
        return { result: resolved, overrides: split.overrides, dependents: split.dependents, returned };
    }
}
