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
 * A known overflow: what drew the texts and the chart edges they cross (space-separated, in the order left, top, right,
 * bottom). `axis` names the axis of an axis title only where two titles at one size cross the same edge for different
 * defects.
 */
export interface KnownTextOverflow {
    owner: SceneTextOwner;
    past: string;
    defect: TextOverflowDefect;
    axis?: string;
}

/** The reason and ticket or finding for a known overflow, for the case's failure message. */
export function textOverflowReason(defect: TextOverflowDefect) {
    return DEFECTS[defect];
}

const xTitle = (past: string, defect: TextOverflowDefect): KnownTextOverflow => ({
    owner: 'axis title',
    axis: 'x',
    past,
    defect,
});
const yTitle = (past: string, defect: TextOverflowDefect): KnownTextOverflow => ({
    owner: 'axis title',
    axis: 'y',
    past,
    defect,
});
const title = (past: string, defect: TextOverflowDefect): KnownTextOverflow => ({ owner: 'axis title', past, defect });
const tickLabelsBelow: KnownTextOverflow = { owner: 'axis labels', past: 'bottom', defect: 'bottomTickLabels' };
const footnoteBelow: KnownTextOverflow = { owner: 'caption', past: 'bottom', defect: 'footnote' };
const angleLabelAbove: KnownTextOverflow = { owner: 'axis labels', past: 'top', defect: 'polarAngleLabel' };

/**
 * Every kind of text the size sweep finds outside the chart today, by series type, then size: what drew it and the edges
 * it crosses. The case fails when the set of owner and edge pairs outside the chart differs from this list either way,
 * so a new overflow, or a fixed one, shows in the diff. Which texts, and how many, are not pinned.
 */
export const KNOWN_TEXT_OVERFLOWS: Record<string, Record<string, KnownTextOverflow[]>> = {
    area: {
        '150x100': [title('bottom', 'leftAxisTitle')],
        '80x60': [title('bottom', 'leftAxisTitle'), tickLabelsBelow, footnoteBelow],
    },
    bar: {
        '150x100': [title('bottom', 'bottomAxisTitle')],
        '80x60': [title('bottom', 'bottomAxisTitleWrapped'), tickLabelsBelow, footnoteBelow],
    },
    bubble: {
        '150x100': [title('bottom', 'bottomAxisTitle')],
        '80x60': [
            xTitle('bottom', 'bottomAxisTitleWrapped'),
            yTitle('bottom', 'leftAxisTitle'),
            tickLabelsBelow,
            footnoteBelow,
        ],
    },
    donut: { '80x60': [footnoteBelow] },
    histogram: {
        '150x100': [xTitle('bottom', 'bottomAxisTitle'), yTitle('bottom', 'leftAxisTitle'), tickLabelsBelow],
        '80x60': [
            xTitle('bottom', 'bottomAxisTitleWrapped'),
            yTitle('bottom', 'leftAxisTitle'),
            tickLabelsBelow,
            footnoteBelow,
        ],
    },
    line: {
        '300x200': [title('left', 'leftAxisTitleWrap')],
        '150x100': [xTitle('bottom', 'bottomAxisTitle'), yTitle('bottom', 'leftAxisTitle')],
        '80x60': [xTitle('bottom', 'bottomAxisTitleWrapped'), yTitle('bottom', 'leftAxisTitle'), footnoteBelow],
    },
    pie: { '80x60': [footnoteBelow] },
    scatter: {
        '300x200': [title('left', 'leftAxisTitleWrap')],
        '150x100': [xTitle('bottom', 'bottomAxisTitle'), yTitle('bottom', 'leftAxisTitle')],
        '80x60': [
            xTitle('bottom', 'bottomAxisTitleWrapped'),
            yTitle('bottom', 'leftAxisTitle'),
            tickLabelsBelow,
            footnoteBelow,
        ],
    },
    'linear-gauge': { '80x60': [{ owner: 'series', past: 'left', defect: 'gaugeScaleLabels' }] },
    nightingale: { '80x60': [angleLabelAbove] },
    'radar-area': { '80x60': [angleLabelAbove] },
    'radar-line': { '80x60': [angleLabelAbove] },
    'radial-column': { '80x60': [angleLabelAbove] },
    sankey: { '150x100': [{ owner: 'series', past: 'bottom', defect: 'sankeyNodeLabel' }] },
    sunburst: {
        '80x60': [footnoteBelow, { owner: 'legend', past: 'bottom', defect: 'gradientLegendLabels' }],
    },
    treemap: {
        '80x60': [footnoteBelow, { owner: 'legend', past: 'bottom', defect: 'gradientLegendLabels' }],
    },
};
