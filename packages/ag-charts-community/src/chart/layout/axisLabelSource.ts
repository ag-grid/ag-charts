import type { BBox, BoxBounds, LabelObstacle, OrientedRect } from 'ag-charts-core';

import type { LabelSource } from './labelManager';

/** A drawn axis label's box, and its lines when it collides by them. */
export interface AxisLabelShape {
    readonly box: BoxBounds;
    readonly lines?: readonly OrientedRect[];
}

/** Contributes an axis's drawn tick labels as obstacles for labels that avoid axis labels. */
export class AxisLabelSource implements LabelSource {
    readonly usesPlacedLabels = false;
    readonly axisLabelObstacles = true;
    nodeDataVersion = 0;

    constructor(
        readonly id: string,
        /** Shapes in the space placement works in, offset from the canvas by `seriesRect`. */
        private readonly getShapes: (seriesRect: BBox) => readonly AxisLabelShape[]
    ) {}

    getLabelObstacles(seriesRect: BBox): LabelObstacle[] {
        return this.getShapes(seriesRect).map(({ box, lines }): LabelObstacle => ({
            kind: 'rect',
            box,
            category: 'axisLabel',
            sourceId: this.id,
            lines,
        }));
    }
}
