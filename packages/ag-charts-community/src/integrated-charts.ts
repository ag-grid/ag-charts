import { deepClone, isObject } from 'ag-charts-core';
import type {
    AgChartInstance,
    AgChartThemeName,
    AgIntegratedChartView,
    AgIntegratedSeries,
    AgIntegratedTheme,
    AgNumericValue,
    AgThemeCatalogue,
    AgThemeData,
} from 'ag-charts-types';

import type { Chart } from './chart/chart';
import { AgChartInstanceProxy } from './chart/chartProxy';
import { getChartTheme, themes as stockThemes } from './chart/mapping/themes';
import { ChartTheme } from './chart/themes/chartTheme';
import { ChartOptions } from './module/optionsModule';

let publicParamNames: string[] | undefined;
const themeDataCache = new WeakMap<ChartTheme, AgThemeData>();

function stockBaseTheme(theme: unknown): AgChartThemeName {
    let current = theme;
    while (isObject(current)) {
        current = (current as AgIntegratedTheme).baseTheme;
    }
    return typeof current === 'string' && current in stockThemes ? (current as AgChartThemeName) : 'ag-default';
}

// Unlike `deepFreeze`, also freezes arrays: the input is a private clone, never user data.
function freezeAll<T>(value: T): T {
    if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
        Object.freeze(value);
        for (const child of Object.values(value)) {
            freezeAll(child);
        }
    }
    return value;
}

function toThemeData(theme: ChartTheme, baseTheme: AgChartThemeName): AgThemeData {
    publicParamNames ??= Object.keys(ChartTheme.getDefaultPublicParameters());
    const params = theme.params as Record<string, unknown>;
    const { fills, strokes, markerShapes, lineDashes, colorScaleFills, up, down, neutral, altUp, altDown, altNeutral } =
        theme.palette;
    return freezeAll(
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

// Initialised inside the literal, so bundlers drop the stock themes when Integrated Charts is unused.
export const integratedThemes: AgThemeCatalogue = {
    names: Object.freeze(Object.keys(stockThemes)) as readonly AgChartThemeName[],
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

interface ChartWithSeries {
    series?: object[];
    navigator?: { miniChart?: ChartWithSeries };
}

function withoutSeriesData<T extends ChartWithSeries>(options: T): T {
    const { series, navigator } = options;
    const miniChart = navigator?.miniChart;
    return {
        ...withoutData(options),
        ...(series && { series: series.map(withoutData) }),
        ...(miniChart && { navigator: { ...navigator, miniChart: withoutSeriesData(miniChart) } }),
    };
}

function hasCalculatedBins(
    series: object
): series is { calculatedBins: { domain: [AgNumericValue, AgNumericValue] }[] } {
    return Array.isArray((series as { calculatedBins?: unknown }).calculatedBins);
}

export function inspectChart(instance: AgChartInstance): AgIntegratedChartView {
    return {
        getResolvedOptions() {
            const resolved = withoutSeriesData(getChart(instance).chartOptions.processedOptions);
            return deepClone(resolved, { ...ChartOptions.OPTIONS_CLONE_OPTS_SLOW, seen: [] });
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
            return legendData
                .filter(({ hideInLegend }) => !hideInLegend)
                .map(({ seriesId, itemId, symbol }) => ({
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
