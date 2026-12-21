import type { AnnotationTypeConfig } from '../annotationsSuperTypes';
import { type EventMarkerDatum, eventMarkerDatum } from './eventMarkerDatum';
import { EventMarkerScene } from './eventMarkerScene';

// Read-only, so it is never created, dragged, translated or copied by the user.
export const eventMarkerConfig: AnnotationTypeConfig<EventMarkerDatum, EventMarkerScene> = {
    scene: EventMarkerScene,
    update: (node, datum, context) => {
        if (eventMarkerDatum.is(datum) && EventMarkerScene.is(node)) {
            node.update(datum, context);
        }
    },
};
