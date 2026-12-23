import type { ChartType } from 'ag-charts-core';
import {
    BASE_FONT_SIZE,
    Color,
    type ContributionHost,
    FONT_SIZE_RATIO,
    ModuleRegistry,
    type ModuleScope,
    ModuleType,
    type OptionsContribution,
    type PlainObject,
    contributionMatchesAxisType,
    contributionMatchesChartType,
    contributionMatchesSeriesType,
    createScopedCache,
    deepClone,
    deepFreeze,
    getSequentialColors,
    groupBy,
    isSolidFill,
    mergeDefaults,
    mergeDefaultsShallowOperations,
    nestAtOptionsPath,
    solidFillColour,
    themeBorderColor,
    without,
} from 'ag-charts-core';
import type {
    AgChartAllThemeParams,
    AgChartPrivateThemeParams,
    AgChartTheme,
    AgChartThemeOptions,
    AgChartThemeOverrides,
    AgChartThemePalette,
    AgChartThemeParams,
    AgPaletteColors,
    AgPresetOverrides,
    AgThemeOverrides,
    CssColor,
    WithThemeParams,
} from 'ag-charts-types';

import { type PaletteType, paletteType } from '../../module/coreModulesTypes';
import { mergeThemeValues } from '../../module/optionsGraphOperations';
import { DEFAULT_FILLS, DEFAULT_STROKES, type DefaultColors } from './defaultColors';

// If this changes, update plugins/ag-charts-generate-chart-thumbnail/src/executors/generate/generator/constants.ts
const DEFAULT_BACKGROUND_FILL = '#ffffff';

const PRESET_OVERRIDES_TYPES: Record<keyof AgPresetOverrides, true> = {
    'radial-gauge': true,
    'linear-gauge': true,
};

export function isPresetOverridesType(type: string): type is keyof AgPresetOverrides {
    return PRESET_OVERRIDES_TYPES[type as keyof AgPresetOverrides] === true;
}

/** `typeTheme` without the series keys that a preset treats as theme defaults (`removeThemeSeriesKeys`). */
function withoutSeriesKeys<T extends { series?: object }>(typeTheme: T, keys: readonly string[]): T {
    return typeTheme.series == null ? typeTheme : { ...typeTheme, series: without(typeTheme.series, keys) };
}

/**
 * The frozen per-series-type defaults a `ChartTheme` bakes into `config` depend on the theme class, the
 * preset and the module registry — never on the instance's own overrides, palette or params. Building them
 * means merging every series, axis and plugin theme template, then deep-cloning and deep-freezing the result,
 * which dominated the cost of `new ChartTheme(...)` for every distinct theme-options object (each one misses
 * the identity-keyed cache in `mapping/themes.ts`). They are built once per class and preset per module scope
 * and shared, which is safe because the result is frozen; a registry change empties the scope's entries.
 */
const defaultsConfigCache = createScopedCache(
    () => ({ byClass: new WeakMap<Function, Map<string | undefined, any>>() }),
    (cache) => {
        cache.byClass = new WeakMap();
    }
);

/** Params with no default, so text keeps the natural line height of its font until a theme sets them. */
type UnsetThemeParam = 'lineHeight';
export type ThemeParamDefaults<T> = Required<Omit<T, UnsetThemeParam>> & {
    [K in UnsetThemeParam & keyof T]: T[K] | undefined;
};

export class ChartTheme {
    readonly palette: Required<AgChartThemePalette> & {
        sequentialColors: CssColor[][]; // TODO: AG-14186 make public
        altUp: AgPaletteColors;
        altDown: AgPaletteColors;
        altNeutral: AgPaletteColors;
    };
    readonly paletteType: PaletteType;

