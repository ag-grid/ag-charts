import { clamp, isNumberEqual } from '../../data/numbers';
import { angleBetween, normalizeAngle360 } from '../../geometry/angle';
import { SceneChangeDetection } from '../../rendering/changeDetectable';
import { BBox } from '../bbox';
import { Path } from './path';

/** The angle, clamped to `minAngle..maxAngle`, at which an arc centred at `ct` reaches `t`. */
function arcAngleAt(t: number, ct: number, radius: number, minAngle: number, maxAngle: number) {
    return clamp(minAngle, Math.asin(clamp(-1, (t - ct) / radius, 1)), maxAngle);
}

/** The half-width at `t` of a column whose corner fillets are centred at `filletT`. */
function filletHalfWidth(t: number, filletT: number, halfWidth: number, radius: number) {
    if (t >= filletT) return halfWidth;
    return halfWidth - radius + Math.sqrt(Math.max(radius * radius - (t - filletT) ** 2, 0));
}

/** The `t` at which a fillet centred at (`filletX`, `filletT`) crosses a circle about the centre, moving away from it. */
function filletCircleCrossing(filletX: number, filletT: number, radius: number, circleRadius: number) {
    const centreDistance = Math.hypot(filletX, filletT);
    const cos = (circleRadius * circleRadius - centreDistance ** 2 - radius * radius) / (2 * radius * centreDistance);
    const angle = Math.atan2(filletT, filletX) - Math.acos(clamp(-1, cos, 1));
    return filletT + radius * Math.sin(angle);
}

function rotatePoint(x: number, y: number, rotation: number) {
    const radius = Math.hypot(x, y);
    const angle = Math.atan2(y, x);
    const rotated = angle + rotation;
    return {
        x: Math.cos(rotated) * radius,
        y: Math.sin(rotated) * radius,
    };
}

interface CircleIntersection {
    y: number;
    angle: number;
}

interface BevelGeometry {
    left: number;
    right: number;
    top: number;
    bottom: number;
    rotation: number;
}

/** `capX` is NaN unless the axis circle clips the corners of a straight end, which needs a second fillet. */
interface OuterFillets {
    halfWidth: number;
    radius: number;
    filletX: number;
    filletT: number;
    filletAngle: number;
    circleRadius: number;
    arcEndAngle: number;
    capX: number;
    capT: number;
}

export class RadialColumnShape<D = any> extends Path<D> {
    static override readonly className = 'RadialColumnShape';

    @SceneChangeDetection()
    isBeveled: boolean = true;

    @SceneChangeDetection()
    columnWidth: number = 0;

    @SceneChangeDetection()
    startAngle: number = 0;

    @SceneChangeDetection()
    endAngle: number = 0;

    @SceneChangeDetection()
    outerRadius: number = 0;

    @SceneChangeDetection()
    innerRadius: number = 0;

    @SceneChangeDetection()
    axisInnerRadius: number = 0;

    @SceneChangeDetection()
    axisOuterRadius: number = 0;

    /** Rounds the corners at the end of the stack furthest from {@link stackStartRadius}. */
    @SceneChangeDetection()
    cornerRadius: number = 0;

    /** The radius of the zero value the column's stack grows from. */
    @SceneChangeDetection()
    stackStartRadius: number = 0;

    @SceneChangeDetection()
    stackEndRadius: number = 0;

    private readonly outerFillets: OuterFillets = {
        halfWidth: 0,
        radius: 0,
        filletX: 0,
        filletT: 0,
        filletAngle: 0,
        circleRadius: 0,
        arcEndAngle: Number.NaN,
        capX: Number.NaN,
        capT: 0,
    };

    // A bevelled column starts its inner arc closer to the centre than `innerRadius`, outside the bounds.
    protected override hasBoundedSilhouette(): boolean {
        return false;
    }

