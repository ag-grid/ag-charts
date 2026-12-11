import { expect } from 'vitest';

import type { AgChartInstance } from 'ag-charts-types';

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
import type { ConformanceDriver } from './conformanceDriver';
import { INTERACTION_FRESH_CASES, INTERACTION_SHARED_CASES } from './interactionConformanceCases';
import type {
    ConformanceLegendKind,
    SeriesConformanceFixture,
    SeriesConformanceFixtureOptions,
} from './seriesConformanceFixture';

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

const STAGE_CONNECTORS_REORDERED =
    'toggling a stage off and on draws the same connectors with the same pixels, but in a different node order';

/** Series types whose legend toggle does not restore the scene exactly; fixing one fails its entry here. */
const LEGEND_TOGGLE_NOT_RESTORED: Record<string, string> = {
    'cone-funnel': STAGE_CONNECTORS_REORDERED,
    funnel: STAGE_CONNECTORS_REORDERED,
};

/** Clicks the first legend item, which must toggle it unless the legend is static, and toggles it back. */
async function expectLegendClickMatches(
    fixture: SeriesConformanceFixture,
    chart: AgChartInstance<any>,
    drive: ConformanceDriver
) {
    const { legend } = fixture.capabilities;
    const toggles = legend === 'series' || legend === 'item';
    if (!toggles && legend !== 'static') return;
    if (fixture.kind === 'chart') await chart.updateDelta({ legend: { enabled: true } });
    await drive.settle();
    const before = JSON.stringify(chart.getState().legend);
    await drive.clickLegendItem(0);
    expect(JSON.stringify(chart.getState().legend) !== before, 'clicking a legend item toggles it').toBe(toggles);
    if (toggles) await drive.clickLegendItem(0);
    await drive.leave();
}

/**
 * Guards the fixture: cases gate on its declared capabilities, so a wrong one would skip coverage without failing. The
 * tooltip is checked as keyboard focus shows it, and zoom is not derived: the zoom module is enterprise only. Parts
 * that leave the chart changed run in `CAPABILITIES_MATCH_UNRESTORED` instead.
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

        if (!(fixture.seriesType in LEGEND_TOGGLE_NOT_RESTORED)) {
            await expectLegendClickMatches(fixture, chart, drive);
            await chart.update(options());
        }
    },
};

type UnrestoredPart = 'click action' | 'legend toggle';

/** The parts of `CAPABILITIES_MATCH` that leave the chart changed: a datum click action and a non-restoring toggle. */
const CAPABILITIES_MATCH_UNRESTORED: FreshConformanceCase<UnrestoredPart> = {
    name: CAPABILITIES_MATCH_NAME,
    each: ({ capabilities, seriesType }) => {
        const rows: Partial<Record<UnrestoredPart, UnrestoredPart>> = {};
        if (capabilities.clickAction) rows['click action'] = 'click action';
        if (seriesType in LEGEND_TOGGLE_NOT_RESTORED) rows['legend toggle'] = 'legend toggle';
        return rows;
    },
    run: async ({ fixture, create, update, driver }, part) => {
        const chart = await create(fixture.options);
        const drive = driver(chart);
        if (part === 'legend toggle') {
            const keys = [...sceneSampler(chart)().keys()];
            await expectLegendClickMatches(fixture, chart, drive);
            await update(chart, fixture.options);
            expect([...sceneSampler(chart)().keys()], LEGEND_TOGGLE_NOT_RESTORED[fixture.seriesType]).not.toEqual(keys);
            return;
        }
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
    ...INTERACTION_SHARED_CASES,
];

export const FRESH_CONFORMANCE_CASES: FreshConformanceCase<any>[] = [
    CAPABILITIES_MATCH_UNRESTORED,
    ALTERNATIVE_DATASET_DIFFERS,
    LABELS_DRAW,
    C1_C2_EXAMPLE,
    ...INTERACTION_FRESH_CASES,
];
