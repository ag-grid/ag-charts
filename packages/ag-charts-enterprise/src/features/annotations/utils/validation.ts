import { ContinuousScale } from 'ag-charts-core';

import type { AnnotationAxisContext, AnnotationContext, DataPoint } from '../annotationTypes';
import { type CoordinateType, getGroupingValue, isSeriesAreaPosition } from './scale';

const DEFAULT_VALIDATE_OPTIONS: { overflowContinuous: boolean } = { overflowContinuous: false };

export function validateDatumPoint(
    context: AnnotationContext,
    point: DataPoint,
    options: { overflowContinuous: boolean } = DEFAULT_VALIDATE_OPTIONS,
    warningPrefix?: string
) {
    if (point.x == null || point.y == null) {
        if (warningPrefix != null) {
            context.logger.warnOnce(`${warningPrefix}requires both an [x] and [y] property, ignoring.`);
        }
        return false;
    }

    const { xAxis, yAxis } = context;

    // Explicitly test the scales because ordinal time axes report as continuous
    const continuousX = options.overflowContinuous && ContinuousScale.is(xAxis.scale);
    const continuousY = options.overflowContinuous && ContinuousScale.is(yAxis.scale);
    const validX = continuousX || validateDatumPointDirection(point.x, xAxis);
    const validY = continuousY || validateDatumPointDirection(point.y, yAxis);

    if (validX && validY) return true;

    if (warningPrefix != null) {
        let text = 'x & y domains';
        if (validX) text = 'y domain';
        if (validY) text = 'x domain';
        const xValue = formatCoordinate(point.x);
        const yValue = formatCoordinate(point.y);
        context.logger.warnOnce(`${warningPrefix}is outside the ${text}, ignoring. - x: [${xValue}], y: ${yValue}]`);
    }

    return false;
}

function formatCoordinate(d: CoordinateType) {
    return isSeriesAreaPosition(d) ? JSON.stringify(d) : getGroupingValue(d);
}

function validateDatumPointDirection(d: CoordinateType, context: AnnotationAxisContext) {
    if (isSeriesAreaPosition(d)) return true;
    const { domain } = context.scale;
    const value = getGroupingValue(d);
    if (domain != null && value != null && context.continuous) {
        return value >= domain[0] && value <= domain.at(-1);
    }
    return true;
}
