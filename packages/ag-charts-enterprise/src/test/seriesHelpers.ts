import { _ModuleSupport } from 'ag-charts-community';

export type PresetType = 'price-volume' | 'quadrant';

interface ResolvedChartOptions {
    processedOptions: Record<string, any>;
    annotationThemes: Record<string, any>;
}

/** The chart options as the options pipeline resolves them, optionally through a preset. */
export function resolveChartOptions(options: object, presetType?: PresetType): ResolvedChartOptions {
    return new _ModuleSupport.ChartOptions(options, {}, {}, {}, { presetType });
}

/** The series options as the options pipeline resolves them, with the theme and module defaults applied. */
export function resolveSeries(series: object, theme?: object): Record<string, any> {
    const options = { series: [series], ...(theme == null ? {} : { theme }) };
    return resolveChartOptions(options).processedOptions.series[0];
}

/** Label collision options letting labels spill past the series area, for fixtures with points on its edges. */
export const overflowSeriesArea = { collideWith: { seriesArea: true } };
