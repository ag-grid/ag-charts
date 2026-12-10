import { type Callback, type PlainObject, mergeDefaults, objectsEqual } from 'ag-charts-core';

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
    resolvePartial(path: string[], partial: PlainObject, options: { pick: false }): PlainObject | undefined;
}

/** The options a {@link StyleView} reads from a series. */
export interface StyleViewOptions {
    readonly highlight?: { readonly [K in HighlightStyleOptionKey]?: object };
    readonly selection?: { readonly [K in SelectionStyleOptionKey]?: object };
    readonly styler?: Callback;
}

/** The series a {@link StyleView} styles. */
export interface StyleViewSource<TStyle extends PlainObject> {
    readonly options: StyleViewOptions;
    /** Where the series options sit in the options graph. */
    readonly optionsPath: string[];
    /** The keys of the series' own style, read from its `styler` result, else from its options. */
    readonly styleKeys: ReadonlyArray<keyof TStyle & string>;
    /** Values under the series' own style that its options do not hold. */
    readonly styleDefaults?: Partial<TStyle>;
    /** Nested styles that take each listed key from the style around them when they have none. */
    readonly inherits?: { readonly [K in keyof TStyle & string]?: ReadonlyArray<keyof TStyle & string> };
    stylerParams(
        highlightState: HighlightState,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined
    ): object;
    cachedCallWithContext(fn: Callback, params: object): unknown;
    callWithContext(fn: Callback, params: object): unknown;
    cachedDatumCallback<T>(id: unknown, fn: () => T): T | undefined;
}

/** An item styler result: the keys it returned, and the style keys the options graph derived from them. */
export interface ItemOverrides {
    readonly overrides: PlainObject;
    readonly dependents?: PlainObject;
}

const HIGHLIGHT_STATES = HighlightState.OtherItem + 1;
// One slot per `SelectionState`, and one for a series without data selection.
const SELECTION_SLOTS = SelectionState.OtherSeries + 2;

function selectionSlot(state: SelectionState | undefined): number {
    return state ?? SelectionState.OtherSeries + 1;
}

/**
 * Item styles by the one precedence rule: item styler result, selection, highlight, then the series' styled style.
 * Each state resolves once, until the options or callback results change.
 */
export class StyleView<TStyle extends PlainObject> {
    private layers: Array<TStyle | undefined> = new Array(HIGHLIGHT_STATES * SELECTION_SLOTS * SELECTION_SLOTS);
    private styles: Array<TStyle | undefined> = new Array(this.layers.length);
    private options: StyleViewOptions | undefined;
    private generation = -1;

    constructor(
        private readonly graph: StyleViewGraph,
        private readonly source: StyleViewSource<TStyle>
    ) {}

    /** The style in a state, which callers must not modify. */
    get(
        highlightState: HighlightState,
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
        highlightState: HighlightState,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined
    ): TStyle {
        const key = this.stateKey(highlightState, selectionState, candidateState);
        let style = this.layers[key];
        if (style === undefined) {
            style = this.layer(highlightState, selectionState, candidateState);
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
        const { graph, source } = this;
        if (this.generation !== graph.viewGeneration || this.options !== source.options) {
            this.layers = new Array(this.layers.length);
            this.styles = new Array(this.layers.length);
            this.generation = graph.viewGeneration;
            this.options = source.options;
        }
        return (
            (highlightState * SELECTION_SLOTS + selectionSlot(selectionState)) * SELECTION_SLOTS +
            selectionSlot(candidateState)
        );
    }

    /** The style in a state, resolved afresh, with any `dependents` in place of the series options they differ from. */
    layer(
        highlightState: HighlightState,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined,
        dependents?: PlainObject
    ): TStyle {
        const { options } = this.source;
        const staged = stagedSelectionState(selectionState, candidateState);
        const selectionStyle = staged === undefined ? undefined : getSelectionStyle(options.selection, staged);
        return mergeDefaults<TStyle>(
            selectionStyle as TStyle | undefined,
            getHighlightStyle(options.highlight, highlightState) as TStyle,
            this.seriesStyle(highlightState, selectionState, candidateState, true, dependents)
        );
    }

    /** The series' own style in a state: with `applyStyler`, its `styler` result, over `dependents`, over its options. */
    seriesStyle(
        highlightState: HighlightState,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined,
        applyStyler = true,
        dependents?: PlainObject
    ): TStyle {
        const { options, styleKeys, styleDefaults } = this.source;
        const styled = applyStyler ? this.resolveStyler(highlightState, selectionState, candidateState) : undefined;
        const style: PlainObject = { ...styleDefaults };
        for (const key of styleKeys) {
            style[key] = styled?.[key] ?? dependents?.[key] ?? (options as PlainObject)[key];
        }
        return style as TStyle;
    }

    /** The result of `itemStyler` for one item, resolved once per item; see {@link withItem}. */
    itemOverrides(itemStyler: Callback, itemId: unknown, params: () => object): ItemOverrides | undefined {
        return this.source.cachedDatumCallback(itemId, () => this.resolveItem(itemStyler, params()));
    }

    /** `style` under an item's overrides, finished; layer the item's `dependents` into `style` first. */
    withItem(item: ItemOverrides | undefined, style: TStyle): TStyle {
        return this.finish(item == null ? style : (mergeDefaults(item.overrides, style) as TStyle));
    }

    private resolveItem(itemStyler: Callback, params: object): ItemOverrides | undefined {
        const { graph, source } = this;
        const result = source.callWithContext(itemStyler, params) as PlainObject | undefined;
        if (result == null) return;
        const resolved = graph.resolvePartial(source.optionsPath, result, { pick: false });
        if (resolved == null) return;
        const overrides: PlainObject = {};
        for (const key of Object.keys(result)) {
            overrides[key] = resolved[key];
        }
        const options = source.options as PlainObject;
        let dependents: PlainObject | undefined;
        for (const key of source.styleKeys) {
            if (key in result || objectsEqual(resolved[key], options[key])) continue;
            dependents ??= {};
            dependents[key] = resolved[key];
        }
        return { overrides, dependents };
    }

    private resolveStyler(
        highlightState: HighlightState,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined
    ): PlainObject | undefined {
        const { source } = this;
        const { styler } = source.options;
        if (styler == null) return;
        const params = source.stylerParams(highlightState, selectionState, candidateState);
        const result = source.cachedCallWithContext(styler, params) as PlainObject | undefined;
        return this.graph.resolvePartial(source.optionsPath, result ?? {}, { pick: false });
    }
}
