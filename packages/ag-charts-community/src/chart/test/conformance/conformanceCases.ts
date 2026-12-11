import { compareImageSnapshot } from '../utils';
import { type FreshConformanceCase, type SharedConformanceCase, expectUnchangedBy } from './conformanceCase';
import type { SeriesConformanceFixtureOptions } from './seriesConformanceFixture';
import { UPDATE_EQUALS_FRESH_CASES } from './updateEqualsFreshCases';

const C1_DEFAULT_RENDER: SharedConformanceCase = {
    name: 'C1 default render',
    run: ({ fixture, chart, canvas }) => compareImageSnapshot(chart, canvas, fixture.imageSnapshotDefaults),
};

const C1_EXAMPLE_RENDER: FreshConformanceCase = {
    name: 'C1 default render',
    each: ({ examples }) => examples ?? {},
    run: async ({ fixture, canvas, create }, options) => {
        const chart = await create(options as SeriesConformanceFixtureOptions);
        await compareImageSnapshot(chart, canvas, fixture.imageSnapshotDefaults);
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

export const SHARED_CONFORMANCE_CASES: SharedConformanceCase[] = [
    C1_DEFAULT_RENDER,
    C2_UPDATE_WITH_SAME_OPTIONS,
    C3_SET_EMPTY_STATE,
];

export const FRESH_CONFORMANCE_CASES: FreshConformanceCase[] = [C1_EXAMPLE_RENDER, ...UPDATE_EQUALS_FRESH_CASES];
