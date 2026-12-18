/**
 * Conformance cases C8 to C11: an updated chart matches a chart created fresh with the options it was updated to.
 *
 * F-<n> ids are findings listed in AG-19872 (https://ag-grid.atlassian.net/browse/AG-19872), awaiting Product review.
 */
import { expect } from 'vitest';

import { ModuleRegistry, dateToNumber, resetIds } from 'ag-charts-core';
import type { AgChartInstance, AgChartOptions, AgChartTheme } from 'ag-charts-types';

import { differingBytes } from '../expectSamePixels';
import { canvasImage } from '../glowRender';
import { expectNonBlank, expectSceneSamplesMatch, waitForChartStability } from '../utils';
import {
    type ConformanceTheme,
    type FreshCaseContext,
    type FreshConformanceCase,
    sceneSampler,
} from './conformanceCase';
import { mapDatasets } from './conformanceData';
import type { SeriesConformanceFixture, SeriesConformanceFixtureOptions } from './seriesConformanceFixture';

function paintsDifferently(a: AgChartInstance<any>, b: AgChartInstance<any>) {
    const [imageA, imageB] = [canvasImage(a), canvasImage(b)];
    expect(imageA.data.length, 'the two canvases are the same size').toBe(imageB.data.length);
    return differingBytes(imageA, imageB) > 0;
}

/** An updated chart looks and behaves as a chart created with the options it was updated to. */
async function expectSameAsFresh(
    updated: AgChartInstance<any>,
    create: FreshCaseContext['create'],
    options: SeriesConformanceFixtureOptions,
    { theme, paintOrderDiffers = false }: { theme?: ConformanceTheme; paintOrderDiffers?: boolean } = {}
) {
    await waitForChartStability(updated);
    // The state names series by generated ids, which must count from where the updated chart's did.
    resetIds();
    const fresh = await create(options, { theme });

    expectSceneSamplesMatch(sceneSampler(updated)(), sceneSampler(fresh)());
    expectNonBlank(canvasImage(fresh));
    expect(paintsDifferently(updated, fresh), 'the updated chart paints differently').toBe(paintOrderDiffers);
    expect(updated.getState()).toEqual(fresh.getState());
    return fresh;
}

/**
 * Series types whose markers keep their old paint order after new data, so overlapping markers stack differently from a
 * fresh chart. Each is asserted to still differ, so that the fix fails here until its entry is removed.
 */
const DATA_SWAP_PAINT_ORDER_FAILURES: Record<string, string> = {
    bubble: 'AG-19800: bubbleSeries.updateDatumSelection matches markers by datum id and keeps their old z-order',
};

const C8_DATA_SWAPPED: FreshConformanceCase = {
    name: 'C8 data swapped equals a fresh chart with the new data',
    applies: ({ alternativeChanges }) => alternativeChanges !== 'nothing',
    run: async ({ fixture, create, update }) => {
        const chart = await create(fixture.options);
        await update(chart, fixture.alternative);
        await expectSameAsFresh(chart, create, fixture.alternative, {
            paintOrderDiffers: fixture.seriesType in DATA_SWAP_PAINT_ORDER_FAILURES,
        });
    },
};

/** Another base theme, with an override of legend padding, which a theme change has to apply. */
const C9_THEME: AgChartTheme = {
    baseTheme: 'ag-default-dark',
    overrides: {
        common: {
            legend: { padding: 24, item: { padding: { left: 12, right: 12 } } },
        },
    },
};

const C9_THEME_CHANGED: FreshConformanceCase = {
    name: 'C9 theme change equals a fresh themed chart',
    run: async ({ fixture, create, update }) => {
        const chart = await create(fixture.options);
        await update(chart, fixture.options, { theme: C9_THEME });
        await expectSameAsFresh(chart, create, fixture.options, { theme: C9_THEME });
    },
};

/** The options of a series that are named for a data key or its display name, which every series type keeps. */
const isDataKeyOption = (option: string) => option === 'data' || option === 'id' || /(Key|Name)$/.test(option);

/** `options` with every series of type `from` replaced by one of type `to` that shows the same data keys. */
function withSeriesType(options: SeriesConformanceFixtureOptions, from: string, to: string) {
    const series = ((options as AgChartOptions).series ?? []).map((s) =>
        s.type === from
            ? {
                  ...Object.fromEntries(
                      Object.keys(s)
                          .filter(isDataKeyOption)
                          .map((option) => [option, s[option as keyof typeof s]])
                  ),
                  type: to,
              }
            : s
    );
    return { ...options, series } as SeriesConformanceFixtureOptions;
}

const C10_SERIES_TYPE_CHANGED: FreshConformanceCase<string> = {
    name: 'C10 series type change equals a fresh chart',
    applies: ({ capabilities }) => capabilities.seriesTypeSwitches.length > 0,
    each: ({ capabilities }) => Object.fromEntries(capabilities.seriesTypeSwitches.map((type) => [`to ${type}`, type])),
    run: async ({ fixture, create, update }, type) => {
        const switched = withSeriesType(fixture.options, fixture.seriesType, type);
        const chart = await create(fixture.options);
        await update(chart, switched);
        await expectSameAsFresh(chart, create, switched);
    },
};

const xKeyOf = (options: SeriesConformanceFixtureOptions) =>
    ((options as AgChartOptions).series?.[0] as { xKey?: string } | undefined)?.xKey;

