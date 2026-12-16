import { isNumberEqual } from '../data/numbers';
import { type SectorBoundaries, isFullSweep } from '../scene/util/sector';
import { angleBetween, isBetweenAngles, normalizeAngle360 } from './angle';
import type { BoxBounds } from './boxBounds';
import type { FitRegion } from './fitRegion';

/**
 * The shape an item draws, as the label solve reads it: the room a label has inside it, and the item as
 * an obstacle to other labels. `inset` erodes the shape by that many px on every side (negative grows it).
 */
export interface ItemOutline {
    /** Box bounding the item as drawn. */
    readonly bounds: BoxBounds;
    /**
     * Writes into `out` the horizontal room across the band `[top, bottom]`, in the piece nearest `nearX`
     * where the band is split. `false` when the band has no room.
     */
    spanAcross(top: number, bottom: number, nearX: number, inset: number, out: [number, number]): boolean;
    /** Writes into `out` the vertical room along column `x`, in the piece nearest `nearY`. */
    extentAlong(x: number, nearY: number, inset: number, out: [number, number]): boolean;
    contains(box: BoxBounds, inset: number): boolean;
    /** Whether `box` overlaps the item as drawn. */
    overlaps(box: BoxBounds): boolean;
    /**
     * This outline seen from a frame turned by `angle` radians about `(px, py)`, so a label drawn turned by
     * `-angle` there is fitted axis-aligned. The result is a scratch twin the next call overwrites.
     */
    turned(px: number, py: number, angle: number): ItemOutline;
}

// OPTIMIZATION: scratch for `turned`, as it runs per turned candidate in each label solve.
const turnedCentre = { x: 0, y: 0 };
const turnedSector = { startAngle: 0, endAngle: 0, innerRadius: 0, outerRadius: 0, radialEdgeInset: 0 };

function turnCentre(cx: number, cy: number, px: number, py: number, angle: number) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const dx = cx - px;
    const dy = cy - py;
    turnedCentre.x = px + cos * dx - sin * dy;
    turnedCentre.y = py + sin * dx + cos * dy;
}

/** How a radial column's ends follow the axis circles, as `RadialColumnShape` draws them. */
export interface RadialColumnBevel {
    /** The inner end follows the inner circle rather than running straight. */
    innerArc: boolean;
    /** `'arc'` follows the outer circle, `'clip'` cuts the corners the axis' outer circle breaches. */
    outer: 'none' | 'arc' | 'clip';
}

/** Which ends of a radial column bend to the axis circles; radii are ordered, inner first. */
export function radialColumnBevel(
    out: RadialColumnBevel,
    columnWidth: number,
    innerRadius: number,
    outerRadius: number,
    axisInnerRadius: number,
    axisOuterRadius: number
): RadialColumnBevel {
    const half = columnWidth / 2;
    const touchingInner = isNumberEqual(innerRadius, axisInnerRadius);
    const touchingOuter = isNumberEqual(outerRadius, axisOuterRadius);
    const breach = Math.hypot(half, outerRadius) > axisOuterRadius;
    out.innerArc = false;
    out.outer = 'none';
    // A circle narrower than the column meets neither side of it, so the column is drawn square.
    if (
        (touchingInner && half > innerRadius) ||
        (touchingOuter && half > outerRadius) ||
        (breach && half > axisOuterRadius)
    ) {
        return out;
    }
    out.innerArc = touchingInner;
    if (touchingOuter) {
        out.outer = 'arc';
    } else if (breach) {
        out.outer = 'clip';
    }
    return out;
}

const EPSILON = 1e-9;
const MAX_PLANES = 4;
const MAX_EXCLUDED = 3;

// OPTIMIZATION: polygon scratch for the overlap test, as `overlaps` runs per obstacle query.
const MAX_VERTICES = 16;
const polygonA = new Float64Array(2 * MAX_VERTICES);
const polygonB = new Float64Array(2 * MAX_VERTICES);
const polygonC = new Float64Array(2 * MAX_VERTICES);
// Up to two open intervals a band's room is split by: the hole, and the gap a sector over half a turn leaves.
const exclusions = new Float64Array(4);
const ROW_LIMIT = 256;
const spotX = new Float64Array(ROW_LIMIT);
const spotY = new Float64Array(ROW_LIMIT);
const spotDistance = new Float64Array(ROW_LIMIT);
// How far above and below each spot its room reaches, `Infinity` where only the outline bounds it.
const spotReach = new Float64Array(ROW_LIMIT);
const rowSpan: [number, number] = [0, 0];

