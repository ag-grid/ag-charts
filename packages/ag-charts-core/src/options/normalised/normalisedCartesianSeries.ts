import type {
    AgAreaSeriesLabelFormatterParams,
    AgAreaSeriesMarkerItemStylerParams,
    AgAreaSeriesOptions,
    AgAreaSeriesStylerParams,
    AgAreaSeriesStylerResult,
    AgBarSeriesItemStylerParams,
    AgBarSeriesLabelFormatterParams,
    AgBarSeriesLabelPlacement,
    AgBarSeriesOptions,
    AgBarSeriesStyle,
    AgBarSeriesStylerParams,
    AgHistogramSeriesItemStylerParams,
    AgHistogramSeriesLabelFormatterParams,
    AgHistogramSeriesLabelPlacement,
    AgHistogramSeriesOptions,
    AgHistogramSeriesStyle,
    AgHistogramSeriesStylerParams,
    AgLineSeriesLabelFormatterParams,
    AgLineSeriesMarkerItemStylerParams,
    AgLineSeriesOptions,
    AgLineSeriesStylerParams,
    AgLineSeriesStylerResult,
    AgSeriesSegmentation,
    AgSeriesShapeSegmentOptions,
    CssColor,
    Styler,
} from 'ag-charts-types';

import type { Normalised } from './normalise';
import type {
    FillStrokeMorph,
    NormalisedColorType,
    NormalisedDropShadowOptions,
    NormalisedLineDash,
} from './normalisedCommonOptions';
import type {
    NormalisedChartLabelPlacementStyleOptions,
    NormalisedPlacedSeriesLabelOptions,
    NormalisedSeriesLabelOptions,
} from './normalisedLabelOptions';
import type { NormalisedSeriesMarkerOptions, NormalisedSeriesMarkerStyle } from './normalisedSeriesMarkerOptions';
import type { NormalisedSeriesOptions } from './normalisedSeriesOptions';

export type NormalisedBarSeriesStyle = Normalised<AgBarSeriesStyle, never, FillStrokeMorph & NormalisedLineDash>;

export type NormalisedHistogramSeriesStyle = Normalised<
    AgHistogramSeriesStyle,
    never,
    FillStrokeMorph & NormalisedLineDash
>;

export type NormalisedLineSeriesStylerResult = Normalised<
    AgLineSeriesStylerResult,
    never,
    { stroke?: CssColor; marker?: NormalisedSeriesMarkerStyle } & NormalisedLineDash
>;

export type NormalisedSeriesSegmentation = Normalised<
    AgSeriesSegmentation,
    never,
    { segments?: NormalisedSeriesShapeSegmentOptions[] }
>;

export type NormalisedSeriesShapeSegmentOptions = Normalised<
    AgSeriesShapeSegmentOptions,
    never,
    FillStrokeMorph & NormalisedLineDash
>;

/** Per-type interpolation options; the theme defaults `tension` and `position` for their own type. */
export type NormalisedInterpolationOptions =
    { type: 'linear' } | { type: 'smooth'; tension: number } | { type: 'step'; position: 'start' | 'middle' | 'end' };

/** Options every cartesian series reads on top of {@link NormalisedSeriesOptions}; all set outside the theme. */
export interface NormalisedCartesianSeriesOptionsCommon {
    /** Axis id the series binds to in each direction; defaults to the canonical `x`/`y` when unmapped. */
    xKeyAxis?: string;
    yKeyAxis?: string;
    legendItemName?: string;
    /** Undocumented: pick nodes outside the visible range of the minor axis (price-volume preset). */
    pickOutsideVisibleMinorAxis?: boolean;
    /** Undocumented: set by the sparkline preset. */
    sparklineMode?: boolean;
    segmentation?: NormalisedSeriesSegmentation;
}

type LineRequiredKeys =
    | 'xKey'
    | 'yKey'
    | 'stroke'
    | 'strokeWidth'
    | 'strokeOpacity'
    | 'lineDash'
    | 'lineDashOffset'
    | 'interpolation'
    | 'marker'
    | 'label'
    | 'itemPadding'
    | 'connectMissingData'
    | 'segmentation';

/** Line options the series owns, before the common series keys are layered on. */
export type NormalisedLineSeriesOwnOptions = Normalised<
    AgLineSeriesOptions,
    LineRequiredKeys,
    {
        stroke: CssColor;
        interpolation: NormalisedInterpolationOptions;
        marker: NormalisedSeriesMarkerOptions<AgLineSeriesMarkerItemStylerParams>;
        label: NormalisedPlacedSeriesLabelOptions<AgLineSeriesLabelFormatterParams>;
        styler?: Styler<AgLineSeriesStylerParams<unknown, unknown>, AgLineSeriesStylerResult>;
        segmentation: NormalisedSeriesSegmentation;
    } & NormalisedLineDash
> & {
    /** Cross-filtering only; unsupported and unrelated to the data selection API. */
    selectedKey?: string;
};

export type NormalisedLineSeriesOptions = NormalisedSeriesOptions<NormalisedLineSeriesOwnOptions> &
    NormalisedCartesianSeriesOptionsCommon;

