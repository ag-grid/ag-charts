import type { _ModuleSupport } from 'ag-charts-community';
import { Transformable, ZIndexMap } from 'ag-charts-core';

import { type AnnotationContext, AnnotationType } from '../annotationTypes';
import { AnnotationMarker } from '../scenes/annotationMarker';
import { AnnotationScene } from '../scenes/annotationScene';
import { convertPoint } from '../utils/values';
import type { EventMarkerDatum } from './eventMarkerDatum';

export class EventMarkerScene extends AnnotationScene<EventMarkerDatum> {
    static override is(value: unknown): value is EventMarkerScene {
        return AnnotationScene.isCheck(value, AnnotationType.EventMarker);
    }

    type = AnnotationType.EventMarker;
    override activeHandle?: string;

    private readonly marker = new AnnotationMarker();
    private hovered = false;

    constructor() {
        super();
        this.append([this.marker]);
    }

    update(datum: EventMarkerDatum, context: AnnotationContext) {
        // A marker whose x was dropped as invalid has no place on the axis.
        this.visible = datum.x != null;
        if (!this.visible) return;

        this.marker.update(datum.marker, convertPoint(datum, context));
    }

    /** Where the tooltip points to on the canvas: the top middle of the marker. */
    getTooltipPoint() {
        const bbox = Transformable.toCanvas(this.marker);
        return { canvasX: bbox.x + bbox.width / 2, canvasY: bbox.y };
    }

    override toggleHovered(hovered: boolean) {
        this.hovered = hovered;
        this.updateHighlight();
    }

    override toggleFocused(focused: boolean) {
        super.toggleFocused(focused);
        this.updateHighlight();
    }

    private updateHighlight() {
        const highlighted = this.hovered || this.focused;
        this.marker.toggleActive(highlighted);
        this.zIndex = highlighted ? ZIndexMap.CHART_ANNOTATION_FOCUSED : ZIndexMap.CHART_ANNOTATION;
    }

    override containsPoint(x: number, y: number) {
        return this.marker.containsPoint(x, y);
    }

    override toggleHandles() {}

    override toggleActive() {}

    override stopDragging() {}

    // Read-only, so it never opens the options toolbar that this anchors.
    override getAnchor(): _ModuleSupport.FloatingToolbarAnchor {
        return { x: 0, y: 0 };
    }

    override getCursor() {
        return undefined;
    }

    override getNodeAtCoords() {
        return undefined;
    }
}
