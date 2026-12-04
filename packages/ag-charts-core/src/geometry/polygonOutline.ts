import type { Position } from '../types/geojson';
import type { BoxBounds } from './boxBounds';
import type { ItemOutline } from './itemOutline';

const EPSILON = 1e-9;
// Edges per row bucket a band reads, and the most buckets an outline keeps.
const EDGES_PER_BIN = 8;
const MAX_BINS = 64;

// OPTIMIZATION: scratch for `scan`, as it runs per band a label solve reads from an outline.
const rangeLo: number[] = [];
const rangeHi: number[] = [];
const rangeOrder: number[] = [];
const crossings: number[] = [];
const byRangeLo = (a: number, b: number) => rangeLo[a] - rangeLo[b];
const ascending = (a: number, b: number) => a - b;

/**
 * Polygons with holes, filled by the even-odd rule as a map feature is drawn. Edges are bucketed by row, so a
 * band reads only the edges near it. `inset` erodes by a square: the band grows by it, the room shrinks by it.
 */
export class PolygonOutline implements ItemOutline {
    readonly bounds: BoxBounds = { x: 0, y: 0, width: 0, height: 0 };
    // Edge `i` runs from `(x0, y0)` to `(x1, y1)`, stored at `4i`.
    private edges = new Float64Array(0);
    private edgeCount = 0;
    private binTop = 0;
    private binHeight = 1;
    private binCount = 0;
    private binStart = new Int32Array(1);
    private binEdges = new Int32Array(0);
    private binFill = new Int32Array(0);
    private twin: PolygonOutline | undefined = undefined;

    set(rings: readonly (readonly Position[])[]): this {
        let count = 0;
        for (const ring of rings) count += ring.length;
        this.reserve(count);
        const { edges } = this;
        let k = 0;
        for (const ring of rings) {
            if (ring.length < 2) continue;
            let [x0, y0] = ring.at(-1)!;
            for (const [x1, y1] of ring) {
                edges[4 * k] = x0;
                edges[4 * k + 1] = y0;
                edges[4 * k + 2] = x1;
                edges[4 * k + 3] = y1;
                k++;
                x0 = x1;
                y0 = y1;
            }
        }
        this.edgeCount = k;
        this.index();
        return this;
    }

    turned(px: number, py: number, angle: number): PolygonOutline {
        this.twin ??= new PolygonOutline();
        const { twin, edges, edgeCount } = this;
        twin.reserve(edgeCount);
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        for (let i = 0; i < 2 * edgeCount; i++) {
            const dx = edges[2 * i] - px;
            const dy = edges[2 * i + 1] - py;
            twin.edges[2 * i] = px + cos * dx - sin * dy;
            twin.edges[2 * i + 1] = py + sin * dx + cos * dy;
        }
        twin.edgeCount = edgeCount;
        twin.index();
        return twin;
    }

    spanAcross(top: number, bottom: number, nearX: number, inset: number, out: [number, number]): boolean {
        return this.scan(false, top - inset, bottom + inset, nearX, inset, out);
    }

    extentAlong(x: number, nearY: number, inset: number, out: [number, number]): boolean {
        return this.scan(true, x - inset, x + inset, nearY, inset, out);
    }

    contains(box: BoxBounds, inset: number): boolean {
        const { x, y, width, height } = box;
        if (!this.spanAcross(y, y + height, x + width / 2, inset, containSpan)) return false;
        return containSpan[0] <= x + EPSILON && containSpan[1] >= x + width - EPSILON;
    }

    overlaps(box: BoxBounds): boolean {
        const { x, y, width, height } = box;
        const { bounds, edges } = this;
        if (
            x > bounds.x + bounds.width ||
            x + width < bounds.x ||
            y > bounds.y + bounds.height ||
            y + height < bounds.y
        ) {
            return false;
        }
        for (let i = 0; i < this.edgeCount; i++) {
            const o = 4 * i;
            if (segmentMeetsBox(edges[o], edges[o + 1], edges[o + 2], edges[o + 3], x, y, width, height)) return true;
        }
        // No edge meets the box, so it lies wholly inside or wholly outside.
        return this.holds(x + width / 2, y + height / 2);
    }

