export interface AxisSpan {
    min: number;
    max: number;
}

/** Empties both spans, ready for {@link addEdgeSpans} to grow them. */
export function resetSpans(outX: AxisSpan, outY: AxisSpan): void {
    outX.min = outY.min = Infinity;
    outX.max = outY.max = -Infinity;
}

/**
 * Grows `outX` by the edge `(x0, y0)`–`(x1, y1)` where it crosses the band between `top` and `bottom`, and `outY`
 * where it crosses the band between `left` and `right`: over every edge of a polygon, its extent along each axis
 * across a box's span on the other.
 */
export function addEdgeSpans(
    outX: AxisSpan,
    outY: AxisSpan,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    left: number,
    top: number,
    right: number,
    bottom: number
): void {
    const yLo = Math.min(y0, y1);
    const yHi = Math.max(y0, y1);
    if (!(yHi < top || yLo > bottom)) {
        const flat = yHi === yLo;
        const enter = flat ? x0 : alongAt(x0, y0, x1, y1, Math.max(top, yLo));
        const leave = flat ? x1 : alongAt(x0, y0, x1, y1, Math.min(bottom, yHi));
        outX.min = Math.min(outX.min, enter, leave);
        outX.max = Math.max(outX.max, enter, leave);
    }
    const xLo = Math.min(x0, x1);
    const xHi = Math.max(x0, x1);
    if (!(xHi < left || xLo > right)) {
        const flat = xHi === xLo;
        const enter = flat ? y0 : alongAt(y0, x0, y1, x1, Math.max(left, xLo));
        const leave = flat ? y1 : alongAt(y0, x0, y1, x1, Math.min(right, xHi));
        outY.min = Math.min(outY.min, enter, leave);
        outY.max = Math.max(outY.max, enter, leave);
    }
}

/** The along-axis value of the edge `(a0, b0)`–`(a1, b1)` where it reaches `b`. */
function alongAt(a0: number, b0: number, a1: number, b1: number, b: number): number {
    return a0 + ((a1 - a0) * (b - b0)) / (b1 - b0);
}