    protected override computeBBox(): BBox {
        const { columnWidth } = this;
        const [innerRadius, outerRadius] = this.normalizeRadii(this.innerRadius, this.outerRadius);

        const rotation = this.getRotation();
        const left = -columnWidth / 2;
        const right = columnWidth / 2;
        const top = -outerRadius;
        const bottom = -innerRadius;

        let x0 = Infinity;
        let y0 = Infinity;
        let x1 = -Infinity;
        let y1 = -Infinity;

        for (let i = 0; i < 4; i += 1) {
            const { x, y } = rotatePoint(i % 2 === 0 ? left : right, i < 2 ? top : bottom, rotation);
            x0 = Math.min(x, x0);
            y0 = Math.min(y, y0);
            x1 = Math.max(x, x1);
            y1 = Math.max(y, y1);
        }

        return new BBox(x0, y0, x1 - x0, y1 - y0);
    }

    private getRotation() {
        const { startAngle, endAngle } = this;
        const midAngle = angleBetween(startAngle, endAngle);
        return normalizeAngle360(startAngle + midAngle / 2 + Math.PI / 2);
    }

    private normalizeRadii(innerRadius: number, outerRadius: number): [number, number] {
        if (innerRadius > outerRadius) {
            return [outerRadius, innerRadius];
        }
        return [innerRadius, outerRadius];
    }

    private silhouetteBBox: BBox | undefined = undefined;

    protected override getSilhouetteBBox(): BBox {
        this.updatePathIfDirty();
        this.silhouetteBBox ??= this.path.computeBBox();
        return this.silhouetteBBox;
    }

    override updatePath() {
        this.silhouetteBBox = undefined;
        const { isBeveled } = this;

        if (!this.updateRoundedPath()) {
            if (isBeveled) {
                this.updateBeveledPath();
            } else {
                this.updateRectangularPath();
            }
        }

        this.checkPathDirty();
    }

    private updateRectangularPath() {
        const { columnWidth, path } = this;
        const [innerRadius, outerRadius] = this.normalizeRadii(this.innerRadius, this.outerRadius);

        const left = -columnWidth / 2;
        const right = columnWidth / 2;
        const top = -outerRadius;
        const bottom = -innerRadius;

        const rotation = this.getRotation();
        const points = [
            [left, bottom],
            [left, top],
            [right, top],
            [right, bottom],
        ].map(([x, y]) => rotatePoint(x, y, rotation));

        path.clear(true);

        path.moveTo(points[0].x, points[0].y);
        path.lineTo(points[1].x, points[1].y);
        path.lineTo(points[2].x, points[2].y);
        path.lineTo(points[3].x, points[3].y);

        path.closePath();
    }

    private calculateCircleIntersection(x: number, radiusSquared: number): CircleIntersection | null {
        const xSquared = x * x;
        if (radiusSquared < xSquared) {
            return null;
        }
        const y = -Math.sqrt(radiusSquared - xSquared);
        const angle = Math.atan2(y, x);
        return { y, angle };
    }

    private calculateBothIntersections(left: number, right: number, radius: number) {
        const radiusSquared = radius * radius;
        const leftInt = this.calculateCircleIntersection(left, radiusSquared);
        const rightInt = this.calculateCircleIntersection(right, radiusSquared);

        if (!leftInt || !rightInt) {
            return null;
        }

        return { left: leftInt, right: rightInt };
    }

    private moveToRotated(x: number, y: number, rotation: number) {
        const point = rotatePoint(x, y, rotation);
        this.path.moveTo(point.x, point.y);
    }

    private lineToRotated(x: number, y: number, rotation: number) {
        const point = rotatePoint(x, y, rotation);
        this.path.lineTo(point.x, point.y);
    }

    /** Draws the axis outer circle from `rightAngle` back to `leftAngle`, cut straight across at `top` if it reaches it. */
    private arcAxisOuter(rightAngle: number, leftAngle: number, top: number, rotation: number) {
        const { path, axisOuterRadius } = this;
        const topIntersectionSquared = axisOuterRadius * axisOuterRadius - top * top;

        if (topIntersectionSquared <= 0) {
            path.arc(0, 0, axisOuterRadius, rotation + rightAngle, rotation + leftAngle, true);
            return;
        }

        const topIntersectionX = Math.sqrt(topIntersectionSquared);
        path.arc(0, 0, axisOuterRadius, rotation + rightAngle, rotation + Math.atan2(top, topIntersectionX), true);
        this.lineToRotated(-topIntersectionX, top, rotation);
        path.arc(0, 0, axisOuterRadius, rotation + Math.atan2(top, -topIntersectionX), rotation + leftAngle, true);
    }

