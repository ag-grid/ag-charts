import {
    Debug,
    type Logger,
    ModuleRegistry,
    type ModuleScope,
    type OptionsDefs,
    ambientLogger,
    and,
    arrayLength,
    arrayOf,
    boolean,
    color,
    colorOrRefNoOperator,
    createScopedCache,
    fontFamilyNoOperator,
    fontWeight,
    gradientStrict,
    isObject,
    lineDash,
    mergeDefaults,
    number,
    object,
    optionsDefs,
    or,
    positiveNumber,
    positiveNumberNonZero,
    shapeValidator,
    simpleColorUnion,
    string,
    union,
    validate,
    withThemeOperators,
} from 'ag-charts-core';
import type {
    AgBorderThemeParam,
    AgChartTheme,
    AgChartThemeName,
    AgChartThemeOverrides,
    AgChartThemePalette,
    AgChartThemeParams,
} from 'ag-charts-types';

import { themeOverridesOptionsDefs } from '../factory/themeOverridesOptionsDefs';
import { AccessibleDark } from '../themes/accessibleDark';
import { AccessibleFinancialDark } from '../themes/accessibleFinancialDark';
import { AccessibleFinancialLight } from '../themes/accessibleFinancialLight';
import { AccessibleLight } from '../themes/accessibleLight';
import { ChartTheme } from '../themes/chartTheme';
import { DarkTheme } from '../themes/darkTheme';
import { FinancialDark } from '../themes/financialDark';
import { FinancialLight } from '../themes/financialLight';
import { MaterialDark } from '../themes/materialDark';
import { MaterialLight } from '../themes/materialLight';
import { PolychromaDark } from '../themes/polychromaDark';
import { PolychromaLight } from '../themes/polychromaLight';
import { SheetsDark } from '../themes/sheetsDark';
import { SheetsLight } from '../themes/sheetsLight';
import { VividDark } from '../themes/vividDark';
import { VividLight } from '../themes/vividLight';

type SpecialThemeName = 'ag-financial' | 'ag-financial-dark';
type ThemeFactory = (presetName?: string, moduleRegistry?: ModuleScope) => ChartTheme;
type ThemeMap = {
    [key in AgChartThemeName | SpecialThemeName | 'undefined' | 'null']?: ThemeFactory;
};

/**
 * Each `ChartTheme` instance bakes in per-series-type / per-axis-type defaults derived from
 * `ModuleScope.listModulesByType` at construction time. The result must be invalidated whenever
 * the registry changes — e.g. when enterprise modules register after the first chart was created —
 * otherwise subsequent charts see a stale `theme.config` missing the new types and throw during
 * axis layout.
 *
 * `ModuleScope.ifRegistryChanged` returns the current registry revision and runs the supplied
 * callback only when it differs from the caller's last-seen value, giving each cache an explicit,
 * O(1) invalidation point.
 *
 * A preset's `themeTemplate` is baked in at construction too, so `presetName` is part of the key —
 * a theme built for one preset must never be handed to a chart using another (or none). Caches are held
 * per module scope, so a chart with instance modules never reads a theme built for a different module set.
 */
function memoizeByRegistry(factory: ThemeFactory): ThemeFactory {
    const scoped = createScopedCache(
        () => new Map<string | undefined, ChartTheme>(),
        (cached) => cached.clear()
    );
    return (presetName, moduleRegistry = ModuleRegistry.resolveModuleScope()) => {
        const cached = scoped.for(moduleRegistry);
        if (!cached.has(presetName)) {
            cached.set(presetName, factory(presetName, moduleRegistry));
        }
        return cached.get(presetName)!;
    };
}

const lightTheme = memoizeByRegistry((presetName, moduleRegistry) => new ChartTheme({}, presetName, moduleRegistry));

