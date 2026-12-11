import { expect } from 'vitest';

import { getActiveHighlight, getFocusedDatumCanvasPoint } from '../seriesAccessors';
import { compareImageSnapshot, deproxy, getCursor, isTooltipVisible } from '../utils';
import {
    type FreshConformanceCase,
    type SharedConformanceCase,
    expectUnchangedBy,
    pathsWithStaleBounds,
    sceneSampler,
    unorderedGeometry,
} from './conformanceCase';
import type { ConformanceLegendKind, SeriesConformanceFixtureOptions } from './seriesConformanceFixture';
import { UPDATE_EQUALS_FRESH_CASES } from './updateEqualsFreshCases';

const C1_DEFAULT_RENDER: SharedConformanceCase = {
    name: 'C1 default render',
    run: ({ fixture, chart, canvas }) => compareImageSnapshot(chart, canvas, fixture.imageSnapshotDefaults),
};

/**
 * C1 and C2 for each further chart of the fixture, on one chart: these replace the gallery examples suite, which
 * rendered and updated every example.
 */
const C1_C2_EXAMPLE: FreshConformanceCase<SeriesConformanceFixtureOptions> = {
    name: 'C1 default render and C2 update with the same options',
    each: ({ examples }) => examples ?? {},
    run: async ({ fixture, canvas, create, update }, example) => {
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

/** The drawn text nodes of every series, which are its labels. */
function seriesLabelCount(sample: ReadonlyMap<string, unknown>) {
    return [...sample.keys()].filter((key) => /^series\[\d+\].*\/text\[/.test(key)).length;
}

/** Guards the fixture: a later case that needs labels must not run on a chart that draws none. */
const LABELS_DRAW: FreshConformanceCase = {
    name: 'fixture labels draw series labels',
    applies: ({ labels }) => labels != null,
    run: async ({ fixture, create, update }) => {
        const { labels = fixture.options } = fixture;
        const chart = await create(fixture.options);
        const canonical = seriesLabelCount(sceneSampler(chart)());
        await update(chart, labels);
        const labelled = seriesLabelCount(sceneSampler(chart)());
        expect(labelled).toBeGreaterThan(0);
        expect(labelled).toBeGreaterThanOrEqual(canonical);
    },
};

/** The legend kind the chart's series give the legend, before telling a toggling legend from a static one. */
function legendDataKind(chart: Parameters<typeof deproxy>[0]): ConformanceLegendKind {
    const { series } = deproxy(chart);
    if (series.some((s) => s.getLegendData('gradient').length > 0)) return 'gradient';
    const items = series.flatMap((s) => s.getLegendData('category')).filter((item) => !item.hideInLegend);
    if (items.length === 0) return 'none';
    return new Set(items.map((item) => item.seriesId)).size === items.length ? 'series' : 'item';
}

const CAPABILITIES_MATCH_NAME = 'fixture capabilities match the chart';

/**
 * Guards the fixture: cases gate on its declared capabilities, so a wrong one would skip coverage without failing. The
 * tooltip is checked as keyboard focus shows it, and zoom is not derived: the zoom module is enterprise only. The chart
 * is restored afterwards, except for a click action, which `CLICK_ACTION_MATCHES` checks on a chart of its own.
 */
const CAPABILITIES_MATCH: SharedConformanceCase = {
    name: CAPABILITIES_MATCH_NAME,
    run: async ({ fixture, chart, driver: drive, options }) => {
        const { legend, keyboard, tooltip, clickAction = false } = fixture.capabilities;
        const dataKind = legendDataKind(chart);
        expect(dataKind === 'series' || dataKind === 'item' ? [dataKind, 'static'] : [dataKind], 'legend').toContain(
            legend
        );

        await drive.tabIn();
        expect(getActiveHighlight(chart) != null, 'keyboard reaches a series item').toBe(keyboard);
        expect(isTooltipVisible(deproxy(chart)), 'tooltip on the focused item').toBe(keyboard && tooltip);

        // The focused datum is the one hovered, so a series the keyboard cannot reach cannot declare a click action.
        let cursor = 'default';
        if (keyboard) {
            const [x, y] = getFocusedDatumCanvasPoint(chart);
            await drive.hover(x, y);
            cursor = getCursor(deproxy(chart));
            if (!clickAction) {
                const hovered = JSON.stringify([[...sceneSampler(chart)()], chart.getState()]);
                await drive.click(x, y);
                expect(JSON.stringify([[...sceneSampler(chart)()], chart.getState()]), 'a click on a datum').toBe(
                    hovered
                );
            }
        }
        expect(cursor, 'hover cursor on a datum').toBe(clickAction ? 'pointer' : 'default');
        await drive.leave();
        await drive.tabOut();

        const toggles = legend === 'series' || legend === 'item';
        if (toggles || legend === 'static') {
            if (fixture.kind === 'chart') await chart.updateDelta({ legend: { enabled: true } });
            await drive.settle();
            const before = JSON.stringify(chart.getState().legend);
            await drive.clickLegendItem(0);
            expect(JSON.stringify(chart.getState().legend) !== before, 'clicking a legend item toggles it').toBe(
                toggles
            );
            if (toggles) await drive.clickLegendItem(0);
            await drive.leave();
            await chart.update(options());
        }
    },
};

/** The click half of `CAPABILITIES_MATCH` for a series whose datum click changes the chart, which is not restored. */
const CLICK_ACTION_MATCHES: FreshConformanceCase = {
    name: CAPABILITIES_MATCH_NAME,
    each: ({ capabilities }) => (capabilities.clickAction ? { 'click action': undefined } : {}),
    run: async ({ fixture, create, driver }) => {
        const chart = await create(fixture.options);
        const drive = driver(chart);
        await drive.tabIn();
        const [x, y] = getFocusedDatumCanvasPoint(chart);
        await drive.hover(x, y);
        const hovered = JSON.stringify([[...sceneSampler(chart)()], chart.getState()]);
        await drive.click(x, y);
        expect(JSON.stringify([[...sceneSampler(chart)()], chart.getState()]), 'a click on a datum').not.toBe(hovered);
    },
};

const POLAR_GRID_RINGS_STALE =
    'the polar axis line and grid rings keep the bounding box of the size before a resize (review finding F-13)';

/** Series types known to leave a path bounding box that does not match its outline; fixing one fails its entry here. */
const STALE_BOUNDS_AFTER_RESIZE: Record<string, string> = {
    'box-plot': 'the box and whisker paths have a bounding box 2px wider than their outline; cause not established',
    nightingale: POLAR_GRID_RINGS_STALE,
    'radar-area': POLAR_GRID_RINGS_STALE,
    'radar-line': POLAR_GRID_RINGS_STALE,
    'radial-bar': POLAR_GRID_RINGS_STALE,
    'radial-column': `${POLAR_GRID_RINGS_STALE}; the column paths also draw beyond their bounding box towards the centre, cause not established`,
};

/** A resize re-lays out every path, so a path whose cached bounding box is not recomputed shows here. */
const BOUNDS_CONTAIN_OUTLINES_AFTER_RESIZE: SharedConformanceCase = {
    name: 'path bounding boxes match the drawn outlines after a resize',
    run: async ({ fixture, chart, driver, options }) => {
        await chart.updateDelta({ width: 500, height: 350 });
        await driver.settle();
        const stale = pathsWithStaleBounds(chart);
        await chart.update(options());
        const known = STALE_BOUNDS_AFTER_RESIZE[fixture.seriesType];
        expect(stale.length > 0, known ?? `stale bounding boxes: ${stale.join(', ')}`).toBe(known != null);
    },
};

export const SHARED_CONFORMANCE_CASES: SharedConformanceCase[] = [
    C1_DEFAULT_RENDER,
    C2_UPDATE_WITH_SAME_OPTIONS,
    C3_SET_EMPTY_STATE,
    CAPABILITIES_MATCH,
    BOUNDS_CONTAIN_OUTLINES_AFTER_RESIZE,
];

export const FRESH_CONFORMANCE_CASES: FreshConformanceCase<any>[] = [
    CLICK_ACTION_MATCHES,
    ALTERNATIVE_DATASET_DIFFERS,
    LABELS_DRAW,
    C1_C2_EXAMPLE,
    ...UPDATE_EQUALS_FRESH_CASES,
];
