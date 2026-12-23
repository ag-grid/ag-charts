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

/** Chart options with one series of each type over the same two points. */
export const chartOf = (...types: string[]) => ({
    data: [
        { x: -1, y: -1 },
        { x: 1, y: 1 },
    ],
    series: types.map((type) => ({ type, xKey: 'x', yKey: 'y' })),
});

/** Label collision options letting labels spill past the series area, for fixtures with points on its edges. */
export const overflowSeriesArea = { collideWith: { seriesArea: true } };
