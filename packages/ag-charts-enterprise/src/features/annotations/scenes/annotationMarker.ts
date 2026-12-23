import type { AgMarkerShapeFnParams } from 'ag-charts-community';
import { FONT_SIZE, Group, type Point, Text, cachedTextMeasurer, isString } from 'ag-charts-core';
import type { AgAnnotationMarkerShape, AgMarkerShape } from 'ag-charts-types';

import type { MarkerDatum } from '../annotationDatum';
import { getLineCap, getLineDash } from '../utils/line';
import { AnnotationShape } from './annotationShape';

type Segment = [x: number, y: number] | [cx1: number, cy1: number, cx2: number, cy2: number, x: number, y: number];

// The note symbol is drawn in a 22 by 22 frame, a speech bubble 20 high with its tip on the bottom edge.
const NOTE_FRAME = 22;
const NOTE_TOP = 2;
const NOTE_BODY_CENTRE = NOTE_TOP + 7.9101;

// How far down its box a marker's label sits: the middle of the note's body, a pin's head or a triangle's incircle.
const LABEL_CENTRES: Partial<Record<AgAnnotationMarkerShape, number>> = {
    note: NOTE_BODY_CENTRE / NOTE_FRAME,
    pin: 0.391,
    triangle: 0.581,
    'triangle-down': 0.419,
};

// The 'middle' baseline centres the em box, which sits capitals high: shift them so their ink is centred instead.
function capitalsOffset(label: Text) {
    const measurer = cachedTextMeasurer(label);
    return measurer.capHeight() / 2 + measurer.baselineDistance('middle');
}

const NOTE_BUBBLE: Segment[][] = [
    [
        [22, 1.83333],
        [22, 0.820811, 21.1792, 0, 20.1667, 0],
        [1.83333, 0],
        [0.820811, 0, 0, 0.82081, 0, 1.83333],
        [0, 13.9868],
        [0, 14.9994, 0.820811, 15.8202, 1.83333, 15.8202],
        [5.88971, 15.8202],
        [6.44575, 15.8202, 6.97175, 16.0725, 7.31971, 16.5062],
        [9.57006, 19.3112],
        [10.304, 20.2259, 11.6962, 20.2259, 12.4301, 19.3112],
        [14.6804, 16.5062],
        [15.0284, 16.0725, 15.5544, 15.8202, 16.1104, 15.8202],
        [20.1667, 15.8202],
        [21.1792, 15.8202, 22, 14.9994, 22, 13.9868],
    ],
];

const NOTE_LINES: Segment[][] = [5.75, 9.25].map((y) => [
    [17.1114, y],
    [17.1114, y + 0.41421, 16.7756, y + 0.75, 16.3614, y + 0.75],
    [5.63916, y + 0.75],
    [5.22495, y + 0.75, 4.88916, y + 0.41421, 4.88916, y],
    [4.88916, y - 0.41421, 5.22495, y - 0.75, 5.63916, y - 0.75],
    [16.3614, y - 0.75],
    [16.7756, y - 0.75, 17.1114, y - 0.41421, 17.1114, y],
]);

function drawNoteFrame({ path, x, y, size }: AgMarkerShapeFnParams, subpaths: Segment[][]) {
    const scale = size / NOTE_FRAME;
    const left = x - size / 2;
    const top = y - size / 2 + NOTE_TOP * scale;
    const at = (fx: number, fy: number): [number, number] => [left + fx * scale, top + fy * scale];

    path.clear();
    for (const segments of subpaths) {
        for (const [index, segment] of segments.entries()) {
            if (segment.length === 6) {
                path.cubicCurveTo(
                    ...at(segment[0], segment[1]),
                    ...at(segment[2], segment[3]),
                    ...at(segment[4], segment[5])
                );
            } else if (index === 0) {
                path.moveTo(...at(segment[0], segment[1]));
            } else {
                path.lineTo(...at(segment[0], segment[1]));
            }
        }
        path.closePath();
    }
}

