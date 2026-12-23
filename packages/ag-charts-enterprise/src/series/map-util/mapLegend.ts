import { _ModuleSupport } from 'ag-charts-community';
import type { ColorScale, NormalisedColorScaleOptions } from 'ag-charts-core';

const { buildColorCategoryLegendData, buildGradientLegendDatum, colorScaleLegendFormatterContext } = _ModuleSupport;

type MapLegendSeries = Parameters<typeof colorScaleLegendFormatterContext>[0] & {
    readonly id: string;
    readonly visible: boolean;
    readonly options: {
        colorKey?: string;
        colorScale: NormalisedColorScaleOptions;
        legendItemName?: string;
        showInLegend?: boolean;
        title?: string;
    };
};

export function mapLegendData(
    series: MapLegendSeries,
    legendType: _ModuleSupport.ChartLegendType,
    colorScale: ColorScale,
    idLabel: string,
    symbol: _ModuleSupport.LegendSymbolOptions
): _ModuleSupport.CategoryLegendDatum[] | _ModuleSupport.GradientLegendDatum[] {
    const { id: seriesId, visible } = series;
    const { title, legendItemName, colorKey, colorScale: colorScaleProps, showInLegend } = series.options;
    const { fills, mode } = colorScaleProps;
    const hasColorScale = fills.length > 0;

    if (legendType === 'gradient' && colorKey != null && hasColorScale) {
        return [buildGradientLegendDatum(colorScale, fills, seriesId, visible, series.getFormatterContext('color'))];
    } else if (legendType === 'category') {
        if (mode === 'discrete' && hasColorScale) {
            const formatterContext = colorScaleLegendFormatterContext(series);
            return buildColorCategoryLegendData(colorScale, fills, seriesId, visible, formatterContext);
        }
        return [
            {
                legendType: 'category',
                id: seriesId,
                itemId: seriesId,
                seriesId,
                enabled: visible,
                label: { text: legendItemName ?? title ?? idLabel },
                symbol,
                legendItemName,
                hideInLegend: showInLegend === false,
            },
        ];
    } else {
        return [];
    }
}
