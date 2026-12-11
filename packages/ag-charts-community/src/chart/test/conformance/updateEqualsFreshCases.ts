import { expect } from 'vitest';

import { ModuleRegistry, resetIds } from 'ag-charts-core';
import type { AgChartInstance, AgChartOptions, AgChartTheme } from 'ag-charts-types';

import { differingBytes } from '../expectSamePixels';
import { canvasImage } from '../glowRender';
import { type SceneGeometrySample, expectSceneSamplesMatch, waitForChartStability } from '../utils';
import {
    type ConformanceTheme,
    type FreshCaseContext,
    type FreshConformanceCase,
    sceneSampler,
} from './conformanceCase';
import { mapDatasets } from './conformanceData';
import type { SeriesConformanceFixture, SeriesConformanceFixtureOptions } from './seriesConformanceFixture';

/**
 * The visible nodes, with the `#n` suffixes of repeated names counted over them alone: a hidden node may keep whatever
 * text and geometry it last had, and its name would otherwise shift the suffixes of the visible nodes.
 */
function visibleNodes(sample: SceneGeometrySample): SceneGeometrySample {
    const seen = new Map<string, number>();
    const visible: SceneGeometrySample = new Map();
    for (const [key, props] of sample) {
        if (props.visible === 0) continue;
        const name = key.replace(/#\d+]$/, ']');
        const count = (seen.get(name) ?? 0) + 1;
        seen.set(name, count);
        visible.set(count === 1 ? name : name.replace(/]$/, `#${count}]`), props);
    }
    return visible;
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

    expectSceneSamplesMatch(visibleNodes(sceneSampler(updated)()), visibleNodes(sceneSampler(fresh)()));
    const expected = canvasImage(fresh);
    expect(
        expected.data.some((byte) => byte !== expected.data[0]),
        'the fresh chart drew nothing'
    ).toBe(true);
    expect(differingBytes(canvasImage(updated), expected) > 0, 'the updated chart paints differently').toBe(
        paintOrderDiffers
    );
    expect(updated.getState()).toEqual(fresh.getState());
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

const C10_SERIES_TYPE_CHANGED: FreshConformanceCase = {
    name: 'C10 series type change equals a fresh chart',
    applies: ({ capabilities }) => capabilities.seriesTypeSwitches.length > 0,
    each: ({ capabilities }) => Object.fromEntries(capabilities.seriesTypeSwitches.map((type) => [`to ${type}`, type])),
    run: async ({ fixture, create, update }, type) => {
        const switched = withSeriesType(fixture.options, fixture.seriesType, type as string);
        const chart = await create(fixture.options);
        await update(chart, switched);
        await expectSameAsFresh(chart, create, switched);
    },
};

const toComparable = (value: unknown) => (value instanceof Date ? value.getTime() : value);

/** The datums with the lowest x values, or the first ones for categories, so that a window over the end misses them. */
function lowestXDatums(options: SeriesConformanceFixtureOptions, fraction: number) {
    const xKey = ((options as AgChartOptions).series?.[0] as { xKey?: string } | undefined)?.xKey;
    return mapDatasets(options, (data) => {
        const values = data.map((datum) => toComparable(xKey == null ? undefined : datum[xKey]));
        if (!values.every((value): value is number => typeof value === 'number')) {
            return data.slice(0, Math.ceil(data.length * fraction));
        }
        const cut = values.toSorted((a, b) => a - b)[Math.floor(values.length * fraction)];
        return data.filter((_, index) => values[index] < cut);
    });
}

type ZoomState = NonNullable<ReturnType<AgChartInstance['getState']>['zoom']>;

const ZOOMED_IN: ZoomState = { ratioX: { start: 0.6, end: 1 } };

type ZoomRatio = NonNullable<ZoomState['ratioX']>;

/**
 * Series types on a band x axis, which keep their zoom ratio when the data leaves the window. F-5: whether they should
 * reset like a continuous axis awaits a Product ruling, so nothing is asserted about the window they keep.
 */
const BAND_X_AXIS_TYPES = new Set(['bar', 'box-plot', 'heatmap', 'waterfall', 'range-bar', 'range-area', 'candlestick', 'ohlc', 'hlc']);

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
}

function expectZoomedWindow({ start = 0, end = 1 }: ZoomRatio) {
    expect(end - start, 'the zoomed window is empty').toBeGreaterThan(0);
}

function zoomedDataSwaps(fixture: SeriesConformanceFixture): Record<string, ZoomedDataSwap> {
    const windowCanMissData = !BAND_X_AXIS_TYPES.has(fixture.seriesType) && !hasFixedXDomain(fixture.options);
    const outsideTheWindow: ZoomedDataSwap = {
        data: ({ options }) => lowestXDatums(options, 0.4),
        expectZoom: windowCanMissData
            ? (ratioX) => expect(ratioX, 'a window that misses the data resets').toEqual({ start: 0, end: 1 })
            : expectZoomedWindow,
        reorders: false,
    };
    if (fixture.alternativeChanges === 'nothing') return { 'to data outside the window': outsideTheWindow };
    return {
        'to the alternative data': {
            data: ({ alternative }) => alternative,
            expectZoom: (ratioX) => {
                expectZoomedWindow(ratioX);
                expect((ratioX.end ?? 1) - (ratioX.start ?? 0), 'the zoom was reset').toBeLessThan(1);
            },
            reorders: true,
        },
        'to data outside the window': outsideTheWindow,
    };
}

const withZoom = (options: SeriesConformanceFixtureOptions, zoom?: ZoomState) =>
    ({
        ...options,
        zoom: { enabled: true },
        ...(zoom && { initialState: { zoom } }),
    }) as SeriesConformanceFixtureOptions;

/** Needs the zoom module, so it runs only where the enterprise modules are registered. */
export const C11_DATA_SWAPPED_WHILE_ZOOMED: FreshConformanceCase = {
    name: 'C11 data swapped while zoomed equals a fresh zoomed chart',
    applies: ({ capabilities }) => capabilities.zoom && ModuleRegistry.hasModule('zoom'),
    each: zoomedDataSwaps,
    run: async ({ fixture, create, update }, row) => {
        const { data, expectZoom, reorders } = row as ZoomedDataSwap;
        const chart = await create(withZoom(fixture.options, ZOOMED_IN));
        await update(chart, withZoom(data(fixture)));

        // Only the ratio: a range read back from `getState` does not restore the same window.
        const ratioX = chart.getState().zoom?.ratioX ?? { start: 0, end: 1 };
        expectZoom(ratioX);
        await expectSameAsFresh(chart, create, withZoom(data(fixture), { ratioX }), {
            paintOrderDiffers: reorders && fixture.seriesType in DATA_SWAP_PAINT_ORDER_FAILURES,
        });
    },
};

export const UPDATE_EQUALS_FRESH_CASES: FreshConformanceCase[] = [
    C8_DATA_SWAPPED,
    C9_THEME_CHANGED,
    C10_SERIES_TYPE_CHANGED,
    C11_DATA_SWAPPED_WHILE_ZOOMED,
];
