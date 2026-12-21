import { getPath2D } from '../dom/globalsProxy';
import { normalizeAngle360 } from '../geometry/angle';
import { bezier2DDistance, bezier2DExtrema, bezier2DRadiusOfCurvature, evaluateBezier } from '../geometry/bezier';
import { lineDistanceSquared } from '../geometry/distance';
import { parseSvg } from '../rendering/svg';
import { BBox } from './bbox';

enum Command {
    Move,
    Line,
    Curve,
    ClosePath,
}

export class ExtendedPath2D {
    // The methods of this class will likely be called many times per animation frame,
    // and any allocation can trigger a GC cycle during animation, so we attempt
    // to minimize the number of allocations.

    private path2d: Path2D;

    constructor() {
        const Path2DCtor = getPath2D();
        this.path2d = new Path2DCtor();
    }

    private previousCommands: Command[] = [];
    private previousParams: number[] = [];
    private previousClosedPath: boolean = false;
    commands: Command[] = [];
    params: number[] = [];
    commandsLength: number = 0;
    private paramsLength: number = 0;
    // Lazily derived from the commands; invalidated via `derivedLength`.
    private flattenedPath2Ds?: Map<number, Path2D>;
    private cachedMinCurveRadius = Number.NaN;
    private derivedLength = -1;
    // A lower bound of minCurveRadius() known without sampling, valid only for the commands it was set against.
    private curveRadiusFloor = -Infinity;
    private curveRadiusFloorLength = -1;

    // The end segments (from x, y, to x, y) of the open runs of lines, found once per build of the path.
    // Only a path that has a gapped butt-end cut drawn allocates it.
    openEnds?: number[];
    openEndsLength = 0;
    // The commands length the ends were found at, or -1 while they are stale. Commands are only ever appended between clears.
    openEndsAt = -1;

    cx = Number.NaN;
    cy = Number.NaN;
    sx = Number.NaN;
    sy = Number.NaN;
    openedPath: boolean = false;
    closedPath: boolean = false;

    isEmpty() {
        return this.commandsLength === 0;
    }

    isDirty() {
        return (
            this.closedPath !== this.previousClosedPath ||
            this.previousCommands.length !== this.commandsLength ||
            this.previousParams.length !== this.paramsLength ||
            this.previousCommands.toString() !== this.commands.slice(0, this.commandsLength).toString() ||
            this.previousParams.toString() !== this.params.slice(0, this.paramsLength).toString()
        );
    }

    getPath2D() {
        return this.path2d;
    }

    moveTo(x: number, y: number) {
        this.openedPath = true;
        this.sx = x;
        this.sy = y;
        this.cx = x;
        this.cy = y;
        this.path2d.moveTo(x, y);
        this.commands[this.commandsLength++] = Command.Move;
        this.params[this.paramsLength++] = x;
        this.params[this.paramsLength++] = y;
    }

    lineTo(x: number, y: number) {
        if (this.openedPath) {
            this.cx = x;
            this.cy = y;
            this.path2d.lineTo(x, y);
            this.commands[this.commandsLength++] = Command.Line;
            this.params[this.paramsLength++] = x;
            this.params[this.paramsLength++] = y;
        } else {
            this.moveTo(x, y);
        }
    }

    cubicCurveTo(cx1: number, cy1: number, cx2: number, cy2: number, x: number, y: number) {
        if (!this.openedPath) {
            this.moveTo(cx1, cy1);
        }
        this.path2d.bezierCurveTo(cx1, cy1, cx2, cy2, x, y);
        this.commands[this.commandsLength++] = Command.Curve;
        this.params[this.paramsLength++] = cx1;
        this.params[this.paramsLength++] = cy1;
        this.params[this.paramsLength++] = cx2;
        this.params[this.paramsLength++] = cy2;
        this.params[this.paramsLength++] = x;
        this.params[this.paramsLength++] = y;
    }

    closePath() {
        if (this.openedPath) {
            this.cx = this.sx;
            this.cy = this.sy;
            this.sx = Number.NaN;
            this.sy = Number.NaN;
            this.path2d.closePath();
            this.commands[this.commandsLength++] = Command.ClosePath;
            this.openedPath = false;
            this.closedPath = true;
        }
    }