    /** Whether `(px, py)` lies inside by the even-odd rule. */
    private holds(px: number, py: number): boolean {
        const { edges } = this;
        let inside = false;
        for (let i = 0; i < this.edgeCount; i++) {
            const o = 4 * i;
            const y0 = edges[o + 1];
            const y1 = edges[o + 3];
            if (y0 > py === y1 > py) continue;
            const x0 = edges[o];
            if (px < x0 + ((py - y0) * (edges[o + 2] - x0)) / (y1 - y0)) inside = !inside;
        }
        return inside;
    }

    /**
     * The room across the band `[lo, hi]`: in x for a row band, or in y along a column band when `vertical`.
     * Each edge the band meets blocks the stretch it covers there; the gaps between are wholly inside or
     * wholly outside, read at the band's middle. The inside gap nearest `near`, less `inset` either side, wins.
     */
    private scan(
        vertical: boolean,
        lo: number,
        hi: number,
        near: number,
        inset: number,
        out: [number, number]
    ): boolean {
        rangeLo.length = 0;
        rangeHi.length = 0;
        crossings.length = 0;
        const middle = (lo + hi) / 2;
        if (vertical) {
            for (let i = 0; i < this.edgeCount; i++) this.blockBy(i, true, lo, hi, middle);
        } else if (this.binCount > 0) {
            const first = this.binOf(lo);
            const last = this.binOf(hi);
            const { binStart, binEdges, edges } = this;
            for (let bin = first; bin <= last; bin++) {
                for (let j = binStart[bin]; j < binStart[bin + 1]; j++) {
                    const i = binEdges[j];
                    // An edge in several of the band's bins is read in the first of them only.
                    const own = Math.max(first, this.binOf(Math.min(edges[4 * i + 1], edges[4 * i + 3])));
                    if (own === bin) this.blockBy(i, false, lo, hi, middle);
                }
            }
        }
        const count = rangeLo.length;
        if (count === 0) return false;
        rangeOrder.length = count;
        for (let i = 0; i < count; i++) rangeOrder[i] = i;
        rangeOrder.sort(byRangeLo);
        crossings.sort(ascending);
        let found = false;
        let nearest = Infinity;
        let cursor = rangeHi[rangeOrder[0]];
        for (let k = 1; k < count; k++) {
            const r = rangeOrder[k];
            const start = rangeLo[r];
            if (start > cursor && insideAt((cursor + start) / 2)) {
                const pieceLo = cursor + inset;
                const pieceHi = start - inset;
                if (pieceLo <= pieceHi) {
                    let distance = 0;
                    if (near < pieceLo) distance = pieceLo - near;
                    else if (near > pieceHi) distance = near - pieceHi;
                    if (distance < nearest) {
                        nearest = distance;
                        out[0] = pieceLo;
                        out[1] = pieceHi;
                        found = true;
                    }
                }
            }
            cursor = Math.max(cursor, rangeHi[r]);
        }
        return found;
    }

    /** Records the stretch edge `i` covers within the band, and where it crosses the band's middle line. */
    private blockBy(i: number, vertical: boolean, lo: number, hi: number, middle: number) {
        const { edges } = this;
        const o = 4 * i;
        // Read with the axes swapped for a column band, so `a` runs across it and `b` along it.
        const a0 = vertical ? edges[o + 1] : edges[o];
        const b0 = vertical ? edges[o] : edges[o + 1];
        const a1 = vertical ? edges[o + 3] : edges[o + 2];
        const b1 = vertical ? edges[o + 2] : edges[o + 3];
        const bMin = Math.min(b0, b1);
        const bMax = Math.max(b0, b1);
        if (bMax < lo || bMin > hi) return;
        // An edge that only meets a band along its boundary, such as the side a flush label rests on, does not enter it.
        if (hi - lo > 2 * EPSILON && (bMax <= lo + EPSILON || bMin >= hi - EPSILON)) return;
        if (b0 > middle !== b1 > middle) crossings.push(a0 + ((middle - b0) * (a1 - a0)) / (b1 - b0));
        let from = a0;
        let to = a1;
        if (b0 !== b1) {
            const slope = (a1 - a0) / (b1 - b0);
            from = a0 + (Math.min(Math.max(lo, bMin), bMax) - b0) * slope;
            to = a0 + (Math.min(Math.max(hi, bMin), bMax) - b0) * slope;
        }
        rangeLo.push(Math.min(from, to));
        rangeHi.push(Math.max(from, to));
    }

