import type {
    CallbackParamRules,
    NormalisedAreaSeriesMarkerItemStylerParams,
    NormalisedColorType,
    NormalisedLineSeriesOptions,
    NormalisedSeriesMarkerOptions,
    NormalisedSeriesMarkerStyle,
    NormalisedSeriesTooltipOptions,
    PlainObject,
    RequireOptional,
    ScaleType,
    Selection,
} from 'ag-charts-core';
import { ChartAxisDirection, HIDDEN_MARKER_STYLE, isDefined, withoutCasts } from 'ag-charts-core';
import type {
    AgErrorBoundSeriesTooltipRendererParams,
    AgLineSeriesMarkerItemStylerParams,
    NormalisedCallbackParams,
} from 'ag-charts-types';

import type { DataModel, DatumPropertyDefinition, ProcessedData, PropertyDefinition } from '../../data/dataModel';
import {
    createDatumId,
    groupAccumulativeValueProperty,
    normaliseGroupTo,
    processedDataIsAnimatable,
    valueProperty,
} from '../../data/processors';
import type { CategoryLegendDatum, ChartLegendType } from '../../legend/legendDatum';
import type { LegendSymbolOptions } from '../../legend/legendSymbol';
import type { Marker } from '../../marker/marker';
import { type TooltipContent, isTooltipValueMissing } from '../../tooltip/tooltip';
import type { MarkerStyleCompute, Series } from '../series';
import type { MarkerLayerStyle } from '../seriesMarker';
import { isUnselected, stagedSelectionState, toHighlightString, toSelectionString } from '../seriesProperties';
import { formatSeriesTooltip } from '../seriesTooltip';
import type { HighlightState, SelectionState, SeriesNodeDatum } from '../seriesTypes';
import { type StyleView, itemStates } from '../styleView';
import { datumStylerProperties } from '../util';
import { type MarkerDrawMode, crossFilterHiddenKey, filterMarkerNodeData, hideMarkerWithSize0 } from './markerUtil';

/** How the data model of a series stores its x values: an area groups by them, a line need not. */
export type XColumnKind = 'key' | 'value';

type LineAreaMarkerOptions = NormalisedSeriesMarkerOptions<any>;

type LineAreaOptions = Pick<
    NormalisedLineSeriesOptions,
    'xKey' | 'xName' | 'yKey' | 'yName' | 'legendItemName' | 'allowNullKeys' | 'showInLegend'
> & { context?: unknown; marker: LineAreaMarkerOptions; tooltip: NormalisedSeriesTooltipOptions<any> };

/** The public members of a line or area series that the helpers below read. */
interface LineAreaSeries extends Pick<
    Series<any, any, any>,
    | 'id'
    | 'ctx'
    | 'axes'
    | 'visible'
    | 'cachedCallWithContext'
    | 'createSeriesMarkerView'
    | 'filterItemStylerFillParams'
    | 'getDataCandidacyState'
    | 'getStylerGlow'
    | 'getStylerShadow'
> {
    readonly options: LineAreaOptions;
    getStyle(
        highlightState: HighlightState | undefined,
        dependents?: PlainObject
    ): { marker: Required<NormalisedSeriesMarkerStyle> };
    makeStylerParams(
        highlightState: HighlightState | undefined,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined
    ): object;
}

export interface LineAreaMarkerDatum extends SeriesNodeDatum {
    readonly crossFilterSelected: boolean | undefined;
    style?: NormalisedSeriesMarkerStyle;
}

/** What a marker item styler of either series type must be passed. */
type ItemStylerParamRules = CallbackParamRules<AgLineSeriesMarkerItemStylerParams<unknown, unknown>> &
    NormalisedCallbackParams<
        NormalisedAreaSeriesMarkerItemStylerParams<unknown, unknown>,
        { fill: NormalisedColorType }
    >;

/** The columns and domains that a marker item styler's params read, resolved once outside any per-datum loop. */
interface ItemStylerInputs {
    readonly xColumn: any[];
    readonly yColumn: any[];
    readonly xDomain: any[];
    readonly yDomain: any[];
}

interface MarkerPassCtx {
    readonly markerView: StyleView<MarkerLayerStyle>;
    readonly marker: LineAreaMarkerOptions;
    readonly hideWithSize0: boolean;
    readonly selectedOnly: boolean;
    readonly inputs: ItemStylerInputs | undefined;
}

/** How a marker style pass styles any line or area datum. */
interface MarkerPass<TCache extends NormalisedSeriesMarkerStyle = NormalisedSeriesMarkerStyle> {
    readonly keyExtra?: (datum: LineAreaMarkerDatum) => string;
    readonly hoveredItemShadow?: boolean;
    readonly compute: MarkerStyleCompute<LineAreaSeries, MarkerPassCtx, LineAreaMarkerDatum, TCache>;
    apply(
        series: LineAreaSeries,
        ctx: MarkerPassCtx,
        datum: LineAreaMarkerDatum,
        highlightState: HighlightState,
        selectionState: SelectionState | undefined,
        cached: TCache
    ): NormalisedSeriesMarkerStyle;
}

