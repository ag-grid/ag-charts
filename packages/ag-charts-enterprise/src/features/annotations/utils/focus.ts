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
 * Shortens a rotated box along its length to the part whose centre line lies inside `rect`, as a long or extended
 * line would otherwise put the focus indicator outside the series area. The box is unchanged if its centre line
 * misses `rect`.
 */
export function clipRotatedBox(box: RotatedBox, rect: BoxBounds): RotatedBox {
    const { width, height, angle } = box;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const startX = box.x + width / 2 - (cos * width) / 2;
    const startY = box.y + height / 2 - (sin * width) / 2;

    // Liang-Barsky, with `t` running from 0 to 1 along the centre line.
    let t0 = 0;
    let t1 = 1;
    const edges: [number, number][] = [
        [-cos * width, startX - rect.x],
        [cos * width, rect.x + rect.width - startX],
        [-sin * width, startY - rect.y],
        [sin * width, rect.y + rect.height - startY],
    ];
    for (const [p, q] of edges) {
        if (p === 0) {
            if (q < 0) return box;
        } else if (p < 0) {
            t0 = Math.max(t0, q / p);
        } else {
            t1 = Math.min(t1, q / p);
        }
    }
    if (t0 >= t1) return box;

    const centre = (t0 + t1) / 2;
    const centreX = startX + cos * width * centre;
    const centreY = startY + sin * width * centre;
    const u = centreX * cos + centreY * sin;
    const v = centreY * cos - centreX * sin;
    return toRotatedBox(u, v, width * (t1 - t0), height, angle);
}

/** Builds the box from its centre (`u`, `v`) and size in the rotated frame. */
function toRotatedBox(u: number, v: number, width: number, height: number, angle: number): RotatedBox {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const centreX = u * cos - v * sin;
    const centreY = u * sin + v * cos;
    return { x: centreX - width / 2, y: centreY - height / 2, width, height, angle };
}
