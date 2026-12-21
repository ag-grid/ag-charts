import type { Point } from '../types/scene';
import { solveBezier, splitBezier2D } from './bezier';

export interface LinearSpan {
    type: 'linear';
    moveTo: boolean;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}

export interface CubicSpan {
    type: 'cubic';
    moveTo: boolean;
    cp0x: number;
    cp0y: number;
    cp1x: number;
    cp1y: number;
    cp2x: number;
    cp2y: number;
    cp3x: number;
    cp3y: number;
}

export interface StepSpan {
    type: 'step';
    moveTo: boolean;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    stepX: number;
}

export interface MultiLineSpan {
    type: 'multi-line';
    moveTo: boolean;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    midPoints: Point[];
}

export type Span = LinearSpan | CubicSpan | StepSpan | MultiLineSpan;

export function spanRange(span: Span): [Point, Point] {
    switch (span.type) {
        case 'linear':
        case 'step':
        case 'multi-line':
            return [
                { x: span.x0, y: span.y0 },
                { x: span.x1, y: span.y1 },
            ];
        case 'cubic':
            return [
                { x: span.cp0x, y: span.cp0y },
                { x: span.cp3x, y: span.cp3y },
            ];
    }
}

export function collapseSpanToPoint(span: Span, point: Point): Span {
    const { x, y } = point;
    switch (span.type) {
        case 'linear':
            return {
                type: 'linear',
                moveTo: span.moveTo,
                x0: x,
                y0: y,
                x1: x,
                y1: y,
            };
        case 'step':
            return {
                type: 'step',
                moveTo: span.moveTo,
                x0: x,
                y0: y,
                x1: x,
                y1: y,
                stepX: x,
            };
        case 'cubic':
            return {
                type: 'cubic',
                moveTo: span.moveTo,
                cp0x: x,
                cp0y: y,
                cp1x: x,
                cp1y: y,
                cp2x: x,
                cp2y: y,
                cp3x: x,
                cp3y: y,
            };
        case 'multi-line':
            return {
                type: 'multi-line',
                moveTo: span.moveTo,
                x0: x,
                y0: y,
                x1: x,
                y1: y,
                midPoints: span.midPoints.map(() => ({ x, y })),
            };
    }
}

export function rescaleSpan(span: Span, nextStart: Point, nextEnd: Point): Span {
    const [prevStart, prevEnd] = spanRange(span);
    const widthScale = prevEnd.x === prevStart.x ? 0 : (nextEnd.x - nextStart.x) / (prevEnd.x - prevStart.x);
    const heightScale = prevEnd.y === prevStart.y ? 0 : (nextEnd.y - nextStart.y) / (prevEnd.y - prevStart.y);

    switch (span.type) {
        case 'linear':
            return {
                type: 'linear',
                moveTo: span.moveTo,
                x0: nextStart.x,
                y0: nextStart.y,
                x1: nextEnd.x,
                y1: nextEnd.y,
            };
        case 'cubic':
            return {
                type: 'cubic',
                moveTo: span.moveTo,
                cp0x: nextStart.x,
                cp0y: nextStart.y,
                cp1x: nextEnd.x - (span.cp2x - prevStart.x) * widthScale,
                cp1y: nextEnd.y - (span.cp2y - prevStart.y) * heightScale,
                cp2x: nextEnd.x - (span.cp1x - prevStart.x) * widthScale,
                cp2y: nextEnd.y - (span.cp1y - prevStart.y) * heightScale,
                cp3x: nextEnd.x,
                cp3y: nextEnd.y,
            };
        case 'step':
            return {
                type: 'step',
                moveTo: span.moveTo,
                x0: nextStart.x,
                y0: nextStart.y,
                x1: nextEnd.x,
                y1: nextEnd.y,
                stepX: nextEnd.x - (span.stepX - prevStart.x) * widthScale,
            };
        case 'multi-line':
            return {
                type: 'multi-line',
                moveTo: span.moveTo,
                x0: nextStart.x,
                y0: nextStart.y,
                x1: nextEnd.x,
                y1: nextEnd.y,
                midPoints: span.midPoints.map((midPoint) => ({
                    x: nextStart.x + (midPoint.x - prevStart.x) * widthScale,
                    y: nextStart.y + (midPoint.y - prevStart.y) * heightScale,
                })),
            };
    }
}