export const themes: ThemeMap = {
    // darkThemes,
    'ag-default-dark': memoizeByRegistry((presetName, moduleRegistry) => new DarkTheme({}, presetName, moduleRegistry)),
    'ag-sheets-dark': memoizeByRegistry((presetName, moduleRegistry) => new SheetsDark({}, presetName, moduleRegistry)),
    'ag-polychroma-dark': memoizeByRegistry(
        (presetName, moduleRegistry) => new PolychromaDark({}, presetName, moduleRegistry)
    ),
    'ag-vivid-dark': memoizeByRegistry((presetName, moduleRegistry) => new VividDark({}, presetName, moduleRegistry)),
    'ag-material-dark': memoizeByRegistry(
        (presetName, moduleRegistry) => new MaterialDark({}, presetName, moduleRegistry)
    ),
    'ag-financial-dark': memoizeByRegistry(
        (presetName, moduleRegistry) => new FinancialDark({}, presetName, moduleRegistry)
    ),
    'ag-accessible-dark': memoizeByRegistry(
        (presetName, moduleRegistry) => new AccessibleDark({}, presetName, moduleRegistry)
    ),
    'ag-accessible-financial-dark': memoizeByRegistry(
        (presetName, moduleRegistry) => new AccessibleFinancialDark({}, presetName, moduleRegistry)
    ),

    // lightThemes,
    'ag-default': lightTheme,
    'ag-sheets': memoizeByRegistry((presetName, moduleRegistry) => new SheetsLight({}, presetName, moduleRegistry)),
    'ag-polychroma': memoizeByRegistry(
        (presetName, moduleRegistry) => new PolychromaLight({}, presetName, moduleRegistry)
    ),
    'ag-vivid': memoizeByRegistry((presetName, moduleRegistry) => new VividLight({}, presetName, moduleRegistry)),
    'ag-material': memoizeByRegistry((presetName, moduleRegistry) => new MaterialLight({}, presetName, moduleRegistry)),
    'ag-financial': memoizeByRegistry(
        (presetName, moduleRegistry) => new FinancialLight({}, presetName, moduleRegistry)
    ),
    'ag-accessible': memoizeByRegistry(
        (presetName, moduleRegistry) => new AccessibleLight({}, presetName, moduleRegistry)
    ),
    'ag-accessible-financial': memoizeByRegistry(
        (presetName, moduleRegistry) => new AccessibleFinancialLight({}, presetName, moduleRegistry)
    ),
};

// Both caches key on preset name first: a preset's `themeTemplate` is baked into the instance, so the
// preset name must stay OUTSIDE the weak key or a per-chart options object pins its ChartTheme forever.
const chartThemeCaches = createScopedCache(
    () => ({
        byValue: new Map<string | undefined, Map<string | null | undefined, ChartTheme>>(),
        byObject: new Map<string | undefined, WeakMap<object, ChartTheme>>(),
    }),
    ({ byValue, byObject }) => {
        byValue.clear();
        byObject.clear();
    }
);
const themeCacheDebug = Debug.create(true, 'perf', 'theme');

export const getChartTheme: typeof createChartTheme = (
    value,
    logger,
    presetName,
    moduleRegistry = ModuleRegistry.resolveModuleScope()
) => {
    const { byValue: chartThemeCache, byObject: chartThemeObjectCache } = chartThemeCaches.for(moduleRegistry);

    const objectKey = typeof value === 'object' && value !== null ? value : undefined;
    let theme: ChartTheme | undefined;
    if (objectKey) {
        theme = chartThemeObjectCache.get(presetName)?.get(objectKey);
    } else {
        theme = chartThemeCache.get(presetName)?.get(value as string | null | undefined);
    }

    if (theme == null) {
        themeCacheDebug('[CACHE] ChartTheme', 'miss', createChartTheme.name, [value, presetName]);
        theme = createChartTheme(value, logger, presetName, moduleRegistry);
        if (objectKey) {
            let byObject = chartThemeObjectCache.get(presetName);
            if (byObject == null) {
                byObject = new WeakMap();
                chartThemeObjectCache.set(presetName, byObject);
            }
            byObject.set(objectKey, theme);
        } else {
            let byValue = chartThemeCache.get(presetName);
            if (byValue == null) {
                byValue = new Map();
                chartThemeCache.set(presetName, byValue);
            }
            byValue.set(value as string | null | undefined, theme);
        }
    } else {
        themeCacheDebug('[CACHE] ChartTheme', 'hit', createChartTheme.name, [value, presetName]);
    }
    return theme;
};

