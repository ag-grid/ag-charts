import { type Text, Transformable } from 'ag-charts-core';

const formatter = ({ value }: { value: unknown }) => `${String(value)}\nand a much longer second line`;

/** A box drawn round a label, which it then collides by. */
export const LABEL_BOX = { border: { enabled: true, stroke: 'red' }, padding: 8 };
/** An `itemStyler` result that takes the box away. */
export const NO_LABEL_BOX = { border: { enabled: false } };

/** Two-line label options, the second line far longer than the first, hidden where they collide. */
export function multiLineLabel(options: object = {}): object {
    return { formatter, fontSize: 12, fontWeight: 'normal', collision: { alwaysShow: false }, ...options };
}

/** Each label as its text and drawn position, to compare which labels a chart shows and where. */
export function shownLabels(nodes: Text[]): string[] {
    return nodes.map((node) => {
        const { x, y } = Transformable.toCanvas(node);
        return `${String(node.text).split('\n')[0]}@${Math.round(x)},${Math.round(y)}`;
    });
}