    rect(x: number, y: number, width: number, height: number) {
        this.moveTo(x, y);
        this.lineTo(x + width, y);
        this.lineTo(x + width, y + height);
        this.lineTo(x, y + height);
        this.closePath();
    }

    roundRect(x: number, y: number, width: number, height: number, radii: number) {
        // Newer API - so support is limited
        // https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/roundRect
        radii = Math.min(radii, width / 2, height / 2);
        this.moveTo(x, y + radii);
        this.arc(x + radii, y + radii, radii, Math.PI, 1.5 * Math.PI);
        this.lineTo(x + radii, y);
        this.lineTo(x + width - radii, y);
        this.arc(x + width - radii, y + radii, radii, 1.5 * Math.PI, 2 * Math.PI);
        this.lineTo(x + width, y + radii);
        this.lineTo(x + width, y + height - radii);
        this.arc(x + width - radii, y + height - radii, radii, 0, Math.PI / 2);
        this.lineTo(x + width - radii, y + height);
        this.lineTo(x + radii, y + height);
        this.arc(x + +radii, y + height - radii, radii, Math.PI / 2, Math.PI);
        this.lineTo(x, y + height - radii);
        this.closePath();
    }

    ellipse(
        cx: number,
        cy: number,
        rx: number,
        ry: number,
        rotation: number,
        sAngle: number,
        eAngle: number,
        counterClockwise: boolean = false
    ) {
        const r = rx;
        const scaleY = ry / rx;
        const mxx = Math.cos(rotation);
        const myx = Math.sin(rotation);
        const mxy = -scaleY * myx;
        const myy = scaleY * mxx;

        const x0 = r * Math.cos(sAngle);
        const y0 = r * Math.sin(sAngle);
        const sx = cx + mxx * x0 + mxy * y0;
        const sy = cy + myx * x0 + myy * y0;
        const distanceSquared = (sx - this.cx) ** 2 + (sy - this.cy) ** 2;
        if (!this.openedPath) {
            this.moveTo(sx, sy);
        } else if (distanceSquared > 1e-6) {
            this.lineTo(sx, sy);
        }

        let sweep = counterClockwise ? -normalizeAngle360(sAngle - eAngle) : normalizeAngle360(eAngle - sAngle);
        if (Math.abs(Math.abs(eAngle - sAngle) - 2 * Math.PI) < 1e-6 && sweep < 2 * Math.PI) {
            sweep += 2 * Math.PI * (counterClockwise ? -1 : 1);
        }

        const arcSections = Math.max(Math.ceil(Math.abs(sweep) / (Math.PI / 2)), 1);

        const step = sweep / arcSections;
        const h = (4 / 3) * Math.tan(step / 4);

        for (let i = 0; i < arcSections; i += 1) {
            const a0 = sAngle + step * (i + 0);
            const a1 = sAngle + step * (i + 1);

            // "Approximation of circular arcs by cubic polynomials",
            // Michael Goldapp, Computer Aided Geometric Design 8 (1991) 227-238
            const rSinStart = r * Math.sin(a0);
            const rCosStart = r * Math.cos(a0);
            const rSinEnd = r * Math.sin(a1);
            const rCosEnd = r * Math.cos(a1);

            const cp1x = rCosStart - h * rSinStart;
            const cp1y = rSinStart + h * rCosStart;
            const cp2x = rCosEnd + h * rSinEnd;
            const cp2y = rSinEnd - h * rCosEnd;
            const cp3x = rCosEnd;
            const cp3y = rSinEnd;

            this.cubicCurveTo(
                cx + mxx * cp1x + mxy * cp1y,
                cy + myx * cp1x + myy * cp1y,
                cx + mxx * cp2x + mxy * cp2y,
                cy + myx * cp2x + myy * cp2y,
                cx + mxx * cp3x + mxy * cp3y,
                cy + myx * cp3x + myy * cp3y
            );
        }
    }

    arc(x: number, y: number, r: number, sAngle: number, eAngle: number, counterClockwise?: boolean) {
        this.ellipse(x, y, r, r, 0, sAngle, eAngle, counterClockwise);
    }