/**
 * A shape bounded by half-planes `a·x + b·y ≤ c`, the disc of `outerRadius` and the hole of `innerRadius`
 * about `(cx, cy)`, less a convex `excluded` region `a·x + b·y ≥ k`. Eroding an intersection erodes each
 * part, so an inset outline is exact; only the excluded region needs its corner rounded off.
 */
abstract class RadialOutline implements ItemOutline {
    readonly bounds: BoxBounds = { x: 0, y: 0, width: 0, height: 0 };
    protected cx = 0;
    protected cy = 0;
    protected empty = true;
    protected readonly planes = new Float64Array(3 * MAX_PLANES);
    protected planeCount = 0;
    protected outerRadius = Infinity;
    protected innerRadius = 0;
    protected readonly excluded = new Float64Array(3 * MAX_EXCLUDED);
    // How far each excluded constraint moves per px of inset.
    protected readonly excludedGrowth = new Float64Array(MAX_EXCLUDED);
    protected excludedCount = 0;
    // The radius the excluded region's apex is rounded to; growing the outline past it leaves a sharp apex.
    protected excludedRounding = 0;

    abstract turned(px: number, py: number, angle: number): ItemOutline;

    spanAcross(top: number, bottom: number, nearX: number, inset: number, out: [number, number]): boolean {
        return this.solve(false, top, bottom, nearX, inset, out);
    }

    extentAlong(x: number, nearY: number, inset: number, out: [number, number]): boolean {
        return this.solve(true, x, x, nearY, inset, out);
    }

    contains(box: BoxBounds, inset: number): boolean {
        const { x, y, width, height } = box;
        if (!this.spanAcross(y, y + height, x + width / 2, inset, rowSpan)) return false;
        return rowSpan[0] <= x + EPSILON && rowSpan[1] >= x + width - EPSILON;
    }

    overlaps(box: BoxBounds): boolean {
        if (this.empty) return false;
        const { x, y, width, height } = box;
        let poly = polygonA;
        let next = polygonB;
        poly[0] = x;
        poly[1] = y;
        poly[2] = x + width;
        poly[3] = y;
        poly[4] = x + width;
        poly[5] = y + height;
        poly[6] = x;
        poly[7] = y + height;
        let count = 4;
        const { planes } = this;
        for (let i = 0; i < this.planeCount && count > 0; i++) {
            const o = 3 * i;
            count = clipInto(poly, count, planes[o], planes[o + 1], planes[o + 2], next);
            const done = poly;
            poly = next;
            next = done;
        }
        if (this.excludedCount === 0) return this.annulusHits(poly, count);
        // A sector over half a turn is the annulus less a wedge: the union of the two half-planes the
        // wedge's edges leave, each convex.
        const { excluded } = this;
        for (let i = 0; i < this.excludedCount; i++) {
            const o = 3 * i;
            const pieceCount = clipInto(poly, count, excluded[o], excluded[o + 1], excluded[o + 2], polygonC);
            if (this.annulusHits(polygonC, pieceCount)) return true;
        }
        return false;
    }

    /** Whether a convex polygon reaches between the hole and the disc: its distances from the centre form an interval. */
    private annulusHits(poly: Float64Array, count: number): boolean {
        if (count < 3) return false;
        const { cx, cy } = this;
        let far = 0;
        let near = Infinity;
        let inside = true;
        for (let i = 0; i < count; i++) {
            const x0 = poly[2 * i] - cx;
            const y0 = poly[2 * i + 1] - cy;
            const j = (i + 1) % count;
            const x1 = poly[2 * j] - cx;
            const y1 = poly[2 * j + 1] - cy;
            far = Math.max(far, Math.hypot(x0, y0));
            near = Math.min(near, segmentDistance(x0, y0, x1, y1));
            // The box is wound clockwise on screen, and clipping keeps the winding.
            if (x0 * y1 - y0 * x1 < -EPSILON) inside = false;
        }
        if (inside) near = 0;
        return near < this.outerRadius && far > this.innerRadius;
    }

