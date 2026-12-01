import { describeExtremesAggregationEntryPoint } from '../../test/aggregationSharedTests';
import { aggregateOhlcDataFromDataModel } from './ohlcAggregation';

describeExtremesAggregationEntryPoint('aggregateOhlcDataFromDataModel', {
    aggregate: aggregateOhlcDataFromDataModel,
    highColumnId: 'highValue',
    lowColumnId: 'lowValue',
});
