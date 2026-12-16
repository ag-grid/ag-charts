import { type BBox, Group, type Node, Text, Transformable } from 'ag-charts-core';

import { type ChartOrProxy, deproxy } from './utils';

/**
 * What drew a text: a series, an axis title, axis tick labels, other axis text, a legend, a caption (title, subtitle,
 * footnote), or anything else.
 */
export type SceneTextOwner = 'series' | 'axis title' | 'axis labels' | 'axis' | 'legend' | 'caption' | 'other';

/** A text node as drawn: its text, its box in canvas pixels cut to the clip rects around it, and what drew it. */
export interface SceneTextBox {
    text: string;
    bbox: BBox;
    owner: SceneTextOwner;
    /** For an axis title, the id of its axis. */
    axis?: string;
}

interface TextOwnership {
    owner: SceneTextOwner;
    axis?: string;
}

/** Why a text node is not drawn: it or an ancestor is hidden or transparent, it is empty, or a clip cuts it away. */
export type SceneTextSkip = 'hidden' | 'transparent' | 'empty' | 'clipped';

export interface SceneTextWalk {
    boxes: SceneTextBox[];
    skipped: Record<SceneTextSkip, number>;
}

// Scene internals are the only source here: pixels cannot say which text crossed which edge, nor what drew it.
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

/** Axis groups are named `<axis id>-Axis-heading` for the title and `<axis id>-Axis-tick-labels` for the labels. */
function axisPartOf(group: Node, ownership: TextOwnership): TextOwnership {
    if (ownership.owner !== 'axis' || group.name == null) return ownership;
    const heading = /^(.*)-Axis-heading$/.exec(group.name);
    if (heading) return { owner: 'axis title', axis: heading[1] };
    if (group.name.endsWith('-Axis-tick-labels')) return { owner: 'axis labels' };
    return ownership;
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

    const walk = (node: Node, clip: BBox | undefined, ownership: TextOwnership | undefined) => {
        if (!node.visible) {
            result.skipped.hidden += countTexts(node);
        } else if ((node instanceof Group || node instanceof Text) && node.opacity <= 0) {
            result.skipped.transparent += countTexts(node);
        } else if (node instanceof Text) {
            visitText(node, clip, ownership ?? { owner: 'other' });
        } else if (node instanceof Group) {
            const children = childClipOf(node, clip);
            if (children == null) {
                result.skipped.clipped += countTexts(node);
                return;
            }
            for (const child of node.children()) {
                const childOwnership = node === root ? { owner: ownerOf(child, seriesRoot) } : ownership;
                walk(child, children.clip, childOwnership && axisPartOf(child, childOwnership));
            }
        }
    };

    const visitText = (text: Text, clip: BBox | undefined, ownership: TextOwnership) => {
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
            result.boxes.push({ text: plain, bbox, ...ownership });
        }
    };

    walk(root, undefined, undefined);
    return result;
}