    /**
     * The room along one line or band: with `vertical` unset, `x` is free across the band `[lo, hi]` in y,
     * otherwise `y` is free along the column `lo` in x. Each constraint bounds the free axis at the band's
     * binding edge; the hole and the excluded region cut it, and the piece nearest `near` is kept.
     */
    private solve(
        vertical: boolean,
        lo: number,
        hi: number,
        near: number,
        inset: number,
        out: [number, number]
    ): boolean {
        if (this.empty) return false;
        const freeC = vertical ? this.cy : this.cx;
        const bandC = vertical ? this.cx : this.cy;
        let min = -Infinity;
        let max = Infinity;
        const { planes } = this;
        for (let i = 0; i < this.planeCount; i++) {
            const o = 3 * i;
            const f = vertical ? planes[o + 1] : planes[o];
            const g = vertical ? planes[o] : planes[o + 1];
            const c = planes[o + 2] - inset;
            for (let edge = 0; edge < 2; edge++) {
                const band = edge === 0 ? lo : hi;
                if (Math.abs(f) < EPSILON) {
                    if (g * band > c + EPSILON) return false;
                } else if (f > 0) {
                    max = Math.min(max, (c - g * band) / f);
                } else {
                    min = Math.max(min, (c - g * band) / f);
                }
            }
        }
        const outer = this.outerRadius - inset;
        if (outer !== Infinity) {
            const reach = Math.max(Math.abs(lo - bandC), Math.abs(hi - bandC));
            if (reach > outer) return false;
            const half = Math.sqrt(outer * outer - reach * reach);
            min = Math.max(min, freeC - half);
            max = Math.min(max, freeC + half);
        }
        if (min > max) return false;

        let cuts = 0;
        const hole = this.innerRadius > 0 ? this.innerRadius + inset : 0;
        if (hole > 0) {
            const reach = lo <= bandC && bandC <= hi ? 0 : Math.min(Math.abs(lo - bandC), Math.abs(hi - bandC));
            if (reach < hole) {
                const half = Math.sqrt(hole * hole - reach * reach);
                exclusions[0] = freeC - half;
                exclusions[1] = freeC + half;
                cuts = 1;
            }
        }
        if (this.excludedCount > 0 && this.excludedProjection(vertical, lo, hi, inset)) {
            exclusions[2 * cuts] = excludedMin;
            exclusions[2 * cuts + 1] = excludedMax;
            cuts += 1;
        }
        if (cuts === 2 && exclusions[2] < exclusions[0]) {
            const a = exclusions[0];
            const b = exclusions[1];
            exclusions[0] = exclusions[2];
            exclusions[1] = exclusions[3];
            exclusions[2] = a;
            exclusions[3] = b;
        }
        return nearestPiece(min, max, cuts, near, out);
    }

    /** The excluded region's extent along the free axis within the band, into `excludedMin`/`excludedMax`. */
    private excludedProjection(vertical: boolean, lo: number, hi: number, inset: number): boolean {
        excludedMin = Infinity;
        excludedMax = -Infinity;
        const count = this.excludedCount;
        // The extremes of a convex region in a band lie on the band's edges or where two of its edges meet.
        for (let edge = 0; edge < 2; edge++) {
            this.excludedAt(vertical, edge === 0 ? lo : hi, inset);
        }
        if (lo === hi) return excludedMin <= excludedMax;
        for (let i = 0; i < count; i++) {
            for (let j = i + 1; j < count; j++) {
                this.excludedCorner(vertical, i, j, lo, hi, inset);
            }
        }
        return excludedMin <= excludedMax;
    }

    private excludedConstraint(i: number, inset: number): number {
        const growth = this.excludedGrowth[i];
        if (growth !== 1 && inset < -this.excludedRounding) return Infinity;
        return this.excluded[3 * i + 2] - growth * inset;
    }

    private excludedAt(vertical: boolean, band: number, inset: number) {
        const { excluded } = this;
        let min = -Infinity;
        let max = Infinity;
        for (let i = 0; i < this.excludedCount; i++) {
            const k = this.excludedConstraint(i, inset);
            if (k === Infinity) continue;
            const o = 3 * i;
            const f = vertical ? excluded[o + 1] : excluded[o];
            const g = vertical ? excluded[o] : excluded[o + 1];
            if (Math.abs(f) < EPSILON) {
                if (g * band < k - EPSILON) return;
            } else if (f > 0) {
                min = Math.max(min, (k - g * band) / f);
            } else {
                max = Math.min(max, (k - g * band) / f);
            }
        }
        if (min > max) return;
        excludedMin = Math.min(excludedMin, min);
        excludedMax = Math.max(excludedMax, max);
    }