    private binOf(y: number): number {
        const bin = Math.floor((y - this.binTop) / this.binHeight);
        return Math.min(Math.max(bin, 0), this.binCount - 1);
    }

    private reserve(count: number) {
        if (this.edges.length < 4 * count) this.edges = new Float64Array(4 * count);
    }

    /** Writes the bounds and buckets each edge into the rows it spans. */
    private index() {
        const { edges, edgeCount, bounds } = this;
        let x0 = Infinity;
        let y0 = Infinity;
        let x1 = -Infinity;
        let y1 = -Infinity;
        for (let i = 0; i < 2 * edgeCount; i++) {
            const x = edges[2 * i];
            const y = edges[2 * i + 1];
            x0 = Math.min(x0, x);
            y0 = Math.min(y0, y);
            x1 = Math.max(x1, x);
            y1 = Math.max(y1, y);
        }
        if (edgeCount === 0 || !Number.isFinite(x0 + y0 + x1 + y1)) {
            bounds.x = bounds.y = bounds.width = bounds.height = 0;
            this.binCount = 0;
            this.edgeCount = 0;
            return;
        }
        bounds.x = x0;
        bounds.y = y0;
        bounds.width = x1 - x0;
        bounds.height = y1 - y0;
        const binCount = Math.min(MAX_BINS, Math.max(1, Math.ceil(edgeCount / EDGES_PER_BIN)));
        this.binCount = binCount;
        this.binTop = y0;
        this.binHeight = Math.max(EPSILON, (y1 - y0) / binCount);
        if (this.binStart.length < binCount + 1) this.binStart = new Int32Array(binCount + 1);
        const { binStart } = this;
        binStart.fill(0, 0, binCount + 1);
        let total = 0;
        for (let i = 0; i < edgeCount; i++) {
            const first = this.binOf(Math.min(edges[4 * i + 1], edges[4 * i + 3]));
            const last = this.binOf(Math.max(edges[4 * i + 1], edges[4 * i + 3]));
            for (let bin = first; bin <= last; bin++) binStart[bin + 1]++;
            total += last - first + 1;
        }
        for (let bin = 0; bin < binCount; bin++) binStart[bin + 1] += binStart[bin];
        if (this.binEdges.length < total) this.binEdges = new Int32Array(total);
        const { binEdges } = this;
        if (this.binFill.length < binCount) this.binFill = new Int32Array(binCount);
        const fill = this.binFill;
        fill.set(binStart.subarray(0, binCount));
        for (let i = 0; i < edgeCount; i++) {
            const first = this.binOf(Math.min(edges[4 * i + 1], edges[4 * i + 3]));
            const last = this.binOf(Math.max(edges[4 * i + 1], edges[4 * i + 3]));
            for (let bin = first; bin <= last; bin++) binEdges[fill[bin]++] = i;
        }
    }
}

const containSpan: [number, number] = [0, 0];

/** Whether the even-odd count of crossings before `a` on the band's middle line is odd. */
function insideAt(a: number): boolean {
    let inside = false;
    for (const crossing of crossings) {
        if (crossing >= a) break;
        inside = !inside;
    }
    return inside;
}

// The part of the segment still inside the box, as `segmentMeetsBox` clips it edge by edge.
let clipFrom = 0;
let clipTo = 1;

/** Narrows the clip to where `p·t ≤ q`; `false` once nothing is left. */
function clipSegment(p: number, q: number): boolean {
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) {
        if (r > clipTo) return false;
        clipFrom = Math.max(clipFrom, r);
    } else {
        if (r < clipFrom) return false;
        clipTo = Math.min(clipTo, r);
    }
    return true;
}

/** Whether the segment from `(x0, y0)` to `(x1, y1)` meets the box, by clipping it to the box. */
function segmentMeetsBox(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    bx: number,
    by: number,
    bw: number,
    bh: number
): boolean {
    clipFrom = 0;
    clipTo = 1;
    const dx = x1 - x0;
    const dy = y1 - y0;
    return (
        clipSegment(-dx, x0 - bx) &&
        clipSegment(dx, bx + bw - x0) &&
        clipSegment(-dy, y0 - by) &&
        clipSegment(dy, by + bh - y0) &&
        clipFrom <= clipTo
    );
}
