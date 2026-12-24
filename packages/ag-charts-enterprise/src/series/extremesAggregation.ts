import { _ModuleSupport } from 'ag-charts-community';
import type { ExtremesAggregationFilter, ScaleType } from 'ag-charts-core';
import {
    DebugMetrics,
    computeExtremesAggregation,
    computeExtremesAggregationPartial,
    epochColumnForTimeScale,
    narrowAggregationX,
    narrowBigIntColumnRelative,
    simpleMemorize2,
} from 'ag-charts-core';
import type { AgNumericValue } from 'ag-charts-types';

const { processedDataIsAnimatable } = _ModuleSupport;

type AggregatedSeries = _ModuleSupport.ScopeProvider & { readonly type: string };

// Keyed by series type because the result's arrays are reused in place, so types must not share them.
const memoizedComputeExtremesAggregation = simpleMemorize2(
    (
        _seriesType: string,
        xValues: any[],
        highValues: any[],
        lowValues: any[],
        d0: number,
        d1: number,
        smallestKeyInterval: AgNumericValue | undefined,
        xNeedsValueOf: boolean,
        yNeedsValueOf: boolean
    ) =>
        computeExtremesAggregation([d0, d1], xValues, highValues, lowValues, {
            smallestKeyInterval,
            xNeedsValueOf,
            yNeedsValueOf,
        })
);

function resolveAggregationInput(
    scale: ScaleType,
    series: AggregatedSeries,
    dataModel: _ModuleSupport.DataModel<any, any, any>,
    processedData: _ModuleSupport.ProcessedData<any>,
    highId: string,
    lowId: string
) {
    const rawXValues = dataModel.resolveKeysById(series, 'xValue', processedData);
    const rawHighValues = dataModel.resolveColumnById(series, highId, processedData, 'mixed-numeric');
    const rawLowValues = dataModel.resolveColumnById(series, lowId, processedData, 'mixed-numeric');
    const domainInput = dataModel.getDomain(series, 'xValue', 'key', processedData);

    const rawXNeedsValueOf = dataModel.resolveColumnNeedsValueOf(series, 'xValue', processedData);
    const yNeedsValueOf =
        dataModel.resolveColumnNeedsValueOf(series, highId, processedData) ??
        dataModel.resolveColumnNeedsValueOf(series, lowId, processedData);

    const { values: epochXValues, needsValueOf: xNeedsValueOf } = epochColumnForTimeScale(
        scale,
        rawXValues,
        rawXNeedsValueOf
    );
    // Narrowing x and its domain together keeps full bucketing precision for a high-magnitude bigint x.
    const { xValues, domain } = narrowAggregationX(scale, epochXValues, domainInput);
    return {
        domain,
        xValues,
        highValues: yNeedsValueOf ? rawHighValues : narrowBigIntColumnRelative(rawHighValues),
        lowValues: yNeedsValueOf ? rawLowValues : narrowBigIntColumnRelative(rawLowValues),
        smallestKeyInterval: processedData.reduced?.smallestKeyInterval,
        xNeedsValueOf,
        yNeedsValueOf,
    };
}

/** Refreshes `manager` with the levels for the high and low columns, or clears it when every datum is drawn. */
export function aggregateSeriesExtremes(
    series: AggregatedSeries,
    manager: _ModuleSupport.AggregationManager<ExtremesAggregationFilter>,
    xAxis: _ModuleSupport.ChartAxis | undefined,
    dataModel: _ModuleSupport.DataModel<any, any, any>,
    processedData: _ModuleSupport.ProcessedData<any>,
    highId: string,
    lowId: string
): void {
    manager.markStale(processedData.input.count);
    if (xAxis == null || processedData.type !== 'ungrouped' || processedDataIsAnimatable(processedData)) return;

    const { type, range } = xAxis.scale;
    const targetRange = Math.abs(range[1] - range[0]);
    const { domain, xValues, highValues, lowValues, ...options } = resolveAggregationInput(
        type,
        series,
        dataModel,
        processedData,
        highId,
        lowId
    );

    const filters = manager.aggregate({
        computePartial: (existingFilters) =>
            computeExtremesAggregationPartial(domain, xValues, highValues, lowValues, {
                ...options,
                targetRange,
                existingFilters,
            }),
        computeFull: (existingFilters) =>
            existingFilters
                ? computeExtremesAggregation(domain, xValues, highValues, lowValues, { ...options, existingFilters })
                : memoizedComputeExtremesAggregation(
                      series.type,
                      xValues,
                      highValues,
                      lowValues,
                      domain[0],
                      domain[1],
                      options.smallestKeyInterval,
                      options.xNeedsValueOf,
                      options.yNeedsValueOf
                  ),
        targetRange,
    });

    if (filters && filters.length > 0) {
        DebugMetrics.record(
            `${series.type}:aggregation`,
            filters.map((f) => f.maxRange)
        );
    }
}