    /** Draws the part of a column, wider than the axis outer circle at `bottom`, that lies inside that circle. */
    private drawOuterCircleBand(bottom: number, top: number, rotation: number) {
        const { axisOuterRadius } = this;
        if (bottom >= axisOuterRadius) return;

        const x = Math.sqrt(axisOuterRadius * axisOuterRadius - bottom * bottom);
        this.moveToRotated(-x, -bottom, rotation);
        this.lineToRotated(x, -bottom, rotation);
        this.arcAxisOuter(Math.atan2(-bottom, x), Math.atan2(-bottom, -x), -top, rotation);
        this.path.closePath();
    }

    private getEffectiveCornerRadius() {
        const { cornerRadius, columnWidth, stackStartRadius, stackEndRadius } = this;
        const radius = Math.min(cornerRadius, columnWidth / 2, Math.abs(stackEndRadius - stackStartRadius));
        return radius > 0 ? radius : 0;
    }

    /**
     * Draws each segment as the part of one column, running from the stack start to the stack end and rounded
     * at the stack end, that lies within the segment's radii. Returns false when the column is not rounded.
     */
    private updateRoundedPath() {
        const cornerRadius = this.getEffectiveCornerRadius();
        if (cornerRadius === 0) return false;

        const [innerRadius, outerRadius] = this.normalizeRadii(this.innerRadius, this.outerRadius);
        const rotation = this.getRotation();

        if (this.stackEndRadius > this.stackStartRadius) {
            return this.updateOuterRoundedPath(cornerRadius, innerRadius, outerRadius, rotation);
        }
        this.updateInnerRoundedPath(cornerRadius, innerRadius, outerRadius, rotation);
        return true;
    }

    private updateOuterRoundedPath(radius: number, innerRadius: number, outerRadius: number, rotation: number) {
        const { columnWidth, isBeveled, axisInnerRadius, axisOuterRadius, stackEndRadius, path } = this;
        const fillets = this.outerFillets;

        const halfWidth = columnWidth / 2;
        const filletX = halfWidth - radius;
        const circleRadius = isBeveled ? axisOuterRadius : Infinity;
        const capT = stackEndRadius - radius;
        const filletCircleRadius = circleRadius - radius;

        fillets.halfWidth = halfWidth;
        fillets.radius = radius;
        fillets.filletX = filletX;
        fillets.circleRadius = circleRadius;
        fillets.capT = capT;
        fillets.capX = Number.NaN;
        fillets.arcEndAngle = Number.NaN;

        if (filletX * filletX + capT * capT <= filletCircleRadius * filletCircleRadius) {
            fillets.filletT = capT;
            fillets.filletAngle = Math.PI / 2;
        } else {
            if (filletCircleRadius <= filletX) return false;
            fillets.filletT = Math.sqrt(filletCircleRadius * filletCircleRadius - filletX * filletX);
            fillets.filletAngle = Math.atan2(fillets.filletT, filletX);
            if (capT < filletCircleRadius) {
                fillets.capX = Math.sqrt(filletCircleRadius * filletCircleRadius - capT * capT);
                fillets.arcEndAngle = Math.atan2(capT, fillets.capX);
            } else {
                fillets.arcEndAngle = Math.PI / 2;
            }
        }

        const top = Math.min(outerRadius, stackEndRadius, circleRadius);
        path.clear(true);
        if (innerRadius >= top) return true;

        const onInnerCircle = isBeveled && halfWidth <= innerRadius && isNumberEqual(innerRadius, axisInnerRadius);
        const start = onInnerCircle ? this.innerCircleCrossing(innerRadius) : innerRadius;
        const x = this.outerFilletsX(start);
        this.moveToRotated(-x, -start, rotation);
        if (onInnerCircle) {
            path.arc(0, 0, innerRadius, rotation + Math.atan2(-start, -x), rotation + Math.atan2(-start, x), false);
        } else {
            this.lineToRotated(x, -start, rotation);
        }

        const { filletT, filletAngle, arcEndAngle, capX } = fillets;
        if (start < filletT) this.lineToRotated(halfWidth, -Math.min(top, filletT), rotation);
        this.arcSpan(filletX, filletT, radius, 0, filletAngle, start, top, false, rotation);
        if (!Number.isNaN(arcEndAngle)) {
            this.arcSpan(0, 0, circleRadius, filletAngle, arcEndAngle, start, top, false, rotation);
        }
        if (!Number.isNaN(capX)) {
            this.arcSpan(capX, capT, radius, arcEndAngle, Math.PI / 2, start, top, false, rotation);
        }

        this.lineToRotated(-this.outerFilletsX(top), -top, rotation);

        if (!Number.isNaN(capX)) {
            this.arcSpan(capX, capT, radius, arcEndAngle, Math.PI / 2, top, start, true, rotation);
        }
        if (!Number.isNaN(arcEndAngle)) {
            this.arcSpan(0, 0, circleRadius, filletAngle, arcEndAngle, top, start, true, rotation);
        }
        this.arcSpan(filletX, filletT, radius, 0, filletAngle, top, start, true, rotation);

        path.closePath();
        return true;
    }