    appendSvg(svg: string) {
        const parts = parseSvg(svg);
        if (parts == null) return false;

        let sx = 0; // start of path x
        let sy = 0; // start of path y

        let cx: number; // current point x
        let cy: number; // current point y

        let cpx: number = 0;
        let cpy: number = 0;

        for (const { command, params } of parts) {
            cx ??= params[0];
            cy ??= params[1];

            const relative = command === command.toLowerCase();
            const dx = relative ? cx : 0;
            const dy = relative ? cy : 0;

            // straight lines - L, l, H, h, V and v
            // cubic curves - C, c, S and s
            // quadratic curves - Q, q, T and t
            // elliptical arc - A and a

            switch (command.toLowerCase()) {
                case 'm':
                    this.moveTo(dx + params[0], dy + params[1]);
                    cx = dx + params[0];
                    cy = dy + params[1];

                    sx = cx;
                    sy = cy;
                    break;

                case 'c':
                    this.cubicCurveTo(
                        dx + params[0],
                        dy + params[1],
                        dx + params[2],
                        dy + params[3],
                        dx + params[4],
                        dy + params[5]
                    );
                    cpx = dx + params[2];
                    cpy = dy + params[3];

                    cx = dx + params[4];
                    cy = dy + params[5];

                    break;

                case 's':
                    this.cubicCurveTo(
                        cx + cx - cpx,
                        cy + cy - cpy,
                        dx + params[0],
                        dy + params[1],
                        dx + params[2],
                        dy + params[3]
                    );

                    cpx = dx + params[0];
                    cpy = dy + params[1];

                    cx = dx + params[2];
                    cy = dy + params[3];

                    break;

                case 'q':
                    this.cubicCurveTo(
                        (dx + 2 * params[0]) / 3,
                        (dy + 2 * params[1]) / 3,
                        (2 * params[0] + params[2]) / 3,
                        (2 * params[1] + params[3]) / 3,
                        params[2],
                        params[3]
                    );

                    cpx = params[0];
                    cpy = params[1];

                    cx = params[2];
                    cy = params[3];

                    break;

                case 't':
                    this.cubicCurveTo(
                        (cx + 2 * (cx + cx - cpx)) / 3,
                        (cy + 2 * (cy + cy - cpy)) / 3,
                        (2 * (cx + cx - cpx) + params[0]) / 3,
                        (2 * (cy + cy - cpy) + params[1]) / 3,
                        params[0],
                        params[1]
                    );

                    cpx = cx + cx - cpx;
                    cpy = cy + cy - cpy;

                    cx = params[0];
                    cy = params[1];

                    break;

                case 'a':
                    this.svgEllipse(
                        cx,
                        cy,
                        params[0],
                        params[1],
                        (params[2] * Math.PI) / 180,
                        params[3],
                        params[4],
                        dx + params[5],
                        dy + params[6]
                    );

                    cx = dx + params[5];
                    cy = dy + params[6];

                    break;

                case 'h':
                    this.lineTo(dx + params[0], cy);
                    cx = dx + params[0];

                    break;

                case 'l':
                    this.lineTo(dx + params[0], dy + params[1]);
                    cx = dx + params[0];
                    cy = dy + params[1];

                    break;

                case 'v':
                    this.lineTo(cx, dy + params[0]);
                    cy = dy + params[0];

                    break;

                case 'z':
                    this.closePath();
                    cx = sx;
                    cy = sy;

                    break;

                default:
                    throw new Error(`Could not translate command '${command}' with '${params.join(' ')}'`);
            }
        }

        return true;
    }

