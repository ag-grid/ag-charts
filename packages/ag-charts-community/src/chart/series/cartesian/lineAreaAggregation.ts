import type { ScaleType } from 'ag-charts-core';
import {
    AGGREGATION_INDEX_X_MAX,
    AGGREGATION_INDEX_X_MIN,
    AGGREGATION_INDEX_Y_MAX,
    AGGREGATION_INDEX_Y_MIN,
    AGGREGATION_MIN_RANGE,
    AGGREGATION_THRESHOLD,
    DebugMetrics,
    aggregationIndexForXRatio,
    aggregationRangeFittingPoints,
    aggregationXRatioForDatumIndex,
    aggregationXRatioForXValue,
    compactAggregationIndices,
    createAggregationIndices,
    epochColumnForTimeScale,
    narrowAggregationX,
    narrowBigIntColumnRelative,
    nextPowerOf2,
    simpleMemorize2,
} from 'ag-charts-core';

import type { ChartAxis } from '../../chartAxis';
import type { DataModel } from '../../data/dataModel';
import type { ProcessedData, ScopeProvider } from '../../data/dataModelTypes';
import { processedDataIsAnimatable } from '../../data/processors';
import type { AggregationManager } from '../aggregationManager';
import { type XColumnKind, resolveXColumn } from './lineAreaSeriesUtil';

const MAX_POINTS = 10;

export interface LineAreaAggregationFilter {
    maxRange: number;
    indices: Uint32Array;
    indexData: Uint32Array;
    valueData: Float64Array;
    stale?: boolean;
}

interface AggregationNeedsValueOf {
    xNeedsValueOf: boolean;
    yNeedsValueOf: boolean;
}

export interface LineAreaAggregationOptions<TFilter> extends AggregationNeedsValueOf {
    /** Filters of an earlier pass, whose arrays are reused where the sizes match. */
    existingFilters?: TFilter[];
    /** Computes only the level fitting this pixel range, rather than every level. */
    targetRange?: number;
}

export interface PartialAggregation<TFilter> {
    immediate: TFilter[];
    computeRemaining: () => TFilter[];
}

/** Builds one level's filter from the finer level's `candidates`, or from every datum when there is none. */
type BuildAggregationLevel<TFilter> = (
    xValues: any[],
    d0: number,
    d1: number,
    xNeedsValueOf: boolean,
    maxRange: number,
    indexData: Uint32Array,
    valueData: Float64Array,
    candidates: Uint32Array | undefined,
    existingFilter: TFilter | undefined
) => TFilter;

type ComputeAggregation<TFilter> = (
    domain: [number, number],
    xValues: any[],
    yValues: any[],
    options: LineAreaAggregationOptions<TFilter>
) => TFilter[] | undefined;

type AggregationSource = [
    scale: ScaleType,
    dataModel: DataModel<any, any, any>,
    processedData: ProcessedData<any>,
    yKey: string,
    series: ScopeProvider,
];
export type AggregationArgs<TFilter> = [...AggregationSource, existingFilters?: TFilter[]];
export type PartialAggregationArgs<TFilter> = [...AggregationSource, targetRange: number, existingFilters?: TFilter[]];

/** Whether the datum is one of its bucket's X or Y extremes. */
export function isAggregationExtreme(
    xValues: any[],
    d0: number,
    d1: number,
    indexData: Uint32Array,
    maxRange: number,
    datumIndex: number,
    xNeedsValueOf: boolean
): boolean {
    const xValue = xValues[datumIndex];
    if (xValue === undefined) return false;

    const aggIndex = aggregationBucket(xValues, d0, d1, maxRange, datumIndex, xNeedsValueOf);
    return (
        datumIndex === indexData[aggIndex + AGGREGATION_INDEX_X_MIN] ||
        datumIndex === indexData[aggIndex + AGGREGATION_INDEX_X_MAX] ||
        datumIndex === indexData[aggIndex + AGGREGATION_INDEX_Y_MIN] ||
        datumIndex === indexData[aggIndex + AGGREGATION_INDEX_Y_MAX]
    );
}

export function aggregationBucket(
    xValues: any[],
    d0: number,
    d1: number,
    maxRange: number,
    datumIndex: number,
    xNeedsValueOf: boolean
): number {
    const xRatio = Number.isFinite(d0)
        ? aggregationXRatioForXValue(xValues[datumIndex], d0, d1, xNeedsValueOf)
        : aggregationXRatioForDatumIndex(datumIndex, xValues.length);
    return aggregationIndexForXRatio(xRatio, maxRange);
}

/** Computes the levels from coarse to fine, or `undefined` when there are too few datums to aggregate. */
export function computeAggregationLevels<TFilter extends LineAreaAggregationFilter>(
    buildLevel: BuildAggregationLevel<TFilter>,
    [d0, d1]: [number, number],
    xValues: any[],
    yValues: any[],
    { xNeedsValueOf, yNeedsValueOf, existingFilters, targetRange }: LineAreaAggregationOptions<TFilter>
): TFilter[] | undefined {
    if (xValues.length < AGGREGATION_THRESHOLD) return;

    let maxRange = aggregationRangeFittingPoints(xValues, d0, d1, { xNeedsValueOf });
    if (targetRange != null) {
        maxRange = Math.min(maxRange, nextPowerOf2(Math.max(targetRange, AGGREGATION_MIN_RANGE)));
    }

    let existing = existingFilters?.find((f) => f.maxRange === maxRange);
    let { indexData, valueData } = createAggregationIndices(xValues, yValues, yValues, d0, d1, maxRange, {
        xNeedsValueOf,
        yNeedsValueOf,
        reuseIndexData: existing?.indexData,
        reuseValueData: existing?.valueData,
    });

    let level = buildLevel(xValues, d0, d1, xNeedsValueOf, maxRange, indexData, valueData, undefined, existing);
    const filters = [level];
    if (targetRange != null) return filters;

    while (level.indices.length > MAX_POINTS && maxRange > AGGREGATION_MIN_RANGE) {
        const nextMaxRange = Math.trunc(maxRange / 2);
        existing = existingFilters?.find((f) => f.maxRange === nextMaxRange);

        ({ maxRange, indexData, valueData } = compactAggregationIndices(indexData, valueData, maxRange, {
            reuseIndexData: existing?.indexData,
            reuseValueData: existing?.valueData,
        }));

        level = buildLevel(xValues, d0, d1, xNeedsValueOf, maxRange, indexData, valueData, level.indices, existing);
        filters.push(level);
    }

    return filters.reverse();
}

