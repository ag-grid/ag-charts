import type {
    AgColorType,
    AgGlowOptions,
    AgItemShadowStyle,
    AgRadialSeriesItemStylerParams,
    AgRadialSeriesStyle,
    AgRadialSeriesStylerParams,
    PixelSize,
    SelectionState as SelectionStateString,
    Styler,
} from 'ag-charts-community';
import { _ModuleSupport } from 'ag-charts-community';
import type {
    Callback,
    CallbackParam,
    CallbackParamRules,
    DeepPartial,
    DynamicContext,
    InternalAgColorType,
    Normalised,
    NormalisedDropShadowOptions,
    NormalisedLineDash,
} from 'ag-charts-core';

const { createDatumId, toHighlightString, toSelectionString } = _ModuleSupport;

type BaseNodeDatum = _ModuleSupport.DataModelSeriesNodeDatum;

const RADIAL_STYLE_KEYS = [
    'cornerRadius',
    'fill',
    'fillOpacity',
    'lineDash',
    'lineDashOffset',
    'stroke',
    'strokeOpacity',
    'strokeWidth',
] as const;

export interface RadialSeriesStyleResult
    extends Required<Omit<AgRadialSeriesStyle, 'fill' | 'lineDash'>>, AgItemShadowStyle {
    fill: InternalAgColorType;
    lineDash: PixelSize[];
    opacity: 1;
}

interface RadialSectorSeries<D extends BaseNodeDatum> {
    readonly id: string;
    readonly ctx: DynamicContext<_ModuleSupport.ChartRegistry>;
    readonly declarationOrder: number;
    readonly context?: { nodeData: D[] };
    readonly options: {
        readonly angleKey: string;
        readonly radiusKey: string;
        readonly fill: InternalAgColorType;
        readonly fillOpacity: number;
        readonly stroke: string;
        readonly strokeWidth: number;
        readonly strokeOpacity: number;
        readonly lineDash: number[];
        readonly lineDashOffset: number;
        readonly cornerRadius: number;
        readonly shadow?: NormalisedDropShadowOptions;
        readonly glow?: DeepPartial<AgGlowOptions>;
        readonly stackGroup?: string;
        readonly styler?: Styler<AgRadialSeriesStylerParams<unknown, unknown>, AgRadialSeriesStyle>;
        readonly itemStyler?: Styler<AgRadialSeriesItemStylerParams<unknown>, AgRadialSeriesStyle & AgItemShadowStyle>;
    };
    callWithContext<F extends Callback>(fn: F, params: CallbackParam<F>): ReturnType<F>;
    cachedCallWithContext<F extends Callback>(fn: F, params: CallbackParam<F>): ReturnType<F> | undefined;
    cachedDatumCallback<T>(id: any, fn: () => T): T | undefined;
    filterItemStylerFillParams(fill: AgColorType | undefined): InternalAgColorType | undefined;
    getDatumId(datum: D): string | number | boolean | undefined;
    getHighlightStyle(
        isHighlight?: boolean,
        datumIndex?: number,
        highlightState?: _ModuleSupport.HighlightState
    ): AgRadialSeriesStyle;
    getHighlightState(
        datum: _ModuleSupport.HighlightNodeDatum | undefined,
        isHighlight?: boolean,
        datumIndex?: number
    ): _ModuleSupport.HighlightState;
    getStylerShadow: _ModuleSupport.Series<any, any>['getStylerShadow'];
    getStylerGlow: _ModuleSupport.Series<any, any>['getStylerGlow'];
    getSelectionStyle(
        datumIndex?: number,
        selectionState?: _ModuleSupport.SelectionState,
        candidateState?: _ModuleSupport.SelectionState
    ): AgRadialSeriesStyle | undefined;
    getSelectionStateString(datumIndex: number | undefined): SelectionStateString | undefined;
    getCandidateStateString(datumIndex: number | undefined): SelectionStateString | undefined;
}

export function makeStylerParams(
    series: RadialSectorSeries<BaseNodeDatum>,
    highlightStateEnum: _ModuleSupport.HighlightState | undefined,
    selectionStateEnum: _ModuleSupport.SelectionState | undefined,
    candidateStateEnum: _ModuleSupport.SelectionState | undefined
): AgRadialSeriesStylerParams<unknown, unknown> {
    const { id: seriesId } = series;
    const {
        angleKey,
        cornerRadius,
        fill,
        fillOpacity,
        lineDash,
        lineDashOffset,
        radiusKey,
        stackGroup,
        stroke,
        strokeOpacity,
        strokeWidth,
    } = series.options;
    const highlightState = toHighlightString(highlightStateEnum ?? _ModuleSupport.HighlightState.None);
    const selectionState = toSelectionString(selectionStateEnum);
    const candidateState = toSelectionString(candidateStateEnum);

    type T = ReturnType<typeof makeStylerParams>;
    type Rules = CallbackParamRules<T>;
    return {
        angleKey,
        cornerRadius,
        fill,
        fillOpacity,
        highlightState,
        selectionState,
        candidateState,
        lineDash,
        lineDashOffset,
        radiusKey,
        seriesId,
        stackGroup,
        stroke,
        strokeOpacity,
        strokeWidth,
    } satisfies Rules;
}

