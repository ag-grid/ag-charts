import { afterEach, describe, expect, it } from 'vitest';

import type { AgChartInstance, AgChartOptions, AgChordSeriesOptions, AgSankeySeriesOptions } from 'ag-charts-community';
import { getLegendItemNodes, getSeriesOptions, setupMockCanvas, setupMockConsole } from 'ag-charts-community-test';
import type { Shape } from 'ag-charts-core';

import { getEnterpriseSelectionNodes } from '../../test/enterpriseSeriesAccessors';
import { createEnterpriseChart } from '../../test/utils';

type FlowSeriesOptions = AgSankeySeriesOptions | AgChordSeriesOptions;

const FIVE_NODES = [
    { from: 'A', to: 'B', size: 5 },
    { from: 'A', to: 'C', size: 3 },
    { from: 'B', to: 'D', size: 4 },
    { from: 'C', to: 'D', size: 2 },
    { from: 'C', to: 'E', size: 1 },
];

const hubWithLeaves = (leafCount: number) =>
    Array.from({ length: leafCount }, (_, index) => ({ from: 'Hub', to: `Leaf ${index + 1}`, size: 1 }));

const legendMarkerColours = (chart: AgChartInstance) =>
    getLegendItemNodes(chart).map(({ label, marker }) => ({
        id: label.text,
        fill: marker?.fill,
        stroke: marker?.stroke,
    }));

const nodeColoursInLegendOrder = (chart: AgChartInstance) => {
    const byId = new Map(
        getEnterpriseSelectionNodes<Shape<{ id: string }>>(chart, 'nodeSelection').map(({ datum, fill, stroke }) => [
            datum?.id,
            { fill, stroke },
        ])
    );
    return getLegendItemNodes(chart).map(({ label }) => ({ id: label.text, ...byId.get(label.text) }));
};

describe.each(['sankey', 'chord'] as const)('%s legend', (type) => {
    setupMockConsole();
    setupMockCanvas();
    let chart: AgChartInstance | undefined;

    afterEach(() => {
        chart?.destroy();
        chart = undefined;
    });

    const legendOptions = (data: object[], series: Partial<FlowSeriesOptions> = {}): AgChartOptions => ({
        data,
        legend: { enabled: true },
        series: [{ type, fromKey: 'from', toKey: 'to', sizeKey: 'size', ...series } as FlowSeriesOptions],
    });

    it('colours each marker as its node', async () => {
        chart = await createEnterpriseChart(legendOptions(FIVE_NODES));

        const markers = legendMarkerColours(chart);
        expect(markers.map(({ id }) => id)).toEqual(['A', 'B', 'C', 'D', 'E']);
        expect(markers.every(({ fill, stroke }) => fill != null && stroke != null)).toBe(true);
        expect(markers).toEqual(nodeColoursInLegendOrder(chart));
    });

    it('wraps marker colours around the palette as the nodes do', async () => {
        chart = await createEnterpriseChart(legendOptions(hubWithLeaves(24)));

        const { fills } = getSeriesOptions<{ fills: unknown[] }>(chart);
        expect(getLegendItemNodes(chart).length).toBeGreaterThan(fills.length);
        expect(legendMarkerColours(chart)).toEqual(nodeColoursInLegendOrder(chart));
    });

    it('colours markers from user-supplied fills and strokes', async () => {
        chart = await createEnterpriseChart(
            legendOptions(FIVE_NODES, { fills: ['#111111', '#222222'], strokes: ['#aaaaaa', '#bbbbbb'] })
        );

        const markers = legendMarkerColours(chart);
        expect(markers).toEqual([
            { id: 'A', fill: '#111111', stroke: '#aaaaaa' },
            { id: 'B', fill: '#222222', stroke: '#bbbbbb' },
            { id: 'C', fill: '#111111', stroke: '#aaaaaa' },
            { id: 'D', fill: '#222222', stroke: '#bbbbbb' },
            { id: 'E', fill: '#111111', stroke: '#aaaaaa' },
        ]);
        expect(markers).toEqual(nodeColoursInLegendOrder(chart));
    });

    it.each([
        {
            fills: ['#111111', '#222222', '#333333'],
            strokes: ['#aaaaaa', '#bbbbbb'],
            expected: ['#aaaaaa', '#bbbbbb', '#aaaaaa', '#bbbbbb', '#aaaaaa'],
        },
        {
            fills: ['#111111', '#222222'],
            strokes: ['#aaaaaa', '#bbbbbb', '#cccccc'],
            expected: ['#aaaaaa', '#bbbbbb', '#cccccc', '#aaaaaa', '#bbbbbb'],
        },
    ])(
        'cycles strokes on their own length with fills $fills and strokes $strokes',
        async ({ fills, strokes, expected }) => {
            chart = await createEnterpriseChart(legendOptions(FIVE_NODES, { fills, strokes }));

            const markers = legendMarkerColours(chart);
            expect(markers.map(({ stroke }) => stroke)).toEqual(expected);
            expect(markers).toEqual(nodeColoursInLegendOrder(chart));
            const linkStrokes = getEnterpriseSelectionNodes<Shape>(chart, 'linkSelection').map(({ stroke }) => stroke);
            expect(linkStrokes.length).toBeGreaterThan(0);
            expect(linkStrokes.every((stroke) => stroke != null)).toBe(true);
        }
    );
});
