import type { Bounds4, Node, Point, Scale } from 'ag-charts-core';
import { ContinuousScale, Transformable, Vec2, Vec4, entries, toRadians } from 'ag-charts-core';

import type { AnnotationContext, DataPoint } from '../annotationTypes';
import { type PointType, isSeriesAreaPosition } from './scale';
import { convertPoint, invertCoords } from './values';

export const SNAP_TO_ANGLE = 45;

export function snapPoint(
    offset: Point,
    context: AnnotationContext,
    snapping: boolean = false,
    origin?: DataPoint,
    angleStep: number = 1
): DataPoint {
    if (!snapping) return invertCoords(context.magnet(offset), context);

    const center = origin ? convertPoint(origin, context) : Vec2.origin();
    return invertCoords(snapToAngle(offset, center, angleStep), context);
}

/**
 * Adjusts `translation` so that a point starting at `from` ends on the nearest magnet value, when the magnet is on.
 * Moving the other points of an annotation by the same translation keeps their position relative to the dragged one.
 */
export function magnetTranslation(
    from: Point,
    translation: Point,
    context: AnnotationContext,
    like?: DataPoint
): Point {
    const to = Vec2.add(from, translation);
    return Vec2.add(translation, Vec2.sub(magnetPoint(to, context, like), to));
}

/** The point that the magnet snaps `offset` to, keeping the kind of each coordinate of `like`. */
export function invertMagnetPoint(offset: Point, context: AnnotationContext, like: DataPoint) {
    return invertCoords(magnetPoint(offset, context, like), context, like);
}

/** The magnet's snap of `offset`, leaving any axis that `like` anchors to the series area unsnapped. */
function magnetPoint(offset: Point, context: AnnotationContext, like?: DataPoint): Point {
    const snapped = context.magnet(offset);
    return {
        x: isSeriesAreaPosition(like?.x) ? offset.x : snapped.x,
        y: isSeriesAreaPosition(like?.y) ? offset.y : snapped.y,
    };
}

export function snapToAngle(vector: Point, center: Point, step: number) {
    const radial = Vec2.sub(vector, center);
    const stepRadians = toRadians(step);
    const theta = Math.round(Vec2.angle(radial) / stepRadians) * stepRadians;

    return Vec2.rotate(radial, theta, center);
}

export function getDragStartState<PointName extends string>(
    points: Record<PointName, DataPoint>,
    context: AnnotationContext
) {
    const dragState = {} as Record<PointName, Point>;

    for (const [name, point] of entries(points)) {
        dragState[name] = convertPoint(point, context);
    }

    return dragState;
}

interface TranslateOptions<VectorName extends string> {
    overflowContinuous: number;
    translateVectors?: VectorName[];
    invertYVectors?: VectorName[];
    snap?: {
        vectors: Record<VectorName, Point>;
        angle: number;
    };
}

const DEFAULT_TRANSLATE_OPTIONS = { overflowContinuous: 0 };

/**
 * Translate an collection of vectors by the given translation. Clamp the vectors as a group within the series area.
 *
 * @param vectors The collection of vectors to translate.
 * @param translation The translation to apply to the vectors.
 * @param context Annotation context.
 * @param options.overflowContinuous The tolerance for how many vectors can overflow before the group is clamped.
 * @param options.snap Snap by which vector and at what angle.
 * @param options.translateVectors Which vectors should be considered as currently translating.
 * @param options.invertYVectors Invert the y-axis translation for these vectors.
 * @param like The current points, whose anchored axes keep their kind of coordinate.
 * @returns A collection of translated points in domain space.
 */
