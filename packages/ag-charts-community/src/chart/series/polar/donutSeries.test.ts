import { loadImage as skiaLoadImage } from 'skia-canvas';
import { afterEach, beforeEach, describe, expect, it, test, vi } from 'vitest';

import { EllipsisChar, Text, Transformable, boxOverlapsSector } from 'ag-charts-core';
import type { BBox, Line, Sector, Shape } from 'ag-charts-core';
import { classCast } from 'ag-charts-test';
import type {
    AgChartOptions,
    AgChartTheme,
    AgColorType,
    AgDonutSeriesOptions,
    AgStandaloneChartOptions,
} from 'ag-charts-types';

import { AgCharts } from '../../../api/agCharts';
import type { Chart } from '../../chart';
import type { AgChartProxy } from '../../chartProxy';
import {
    getSeriesCalloutNodes,
    getVisibleLabelTextNodes,
    withUndocumentedOptions,
} from '../../test/communitySeriesAccessors';
import { COMMUNITY_SERIES_FIXTURES } from '../../test/conformance/communitySeriesFixtures';
import { describeSeriesConformance } from '../../test/conformance/describeSeriesConformance';
import * as examples from '../../test/examples';
import { type MockDonutCalloutLineItemStyler, newFreezableMock } from '../../test/freezableMock';
import { getLegendItemNodes, getSeriesSelectionNodes } from '../../test/seriesAccessors';
import {
    IMAGE_SNAPSHOT_DEFAULTS,
    PATTERN_SNAPSHOT_DEFAULTS,
    chartPixelAt,
    clickAction,
    compareImageSnapshot,
    createChart,
    deproxy,
    doubleClickAction,
    doubleTapAction,
    expectWarningsCalls,
    hoverAction,
    prepareTestOptions,
    setupMockCanvas,
    setupMockConsole,
    stubChartImageLoader,
    tapAction,
    waitForChartStability,
} from '../../test/utils';
import { DonutNodeTag, DonutSeries } from './donutSeries';
import * as polarExamples from './test/examples';

function* iterLegendMarkerLabels(myChart: Chart) {
    for (const label of getLegendItemNodes(myChart)) {
        const { x, y } = Transformable.toCanvas(label).computeCenter();
        yield { x, y, text: String(label.label.text) };
    }
}

interface CalloutLabelBox {
    text: string;
    box: BBox;
}

interface SectorBounds {
    startAngle: number;
    endAngle: number;
    innerRadius: number;
    outerRadius: number;
}

/** Every polar series in a chart is centred on the same point, so all of this is one coordinate space. */
function calloutSeries(myChart: Chart) {
    const series: unknown[] = deproxy(myChart).series;
    return series.filter((entry): entry is DonutSeries => entry instanceof DonutSeries);
}

/** Element access keeps the internal reads type-checked; the invariants are about what was drawn. */
const calloutNodeDataOf = (series: DonutSeries) => series['calloutNodeData'];

function sectorNodesOf(series: DonutSeries) {
    return series['itemSelection'].nodes().filter((node) => node.visible && node.outerRadius > node.innerRadius);
}

function visibleCalloutLabels(myChart: Chart): CalloutLabelBox[] {
    const labels: CalloutLabelBox[] = [];
    for (const series of calloutSeries(myChart)) {
        for (const datum of calloutNodeDataOf(series)) {
            const label = datum.calloutLabel;
            if (label?.box == null || label.hidden) continue;
            labels.push({ text: String(label.text), box: label.box });
        }
    }
    return labels;
}

function drawnSectors(myChart: Chart): SectorBounds[] {
    return calloutSeries(myChart).flatMap((series) =>
        sectorNodesOf(series).map(({ startAngle, endAngle, innerRadius, outerRadius }) => ({
            startAngle,
            endAngle,
            innerRadius,
            outerRadius,
        }))
    );
}

/**
 * A label is only ever pushed out as far as the largest sector of its own series, so where that
 * series has one radius no push can clear a sector - a sibling series at another radius does not
 * widen the bracket.
 */
function hasVariableRadius(myChart: Chart) {
    return calloutSeries(myChart).some((series) => {
        const radii = sectorNodesOf(series).map((node) => node.outerRadius);
        return Math.max(...radii) - Math.min(...radii) > 1e-6;
    });
}

function labelsOverlappingASector(myChart: Chart) {
    const sectors = drawnSectors(myChart);
    return visibleCalloutLabels(myChart)
        .filter(({ box }) => sectors.some((sector) => boxOverlapsSector(box, sector)))
        .map(({ text }) => text);
}

function labelsOverlappingEachOther(myChart: Chart) {
    const labels = visibleCalloutLabels(myChart);
    const offenders: string[] = [];
    for (let i = 0; i < labels.length; i++) {
        for (let j = i + 1; j < labels.length; j++) {
            if (labels[i].box.collidesBBox(labels[j].box)) {
                offenders.push(`${labels[i].text} / ${labels[j].text}`);
            }
        }
    }
    return offenders;
}

/** A label's border is stroked inside its box, so a line end meets it anywhere across the stroke's width. */
function calloutLinesMissingTheirBorder(myChart: Chart, borderWidth: number) {
    const tolerance = 1e-3;
    const offenders: string[] = [];
    for (const series of calloutSeries(myChart)) {
        const data = calloutNodeDataOf(series);
        for (const line of series['calloutLabelSelection'].selectByTag<Line>(DonutNodeTag.CalloutLine)) {
            const label = data.find((datum) => datum === line.closestDatum())?.calloutLabel;
            if (!line.visible || label?.box == null || label.hidden) continue;

            const { x2, y2 } = line;
            const outer = label.box;
            const inner = outer.clone().shrink(borderWidth);
            const gap = Math.sqrt(outer.distanceSquared(x2, y2));
            const depth = Math.min(x2 - inner.x, inner.x + inner.width - x2, y2 - inner.y, inner.y + inner.height - y2);
            if (gap > tolerance || depth > tolerance) {
                offenders.push(`${String(label.text)} (gap ${gap.toFixed(2)}, depth ${depth.toFixed(2)})`);
            }
        }
    }
    return offenders;
}

// Bespoke: width/height are applied after `prepareTestOptions`, which `createChart` would overwrite with the defaults.
async function createSizedChart(options: AgStandaloneChartOptions, width: number, height: number) {
    const prepared = prepareTestOptions({ ...options });
    prepared.width = width;
    prepared.height = height;
    const sized = deproxy(AgCharts.create(prepared) as AgChartProxy);
    await waitForChartStability(sized);
    return sized;
}

/** Short sectors between tall ones, in a chart too narrow for their labels to be pushed clear. */
const NARROW_SHORT_BETWEEN_TALL: AgStandaloneChartOptions = {
    data: [
        { name: 'Tall A', value: 30, radius: 100 },
        { name: 'Short 1', value: 5, radius: 30 },
        { name: 'Tall B', value: 30, radius: 100 },
        { name: 'Short 2', value: 5, radius: 30 },
        { name: 'Tall C', value: 30, radius: 100 },
        { name: 'Short 3', value: 5, radius: 30 },
    ],
    series: [{ type: 'pie', calloutLabelKey: 'name', angleKey: 'value', radiusKey: 'radius', radiusMin: 0 }],
    legend: { enabled: false },
};

/** A short sector at the top, whose clearing push would run into the series title. */
const SHORT_TOP_UNDER_SERIES_TITLE: AgStandaloneChartOptions = {
    title: { text: 'Chart title' },
    data: [
        { name: 'Top short', value: 6, radius: 10 },
        { name: 'Tall A', value: 30, radius: 100 },
        { name: 'Short B', value: 6, radius: 15 },
        { name: 'Tall C', value: 30, radius: 95 },
        { name: 'Short D', value: 6, radius: 12 },
        { name: 'Tall E', value: 30, radius: 90 },
    ],
    series: [
        {
            type: 'donut',
            calloutLabelKey: 'name',
            angleKey: 'value',
            radiusKey: 'radius',
            radiusMin: 0,
            innerRadiusRatio: 0.4,
            rotation: -11,
            title: { text: 'Series title', showInLegend: false },
        },
    ],
    legend: { enabled: false },
};

const boxedCalloutLabels = (borderWidth: number): AgStandaloneChartOptions => ({
    data: [
        { asset: 'Stocks', amount: 60000 },
        { asset: 'Bonds', amount: 40000 },
        { asset: 'Cash', amount: 7000 },
        { asset: 'Real Estate', amount: 5000 },
        { asset: 'Commodities', amount: 3000 },
    ],
    series: [
        {
            type: 'pie',
            angleKey: 'amount',
            calloutLabelKey: 'asset',
            calloutLabel: {
                offset: 0,
                padding: 12,
                fill: 'lightgrey',
                ...(borderWidth > 0 ? { border: { strokeWidth: borderWidth, stroke: 'lightblue' } } : {}),
            },
        },
    ],
    legend: { enabled: false },
});

/** The `legend-e2e/legend-item-key` docs example: two concentric donuts, four tiny slices at the top. */
const UNIFORM_RADIUS_CROWDED_TOP: AgStandaloneChartOptions = {
    data: [
        { os: 'Android', 2020: 56.9, 2023: 63.9 },
        { os: 'iOS', 2020: 22.5, 2023: 16.5 },
        { os: 'BlackBerry', 2020: 6.8, 2023: 2.8 },
        { os: 'Symbian', 2020: 8.5, 2023: 2.5 },
        { os: 'Bada', 2020: 2.6, 2023: 0.6 },
        { os: 'Windows', 2020: 1.9, 2023: 0.9 },
    ],
    series: [
        { type: 'donut', calloutLabelKey: 'os', legendItemKey: 'os', angleKey: '2023', innerRadiusRatio: 0.7 },
        {
            type: 'donut',
            legendItemKey: 'os',
            angleKey: '2020',
            outerRadiusRatio: 0.6,
            innerRadiusRatio: 0.3,
            showInLegend: false,
        },
    ],
};

