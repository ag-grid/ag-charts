import { _ModuleSupport } from 'ag-charts-community';
import type {
    FillStrokeMorph,
    Normalised,
    NormalisedLineDash,
    NormalisedOhlcSeriesOwnOptions,
    Selection,
    ShapeColor,
} from 'ag-charts-core';
import { SOLID_STROKE_STYLE } from 'ag-charts-core';

import { OhlcNode } from './ohlcNode';
import { type OhlcNodeDatum, OhlcSeriesBase, type OhlcSeriesBaseTypes } from './ohlcSeriesBase';

/** Post-resolution style: colour refs are resolved to concrete colours before reaching the scene node. */
type NormalisedOhlcStyle = Normalised<NonNullable<OhlcNodeDatum['style']>, never, FillStrokeMorph & NormalisedLineDash>;

/**
 * Consolidated type interface for OhlcSeries.
 */
interface OhlcSeriesTypes extends OhlcSeriesBaseTypes {
    readonly node: OhlcNode<OhlcNodeDatum>;
    readonly options: NormalisedOhlcSeriesOwnOptions;
}

export class OhlcSeries extends OhlcSeriesBase<OhlcSeriesTypes> {
    protected readonly itemStyleKeys = [
        'stroke',
        'strokeWidth',
        'strokeOpacity',
        'lineDash',
        'lineDashOffset',
    ] as const;

    static override readonly className = 'OhlcSeries';
    static readonly type = 'ohlc' as const;

    protected override nodeFactory() {
        const node = new OhlcNode<OhlcNodeDatum>();
        node.lineCap = 'square';
        return node;
    }

    protected override updateDatumStyles({
        datumSelection,
        isHighlight,
    }: {
        datumSelection: Selection<OhlcNodeDatum, OhlcSeriesTypes['node']>;
        isHighlight: boolean;
    }) {
        datumSelection.each((_, datum) => {
            datum.style = this.getItemStyle(datum.datumIndex, isHighlight, undefined, datum.itemType);
        });
    }

    protected override hidesHoveredInPlaceCopy(): boolean {
        return this.isHighlightEnabled() && this.getChartHighlightDrawingMode() === 'cutout';
    }

    protected override updateDatumNodes({
        datumSelection,
        isHighlight,
    }: {
        datumSelection: Selection<OhlcNodeDatum, OhlcSeriesTypes['node']>;
        isHighlight: boolean;
    }) {
        const { contextNodeData, options } = this;
        if (!contextNodeData) {
            return;
        }
        const highlightedDatum = this.ctx.highlightManager.getActiveHighlight();
        const { up, down } = options.item;
        const { shadow, glow } = options;
        const hidesHoveredInPlace = !isHighlight && this.hidesHoveredInPlaceCopy();

        const series = this;
        datumSelection.each(function updateOhlcNode(node, datum) {
            const { centerX, width, y, height, yOpen, yClose, crisp } = datum;
            const baseStyle = datum.isRising ? up : down;
            const highlightState = series.getHighlightState(highlightedDatum, isHighlight, datum.datumIndex);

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

            const style = (datum.style ??
                contextNodeData.styles[datum.itemType][highlightState]) as NormalisedOhlcStyle;

            node.setStyleProperties(style);
            // The highlight copy paints the hovered item; its in-place copy still casts the item's shadow.
            node.glowOnly = hidesHoveredInPlace && series.isHoveredInPlace(datum.datumIndex, highlightState);

            node.strokeAlignment = baseStyle.strokeWidth;
        });
    }

    getLegendData(legendType: _ModuleSupport.ChartLegendType): _ModuleSupport.CategoryLegendDatum[] {
        const {
            id,
            data,
            ctx: { legendManager },
            visible,
        } = this;
        const {
            xKey,
            yName,
            item: { up, down },
            showInLegend,
            legendItemName,
        } = this.options;

        if (data == null || data.data.length === 0 || xKey == null || xKey === '' || legendType !== 'category') {
            return [];
        }

        const fill: ShapeColor = {
            type: 'gradient',
            gradient: 'linear',
            colorSpace: 'rgb',
            colorStops: [
                { color: up.stroke, stop: 0 },
                { color: up.stroke, stop: 0.5 },
                { color: down.stroke, stop: 0.5 },
            ],
            rotation: 90,
        };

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
                symbol: {
                    marker: {
                        fill: fill,
                        fillOpacity: up.strokeOpacity,
                        stroke: undefined,
                        strokeWidth: 0,
                        ...SOLID_STROKE_STYLE,
                    },
                },
                legendItemName,
                hideInLegend: showInLegend === false,
            },
        ];
    }

    protected override hasItemStylers(): boolean {
        return this.isSelectionEnabled() || this.options.itemStyler != null;
    }
}
