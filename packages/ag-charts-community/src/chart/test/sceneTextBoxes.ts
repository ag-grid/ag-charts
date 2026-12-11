import { type BBox, Group, type Node, Text, Transformable } from 'ag-charts-core';

import { type ChartOrProxy, deproxy } from './utils';

/** What drew a text: a series, an axis, a legend, a caption (title, subtitle, footnote), or anything else. */
export type SceneTextOwner = 'series' | 'axis' | 'legend' | 'caption' | 'other';

/** A text node as drawn: its text and its box in canvas pixels, cut to the clip rects of the groups around it. */
export interface SceneTextBox {
    text: string;
    bbox: BBox;
    owner: SceneTextOwner;
}

function groupClipRect(group: Group): BBox | undefined {
    return (group as unknown as { clipRect?: BBox }).clipRect;
}

function ownerOf(layer: Node, seriesRoot: Node): SceneTextOwner {
    if (layer === seriesRoot) return 'series';
    if (layer.name?.startsWith('Axes')) return 'axis';
    if (layer.name === 'legend') return 'legend';
    if (layer.name === 'titles') return 'caption';
    return 'other';
}

/**
 * Every visible, non-empty text node the chart draws on its canvas. A text wholly clipped away is left out; a box that
 * is not finite is kept, so that a caller can report it.
 */
export function getSceneTextBoxes(chartOrProxy: ChartOrProxy<any>): SceneTextBox[] {
    const { seriesRoot } = deproxy(chartOrProxy);
    const root = seriesRoot.parentNode;
    if (root == null) throw new Error('The chart has no scene root.');
    const result: SceneTextBox[] = [];

    const walk = (node: Node, clip: BBox | undefined, owner: SceneTextOwner | undefined) => {
        if (!node.visible) return;
        if (node instanceof Group) {
            if (node.opacity <= 0) return;
            const localClip = groupClipRect(node);
            let childClip = clip;
            if (localClip != null) {
                const canvasClip = Transformable.toCanvas(node, localClip);
                childClip = clip == null ? canvasClip : clip.intersection(canvasClip);
                if (childClip == null) return;
            }
            for (const child of node.children()) {
                walk(child, childClip, owner ?? (node === root ? ownerOf(child, seriesRoot) : undefined));
            }
        } else if (node instanceof Text && node.opacity > 0) {
            const text = node.getPlainText();
            if (text === '') return;
            const box = Transformable.toCanvas(node);
            const bbox = clip == null || !box.isFinite() ? box : box.intersection(clip);
            if (bbox == null) return;
            result.push({ text, bbox, owner: owner ?? 'other' });
        }
    };

    walk(root, undefined, undefined);
    return result;
}
