/**
 * The size sweep conformance case. The Product review that made text overflow below 120px a known issue is recorded
 * in AG-19872 (https://ag-grid.atlassian.net/browse/AG-19872).
 */
import { expect } from 'vitest';

import { expectWarningsCalls } from '../../../util/test/mockConsole';
import { type SceneTextBox, countSceneTexts, walkSceneText } from '../sceneTextBoxes';
import { type ChartOrProxy, type SceneGeometrySample, expectSceneSamplesMatch } from '../utils';
import { type SharedConformanceCase, sceneSampler } from './conformanceCase';

const SWEEP_SIZES = [
    { width: 300, height: 200 },
    { width: 120, height: 220 },
    { width: 300, height: 120 },
    { width: 150, height: 100 },
    { width: 80, height: 60 },
];

type SweepSize = (typeof SWEEP_SIZES)[number];

const sizeName = ({ width, height }: SweepSize) => `${width}x${height}`;

/**
 * Warnings a fixture's own options rightly raise at a sweep step, by series type and step. Each step must log exactly
 * these, in order, so a missing or an extra warning fails. Errors need no check here: the mock console fails every test
 * that logs one.
 */
const EXPECTED_WARNINGS: Record<string, Record<string, RegExp[]>> = {
    // The fixture sets an x axis interval step, which is finer than a pixel at this width.
    histogram: {
        '80x60': [/^AG Charts - the configured interval results in more than 1 item per pixel/],
    },
    // Chord leaves the series out, and says so once, when the chart has no room for it.
    chord: {
        '300x120': [/^AG Charts - There was insufficient space to display the Chord Series/],
    },
};

interface UnstableLayout {
    /** The JIRA key whose fix removes the entry, or `untracked`. */
    reference: string;
    defect: string;
    /** The width the left axis area is laid out with, in pixels. */
    leftAxisWidth: { shrunk: number; grown: number };
}

/**
 * Known defects, by series type and size: a chart shrunk to the size gives up on its axis layout with a warning, and is
 * laid out differently from one grown to it. Both are asserted, so that a fix fails here until its entry is removed.
 * An entry depends on the size before it in `SWEEP_SIZES`, as a layout starts from the last one: hlc settles at 120x220
 * when it is created there or grown to it.
 */
const UNSTABLE_LAYOUTS: Record<string, Record<string, UnstableLayout>> = {
    hlc: {
        '120x220': {
            reference: 'AG-19965',
            defect: 'shrunk from 300x200, the series is drawn out of line with its category labels',
            leftAxisWidth: { shrunk: 45, grown: 38 },
        },
    },
};

const UNSTABLE_LAYOUT_WARNING = /^AG Charts - Max iterations reached\. Unable to stabilize axes layout\.$/;

/** `expectWarningsCalls()` clears the warnings it reads, so each step sees only its own. */
function expectStepWarnings(seriesType: string, step: string) {
    const expected = [...(EXPECTED_WARNINGS[seriesType]?.[step] ?? [])];
    if (UNSTABLE_LAYOUTS[seriesType]?.[step] != null) expected.push(UNSTABLE_LAYOUT_WARNING);
    expectWarningsCalls().toEqual(
        expected.map((pattern) => expect.objectContaining({ 0: expect.stringMatching(pattern) }))
    );
}

/** The map fixtures have no axes, legend, captions or labels, so they draw no text on the canvas. */
const DRAWS_NO_TEXT = new Set(['map-line', 'map-line-background', 'map-marker', 'map-shape', 'map-shape-background']);

/** Text measurement rounds to whole device pixels at most, so allow half a pixel either way. */
const TEXT_EDGE_TOLERANCE = 0.5;

/**
 * Known issue: a chart narrower or shorter than this may draw text past its edges. Only the edges are excused: every
 * other check, a text's box being finite included, holds at any size.
 */
const TEXT_INSIDE_MIN_SIZE = 120;

const mayOverflow = ({ width, height }: SweepSize) => Math.min(width, height) < TEXT_INSIDE_MIN_SIZE;

