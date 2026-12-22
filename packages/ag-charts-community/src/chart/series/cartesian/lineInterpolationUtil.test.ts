import { describe, expect, it } from 'vitest';

import { type ContinuousScaling, type Span, linearPoints, spanRange } from 'ag-charts-core';

import { CollapseMode, pairUpSpans } from './lineInterpolationUtil';

type Point = { x: number; y: number };

const ASCENDING: Point[] = [
    { x: 0, y: 2 },
    { x: 40, y: 8 },
    { x: 100, y: 4 },
];
const UPDATES = {
    inserted: [...ASCENDING, { x: 70, y: 9 }].sort((a, b) => a.x - b.x),
    removed: ASCENDING.filter(({ x }) => x !== 40),
};

function spanContext(points: Point[], reverse: boolean) {
    const x: ContinuousScaling = { type: 'continuous', domain: [0, 100], range: reverse ? [1000, 0] : [0, 1000] };
    const y: ContinuousScaling = { type: 'continuous', domain: [0, 10], range: [100, 0] };
    const toPixel = (p: Point) => ({
        x: x.range[0] + (p.x / 100) * (x.range[1] - x.range[0]),
        y: y.range[0] + (p.y / 10) * (y.range[1] - y.range[0]),
    });
    const spans = linearPoints(points.map(toPixel));
    return {
        scales: { x, y },
        data: spans.map((span, i) => ({
            span,
            xValue0: points[i].x,
            yValue0: points[i].y,
            xValue1: points[i + 1].x,
            yValue1: points[i + 1].y,
        })),
    };
}

// Span geometry independent of drawing direction, so a span and its reverse compare equal.
function geometry(span: Span) {
    const [a, b] = spanRange(span).map(({ x, y }) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]);
    return JSON.stringify(a[0] <= b[0] ? [a, b] : [b, a]);
}

function pairedGeometry(oldPoints: Point[], newPoints: Point[], reverse: boolean) {
    const result = pairUpSpans(spanContext(newPoints, reverse), spanContext(oldPoints, reverse), CollapseMode.Split);
    expect(result).toBeDefined();
    const phases = result!;
    return Object.fromEntries(
        (['removed', 'moved', 'added'] as const).map((phase) => [
            phase,
            phases[phase]
                .map(({ from, to }) => `${geometry(from)} -> ${geometry(to)}`)
                .sort((a, b) => a.localeCompare(b)),
        ])
    );
}

describe('pairUpSpans', () => {
    it.each([
        { update: 'inserted', reverse: false },
        { update: 'removed', reverse: false },
        { update: 'inserted', reverse: true },
        { update: 'removed', reverse: true },
    ] as const)(
        'should pair descending data like ascending data ($update point, reverse: $reverse)',
        ({ update, reverse }) => {
            const descending = (points: Point[]) => points.toReversed();
            const newPoints = UPDATES[update];

            expect(pairedGeometry(descending(ASCENDING), descending(newPoints), reverse)).toEqual(
                pairedGeometry(ASCENDING, newPoints, reverse)
            );
        }
    );
});