    readonly config: any;
    /** The chart-level defaults of each registered chart type, for a chart with no series type to key `config` by. */
    readonly chartDefaults: Record<string, any>;
    readonly presets: AgPresetOverrides;
    readonly overrides: AgThemeOverrides | undefined;
    readonly params: AgChartAllThemeParams;
    /** The params the user's theme sets, which `params` cannot tell from the defaults it merges them with. */
    readonly userParams: AgChartThemeParams;
    readonly isDark: boolean = false;

    public static getDefaultColors(): DefaultColors {
        return {
            fills: DEFAULT_FILLS,
            fillsFallback: Object.values(DEFAULT_FILLS),
            strokes: DEFAULT_STROKES,
            sequentialColors: getSequentialColors(DEFAULT_FILLS),
            colorScaleFills: [DEFAULT_FILLS.ORANGE, DEFAULT_FILLS.YELLOW, DEFAULT_FILLS.GREEN],
            hierarchyColors: ['#fff', '#e0e5ea', '#c1ccd5', '#a3b4c1', '#859cad'],
            secondSequentialColors: Color.interpolate(
                [Color.fromHexString(DEFAULT_FILLS.BLUE), Color.fromHexString('#cbdef5')],
                8
            ).map((color) => color.toString()),
            secondDivergingColors: [DEFAULT_FILLS.GREEN, DEFAULT_FILLS.YELLOW, DEFAULT_FILLS.RED],
            secondHierarchyColors: ['#fff', '#c5cbd1', '#a4b1bd', '#8498a9', '#648096'],
            up: { fill: DEFAULT_FILLS.GREEN, stroke: DEFAULT_STROKES.GREEN },
            down: { fill: DEFAULT_FILLS.RED, stroke: DEFAULT_STROKES.RED },
            neutral: { fill: DEFAULT_FILLS.GRAY, stroke: DEFAULT_STROKES.GRAY },
            altUp: { fill: DEFAULT_FILLS.BLUE, stroke: DEFAULT_STROKES.BLUE },
            altDown: { fill: DEFAULT_FILLS.ORANGE, stroke: DEFAULT_STROKES.ORANGE },
            altNeutral: { fill: DEFAULT_FILLS.GRAY, stroke: DEFAULT_STROKES.GRAY },
        };
    }

