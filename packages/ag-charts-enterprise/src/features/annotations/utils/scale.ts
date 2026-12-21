import { isDate, isNumericValue, isPlainObject, isString } from 'ag-charts-core';
import type { AgNumericValue } from 'ag-charts-types';

type ValueType = AgNumericValue | string | Date;
type GroupingValueType = { value: ValueType | undefined; groupPercentage: number };
export type PointType = ValueType | GroupingValueType;
export interface SeriesAreaPositionType {
    ratio?: number;
    offset?: number;
}
export type CoordinateType = PointType | SeriesAreaPositionType;

export function isSeriesAreaPosition(d: CoordinateType | undefined): d is SeriesAreaPositionType {
    return isPlainObject(d) && !('value' in d);
}

export function getGrouping(d: PointType | undefined): GroupingValueType {
    // isNumericValue: a raw bigint coordinate must take the scalar branch, not fall through
    // to be misread as a grouping object.
    if (isNumericValue(d) || isString(d) || isDate(d)) {
        return { value: d, groupPercentage: 0 };
    }
    return d ?? { value: undefined, groupPercentage: 0 };
}

export function getGroupingValue(d: PointType | undefined): ValueType | undefined {
    return getGrouping(d)?.value;
}
