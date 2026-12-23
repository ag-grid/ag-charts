import { _ModuleSupport } from 'ag-charts-community';
import type { PlacedLabel, PointLabelDatum, Selection, Text } from 'ag-charts-core';

const { getLabelStyles } = _ModuleSupport;

type LabelStyleArgs<TParams> = Parameters<typeof getLabelStyles<TParams>>;
type MapLabelSeries = LabelStyleArgs<unknown>[0] & Pick<_ModuleSupport.Series<any, any, any>, 'getHighlightStyle'>;

export function updateMapPlacedLabelNodes<TParams, D extends PointLabelDatum & { datumIndex: number }>(
    series: MapLabelSeries,
    labelSelection: Selection<PlacedLabel<D>, Text<PlacedLabel<D>>>,
    params: TParams,
    labelOptions: LabelStyleArgs<TParams>[3],
    isHighlight: boolean,
    activeHighlight: LabelStyleArgs<TParams>[5]
) {
    labelSelection.each((label, placedLabel) => {
        const { x, y, width, height, text, datum } = placedLabel;
        const style = getLabelStyles(series, undefined, params, labelOptions, isHighlight, activeHighlight);
        if (!style.enabled) {
            label.visible = false;
            return;
        }
        const { color: fill, fontStyle, fontWeight, fontSize, fontFamily, lineHeight } = style;
        label.visible = true;
        label.x = x + width / 2;
        label.y = y + height / 2;
        label.text = text;
        label.fill = fill;
        label.fontStyle = fontStyle;
        label.fontWeight = fontWeight;
        label.fontSize = fontSize;
        label.fontFamily = fontFamily;
        label.lineHeight = lineHeight;
        label.textAlign = 'center';
        label.textBaseline = 'middle';
        label.fillOpacity = series.getHighlightStyle(isHighlight, datum?.datumIndex).opacity ?? 1;
        label.setBoxing(style);
    });
}