    private excludedCorner(vertical: boolean, i: number, j: number, lo: number, hi: number, inset: number) {
        const ki = this.excludedConstraint(i, inset);
        const kj = this.excludedConstraint(j, inset);
        if (ki === Infinity || kj === Infinity) return;
        const { excluded } = this;
        const ai = excluded[3 * i];
        const bi = excluded[3 * i + 1];
        const aj = excluded[3 * j];
        const bj = excluded[3 * j + 1];
        const det = ai * bj - aj * bi;
        if (Math.abs(det) < EPSILON) return;
        const x = (ki * bj - kj * bi) / det;
        const y = (ai * kj - aj * ki) / det;
        const free = vertical ? y : x;
        const band = vertical ? x : y;
        if (band < lo || band > hi) return;
        for (let n = 0; n < this.excludedCount; n++) {
            if (n === i || n === j) continue;
            const k = this.excludedConstraint(n, inset);
            if (k !== Infinity && excluded[3 * n] * x + excluded[3 * n + 1] * y < k - EPSILON) return;
        }
        excludedMin = Math.min(excludedMin, free);
        excludedMax = Math.max(excludedMax, free);
    }

    protected reset(cx: number, cy: number) {
        this.cx = cx;
        this.cy = cy;
        this.empty = false;
        this.planeCount = 0;
        this.excludedCount = 0;
        this.excludedRounding = 0;
        this.outerRadius = Infinity;
        this.innerRadius = 0;
    }

    /** Adds the half-plane `a·x + b·y ≤ c`, with `(a, b)` a unit normal. */
    protected addPlane(a: number, b: number, c: number) {
        const o = 3 * this.planeCount++;
        this.planes[o] = a;
        this.planes[o + 1] = b;
        this.planes[o + 2] = c;
    }

    /** Adds `a·x + b·y ≥ k` to the excluded region, moving `growth` px per px of inset. */
    protected addExcluded(a: number, b: number, k: number, growth: number) {
        const i = this.excludedCount++;
        this.excluded[3 * i] = a;
        this.excluded[3 * i + 1] = b;
        this.excluded[3 * i + 2] = k;
        this.excludedGrowth[i] = growth;
    }

    protected setBounds(x0: number, y0: number, x1: number, y1: number) {
        // A NaN or infinite centre, angle or radius leaves no room to search.
        if (!Number.isFinite(x0 + y0 + x1 + y1)) {
            this.empty = true;
            x0 = y0 = x1 = y1 = 0;
        }
        const { bounds } = this;
        bounds.x = x0;
        bounds.y = y0;
        bounds.width = x1 - x0;
        bounds.height = y1 - y0;
    }
}

let excludedMin = Infinity;
let excludedMax = -Infinity;

/** Keeps `poly` where `a·x + b·y ≤ c`, writing the clipped polygon into `out`; returns its vertex count. */
function clipInto(poly: Float64Array, count: number, a: number, b: number, c: number, out: Float64Array): number {
    let written = 0;
    for (let i = 0; i < count; i++) {
        const x0 = poly[2 * i];
        const y0 = poly[2 * i + 1];
        const j = (i + 1) % count;
        const x1 = poly[2 * j];
        const y1 = poly[2 * j + 1];
        const d0 = a * x0 + b * y0 - c;
        const d1 = a * x1 + b * y1 - c;
        if (d0 <= 0) {
            out[2 * written] = x0;
            out[2 * written + 1] = y0;
            written++;
        }
        if ((d0 < 0 && d1 > 0) || (d0 > 0 && d1 < 0)) {
            const t = d0 / (d0 - d1);
            out[2 * written] = x0 + t * (x1 - x0);
            out[2 * written + 1] = y0 + t * (y1 - y0);
            written++;
        }
    }
    return written;
}

function segmentDistance(x0: number, y0: number, x1: number, y1: number): number {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const length = dx * dx + dy * dy;
    const t = length === 0 ? 0 : Math.min(1, Math.max(0, -(x0 * dx + y0 * dy) / length));
    return Math.hypot(x0 + t * dx, y0 + t * dy);
}

