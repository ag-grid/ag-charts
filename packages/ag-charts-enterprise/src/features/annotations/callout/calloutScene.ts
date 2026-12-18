import { type Bounds4, type BoxBounds, Color, Path, type Point, drawCorner } from 'ag-charts-core';
import type { BBox, Corner, ExtendedPath2D } from 'ag-charts-core';

import { type AnnotationContext, AnnotationType, type Padding } from '../annotationTypes';
import type { TextualStartEndDatum } from '../datum/textualDatum';
import { AnnotationScene } from '../scenes/annotationScene';
import { TextualStartEndScene } from '../scenes/textualStartEndScene';
import { uniformPadding } from '../text/util';
import { isWriteable } from '../utils/datum';
import { convertSelectionPoints } from '../utils/values';
import type { CalloutDatum } from './calloutDatum';

const DEFAULT_CALLOUT_PADDING = {
    top: 6,
    right: 12,
    bottom: 9,
    left: 12,
};

interface CalloutDimensions {
    tailPoint: {
        x: number;
        y: number;
    };
    bodyBounds: {
        x: number;
        y: number;
        width: number;
        height: number;
    };
}

type PathType = 'corner' | 'side' | 'calloutCorner' | 'calloutSide';

export class CalloutScene extends TextualStartEndScene<CalloutDatum> {
    static override is(value: unknown): value is CalloutScene {
        return AnnotationScene.isCheck(value, AnnotationType.Callout);
    }

    type = AnnotationType.Callout;

    protected override readonly textPosition = 'bottom' as const;
    protected override readonly textAlignment = 'left' as const;

    private readonly shape = new Path();

    constructor() {
        super();
        this.append([this.shape, this.label, this.start, this.end]);
    }

    public override getPlaceholderColor(datum: TextualStartEndDatum) {
        const { r, g, b } = Color.fromString(datum.color ?? '#888888');
        return new Color(r, g, b, 0.66).toString();
    }

    // The pointer's tip, which is where the callout points on the chart, not the text box.
    protected override getSelectionPoints(datum: CalloutDatum, context: AnnotationContext) {
        return convertSelectionPoints([datum.start], context);
    }

    protected override getTextInputCoords(datum: TextualStartEndDatum, context: AnnotationContext, height: number) {
        const coords = super.getTextInputCoords(datum, context, height);
        const padding = this.getPadding(datum);

        return {
            x: coords.x + padding.left,
            y: coords.y - padding.bottom,
        };
    }

    protected override getPadding(datum: TextualStartEndDatum): Padding {
        const { padding } = datum;
        return padding == null ? { ...DEFAULT_CALLOUT_PADDING } : uniformPadding(padding);
    }

    override drag(datum: CalloutDatum, target: Point, context: AnnotationContext, snapping: boolean) {
        if (!isWriteable(datum)) return;

        if (this.activeHandle === 'end') {
            this.dragHandle(datum, target, context, snapping);
        } else {
            this.dragAll(datum, target, context);
        }
    }

    protected override getLabelCoords(datum: CalloutDatum, bbox: BoxBounds, coords: Bounds4): Point {
        const padding = this.getPadding(datum);
        const {
            bodyBounds = {
                x: 0,
                y: 0,
                width: 0,
                height: 0,
            },
        } = this.getDimensions(datum, bbox, coords) ?? {};

        return {
            x: bodyBounds.x + padding.left,
            y: bodyBounds.y - padding.bottom,
        };
    }

    protected override getHandleStyles(datum: CalloutDatum, handle: 'start' | 'end') {
        return handle === 'start'
            ? {
                  fill: datum.handle.fill,
                  stroke: datum.handle.stroke ?? datum.stroke,
                  strokeOpacity: datum.handle.strokeOpacity,
                  strokeWidth: datum.handle.strokeWidth,
              }
            : { fill: undefined, strokeWidth: 0 };
    }

