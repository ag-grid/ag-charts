import type { BoxBounds, Point } from 'ag-charts-core';

/** A box that is rotated clockwise by `angle` radians about its centre. */
export interface RotatedBox extends BoxBounds {
    readonly angle: number;
}

/**
 * The smallest box at `angle` that holds every point. `thickness` is added across the box, for a stroke along it.
 */
export function fitRotatedBox(points: Point[], angle: number, thickness = 0): RotatedBox {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const { x, y } of points) {
        const u = x * cos + y * sin;
        const v = y * cos - x * sin;
        minU = Math.min(minU, u);
        maxU = Math.max(maxU, u);
        minV = Math.min(minV, v);
        maxV = Math.max(maxV, v);
    }
    return toRotatedBox((minU + maxU) / 2, (minV + maxV) / 2, maxU - minU, maxV - minV + thickness, angle);
}

/**
 * Shortens a rotated box along its length to the part that lies inside `rect`, as a long, extended or zoomed
 * annotation would otherwise put the focus indicator outside the series area. Both long edges of the result lie
 * inside `rect`. `undefined` if no part of the box at its full height fits in `rect`.
 */
export function clipRotatedBox(box: RotatedBox, rect: BoxBounds): RotatedBox | undefined {
    const { width, height, angle } = box;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const centreX = box.x + width / 2;
    const centreY = box.y + height / 2;
    const startX = centreX - (cos * width) / 2;
    const startY = centreY - (sin * width) / 2;
    const acrossX = (-sin * height) / 2;
    const acrossY = (cos * height) / 2;

    const near = clipSegment(startX - acrossX, startY - acrossY, cos * width, sin * width, rect);
    const far = clipSegment(startX + acrossX, startY + acrossY, cos * width, sin * width, rect);
    if (near == null || far == null) return;
    const t0 = Math.max(near[0], far[0]);
    const t1 = Math.min(near[1], far[1]);
    if (t0 >= t1) return;

    const t = (t0 + t1) / 2;
    const x = startX + cos * width * t;
    const y = startY + sin * width * t;
    return toRotatedBox(x * cos + y * sin, y * cos - x * sin, width * (t1 - t0), height, angle);
}

/**
 * The part of the segment from (`x`, `y`) along (`dx`, `dy`) that lies inside `rect`, as fractions of its length
 * (Liang-Barsky). `undefined` if it misses `rect`.
 */
function clipSegment(x: number, y: number, dx: number, dy: number, rect: BoxBounds): [number, number] | undefined {
    let t0 = 0;
    let t1 = 1;
    const edges = [
        [-dx, x - rect.x],
        [dx, rect.x + rect.width - x],
        [-dy, y - rect.y],
        [dy, rect.y + rect.height - y],
    ];
    for (const [p, q] of edges) {
        if (p === 0) {
            if (q < 0) return;
        } else if (p < 0) {
            t0 = Math.max(t0, q / p);
        } else {
            t1 = Math.min(t1, q / p);
        }
    }
    return t0 < t1 ? [t0, t1] : undefined;
}

/** Builds the box from its centre (`u`, `v`) and size in the rotated frame. */
function toRotatedBox(u: number, v: number, width: number, height: number, angle: number): RotatedBox {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const centreX = u * cos - v * sin;
    const centreY = u * sin + v * cos;
    return { x: centreX - width / 2, y: centreY - height / 2, width, height, angle };
}
