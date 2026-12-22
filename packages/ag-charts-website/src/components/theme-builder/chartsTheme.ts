import {
    EMPTY_PALETTE,
    type Palette,
    type PaletteAccent,
    type SeriesColor,
    fromSeriesColors,
} from '@ag-website-shared/components/theme-builder/palette';
import type { ParamType } from '@ag-website-shared/theming/api';
import { type Theme, createPart, createSharedTheme } from 'ag-stack';

import { _Theme } from 'ag-charts-community';
import type { AgChartThemeName, AgChartThemePalette, AgPaletteColors, AgPatternColor } from 'ag-charts-community';

import { themeLogger } from './themeLogger';

/**
 * AG Charts exposes no ag-stack `Theme`, which is where the shared model reads
 * its catalogue, defaults and `var(--ag-*)` from. So the builder drives a
 * *shadow* theme that styles nothing, while `chartsThemeOutput.ts` themes the
 * preview from the same values - hence everything here derives from the runtime.
 */

/** A value in an AG Charts param default: a literal, or a `$`-prefixed operation. */
type ChartsParamValue = unknown;

const isOperation = (value: unknown): value is Record<string, any> =>
    typeof value === 'object' && value != null && !Array.isArray(value);

/** Pull the param name out of a `{ $ref }`, or undefined for anything else. */
const refName = (value: unknown): string | undefined =>
    isOperation(value) && typeof value.$ref === 'string' ? value.$ref : undefined;

/**
 * AG Charts writes its variables as `--ag-charts-*` where the shadow theme
 * declares ag-stack's `--ag-*`, so a raw-CSS default referencing the former
 * (e.g. `focusShadow`) resolves to nothing in the editors unless retargeted.
 */
const retargetCssVariables = (value: string) => value.replaceAll('var(--ag-charts-', 'var(--ag-');

/**
 * Convert one AG Charts param default into the equivalent ag-stack param value.
 * Unknown operations are dropped with a warning, so a new one surfaces as a
 * missing default rather than a wrong colour.
 */
export const toStackParamValue = (property: string, value: ChartsParamValue): unknown => {
    if (typeof value === 'string') {
        return retargetCssVariables(value);
    }
    if (!isOperation(value)) {
        // numbers (px lengths and font weights), booleans, and font-family arrays
        return value;
    }

    if ('$ref' in value) {
        return { ref: value.$ref };
    }

    if ('$foregroundBackgroundMix' in value) {
        // Color.mix(foreground, background, 1 - ratio) - i.e. `ratio` is the
        // weight of the foreground colour, which is exactly ag-stack's `mix`.
        return { ref: 'foregroundColor', mix: value.$foregroundBackgroundMix, onto: 'backgroundColor' };
    }

    if ('$multiply' in value) {
        // A length scaled from another param, e.g. `[0.5, { $ref: 'borderRadius' }]`.
        const [ratio, source] = value.$multiply as [number, unknown];
        const sourceName = refName(source);
        if (typeof ratio === 'number' && sourceName != null) {
            return { calc: `${sourceName} * ${ratio}` };
        }
        // eslint-disable-next-line no-console
        console.warn(`[charts theme builder] cannot express $multiply for "${property}" as a calculated length`);
        return undefined;
    }

    if ('$mix' in value) {
        const [a, b, t] = value.$mix as [unknown, unknown, number];
        const ref = refName(a);
        const onto = refName(b);
        if (ref != null && onto != null) {
            // Color.mix(a, b, t) lerps a -> b, so `a` carries a weight of 1 - t.
            return { ref, mix: 1 - t, onto };
        }
        // eslint-disable-next-line no-console
        console.warn(`[charts theme builder] cannot express $mix for "${property}" as a param reference`);
        return undefined;
    }

    if ('$opacity' in value) {
        // `$opacity` replaces the alpha, which matches a mix onto transparent only for an opaque source colour.
        const [color, opacity] = value.$opacity as [unknown, number];
        const ref = refName(color);
        if (ref != null && typeof opacity === 'number') {
            return { ref, mix: opacity };
        }
        // eslint-disable-next-line no-console
        console.warn(`[charts theme builder] cannot express $opacity for "${property}" as a param reference`);
        return undefined;
    }

    if ('$rem' in value) {
        // A ratio of a font size param, `fontSize` unless named. ag-stack cannot
        // round like `$rem` does, so the builder may show a fractional size.
        const [ratio, param = 'fontSize'] = Array.isArray(value.$rem) ? value.$rem : [value.$rem];
        if (typeof ratio === 'number' && typeof param === 'string') {
            return { calc: `${param} * ${ratio}` };
        }
        // eslint-disable-next-line no-console
        console.warn(`[charts theme builder] cannot express $rem for "${property}" as a param calculation`);
        return undefined;
    }

    // Composite params such as `buttonBorder: { color, width }`, whose members
    // are themselves operations.
    return Object.fromEntries(
        Object.keys(value).map((key) => [key, toStackParamValue(`${property}.${key}`, value[key])])
    );
};

/**
 * AG Charts' public catalogue. Read from the static defaults rather than a theme
 * instance, whose `params` also carry private ones such as `focusColor`.
 */
export const PUBLIC_PARAM_NAMES = Object.keys(_Theme.ChartTheme.getDefaultPublicParameters());

/** Unset by default, so text keeps its font's natural line height. */
export const UNSET_BY_DEFAULT_PARAMS = new Set(['lineHeight']);