    public static getDefaultPublicParameters(): ThemeParamDefaults<WithThemeParams<AgChartThemeParams>> {
        return {
            accentColor: '#2196f3',
            axisLineColor: { $ref: 'borderColor' },
            axisLineWidth: 1,
            backgroundColor: DEFAULT_BACKGROUND_FILL,
            bandHighlightColor: { $foregroundBackgroundMix: 0.05 },
            borderColor: { $foregroundBackgroundMix: 0.15 },
            borderRadius: 4,
            borderWidth: 1,
            cardShadow: '0 0 16px rgba(0, 0, 0, 0.15)',
            chartBackgroundColor: { $ref: 'backgroundColor' },
            chartBorder: false,
            chartBorderRadius: { $ref: 'borderRadius' },
            chartPadding: 20,
            focusShadow: '0 0 0 3px color-mix(in srgb, var(--ag-charts-accent-color) 50%, transparent)',
            foregroundColor: '#181d1f',
            fontFamily:
                '"IBM Plex Sans", -apple-system, "system-ui", "Segoe UI", Roboto, Oxygen-Sans, Ubuntu, Cantarell, "Helvetica Neue", sans-serif',
            fontSize: BASE_FONT_SIZE,
            lineHeight: undefined,
            fontWeight: 400,
            gridLineColor: { $mix: [{ $ref: 'axisLineColor' }, { $ref: 'backgroundColor' }, 0.35] },
            gridLineWidth: 1,
            popupShadow: '0 0 16px rgba(0, 0, 0, 0.15)',
            subtleTextColor: { $mix: [{ $ref: 'textColor' }, { $ref: 'chartBackgroundColor' }, 0.38] },
            textColor: { $ref: 'foregroundColor' },

            chromeBackgroundColor: { $foregroundBackgroundMix: 0.02 },
            chromeFontFamily: { $ref: 'fontFamily' },
            chromeFontSize: { $ref: 'fontSize' },
            chromeLineHeight: { $ref: 'lineHeight' },
            chromeFontWeight: { $ref: 'fontWeight' },
            chromeTextColor: { $ref: 'textColor' },
            chromeSubtleTextColor: { $mix: [{ $ref: 'chromeTextColor' }, { $ref: 'backgroundColor' }, 0.38] },

            axisLabelColor: { $ref: 'textColor' },
            axisLabelFontFamily: { $ref: 'fontFamily' },
            axisLabelFontSize: { $ref: 'fontSize' },
            axisLabelLineHeight: { $ref: 'lineHeight' },
            axisLabelFontWeight: { $ref: 'fontWeight' },
            axisTitleColor: { $ref: 'textColor' },
            axisTitleFontFamily: { $ref: 'fontFamily' },
            axisTitleFontSize: { $rem: FONT_SIZE_RATIO.MEDIUM },
            axisTitleLineHeight: { $ref: 'lineHeight' },
            axisTitleFontWeight: { $ref: 'fontWeight' },

            buttonBackgroundColor: { $ref: 'chromeBackgroundColor' },
            buttonBorder: {
                color: { $ref: 'borderColor' },
                width: { $ref: 'borderWidth' },
            },
            buttonBorderRadius: { $ref: 'borderRadius' },
            buttonFontWeight: 400,
            buttonTextColor: { $ref: 'chromeTextColor' },
            buttonHoverBackgroundColor: { $mix: [{ $ref: 'backgroundColor' }, { $ref: 'accentColor' }, 0.12] },
            buttonHoverBorder: { $ref: 'buttonBorder' },
            buttonHoverTextColor: { $ref: 'buttonTextColor' },
            buttonActiveBackgroundColor: { $mix: [{ $ref: 'backgroundColor' }, { $ref: 'accentColor' }, 0.12] },
            buttonActiveBorder: { color: { $ref: 'accentColor' } },
            buttonActiveTextColor: { $ref: 'accentColor' },
            buttonDisabledBackgroundColor: {
                $mix: [{ $ref: 'buttonBackgroundColor' }, { $ref: 'foregroundColor' }, 0.06],
            },
            buttonDisabledBorder: { $ref: 'buttonBorder' },
            buttonDisabledTextColor: { $mix: [{ $ref: 'chromeBackgroundColor' }, { $ref: 'buttonTextColor' }, 0.5] },

            inputBackgroundColor: { $ref: 'backgroundColor' },
            inputBorder: {
                color: { $ref: 'borderColor' },
                width: { $ref: 'borderWidth' },
            },
            inputBorderRadius: { $ref: 'borderRadius' },
            inputPlaceholderTextColor: { $mix: [{ $ref: 'inputTextColor' }, { $ref: 'inputBackgroundColor' }, 0.4] },
            inputTextColor: { $ref: 'textColor' },

            menuBackgroundColor: { $ref: 'chromeBackgroundColor' },
            menuBorder: {
                color: { $ref: 'borderColor' },
                width: { $ref: 'borderWidth' },
            },
            menuBorderRadius: { $ref: 'borderRadius' },
            menuSeparatorColor: { $ref: 'borderColor' },
            menuTextColor: { $ref: 'chromeTextColor' },

            panelBackgroundColor: { $ref: 'chromeBackgroundColor' },
            panelSubtleTextColor: { $ref: 'chromeSubtleTextColor' },

            tooltipBackgroundColor: { $ref: 'chromeBackgroundColor' },
            tooltipBorder: {
                color: { $ref: 'borderColor' },
                width: { $ref: 'borderWidth' },
            },
            tooltipBorderRadius: { $ref: 'borderRadius' },
            tooltipTextColor: { $ref: 'chromeTextColor' },
            tooltipSubtleTextColor: { $ref: 'chromeSubtleTextColor' },

            crosshairLabelBackgroundColor: { $ref: 'foregroundColor' },
            crosshairLabelHorizontalPadding: 8,
            crosshairLabelTextColor: { $ref: 'chartBackgroundColor' },
            crosshairLabelVerticalPadding: 4,

            titleFontSize: { $rem: FONT_SIZE_RATIO.LARGEST },
            titleLineHeight: { $ref: 'lineHeight' },
            titleFontWeight: { $ref: 'fontWeight' },
            titleFontFamily: { $ref: 'fontFamily' },
            titleColor: { $ref: 'textColor' },
            subtitleFontSize: { $rem: FONT_SIZE_RATIO.MEDIUM },
            subtitleLineHeight: { $ref: 'lineHeight' },
            subtitleFontWeight: { $ref: 'fontWeight' },
            subtitleFontFamily: { $ref: 'fontFamily' },
            subtitleColor: { $ref: 'subtleTextColor' },
            footnoteFontSize: { $rem: FONT_SIZE_RATIO.MEDIUM },
            footnoteLineHeight: { $ref: 'lineHeight' },
            footnoteFontWeight: { $ref: 'fontWeight' },
            footnoteFontFamily: { $ref: 'fontFamily' },
            footnoteColor: { $ref: 'subtleTextColor' },

            groupedCategoryLineColor: { $foregroundBackgroundMix: 0.17 },

            legendBackgroundColor: { $ref: 'chartBackgroundColor' },
            legendBorder: false,
            legendBorderRadius: { $ref: 'borderRadius' },
            legendItemHorizontalPadding: 8,
            legendItemVerticalPadding: 4,
            legendLabelColor: { $ref: 'textColor' },
            legendLabelFontFamily: { $ref: 'fontFamily' },
            legendLabelFontSize: { $rem: FONT_SIZE_RATIO.SMALL },
            legendLabelLineHeight: { $ref: 'lineHeight' },
            legendLabelFontWeight: { $ref: 'fontWeight' },
            legendMarkerSize: 15,
            legendPadding: 5,
            colorPickerColorBorderRadius: { $multiply: [0.5, { $ref: 'borderRadius' }] },
            colorPickerThumbBorderWidth: 3,
            colorPickerThumbSize: 18,
            colorPickerTrackBorderRadius: { $multiply: [99, { $ref: 'borderRadius' }] },
            colorPickerTrackSize: 12,
            dragHandleColor: { $ref: 'chromeTextColor' },

            // The border mixes reproduce the scrollbar colours that predate these params.
            scrollbarThickness: 12,
            scrollbarTrackBackgroundColor: { $foregroundBackgroundMix: 0.03 },
            scrollbarTrackBorder: {
                color: { $mix: [{ $ref: 'borderColor' }, { $ref: 'foregroundColor' }, 0.031] },
                width: { $ref: 'borderWidth' },
            },
            scrollbarTrackBorderRadius: 6,
            scrollbarThumbBackgroundColor: { $foregroundBackgroundMix: 0.125 },
            scrollbarThumbBorder: {
                color: { $mix: [{ $ref: 'borderColor' }, { $ref: 'foregroundColor' }, 0.2513] },
                width: { $ref: 'borderWidth' },
            },
            scrollbarThumbBorderRadius: 6,
            scrollbarThumbHoverBackgroundColor: {
                $mix: [{ $ref: 'scrollbarThumbBackgroundColor' }, { $ref: 'foregroundColor' }, 0.075],
            },
            scrollbarThumbHoverBorder: {
                // A boolean scrollbarThumbBorder has no members, and its thumb border uses borderColor.
                color: { $mix: [themeBorderColor('scrollbarThumbBorder'), { $ref: 'foregroundColor' }, 0.075] },
                width: { $ref: 'scrollbarThumbBorder.width' },
            },

            navigatorTrackBackgroundColor: { $ref: 'foregroundColor' },
            navigatorTrackBorder: { color: { $ref: 'borderColor' }, width: { $ref: 'borderWidth' } },
            navigatorTrackBorderRadius: { $ref: 'borderRadius' },
            navigatorThumbBackgroundColor: 'transparent',
            navigatorHandleBackgroundColor: { $ref: 'chartBackgroundColor' },
            navigatorHandleBorder: { color: { $ref: 'borderColor' }, width: { $ref: 'borderWidth' } },
            navigatorHandleBorderRadius: { $ref: 'borderRadius' },

            seriesLabelBorder: false,
            seriesLabelBorderRadius: { $ref: 'borderRadius' },
            seriesLabelFontFamily: { $ref: 'fontFamily' },
            seriesLabelFontSize: { $ref: 'fontSize' },
            seriesLabelLineHeight: { $ref: 'lineHeight' },
            seriesLabelFontWeight: { $ref: 'fontWeight' },
            seriesLabelPadding: 8,
            seriesLabelInsideBackgroundColor: 'transparent',
            seriesLabelInsideTextColor: { $ref: 'chartBackgroundColor' },
            seriesLabelOutsideBackgroundColor: 'transparent',
            seriesLabelOutsideTextColor: { $ref: 'textColor' },
        };
    }

