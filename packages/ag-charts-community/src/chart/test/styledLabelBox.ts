import { expect } from 'vitest';

const formatter = ({ value }: { value: unknown }) => `${String(value)}\nand a much longer second line`;
const border = { enabled: true, stroke: 'red' };
const padding = 8;

/**
 * Multi-line labels collide by the box their `itemStyler` draws, as if boxed by their options, and by their
 * lines when it removes the box. `visibleLabels` renders the chart with the label options given and counts
 * the labels shown.
 */
export async function expectCollisionByStyledLabelBox(visibleLabels: (label: object) => Promise<number>) {
    const count = (box: object) =>
        visibleLabels({ formatter, fontSize: 12, fontWeight: 'normal', collision: { alwaysShow: false }, ...box });
    const boxed = await count({ border, padding });
    const unboxed = await count({});
    expect(unboxed).toBeGreaterThan(boxed);
    expect(await count({ itemStyler: () => ({ border, padding }) })).toBe(boxed);
    expect(await count({ border, padding, itemStyler: () => ({ border: { enabled: false } }) })).toBe(unboxed);
}
