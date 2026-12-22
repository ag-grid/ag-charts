import { ChartAxisDirection, type Point } from 'ag-charts-core';

import type { AnnotationAxisContext, AnnotationContext, DataPoint } from '../annotationTypes';
import {
    type CoordinateType,
    type PointType,
    type SeriesAreaPositionType,
    getGrouping,
    getGroupingValue,
    isSeriesAreaPosition,
} from './scale';

type PositionContext = Pick<AnnotationAxisContext, 'direction' | 'seriesAreaSize'>;
type ValueContext = Pick<AnnotationAxisContext, 'scale' | 'continuous' | 'scaleInvert'>;

export function convertLine(datum: { start: DataPoint; end: DataPoint } | undefined, context: AnnotationContext) {
    if (datum?.start == null || datum.end == null) return;

    const start = convertPoint(datum.start, context);
    const end = convertPoint(datum.end, context);

    if (start == null || end == null) return;

    return { x1: start.x, y1: start.y, x2: end.x, y2: end.y };
}

export function convertPoint(point: DataPoint, context: AnnotationContext) {
    const x = convert(point.x, context.xAxis);
    const y = convert(point.y, context.yAxis);

    return { x, y };
}

/** Selection-axis points in series area pixels, without unset points or anchored axes. */
export function convertSelectionPoints(points: DataPoint[], context: AnnotationContext): Array<Partial<Point>> {
    return points
        .filter((point) => point.x != null && point.y != null)
        .map((point) => ({
            x: isSeriesAreaPosition(point.x) ? undefined : convert(point.x, context.xAxis),
            y: isSeriesAreaPosition(point.y) ? undefined : convert(point.y, context.yAxis),
        }));
}

export function convert(
    p: CoordinateType | undefined,
    context: Pick<AnnotationAxisContext, 'scale' | 'snapToGroup'> & PositionContext
): number {
    if (isSeriesAreaPosition(p)) return convertPosition(p, context);
    return convertValue(p, context);
}

export function convertValue(p: PointType | undefined, context: Pick<AnnotationAxisContext, 'scale' | 'snapToGroup'>) {
    if (p == null) return 0;

    const { value, groupPercentage } = getGrouping(p);

    const { scale, snapToGroup } = context;
    const width = scale.bandwidth === 0 ? (scale.step ?? 0) : (scale.bandwidth ?? 0);

    // For band scales, groupPercentage represents the position within the band
    // 0 = start of band, 0.5 = center, 1 = end of band
    // Values outside 0-1 extend beyond the band boundaries
    const offset = snapToGroup ? width / 2 : width * groupPercentage;
    return scale.convert(value) + offset;
}

const SERIES_AREA_RATIOS: DataPoint = { x: { ratio: 0 }, y: { ratio: 0 } };

/** The ratios of the series area at which the point falls, on each axis. */
export function toSeriesAreaRatios(point: DataPoint, context: AnnotationContext) {
    return invertCoords(convertPoint(point, context), context, SERIES_AREA_RATIOS);
}

/** The axis values at the coordinates, or for each axis anchored in `like`, the same kind of series area position. */
export function invertCoords(coords: Point, context: AnnotationContext): { x: PointType; y: PointType };
export function invertCoords(
    coords: Point,
    context: AnnotationContext,
    like: DataPoint | undefined
): Required<DataPoint>;
export function invertCoords(coords: Point, context: AnnotationContext, like?: DataPoint) {
    const x = invertCoordinate(coords.x, context.xAxis, like?.x);
    const y = invertCoordinate(coords.y, context.yAxis, like?.y);

    return { x, y };
}

function invertCoordinate(n: number, context: AnnotationAxisContext, like: CoordinateType | undefined) {
    return isSeriesAreaPosition(like) ? invertPosition(n, like, context) : invert(n, context);
}

/** The axis value at a coordinate, whichever kind it is. */
export function resolveValue(p: CoordinateType | undefined, context: AnnotationAxisContext) {
    if (!isSeriesAreaPosition(p)) return getGroupingValue(p);
    return getGroupingValue(invert(convertPosition(p, context), context));
}

function convertPosition({ ratio = 0, offset = 0 }: SeriesAreaPositionType, context: PositionContext) {
    const { direction, seriesAreaSize } = context;
    const distance = ratio * seriesAreaSize + offset;
    return direction === ChartAxisDirection.X ? distance : seriesAreaSize - distance;
}

function invertPosition(n: number, like: SeriesAreaPositionType, context: PositionContext): SeriesAreaPositionType {
    const { direction, seriesAreaSize } = context;
    const distance = direction === ChartAxisDirection.X ? n : seriesAreaSize - n;
    if (like.ratio == null) return { offset: distance };
    if (like.offset == null) return { ratio: seriesAreaSize === 0 ? 0 : distance / seriesAreaSize };
    return { ratio: like.ratio, offset: distance - like.ratio * seriesAreaSize };
}

export function invert(n: number, context: ValueContext): PointType {
    const { scale } = context;
    if (context.continuous && scale.step == null) {
        return context.scaleInvert(n);
    }

    const value = context.scaleInvert(n);
    const width = scale.bandwidth === 0 ? scale.step : (scale.bandwidth ?? 0);
    const bandStart = scale.convert(value);
    const bandEnd = bandStart + width;
    const groupPercentage = bandStart === bandEnd ? 0 : (n - bandStart) / (bandEnd - bandStart);

    return { value, groupPercentage };
}
