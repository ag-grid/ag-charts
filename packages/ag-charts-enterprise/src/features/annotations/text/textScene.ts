import type { Point } from 'ag-charts-core';

import { AnnotationType } from '../annotationTypes';
import { AnnotationScene } from '../scenes/annotationScene';
import { DivariantHandle } from '../scenes/handle';
import { TextualPointScene } from '../scenes/textualPointScene';
import type { TextTypeDatum } from './textDatum';

export class TextScene extends TextualPointScene<TextTypeDatum> {
    static override is(value: unknown): value is TextScene {
        return AnnotationScene.isCheck(value, AnnotationType.Text);
    }

    // Anchored text shares this scene, and its type, which `TextScene.is` checks.
    type = AnnotationType.Text;

    protected override readonly textPosition = 'bottom' as const;
    protected override readonly textAlignment = 'left' as const;

    constructor() {
        super();
        this.append([this.label, this.handle]);
    }

    protected override getHandleCoords(_datum: TextTypeDatum, point: Point): Point {
        const halfSize = DivariantHandle.HANDLE_SIZE / 2;
        return {
            x: point.x + halfSize,
            y: point.y + 2 + halfSize,
        };
    }
}
