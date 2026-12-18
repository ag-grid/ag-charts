import type {
    AgChartThemeName,
    DatumDefault,
    ExtensibleSeriesTheme,
    ExtensibleTheme,
    SeriesDefaultAxes,
    SeriesPredictAxis,
    SeriesType,
} from 'ag-charts-types';

import type { ChartTypeEnv, ChartTypeHost, ChartTypeInstance } from '../chart/chartTypeContract';
import type { AxisID } from '../identity/idBranding';
import type { Logger } from '../logging/logger';
import type { Normalised } from '../options/normalised/normalise';
import type { OptionsDefs, ValidateParams, ValidationResult } from '../options/validation';
import type { ScaleType } from '../types/scales';
import type { Point } from '../types/scene';
import type { DynamicContext } from './dynamicContext';
import type { OptionsContribution } from './optionsContribution';

export enum ModuleType {
    Chart = 'chart',
    Axis = 'axis',
    Series = 'series',
    Plugin = 'plugin',
    AxisPlugin = 'axis:plugin',
    SeriesPlugin = 'series:plugin',
    Preset = 'preset',
}

export type ModuleTypeSwitch<TModule extends ModuleType, TOptions = any> = TModule extends ModuleType.Chart
    ? ChartModuleDefinition<TOptions>
    : TModule extends ModuleType.Axis
      ? AxisModuleDefinition<TOptions>
      : TModule extends ModuleType.Series
        ? SeriesModuleDefinition<TOptions>
        : TModule extends ModuleType.Preset
          ? PresetModuleDefinition<TOptions>
          : TModule extends ModuleType.Plugin
            ? PluginModuleDefinition<TOptions>
            : TModule extends ModuleType.AxisPlugin
              ? AxisPluginModuleDefinition<TOptions>
              : TModule extends ModuleType.SeriesPlugin
                ? SeriesPluginModuleDefinition<TOptions>
                : never;

/** Chart-context services keyed by registry name, each built on its first read. */
export type ModuleServices<TRegistry> = {
    readonly [K in keyof TRegistry]?: (ctx: DynamicContext<TRegistry>) => TRegistry[K];
};

export interface ModuleInstance {
    destroy?(this: void): void;
}

export interface SeriesModuleInstance extends ModuleInstance {}

export interface PluginModuleInstance extends ModuleInstance {
    enabled?: boolean;
    processData?(dataController: any): Promise<void> | void;
}

export type PickNodeDatumResult = { unsafeDatum: any; distanceSquared: number } | undefined;
// export type PickNodeDatumResult = { datum: SeriesNodeDatum; distanceSquared: number } | undefined;

export interface PropertyDefinitionOpts {
    isContinuousX: boolean;
    isContinuousY: boolean;
    xScaleType?: ScaleType;
    yScaleType?: ScaleType;
}

export interface AxisPluginModuleInstance extends ModuleInstance {
    applyOptions(this: void, options: any): void;
    /**
     * Generic axis-lifecycle hooks. Each is optional and called from the corresponding axis phase;
     * plugins read whatever live state they need from {@link AxisContext} when invoked. The names
     * are prefixed `onAxis*` so that plugins implementing them are not forced to give up unrelated
     * private `update` / `layout` helpers (e.g. chart-level `layout:complete` listeners).
     */
    onAxisUpdate?(this: void): void;
    onAxisLayout?(this: void): void;
    onScaleChange?(this: void): void;
    onGridChange?(this: void): void;
    /** Raises `padding` to the space the plugin needs outside the series area, by chart side. */
    collectChartPadding?(this: void, padding: ChartSidePadding): void;
}

export type ChartSidePadding = Partial<Record<'top' | 'right' | 'bottom' | 'left', number>>;

