import { deepClone, deepFreeze, isObject } from 'ag-charts-core';
import type {
    AgChartInstance,
    AgChartTheme,
    AgChartThemeName,
    AgIntegratedChartView,
    AgIntegratedSeries,
    AgNumericValue,
    AgThemeCatalogue,
    AgThemeData,
} from 'ag-charts-types';

import type { Chart } from './chart/chart';
import { AgChartInstanceProxy } from './chart/chartProxy';
import { getChartTheme, themes as stockThemes } from './chart/mapping/themes';
import { ChartTheme } from './chart/themes/chartTheme';

const STOCK_THEME_NAMES = Object.freeze(Object.keys(stockThemes)) as readonly AgChartThemeName[];

let publicParamNames: string[] | undefined;
const themeDataCache = new WeakMap<ChartTheme, AgThemeData>();

function stockBaseTheme(theme: unknown): AgChartThemeName {
    let current = theme;
    while (isObject(current)) {
        current = (current as AgChartTheme).baseTheme;
    }
    return typeof current === 'string' && current in stockThemes ? (current as AgChartThemeName) : 'ag-default';
}

function toThemeData(theme: ChartTheme, baseTheme: AgChartThemeName): AgThemeData {
    publicParamNames ??= Object.keys(ChartTheme.getDefaultPublicParameters());
    const params = theme.params as Record<string, unknown>;
    const { fills, strokes, markerShapes, lineDashes, colorScaleFills, up, down, neutral, altUp, altDown, altNeutral } =
        theme.palette;
    return deepFreeze(
        deepClone({
            baseTheme,
            isDark: theme.isDark,
            palette: {
                fills,
                strokes,
                markerShapes,
                lineDashes,
                colorScaleFills,
                up,
                down,
                neutral,
                altUp,
                altDown,
                altNeutral,
            },
            params: Object.fromEntries(publicParamNames.map((name) => [name, params[name]])),
            seriesDefaults: theme.config,
        })
    );
}

// Plain objects rather than `export * as` namespaces, so bundlers drop them when Integrated Charts is unused.
export const integratedThemes: AgThemeCatalogue = {
    names: STOCK_THEME_NAMES,
    get(theme) {
        const chartTheme = getChartTheme(theme);
        let data = themeDataCache.get(chartTheme);
        if (data == null) {
            data = toThemeData(chartTheme, stockBaseTheme(theme));
            themeDataCache.set(chartTheme, data);
        }
        return data;
    },
};

function getChart(instance: AgChartInstance): Chart {
    const chart = instance instanceof AgChartInstanceProxy ? instance.chart : undefined;
    if (chart == null) {
        throw new Error('AG Charts - chart was destroyed or not created by AG Charts.');
    }
    return chart;
}

function withoutData<T extends object>(options: T): T {
    const { data: _data, ...rest } = options as T & { data?: unknown };
    return rest as T;
}

function hasCalculatedBins(
    series: object
): series is { calculatedBins: { domain: [AgNumericValue, AgNumericValue] }[] } {
    return Array.isArray((series as { calculatedBins?: unknown }).calculatedBins);
}

export function inspectChart(instance: AgChartInstance): AgIntegratedChartView {
    return {
        getResolvedOptions() {
            const { series, ...options }: { series?: object[] } = withoutData(
                getChart(instance).chartOptions.processedOptions
            );
            const resolved = series == null ? options : { ...options, series: series.map(withoutData) };
            return deepClone(resolved);
        },
        getAxes() {
            return Array.from(getChart(instance).axes, (axis) => ({
                type: axis.type,
                direction: axis.direction,
            }));
        },
        getSeries() {
            return getChart(instance).series.map((series) => {
                const result: AgIntegratedSeries = { id: series.id, type: series.type };
                if (hasCalculatedBins(series)) {
                    result.calculatedBins = series.calculatedBins.map(({ domain: [start, end] }) => [start, end]);
                }
                return result;
            });
        },
        getLegendItems() {
            const legendData = getChart(instance).ctx.legendManager?.getData() ?? [];
            return legendData.map(({ seriesId, itemId, symbol }) => ({
                seriesId,
                itemId,
                marker: { strokeWidth: symbol.marker.strokeWidth },
            }));
        },
        getImageDataURLSync(fileFormat) {
            return getChart(instance).getCanvasDataURL(fileFormat);
        },
        setPointerEventsEnabled(enabled) {
            getChart(instance).ctx.domManager.setPointerEventsEnabled(enabled);
        },
    };
}
