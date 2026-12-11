import { vi } from 'vitest';

import { Color, Group, type Node, Text, Transformable } from 'ag-charts-core';
import type { AgChartInstance } from 'ag-charts-types';

import { deproxy } from './utils';

export interface ContrastThreshold {
    normal: number;
    /** WCAG large text: at least 24px, or 18.66px bold. */
    large: number;
}

/** The contrast series labels need in each theme; `undefined` measures without asserting. */
export const LABEL_CONTRAST_THRESHOLDS = {
    'ag-default': undefined,
    'ag-default-dark': { normal: 3, large: 3 },
    'ag-opal': { normal: 4.5, large: 3 },
    'ag-opal-dark': { normal: 4.5, large: 3 },
    'ag-opal-financial-dark': { normal: 4.5, large: 3 },
} satisfies Record<string, ContrastThreshold | undefined>;

type LabelEnabler = (series: object) => object;

const labelOn =
    (key: string): LabelEnabler =>
    (series) => ({ ...series, [key]: { ...Reflect.get(series, key), enabled: true } });
const withLabel = labelOn('label');
const withSectorAndCalloutLabels: LabelEnabler = (series) =>
    labelOn('calloutLabel')(labelOn('sectorLabel')({ sectorLabelKey: Reflect.get(series, 'angleKey'), ...series }));

/** How each series type turns on every label it draws. */
const LABEL_ENABLERS: Record<string, LabelEnabler> = {
    area: withLabel,
    bar: withLabel,
    bubble: withLabel,
    histogram: withLabel,
    line: withLabel,
    scatter: (series) => withLabel({ labelKey: Reflect.get(series, 'yKey'), ...series }),
    donut: withSectorAndCalloutLabels,
    pie: withSectorAndCalloutLabels,
    heatmap: withLabel,
};

/** The options with every label turned on for each series whose type is listed in `LABEL_ENABLERS`. */
export function withSeriesLabelsEnabled<T extends { series?: object[] }>(options: T): T {
    const series = options.series?.map((s) => LABEL_ENABLERS[String(Reflect.get(s, 'type'))]?.(s) ?? s);
    return { ...options, series };
}

export interface LabelContrast {
    text: string;
    /**
     * The 10th percentile, over the pixels the label's glyphs cover, of the contrast between its colour and the pixel
     * beneath. Labels whose glyphs cover no pixel are left out.
     */
    contrast: number;
    large: boolean;
}

function* textNodes(node: Node): Generator<Text> {
    if (node instanceof Text) yield node;
    if (node instanceof Group) {
        for (const child of node.children()) yield* textNodes(child);
    }
}

function isDrawn(node: Node) {
    for (const ancestor of node.traverseUp(true)) {
        if (!ancestor.visible) return false;
    }
    return true;
}

/** Every drawn text under the series and annotation roots, which hold all series content and no axes. */
function getDrawnSeriesLabels(chart: AgChartInstance<any>): Text[] {
    const { seriesRoot, annotationRoot } = deproxy(chart);
    const labels: Text[] = [];
    for (const root of [seriesRoot, annotationRoot]) {
        for (const text of textNodes(root)) {
            if (text.text != null && text.text !== '' && isDrawn(text)) labels.push(text);
        }
    }
    return labels;
}

/** A colour series never use, so the mask render changes every pixel a glyph covers. */
const MASK_COLOUR = '#ff00fe';

/**
 * Renders the chart twice, without glyphs and with every glyph in `MASK_COLOUR`, keeping label backgrounds; the chart is
 * then drawn again as it was. Text strokes are dropped from both and their contrast is not measured, which can only
 * lower the result.
 */
function renderWithoutAndMaskedText(chart: AgChartInstance<any>, labels: Text[]) {
    const { scene } = deproxy(chart).ctx;
    const { context, element } = scene.canvas;
    const render = () => {
        for (const label of labels) label.markDirty();
        scene.render();
        return context.getImageData(0, 0, element.width, element.height);
    };
    // The spies are on the prototype every mock canvas context shares, so restore them before any other chart draws.
    const prototype = Object.getPrototypeOf(context) as CanvasRenderingContext2D;
    const fillText = Reflect.get<CanvasRenderingContext2D, 'fillText'>(prototype, 'fillText');
    const fillTextSpy = vi.spyOn(prototype, 'fillText').mockImplementation(() => {});
    const strokeTextSpy = vi.spyOn(prototype, 'strokeText').mockImplementation(() => {});
    try {
        const beneath = render();
        fillTextSpy.mockImplementation(function (this: CanvasRenderingContext2D, ...args) {
            this.fillStyle = MASK_COLOUR;
            fillText.apply(this, args);
        });
        return { beneath, masked: render() };
    } finally {
        fillTextSpy.mockRestore();
        strokeTextSpy.mockRestore();
        render();
    }
}