/** The style view of a radial bar or column series, which the series holds as its `styleView`. */
export function createRadialStyleView(series: RadialSectorSeries<BaseNodeDatum>) {
    return series.ctx.optionsGraphService.styleView<RadialSeriesStyleResult>({
        get options() {
            return series.options;
        },
        get optionsPath() {
            return ['series', `${series.declarationOrder}`];
        },
        styleKeys: RADIAL_STYLE_KEYS,
        styleDefaults: { opacity: 1 },
        stylerParams: (highlightState, selectionState, candidateState) =>
            makeStylerParams(series, highlightState, selectionState, candidateState),
        series,
    });
}

interface RadialStyledSeries<D extends BaseNodeDatum> extends RadialSectorSeries<D> {
    readonly styleView: ReturnType<typeof createRadialStyleView>;
}

export function getStyle(
    series: RadialStyledSeries<BaseNodeDatum>,
    ignoreStylerCallback: boolean,
    highlightState: _ModuleSupport.HighlightState | undefined,
    selectionState: _ModuleSupport.SelectionState | undefined,
    candidateState: _ModuleSupport.SelectionState | undefined
): RadialSeriesStyleResult {
    return series.styleView.seriesStyle(
        highlightState ?? _ModuleSupport.HighlightState.None,
        selectionState,
        candidateState,
        !ignoreStylerCallback
    );
}

export function makeItemStylerParams<D extends BaseNodeDatum, S extends RadialSectorSeries<D>>(
    series: S,
    nodeDatum: D,
    isHighlight: boolean,
    style: Required<Normalised<AgRadialSeriesStyle, never, NormalisedLineDash>> & { opacity: number }
) {
    const { id: seriesId, options } = series;
    const { angleKey, radiusKey } = options;

    const activeHighlight = series.ctx.highlightManager?.getActiveHighlight();
    const castState = series.getHighlightState(activeHighlight, isHighlight, nodeDatum.datumIndex);
    const selectionStateString = series.getSelectionStateString(nodeDatum.datumIndex);
    const candidateStateString = series.getCandidateStateString(nodeDatum.datumIndex);
    const fill = series.filterItemStylerFillParams(style.fill) ?? style.fill;

    type ItemStylerParamRules = CallbackParamRules<AgRadialSeriesItemStylerParams<unknown, never>>;
    return {
        seriesId,
        datum: nodeDatum.datum,
        shadow: series.getStylerShadow(options.shadow, castState),
        glow: series.getStylerGlow(options.glow, castState),
        highlightState: _ModuleSupport.toHighlightString(castState),
        selectionState: selectionStateString,
        candidateState: candidateStateString,
        angleKey,
        radiusKey,
        ...style,
        fill,
    } satisfies ItemStylerParamRules;
}

/** The style of an item; without a `nodeDatum`, the series style without its `styler`. */
export function getItemStyle<D extends BaseNodeDatum, S extends RadialStyledSeries<D>>(
    series: S,
    nodeDatum: D | undefined,
    isHighlight: boolean,
    highlightState: _ModuleSupport.HighlightState | undefined,
    selectionState: _ModuleSupport.SelectionState | undefined,
    candidateState: _ModuleSupport.SelectionState | undefined
): RadialSeriesStyleResult {
    const { styleView, options } = series;
    const { itemStyler } = options;
    const datumIndex = nodeDatum?.datumIndex;
    if (itemStyler == null || nodeDatum == null) {
        return styleView.itemStyle(datumIndex, isHighlight, highlightState, selectionState, candidateState);
    }

    const layered = styleView.itemLayered(datumIndex, isHighlight, highlightState, selectionState, candidateState);
    const item = styleView.itemOverrides(
        itemStyler,
        createDatumId(series.getDatumId(nodeDatum), isHighlight ? 'highlight' : 'node'),
        () => makeItemStylerParams(series, nodeDatum, isHighlight, layered)
    );
    return styleView.styleItem(item, layered, datumIndex, isHighlight, highlightState, selectionState, candidateState);
}
