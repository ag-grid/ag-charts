import type { AgChartOptions } from 'ag-charts-community';
import {
    GALLERY_EXAMPLES,
    type SeriesConformanceCapabilities,
    type SeriesConformanceFixture,
    defineSeriesFixture,
    enableLabels,
} from 'ag-charts-community-test';

import { ukRoadData } from '../../series/map-test/ukRoadData';
import ukRoadTopology from '../../series/map-test/ukRoadTopology.json';
import ukTopology from '../../series/map-test/ukTopology.json';
import { ENTERPRISE_GLOW_SERIES } from '../glowSeriesCases';

const SERIES_DIR = 'packages/ag-charts-enterprise/src/series';

const CARTESIAN: SeriesConformanceCapabilities = {
    legend: 'series',
    tooltip: true,
    keyboard: true,
    zoom: true,
    seriesTypeSwitches: [],
    animation: true,
};
const POLAR: SeriesConformanceCapabilities = { ...CARTESIAN, zoom: false };
const STANDALONE: SeriesConformanceCapabilities = { ...POLAR, legend: 'item' };
const MAP: SeriesConformanceCapabilities = { ...POLAR, legend: 'series', zoom: true };
/** Series types whose chart draws every step at once, so nothing animates. */
const STILL = { animation: false } as const;
const BACKGROUND: SeriesConformanceCapabilities = {
    legend: 'none',
    tooltip: false,
    keyboard: false,
    zoom: false,
    seriesTypeSwitches: [],
    animation: true,
};

/** The chart that the glow and shadow suite draws for a series, without its shadow and glow. */
function glowCaseOptions(name: string): AgChartOptions {
    const glowCase = ENTERPRISE_GLOW_SERIES.find((c) => c.name === name);
    if (glowCase == null) throw new Error(`No glow case named ${name}`);
    return { data: glowCase.data, ...glowCase.chartOptions, series: [glowCase.base] } as AgChartOptions;
}

const chartFixture = (
    seriesType: string,
    testFile: string,
    options: AgChartOptions,
    capabilities: SeriesConformanceCapabilities,
    alternativeChanges?: SeriesConformanceFixture['alternativeChanges']
): SeriesConformanceFixture =>
    defineSeriesFixture({
        kind: 'chart',
        seriesType,
        testFile: `${SERIES_DIR}/${testFile}`,
        options,
        capabilities,
        alternativeChanges,
    });

/** A glow case's chart with `series` merged into its one series. */
function withSeries(options: AgChartOptions, series: Record<string, unknown>): AgChartOptions {
    return { ...options, series: options.series?.map((s) => ({ ...s, ...series })) } as AgChartOptions;
}

/** The fixture with `labels`: its options with the label options at `paths` enabled and `keys` set on each series. */
const withLabels = (
    fixture: SeriesConformanceFixture,
    paths: string[],
    keys?: Record<string, string>
): SeriesConformanceFixture =>
    ({ ...fixture, labels: enableLabels(fixture.options, paths, keys) }) as SeriesConformanceFixture;

const ORGANIZATION: AgChartOptions = {
    data: [
        { id: 'ceo', name: 'Alice Chen', job: 'Chief Executive Officer', parentId: null },
        { id: 'cto', name: 'Bob Smith', job: 'Chief Technology Officer', parentId: 'ceo' },
        { id: 'cfo', name: 'Carol Wu', job: 'Chief Financial Officer', parentId: 'ceo' },
        { id: 'dev', name: 'Dave Jones', job: 'Developer', parentId: 'cto' },
        { id: 'acc', name: 'Frank Cash', job: 'Accountant', parentId: 'cfo' },
    ],
    series: [
        {
            type: 'organization',
            idKey: 'id',
            parentIdKey: 'parentId',
            node: { title: { key: 'name' }, subtitle: { key: 'job' } },
        },
    ],
};

