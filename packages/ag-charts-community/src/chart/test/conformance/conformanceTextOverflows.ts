import type { SceneTextOwner } from '../sceneTextBoxes';

/**
 * Known text overflow defects found by the size sweep, each with the ticket that tracks it, or the finding id (F-n)
 * under which it is collated for review with Product before any ticket is raised.
 */
const DEFECTS = {
    bottomAxisTitle: 'AG-19807: the bottom axis title is drawn below the chart',
    bottomAxisTitleWrapped:
        'AG-19807: the bottom axis title is drawn below the chart, wrapped to a few characters per line (AG-19803)',
    leftAxisTitle: 'AG-19808: the rotated left axis title runs past the bottom of the chart',
    bottomTickLabels: 'AG-19809: the bottom axis tick labels are drawn below the chart',
    footnote: 'AG-19810: the footnote is drawn past the bottom of the chart',
    leftAxisTitleWrap: 'AG-19803: the left axis title wraps to a few characters per line and runs off the left edge',
    gaugeScaleLabels: 'F-1: the linear gauge scale labels are drawn past the left edge of the chart',
    polarAngleLabel: 'F-2: the polar angle axis label is drawn past the top of the chart',
    sankeyNodeLabel: 'F-3: the sankey node label is drawn past the bottom of the chart',
    gradientLegendLabels: 'F-4: the gradient legend labels are drawn past the bottom of the chart',
};

export type TextOverflowDefect = keyof typeof DEFECTS;

/**
 * A known overflow: what drew the text, whether it is drawn wrapped onto several lines, the chart edges it crosses
 * (space-separated, in the order left, top, right, bottom), and how many such texts there are (one unless given).
 */
export interface KnownTextOverflow {
    owner: SceneTextOwner;
    wrapped?: true;
    past: string;
    defect: TextOverflowDefect;
    count?: number;
}

/** The reason and ticket or finding for a known overflow, for the case's failure message. */
export function textOverflowReason(defect: TextOverflowDefect) {
    return DEFECTS[defect];
}

/** The table key for a drawn text: wrapping turns spaces into line breaks, so whitespace is ignored. */
export function textOverflowKey(text: string) {
    return text.replaceAll(/\s+/g, '');
}

/**
 * Every text the size sweep finds outside the chart today, by series type, then size, then the text as written in the
 * options (a wrapped text matches it, see {@link textOverflowKey}). The case fails when the texts outside the chart, what
 * drew them, the edges they cross or how many there are differ from this list either way, so a new overflow, or a
 * fixed one, shows in the diff.
 */