    protected getPrivateParameters(): Required<WithThemeParams<AgChartPrivateThemeParams>> {
        return {
            focusColor: { $mix: [{ $ref: 'backgroundColor' }, { $ref: 'accentColor' }, 0.12] },
            annotationColor: { $ref: 'foregroundColor' },
            annotationTextColor: DEFAULT_FILLS.BLUE,
            annotationHandleColor: DEFAULT_BACKGROUND_FILL,
            annotationTextboxTextColor: '#000',
            annotationTextboxBackgroundColor: '#fafafa',
            annotationTextboxBorderColor: '#ddd',
            annotationTextboxBorderRadius: { $ref: 'borderRadius' },
            annotationDividerColor: '#181d1f',
            shadowFillOpacity: 0.5,
            axisSelectedBandFillOpacity: 0.2,
            captionLayoutStyle: 'block',
            captionAlignment: 'center',
            annotationShadingOpacity: 0.075,
            annotationFibonacciFillOpacity: 0.15,
            annotationQuickMeasurerFillOpacity: 0.2,
            financialAnnotationShadingOpacity: 0.2,
            financialNavigatorHandleHeight: 46,
        };
    }

    constructor(
        options: AgChartTheme = {},
        presetName?: string,
        moduleRegistry: ModuleScope = ModuleRegistry.resolveModuleScope()
    ) {
        const { overrides, palette, params } = deepClone(options) as AgChartThemeOptions;
        const presets: Record<string, any> = {};

        if (overrides) {
            this.processOverrides(presets, overrides, moduleRegistry);
        }
        this.applyPresetThemeTemplate(presets);

        const { fills, strokes, sequentialColors, ...otherColors } = this.getDefaultColors();
        const defaultFills = Object.values(fills);
        if (palette?.fills) {
            // A palette colour has no `fillOpacity` beside it, and every colour derived from it expects a string.
            palette.fills = palette.fills.map((fill, index) =>
                isSolidFill(fill) ? (solidFillColour(fill) ?? defaultFills[index % defaultFills.length]) : fill
            );
        }
        this.palette = deepFreeze(
            mergeDefaults(palette, {
                fills: defaultFills,
                strokes: Object.values(strokes),
                markerShapes: ['circle'],
                lineDashes: ['solid'],
                sequentialColors: Object.values(sequentialColors),
                ...otherColors,
            })
        );
        this.paletteType = paletteType(palette);

        this.userParams = params ?? {};
        this.params = mergeDefaults(params, this.getThemeParameters() as AgChartAllThemeParams);

        const { config, chartDefaults } = this.getFrozenDefaultsConfig(presetName, moduleRegistry);
        this.config = config;
        this.chartDefaults = chartDefaults;
        this.overrides = deepFreeze(overrides);
        this.presets = deepFreeze(presets);
    }

