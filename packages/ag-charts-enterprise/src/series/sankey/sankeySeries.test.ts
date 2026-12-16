import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
    AgCartesianChartOptions,
    AgChartInstance,
    AgChartOptions,
    AgPolarChartOptions,
    AgSankeySeriesLabelOptions,
    AgSankeySeriesLinkItemStylerParams,
    AgSankeySeriesNodeItemStylerParams,
    AgStandaloneChartOptions,
    InteractionRange,
} from 'ag-charts-community';
import { AgCharts } from 'ag-charts-community';
import {
    type ChartOrProxy,
    GALLERY_EXAMPLES,
    MIN_TOOLTIP_HIDE_DELAY,
    PATTERN_SNAPSHOT_DEFAULTS,
    type SceneGeometrySample,
    clickAction,
    compareImageSnapshot,
    createSceneGeometrySampler,
    deproxy,
    describeSeriesConformance,
    expectNoAnimation,
    expectWarningsCalls,
    getSeriesAt,
    getSeriesContextNodeData,
    getSeriesOptions,
    getSeriesSelectionNodes,
    hoverAction,
    setupMockCanvas,
    setupMockConsole,
    spyOnAnimationFrames,
    waitForChartStability,
} from 'ag-charts-community-test';
import { type Text, Transformable } from 'ag-charts-core';

import { ENTERPRISE_SERIES_FIXTURES } from '../../test/conformance/enterpriseSeriesFixtures';
import {
    getFlowHighlightNode,
    getFlowLinkData,
    getFlowNodeData,
    getSeriesGroup,
} from '../../test/enterpriseSeriesAccessors';
import { describeFlowProportionShadow, flowProportionShadowOptions } from '../../test/flowProportionShadowTests';
import {
    SMALL_SHADOW,
    collectShapes,
    createEnterpriseChart,
    createStockThemedChart,
    mockCssVarColorSupport,
    pixelAt,
    prepareEnterpriseTestOptions,
} from '../../test/utils';
import { FlowProportionDatumType } from '../flow-proportion/flowDatumIndex';

// What sankey's node datums add to the flow-proportion datum; the series does not export its own datum type.
interface SankeyNodeBox {
    x: number;
    y: number;
    width: number;
    height: number;
}

type LabelNode = Text<{ nodeDatum: unknown }>;

// Sankey labels hold plain strings.
const textOf = (node: Text<unknown>) => String(node.text);

