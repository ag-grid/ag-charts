import { type BoxBounds, Color, type Point, Rect, ZIndexMap, clamp, isString, wrapText } from 'ag-charts-core';

import { type AnnotationContext, AnnotationType, type Padding } from '../annotationTypes';
import type { TextualPointDatum } from '../datum/textualDatum';
import { AnnotationMarker } from '../scenes/annotationMarker';
import { AnnotationScene } from '../scenes/annotationScene';
import { DivariantHandle } from '../scenes/handle';
import { TextualPointScene } from '../scenes/textualPointScene';
import { annotationLineHeight, getBBox, uniformPadding } from '../text/util';
import { convertPoint } from '../utils/values';
import type { NoteTypeDatum } from './noteDatum';

const DEFAULT_NOTE_PADDING = 10;
const MARKER_SPACING = 10;
const TOOLBAR_OFFSET = 34;

export class NoteScene extends TextualPointScene<NoteTypeDatum> {
    static override is(value: unknown): value is NoteScene {
        return AnnotationScene.isCheck(value, AnnotationType.Note);
    }

    // Anchored notes share this scene, and its type, which `NoteScene.is` checks.
    type = AnnotationType.Note;

    protected override textPosition: 'top' | 'bottom' = 'bottom';
    protected override readonly textAlignment = 'center' as const;
    protected override readonly textWidth = 200;

    private readonly shape = new Rect();
    private readonly marker = new AnnotationMarker();

    // Whether the pointer shows the text, by hovering the note or selecting it. Each pointer toggle replaces it.
    private pointerShowsText = false;
    // Whether the note draws over other annotations, which the pointer hovering it or its selection earns.
    private raised = false;

    constructor() {
        super();

        this.shape.visible = false;
        this.label.visible = false;

        this.append([this.shape, this.label, this.marker, this.handle]);
    }

    override update(datum: NoteTypeDatum, context: AnnotationContext): void {
        this.marker.update(datum.marker, convertPoint(datum, context));
        super.update(datum, context);
    }

    override getTextBBox(datum: NoteTypeDatum, coords: Point, context: AnnotationContext) {
        const { textWidth } = this;
        const bbox = super.getTextBBox(datum, coords, context);

        bbox.x -= textWidth / 2;
        bbox.x = clamp(0, bbox.x, context.seriesRect.width - textWidth);
        bbox.y = this.placeText(datum, bbox.y, bbox.height);

        return bbox;
    }

    protected override getTextInputCoords(datum: TextualPointDatum, context: AnnotationContext, height: number) {
        const { textWidth } = this;
        const coords = super.getTextInputCoords(datum, context, height);
        const bbox = getBBox(this.getTextOptions(datum), datum.text, coords);

        bbox.x = clamp(textWidth / 2, bbox.x, context.seriesRect.width - textWidth / 2);
        bbox.y = this.placeText(datum, bbox.y, Math.max(bbox.height, height));

        return { x: bbox.x, y: bbox.y };
    }

    // Flip the text above the marker when there is no room for it and the toolbar below.
    private placeText(datum: TextualPointDatum, y: number, textHeight: number) {
        const padding = this.getPadding(datum).top;
        const topY = y - this.marker.height - MARKER_SPACING - padding * 2;
        const bottomY = y + DivariantHandle.HANDLE_SIZE + padding * 2;

        if (topY - textHeight - TOOLBAR_OFFSET < 0) {
            this.textPosition = 'top';
            return bottomY;
        }

        this.textPosition = 'bottom';
        return topY + padding;
    }

    protected override getPadding(datum: TextualPointDatum): Padding {
        return uniformPadding(datum.padding ?? DEFAULT_NOTE_PADDING);
    }

    override updateLabel(datum: NoteTypeDatum, bbox: BoxBounds, context: AnnotationContext): void {
        const labelVisibility = datum.visible === false ? false : this.label.visible;

        super.updateLabel(datum, bbox, context);

        if (context.isRtl) {
            this.label.x += this.textWidth - bbox.width;
        }

        this.label.visible = labelVisibility;
        this.label.text = wrapText(datum.text, {
            maxWidth: this.textWidth,
            font: datum,
            textWrap: 'always',
            avoidOrphans: false,
        });
    }

