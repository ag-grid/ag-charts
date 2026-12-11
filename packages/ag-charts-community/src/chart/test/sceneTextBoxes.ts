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

/** The clip for a group's children, in canvas pixels; `undefined` when the group clips everything away. */
function childClipOf(group: Group, clip: BBox | undefined): { clip: BBox | undefined } | undefined {
    const localClip = groupClipRect(group);
    if (localClip == null) return { clip };
    const canvasClip = Transformable.toCanvas(group, localClip);
    const childClip = clip == null ? canvasClip : clip.intersection(canvasClip);
    return childClip == null ? undefined : { clip: childClip };
}

function textBoxOf(text: Text, clip: BBox | undefined, owner: SceneTextOwner): SceneTextBox | undefined {
    if (text.opacity <= 0) return undefined;
    const plain = text.getPlainText();
    if (plain === '') return undefined;
    const box = Transformable.toCanvas(text);
    const bbox = clip == null || !box.isFinite() ? box : box.intersection(clip);
    return bbox == null ? undefined : { text: plain, bbox, owner };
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
        if (node instanceof Text) {
            const box = textBoxOf(node, clip, owner ?? 'other');
            if (box != null) result.push(box);
            return;
        }
        if (!(node instanceof Group) || node.opacity <= 0) return;
        const children = childClipOf(node, clip);
        if (children == null) return;
        for (const child of node.children()) {
            walk(child, children.clip, owner ?? (node === root ? ownerOf(child, seriesRoot) : undefined));
        }
    };

    walk(root, undefined, undefined);
    return result;
}