    private svgEllipse(
        x1: number,
        y1: number,
        rx: number,
        ry: number,
        rotation: number,
        fA: number,
        fS: number,
        x2: number,
        y2: number
    ) {
        // https://www.w3.org/TR/SVG/implnote.html#ArcConversionEndpointToCenter
        // https://www.w3.org/TR/SVG/implnote.html#ArcImplementationNotes
        // https://www.w3.org/TR/SVG11/paths.html#PathDataEllipticalArcCommands
        rx = Math.abs(rx);
        ry = Math.abs(ry);

        // half differences
        const dx = (x1 - x2) / 2;
        const dy = (y1 - y2) / 2;

        const sin = Math.sin(rotation);
        const cos = Math.cos(rotation);

        // rotate the coordinate differences
        const rotX = cos * dx + sin * dy;
        const rotY = -sin * dx + cos * dy;

        // normalise by radii
        const normX = rotX / rx;
        const normY = rotY / ry;
        let scale = normX * normX + normY * normY;
        let cx = (x1 + x2) / 2;
        let cy = (y1 + y2) / 2;

        // control points
        let cpx = 0;
        let cpy = 0;

        if (scale >= 1) {
            // scale radii if necessary
            scale = Math.sqrt(scale);
            rx *= scale;
            ry *= scale;
        } else {
            // correct centre using the flag values
            scale = Math.sqrt(1 / scale - 1);
            if (fA === fS) scale = -scale;

            cpx = scale * rx * normY;
            cpy = -scale * ry * normX;

            cx += cos * cpx - sin * cpy;
            cy += sin * cpx + cos * cpy;
        }

        const sAngle = Math.atan2((rotY - cpy) / ry, (rotX - cpx) / rx);
        const deltaTheta = Math.atan2((-rotY - cpy) / ry, (-rotX - cpx) / rx) - sAngle;
        const eAngle = sAngle + deltaTheta;
        const counterClockwise = fS === 0;

        this.ellipse(cx, cy, rx, ry, rotation, sAngle, eAngle, counterClockwise);
    }

    clear(trackChanges?: boolean) {
        if (trackChanges) {
            this.previousCommands = this.commands.slice(0, this.commandsLength);
            this.previousParams = this.params.slice(0, this.paramsLength);
            this.previousClosedPath = this.closedPath;
            // Create new arrays since previous now holds references to the old ones
            this.commands = [];
            this.params = [];
            this.commandsLength = 0;
            this.paramsLength = 0;
        } else {
            // Reset length fields instead of clearing arrays
            this.commandsLength = 0;
            this.paramsLength = 0;
        }
        const Path2DCtor = getPath2D();
        this.path2d = new Path2DCtor();
        this.openedPath = false;
        this.closedPath = false;
        this.derivedLength = -1;
        this.curveRadiusFloorLength = -1;
        this.openEndsAt = -1;
    }

    isPointInPath(x: number, y: number): boolean {
        const commands = this.commands;
        const params = this.params;
        const cn = this.commandsLength;
        // Even-odd rule along the horizontal ray running left from the point. Every edge is counted under the
        // half-open rule, so a vertex or curve join lying on the ray is counted by exactly one of its edges.
        // the starting point of the  current path
        let sx: number = Number.NaN;
        let sy: number = Number.NaN;
        // the previous point of the current path
        let px = 0;
        let py = 0;
        let crossings = 0;

        for (let ci = 0, pi = 0; ci < cn; ci++) {
            switch (commands[ci]) {
                case Command.Move:
                    crossings += rayCrossesLine(px, py, sx, sy, x, y);
                    px = params[pi++];
                    sx = px;
                    py = params[pi++];
                    sy = py;
                    break;
                case Command.Line:
                    crossings += rayCrossesLine(px, py, params[pi++], params[pi++], x, y);
                    px = params[pi - 2];
                    py = params[pi - 1];
                    break;
                case Command.Curve:
                    crossings += rayCrossesCubic(
                        px,
                        py,
                        params[pi++],
                        params[pi++],
                        params[pi++],
                        params[pi++],
                        params[pi++],
                        params[pi++],
                        x,
                        y
                    );
                    px = params[pi - 2];
                    py = params[pi - 1];
                    break;
                case Command.ClosePath:
                    crossings += rayCrossesLine(px, py, sx, sy, x, y);
                    // Closing moves the current point back to the subpath start, so a following Move
                    // must not count the closing edge a second time.
                    px = sx;
                    py = sy;
                    break;
            }
        }

        return crossings % 2 === 1;
    }