/** Line heights are ratios of the font size, which the name-based inference would edit as pixel lengths. */
export const chartsParamType = (property: string): ParamType | undefined =>
    property === 'lineHeight' || property.endsWith('LineHeight') ? 'ratio' : undefined;

/**
 * Their stock defaults follow another border's members, which ag-stack has no
 * variable for, so a stock theme reads them as `true`.
 */
export const MEMBER_DERIVED_BORDER_PARAMS = new Set(['scrollbarThumbHoverBorder']);

const getThemeInstance = (themeName: AgChartThemeName) => {
    const theme = _Theme.themes[themeName]?.();
    if (!theme) {
        throw new Error(`Unknown AG Charts theme "${themeName}"`);
    }
    return theme;
};

/** A stock theme's public params, in ag-stack's value format. */
export const getStackParams = (themeName: AgChartThemeName): Record<string, unknown> => {
    // Read through the public catalogue, `params` including private ones.
    const params = getThemeInstance(themeName).params as Record<string, unknown>;
    return Object.fromEntries(
        PUBLIC_PARAM_NAMES.map((property) => [
            property,
            MEMBER_DERIVED_BORDER_PARAMS.has(property) ? true : toStackParamValue(property, params[property]),
        ])
    );
};

/** An accent colour pair, narrowed to the plain colours the editor can show. */
const toAccent = ({ fill, stroke }: AgPaletteColors): PaletteAccent => ({
    fill: typeof fill === 'string' ? fill : undefined,
    stroke,
    strokeDerived: false,
});

export const isPatternFill = (fill: unknown): fill is AgPatternColor => isOperation(fill) && fill.type === 'pattern';

/**
 * The colour a palette fill stands for: itself, or the tint behind a pattern,
 * which is where the accessible themes put the series colour.
 */
const fillColor = (fill: unknown): string | undefined => {
    if (typeof fill === 'string') return fill;
    return isPatternFill(fill) && typeof fill.backgroundFill === 'string' ? fill.backgroundFill : undefined;
};

/**
 * A stock theme's palette, in the shared editor's shape. `fills` also admits
 * gradients and images, which no colour picker could edit, so such a slot is
 * dropped along with its paired stroke. A pattern keeps its colours; whether
 * patterns are drawn is a separate switch.
 */
export const getPalette = (themeName: AgChartThemeName): Palette => {
    const { fills, strokes, up, down, neutral } = getThemeInstance(themeName).palette;
    const series: SeriesColor[] = [];
    fills.forEach((rawFill, index) => {
        const fill = fillColor(rawFill);
        if (fill == null) {
            // eslint-disable-next-line no-console
            console.warn(`[charts theme builder] Theme "${themeName}" palette fill ${index} is not a plain colour`);
            return;
        }
        // Unlinked, so the stock theme's hand-tuned strokes survive as shipped.
        series.push({ fill, stroke: strokes[index] ?? fill, strokeDerived: false });
    });
    return fromSeriesColors(
        { ...EMPTY_PALETTE, up: toAccent(up), down: toAccent(down), neutral: toAccent(neutral) },
        series
    );
};

export const DEFAULT_THEME_NAME: AgChartThemeName = 'ag-default';

export const CHARTS_PARAM_DEFAULTS = getStackParams(DEFAULT_THEME_NAME);

const shadowThemes = new Map<AgChartThemeName, Theme>();

const definedParams = (params: Record<string, unknown>) =>
    Object.fromEntries(
        Object.keys(params)
            .filter((key) => params[key] !== undefined)
            .map((key) => [key, params[key]])
    );

/**
 * The shadow theme the shared model reads from for one stock theme.
 * `createSharedTheme` starts empty, so the catalogue is exactly AG Charts' params.
 */
export const getShadowTheme = (themeName: AgChartThemeName): Theme => {
    let theme = shadowThemes.get(themeName);
    if (!theme) {
        theme = createSharedTheme(themeLogger).withPart(
            // Keyed by AG Charts' names rather than ag-stack's, so the values are
            // validated at runtime through `themeLogger`.
            createPart({ feature: 'agCharts', params: definedParams(getStackParams(themeName)) })
        );
        shadowThemes.set(themeName, theme);
    }
    return theme;
};

export const hasPatternFills = (themeName: AgChartThemeName): boolean =>
    getThemeInstance(themeName).palette.fills.some(isPatternFill);

type SeriesStyles = Pick<AgChartThemePalette, 'lineDashes' | 'markerShapes'>;
const seriesStyles = new Map<AgChartThemeName, SeriesStyles>();

/** The line dash and marker shape a theme gives each series in turn. */
export const getSeriesStyles = (themeName: AgChartThemeName): SeriesStyles => {
    let styles = seriesStyles.get(themeName);
    if (!styles) {
        const { lineDashes, markerShapes } = getThemeInstance(themeName).palette;
        styles = { lineDashes, markerShapes };
        seriesStyles.set(themeName, styles);
    }
    return styles;
};

/** `ag-opal`'s patterns, recoloured per series; `ag-opal-dark` shares them. */
const PATTERN_TEMPLATES = getThemeInstance('ag-opal').palette.fills.filter(isPatternFill);

/**
 * Each series as the accessible themes draw it: a pattern in its stroke colour
 * over a tint of its fill colour.
 */
export const toPatternFills = (fills: string[], strokes: string[]): AgPatternColor[] =>
    fills.map((fill, index) => {
        const stroke = strokes[index] ?? fill;
        return {
            ...PATTERN_TEMPLATES[index % PATTERN_TEMPLATES.length],
            fill: stroke,
            stroke,
            backgroundFill: fill,
        };
    });
