/**
 * The theme contact sheet label contrast check, with its known shortfalls per theme.
 *
 * F-<n> ids in this file are findings listed in AG-19872 (https://ag-grid.atlassian.net/browse/AG-19872), awaiting
 * Product review.
 */
import type { AgChartInstance } from 'ag-charts-community';
import {
    LABEL_CONTRAST_THRESHOLDS,
    describeLabels,
    labelsBelowThreshold,
    measureSeriesLabelContrast,
} from 'ag-charts-community-test';

/** The part of a `ThemeSheetCheck` this check uses, declared here because `themeContactSheet.ts` imports this file. */
interface LabelContrastCheck {
    name: string;
    applies: (tile: { name: string }) => boolean;
    run: (render: { theme: string; tile: { name: string }; chart: AgChartInstance }) => void;
}

type ContrastTheme = keyof typeof LABEL_CONTRAST_THRESHOLDS;

/** Why some labels in a tile are below the theme's threshold today, and which labels, by text. */
interface Exemption {
    reason: string;
    labels: string[];
}

const F9 = 'F-9: the value label over the bar gradient';
const F10 = "F-10: inside labels over the theme's fills";
const F11 = 'F-11: stage labels';
/** Labels on a readable background whose glyphs cross a line, stroke, marker or hatch pattern drawn beneath them. */
const F18 = 'F-18: glyphs cross a line, stroke, marker or hatch pattern beneath the label';
const PIE_FIXTURE_COLOURS = "the fixture's own fills and white sector labels";

/**
 * Labels below the theme's threshold today, by theme and tile name, with the ticket, finding or reason. A label more than
 * `BAND` below the threshold must be listed, and a listed label more than `BAND` above it must be removed. Measured on
 * Linux, the CI platform; glyph rasterisation on macOS may move a label near the threshold across it.
 */
export const LABEL_CONTRAST_EXEMPTIONS: Partial<Record<ContrastTheme, Record<string, Exemption>>> = {
    'ag-default-dark': {
        area: { reason: "AG-19811: labels over the theme's own area fill", labels: ['14', '16', '20', '24'] },
        heatmap: {
            reason: "AG-19811: labels over the theme's own cell colours",
            labels: ['12', '14', '16', '18', '20', '24', '30'],
        },
        histogram: {
            reason: "the fixture's fillOpacity of 0.5 on the theme's fills",
            labels: ['28', '36', '43', '61'],
        },
        line: { reason: F18, labels: ['14', '18'] },
        pie: { reason: PIE_FIXTURE_COLOURS, labels: ['2,274,000', '4,159,000'] },
    },
    'ag-opal': {
        line: { reason: F18, labels: ['14', '16', '36'] },
        'linear-gauge': { reason: F9, labels: ['80'] },
        'map-line': { reason: F18, labels: ['M1', 'M18', 'M20', 'M3', 'M5', 'M6', 'M8'] },
        nightingale: { reason: F18, labels: ['3'] },
        pie: { reason: PIE_FIXTURE_COLOURS, labels: ['4,159,000'] },
        'radial-bar': { reason: F10, labels: ['3', '5', '8'] },
    },
    'ag-opal-dark': {
        area: { reason: F18, labels: ['24', '36'] },
        'cone-funnel': { reason: F11, labels: ['100', '20', '60'] },
        line: { reason: F18, labels: ['14', '16', '20', '36'] },
        'linear-gauge': { reason: F9, labels: ['80'] },
        'map-line': { reason: F18, labels: ['M1', 'M18', 'M20', 'M3', 'M5', 'M6', 'M8'] },
        nightingale: { reason: F18, labels: ['3'] },
        'radial-bar': { reason: F10, labels: ['3', '5', '8'] },
        'radial-column': { reason: F18, labels: ['5'] },
        sankey: { reason: F18, labels: ['Co…'] },
    },
    'ag-opal-financial-dark': {
        area: { reason: F18, labels: ['14', '36'] },
        'cone-funnel': { reason: F11, labels: ['100', '20', '60'] },
        line: { reason: F18, labels: ['14', '16', '18'] },
        'linear-gauge': { reason: F9, labels: ['80'] },
        'map-line': { reason: F18, labels: ['M1', 'M18', 'M20', 'M3', 'M5', 'M6', 'M60', 'M8'] },
        nightingale: { reason: F18, labels: ['5', '8'] },
        'radial-bar': { reason: F10, labels: ['3', '5', '8'] },
        'radial-column': { reason: F18, labels: ['5'] },
        sankey: { reason: F18, labels: ['Conv…'] },
    },
};

/** How far either side of the threshold a label may measure without changing whether it is exempt, for font differences. */
const BAND = 0.1;

/** Tiles of series types that have no label option. */
const UNLABELLED_TILES = new Set([
    'box-plot',
    'candlestick',
    'hlc',
    'ohlc',
    'map-line-background',
    'map-shape-background',
]);

const CHORD_LABELS_DROPPED = 'at 400x300 the label inset leaves too little ring radius for any chord label';
const BUBBLE_LABELS_MISSING = 'bubble draws no labels in this theme at 400x300';

/** Tiles that draw no labels in a theme, with why. An entry fails once the tile draws labels. */
export const LABELS_MISSING: Partial<Record<ContrastTheme, Record<string, string>>> = {
    'ag-default': { chord: CHORD_LABELS_DROPPED },
    'ag-default-dark': { chord: CHORD_LABELS_DROPPED },
    'ag-opal': { chord: CHORD_LABELS_DROPPED, bubble: BUBBLE_LABELS_MISSING },
    'ag-opal-dark': { chord: CHORD_LABELS_DROPPED, bubble: BUBBLE_LABELS_MISSING },
};

export const LABEL_CONTRAST_CHECK: LabelContrastCheck = {
    name: 'series labels contrast with what they are drawn over',
    applies: ({ name }) => !UNLABELLED_TILES.has(name),
    run: ({ theme, tile, chart }) => {
        expect(Object.keys(LABEL_CONTRAST_THRESHOLDS)).toContain(theme);
        const measured = measureSeriesLabelContrast(chart);
        const threshold = LABEL_CONTRAST_THRESHOLDS[theme as ContrastTheme];
        const exempt = LABEL_CONTRAST_EXEMPTIONS[theme as ContrastTheme]?.[tile.name]?.labels ?? [];
        const missing = LABELS_MISSING[theme as ContrastTheme]?.[tile.name];
        const below = threshold == null ? [] : labelsBelowThreshold(measured, threshold, BAND);
        const notClear = threshold == null ? [] : labelsBelowThreshold(measured, threshold, -BAND);
        const notClearTexts = new Set(notClear.map(({ text }) => text));

        expect({ drawn: measured.length > 0, missing }).toEqual({ drawn: missing == null, missing });
        const unlisted = [...new Set(below.map(({ text }) => text))].filter((text) => !exempt.includes(text));
        const fixed = exempt.filter((text) => !notClearTexts.has(text));
        // `worst` is the same on both sides, so the failure diff shows the measured ratios beside the labels.
        const worst = describeLabels(notClear);
        expect({ unlisted, fixed, worst }).toEqual({ unlisted: [], fixed: [], worst });
    },
};