export interface SeriesPluginModuleInstance extends ModuleInstance {
    applyOptions(this: void, options: any, diff?: any): void;
    pickNodeExact(point: Point): PickNodeDatumResult;
    pickNodeNearest(point: Point): PickNodeDatumResult;
    pickNodeMainAxisFirst(point: Point, majorDirection: any /* ChartAxisDirection */): PickNodeDatumResult | undefined;
    getPropertyDefinitions(opts: PropertyDefinitionOpts): any[] /* PropertyDefinition<unknown>[] */;
    getDomain(direction: any /* ChartAxisDirection */): any[];
    getTooltipParams(): object;
    /** Writes the plugin's geometry onto a node datum while the series builds it, ahead of its label anchor. */
    updateNodeDatum?(datum: unknown): void;
}

export interface ModuleDefinition<
    TModule extends ModuleType = ModuleType,
    TOptions = any,
    TInstance extends ModuleInstance = ModuleInstance,
> {
    readonly type: `${TModule}` | TModule;
    readonly name: string;
    readonly version: string;
    readonly enterprise?: boolean;
    readonly dependencies?: ModuleDefinition[];
    readonly placeholder?: boolean;
    /** Leaves an axis module's name out of the axis types and theme keys that validation warnings list or suggest. */
    readonly undocumented?: boolean;
    /** The one chart type an axis or series module belongs to. */
    readonly chartType?: string;
    /** The chart types the module applies to; none declared applies to all. */
    readonly chartTypes?: readonly string[];
    /**
     * Option locations this module owns. Omit to derive the single location the module type implies
     * from `options` and `themeTemplate` (see `contributionsOf`); declare it to own options anywhere
     * else in the tree. A module with neither owns nothing.
     */
    readonly contributes?: readonly OptionsContribution[];
    /**
     * Services this module provides on the chart context of every chart type it applies to. Several
     * modules may provide the same name; the first by module name wins, so they must be interchangeable.
     */
    readonly services?: ModuleServices<any>;

    options?: OptionsDefs<TOptions>; // options definitions validation
    themeOptions?: OptionsDefs<any>; // theme overrides validation where it differs from `options`
    themeTemplate?: ExtensibleSeriesTheme<any>; // module's default theme template
    style?: string; // css string to inject into a style element

    // Lifecycle:
    register?(this: void, ctx: DynamicContext<any>): void;
    create(this: void, ...args: any[]): TInstance;
    validate?(
        this: void,
        options: unknown,
        optionsDefs: OptionsDefs<TOptions>,
        path: string,
        params: ValidateParams
    ): ValidationResult<TOptions>;
}

/** `E` is the chart-side env the module's chart type is written against; the registry, which doesn't know it, leaves it `any`. */
export interface ChartModuleDefinition<TOptions, E extends ChartTypeEnv = any> extends ModuleDefinition<
    ModuleType.Chart,
    TOptions,
    ChartTypeInstance<E>
> {
    options: OptionsDefs<TOptions>;
    /** The chart-level theme overrides for series of this chart type. */
    themeOptions: OptionsDefs<any>;
    /** The default axes of a chart of this type, unless its lead series module declares its own. */
    defaultAxes?: NonNullable<SeriesDefaultAxes<SeriesType>>;

    create(this: void, host: ChartTypeHost<E>): ChartTypeInstance<E>;
}

export interface PresetModuleDefinition<TOptions> extends ModuleDefinition<
    ModuleType.Preset,
    TOptions,
    ModuleInstance