/** Test-only: drop all cached entries so cases start from a known cold state. */
export function __clearChartThemeCacheForTests() {
    chartThemeCaches.clear();
}

function createChartTheme(
    value: unknown,
    logger: Logger = ambientLogger,
    presetName: string | undefined = undefined,
    moduleRegistry: ModuleScope = ModuleRegistry.resolveModuleScope()
): ChartTheme {
    if (value instanceof ChartTheme) {
        return value;
    }

    // A preset's `baseTheme` is the base its styling assumes, so it stands in wherever the user's own
    // theme does not name one — including when that theme is rejected as invalid.
    const presetBaseTheme = presetName == null ? undefined : moduleRegistry.getPresetModule(presetName)?.baseTheme;

    if (!validateStructure(value, logger)) {
        return presetBaseTheme == null
            ? lightTheme(presetName, moduleRegistry)
            : getChartTheme(presetBaseTheme, logger, presetName, moduleRegistry);
    }

    if (value == null || typeof value === 'string') {
        const stockTheme = themes[(value as AgChartThemeName) ?? 'ag-default'];
        if (stockTheme) {
            return stockTheme(presetName, moduleRegistry);
        }
        throw new Error(`Cannot find theme \`${value}\`.`);
    }

    const { cleared, invalid } = validate(reduceThemeOptions(value), themeOptionsDefFor(moduleRegistry), 'theme', {
        logger,
    });

    for (const error of invalid) {
        logger.warnOnce(String(error));
    }

    const baseThemeValue = cleared?.baseTheme ?? presetBaseTheme;

    const baseTheme: any =
        baseThemeValue == null
            ? lightTheme(presetName, moduleRegistry)
            : getChartTheme(baseThemeValue, logger, presetName, moduleRegistry);
    return cleared ? new baseTheme.constructor(cleared, presetName, moduleRegistry) : baseTheme;
}

function reduceThemeOptions(options: AgChartTheme): AgChartTheme {
    if (!isObject(options) || !isObject(options.baseTheme)) return options;
    let maybeNested: AgChartTheme | AgChartThemeName | undefined = options;
    let palette: AgChartThemePalette | undefined;
    let params: AgChartThemeParams | undefined;
    const overrides: AgChartThemeOverrides[] = [];
    while (typeof maybeNested === 'object') {
        palette ??= maybeNested.palette; // Use the first palette found; they can't be merged.
        params ??= maybeNested.params;
        if (maybeNested.overrides) {
            overrides.push(maybeNested.overrides);
        }
        maybeNested = maybeNested.baseTheme;
    }
    return {
        baseTheme: maybeNested,
        overrides: mergeDefaults(...overrides),
        params,
        palette,
    };
}

const themeParamBorder = optionsDefs<AgBorderThemeParam>({
    color: colorOrRefNoOperator,
    width: positiveNumber,
});