    private getFrozenDefaultsConfig(presetName: string | undefined, moduleRegistry: ModuleScope) {
        const { byClass } = defaultsConfigCache.for(moduleRegistry);
        let byPreset = byClass.get(this.constructor);
        if (byPreset == null) {
            byPreset = new Map();
            byClass.set(this.constructor, byPreset);
        }
        let frozen = byPreset.get(presetName);
        if (frozen == null) {
            const { config, chartDefaults } = this.getDefaults(presetName, moduleRegistry);
            frozen = deepFreeze(
                deepClone({ config: this.createChartConfigPerChartType(config, moduleRegistry), chartDefaults })
            );
            byPreset.set(presetName, frozen);
        }
        return frozen;
    }

    private processOverrides(presets: AgPresetOverrides, overrides: AgThemeOverrides, moduleRegistry: ModuleScope) {
        for (const s of moduleRegistry.listModulesByType(ModuleType.Series)) {
            const seriesType = s.name as keyof AgThemeOverrides;
            const seriesOverrides = overrides[seriesType];

            if (isPresetOverridesType(seriesType)) {
                presets[seriesType] = seriesOverrides as any;
                delete overrides[seriesType];
            }
        }
    }

    /** Gauge themes are read by the gauge preset rather than through `config`, so the theme's own go beneath the user's. */
    private applyPresetThemeTemplate(presets: Record<string, any>) {
        const themeTemplate: PlainObject = this.getThemeTemplate();
        for (const type of Object.keys(PRESET_OVERRIDES_TYPES)) {
            if (themeTemplate[type] != null) {
                presets[type] = mergeDefaultsShallowOperations(presets[type], themeTemplate[type]);
            }
        }
    }