/**
 * Clips `span` to the x range from `x0` to `x1`, given in the span's own direction; the result keeps that direction.
 * A right-to-left span is clipped in left-to-right order and its result written back right-to-left.
 */
export function clipSpanX(span: Span, x0: number, x1: number): Span {
    const [start, end] = spanRange(span);
    const reversed = start.x > end.x;
    const left = reversed ? end : start;
    const right = reversed ? start : end;
    const clipX0 = reversed ? Math.min(x0, x1) : x0;
    const clipX1 = reversed ? Math.max(x0, x1) : x1;

    if (clipX1 < left.x) {
        return rescaleSpan(span, left, left);
    } else if (clipX0 > right.x) {
        return rescaleSpan(span, right, right);
    }

    switch (span.type) {
        case 'linear':
            return clipLinearSpanX(span, left, right, clipX0, clipX1, reversed);
        case 'step':
            return clipStepSpanX(span, left, right, clipX0, clipX1, reversed);
        case 'cubic':
            return clipCubicSpanX(span, clipX0, clipX1, reversed);
        case 'multi-line':
            return clipMultiLineSpanX(span, left, right, clipX0, clipX1, reversed);
    }
}

function clipLinearSpanX(
    span: LinearSpan,
    left: Point,
    right: Point,
    x0: number,
    x1: number,
    reversed: boolean
): LinearSpan {
    const { moveTo } = span;
    const m = left.y === right.y ? undefined : (right.y - left.y) / (right.x - left.x);
    const y0 = m == null ? left.y : m * (x0 - left.x) + left.y;
    const y1 = m == null ? left.y : m * (x1 - left.x) + left.y;
    return reversed
        ? { type: 'linear', moveTo, x0: x1, y0: y1, x1: x0, y1: y0 }
        : { type: 'linear', moveTo, x0, y0, x1, y1 };
}

function clipStepSpanX(span: StepSpan, left: Point, right: Point, x0: number, x1: number, reversed: boolean): StepSpan {
    const { moveTo } = span;
    let y0 = left.y;
    let y1 = right.y;
    let stepX = span.stepX;
    if (x1 <= stepX) {
        y1 = y0;
        stepX = x1;
    } else if (x0 >= stepX) {
        y0 = y1;
        stepX = x0;
    }
    return reversed
        ? { type: 'step', moveTo, x0: x1, y0: y1, x1: x0, y1: y0, stepX }
        : { type: 'step', moveTo, x0, y0, x1, y1, stepX };
}

function clipCubicSpanX(span: CubicSpan, x0: number, x1: number, reversed: boolean): CubicSpan {
    const { moveTo } = span;
    const t0 = reversed
        ? solveBezier(span.cp3x, span.cp2x, span.cp1x, span.cp0x, x0)
        : solveBezier(span.cp0x, span.cp1x, span.cp2x, span.cp3x, x0);
    let [_unused, bezier] = reversed
        ? splitBezier2D(span.cp3x, span.cp3y, span.cp2x, span.cp2y, span.cp1x, span.cp1y, span.cp0x, span.cp0y, t0)
        : splitBezier2D(span.cp0x, span.cp0y, span.cp1x, span.cp1y, span.cp2x, span.cp2y, span.cp3x, span.cp3y, t0);
    const t1 = solveBezier(bezier[0].x, bezier[1].x, bezier[2].x, bezier[3].x, x1);
    [bezier, _unused] = splitBezier2D(
        bezier[0].x,
        bezier[0].y,
        bezier[1].x,
        bezier[1].y,
        bezier[2].x,
        bezier[2].y,
        bezier[3].x,
        bezier[3].y,
        t1
    );
    const [p0, p1, p2, p3] = bezier;
    return reversed
        ? {
              type: 'cubic',
              moveTo,
              cp0x: p3.x,
              cp0y: p3.y,
              cp1x: p2.x,
              cp1y: p2.y,
              cp2x: p1.x,
              cp2y: p1.y,
              cp3x: p0.x,
              cp3y: p0.y,
          }
        : {
              type: 'cubic',
              moveTo,
              cp0x: p0.x,
              cp0y: p0.y,
              cp1x: p1.x,
              cp1y: p1.y,
              cp2x: p2.x,
              cp2y: p2.y,
              cp3x: p3.x,
              cp3y: p3.y,
          };
}