/** The fixtures of the series types that ag-charts-enterprise registers, keyed by series type. */
export const ENTERPRISE_SERIES_FIXTURES = {
    'box-plot': chartFixture('box-plot', 'box-plot/boxPlotSeries.test.ts', glowCaseOptions('box-plot'), CARTESIAN),
    candlestick: chartFixture('candlestick', 'candlestick/candlestickSeries.test.ts', glowCaseOptions('candlestick'), {
        ...CARTESIAN,
        ...STILL,
    }),
    chord: withLabels(
        defineSeriesFixture({
            kind: 'chart',
            seriesType: 'chord',
            testFile: `${SERIES_DIR}/chord/chordSeries.test.ts`,
            options: GALLERY_EXAMPLES.SIMPLE_CHORD_EXAMPLE.options,
            capabilities: { ...STANDALONE, ...STILL, legend: 'static' },
        }),
        ['label']
    ),
    'cone-funnel': withLabels(
        chartFixture('cone-funnel', 'cone-funnel/coneFunnel.test.ts', glowCaseOptions('cone funnel'), STANDALONE),
        ['label', 'stageLabel']
    ),
    funnel: withLabels(chartFixture('funnel', 'funnel/funnelSeries.test.ts', glowCaseOptions('funnel'), STANDALONE), [
        'label',
        'stageLabel',
    ]),
    heatmap: withLabels(
        chartFixture(
            'heatmap',
            'heatmap/heatmap.test.ts',
            glowCaseOptions('heatmap'),
            { ...CARTESIAN, ...STILL, legend: 'gradient' },
            'pixels'
        ),
        ['label']
    ),
    hlc: chartFixture('hlc', 'hlc/hlcSeries.test.ts', glowCaseOptions('hlc markers'), CARTESIAN),
    'linear-gauge': withLabels(
        defineSeriesFixture({
            kind: 'gauge',
            seriesType: 'linear-gauge',
            testFile: `${SERIES_DIR}/linear-gauge/linearGaugeSeries.test.ts`,
            options: GALLERY_EXAMPLES.SIMPLE_LINEAR_GAUGE_EXAMPLE.options,
            capabilities: { ...BACKGROUND, keyboard: true },
        }),
        ['label']
    ),
    'map-line': withLabels(
        chartFixture(
            'map-line',
            'map-line/mapLineSeries.test.ts',
            {
                data: ukRoadData,
                topology: ukRoadTopology,
                series: [{ type: 'map-line', idKey: 'name', sizeKey: 'dailyVehicles' }],
            },
            { ...MAP, ...STILL },
            'pixels'
        ),
        ['label'],
        { labelKey: 'name' }
    ),
    'map-line-background': chartFixture(
        'map-line-background',
        'map-line-background/mapLineBackgroundSeries.test.ts',
        { data: ukRoadData, topology: ukRoadTopology, series: [{ type: 'map-line-background' }] },
        { ...BACKGROUND, zoom: true },
        'nothing'
    ),
    'map-marker': withLabels(
        chartFixture(
            'map-marker',
            'map-marker/mapMarkerSeries.test.ts',
            withSeries(glowCaseOptions('map-marker'), { sizeKey: 'population' }),
            MAP
        ),
        ['label'],
        { labelKey: 'name' }
    ),
    'map-shape': withLabels(
        chartFixture(
            'map-shape',
            'map-shape/mapShapeSeries.test.ts',
            withSeries(glowCaseOptions('map-shape'), { colorKey: 'population' }),
            { ...MAP, ...STILL, legend: 'gradient' },
            'pixels'
        ),
        ['label'],
        { labelKey: 'name' }
    ),
    'map-shape-background': chartFixture(
        'map-shape-background',
        'map-shape-background/mapShapeBackgroundSeries.test.ts',
        { topology: ukTopology, series: [{ type: 'map-shape-background' }] },
        { ...BACKGROUND, zoom: true },
        'nothing'
    ),
    nightingale: withLabels(
        chartFixture('nightingale', 'nightingale/nightingale.test.ts', glowCaseOptions('nightingale'), POLAR),
        ['label']
    ),
    ohlc: chartFixture('ohlc', 'ohlc/ohlcSeries.test.ts', glowCaseOptions('ohlc'), { ...CARTESIAN, ...STILL }),
    organization: chartFixture(
        'organization',
        'organization/organizationSeries.test.ts',
        ORGANIZATION,
        { ...STANDALONE, ...STILL, legend: 'none', tooltip: false, clickAction: true },
        'nothing'
    ),
    pyramid: withLabels(chartFixture('pyramid', 'pyramid/pyramid.test.ts', glowCaseOptions('pyramid'), STANDALONE), [
        'label',
        'stageLabel',
    ]),
    'radar-area': withLabels(
        chartFixture('radar-area', 'radar-area/radarArea.test.ts', glowCaseOptions('radar-area fill'), POLAR),
        ['label']
    ),
    'radar-line': withLabels(
        chartFixture('radar-line', 'radar-line/radarLine.test.ts', glowCaseOptions('radar-line markers'), POLAR),
        ['label']
    ),
    'radial-bar': withLabels(
        chartFixture('radial-bar', 'radial-bar/radialBar.test.ts', glowCaseOptions('radial-bar'), POLAR),
        ['label']
    ),
    'radial-column': withLabels(
        chartFixture('radial-column', 'radial-column/radialColumn.test.ts', glowCaseOptions('radial-column'), POLAR),
        ['label']
    ),
    'radial-gauge': withLabels(
        defineSeriesFixture({
            kind: 'gauge',
            seriesType: 'radial-gauge',
            testFile: `${SERIES_DIR}/radial-gauge/radialGaugeSeries.test.ts`,
            options: GALLERY_EXAMPLES.SIMPLE_RADIAL_GAUGE_EXAMPLE.options,
            capabilities: { ...BACKGROUND, keyboard: true },
            alternativeChanges: 'pixels',
        }),
        ['label', 'secondaryLabel']
    ),
    'range-area': withLabels(
        chartFixture('range-area', 'range-area/rangeArea.test.ts', glowCaseOptions('range-area fill'), CARTESIAN),
        ['label']
    ),
    'range-bar': withLabels(
        chartFixture('range-bar', 'range-bar/rangeBar.test.ts', glowCaseOptions('range-bar'), CARTESIAN),
        ['label']
    ),
    sankey: withLabels(
        defineSeriesFixture({
            kind: 'chart',
            seriesType: 'sankey',
            testFile: `${SERIES_DIR}/sankey/sankeySeries.test.ts`,
            options: GALLERY_EXAMPLES.SIMPLE_SANKEY_EXAMPLE.options,
            capabilities: { ...STANDALONE, ...STILL, legend: 'static' },
        }),
        ['label']
    ),
    sunburst: withLabels(
        defineSeriesFixture({
            kind: 'chart',
            seriesType: 'sunburst',
            testFile: `${SERIES_DIR}/sunburst/sunburstSeries.test.ts`,
            options: GALLERY_EXAMPLES.SIMPLE_SUNBURST_EXAMPLE.options,
            capabilities: { ...STANDALONE, legend: 'gradient' },
        }),
        ['label', 'secondaryLabel']
    ),
    treemap: withLabels(
        defineSeriesFixture({
            kind: 'chart',
            seriesType: 'treemap',
            testFile: `${SERIES_DIR}/treemap/treemapSeries.test.ts`,
            options: GALLERY_EXAMPLES.TREEMAP_WITH_COLOR_RANGE_EXAMPLE.options,
            capabilities: { ...STANDALONE, ...STILL, legend: 'gradient' },
        }),
        ['group.label', 'tile.label', 'tile.secondaryLabel']
    ),
    waterfall: withLabels(
        chartFixture('waterfall', 'waterfall/waterfall.test.ts', glowCaseOptions('waterfall'), {
            ...CARTESIAN,
            legend: 'static',
        }),
        ['item.positive.label', 'item.negative.label', 'item.total.label']
    ),
};
