import { expect } from 'vitest';

import { expectWarningsCalls } from '../../../util/test/mockConsole';
import { type SceneTextBox, countSceneTexts, walkSceneText } from '../sceneTextBoxes';
import { type ChartOrProxy, type SceneGeometrySample, expectSceneSamplesMatch } from '../utils';
import { type SharedConformanceCase, sceneSampler } from './conformanceCase';
import { KNOWN_TEXT_OVERFLOWS, textOverflowKey, textOverflowReason } from './conformanceTextOverflows';

const SWEEP_SIZES = [
    { width: 300, height: 200 },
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
        '150x100': [/^AG Charts - There was insufficient space to display the Chord Series/],
    },
};

/** `expectWarningsCalls()` clears the warnings it reads, so each step sees only its own. */
function expectStepWarnings(seriesType: string, step: string) {
    const expected = EXPECTED_WARNINGS[seriesType]?.[step] ?? [];
    expectWarningsCalls().toEqual(
        expected.map((pattern) => expect.objectContaining({ 0: expect.stringMatching(pattern) }))
    );
}

/** The map fixtures have no axes, legend, captions or labels, so they draw no text on the canvas. */
const DRAWS_NO_TEXT = new Set(['map-line', 'map-line-background', 'map-marker', 'map-shape', 'map-shape-background']);

/** Text measurement rounds to whole device pixels at most, so allow half a pixel either way. */
const TEXT_EDGE_TOLERANCE = 0.5;

/** The chart edges a text crosses, in the order left, top, right, bottom, or `not finite`; empty when it is inside. */
function edgesCrossed({ bbox }: SceneTextBox, { width, height }: SweepSize) {
    if (!bbox.isFinite()) return 'not finite';
    const edges = [
        bbox.x < -TEXT_EDGE_TOLERANCE && 'left',
        bbox.y < -TEXT_EDGE_TOLERANCE && 'top',
        bbox.x + bbox.width > width + TEXT_EDGE_TOLERANCE && 'right',
        bbox.y + bbox.height > height + TEXT_EDGE_TOLERANCE && 'bottom',
    ];
    return edges.filter(Boolean).join(' ');
}

function describeBox({ text, owner, bbox: { x, y, width, height } }: SceneTextBox, past: string) {
    const span = (from: number, size: number) => `${from.toFixed(1)}-${(from + size).toFixed(1)}`;
    return `${owner} ${JSON.stringify(text)} past ${past}, at x ${span(x, width)}, y ${span(y, height)}`;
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

function expectOnlyKnownTextOutside(seriesType: string, chart: ChartOrProxy<any>, size: SweepSize) {
    const known = KNOWN_TEXT_OVERFLOWS[seriesType]?.[sizeName(size)] ?? {};
    const remaining = new Map(Object.keys(known).map((text) => [text, known[text].count ?? 1]));
    const unexpected: string[] = [];

    for (const box of drawnTextBoxes(chart)) {
        const past = edgesCrossed(box, size);
        if (past === '') continue;
        const match = Object.keys(known).find((text) => {
            const entry = known[text];
            return (
                textOverflowKey(text) === textOverflowKey(box.text) &&
                (entry.wrapped ?? false) === box.text.includes('\n') &&
                entry.owner === box.owner &&
                entry.past === past &&
                remaining.get(text)! > 0
            );
        });
        if (match == null) {
            unexpected.push(describeBox(box, past));
        } else {
            remaining.set(match, remaining.get(match)! - 1);
        }
    }

    const fixed = [...remaining]
        .filter(([, count]) => count > 0)
        .map(([text, count]) => {
            const { owner, past, defect, wrapped } = known[text];
            return `${count} × ${owner} ${wrapped ? 'wrapped ' : ''}${JSON.stringify(text)} past ${past} (${textOverflowReason(defect)})`;
        });

    expect(unexpected, `text outside the ${sizeName(size)} chart`).toEqual([]);
    expect(fixed, `known overflows no longer outside the ${sizeName(size)} chart`).toEqual([]);
}

/**
 * Shrinks the chart through 300×200, 150×100 and 80×60, grows it back to 150×100 and 300×200, then restores its own
 * size. At every step nothing may throw or log beyond the expected warnings, and no canvas text may leave the chart
 * beyond the known overflows. 150×100 and 300×200 must lay out the same on the way up as on the way down, and the
 * restored chart the same as before the sweep. Text in the DOM (overlays, toolbar, tooltips) is not checked.
 */
export const C12_SIZE_SWEEP: SharedConformanceCase = {
    name: 'C12 size sweep: no throw, text inside the chart, 150x100 and 300x200 lay out the same growing as shrinking',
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
            expectOnlyKnownTextOutside(seriesType, chart, size);
        };

        try {
            for (const size of SWEEP_SIZES) {
                await resizeTo(size, sizeName(size));
                shrinking.set(size, sample());
            }
            for (const size of SWEEP_SIZES.toReversed().slice(1)) {
                await resizeTo(size, `${sizeName(size)} growing`);
                expectSceneSamplesMatch(sample(), shrinking.get(size)!);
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