    protected override updateAnchor(datum: CalloutDatum, coords: Bounds4, context: AnnotationContext, bbox: BBox) {
        const { bodyBounds } = this.getDimensions(datum, bbox, coords) ?? {};
        const bounds = bodyBounds ?? bbox;
        this.anchor = {
            x: bounds.x + context.seriesRect.x,
            y: bounds.y + context.seriesRect.y - bounds.height,
            position: this.anchor.position,
        };
    }

    protected override updateShape(datum: CalloutDatum, textBox: BoxBounds, coords: Bounds4) {
        const { shape } = this;

        // update shape styles
        shape.fill = datum.fill;
        shape.fillOpacity = datum.fillOpacity ?? 1;
        shape.stroke = datum.stroke;
        shape.strokeWidth = datum.strokeWidth ?? 1;
        shape.strokeOpacity = datum.strokeOpacity ?? 1;

        // update shape path

        const { tailPoint, bodyBounds } = this.getDimensions(datum, textBox, coords) ?? {};
        if (!tailPoint || !bodyBounds) {
            return;
        }

        this.updatePath(tailPoint, bodyBounds);
    }

    private updatePath(tailPoint: Point, bodyBounds: BoxBounds) {
        const { x: tailX, y: tailY } = tailPoint;
        const { x, y, width, height } = bodyBounds;

        const top = y - height;
        const right = x + width;

        const placement = this.calculateCalloutPlacement({ x: tailX, y: tailY }, bodyBounds);
        const cornerRadius = 8;

        const pathParams: { coordinates: Corner; type: PathType }[] = [
            {
                coordinates: {
                    x0: x,
                    x1: x + cornerRadius,
                    y0: top + cornerRadius,
                    y1: top,
                    cx: placement === `topLeft` ? tailX : x + cornerRadius,
                    cy: placement === `topLeft` ? tailY : top + cornerRadius,
                },
                type: placement === `topLeft` ? 'calloutCorner' : 'corner',
            },
            {
                coordinates: {
                    x0: x + cornerRadius,
                    x1: right - cornerRadius,
                    y0: top,
                    y1: top,
                    cx: tailX,
                    cy: tailY,
                },
                type: placement === `top` ? 'calloutSide' : 'side',
            },
            {
                coordinates: {
                    x0: right - cornerRadius,
                    x1: right,
                    y0: top,
                    y1: top + cornerRadius,
                    cx: placement === `topRight` ? tailX : right - cornerRadius,
                    cy: placement === `topRight` ? tailY : top + cornerRadius,
                },
                type: placement === `topRight` ? 'calloutCorner' : 'corner',
            },
            {
                coordinates: {
                    x0: right,
                    x1: right,
                    y0: top + cornerRadius,
                    y1: y - cornerRadius,
                    cx: tailX,
                    cy: tailY,
                },
                type: placement === `right` ? 'calloutSide' : 'side',
            },
            {
                coordinates: {
                    x0: right,
                    x1: right - cornerRadius,
                    y0: y - cornerRadius,
                    y1: y,
                    cx: placement === `bottomRight` ? tailX : right - cornerRadius,
                    cy: placement === `bottomRight` ? tailY : y - cornerRadius,
                },
                type: placement === `bottomRight` ? 'calloutCorner' : 'corner',
            },
            {
                coordinates: {
                    x0: right - cornerRadius,
                    x1: x + cornerRadius,
                    y0: y,
                    y1: y,
                    cx: tailX,
                    cy: tailY,
                },
                type: placement === `bottom` ? 'calloutSide' : 'side',
            },
            {
                coordinates: {
                    x0: x + cornerRadius,
                    x1: x,
                    y0: y,
                    y1: y - cornerRadius,
                    cx: placement === `bottomLeft` ? tailX : x + cornerRadius,
                    cy: placement === `bottomLeft` ? tailY : y - cornerRadius,
                },
                type: placement === `bottomLeft` ? 'calloutCorner' : 'corner',
            },
            {
                coordinates: {
                    x0: x,
                    x1: x,
                    y0: y - cornerRadius,
                    y1: top + cornerRadius,
                    cx: tailX,
                    cy: tailY,
                },
                type: placement === `left` ? 'calloutSide' : 'side',
            },
        ];

        const { path } = this.shape;
        path.clear(true);
        path.moveTo(x, top + cornerRadius);

        for (const { coordinates, type } of pathParams) {
            this.drawPath(path, coordinates, cornerRadius, type);
        }

        path.closePath();
        this.shape.checkPathDirty();
    }