    private createChartConfigPerChartType(config: AgChartThemeOverrides, moduleRegistry: ModuleScope) {
        for (const chartModule of moduleRegistry.listModulesByType(ModuleType.Chart)) {
            for (const seriesModule of moduleRegistry.listModulesByType(ModuleType.Series)) {
                if (seriesModule.chartType !== chartModule.name) continue;
                config[seriesModule.name as keyof AgChartThemeOverrides] ??= chartModule.themeTemplate;
            }
        }
        return config;
    }

    private getDefaults(
        presetName: string | undefined,
        moduleRegistry: ModuleScope
    ): { config: AgChartThemeOverrides; chartDefaults: Record<string, object> } {
        const presetModule = presetName == null ? undefined : moduleRegistry.getPresetModule(presetName);
        const presetTemplate = presetModule?.themeTemplate;
        const themeTemplate: PlainObject = this.getThemeTemplate();

        const applyAxisTemplates = (entry: { axes?: object }, chartType: string) => {
            const axes = entry.axes as Record<string, object>;
            for (const axisModule of moduleRegistry.listModulesByType(ModuleType.Axis)) {
                axes[axisModule.name] = mergeDefaultsShallowOperations(
                    axes[axisModule.name],
                    axisModule.chartType == null || axisModule.chartType === chartType
                        ? getAxisThemeTemplate(axisModule.name, moduleRegistry)
                        : null
                );
            }
        };

        // Lowest priority first: the series and module defaults, the theme's own values, then the preset's.
        const getThemeDefaults = (chartType: string, seriesType?: string): { series?: object; axes?: object } => {
            const defaults: { axes: object } = mergeDefaultsShallowOperations(
                { axes: {} },
                seriesType == null ? undefined : getSeriesThemeTemplate(seriesType, moduleRegistry),
                ...contributedThemeTemplates(moduleRegistry, 'chart', (c) =>
                    contributionMatchesChartType(c, chartType)
                ),
                moduleRegistry.getChartModule(chartType)?.themeTemplate
            );
            applyAxisTemplates(defaults, chartType);

            const { common } = themeTemplate;
            const themeValues = mergeDefaultsShallowOperations(
                seriesType == null || isPresetOverridesType(seriesType) ? undefined : themeTemplate[seriesType],
                common != null && chartType !== 'cartesian' ? without(common, ['zoom', 'navigator']) : common
            );

            return mergeDefaultsShallowOperations(
                seriesType == null ? undefined : (presetTemplate as any)?.[seriesType],
                presetTemplate?.common,
                mergeThemeValues(themeValues, defaults)
            );
        };

        const getDefaultsByType = (chartType: ChartType, seriesTypes: string[]) => {
            const result: Record<string, { series?: object; axes?: object }> = {};
            for (const seriesType of seriesTypes) {
                result[seriesType] = getThemeDefaults(chartType, seriesType);

                // Remove these keys from the compiled theme to treat them as `undefined` in the preset theme with
                // priority over the series theme.
                if (presetModule?.removeThemeSeriesKeys) {
                    result[seriesType] = withoutSeriesKeys(result[seriesType], presetModule.removeThemeSeriesKeys);
                }
            }
            return result;
        };

        const seriesModules = [...moduleRegistry.listModulesByType(ModuleType.Series)];
        const seriesByChartType = groupBy(seriesModules, (s) => s.chartType ?? 'unknown');

        const chartDefaults: Record<string, object> = {};
        for (const { name } of moduleRegistry.listModulesByType(ModuleType.Chart)) {
            chartDefaults[name] = getThemeDefaults(name);
        }

        const config = mergeDefaultsShallowOperations(
            ...Object.keys(seriesByChartType).map((chartType) =>
                getDefaultsByType(chartType as ChartType, seriesByChartType[chartType]?.map((s) => s.name) ?? [])
            )
        );
        return { config, chartDefaults };
    }

