import {
    type Palette,
    type StrokeDirection,
    paletteIsEmpty,
    toThemePalette,
} from '@ag-website-shared/components/theme-builder/palette';

import type {
    AgChartTheme,
    AgChartThemeName,
    AgChartThemeOverrides,
    AgChartThemePalette,
    AgChartThemeParams,
} from 'ag-charts-community';

import { hasPatternFills, toPatternFills } from './chartsTheme';

/**
 * The outbound half of the shadow-theme adapter (see `chartsTheme.ts`): the
 * builder's ag-stack-shaped param values back into an `AgChartTheme`. The two
 * formats line up on references, borders and font families; only lengths and
 * composite members differ, both handled below.
 */

/** `"4px"` -> `4`. AG Charts takes plain numbers for pixel lengths. */
const toPixelSize = (value: string): number | string => {
    const match = /^(-?[\d.]+)px$/.exec(value.trim());
    return match ? parseFloat(match[1]) : value;
};

const isPlainObject = (value: unknown): value is Record<string, any> =>
    typeof value === 'object' && value != null && !Array.isArray(value);

const LENGTH_SUFFIXES = ['Radius', 'Width', 'Size', 'Padding', 'Spacing', 'Thickness'];
const isLengthParam = (property: string) => LENGTH_SUFFIXES.some((suffix) => property.endsWith(suffix));

const toChartParamValue = (property: string, value: unknown): unknown => {
    if (value == null) return value;

    if (property.toLowerCase().endsWith('fontfamily')) {
        // Untouched, `{ googleFont }` included: AG Charts reads that form and
        // imports the family, which a bare family name would not.
        return value;
    }

    if (typeof value === 'string' && isLengthParam(property)) {
        return toPixelSize(value);
    }

    if (isPlainObject(value)) {
        // A reference passes through; a composite's members need the same
        // treatment. `style` has no AG Charts equivalent, so it is dropped, as
        // is a width reference, which AG Charts cannot take: unset, it keeps its stock value.
        if ('ref' in value) return value;
        return Object.fromEntries(
            Object.keys(value)
                .filter((key) => key !== 'style' && !(key === 'width' && isPlainObject(value[key])))
                .map((key) => [key, toChartParamValue(key === 'width' ? `${key}Width` : key, value[key])])
        );
    }

    return value;
};

/**
 * Convert the builder's overridden params into `AgChartTheme.params`, dropping
 * any the user has not set so the snippet only carries real customisations.
 */
const toChartThemeParams = (overriddenParams: Record<string, unknown>): AgChartThemeParams =>
    Object.fromEntries(
        Object.keys(overriddenParams)
            .filter((property) => overriddenParams[property] != null)
            .map((property) => [property, toChartParamValue(property, overriddenParams[property])])
    );

export type ChartsThemeSelection = {
    baseTheme: AgChartThemeName;
    params: Record<string, unknown>;
    palette: Palette;
    /** Which way linked strokes move from their fill; see `useStrokeDirection`. */
    strokeDirection?: StrokeDirection;
    /** Draw each series as the accessible themes do; see `toPatternFills`. */
    patternFills?: boolean;
};

const toChartThemePalette = (
    palette: Palette,
    strokeDirection: StrokeDirection | undefined,
    patternFills: boolean | undefined
): AgChartThemePalette => {
    // Through `toThemePalette`, which drops the editor's own bookkeeping.
    const themePalette = toThemePalette(palette, strokeDirection);
    // The strokes stay: they still outline each series, as well as drawing its pattern.
    return patternFills
        ? { ...themePalette, fills: toPatternFills(themePalette.fills, themePalette.strokes) }
        : themePalette;
};

// A pattern is unreadable at marker size. The accessible themes fill markers solid
// in its stroke colour; any other base theme has to be told to.
const SOLID_MARKER_FILL = { fill: { type: 'solid' } } as const;
const SOLID_MARKER_OVERRIDES: AgChartThemeOverrides = {
    line: { series: { marker: SOLID_MARKER_FILL } },
    area: { series: { marker: SOLID_MARKER_FILL } },
    scatter: { series: SOLID_MARKER_FILL },
    'radar-line': { series: { marker: SOLID_MARKER_FILL } },
};

export const toChartTheme = ({
    baseTheme,
    params,
    palette,
    strokeDirection,
    patternFills,
}: ChartsThemeSelection): AgChartTheme => {
    const themeParams = toChartThemeParams(params);
    const hasPalette = !paletteIsEmpty(palette);
    return {
        baseTheme,
        ...(Object.keys(themeParams).length > 0 ? { params: themeParams } : {}),
        ...(hasPalette ? { palette: toChartThemePalette(palette, strokeDirection, patternFills) } : {}),
        ...(hasPalette && patternFills && !hasPatternFills(baseTheme) ? { overrides: SOLID_MARKER_OVERRIDES } : {}),
    };
};

/** A font family such as "Bob's Sans" has to survive the switch to single quotes. */
const toSingleQuoted = (value: string) => `'${value.replaceAll(/[\\']/g, '\\$&').replaceAll('\n', '\\n')}'`;

/**
 * Render the selection as the theme object a user would paste into their app.
 * AG Charts themes are plain options objects, so unlike grid and Studio there is
 * no builder chain to emit - which also means no import statement is needed.
 */
export const renderChartsThemeCode = (selection: ChartsThemeSelection): string => {
    const theme = toChartTheme(selection);
    const json = JSON.stringify(theme, null, 4)
        // quoted keys read as JSON rather than as the JS object users write
        .replaceAll(/^(\s+)"([A-Za-z_$][\w$]*)":/gm, '$1$2:')
        .replaceAll(/"(?:[^"\\]|\\.)*"/g, (literal) => toSingleQuoted(JSON.parse(literal)));
    return ['// pass myTheme to the `theme` option of your chart', `export const myTheme = ${json};`, ''].join('\n');
};
