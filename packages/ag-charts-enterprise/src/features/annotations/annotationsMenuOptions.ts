import { _ModuleSupport } from 'ag-charts-community';
import type { Scale } from 'ag-charts-core';
import { BandScale, LogScale } from 'ag-charts-core';

import { type AnnotationLineStyleType, AnnotationType } from './annotationTypes';

export enum AnnotationOptions {
    Delete = 'delete',
    LineStrokeWidth = 'line-stroke-width',
    LineStyleType = 'line-style-type',
    LineColor = 'line-color',
    FillColor = 'fill-color',
    Lock = 'lock',
    TextColor = 'text-color',
    TextSize = 'text-size',
    Settings = 'settings',
    Move = 'move',
}

function channelMenuItemVisible(scale: Scale<any, any>) {
    return !(scale instanceof LogScale) && !(scale instanceof BandScale);
}

export const LINE_ANNOTATION_ITEMS: (_ModuleSupport.MenuItem<AnnotationType> & {
    visible?: (axisScale: Scale<any, any>) => boolean;
})[] = [
    {
        label: 'toolbarAnnotationsTrendLine',
        icon: 'trend-line-drawing',
        value: AnnotationType.Line,
    },
    {
        label: 'toolbarAnnotationsHorizontalLine',
        icon: 'horizontal-line-drawing',
        value: AnnotationType.HorizontalLine,
    },
    {
        label: 'toolbarAnnotationsVerticalLine',
        icon: 'vertical-line-drawing',
        value: AnnotationType.VerticalLine,
    },
    {
        label: 'toolbarAnnotationsParallelChannel',
        icon: 'parallel-channel-drawing',
        value: AnnotationType.ParallelChannel,
        visible: channelMenuItemVisible,
    },
    {
        label: 'toolbarAnnotationsDisjointChannel',
        icon: 'disjoint-channel-drawing',
        value: AnnotationType.DisjointChannel,
        visible: channelMenuItemVisible,
    },
];

export const FIBONACCI_ANNOTATION_ITEMS: _ModuleSupport.MenuItem<AnnotationType>[] = [
    {
        label: 'toolbarAnnotationsFibonacciRetracement',
        icon: 'fibonacci-retracement-drawing',
        value: AnnotationType.FibonacciRetracement,
    },
    {
        label: 'toolbarAnnotationsFibonacciRetracementTrendBased',
        icon: 'fibonacci-retracement-trend-based-drawing',
        value: AnnotationType.FibonacciRetracementTrendBased,
    },
];

export const FIBONACCI_RATIO_ITEMS: _ModuleSupport.MenuItem<number>[] = [
    { label: 'Fibonacci - Extended', value: 10 },
    { label: 'Fibonacci - 6 Band', value: 6 },
    { label: 'Fibonacci - 4 Band', value: 4 },
];

export const TEXT_ANNOTATION_ITEMS: _ModuleSupport.MenuItem<AnnotationType>[] = [
    { label: 'toolbarAnnotationsText', icon: 'text-annotation', value: AnnotationType.Text },
    { label: 'toolbarAnnotationsComment', icon: 'comment-annotation', value: AnnotationType.Comment },
    { label: 'toolbarAnnotationsCallout', icon: 'callout-annotation', value: AnnotationType.Callout },
    { label: 'toolbarAnnotationsNote', icon: 'note-annotation', value: AnnotationType.Note },
    { label: 'toolbarAnnotationsAnchoredText', icon: 'text-annotation', value: AnnotationType.AnchoredText },
    { label: 'toolbarAnnotationsAnchoredNote', icon: 'note-annotation', value: AnnotationType.AnchoredNote },
];

export const SHAPE_ANNOTATION_ITEMS: _ModuleSupport.MenuItem<AnnotationType>[] = [
    { label: 'toolbarAnnotationsArrow', icon: 'arrow-drawing', value: AnnotationType.Arrow },
    { label: 'toolbarAnnotationsArrowUp', icon: 'arrow-up-drawing', value: AnnotationType.ArrowUp },
    { label: 'toolbarAnnotationsArrowDown', icon: 'arrow-down-drawing', value: AnnotationType.ArrowDown },
];

export const MEASURER_ANNOTATION_ITEMS: _ModuleSupport.MenuItem<AnnotationType>[] = [
    {
        label: 'toolbarAnnotationsQuickDatePriceRange',
        icon: 'measurer-drawing',
        value: AnnotationType.QuickDatePriceRange,
    },
    { label: 'toolbarAnnotationsDateRange', icon: 'date-range-drawing', value: AnnotationType.DateRange },
    { label: 'toolbarAnnotationsPriceRange', icon: 'price-range-drawing', value: AnnotationType.PriceRange },
    {
        label: 'toolbarAnnotationsDatePriceRange',
        icon: 'date-price-range-drawing',
        value: AnnotationType.DatePriceRange,
    },
];

export const LINE_STROKE_WIDTH_ITEMS: _ModuleSupport.MenuItem<number>[] = [
    { strokeWidth: 1, label: '1', value: 1 },
    { strokeWidth: 2, label: '2', value: 2 },
    { strokeWidth: 3, label: '3', value: 3 },
    { strokeWidth: 4, label: '4', value: 4 },
    { strokeWidth: 8, label: '8', value: 8 },
];

export const LINE_STYLE_TYPE_ITEMS: _ModuleSupport.MenuItem<AnnotationLineStyleType>[] = [
    { icon: 'line-style-solid', altText: 'iconAltTextLineStyleSolid', value: 'solid' },
    { icon: 'line-style-dashed', altText: 'iconAltTextLineStyleDashed', value: 'dash' },
    { icon: 'line-style-dotted', altText: 'iconAltTextLineStyleDotted', value: 'dot' },
];

export const TEXT_SIZE_ITEMS: _ModuleSupport.MenuItem<number>[] = [
    { label: '10', value: 10 },
    { label: '12', value: 12 },
    { label: '14', value: 14 },
    { label: '16', value: 16 },
    { label: '18', value: 18 },
    { label: '22', value: 22 },
    { label: '28', value: 28 },
    { label: '36', value: 36 },
    { label: '46', value: 46 },
];

const ANNOTATION_ITEMS = [
    ...LINE_ANNOTATION_ITEMS,
    ...FIBONACCI_ANNOTATION_ITEMS,
    ...TEXT_ANNOTATION_ITEMS,
    ...SHAPE_ANNOTATION_ITEMS,
    ...MEASURER_ANNOTATION_ITEMS,
];

export function getAnnotationLabel(type: AnnotationType) {
    return ANNOTATION_ITEMS.find((item) => item.value === type)?.label;
}