/** Writes into `out` the piece of `[min, max]`, less the `cuts` sorted open intervals in `exclusions`, nearest `near`. */
function nearestPiece(min: number, max: number, cuts: number, near: number, out: [number, number]): boolean {
    let found = false;
    let best = Infinity;
    let start = min;
    for (let i = 0; i <= cuts; i++) {
        const end = i < cuts ? Math.min(exclusions[2 * i], max) : max;
        if (end >= start && (i === cuts || end > start)) {
            const distance = Math.max(0, start - near, near - end);
            if (distance < best) {
                best = distance;
                out[0] = start;
                out[1] = end;
                found = true;
            }
        }
        if (i < cuts) start = Math.max(start, exclusions[2 * i + 1]);
    }
    return found;
}

/** An annulus sector, matching a drawn `Sector` about `(cx, cy)`, including its straight edges' inset. */
export class SectorOutline extends RadialOutline {
    private readonly sector = { startAngle: 0, endAngle: 0, innerRadius: 0, outerRadius: 0, radialEdgeInset: 0 };
    private twin: SectorOutline | undefined = undefined;

    set(cx: number, cy: number, sector: SectorBoundaries): this {
        const { startAngle, endAngle } = sector;
        const own = this.sector;
        own.startAngle = startAngle;
        own.endAngle = endAngle;
        own.innerRadius = sector.innerRadius;
        own.outerRadius = sector.outerRadius;
        own.radialEdgeInset = sector.radialEdgeInset ?? 0;
        const innerRadius = Math.min(sector.innerRadius, sector.outerRadius);
        const outerRadius = Math.max(sector.innerRadius, sector.outerRadius);
        const edgeInset = sector.radialEdgeInset ?? 0;
        this.reset(cx, cy);
        this.outerRadius = outerRadius;
        this.innerRadius = innerRadius;
        const full = isFullSweep(startAngle, endAngle);
        const sweep = full ? 2 * Math.PI : normalizeAngle360(endAngle - startAngle);
        if (outerRadius <= innerRadius || sweep < EPSILON) {
            this.empty = true;
            this.setBounds(cx, cy, cx, cy);
            return this;
        }
        if (!full) this.addEdges(startAngle, endAngle, sweep, edgeInset);
        this.writeSectorBounds(startAngle, endAngle, full);
        return this;
    }

    turned(px: number, py: number, angle: number): SectorOutline {
        this.twin ??= new SectorOutline();
        const { sector } = this;
        turnCentre(this.cx, this.cy, px, py, angle);
        turnedSector.startAngle = sector.startAngle + angle;
        turnedSector.endAngle = sector.endAngle + angle;
        turnedSector.innerRadius = sector.innerRadius;
        turnedSector.outerRadius = sector.outerRadius;
        turnedSector.radialEdgeInset = sector.radialEdgeInset;
        return this.twin.set(turnedCentre.x, turnedCentre.y, turnedSector);
    }

    private addEdges(startAngle: number, endAngle: number, sweep: number, edgeInset: number) {
        const { cx, cy } = this;
        // Unit normals of the two edges, each pointing out of the sector.
        const sa = Math.sin(startAngle);
        const ca = Math.cos(startAngle);
        const se = -Math.sin(endAngle);
        const ce = Math.cos(endAngle);
        if (sweep <= Math.PI) {
            this.addPlane(sa, -ca, sa * cx - ca * cy - edgeInset);
            this.addPlane(se, ce, se * cx + ce * cy - edgeInset);
            return;
        }
        // Past half a turn the edges bound the wedge left out, which `Sector` rounds round the centre at the
        // edge inset: a hole of that radius, and the wedge cut square at the chord where the rounding meets it.
        this.addExcluded(sa, -ca, sa * cx - ca * cy - edgeInset, 1);
        this.addExcluded(se, ce, se * cx + ce * cy - edgeInset, 1);
        this.innerRadius = Math.max(this.innerRadius, edgeInset);
        this.excludedRounding = edgeInset;
        const halfGap = Math.sin(Math.PI - sweep / 2);
        if (halfGap < EPSILON) return;
        const bisector = startAngle - Math.PI + sweep / 2;
        const bx = Math.cos(bisector);
        const by = Math.sin(bisector);
        this.addExcluded(bx, by, bx * cx + by * cy - edgeInset * halfGap, halfGap);
    }

