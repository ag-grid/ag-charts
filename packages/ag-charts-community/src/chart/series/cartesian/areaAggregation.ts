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

export interface AreaSeriesDataAggregationFilter extends LineAreaAggregationFilter {
    /** Where each bucket starts in `indices`, plus the last index, so that the fill closes per bucket. */
    metaIndices: Uint32Array;
}

/** Two passes, counting then filling, so that the indices fit their TypedArrays exactly. */
function buildAreaLevel(
    xValues: any[],
    d0: number,
    d1: number,
    xNeedsValueOf: boolean,
    maxRange: number,
    indexData: Uint32Array,
    valueData: Float64Array,
    candidates: Uint32Array | undefined,
    existingFilter: AreaSeriesDataAggregationFilter | undefined
): AreaSeriesDataAggregationFilter {
    // OPTIMIZATION: indexed loops, as `for...of` over a TypedArray allocates an iterator result per element until optimised.
    const length = candidates?.length ?? xValues.length;
    let indicesCount = 0;
    let metaIndicesCount = 0;
    let currentGroup = -1;
    for (let i = 0; i < length; i++) {
        const datumIndex = candidates === undefined ? i : candidates[i];
        if (!isAggregationExtreme(xValues, d0, d1, indexData, maxRange, datumIndex, xNeedsValueOf)) continue;
        const group = aggregationBucket(xValues, d0, d1, maxRange, datumIndex, xNeedsValueOf);

        indicesCount++;
        if (group !== currentGroup) {
            metaIndicesCount++;
            currentGroup = group;
        }
    }
    metaIndicesCount++; // For the final closing index

    const indices =
        existingFilter?.indices.length === indicesCount ? existingFilter.indices : new Uint32Array(indicesCount);
    const metaIndices =
        existingFilter?.metaIndices.length === metaIndicesCount
            ? existingFilter.metaIndices
            : new Uint32Array(metaIndicesCount);

    let indicesIdx = 0;
    let metaIndicesIdx = 0;
    currentGroup = -1;
    for (let i = 0; i < length; i++) {
        const datumIndex = candidates === undefined ? i : candidates[i];
        if (!isAggregationExtreme(xValues, d0, d1, indexData, maxRange, datumIndex, xNeedsValueOf)) continue;
        const group = aggregationBucket(xValues, d0, d1, maxRange, datumIndex, xNeedsValueOf);

        if (group !== currentGroup) {
            metaIndices[metaIndicesIdx++] = indicesIdx;
            currentGroup = group;
        }
        indices[indicesIdx++] = datumIndex;
    }
    metaIndices[metaIndicesIdx] = indicesCount - 1;

    return { maxRange, metaIndices, indices, indexData, valueData };
}

/** Computes the levels of an area, each keeping the datums that are an extreme of their bucket. */
export function computeAreaAggregation(
    domain: [number, number],
    xValues: any[],
    yValues: any[],
    options: LineAreaAggregationOptions<AreaSeriesDataAggregationFilter>
): AreaSeriesDataAggregationFilter[] | undefined {
    return computeAggregationLevels(buildAreaLevel, domain, xValues, yValues, options);
}

export function aggregateAreaDataFromDataModel(...args: AggregationArgs<AreaSeriesDataAggregationFilter>) {
    return aggregateFromDataModel(computeAreaAggregation, 'key', ...args);
}

export function aggregateAreaDataFromDataModelPartial(
    ...args: PartialAggregationArgs<AreaSeriesDataAggregationFilter>
) {
    return aggregateFromDataModelPartial(computeAreaAggregation, 'key', ...args);
}
