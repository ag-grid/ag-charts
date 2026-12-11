import type { MatchImageSnapshotOptions } from 'jest-image-snapshot';

import type { AgChartOptions, AgGaugeOptions } from 'ag-charts-types';

import { alternativeDataset, invalidDataset } from './conformanceData';

/** How the legend represents the series: one item per series, one per datum, a gradient, or no legend at all. */
export type ConformanceLegendKind = 'series' | 'item' | 'gradient' | 'none';

export interface SeriesConformanceCapabilities {
    legend: ConformanceLegendKind;
    tooltip: boolean;
    keyboard: boolean;
    zoom: boolean;
    /** The series types the chart can switch to with `update`, keeping the same data. */
    seriesTypeSwitches: readonly string[];
    animation: boolean;
}

interface FixtureOptions<O extends AgChartOptions | AgGaugeOptions> {
    options: O;
    /** `options` with another dataset of the same shape. */
    alternative: O;
    /**
     * What `alternative` changes in the render: node geometry (the default); only pixels, such as the colours of a
     * heatmap, which a geometry comparison cannot see; or nothing, for a series that draws no data values. A case that
     * compares the two datasets skips a fixture whose alternative changes nothing.
     */
    alternativeChanges?: 'geometry' | 'pixels' | 'nothing';
    /** `options` with a dataset that holds null, undefined and invalid values. */
    invalid: O;
    /**
     * `options` with every kind of series label the series type draws turned on. A case that needs labels skips a
     * fixture without it.
     */
    labels?: O;
    /** Further charts of the series type, each rendered once by the default render case, keyed by image name. */
    examples?: Record<string, O>;
    imageSnapshotDefaults?: MatchImageSnapshotOptions;
}

interface ChartFixture extends FixtureOptions<AgChartOptions> {
    kind: 'chart';
}

interface GaugeFixture extends FixtureOptions<AgGaugeOptions> {
    kind: 'gauge';
}

/** One registered series type, as every conformance case sees it. */
export type SeriesConformanceFixture = (ChartFixture | GaugeFixture) & {
    /** The registered series module name. */
    seriesType: string;
    /** The repository path of the test file that calls `describeSeriesConformance` with this fixture. */
    testFile: string;
    capabilities: SeriesConformanceCapabilities;
};

export type SeriesConformanceFixtureOptions = SeriesConformanceFixture['options'];

type FixtureDefinition<F> = F extends SeriesConformanceFixture
    ? Omit<F, 'alternative' | 'invalid'> & Partial<Pick<F, 'alternative' | 'invalid'>>
    : never;

/** A fixture whose alternative and invalid datasets, where not given, are derived from `options`. */
export function defineSeriesFixture(definition: FixtureDefinition<SeriesConformanceFixture>): SeriesConformanceFixture {
    return {
        ...definition,
        alternative: definition.alternative ?? alternativeDataset(definition.options),
        invalid: definition.invalid ?? invalidDataset(definition.options),
    } as SeriesConformanceFixture;
}
