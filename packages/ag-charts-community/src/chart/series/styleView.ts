import { type Callback, type PlainObject, mergeDefaults } from 'ag-charts-core';

import type { OptionsGraphService } from '../optionsGraphService';
import {
    type HighlightStyleOptionKey,
    type SelectionStyleOptionKey,
    getHighlightStyle,
    getSelectionStyle,
    stagedSelectionState,
} from './seriesProperties';
import { HighlightState, SelectionState } from './seriesTypes';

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
        private readonly graph: OptionsGraphService,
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

    /** The style in a state, resolved afresh. */
    layer(
        highlightState: HighlightState,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined
    ): TStyle {
        const { options } = this.source;
        const staged = stagedSelectionState(selectionState, candidateState);
        const selectionStyle = staged === undefined ? undefined : getSelectionStyle(options.selection, staged);
        return mergeDefaults<TStyle>(
            selectionStyle as TStyle | undefined,
            getHighlightStyle(options.highlight, highlightState) as TStyle,
            this.seriesStyle(highlightState, selectionState, candidateState)
        );
    }

    /** The series' own style in a state; with `applyStyler`, its `styler` result resolved over its options. */
    seriesStyle(
        highlightState: HighlightState,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined,
        applyStyler = true
    ): TStyle {
        const { options, styleKeys, styleDefaults } = this.source;
        const styled = applyStyler ? this.resolveStyler(highlightState, selectionState, candidateState) : undefined;
        const style: PlainObject = { ...styleDefaults };
        for (const key of styleKeys) {
            style[key] = styled?.[key] ?? (options as PlainObject)[key];
        }
        return style as TStyle;
    }

    /** {@link layered} `style` under the result of `itemStyler` for one item, resolved once per item, then finished. */
    item(itemStyler: Callback, itemId: unknown, style: TStyle, params: () => object): TStyle {
        const { graph, source } = this;
        const overrides = source.cachedDatumCallback(itemId, () =>
            graph.resolvePartial(source.optionsPath, source.callWithContext(itemStyler, params()) as PlainObject)
        );
        return this.finish(overrides ? (mergeDefaults(overrides, style) as TStyle) : style);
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