describe('DonutSeries', () => {
    setupMockConsole();

    afterEach(() => {
        if (chart != null) {
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    const compare = async (customSnapshotIdentifier?: string, defaults = IMAGE_SNAPSHOT_DEFAULTS) => {
        await compareImageSnapshot(chart, ctx, {
            ...defaults,
            failureThreshold: 0,
            customSnapshotIdentifier,
        });
    };

    let chart: Chart;
    const ctx = setupMockCanvas();
    const options: AgStandaloneChartOptions = prepareTestOptions({});

    describe('#create', () => {
        test('multiple donuts', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    series: [
                        {
                            data: [
                                { city: 'Berlin', value: 150, index: 0 },
                                { city: 'Munich', value: 100, index: 1 },
                                { city: 'Hamburg', value: 180, index: 2 },
                                { city: 'London', value: 120, index: 3 },
                                { city: 'Manchester', value: 90, index: 4 },
                                { city: 'Birmingham', value: 160, index: 5 },
                                { city: 'Rome', value: 130, index: 6 },
                                { city: 'Milan', value: 80, index: 7 },
                                { city: 'Venice', value: 110, index: 8 },
                                { city: 'Singapore City', value: 110, index: 9 },
                                { city: 'Jurong', value: 120, index: 10 },
                                { city: 'Woodlands', value: 100, index: 11 },
                                { city: 'Delhi', value: 90, index: 12 },
                                { city: 'Mumbai', value: 70, index: 13 },
                                { city: 'Bangalore', value: 130, index: 14 },
                                { city: 'Tokyo', value: 120, index: 15 },
                                { city: 'Osaka', value: 100, index: 16 },
                                { city: 'Kyoto', value: 110, index: 17 },
                            ],
                            type: 'donut',
                            angleKey: 'value',
                            sectorLabelKey: 'city',
                            outerRadiusRatio: 0.8,
                            innerRadiusRatio: 0.6,
                        },
                        {
                            data: [
                                { country: 'Germany', value: 430, index: 0 },
                                { country: 'England', value: 370, index: 1 },
                                { country: 'Italy', value: 320, index: 2 },
                                { country: 'Singapore', value: 330, index: 3 },
                                { country: 'India', value: 290, index: 4 },
                                { country: 'Japan', value: 330, index: 5 },
                            ],
                            type: 'donut',
                            angleKey: 'value',
                            sectorLabelKey: 'country',
                            outerRadiusRatio: 0.6,
                            innerRadiusRatio: 0.4,
                        },
                        {
                            data: [
                                { continent: 'Europe', value: 1120 },
                                { continent: 'Asia', value: 950 },
                            ],
                            type: 'donut',
                            angleKey: 'value',
                            sectorLabelKey: 'continent',
                            outerRadiusRatio: 0.4,
                            innerRadiusRatio: 0.2,
                        },
                    ],
                })
            );
            await compare();
        });

        test('zerosum donut', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [{ value: 0 }, { value: 0 }],
                    series: [{ type: 'donut', angleKey: 'value', innerRadiusRatio: 0.5 }],
                })
            );
            await compare();
        });

        test('one zerosum donut', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { a: 0, b: 1 },
                        { a: 0, b: 3 },
                    ],
                    series: [
                        { type: 'donut', angleKey: 'a', outerRadiusRatio: 0.9, innerRadiusRatio: 0.7 },
                        { type: 'donut', angleKey: 'b', outerRadiusRatio: 0.4, innerRadiusRatio: 0.1 },
                    ],
                })
            );
            await compare();
        });

        test('two zerosum donuts', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { a: 0, b: 0 },
                        { a: 0, b: 0 },
                    ],
                    series: [
                        { type: 'donut', angleKey: 'a', outerRadiusRatio: 0.9, innerRadiusRatio: 0.7 },
                        { type: 'donut', angleKey: 'b', outerRadiusRatio: 0.4, innerRadiusRatio: 0.1 },
                    ],
                })
            );
            await compare();
        });
    });

    describe('#validation', () => {
        test('null callout label key warning', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { label: 'A', value: 10 },
                        { label: null, value: 20 },
                        { label: 'B', value: 15 },
                    ],
                    series: [{ type: 'donut', angleKey: 'value', calloutLabelKey: 'label', innerRadiusRatio: 0.5 }],
                })
            );

            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - invalid value of type [object] for [DonutSeries-1 / calloutLabelKey] ignored:",
    "[null]",
  ],
  [
    "AG Charts - invalid value of type [object] for [DonutSeries-1 / calloutLabelValue] ignored:",
    "[null]",
  ],
]
`);
        });
    });

    describe('object-valued category data', () => {
        it('should resolve object-valued sector-label data without a data-type warning', async () => {
            const label = (text: string) => ({ id: text, label: text, toString: () => text });
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { city: label('Berlin'), value: 150 },
                        { city: label('Munich'), value: 100 },
                        { city: label('Hamburg'), value: 180 },
                    ],
                    series: [{ type: 'donut', angleKey: 'value', sectorLabelKey: 'city', innerRadiusRatio: 0.5 }],
                })
            );

            expectWarningsCalls().toEqual([]);
        });
    });

    describe('null category key', () => {
        it('should reject null category key with warning', async () => {
            const opts: AgChartOptions = examples.DONUT_NULL_ANGLE_KEY_EXAMPLE;

            chart = deproxy(await createChart(opts));

            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - invalid value of type [object] for [DonutSeries-1 / calloutLabelKey] ignored:",
    "[null]",
  ],
  [
    "AG Charts - invalid value of type [object] for [DonutSeries-1 / calloutLabelValue] ignored:",
    "[null]",
  ],
]
`);
            await compare();
        });

        it('should accept null category key when allowNullKeys is true', async () => {
            const opts: AgChartOptions = examples.DONUT_NULL_CATEGORY_KEY_ALLOWED_EXAMPLE;

            chart = deproxy(await createChart(opts));

            expectWarningsCalls().toMatchInlineSnapshot(`[]`);
            await compare();
        });

        it('should reject undefined category key with warning', async () => {
            const opts: AgChartOptions = examples.DONUT_UNDEFINED_CATEGORY_KEY_EXAMPLE;

            chart = deproxy(await createChart(opts));

            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - invalid value of type [undefined] for [DonutSeries-1 / calloutLabelKey] ignored:",
    "[undefined]",
  ],
  [
    "AG Charts - invalid value of type [undefined] for [DonutSeries-1 / calloutLabelValue] ignored:",
    "[undefined]",
  ],
]
`);
            await compare();
        });

        it('should accept undefined category key when allowNullKeys is true', async () => {
            const opts: AgChartOptions = examples.DONUT_UNDEFINED_CATEGORY_KEY_ALLOWED_EXAMPLE;

            chart = deproxy(await createChart(opts));

            expectWarningsCalls().toMatchInlineSnapshot(`[]`);
            await compare();
        });

        it('should treat null and undefined as distinct categories when allowNullKeys is true', async () => {
            const opts: AgChartOptions = examples.DONUT_NULL_AND_UNDEFINED_KEYS_EXAMPLE;

            chart = deproxy(await createChart(opts));

            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - legend item '' has multiple fill colours, this may cause unexpected behaviour.",
  ],
]
`);
            await compare();
        });

        it('should call calloutLabel formatter with null value when allowNullKeys is true', async () => {
            const calloutLabelFormatter = vi.fn((params: any) =>
                params.value === null ? 'Unknown' : String(params.value)
            );
            const opts: AgChartOptions = {
                data: [
                    { asset: null, amount: 60000 },
                    { asset: 'Bonds', amount: 40000 },
                ],
                series: [
                    withUndocumentedOptions<AgDonutSeriesOptions>(
                        {
                            type: 'donut',
                            angleKey: 'amount',
                            calloutLabelKey: 'asset',
                            calloutLabel: { formatter: calloutLabelFormatter },
                        },
                        { allowNullKeys: true }
                    ),
                ],
            };

            chart = deproxy(await createChart(opts));

            expect(calloutLabelFormatter).toHaveBeenCalled();
            const callWithNull = calloutLabelFormatter.mock.calls.find((c: any[]) => c[0]?.value === null);
            expect(callWithNull).toBeDefined();
        });

        it('should render formatted callout label for null category when allowNullKeys is true', async () => {
            const opts: AgChartOptions = {
                data: [
                    { asset: null, amount: 60000 },
                    { asset: 'Bonds', amount: 40000 },
                ],
                series: [
                    withUndocumentedOptions<AgDonutSeriesOptions>(
                        {
                            type: 'donut',
                            angleKey: 'amount',
                            calloutLabelKey: 'asset',
                            calloutLabel: {
                                formatter: (params: any) => (params.value === null ? 'Unknown' : String(params.value)),
                            },
                        },
                        { allowNullKeys: true }
                    ),
                ],
            };

            chart = deproxy(await createChart(opts));

            await compare();
        });
    });

    describe('pattern fill', () => {
        it('should render donut series with pattern fills', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { cat: 1, fox: 20, dog: 37 },
                        { cat: 3, fox: 10, dog: 32 },
                        { cat: 7, fox: 15, dog: 35 },
                        { cat: 8, fox: 17, dog: 36 },
                        { cat: 3, fox: 11, dog: 30 },
                    ],
                    series: [
                        {
                            type: 'donut',
                            radiusKey: 'dog',
                            angleKey: 'fox',
                            sectorLabelKey: 'fox',
                            innerRadiusRatio: 0.5,
                            fills: [
                                {
                                    type: 'pattern',
                                    pattern: 'hearts',
                                    fill: 'red',
                                    stroke: 'red',
                                    backgroundFill: 'cyan',
                                    backgroundFillOpacity: 0.6,
                                    fillOpacity: 1,
                                    strokeWidth: 1,
                                    width: 60,
                                    height: 60,
                                },
                                {
                                    type: 'pattern',
                                    pattern: 'stars',
                                    fill: 'cyan',
                                    stroke: 'blue',
                                    backgroundFill: 'yellow',
                                    backgroundFillOpacity: 0.6,
                                    fillOpacity: 1,
                                    strokeWidth: 1,
                                    width: 20,
                                    height: 20,
                                },
                                {
                                    type: 'pattern',
                                    pattern: 'circles',
                                    fill: 'cyan',
                                    stroke: 'blue',
                                    backgroundFill: 'yellow',
                                    backgroundFillOpacity: 0.6,
                                    fillOpacity: 1,
                                    strokeWidth: 2,
                                    width: 50,
                                    height: 50,
                                },
                                {
                                    type: 'pattern',
                                    fill: 'cyan',
                                    stroke: 'blue',
                                    backgroundFill: 'yellow',
                                    backgroundFillOpacity: 0.6,
                                    fillOpacity: 1,
                                    strokeWidth: 2,
                                    path: 'M 0 17.83 V 0 h 17.83 a 3 3 0 0 1 -5.66 2 H 5.9 A 5 5 0 0 1 2 5.9 v 6.27 a 3 3 0 0 1 -2 5.66 Z m 0 18.34 a 3 3 0 0 1 2 5.66 v 6.27 A 5 5 0 0 1 5.9 52 h 6.27 a 3 3 0 0 1 5.66 0 H 0 V 36.17 Z M 36.17 52 a 3 3 0 0 1 5.66 0 h 6.27 a 5 5 0 0 1 3.9 -3.9 v -6.27 a 3 3 0 0 1 0 -5.66 V 52 H 36.17 Z M 0 31.93 v -9.78 a 5 5 0 0 1 3.8 0.72 l 4.43 -4.43 a 3 3 0 1 1 1.42 1.41 L 5.2 24.28 a 5 5 0 0 1 0 5.52 l 4.44 4.43 a 3 3 0 1 1 -1.42 1.42 L 3.8 31.2 a 5 5 0 0 1 -3.8 0.72 Z m 52 -14.1 a 3 3 0 0 1 0 -5.66 V 5.9 A 5 5 0 0 1 48.1 2 h -6.27 a 3 3 0 0 1 -5.66 -2 H 52 v 17.83 Z m 0 14.1 a 4.97 4.97 0 0 1 -1.72 -0.72 l -4.43 4.44 a 3 3 0 1 1 -1.41 -1.42 l 4.43 -4.43 a 5 5 0 0 1 0 -5.52 l -4.43 -4.43 a 3 3 0 1 1 1.41 -1.41 l 4.43 4.43 c 0.53 -0.35 1.12 -0.6 1.72 -0.72 v 9.78 Z M 22.15 0 h 9.78 a 5 5 0 0 1 -0.72 3.8 l 4.44 4.43 a 3 3 0 1 1 -1.42 1.42 L 29.8 5.2 a 5 5 0 0 1 -5.52 0 l -4.43 4.44 a 3 3 0 1 1 -1.41 -1.42 l 4.43 -4.43 a 5 5 0 0 1 -0.72 -3.8 Z m 0 52 c 0.13 -0.6 0.37 -1.19 0.72 -1.72 l -4.43 -4.43 a 3 3 0 1 1 1.41 -1.41 l 4.43 4.43 a 5 5 0 0 1 5.52 0 l 4.43 -4.43 a 3 3 0 1 1 1.42 1.41 l -4.44 4.43 c 0.36 0.53 0.6 1.12 0.72 1.72 h -9.78 Z m 9.75 -24 a 5 5 0 0 1 -3.9 3.9 v 6.27 a 3 3 0 1 1 -2 0 V 31.9 a 5 5 0 0 1 -3.9 -3.9 h -6.27 a 3 3 0 1 1 0 -2 h 6.27 a 5 5 0 0 1 3.9 -3.9 v -6.27 a 3 3 0 1 1 2 0 v 6.27 a 5 5 0 0 1 3.9 3.9 h 6.27 a 3 3 0 1 1 0 2 H 31.9 Z',
                                    width: 50,
                                    height: 50,
                                },
                                {
                                    type: 'pattern',
                                    pattern: 'crosses',
                                    fill: 'orange',
                                    stroke: 'red',
                                    backgroundFill: 'cyan',
                                    backgroundFillOpacity: 0.6,
                                    fillOpacity: 1,
                                    strokeWidth: 1,
                                    padding: 5,
                                    width: 40,
                                    height: 40,
                                },
                            ],
                        } as AgDonutSeriesOptions,
                    ],
                })
            );
            await compare(undefined, PATTERN_SNAPSHOT_DEFAULTS);
        });
    });

    describe('gradient fill', () => {
        it('should render donut series with a default radial gradient fill', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { cat: 1, fox: 20, dog: 37 },
                        { cat: 3, fox: 10, dog: 32 },
                        { cat: 7, fox: 15, dog: 35 },
                        { cat: 8, fox: 17, dog: 36 },
                    ],
                    series: [
                        {
                            type: 'donut',
                            radiusKey: 'dog',
                            angleKey: 'fox',
                            sectorLabelKey: 'fox',
                            innerRadiusRatio: 0.5,
                            fills: [
                                {
                                    type: 'gradient',
                                },
                            ],
                        },
                    ],
                })
            );
            await compare();
        });

        it('should render donut series with a radial gradient fill', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { cat: 1, fox: 20, dog: 37 },
                        { cat: 3, fox: 10, dog: 32 },
                        { cat: 7, fox: 15, dog: 35 },
                        { cat: 8, fox: 17, dog: 36 },
                    ],
                    series: [
                        {
                            type: 'donut',
                            radiusKey: 'dog',
                            angleKey: 'fox',
                            sectorLabelKey: 'fox',
                            innerRadiusRatio: 0.5,
                            fills: [
                                {
                                    type: 'gradient',
                                    colorStops: [
                                        {
                                            color: 'green',
                                        },
                                        {
                                            color: 'white',
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                })
            );
            await compare();
        });

        it('should render donut series with a mix of radial gradient and string fills', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { cat: 1, fox: 20, dog: 37 },
                        { cat: 3, fox: 10, dog: 32 },
                        { cat: 7, fox: 15, dog: 35 },
                        { cat: 8, fox: 17, dog: 36 },
                    ],
                    series: [
                        {
                            type: 'donut',
                            radiusKey: 'dog',
                            angleKey: 'fox',
                            sectorLabelKey: 'fox',
                            innerRadiusRatio: 0.5,
                            fills: [
                                {
                                    type: 'gradient',
                                    colorStops: [
                                        {
                                            color: 'green',
                                        },
                                        {
                                            color: 'white',
                                        },
                                    ],
                                },
                                'blue',
                            ],
                        },
                    ],
                })
            );
            await compare();
        });

        it('should render donut series with a series bound radial gradient fill', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { cat: 1, fox: 20, dog: 37 },
                        { cat: 3, fox: 10, dog: 32 },
                        { cat: 7, fox: 15, dog: 35 },
                        { cat: 8, fox: 17, dog: 36 },
                    ],
                    series: [
                        {
                            type: 'donut',
                            radiusKey: 'cat',
                            angleKey: 'fox',
                            sectorLabelKey: 'fox',
                            innerRadiusRatio: 0.1,
                            fills: [
                                {
                                    type: 'gradient',
                                    /* @ts-expect-error internal option */
                                    bounds: 'series',
                                    colorStops: [
                                        {
                                            color: 'green',
                                        },
                                        {
                                            color: 'white',
                                        },
                                    ],
                                },
                            ],
                        } as AgDonutSeriesOptions,
                    ],
                })
            );
            await compare();
        });

        it('should render donut series with an item bound radial gradient fill', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { cat: 1, fox: 20, dog: 37 },
                        { cat: 3, fox: 10, dog: 32 },
                        { cat: 7, fox: 15, dog: 35 },
                        { cat: 8, fox: 17, dog: 36 },
                    ],
                    series: [
                        {
                            type: 'donut',
                            radiusKey: 'cat',
                            angleKey: 'fox',
                            sectorLabelKey: 'fox',
                            innerRadiusRatio: 0.1,
                            fills: [
                                {
                                    type: 'gradient',
                                    /* @ts-expect-error internal option */
                                    bounds: 'item',
                                    colorStops: [
                                        {
                                            color: 'green',
                                        },
                                        {
                                            color: 'white',
                                        },
                                    ],
                                },
                            ],
                        } as AgDonutSeriesOptions,
                    ],
                })
            );
            await compare();
        });

        it('should render donut series with an item bound linear gradient fill', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { cat: 1, fox: 20, dog: 37 },
                        { cat: 3, fox: 10, dog: 32 },
                        { cat: 7, fox: 15, dog: 35 },
                        { cat: 8, fox: 17, dog: 36 },
                    ],
                    series: [
                        {
                            type: 'donut',
                            radiusKey: 'dog',
                            angleKey: 'fox',
                            sectorLabelKey: 'fox',
                            innerRadiusRatio: 0.5,
                            fills: [
                                {
                                    type: 'gradient',
                                    /* @ts-expect-error internal option */
                                    gradient: 'linear',
                                    bounds: 'item',
                                    colorStops: [
                                        {
                                            color: 'green',
                                        },
                                        {
                                            color: 'white',
                                        },
                                    ],
                                },
                            ],
                        } as AgDonutSeriesOptions,
                    ],
                })
            );
            await compare();
        });

        it('should render donut series with a series bound linear gradient fill', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { cat: 1, fox: 20, dog: 37 },
                        { cat: 3, fox: 10, dog: 32 },
                        { cat: 7, fox: 15, dog: 35 },
                        { cat: 8, fox: 17, dog: 36 },
                    ],
                    series: [
                        {
                            type: 'donut',
                            radiusKey: 'dog',
                            angleKey: 'fox',
                            sectorLabelKey: 'fox',
                            innerRadiusRatio: 0.5,
                            fills: [
                                {
                                    type: 'gradient',
                                    /* @ts-expect-error internal option */
                                    gradient: 'linear',
                                    bounds: 'series',
                                    colorStops: [
                                        {
                                            color: 'green',
                                        },
                                        {
                                            color: 'white',
                                        },
                                    ],
                                },
                            ],
                        } as AgDonutSeriesOptions,
                    ],
                })
            );
            await compare();
        });
    });

    describe('#validation', () => {
        test('missing data warning', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [{ cat: '1' }, { cat: '2' }, { fox: 'L' }, { cat: '4', dog: 10 }, { cat: '5', dog: 20 }],
                    series: [
                        {
                            type: 'donut',
                            calloutLabelKey: 'cat',
                            angleKey: 'dog',
                            sectorLabelKey: 'fox',
                            innerRadiusRatio: 0.5,
                        },
                    ],
                })
            );

            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - invalid value of type [undefined] for [DonutSeries-1 / calloutLabelKey] ignored:",
    "[undefined]",
  ],
  [
    "AG Charts - no value was found for the key 'dog' on 3 data elements",
  ],
  [
    "AG Charts - no value was found for the key 'cat' on 1 data element",
  ],
  [
    "AG Charts - no value was found for the key 'fox' on 4 data elements",
  ],
]
`);
        });
    });

    describe('item styler', () => {
        const createDonut = async (series: object) =>
            deproxy(
                await createChart({
                    ...options,
                    data: [
                        { cat: 'a', value: 1 },
                        { cat: 'b', value: 2 },
                    ],
                    series: [{ type: 'donut', angleKey: 'value', calloutLabelKey: 'cat', ...series }],
                } as AgStandaloneChartOptions)
            );
        const sectors = () => getSeriesSelectionNodes<Sector>(chart, 'itemSelection');

        test('a strokeWidth scales the named lineDash over the palette colours', async () => {
            chart = await createDonut({
                fills: ['red', 'green'],
                strokes: ['blue', 'orange'],
                strokeWidth: 1,
                lineDash: 'dash',
                itemStyler: ({ datum }: { datum: { cat: string } }) => (datum.cat === 'b' ? { strokeWidth: 4 } : {}),
            });

            const [plain, styled] = sectors();
            expect(plain.lineDash).toEqual([3, 2]);
            const { strokeWidth, lineDash, fill, stroke } = styled;
            expect({ strokeWidth, lineDash, fill, stroke }).toEqual({
                strokeWidth: 4,
                lineDash: [12, 8],
                fill: 'green',
                stroke: 'orange',
            });
        });

        test('a returned stroke keeps the series strokeWidth on every sector', async () => {
            chart = await createDonut({ itemStyler: () => ({ stroke: 'red' }) });

            expect(sectors().map(({ stroke, strokeWidth }) => ({ stroke, strokeWidth }))).toEqual([
                { stroke: 'red', strokeWidth: 0 },
                { stroke: 'red', strokeWidth: 0 },
            ]);
        });

        test('a returned gradient takes the palette defaults of its own sector', async () => {
            chart = await createDonut({ itemStyler: () => ({ fill: { type: 'gradient' } }) });
            const styled = sectors().map((node) => node.fill);
            chart.destroy();
            chart = await createDonut({ fills: [{ type: 'gradient' }, { type: 'gradient' }] });

            expect(styled[0]).not.toEqual(styled[1]);
            expect(styled).toEqual(sectors().map((node) => node.fill));
        });
    });

    describe('CRT-1205 legend-linked label highlight', () => {
        // The outer series is the one linked through `legendItemKey` because an inner series' callout labels
        // are hidden when they overlap the surrounding series, which would leave the callout paths unasserted.
        const data = [
            { browser: 'Chrome', share: 0.6 },
            { browser: 'Safari', share: 0.3 },
            { browser: 'Other', share: 0.1 },
        ];

        const sectorLabelOpacities = (seriesIndex: number): number[] => {
            const result: number[] = [];
            for (const node of getSeriesSelectionNodes<Text<{ datumIndex: number }>>(
                chart,
                'labelSelection',
                seriesIndex
            )) {
                result[node.datum!.datumIndex] = node.fillOpacity;
            }
            return result;
        };
        const calloutOpacities = (
            seriesIndex: number,
            tag: DonutNodeTag,
            property: 'fillOpacity' | 'strokeOpacity'
        ) => {
            const result: number[] = [];
            for (const node of getSeriesCalloutNodes<Shape>(chart, tag, seriesIndex)) {
                expect(node.visible).toBe(true);
                result[(node.closestDatum() as { datumIndex: number }).datumIndex] = node[property];
            }
            return result;
        };

        beforeEach(async () => {
            chart = deproxy(
                await createChart({
                    series: [
                        {
                            type: 'pie',
                            data,
                            angleKey: 'share',
                            legendItemKey: 'browser',
                            sectorLabelKey: 'share',
                            outerRadiusRatio: 0.5,
                        },
                        {
                            type: 'donut',
                            data,
                            angleKey: 'share',
                            legendItemKey: 'browser',
                            sectorLabelKey: 'share',
                            calloutLabelKey: 'browser',
                            innerRadiusRatio: 0.6,
                            showInLegend: false,
                        },
                    ],
                })
            );
        });

        test('lights the linked series labels with the legend owner on legend hover', async () => {
            const [owner, linked] = [0, 1];
            const [{ x, y }] = [...iterLegendMarkerLabels(chart)];

            await hoverAction(x, y)(chart);
            await waitForChartStability(chart);

            const ownerSector = sectorLabelOpacities(owner);

            // The hovered item's label must be brighter than the others on the owning series.
            expect(ownerSector[0]).toBeGreaterThan(ownerSector[1]);
            expect(ownerSector[1]).toBe(ownerSector[2]);

            // The linked series must resolve every label exactly as the legend owner does.
            expect(sectorLabelOpacities(linked)).toEqual(ownerSector);
            expect(calloutOpacities(linked, DonutNodeTag.CalloutLabel, 'fillOpacity')).toEqual(ownerSector);
            expect(calloutOpacities(linked, DonutNodeTag.CalloutLine, 'strokeOpacity')).toEqual(ownerSector);

            await compare('donut-series-test-ts-legend-linked-label-highlight');
        });
    });

    describe('AG-14232 legend toggling', () => {
        beforeEach(async () => {
            chart = deproxy(
                await createChart({
                    data: [
                        { name: 'Froot-Loops', value: 3 },
                        { name: 'Cheerios', value: 4 },
                        { name: 'Weetos', value: 5 },
                    ],
                    series: [{ type: 'donut', angleKey: 'value', legendItemKey: 'name' }],
                })
            );
        });
        describe('click', () => {
            test('mouse', async () => {
                for (const { x, y, text } of iterLegendMarkerLabels(chart)) {
                    await clickAction(x, y)(chart);
                    await compare(`donut-series-test-ts-pie-series-legend-click-${text}`);
                    await clickAction(x, y)(chart);
                }
            });
            test('touch', async () => {
                for (const { x, y, text } of iterLegendMarkerLabels(chart)) {
                    await tapAction(x, y)(chart);
                    await compare(`donut-series-test-ts-pie-series-legend-click-${text}`);
                    await tapAction(x, y)(chart);
                }
            });
        });
        describe('dblclick', () => {
            test('mouse', async () => {
                for (const { x, y } of iterLegendMarkerLabels(chart)) {
                    await doubleClickAction(x, y)(chart);
                    await compare(`donut-series-test-ts-pie-series-legend-All`);
                }
            });
            test('touch', async () => {
                for (const { x, y } of iterLegendMarkerLabels(chart)) {
                    await doubleTapAction(x, y)(chart);
                    await compare(`donut-series-test-ts-pie-series-legend-All`);
                }
            });
        });
    });

    describe('applyTransaction', () => {
        let chartProxy: AgChartProxy;
        let donutSeries: DonutSeries;

        beforeEach(async () => {
            chartProxy = await createChart({
                theme: {
                    palette: {
                        fills: ['red', 'green'],
                        strokes: ['black'],
                    },
                },
                data: [
                    { city: 'Berlin', value: 5 },
                    { city: 'Munich', value: 3 },
                ],
                series: [
                    {
                        type: 'donut',
                        angleKey: 'value',
                        calloutLabelKey: 'city',
                        innerRadiusRatio: 0.5,
                    },
                ],
            });
            chart = deproxy(chartProxy);

            donutSeries = classCast(chart.series[0], DonutSeries);
        });

        afterEach(() => {
            chartProxy = undefined!;
            donutSeries = undefined!;
        });

        test('colours new rows from the palette', async () => {
            expect((donutSeries.getNodeData() ?? []).map((datum) => datum.sectorFormat.fill)).toEqual(['red', 'green']);

            await chartProxy.applyTransaction({
                add: [
                    { city: 'Hamburg', value: 4 },
                    { city: 'Cologne', value: 2 },
                ],
            });
            await waitForChartStability(chart);

            const nodeData = donutSeries.getNodeData() ?? [];
            expect(nodeData).toHaveLength(4);
            expect(nodeData.map((datum) => datum.sectorFormat.fill)).toEqual(['red', 'green', 'red', 'green']);
        });

        test('removes data items correctly', async () => {
            const initialData = chartProxy.getOptions().data!;
            expect(initialData).toHaveLength(2);
            const initialNodeData = donutSeries.getNodeData() ?? [];
            expect(initialNodeData).toHaveLength(2);

            const itemToRemove = initialData[0];
            await chartProxy.applyTransaction({
                remove: [itemToRemove],
            });
            await waitForChartStability(chart);

            const updatedOptions = chartProxy.getOptions();
            expect(updatedOptions.data).toBeDefined();
            expect(updatedOptions.data!).toHaveLength(1);
            expect(updatedOptions.data!).not.toContainEqual(itemToRemove);

            const nodeData = donutSeries.getNodeData() ?? [];
            expect(nodeData).toHaveLength(1);
        });
    });

    describe('hideZeroValueSectorsInLegend', () => {
        const data = [
            { id: 'a', value: 4 },
            { id: 'b', value: 0 },
            { id: 'c', value: 5 },
        ];
        const series: AgDonutSeriesOptions[] = [
            {
                type: 'donut',
                angleKey: 'value',
                calloutLabelKey: 'id',
                outerRadiusRatio: 0.8,
                innerRadiusRatio: 0.6,
            },
        ];
        const opts = prepareTestOptions({
            data,
            series,
        });

        it('should display legend item for zero value sectors when `hideZeroValueSectorsInLegend` is not supplied in the options', async () => {
            chart = deproxy(await createChart(opts));
            await compare();
        });
        it('should hide legend item for zero value sectors when `hideZeroValueSectorsInLegend` is set to `true`', async () => {
            opts.series[0] = { ...series[0], hideZeroValueSectorsInLegend: true };

            chart = deproxy(await createChart(opts));
            await compare();
        });
    });

    // An invalid value shouldn't affect other segments or the legend.
    describe('with invalid values', () => {
        it('should render correctly', async () => {
            const invalidDataOptions: AgStandaloneChartOptions = {
                data: [
                    { asset: 'Stocks', amount: 60000 },
                    { asset: 'Bonds', amount: 40000 },
                    { asset: 'Cash', amount: 7000 },
                    { asset: 'Real Estate', amount: null },
                    { asset: 'Commodities', amount: 3000 },
                ],
                title: {
                    text: 'Portfolio Composition',
                },
                series: [
                    {
                        type: 'donut',
                        angleKey: 'amount',
                        calloutLabelKey: 'asset',
                        sectorLabelKey: 'amount',
                        outerRadiusRatio: 0.8,
                        innerRadiusRatio: 0.6,
                    },
                ],
            };

            chart = deproxy(await createChart(invalidDataOptions));
            await compare();

            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - invalid value of type [object] for [DonutSeries-1 / angleRaw] ignored:",
    "[null]",
  ],
  [
    "AG Charts - invalid value of type [object] for [DonutSeries-1 / sectorLabelValue] ignored:",
    "[null]",
  ],
]
`);
        });
    });

    const labelBoxingOptions = (calloutOffset?: number): AgStandaloneChartOptions => ({
        data: [
            { asset: 'Stocks', amount: 60000 },
            { asset: 'Bonds', amount: 40000 },
            { asset: 'Cash', amount: 7000 },
            { asset: 'Real Estate', amount: 5000 },
            { asset: 'Commodities', amount: 3000 },
        ],
        title: {
            text: 'Portfolio Composition',
        },
        series: [
            {
                type: 'pie',
                angleKey: 'amount',
                calloutLabelKey: 'asset',
                sectorLabelKey: 'amount',
                sectorLabel: {
                    color: 'white',
                    fontWeight: 'bold',
                    padding: 5,
                    border: { strokeWidth: 3, stroke: 'lightblue' },
                    fill: 'lightgrey',
                    fillOpacity: 0.7,
                    cornerRadius: 10,
                },
                calloutLabel: {
                    color: 'green',
                    fontWeight: 'bold',
                    padding: 5,
                    border: { strokeWidth: 3, stroke: 'lightblue' },
                    fill: 'lightgrey',
                    fillOpacity: 0.7,
                    cornerRadius: 10,
                    ...(calloutOffset == null ? {} : { offset: calloutOffset }),
                },
            },
        ],
    });

    test('AG-8290 label boxing', async () => {
        chart = deproxy(await createChart(labelBoxingOptions()));
        await compare();
    });

    test('AG-8290 label boxing with zero callout offset', async () => {
        chart = deproxy(await createChart(labelBoxingOptions(0)));
        await compare();
    });

    describe('AG-11672 calloutLine.itemStyler', () => {
        type D = { name: string; size: number };
        type C = undefined;
        type M = MockDonutCalloutLineItemStyler<D, C>;
        let itemStyler: ReturnType<typeof newFreezableMock<D, C, M>>;
        beforeEach(async () => {
            itemStyler = newFreezableMock<D, C, M>((p) => {
                if (p.datum.name === 'Abu Dhabi') {
                    return { color: 'black' };
                }
                if (p.datum.name === 'Dublin') {
                    return { length: 100 };
                }
                if (p.datum.name === 'Paris') {
                    return { strokeWidth: 30 };
                }
                if (p.datum.name === 'Tokyo') {
                    return { strokeWidth: 15, color: '#00ff00' };
                }
                if (p.datum.name === 'Zurich') {
                    return { length: 125, strokeWidth: 20 };
                }
            });
            const opts: AgChartOptions<{ name: string; size: number }, undefined> = {
                data: [
                    { name: 'Abu Dhabi', size: 1 },
                    { name: 'Amsterdam', size: 1 },
                    { name: 'Barcelona', size: 1 },
                    { name: 'Berlin', size: 1 },
                    { name: 'Brussels', size: 1 },
                    { name: 'Cairo', size: 1 },
                    { name: 'Dublin', size: 1 },
                    { name: 'Hanoi', size: 1 },
                    { name: 'Kyiv', size: 1 },
                    { name: 'London', size: 1 },
                    { name: 'Madrid', size: 1 },
                    { name: 'New York', size: 1 },
                    { name: 'Paris', size: 1 },
                    { name: 'Rome', size: 1 },
                    { name: 'San Francisco', size: 1 },
                    { name: 'Tokyo', size: 1 },
                    { name: 'Zurich', size: 1 },
                ],
                series: [
                    {
                        type: 'donut',
                        angleKey: 'size',
                        calloutLabelKey: 'name',
                        calloutLine: {
                            colors: ['#9a1212', '#129a12', '#12129a'],
                            length: 50,
                            strokeWidth: 5,
                            itemStyler: itemStyler.frozen,
                        },
                    },
                ],
            };
            chart = deproxy(await createChart(opts));
        });
        test('calls', () => {
            expect(itemStyler.mock.mock.calls).toMatchSnapshot();
        });
        test('image', async () => {
            await compare();
        });
    });

    describe('AG-16492 calloutLabel.itemStyler', () => {
        type D = { name: string; size: number };
        type C = undefined;
        type M = MockDonutCalloutLineItemStyler<D, C>;
        let itemStyler: ReturnType<typeof newFreezableMock<D, C, M>>;
        beforeEach(async () => {
            itemStyler = newFreezableMock<D, C, M>((p) => {
                if (p.datum.name === 'Abu Dhabi') {
                    return { border: { enabled: true, stroke: '#6E6E6E', strokeWidth: 1.25 } };
                }
                return { color: 'blue' };
            });
            const opts: AgChartOptions<{ name: string; size: number }, undefined> = {
                data: [
                    { name: 'Abu Dhabi', size: 1 },
                    { name: 'Amsterdam', size: 1 },
                    { name: 'Barcelona', size: 1 },
                    { name: 'Berlin', size: 1 },
                    { name: 'Brussels', size: 1 },
                    { name: 'Cairo', size: 1 },
                    { name: 'Dublin', size: 1 },
                    { name: 'Hanoi', size: 1 },
                    { name: 'Kyiv', size: 1 },
                    { name: 'London', size: 1 },
                    { name: 'Madrid', size: 1 },
                    { name: 'New York', size: 1 },
                    { name: 'Paris', size: 1 },
                    { name: 'Rome', size: 1 },
                    { name: 'San Francisco', size: 1 },
                    { name: 'Tokyo', size: 1 },
                    { name: 'Zurich', size: 1 },
                ],
                series: [
                    {
                        type: 'donut',
                        angleKey: 'size',
                        calloutLabelKey: 'name',
                        calloutLabel: {
                            itemStyler: itemStyler.frozen,
                        },
                    },
                ],
            };
            chart = deproxy(await createChart(opts));
        });
        test('calls', () => {
            expect(itemStyler.mock.mock.calls).toMatchSnapshot();
        });
        test('image', async () => {
            await compare();
        });
    });

    describe('AG-16492 sectorLabel.itemStyler', () => {
        type D = { name: string; size: number };
        type C = undefined;
        type M = MockDonutCalloutLineItemStyler<D, C>;
        let itemStyler: ReturnType<typeof newFreezableMock<D, C, M>>;
        beforeEach(async () => {
            itemStyler = newFreezableMock<D, C, M>((p) => {
                if (p.datum.name === 'Abu Dhabi') {
                    return { border: { enabled: true, stroke: '#6E6E6E', strokeWidth: 1.25 } };
                }
                return { color: 'blue' };
            });
            const opts: AgChartOptions<{ name: string; size: number }, undefined> = {
                data: [
                    { name: 'Abu Dhabi', size: 1 },
                    { name: 'Amsterdam', size: 1 },
                    { name: 'Barcelona', size: 1 },
                    { name: 'Berlin', size: 1 },
                    { name: 'Brussels', size: 1 },
                ],
                series: [
                    {
                        type: 'donut',
                        angleKey: 'size',
                        sectorLabelKey: 'name',
                        calloutLabelKey: 'name',
                        sectorLabel: {
                            itemStyler: itemStyler.frozen,
                        },
                    },
                ],
            };
            chart = deproxy(await createChart(opts));
        });
        test('calls', () => {
            expect(itemStyler.mock.mock.calls).toMatchSnapshot();
        });
        test('image', async () => {
            await compare();
        });
    });

    describe('sectorLabel lineHeight', () => {
        const drawnLabels = async (sectorLabel: object) => {
            chart = deproxy(
                await createChart({
                    data: Array.from({ length: 6 }, (_, i) => ({ name: 'Alpha Bravo', size: 1 + i })),
                    series: [{ type: 'donut', angleKey: 'size', sectorLabelKey: 'name', sectorLabel }],
                })
            );
            return getVisibleLabelTextNodes(chart);
        };

        test('shrinks labels toward minimumFontSize until their lineHeight fits the wedge', async () => {
            const labels = await drawnLabels({ fontSize: 12, lineHeight: 60, minimumFontSize: 6 });
            expect(labels).toHaveLength(6);
            expect(Math.max(...labels.map((node) => node.fontSize))).toBeLessThanOrEqual(8);
        });
    });

    describe('sectorLabel in a wedge too thin for a line at its own style', () => {
        // A 1° sliver pointing right is far shorter than a 12px line, so the label is hidden as fitted.
        const sliverLabelNode = async (sectorLabel: object) => {
            chart = deproxy(
                await createChart({
                    data: [
                        { name: 'Sliver label', size: 1 },
                        { name: 'Big', size: 359 },
                    ],
                    series: [{ type: 'pie', angleKey: 'size', sectorLabelKey: 'name', rotation: 90, sectorLabel }],
                })
            );
            const nodes = getSeriesSelectionNodes<Text<{ datumIndex: number }>>(chart, 'labelSelection');
            return nodes.find((node) => node.datum?.datumIndex === 0)!;
        };

        it('places nothing for a label always drawn in the style it is fitted in', async () => {
            const node = await sliverLabelNode({ fontSize: 12 });
            expect(node.visible).toBe(false);
            expect(node.text).toBeUndefined();
        });

        // The highlight redraws the label in its restyled font without a re-fit, so it needs the placement to judge.
        it('places a label a state-dependent style may redraw smaller, for the visibility gate to judge', async () => {
            const node = await sliverLabelNode({
                fontSize: 12,
                itemStyler: ({ highlightState }: { highlightState?: string }) =>
                    highlightState === 'highlighted-item' ? { fontSize: 4 } : {},
            });
            expect(node.visible).toBe(false);
            expect(node.text).toBe('Sliver label');
        });

        it('places nothing for rich text always drawn in the style it is fitted in', async () => {
            const node = await sliverLabelNode({
                fontSize: 12,
                formatter: () => [{ text: 'Sliver ' }, { text: 'label', fontSize: 10, fontWeight: 'bold' }],
            });
            expect(node.visible).toBe(false);
            expect(node.text).toBeUndefined();
        });

        // The four thinnest slivers lie flat at 3 o'clock, shorter than any line, so their labels are never laid out.
        it('lays out no rich text label in the slivers too thin for any of its lines', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { name: 'Desktop', size: 180 },
                        { name: 'Mobile', size: 120 },
                        { name: 'Tablet', size: 40 },
                        { name: 'Console', size: 12 },
                        { name: 'Watch', size: 3 },
                        { name: 'TV', size: 2 },
                        { name: 'Car', size: 1.5 },
                        { name: 'Fridge', size: 1 },
                        { name: 'Glasses', size: 0.5 },
                    ],
                    series: [
                        {
                            type: 'donut',
                            angleKey: 'size',
                            sectorLabelKey: 'name',
                            innerRadiusRatio: 0.5,
                            rotation: 90,
                            sectorLabel: {
                                fontSize: 12,
                                formatter: ({ datum }: { datum: { name: string; size: number } }) => [
                                    { text: datum.name, fontWeight: 'bold' },
                                    { text: ` ${datum.size}`, fontSize: 10 },
                                ],
                            },
                        },
                    ],
                })
            );
            const nodes = getSeriesSelectionNodes<Text<{ datumIndex: number }>>(chart, 'labelSelection');
            const placed = nodes.filter((node) => node.text != null).map((node) => node.datum?.datumIndex);
            const shown = nodes.filter((node) => node.visible).map((node) => node.datum?.datumIndex);
            expect(placed).toEqual([0, 1, 2, 3, 4]);
            expect(shown).toEqual([0, 1, 2]);
        });

        // A 3° sliver holds no 12px line, but the label drawn 4px tall on highlight fits where the full fit put it.
        it('shows a label once a highlight restyles it to fit a wedge that holds none of its lines as fitted', async () => {
            chart = deproxy(
                await createChart({
                    data: [
                        { name: 'Hi', size: 3 },
                        { name: 'Big', size: 357 },
                    ],
                    series: [
                        {
                            type: 'pie',
                            angleKey: 'size',
                            sectorLabelKey: 'name',
                            rotation: 90,
                            itemPadding: 0,
                            strokeWidth: 0,
                            sectorLabel: {
                                fontSize: 12,
                                wrapping: 'never',
                                truncate: false,
                                itemStyler: ({ highlightState }) =>
                                    highlightState === 'highlighted-item' ? { fontSize: 4 } : {},
                            },
                        },
                    ],
                })
            );
            const sliverLabels = () =>
                getSeriesSelectionNodes<Text<{ datumIndex: number }>>(chart, 'labelSelection')
                    .filter((node) => node.datum?.datumIndex === 0)
                    .map((node) => node.visible);
            expect(sliverLabels()).toEqual([false]);

            const sliver = classCast(chart.series[0], DonutSeries).getNodeData()![0];
            chart.ctx.highlightManager.updateHighlight(chart.id, sliver);
            await waitForChartStability(chart);

            expect(sliverLabels()).toEqual([true]);
        });
    });

    describe('sectorLabel fitted without fit options', () => {
        // The wedge counts are tuned to the bare wedge, so these hold the label no clearance from its edges.
        const sectorOptions = (name: string, count: number, innerRadiusRatio: number, sectorLabel: object) => ({
            ...options,
            data: [{ name, size: 8 }, ...Array.from({ length: count - 1 }, () => ({ name, size: 1 }))],
            series: [
                {
                    type: 'donut' as const,
                    angleKey: 'size',
                    sectorLabelKey: 'name',
                    innerRadiusRatio,
                    itemPadding: 0,
                    sectorLabel,
                },
            ],
        });

        it.each([
            { case: 'whole where it fits', ratio: 0.5, count: 3, fontSize: 12, drawn: 3, text: 'North America' },
            {
                case: 'wrapped where only that fits',
                ratio: 0.75,
                count: 20,
                fontSize: 12,
                drawn: 6,
                text: 'North\nAmerica',
            },
            { case: 'nothing where it fits no way', ratio: 0.9, count: 6, fontSize: 18, drawn: 0, text: '' },
        ])('draws $case', async ({ ratio, count, fontSize, drawn, text }) => {
            chart = deproxy(await createChart(sectorOptions('North America', count, ratio, { fontSize })));
            expect(getVisibleLabelTextNodes(chart).map((node) => node.text)).toEqual(Array(drawn).fill(text));
        });

        it('wraps labels to their wedges', async () => {
            chart = deproxy(await createChart(sectorOptions('North America', 20, 0.75, { fontSize: 12 })));
            await compare();
        });
    });

    describe('sectorLabel alone in a pie', () => {
        const NAME = 'Alpha Bravo Charlie Delta Echo Foxtrot Golf';
        const alonePie = async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [{ name: NAME, size: 1 }],
                    series: [{ type: 'pie', angleKey: 'size', sectorLabelKey: 'name', sectorLabel: { fontSize: 20 } }],
                })
            );
            const [label] = getVisibleLabelTextNodes(chart);
            const [sector] = getSeriesSelectionNodes<Sector>(chart, 'itemSelection');
            const font = { fontSize: label.fontSize, fontFamily: label.fontFamily, fontWeight: label.fontWeight };
            const sourceWidth = Text.measureBBox(NAME, 0, 0, {
                font,
                textAlign: 'center',
                textBaseline: 'middle',
            }).width;
            return { label, radius: sector.outerRadius, sourceWidth };
        };

        it('wraps a label wider than the square inscribed in the pie but narrower than the pie', async () => {
            const { label, radius, sourceWidth } = await alonePie();
            expect(sourceWidth).toBeGreaterThan(radius * Math.SQRT2);
            expect(sourceWidth).toBeLessThan(radius * 2);
            expect(String(label.text)).toContain('\n');
            expect(String(label.text).replaceAll('\n', ' ')).toBe(NAME);
            expect(label.getBBox().width).toBeLessThanOrEqual(radius * Math.SQRT2);
        });

        it('fits the label to the square inscribed in the pie', async () => {
            await alonePie();
            await compare();
        });
    });

    describe('sectorLabel image segments', () => {
        const image = { type: 'image', url: 'https://example.com/logo.png', width: 16, height: 16 } as const;

        it.each([
            { case: 'without fit options', count: 2, sectorLabel: {} },
            { case: 'with wrapping', count: 2, sectorLabel: { wrapping: 'on-space' } },
            { case: 'with truncate', count: 2, sectorLabel: { truncate: true } },
            { case: 'alone in a pie', count: 1, sectorLabel: { truncate: true } },
        ])('renders a sector label that is only an image $case', async ({ count, sectorLabel }) => {
            chart = deproxy(
                await createChart({
                    data: Array.from({ length: count }, (_, i) => ({ name: `Item ${i}`, size: 1 })),
                    series: [
                        {
                            type: 'donut',
                            angleKey: 'size',
                            sectorLabelKey: 'name',
                            innerRadiusRatio: count === 1 ? 0 : undefined,
                            sectorLabel: { ...sectorLabel, formatter: () => [image] },
                        },
                    ],
                } as AgChartOptions)
            );

            expect(getVisibleLabelTextNodes(chart).map((node) => node.text)).toEqual(
                Array(count).fill([expect.objectContaining(image)])
            );
        });
    });

    describe('AG-18765 sectorLabel in a ring shorter than it', () => {
        test('hides a label that does not truncate rather than ending it in an ellipsis', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { name: 'Delta Echo Foxtrot', size: 2 },
                        { name: 'Golf', size: 4 },
                        { name: 'Alpha Bravo Charlie', size: 1 },
                        { name: 'Revenue', size: 6 },
                    ],
                    series: [
                        {
                            type: 'donut',
                            angleKey: 'size',
                            sectorLabelKey: 'name',
                            innerRadiusRatio: 0.88,
                            itemPadding: 0,
                            sectorLabel: { fontSize: 14, wrapping: 'on-space', truncate: false },
                        },
                    ],
                })
            );
            const texts = getVisibleLabelTextNodes(chart).map((node) => String(node.text));
            expect(texts).toContain('Golf');
            expect(texts.filter((text) => /Delta|Alpha/.test(text))).toEqual([]);
            expect(texts.filter((text) => text.includes(EllipsisChar))).toEqual([]);
            await compare();
        });

        test('hides a boxed label too tall for its wedge rather than hanging it off its anchor', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { name: 'Quarterly revenue from the northern region', size: 5 },
                        { name: 'Operating costs and overheads', size: 3 },
                        { name: 'Marketing', size: 2 },
                        { name: 'Research and development spend', size: 4 },
                        { name: 'Other', size: 1 },
                    ],
                    series: [
                        {
                            type: 'donut',
                            angleKey: 'size',
                            sectorLabelKey: 'name',
                            innerRadiusRatio: 0.88,
                            itemPadding: 0,
                            sectorLabel: {
                                fontSize: 12,
                                wrapping: 'on-space',
                                truncate: false,
                                padding: 6,
                                fill: '#eee',
                                border: { enabled: true, stroke: 'black', strokeWidth: 1 },
                            },
                        },
                    ],
                    legend: { enabled: false },
                })
            );
            // Centred on its anchor the boxed block overruns the ring, so it is hidden rather than hung above the anchor.
            expect(getVisibleLabelTextNodes(chart)).toEqual([]);
            await compare();
        });

        test('keeps a label too tall for its wedge on its anchor, hidden, rather than moving it to the widest band', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { name: 'One two three four five six seven eight nine ten', size: 20 },
                        { name: 'A B C D E F G H I J K L', size: 10 },
                        { name: 'x', size: 1 },
                    ],
                    series: [
                        {
                            type: 'donut',
                            angleKey: 'size',
                            sectorLabelKey: 'name',
                            innerRadiusRatio: 0.3,
                            sectorLabel: { fontSize: 28, wrapping: 'on-space', truncate: false, positionRatio: 0.85 },
                        },
                    ],
                    legend: { enabled: false },
                })
            );
            const label = getSeriesSelectionNodes<Text<{ datumIndex: number }>>(chart, 'labelSelection').find(
                (node) => node.datum?.datumIndex === 0
            )!;
            const sector = getSeriesSelectionNodes<Sector<{ datumIndex: number }>>(chart, 'itemSelection').find(
                (node) => node.datum?.datumIndex === 0
            )!;
            const midAngle = (sector.startAngle + sector.endAngle) / 2;
            const anchorRadius = sector.innerRadius * 0.15 + sector.outerRadius * 0.85;
            expect(label.x).toBeCloseTo(Math.cos(midAngle) * anchorRadius, 3);
            expect(label.visible).toBe(false);
            await compare();
        });
    });

    describe('sectorLabel layout', () => {
        const layoutOptions: AgChartOptions = {
            data: Array.from({ length: 4 }, (_, i) => ({ name: `Item ${i}`, size: 1 + i })),
            series: [{ type: 'donut', angleKey: 'size', sectorLabelKey: 'name' }],
        };
        const labelPositions = (target: Chart) => getVisibleLabelTextNodes(target).map(({ x, y }) => [x, y]);

        it('re-places sector labels when the chart resizes without new data', async () => {
            const proxy = await createChart(layoutOptions);
            chart = deproxy(proxy);
            const before = labelPositions(chart);
            await proxy.updateDelta({ width: 350 });
            await waitForChartStability(chart);
            const resized = labelPositions(chart);

            // New data rebuilds the node data, so it places the labels afresh at the new size.
            await proxy.updateDelta({ data: structuredClone(layoutOptions.data) });
            await waitForChartStability(chart);

            expect(resized).toHaveLength(4);
            expect(resized).not.toEqual(before);
            expect(resized).toEqual(labelPositions(chart));
        });
    });

    describe('cutout drawing mode', () => {
        it('should render donut series with cutout highlight drawing mode', async () => {
            const cutoutOptions: AgChartOptions = {
                data: [
                    { category: 'Q1', value: 25 },
                    { category: 'Q2', value: 30 },
                    { category: 'Q3', value: 20 },
                    { category: 'Q4', value: 25 },
                ],
                series: [
                    {
                        type: 'donut',
                        angleKey: 'value',
                        calloutLabelKey: 'category',
                        innerRadiusRatio: 0.5,
                        highlight: {
                            highlightedItem: {
                                fill: 'blue',
                                fillOpacity: 0.1,
                                stroke: 'black',
                                lineDash: [4, 2],
                            },
                        },
                    },
                ],
                highlight: {
                    drawingMode: 'cutout',
                },
            };

            chart = deproxy(await createChart(cutoutOptions));

            await hoverAction(250, 200)(chart);
            await compare();
        });

        it('should render pie series with default highlight style cutout highlight drawing mode', async () => {
            const pieOptions: AgChartOptions = {
                data: [
                    { category: 'Q1', value: 25 },
                    { category: 'Q2', value: 30 },
                    { category: 'Q3', value: 20 },
                    { category: 'Q4', value: 25 },
                ],
                series: [
                    {
                        type: 'donut',
                        angleKey: 'value',
                        calloutLabelKey: 'category',
                        innerRadiusRatio: 0.5,
                    },
                ],
                highlight: {
                    drawingMode: 'cutout',
                },
            };

            chart = deproxy(await createChart(pieOptions));

            await hoverAction(250, 200)(chart);
            await compare();
        });
    });

    describe('inner label text segments', () => {
        const segmentsOptions = (innerLabels: AgDonutSeriesOptions['innerLabels']): AgStandaloneChartOptions => ({
            ...options,
            data: [
                { label: 'A', value: 60 },
                { label: 'B', value: 40 },
            ],
            series: [{ type: 'donut', angleKey: 'value', innerRadiusRatio: 0.7, innerLabels }],
        });

        const innerLabelGeometry = (myChart: Chart) => {
            const series = classCast(deproxy(myChart).series[0], DonutSeries);
            return series.innerLabelsSelection.nodes().map((node) => {
                const bbox = node.getBBox();
                return { y: node.y, top: bbox.y, visible: node.visible, width: bbox.width, height: bbox.height };
            });
        };

        it('anchors single-segment labels identically to the equivalent plain strings', async () => {
            chart = deproxy(
                await createChart(
                    segmentsOptions([
                        { text: 'Total', fontSize: 16 },
                        { text: '100', fontSize: 16, spacing: 8 },
                    ])
                )
            );
            const plain = innerLabelGeometry(chart);

            await chart.publicApi!.update(
                prepareTestOptions(
                    segmentsOptions([
                        { text: [{ text: 'Total' }], fontSize: 16 },
                        { text: [{ text: '100' }], fontSize: 16, spacing: 8 },
                    ])
                ) as AgChartOptions
            );
            await waitForChartStability(chart);
            const segmented = innerLabelGeometry(chart);

            expect(plain).toHaveLength(2);
            expect(segmented).toHaveLength(2);
            for (const label of [...plain, ...segmented]) {
                expect(label.visible).toBe(true);
                expect(label.width).toBeGreaterThan(0);
                expect(label.height).toBeGreaterThan(0);
            }

            expect(segmented.map(({ y }) => y)).toEqual(plain.map(({ y }) => y));
            expect(segmented[1].y - segmented[0].y).toBeCloseTo(plain[1].y - plain[0].y, 5);
            // The rendered box, not just the anchor: a segments array whose y was compensated for
            // its own height would sit a full label height away from the plain-string box.
            for (const [index, label] of segmented.entries()) {
                expect(label.top).toBeCloseTo(plain[index].top, 5);
            }
        });

        it('accepts a segments array without warnings and still rejects a malformed segment', async () => {
            chart = deproxy(
                await createChart(
                    segmentsOptions([
                        {
                            text: [
                                { text: 'Total ' },
                                { text: '100', fontSize: 20, color: 'red', verticalAlign: 'middle' },
                            ],
                            fontSize: 14,
                        },
                    ])
                )
            );

            expectWarningsCalls().toEqual([]);

            await chart.publicApi!.update(
                prepareTestOptions(
                    // Malformed on purpose: an image segment the option types reject, which the warning below reports.
                    segmentsOptions([{ text: [{ type: 'image', width: 10, height: 10 } as any] }])
                ) as AgChartOptions
            );
            await waitForChartStability(chart);

            expectWarningsCalls().toMatchInlineSnapshot(`
              [
                [
                  "AG Charts - Option \`series[0].innerLabels[0].text\` cannot be set to \`[{"type":"image","width":10,"height":10}]\`; expecting a string, a number or bigint, a date or text or image segments array, ignoring.",
                ],
              ]
            `);
        });

        it('renders per-segment styling, vertical alignment and an inline image', async () => {
            const icon = `data:image/svg+xml;utf8,${encodeURIComponent(
                `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24">` +
                    `<circle cx="12" cy="12" r="11" fill="#2ca02c"/></svg>`
            )}`;
            const preloaded = await skiaLoadImage(icon);

            // Bespoke: the image loader is stubbed between create and first render.
            chart = deproxy(
                AgCharts.create(
                    prepareTestOptions(
                        segmentsOptions([
                            {
                                text: [
                                    { text: '60' },
                                    { text: '%', fontSize: 12, color: '#2ca02c', verticalAlign: 'top' },
                                    { type: 'image', url: icon, width: 14, height: 14, verticalAlign: 'middle' },
                                ],
                                fontSize: 24,
                            },
                            { text: 'Share', spacing: 6, fontStyle: 'italic' },
                        ])
                    ) as AgChartOptions
                ) as AgChartProxy
            );
            stubChartImageLoader(chart, { [icon]: preloaded });
            await waitForChartStability(chart);

            await compare();
            expectWarningsCalls().toEqual([]);
        });
    });

    describe('AG-18485 inner label centring', () => {
        const centredOptions = (innerLabels: AgDonutSeriesOptions['innerLabels']): AgStandaloneChartOptions => ({
            ...options,
            data: [
                { label: 'A', value: 60 },
                { label: 'B', value: 40 },
            ],
            series: [{ type: 'donut', angleKey: 'value', innerRadiusRatio: 0.9, innerLabels }],
        });

        const innerLabelBoxes = (myChart: Chart) =>
            classCast(myChart.series[0], DonutSeries)
                .innerLabelsSelection.nodes()
                .map((node) => node.getBBox());

        // 1px tolerance absorbs canvas-mock measurement noise; the defect is a whole descent.
        it('centres a single inner label on the centre of the hole', async () => {
            chart = deproxy(await createChart(centredOptions([{ text: '10', fontSize: 80 }])));

            const [node] = classCast(chart.series[0], DonutSeries).innerLabelsSelection.nodes();
            expect(node.visible).toBe(true);
            const bbox = node.getBBox();
            expect(Math.abs(bbox.y + bbox.height / 2)).toBeLessThan(1);
        });

        it('centres a two-line inner label stack on the centre of the hole, spacing intact', async () => {
            chart = deproxy(
                await createChart(
                    centredOptions([
                        { text: 'Total', fontSize: 24, spacing: 6 },
                        { text: '100', fontSize: 18, spacing: 10 },
                    ])
                )
            );

            const boxes = innerLabelBoxes(chart);
            expect(boxes).toHaveLength(2);
            const top = Math.min(...boxes.map((bbox) => bbox.y));
            const bottom = Math.max(...boxes.map((bbox) => bbox.y + bbox.height));
            expect(Math.abs((top + bottom) / 2)).toBeLessThan(1);
            // The gap is the upper label's spacing below plus the lower label's spacing above.
            expect(boxes[1].y - (boxes[0].y + boxes[0].height)).toBeCloseTo(16, 5);
        });

        it('renders the ticket repro with the inner label centred in the hole', async () => {
            const reproOptions = prepareTestOptions({
                data: [
                    { asset: 'Stocks', amount: 60000 },
                    { asset: 'Bonds', amount: 40000 },
                    { asset: 'Cash', amount: 7000 },
                    { asset: 'Real Estate', amount: 5000 },
                    { asset: 'Commodities', amount: 3000 },
                ],
                series: [
                    {
                        type: 'donut',
                        angleKey: 'amount',
                        innerRadiusRatio: 0.9,
                        innerLabels: [{ text: '10', fontSize: 80 }],
                    },
                ],
            } as AgStandaloneChartOptions);
            // Bespoke: prepareTestOptions fixes the canvas size, so the repro's height is applied after it.
            reproOptions.height = 200;
            chart = deproxy(AgCharts.create(reproOptions) as AgChartProxy);
            await waitForChartStability(chart);
            await compare();
        });
    });

    describe('AG-18500 removing inner labels on update', () => {
        const donutOptions = (innerLabels?: AgDonutSeriesOptions['innerLabels']): AgStandaloneChartOptions => ({
            ...options,
            data: [
                { asset: 'Stocks', amount: 60000 },
                { asset: 'Bonds', amount: 40000 },
            ],
            series: [
                {
                    type: 'donut',
                    angleKey: 'amount',
                    innerRadiusRatio: 0.7,
                    // Spread rather than assign: an absent key and an explicit `undefined` reach
                    // the options delta differently.
                    ...(innerLabels && { innerLabels }),
                },
            ],
        });

        it('hides the inner labels when innerLabels is omitted from the updated options', async () => {
            chart = deproxy(
                await createChart(
                    donutOptions([
                        { text: 'Total Investment', fontSize: 14 },
                        { text: '$100,000', fontSize: 20, spacing: 8 },
                    ])
                )
            );
            expect(classCast(chart.series[0], DonutSeries).innerLabelsSelection.nodes()).toHaveLength(2);

            await chart.publicApi!.update(prepareTestOptions(donutOptions()) as AgChartOptions);
            await waitForChartStability(chart);

            expect(classCast(chart.series[0], DonutSeries).innerLabelsSelection.nodes()).toHaveLength(0);
            expectWarningsCalls().toEqual([]);
        });
    });

    describe('AG-18209 gap', () => {
        const sectorFor = (datumIndex: number) =>
            getSeriesSelectionNodes<Sector<{ datumIndex: number }>>(chart, 'itemSelection').find(
                (sector) => sector.datum?.datumIndex === datumIndex
            )!;

        /**
         * The run of background pixels through the top of the series, `distance` above its centre, and whether a
         * sector ends it on both sides.
         */
        const gapAbove = (distance: number, gap: number) => {
            const sector = sectorFor(0);
            const { canvasX, canvasY } = Transformable.toCanvasPoint(sector, sector.centerX, sector.centerY - distance);
            const background = chartPixelAt(chart, 1, 1);
            const isBackground = (x: number) =>
                chartPixelAt(chart, x, canvasY).every((channel, i) => channel === background[i]);
            const reach = 3 * gap;
            if (!isBackground(canvasX)) return { width: 0, bounded: true };
            let left = 0;
            let right = 0;
            while (left < reach && isBackground(canvasX - left - 1)) left++;
            while (right < reach && isBackground(canvasX + right + 1)) right++;
            return { width: left + right + 1, bounded: left < reach && right < reach };
        };
        const paintedGapAbove = (distance: number, gap: number) => gapAbove(distance, gap).width;

        const createDonuts = async (data: object[], ...series: Partial<AgDonutSeriesOptions>[]) => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data,
                    series: series.map(
                        (s) =>
                            ({ type: 'donut', angleKey: 'value', legendItemKey: 'name', ...s }) as AgDonutSeriesOptions
                    ),
                })
            );
        };

        it('separates the sides only, leaving touching donuts at their full ring width', async () => {
            const data = [
                { name: 'a', value: 1 },
                { name: 'b', value: 2 },
                { name: 'c', value: 3 },
            ];
            const ring = { gap: 10, stroke: 'white', strokeWidth: 4 };
            await createDonuts(
                data,
                { ...ring, innerRadiusRatio: 0.5, outerRadiusRatio: 0.75 },
                { ...ring, innerRadiusRatio: 0.75 }
            );

            for (const seriesIndex of [0, 1]) {
                for (const sector of getSeriesSelectionNodes<Sector>(chart, 'itemSelection', seriesIndex)) {
                    expect(sector.innerEdgeInset).toBe(2);
                    expect(sector.outerEdgeInset).toBe(2);
                    expect(sector.radialEdgeInset).toBe(7);
                }
            }
        });

        it('paints the same gap whatever the stroke width', async () => {
            const gap = 10;
            const paintedGap = async (strokeWidth: number) => {
                chart?.destroy();
                await createDonuts(
                    [
                        { name: 'a', value: 1 },
                        { name: 'b', value: 1 },
                    ],
                    { gap, strokeWidth, fills: ['#ff0000', '#0000ff'], strokes: ['#00ff00', '#00ff00'] }
                );
                const { innerRadius, outerRadius } = sectorFor(0);
                return paintedGapAbove((innerRadius + outerRadius) / 2, gap);
            };

            const withoutStroke = await paintedGap(0);
            const withStroke = await paintedGap(6);
            expect(Math.abs(withoutStroke - gap)).toBeLessThanOrEqual(1);
            expect(withStroke).toBe(withoutStroke);
        });

        const nearCentre = (gap: number) => 1.5 * gap;
        const besideHole = () => sectorFor(0).innerRadius + 2;
        const midRing = () => (sectorFor(0).innerRadius + sectorFor(0).outerRadius) / 2;
        const tinyHole = { innerRadiusRatio: 0, innerRadiusOffset: 10 };
        it.each([
            { where: 'near the centre of a pie cut in halves', type: 'pie', values: [1, 1], at: nearCentre },
            { where: 'near the centre of a pie cut 1:3', type: 'pie', values: [1, 3], at: nearCentre },
            { where: 'beside a small hole', innerRadiusRatio: 0.1, values: [1, 1], at: besideHole },
            { where: 'around a 10px hole (halves)', ...tinyHole, values: [1, 1], at: nearCentre },
            { where: 'around a 10px hole (1:3)', ...tinyHole, values: [1, 3], at: nearCentre },
            { where: 'beside rounded corners', innerRadiusRatio: 0.5, cornerRadius: 20, values: [1, 1], at: midRing },
            {
                where: 'beside corners too big for a wedge wider than a half turn',
                type: 'pie',
                cornerRadius: 1000,
                values: [1, 3],
                at: nearCentre,
                gapWidens: true,
            },
            {
                where: 'between rings no thicker than their stroke',
                innerRadiusRatio: 1,
                innerRadiusOffset: -4,
                strokeWidth: 4,
                values: [1, 1],
                at: midRing,
                gapWidens: true,
            },
        ])('keeps the full gap $where', async ({ type = 'donut', values, at, gapWidens = false, ...series }) => {
            const gap = 30;
            chart = deproxy(
                await createChart({
                    ...options,
                    data: values.map((value, i) => ({ name: `n${i}`, value })),
                    series: [{ type, angleKey: 'value', legendItemKey: 'name', gap, strokeWidth: 0, ...series }],
                } as AgChartOptions)
            );

            const { width, bounded } = gapAbove(at(gap), gap);
            expect(bounded).toBe(true);
            expect(width).toBeGreaterThanOrEqual(gap - 1);
            expect(width).toBeLessThanOrEqual(gapWidens ? 2 * gap : gap + 1);
        });

        it('does not draw a sector narrower than the gap, but keeps its neighbours inset and its pick area', async () => {
            const gap = 20;
            const clicked: string[] = [];
            await createDonuts(
                [
                    { name: 'a', value: 50 },
                    { name: 'tiny', value: 0.01 },
                    { name: 'b', value: 50 },
                ],
                { gap, strokeWidth: 0, listeners: { seriesNodeClick: (event) => clicked.push(event.datum.name) } }
            );

            const [before, tiny, after] = [0, 1, 2].map(sectorFor);
            expect(tiny.path.isEmpty()).toBe(true);
            expect(before.path.isEmpty()).toBe(false);
            expect(after.path.isEmpty()).toBe(false);
            expect(before.radialEdgeInset).toBe(gap / 2);
            expect(after.radialEdgeInset).toBe(gap / 2);

            const angle = (tiny.startAngle + tiny.endAngle) / 2;
            const radius = (tiny.innerRadius + tiny.outerRadius) / 2;
            const { canvasX, canvasY } = Transformable.toCanvasPoint(
                tiny,
                tiny.centerX + radius * Math.cos(angle),
                tiny.centerY + radius * Math.sin(angle)
            );
            await clickAction(canvasX, canvasY)(chart);
            expect(clicked).toEqual(['tiny']);
        });

        it.each([
            { absent: 'a zero-value sector', value: 0, hideInLegend: false },
            { absent: 'a sector hidden in the legend', value: 1, hideInLegend: true },
        ])('closes up to a single gap around $absent', async ({ value, hideInLegend }) => {
            const gap = 10;
            await createDonuts(
                [
                    { name: 'a', value: 1 },
                    { name: 'absent', value },
                    { name: 'b', value: 1 },
                ],
                { gap, strokeWidth: 0 }
            );
            if (hideInLegend) {
                const legendItem = [...iterLegendMarkerLabels(chart)].find(({ text }) => text === 'absent')!;
                await clickAction(legendItem.x, legendItem.y)(chart);
                await waitForChartStability(chart);
            }

            expect(sectorFor(0).endAngle).toBeCloseTo(sectorFor(2).startAngle, 10);
            expect(sectorFor(0).radialEdgeInset + sectorFor(2).radialEdgeInset).toBe(gap);
        });

        it('gives no side gap to a lone sector', async () => {
            await createDonuts(
                [
                    { name: 'only', value: 1 },
                    { name: 'zero', value: 0 },
                ],
                { gap: 10, strokeWidth: 4, strokes: ['white'] }
            );

            expect(sectorFor(0).radialEdgeInset).toBe(2);
        });
    });

    describe('inner circle with rounded corners', () => {
        const data = [
            { asset: 'Stocks', amount: 30 },
            { asset: 'Bonds', amount: 25 },
            { asset: 'Cash', amount: 20 },
            { asset: 'Real Estate', amount: 15 },
        ];

        // The cutouts are asserted against the real sector nodes, so the test compares production values with
        // production values.
        const sectorNodes = () => getSeriesSelectionNodes<Sector>(chart, 'itemSelection');
        const circleSize = (series: DonutSeries) => series.innerCircleSelection.nodes()[0].size;

        const createDonut = async (series: Partial<AgDonutSeriesOptions>) => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data,
                    series: [
                        {
                            type: 'donut',
                            angleKey: 'amount',
                            innerRadiusRatio: 0.7,
                            ...series,
                        } as AgDonutSeriesOptions,
                    ],
                })
            );
            return classCast(chart.series[0], DonutSeries);
        };

        // The crescents start at the sector's painted inner edge, so the fill is measured from
        // there rather than from the series' inner radius.
        const paintedRadii = () => {
            const [sector] = sectorNodes();
            return {
                innerRadius: sector.innerRadius + sector.innerEdgeInset,
                outerRadius: sector.outerRadius - sector.outerEdgeInset,
            };
        };
        const expectCircleToReach = (series: DonutSeries, radius: number) => {
            const antiAliasingPadding = 1;
            expect(circleSize(series)).toBe(Math.ceil(radius * 2 + antiAliasingPadding));
        };

        test('grows the inner circle by the corner radius', async () => {
            const cornerRadius = 20;
            const series = await createDonut({ cornerRadius, innerCircle: { fill: '#c9fdc9' } });

            expectCircleToReach(series, paintedRadii().innerRadius + cornerRadius);
        });

        it('does not grow the inner circle where the gap keeps the sides off the hole', async () => {
            const gap = 30;
            const series = await createDonut({
                cornerRadius: 20,
                gap,
                innerRadiusRatio: 0.06,
                innerCircle: { fill: '#c9fdc9' },
            });

            const { innerRadius } = paintedRadii();
            const widestSweep = Math.max(...sectorNodes().map((s) => s.endAngle - s.startAngle));
            expect(innerRadius * Math.sin(widestSweep / 2)).toBeLessThan(gap / 2);
            expectCircleToReach(series, innerRadius);
        });

        test('never grows the inner circle past the sectors mid-line', async () => {
            const series = await createDonut({ cornerRadius: 1000, innerCircle: { fill: '#c9fdc9' } });

            const { innerRadius, outerRadius } = paintedRadii();
            const midLineRadius = innerRadius + Math.floor((outerRadius - innerRadius) / 2);
            expectCircleToReach(series, midLineRadius);
            expect(midLineRadius).toBeLessThan(series.getOuterRadius());
        });

        test('erases each sector outline from the grown circle', async () => {
            const series = await createDonut({ cornerRadius: 20, innerCircle: { fill: '#c9fdc9' } });

            const cutouts = series.innerCircleCutoutSelection.nodes();
            const sectors = sectorNodes();
            expect(cutouts).toHaveLength(sectors.length);

            // Isolation is what stops `destination-out` erasing the chart behind the series.
            expect(series.innerCircleGroup.renderToOffscreenCanvas).toBe(true);

            for (const [index, cutout] of cutouts.entries()) {
                const sector = sectors[index];
                expect(cutout.drawingMode).toBe('cutout');
                expect(cutout.fill).toBeUndefined();
                expect(cutout.stroke).toBeUndefined();

                expect(cutout.startAngle).toBe(sector.startAngle);
                expect(cutout.endAngle).toBe(sector.endAngle);
                expect(cutout.innerRadius).toBe(sector.innerRadius);
                expect(cutout.outerRadius).toBe(sector.outerRadius);
                expect(cutout.innerEdgeInset).toBe(sector.innerEdgeInset);
                expect(cutout.outerEdgeInset).toBe(sector.outerEdgeInset);
                expect(cutout.radialEdgeInset).toBe(sector.radialEdgeInset);
                expect(cutout.startOuterCornerRadius).toBe(sector.startOuterCornerRadius);
                expect(cutout.endOuterCornerRadius).toBe(sector.endOuterCornerRadius);
                expect(cutout.startInnerCornerRadius).toBe(sector.startInnerCornerRadius);
                expect(cutout.endInnerCornerRadius).toBe(sector.endInnerCornerRadius);
            }
        });

        test('carries the gap inset into the cutouts', async () => {
            const gap = 6;
            const series = await createDonut({ cornerRadius: 20, gap, innerCircle: { fill: '#c9fdc9' } });

            const sectors = sectorNodes();
            expect(sectors[0].radialEdgeInset).toBeCloseTo(gap / 2, 5);
            for (const [index, cutout] of series.innerCircleCutoutSelection.nodes().entries()) {
                expect(cutout.radialEdgeInset).toBe(sectors[index].radialEdgeInset);
            }
        });

        it('keeps a thin ring at full width under a wide gap, and aligns the inner circle with its mid-line', async () => {
            const gap = 20;
            const series = await createDonut({
                cornerRadius: 20,
                gap,
                innerRadiusRatio: 0.9,
                innerCircle: { fill: '#c9fdc9' },
            });

            const { innerRadius, outerRadius } = paintedRadii();
            expect(innerRadius).toBe(series.getInnerRadius());
            expect(outerRadius).toBe(series.getOuterRadius());
            expect(sectorNodes()[0].radialEdgeInset).toBe(gap / 2);

            const midLineRadius = innerRadius + Math.floor((outerRadius - innerRadius) / 2);
            expectCircleToReach(series, midLineRadius);
        });

        test('leaves the inner circle alone when there are no rounded corners', async () => {
            const series = await createDonut({ cornerRadius: 0, innerCircle: { fill: '#c9fdc9' } });

            const antiAliasingPadding = 1;
            expect(circleSize(series)).toBe(Math.ceil(series.getInnerRadius() * 2 + antiAliasingPadding));
            expect(series.innerCircleCutoutSelection.nodes()).toHaveLength(0);
            expect(series.innerCircleGroup.renderToOffscreenCanvas).toBe(false);
        });

        test.each([undefined, 'transparent'])('leaves the inner circle alone when the fill is %s', async (fill) => {
            const series = await createDonut({ cornerRadius: 20, innerCircle: fill == null ? undefined : { fill } });

            const antiAliasingPadding = 1;
            expect(circleSize(series)).toBe(Math.ceil(series.getInnerRadius() * 2 + antiAliasingPadding));
            expect(series.innerCircleCutoutSelection.nodes()).toHaveLength(0);
        });

        test('sizes the circle to the largest corner radius across the datums', async () => {
            const series = await createDonut({
                cornerRadius: 20,
                innerCircle: { fill: '#c9fdc9' },
                itemStyler: ({ datum }) => (datum.asset === 'Cash' ? { cornerRadius: 0 } : {}),
            });

            expectCircleToReach(series, paintedRadii().innerRadius + 20);
            expect(series.innerCircleCutoutSelection.nodes()).toHaveLength(data.length);
        });

        test('keeps the fill through a highlight and back', async () => {
            const series = await createDonut({ cornerRadius: 20, innerCircle: { fill: '#c9fdc9' } });
            const size = circleSize(series);
            const cutouts = series.innerCircleCutoutSelection.nodes().length;
            expect(cutouts).toBe(data.length);

            chart.ctx.highlightManager.updateHighlight(chart.id, series.getNodeData()![1]);
            await waitForChartStability(chart);

            expect(circleSize(series)).toBe(size);
            expect(series.innerCircleCutoutSelection.nodes()).toHaveLength(cutouts);

            chart.ctx.highlightManager.updateHighlight(chart.id, undefined, false);
            await waitForChartStability(chart);

            expect(circleSize(series)).toBe(size);
            expect(series.innerCircleCutoutSelection.nodes()).toHaveLength(cutouts);
        });

        // The default `highlight.drawingMode: 'cutout'` renders the whole series offscreen, so the
        // band's survival through a highlight is a compositing question that node state cannot answer.
        test('renders the filled band through a highlight and back', async () => {
            const series = await createDonut({
                cornerRadius: 20,
                innerRadiusRatio: 0.9,
                innerCircle: { fill: '#c9fdc9' },
            });
            await compare('donut-inner-circle-corner-radius-highlight-before');

            chart.ctx.highlightManager.updateHighlight(chart.id, series.getNodeData()![1]);
            await waitForChartStability(chart);
            await compare('donut-inner-circle-corner-radius-highlight-during');

            chart.ctx.highlightManager.updateHighlight(chart.id, undefined, false);
            await waitForChartStability(chart);
            await compare('donut-inner-circle-corner-radius-highlight-after');
        });

        test('tracks the data through an update', async () => {
            const chartProxy = await createChart({
                ...options,
                data,
                series: [
                    {
                        type: 'donut',
                        angleKey: 'amount',
                        innerRadiusRatio: 0.7,
                        cornerRadius: 20,
                        innerCircle: { fill: '#c9fdc9' },
                    } as AgDonutSeriesOptions,
                ],
            } as AgChartOptions);
            chart = deproxy(chartProxy);

            const series = classCast(chart.series[0], DonutSeries);
            expect(series.innerCircleCutoutSelection.nodes()).toHaveLength(data.length);

            await chartProxy.applyTransaction({ remove: [data[0]] });
            await waitForChartStability(chart);

            expect(series.innerCircleCutoutSelection.nodes()).toHaveLength(data.length - 1);
            expect(series.innerCircleCutoutSelection.nodes()).toHaveLength(sectorNodes().length);

            // The cutouts are animated by the same tween as the sectors, so they must settle on the
            // sectors' new angles rather than lagging behind them.
            for (const [index, cutout] of series.innerCircleCutoutSelection.nodes().entries()) {
                expect(cutout.startAngle).toBeCloseTo(sectorNodes()[index].startAngle, 5);
                expect(cutout.endAngle).toBeCloseTo(sectorNodes()[index].endAngle, 5);
            }
        });
    });

    describe('inner circle rich fills', () => {
        const data = [
            { asset: 'Stocks', amount: 30 },
            { asset: 'Bonds', amount: 25 },
            { asset: 'Cash', amount: 20 },
            { asset: 'Real Estate', amount: 15 },
        ];

        // `prepareTestOptions` pins `foregroundColor` for the light theme but lets the dark theme
        // supply its own, so the two arms below are genuinely different theme parameter values.
        const LIGHT_THEME: AgChartTheme = { baseTheme: 'ag-default' };
        const DARK_THEME: AgChartTheme = { baseTheme: 'ag-default-dark' };

        const createDonut = async (series: Partial<AgDonutSeriesOptions>, theme: AgChartTheme = LIGHT_THEME) => {
            chart = deproxy(
                await createChart({
                    ...options,
                    theme,
                    data,
                    series: [
                        {
                            type: 'donut',
                            angleKey: 'amount',
                            innerRadiusRatio: 0.7,
                            ...series,
                        } as AgDonutSeriesOptions,
                    ],
                })
            );
            return classCast(chart.series[0], DonutSeries);
        };

        const innerCircleFill = (series: DonutSeries) => series.innerCircleSelection.nodes()[0].fill;
        const circleSize = (series: DonutSeries) => series.innerCircleSelection.nodes()[0].size;
        const ungrownCircleSize = (series: DonutSeries) => {
            const antiAliasingPadding = 1;
            return Math.ceil(series.getInnerRadius() * 2 + antiAliasingPadding);
        };

        test('resolves a colour ref to the referenced theme colour', async () => {
            const series = await createDonut({ innerCircle: { fill: { ref: 'accentColor' } } });

            expect(innerCircleFill(series)).toBe('#2196f3');
        });

        test.each([
            ['light', LIGHT_THEME, '#464646'],
            ['dark', DARK_THEME, '#fff'],
        ] as Array<[string, AgChartTheme, string]>)(
            'fills a bare pattern with the %s theme foreground colour',
            async (_name, theme, foregroundColor) => {
                const series = await createDonut({ innerCircle: { fill: { type: 'pattern' } } }, theme);

                expect(innerCircleFill(series)).toMatchObject({
                    type: 'pattern',
                    fill: foregroundColor,
                    stroke: foregroundColor,
                });
            }
        );

        test.each([
            ['light', LIGHT_THEME],
            ['dark', DARK_THEME],
        ] as Array<[string, AgChartTheme]>)(
            'keeps a user-provided pattern colour under the %s theme',
            async (_name, theme) => {
                const series = await createDonut(
                    { innerCircle: { fill: { type: 'pattern', fill: 'red', stroke: 'red' } } },
                    theme
                );

                expect(innerCircleFill(series)).toMatchObject({ type: 'pattern', fill: 'red', stroke: 'red' });
            }
        );

        test('leaves a user-provided gradient rotation untouched', async () => {
            const series = await createDonut({
                innerCircle: {
                    fill: { type: 'gradient', colorStops: [{ color: 'red' }, { color: 'blue' }], rotation: 45 },
                },
            });

            expect(innerCircleFill(series)).toMatchObject({ type: 'gradient', rotation: 45 });
        });

        test('renders an unchanged colour string fill', async () => {
            const series = await createDonut({ innerCircle: { fill: '#c9fdc9' } });

            expect(innerCircleFill(series)).toBe('#c9fdc9');
            expect(circleSize(series)).toBe(ungrownCircleSize(series));
        });

        test('grows the circle for an object fill with rounded corners', async () => {
            const series = await createDonut({ cornerRadius: 20, innerCircle: { fill: { type: 'pattern' } } });

            expect(circleSize(series)).toBeGreaterThan(ungrownCircleSize(series));
            expect(series.innerCircleCutoutSelection.nodes()).toHaveLength(data.length);
        });

        const richFillOptions = (fill: AgColorType, series: Partial<AgDonutSeriesOptions> = {}) => ({
            ...options,
            theme: LIGHT_THEME,
            data,
            series: [
                {
                    type: 'donut',
                    angleKey: 'amount',
                    innerRadiusRatio: 0.7,
                    ...series,
                    innerCircle: { fill },
                } as AgDonutSeriesOptions,
            ],
        });

        const GRADIENT_STOPS = [{ color: '#c9fdc9' }, { color: '#1f77b4' }];
        const LIGHT_FOREGROUND_COLOR = '#464646';

        // A baseline alone cannot show the rich fill reached the canvas, so require the pixels to
        // differ from a flat-fill render. The mock canvas only snapshots the first chart per test.
        const expectDiffersFromFlatFill = async (
            reference: ImageData,
            fill: AgColorType,
            series: Partial<AgDonutSeriesOptions> = {}
        ) => {
            await chart.publicApi!.update(prepareTestOptions(richFillOptions(fill, series)) as AgChartOptions);
            await waitForChartStability(chart);

            expect(ctx.snapshot()).not.toMatchImage(reference, { writeDiff: false });
        };

        test('renders a gradient fill with no explicit rotation', async () => {
            chart = deproxy(await createChart(richFillOptions({ type: 'gradient', colorStops: GRADIENT_STOPS })));

            await compare('donut-inner-circle-gradient-fill');
            const gradient = ctx.snapshot();

            await expectDiffersFromFlatFill(gradient, GRADIENT_STOPS[0].color);
        });

        test('renders a gradient fill at an explicit rotation', async () => {
            chart = deproxy(
                await createChart(richFillOptions({ type: 'gradient', colorStops: GRADIENT_STOPS, rotation: 90 }))
            );

            await compare('donut-inner-circle-gradient-fill-rotated');
            const rotated = ctx.snapshot();

            // The rotation only means something if it paints differently from the same gradient left
            // at the default rotation, so that unrotated render is the comparison rather than a colour.
            await expectDiffersFromFlatFill(rotated, { type: 'gradient', colorStops: GRADIENT_STOPS });
        });

        test('renders a bare pattern fill', async () => {
            chart = deproxy(await createChart(richFillOptions({ type: 'pattern' })));

            await compare('donut-inner-circle-pattern-fill', PATTERN_SNAPSHOT_DEFAULTS);
            const pattern = ctx.snapshot();

            // Against the foreground colour the pattern resolves to, so a disc flooded with that
            // colour cannot pass as a pattern.
            await expectDiffersFromFlatFill(pattern, LIGHT_FOREGROUND_COLOR);
        });

        test('renders an image fill', async () => {
            // The artwork covers its whole viewBox: an image with transparent margins lets the
            // `backgroundFill` default ('black') through, and the baseline then reads as a failed load.
            const icon = `data:image/svg+xml;utf8,${encodeURIComponent(
                `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24">` +
                    `<rect width="24" height="24" fill="#2ca02c"/>` +
                    `<path d="M0 24 L24 0" stroke="#fff" stroke-width="6"/></svg>`
            )}`;
            const preloaded = await skiaLoadImage(icon);

            // Bespoke: the image loader is stubbed between create and first render.
            chart = deproxy(
                AgCharts.create(
                    prepareTestOptions(richFillOptions({ type: 'image', url: icon })) as AgChartOptions
                ) as AgChartProxy
            );
            stubChartImageLoader(chart, { [icon]: preloaded });
            await waitForChartStability(chart);

            await compare('donut-inner-circle-image-fill');
            const image = ctx.snapshot();

            await expectDiffersFromFlatFill(image, '#2ca02c');
        });

        // The grown circle is composited offscreen and the pattern's phase comes from the shape's own
        // bbox, so this is the one rich-fill case node state cannot answer.
        test('renders a pattern fill through the rounded-corner composite', async () => {
            const cornerRadius = 20;
            chart = deproxy(await createChart(richFillOptions({ type: 'pattern' }, { cornerRadius })));

            const series = classCast(chart.series[0], DonutSeries);
            expect(series.innerCircleGroup.renderToOffscreenCanvas).toBe(true);

            await compare('donut-inner-circle-pattern-fill-corner-radius', PATTERN_SNAPSHOT_DEFAULTS);
            const pattern = ctx.snapshot();

            await expectDiffersFromFlatFill(pattern, LIGHT_FOREGROUND_COLOR, { cornerRadius });
        });
    });

    // Geometry, not pixels: a snapshot says something moved, these say which property broke, so
    // label churn cannot silently reintroduce an overlap.
    describe('callout label collision invariants', () => {
        describe('labels clear the sectors they annotate', () => {
            test.each([
                ['variable-radius donut', polarExamples.DONUT_VARIABLE_RADIUS_CALLOUT_COLLISIONS],
                ['variable-radius pie', polarExamples.PIE_SECTORS_DIFFERENT_RADII],
                ['grouped variable-radius donuts', polarExamples.DONUT_SERIES_DIFFERENT_RADII],
            ])('%s', async (_name, seriesOptions) => {
                chart = deproxy(await createChart(seriesOptions));

                expect(hasVariableRadius(chart)).toBe(true);
                expect(labelsOverlappingASector(chart)).toEqual([]);
            });

            test.each([
                [
                    'short sectors in a narrow chart',
                    NARROW_SHORT_BETWEEN_TALL,
                    175,
                    300,
                    ['Tall A', 'Tall B', 'Short 3'],
                ],
                [
                    'short top sector under a series title',
                    SHORT_TOP_UNDER_SERIES_TITLE,
                    450,
                    420,
                    ['Tall A', 'Short B', 'Tall C', 'Short D', 'Tall E'],
                ],
            ])('%s, where no push clears them', async (_name, seriesOptions, width, height, expectedVisible) => {
                chart = await createSizedChart(seriesOptions, width, height);

                expect(visibleCalloutLabels(chart).map(({ text }) => text)).toEqual(expectedVisible);
                expect(labelsOverlappingASector(chart)).toEqual([]);
                await compare();
            });
        });

        test('labels with no way to be pushed stay visible', async () => {
            chart = await createSizedChart(
                {
                    data: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((name) => ({ name, value: 1 })),
                    series: [
                        {
                            type: 'pie',
                            angleKey: 'value',
                            calloutLabelKey: 'name',
                            calloutLine: { length: 0 },
                            calloutLabel: { offset: 0 },
                        },
                    ],
                    legend: { enabled: false },
                },
                600,
                400
            );

            expect(visibleCalloutLabels(chart).map(({ text }) => text)).toEqual([
                'A',
                'B',
                'C',
                'D',
                'E',
                'F',
                'G',
                'H',
            ]);
        });

        describe('callout lines reach the label box', () => {
            test.each([
                ['padded box', 0],
                ['padded box with a border', 3],
            ])('%s', async (_name, borderWidth) => {
                chart = deproxy(await createChart(boxedCalloutLabels(borderWidth)));

                expect(visibleCalloutLabels(chart)).not.toEqual([]);
                expect(calloutLinesMissingTheirBorder(chart, borderWidth)).toEqual([]);
            });
        });

        describe('labels clear each other', () => {
            test.each([
                ['uniform radius, crowded top', UNIFORM_RADIUS_CROWDED_TOP],
                ['pie with colliding callouts', polarExamples.PIE_CALLOUT_LABELS_COLLISIONS],
                ['grouped donuts', polarExamples.DONUT_SERIES],
            ])('%s', async (_name, seriesOptions) => {
                chart = deproxy(await createChart(seriesOptions));

                expect(labelsOverlappingEachOther(chart)).toEqual([]);
            });
        });

        it('registers each shown label with the label solve where it is drawn', async () => {
            chart = deproxy(await createChart(polarExamples.PIE_CALLOUT_LABELS_COLLISIONS));
            const [series] = calloutSeries(chart);
            const shown = getSeriesCalloutNodes<Text>(chart, DonutNodeTag.CalloutLabel)
                .filter((node) => node.visible)
                .map((node) => node.getBBox().clone().translate(series.centerX, series.centerY));
            const registered = series
                .getLabelData(chart.seriesRect)
                .map((datum) => datum.positionedCandidates?.[0].box);

            expect(shown.length).toBeGreaterThan(1);
            expect(registered).toHaveLength(shown.length);
            for (const [i, box] of shown.entries()) {
                expect(registered[i]).toEqual({
                    x: expect.closeTo(box.x, 3),
                    y: expect.closeTo(box.y, 3),
                    width: expect.closeTo(box.width, 3),
                    height: expect.closeTo(box.height, 3),
                });
            }
        });

        it('draws the labels when they are the only labels the series shows', async () => {
            chart = deproxy(
                await createChart({
                    data: ['A', 'B', 'C'].map((name) => ({ name, value: 1 })),
                    series: [
                        {
                            type: 'pie',
                            angleKey: 'value',
                            calloutLabelKey: 'name',
                            sectorLabel: { enabled: false },
                            title: { enabled: false },
                        },
                    ],
                })
            );
            const drawn = getSeriesCalloutNodes<Text>(chart, DonutNodeTag.CalloutLabel)
                .filter((node) => node.visible)
                .map((node) => node.text);

            expect(drawn).toEqual(['A', 'B', 'C']);
        });

        test('a uniform-radius series keeps every label on its own radius', async () => {
            chart = deproxy(await createChart(UNIFORM_RADIUS_CROWDED_TOP));
            expect(hasVariableRadius(chart)).toBe(false);

            const offsets = calloutSeries(chart).flatMap((series) =>
                calloutNodeDataOf(series)
                    .filter((datum) => datum.calloutLabel != null)
                    .map((datum) => datum.calloutLabel!.collisionRadiusOffset)
            );
            expect(offsets).not.toEqual([]);
            expect(offsets.filter((offset) => offset !== 0)).toEqual([]);
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });
});

describeSeriesConformance(COMMUNITY_SERIES_FIXTURES.donut, AgCharts);