describe('SankeySeries', () => {
    setupMockConsole();
    let chart: any;

    afterEach(() => {
        if (chart) {
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    const ctx = setupMockCanvas();

    const compare = async () => {
        await compareImageSnapshot(chart, ctx);
    };

    describe('layout', () => {
        const layoutScenarios = {
            ghosts: [
                { from: 'One', to: 'Total', size: 3 },
                { from: 'Two', to: 'Total', size: 3 },
                { from: 'Three', to: 'Total', size: 1 },
                { from: 'Four', to: 'Total', size: 1 },
                { from: 'Five', to: 'Total', size: 1 },
                { from: 'Six', to: 'Total', size: 1 },
                { from: 'Seven', to: 'Eight', size: 6 },
                { from: 'Nine', to: 'Eight', size: 1 },
                { from: 'Ten', to: 'Eight', size: 2 },
                { from: 'Eight', to: 'Total', size: 9 },
                { from: 'Eleven', to: 'Twelve', size: 13 },
                { from: 'Twelve', to: 'Total', size: 13 },
                { from: 'Thirteen', to: 'Fourteen', size: 8 },
                { from: 'Fifteen', to: 'Fourteen', size: 4 },
                { from: 'Fourteen', to: 'Total', size: 12 },
                { from: 'Sixteen', to: 'Total', size: 19 },
                { from: 'Seventeen', to: 'Eighteen', size: 11 },
                { from: 'Eighteen', to: 'Total', size: 11 },
                { from: 'Nineteen', to: 'Total', size: 19 },
                { from: 'Twenty', to: 'Twenty One', size: 19 },
                { from: 'Twenty Two', to: 'Twenty One', size: 2 },
                { from: 'Twenty One', to: 'Total', size: 21 },
            ],
            crossoverAvoidance: [
                { from: 'Netherlands', to: 'European Union', size: 798744 },
                { from: 'Germany', to: 'European Union', size: 1468990 },
                { from: 'European Union', to: 'France', size: 745931 },
                { from: 'European Union', to: 'United States', size: 660541 },
                { from: 'Canada', to: 'United States', size: 594546 },
                { from: 'Belgium', to: 'European Union', size: 628796 },
                { from: 'China', to: 'Hong Kong', size: 400571 },
                { from: 'China', to: 'United States', size: 526454 },
                { from: 'European Union', to: 'United Kingdom', size: 520318 },
                { from: 'China', to: 'European Union', size: 560536 },
                { from: 'Italy', to: 'European Union', size: 539556 },
                { from: 'Mexico', to: 'United States', size: 492715 },
                { from: 'Russia', to: 'European Union', size: 385778 },
                { from: 'Spain', to: 'European Union', size: 365191 },
                { from: 'China', to: 'Japan', size: 312062 },
                { from: 'European Union', to: 'Switzerland', size: 328609 },
                { from: 'South Korea', to: 'China', size: 229073 },
                { from: 'European Union', to: 'Austria', size: 244913 },
                { from: 'Japan', to: 'United States', size: 206091 },
                { from: 'European Union', to: 'Sweden', size: 204849 },
                { from: 'Germany', to: 'United States', size: 184287 },
            ],
            complex: [
                { from: 'Footwear', to: 'North America', size: 2245 },
                { from: 'Footwear', to: 'Europe, Middle East & Africa', size: 1419 },
                { from: 'Footwear', to: 'Greater China', size: 1022 },
                { from: 'Footwear', to: 'Asia Pacific & Latin America', size: 879 },
                { from: 'Apparel', to: 'North America', size: 1405 },
                { from: 'Apparel', to: 'Europe, Middle East & Africa', size: 794 },
                { from: 'Apparel', to: 'Asia Pacific & Latin America', size: 360 },
                { from: 'Apparel', to: 'Greater China', size: 490 },
                { from: 'Equipment', to: 'North America', size: 132 },
                { from: 'Equipment', to: 'Europe, Middle East & Africa', size: 100 },
                { from: 'Equipment', to: 'Greater China', size: 32 },
                { from: 'Equipment', to: 'Asia Pacific & Latin America', size: 59 },
                { from: 'North America', to: 'NIKE Brand', size: 3782 },
                { from: 'Europe, Middle East & Africa', to: 'NIKE Brand', size: 2313 },
                { from: 'Greater China', to: 'NIKE Brand', size: 1544 },
                { from: 'Asia Pacific & Latin America', to: 'NIKE Brand', size: 1298 },
                { from: 'Global Brand Divisions', to: 'NIKE Brand', size: 9 },
                { from: 'NIKE Brand', to: 'Revenues', size: 8946 },
                { from: 'Converse', to: 'Revenues', size: 425 },
                { from: 'Corporate', to: 'Revenues', size: 3 },
                { from: 'Revenues', to: 'Cost of sales', size: 5269 },
                { from: 'Revenues', to: 'Gross profit', size: 4105 },
                { from: 'Gross profit', to: 'Selling and administrative expense', size: 3142 },
                { from: 'Gross profit', to: 'Interest expense', size: 14 },
                { from: 'Gross profit', to: 'Income before taxes', size: 949 },
                { from: 'Other income', to: 'Income before taxes', size: 48 },
                { from: 'Selling and administrative expense', to: 'Demand creation expense', size: 910 },
                { from: 'Selling and administrative expense', to: 'Operating overhead expense', size: 2232 },
                { from: 'Income before taxes', to: 'Tax expense', size: 150 },
                { from: 'Income before taxes', to: 'Net income', size: 847 },
            ],
        };

        const layoutOptions = {
            left: { node: { alignment: 'left' as const } },
            right: { node: { alignment: 'right' as const } },
            center: { node: { alignment: 'center' as const } },
            justify: { node: { alignment: 'justify' as const } },
        };

        describe.each(Object.entries(layoutScenarios))('%s', (_scenario, data) => {
            it.each(Object.entries(layoutOptions))('%s', async (_layout, defaultOptions) => {
                const options: AgStandaloneChartOptions = {
                    data,
                    series: [
                        {
                            ...defaultOptions,
                            type: 'sankey',
                            fromKey: 'from',
                            toKey: 'to',
                            sizeKey: 'size',
                            label: { enabled: false },
                            link: { strokeWidth: 1 },
                        },
                    ],
                };

                chart = await createEnterpriseChart(options);
                await compare();
            });
        });

        it('renders a bigint sizeKey without error (AG-16608)', async () => {
            // Sankey node-size accumulation must not mix a bigint size with a Number seed/divisor
            // ("Cannot mix BigInt and other types").
            const options: AgStandaloneChartOptions = {
                data: [
                    { from: 'A', to: 'B', size: 9_007_199_254_740_993n },
                    { from: 'B', to: 'C', size: 9_007_199_254_740_994n },
                ],
                series: [{ type: 'sankey', fromKey: 'from', toKey: 'to', sizeKey: 'size' }],
            };
            chart = await createEnterpriseChart(options);
        });

        it('should avoid crossovers for nodes with similar sizes', async () => {
            const options: AgStandaloneChartOptions = {
                data: [
                    { from: 'Node 4', to: 'Node 1', size: 0.22 },
                    { from: 'Node 5', to: 'Node 1', size: 0.12 },
                    { from: 'Node 6', to: 'Node 1', size: 0.09 },
                    { from: 'Node 7', to: 'Node 1', size: 0.11 },
                    { from: 'Node 8', to: 'Node 1', size: 0.18 },
                    { from: 'Node 9', to: 'Node 2', size: 0.19 },
                    { from: 'Node 11', to: 'Node 2', size: 0.23 },
                    { from: 'Node 12', to: 'Node 2', size: 0.16 },
                    { from: 'Node 13', to: 'Node 2', size: 0.19 },
                    { from: 'Node 14', to: 'Node 3', size: 0.39 },
                    { from: 'Node 15', to: 'Node 3', size: 0.17 },
                    { from: 'Node 16', to: 'Node 3', size: 0.13 },
                    { from: 'Node 17', to: 'Node 3', size: 0.28 },
                    { from: 'Node 18', to: 'Node 2', size: 0.15 },
                    { from: 'Node 10', to: 'Node 2', size: 0.01 },
                    { from: 'Node 19', to: 'Node 2', size: 0.08 },
                    { from: 'Node 20', to: 'Node 2', size: 0.01 },
                    { from: 'Node 22', to: 'Node 1', size: 0.11 },
                    { from: 'Node 23', to: 'Node 1', size: 0.19 },
                    { from: 'Node 3', to: 'Node 29', size: 0.68 },
                    { from: 'Node 2', to: 'Node 29', size: 0.13 },
                    { from: 'Node 1', to: 'Node 29', size: 0.18 },
                    { from: 'Node 29', to: 'Node 28', size: 0.85 },
                    { from: 'Node 24', to: 'Node 28', size: 0.62 },
                    { from: 'Node 25', to: 'Node 28', size: 0.33 },
                    { from: 'Node 26', to: 'Node 28', size: 0.06 },
                    { from: 'Node 27', to: 'Node 28', size: 0.04 },
                    { from: 'Node 28', to: 'Node 28', size: 0.23 },
                    { from: 'Node 30', to: 'Node 29', size: 0.04 },
                ],
                series: [
                    {
                        type: 'sankey',
                        fromKey: 'from',
                        toKey: 'to',
                        sizeKey: 'size',
                        label: { enabled: false },
                        link: { strokeWidth: 1 },
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare();

            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - Some links formed circular references. These will be removed from the output.",
  ],
]
`);
        });
    });

    const placementOptions = {
        default: { label: { placement: undefined, edgePlacement: undefined } },
        left: { label: { placement: 'left' as const, edgePlacement: undefined } },
        right: { label: { placement: 'right' as const, edgePlacement: undefined } },
        center: { label: { placement: 'center' as const, edgePlacement: undefined } },
        inside: { label: { placement: 'right' as const, edgePlacement: 'inside' as const } },
        outside: { label: { placement: 'right' as const, edgePlacement: 'outside' as const } },
    };

    describe('label placement', () => {
        it.each(Object.entries(placementOptions))('%s', async (_placement, defaultOptions) => {
            const options: AgStandaloneChartOptions = {
                data: [
                    { from: 'one', to: 'two', size: 10 },
                    { from: 'two', to: 'three', size: 10 },
                ],
                series: [
                    {
                        ...defaultOptions,
                        type: 'sankey',
                        fromKey: 'from',
                        toKey: 'to',
                        sizeKey: 'size',
                        link: { strokeWidth: 1 },
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });
    });

    describe('label truncation', () => {
        const longLabels = [
            { from: 'Alpha source with a long name', to: 'An interior node with a very long label', size: 10 },
            { from: 'Beta', to: 'Another long interior label here', size: 6 },
            { from: 'An interior node with a very long label', to: 'Gamma destination', size: 10 },
            { from: 'Another long interior label here', to: 'Gamma destination', size: 6 },
            { from: 'Gamma destination', to: 'Delta end of the long flow', size: 16 },
        ];

        const fitCases = Object.entries(placementOptions).flatMap(
            ([placement, { label }]): [string, AgSankeySeriesLabelOptions<unknown>][] => [
                [placement, { ...label, wrapping: 'never' }],
                [`${placement} wrapped`, { ...label, wrapping: 'on-space', maxHeight: 40 }],
            ]
        );

        const renderAndCheckClearance = async (data: object[], label: AgSankeySeriesLabelOptions<unknown>) => {
            const options: AgStandaloneChartOptions = {
                data,
                series: [{ type: 'sankey', fromKey: 'from', toKey: 'to', sizeKey: 'size', label }],
            };
            // Bespoke: the width is overridden after the options are prepared, which the factory cannot do.
            prepareEnterpriseTestOptions(options);
            chart = deproxy(AgCharts.create({ ...options, width: 500 }));
            await waitForChartStability(chart);

            const spacing = getSeriesOptions<{ label: { spacing: number } }>(chart).label.spacing;
            const nodes = getFlowNodeData<SankeyNodeBox>(chart);
            const labels = getSeriesSelectionNodes<LabelNode>(chart, 'labelSelection').filter((node) => node.visible);
            const overlapsVertically = (a: { y: number; height: number }, b: { y: number; height: number }) =>
                a.y < b.y + b.height && b.y < a.y + a.height;
            let truncatedBesideNode = false;
            let wrappedBesideNode = false;
            for (const node of labels) {
                const box = node.getBBox();
                for (const other of nodes) {
                    if (other === node.datum?.nodeDatum || !overlapsVertically(box, other)) continue;
                    const gap = Math.max(other.x - (box.x + box.width), box.x - (other.x + other.width));
                    expect(gap, `"${textOf(node)}" against node "${other.id}"`).toBeGreaterThanOrEqual(spacing - 0.5);
                    truncatedBesideNode ||= textOf(node).includes('…');
                    wrappedBesideNode ||= textOf(node).includes('\n');
                }
            }
            return { truncatedBesideNode, wrappedBesideNode };
        };

        it.each(fitCases)('keeps %s labels, ellipsis included, clear of other nodes', async (_, label) => {
            const { truncatedBesideNode, wrappedBesideNode } = await renderAndCheckClearance(longLabels, label);
            expect(label.wrapping === 'never' ? truncatedBesideNode : wrappedBesideNode).toBe(true);
        });

        it('keeps wrapped centred labels clear of the nodes above and below them', async () => {
            const data = Array.from({ length: 12 }, (_, i) => [
                { from: 'Source', to: `Stage ${i} has a long descriptive label that wraps over many lines`, size: 1 },
                { from: `Stage ${i} has a long descriptive label that wraps over many lines`, to: 'Sink', size: 1 },
            ]).flat();
            const { wrappedBesideNode } = await renderAndCheckClearance(data, {
                placement: 'center',
                wrapping: 'on-space',
                maxWidth: 60,
            });
            expect(wrappedBesideNode).toBe(true);
        });

        it('keeps wrapped labels of nodes at the edges within the series area', async () => {
            const data = [
                { from: 'Small source whose long label wraps over several lines', to: 'Sink', size: 6 },
                { from: 'Large', to: 'Sink', size: 40 },
                { from: 'Another small source whose long label wraps over lines', to: 'Sink', size: 6 },
            ];
            const options: AgStandaloneChartOptions = {
                data,
                series: [
                    {
                        type: 'sankey',
                        fromKey: 'from',
                        toKey: 'to',
                        sizeKey: 'size',
                        label: { wrapping: 'on-space', maxWidth: 60 },
                    },
                ],
            };
            prepareEnterpriseTestOptions(options);
            chart = deproxy(AgCharts.create({ ...options, width: 500 }));
            await waitForChartStability(chart);

            const { seriesRectHeight } = getSeriesAt(chart).nodeDataDependencies;
            const labels = getSeriesSelectionNodes<Text>(chart, 'labelSelection').filter((node) => node.visible);
            expect(labels.some((node) => textOf(node).includes('\n'))).toBe(true);
            for (const node of labels) {
                const box = node.getBBox();
                expect(box.y, `"${textOf(node)}" top`).toBeGreaterThanOrEqual(-0.5);
                expect(box.y + box.height, `"${textOf(node)}" bottom`).toBeLessThanOrEqual(seriesRectHeight + 0.5);
            }
        });

        it('fits labels from the font size their itemStyler returns', async () => {
            const data = [
                { from: 'Ann', to: 'Interior node', size: 10 },
                { from: 'Bob Smith', to: 'Interior node', size: 6 },
                { from: 'Carol Jones', to: 'Interior node', size: 4 },
                { from: 'Interior node', to: 'Gamma destination', size: 16 },
                { from: 'Interior node', to: 'Delta', size: 4 },
            ];
            const renderLabels = async (
                label: AgSankeySeriesLabelOptions<unknown>
            ): Promise<{ fontSize: number; width: number }[]> => {
                chart?.destroy();
                const options: AgStandaloneChartOptions = {
                    data,
                    series: [{ type: 'sankey', fromKey: 'from', toKey: 'to', sizeKey: 'size', label }],
                };
                prepareEnterpriseTestOptions(options);
                chart = deproxy(AgCharts.create({ ...options, width: 500 }));
                await waitForChartStability(chart);
                return getSeriesSelectionNodes<Text>(chart, 'labelSelection')
                    .filter((node) => node.visible)
                    .map((node) => ({ fontSize: node.fontSize, width: node.getBBox().width }));
            };
            const label = { fontSize: 14, minimumFontSize: 9, maxWidth: 70, wrapping: 'never' } as const;

            const unstyled = await renderLabels(label);
            expect(unstyled.some(({ fontSize }) => fontSize > 10 && fontSize < 14)).toBe(true);

            const smaller = await renderLabels({ ...label, itemStyler: () => ({ fontSize: 10 }) });
            expect(smaller.length).toBeGreaterThan(0);
            expect(smaller.every(({ fontSize }) => fontSize <= 10)).toBe(true);

            const larger = await renderLabels({ ...label, itemStyler: () => ({ fontSize: 20 }) });
            expect(larger.some(({ fontSize }) => fontSize > 14)).toBe(true);
            for (const { fontSize, width } of larger) {
                expect(width, `${fontSize}px label`).toBeLessThanOrEqual(70.5);
            }
        });
    });

    describe('node cornerRadius', () => {
        const cornerRadiusOptions = {
            default: {},
            rounded: { width: 20, cornerRadius: 6 },
            'rounded-with-stroke': { width: 20, cornerRadius: 6, stroke: '#2c3e50', strokeWidth: 2 },
            'small-radius-with-stroke': { width: 20, cornerRadius: 2, stroke: '#2c3e50', strokeWidth: 2 },
            clamped: { width: 20, cornerRadius: 999 },
        };

        it.each(Object.entries(cornerRadiusOptions))('%s', async (_case, nodeOptions) => {
            const options: AgStandaloneChartOptions = {
                data: [
                    { from: 'one', to: 'two', size: 10 },
                    { from: 'two', to: 'three', size: 10 },
                ],
                series: [
                    {
                        type: 'sankey',
                        fromKey: 'from',
                        toKey: 'to',
                        sizeKey: 'size',
                        node: nodeOptions,
                        link: { strokeWidth: 1 },
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should highlight an interior node under the pointer', async () => {
            const options: AgStandaloneChartOptions = {
                data: [
                    { from: 'one', to: 'two', size: 10 },
                    { from: 'two', to: 'three', size: 10 },
                ],
                series: [
                    {
                        type: 'sankey',
                        fromKey: 'from',
                        toKey: 'to',
                        sizeKey: 'size',
                        node: { width: 20, cornerRadius: 999 },
                    },
                ],
            };

            chart = deproxy(await createEnterpriseChart(options));

            const node = getFlowNodeData<SankeyNodeBox>(chart).find((d) => d.id === 'two')!;
            const { canvasX, canvasY } = Transformable.toCanvasPoint(
                getSeriesAt(chart).contentGroup,
                node.x + node.width / 2,
                node.y + node.height / 2
            );

            await hoverAction(canvasX, canvasY)(chart);
            await waitForChartStability(chart);

            // Compared by identity: `toBe` would print the whole circular node graph if this failed.
            const highlighted = deproxy(chart).ctx.highlightManager.getActiveHighlight();
            expect(highlighted === node, `highlighted ${(highlighted as { id?: string } | undefined)?.id}`).toBe(true);
        });

        describe('link glow and stroke', () => {
            const glowOptions = (cornerRadius: number, strokeWidth: number): AgChartOptions => ({
                data: [{ from: 'A', to: 'B', size: 10 }],
                series: [
                    {
                        type: 'sankey',
                        fromKey: 'from',
                        toKey: 'to',
                        sizeKey: 'size',
                        node: { width: 40, cornerRadius, fill: 'blue' },
                        link: { stroke: 'black', strokeWidth },
                        highlight: {
                            highlightedItem: { glow: { fill: 'red', fillOpacity: 1, blur: 0, spread: 2, gap: 1 } },
                        },
                        label: { enabled: false },
                    },
                ],
            });

            const galleryOptions = (strokeWidth: number): AgChartOptions => ({
                data: [{ from: 'A', to: 'B', size: 10 }],
                series: [
                    {
                        type: 'sankey',
                        fromKey: 'from',
                        toKey: 'to',
                        sizeKey: 'size',
                        node: { width: 40, strokeWidth: 3, strokeOpacity: 0.8, fillOpacity: 0.9, cornerRadius: 8 },
                        link: { fillOpacity: 0.2, strokeWidth },
                        label: { enabled: false },
                    },
                ],
            });

            const hoverLink = async (options: AgChartOptions) => {
                chart = deproxy(await createEnterpriseChart(options));
                const [from, to] = getFlowNodeData<SankeyNodeBox>(chart);
                const { canvasX, canvasY } = Transformable.toCanvasPoint(
                    getSeriesAt(chart).contentGroup,
                    (from.x + from.width + to.x) / 2,
                    from.y + from.height / 2
                );
                await hoverAction(canvasX, canvasY)(chart);
                await waitForChartStability(chart);
            };

            const expectNoSpikeAlongNodeTops = (cornerRadius: number) => {
                const { contentGroup } = getSeriesAt(chart);
                const isGlow = (x: number, y: number) => {
                    const { canvasX, canvasY } = Transformable.toCanvasPoint(contentGroup, x, y);
                    const [red, green, blue] = pixelAt(ctx, Math.round(canvasX), Math.round(canvasY));
                    return red > 200 && green < 100 && blue < 100;
                };

                const [from, to] = getFlowNodeData<SankeyNodeBox>(chart);
                for (const [edgeX, top, inward] of [
                    [from.x + from.width, from.y, -1],
                    [to.x, to.y, 1],
                ]) {
                    // The glow runs above the link up to the node, then round the tip the link leaves in the node's
                    // corner, ending in a cap gap + spread (3px) past it, with no mitred spike along the top of the node.
                    expect(isGlow(edgeX - inward * 6, top - 3)).toBe(true);
                    for (let dx = cornerRadius + 4; dx <= cornerRadius + 16; dx++) {
                        for (let dy = 1; dy <= 4; dy++) {
                            expect(isGlow(edgeX + inward * dx, top - dy), `${dx}px into the node, ${dy}px above`).toBe(
                                false
                            );
                        }
                    }
                }
            };

            it.each([0.5, 1, 4])(
                'keeps the glow round the tip a %spx stroked link leaves at a rounded node',
                async (strokeWidth) => {
                    await hoverLink(glowOptions(8, strokeWidth));
                    expectNoSpikeAlongNodeTops(8);
                }
            );

            it('casts no spike from an unstroked link at a rounded node', async () => {
                await hoverLink(glowOptions(8, 0));
                expectNoSpikeAlongNodeTops(8);
            });

            it('casts the glow of a stroked link into square nodes', async () => {
                await hoverLink(glowOptions(0, 4));
                await compare();
            });

            it('casts the default glow of a link into rounded nodes styled as in the gallery', async () => {
                await hoverLink(galleryOptions(0.5));
                await compare();
            });

            it.each([0.5, 4])(
                'draws a %spx stroked link at rounded nodes styled as in the gallery',
                async (strokeWidth) => {
                    chart = await createEnterpriseChart(galleryOptions(strokeWidth));
                    await compare();
                }
            );
        });

        const complexCornerRadiusOptions = {
            'complex-default': {},
            'complex-rounded': { width: 20, cornerRadius: 8 },
            'complex-rounded-with-stroke': { width: 20, cornerRadius: 8, stroke: '#2c3e50', strokeWidth: 2 },
            'complex-rounded-translucent': { width: 20, cornerRadius: 8, fillOpacity: 0.5 },
        };

        it.each(Object.entries(complexCornerRadiusOptions))('%s', async (_case, nodeOptions) => {
            const options = {
                ...GALLERY_EXAMPLES.SIMPLE_SANKEY_EXAMPLE.options,
                series: [
                    {
                        type: 'sankey',
                        fromKey: 'from',
                        toKey: 'to',
                        sizeKey: 'sales',
                        sizeName: 'Sales',
                        node: { alignment: 'center', ...nodeOptions },
                    },
                ],
            } as AgChartOptions;

            chart = await createEnterpriseChart(options);
            await compare();
        });
    });

    describeFlowProportionShadow({
        type: 'sankey',
        setChart: (created) => {
            chart = created;
        },
        compare,
    });

    describe('shadow highlight', () => {
        // The highlighted node is redrawn above the dimmed layer; its in-place copy keeps casting the node's shadow.
        it('should render a highlighted node with shadows enabled', async () => {
            const options = flowProportionShadowOptions('sankey', {
                link: SMALL_SHADOW,
                node: SMALL_SHADOW,
            });
            chart = deproxy(await createEnterpriseChart(options));

            const node = getFlowNodeData(chart)[0];

            const highlightManager = deproxy(chart).ctx.highlightManager;
            highlightManager.updateHighlight(chart.id, node);
            await compare();
        });
    });

    describe('Series Highlighting', () => {
        const SIMPLIFIED_EXAMPLE = {
            ...GALLERY_EXAMPLES.SIMPLE_SANKEY_EXAMPLE.options,
        };

        it('should render a complex chart', async () => {
            const options: AgChartOptions = { ...SIMPLIFIED_EXAMPLE };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render highlight of node', async () => {
            const options: AgChartOptions = { ...SIMPLIFIED_EXAMPLE };
            chart = deproxy(await createEnterpriseChart(options));

            const node = getFlowNodeData(chart)[0];

            const highlightManager = deproxy(chart).ctx.highlightManager;
            highlightManager.updateHighlight(chart.id, node);
            await compare();
        });

        it('should render highlight of link', async () => {
            const options: AgChartOptions = { ...SIMPLIFIED_EXAMPLE };
            chart = deproxy(await createEnterpriseChart(options));

            const node = getFlowLinkData(chart)[0];

            const highlightManager = deproxy(chart).ctx.highlightManager;
            highlightManager.updateHighlight(chart.id, node);
            await compare();
        });
    });

    describe('getItemId', () => {
        const DATA = [
            { from: 'A', to: 'B', size: 5 },
            { from: 'B', to: 'C', size: 5 },
        ];
        const getNodeItemIds = (c: ChartOrProxy<any>) =>
            getFlowNodeData(c)
                .map((n) => n.itemId)
                .sort((a, b) => String(a).localeCompare(String(b)));

        it('defaults a node itemId to its name', async () => {
            const options: AgStandaloneChartOptions = {
                data: DATA,
                series: [{ type: 'sankey', fromKey: 'from', toKey: 'to', sizeKey: 'size' }],
            };
            chart = deproxy(await createEnterpriseChart(options));

            expect(getNodeItemIds(chart)).toEqual(['A', 'B', 'C']);
        });

        it('uses the getItemId callback to override the node itemId', async () => {
            const getItemId = vi.fn((p: { nodeName: string }) => `node:${p.nodeName}`);
            const options: AgStandaloneChartOptions = {
                data: DATA,
                series: [{ type: 'sankey', fromKey: 'from', toKey: 'to', sizeKey: 'size', getItemId }],
            };
            chart = deproxy(await createEnterpriseChart(options));

            expect(getNodeItemIds(chart)).toEqual(['node:A', 'node:B', 'node:C']);
            expect(getItemId).toHaveBeenCalledWith(expect.objectContaining({ nodeName: 'A' }));
        });

        it('passes the chart context to the callback', async () => {
            const context = { tenant: 'acme' };
            const getItemId = vi.fn((p: { nodeName: string; context?: any }) => `${p.context?.tenant}:${p.nodeName}`);
            const options: AgStandaloneChartOptions = {
                data: DATA,
                series: [{ type: 'sankey', fromKey: 'from', toKey: 'to', sizeKey: 'size', context, getItemId }],
            };
            chart = deproxy(await createEnterpriseChart(options));

            expect(getNodeItemIds(chart)).toEqual(['acme:A', 'acme:B', 'acme:C']);
        });

        it('keeps node itemIds stable across a data update', async () => {
            const options: AgStandaloneChartOptions = {
                data: DATA,
                series: [{ type: 'sankey', fromKey: 'from', toKey: 'to', sizeKey: 'size' }],
            };
            chart = await createEnterpriseChart(options);
            expect(getNodeItemIds(chart)).toEqual(['A', 'B', 'C']);

            await chart.update({
                data: [...DATA, { from: 'C', to: 'D', size: 5 }],
                series: [{ type: 'sankey', fromKey: 'from', toKey: 'to', sizeKey: 'size' }],
            } as AgStandaloneChartOptions);
            await waitForChartStability(chart);

            // The new node D appears (so the update applied), while existing name-derived ids are unchanged.
            expect(getNodeItemIds(chart)).toEqual(['A', 'B', 'C', 'D']);
        });
    });

    const testPointerEvents = (testParams: {
        seriesOptions: any;
        chartOptions?: any;
        getNodeData: (chart: ChartOrProxy<any>, seriesIndex: number) => any[];
        getNodePoint: (nodeItem: any) => [number, number];
        getDatumValues: (datum: any) => any[];
        getTooltipRenderedValues: (tooltipRendererParams: any) => any[];
    }) => {
        const format = (...values: any[]) => values.join(' ');

        const chartOptions = (params: {
            hasTooltip: boolean;
            onNodeClick?: () => void;
            nodeClickRange?: InteractionRange;
        }): AgCartesianChartOptions | AgPolarChartOptions => {
            const tooltip = params.hasTooltip
                ? {
                      renderer(rParams: any) {
                          const values = testParams.getTooltipRenderedValues(rParams);
                          return format(...values);
                      },
                  }
                : { enabled: false };

            const listeners = params.onNodeClick ? { seriesNodeClick: params.onNodeClick } : undefined;
            const nodeClickRangeParams = params.nodeClickRange == null ? {} : { nodeClickRange: params.nodeClickRange };
            const options: AgCartesianChartOptions | AgPolarChartOptions = {
                container: document.body,
                series: [
                    {
                        tooltip,
                        highlight: {
                            enabled: true,
                            highlightedItem: {
                                fill: 'lime',
                            },
                        },
                        listeners,
                        ...nodeClickRangeParams,
                        ...testParams.seriesOptions,
                    },
                ],
                ...(testParams.chartOptions ?? {}),
            };
            return options;
        };

        const hoverChartNodes = async (
            chartInstance: ChartOrProxy<any>,
            iterator: (params: { seriesIndex: number; item: any; x: number; y: number }) => Promise<void> | void
        ) => {
            for (const seriesIndex of deproxy(chartInstance).series.keys()) {
                const nodeData = testParams.getNodeData(chartInstance, seriesIndex);
                expect(nodeData.length).toBeGreaterThan(0);
                for (const item of nodeData) {
                    const itemPoint = testParams.getNodePoint(item);
                    const { canvasX: x, canvasY: y } = Transformable.toCanvasPoint(
                        getSeriesAt(chartInstance, seriesIndex).contentGroup,
                        itemPoint[0],
                        itemPoint[1]
                    );
                    await hoverAction(x, y)(chartInstance);
                    await waitForChartStability(chartInstance);
                    await iterator({ seriesIndex, item, x, y });
                }
            }
        };

        const checkHighlight = async (chartInstance: ChartOrProxy<any>) => {
            await hoverChartNodes(chartInstance, ({ seriesIndex }) => {
                const highlightNode = getFlowHighlightNode(chartInstance, seriesIndex);
                expect(highlightNode).toBeDefined();
                expect(highlightNode?.fill).toEqual('lime');
            });
        };

        const checkNodeClick = async (
            chartInstance: ChartOrProxy<any>,
            onNodeClick: () => void,
            offset?: { x: number; y: number }
        ) => {
            await hoverChartNodes(chartInstance, async ({ x, y }) => {
                // Perform click
                await clickAction(x + (offset?.x ?? 0), y + (offset?.y ?? 0))(chartInstance);
                await waitForChartStability(chartInstance);
            });

            const nodeCount = deproxy(chartInstance).series.reduce(
                (sum, _series, seriesIndex) => sum + testParams.getNodeData(chartInstance, seriesIndex).length,
                0
            );
            expect(onNodeClick).toHaveBeenCalledTimes(nodeCount);
        };

        it(`should render tooltip correctly`, async () => {
            chart = deproxy(await createEnterpriseChart(chartOptions({ hasTooltip: true })));
            await hoverChartNodes(chart, ({ item }) => {
                const tooltip = document.querySelector('.ag-charts-tooltip');
                expect(tooltip).toBeInstanceOf(HTMLElement);
                expect(!tooltip?.hasAttribute('data-presented-as-popover')).toBe(false);

                const values = testParams.getDatumValues(item);
                expect(tooltip?.textContent).toEqual(format(...values));
            });

            await hoverAction(8, 8)(chart);
            await waitForChartStability(chart, MIN_TOOLTIP_HIDE_DELAY);
            const tooltip = document.querySelector('.ag-charts-tooltip');
            expect(!tooltip?.hasAttribute('data-presented-as-popover')).toBe(true);
        });

        it(`should highlight hovered items`, async () => {
            chart = deproxy(await createEnterpriseChart(chartOptions({ hasTooltip: true })));
            await checkHighlight(chart);
        });

        it(`should handle nodeClick event`, async () => {
            const onNodeClick = vi.fn();
            chart = deproxy(await createEnterpriseChart(chartOptions({ hasTooltip: true, onNodeClick })));
            await checkNodeClick(chart, onNodeClick);
        });

        it(`should highlight hovered items when tooltip is disabled`, async () => {
            chart = deproxy(await createEnterpriseChart(chartOptions({ hasTooltip: false })));
            await checkHighlight(chart);
        });

        it(`should handle nodeClick event when tooltip is disabled`, async () => {
            const onNodeClick = vi.fn();
            chart = deproxy(await createEnterpriseChart(chartOptions({ hasTooltip: false, onNodeClick })));
            await checkNodeClick(chart, onNodeClick);
        });

        it(`should handle nodeClick event with offset click when range is 'nearest'`, async () => {
            const onNodeClick = vi.fn();
            chart = deproxy(
                await createEnterpriseChart(chartOptions({ hasTooltip: true, onNodeClick, nodeClickRange: 'nearest' }))
            );
            await checkNodeClick(chart, onNodeClick, { x: 5, y: 5 });
        });

        it(`should handle nodeClick event with offset click when range is within pixel distance`, async () => {
            const onNodeClick = vi.fn();
            chart = deproxy(
                await createEnterpriseChart(chartOptions({ hasTooltip: true, onNodeClick, nodeClickRange: 6 }))
            );
            await checkNodeClick(chart, onNodeClick, { x: 0, y: 5 });
        });
    };

    describe(`Sankey Series Pointer Events`, () => {
        const datasets = {
            data: [
                {
                    from: 'a',
                    to: 'b',
                },
            ],
            fromKey: 'from',
            toKey: 'to',
        };

        testPointerEvents({
            seriesOptions: {
                type: 'sankey',
                fromKey: datasets.fromKey,
                toKey: datasets.toKey,
            },
            chartOptions: {
                data: datasets.data,
            },
            getNodeData: (chartInstance, seriesIndex) => getSeriesContextNodeData(chartInstance, seriesIndex).nodeData,
            getNodePoint: (item) => [item.midPoint.x, item.midPoint.y],
            getDatumValues: (item) => {
                return item.type === FlowProportionDatumType.Link
                    ? [item.fromNode.id, item.toNode.id, item.size]
                    : ['(node)'];
            },
            getTooltipRenderedValues: (params) => {
                const { datum } = params;
                return datum == null ? ['(node)'] : [datum[params.fromKey], datum[params.toKey], 1];
            },
        });
    });

    describe('gradient fill', () => {
        it('should render sankey series with a default gradient fill', async () => {
            const options = {
                ...GALLERY_EXAMPLES.SIMPLE_SANKEY_EXAMPLE.options,
                series: [
                    {
                        type: 'sankey',
                        fromKey: 'from',
                        toKey: 'to',
                        sizeKey: 'sales',
                        sizeName: 'Sales',
                        node: {
                            alignment: 'center',
                        },
                        fills: [
                            {
                                type: 'gradient',
                            },
                        ],
                    },
                ],
            };
            chart = await createEnterpriseChart(options as AgChartOptions);
            await compare();
        });

        it('should render sankey series with a default node gradient fill', async () => {
            const options = {
                ...GALLERY_EXAMPLES.SIMPLE_SANKEY_EXAMPLE.options,
                series: [
                    {
                        type: 'sankey',
                        fromKey: 'from',
                        toKey: 'to',
                        sizeKey: 'sales',
                        sizeName: 'Sales',
                        node: {
                            alignment: 'center',
                            fill: {
                                type: 'gradient',
                            },
                        },
                        fills: [
                            {
                                type: 'gradient',
                            },
                        ],
                    },
                ],
            };
            chart = await createEnterpriseChart(options as AgChartOptions);
            await compare();
        });

        it('should render sankey series with a gradient fill', async () => {
            const options = {
                ...GALLERY_EXAMPLES.SIMPLE_SANKEY_EXAMPLE.options,
                series: [
                    {
                        type: 'sankey',
                        fromKey: 'from',
                        toKey: 'to',
                        sizeKey: 'sales',
                        sizeName: 'Sales',
                        node: {
                            alignment: 'center',
                        },
                        fills: [
                            {
                                type: 'gradient',
                                colorStops: [
                                    {
                                        color: 'green',
                                    },
                                    {
                                        color: 'white',
                                    },
                                ],
                            },
                        ],
                    },
                ],
            };
            chart = await createEnterpriseChart(options as AgChartOptions);
            await compare();
        });

        it('should render sankey series with a series bound gradient fill', async () => {
            const options = {
                ...GALLERY_EXAMPLES.SIMPLE_SANKEY_EXAMPLE.options,
                series: [
                    {
                        type: 'sankey',
                        fromKey: 'from',
                        toKey: 'to',
                        sizeKey: 'sales',
                        sizeName: 'Sales',
                        node: {
                            alignment: 'center',
                        },
                        fills: [
                            {
                                type: 'gradient',
                                bounds: 'series',
                                colorStops: [
                                    {
                                        color: 'green',
                                    },
                                    {
                                        color: 'white',
                                    },
                                ],
                            },
                        ],
                    },
                ],
            };
            chart = await createEnterpriseChart(options as AgChartOptions);
            await compare();
        });

        it('should render sankey series with a mix of gradient and string fills', async () => {
            const options = {
                ...GALLERY_EXAMPLES.SIMPLE_SANKEY_EXAMPLE.options,
                series: [
                    {
                        type: 'sankey',
                        fromKey: 'from',
                        toKey: 'to',
                        sizeKey: 'sales',
                        sizeName: 'Sales',
                        node: {
                            alignment: 'center',
                        },
                        fills: [
                            {
                                type: 'gradient',
                                colorStops: [
                                    {
                                        color: 'green',
                                    },
                                    {
                                        color: 'white',
                                    },
                                ],
                            },
                            'blue',
                        ],
                    },
                ],
            };
            chart = await createEnterpriseChart(options as AgChartOptions);
            await compare();
        });
    });

    describe('patterned palette', () => {
        const sankeyOptions = GALLERY_EXAMPLES.SIMPLE_SANKEY_EXAMPLE.options as AgChartOptions;

        const MIXED_PALETTE_THEME: AgChartOptions['theme'] = {
            palette: {
                fills: [
                    'green',
                    { type: 'pattern', pattern: 'forward-slanted-lines', fill: 'red', stroke: 'blue' },
                    // Without a fill or stroke, these take the default pattern colour for their palette index.
                    { type: 'pattern', pattern: 'polka-dots' },
                    { type: 'pattern', pattern: 'backward-slanted-lines' },
                ],
            },
        };

        it.each([
            ['a colour mixed with patterns', MIXED_PALETTE_THEME],
            ['ag-opal', 'ag-opal'],
            ['ag-opal-dark', 'ag-opal-dark'],
        ] as const)('should colour every node and link from the palette of %s', async (_name, theme) => {
            // `createEnterpriseChart` replaces a named theme with the test theme, so use the stock-theme helper, which
            // needs the font pinned: the default stack resolves per platform.
            chart = deproxy(
                typeof theme === 'string'
                    ? await createStockThemedChart(sankeyOptions, {
                          baseTheme: theme,
                          params: { fontFamily: 'Verdana, sans-serif' },
                      })
                    : await createEnterpriseChart({ ...sankeyOptions, theme })
            );

            await compareImageSnapshot(chart, ctx, PATTERN_SNAPSHOT_DEFAULTS);
        });
    });

    it('AG-15669 - should correctly invoke itemStyler and apply result to node', async () => {
        const options = {
            title: {
                text: 'itemStyler test',
            },
            subtitle: {
                text: 'If you can see gray, something went wrong!',
            },
            data: [
                { from: 'Nuclear (red)', to: 'Renewables (green)', size: 38 },
                { from: 'Renewables (green)', to: 'Total (green)', size: 147 },
            ],
            series: [
                {
                    type: 'sankey',
                    fromKey: 'from',
                    toKey: 'to',
                    sizeKey: 'size',
                    sizeName: 'Total (GWh)',
                    node: {
                        fill: 'gray',
                        itemStyler: (p: AgSankeySeriesNodeItemStylerParams<unknown, unknown>) => {
                            const { label } = p;
                            if (label === 'Nuclear (red)') {
                                return { fill: 'red' };
                            }

                            return { fill: 'green' };
                        },
                    },
                    link: {
                        fill: 'gray',
                        itemStyler: (p: AgSankeySeriesLinkItemStylerParams<{ from: string }, unknown>) => {
                            const { from } = p.datum;
                            if (from === 'Nuclear (red)') {
                                return { fill: 'red' };
                            }

                            return { fill: 'green' };
                        },
                    },
                },
            ],
        };
        chart = await createEnterpriseChart(options as AgChartOptions);
        await compare();
    });

    describe('AG-17875 itemStyler CSS variable resolution', () => {
        it('resolves a CSS variable fill returned from node.itemStyler to its computed colour', async () => {
            const container = document.createElement('div');
            const restoreCssVarColorSupport = mockCssVarColorSupport(container, { '--my-color': 'rgb(0, 128, 0)' });
            try {
                const options: AgChartOptions = {
                    data: [{ from: 'A', to: 'B', size: 5 }],
                    series: [
                        {
                            type: 'sankey',
                            fromKey: 'from',
                            toKey: 'to',
                            sizeKey: 'size',
                            node: {
                                itemStyler: () => ({ fill: 'var(--my-color)' }),
                            },
                        },
                    ],
                } as AgChartOptions;
                // Bespoke: the chart is created in a custom container, which the factory does not accept.
                prepareEnterpriseTestOptions(options, container);

                chart = deproxy(AgCharts.create(options));
                await waitForChartStability(chart);

                const [nodeRect] = collectShapes(getSeriesGroup(chart, 'nodeGroup'));

                expect(nodeRect.fill).toBe('rgb(0, 128, 0)');
            } finally {
                restoreCssVarColorSupport();
            }
        });

        it('resolves a CSS variable fill returned from link.itemStyler to its computed colour', async () => {
            const container = document.createElement('div');
            const restoreCssVarColorSupport = mockCssVarColorSupport(container, { '--my-color': 'rgb(0, 128, 0)' });
            try {
                const options: AgChartOptions = {
                    data: [{ from: 'A', to: 'B', size: 5 }],
                    series: [
                        {
                            type: 'sankey',
                            fromKey: 'from',
                            toKey: 'to',
                            sizeKey: 'size',
                            link: {
                                itemStyler: () => ({ fill: 'var(--my-color)' }),
                            },
                        },
                    ],
                } as AgChartOptions;
                prepareEnterpriseTestOptions(options, container);

                chart = deproxy(AgCharts.create(options));
                await waitForChartStability(chart);

                const [linkShape] = collectShapes(getSeriesGroup(chart, 'linkGroup'));

                expect(linkShape.fill).toBe('rgb(0, 128, 0)');
            } finally {
                restoreCssVarColorSupport();
            }
        });
    });

    describe.each(['sankey', 'chord'] as const)('%s', (type) => {
        it.each([
            ['node', 'nodeGroup'],
            ['link', 'linkGroup'],
        ] as const)(
            'a stroke from a %s item styler gives the strokeWidth its theme gives a stroke',
            async (part, group) => {
                chart = deproxy(
                    await createEnterpriseChart({
                        data: [
                            { from: 'A', to: 'B', size: 8 },
                            { from: 'A', to: 'C', size: 4 },
                        ],
                        series: [
                            {
                                type,
                                fromKey: 'from',
                                toKey: 'to',
                                sizeKey: 'size',
                                [part]: { itemStyler: () => ({ stroke: 'red' }) },
                            },
                        ],
                    } as AgChartOptions)
                );

                const shapes = collectShapes(getSeriesGroup(chart, group));
                expect(shapes.length).toBeGreaterThan(0);
                for (const shape of shapes) {
                    expect(shape.stroke).toBe('red');
                    expect(shape.strokeWidth).toBe(2);
                }
            }
        );

        it.each([
            ['node', 'nodeGroup'],
            ['link', 'linkGroup'],
        ] as const)(
            'a %s item styler that sets only a stroke keeps the fill of an own gradient',
            async (part, group) => {
                const gradientOptions = (itemStyler?: () => object) =>
                    ({
                        data: [
                            { from: 'A', to: 'B', size: 8 },
                            { from: 'B', to: 'C', size: 4 },
                        ],
                        series: [
                            {
                                type,
                                fromKey: 'from',
                                toKey: 'to',
                                sizeKey: 'size',
                                [part]: { fill: { type: 'gradient' }, itemStyler },
                            },
                        ],
                    }) as AgChartOptions;
                const fillsOf = (target: AgChartInstance) =>
                    collectShapes(getSeriesGroup(target, group)).map((shape) => shape.fill);

                const plain = await createEnterpriseChart(gradientOptions());
                const plainFills = fillsOf(plain);
                plain.destroy();
                chart = await createEnterpriseChart(gradientOptions(() => ({ stroke: 'red' })));

                expect(plainFills.length).toBeGreaterThan(0);
                expect(fillsOf(chart)).toEqual(plainFills);
            }
        );

        const highlightOptions = (highlightFill: string) =>
            ({
                data: [
                    { from: 'A', to: 'B', size: 8 },
                    { from: 'B', to: 'C', size: 4 },
                ],
                series: [
                    {
                        type,
                        fromKey: 'from',
                        toKey: 'to',
                        sizeKey: 'size',
                        fills: ['red', 'green', 'blue'],
                        highlight: { highlightedItem: { fill: highlightFill } },
                    },
                ],
            }) as AgChartOptions;

        const hoverNode = async (index: number) => {
            const { midPoint } = getFlowNodeData<{ midPoint: { x: number; y: number } }>(chart)[index];
            const { canvasX, canvasY } = Transformable.toCanvasPoint(
                getSeriesAt(chart).contentGroup,
                midPoint.x,
                midPoint.y
            );
            await hoverAction(canvasX, canvasY)(chart);
            await waitForChartStability(chart);
        };

        it('nodes in one state each keep their own palette fill, before and after a highlight', async () => {
            chart = await createEnterpriseChart(highlightOptions('lime'));
            const nodeFills = () => collectShapes(getSeriesGroup(chart, 'nodeGroup')).map((shape) => shape.fill);

            const before = nodeFills();
            expect(new Set(before).size).toBe(3);

            await hoverNode(0);
            expect(nodeFills()).toEqual(before);
        });

        it('a changed highlight fill shows on the next highlight', async () => {
            chart = await createEnterpriseChart(highlightOptions('lime'));
            await hoverNode(0);
            expect(getFlowHighlightNode(chart)?.fill).toBe('lime');

            await chart.update(highlightOptions('orange'));
            await hoverNode(0);
            expect(getFlowHighlightNode(chart)?.fill).toBe('orange');
        });
    });

    it('AG-17888 - link.itemStyler datum stays the plain datum on highlight', async () => {
        let highlightedItemDatum: unknown;
        let sawHighlightedItem = false;
        const options: AgChartOptions = {
            data: [
                { from: 'A', to: 'B', size: 8 },
                { from: 'A', to: 'C', size: 4 },
                { from: 'B', to: 'C', size: 3 },
            ],
            series: [
                {
                    type: 'sankey',
                    fromKey: 'from',
                    toKey: 'to',
                    sizeKey: 'size',
                    link: {
                        itemStyler: (p: AgSankeySeriesLinkItemStylerParams<unknown, unknown>) => {
                            if (p.highlightState === 'highlighted-item') {
                                highlightedItemDatum = p.datum;
                                sawHighlightedItem = true;
                            }
                            return {};
                        },
                    },
                },
            ],
        } as AgChartOptions;
        chart = deproxy(await createEnterpriseChart(options));

        const linkNode = getFlowLinkData(chart)[0];
        deproxy(chart).ctx.highlightManager.updateHighlight(chart.id, linkNode);
        // A leaked (circular) scene datum never settles, so cap the wait: this must fail by assertion, not hang.
        await Promise.race([waitForChartStability(chart), new Promise((resolve) => setTimeout(resolve, 500))]);

        expect(sawHighlightedItem).toBe(true);
        expect(highlightedItemDatum).not.toHaveProperty('type');
        expect(highlightedItemDatum).not.toHaveProperty('datumIndex');
        expect(highlightedItemDatum).toEqual({ from: 'A', to: 'B', size: 8 });
    });

    // Sankey extends FlowProportionSeries, whose resetAnimation() is a no-op, so nodes and links never tween.
    describe('does not animate', () => {
        const frames = spyOnAnimationFrames();

        const flowKeys = (sample: SceneGeometrySample) =>
            [...sample.keys()].filter((k) => /^series\[0\]\/(rect|path|sector)\[/.test(k));

        it('update data: nodes and links snap to their new layout without tweening', async () => {
            const options: AgStandaloneChartOptions = {
                data: [
                    { from: 'A', to: 'B', size: 5 },
                    { from: 'B', to: 'C', size: 5 },
                ],
                series: [{ type: 'sankey', fromKey: 'from', toKey: 'to', sizeKey: 'size' }],
            };
            chart = await createEnterpriseChart(options);
            const sampler = createSceneGeometrySampler(chart);
            const { before, trajectory, after } = await frames.captureSnap(chart, sampler, () =>
                chart.updateDelta({
                    data: [
                        { from: 'A', to: 'B', size: 5 },
                        { from: 'B', to: 'C', size: 5 },
                        { from: 'C', to: 'D', size: 5 },
                    ],
                })
            );

            // The extra edge adds a node and a link, so a flat trajectory here is a real snap, not a vacuous pin.
            const beforeCount = flowKeys(before).length;
            const afterCount = flowKeys(after).length;
            expect(beforeCount).toBeGreaterThan(0);
            expect(afterCount).toBeGreaterThan(beforeCount);
            // The full new layout is present on the first captured frame (nothing grows/fades in).
            expect(flowKeys(trajectory[0]).length).toBe(afterCount);
            expectNoAnimation(trajectory);
        });
    });
});

describeSeriesConformance(ENTERPRISE_SERIES_FIXTURES.sankey, AgCharts);
