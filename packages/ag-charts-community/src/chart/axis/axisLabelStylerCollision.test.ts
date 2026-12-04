import { afterEach, describe, expect, it } from 'vitest';

import { rotatePoint } from 'ag-charts-core';
import type { AgCartesianChartOptions, AgChartInstance } from 'ag-charts-types';

import { labelBorderInset } from '../label';
import { type AxisLabelNode, getAxisLabelNodes } from '../test/axisAccessors';
import {
    IMAGE_SNAPSHOT_DEFAULTS,
    compareImageSnapshot,
    createChart,
    setupMockCanvas,
    setupMockConsole,
} from '../test/utils';

const categories = (count: number) => Array.from({ length: count }, (_, i) => `Item ${String(i + 1).padStart(2, '0')}`);
const data = (count: number, scale = 1) =>
    categories(count).map((category, i) => ({ category, value: (10 + ((i * 37) % 50)) * scale }));

// Each style alone takes a label past its plain neighbours, which clear each other unstyled.
const BOX = { fill: 'lightsteelblue', padding: 24 };
const BORDER = { border: { enabled: true, stroke: 'steelblue', strokeWidth: 2 } };
const BIG_FONT = { fontSize: 28 };

// Each label's box as drawn, in the frame its rotation is undone in. A boxed label's bounds already hold its
// padding, but not the outer half of its border stroke.
function drawnBoxes(nodes: AxisLabelNode[]) {
    return nodes.map((node) => {
        const box = node.computeBBoxWithoutTransforms()!;
        const inset = labelBorderInset(node.datum);
        const anchor = rotatePoint(node.x, node.y, -node.rotation);
        return {
            x: box.x - node.x + anchor.x - inset,
            y: box.y - node.y + anchor.y - inset,
            width: box.width + 2 * inset,
            height: box.height + 2 * inset,
        };
    });
}

function overlappingPairs(chart: AgChartInstance, position: string) {
    const boxes = drawnBoxes(getAxisLabelNodes(chart, position));
    let count = 0;
    for (let i = 0; i < boxes.length; i += 1) {
        for (let j = i + 1; j < boxes.length; j += 1) {
            const a = boxes[i];
            const b = boxes[j];
            const apart =
                a.x >= b.x + b.width || b.x >= a.x + a.width || a.y >= b.y + b.height || b.y >= a.y + a.height;
            if (!apart) count += 1;
        }
    }
    return count;
}

describe('axis label itemStyler collision', () => {
    setupMockConsole();
    const ctx = setupMockCanvas();
    let chart: AgChartInstance;

    afterEach(() => {
        chart?.destroy();
        (chart as unknown) = undefined;
    });

    // Every case styles some labels only, so each label must be measured with its own styles.
    const ordinal = (value: unknown) =>
        typeof value === 'number' ? value : Number.parseInt(String(value).slice(5), 10);
    const alternate =
        (style: object, step = 1, offset = 0) =>
        ({ value }: { value: unknown }) =>
            ((ordinal(value) - offset) / step) % 2 === 0 ? style : undefined;

    const cases: { name: string; options: AgCartesianChartOptions; positions: string[] }[] = [
        {
            // Bottom: boxed and enlarged labels on a category axis. Left: bordered labels on a number axis.
            name: 'axis-label-styler-collision-vertical-bars',
            positions: ['bottom', 'left'],
            options: {
                data: data(12),
                series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
                axes: {
                    x: {
                        type: 'category',
                        position: 'bottom',
                        label: {
                            itemStyler: ({ value }) => {
                                if (ordinal(value) % 4 === 0) return BOX;
                                if (ordinal(value) % 4 === 2) return BIG_FONT;
                            },
                        },
                    },
                    y: {
                        type: 'number',
                        position: 'left',
                        interval: { step: 2 },
                        label: { itemStyler: alternate(BORDER, 4) },
                    },
                },
            },
        },
        {
            // Left: boxed labels on a vertical category axis. Bottom: enlarged labels on a number axis.
            name: 'axis-label-styler-collision-horizontal-bars',
            positions: ['left', 'bottom'],
            options: {
                data: data(32, 10),
                series: [{ type: 'bar', direction: 'horizontal', xKey: 'category', yKey: 'value' }],
                axes: {
                    x: {
                        type: 'number',
                        position: 'bottom',
                        interval: { step: 25 },
                        label: { itemStyler: ({ value }) => (value % 100 === 0 ? BIG_FONT : undefined) },
                    },
                    y: {
                        type: 'category',
                        position: 'left',
                        label: { itemStyler: alternate({ ...BOX, padding: 6 }, 2, 1) },
                    },
                },
            },
        },
    ];

    it.each(cases)('keeps $name labels clear of each other as styled', async ({ name, options, positions }) => {
        chart = await createChart(options);

        for (const position of positions) {
            expect(getAxisLabelNodes(chart, position).length, position).toBeGreaterThan(1);
            expect.soft(overlappingPairs(chart, position), position).toBe(0);
        }

        await compareImageSnapshot(chart, ctx, { ...IMAGE_SNAPSHOT_DEFAULTS, customSnapshotIdentifier: name });
    });
});
