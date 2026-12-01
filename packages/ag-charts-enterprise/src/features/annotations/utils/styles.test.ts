import { describe, expect, it } from 'vitest';

import type { FontFields } from '../annotationDatum';
import { annotationDatums } from '../annotationDatums';
import type { AnnotationOptionsColorPickerType } from '../annotationTypes';
import { captureColor, resizeFont, setColor } from './styles';

describe('annotation style utils', () => {
    describe('resizeFont', () => {
        it('keeps a set lineHeight in proportion to the new font size', () => {
            const font: FontFields = { fontFamily: 'Verdana', fontSize: 10, lineHeight: 15 };
            resizeFont(font, 20);
            expect(font).toEqual({ fontFamily: 'Verdana', fontSize: 20, lineHeight: 30 });
        });

        it('leaves an unset lineHeight unset', () => {
            const font: FontFields = { fontFamily: 'Verdana', fontSize: 10 };
            resizeFont(font, 20);
            expect(font).toEqual({ fontFamily: 'Verdana', fontSize: 20 });
        });
    });

    describe('captureColor', () => {
        const colorTypes: AnnotationOptionsColorPickerType[] = ['line-color', 'fill-color', 'text-color'];
        const cases = Object.entries(annotationDatums).flatMap(([type, datumType]) =>
            colorTypes.map((colorType) => [type, colorType, datumType] as const)
        );

        it.each(cases)('puts back what %s %s overwrites', (_type, colorType, datumType) => {
            const datum = datumType.create();
            const before = structuredClone(datum);

            const restore = captureColor(datum, colorType);
            setColor(datum, colorType, '#00ff0080', '#00ff00', 0.5, true);
            restore();

            expect(datum).toEqual(before);
        });
    });
});
