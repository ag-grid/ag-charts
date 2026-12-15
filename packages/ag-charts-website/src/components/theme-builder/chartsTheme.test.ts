import { paramValueToCss } from '@ag-website-shared/theming/api';
import { describe, expect, it } from 'vitest';

import { type AgChartThemeName, _Theme } from 'ag-charts-community';

import {
    CHARTS_PARAM_DEFAULTS,
    MEMBER_DERIVED_BORDER_PARAMS,
    PUBLIC_PARAM_NAMES,
    UNSET_BY_DEFAULT_PARAMS,
    chartsParamType,
    getPalette,
    getStackParams,
    isPatternFill,
    toPatternFills,
    toStackParamValue,
} from './chartsTheme';

// The registry's type makes every entry optional and admits sentinel keys
// ('undefined', 'null') that the literal itself never populates.
const STOCK_THEMES = Object.entries(_Theme.themes) as [
    AgChartThemeName,
    () => InstanceType<typeof _Theme.ChartTheme>,
][];

/**
 * The shadow theme only works while the two representations agree. These tests
 * guard the seam: that every AG Charts default survives translation, and that
 * the colour arithmetic means the same thing on both sides.
 */
describe('AG Charts param translation', () => {
    it('translates every public param default to a value the theming engine accepts', () => {
        const rejected = PUBLIC_PARAM_NAMES.filter(
            (property) =>
                !UNSET_BY_DEFAULT_PARAMS.has(property) &&
                paramValueToCss(property, CHARTS_PARAM_DEFAULTS[property], null) === false
        );
        expect(rejected).toEqual([]);
    });

    it('drops no param on the way through', () => {
        const dropped = PUBLIC_PARAM_NAMES.filter((property) => CHARTS_PARAM_DEFAULTS[property] === undefined);
        expect(dropped).toEqual([...UNSET_BY_DEFAULT_PARAMS]);
    });

    it('edits line heights as ratios', () => {
        const lineHeights = PUBLIC_PARAM_NAMES.filter((property) => /lineHeight$/i.test(property));
        expect(lineHeights.length).toBeGreaterThan(1);
        expect(lineHeights.filter((property) => chartsParamType(property) !== 'ratio')).toEqual([]);
    });

    it('handles every operation AG Charts uses in its param defaults', () => {
        // Fails loudly if a new `$operation` appears, rather than translating it
        // to something plausible but wrong.
        const operations = new Set<string>();
        for (const [, createTheme] of STOCK_THEMES) {
            const params = createTheme().params as Record<string, unknown>;
            for (const property of PUBLIC_PARAM_NAMES) {
                if (MEMBER_DERIVED_BORDER_PARAMS.has(property)) continue;
                collectOperations(params[property], operations);
            }
        }
        expect([...operations].sort()).toEqual([
            '$foregroundBackgroundMix',
            '$mix',
            '$multiply',
            '$opacity',
            '$ref',
            '$rem',
        ]);
    });

    describe('colour references', () => {
        it('maps $ref to a plain reference', () => {
            expect(toStackParamValue('axisLineColor', { $ref: 'borderColor' })).toEqual({ ref: 'borderColor' });
        });

        it('maps $foregroundBackgroundMix to the foreground weight over the background', () => {
            // AG Charts computes mix(foreground, background, 1 - ratio), so the
            // ratio is the weight of the foreground - ag-stack's `mix` exactly.
            expect(toStackParamValue('borderColor', { $foregroundBackgroundMix: 0.15 })).toEqual({
                ref: 'foregroundColor',
                mix: 0.15,
                onto: 'backgroundColor',
            });
        });

        it('inverts $mix, whose ratio runs the other way', () => {
            // mix(a, b, t) lerps a -> b, so `a` carries a weight of 1 - t.
            expect(
                toStackParamValue('subtleTextColor', {
                    $mix: [{ $ref: 'textColor' }, { $ref: 'chartBackgroundColor' }, 0.38],
                })
            ).toEqual({ ref: 'textColor', mix: 0.62, onto: 'chartBackgroundColor' });
        });

        it('maps $opacity to a mix onto transparent', () => {
            expect(
                toStackParamValue('seriesLabelInsideBackgroundColor', {
                    $opacity: [{ $ref: 'chartBackgroundColor' }, 0.7],
                })
            ).toEqual({ ref: 'chartBackgroundColor', mix: 0.7 });
        });

        it('maps $rem to a calculation from the font size it scales', () => {
            expect(toStackParamValue('titleFontSize', { $rem: 1.5 })).toEqual({ calc: 'fontSize * 1.5' });
            expect(toStackParamValue('titleFontSize', { $rem: [2, 'chromeFontSize'] })).toEqual({
                calc: 'chromeFontSize * 2',
            });
        });

        it('retargets AG Charts CSS variables so the editors can resolve them', () => {
            expect(toStackParamValue('focusShadow', '0 0 0 3px var(--ag-charts-accent-color)')).toBe(
                '0 0 0 3px var(--ag-accent-color)'
            );
        });

        it('maps $multiply to a calculated length', () => {
            expect(
                toStackParamValue('colorPickerColorBorderRadius', { $multiply: [0.5, { $ref: 'borderRadius' }] })
            ).toEqual({ calc: 'borderRadius * 0.5' });
        });

        it('translates the members of a composite param', () => {
            expect(toStackParamValue('buttonBorder', { color: { $ref: 'borderColor' }, width: 1 })).toEqual({
                color: { ref: 'borderColor' },
                width: 1,
            });
        });
    });

    describe('stock themes', () => {
        it('reads params for every stock theme', () => {
            for (const [themeName] of STOCK_THEMES) {
                const params = getStackParams(themeName);
                expect(Object.keys(params)).toHaveLength(PUBLIC_PARAM_NAMES.length);
            }
        });

        it('reads every fill of each plain-colour or patterned stock palette', () => {
            // A pattern is read as the colour behind it; only gradients and images are dropped.
            const editableThemes = STOCK_THEMES.filter(([, createTheme]) =>
                createTheme().palette.fills.every((fill) => typeof fill === 'string' || isPatternFill(fill))
            );
            expect(editableThemes.map(([themeName]) => themeName)).toEqual(
                expect.arrayContaining(['ag-default', 'ag-opal', 'ag-opal-dark'])
            );

            for (const [themeName, createTheme] of editableThemes) {
                const palette = getPalette(themeName);
                // Fills and strokes are index-paired, which the palette editor
                // relies on to keep a series' two colours together.
                expect(palette.strokes).toHaveLength(palette.fills.length);
                expect(palette.fills).toHaveLength(createTheme().palette.fills.length);
            }
        });

        it('reads a border derived from another border as `true`', () => {
            for (const [themeName] of STOCK_THEMES) {
                const params = getStackParams(themeName);
                for (const property of MEMBER_DERIVED_BORDER_PARAMS) {
                    expect(params[property]).toBe(true);
                }
            }
        });

        it('reads the scrollbar track and thumb borders with their colour and width', () => {
            const params = getStackParams('ag-default');
            for (const property of ['scrollbarTrackBorder', 'scrollbarThumbBorder']) {
                expect(params[property]).toEqual({
                    color: { ref: 'borderColor', mix: expect.any(Number), onto: 'foregroundColor' },
                    width: { ref: 'borderWidth' },
                });
            }
        });
    });
});