const themeOptionsBaseDef: OptionsDefs<AgChartTheme> = {
    baseTheme: or(string, object),
    overrides: object, // replaced per registry by `themeOptionsDefFor`
    params: {
        accentColor: colorOrRefNoOperator,
        axisLineColor: colorOrRefNoOperator,
        axisLineWidth: positiveNumber,
        backgroundColor: colorOrRefNoOperator,
        bandHighlightColor: colorOrRefNoOperator,
        borderColor: colorOrRefNoOperator,
        borderRadius: positiveNumber,
        borderWidth: number,
        cardShadow: string,
        chartBackgroundColor: colorOrRefNoOperator,
        chartBorder: or(boolean, themeParamBorder),
        chartBorderRadius: positiveNumber,
        chartPadding: positiveNumber,
        focusShadow: string,
        foregroundColor: colorOrRefNoOperator,
        fontFamily: fontFamilyNoOperator,
        fontSize: number,
        lineHeight: positiveNumberNonZero,
        fontWeight: fontWeight,
        gridLineColor: colorOrRefNoOperator,
        gridLineWidth: positiveNumber,
        popupShadow: string,
        subtleTextColor: colorOrRefNoOperator,
        textColor: colorOrRefNoOperator,
        groupedCategoryLineColor: colorOrRefNoOperator,

        chromeBackgroundColor: colorOrRefNoOperator,
        chromeFontFamily: fontFamilyNoOperator,
        chromeFontSize: number,
        chromeLineHeight: positiveNumberNonZero,
        chromeFontWeight: fontWeight,
        chromeSubtleTextColor: colorOrRefNoOperator,
        chromeTextColor: colorOrRefNoOperator,

        axisLabelColor: colorOrRefNoOperator,
        axisLabelFontFamily: fontFamilyNoOperator,
        axisLabelFontSize: number,
        axisLabelLineHeight: positiveNumberNonZero,
        axisLabelFontWeight: fontWeight,
        axisTitleColor: colorOrRefNoOperator,
        axisTitleFontFamily: fontFamilyNoOperator,
        axisTitleFontSize: number,
        axisTitleLineHeight: positiveNumberNonZero,
        axisTitleFontWeight: fontWeight,

        buttonBackgroundColor: colorOrRefNoOperator,
        buttonBorder: or(boolean, themeParamBorder),
        buttonBorderRadius: positiveNumber,
        buttonFontWeight: fontWeight,
        buttonTextColor: colorOrRefNoOperator,
        buttonHoverBackgroundColor: colorOrRefNoOperator,
        buttonHoverBorder: or(boolean, themeParamBorder),
        buttonHoverTextColor: colorOrRefNoOperator,
        buttonActiveBackgroundColor: colorOrRefNoOperator,
        buttonActiveBorder: or(boolean, themeParamBorder),
        buttonActiveTextColor: colorOrRefNoOperator,
        buttonDisabledBackgroundColor: colorOrRefNoOperator,
        buttonDisabledBorder: or(boolean, themeParamBorder),
        buttonDisabledTextColor: colorOrRefNoOperator,

        inputBackgroundColor: colorOrRefNoOperator,
        inputBorder: or(boolean, themeParamBorder),
        inputBorderRadius: positiveNumber,
        inputPlaceholderTextColor: colorOrRefNoOperator,
        inputTextColor: colorOrRefNoOperator,

        menuBackgroundColor: colorOrRefNoOperator,
        menuBorder: or(boolean, themeParamBorder),
        menuBorderRadius: positiveNumber,
        menuSeparatorColor: colorOrRefNoOperator,
        menuTextColor: colorOrRefNoOperator,

        panelBackgroundColor: colorOrRefNoOperator,
        panelSubtleTextColor: colorOrRefNoOperator,

        tooltipBackgroundColor: colorOrRefNoOperator,
        tooltipBorder: or(boolean, themeParamBorder),
        tooltipBorderRadius: positiveNumber,
        tooltipTextColor: colorOrRefNoOperator,
        tooltipSubtleTextColor: colorOrRefNoOperator,

        colorPickerColorBorderRadius: positiveNumber,
        colorPickerThumbBorderWidth: number,
        colorPickerThumbSize: number,
        colorPickerTrackBorderRadius: positiveNumber,
        colorPickerTrackSize: number,
        dragHandleColor: colorOrRefNoOperator,

        crosshairLabelBackgroundColor: colorOrRefNoOperator,
        crosshairLabelHorizontalPadding: positiveNumber,
        crosshairLabelTextColor: colorOrRefNoOperator,
        crosshairLabelVerticalPadding: positiveNumber,

        legendBackgroundColor: colorOrRefNoOperator,
        legendBorder: or(boolean, themeParamBorder),
        legendBorderRadius: positiveNumber,
        legendItemHorizontalPadding: positiveNumber,
        legendItemVerticalPadding: positiveNumber,
        legendLabelColor: colorOrRefNoOperator,
        legendLabelFontFamily: fontFamilyNoOperator,
        legendLabelFontSize: number,
        legendLabelLineHeight: positiveNumberNonZero,
        legendLabelFontWeight: fontWeight,
        legendMarkerSize: positiveNumber,
        legendPadding: positiveNumber,
        scrollbarThickness: positiveNumber,
        scrollbarTrackBackgroundColor: colorOrRefNoOperator,
        scrollbarTrackBorder: or(boolean, themeParamBorder),
        scrollbarTrackBorderRadius: positiveNumber,
        scrollbarThumbBackgroundColor: colorOrRefNoOperator,
        scrollbarThumbBorder: or(boolean, themeParamBorder),
        scrollbarThumbBorderRadius: positiveNumber,
        scrollbarThumbHoverBackgroundColor: colorOrRefNoOperator,
        scrollbarThumbHoverBorder: or(boolean, themeParamBorder),
        navigatorTrackBackgroundColor: colorOrRefNoOperator,
        navigatorTrackBorder: or(boolean, themeParamBorder),
        navigatorTrackBorderRadius: positiveNumber,
        navigatorThumbBackgroundColor: colorOrRefNoOperator,
        navigatorHandleBackgroundColor: colorOrRefNoOperator,
        navigatorHandleBorder: or(boolean, themeParamBorder),
        navigatorHandleBorderRadius: positiveNumber,

        titleFontSize: number,
        titleLineHeight: positiveNumberNonZero,
        titleFontWeight: fontWeight,
        titleFontFamily: fontFamilyNoOperator,
        titleColor: colorOrRefNoOperator,
        subtitleFontSize: number,
        subtitleLineHeight: positiveNumberNonZero,
        subtitleFontWeight: fontWeight,
        subtitleFontFamily: fontFamilyNoOperator,
        subtitleColor: colorOrRefNoOperator,
        footnoteFontSize: number,
        footnoteLineHeight: positiveNumberNonZero,
        footnoteFontWeight: fontWeight,
        footnoteFontFamily: fontFamilyNoOperator,
        footnoteColor: colorOrRefNoOperator,

        seriesLabelBorder: or(boolean, themeParamBorder),
        seriesLabelBorderRadius: positiveNumber,
        seriesLabelFontFamily: fontFamilyNoOperator,
        seriesLabelFontSize: number,
        seriesLabelLineHeight: positiveNumberNonZero,
        seriesLabelFontWeight: fontWeight,
        seriesLabelPadding: positiveNumber,
        seriesLabelInsideBackgroundColor: colorOrRefNoOperator,
        seriesLabelInsideTextColor: colorOrRefNoOperator,
        seriesLabelOutsideBackgroundColor: colorOrRefNoOperator,
        seriesLabelOutsideTextColor: colorOrRefNoOperator,
    },
    palette: {
        fills: arrayOf(simpleColorUnion),
        strokes: arrayOf(color),
        markerShapes: arrayOf(shapeValidator),
        lineDashes: arrayOf(lineDash),
        colorScaleFills: and(arrayLength(2), arrayOf(color)),
        up: { fill: or(color, gradientStrict), stroke: color },
        down: { fill: or(color, gradientStrict), stroke: color },
        neutral: { fill: or(color, gradientStrict), stroke: color },
    },
};