export const KNOWN_TEXT_OVERFLOWS: Record<string, Record<string, Record<string, KnownTextOverflow>>> = {
    area: {
        '150x100': { 'Total visitors': { owner: 'axis', past: 'bottom', defect: 'leftAxisTitle' } },
        '80x60': {
            'Total visitors': { owner: 'axis', past: 'bottom', defect: 'leftAxisTitle' },
            '2006': { owner: 'axis', past: 'bottom', defect: 'bottomTickLabels' },
            'Sou…': { owner: 'caption', past: 'bottom', defect: 'footnote' },
        },
    },
    bar: {
        '150x100': { '£/week': { owner: 'axis', past: 'bottom', defect: 'bottomAxisTitle' } },
        '80x60': {
            '£/week': { owner: 'axis', wrapped: true, past: 'bottom', defect: 'bottomAxisTitleWrapped' },
            '0': { owner: 'axis', past: 'bottom', defect: 'bottomTickLabels' },
            '1000': { owner: 'axis', past: 'bottom', defect: 'bottomTickLabels' },
            'Sou…': { owner: 'caption', past: 'bottom', defect: 'footnote' },
        },
    },
    bubble: {
        '150x100': { Longitude: { owner: 'axis', past: 'bottom', defect: 'bottomAxisTitle' } },
        '80x60': {
            Longitude: { owner: 'axis', wrapped: true, past: 'bottom', defect: 'bottomAxisTitleWrapped' },
            Latitude: { owner: 'axis', past: 'bottom', defect: 'leftAxisTitle' },
            '-180': { owner: 'axis', past: 'bottom', defect: 'bottomTickLabels' },
            '180': { owner: 'axis', past: 'bottom', defect: 'bottomTickLabels' },
            'Sou…': { owner: 'caption', past: 'bottom', defect: 'footnote' },
        },
    },
    donut: {
        '80x60': { 'Sou…': { owner: 'caption', past: 'bottom', defect: 'footnote' } },
    },
    histogram: {
        '150x100': {
            'Engine Size (Cubic inches)': { owner: 'axis', wrapped: true, past: 'bottom', defect: 'bottomAxisTitle' },
            Frequency: { owner: 'axis', past: 'bottom', defect: 'leftAxisTitle' },
            '0': { owner: 'axis', past: 'bottom', defect: 'bottomTickLabels' },
            '120': { owner: 'axis', past: 'bottom', defect: 'bottomTickLabels' },
            '240': { owner: 'axis', past: 'bottom', defect: 'bottomTickLabels' },
            '360': { owner: 'axis', past: 'bottom', defect: 'bottomTickLabels' },
        },
        '80x60': {
            'Engine Size (Cubic inches)': {
                owner: 'axis',
                wrapped: true,
                past: 'bottom',
                defect: 'bottomAxisTitleWrapped',
            },
            Frequency: { owner: 'axis', past: 'bottom', defect: 'leftAxisTitle' },
            '0': { owner: 'axis', past: 'bottom', defect: 'bottomTickLabels' },
            '400': { owner: 'axis', past: 'bottom', defect: 'bottomTickLabels' },
            'USA…': { owner: 'caption', past: 'bottom', defect: 'footnote' },
            'Sou…': { owner: 'caption', past: 'bottom', defect: 'footnote' },
        },
    },
    line: {
        '300x200': { 'Price in pence': { owner: 'axis', wrapped: true, past: 'left', defect: 'leftAxisTitleWrap' } },
        '150x100': {
            Date: { owner: 'axis', past: 'bottom', defect: 'bottomAxisTitle' },
            'Price in pence': { owner: 'axis', past: 'bottom', defect: 'leftAxisTitle' },
        },
        '80x60': {
            Date: { owner: 'axis', wrapped: true, past: 'bottom', defect: 'bottomAxisTitleWrapped' },
            'Price in pence': { owner: 'axis', past: 'bottom', defect: 'leftAxisTitle' },
            'Sou…': { owner: 'caption', past: 'bottom', defect: 'footnote' },
        },
    },
    pie: {
        '80x60': { 'Sou…': { owner: 'caption', past: 'bottom', defect: 'footnote' } },
    },
    scatter: {
        '300x200': { 'Height (inches)': { owner: 'axis', wrapped: true, past: 'left', defect: 'leftAxisTitleWrap' } },
        '150x100': {
            'Weight (pounds)': { owner: 'axis', wrapped: true, past: 'bottom', defect: 'bottomAxisTitle' },
            'Height (inches)': { owner: 'axis', past: 'bottom', defect: 'leftAxisTitle' },
        },
        '80x60': {
            'Weight (pounds)': { owner: 'axis', wrapped: true, past: 'bottom', defect: 'bottomAxisTitleWrapped' },
            'Height (inches)': { owner: 'axis', past: 'bottom', defect: 'leftAxisTitle' },
            '100': { owner: 'axis', past: 'bottom', defect: 'bottomTickLabels' },
            '300': { owner: 'axis', past: 'bottom', defect: 'bottomTickLabels' },
            'Sou…': { owner: 'caption', past: 'bottom', defect: 'footnote' },
        },
    },
    'linear-gauge': {
        '80x60': {
            '0': { owner: 'series', past: 'left', defect: 'gaugeScaleLabels' },
            '70': { owner: 'series', past: 'left', defect: 'gaugeScaleLabels' },
        },
    },
    nightingale: {
        '80x60': { Q1: { owner: 'axis', past: 'top', defect: 'polarAngleLabel' } },
    },
    'radar-area': {
        '80x60': { Q1: { owner: 'axis', past: 'top', defect: 'polarAngleLabel' } },
    },
    'radar-line': {
        '80x60': { Q1: { owner: 'axis', past: 'top', defect: 'polarAngleLabel' } },
    },
    'radial-column': {
        '80x60': { Q1: { owner: 'axis', past: 'top', defect: 'polarAngleLabel' } },
    },
    sankey: {
        '150x100': { 'N. Am…': { owner: 'series', past: 'bottom', defect: 'sankeyNodeLabel' } },
    },
    sunburst: {
        '80x60': {
            'Are…': { owner: 'caption', past: 'bottom', defect: 'footnote' },
            '0': { owner: 'legend', past: 'bottom', defect: 'gradientLegendLabels' },
        },
    },
    treemap: {
        '80x60': {
            'Are…': { owner: 'caption', past: 'bottom', defect: 'footnote' },
            '0': { owner: 'legend', past: 'bottom', defect: 'gradientLegendLabels' },
            '5': { owner: 'legend', past: 'bottom', defect: 'gradientLegendLabels' },
        },
    },
};
