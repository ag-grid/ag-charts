import { describeExtremesAggregationEntryPoint } from '../../test/aggregationSharedTests';
import { aggregateRangeBarDataFromDataModel } from './rangeBarAggregation';

describeExtremesAggregationEntryPoint('aggregateRangeBarDataFromDataModel', {
    aggregate: aggregateRangeBarDataFromDataModel,
    highColumnId: 'yHighValue',
    lowColumnId: 'yLowValue',
});