    private writeSectorBounds(startAngle: number, endAngle: number, full: boolean) {
        const { cx, cy, innerRadius, outerRadius } = this;
        let x0 = Infinity;
        let y0 = Infinity;
        let x1 = -Infinity;
        let y1 = -Infinity;
        // The four corners, then the outer arc's extremes at each quarter turn it sweeps through.
        for (let i = 0; i < 8; i++) {
            let angle = ((i - 4) * Math.PI) / 2;
            if (i < 4) angle = i < 2 ? startAngle : endAngle;
            if (i >= 4 && !full && !isBetweenAngles(angle, startAngle, endAngle)) continue;
            const radius = i < 4 && i % 2 === 0 ? innerRadius : outerRadius;
            const x = cx + radius * Math.cos(angle);
            const y = cy + radius * Math.sin(angle);
            x0 = Math.min(x0, x);
            y0 = Math.min(y0, y);
            x1 = Math.max(x1, x);
            y1 = Math.max(y1, y);
        }
        this.setBounds(x0, y0, x1, y1);
    }
}

const columnBevel: RadialColumnBevel = { innerArc: false, outer: 'none' };

/** One outline per item of a series, kept across label solves so re-aiming them allocates nothing. */
export class ItemOutlines<T extends ItemOutline> {
    private readonly outlines: T[] = [];

    constructor(private readonly create: () => T) {}

    at(index: number): T {
        let outline = this.outlines[index];
        if (outline == null) {
            outline = this.create();
            this.outlines[index] = outline;
        }
        return outline;
    }
}

/** A radial column, matching a drawn `RadialColumnShape` about `(cx, cy)`, bevels included. */
export class ColumnOutline extends RadialOutline {
    private readonly column = {
        startAngle: 0,
        endAngle: 0,
        columnWidth: 0,
        innerRadius: 0,
        outerRadius: 0,
        axisInnerRadius: 0,
        axisOuterRadius: 0,
        isBeveled: true,
    };
    private twin: ColumnOutline | undefined = undefined;

    set(
        cx: number,
        cy: number,
        startAngle: number,
        endAngle: number,
        columnWidth: number,
        innerRadius: number,
        outerRadius: number,
        axisInnerRadius: number,
        axisOuterRadius: number,
        isBeveled = true
    ): this {
        const { column } = this;
        column.startAngle = startAngle;
        column.endAngle = endAngle;
        column.columnWidth = columnWidth;
        column.innerRadius = innerRadius;
        column.outerRadius = outerRadius;
        column.axisInnerRadius = axisInnerRadius;
        column.axisOuterRadius = axisOuterRadius;
        column.isBeveled = isBeveled;
        if (innerRadius > outerRadius) [innerRadius, outerRadius] = [outerRadius, innerRadius];
        this.reset(cx, cy);
        const half = columnWidth / 2;
        if (half <= 0 || outerRadius <= innerRadius) {
            this.empty = true;
            this.setBounds(cx, cy, cx, cy);
            return this;
        }
        const bevel = radialColumnBevel(
            columnBevel,
            columnWidth,
            innerRadius,
            outerRadius,
            axisInnerRadius,
            axisOuterRadius
        );
        const innerArc = isBeveled && bevel.innerArc;
        const outer = isBeveled ? bevel.outer : 'none';
        const angle = startAngle + angleBetween(startAngle, endAngle) / 2;
        const rx = Math.cos(angle);
        const ry = Math.sin(angle);
        const radialC = rx * cx + ry * cy;
        const tangentC = -ry * cx + rx * cy;
        this.addPlane(-ry, rx, tangentC + half);
        this.addPlane(ry, -rx, -tangentC + half);
        this.addPlane(rx, ry, radialC + outerRadius);
        this.addPlane(-rx, -ry, -radialC - (innerArc ? 0 : innerRadius));
        if (innerArc) this.innerRadius = innerRadius;
        if (outer === 'arc') this.outerRadius = outerRadius;
        if (outer === 'clip') this.outerRadius = axisOuterRadius;

        // The inner arc reaches below the inner radius at the column's sides.
        const near = innerArc ? Math.sqrt(innerRadius * innerRadius - half * half) : innerRadius;
        let x0 = Infinity;
        let y0 = Infinity;
        let x1 = -Infinity;
        let y1 = -Infinity;
        for (let i = 0; i < 4; i++) {
            const across = i % 2 === 0 ? -half : half;
            const along = i < 2 ? near : outerRadius;
            const x = cx + along * rx - across * ry;
            const y = cy + along * ry + across * rx;
            x0 = Math.min(x0, x);
            y0 = Math.min(y0, y);
            x1 = Math.max(x1, x);
            y1 = Math.max(y1, y);
        }
        this.setBounds(x0, y0, x1, y1);
        return this;
    }