    distanceSquared(x: number, y: number): number {
        let best = Infinity;
        const commands = this.commands;
        const params = this.params;
        const cn = this.commandsLength;
        // the starting point of the  current path
        let sx: number = Number.NaN;
        let sy: number = Number.NaN;
        // the previous point of the current path
        let cx = 0;
        let cy = 0;

        for (let ci = 0, pi = 0; ci < cn; ci++) {
            switch (commands[ci]) {
                case Command.Move:
                    cx = sx = params[pi++];
                    cy = sy = params[pi++];
                    break;
                case Command.Line: {
                    const x0 = cx;
                    const y0 = cy;
                    cx = params[pi++];
                    cy = params[pi++];
                    best = lineDistanceSquared(x, y, x0, y0, cx, cy, best);
                    break;
                }
                case Command.Curve: {
                    const cp0x = cx;
                    const cp0y = cy;
                    const cp1x = params[pi++];
                    const cp1y = params[pi++];
                    const cp2x = params[pi++];
                    const cp2y = params[pi++];
                    cx = params[pi++];
                    cy = params[pi++];
                    best = Math.min(best, bezier2DDistance(cp0x, cp0y, cp1x, cp1y, cp2x, cp2y, cx, cy, x, y) ** 2);
                    break;
                }
                case Command.ClosePath:
                    best = lineDistanceSquared(x, y, cx, cy, sx, sy, best);
                    break;
            }
        }

        return best;
    }

    // https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/d
    toSVG(transform: (x: number, y: number) => { x: number; y: number } = (x, y) => ({ x, y })): string {
        const buffer: (string | number)[] = [];
        const { commands, params } = this;

        const addCommand = (command: string, count: number) => {
            buffer.push(command);
            for (let i = 0; i < count; i += 2) {
                const { x, y } = transform(params[pi++], params[pi++]);
                buffer.push(x, y);
            }
        };

        let pi = 0;
        for (let ci = 0; ci < this.commandsLength; ci++) {
            const command = commands[ci];
            switch (command) {
                case Command.Move:
                    addCommand('M', 2);
                    break;
                case Command.Line:
                    addCommand('L', 2);
                    break;
                case Command.Curve:
                    addCommand('C', 6);
                    break;
                case Command.ClosePath:
                    addCommand('Z', 0);
                    break;
            }
        }

        return buffer.join(' ');
    }

    computeBBox(): BBox {
        const { commands, params } = this;
        let [top, left, right, bot] = [Infinity, Infinity, -Infinity, -Infinity];
        let [cx, cy] = [Number.NaN, Number.NaN]; // the starting point of the current path
        let [sx, sy] = [Number.NaN, Number.NaN]; // the end point for a ClosePath command.

        const joinPoint = (x: number, y: number) => {
            top = Math.min(y, top);
            left = Math.min(x, left);
            right = Math.max(x, right);
            bot = Math.max(y, bot);

            cx = x;
            cy = y;
        };

        let pi = 0;
        for (let ci = 0; ci < this.commandsLength; ci++) {
            const command = commands[ci];
            switch (command) {
                case Command.Move:
                    joinPoint(params[pi++], params[pi++]);
                    sx = cx;
                    sy = cy;
                    break;
                case Command.Line:
                    joinPoint(params[pi++], params[pi++]);
                    break;
                case Command.Curve: {
                    const cp0x = cx;
                    const cp0y = cy;
                    const cp1x = params[pi++];
                    const cp1y = params[pi++];
                    const cp2x = params[pi++];
                    const cp2y = params[pi++];
                    const cp3x = params[pi++];
                    const cp3y = params[pi++];

                    const ts = bezier2DExtrema(cp0x, cp0y, cp1x, cp1y, cp2x, cp2y, cp3x, cp3y);

                    // Check points where the derivative is zero
                    for (const t of ts) {
                        const px = evaluateBezier(cp0x, cp1x, cp2x, cp3x, t);
                        const py = evaluateBezier(cp0y, cp1y, cp2y, cp3y, t);
                        joinPoint(px, py);
                    }

                    joinPoint(cp3x, cp3y);
                    break;
                }
                case Command.ClosePath:
                    joinPoint(sx, sy);
                    sx = Number.NaN;
                    sy = Number.NaN;
                    break;
            }
        }

        return new BBox(left, top, right - left, bot - top);
    }

    /**
     * Approximates the path as one polygon (array of points) per subpath, sampling each cubic into
     * `curveSamples` segments. Pure geometry — no canvas — for containment/area analysis.
     */
    flatten(curveSamples: number = 16): { x: number; y: number }[][] {
        const polygons: { x: number; y: number }[][] = [];
        let current: { x: number; y: number }[] = [];
        let sx = Number.NaN;
        let sy = Number.NaN;

        this.walkFlattened(
            curveSamples,
            (x, y) => {
                if (current.length > 0) polygons.push(current);
                current = [{ x, y }];
                sx = x;
                sy = y;
            },
            (x, y) => current.push({ x, y }),
            () => {
                if (!Number.isNaN(sx)) current.push({ x: sx, y: sy });
            }
        );
        if (current.length > 0) polygons.push(current);
        return polygons;
    }