    drawPath(path: ExtendedPath2D, { x0, y0, x1, y1, cx, cy }: Corner, cornerRadius: number, type: PathType) {
        const sideTailRadius = 6;

        switch (type) {
            case 'calloutCorner': {
                path.lineTo(cx, cy);
                path.lineTo(x1, y1);
                break;
            }
            case 'corner': {
                drawCorner(
                    path,
                    {
                        x0,
                        x1,
                        y0,
                        y1,
                        cx,
                        cy,
                    },
                    cornerRadius,
                    false
                );
                break;
            }
            case 'calloutSide': {
                if (x0 === x1) {
                    const direction = y0 > y1 ? -1 : 1;
                    const midY = Math.min(y0, y1) + Math.abs(y0 - y1) / 2;

                    path.lineTo(x0, midY - sideTailRadius * direction);
                    path.lineTo(cx, cy);
                    path.lineTo(x0, midY + sideTailRadius * direction);
                    path.lineTo(x1, y1);
                } else {
                    const direction = x0 > x1 ? -1 : 1;
                    const midX = Math.min(x0, x1) + Math.abs(x1 - x0) / 2;

                    path.lineTo(midX - sideTailRadius * direction, y0);
                    path.lineTo(cx, cy);
                    path.lineTo(midX + sideTailRadius * direction, y0);
                    path.lineTo(x1, y1);
                }
                break;
            }
            case 'side':
            default: {
                path.lineTo(x1, y1);
                break;
            }
        }
    }

    private calculateCalloutPlacement(placement: Point, bounds: BoxBounds) {
        // bounds x and y are bottom left corner
        const right = bounds.x + bounds.width;
        const top = bounds.y - bounds.height;

        let xPlacement;
        let yPlacement;

        if (placement.x > right) {
            xPlacement = 'right';
        } else if (placement.x < bounds.x) {
            xPlacement = 'left';
        }

        if (placement.y > bounds.y) {
            yPlacement = 'bottom';
        } else if (placement.y < top) {
            yPlacement = 'top';
        }

        if (xPlacement != null && yPlacement != null) {
            return `${yPlacement}${xPlacement[0].toUpperCase()}${xPlacement.substring(1)}`;
        } else {
            return yPlacement ?? xPlacement;
        }
    }

    public getDimensions(datum: CalloutDatum, textBox: BoxBounds, coords: Bounds4): CalloutDimensions | undefined {
        const { fontSize } = datum;
        const padding = this.getPadding(datum);

        const horizontalPadding = padding.left + padding.right;
        const verticalPadding = padding.top + padding.bottom;

        const width = textBox.width + horizontalPadding;
        const height = Math.max(textBox.height + verticalPadding, fontSize + verticalPadding);

        return {
            tailPoint: {
                x: coords.x1,
                y: coords.y1,
            },
            bodyBounds: {
                x: textBox.x,
                y: textBox.y,
                width,
                height,
            },
        };
    }

    override containsPoint(x: number, y: number) {
        const { start, end, shape } = this;

        this.activeHandle = undefined;

        if (start.containsPoint(x, y)) {
            this.activeHandle = 'start';
            return true;
        }

        const bodyContainsPoint = end.containsPoint(x, y) || shape.containsPoint(x, y);
        if (bodyContainsPoint) {
            this.activeHandle = 'end';
        }

        return bodyContainsPoint;
    }
}
