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

/** Why a text node is not drawn: it or an ancestor is hidden or transparent, it is empty, or a clip cuts it away. */
export type SceneTextSkip = 'hidden' | 'transparent' | 'empty' | 'clipped';

export interface SceneTextWalk {
    boxes: SceneTextBox[];
    skipped: Record<SceneTextSkip, number>;
}

function groupClipRect(group: Group): BBox | undefined {
    return (group as unknown as { clipRect?: BBox }).clipRect;
}

function sceneRoot(chartOrProxy: ChartOrProxy<any>) {
    const { seriesRoot } = deproxy(chartOrProxy);
    const root = seriesRoot.parentNode;
    if (root == null) throw new Error('The chart has no scene root.');
    return { root, seriesRoot };
}

/** Any node's children, whatever its class, so that a count does not depend on the walk's idea of a container. */
function childrenOf(node: Node): Iterable<Node> {
    const children = (node as { children?: () => Iterable<Node> }).children;
    return typeof children === 'function' ? children.call(node) : [];
}

function countTexts(node: Node): number {
    let count = node instanceof Text ? 1 : 0;
    for (const child of childrenOf(node)) count += countTexts(child);
    return count;
}

/** Every text node in the chart's scene, drawn or not, found by following `children()` from the root. */
export function countSceneTexts(chartOrProxy: ChartOrProxy<any>): number {
    return countTexts(sceneRoot(chartOrProxy).root);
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

/**
 * Every visible, non-empty text node the chart draws on its canvas, and a count of the text nodes it does not draw. A
 * text wholly clipped away is counted, not returned; a box that is not finite is returned, so that a caller can report
 * it.
 */
export function walkSceneText(chartOrProxy: ChartOrProxy<any>): SceneTextWalk {
    const { root, seriesRoot } = sceneRoot(chartOrProxy);
    const result: SceneTextWalk = { boxes: [], skipped: { hidden: 0, transparent: 0, empty: 0, clipped: 0 } };

    const walk = (node: Node, clip: BBox | undefined, owner: SceneTextOwner | undefined) => {
        if (!node.visible) {
            result.skipped.hidden += countTexts(node);
        } else if ((node instanceof Group || node instanceof Text) && node.opacity <= 0) {
            result.skipped.transparent += countTexts(node);
        } else if (node instanceof Text) {
            visitText(node, clip, owner ?? 'other');
        } else if (node instanceof Group) {
            const children = childClipOf(node, clip);
            if (children == null) {
                result.skipped.clipped += countTexts(node);
                return;
            }
            for (const child of node.children()) {
                walk(child, children.clip, owner ?? (node === root ? ownerOf(child, seriesRoot) : undefined));
            }
        }
    };

    const visitText = (text: Text, clip: BBox | undefined, owner: SceneTextOwner) => {
        const plain = text.getPlainText();
        if (plain === '') {
            result.skipped.empty++;
            return;
        }
        const box = Transformable.toCanvas(text);
        const bbox = clip == null || !box.isFinite() ? box : box.intersection(clip);
        if (bbox == null) {
            result.skipped.clipped++;
        } else {
            result.boxes.push({ text: plain, bbox, owner });
        }
    };

    walk(root, undefined, undefined);
    return result;
}

/** Every visible, non-empty text node the chart draws on its canvas; see {@link walkSceneText}. */
export function getSceneTextBoxes(chartOrProxy: ChartOrProxy<any>): SceneTextBox[] {
    return walkSceneText(chartOrProxy).boxes;
}