    /** The half-width at `t` of a column rounded at its outer end, per {@link outerFillets}. */
    private outerFilletsX(t: number) {
        const { halfWidth, radius, filletX, filletT, filletAngle, circleRadius, arcEndAngle, capX, capT } =
            this.outerFillets;
        if (t <= filletT) return halfWidth;
        if (t <= filletT + radius * Math.sin(filletAngle)) {
            return filletX + Math.sqrt(Math.max(radius * radius - (t - filletT) ** 2, 0));
        }
        if (Number.isNaN(arcEndAngle)) return filletX;
        if (Number.isNaN(capX) || t <= circleRadius * Math.sin(arcEndAngle)) {
            return Math.sqrt(Math.max(circleRadius * circleRadius - t * t, 0));
        }
        return capX + Math.sqrt(Math.max(radius * radius - (t - capT) ** 2, 0));
    }

    /** The `t` at which the axis inner circle crosses the side or first corner fillet of {@link outerFillets}. */
    private innerCircleCrossing(circleRadius: number) {
        const { halfWidth, radius, filletX, filletT } = this.outerFillets;
        const circleRadiusSquared = circleRadius * circleRadius;
        if (halfWidth * halfWidth + filletT * filletT >= circleRadiusSquared) {
            return Math.sqrt(circleRadiusSquared - halfWidth * halfWidth);
        }
        return filletCircleCrossing(filletX, filletT, radius, circleRadius);
    }

    /** The `t` beyond which a column rounded at its inner end by fillets centred at `filletT` leaves the axis outer circle. */
    private innerFilletsOuterCrossing(halfWidth: number, radius: number, filletX: number, filletT: number) {
        const { axisOuterRadius } = this;
        const circleRadiusSquared = axisOuterRadius * axisOuterRadius;
        if (halfWidth * halfWidth + filletT * filletT <= circleRadiusSquared) {
            return Math.sqrt(circleRadiusSquared - halfWidth * halfWidth);
        }
        const filletBottom = filletT - radius;
        if (filletX * filletX + filletBottom * filletBottom >= circleRadiusSquared) return filletBottom;
        return filletCircleCrossing(filletX, filletT, radius, axisOuterRadius);
    }