    turned(px: number, py: number, angle: number): ColumnOutline {
        this.twin ??= new ColumnOutline();
        const c = this.column;
        turnCentre(this.cx, this.cy, px, py, angle);
        return this.twin.set(
            turnedCentre.x,
            turnedCentre.y,
            c.startAngle + angle,
            c.endAngle + angle,
            c.columnWidth,
            c.innerRadius,
            c.outerRadius,
            c.axisInnerRadius,
            c.axisOuterRadius,
            c.isBeveled
        );
    }
}

/**
 * Visits the centres where a `width` × `height` box fits inside the outline inset by `inset`, nearest
 * `(nearX, nearY)` first, one per row of the outline, until `visit` accepts one. `false` when none is accepted.
 */
export function forEachOutlineSpot(
    outline: ItemOutline,
    width: number,
    height: number,
    nearX: number,
    nearY: number,
    inset: number,
    visit: (x: number, y: number) => boolean
): boolean {
    const { bounds } = outline;
    // Fine enough to find a box that fits within a few pixels of one height, in no more than ROW_LIMIT rows.
    const step = Math.max(1, bounds.height / ROW_LIMIT);
    const firstTop = bounds.y;
    const lastTop = bounds.y + bounds.height - height;
    if (lastTop < firstTop) return false;
    // Rows are stepped from the one centred on the anchor, so a box that fits there is found as it is.
    const anchorTop = nearY - height / 2;
    const below = Math.floor((anchorTop - firstTop) / step);
    let count = 0;
    for (let k = -below; anchorTop + k * step <= lastTop; k++) {
        if (count === ROW_LIMIT) break;
        const top = anchorTop + k * step;
        if (top < firstTop) continue;
        if (!outline.spanAcross(top, top + height, nearX, inset, rowSpan)) continue;
        if (rowSpan[1] - rowSpan[0] < width) continue;
        const x = Math.min(Math.max(nearX, rowSpan[0] + width / 2), rowSpan[1] - width / 2);
        const y = top + height / 2;
        spotX[count] = x;
        spotY[count] = y;
        spotDistance[count] = Math.hypot(x - nearX, y - nearY);
        spotReach[count] = Infinity;
        count++;
    }
    return visitNearest(count, visit);
}

/**
 * Visits the middle of the outline's span across each band `step` tall, inset by `inset`, nearest `(nearX, nearY)`
 * first, until `visit` accepts one. `false` when none is accepted.
 */
export function forEachOutlinePoint(
    outline: ItemOutline,
    step: number,
    nearX: number,
    nearY: number,
    inset: number,
    visit: (x: number, y: number) => boolean
): boolean {
    const { bounds } = outline;
    step = Math.max(1, step, bounds.height / ROW_LIMIT);
    let count = 0;
    for (let top = bounds.y; top + step <= bounds.y + bounds.height + EPSILON && count < ROW_LIMIT; top += step) {
        if (!outline.spanAcross(top, top + step, nearX, inset, rowSpan)) continue;
        const x = (rowSpan[0] + rowSpan[1]) / 2;
        const y = top + step / 2;
        spotX[count] = x;
        spotY[count] = y;
        spotDistance[count] = Math.hypot(x - nearX, y - nearY);
        spotReach[count] = Infinity;
        count++;
    }
    return visitNearest(count, visit);
}

// Rooms this much narrower than the widest still count as wide, so the nearest of them is taken.
const ROOM_WIDTH_TOLERANCE = 2;

/**
 * For each block height of whole lines, visits the centre of the widest room the inset outline has for it, nearest
 * `(nearX, nearY)` first, with how far that room reaches either way, until `visit` accepts one.
 */