function clipMultiLineSpanX(
    span: MultiLineSpan,
    left: Point,
    right: Point,
    x0: number,
    x1: number,
    reversed: boolean
): MultiLineSpan {
    const { moveTo, midPoints } = span;
    const count = midPoints.length;

    // Indices in left-to-right order, read from the right-to-left array without copying it.
    let midPointStartIndex: number;
    let midPointEndIndex: number;
    if (reversed) {
        const startIndex = midPoints.findIndex((midPoint) => midPoint.x <= x0);
        const endIndex = midPoints.findLastIndex((midPoint) => midPoint.x >= x1);
        midPointStartIndex = startIndex === -1 ? -1 : count - 1 - startIndex;
        midPointEndIndex = endIndex === -1 ? count : count - 1 - endIndex;
    } else {
        midPointStartIndex = midPoints.findLastIndex((midPoint) => midPoint.x <= x0);
        midPointEndIndex = midPoints.findIndex((midPoint) => midPoint.x >= x1);
        if (midPointEndIndex === -1) midPointEndIndex = count;
    }

    // Each clipped endpoint lies on the segment of the polyline that contains it.
    const y0 = interpolateMultiLineY(midPoints, left, right, reversed, midPointStartIndex, midPointStartIndex + 1, x0);
    const y1 = interpolateMultiLineY(midPoints, left, right, reversed, midPointEndIndex - 1, midPointEndIndex, x1);

    // Midpoints strictly inside the clip range; those at or beyond either end are replaced by the clipped endpoints.
    const sliceStart = midPointStartIndex + 1;
    return reversed
        ? {
              type: 'multi-line',
              moveTo,
              x0: x1,
              y0: y1,
              x1: x0,
              y1: y0,
              midPoints: midPoints.slice(count - midPointEndIndex, count - sliceStart),
          }
        : { type: 'multi-line', moveTo, x0, y0, x1, y1, midPoints: midPoints.slice(sliceStart, midPointEndIndex) };
}

/** The y at `x` on the segment between left-to-right indices `i0` and `i1`, where -1 is `left` and `count` is `right`. */
function interpolateMultiLineY(
    midPoints: Point[],
    left: Point,
    right: Point,
    reversed: boolean,
    i0: number,
    i1: number,
    x: number
): number {
    const p0 = multiLinePointAt(midPoints, left, right, reversed, i0);
    const p1 = multiLinePointAt(midPoints, left, right, reversed, i1);
    return p0.x === p1.x ? p0.y : p0.y + ((p1.y - p0.y) * (x - p0.x)) / (p1.x - p0.x);
}

function multiLinePointAt(midPoints: Point[], left: Point, right: Point, reversed: boolean, index: number): Point {
    const count = midPoints.length;
    if (index < 0) return left;
    if (index >= count) return right;
    return midPoints[reversed ? count - 1 - index : index];
}

export enum SpanJoin {
    MoveTo,
    LineTo,
    Skip,
}

