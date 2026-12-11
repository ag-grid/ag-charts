import { expect } from 'vitest';

import { ModuleRegistry, resetIds } from 'ag-charts-core';
import type { AgChartInstance, AgChartOptions, AgChartTheme, AgGaugeOptions } from 'ag-charts-types';

import { differingBytes } from '../expectSamePixels';
import { canvasImage } from '../glowRender';
import {
    type SceneGeometrySample,
    expectSceneSamplesMatch,
    prepareRealThemeTestOptions,
    prepareTestOptions,
    waitForChartStability,
} from '../utils';
import {
    type ConformanceTheme,
    type FreshCaseContext,
    type FreshConformanceCase,
    sceneSampler,
} from './conformanceCase';
import type { SeriesConformanceFixture, SeriesConformanceFixtureOptions } from './seriesConformanceFixture';

function prepare(
    { kind }: SeriesConformanceFixture,
    options: SeriesConformanceFixtureOptions,
    theme?: ConformanceTheme
): SeriesConformanceFixtureOptions {
    if (theme !== undefined) return prepareRealThemeTestOptions({ ...options, theme });
    return kind === 'gauge'
        ? prepareTestOptions({ ...(options as AgGaugeOptions) })
        : prepareTestOptions({ ...(options as AgChartOptions) });
}

/** The sample with the geometry of each hidden node left out, as a hidden node may keep whatever geometry it last had. */
function visibleGeometry(sample: SceneGeometrySample): SceneGeometrySample {
    return new Map([...sample].map(([key, props]) => [key, props.visible === 0 ? { visible: 0 } : props]));
}

/** An updated chart looks and behaves as a chart created with the options it was updated to. */
async function expectSameAsFresh(
    updated: AgChartInstance<any>,
    create: FreshCaseContext['create'],
    options: SeriesConformanceFixtureOptions,
    { theme, paintOrderDiffers = false }: { theme?: ConformanceTheme; paintOrderDiffers?: boolean } = {}
) {
    await waitForChartStability(updated);
    // Scene node names carry instance ids, which must count from where the updated chart's did.
    resetIds();
    const fresh = await create(options, { theme });

    expectSceneSamplesMatch(visibleGeometry(sceneSampler(updated)()), visibleGeometry(sceneSampler(fresh)()));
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
    run: async ({ fixture, create }) => {
        const chart = await create(fixture.options);
        await chart.update(prepare(fixture, fixture.alternative));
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
    run: async ({ fixture, create }) => {
        const chart = await create(fixture.options);
        await chart.update(prepare(fixture, fixture.options, C9_THEME));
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
    run: async ({ fixture, create }, type) => {
        const switched = withSeriesType(fixture.options, fixture.seriesType, type as string);
        const chart = await create(fixture.options);
        await chart.update(prepare(fixture, switched));
        await expectSameAsFresh(chart, create, switched);
    },
};

type Datum = Record<string, unknown>;

function mapDatasets(options: SeriesConformanceFixtureOptions, transform: (data: Datum[]) => Datum[]) {
    const result: any = { ...options };
    if (Array.isArray(result.data)) result.data = transform(result.data);
    if (Array.isArray(result.series)) {
        result.series = result.series.map((s: any) => (Array.isArray(s.data) ? { ...s, data: transform(s.data) } : s));
    }
    return result as SeriesConformanceFixtureOptions;
}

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

interface ZoomedDataSwap {
    data: (fixture: SeriesConformanceFixture) => SeriesConformanceFixtureOptions;
    /** The zoom the chart must keep; without one, the window the updated chart settled on, which must not be empty. */
    zoom?: ZoomState;
    /** Whether the new data puts the datums in another order. */
    reorders: boolean;
}

const ZOOMED_DATA_SWAPS: Record<string, ZoomedDataSwap> = {
    'to data over the same domain': { data: ({ alternative }) => alternative, zoom: ZOOMED_IN, reorders: true },
    'to data outside the window': { data: ({ options }) => lowestXDatums(options, 0.4), reorders: false },
};

const withZoom = (options: SeriesConformanceFixtureOptions, zoom?: ZoomState) =>
    ({
        ...options,
        animation: { enabled: false },
        zoom: { enabled: true },
        ...(zoom && { initialState: { zoom } }),
    }) as SeriesConformanceFixtureOptions;

/** Needs the zoom module, so it runs only where the enterprise modules are registered. */
export const C11_DATA_SWAPPED_WHILE_ZOOMED: FreshConformanceCase = {
    name: 'C11 data swapped while zoomed equals a fresh zoomed chart',
    applies: ({ capabilities }) => capabilities.zoom && ModuleRegistry.hasModule('zoom'),
    each: () => ZOOMED_DATA_SWAPS,
    run: async ({ fixture, create }, row) => {
        const { data, zoom, reorders } = row as ZoomedDataSwap;
        const chart = await create(withZoom(fixture.options, ZOOMED_IN));
        await chart.update(prepare(fixture, withZoom(data(fixture))));
        await waitForChartStability(chart);

        // Only the ratio: a range read back from `getState` does not restore the same window.
        const ratioX = chart.getState().zoom?.ratioX ?? { start: 0, end: 1 };
        expect(ratioX.end - ratioX.start, 'the zoomed window is empty').toBeGreaterThan(0);
        await expectSameAsFresh(chart, create, withZoom(data(fixture), zoom ?? { ratioX }), {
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