    /** Records a lower bound of {@link minCurveRadius} for the path as traced so far, so stroking can skip sampling. */
    setCurveRadiusFloor(radius: number) {
        this.curveRadiusFloor = radius;
        this.curveRadiusFloorLength = this.commandsLength;
    }

    /**
     * The Path2D to stroke at `lineWidth`. Some canvas curve strokers leave the centre unpainted where half the line
     * width exceeds a curve's radius of curvature, so such a stroke follows straight segments instead.
     */
    getStrokePath2D(lineWidth: number, deviceScale: number): Path2D {
        const halfWidth = lineWidth / 2;
        // OPTIMIZATION: sampling the curvature dominates a marker path traced for each new size.
        if (
            this.curveRadiusFloorLength === this.commandsLength &&
            halfWidth <= this.curveRadiusFloor * CURVATURE_MARGIN
        ) {
            return this.path2d;
        }
        const minRadius = this.minCurveRadius();
        if (halfWidth <= minRadius * CURVATURE_MARGIN) return this.path2d;
        return this.getFlattenedPath2D((minRadius + halfWidth) * deviceScale);
    }

    /** The path with its curves split finely enough that a stroke reaching `reach` device pixels out stays smooth. */
    getFlattenedPath2D(reach: number): Path2D {
        let curveSamples = 8;
        for (const maxReach of FLATTEN_MAX_REACH) {
            if (reach <= maxReach) break;
            curveSamples *= 2;
        }

        this.validateDerived();
        this.flattenedPath2Ds ??= new Map();
        let path2d = this.flattenedPath2Ds.get(curveSamples);
        if (path2d == null) {
            const Path2DCtor = getPath2D();
            const flattened = new Path2DCtor();
            let sx = Number.NaN;
            let sy = Number.NaN;
            let cx = Number.NaN;
            let cy = Number.NaN;
            let drawn = false;
            // Chords of a full arc meet at an angle where it began, so join them rather than leave a capped seam.
            const closeIfReturned = () => {
                if (drawn && Math.abs(cx - sx) < 1e-6 && Math.abs(cy - sy) < 1e-6) flattened.closePath();
            };
            this.walkFlattened(
                curveSamples,
                (x, y) => {
                    closeIfReturned();
                    flattened.moveTo(x, y);
                    sx = cx = x;
                    sy = cy = y;
                    drawn = false;
                },
                (x, y) => {
                    flattened.lineTo(x, y);
                    cx = x;
                    cy = y;
                    drawn = true;
                },
                () => {
                    flattened.closePath();
                    drawn = false;
                }
            );
            closeIfReturned();
            path2d = flattened;
            this.flattenedPath2Ds.set(curveSamples, path2d);
        }
        return path2d;
    }

    /** The smallest radius of curvature sampled along the path's curves; `Infinity` without curves. */
    minCurveRadius(): number {
        this.validateDerived();
        if (!Number.isNaN(this.cachedMinCurveRadius)) return this.cachedMinCurveRadius;

        const { commands, params } = this;
        let minRadius = Infinity;
        let cx = Number.NaN;
        let cy = Number.NaN;
        let pi = 0;
        for (let ci = 0; ci < this.commandsLength; ci++) {
            switch (commands[ci]) {
                case Command.Move:
                case Command.Line:
                    cx = params[pi++];
                    cy = params[pi++];
                    break;
                case Command.Curve: {
                    const p1x = params[pi++];
                    const p1y = params[pi++];
                    const p2x = params[pi++];
                    const p2y = params[pi++];
                    const p3x = params[pi++];
                    const p3y = params[pi++];
                    for (const t of CURVATURE_SAMPLES) {
                        const radius = bezier2DRadiusOfCurvature(cx, cy, p1x, p1y, p2x, p2y, p3x, p3y, t);
                        if (radius < minRadius) minRadius = radius;
                    }
                    cx = p3x;
                    cy = p3y;
                    break;
                }
            }
        }

        this.cachedMinCurveRadius = minRadius;
        return minRadius;
    }