/** How far a recorded pixel measurement of a known defect may move before its entry must be looked at again. */
const KNOWN_DEFECT_TOLERANCE = 2;

const CHART_EDGES = ['left', 'top', 'right', 'bottom'] as const;

type ChartEdge = (typeof CHART_EDGES)[number];

interface KnownTextOutside {
    /** The JIRA key whose fix removes the entry, or `untracked`. */
    reference: string;
    defect: string;
    size: string;
    /** What draws the text, as `ownerName` gives it, and the edge it crosses. */
    owner: string;
    past: ChartEdge;
    /** How far past the edge the text reaches, in pixels, by series type. */
    overflow: Record<string, number>;
}

/**
 * Known defects that draw a text outside a chart of at least the minimum size. Only that text and edge are excused, and
 * the text must still be as far outside, so that a fix fails here until its entry is removed.
 */
const KNOWN_TEXT_OUTSIDE: KnownTextOutside[] = [
    {
        reference: 'AG-19799',
        defect: 'the left axis title is drawn beyond the width the axis is limited to',
        size: '120x220',
        owner: 'left axis title',
        past: 'left',
        overflow: { area: 21, bubble: 12.3, histogram: 8.3, line: 44.9, scatter: 8.3 },
    },
    {
        reference: 'AG-19807',
        defect: 'captions and axes leave the series area no height, and the bottom axis title stays below the chart',
        size: '300x120',
        owner: 'bottom axis title',
        past: 'bottom',
        overflow: { bar: 10.7, bubble: 10.7, histogram: 30.7, line: 12.7, scatter: 10.7 },
    },
];

/** How far a text reaches past each chart edge, in pixels; negative when it is inside that edge. */
function edgeOverflows({ bbox }: SceneTextBox, { width, height }: SweepSize): Record<ChartEdge, number> {
    return {
        left: -bbox.x,
        top: -bbox.y,
        right: bbox.x + bbox.width - width,
        bottom: bbox.y + bbox.height - height,
    };
}

/**
 * The chart edges a text crosses, in the order left, top, right, bottom, or `not finite`; empty when it is inside, or
 * the chart is small enough that its text may overflow.
 */
function disallowedEdges(box: SceneTextBox, size: SweepSize) {
    if (!box.bbox.isFinite()) return 'not finite';
    if (mayOverflow(size)) return '';
    const overflows = edgeOverflows(box, size);
    return CHART_EDGES.filter((edge) => overflows[edge] > TEXT_EDGE_TOLERANCE).join(' ');
}

const ownerName = (owner: string, axis?: string) => (axis == null ? owner : axis + ' ' + owner);

function describeBox({ text, owner, axis, bbox: { x, y, width, height } }: SceneTextBox, past: string) {
    const span = (from: number, size: number) => `${from.toFixed(1)}-${(from + size).toFixed(1)}`;
    return `${ownerName(owner, axis)} ${JSON.stringify(text)} past ${past}, at x ${span(x, width)}, y ${span(y, height)}`;
}

/** The walk must account for every text node in the scene, drawn or not, so that none escapes the check. */
function drawnTextBoxes(chart: ChartOrProxy<any>) {
    const { boxes, skipped } = walkSceneText(chart);
    const accounted = boxes.length + Object.values(skipped).reduce((sum, n) => sum + n, 0);
    expect(accounted, 'text nodes the walk accounts for').toBe(countSceneTexts(chart));
    return boxes;
}

function expectDrawsText(seriesType: string, chart: ChartOrProxy<any>, step: string) {
    expect(drawnTextBoxes(chart).length > 0, `draws text at ${step}`).toBe(!DRAWS_NO_TEXT.has(seriesType));
}

