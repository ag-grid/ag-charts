import { _ModuleSupport } from 'ag-charts-community';
import {
    type FillStrokeMorph,
    type InternalAgGradientColor,
    type Normalised,
    type NormalisedCandlestickSeriesOwnOptions,
    type NormalisedColorType,
    type Selection,
    isGradientFill,
    plainFillColour,
} from 'ag-charts-core';
import type { NormalisedLineDash } from 'ag-charts-core';
import type { AgDrawingMode, CssColor } from 'ag-charts-types';

import { type OhlcNodeDatum, OhlcSeriesBase, type OhlcSeriesBaseTypes } from '../ohlc/ohlcSeriesBase';
import { CandlestickNode } from './candlestickNode';

/** Post-resolution style: colour refs are resolved to concrete colours before reaching the scene node. */
type NormalisedCandlestickStyle = Normalised<
    NonNullable<OhlcNodeDatum['style']>,
    never,
    FillStrokeMorph & {
        wick: Normalised<
            NonNullable<OhlcNodeDatum['style']>['wick'],
            never,
            { stroke?: CssColor } & NormalisedLineDash
        >;
    }
>;

/**
 * Consolidated type interface for CandlestickSeries.
 */
interface CandlestickSeriesTypes extends OhlcSeriesBaseTypes {
    readonly node: CandlestickNode<OhlcNodeDatum>;
    readonly options: NormalisedCandlestickSeriesOwnOptions;
}

export class CandlestickSeries extends OhlcSeriesBase<CandlestickSeriesTypes> {
    protected readonly itemStyleKeys = [
        'fill',
        'fillOpacity',
        'stroke',
        'strokeWidth',
        'strokeOpacity',
        'lineDash',
        'lineDashOffset',
        'cornerRadius',
        'wick',
    ] as const;

    static override readonly className = 'CandleStickSeries';
    static readonly type = 'candlestick' as const;

    protected override nodeFactory() {
        const node = new CandlestickNode<OhlcNodeDatum>();
        node.lineCap = 'butt';
        return node;
    }

    protected override updateDatumStyles({
        datumSelection,
        isHighlight,
    }: {
        datumSelection: Selection<OhlcNodeDatum, CandlestickSeriesTypes['node']>;
        isHighlight: boolean;
    }) {
        datumSelection.each((_, datum) => {
            datum.style = this.getItemStyle(datum.datumIndex, isHighlight, undefined, datum.itemType);
        });
    }

    protected override updateDatumNodes({
        datumSelection,
        isHighlight,
        drawingMode,
    }: {
        datumSelection: Selection<OhlcNodeDatum, CandlestickSeriesTypes['node']>;
        isHighlight: boolean;
        drawingMode: AgDrawingMode;
    }) {
        const { contextNodeData, options } = this;
        if (!contextNodeData) {
            return;
        }
        const highlightedDatum = this.ctx.highlightManager.getActiveHighlight();
        const { up, down } = options.item;
        const { shadow, glow } = options;

        const fillBBox = this.getShapeFillBBox();

        const series = this;
        datumSelection.each(function updateCandlestickNode(node, datum) {
            const { centerX, width, y, height, yOpen, yClose, crisp } = datum;
            const baseStyle = datum.isRising ? up : down;
            const highlightState = series.getHighlightState(highlightedDatum, isHighlight, datum.datumIndex);
            const style = (datum.style ??
                contextNodeData.styles[datum.itemType][highlightState]) as NormalisedCandlestickStyle;

            node.setStaticProperties(
                centerX,
                width,
                y,
                height,
                yOpen,
                yClose,
                crisp,
                series.resolveItemShadow(
                    shadow,
                    isHighlight,
                    datum.datumIndex,
                    highlightState,
                    undefined,
                    !isHighlight && series.isHoveredInPlace(datum.datumIndex, highlightState)
                        ? series.getItemStyle(datum.datumIndex, true, undefined, datum.itemType).shadow
                        : datum.style?.shadow
                ),
                series.resolveItemGlow(
                    glow,
                    isHighlight,
                    datum.datumIndex,
                    highlightState,
                    undefined,
                    datum.style?.glow
                )
            );

            node.setStyleProperties(style, fillBBox);

            const styleWick = style?.wick;
            node.setWickProperties(
                styleWick?.stroke,
                styleWick?.strokeWidth,
                styleWick?.strokeOpacity,
                styleWick?.lineDash,
                styleWick?.lineDashOffset
            );

            node.wickStrokeAlignment = baseStyle.wick?.strokeWidth ?? baseStyle.strokeWidth;
            node.drawingMode = drawingMode;
        });
    }

    private legendItemSymbol(): _ModuleSupport.LegendSymbolOptions {
        const legendColour = ({ fill, stroke }: { fill?: NormalisedColorType; stroke?: string }) =>
            plainFillColour(fill) ?? stroke;
        const { up, down } = this.options.item;

        const upColorStops = isGradientFill(up.fill)
            ? up.fill.colorStops!.map((c) =>
                  typeof c === 'string' ? c : { color: c.color, stop: c.stop == null ? undefined : c.stop * 0.5 }
              )
            : [
                  { color: legendColour(up), stop: 0 },
                  { color: legendColour(up), stop: 0.5 },
              ];

        const downColorStops = isGradientFill(down.fill)
            ? down.fill.colorStops!.map((c) =>
                  typeof c === 'string' ? c : { color: c.color, stop: c.stop == null ? undefined : c.stop * 0.5 }
              )
            : [{ color: legendColour(down), stop: 0.5 }];

        const fill: InternalAgGradientColor = {
            type: 'gradient',
            gradient: 'linear',
            rotation: 90,
            colorStops: [...upColorStops, ...downColorStops],
            reverse: false,
        };

        const stroke: InternalAgGradientColor = {
            type: 'gradient',
            gradient: 'linear',
            rotation: 90,
            colorStops: [
                { color: up.stroke, stop: 0 },
                { color: up.stroke, stop: 0.5 },
                { color: down.stroke, stop: 0.5 },
            ],
            reverse: false,
        };

        return {
            marker: {
                fill,
                fillOpacity: up.fillOpacity,
                stroke,
                strokeWidth: up.strokeWidth ?? 1,
                strokeOpacity: up.strokeOpacity ?? 1,
                lineDash: up.lineDash,
                lineDashOffset: up.lineDashOffset,
            },
        };
    }

    getLegendData(legendType: _ModuleSupport.ChartLegendType): _ModuleSupport.CategoryLegendDatum[] {
        const {
            id,
            data,
            visible,
            ctx: { legendManager },
        } = this;
        const { xKey, yName, showInLegend, legendItemName } = this.options;

        if (data == null || data.data.length === 0 || xKey == null || xKey === '' || legendType !== 'category') {
            return [];
        }

        return [
            {
                legendType: 'category',
                id,
                itemId: id,
                seriesId: id,
                enabled: visible && (legendManager?.getItemEnabled({ seriesId: id, itemId: id }) ?? true),
                label: {
                    text: legendItemName ?? yName ?? id,
                },
                symbol: this.legendItemSymbol(),
                legendItemName,
                hideInLegend: showInLegend === false,
            },
        ];
    }

    protected override hasItemStylers(): boolean {
        return this.isSelectionEnabled() || this.options.itemStyler != null;
    }
}