const memoizedCompute = simpleMemorize2(
    <TFilter>(
        compute: ComputeAggregation<TFilter>,
        xValues: any[],
        yValues: any[],
        d0: number,
        d1: number,
        xNeedsValueOf: boolean,
        yNeedsValueOf: boolean
    ) => compute([d0, d1], xValues, yValues, { xNeedsValueOf, yNeedsValueOf })
);

function resolveAggregationInput(
    xKind: XColumnKind,
    ...[scale, dataModel, processedData, yKey, series]: AggregationSource
) {
    const rawXValues = resolveXColumn(series, xKind, dataModel, processedData);
    const rawYValues = dataModel.resolveColumnById(series, yKey, processedData, 'mixed-numeric');
    const domainInput = dataModel.getDomain(series, 'xValue', xKind, processedData);

    const rawXNeedsValueOf = dataModel.resolveColumnNeedsValueOf(series, 'xValue', processedData);
    const yNeedsValueOf = dataModel.resolveColumnNeedsValueOf(series, yKey, processedData);

    const { values: epochXValues, needsValueOf: xNeedsValueOf } = epochColumnForTimeScale(
        scale,
        rawXValues,
        rawXNeedsValueOf
    );
    // Subtract the bigint domain-min from x and [d0,d1] together so a high-magnitude narrow-range x keeps full
    // bucketing precision; falls back to an absolute narrow + aggregationDomain for non-bigint columns.
    const { xValues, domain } = narrowAggregationX(scale, epochXValues, domainInput);
    const yValues = yNeedsValueOf ? rawYValues : narrowBigIntColumnRelative(rawYValues);
    return { domain, xValues, yValues, xNeedsValueOf, yNeedsValueOf };
}

/** Aggregates the series' columns to every level; `xKind` is how its data model stores the x values. */
export function aggregateFromDataModel<TFilter>(
    compute: ComputeAggregation<TFilter>,
    xKind: XColumnKind,
    ...[scale, dataModel, processedData, yKey, series, existingFilters]: AggregationArgs<TFilter>
): TFilter[] | undefined {
    const { domain, xValues, yValues, xNeedsValueOf, yNeedsValueOf } = resolveAggregationInput(
        xKind,
        scale,
        dataModel,
        processedData,
        yKey,
        series
    );
    // Existing filters bypass the memo, so that their arrays can be reused.
    if (existingFilters) {
        return compute(domain, xValues, yValues, { xNeedsValueOf, yNeedsValueOf, existingFilters });
    }
    return memoizedCompute(compute, xValues, yValues, domain[0], domain[1], xNeedsValueOf, yNeedsValueOf);
}

/** As {@link aggregateFromDataModel}, computing the level for `targetRange` and deferring the others. */
export function aggregateFromDataModelPartial<TFilter extends LineAreaAggregationFilter>(
    compute: ComputeAggregation<TFilter>,
    xKind: XColumnKind,
    ...[scale, dataModel, processedData, yKey, series, targetRange, existingFilters]: PartialAggregationArgs<TFilter>
): PartialAggregation<TFilter> | undefined {
    const { domain, xValues, yValues, xNeedsValueOf, yNeedsValueOf } = resolveAggregationInput(
        xKind,
        scale,
        dataModel,
        processedData,
        yKey,
        series
    );
    const options = { xNeedsValueOf, yNeedsValueOf, existingFilters };
    const immediate = compute(domain, xValues, yValues, { ...options, targetRange });
    if (immediate == null) return;

    const [{ maxRange }] = immediate;
    const computeRemaining = () =>
        compute(domain, xValues, yValues, options)?.filter((level) => level.maxRange !== maxRange) ?? [];
    return { immediate, computeRemaining };
}

/** Aggregates a series' processed data into its `manager`, unless the data is small enough to animate. */
export function aggregateSeriesData<TFilter extends LineAreaAggregationFilter>(
    series: ScopeProvider & { readonly type: string },
    manager: AggregationManager<TFilter>,
    aggregate: (...args: AggregationArgs<TFilter>) => TFilter[] | undefined,
    aggregatePartial: (...args: PartialAggregationArgs<TFilter>) => PartialAggregation<TFilter> | undefined,
    xAxis: ChartAxis | undefined,
    dataModel: DataModel<any, any>,
    processedData: ProcessedData<any>,
    yKey: string
): void {
    if (xAxis == null || processedDataIsAnimatable(processedData)) return;

    const { type, range } = xAxis.scale;
    const targetRange = Math.abs(range[1] - range[0]);

    const filters = manager.aggregate({
        computePartial: (existing) =>
            aggregatePartial(type, dataModel, processedData, yKey, series, targetRange, existing),
        computeFull: (existing) => aggregate(type, dataModel, processedData, yKey, series, existing),
        targetRange,
    });

    if (filters && filters.length > 0) {
        DebugMetrics.record(
            `${series.type}:aggregation`,
            filters.map((f) => f.maxRange)
        );
    }
}
