import { expect, vi } from 'vitest';

import { type SceneTextBox, getSceneTextBoxes } from '../sceneTextBoxes';
import { type ChartOrProxy, type SceneGeometrySample, expectSceneSamplesMatch } from '../utils';
import { type SharedConformanceCase, sceneSampler } from './conformanceCase';
import { KNOWN_TEXT_OVERFLOWS, textOverflowReason } from './conformanceTextOverflows';

const SWEEP_SIZES = [
    { width: 300, height: 200 },
    { width: 150, height: 100 },
    { width: 80, height: 60 },
];

type SweepSize = (typeof SWEEP_SIZES)[number];

/** Warnings that a fixture's own options rightly raise when the chart is this small; any other warning fails the case. */
const EXPECTED_SMALL_SIZE_WARNINGS = [
    /the configured interval results in more than 1 item per pixel/,
    // Chord leaves the series out, and says so, when the chart has no room for it.
    /There was insufficient space to display the Chord Series/,
];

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

function expectOnlyKnownTextOutside(seriesType: string, chart: ChartOrProxy<any>, size: SweepSize) {
    const sizeName = `${size.width}x${size.height}`;
    const known = KNOWN_TEXT_OVERFLOWS[seriesType]?.[sizeName] ?? {};
    const outside = getSceneTextBoxes(chart)
        .map((box) => ({ box, past: edgesCrossed(box, size) }))
        .filter(({ past }) => past !== '');

    const unexpected = outside
        .filter(({ box, past }) => known[box.text]?.past !== past)
        .map(({ box, past }) => describeBox(box, past));
    const fixed = Object.entries(known)
        .filter(([text, { past }]) => !outside.some((o) => o.box.text === text && o.past === past))
        .map(([text, { past, defect }]) => `${JSON.stringify(text)} past ${past} (${textOverflowReason(defect)})`);

    expect(unexpected, `text outside the ${sizeName} chart`).toEqual([]);
    expect(fixed, `known overflows no longer outside the ${sizeName} chart`).toEqual([]);
}

/**
 * Shrinks the chart through the sweep sizes and grows it back. Nothing may throw or warn, no text may leave the chart
 * beyond the known overflows, and each size must lay out the same on the way up as on the way down. The chart ends at
 * its original size.
 */
export const C12_SIZE_SWEEP: SharedConformanceCase = {
    name: 'C12 size sweep: no throw, layout settles, text stays inside the chart',
    run: async ({ fixture, chart, driver, options }) => {
        // A resize may replace nodes, and one sampler keys a replacement apart from the node it replaced.
        const sample = () => sceneSampler(chart)();
        const shrinking = new Map<SweepSize, SceneGeometrySample>();

        const resizeTo = async (size: SweepSize) => {
            await chart.updateDelta(size);
            await driver.settle();
            expectOnlyKnownTextOutside(fixture.seriesType, chart, size);
        };

        try {
            for (const size of SWEEP_SIZES) {
                await resizeTo(size);
                shrinking.set(size, sample());
            }
            for (const size of SWEEP_SIZES.toReversed().slice(1)) {
                await resizeTo(size);
                expectSceneSamplesMatch(sample(), shrinking.get(size)!);
            }
        } finally {
            const { width, height } = options();
            await chart.updateDelta({ width, height });
            await driver.settle();
        }

        const warn = vi.mocked(console.warn);
        const unexpected = warn.mock.calls
            .map(([message]) => String(message))
            .filter((message) => !EXPECTED_SMALL_SIZE_WARNINGS.some((pattern) => pattern.test(message)));
        warn.mockClear();
        expect(unexpected, 'unexpected warnings').toEqual([]);
    },
};