export function forEachOutlineBlock(
    outline: ItemOutline,
    lineHeight: number,
    padY: number,
    nearX: number,
    nearY: number,
    inset: number,
    visit: (x: number, y: number, reach: number) => boolean
): boolean {
    const { bounds } = outline;
    // A block that never grows, or bounds it can never outgrow, would never end the search.
    if (lineHeight <= 0 || !Number.isFinite(lineHeight + bounds.y + bounds.height)) return false;
    const bottom = bounds.y + bounds.height + EPSILON;
    const step = Math.max(1, bounds.height / ROW_LIMIT);
    let count = 0;
    let lines = 0;
    while (count < ROW_LIMIT) {
        lines++;
        const height = lines * lineHeight + 2 * padY;
        if (bounds.y + height > bottom) break;
        let widest = 0;
        let nearest = Infinity;
        for (let top = bounds.y; top + height <= bottom; top += step) {
            if (!outline.spanAcross(top, top + height, nearX, inset, rowSpan)) continue;
            const width = rowSpan[1] - rowSpan[0];
            if (width < widest - ROOM_WIDTH_TOLERANCE) continue;
            const x = (rowSpan[0] + rowSpan[1]) / 2;
            const y = top + height / 2;
            const distance = Math.hypot(x - nearX, y - nearY);
            if (width <= widest + ROOM_WIDTH_TOLERANCE && distance >= nearest) continue;
            widest = Math.max(widest, width);
            nearest = distance;
            spotX[count] = x;
            spotY[count] = y;
            spotDistance[count] = distance;
            spotReach[count] = (lines * lineHeight) / 2;
        }
        if (widest > 0) count++;
    }
    return visitNearest(count, visit);
}

/** Visits the first `count` spots in order of distance, until `visit` accepts one. */
function visitNearest(count: number, visit: (x: number, y: number, reach: number) => boolean): boolean {
    // Selected in order rather than sorted, as the first spot is usually taken.
    for (let visited = 0; visited < count; visited++) {
        let best = -1;
        for (let i = 0; i < count; i++) {
            if (spotDistance[i] !== Infinity && (best < 0 || spotDistance[i] < spotDistance[best])) best = i;
        }
        spotDistance[best] = Infinity;
        if (visit(spotX[best], spotY[best], spotReach[best])) return true;
    }
    return false;
}

/** The room inside an outline relative to an anchor, held `padX`/`padY` clear of its inset edge, re-aimed in place. */
export class OutlineFitRegion implements FitRegion {
    extentAbove = 0;
    extentBelow = 0;
    private outline?: ItemOutline;
    private x = 0;
    private y = 0;
    private padX = 0;
    private padY = 0;
    private inset = 0;
    private symmetric = false;
    private readonly span: [number, number] = [0, 0];

    /**
     * `centred` holds the block centred on `(x, y)`, so it is drawn in the bands it was wrapped to; otherwise
     * the region offers all the room above and below, for a block hung from the outline's top. No more than
     * `reach` is offered either way. `symmetric` also holds each line centred on `x`.
     */
    set(
        outline: ItemOutline,
        x: number,
        y: number,
        padX: number,
        padY: number,
        inset: number,
        centred = true,
        reach = Infinity,
        symmetric = false
    ): this {
        this.outline = outline;
        this.symmetric = symmetric;
        this.x = x;
        this.y = y;
        this.padX = padX;
        this.padY = padY;
        this.inset = inset;
        const { span } = this;
        const found = outline.extentAlong(x, y, inset, span);
        // Allow the same rounding slack `contains` does, so a box the region offers is one the outline holds.
        let above = found ? Math.max(0, y - span[0] - padY + EPSILON) : 0;
        let below = found ? Math.max(0, span[1] - y - padY + EPSILON) : 0;
        if (centred) {
            above = Math.min(above, below);
            below = above;
        }
        this.extentAbove = Math.min(above, reach + EPSILON);
        this.extentBelow = Math.min(below, reach + EPSILON);
        return this;
    }

    spanAt(top: number, bottom: number): readonly [number, number] {
        const { outline, x, y, padX, padY, span } = this;
        if (!outline?.spanAcross(y + top - padY, y + bottom + padY, x, this.inset, span)) {
            return [0, 0];
        }
        const left = span[0] - x + padX - EPSILON;
        const right = span[1] - x - padX + EPSILON;
        if (this.symmetric) {
            const half = Math.max(0, Math.min(-left, right));
            return [-half, half];
        }
        if (left <= right) return [left, right];
        const mid = (left + right) / 2;
        return [mid, mid];
    }

    /** Drops the outline, so the scratch keeps no caller's item between solves. */
    release() {
        this.outline = undefined;
    }
}