// OPTIMIZATION: one table lookup per channel instead of a power per pixel.
const LINEAR = Array.from({ length: 256 }, (_, v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

/** WCAG relative luminance of 0–255 channels. */
function luminance(r: number, g: number, b: number) {
    return 0.2126 * LINEAR[Math.round(r)] + 0.7152 * LINEAR[Math.round(g)] + 0.0722 * LINEAR[Math.round(b)];
}

function contrastRatio(a: number, b: number) {
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function isLarge({ fontSize, fontWeight }: Text) {
    // 'bolder' is relative to the parent's weight, so it is not taken as bold.
    const bold = fontWeight === 'bold' || Number(fontWeight) >= 700;
    return fontSize >= 24 || (bold && fontSize >= 18.66);
}

function labelColour(label: Text) {
    if (typeof label.fill !== 'string') {
        throw new Error(
            `Label "${String(label.text)}" has a gradient or pattern fill, which the contrast check cannot measure.`
        );
    }
    const colour = Color.fromString(label.fill);
    let alpha = colour.a * (label.fillOpacity ?? 1);
    for (const node of label.traverseUp(true)) {
        alpha *= node instanceof Group || node instanceof Text ? node.opacity : 1;
    }
    return { r: colour.r * 255 * alpha, g: colour.g * 255 * alpha, b: colour.b * 255 * alpha, alpha };
}

/** The contrast at the pixels the label's glyphs cover, or `undefined` when they cover none. */
function labelContrast(label: Text, masked: ImageData, beneath: ImageData, scale: number) {
    const { r, g, b, alpha } = labelColour(label);
    const { width: imageWidth, height: imageHeight } = beneath;
    const { x, y, width, height } = Transformable.toCanvas(label);
    const [x0, x1] = [Math.max(0, Math.floor(x * scale)), Math.min(imageWidth, Math.ceil((x + width) * scale))];
    const [y0, y1] = [Math.max(0, Math.floor(y * scale)), Math.min(imageHeight, Math.ceil((y + height) * scale))];

    const ratios: number[] = [];
    for (let py = y0; py < y1; py++) {
        for (let i = (py * imageWidth + x0) * 4, end = (py * imageWidth + x1) * 4; i < end; i += 4) {
            const [ur, ug, ub] = [beneath.data[i], beneath.data[i + 1], beneath.data[i + 2]];
            if (masked.data[i] === ur && masked.data[i + 1] === ug && masked.data[i + 2] === ub) continue;
            const [tr, tg, tb] = [r + ur * (1 - alpha), g + ug * (1 - alpha), b + ub * (1 - alpha)];
            const text = luminance(tr, tg, tb);
            ratios.push(contrastRatio(text, luminance(ur, ug, ub)));
        }
    }
    ratios.sort((p, q) => p - q);
    return ratios.length === 0 ? undefined : ratios[Math.floor(ratios.length / 10)];
}

/**
 * The contrast of each series label the chart draws against what it is drawn over. The label's colour and box come from
 * the scene; its glyphs are the pixels in the box that a render with text in a mask colour changes, and what is beneath
 * each glyph pixel comes from a render without text. Works on any chart, not only the first in a test.
 */
export function measureSeriesLabelContrast(chart: AgChartInstance<any>): LabelContrast[] {
    const labels = getDrawnSeriesLabels(chart);
    const { scene } = deproxy(chart).ctx;
    const { beneath, masked } = renderWithoutAndMaskedText(chart, labels);
    const scale = beneath.width / scene.width;
    return labels.flatMap((label) => {
        const contrast = labelContrast(label, masked, beneath, scale);
        return contrast == null ? [] : [{ text: String(label.text), contrast, large: isLarge(label) }];
    });
}

/** Every label below the threshold, worst first. */
export function labelsBelowThreshold(measured: LabelContrast[], threshold: ContrastThreshold): LabelContrast[] {
    return measured
        .filter(({ contrast, large }) => contrast < (large ? threshold.large : threshold.normal))
        .sort((a, b) => a.contrast - b.contrast);
}

/** Up to `limit` labels as `"<text>" <ratio>:1`, for a failure message. */
export function describeLabels(labels: LabelContrast[], limit = 3): string {
    return labels
        .slice(0, limit)
        .map(({ text, contrast }) => `${JSON.stringify(text)} ${contrast.toFixed(2)}:1`)
        .join(', ');
}