const collectOperations = (value: unknown, into: Set<string>) => {
    if (typeof value !== 'object' || value == null) return;
    if (Array.isArray(value)) {
        value.forEach((member) => collectOperations(member, into));
        return;
    }
    for (const [key, member] of Object.entries(value)) {
        if (key.startsWith('$')) into.add(key);
        collectOperations(member, into);
    }
};

describe('pattern fills', () => {
    it.each(['ag-opal', 'ag-opal-dark'] as const)('reads the colours behind the %s patterns', (themeName) => {
        const { fills, strokes } = _Theme.themes[themeName]!().palette;
        const palette = getPalette(themeName);
        expect(palette.fills).toEqual(fills.map((fill) => (isPatternFill(fill) ? fill.backgroundFill : fill)));
        expect(palette.strokes).toEqual(strokes);
    });

    it.each(['ag-opal', 'ag-opal-dark'] as const)(
        'redraws the %s patterns exactly from its own colours',
        (themeName) => {
            const { fills, strokes } = getPalette(themeName);
            expect(toPatternFills(fills, strokes)).toEqual(_Theme.themes[themeName]!().palette.fills);
        }
    );

    it('draws each pattern in its stroke over a tint of its fill, cycling the patterns', () => {
        const fills = Array.from({ length: 12 }, (_, index) => `#0000${index.toString(16).padStart(2, '0')}`);
        const strokes = fills.map((fill) => fill.replace('#0000', '#ff00'));
        const patterns = toPatternFills(fills, strokes);

        expect(patterns[0]).toMatchObject({ type: 'pattern', fill: strokes[0], stroke: strokes[0] });
        expect(patterns[0].backgroundFill).toBe(fills[0]);
        const stockPatternCount = _Theme.themes['ag-opal']!().palette.fills.filter(isPatternFill).length;
        expect(patterns[stockPatternCount].pattern).toBe(patterns[0].pattern);
        expect(patterns[stockPatternCount].backgroundFill).toBe(fills[stockPatternCount]);
    });
});