    private validateDerived() {
        if (this.derivedLength === this.commandsLength) return;
        this.derivedLength = this.commandsLength;
        this.flattenedPath2Ds = undefined;
        this.cachedMinCurveRadius = Number.NaN;
    }

    private walkFlattened(
        curveSamples: number,
        moveTo: (x: number, y: number) => void,
        lineTo: (x: number, y: number) => void,
        closePath: () => void
    ) {
        const { commands, params } = this;
        let cx = Number.NaN;
        let cy = Number.NaN;
        let sx = Number.NaN;
        let sy = Number.NaN;

        let pi = 0;
        for (let ci = 0; ci < this.commandsLength; ci++) {
            switch (commands[ci]) {
                case Command.Move:
                    cx = sx = params[pi++];
                    cy = sy = params[pi++];
                    moveTo(cx, cy);
                    break;
                case Command.Line:
                    cx = params[pi++];
                    cy = params[pi++];
                    lineTo(cx, cy);
                    break;
                case Command.Curve: {
                    const c0x = cx;
                    const c0y = cy;
                    const c1x = params[pi++];
                    const c1y = params[pi++];
                    const c2x = params[pi++];
                    const c2y = params[pi++];
                    cx = params[pi++];
                    cy = params[pi++];
                    for (let i = 1; i < curveSamples; i++) {
                        const t = i / curveSamples;
                        lineTo(evaluateBezier(c0x, c1x, c2x, cx, t), evaluateBezier(c0y, c1y, c2y, cy, t));
                    }
                    lineTo(cx, cy);
                    break;
                }
                case Command.ClosePath:
                    closePath();
                    cx = sx;
                    cy = sy;
                    break;
            }
        }
    }
}

/** Largest deviation, in device pixels, of a flattened stroke's outer edge from the curved one. */
const FLATTEN_TOLERANCE = 0.1;

/** The furthest reach that 8, 16 and 32 segments per quarter turn keep within `FLATTEN_TOLERANCE`; beyond them, 64. */
const FLATTEN_MAX_REACH = [8, 16, 32].map((segments) => FLATTEN_TOLERANCE / (1 - Math.cos(Math.PI / 4 / segments)));

/** Where along each cubic `minCurveRadius` samples the curvature. */
const CURVATURE_SAMPLES = Array.from({ length: 17 }, (_, i) => i / 16);

/** Flattens a little before the sampled radius is reached, as the tightest bend can fall between samples. */
const CURVATURE_MARGIN = 0.9;

/**
 * Strokes `reach` further along each end of every open subpath of straight lines, with the width and cap the context has,
 * so that a butt-capped dilation ends `reach` past the ends as it does at the sides. Closed, curved and zero-length
 * subpaths have no such end and are skipped.
 */
export function strokeOpenLineEnds(
    path: ExtendedPath2D,
    ctx: Pick<CanvasRenderingContext2D, 'beginPath' | 'moveTo' | 'lineTo' | 'stroke'>,
    reach: number
) {
    if (reach <= 0) return;

    if (path.openEndsAt !== path.commandsLength) findOpenLineEnds(path);

    const { openEnds, openEndsLength } = path;
    if (openEnds == null) return;

    let began = false;
    for (let i = 0; i < openEndsLength; i += 4) {
        began = extendLineEnd(ctx, openEnds[i], openEnds[i + 1], openEnds[i + 2], openEnds[i + 3], reach, began);
    }
    if (began) ctx.stroke();
}

