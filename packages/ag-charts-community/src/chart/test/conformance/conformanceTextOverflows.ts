/** Known text overflow defects found by the size sweep, each with the ticket or review finding that tracks it. */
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

/** A known overflow: the chart edges the text crosses, space-separated in the order left, top, right, bottom. */
export interface KnownTextOverflow {
    past: string;
    defect: TextOverflowDefect;
}

/** The reason and ticket for a known overflow, for the case's failure message. */
export function textOverflowReason(defect: TextOverflowDefect) {
    return DEFECTS[defect];
}

/**
 * Every text the size sweep finds outside the chart today, by series type, then size, then text. The case fails when the
 * texts outside the chart, or the edges they cross, differ from this list either way, so a new overflow, or a fixed one,
 * shows in the diff.
 */
export const KNOWN_TEXT_OVERFLOWS: Record<string, Record<string, Record<string, KnownTextOverflow>>> = {
    area: {
        '150x100': { 'Total visitors': { past: 'bottom', defect: 'leftAxisTitle' } },
        '80x60': {
            'Total visitors': { past: 'bottom', defect: 'leftAxisTitle' },
            '2006': { past: 'bottom', defect: 'bottomTickLabels' },
            'Sou…': { past: 'bottom', defect: 'footnote' },
        },
    },
    bar: {
        '150x100': { '£/week': { past: 'bottom', defect: 'bottomAxisTitle' } },
        '80x60': {
            '£/wee\nk': { past: 'bottom', defect: 'bottomAxisTitleWrapped' },
            '0': { past: 'bottom', defect: 'bottomTickLabels' },
            '1000': { past: 'bottom', defect: 'bottomTickLabels' },
            'Sou…': { past: 'bottom', defect: 'footnote' },
        },
    },
    bubble: {
        '150x100': { Longitude: { past: 'bottom', defect: 'bottomAxisTitle' } },
        '80x60': {
            'Lo\nng\nitu\nde': { past: 'bottom', defect: 'bottomAxisTitleWrapped' },
            Latitude: { past: 'bottom', defect: 'leftAxisTitle' },
            '-180': { past: 'bottom', defect: 'bottomTickLabels' },
            '180': { past: 'bottom', defect: 'bottomTickLabels' },
            'Sou…': { past: 'bottom', defect: 'footnote' },
        },
    },
    donut: {
        '80x60': { 'Sou…': { past: 'bottom', defect: 'footnote' } },
    },
    histogram: {
        '150x100': {
            'Engine Size\n(Cubic\ninches)': { past: 'bottom', defect: 'bottomAxisTitle' },
            Frequency: { past: 'bottom', defect: 'leftAxisTitle' },
            '0': { past: 'bottom', defect: 'bottomTickLabels' },
            '120': { past: 'bottom', defect: 'bottomTickLabels' },
            '240': { past: 'bottom', defect: 'bottomTickLabels' },
            '360': { past: 'bottom', defect: 'bottomTickLabels' },
        },
        '80x60': {
            'En\ngi\nne\nSi\nze\n(C\nub\nic i\nnc\nhe\ns)': { past: 'bottom', defect: 'bottomAxisTitleWrapped' },
            Frequency: { past: 'bottom', defect: 'leftAxisTitle' },
            '0': { past: 'bottom', defect: 'bottomTickLabels' },
            '400': { past: 'bottom', defect: 'bottomTickLabels' },
            'USA…': { past: 'bottom', defect: 'footnote' },
            'Sou…': { past: 'bottom', defect: 'footnote' },
        },
    },
    line: {
        '300x200': { 'Pri\nce\nin\npe\nnc\ne': { past: 'left', defect: 'leftAxisTitleWrap' } },
        '150x100': {
            Date: { past: 'bottom', defect: 'bottomAxisTitle' },
            'Price in pence': { past: 'bottom', defect: 'leftAxisTitle' },
        },
        '80x60': {
            'D\nat\ne': { past: 'bottom', defect: 'bottomAxisTitleWrapped' },
            'Price in pence': { past: 'bottom', defect: 'leftAxisTitle' },
            'Sou…': { past: 'bottom', defect: 'footnote' },
        },
    },
    pie: {
        '80x60': { 'Sou…': { past: 'bottom', defect: 'footnote' } },
    },
    scatter: {
        '300x200': { 'He\nigh\nt (i\nnc\nhe\ns)': { past: 'left', defect: 'leftAxisTitleWrap' } },
        '150x100': {
            'Weight\n(pounds)': { past: 'bottom', defect: 'bottomAxisTitle' },
            'Height (inches)': { past: 'bottom', defect: 'leftAxisTitle' },
        },
        '80x60': {
            'W\nei\ngh\nt (\npo\nun\nds\n)': { past: 'bottom', defect: 'bottomAxisTitleWrapped' },
            'Height (inches)': { past: 'bottom', defect: 'leftAxisTitle' },
            '100': { past: 'bottom', defect: 'bottomTickLabels' },
            '300': { past: 'bottom', defect: 'bottomTickLabels' },
            'Sou…': { past: 'bottom', defect: 'footnote' },
        },
    },
    'linear-gauge': {
        '80x60': {
            '0': { past: 'left', defect: 'gaugeScaleLabels' },
            '70': { past: 'left', defect: 'gaugeScaleLabels' },
        },
    },
    nightingale: {
        '80x60': { Q1: { past: 'top', defect: 'polarAngleLabel' } },
    },
    'radar-area': {
        '80x60': { Q1: { past: 'top', defect: 'polarAngleLabel' } },
    },
    'radar-line': {
        '80x60': { Q1: { past: 'top', defect: 'polarAngleLabel' } },
    },
    'radial-column': {
        '80x60': { Q1: { past: 'top', defect: 'polarAngleLabel' } },
    },
    sankey: {
        '150x100': { 'N. Am…': { past: 'bottom', defect: 'sankeyNodeLabel' } },
    },
    sunburst: {
        '80x60': {
            'Are…': { past: 'bottom', defect: 'footnote' },
            '0': { past: 'bottom', defect: 'gradientLegendLabels' },
        },
    },
    treemap: {
        '80x60': {
            'Are…': { past: 'bottom', defect: 'footnote' },
            '0': { past: 'bottom', defect: 'gradientLegendLabels' },
            '5': { past: 'bottom', defect: 'gradientLegendLabels' },
        },
    },
};