    private updateInnerRoundedPath(radius: number, innerRadius: number, outerRadius: number, rotation: number) {
        const { columnWidth, isBeveled, axisInnerRadius, axisOuterRadius, stackEndRadius, path } = this;

        const halfWidth = columnWidth / 2;
        const filletX = halfWidth - radius;
        const left = -halfWidth;
        const right = halfWidth;
        // A column ending on the axis inner circle is filleted against that circle, as the bevel follows it.
        const onCircle = isBeveled && axisInnerRadius > halfWidth && isNumberEqual(stackEndRadius, axisInnerRadius);
        const filletT = onCircle
            ? Math.sqrt((axisInnerRadius + radius) ** 2 - filletX * filletX)
            : stackEndRadius + radius;

        path.clear(true);
        if (innerRadius >= outerRadius) return;

        const onInnerCircle = onCircle && isNumberEqual(innerRadius, axisInnerRadius);
        const start = onInnerCircle ? filletT - radius : innerRadius;
        const crossing = isBeveled ? this.innerFilletsOuterCrossing(halfWidth, radius, filletX, filletT) : Infinity;
        if (start >= crossing) {
            this.drawOuterCircleBand(start, outerRadius, rotation);
            return;
        }

        if (onInnerCircle) {
            const tangentAngle = Math.atan2(filletT, filletX);
            this.moveToRotated(-filletX, -start, rotation);
            this.arcRotated(-filletX, filletT, radius, -Math.PI / 2, -tangentAngle, rotation);
            this.arcRotated(0, 0, axisInnerRadius, Math.PI - tangentAngle, tangentAngle, rotation);
            this.arcRotated(filletX, filletT, radius, tangentAngle - Math.PI, -Math.PI / 2, rotation);
        } else {
            const x = filletHalfWidth(start, filletT, halfWidth, radius);
            this.moveToRotated(-x, -start, rotation);
            this.lineToRotated(x, -start, rotation);
        }

        const end = Math.min(outerRadius, filletT, crossing);
        this.arcSpan(filletX, filletT, radius, -Math.PI / 2, 0, start, end, false, rotation);

        if (crossing < Math.min(outerRadius, filletT)) {
            const x = Math.sqrt(axisOuterRadius * axisOuterRadius - crossing * crossing);
            this.arcAxisOuter(Math.atan2(-crossing, x), Math.atan2(-crossing, -x), -outerRadius, rotation);
        } else if (outerRadius > filletT) {
            const geometry: BevelGeometry = { left, right, top: -outerRadius, bottom: -innerRadius, rotation };
            const isTouchingOuter = isBeveled && isNumberEqual(outerRadius, axisOuterRadius);
            const topCornersBreach = isBeveled && Math.hypot(right, outerRadius) > axisOuterRadius;
            this.drawTop(
                geometry,
                outerRadius,
                isTouchingOuter ? this.calculateBothIntersections(left, right, outerRadius) : null,
                topCornersBreach ? this.calculateBothIntersections(left, right, axisOuterRadius) : null
            );
            if (start < filletT) this.lineToRotated(left, -filletT, rotation);
        } else {
            this.lineToRotated(-filletHalfWidth(end, filletT, halfWidth, radius), -end, rotation);
        }

        this.arcSpan(filletX, filletT, radius, -Math.PI / 2, 0, end, start, true, rotation);
        path.closePath();
    }

    /**
     * Draws the part of an arc between `fromT` and `toT`, where `t` rises with the angle between `minAngle` and
     * `maxAngle`, on the right side of the column or mirrored onto its left.
     */
    private arcSpan(
        cx: number,
        ct: number,
        radius: number,
        minAngle: number,
        maxAngle: number,
        fromT: number,
        toT: number,
        mirrored: boolean,
        rotation: number
    ) {
        const a0 = arcAngleAt(fromT, ct, radius, minAngle, maxAngle);
        const a1 = arcAngleAt(toT, ct, radius, minAngle, maxAngle);
        if (Math.abs(a1 - a0) < 1e-9) return;

        if (mirrored) {
            this.arcRotated(-cx, ct, radius, Math.PI - a0, Math.PI - a1, rotation);
        } else {
            this.arcRotated(cx, ct, radius, a0, a1, rotation);
        }
    }

    /** Draws an arc given in the column's frame, with angles measured from `x` towards `t`. */
    private arcRotated(cx: number, ct: number, radius: number, a0: number, a1: number, rotation: number) {
        const cos = Math.cos(rotation);
        const sin = Math.sin(rotation);
        this.path.arc(cx * cos + ct * sin, cx * sin - ct * cos, radius, rotation - a0, rotation - a1, a1 > a0);
    }

    private drawTop(
        geometry: BevelGeometry,
        outerRadius: number,
        outer: { left: CircleIntersection; right: CircleIntersection } | null,
        axisOuter: { left: CircleIntersection; right: CircleIntersection } | null
    ) {
        const { path } = this;
        const { left, right, top, rotation } = geometry;
        if (outer) {
            // Simple outer arc case
            this.lineToRotated(right, outer.right.y, rotation);
            path.arc(0, 0, outerRadius, rotation + outer.right.angle, rotation + outer.left.angle, true);
        } else if (axisOuter) {
            // Corner clipping case
            this.lineToRotated(right, axisOuter.right.y, rotation);
            this.arcAxisOuter(axisOuter.right.angle, axisOuter.left.angle, top, rotation);
        } else {
            // Straight top case
            this.lineToRotated(right, top, rotation);
            this.lineToRotated(left, top, rotation);
        }
    }

