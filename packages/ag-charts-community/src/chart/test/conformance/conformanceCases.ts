/** The shared and fresh cases of the series conformance suite. */
import { expect } from 'vitest';

import { ModuleRegistry, ModuleType } from 'ag-charts-core';
import type { AgChartInstance } from 'ag-charts-types';

import { getActiveHighlight, getFocusedDatumCanvasPoint } from '../seriesAccessors';
import { compareImageSnapshot, deproxy, expectSceneSamplesMatch, getCursor, isTooltipVisible } from '../utils';
import {
    type FreshConformanceCase,
    type MockCanvasContext,
    type SharedConformanceCase,
    comparePathBounds,
    expectUnchangedBy,
    sceneSampler,
    unorderedGeometry,
} from './conformanceCase';
import type { ConformanceDriver } from './conformanceDriver';
import { C12_SIZE_SWEEP } from './conformanceSizeSweep';
import { DATA_CONFORMANCE_CASES } from './dataConformanceCases';
import { INTERACTION_FRESH_CASES, INTERACTION_SHARED_CASES } from './interactionConformanceCases';
import type {
    ConformanceExample,
    ConformanceLegendKind,
    SeriesConformanceFixture,
    SeriesConformanceFixtureOptions,
} from './seriesConformanceFixture';
import { UPDATE_EQUALS_FRESH_CASES } from './updateEqualsFreshCases';

const C1_DEFAULT_RENDER: SharedConformanceCase = {
    name: 'C1 default render',
    run: async ({ fixture, chart, canvas }) => {
        await compareImageSnapshot(chart, canvas, fixture.imageSnapshotDefaults);
        await fixture.assertions?.(chart);
    },
};

/**
 * C1 and C2 for each further chart of the fixture, on one chart: these replace the gallery examples suite, which
 * rendered, checked and updated every example.
 */
const C1_C2_EXAMPLE: FreshConformanceCase<ConformanceExample<SeriesConformanceFixtureOptions>> = {
    name: 'C1 default render and C2 update with the same options',
    each: ({ examples }) => examples ?? {},
    run: async ({ fixture, canvas, create, update }, example) => {
        const chart = await create(example.options);
        await example.assertions?.(chart);
        await compareImageSnapshot(chart, canvas, fixture.imageSnapshotDefaults);
        await expectUnchangedBy({ chart, canvas }, () => update(chart, example.options));
        await example.assertions?.(chart);
    },
};