    /**
     * The theme's own option values, which take priority over the series and module defaults, but not over a preset's
     * values or the user's overrides. They are cached per class, so they must not depend on the instance's options.
     */
    protected getThemeTemplate(): WithThemeParams<AgThemeOverrides> {
        return {};
    }

    protected getDefaultColors(): DefaultColors {
        return ChartTheme.getDefaultColors();
    }

    getThemeParameters(): ThemeParamDefaults<WithThemeParams<AgChartAllThemeParams>> {
        return {
            ...ChartTheme.getDefaultPublicParameters(),
            ...this.getPrivateParameters(),
        };
    }
}

/** Each contributed theme template nested at its path relative to `host`, in registry order. */
function contributedThemeTemplates(
    moduleRegistry: ModuleScope,
    host: ContributionHost,
    applies: (contribution: OptionsContribution) => boolean = () => true
): PlainObject[] {
    const templates: PlainObject[] = [];
    for (const entry of moduleRegistry.optionsContributions()) {
        const { contribution } = entry;
        if (entry.host !== host || contribution.themeTemplate == null || !applies(contribution)) continue;
        templates.push(nestAtOptionsPath(entry.relative, contribution.themeTemplate));
    }
    return templates;
}

function getAxisThemeTemplate(axisType: string, moduleRegistry: ModuleScope) {
    return mergeDefaultsShallowOperations(
        ...contributedThemeTemplates(moduleRegistry, 'axis', (c) => contributionMatchesAxisType(c, axisType)),
        moduleRegistry.getAxisModule(axisType)?.themeTemplate ?? {}
    );
}

function getSeriesThemeTemplate(seriesType: string, moduleRegistry: ModuleScope) {
    const seriesTemplates = contributedThemeTemplates(moduleRegistry, 'series', (c) =>
        contributionMatchesSeriesType(c, seriesType)
    );
    return mergeDefaultsShallowOperations(
        ...seriesTemplates.map((template) => ({ series: template })),
        moduleRegistry.getSeriesModule(seriesType)?.themeTemplate ?? {}
    );
}
