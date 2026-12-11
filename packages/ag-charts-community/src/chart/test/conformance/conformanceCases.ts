import { expect } from 'vitest';

import { compareImageSnapshot } from '../utils';
import {
    type FreshConformanceCase,
    type SharedConformanceCase,
    expectUnchangedBy,
    sceneSampler,
    unorderedGeometry,
} from './conformanceCase';
import type { SeriesConformanceFixtureOptions } from './seriesConformanceFixture';
import { UPDATE_EQUALS_FRESH_CASES } from './updateEqualsFreshCases';

const C1_DEFAULT_RENDER: SharedConformanceCase = {
    name: 'C1 default render',
    run: ({ fixture, chart, canvas }) => compareImageSnapshot(chart, canvas, fixture.imageSnapshotDefaults),
};

/**
 * C1 and C2 for each further chart of the fixture, on one chart: these replace the gallery examples suite, which
 * rendered and updated every example.
 */
const C1_C2_EXAMPLE: FreshConformanceCase = {
    name: 'C1 default render and C2 update with the same options',
    each: ({ examples }) => examples ?? {},
    run: async ({ fixture, canvas, create, update }, options) => {
        const example = options as SeriesConformanceFixtureOptions;
        const chart = await create(example);
        await compareImageSnapshot(chart, canvas, fixture.imageSnapshotDefaults);
        await expectUnchangedBy({ chart, canvas }, () => update(chart, example));
    },
};

const C2_UPDATE_WITH_SAME_OPTIONS: SharedConformanceCase = {
    name: 'C2 update with the same options changes nothing',
    run: (context) => expectUnchangedBy(context, () => context.chart.update(context.options())),
};

/** Without annotations or an active item, which an empty state clears by design, there is nothing to restore. */
const C3_SET_EMPTY_STATE: SharedConformanceCase = {
    name: 'C3 setState with an empty state changes nothing',
    run: (context) =>
        expectUnchangedBy(context, () => context.chart.setState({ version: context.chart.getState().version })),
};

/**
 * Guards the fixture, not the series: a case comparing the alternative dataset against the canonical one is not
 * vacuous. Geometry is compared without draw order, so a dataset that only reorders the same points does not pass.
 */
const ALTERNATIVE_DATASET_DIFFERS: FreshConformanceCase = {
    name: 'fixture alternative dataset changes the render',
    applies: ({ alternativeChanges }) => alternativeChanges !== 'nothing',
    run: async ({ fixture, canvas, create, update }) => {
        const chart = await create(fixture.options);
        const sample = sceneSampler(chart);
        const geometry = unorderedGeometry(sample());
        const pixels = Buffer.from(canvas.snapshot().data);
        await update(chart, fixture.alternative);
        if (fixture.alternativeChanges === 'pixels') {
            expect(Buffer.from(canvas.snapshot().data).equals(pixels)).toBe(false);
        } else {
            expect(unorderedGeometry(sample())).not.toEqual(geometry);
        }
    },
};

export const SHARED_CONFORMANCE_CASES: SharedConformanceCase[] = [
    C1_DEFAULT_RENDER,
    C2_UPDATE_WITH_SAME_OPTIONS,
    C3_SET_EMPTY_STATE,
];

export const FRESH_CONFORMANCE_CASES: FreshConformanceCase[] = [
    ALTERNATIVE_DATASET_DIFFERS,
    C1_C2_EXAMPLE,
    ...UPDATE_EQUALS_FRESH_CASES,
];
