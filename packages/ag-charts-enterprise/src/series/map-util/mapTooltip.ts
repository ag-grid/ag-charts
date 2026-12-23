import type { _ModuleSupport } from 'ag-charts-community';
import {
    type ColorScale,
    type NormalisedColorScaleOptions,
    findDiscreteColorBinLabel,
    formatValue,
} from 'ag-charts-core';

type MapTooltipSeries = Pick<
    _ModuleSupport.Series<any, any, any>,
    'id' | 'ctx' | 'callWithContext' | 'getFormatterContext'
> & {
    readonly options: {
        idKey?: string;
        labelKey?: string;
        labelName?: string;
        sizeKey?: string;
        sizeName?: string;
        colorKey?: string;
        colorName?: string;
        legendItemName?: string;
        label: { enabled?: boolean };
        colorScale: NormalisedColorScaleOptions;
    };
};

interface MapTooltipDatum {
    datum: unknown;
    datumIndex: number;
    sizeValue?: number;
    colorValue: number | undefined;
}

export function mapTooltipRows(
    series: MapTooltipSeries,
    dataModel: _ModuleSupport.DataModel<any, any, any>,
    processedData: _ModuleSupport.ProcessedData<any>,
    colorScale: ColorScale,
    keyName: (key: string) => string,
    { datum, datumIndex, sizeValue, colorValue }: MapTooltipDatum
): _ModuleSupport.TooltipContentDataRow[] {
    const { id: seriesId, options } = series;
    const { formatManager } = series.ctx;
    const { idKey, labelKey, labelName, sizeKey, sizeName, colorKey, colorName, legendItemName } = options;
    const callWithContext = series.callWithContext.bind(series);
    const rows: _ModuleSupport.TooltipContentDataRow[] = [];

    const formatNumber = (property: 'size' | 'color', key: string, value: number) =>
        formatManager.format(callWithContext, {
            type: 'number',
            value,
            datum,
            seriesId,
            legendItemName,
            key,
            source: 'tooltip',
            property,
            domain: dataModel.getDomain(series, `${property}Value`, 'value', processedData).domain,
            boundSeries: series.getFormatterContext(property),
            fractionDigits: undefined,
            visibleDomain: undefined,
        });

    if (options.label.enabled && labelKey != null && labelKey !== idKey) {
        const value = dataModel.resolveColumnById<string>(series, 'labelValue', processedData, 'object')[datumIndex];
        const content = formatManager.format(callWithContext, {
            type: 'category',
            value,
            datum,
            seriesId,
            legendItemName,
            key: labelKey,
            source: 'tooltip',
            property: 'label',
            domain: [],
            boundSeries: series.getFormatterContext('label'),
        });
        rows.push({ label: labelName, fallbackLabel: keyName(labelKey), value: content ?? value });
    }
    if (sizeKey != null && sizeValue != null) {
        const content = formatNumber('size', sizeKey, sizeValue);
        rows.push({ label: sizeName, fallbackLabel: keyName(sizeKey), value: content ?? String(sizeValue) });
    }
    if (colorKey != null && colorValue != null) {
        const content = formatNumber('color', colorKey, colorValue);
        const binLabel = findDiscreteColorBinLabel(colorScale, options.colorScale.fills, colorValue, formatValue);
        rows.push({
            label: colorName,
            fallbackLabel: keyName(colorKey),
            value: content ?? binLabel ?? String(colorValue),
        });
    }
    return rows;
}
