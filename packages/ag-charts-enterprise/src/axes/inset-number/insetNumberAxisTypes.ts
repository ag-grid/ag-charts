import type { NormalisedNumberAxisOptions } from 'ag-charts-core';
import type {
    AgBaseCartesianAxisOptions,
    AgCartesianAxisLabelOptions,
    AgCartesianCrossLineOptions,
    AgContinuousAxisOptions,
    AgCrosshairLabel,
    AgNumericValue,
    ContextDefault,
    Ratio,
} from 'ag-charts-types';

/** Options of the `inset-number` axis, a number axis drawn along part of the series area; kept out of the public types. */
export interface InsetNumberAxisOptions<TContext = ContextDefault>
    extends
        Omit<
            AgBaseCartesianAxisOptions<
                AgCartesianAxisLabelOptions<TContext>,
                AgCrosshairLabel<string, TContext>,
                TContext
            >,
            'interval'
        >,
        AgContinuousAxisOptions<AgNumericValue, AgNumericValue> {
    type: 'inset-number';
    crossLines?: AgCartesianCrossLineOptions<AgNumericValue, TContext>[];
    /** The length of the axis, as a ratio of the series area, starting from the end where its minimum value sits. */
    lengthRatio: Ratio;
}

export type NormalisedInsetNumberAxisOptions<TContext = ContextDefault> = Omit<
    NormalisedNumberAxisOptions<TContext>,
    'type' | 'tickSize'
> & { type: 'inset-number'; lengthRatio: number };