export function linearPoints(points: Iterable<Point>): Span[] {
    const spans: Span[] = [];
    let i = 0;
    let x0 = Number.NaN;
    let y0 = Number.NaN;
    for (const { x: x1, y: y1 } of points) {
        if (i > 0) {
            const moveTo = i === 1;
            spans.push({ type: 'linear', moveTo, x0, y0, x1, y1 });
        }
        i += 1;
        x0 = x1;
        y0 = y1;
    }
    return spans;
}

const lineSteps = {
    start: 0,
    middle: 0.5,
    end: 1,
};

export function stepPoints(points: Iterable<Point>, position: number | keyof typeof lineSteps): Span[] {
    const spans: Span[] = [];
    let i = 0;
    let x0 = Number.NaN;
    let y0 = Number.NaN;
    const p0 = typeof position === 'number' ? position : lineSteps[position];
    for (const { x: x1, y: y1 } of points) {
        if (i > 0) {
            const moveTo = i === 1;
            const stepX = x0 + (x1 - x0) * p0;
            spans.push({ type: 'step', moveTo, x0, y0, x1, y1, stepX });
        }
        i += 1;
        x0 = x1;
        y0 = y1;
    }
    return spans;
}

export function smoothPoints(iPoints: Iterable<Point>, tension: number): Span[] {
    const points = Array.isArray(iPoints) ? iPoints : Array.from(iPoints);
    if (points.length <= 1) return [];

    const flatnessRatio = 0.05;
    const gradients = points.map((c, i) => {
        const p = i === 0 ? c : points[i - 1];
        const n = i === points.length - 1 ? c : points[i + 1];
        const isTerminalPoint = i === 0 || i === points.length - 1;

        if (Math.sign(p.y - c.y) === Math.sign(n.y - c.y)) {
            // Local maxima/minima
            return 0;
        }

        if (!isTerminalPoint) {
            // Point is very close to either the previous point or next point
            const range = Math.abs(p.y - n.y);
            const prevRatio = Math.abs(c.y - p.y) / range;
            const nextRatio = Math.abs(c.y - n.y) / range;

            if (
                prevRatio <= flatnessRatio ||
                1 - prevRatio <= flatnessRatio ||
                nextRatio <= flatnessRatio ||
                1 - nextRatio <= flatnessRatio
            ) {
                return 0;
            }
        }

        return (n.y - p.y) / (n.x - p.x);
    });

    // If the start/end point are adjacent to a flat point,
    // Increase the gradient so the line is convex
    if (gradients[1] === 0) {
        gradients[0] *= 2;
    }
    if (gradients.at(-2) === 0) {
        gradients[gradients.length - 1] *= 2;
    }

    const spans: Span[] = [];
    for (let i = 1; i < points.length; i += 1) {
        const prev = points[i - 1];
        const prevM = gradients[i - 1];
        const cur = points[i];
        const curM = gradients[i];

        const dx = cur.x - prev.x;
        const dy = cur.y - prev.y;

        let dcp1x = (dx * tension) / 3;
        let dcp1y = (dx * prevM * tension) / 3;
        let dcp2x = (dx * tension) / 3;
        let dcp2y = (dx * curM * tension) / 3;

        // Ensure the control points do not exceed the y value of a flat point
        if (curM === 0 && Math.abs(dcp1y) > Math.abs(dy)) {
            dcp1x *= Math.abs(dy / dcp1y);
            dcp1y = Math.sign(dcp1y) * Math.abs(dy);
        }
        if (prevM === 0 && Math.abs(dcp2y) > Math.abs(dy)) {
            dcp2x *= Math.abs(dy / dcp2y);
            dcp2y = Math.sign(dcp2y) * Math.abs(dy);
        }

        spans.push({
            type: 'cubic',
            moveTo: i === 1,
            cp0x: prev.x,
            cp0y: prev.y,
            cp1x: prev.x + dcp1x,
            cp1y: prev.y + dcp1y,
            cp2x: cur.x - dcp2x,
            cp2y: cur.y - dcp2y,
            cp3x: cur.x,
            cp3y: cur.y,
        });
    }

    return spans;
}
