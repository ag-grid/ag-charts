import { lineHeightAtSize } from 'ag-charts-core';

import type { FontFields } from '../annotationDatum';
import type {
    AnnotationLineStyle,
    AnnotationOptionsColorPickerType,
    ChannelTextPosition,
    LineTextPosition,
} from '../annotationTypes';
import type {
    AnnotationDatum,
    ChannelDatumType,
    EphemeralDatumType,
    LineDatumType,
    MeasurerDatumType,
} from '../annotationsSuperTypes';
import { hasBackground, hasFillField, hasIconColor, hasLineText, hasStroke } from './has';
import { isChannelType, isCrossLineType, isFibonacciType, isTextType } from './types';

export function setFontSize(datum: AnnotationDatum, fontSize: number) {
    if (isTextType(datum)) resizeFont(datum, fontSize);
    if (hasLineText(datum)) resizeFont(datum.text, fontSize);
}

/** Sets the font size, keeping a set `lineHeight` in proportion to it. */
export function resizeFont(font: FontFields, fontSize: number) {
    if (font.lineHeight != null) font.lineHeight = lineHeightAtSize(font, fontSize);
    font.fontSize = fontSize;
}

export function setLineStyle(
    datum: Exclude<LineDatumType | ChannelDatumType | MeasurerDatumType, EphemeralDatumType>,
    style?: AnnotationLineStyle
) {
    datum.strokeWidth = style?.strokeWidth ?? datum.strokeWidth ?? 1;

    // An explicit style choice replaces any other dash pattern.
    if (style?.lineDash != null) datum.lineDash = style.lineDash;
}

export function setLineTextPosition(
    datum: Exclude<LineDatumType | ChannelDatumType | MeasurerDatumType, EphemeralDatumType>,
    position: LineTextPosition | ChannelTextPosition
) {
    if (isChannelType(datum)) {
        datum.text.position = position === 'center' ? 'inside' : position;
    } else {
        datum.text.position = position === 'inside' ? 'center' : position;
    }
}

/** The fields `setColor` writes for a colour picker type, mirroring its branches. */
function colorFields(datum: AnnotationDatum, colorPickerType: AnnotationOptionsColorPickerType) {
    const fields: Array<[object, string[]]> = [];
    switch (colorPickerType) {
        case `fill-color`:
            if (hasFillField(datum)) fields.push([datum, ['fill', 'fillOpacity']]);
            if (hasBackground(datum)) fields.push([datum.background, ['fill', 'fillOpacity']]);
            break;

        case `line-color`:
            if (isCrossLineType(datum)) {
                fields.push([datum.axisLabel, ['fill', 'fillOpacity', 'stroke', 'strokeOpacity']]);
            }
            if (hasIconColor(datum)) {
                fields.push([datum.marker, ['fill', 'fillOpacity']]);
            } else if (hasStroke(datum)) {
                const colorKeys = isFibonacciType(datum) ? ['isMultiColor', 'rangeStroke'] : ['stroke'];
                fields.push([datum, ['strokeOpacity', ...colorKeys]]);
            }
            break;

        case `text-color`:
            if (isTextType(datum)) fields.push([datum, ['color']]);
            if (hasLineText(datum)) fields.push([datum.text, ['color']]);
            break;
    }
    return fields;
}

/** Takes what `setColor` would overwrite, and returns a function that puts it back. */
export function captureColor(datum: AnnotationDatum, colorPickerType: AnnotationOptionsColorPickerType) {
    const saved = colorFields(datum, colorPickerType).flatMap(([target, keys]) =>
        keys.map((key) => ({ target: target as Record<string, unknown>, key, value: (target as any)[key] }))
    );
    return () => {
        for (const { target, key, value } of saved) {
            if (value === undefined) {
                delete target[key];
            } else {
                target[key] = value;
            }
        }
    };
}

export function setColor(
    datum: AnnotationDatum,
    colorPickerType: AnnotationOptionsColorPickerType,
    colorOpacity: string,
    color: string,
    opacity: number,
    isMultiColor: boolean
) {
    switch (colorPickerType) {
        case `fill-color`: {
            if (hasFillField(datum)) {
                datum.fill = color;
                datum.fillOpacity = opacity;
            }
            if (hasBackground(datum)) {
                datum.background.fill = color;
                datum.background.fillOpacity = opacity;
            }
            break;
        }

        case `line-color`: {
            if (isCrossLineType(datum)) {
                datum.axisLabel.fill = color;
                datum.axisLabel.fillOpacity = opacity;
                datum.axisLabel.stroke = color;
                datum.axisLabel.strokeOpacity = opacity;
            }

            if (hasIconColor(datum)) {
                datum.marker.fill = color;
                datum.marker.fillOpacity = opacity;
            } else if (hasStroke(datum)) {
                datum.strokeOpacity = opacity;
                if (isFibonacciType(datum)) {
                    datum.isMultiColor = isMultiColor;
                    datum.rangeStroke = color;
                } else {
                    datum.stroke = color;
                }
            }

            break;
        }

        case `text-color`: {
            if (isTextType(datum)) datum.color = colorOpacity;
            if (hasLineText(datum)) datum.text.color = color;
            break;
        }
    }
}
