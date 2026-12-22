import type { AgTooltipRendererResult } from 'ag-charts-types';

import {
    type AnnotationDatumBase,
    type MarkerDatum,
    createAnnotationDatumBase,
    createMarkerDatum,
    defineAnnotationDatum,
} from '../annotationDatum';
import { AnnotationType } from '../annotationTypes';
import type { PointType, SeriesAreaPositionType } from '../utils/scale';

export interface EventMarkerDatum extends AnnotationDatumBase {
    type: AnnotationType.EventMarker;
    x?: PointType;
    y: SeriesAreaPositionType;
    marker: MarkerDatum;
    tooltip?: string | AgTooltipRendererResult;
}

const DEFAULT_OFFSET = 4;

function createEventMarkerDatum(): Omit<EventMarkerDatum, 'type'> {
    return {
        ...createAnnotationDatumBase(),
        readOnly: true,
        y: { offset: DEFAULT_OFFSET },
        marker: createMarkerDatum(),
    };
}

// Read-only, so it has no options toolbar to pick colours with, but hoverable to show its tooltip.
export const eventMarkerDatum = defineAnnotationDatum<EventMarkerDatum>(
    AnnotationType.EventMarker,
    createEventMarkerDatum,
    {
        getDefaultColor: () => undefined,
        getDefaultOpacity: () => undefined,
        isHoverable: () => true,
    }
);
