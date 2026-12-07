import type {
    AgGlowHighlightStyleOptions,
    AgMultiSeriesGlowHighlightOptions,
    AgSelectionOptions,
    AgSeriesListeners,
    AgSeriesTooltip,
    AgSeriesTooltipRendererParams,
    AgShadowHighlightStyleOptions,
    AgTooltipPositionOptions,
    AgTooltipRendererResult,
    CssColor,
    InteractionRange,
    Renderer,
} from 'ag-charts-types';

import type { RequireOptional } from '../../types/global';
import type { BivariantCallback, Normalised } from './normalise';
import type { NormalisedColorType } from './normalisedCommonOptions';

/** Style overrides a highlight or selection state bucket may carry once colour refs are resolved. */
export interface NormalisedSeriesStateStyle {
    fill?: NormalisedColorType;
    fillOpacity?: number;
    stroke?: CssColor;
    strokeWidth?: number;
    strokeOpacity?: number;
    lineDash?: number[];
    lineDashOffset?: number;
    opacity?: number;
}

type NormalisedSeriesHighlightBuckets<TStyle extends object> = Normalised<
    AgMultiSeriesGlowHighlightOptions<Partial<TStyle & NormalisedSeriesStateStyle>>,
    'enabled'
>;

export type NormalisedSeriesHighlightOptions<TStyle extends object = NormalisedSeriesStateStyle> =
    NormalisedSeriesHighlightBuckets<TStyle>;

export type NormalisedSeriesSelectionOptions<TStyle extends object = NormalisedSeriesStateStyle> = Normalised<
    AgSelectionOptions<Partial<TStyle & NormalisedSeriesStateStyle>>,
    'enabled' | 'containment'
> & {
    /** Pie-only: distance a selected sector moves away from the centre. */
    selectedOffset?: number;
};

export type NormalisedTooltipPositionOptions = Normalised<AgTooltipPositionOptions, 'xOffset' | 'yOffset'>;

/** `TRendererParams` is the renderer's full params type, already passed through `RequireOptional`. */
export type NormalisedSeriesTooltipOptions<TRendererParams = RequireOptional<AgSeriesTooltipRendererParams<any>>> =
    Normalised<
        AgSeriesTooltip<any>,
        'position',
        {
            position: NormalisedTooltipPositionOptions;
            renderer?: BivariantCallback<TRendererParams, ReturnType<Renderer<never, AgTooltipRendererResult>>>;
        }
    >;

type NormaliseSeriesTooltip<T> = T extends { tooltip?: AgSeriesTooltip<infer P> }
    ? NormalisedSeriesTooltipOptions<RequireOptional<Omit<P, 'context'>>>
    : NormalisedSeriesTooltipOptions | undefined;

/** The state buckets the base series reads; a series normalising its own `highlight` block extends this. */
export interface NormalisedSeriesHighlightBase<TStyle extends object = NormalisedSeriesStateStyle> {
    enabled: boolean;
    bringToFront?: boolean;
    highlightedItem?: TStyle & AgGlowHighlightStyleOptions & AgShadowHighlightStyleOptions;
    unhighlightedItem?: TStyle & AgGlowHighlightStyleOptions;
    highlightedSeries?: TStyle & AgGlowHighlightStyleOptions;
    unhighlightedSeries?: TStyle & AgGlowHighlightStyleOptions;
}

/** A series whose own options already normalise `highlight` (a required block) keeps that shape and its required-ness. */
type NormaliseSeriesHighlight<T extends object> = T extends { highlight: NormalisedSeriesHighlightBase }
    ? { highlight: T['highlight'] }
    : {
          /** Absent on series types whose public options omit it. */
          highlight?: NormalisedSeriesHighlightOptions<NormalisedSeriesOwnOptions<T>>;
      };

export type SeriesCommonOptionKey =
    | 'id'
    | 'cursor'
    | 'nodeClickRange'
    | 'showInLegend'
    | 'highlight'
    | 'selection'
    | 'tooltip'
    | 'listeners'
    | 'context'
    | 'allowNullKeys'
    | 'focusIndex'
    | 'ariaDescription';

/** The series-specific part of its options: everything the common block does not own. */
export type NormalisedSeriesOwnOptions<T extends object> = Omit<T, SeriesCommonOptionKey>;

/** Options every series reads, resolved by the theme before the series sees them. */
export interface NormalisedSeriesOptionsCommon<T extends object = object> {
    id?: string;
    /** Absent on series types whose public options omit it. */
    cursor?: string;
    /** Absent on series types whose public options omit it. */
    nodeClickRange?: InteractionRange;
    /** Absent on series types whose public options omit it. */
    showInLegend?: boolean;
    /** Absent on series types whose public options omit it. */
    selection?: NormalisedSeriesSelectionOptions<NormalisedSeriesOwnOptions<T>>;
    tooltip: NormaliseSeriesTooltip<T>;
    listeners?: AgSeriesListeners<unknown, unknown> & { seriesVisibilityChange?: never };
    context?: unknown;
    /** Undocumented: allow null values as discrete keys. */
    allowNullKeys?: boolean;
    /** Absent on series types whose public options omit it. */
    focusIndex?: number;
    /** Absent on series types whose public options omit it. */
    ariaDescription?: string;
}

/** The post-theme shape of a series' options; `T` is the public options type or a normalised alias of it. */
export type NormalisedSeriesOptions<T extends object> = NormalisedSeriesOwnOptions<T> &
    NormalisedSeriesOptionsCommon<T> &
    NormaliseSeriesHighlight<T>;
