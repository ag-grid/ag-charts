import type { MementoOriginator } from 'ag-charts-core';
import { deepClone } from 'ag-charts-core';

import {
    type AnnotationLineStyle,
    type AnnotationLineStyleType,
    type AnnotationOptionsColorPickerType,
    AnnotationType,
    type ChannelTextPosition,
    type FibonacciAnnotationToolbarOptionsType,
    type FibonacciAnnotationType,
    type HasColorAnnotationType,
    type HasFontSizeAnnotationType,
    type HasLineStyleAnnotationType,
    type HasLineTextAnnotationType,
    type LineTextAlignment,
    type LineTextPosition,
} from './annotationTypes';
import type { AnnotationDatum } from './annotationsSuperTypes';
import { hasLineStyle, hasLineText } from './utils/has';
import { setColor, setFontSize, setLineStyle, setLineTextPosition } from './utils/styles';
import { isFibonacciType } from './utils/types';

interface DefaultsMemento {
    colors: DefaultColors;
    fontSizes: DefaultFontSizes;
    lineStyles: DefaultLineStyles;
    lineTextAlignments: DefaultLineTextAlignments;
    lineTextPositions: DefaultLineTextPositions;
    fibonacciOptions: DefaultFibonacciOptions;
}

type DefaultColors = Map<
    AnnotationType,
    Map<AnnotationOptionsColorPickerType, [string, string, number, boolean] | undefined>
>;
type DefaultFontSizes = Map<HasFontSizeAnnotationType, number | undefined>;
type DefaultLineStyles = Map<HasLineStyleAnnotationType, AnnotationLineStyle | undefined>;
type DefaultLineTextAlignments = Map<HasLineTextAnnotationType, LineTextAlignment | undefined>;
type DefaultLineTextPositions = Map<HasLineTextAnnotationType, LineTextPosition | ChannelTextPosition | undefined>;
type DefaultFibonacciOptions = Map<FibonacciAnnotationType, FibonacciAnnotationToolbarOptionsType>;

export class AnnotationDefaults implements MementoOriginator<DefaultsMemento> {
    mementoOriginatorKey = 'annotation-defaults' as const;

    private colors: DefaultColors = new Map(
        Object.values(AnnotationType).map((type) => [
            type,
            new Map([
                ['line-color', undefined],
                ['fill-color', undefined],
                ['text-color', undefined],
            ]),
        ])
    );

    private fontSizes: DefaultFontSizes = new Map([
        [AnnotationType.Callout, undefined],
        [AnnotationType.Comment, undefined],
        [AnnotationType.Note, undefined],
        [AnnotationType.Text, undefined],
        [AnnotationType.AnchoredText, undefined],
        [AnnotationType.AnchoredNote, undefined],
        [AnnotationType.Arrow, undefined],
        [AnnotationType.Line, undefined],
        [AnnotationType.DisjointChannel, undefined],
        [AnnotationType.ParallelChannel, undefined],
        [AnnotationType.DateRange, undefined],
        [AnnotationType.PriceRange, undefined],
        [AnnotationType.DatePriceRange, undefined],
    ]);

    private lineStyles: DefaultLineStyles = new Map([
        [AnnotationType.Line, undefined],
        [AnnotationType.HorizontalLine, undefined],
        [AnnotationType.VerticalLine, undefined],
        [AnnotationType.DisjointChannel, undefined],
        [AnnotationType.ParallelChannel, undefined],
        [AnnotationType.Arrow, undefined],
        [AnnotationType.DateRange, undefined],
        [AnnotationType.PriceRange, undefined],
        [AnnotationType.DatePriceRange, undefined],
    ]);

    private lineTextAlignments: DefaultLineTextAlignments = new Map([
        [AnnotationType.Line, undefined],
        [AnnotationType.HorizontalLine, undefined],
        [AnnotationType.VerticalLine, undefined],
        [AnnotationType.DisjointChannel, undefined],
        [AnnotationType.ParallelChannel, undefined],
        [AnnotationType.Arrow, undefined],
        [AnnotationType.DateRange, undefined],
        [AnnotationType.PriceRange, undefined],
        [AnnotationType.DatePriceRange, undefined],
    ]);

    private lineTextPositions: DefaultLineTextPositions = new Map([
        [AnnotationType.Line, undefined],
        [AnnotationType.HorizontalLine, undefined],
        [AnnotationType.VerticalLine, undefined],
        [AnnotationType.DisjointChannel, undefined],
        [AnnotationType.ParallelChannel, undefined],
        [AnnotationType.Arrow, undefined],
        [AnnotationType.DateRange, undefined],
        [AnnotationType.PriceRange, undefined],
        [AnnotationType.DatePriceRange, undefined],
    ]);