    private updateBeveledPath() {
        // Like updateRectangularPath(), but an edge that sits on the inner or outer radius, or a
        // corner breaching one, follows that arc instead of running straight.

        const { columnWidth, path, axisInnerRadius, axisOuterRadius } = this;
        const [innerRadius, outerRadius] = this.normalizeRadii(this.innerRadius, this.outerRadius);

        const left = -columnWidth / 2;
        const right = columnWidth / 2;
        const top = -outerRadius;
        const bottom = -innerRadius;
        const rotation = this.getRotation();

        const isTouchingInner = isNumberEqual(innerRadius, axisInnerRadius);
        if (!isTouchingInner && Math.hypot(right, innerRadius) > axisOuterRadius) {
            path.clear(true);
            this.drawOuterCircleBand(innerRadius, outerRadius, rotation);
            return;
        }

        const isTouchingOuter = isNumberEqual(outerRadius, axisOuterRadius);
        const topCornersBreach = Math.hypot(left, top) > axisOuterRadius || Math.hypot(right, top) > axisOuterRadius;

        // Early exit if no bevelling needed
        if (!isTouchingInner && !isTouchingOuter && !topCornersBreach) {
            this.updateRectangularPath();
            return;
        }

        // Calculate only the intersections we need
        const inner = isTouchingInner ? this.calculateBothIntersections(left, right, innerRadius) : null;
        const outer = isTouchingOuter ? this.calculateBothIntersections(left, right, outerRadius) : null;
        const axisOuter = topCornersBreach ? this.calculateBothIntersections(left, right, axisOuterRadius) : null;

        // Single validation point: if expected intersections are missing, fall back
        if ((isTouchingInner && !inner) || (isTouchingOuter && !outer) || (topCornersBreach && !axisOuter)) {
            this.updateRectangularPath();
            return;
        }

        path.clear(true);
        const geometry: BevelGeometry = { left, right, top, bottom, rotation };

        // Walk clockwise around the shape starting from bottom-left
        // 1. Start at bottom-left corner
        if (inner) {
            this.moveToRotated(left, inner.left.y, rotation);
        } else {
            this.moveToRotated(left, bottom, rotation);
        }

        // 2. Bottom edge (horizontal)
        if (inner) {
            path.arc(0, 0, innerRadius, rotation + inner.left.angle, rotation + inner.right.angle, false);
        } else {
            this.lineToRotated(right, bottom, rotation);
        }

        // 3. Right edge (vertical) + Top edge (horizontal with potential clipping)
        this.drawTop(geometry, outerRadius, outer, axisOuter);

        // 4. Left edge (implicit via closePath)
        path.closePath();
    }
}

export function getRadialColumnWidth(
    startAngle: number,
    endAngle: number,
    axisOuterRadius: number,
    columnWidthRatio: number,
    maxColumnWidthRatio: number
) {
    const rotation = angleBetween(startAngle, endAngle);

    const pad = (rotation * (1 - columnWidthRatio)) / 2;
    startAngle += pad;
    endAngle -= pad;

    if (rotation < 1e-3) {
        return 2 * axisOuterRadius * maxColumnWidthRatio;
    }

    if (rotation >= 2 * Math.PI) {
        const midAngle = startAngle + rotation / 2;
        startAngle = midAngle - Math.PI;
        endAngle = midAngle + Math.PI;
    }

    const startX = axisOuterRadius * Math.cos(startAngle);
    const startY = axisOuterRadius * Math.sin(startAngle);
    const endX = axisOuterRadius * Math.cos(endAngle);
    const endY = axisOuterRadius * Math.sin(endAngle);

    const colWidth = Math.floor(Math.hypot(startX - endX, startY - endY));
    const maxWidth = 2 * axisOuterRadius * maxColumnWidthRatio;

    return Math.max(1, Math.min(maxWidth, colWidth));
}