const C2_UPDATE_WITH_SAME_OPTIONS: SharedConformanceCase = {
    name: 'C2 update with the same options changes nothing',
    run: async (context) => {
        await expectUnchangedBy(context, () => context.chart.update(context.options()));
        await context.fixture.assertions?.(context.chart);
    },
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

/** The chart's scene and state, to compare after steps that must leave the chart as they found it. */
function sceneAndState(chart: AgChartInstance<any>) {
    return { scene: sceneSampler(chart)(), state: chart.getState() };
}

function expectSameSceneAndState(
    chart: AgChartInstance<any>,
    expected: ReturnType<typeof sceneAndState>,
    what: string
) {
    const actual = sceneAndState(chart);
    expectSceneSamplesMatch(actual.scene, expected.scene);
    expect(actual.state, what).toEqual(expected.state);
}

/** The centre of the first drawn series node with an extent, or of the series area, in canvas coordinates. */
function seriesNodeCentre(chart: AgChartInstance<any>): [number, number] {
    for (const [key, { x, y, width, height, x1, y1, x2, y2 }] of sceneSampler(chart)()) {
        if (!/^series\[\d+\]\//.test(key) || /\/text\[/.test(key)) continue;
        if ([x, y, width, height].every((value) => typeof value === 'number')) return [x + width / 2, y + height / 2];
        if ([x1, y1, x2, y2].every((value) => typeof value === 'number')) return [(x1 + x2) / 2, (y1 + y2) / 2];
    }
    // Map line paths are sampled without an extent; the series covers the series area, so its centre is on it.
    const { x, y, width, height } = deproxy(chart).seriesRect!;
    return [x + width / 2, y + height / 2];
}

/**
 * Clicks the first legend item, which must toggle it unless the legend is static, and toggles it back. With
 * `restores`, the scene and state must then match the chart before the first click.
 */
async function expectLegendClickMatches(
    fixture: SeriesConformanceFixture,
    chart: AgChartInstance<any>,
    drive: ConformanceDriver,
    restores: boolean
) {
    const { legend } = fixture.capabilities;
    const toggles = legend === 'series' || legend === 'item';
    if (!toggles && legend !== 'static') return false;
    if (fixture.kind === 'chart') await chart.updateDelta({ legend: { enabled: true } });
    await drive.settle();
    const before = sceneAndState(chart);
    await drive.clickLegendItem(0);
    expect(
        JSON.stringify(chart.getState().legend) !== JSON.stringify(before.state.legend),
        'clicking a legend item toggles it'
    ).toBe(toggles);
    if (toggles) await drive.clickLegendItem(0);
    await drive.leave();
    if (restores) expectSameSceneAndState(chart, before, 'toggling a legend item off and on');
    return true;
}

const zoomModuleRegistered = () =>
    Array.from(ModuleRegistry.listModulesByType(ModuleType.Plugin)).some(({ name }) => name === 'zoom');

/** The drawn series and the pixels: map lines are sampled without an extent, so only their pixels show a zoom. */
const seriesGeometry = (chart: AgChartInstance<any>, canvas: MockCanvasContext) =>
    JSON.stringify([...sceneSampler(chart)()].filter(([key]) => key.startsWith('series'))) +
    Buffer.from(canvas.snapshot().data).toString('base64');

/** With zoom enabled, whether a wheel scroll over the series area changes the zoom state and the drawn series. */
async function scrollZooms(chart: AgChartInstance<any>, canvas: MockCanvasContext, drive: ConformanceDriver) {
    await chart.updateDelta({ zoom: { enabled: true } });
    await drive.settle();
    const { x, y, width, height } = deproxy(chart).seriesRect!;
    const before = { state: JSON.stringify(chart.getState().zoom), geometry: seriesGeometry(chart, canvas) };
    await drive.scroll(x + width / 2, y + height / 2, -3);
    return {
        state: JSON.stringify(chart.getState().zoom) !== before.state,
        geometry: seriesGeometry(chart, canvas) !== before.geometry,
    };
}

/**
 * Guards the fixture: cases gate on its declared capabilities, so a wrong one would skip coverage without failing. The
 * tooltip is checked on the focused item, or on a hovered one where the keyboard reaches none; zoom is checked only
 * where the zoom module is registered. Parts that leave the chart changed run in `CAPABILITIES_MATCH_UNRESTORED`.
 */
const CAPABILITIES_MATCH: SharedConformanceCase = {
    name: CAPABILITIES_MATCH_NAME,
    run: async ({ fixture, chart, canvas, driver: drive, options }) => {
        const { legend, keyboard, tooltip, zoom, clickAction = false } = fixture.capabilities;
        const dataKind = legendDataKind(chart);
        expect(dataKind === 'series' || dataKind === 'item' ? [dataKind, 'static'] : [dataKind], 'legend').toContain(
            legend
        );
        const created = sceneAndState(chart);

        await drive.tabIn();
        expect(getActiveHighlight(chart) != null, 'keyboard reaches a series item').toBe(keyboard);
        // The focused datum is the one hovered, so a series the keyboard cannot reach cannot declare a click action.
        const [x, y] = keyboard ? getFocusedDatumCanvasPoint(chart) : seriesNodeCentre(chart);
        if (!keyboard) await drive.hover(x, y);
        expect(isTooltipVisible(deproxy(chart)), 'tooltip on a series item').toBe(tooltip);
        if (keyboard) {
            await drive.hover(x, y);
            expect(getCursor(deproxy(chart)), 'hover cursor on a datum').toBe(clickAction ? 'pointer' : 'default');
            if (!clickAction) {
                const hovered = sceneAndState(chart);
                await drive.click(x, y);
                expectSameSceneAndState(chart, hovered, 'a click on a datum');
            }
        } else {
            expect(clickAction, 'click action').toBe(false);
        }
        await drive.leave();
        await drive.tabOut();
        expectSameSceneAndState(chart, created, 'keyboard, hover and click leave nothing behind');

        let changed = false;
        if (zoomModuleRegistered() && fixture.kind === 'chart') {
            const zoomed = await scrollZooms(chart, canvas, drive);
            expect(zoomed.state, 'a wheel scroll zooms').toBe(zoom);
            expect(zoomed.geometry, 'a zoom changes the drawn series or the pixels').toBe(zoomed.state);
            changed = true;
        }
        if (!(fixture.seriesType in LEGEND_TOGGLE_NOT_RESTORED)) {
            changed = (await expectLegendClickMatches(fixture, chart, drive, true)) || changed;
        }
        if (changed) await chart.update(options());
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
            await expectLegendClickMatches(fixture, chart, drive, false);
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

const POLAR_STALE_BOUNDS =
    'AG-19926: the polar axis line and grid rings keep the bounding box of the size before a resize';
const COLUMN_BEYOND_BOUNDS = 'AG-19927: the column paths draw beyond their cached bounding box towards the centre';
const BOX_BOUNDS_TOO_WIDE =
    'AG-19928: the box and whisker paths have a cached bounding box 2px wider than their outline';

const polarAxisAndRings = (...rings: string[]) =>
    Object.fromEntries(
        ['axis[unknown]/path[stroke]', ...rings.map((ring) => `axis[unknown]/grid/path[l:${ring}]`)].map((key) => [
            key,
            POLAR_STALE_BOUNDS,
        ])
    );

/** Path keys known to keep a bounding box that does not match their outline; fixing one fails its entry here. */
const STALE_BOUNDS_AFTER_RESIZE: Record<string, Record<string, string>> = {
    'box-plot': { 'series[0]/path[]': BOX_BOUNDS_TOO_WIDE, 'series[0]/path[#2]': BOX_BOUNDS_TOO_WIDE },
    nightingale: polarAxisAndRings('2', '4', '6'),
    'radar-area': polarAxisAndRings('2', '4', '6'),
    'radar-line': polarAxisAndRings('2', '4', '6'),
    'radial-bar': polarAxisAndRings('Q1', 'Q2', 'Q3'),
    'radial-column': {
        ...polarAxisAndRings('0', '5'),
        'series[0]/path[Q1]': COLUMN_BEYOND_BOUNDS,
        'series[0]/path[Q2]': COLUMN_BEYOND_BOUNDS,
        'series[0]/path[Q3]': COLUMN_BEYOND_BOUNDS,
    },
};

/** Series types whose chart draws its data as rects, sectors, markers or lines, so no path is compared. */
const DRAWS_NO_PATHS = new Set([
    'bar',
    'bubble',
    'donut',
    'heatmap',
    'histogram',
    'linear-gauge',
    'map-line',
    'map-line-background',
    'map-marker',
    'pie',
    'radial-gauge',
    'range-bar',
    'scatter',
    'sunburst',
    'treemap',
]);

/** A resize re-lays out every path, so a path whose cached bounding box is not recomputed shows here. */
const BOUNDS_CONTAIN_OUTLINES_AFTER_RESIZE: SharedConformanceCase = {
    name: 'path bounding boxes match the drawn outlines after a resize',
    run: async ({ fixture, chart, driver, options }) => {
        await chart.updateDelta({ width: 500, height: 350 });
        await driver.settle();
        const { compared, stale } = comparePathBounds(chart);
        await chart.update(options());
        const known = STALE_BOUNDS_AFTER_RESIZE[fixture.seriesType] ?? {};
        const byText = (a: string, b: string) => a.localeCompare(b);
        expect(compared > 0, 'paths compared').toBe(!DRAWS_NO_PATHS.has(fixture.seriesType));
        expect(stale.toSorted(byText), `stale bounding boxes: ${stale.join(', ')}`).toEqual(
            Object.keys(known).toSorted(byText)
        );
    },
};

export const SHARED_CONFORMANCE_CASES: SharedConformanceCase[] = [
    C1_DEFAULT_RENDER,
    C2_UPDATE_WITH_SAME_OPTIONS,
    C3_SET_EMPTY_STATE,
    CAPABILITIES_MATCH,
    BOUNDS_CONTAIN_OUTLINES_AFTER_RESIZE,
    C12_SIZE_SWEEP,
    ...INTERACTION_SHARED_CASES,
];

export const FRESH_CONFORMANCE_CASES: FreshConformanceCase<any>[] = [
    CAPABILITIES_MATCH_UNRESTORED,
    ALTERNATIVE_DATASET_DIFFERS,
    LABELS_DRAW,
    C1_C2_EXAMPLE,
    ...UPDATE_EQUALS_FRESH_CASES,
    ...INTERACTION_FRESH_CASES,
    ...DATA_CONFORMANCE_CASES,
];