    private fibonacciOptions: DefaultFibonacciOptions = new Map([
        [
            AnnotationType.FibonacciRetracement,
            {
                bands: undefined,
                reverse: undefined,
                showFill: undefined,
            },
        ],
        [
            AnnotationType.FibonacciRetracementTrendBased,
            {
                bands: undefined,
                reverse: undefined,
                showFill: undefined,
            },
        ],
    ]);

    createMemento() {
        return {
            colors: deepClone(this.colors),
            fontSizes: deepClone(this.fontSizes),
            lineStyles: deepClone(this.lineStyles),
            lineTextAlignments: deepClone(this.lineTextAlignments),
            lineTextPositions: deepClone(this.lineTextPositions),
            fibonacciOptions: deepClone(this.fibonacciOptions),
        };
    }

    guardMemento(_blob: unknown): _blob is DefaultsMemento {
        return true;
    }

    restoreMemento(_version: string, _mementoVersion: string, blob: DefaultsMemento): void {
        this.colors = deepClone(blob.colors);
        this.fontSizes = deepClone(blob.fontSizes);
        this.lineStyles = deepClone(blob.lineStyles);
        this.lineTextAlignments = deepClone(blob.lineTextAlignments);
        this.lineTextPositions = deepClone(blob.lineTextPositions);
        this.fibonacciOptions = deepClone(blob.fibonacciOptions);
    }

    setDefaultColor(
        type: HasColorAnnotationType,
        colorType: AnnotationOptionsColorPickerType,
        colorOpacity: string,
        color: string,
        opacity: number,
        isMultiColor: boolean
    ) {
        this.colors.get(type)?.set(colorType, [colorOpacity, color, opacity, isMultiColor]);
    }

    setDefaultFontSize(type: HasFontSizeAnnotationType, fontSize: number) {
        this.fontSizes.set(type, fontSize);
    }

    setDefaultLineStyleType(type: HasLineStyleAnnotationType, lineStyleType: AnnotationLineStyleType | undefined) {
        const defaultStyle = this.lineStyles.get(type);
        if (defaultStyle) {
            defaultStyle.lineDash = lineStyleType;
        } else {
            this.lineStyles.set(type, { lineDash: lineStyleType });
        }
    }

    setDefaultLineStyleWidth(type: HasLineStyleAnnotationType, strokeWidth: number) {
        const defaultStyle = this.lineStyles.get(type);
        if (defaultStyle) {
            defaultStyle.strokeWidth = strokeWidth;
        } else {
            this.lineStyles.set(type, { strokeWidth });
        }
    }

    setDefaultLineTextAlignment(type: HasLineTextAnnotationType, alignment: LineTextAlignment) {
        this.lineTextAlignments.set(type, alignment);
    }

    setDefaultLineTextPosition(type: HasLineTextAnnotationType, position: LineTextPosition | ChannelTextPosition) {
        this.lineTextPositions.set(type, position);
    }

    setDefaultFibonacciOptions<K extends keyof FibonacciAnnotationToolbarOptionsType>(
        type: FibonacciAnnotationType | HasLineStyleAnnotationType,
        key: K,
        value: FibonacciAnnotationToolbarOptionsType[K]
    ) {
        if (type != AnnotationType.FibonacciRetracement && type != AnnotationType.FibonacciRetracementTrendBased)
            return;

        const options = this.fibonacciOptions.get(type)!;
        options[key] = value;
        this.fibonacciOptions.set(type, options);
    }

    applyDefaults(datum: AnnotationDatum) {
        for (const [annotationType, colors] of this.colors) {
            if (datum.type !== annotationType) continue;

            for (const [colorPickerType, [colorOpacity, color, opacity, isMultiColor] = []] of colors) {
                if (colorOpacity != null && color != null && opacity != null && isMultiColor != null) {
                    setColor(datum, colorPickerType, colorOpacity, color, opacity, isMultiColor);
                }
            }
        }

        for (const [annotationType, size] of this.fontSizes) {
            if (datum.type !== annotationType || size == null) continue;
            setFontSize(datum, size);
        }

        if (hasLineStyle(datum)) {
            const style = this.lineStyles.get(datum.type);
            if (style != null) setLineStyle(datum, style);
        }

        if (hasLineText(datum)) {
            const position = this.lineTextPositions.get(datum.type);
            const alignment = this.lineTextAlignments.get(datum.type);
            if (position != null) setLineTextPosition(datum, position);
            if (alignment != null) datum.text.alignment = alignment;
        }

        if (isFibonacciType(datum)) {
            const { bands, reverse, showFill } = this.fibonacciOptions.get(datum.type) ?? {};
            if (bands != null) datum.bands = bands;
            if (reverse != null) datum.reverse = reverse;
            if (showFill != null) datum.showFill = showFill;
        }
    }
}
