import { afterEach, describe, expect, it } from 'vitest';

import type { AgChartInstance, AgChartOptions, AgLineDashName } from 'ag-charts-community';
import {
    compareImageSnapshot,
    getLegendItemNodes,
    getSeriesAt,
    getSeriesOptions,
    hoverAction,
    setupMockCanvas,
    setupMockConsole,
    waitForChartStability,
} from 'ag-charts-community-test';

import { collectShapes, createEnterpriseChart, drawnLineDashes } from '../test/utils';
import { ukRoadData } from './map-test/ukRoadData';
import ukRoadTopology from './map-test/ukRoadTopology.json';

type Dash = number[] | AgLineDashName;
type ResolvedOptions = {
    lineDash?: number[];
    marker?: { lineDash?: number[] };
    item?: Record<string, ResolvedOptions>;
    segmentation?: { segments: ResolvedOptions[] };
};

interface Case {
    type: string;
    /** The data keys of the series at `index`, each series drawn apart from the others. */
    keys: (index: number) => object;
    /** The option that names the series in the legend. */
    nameKey: string;
    items: string[];
    /** An item `lineDash` set on the series at `index`, in place of the series' own. */
    itemDash?: { item: string; index: number; dash: number[] };
}

/** How a series dash that is set reaches the series: on the series itself, or by a theme override for its type. */
interface Route {
    name: string;
    /** The `lineDash` option of each series. */
    seriesDashes: (Dash | undefined)[];
    /** The `lineDash` that a theme override sets on every series of the type. */
    override?: number[];
    expected: number[][];
}

const SERIES_COUNT = 4;

/** `hi0`..`hi3` and `lo0`..`lo3`, each series 3 above the one before so that their strokes do not overlap. */
const DATA = [5, 7, 4, 6].map((value, i) => {
    const datum: Record<string, string | number> = { x: 'ABCD'[i] };
    for (let index = 0; index < SERIES_COUNT; index++) {
        datum[`hi${index}`] = value + 3 * index;
        datum[`lo${index}`] = value + 3 * index - 2;
    }
    return datum;
});

const CASES: Case[] = [
    { type: 'line', keys: (i) => ({ xKey: 'x', yKey: `hi${i}` }), nameKey: 'yName', items: [] },
    { type: 'area', keys: (i) => ({ xKey: 'x', yKey: `hi${i}`, fillOpacity: 0.2 }), nameKey: 'yName', items: [] },
    {
        type: 'range-area',
        keys: (i) => ({ xKey: 'x', yLowKey: `lo${i}`, yHighKey: `hi${i}` }),
        nameKey: 'yName',
        items: ['low', 'high'],
        // An item dash replaces the series dash outright, as it did before the palette: `[2]` over `[12, 4]` is not `[2, 4]`.
        itemDash: { item: 'low', index: 2, dash: [2] },
    },
    { type: 'radar-line', keys: (i) => ({ angleKey: 'x', radiusKey: `hi${i}` }), nameKey: 'radiusName', items: [] },
    {
        type: 'radar-area',
        keys: (i) => ({ angleKey: 'x', radiusKey: `hi${i}`, fillOpacity: 0.2 }),
        nameKey: 'radiusName',
        items: [],
    },
];

/** A dash array and a stock name, which scales by the `strokeWidth` of 2: `'dot'` is `[2, 3]`. */
const PALETTE: Dash[] = [[12, 4], 'dot'];
const DOT = [2, 3];

const ROUTES: Route[] = [
    // Series 0 sets a dash shorter than the palette's, so none of the palette's elements may show through.
    {
        name: 'an explicit lineDash',
        seriesDashes: [[2], undefined, undefined, undefined],
        expected: [[2], DOT, [12, 4], DOT],
    },
    // A theme override sets the dash of every series, so the palette shows on none.
    { name: 'a theme override', seriesDashes: [], override: [2], expected: [[2], [2], [2], [2]] },
];