function expectTextInside(seriesType: string, chart: ChartOrProxy<any>, size: SweepSize) {
    const name = sizeName(size);
    const outside = drawnTextBoxes(chart)
        .map((box) => ({ box, owner: ownerName(box.owner, box.axis), past: disallowedEdges(box, size) }))
        .filter(({ past }) => past !== '');
    const known = KNOWN_TEXT_OUTSIDE.filter((entry) => entry.size === name && entry.overflow[seriesType] != null);
    const isKnown = (text: (typeof outside)[number]) =>
        known.some(({ owner, past }) => text.owner === owner && text.past === past);
    expect(
        outside.filter((text) => !isKnown(text)).map(({ box, past }) => describeBox(box, past)),
        `text outside the ${name} chart`
    ).toEqual([]);
    for (const { reference, defect, owner, past, overflow } of known) {
        const found = outside.filter((text) => text.owner === owner && text.past === past);
        expect(found.length, `${reference}: ${defect} at ${name}; remove the entry once this is fixed`).toBe(1);
        const distance = edgeOverflows(found[0].box, size)[past];
        expectNear(distance, overflow[seriesType], `${reference}: px the ${owner} reaches past the ${past} edge`);
    }
}

function expectNear(actual: number, recorded: number, message: string) {
    const difference = Math.abs(actual - recorded);
    expect(difference, `${message}: ${actual} against ${recorded}`).toBeLessThanOrEqual(KNOWN_DEFECT_TOLERANCE);
}

/** Both axes start where the left axis area ends. */
const LEFT_AXIS_AREA_NODES = ['axis[left]/grid', 'axis[bottom]/grid'];

function expectSameLayout(
    seriesType: string,
    size: SweepSize,
    grown: SceneGeometrySample,
    shrunk: SceneGeometrySample
) {
    const unstable = UNSTABLE_LAYOUTS[seriesType]?.[sizeName(size)];
    if (unstable == null) {
        expectSceneSamplesMatch(grown, shrunk);
        return;
    }
    const { reference, defect, leftAxisWidth } = unstable;
    for (const node of LEFT_AXIS_AREA_NODES) {
        const message = `${reference}: ${defect}; ${node}`;
        expectNear(shrunk.get(node)!.translationX, leftAxisWidth.shrunk, `${message} when shrunk`);
        expectNear(grown.get(node)!.translationX, leftAxisWidth.grown, `${message} when grown`);
    }
}

/**
 * Takes the chart from its own size through each of `SWEEP_SIZES`, back through them in reverse, then to its own size. At
 * every step nothing may throw or log beyond the expected warnings, and no canvas text may leave a chart of at least
 * 120px each way. Each size must lay out the same on the way back as on the way down, and the restored chart the same as
 * before the sweep. 120×220 is narrow enough to limit the left axis, and 300×120 too short for some fixtures' captions
 * and axes. The order matters, as a layout starts from the last one. Text in the DOM (overlays, toolbar, tooltips) is
 * not checked.
 */
export const C12_SIZE_SWEEP: SharedConformanceCase = {
    name: 'C12 size sweep: no throw, text inside the chart from 120px, each size lays out the same growing as shrinking',
    run: async ({ fixture, chart, driver, options }) => {
        const { seriesType } = fixture;
        const sample = sceneSampler(chart);
        const before = sample();
        expectStepWarnings(seriesType, 'created');
        expectDrawsText(seriesType, chart, 'the fixture size');

        const shrinking = new Map<SweepSize, SceneGeometrySample>();
        const resizeTo = async (size: SweepSize, step: string) => {
            await chart.updateDelta(size);
            await driver.settle();
            expectStepWarnings(seriesType, step);
            expectTextInside(seriesType, chart, size);
        };

        try {
            for (const size of SWEEP_SIZES) {
                await resizeTo(size, sizeName(size));
                shrinking.set(size, sample());
            }
            for (const size of SWEEP_SIZES.toReversed().slice(1)) {
                await resizeTo(size, `${sizeName(size)} growing`);
                expectSameLayout(seriesType, size, sample(), shrinking.get(size)!);
            }
            // Smaller charts may rightly drop all their text; at 300x200 an empty walk would pass vacuously.
            expectDrawsText(seriesType, chart, '300x200');
        } finally {
            const { width, height } = options();
            await chart.updateDelta({ width, height });
            await driver.settle();
        }
        expectStepWarnings(seriesType, 'restored');
        expectSceneSamplesMatch(sample(), before);
    },
};