const themeNameValidator = union(
    'ag-default',
    'ag-default-dark',
    'ag-sheets',
    'ag-sheets-dark',
    'ag-polychroma',
    'ag-polychroma-dark',
    'ag-vivid',
    'ag-vivid-dark',
    'ag-material',
    'ag-material-dark',
    'ag-financial',
    'ag-financial-dark',
    'ag-accessible',
    'ag-accessible-dark',
    'ag-accessible-financial',
    'ag-accessible-financial-dark'
);

function validateStructure(value: unknown, logger: Logger) {
    const { invalid } = validate<{ theme?: AgChartTheme | AgChartThemeName }>(
        { theme: value },
        { theme: or(themeNameValidator, object) },
        '',
        { logger }
    );
    for (const error of invalid) {
        logger.warnOnce(String(error));
    }
    return invalid.length === 0;
}

const themeOptionsDefsCaches = createScopedCache(
    () => ({ defs: undefined as OptionsDefs<AgChartTheme> | undefined }),
    (cache) => {
        cache.defs = undefined;
    }
);

/** The theme schema for `moduleRegistry`, with `overrides` composed from its modules. */
export function themeOptionsDefFor(moduleRegistry: ModuleScope): OptionsDefs<AgChartTheme> {
    const cache = themeOptionsDefsCaches.for(moduleRegistry);
    cache.defs ??= {
        ...themeOptionsBaseDef,
        overrides: withThemeOperators(themeOverridesOptionsDefs(moduleRegistry)),
    };
    return cache.defs;
}
