import { type PlainObject, mergeDefaults } from 'ag-charts-core';

import type { OptionsGraphService } from '../optionsGraphService';
import {
    type HighlightStyleOptionKey,
    type SelectionStyleOptionKey,
    getHighlightStyle,
    getSelectionStyle,
    stagedSelectionState,
} from './seriesProperties';
import { HighlightState, SelectionState } from './seriesTypes';

/** The state buckets a {@link StyleView} layers over a series' own style. */
export interface StyleViewOptions {
    readonly highlight?: { readonly [K in HighlightStyleOptionKey]?: object };
    readonly selection?: { readonly [K in SelectionStyleOptionKey]?: object };
}

/** The series a {@link StyleView} styles. */
export interface StyleViewSource<TStyle extends PlainObject> {
    readonly options: StyleViewOptions;
    /** The series' own style in a state, with its `styler` result applied. */
    seriesStyle(
        highlightState: HighlightState,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined
    ): TStyle;
}

const HIGHLIGHT_STATES = HighlightState.OtherItem + 1;
// One slot per `SelectionState`, and one for a series without data selection.
const SELECTION_SLOTS = SelectionState.OtherSeries + 2;

function selectionSlot(state: SelectionState | undefined): number {
    return state ?? SelectionState.OtherSeries + 1;
}

/**
 * The style of an item in each state, before any item styler result, layered by the one precedence rule every
 * series shares: selection, then highlight, then the series' own style. Each state resolves once and is shared by
 * every item drawn in it, until the series options change or the options graph says callback results are stale.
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
            this.source.seriesStyle(highlightState, selectionState, candidateState)
        );
    }
}
