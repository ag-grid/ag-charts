import { BBox, type Text, Transformable, cachedTextMeasurer } from 'ag-charts-core';

/**
 * The box each line of a plain-text `node` is drawn in, before its transforms: its glyph box cut into equal rows,
 * each as wide as its trimmed line and aligned as the node aligns it. Independent of the collision code.
 */
export function drawnLineBoxes(node: Text): BBox[] {
    const box = node.getTextMeasureBBox();
    const lines = String(node.text)
        .split(/\r?\n/)
        .map((line) => line.trim());
    const rowHeight = box.height / lines.length;
    const measurer = cachedTextMeasurer(node);
    return lines.map((line, i) => {
        const width = measurer.textWidth(line);
        let x = box.x + (box.width - width) / 2;
        if (node.textAlign === 'left' || node.textAlign === 'start') x = box.x;
        if (node.textAlign === 'right' || node.textAlign === 'end') x = box.x + box.width - width;
        return new BBox(x, box.y + i * rowHeight, width, rowHeight);
    });
}

/** The canvas box each line of an unrotated plain-text `node` is drawn in. */
export function drawnCanvasLineBoxes(node: Text): BBox[] {
    return drawnLineBoxes(node).map((line) => Transformable.toCanvas(node, line));
}

/** How many pairs of the unrotated `nodes` draw a line over one another. */
export function overlappingLinePairs(nodes: Text[]): number {
    const lines = nodes.map(drawnCanvasLineBoxes);
    let count = 0;
    for (let i = 0; i < lines.length; i++) {
        for (let j = i + 1; j < lines.length; j++) {
            if (lines[i].some((a) => lines[j].some((b) => a.collidesBBox(b)))) count++;
        }
    }
    return count;
}
