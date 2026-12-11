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
    /** The median, over the label's box, of the contrast between its colour and the pixel beneath. */
    contrast: number;
    large: boolean;
}

interface SeriesGroups {
    contentGroup: Group;
    labelGroup?: Group;
    backgroundGroup?: Group;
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

function getDrawnSeriesLabels(chart: AgChartInstance<any>): Text[] {
    const labels: Text[] = [];
    for (const series of deproxy(chart).series as unknown as SeriesGroups[]) {
        for (const group of [series.contentGroup, series.labelGroup, series.backgroundGroup]) {
            if (group == null) continue;
            for (const text of textNodes(group)) {
                if (text.text != null && text.text !== '' && isDrawn(text)) labels.push(text);
            }
        }
    }
    return labels;
}

/** Redraws the chart without glyphs, keeping label backgrounds; the next render draws the labels again. */
function renderWithoutText(chart: AgChartInstance<any>, labels: Text[]): ImageData {
    const { scene } = deproxy(chart).ctx;
    const { context, element } = scene.canvas;
    const prototype = Object.getPrototypeOf(context) as CanvasRenderingContext2D;
    const fillText = vi.spyOn(prototype, 'fillText').mockImplementation(() => {});
    const strokeText = vi.spyOn(prototype, 'strokeText').mockImplementation(() => {});
    try {
        for (const label of labels) label.markDirty();
        scene.render();
        return context.getImageData(0, 0, element.width, element.height);
    } finally {
        fillText.mockRestore();
        strokeText.mockRestore();
        for (const label of labels) label.markDirty();
        scene.render();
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
    const bold = fontWeight === 'bold' || fontWeight === 'bolder' || Number(fontWeight) >= 700;
    return fontSize >= 24 || (bold && fontSize >= 18.66);
}

function labelContrast(label: Text, beneath: ImageData, scale: number) {
    const colour = Color.fromString(String(label.fill));
    let alpha = colour.a * (label.fillOpacity ?? 1);
    for (const node of label.traverseUp(true)) {
        alpha *= node instanceof Group || node instanceof Text ? node.opacity : 1;
    }
    const [r, g, b] = [colour.r * 255 * alpha, colour.g * 255 * alpha, colour.b * 255 * alpha];

    const { data, width: imageWidth, height: imageHeight } = beneath;
    const { x, y, width, height } = Transformable.toCanvas(label);
    const [x0, x1] = [Math.max(0, Math.floor(x * scale)), Math.min(imageWidth, Math.ceil((x + width) * scale))];
    const [y0, y1] = [Math.max(0, Math.floor(y * scale)), Math.min(imageHeight, Math.ceil((y + height) * scale))];

    const ratios: number[] = [];
    for (let py = y0; py < y1; py++) {
        for (let i = (py * imageWidth + x0) * 4, end = (py * imageWidth + x1) * 4; i < end; i += 4) {
            const [ur, ug, ub] = [data[i], data[i + 1], data[i + 2]];
            const text = luminance(r + ur * (1 - alpha), g + ug * (1 - alpha), b + ub * (1 - alpha));
            ratios.push(contrastRatio(text, luminance(ur, ug, ub)));
        }
    }
    ratios.sort((p, q) => p - q);
    return ratios[Math.floor(ratios.length / 2)] ?? 1;
}

/**
 * The contrast of each series label the chart draws against what it is drawn over: the text box and colour come from
 * the scene, and what is beneath from a render without text. Works on any chart, not only the first in a test.
 */
export function measureSeriesLabelContrast(chart: AgChartInstance<any>): LabelContrast[] {
    const labels = getDrawnSeriesLabels(chart);
    const { scene } = deproxy(chart).ctx;
    const beneath = renderWithoutText(chart, labels);
    const scale = beneath.width / scene.width;
    return labels.map((label) => ({
        text: String(label.text),
        contrast: labelContrast(label, beneath, scale),
        large: isLarge(label),
    }));
}

/** Up to `limit` labels below the threshold, worst first, as `"<text>" <ratio>:1`. */
export function labelsBelowThreshold(measured: LabelContrast[], threshold: ContrastThreshold, limit = 3): string[] {
    return measured
        .filter(({ contrast, large }) => contrast < (large ? threshold.large : threshold.normal))
        .sort((a, b) => a.contrast - b.contrast)
        .slice(0, limit)
        .map(({ text, contrast }) => `${JSON.stringify(text)} ${contrast.toFixed(2)}:1`);
}