function findOpenLineEnds(path: ExtendedPath2D) {
    const { commands, params, commandsLength } = path;
    let openEnds = path.openEnds;
    let n = 0;
    // The first and last segments of the subpath being read, and whether it is still a plain open run of lines.
    let x0 = 0;
    let y0 = 0;
    let x1 = 0;
    let y1 = 0;
    let px = 0;
    let py = 0;
    let x = 0;
    let y = 0;
    let lines = 0;
    let plain = false;

    let pi = 0;
    // The final pass, with no command, ends the last subpath as a move would.
    for (let ci = 0; ci <= commandsLength; ci++) {
        switch (ci < commandsLength ? commands[ci] : Command.Move) {
            case Command.Move:
                if (plain && lines > 0) {
                    openEnds ??= path.openEnds = [];
                    openEnds[n++] = x1;
                    openEnds[n++] = y1;
                    openEnds[n++] = x0;
                    openEnds[n++] = y0;
                    openEnds[n++] = px;
                    openEnds[n++] = py;
                    openEnds[n++] = x;
                    openEnds[n++] = y;
                }
                if (ci === commandsLength) break;
                x0 = x = params[pi++];
                y0 = y = params[pi++];
                lines = 0;
                plain = true;
                break;
            case Command.Line:
                if (lines === 0) {
                    x1 = params[pi];
                    y1 = params[pi + 1];
                }
                px = x;
                py = y;
                x = params[pi++];
                y = params[pi++];
                lines++;
                break;
            case Command.Curve:
                pi += 6;
                plain = false;
                break;
            case Command.ClosePath:
                plain = false;
                break;
        }
    }
    path.openEndsLength = n;
    path.openEndsAt = commandsLength;
}

/**
 * Draws a line of `reach` past `to`, in line with the segment from `from`, starting a unit inside the segment so the two
 * erases of a gap's cut overlap. Returns whether the context has begun a path.
 */
export function extendLineEnd(
    ctx: Pick<CanvasRenderingContext2D, 'beginPath' | 'moveTo' | 'lineTo'>,
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    reach: number,
    began: boolean
): boolean {
    const length = Math.hypot(toX - fromX, toY - fromY);
    if (!Number.isFinite(length) || length <= 0) return began;
    if (!began) ctx.beginPath();
    const dx = (toX - fromX) / length;
    const dy = (toY - fromY) / length;
    const overlap = Math.min(length, 1);
    ctx.moveTo(toX - dx * overlap, toY - dy * overlap);
    ctx.lineTo(toX + dx * reach, toY + dy * reach);
    return true;
}

/** Whether the horizontal ray running left from (x, y) crosses the edge, under the half-open rule. */
function rayCrossesLine(x0: number, y0: number, x1: number, y1: number, x: number, y: number): number {
    if (y0 > y === y1 > y) {
        return 0;
    }
    return x0 + ((y - y0) / (y1 - y0)) * (x1 - x0) < x ? 1 : 0;
}

/** How many times the horizontal ray running left from (x, y) crosses the cubic, under the half-open rule. */
function rayCrossesCubic(
    p0x: number,
    p0y: number,
    p1x: number,
    p1y: number,
    p2x: number,
    p2y: number,
    p3x: number,
    p3y: number,
    x: number,
    y: number
): number {
    // Split at the vertical extrema so each piece is monotone in y and crosses the ray at most once.
    const a = 3 * (-p0y + 3 * p1y - 3 * p2y + p3y);
    const b = 6 * (p0y - 2 * p1y + p2y);
    const c = 3 * (p1y - p0y);
    let split0 = 1;
    let split1 = 1;
    if (a === 0) {
        if (b !== 0) {
            split0 = -c / b;
        }
    } else {
        const discriminant = b * b - 4 * a * c;
        if (discriminant >= 0) {
            const root = Math.sqrt(discriminant);
            split0 = (-b - root) / (2 * a);
            split1 = (-b + root) / (2 * a);
        }
    }
    if (split0 > split1) {
        [split0, split1] = [split1, split0];
    }

    let crossings = 0;
    let ta = 0;
    let ya = p0y;
    for (let piece = 0; piece < 3; piece++) {
        let tb = 1;
        if (piece === 0) {
            tb = split0;
        } else if (piece === 1) {
            tb = split1;
        }
        if (!(tb > ta && tb <= 1)) {
            continue;
        }
        const yb = tb === 1 ? p3y : evaluateBezier(p0y, p1y, p2y, p3y, tb);
        if (ya > y !== yb > y) {
            const rising = yb > ya;
            let lo = ta;
            let hi = tb;
            for (let i = 0; i < 24; i++) {
                const mid = (lo + hi) / 2;
                if (evaluateBezier(p0y, p1y, p2y, p3y, mid) < y === rising) {
                    lo = mid;
                } else {
                    hi = mid;
                }
            }
            if (evaluateBezier(p0x, p1x, p2x, p3x, (lo + hi) / 2) < x) {
                crossings++;
            }
        }
        ta = tb;
        ya = yb;
    }
    return crossings;
}