    override updateShape(datum: NoteTypeDatum, bbox: BoxBounds) {
        const { shape } = this;
        shape.fill = datum.background.fill;
        shape.fillOpacity = datum.background.fillOpacity ?? 1;
        shape.stroke = datum.background.stroke;
        shape.strokeOpacity = datum.background.strokeOpacity ?? 1;
        shape.strokeWidth = datum.background.strokeWidth ?? 1;
        shape.cornerRadius = 4;

        const padding = this.getPadding(datum).top;
        const isPositionTop = this.textPosition === 'top';

        shape.x = bbox.x - padding;
        shape.width = this.textWidth + padding * 2;
        shape.height = bbox.height + padding * 2;
        shape.y = bbox.y + (isPositionTop ? 0 : -bbox.height) - padding;
    }

    protected override updateAnchor(datum: NoteTypeDatum, bbox: BoxBounds, context: AnnotationContext) {
        const padding = this.getPadding(datum).top;
        const isPositionTop = this.textPosition === 'top';
        const direction = isPositionTop ? 1 : -1;

        return {
            x: bbox.x + context.seriesRect.x + this.textWidth / 2,
            y: bbox.y + context.seriesRect.y + direction * (bbox.height + padding),
            position: isPositionTop ? ('below' as const) : ('above' as const),
        };
    }

    protected override getLabelCoords(datum: NoteTypeDatum, bbox: BoxBounds): Point {
        const isPositionTop = this.textPosition === 'top';
        const padding = this.getPadding(datum).top + annotationLineHeight(datum) / 2;

        return { x: bbox.x, y: bbox.y + (isPositionTop ? padding / 2 : 0) };
    }

    protected override getTextBaseline(): CanvasTextBaseline {
        return this.textPosition === 'top' ? 'middle' : this.textPosition;
    }

    protected override getHandleCoords(_datum: NoteTypeDatum, coords: Point, _bbox: BoxBounds): Point {
        return {
            x: coords.x,
            y: coords.y + DivariantHandle.HANDLE_SIZE / 2 + 4,
        };
    }

    protected override getHandleStyles(datum: NoteTypeDatum) {
        const { handle, marker } = datum;
        const markerStroke = isSameColor(marker.stroke, handle.fill) ? undefined : marker.stroke;
        return {
            fill: handle.fill,
            stroke: handle.stroke ?? (isString(marker.fill) ? marker.fill : (markerStroke ?? datum.color)),
            strokeOpacity: handle.strokeOpacity,
            strokeWidth: handle.strokeWidth,
        };
    }

    override toggleHovered(hovered: boolean, active: boolean, readOnly: boolean | undefined) {
        super.toggleHovered(hovered, active, readOnly);

        this.pointerShowsText = hovered || (active && !readOnly);
        this.raised = this.pointerShowsText;
        this.updateTextVisibility();
    }

    override toggleActive(active: boolean) {
        super.toggleActive(active);

        this.pointerShowsText = active;
        this.marker.toggleActive(active);
        this.updateTextVisibility();
    }

    /** A keyboard user sees the text on focus, as a pointer user does on hover. */
    override toggleFocused(focused: boolean) {
        // While focused, this reapplies the text's visibility on every update, as `updateLabel()` hides it for a
        // hidden datum.
        if (!focused && !this.focused) return;

        super.toggleFocused(focused);
        this.updateTextVisibility();
    }

    private updateTextVisibility() {
        const visible = this.pointerShowsText || this.focused;
        this.label.visible = visible;
        this.shape.visible = visible;
        this.zIndex = this.raised || this.focused ? ZIndexMap.CHART_ANNOTATION_FOCUSED : ZIndexMap.CHART_ANNOTATION;
    }

    // The pointer reaches the text only where it shows the text, not where the keyboard focus does.
    protected override isTextPointerTarget() {
        return this.pointerShowsText && super.isTextPointerTarget();
    }

    override containsPoint(x: number, y: number) {
        if (this.pointerShowsText && this.shape.containsPoint(x, y)) return true;
        if (this.marker.containsPoint(x, y)) return true;

        return super.containsPoint(x, y);
    }
}

function isSameColor(a?: string, b?: string) {
    if (a == null || b == null) return false;
    if (a === b) return true;
    if (!Color.validColorString(a) || !Color.validColorString(b)) return false;
    return Color.fromString(a).toHexString() === Color.fromString(b).toHexString();
}