const NO_STYLER_PASS: MarkerPass = {
    compute(series, ctx, highlightState, selectionState, datum) {
        const candidateState = series.getDataCandidacyState(datum.datumIndex);
        if (
            hideMarkerWithSize0(ctx.hideWithSize0, ctx.selectedOnly, datum) &&
            isUnselected(stagedSelectionState(selectionState, candidateState))
        ) {
            return HIDDEN_MARKER_STYLE;
        }
        return ctx.markerView.get(highlightState, selectionState, candidateState);
    },
    apply: (_series, _ctx, _datum, _highlightState, _selectionState, cached) => cached,
};

// The style differs between the datums cross-filtering hides and shows only when both hide and select apply.
const CROSS_FILTER_PASS: MarkerPass = { ...NO_STYLER_PASS, keyExtra: crossFilterHiddenKey };

const ITEM_STYLER_PASS: MarkerPass<Required<NormalisedSeriesMarkerStyle>> = {
    hoveredItemShadow: true,
    compute: (series, _ctx, highlightState) => series.getStyle(highlightState).marker,
    apply(series, ctx, datum, highlightState, selectionState, markerStyle) {
        const { datumIndex } = datum;
        const candidateState = series.getDataCandidacyState(datumIndex);
        if (ctx.hideWithSize0 && isUnselected(stagedSelectionState(selectionState, candidateState))) {
            return HIDDEN_MARKER_STYLE;
        }
        const { marker, markerView } = ctx;
        const { xColumn, yColumn, xDomain, yDomain } = ctx.inputs!;
        const { xKey, yKey } = series.options;
        const states = itemStates(highlightState, selectionState, candidateState);
        const layered = markerView.itemLayered(states);
        // An item styler sees the series' own marker style in its params, over the style of the item's state.
        const result = series.cachedCallWithContext(marker.itemStyler!, {
            seriesId: series.id,
            ...layered,
            ...datumStylerProperties(xColumn[datumIndex], yColumn[datumIndex], xKey, yKey, xDomain, yDomain),
            ...markerStyle,
            fill: series.filterItemStylerFillParams(markerStyle.fill) ?? markerStyle.fill,
            shadow: series.getStylerShadow(marker.shadow, highlightState),
            glow: series.getStylerGlow(marker.glow, highlightState),
            highlightState: toHighlightString(highlightState),
            selectionState: selectionState === undefined ? undefined : toSelectionString(selectionState),
            candidateState: candidateState === undefined ? undefined : toSelectionString(candidateState),
            datum: datum.datum,
        } satisfies ItemStylerParamRules & PlainObject);
        return markerView.layerItem(markerView.itemResult(result), layered, states);
    },
};

/** How each marker is styled: per datum given the `inputs` of an item styler, otherwise per state. */
export function lineAreaMarkerPass(
    marker: LineAreaMarkerOptions,
    markerView: StyleView<MarkerLayerStyle>,
    { hideWithSize0, selectedOnly = false }: MarkerDrawMode,
    inputs: ItemStylerInputs | undefined
): { ctx: MarkerPassCtx; opts: MarkerPass } {
    const noStylerPass = hideWithSize0 && selectedOnly ? CROSS_FILTER_PASS : NO_STYLER_PASS;
    return {
        ctx: { marker, markerView, hideWithSize0, selectedOnly, inputs },
        opts: inputs == null ? noStylerPass : ITEM_STYLER_PASS,
    };
}

export function createLineAreaMarkerView(series: LineAreaSeries): StyleView<MarkerLayerStyle> {
    return series.createSeriesMarkerView({
        path: ['marker'],
        stylerPath: ['marker'],
        baseStyle: (highlightState, _selectionState, _candidateState, _applyStyler, dependents) =>
            series.getStyle(highlightState, dependents).marker,
        stylerParams: (highlightState, selectionState, candidateState) =>
            series.makeStylerParams(highlightState, selectionState, candidateState),
    });
}

export function updateLineAreaMarkerSelection<TDatum extends LineAreaMarkerDatum & { readonly xValue: any }>(
    datumSelection: Selection<TDatum, Marker<TDatum>>,
    nodeData: TDatum[],
    markerDrawMode: MarkerDrawMode,
    markerDirty: boolean,
    processedData: ProcessedData<any>
) {
    if (markerDirty) {
        datumSelection.clear();
        datumSelection.cleanup();
    }

    const data = filterMarkerNodeData(nodeData, markerDrawMode);
    if (!processedDataIsAnimatable(processedData)) {
        // Optimised update path, no need to match nodes by id
        return datumSelection.update(data);
    }
    return datumSelection.update(data, undefined, (datum) => createDatumId(datum.xValue));
}

export function resolveXColumn(
    series: { readonly id: string },
    xKind: XColumnKind,
    dataModel: DataModel<any, any, any>,
    processedData: ProcessedData<any>
): any[] {
    return xKind === 'key'
        ? dataModel.resolveKeysById(series, 'xValue', processedData)
        : dataModel.resolveColumnById(series, 'xValue', processedData, 'object');
}