> {
    options: OptionsDefs<TOptions>;
    baseTheme?: AgChartThemeName;
    themeTemplate?: ExtensibleTheme;
    /** The public entry point the preset is reached through, named in the missing-module warning. */
    readonly apiName?: string;
    /** The preset's option defs embed its series defs, so the series it creates need not repeat their advisories. */
    readonly reportsSeriesAdvisories?: boolean;

    // Remove these keys from the series theme template and the built-in theme's own overrides, but not the user's, to
    // treat them as `undefined` with priority over the series theme.
    removeThemeSeriesKeys?: string[];

    create(this: void, options: unknown, ...args: any[]): any;
    // Used only by sparklines, types should be normalised to support generic cases
    processData?(
        this: void,
        data: unknown
    ): { data?: unknown[]; series?: Array<{ xKey: string; yKey: string }>; datumKey?: string };

    // Preset-specific root-level delta keys applicable on the fast path; declaring them here rather than
    // in the community allow-list keeps the fast-path gate free of preset knowledge.
    fastUpdateKeys?: ReadonlySet<string>;
    // Maps a fast-path delta's preset-owned root keys (see {@link fastUpdateKeys}) onto the
    // internal options shape `create` would produce, so the generic merge can apply it directly.
    processFastUpdate?(this: void, delta: Record<string, unknown>): Record<string, unknown>;
    // Maps the chart's data to the rows its series read. The options are as of the last slow options setup,
    // so it mustn't read keys the fast path applies.
    transformSeriesData?(this: void, data: unknown[], options: Omit<TOptions, 'data'>, logger: Logger): unknown[];
}

export interface AxisModuleDefinition<
    TOptions,
    TInstance extends ModuleInstance = ModuleInstance,
> extends ModuleDefinition<ModuleType.Axis, TOptions, TInstance> {
    readonly chartType: string;

    options: OptionsDefs<TOptions>;
    /** The theme overrides keyed by this axis type under `axes`. */
    themeOptions: OptionsDefs<any>;

    create(this: void, ctx: DynamicContext<any>, id: AxisID, options: AxisCreateOptions<TOptions>): TInstance;
}

/** The post-theme-merge options shape passed to {@link AxisModuleDefinition.create}. */
export type AxisCreateOptions<TOptions> = Normalised<TOptions>;

type SeriesThemeTemplate<TOptions> = TOptions extends { type: infer S extends SeriesType }
    ? ExtensibleSeriesTheme<S>
    : ExtensibleSeriesTheme<any>;

export interface SeriesModuleDefinition<TOptions> extends ModuleDefinition<
    ModuleType.Series,
    TOptions,
    SeriesModuleInstance
> {
    readonly chartType: string;

    themeTemplate?: SeriesThemeTemplate<TOptions>;

    readonly groupable?: boolean;
    readonly stackable?: boolean;
    readonly stackedByDefault?: boolean;
    readonly solo?: boolean;

    predictAxis?: (
        direction: any,
        datum: DatumDefault,
        seriesOptions: any,
        suppressFieldDotNotation: boolean
    ) => SeriesPredictAxis<SeriesType> | undefined;
    defaultAxes?: NonNullable<SeriesDefaultAxes<SeriesType>>;
    axisKeys?: Partial<Record<string /* ChartAxisDirection */, string>>;
    axisKeysFlipped?: Partial<Record<string /* ChartAxisDirection */, string>>;
    matchingKeys?: string[];

    options: OptionsDefs<TOptions>;
    /** The theme overrides under the series type's `series` key, or at its root for a preset-shaped entry. */
    themeOptions: OptionsDefs<any>;
}

export interface PluginModuleDefinition<TOptions, TRegistry = unknown> extends ModuleDefinition<
    ModuleType.Plugin,
    TOptions
> {
    readonly services?: ModuleServices<TRegistry>;

    register?(this: void, ctx: DynamicContext<TRegistry>): void;
}

export interface AxisPluginModuleDefinition<TOptions> extends ModuleDefinition<
    ModuleType.AxisPlugin,
    TOptions,
    AxisPluginModuleInstance
> {
    readonly axisTypes?: string[];
    readonly optionsKey?: string;
}

export interface SeriesPluginModuleDefinition<TOptions> extends ModuleDefinition<
    ModuleType.SeriesPlugin,
    TOptions,
    SeriesPluginModuleInstance
> {
    readonly seriesTypes?: string[];
}
