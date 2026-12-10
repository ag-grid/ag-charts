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
 * The style of an item in each state, layered by the one precedence rule every series shares: the item styler's
 * result, then selection, then highlight, then the series' own style with its `styler` result. Each state resolves
 * once and is shared by every item drawn in it without an item styler result, until the series options change or the
 * options graph says callback results are stale.
 */
export class StyleView<TStyle extends PlainObject> {
    private styles: Array<TStyle | undefined> = new Array(HIGHLIGHT_STATES * SELECTION_SLOTS * SELECTION_SLOTS);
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
        const { graph, source } = this;
        if (this.generation !== graph.viewGeneration || this.options !== source.options) {
            this.styles = new Array(this.styles.length);
            this.generation = graph.viewGeneration;
            this.options = source.options;
        }
        const key =
            (highlightState * SELECTION_SLOTS + selectionSlot(selectionState)) * SELECTION_SLOTS +
            selectionSlot(candidateState);
        let style = this.styles[key];
        if (style === undefined) {
            style = this.layer(highlightState, selectionState, candidateState);
            this.styles[key] = style;
        }
        return style;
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

    /** `style` under the result of `itemStyler` for one item, which resolves over the series options once per item. */
    item(itemStyler: Callback, itemId: unknown, style: TStyle, params: () => object): TStyle {
        const { graph, source } = this;
        const overrides = source.cachedDatumCallback(itemId, () =>
            graph.resolvePartial(source.optionsPath, source.callWithContext(itemStyler, params()) as PlainObject)
        );
        return overrides ? (mergeDefaults(overrides, style) as TStyle) : style;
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
