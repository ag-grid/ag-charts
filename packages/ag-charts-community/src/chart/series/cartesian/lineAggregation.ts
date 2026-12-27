import {
    AGGREGATION_INDEX_UNSET,
    AGGREGATION_INDEX_X_MIN,
    AGGREGATION_INDEX_Y_MAX,
    AGGREGATION_SPAN,
} from 'ag-charts-core';

import {
    type AggregationArgs,
    type LineAreaAggregationFilter,
    type LineAreaAggregationOptions,
    type PartialAggregationArgs,
    aggregateFromDataModel,
    aggregateFromDataModelPartial,
    aggregationBucket,
    computeAggregationLevels,
    isAggregationExtreme,
} from './lineAreaAggregation';

export type LineSeriesDataAggregationFilter = LineAreaAggregationFilter;

// The first and last x, and the lowest and highest y.
const STORED_ROWS_PER_BUCKET = 4;

/** The smallest row above `after` among the four that a bucket stores, or `AGGREGATION_INDEX_UNSET` when there is none. */
function nextStoredRow(indexData: Uint32Array, bucket: number, after: number): number {
    let next = AGGREGATION_INDEX_UNSET;
    for (let slot = AGGREGATION_INDEX_X_MIN; slot <= AGGREGATION_INDEX_Y_MAX; slot++) {
        const datumIndex = indexData[bucket + slot];
        if (datumIndex > after && datumIndex < next) next = datumIndex;
    }
    return next;
}

/**
 * Lists every datum that is an {@link isAggregationExtreme}, by reading the rows stored in the buckets rather than
 * testing every datum. Rounding can store a datum in a neighbour of its own bucket, and only its own bucket counts.
 */
function listStoredIndices(
    xValues: any[],
    d0: number,
    d1: number,
    xNeedsValueOf: boolean,
    maxRange: number,
    indexData: Uint32Array,
    reuse: Uint32Array | undefined
): Uint32Array {
    // Sized for the most rows there can be, and dropped on return, as only the level's own `indices` are kept.
    const listed = new Uint32Array(Math.min(maxRange * STORED_ROWS_PER_BUCKET, xValues.length));
    const end = maxRange * AGGREGATION_SPAN;
    let count = 0;
    let previous = -1;
    let ascending = true;
    for (let bucket = 0; bucket < end; bucket += AGGREGATION_SPAN) {
        let datumIndex = nextStoredRow(indexData, bucket, -1);
        while (datumIndex !== AGGREGATION_INDEX_UNSET) {
            if (aggregationBucket(xValues, d0, d1, maxRange, datumIndex, xNeedsValueOf) === bucket) {
                ascending &&= datumIndex > previous;
                previous = datumIndex;
                listed[count++] = datumIndex;
            }
            datumIndex = nextStoredRow(indexData, bucket, datumIndex);
        }
    }

    const used = listed.subarray(0, count);
    if (!ascending) used.sort();
    if (reuse?.length !== count) return used.slice();
    reuse.set(used);
    return reuse;
}

// OPTIMIZATION: `for...of` over a TypedArray allocates per element until optimised.
function narrowIndices(
    candidates: Uint32Array,
    xValues: any[],
    d0: number,
    d1: number,
    xNeedsValueOf: boolean,
    maxRange: number,
    indexData: Uint32Array,
    reuse: Uint32Array | undefined
): Uint32Array {
    const { length } = candidates;
    let count = 0;
    for (let i = 0; i < length; i++) {
        if (isAggregationExtreme(xValues, d0, d1, indexData, maxRange, candidates[i], xNeedsValueOf)) count++;
    }

    const indices = reuse?.length === count ? reuse : new Uint32Array(count);
    let idx = 0;
    for (let i = 0; i < length; i++) {
        const datumIndex = candidates[i];
        if (isAggregationExtreme(xValues, d0, d1, indexData, maxRange, datumIndex, xNeedsValueOf)) {
            indices[idx++] = datumIndex;
        }
    }
    return indices;
}

function buildLineLevel(
    xValues: any[],
    d0: number,
    d1: number,
    xNeedsValueOf: boolean,
    maxRange: number,
    indexData: Uint32Array,
    valueData: Float64Array,
    candidates: Uint32Array | undefined,
    existingFilter: LineSeriesDataAggregationFilter | undefined
): LineSeriesDataAggregationFilter {
    const reuse = existingFilter?.indices;
    const indices =
        candidates === undefined
            ? listStoredIndices(xValues, d0, d1, xNeedsValueOf, maxRange, indexData, reuse)
            : narrowIndices(candidates, xValues, d0, d1, xNeedsValueOf, maxRange, indexData, reuse);
    return { maxRange, indices, indexData, valueData };
}

export function computeLineAggregation(
    domain: [number, number],
    xValues: any[],
    yValues: any[],
    options: LineAreaAggregationOptions<LineSeriesDataAggregationFilter>
): LineSeriesDataAggregationFilter[] | undefined {
    return computeAggregationLevels(buildLineLevel, domain, xValues, yValues, options);
}

export function aggregateLineDataFromDataModel(...args: AggregationArgs<LineSeriesDataAggregationFilter>) {
    return aggregateFromDataModel(computeLineAggregation, 'value', ...args);
}

export function aggregateLineDataFromDataModelPartial(
    ...args: PartialAggregationArgs<LineSeriesDataAggregationFilter>
) {
    return aggregateFromDataModelPartial(computeLineAggregation, 'value', ...args);
}
