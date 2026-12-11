/** Known text overflow defects found by the size sweep, each with the ticket that tracks it. */
const DEFECTS = {
    bottomAxisTitle: 'AG-19807: the bottom axis title is drawn below the chart',
    bottomAxisTitleWrapped:
        'AG-19807: the bottom axis title is drawn below the chart, wrapped to a few characters per line (AG-19803)',
    leftAxisTitle: 'AG-19808: the rotated left axis title runs past the bottom of the chart',
    bottomTickLabels: 'AG-19809: the bottom axis tick labels are drawn below the chart',
    footnote: 'AG-19810: the footnote is drawn past the bottom of the chart',
    leftAxisTitleWrap: 'AG-19803: the left axis title wraps to a few characters per line and runs off the left edge',
};

export type TextOverflowDefect = keyof typeof DEFECTS;

/** The reason and ticket for a known overflow, for the case's failure message. */
export function textOverflowReason(defect: TextOverflowDefect) {
    return DEFECTS[defect];
}

/**
 * Every text the size sweep finds outside the chart today, by series type, then size, then text. The case fails when the
 * texts outside the chart differ from this list either way, so a new overflow, or a fixed one, shows in the diff.
 */
export const KNOWN_TEXT_OVERFLOWS: Record<string, Record<string, Record<string, TextOverflowDefect>>> = {
    area: {
        '150x100': { 'Total visitors': 'leftAxisTitle' },
        '80x60': { 'Total visitors': 'leftAxisTitle', '2006': 'bottomTickLabels', 'Sou…': 'footnote' },
    },
    bar: {
        '150x100': { '£/week': 'bottomAxisTitle' },
        '80x60': { '£/wee\nk': 'bottomAxisTitleWrapped', '0': 'bottomTickLabels', '1000': 'bottomTickLabels', 'Sou…': 'footnote' },
    },
    bubble: {
        '150x100': { Longitude: 'bottomAxisTitle' },
        '80x60': {
            'Lo\nng\nitu\nde': 'bottomAxisTitleWrapped',
            Latitude: 'leftAxisTitle',
            '-180': 'bottomTickLabels',
            '180': 'bottomTickLabels',
            'Sou…': 'footnote',
        },
    },
    donut: {
        '80x60': { 'Sou…': 'footnote' },
    },
    histogram: {
        '150x100': {
            'Engine Size\n(Cubic\ninches)': 'bottomAxisTitle',
            Frequency: 'leftAxisTitle',
            '0': 'bottomTickLabels',
            '120': 'bottomTickLabels',
            '240': 'bottomTickLabels',
            '360': 'bottomTickLabels',
        },
        '80x60': {
            'En\ngi\nne\nSi\nze\n(C\nub\nic i\nnc\nhe\ns)': 'bottomAxisTitleWrapped',
            Frequency: 'leftAxisTitle',
            '0': 'bottomTickLabels',
            '400': 'bottomTickLabels',
            'USA…': 'footnote',
            'Sou…': 'footnote',
        },
    },
    line: {
        '300x200': { 'Pri\nce\nin\npe\nnc\ne': 'leftAxisTitleWrap' },
        '150x100': { Date: 'bottomAxisTitle', 'Price in pence': 'leftAxisTitle' },
        '80x60': { 'D\nat\ne': 'bottomAxisTitleWrapped', 'Price in pence': 'leftAxisTitle', 'Sou…': 'footnote' },
    },
    pie: {
        '80x60': { 'Sou…': 'footnote' },
    },
    scatter: {
        '300x200': { 'He\nigh\nt (i\nnc\nhe\ns)': 'leftAxisTitleWrap' },
        '150x100': { 'Weight\n(pounds)': 'bottomAxisTitle', 'Height (inches)': 'leftAxisTitle' },
        '80x60': {
            'W\nei\ngh\nt (\npo\nun\nds\n)': 'bottomAxisTitleWrapped',
            'Height (inches)': 'leftAxisTitle',
            '100': 'bottomTickLabels',
            '300': 'bottomTickLabels',
            'Sou…': 'footnote',
        },
    },
};