describe('palette.lineDashes', () => {
    setupMockConsole();
    const ctx = setupMockCanvas();

    let chart: AgChartInstance | undefined;
    afterEach(() => {
        chart?.destroy();
        chart = undefined;
    });

    const create = async (options: object) => {
        chart = await createEnterpriseChart({ width: 600, height: 400, ...options } as AgChartOptions);
        await waitForChartStability(chart);
        return chart;
    };

    const seriesDash = (index: number) => getSeriesOptions<ResolvedOptions>(chart!, index).lineDash;

    const drawnDashes = (index: number) =>
        drawnLineDashes(collectShapes(getSeriesAt(chart!, index).contentGroup)).drawn;

    it.each(ROUTES.flatMap((route) => CASES.map((testCase) => ({ ...testCase, route }))))(
        '$type rotates the palette by series index, behind $route.name',
        async ({ type, keys, nameKey, items, itemDash, route }) => {
            const { expected, override } = route;

            await create({
                data: DATA,
                theme: {
                    palette: { lineDashes: PALETTE },
                    overrides: override && { [type]: { series: { lineDash: override } } },
                },
                series: expected.map((_, i) => ({
                    type,
                    ...keys(i),
                    strokeWidth: 2,
                    lineDash: route.seriesDashes[i],
                    item: itemDash?.index === i ? { [itemDash.item]: { lineDash: itemDash.dash } } : undefined,
                    [nameKey]: `s${i}`,
                })),
            });

            expect(expected.map((_, i) => seriesDash(i))).toEqual(expected);
            for (const item of items) {
                const itemDashes = expected.map((_, i) => getSeriesOptions<ResolvedOptions>(chart!, i).item?.[item]);
                const itemExpected = expected.map((dash, i) =>
                    itemDash?.item === item && itemDash.index === i ? itemDash.dash : dash
                );
                expect(itemDashes.map((options) => options?.lineDash)).toEqual(itemExpected);
            }
            expect(getLegendItemNodes(chart!).map((node) => node.line?.lineDash)).toEqual(expected);
            await compareImageSnapshot(chart!, ctx);
        }
    );

    it('replaces the base theme palette and leaves other strokes solid, under stylers too', async () => {
        await create({
            data: DATA,
            theme: {
                baseTheme: {
                    palette: {
                        lineDashes: [
                            [1, 1],
                            [2, 2],
                            [3, 3],
                        ],
                    },
                },
                palette: { lineDashes: [[8, 4]] },
            },
            series: [
                { type: 'bar', xKey: 'x', yKey: 'lo0', strokeWidth: 2 },
                // A styler that sets no `lineDash` leaves the palette's pattern.
                { type: 'line', xKey: 'x', yKey: 'hi1', marker: { strokeWidth: 2 }, styler: () => ({ stroke: 'red' }) },
                { type: 'line', xKey: 'x', yKey: 'hi2', styler: () => ({ lineDash: [2] }) },
                {
                    type: 'area',
                    xKey: 'x',
                    yKey: 'hi3',
                    fillOpacity: 0.2,
                    strokeWidth: 2,
                    styler: () => ({ lineDash: [] }),
                },
                // A segment's dash replaces the series' own, so `[2]` is not `[2, 4]` over the palette's `[8, 4]`.
                {
                    type: 'line',
                    xKey: 'x',
                    yKey: 'hi0',
                    segmentation: {
                        enabled: true,
                        key: 'x',
                        segments: [
                            { start: 'A', stop: 'B', lineDash: [2] },
                            { start: 'B', stop: 'C', lineDash: [] },
                            { start: 'C' },
                        ],
                    },
                },
            ],
        });

        // The custom palette replaces the base theme's whole: every series takes `[8, 4]`, none `[2, 2]` or `[3, 3]`.
        expect([1, 2, 3, 4].map(seriesDash)).toEqual([
            [8, 4],
            [8, 4],
            [8, 4],
            [8, 4],
        ]);
        expect(seriesDash(0)).toEqual([]);
        expect(getSeriesOptions<ResolvedOptions>(chart!, 1).marker?.lineDash).toEqual([]);

        expect(
            getSeriesOptions<ResolvedOptions>(chart!, 4).segmentation?.segments.map((segment) => segment.lineDash)
        ).toEqual([[2], [], [8, 4]]);

        // A styler's array replaces the palette's pattern.
        expect([0, 1, 2, 3].map(drawnDashes)).toEqual([new Set(), new Set(['8,4']), new Set(['2']), new Set()]);
        await compareImageSnapshot(chart!, ctx);
    });

    it('map-line rotates the palette past a background series, in the legend too', async () => {
        const roads = (names: string[]) => ukRoadData.filter(({ name }) => names.includes(name));
        const series = (title: string, names: string[], extra?: object) => ({
            type: 'map-line',
            idKey: 'name',
            title,
            data: roads(names),
            strokeWidth: 2,
            ...extra,
        });

        await create({
            topology: ukRoadTopology,
            theme: { palette: { lineDashes: PALETTE } },
            legend: { enabled: true },
            series: [
                { type: 'map-line-background' },
                series('s0', ['M1', 'M6', 'M8']),
                series('s1', ['M3', 'M5', 'M9']),
                series('s2', ['M11', 'M18', 'M20']),
                series('s3', ['M25', 'M40', 'M42'], { lineDash: [2] }),
            ],
        });

        const expected = [[12, 4], DOT, [12, 4], [2]];
        expect([1, 2, 3, 4].map(seriesDash)).toEqual(expected);
        expect([1, 2, 3, 4].map(drawnDashes)).toEqual(expected.map((dash) => new Set([dash.join()])));
        expect(getLegendItemNodes(chart!).map((node) => node.line?.lineDash)).toEqual(expected);
        await compareImageSnapshot(chart!, ctx);

        // Highlighting a road of the dotted series keeps its pattern.
        await hoverAction(461, 475)(chart!);
        await waitForChartStability(chart!);
        expect([1, 2, 3, 4].map(drawnDashes)).toEqual(expected.map((dash) => new Set([dash.join()])));
        await compareImageSnapshot(chart!, ctx);
    });
});
