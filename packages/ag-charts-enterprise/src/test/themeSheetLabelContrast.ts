/** The theme contact sheet label contrast check, with its known shortfalls per theme. */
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
    applies: (tile: { name: string }, theme: string) => boolean;
    run: (render: { theme: string; tile: { name: string }; chart: AgChartInstance }) => void;
}

type ContrastTheme = keyof typeof LABEL_CONTRAST_THRESHOLDS;

/** Why some labels in a tile are below the theme's threshold today, and which labels, by text. */
interface Exemption {
    reason: string;
    labels: string[];
}

const GAUGE_LABEL = 'AG-19920: the value label over the bar gradient';
const RADIAL_BAR_LABELS = "AG-19921: inside labels over the theme's fills";
const CONE_FUNNEL_LABELS = 'AG-19922: stage labels';
/** Labels on a readable background whose glyphs cross a line, stroke, marker or hatch pattern drawn beneath them. */
const CROSSED_LABELS = 'AG-19923: glyphs cross a line, stroke, marker or hatch pattern beneath the label';
const PIE_FIXTURE_COLOURS = "the fixture's own fills and white sector labels";

/**
 * Labels below the theme's threshold today, by theme and tile name, with the ticket or reason. A label more than
 * `BAND` below the threshold must be listed, and a listed label more than `BAND` above it must be removed. Measured on
 * Linux, the CI platform; glyph rasterisation on macOS may move a label near the threshold across it.
 */
export const LABEL_CONTRAST_EXEMPTIONS: Partial<Record<ContrastTheme, Record<string, Exemption>>> = {
    'ag-opal': {
        line: { reason: CROSSED_LABELS, labels: ['14', '16', '36'] },
        'linear-gauge': { reason: GAUGE_LABEL, labels: ['80'] },
        'map-line': { reason: CROSSED_LABELS, labels: ['M1', 'M18', 'M20', 'M3', 'M5', 'M6', 'M8'] },
        nightingale: { reason: CROSSED_LABELS, labels: ['3'] },
        pie: { reason: PIE_FIXTURE_COLOURS, labels: ['4,159,000'] },
        'radial-bar': { reason: RADIAL_BAR_LABELS, labels: ['3', '5', '8'] },
    },
    'ag-opal-dark': {
        area: { reason: CROSSED_LABELS, labels: ['24', '36'] },
        'cone-funnel': { reason: CONE_FUNNEL_LABELS, labels: ['100', '20', '60'] },
        line: { reason: CROSSED_LABELS, labels: ['14', '16', '20', '36'] },
        'linear-gauge': { reason: GAUGE_LABEL, labels: ['80'] },
        'map-line': { reason: CROSSED_LABELS, labels: ['M1', 'M18', 'M20', 'M3', 'M5', 'M6', 'M8'] },
        nightingale: { reason: CROSSED_LABELS, labels: ['3'] },
        'radial-bar': { reason: RADIAL_BAR_LABELS, labels: ['3', '5', '8'] },
        'radial-column': { reason: CROSSED_LABELS, labels: ['5'] },
        sankey: { reason: CROSSED_LABELS, labels: ['Co…'] },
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
    'ag-opal': { chord: CHORD_LABELS_DROPPED, bubble: BUBBLE_LABELS_MISSING },
    'ag-opal-dark': { chord: CHORD_LABELS_DROPPED, bubble: BUBBLE_LABELS_MISSING },
};

export const LABEL_CONTRAST_CHECK: LabelContrastCheck = {
    name: 'series labels contrast with what they are drawn over',
    applies: ({ name }, theme) => theme in LABEL_CONTRAST_THRESHOLDS && !UNLABELLED_TILES.has(name),
    run: ({ theme, tile, chart }) => {
        const measured = measureSeriesLabelContrast(chart);
        const threshold = LABEL_CONTRAST_THRESHOLDS[theme as ContrastTheme];
        const exempt = LABEL_CONTRAST_EXEMPTIONS[theme as ContrastTheme]?.[tile.name]?.labels ?? [];
        const missing = LABELS_MISSING[theme as ContrastTheme]?.[tile.name];
        const below = labelsBelowThreshold(measured, threshold, BAND);
        const notClear = labelsBelowThreshold(measured, threshold, -BAND);
        const notClearTexts = new Set(notClear.map(({ text }) => text));

        expect({ drawn: measured.length > 0, missing }).toEqual({ drawn: missing == null, missing });
        const unlisted = [...new Set(below.map(({ text }) => text))].filter((text) => !exempt.includes(text));
        const fixed = exempt.filter((text) => !notClearTexts.has(text));
        // `worst` is the same on both sides, so the failure diff shows the measured ratios beside the labels.
        const worst = describeLabels(notClear);
        expect({ unlisted, fixed, worst }).toEqual({ unlisted: [], fixed: [], worst });
    },
};
