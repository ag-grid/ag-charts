import { expect, vi } from 'vitest';

import { type SceneTextBox, getSceneTextBoxes } from '../sceneTextBoxes';
import { type ChartOrProxy, type SceneGeometrySample, expectSceneSamplesMatch } from '../utils';
import { type FreshConformanceCase, sceneSampler } from './conformanceCase';
import { KNOWN_TEXT_OVERFLOWS, textOverflowReason } from './conformanceTextOverflows';

const SWEEP_SIZES = [
    { width: 300, height: 200 },
    { width: 150, height: 100 },
    { width: 80, height: 60 },
];

type SweepSize = (typeof SWEEP_SIZES)[number];

/** Warnings that a fixture's own options rightly raise when the chart is this small; any other warning fails the case. */
const EXPECTED_SMALL_SIZE_WARNINGS = [/the configured interval results in more than 1 item per pixel/];

/** Text measurement rounds to whole device pixels at most, so allow half a pixel either way. */
const TEXT_EDGE_TOLERANCE = 0.5;

function isOutside({ bbox }: SceneTextBox, { width, height }: SweepSize) {
    return (
        !bbox.isFinite() ||
        bbox.x < -TEXT_EDGE_TOLERANCE ||
        bbox.y < -TEXT_EDGE_TOLERANCE ||
        bbox.x + bbox.width > width + TEXT_EDGE_TOLERANCE ||
        bbox.y + bbox.height > height + TEXT_EDGE_TOLERANCE
    );
}

function describeBox({ text, owner, bbox: { x, y, width, height } }: SceneTextBox) {
    const span = (from: number, size: number) => `${from.toFixed(1)}-${(from + size).toFixed(1)}`;
    return `${owner} ${JSON.stringify(text)} at x ${span(x, width)}, y ${span(y, height)}`;
}

function expectOnlyKnownTextOutside(seriesType: string, chart: ChartOrProxy<any>, size: SweepSize) {
    const sizeName = `${size.width}x${size.height}`;
    const known = KNOWN_TEXT_OVERFLOWS[seriesType]?.[sizeName] ?? {};
    const outside = getSceneTextBoxes(chart).filter((box) => isOutside(box, size));

    const unexpected = outside.filter(({ text }) => known[text] == null).map(describeBox);
    const fixed = Object.entries(known)
        .filter(([text]) => !outside.some((box) => box.text === text))
        .map(([text, defect]) => `${JSON.stringify(text)} (${textOverflowReason(defect)})`);

    expect(unexpected, `text outside the ${sizeName} chart`).toEqual([]);
    expect(fixed, `known overflows no longer outside the ${sizeName} chart`).toEqual([]);
}

/**
 * Shrinks the chart through the sweep sizes and grows it back. Nothing may throw or warn, no text may leave the chart
 * beyond the known overflows, and each size must lay out the same on the way up as on the way down.
 */
export const C12_SIZE_SWEEP: FreshConformanceCase = {
    name: 'C12 size sweep: no throw, layout settles, text stays inside the chart',
    run: async ({ fixture, create, driver: driverFor }) => {
        const chart = await create(fixture.options);
        const driver = driverFor(chart);
        // A resize may replace nodes, and one sampler keys a replacement apart from the node it replaced.
        const sample = () => sceneSampler(chart)();
        const shrinking = new Map<SweepSize, SceneGeometrySample>();

        const resizeTo = async (size: SweepSize) => {
            await chart.updateDelta(size);
            await driver.settle();
            expectOnlyKnownTextOutside(fixture.seriesType, chart, size);
        };

        for (const size of SWEEP_SIZES) {
            await resizeTo(size);
            shrinking.set(size, sample());
        }
        for (const size of SWEEP_SIZES.toReversed().slice(1)) {
            await resizeTo(size);
            expectSceneSamplesMatch(sample(), shrinking.get(size)!);
        }

        const warn = vi.mocked(console.warn);
        const unexpected = warn.mock.calls
            .map(([message]) => String(message))
            .filter((message) => !EXPECTED_SMALL_SIZE_WARNINGS.some((pattern) => pattern.test(message)));
        warn.mockClear();
        expect(unexpected, 'unexpected warnings').toEqual([]);
    },
};
