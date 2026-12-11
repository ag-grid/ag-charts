import * as examples from '../examples';
import { PATTERN_SNAPSHOT_DEFAULTS } from '../utils';
import { enableLabels } from './conformanceData';
import { type SeriesConformanceCapabilities, defineSeriesFixture } from './seriesConformanceFixture';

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
        options: examples.SIMPLE_AREA_GRAPH_EXAMPLE,
        labels: enableLabels(examples.SIMPLE_AREA_GRAPH_EXAMPLE, ['label']),
        examples: {
            'stacked area': examples.STACKED_AREA_GRAPH_EXAMPLE,
            '100% stacked area': examples.ONE_HUNDRED_PERCENT_STACKED_AREA_GRAPH_EXAMPLE,
            'area with negative values': examples.AREA_GRAPH_WITH_NEGATIVE_VALUES_EXAMPLE,
        },
        capabilities: { ...CARTESIAN, seriesTypeSwitches: ['bar', 'line'] },
    }),
    bar: defineSeriesFixture({
        kind: 'chart',
        seriesType: 'bar',
        testFile: `${SERIES_DIR}/cartesian/barSeries.test.ts`,
        options: examples.BAR_CHART_EXAMPLE,
        labels: enableLabels(examples.BAR_CHART_EXAMPLE, ['label']),
        examples: {
            'grouped bar': examples.GROUPED_BAR_CHART_EXAMPLE,
            'stacked bar': examples.STACKED_BAR_CHART_EXAMPLE,
            '100% stacked bar': examples.ONE_HUNDRED_PERCENT_STACKED_BAR_EXAMPLE,
            'bar with labels': examples.BAR_CHART_WITH_LABELS_EXAMPLE,
            'simple column': examples.SIMPLE_COLUMN_CHART_EXAMPLE,
            'grouped column': examples.GROUPED_COLUMN_EXAMPLE,
            'stacked column': examples.STACKED_COLUMN_GRAPH_EXAMPLE,
            '100% stacked column': examples.ONE_HUNDRED_PERCENT_STACKED_COLUMNS_EXAMPLE,
            'column with negative values': examples.COLUMN_CHART_WITH_NEGATIVE_VALUES_EXAMPLE,
            'grouped category axis': examples.GROUPED_CATEGORY_AXIS_EXAMPLE,
            'cross lines': examples.CROSS_LINES_EXAMPLE,
        },
        capabilities: { ...CARTESIAN, seriesTypeSwitches: ['line', 'area'] },
    }),
    bubble: defineSeriesFixture({
        kind: 'chart',
        seriesType: 'bubble',
        testFile: `${SERIES_DIR}/cartesian/bubbleSeries.test.ts`,
        options: examples.BUBBLE_GRAPH_WITH_NEGATIVE_VALUES_EXAMPLE,
        labels: enableLabels(examples.BUBBLE_GRAPH_WITH_NEGATIVE_VALUES_EXAMPLE, ['label']),
        examples: { 'bubble with categories': examples.BUBBLE_GRAPH_WITH_CATEGORIES_EXAMPLE },
        capabilities: CARTESIAN,
    }),
    histogram: defineSeriesFixture({
        kind: 'chart',
        seriesType: 'histogram',
        testFile: `${SERIES_DIR}/cartesian/histogramSeries.test.ts`,
        options: examples.SIMPLE_HISTOGRAM_CHART_EXAMPLE,
        labels: enableLabels(examples.SIMPLE_HISTOGRAM_CHART_EXAMPLE, ['label']),
        examples: {
            'histogram with specified bins': examples.HISTOGRAM_WITH_SPECIFIED_BINS_EXAMPLE,
            'xy histogram with mean': examples.XY_HISTOGRAM_WITH_MEAN_EXAMPLE,
        },
        capabilities: CARTESIAN,
    }),
    line: defineSeriesFixture({
        kind: 'chart',
        seriesType: 'line',
        testFile: `${SERIES_DIR}/cartesian/lineSeries.test.ts`,
        options: examples.SIMPLE_LINE_CHART_EXAMPLE,
        labels: enableLabels(examples.SIMPLE_LINE_CHART_EXAMPLE, ['label']),
        examples: {
            'line with gaps': examples.LINE_GRAPH_WITH_GAPS_EXAMPLE,
            'time axis with irregular intervals': examples.ADV_TIME_AXIS_WITH_IRREGULAR_INTERVALS,
        },
        capabilities: { ...CARTESIAN, seriesTypeSwitches: ['bar', 'area'] },
    }),
    scatter: defineSeriesFixture({
        kind: 'chart',
        seriesType: 'scatter',
        testFile: `${SERIES_DIR}/cartesian/scatterSeries.test.ts`,
        options: examples.SIMPLE_SCATTER_CHART_EXAMPLE,
        labels: enableLabels(examples.SIMPLE_SCATTER_CHART_EXAMPLE, ['label'], { labelKey: 'team' }),
        imageSnapshotDefaults: PATTERN_SNAPSHOT_DEFAULTS,
        capabilities: CARTESIAN,
    }),
    donut: defineSeriesFixture({
        kind: 'chart',
        seriesType: 'donut',
        testFile: `${SERIES_DIR}/polar/donutSeries.test.ts`,
        options: examples.SIMPLE_DONUT_CHART_EXAMPLE,
        labels: enableLabels(examples.SIMPLE_DONUT_CHART_EXAMPLE, ['calloutLabel', 'sectorLabel']),
        capabilities: { ...POLAR, seriesTypeSwitches: ['pie'] },
    }),
    pie: defineSeriesFixture({
        kind: 'chart',
        seriesType: 'pie',
        testFile: `${SERIES_DIR}/polar/pieSeries.test.ts`,
        options: examples.SIMPLE_PIE_CHART_EXAMPLE,
        labels: enableLabels(examples.SIMPLE_PIE_CHART_EXAMPLE, ['calloutLabel', 'sectorLabel']),
        capabilities: { ...POLAR, seriesTypeSwitches: ['donut'] },
    }),
};