/** The datums with the lowest x values, or the first ones for categories, so that a window over the end misses them. */
function lowestXDatums(options: SeriesConformanceFixtureOptions, fraction: number) {
    const xKey = xKeyOf(options);
    return mapDatasets(options, (data) => {
        const values = data.map((datum) => dateToNumber(xKey == null ? undefined : datum[xKey]));
        let kept;
        if (values.every((value): value is number => typeof value === 'number')) {
            const cut = values.toSorted((a, b) => a - b)[Math.floor(values.length * fraction)];
            kept = data.filter((_, index) => values[index] < cut);
        } else {
            kept = data.slice(0, Math.ceil(data.length * fraction));
        }
        expect(kept.length, 'the data outside the window is a proper part of the data').toBeGreaterThan(0);
        expect(kept.length, 'the data outside the window is a proper part of the data').toBeLessThan(data.length);
        return kept;
    });
}

type ZoomState = NonNullable<ReturnType<AgChartInstance['getState']>['zoom']>;

const ZOOMED_IN: ZoomState = { ratioX: { start: 0.6, end: 1 } };

type ZoomRatio = NonNullable<ZoomState['ratioX']>;

/**
 * Series types on a band x axis. F-5: whether their window should reset when the data leaves it is undecided, so they
 * skip the row that moves the data out of the window.
 */
const BAND_X_AXIS_TYPES = new Set([
    'bar',
    'box-plot',
    'heatmap',
    'waterfall',
    'range-bar',
    'range-area',
    'candlestick',
    'ohlc',
    'hlc',
]);

/** An x axis with a fixed `min` and `max` keeps its domain whatever the data, so the window cannot miss it. */
function hasFixedXDomain(options: SeriesConformanceFixtureOptions) {
    const x = (options as AgChartOptions & { axes?: { x?: { min?: unknown; max?: unknown } } }).axes?.x;
    return x?.min != null && x?.max != null;
}

interface ZoomedDataSwap {
    data: (fixture: SeriesConformanceFixture) => SeriesConformanceFixtureOptions;
    /** What the default `preserveDomain` rule makes of the window, asserted before comparing with a fresh chart. */
    expectZoom: (ratioX: ZoomRatio) => void;
    /** Whether the new data puts the datums in another order. */
    reorders: boolean;
    /** Whether the window stays narrower than the full range after the swap. */
    staysZoomed: boolean;
}

function zoomedDataSwaps(fixture: SeriesConformanceFixture): Record<string, ZoomedDataSwap> {
    const rows: Record<string, ZoomedDataSwap> = {};
    if (fixture.alternativeChanges !== 'nothing') {
        rows['to the alternative data'] = {
            data: ({ alternative }) => alternative,
            expectZoom: ({ start = 0, end = 1 }) => {
                expect(end - start, 'the zoomed window is empty').toBeGreaterThan(0);
                expect(end - start, 'the zoom was reset').toBeLessThan(1);
            },
            reorders: true,
            staysZoomed: true,
        };
    }
    // Without an x key, as on a map, no subset of the data is known to fall outside the window.
    if (!BAND_X_AXIS_TYPES.has(fixture.seriesType) && xKeyOf(fixture.options) != null) {
        const keepsWindow = hasFixedXDomain(fixture.options);
        rows['to data outside the window'] = {
            data: ({ options }) => lowestXDatums(options, 0.4),
            expectZoom: keepsWindow
                ? (ratioX) => expect(ratioX, 'a fixed domain keeps the window').toEqual(ZOOMED_IN.ratioX)
                : (ratioX) => expect(ratioX, 'a window that misses the data resets').toEqual({ start: 0, end: 1 }),
            reorders: false,
            staysZoomed: keepsWindow,
        };
    }
    if (Object.keys(rows).length === 0) {
        throw new Error(`C11 has no data swap to test on ${fixture.seriesType}: exclude it in applies with a reason`);
    }
    return rows;
}

const withZoom = (options: SeriesConformanceFixtureOptions, zoom?: ZoomState) =>
    ({
        ...options,
        zoom: { enabled: true },
        ...(zoom && { initialState: { zoom } }),
    }) as SeriesConformanceFixtureOptions;

/** Needs the zoom module, so it runs only where the enterprise modules are registered. */
export const C11_DATA_SWAPPED_WHILE_ZOOMED: FreshConformanceCase<ZoomedDataSwap> = {
    name: 'C11 data swapped while zoomed equals a fresh zoomed chart',
    // A background series draws no data values, so no data swap changes it.
    applies: ({ capabilities, alternativeChanges, options }) =>
        capabilities.zoom &&
        ModuleRegistry.hasModule('zoom') &&
        (alternativeChanges !== 'nothing' || xKeyOf(options) != null),
    each: zoomedDataSwaps,
    run: async ({ fixture, create, update }, { data, expectZoom, reorders, staysZoomed }) => {
        const chart = await create(withZoom(fixture.options, ZOOMED_IN));
        expect(chart.getState().zoom?.ratioX, 'the chart starts zoomed in').toEqual(ZOOMED_IN.ratioX);
        await update(chart, withZoom(data(fixture)));

        // Only the ratio: a range read back from `getState` does not restore the same window.
        const ratioX = chart.getState().zoom?.ratioX;
        expect(ratioX, 'the state reports the zoom').toBeDefined();
        expectZoom(ratioX!);
        const fresh = await expectSameAsFresh(chart, create, withZoom(data(fixture), { ratioX }), {
            paintOrderDiffers: reorders && fixture.seriesType in DATA_SWAP_PAINT_ORDER_FAILURES,
        });

        // Pixels, not the scene sample, which records some paths (map lines) without their extent.
        const unzoomed = await create(withZoom(data(fixture)));
        expect(paintsDifferently(fresh, unzoomed), 'the zoom changes the drawing').toBe(staysZoomed);
    },
};

export const UPDATE_EQUALS_FRESH_CASES: FreshConformanceCase<any>[] = [
    C8_DATA_SWAPPED,
    C9_THEME_CHANGED,
    C10_SERIES_TYPE_CHANGED,
    C11_DATA_SWAPPED_WHILE_ZOOMED,
];