function noteBubble(params: AgMarkerShapeFnParams) {
    drawNoteFrame(params, NOTE_BUBBLE);
}
noteBubble.anchor = { x: 0.5, y: 1 };

function noteLines(params: AgMarkerShapeFnParams) {
    drawNoteFrame(params, NOTE_LINES);
}
noteLines.anchor = noteBubble.anchor;

const SHADOW_COLOR = 'rgba(0, 0, 0, 0.22)';

/**
 * A marker that an annotation draws at one of its points, such as the symbol of a note. Each annotation scene places
 * it from its datum's `marker`, as it does its handles.
 */
export class AnnotationMarker extends Group {
    private readonly symbol = new AnnotationShape();
    private readonly lines = new AnnotationShape({ shape: noteLines });
    private readonly label = new Text();

    private fill?: string;
    private active = false;

    constructor() {
        super();

        this.label.textAlign = 'center';
        this.label.textBaseline = 'middle';

        this.append([this.symbol, this.lines, this.label]);
        this.updateShadow();
    }

    /** The height the marker draws, from its point to its top when placed at its bottom. */
    get height() {
        const { shape, size } = this.symbol;
        return shape === noteBubble ? size - NOTE_TOP * (size / NOTE_FRAME) : size;
    }

    /** Draw the marker with its bottom edge on `point`. */
    update(datum: MarkerDatum, point: Point) {
        const { symbol, lines, label } = this;
        const { size = NOTE_FRAME, strokeWidth = 1 } = datum;
        const shape = toMarkerShape(datum.shape);
        const anchor = AnnotationShape.anchor(shape);

        symbol.shape = shape;
        symbol.size = size;
        symbol.x = point.x;
        symbol.y = point.y - (1 - anchor.y) * size;
        symbol.fill = datum.fill;
        symbol.fillOpacity = datum.fillOpacity ?? 1;
        symbol.stroke = datum.stroke;
        symbol.strokeOpacity = datum.strokeOpacity ?? 1;
        symbol.strokeWidth = strokeWidth;
        symbol.lineDash = getLineDash(datum);
        symbol.lineDashOffset = datum.lineDashOffset ?? 0;
        symbol.lineCap = getLineCap(datum);

        const text = datum.label.text;
        const hasText = text != null && text !== '';
        const isNote = shape === noteBubble;

        lines.visible = isNote && !hasText;
        lines.size = size;
        lines.x = symbol.x;
        lines.y = symbol.y;
        lines.fill = datum.stroke;

        label.visible = hasText;
        label.text = text;
        label.x = point.x;
        label.fill = datum.label.color ?? datum.stroke;
        label.fontSize = datum.label.fontSize ?? FONT_SIZE.SMALL;
        label.fontFamily = datum.label.fontFamily;
        label.fontWeight = datum.label.fontWeight;
        label.fontStyle = datum.label.fontStyle;
        label.lineHeight = datum.label.lineHeight;
        label.y = point.y - size * (1 - (LABEL_CENTRES[datum.shape ?? 'note'] ?? 0.5));
        if (hasText) label.y += capitalsOffset(label);

        this.fill = isString(datum.fill) ? datum.fill : undefined;
        this.updateShadow();
    }

    toggleActive(active: boolean) {
        this.active = active;
        this.updateShadow();
    }

    override containsPoint(x: number, y: number) {
        return this.symbol.containsPoint(x, y);
    }

    private updateShadow() {
        const fill = this.active ? (this.fill ?? SHADOW_COLOR) : SHADOW_COLOR;
        if (this.symbol.fillShadow?.fill === fill) return;

        this.symbol.fillShadow = { enabled: true, fill, xOffset: 0, yOffset: 0, blur: 5 };
    }
}

function toMarkerShape(shape: AgAnnotationMarkerShape | undefined): AgMarkerShape {
    return shape == null || shape === 'note' ? noteBubble : shape;
}
