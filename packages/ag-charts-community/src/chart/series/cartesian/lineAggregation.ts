import {
    type AggregationArgs,
    type LineAreaAggregationFilter,
    type LineAreaAggregationOptions,
    type PartialAggregationArgs,
    aggregateFromDataModel,
    aggregateFromDataModelPartial,
    computeAggregationLevels,
    isAggregationExtreme,
} from './lineAreaAggregation';

export type LineSeriesDataAggregationFilter = LineAreaAggregationFilter;

// OPTIMIZATION: two passes, counting then filling, fit the TypedArray exactly. The full scan and the narrowing of a finer
// level are separate indexed loops, as sharing one slows the scan, and `for...of` over a TypedArray allocates per element.
function scanIndices(
    xValues: any[],
    d0: number,
    d1: number,
    xNeedsValueOf: boolean,
    maxRange: number,
    indexData: Uint32Array,
    reuse: Uint32Array | undefined
): Uint32Array {
    const { length } = xValues;
    let count = 0;
    for (let datumIndex = 0; datumIndex < length; datumIndex++) {
        if (isAggregationExtreme(xValues, d0, d1, indexData, maxRange, datumIndex, xNeedsValueOf)) count++;
    }

    const indices = reuse?.length === count ? reuse : new Uint32Array(count);
    let idx = 0;
    for (let datumIndex = 0; datumIndex < length; datumIndex++) {
        if (isAggregationExtreme(xValues, d0, d1, indexData, maxRange, datumIndex, xNeedsValueOf)) {
            indices[idx++] = datumIndex;
        }
    }
    return indices;
}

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
            ? scanIndices(xValues, d0, d1, xNeedsValueOf, maxRange, indexData, reuse)
            : narrowIndices(candidates, xValues, d0, d1, xNeedsValueOf, maxRange, indexData, reuse);
    return { maxRange, indices, indexData, valueData };
}

/** Computes the levels of a line, each keeping the datums that are an extreme of their bucket. */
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
