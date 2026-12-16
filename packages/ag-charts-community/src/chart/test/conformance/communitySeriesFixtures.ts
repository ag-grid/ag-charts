import * as examples from '../examples';
import { COMMUNITY_AND_ENTERPRISE_EXAMPLES as GALLERY } from '../examples-gallery';
import { PATTERN_SNAPSHOT_DEFAULTS } from '../utils';
import { enableLabels } from './conformanceData';
import {
    type ConformanceChartAssertions,
    type SeriesConformanceCapabilities,
    defineSeriesFixture,
} from './seriesConformanceFixture';

/** A gallery example's options, with the series and axis checks the gallery examples suite made of them. */
export function fromGallery<K extends keyof typeof GALLERY>(name: K) {
    const { options, assertions } = GALLERY[name];
    return { options: options as (typeof GALLERY)[K]['options'], assertions: assertions as ConformanceChartAssertions };
}

const SERIES_DIR = 'packages/ag-charts-community/src/chart/series';

const CARTESIAN: SeriesConformanceCapabilities = {
    legend: 'series',
    tooltip: true,
    keyboard: true,
    zoom: true,
    seriesTypeSwitches: [],
    animation: true,
};

const POLAR: SeriesConformanceCapabilities = {
    legend: 'item',
    tooltip: true,
    keyboard: true,
    zoom: false,
    seriesTypeSwitches: [],
    animation: true,
};

/** The fixtures of the series types that ag-charts-community registers, keyed by series type. */
export const COMMUNITY_SERIES_FIXTURES = {
    area: defineSeriesFixture({
        kind: 'chart',
        seriesType: 'area',
        testFile: `${SERIES_DIR}/cartesian/areaSeries.test.ts`,
        ...fromGallery('SIMPLE_AREA_GRAPH_EXAMPLE'),
        labels: enableLabels(examples.SIMPLE_AREA_GRAPH_EXAMPLE, ['label']),
        examples: {
            'stacked area': fromGallery('STACKED_AREA_GRAPH_EXAMPLE'),
            '100% stacked area': fromGallery('ONE_HUNDRED_PERCENT_STACKED_AREA_GRAPH_EXAMPLE'),
            'area with negative values': fromGallery('AREA_GRAPH_WITH_NEGATIVE_VALUES_EXAMPLE'),
        },
        capabilities: { ...CARTESIAN, seriesTypeSwitches: ['bar', 'line'] },
    }),
    bar: defineSeriesFixture({
        kind: 'chart',
        seriesType: 'bar',
        testFile: `${SERIES_DIR}/cartesian/barSeries.test.ts`,
        ...fromGallery('BAR_CHART_EXAMPLE'),
        labels: enableLabels(examples.BAR_CHART_EXAMPLE, ['label']),
        examples: {
            'grouped bar': fromGallery('GROUPED_BAR_CHART_EXAMPLE'),
            'stacked bar': fromGallery('STACKED_BAR_CHART_EXAMPLE'),
            '100% stacked bar': fromGallery('ONE_HUNDRED_PERCENT_STACKED_BAR_EXAMPLE'),
            'bar with labels': fromGallery('BAR_CHART_WITH_LABELS_EXAMPLE'),
            'simple column': fromGallery('SIMPLE_COLUMN_CHART_EXAMPLE'),
            'grouped column': fromGallery('GROUPED_COLUMN_EXAMPLE'),
            'stacked column': fromGallery('STACKED_COLUMN_GRAPH_EXAMPLE'),
            '100% stacked column': fromGallery('ONE_HUNDRED_PERCENT_STACKED_COLUMNS_EXAMPLE'),
            'column with negative values': fromGallery('COLUMN_CHART_WITH_NEGATIVE_VALUES_EXAMPLE'),
            'grouped category axis': fromGallery('GROUPED_CATEGORY_AXIS_EXAMPLE'),
            'cross lines': fromGallery('CROSS_LINES_EXAMPLE'),
        },
        capabilities: { ...CARTESIAN, seriesTypeSwitches: ['line', 'area'] },
    }),
    bubble: defineSeriesFixture({
        kind: 'chart',
        seriesType: 'bubble',
        testFile: `${SERIES_DIR}/cartesian/bubbleSeries.test.ts`,
        ...fromGallery('BUBBLE_GRAPH_WITH_NEGATIVE_VALUES_EXAMPLE'),
        labels: enableLabels(examples.BUBBLE_GRAPH_WITH_NEGATIVE_VALUES_EXAMPLE, ['label']),
        examples: { 'bubble with categories': fromGallery('BUBBLE_GRAPH_WITH_CATEGORIES_EXAMPLE') },
        capabilities: CARTESIAN,
    }),
    histogram: defineSeriesFixture({
        kind: 'chart',
        seriesType: 'histogram',
        testFile: `${SERIES_DIR}/cartesian/histogramSeries.test.ts`,
        ...fromGallery('SIMPLE_HISTOGRAM_CHART_EXAMPLE'),
        labels: enableLabels(examples.SIMPLE_HISTOGRAM_CHART_EXAMPLE, ['label']),
        examples: {
            'histogram with specified bins': fromGallery('HISTOGRAM_WITH_SPECIFIED_BINS_EXAMPLE'),
            'xy histogram with mean': fromGallery('XY_HISTOGRAM_WITH_MEAN_EXAMPLE'),
        },
        capabilities: CARTESIAN,
    }),
    line: defineSeriesFixture({
        kind: 'chart',
        seriesType: 'line',
        testFile: `${SERIES_DIR}/cartesian/lineSeries.test.ts`,
        ...fromGallery('SIMPLE_LINE_CHART_EXAMPLE'),
        labels: enableLabels(examples.SIMPLE_LINE_CHART_EXAMPLE, ['label']),
        examples: {
            'line with gaps': fromGallery('LINE_GRAPH_WITH_GAPS_EXAMPLE'),
            'time axis with irregular intervals': fromGallery('ADV_TIME_AXIS_WITH_IRREGULAR_INTERVALS'),
        },
        capabilities: { ...CARTESIAN, seriesTypeSwitches: ['bar', 'area'] },
    }),
    scatter: defineSeriesFixture({
        kind: 'chart',
        seriesType: 'scatter',
        testFile: `${SERIES_DIR}/cartesian/scatterSeries.test.ts`,
        ...fromGallery('SIMPLE_SCATTER_CHART_EXAMPLE'),
        labels: enableLabels(examples.SIMPLE_SCATTER_CHART_EXAMPLE, ['label'], { labelKey: 'team' }),
        imageSnapshotDefaults: PATTERN_SNAPSHOT_DEFAULTS,
        capabilities: CARTESIAN,
    }),
    donut: defineSeriesFixture({
        kind: 'chart',
        seriesType: 'donut',
        testFile: `${SERIES_DIR}/polar/donutSeries.test.ts`,
        ...fromGallery('SIMPLE_DONUT_CHART_EXAMPLE'),
        labels: enableLabels(examples.SIMPLE_DONUT_CHART_EXAMPLE, ['calloutLabel', 'sectorLabel']),
        capabilities: { ...POLAR, seriesTypeSwitches: ['pie'] },
    }),
    pie: defineSeriesFixture({
        kind: 'chart',
        seriesType: 'pie',
        testFile: `${SERIES_DIR}/polar/pieSeries.test.ts`,
        ...fromGallery('SIMPLE_PIE_CHART_EXAMPLE'),
        labels: enableLabels(examples.SIMPLE_PIE_CHART_EXAMPLE, ['calloutLabel', 'sectorLabel']),
        capabilities: { ...POLAR, seriesTypeSwitches: ['donut'] },
    }),
};
