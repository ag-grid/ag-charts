import type { AgNumericValue } from './chart/dataValues';
import type { WithThemeParams } from './chart/operationOptions';
import type { AgChartTheme, AgChartThemeName, AgChartThemePalette, AgPaletteColors } from './chart/themeOptions';
import type { AgChartThemeParams } from './chart/themeParamsOptions';
import type {
    AgChartInstance,
    AgChartInstanceOptions,
    AgChartOptions,
    AgSparklineOptions,
} from './chartBuilderOptions';

// Contract between AG Charts and other AG products (AG Grid, AG Studio). Undocumented but load-bearing:
// changing a shape here needs a matching change in those products, and the contract tests must pass.

export interface IntegratedModule {
    VERSION: string;
    themes: AgThemeCatalogue;
    /** A read view of a chart created through this module. */
    inspect(chart: AgChartInstance<AgChartInstanceOptions<unknown, unknown>>): AgIntegratedChartView;
    create(
        options: AgChartInstanceOptions<unknown, unknown>
    ): AgChartInstance<AgChartInstanceOptions<unknown, unknown>>;
    createSparkline(
        options: AgSparklineOptions<unknown, unknown>
    ): AgChartInstance<AgSparklineOptions<unknown, unknown>>;
    setup(): void;
    setGridContext?(gridContext: boolean): void;
    setLicenseKey?(licenseKey: string): void;
    isEnterprise: boolean;
}

/** A custom theme whose `baseTheme` may itself be a custom theme. */
export interface AgIntegratedTheme extends Omit<AgChartTheme<unknown, unknown>, 'baseTheme'> {
    baseTheme?: AgChartThemeName | AgIntegratedTheme;
}

export interface AgThemeCatalogue {
    /** Every stock theme name. */
    readonly names: readonly AgChartThemeName[];
    /** A stock theme name or a custom theme, as frozen plain data. */
    get(theme?: AgChartThemeName | AgIntegratedTheme): AgThemeData;
}

export type AgThemeDataPalette = Required<AgChartThemePalette> & {
    altUp: AgPaletteColors;
    altDown: AgPaletteColors;
    altNeutral: AgPaletteColors;
};

export interface AgThemeData {
    /** The stock theme the input ultimately extends. */
    readonly baseTheme: AgChartThemeName;
    readonly isDark: boolean;
    readonly palette: Readonly<AgThemeDataPalette>;
    /** Public params only, as declared: operations such as `$ref` and `$mix` are left unresolved. */
    readonly params: Readonly<WithThemeParams<AgChartThemeParams>>;
    /** Theme defaults per series type, as declared: operations are left unresolved. */
    readonly seriesDefaults: Readonly<Record<string, unknown>>;
}

export type AgIntegratedAxisDirection = 'x' | 'y' | 'angle' | 'radius';

export interface AgIntegratedAxis {
    type: string;
    direction: AgIntegratedAxisDirection;
}

export interface AgIntegratedSeries {
    id: string;
    type: string;
    /** Histogram series only: the domain of each bin the chart calculated. */
    calculatedBins?: [AgNumericValue, AgNumericValue][];
}

export interface AgIntegratedLegendItem {
    seriesId: string;
    itemId?: string | number;
    /** The series' own marker style, before the legend's `item.marker` options apply. */
    marker: { strokeWidth?: number };
}

export interface AgIntegratedChartView {
    /** Options as of the last completed update, with theme and defaults applied. Excludes data. */
    getResolvedOptions(): AgChartOptions<unknown, unknown>;
    getAxes(): AgIntegratedAxis[];
    getSeries(): AgIntegratedSeries[];
    /** Empty when the legend module is not loaded. */
    getLegendItems(): AgIntegratedLegendItem[];
    getImageDataURLSync(fileFormat?: string): string;
    setPointerEventsEnabled(enabled: boolean): void;
}
