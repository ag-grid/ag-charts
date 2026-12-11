import type { AgChartInstance } from 'ag-charts-community';
import { LABEL_CONTRAST_THRESHOLDS, labelsBelowThreshold, measureSeriesLabelContrast } from 'ag-charts-community-test';

/** The part of a `ThemeSheetCheck` this check uses, declared here because `themeContactSheet.ts` imports this file. */
interface LabelContrastCheck {
    name: string;
    applies: (tile: { name: string }) => boolean;
    run: (render: { theme: string; tile: { name: string }; chart: AgChartInstance }) => void;
}

type ContrastTheme = keyof typeof LABEL_CONTRAST_THRESHOLDS;

const FINDINGS = {
    linearGauge: 'F-9: the value label over the bar gradient',
    radialBar: "F-10: inside labels over the theme's fills",
    coneFunnel: 'F-11: stage labels',
    sunburst: 'F-12: a truncated segment label',
};

const PIE_FIXTURE_COLOURS = "the fixture's own fills and white sector labels";

/**
 * Tiles whose labels are below the theme's threshold today, by theme and tile name, with the ticket, finding or reason.
 * An entry fails once the labels pass, so that it is removed.
 */
export const LABEL_CONTRAST_EXEMPTIONS: Partial<Record<ContrastTheme, Record<string, string>>> = {
    'ag-default-dark': {
        area: "AG-19811: labels over the theme's own area fill",
        heatmap: "AG-19811: labels over the theme's own cell colours",
        histogram: "the fixture's fillOpacity of 0.5 on the theme's fills",
        pie: PIE_FIXTURE_COLOURS,
    },
    'ag-opal': { 'linear-gauge': FINDINGS.linearGauge, pie: PIE_FIXTURE_COLOURS, 'radial-bar': FINDINGS.radialBar },
    'ag-opal-dark': {
        'cone-funnel': FINDINGS.coneFunnel,
        'linear-gauge': FINDINGS.linearGauge,
        'radial-bar': FINDINGS.radialBar,
    },
    'ag-opal-financial-dark': {
        'cone-funnel': FINDINGS.coneFunnel,
        'linear-gauge': FINDINGS.linearGauge,
        'radial-bar': FINDINGS.radialBar,
        sunburst: FINDINGS.sunburst,
    },
};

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
        const measured = measureSeriesLabelContrast(chart);
        const threshold = LABEL_CONTRAST_THRESHOLDS[theme as ContrastTheme];
        const below = threshold == null ? [] : labelsBelowThreshold(measured, threshold);
        const exemption = LABEL_CONTRAST_EXEMPTIONS[theme as ContrastTheme]?.[tile.name];
        const missing = LABELS_MISSING[theme as ContrastTheme]?.[tile.name];

        expect({ drawn: measured.length > 0, missing }).toEqual({ drawn: missing == null, missing });
        expect({ exempt: exemption != null, below }).toEqual({ exempt: below.length > 0, below });
    },
};