export function resolveItemStylerInputs(
    series: { readonly id: string },
    xKind: XColumnKind,
    yDomainKey: string,
    dataModel: DataModel<any, any, any>,
    processedData: ProcessedData<any>
): ItemStylerInputs {
    return {
        xColumn: resolveXColumn(series, xKind, dataModel, processedData),
        yColumn: dataModel.resolveColumnById(series, 'yValueRaw', processedData, 'mixed-numeric'),
        xDomain: dataModel.getDomain(series, 'xValue', 'key', processedData).domain,
        yDomain: dataModel.getDomain(series, yDomainKey, 'value', processedData).domain,
    };
}

export function itemStylerParams(
    series: LineAreaSeries,
    { xColumn, yColumn, xDomain, yDomain }: ItemStylerInputs,
    datumIndex: number
) {
    const { xKey, yKey } = series.options;
    const { marker } = series.getStyle(undefined);
    return {
        ...datumStylerProperties(xColumn[datumIndex], yColumn[datumIndex], xKey, yKey, xDomain, yDomain),
        ...marker,
        fill: series.filterItemStylerFillParams(marker.fill) ?? marker.fill,
    } satisfies ItemStylerParamRules;
}

export function lineAreaTooltipContent(
    series: LineAreaSeries,
    inputs: ItemStylerInputs,
    datum: unknown,
    datumIndex: number,
    parts: {
        fallbackLabel: string;
        symbol: () => LegendSymbolOptions;
        itemStyle: (params: object) => MarkerLayerStyle;
        moduleParams: () => PlainObject;
    }
): TooltipContent | undefined {
    const { id: seriesId, axes, ctx, options } = series;
    const { xKey, xName, yKey, yName, tooltip, legendItemName, allowNullKeys = false } = options;
    const xAxis = axes[ChartAxisDirection.X];
    const yAxis = axes[ChartAxisDirection.Y];
    const xValue = inputs.xColumn[datumIndex];
    const yValue = inputs.yColumn[datumIndex];

    if (!xAxis || !yAxis || (xValue === undefined && !allowNullKeys)) return;

    const axisText = (axis: typeof xAxis, value: unknown, key: string, allowNull?: boolean) =>
        axis.formatDatum(
            options,
            value,
            'tooltip',
            seriesId,
            legendItemName,
            datum,
            key,
            undefined,
            undefined,
            undefined,
            allowNull
        );
    const format = parts.itemStyle(itemStylerParams(series, inputs, datumIndex));

    return formatSeriesTooltip(
        tooltip,
        [options, ctx.chartService],
        {
            heading: axisText(xAxis, xValue, xKey, allowNullKeys),
            symbol: parts.symbol(),
            data: [
                {
                    label: yName,
                    fallbackLabel: parts.fallbackLabel,
                    value: axisText(yAxis, yValue, yKey),
                    missing: isTooltipValueMissing(yValue),
                },
            ],
        },
        {
            seriesId,
            datum,
            title: yName,
            xKey,
            xName,
            yKey,
            yName,
            ...withoutCasts(format),
            ...(parts.moduleParams() as RequireOptional<AgErrorBoundSeriesTooltipRendererParams>),
        }
    );
}

export function lineAreaLegendData(
    { id: seriesId, ctx, visible, options }: LineAreaSeries,
    legendType: ChartLegendType,
    text: string,
    symbol: () => LegendSymbolOptions
): CategoryLegendDatum[] {
    if (legendType !== 'category') return [];

    const { yKey: itemId, legendItemName, showInLegend } = options;
    return [
        {
            legendType,
            id: seriesId,
            itemId,
            legendItemName,
            seriesId,
            enabled: visible && (ctx.legendManager?.getItemEnabled({ seriesId, itemId }) ?? true),
            label: { text },
            symbol: symbol(),
            hideInLegend: showInLegend === false,
        },
    ];
}

/** The accumulated y column of a stacked series, and its normalised one. */
export function stackedValueProperties(
    groupIndex: string | number,
    yKey: string,
    yScaleType: ScaleType | undefined,
    common: Partial<DatumPropertyDefinition<unknown>>,
    stacked: boolean,
    normalizedTo: number | undefined
): PropertyDefinition<any, any>[] {
    const valueId = `area-stack-${groupIndex}-yValue`;
    const markerId = `area-stack-${groupIndex}-yValues-marker`;
    const props: PropertyDefinition<any, any>[] = [];
    if (stacked) {
        const opts = { id: 'yValueCumulative', ...common, groupId: markerId };
        props.push(...groupAccumulativeValueProperty(yKey, 'normal', opts, yScaleType));
    }
    if (isDefined(normalizedTo)) {
        props.push(
            valueProperty(yKey, yScaleType, { id: 'yValue', ...common, groupId: valueId }),
            normaliseGroupTo([valueId, markerId], normalizedTo)
        );
    }
    return props;
}

/** The pixels a marker covers either side of `center` on one axis. */
export function markerCoordinateRange(
    marker: { enabled: boolean; size: number },
    center: number,
    pixelSize: number
): [number, number] {
    const r = marker.enabled ? 0.5 * marker.size * pixelSize : 0;
    return [center - r, center + r];
}