export function translate<VectorName extends string>(
    vectors: Record<VectorName, Point>,
    translation: Point,
    context: AnnotationContext,
    options?: TranslateOptions<VectorName>
): Record<VectorName, { x: PointType; y: PointType }>;
export function translate<VectorName extends string>(
    vectors: Record<VectorName, Point>,
    translation: Point,
    context: AnnotationContext,
    options: TranslateOptions<VectorName> | undefined,
    like: Partial<Record<VectorName, DataPoint>>
): Record<VectorName, Required<DataPoint>>;
export function translate<VectorName extends string>(
    vectors: Record<VectorName, Point>,
    translation: Point,
    context: AnnotationContext,
    options: TranslateOptions<VectorName> = DEFAULT_TRANSLATE_OPTIONS,
    like?: Partial<Record<VectorName, DataPoint>>
) {
    const { xAxis, yAxis } = context;
    const vectorNames = Object.keys(vectors) as VectorName[];
    const overflowsX: number[] = [];
    const overflowsY: number[] = [];

    const translateVectors = new Set(options.translateVectors ?? vectorNames);
    const invertYVectors = new Set(options.invertYVectors ?? []);
    const movingVectors = new Set([...translateVectors, ...invertYVectors]);
    const invertYTranslation = Vec2.multiply(translation, Vec2.from(1, -1));

    for (const name of vectorNames) {
        if (movingVectors.has(name)) {
            vectors[name] = Vec2.add(vectors[name], invertYVectors.has(name) ? invertYTranslation : translation);
            if (options.snap) {
                vectors[name] = snapToAngle(vectors[name], options.snap.vectors[name], options.snap.angle);
            }
        }

        overflowsX.push(xAxis.getRangeOverflow(vectors[name].x));
        overflowsY.push(yAxis.getRangeOverflow(vectors[name].y));
    }

    const sortNumbersAbs = (a: number, b: number) => Math.abs(a) - Math.abs(b);

    const overflowDirection = (scale: Scale<any, any>, directionTranslation: number, overflows: number[]) => {
        // Explicitly test the scales because ordinal time axes report as continuous. When there is no tolerance for
        // overflowing, take the largest overflow
        if (options.overflowContinuous === 0 || !ContinuousScale.is(scale)) {
            return overflows.toSorted(sortNumbersAbs).at(-1) ?? 0;
        }

        // When translating all vectors, we just want to get the largest overflow
        if (vectorNames.length === movingVectors.size) {
            return overflows.toSorted(sortNumbersAbs).at(-options.overflowContinuous - 1) ?? 0;
        }

        // When translating only some vectors but we are still within the tolerance, pretend there is no overflow
        if (overflows.filter((value) => value !== 0).length <= options.overflowContinuous) {
            return 0;
        }

        // When translating only some vectors, and enough are overflowing, only consider the vectors that are
        // overflowing by less than the translation, i.e. are newly overflowing with this current action
        const newTranslatedOverflows = overflows.filter(
            (value, index) =>
                value !== 0 &&
                Math.abs(value) <= Math.abs(directionTranslation) &&
                movingVectors.has(vectorNames[index])
        );
        return newTranslatedOverflows.toSorted(sortNumbersAbs).at(-1) ?? 0;
    };

    const overflow = Vec2.from(
        overflowDirection(xAxis.scale, translation.x, overflowsX),
        overflowDirection(yAxis.scale, translation.y, overflowsY)
    );

    if (!Vec2.equal(overflow, Vec2.origin())) {
        for (const name of vectorNames) {
            // Only apply the overflow adjustment to those vectors being moved
            if (!movingVectors.has(name)) continue;

            // Round to prevent slight adjustments from floating point imprecision
            vectors[name] = Vec2.round(Vec2.sub(vectors[name], overflow), 4);
        }
    }

    const result = {} as Record<VectorName, Required<DataPoint>>;
    for (const name of vectorNames) {
        result[name] = invertCoords(vectors[name], context, like?.[name]);
    }

    return result;
}

export function applySceneNodeTopCenterAnchor(sceneNode: Node, anchor: Partial<Point>, coords: Bounds4): void {
    const point = Vec4.topCenter(coords);
    const { canvasX: x, canvasY: y } = Transformable.toCanvasPoint(sceneNode, point.x, point.y);
    Vec2.apply(anchor, { x, y });
}