type AreaRequiredKeys =
    | 'xKey'
    | 'yKey'
    | 'fill'
    | 'fillOpacity'
    | 'stroke'
    | 'strokeWidth'
    | 'strokeOpacity'
    | 'lineDash'
    | 'lineDashOffset'
    | 'interpolation'
    | 'shadow'
    | 'marker'
    | 'label'
    | 'itemPadding'
    | 'connectMissingData'
    | 'segmentation';

/** Area options the series owns, before the common series keys are layered on. */
export type NormalisedAreaSeriesOwnOptions = Normalised<
    AgAreaSeriesOptions,
    AreaRequiredKeys,
    {
        fill: NormalisedColorType;
        stroke: CssColor;
        interpolation: NormalisedInterpolationOptions;
        shadow: NormalisedDropShadowOptions;
        marker: NormalisedSeriesMarkerOptions<AgAreaSeriesMarkerItemStylerParams>;
        label: NormalisedPlacedSeriesLabelOptions<AgAreaSeriesLabelFormatterParams>;
        styler?: Styler<AgAreaSeriesStylerParams<unknown, unknown>, AgAreaSeriesStylerResult>;
        segmentation: NormalisedSeriesSegmentation;
    } & NormalisedLineDash
> & {
    /** Cross-filtering only; unsupported and unrelated to the data selection API. */
    selectedKey?: string;
};

export type NormalisedAreaSeriesOptions = NormalisedSeriesOptions<NormalisedAreaSeriesOwnOptions> &
    NormalisedCartesianSeriesOptionsCommon;

/** Label of a bar-family series: a rect-relative placement cascade plus inside/outside placement styles. */
export type NormalisedBarSeriesLabelOptions<
    TParams,
    TPlacement extends string,
> = NormalisedSeriesLabelOptions<TParams> & {
    placement: TPlacement | TPlacement[];
    spacing: number;
    insideStyle: NormalisedChartLabelPlacementStyleOptions;
    outsideStyle: NormalisedChartLabelPlacementStyleOptions;
};

type BarRequiredKeys =
    | 'xKey'
    | 'yKey'
    | 'direction'
    | 'fill'
    | 'fillOpacity'
    | 'stroke'
    | 'strokeWidth'
    | 'strokeOpacity'
    | 'lineDash'
    | 'lineDashOffset'
    | 'cornerRadius'
    | 'shadow'
    | 'label'
    | 'itemPadding'
    | 'segmentation';

/** Bar options the series owns, before the common series keys are layered on. */
export type NormalisedBarSeriesOwnOptions = Normalised<
    AgBarSeriesOptions,
    BarRequiredKeys,
    {
        fill: NormalisedColorType;
        stroke: CssColor;
        shadow: NormalisedDropShadowOptions;
        label: NormalisedBarSeriesLabelOptions<AgBarSeriesLabelFormatterParams, AgBarSeriesLabelPlacement>;
        styler?: Styler<AgBarSeriesStylerParams<unknown, unknown>, AgBarSeriesStyle>;
        itemStyler?: Styler<AgBarSeriesItemStylerParams<unknown, unknown>, AgBarSeriesStyle>;
        segmentation: NormalisedSeriesSegmentation;
    } & NormalisedLineDash
> & {
    /** Undocumented: `yKey` column the bars are filtered against (cross-filtering). */
    yFilterKey?: string;
    /** Undocumented: a datum's own style, under the selection and highlight styles and over the series' style. */
    datumStyler?: (datum: unknown) => AgBarSeriesStyle | undefined;
    /** Undocumented: bars sharing a group select and deselect together, matched by category. */
    selectionGroup?: string;
    /** Undocumented: `false` keeps the pointer from highlighting the bars or showing their tooltip, though they can still be clicked. */
    hoverable?: boolean;
    /** Undocumented: the pixel gap between neighbouring segments in a stack. */
    gap?: number;
};

export type NormalisedBarSeriesOptions = NormalisedSeriesOptions<NormalisedBarSeriesOwnOptions> &
    NormalisedCartesianSeriesOptionsCommon;

type HistogramRequiredKeys =
    | 'xKey'
    | 'fill'
    | 'fillOpacity'
    | 'stroke'
    | 'strokeWidth'
    | 'strokeOpacity'
    | 'lineDash'
    | 'lineDashOffset'
    | 'cornerRadius'
    | 'areaPlot'
    | 'aggregation'
    | 'shadow'
    | 'label'
    | 'itemPadding';

/** Histogram options the series owns, before the common series keys are layered on. */
export type NormalisedHistogramSeriesOwnOptions = Normalised<
    AgHistogramSeriesOptions,
    HistogramRequiredKeys,
    {
        fill: NormalisedColorType;
        stroke: CssColor;
        shadow: NormalisedDropShadowOptions;
        label: NormalisedBarSeriesLabelOptions<AgHistogramSeriesLabelFormatterParams, AgHistogramSeriesLabelPlacement>;
        styler?: Styler<AgHistogramSeriesStylerParams<unknown, unknown>, AgHistogramSeriesStyle>;
        itemStyler?: Styler<AgHistogramSeriesItemStylerParams<unknown, unknown>, AgHistogramSeriesStyle>;
    } & NormalisedLineDash
>;

export type NormalisedHistogramSeriesOptions = NormalisedSeriesOptions<NormalisedHistogramSeriesOwnOptions> &
    NormalisedCartesianSeriesOptionsCommon;
