import { type Image as SkiaImage, loadImage as skiaLoadImage } from 'skia-canvas';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type {
    AgCartesianChartOptions,
    AgChartOptions,
    AgPolarChartOptions,
    AgTreemapSeriesOptions,
    InteractionRange,
} from 'ag-charts-community';
import { AgCharts } from 'ag-charts-community';
import {
    BIG,
    type ChartOrProxy,
    GALLERY_EXAMPLES,
    MIN_TOOLTIP_HIDE_DELAY,
    type SceneFrameInvariant,
    type SceneGeometrySample,
    TREEMAP_SERIES_LABELS,
    assertTooltipPresentForAll,
    clickAction,
    compareImageSnapshot,
    createSceneGeometrySampler,
    deproxy,
    describeSeriesConformance,
    expectAnimatedEndpointsMatchStatic,
    expectNoAnimation,
    expectSceneSamplesMatch,
    expectSceneTrajectory,
    expectWarningMessages,
    expectWarningsCalls,
    getChartAriaLabel,
    getSeriesAt,
    getSeriesOptions,
    getSeriesRect,
    getSeriesSelectionNodes,
    hierarchyChartAssertions,
    hoverAction,
    isTooltipVisible,
    pressKey,
    setupMockCanvas,
    setupMockConsole,
    spyOnAnimationFrames,
    stubChartImageLoader,
    tabIntoChart,
    waitForChartStability,
} from 'ag-charts-community-test';
import { Transformable, deepClone, toPlainText } from 'ag-charts-core';
import type { BBox, Rect } from 'ag-charts-core';

import { ENTERPRISE_SERIES_FIXTURES } from '../../test/conformance/enterpriseSeriesFixtures';
import {
    type TreemapNodeLayout,
    getSeriesLabelTexts,
    getTreemapNodeLayout,
} from '../../test/enterpriseSeriesAccessors';
import { getHierarchyRootNode } from '../../test/seriesAccessors';
import {
    DEFAULT_DISABLED_SHADOW,
    HIERARCHY_SHADOW_DATA,
    createEnterpriseChart,
    prepareEnterpriseTestOptions,
} from '../../test/utils';
import type { HierarchyNode } from '../hierarchy/hierarchySeries';

// The treemap options after theming, as far as the tests read them; the series only knows them as an opaque object.
interface ResolvedLabelOptions {
    textAlign?: string;
    verticalAlign?: string;
    wrapping?: string;
    truncate?: boolean;
    spacing: number;
    collision: { alwaysShow: boolean };
}
interface ResolvedTreemapOptions {
    group: { padding: number; label: ResolvedLabelOptions };
    tile: { label: ResolvedLabelOptions; secondaryLabel: ResolvedLabelOptions };
}
const resolvedOptions = (chartOrProxy: ChartOrProxy<any>) => getSeriesOptions<ResolvedTreemapOptions>(chartOrProxy);

// The nodes of the treemap's tree in pre-order; read what the series laid out for them with `getTreemapNodeLayout`.
const treemapNodes = (chartOrProxy: ChartOrProxy<any>): HierarchyNode[] => {
    const nodes: HierarchyNode[] = [];
    getHierarchyRootNode(chartOrProxy)?.walk((node: HierarchyNode) => {
        nodes.push(node);
    });
    return nodes;
};
const treemapLayouts = (chartOrProxy: ChartOrProxy<any>): TreemapNodeLayout[] =>
    treemapNodes(chartOrProxy).map(getTreemapNodeLayout);

describe('TreemapSeries', () => {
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

    it('ignores cross-line listeners, which hierarchy charts do not support', async () => {
        // @ts-expect-error hierarchy chart options do not declare cross-line listeners
        chart = await createEnterpriseChart({
            ...GALLERY_EXAMPLES.TREEMAP_WITH_COLOR_RANGE_EXAMPLE.options,
            listeners: { crossLineClick: () => {} },
        });

        expectWarningMessages([
            'AG Charts - Option `listeners.crossLineClick` is not supported by `treemap` series, ignoring.',
        ]);
    });

    describe('Series Highlighting', () => {
        const SIMPLIFIED_EXAMPLE = {
            ...GALLERY_EXAMPLES.TREEMAP_WITH_COLOR_RANGE_EXAMPLE.options,
            data: GALLERY_EXAMPLES.TREEMAP_WITH_COLOR_RANGE_EXAMPLE.options.data?.slice(0, 1),
        };

        it('should render a complex chart', async () => {
            const options: AgChartOptions = {
                ...SIMPLIFIED_EXAMPLE,
                animation: { enabled: false },
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        const childAtDepth = [0, 0, 0, 0];
        it.each([0, 1, 2, 3])(`should render highlight at depth %s`, async (depth) => {
            const options: AgChartOptions = {
                ...SIMPLIFIED_EXAMPLE,
                animation: { enabled: false },
            };

            chart = deproxy(await createEnterpriseChart(options));

            let node = getHierarchyRootNode(chart);
            const childIndexes = [...childAtDepth];
            while (depth > 0 && node) {
                node = node.children[childIndexes.shift() ?? 0];
                depth--;
            }

            const highlightManager = deproxy(chart).ctx.highlightManager;
            highlightManager.updateHighlight(chart.id, node);
            await compare();
        });
    });

    describe('AG-17377 highlight.enabled', () => {
        const DATA = [
            {
                name: 'Group A',
                children: [
                    { name: 'Tile A1', size: 6 },
                    { name: 'Tile A2', size: 4 },
                ],
            },
            {
                name: 'Group B',
                children: [{ name: 'Tile B1', size: 5 }],
            },
        ];

        const buildOptions = (tileHighlight: any, groupHighlight: any): AgChartOptions => ({
            data: DATA,
            series: [
                {
                    type: 'treemap',
                    labelKey: 'name',
                    sizeKey: 'size',
                    colorKey: undefined,
                    tile: { highlight: { highlightedItem: { fill: 'lime' }, ...tileHighlight } },
                    group: { highlight: { highlightedItem: { fill: 'cyan' }, ...groupHighlight } },
                },
            ],
            animation: { enabled: false },
        });

        const nodeAtPath = (path: number[]): HierarchyNode | undefined =>
            path.reduce<HierarchyNode | undefined>((node, idx) => node?.children[idx], getHierarchyRootNode(chart));

        // The highlight selections hold only the active highlight node (a tile or a group), so its fill reveals whether highlighting applied.
        const highlightFill = (): unknown => getSeriesSelectionNodes<Rect>(chart, 'highlightSelection')[0]?.fill;

        const highlightNodeAndReadFill = async (path: number[]): Promise<unknown> => {
            const node = nodeAtPath(path);
            deproxy(chart).ctx.highlightManager.updateHighlight(chart.id, node);
            await waitForChartStability(chart);
            return highlightFill();
        };

        it('highlights a tile on hover by default (control)', async () => {
            chart = deproxy(await createEnterpriseChart(buildOptions({}, {})));
            expect(await highlightNodeAndReadFill([0, 0])).toEqual('lime');
        });

        it('suppresses tile highlighting when tile.highlight.enabled is false', async () => {
            chart = deproxy(await createEnterpriseChart(buildOptions({ enabled: false }, {})));
            expect(await highlightNodeAndReadFill([0, 0])).not.toEqual('lime');
        });

        it('suppresses group highlighting when group.highlight.enabled is false', async () => {
            chart = deproxy(await createEnterpriseChart(buildOptions({}, { enabled: false })));
            expect(await highlightNodeAndReadFill([0])).not.toEqual('cyan');
        });

        it('highlights only groups when tile.highlight.enabled is false and group.highlight.enabled is true', async () => {
            chart = deproxy(await createEnterpriseChart(buildOptions({ enabled: false }, { enabled: true })));
            expect(await highlightNodeAndReadFill([0])).toEqual('cyan');
        });

        it('tiles under a highlighted group take only its fillOpacity, until the tile itself is highlighted', async () => {
            chart = deproxy(
                await createEnterpriseChart(buildOptions({}, { highlightedItem: { fill: 'cyan', fillOpacity: 0.3 } }))
            );
            const tile = () =>
                getSeriesSelectionNodes<Rect<HierarchyNode>>(chart, 'datumSelection').find(
                    (rect) => rect.datum === nodeAtPath([0, 0])
                )!;
            const restingFill = tile().fill;

            await highlightNodeAndReadFill([0]);
            expect([tile().fill, tile().fillOpacity]).toEqual([restingFill, 0.3]);

            await highlightNodeAndReadFill([0, 0]);
            expect([tile().fill, tile().fillOpacity]).toEqual([restingFill, 1]);
        });

        it('suppresses all highlighting when both tile and group highlight.enabled are false', async () => {
            chart = deproxy(await createEnterpriseChart(buildOptions({ enabled: false }, { enabled: false })));
            expect(await highlightNodeAndReadFill([0, 0])).not.toEqual('lime');
            expect(await highlightNodeAndReadFill([0])).not.toEqual('cyan');
        });

        const tileEnabled = (c: ChartOrProxy<any>) =>
            getSeriesOptions<{ tile: { highlight: { enabled: boolean } } }>(c).tile.highlight.enabled;
        const groupEnabled = (c: ChartOrProxy<any>) =>
            getSeriesOptions<{ group: { highlight: { enabled: boolean } } }>(c).group.highlight.enabled;

        it('cascades chart-level highlight.enabled = false to tile and group', async () => {
            const options: AgChartOptions = {
                data: DATA,
                highlight: { enabled: false },
                series: [{ type: 'treemap', labelKey: 'name', sizeKey: 'size', colorKey: undefined }],
                animation: { enabled: false },
            };
            chart = deproxy(await createEnterpriseChart(options));
            expect(tileEnabled(chart)).toBe(false);
            expect(groupEnabled(chart)).toBe(false);
        });

        it('lets a series re-enable tile/group highlighting over a disabled chart-level default', async () => {
            const options: AgChartOptions = {
                data: DATA,
                highlight: { enabled: false },
                series: [
                    {
                        type: 'treemap',
                        labelKey: 'name',
                        sizeKey: 'size',
                        colorKey: undefined,
                        tile: { highlight: { enabled: true } },
                        group: { highlight: { enabled: true } },
                    },
                ],
                animation: { enabled: false },
            };
            chart = deproxy(await createEnterpriseChart(options));
            expect(tileEnabled(chart)).toBe(true);
            expect(groupEnabled(chart)).toBe(true);
        });

        it('still shows tooltips when highlighting is disabled', async () => {
            const options: AgChartOptions = {
                data: DATA,
                series: [
                    {
                        type: 'treemap',
                        labelKey: 'name',
                        sizeKey: 'size',
                        colorKey: undefined,
                        tile: { highlight: { enabled: false } },
                        group: { highlight: { enabled: false } },
                        tooltip: { renderer: ({ datum }: any) => datum.name },
                    },
                ],
                tooltip: { range: 'exact' },
                animation: { enabled: false },
            };
            chart = deproxy(await createEnterpriseChart(options));

            const { bbox } = getTreemapNodeLayout(nodeAtPath([0, 0])!);
            const { canvasX: x, canvasY: y } = Transformable.toCanvasPoint(
                getSeriesAt(chart).contentGroup,
                bbox!.x + bbox!.width / 2,
                bbox!.y + bbox!.height / 2
            );
            await hoverAction(x, y)(chart);
            await waitForChartStability(chart);

            const tooltip = document.querySelector('.ag-charts-tooltip');
            expect(tooltip).toBeInstanceOf(HTMLElement);
            expect(tooltip?.textContent).toEqual('Tile A1');
        });
    });

    describe('AG-18673 Escape dismisses the keyboard focus tooltip', () => {
        const DATA = [
            {
                name: 'Group A',
                children: [
                    { name: 'Tile A1', size: 6 },
                    { name: 'Tile A2', size: 4 },
                ],
            },
            {
                name: 'Group B',
                children: [{ name: 'Tile B1', size: 5 }],
            },
        ];

        const pressEscape = async () => {
            const seriesArea = document.querySelector<HTMLElement>('.ag-charts-series-area')!;
            seriesArea.dispatchEvent(
                new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true })
            );
            await waitForChartStability(chart);
        };

        const tooltipText = () => document.querySelector('.ag-charts-tooltip')?.textContent;

        it('hides the tooltip for a focused node and restores it on sibling and level moves', async () => {
            const options: AgChartOptions = {
                data: DATA,
                series: [{ type: 'treemap', labelKey: 'name', sizeKey: 'size' }],
                animation: { enabled: false },
            };
            chart = deproxy(await createEnterpriseChart(options));

            await tabIntoChart(chart);
            // jsdom cannot detect :focus-visible, so an arrow key switches to the keyboard device.
            await pressKey(chart, 'ArrowRight');
            await pressKey(chart, 'ArrowLeft');
            expect(isTooltipVisible(chart)).toBe(true);
            const first = tooltipText();

            await pressEscape();
            expect(isTooltipVisible(chart)).toBe(false);

            await pressKey(chart, 'ArrowRight');
            expect(isTooltipVisible(chart)).toBe(true);
            expect(tooltipText()).not.toEqual(first);

            await pressEscape();
            expect(isTooltipVisible(chart)).toBe(false);

            await pressKey(chart, 'ArrowDown');
            expect(isTooltipVisible(chart)).toBe(true);

            await pressEscape();
            expect(isTooltipVisible(chart)).toBe(false);

            await pressKey(chart, 'ArrowUp');
            expect(isTooltipVisible(chart)).toBe(true);
        });
    });

    describe('Series Labels', () => {
        const examples = {
            TREEMAP_SERIES_LABELS: {
                options: TREEMAP_SERIES_LABELS,
                assertions: hierarchyChartAssertions({ seriesTypes: ['treemap'] }),
            },
        };

        for (const [exampleName, example] of Object.entries(examples)) {
            it(`for ${exampleName} it should create chart instance as expected`, async () => {
                const options: AgChartOptions = {
                    ...example.options,
                    animation: { enabled: false },
                };

                chart = await createEnterpriseChart(options);
                example.assertions(chart);
            });

            it(`for ${exampleName} it should render to canvas as expected`, async () => {
                const options: AgChartOptions = {
                    ...example.options,
                    animation: { enabled: false },
                };

                chart = await createEnterpriseChart(options);
                await compare();
            });
        }

        it(`for TREEMAP_SERIES_LABELS it should render to canvas with group labels disabled`, async () => {
            const options = deepClone(TREEMAP_SERIES_LABELS);
            // `series` is a union of every series options type; narrow it to reach treemap's `group`.
            (options.series![0] as AgTreemapSeriesOptions).group!.label = { enabled: false };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        describe('block-leading image segments', () => {
            // Bespoke: the image loader is stubbed between create and first render.
            // Vector paths rather than <text> keep glyph rendering identical across OS font sets.
            const LETTER_PATHS: Record<string, string> = {
                A: 'M13 25L18 11L23 25M15.5 19.5L20.5 19.5',
                B: 'M14 11L14 25M14 11L19 11Q23 11 23 14.5Q23 18 19 18L14 18M14 18L20 18Q24 18 24 21.5Q24 25 20 25L14 25',
                G: 'M23 15Q23 11 18 11Q13 11 13 18Q13 25 18 25Q23 25 23 20L19 20',
                D: 'M14 11L14 25M14 11L18 11Q24 11 24 18Q24 25 18 25L14 25',
            };
            const iconSvg = (letter: string) =>
                `data:image/svg+xml;utf8,${encodeURIComponent(
                    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36" width="36" height="36">` +
                        `<circle cx="18" cy="18" r="16" fill="#1f77b4"/>` +
                        `<path d="${LETTER_PATHS[letter]}" stroke="white" stroke-width="2.5" fill="none"` +
                        ` stroke-linecap="round" stroke-linejoin="round"/></svg>`
                )}`;
            const ICONS: Record<string, string> = {
                Alpha: iconSvg('A'),
                Beta: iconSvg('B'),
                Gamma: iconSvg('G'),
                Delta: iconSvg('D'),
            };

            let preloaded: Record<string, SkiaImage> = {};
            beforeAll(async () => {
                const entries = await Promise.all(
                    Object.values(ICONS).map(async (url) => [url, await skiaLoadImage(url)] as const)
                );
                preloaded = Object.fromEntries(entries);
            });

            it.each(['top', 'middle', 'bottom'] as const)(
                'renders block-leading image segments aligned %s of the two-line text column',
                async (verticalAlign) => {
                    const options: AgChartOptions = {
                        animation: { enabled: false },
                        data: [
                            { name: 'Alpha', value: 300 },
                            { name: 'Beta', value: 200 },
                            { name: 'Gamma', value: 150 },
                            { name: 'Delta', value: 120 },
                        ],
                        series: [
                            {
                                type: 'treemap',
                                labelKey: 'name',
                                sizeKey: 'value',
                                tile: {
                                    label: {
                                        enabled: true,
                                        fontSize: 16,
                                        minimumFontSize: 10,
                                        formatter: ({ datum }) => {
                                            const d = datum as { name: string; value: number };
                                            return [
                                                {
                                                    type: 'image',
                                                    url: ICONS[d.name],
                                                    width: 36,
                                                    height: 36,
                                                    block: true,
                                                    padding: 6,
                                                    backgroundFill: 'rgba(0, 0, 0, 0.35)',
                                                    cornerRadius: 8,
                                                    verticalAlign,
                                                },
                                                { text: d.name, fontWeight: 'bold', verticalAlign },
                                                { text: `\n$${d.value}B`, color: 'rgba(0, 0, 0, 0.6)' },
                                            ];
                                        },
                                    },
                                    secondaryLabel: { enabled: false },
                                },
                            },
                        ],
                    };
                    prepareEnterpriseTestOptions(options);
                    chart = deproxy(AgCharts.create(options));
                    stubChartImageLoader(chart, preloaded);
                    await compare();
                    expectWarningsCalls().toHaveLength(0);
                }
            );

            it('lays two adjacent block-leading image segments side-by-side and keeps both inside the tile', async () => {
                const options: AgChartOptions = {
                    animation: { enabled: false },
                    data: [
                        { name: 'Alpha', value: 300 },
                        { name: 'Beta', value: 200 },
                        { name: 'Gamma', value: 150 },
                        { name: 'Delta', value: 120 },
                    ],
                    series: [
                        {
                            type: 'treemap',
                            labelKey: 'name',
                            sizeKey: 'value',
                            tile: {
                                label: {
                                    enabled: true,
                                    fontSize: 16,
                                    minimumFontSize: 10,
                                    formatter: ({ datum }) => {
                                        const d = datum as { name: string; value: number };
                                        const icon = {
                                            type: 'image' as const,
                                            url: ICONS[d.name],
                                            width: 28,
                                            height: 28,
                                            block: true,
                                            padding: 4,
                                            backgroundFill: 'rgba(0, 0, 0, 0.35)',
                                            cornerRadius: 6,
                                        };
                                        return [
                                            icon,
                                            icon,
                                            { text: d.name, fontWeight: 'bold' },
                                            { text: `\n$${d.value}B` },
                                        ];
                                    },
                                },
                                secondaryLabel: { enabled: false },
                            },
                        },
                    ],
                };
                prepareEnterpriseTestOptions(options);
                chart = deproxy(AgCharts.create(options));
                stubChartImageLoader(chart, preloaded);
                await compare();
                expectWarningsCalls().toHaveLength(0);
            });

            it("drops oversized block image under default 'hide' so text still renders inside the tile", async () => {
                // Test canvas is 800x600, split into four ~400x300 tiles; a 1200x1200 image exceeds every tile.
                const options: AgChartOptions = {
                    animation: { enabled: false },
                    data: [
                        { name: 'Alpha', value: 4 },
                        { name: 'Beta', value: 3 },
                        { name: 'Gamma', value: 2 },
                        { name: 'Delta', value: 1 },
                    ],
                    series: [
                        {
                            type: 'treemap',
                            labelKey: 'name',
                            sizeKey: 'value',
                            tile: {
                                label: {
                                    enabled: true,
                                    fontSize: 16,
                                    minimumFontSize: 10,
                                    formatter: ({ datum }) => {
                                        const d = datum as { name: string };
                                        return [
                                            {
                                                type: 'image',
                                                url: 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%221200%22 height=%221200%22/%3E',
                                                width: 1200,
                                                height: 1200,
                                                block: true,
                                                backgroundFill: '#888',
                                            },
                                            { text: d.name, fontWeight: 'bold' },
                                        ];
                                    },
                                },
                                secondaryLabel: { enabled: false },
                            },
                        },
                    ],
                };
                chart = await createEnterpriseChart(options);
                await compare();
                expectWarningsCalls().toHaveLength(0);
            });

            it('keeps every rendered block-leading image inside its tile across mixed tile sizes', async () => {
                const options: AgChartOptions = {
                    animation: { enabled: false },
                    data: [
                        {
                            name: 'Hardware',
                            children: [
                                { name: 'Apple', value: 383 },
                                { name: 'NVIDIA', value: 244 },
                                { name: 'Intel', value: 87 },
                                { name: 'Tesla', value: 67 },
                            ],
                        },
                        {
                            name: 'Software',
                            children: [
                                { name: 'Google', value: 333 },
                                { name: 'Meta', value: 196 },
                                { name: 'SAP', value: 58 },
                                { name: 'Shopify', value: 36 },
                            ],
                        },
                        {
                            name: 'Services',
                            children: [
                                { name: 'Netflix', value: 38 },
                                { name: 'Spotify', value: 21 },
                                { name: 'Airbnb', value: 24 },
                                { name: 'Uber', value: 32 },
                                { name: 'PayPal', value: 27 },
                                { name: 'Stripe', value: 14 },
                            ],
                        },
                    ],
                    series: [
                        {
                            type: 'treemap',
                            labelKey: 'name',
                            sizeKey: 'value',
                            tile: {
                                label: {
                                    enabled: true,
                                    fontSize: 16,
                                    minimumFontSize: 10,
                                    formatter: ({ datum }) => {
                                        const d = datum as { name: string; value: number };
                                        return [
                                            {
                                                type: 'image',
                                                url: ICONS[d.name] ?? ICONS.Alpha,
                                                width: 36,
                                                height: 36,
                                                block: true,
                                                padding: 6,
                                                backgroundFill: 'rgba(0, 0, 0, 0.35)',
                                                cornerRadius: 8,
                                            },
                                            { text: d.name, fontWeight: 'bold' },
                                            { text: `\n$${d.value}B` },
                                        ];
                                    },
                                },
                                secondaryLabel: { enabled: false },
                            },
                        },
                    ],
                };
                prepareEnterpriseTestOptions(options);
                chart = deproxy(AgCharts.create(options));
                stubChartImageLoader(chart, preloaded);
                // Snapshot guards against an image overflowing its tile and shifting pixels.
                await compare();
                expectWarningsCalls().toHaveLength(0);
            });

            it('centres a leading+trailing block-image label inside short tiles without vertical overflow', async () => {
                const block = (name: string) => ({
                    type: 'image' as const,
                    url: ICONS[name] ?? ICONS.Alpha,
                    width: 36,
                    height: 36,
                    block: true,
                    padding: 6,
                    backgroundFill: 'rgba(0, 0, 0, 0.35)',
                    cornerRadius: 8,
                });
                const options: AgChartOptions = {
                    width: 312,
                    height: 1053,
                    animation: { enabled: false },
                    data: [
                        {
                            name: 'Hardware',
                            children: [
                                { name: 'Apple', value: 383 },
                                { name: 'NVIDIA', value: 244 },
                                { name: 'Intel', value: 87 },
                                { name: 'Tesla', value: 67 },
                            ],
                        },
                        {
                            name: 'Software',
                            children: [
                                { name: 'Google', value: 333 },
                                { name: 'Meta', value: 196 },
                                { name: 'SAP', value: 58 },
                                { name: 'Shopify', value: 36 },
                            ],
                        },
                    ],
                    series: [
                        {
                            type: 'treemap',
                            labelKey: 'name',
                            sizeKey: 'value',
                            tile: {
                                label: {
                                    enabled: true,
                                    fontSize: 16,
                                    minimumFontSize: 10,
                                    formatter: ({ datum }) => {
                                        const d = datum as { name: string };
                                        return [
                                            block(d.name),
                                            { text: d.name, fontWeight: 'bold', verticalAlign: 'middle' },
                                            block(d.name),
                                        ];
                                    },
                                },
                                secondaryLabel: { enabled: false },
                            },
                        },
                    ],
                };
                prepareEnterpriseTestOptions(options);
                chart = deproxy(AgCharts.create(options));
                stubChartImageLoader(chart, preloaded);
                await compare();
                expectWarningsCalls().toHaveLength(0);
            });
        });
    });

    describe('label alignment', () => {
        const alignmentData = [
            {
                name: 'Fruit',
                children: [
                    { name: 'Apples', detail: '42 tonnes', value: 42 },
                    { name: 'Pears', detail: '30 tonnes', value: 30 },
                    { name: 'Plums', detail: '18 tonnes', value: 18 },
                ],
            },
            {
                name: 'Vegetables',
                children: [
                    { name: 'Carrots', detail: '36 tonnes', value: 36 },
                    { name: 'Leeks', detail: '24 tonnes', value: 24 },
                ],
            },
        ];
        const alignmentOptions = (series: object, data: object[] = alignmentData): AgChartOptions => {
            return {
                data,
                series: [
                    { type: 'treemap', labelKey: 'name', secondaryLabelKey: 'detail', sizeKey: 'value', ...series },
                ],
            } as AgChartOptions;
        };
        const leaves = () =>
            treemapNodes(chart)
                .filter((node) => node.children.length === 0)
                .map(getTreemapNodeLayout);
        const textBBoxes = () =>
            getSeriesLabelTexts(chart)
                .filter((text) => text.visible && (text.text ?? '') !== '')
                .map((text) => text.getBBox());

        it('aligns each tile label and the group label on its own', async () => {
            chart = deproxy(
                await createEnterpriseChart(
                    alignmentOptions({
                        group: { label: { textAlign: 'right' } },
                        tile: {
                            label: { textAlign: 'left', verticalAlign: 'top' },
                            secondaryLabel: { textAlign: 'right', verticalAlign: 'bottom' },
                        },
                    })
                )
            );
            await compare();
            for (const { label, secondaryLabel } of leaves()) {
                expect(label!.y).toBeLessThan(secondaryLabel!.y);
                expect(label!.x).toBeLessThan(secondaryLabel!.x);
            }
        });

        it('keeps a middle label clear of a label aligned to an edge', async () => {
            chart = deproxy(
                await createEnterpriseChart(
                    alignmentOptions(
                        {
                            tile: {
                                itemPadding: 250,
                                label: { fontSize: 14, minimumFontSize: 14, verticalAlign: 'middle' },
                                secondaryLabel: { fontSize: 24, minimumFontSize: 24, verticalAlign: 'top' },
                            },
                        },
                        [{ name: 'Primary', detail: 'Secondary', value: 1 }]
                    )
                )
            );
            const [primary, secondary] = textBBoxes();
            expect(secondary.y + secondary.height).toBeLessThanOrEqual(primary.y + 0.5);
        });

        it('stacks labels aligned to different edges when alwaysShow keeps a pair that does not fit', async () => {
            const fixed = { fontSize: 14, minimumFontSize: 14, truncate: false };
            chart = deproxy(
                await createEnterpriseChart(
                    alignmentOptions(
                        {
                            tile: {
                                itemPadding: 285,
                                label: { ...fixed, verticalAlign: 'top', collision: { alwaysShow: true } },
                                secondaryLabel: { ...fixed, verticalAlign: 'bottom', collision: { alwaysShow: true } },
                            },
                        },
                        [{ name: 'Primary', detail: 'Secondary', value: 1 }]
                    )
                )
            );
            const [primary, secondary] = textBBoxes();
            expect(primary.y + primary.height).toBeLessThanOrEqual(secondary.y + 0.5);
        });
    });

    describe('group label fit', () => {
        const groupData = (fruit = 'Fresh fruit from the orchards') => [
            {
                name: fruit,
                children: [
                    { name: 'Apples', value: 42 },
                    { name: 'Pears', value: 30 },
                ],
            },
            {
                name: 'Vegetables',
                children: [
                    { name: 'Carrots', value: 36 },
                    { name: 'Leeks', value: 24 },
                ],
            },
        ];
        const groupOptions = (label: object, data = groupData()): AgChartOptions =>
            ({
                data,
                series: [{ type: 'treemap', labelKey: 'name', sizeKey: 'value', group: { label } }],
            }) as AgChartOptions;
        const groups = () =>
            treemapNodes(chart)
                .filter((node) => node.children.length > 0 && node.datum != null)
                .map(getTreemapNodeLayout);

        it('fits, shrinks and aligns group labels within their headers', async () => {
            chart = await createEnterpriseChart(
                groupOptions(
                    { fontSize: 16, minimumFontSize: 8, maxWidth: 150, maxHeight: 30, verticalAlign: 'bottom' },
                    [
                        ...groupData('Fresh fruit from the orchards of the valley'),
                        { name: 'Nuts\nand seeds', children: [{ name: 'Almonds', value: 20 }] },
                    ]
                )
            );
            await compare();
        });

        it('renders a manual line break in the group label as separate lines', async () => {
            chart = deproxy(await createEnterpriseChart(groupOptions({}, groupData('Fresh\nfruit'))));
            const [fruit, vegetables] = groups();
            expect(fruit.label!.text).toBe('Fresh\nfruit');
            expect(fruit.padding!.top).toBeGreaterThan(vegetables.padding!.top);
        });

        it('wraps a group label to maxWidth', async () => {
            chart = deproxy(await createEnterpriseChart(groupOptions({ maxWidth: 100, wrapping: 'on-space' })));
            const [fruit, vegetables] = groups();
            expect(fruit.label!.text).toContain('\n');
            expect(fruit.label!.text).not.toContain('…');
            expect(fruit.padding!.top).toBeGreaterThan(vegetables.padding!.top);
        });

        it('shrinks a group label before truncating it', async () => {
            chart = deproxy(
                await createEnterpriseChart(groupOptions({ maxWidth: 100, wrapping: 'never', minimumFontSize: 6 }))
            );
            const [fruit, vegetables] = groups();
            expect(fruit.label!.fontSize).toBeLessThan(vegetables.label!.fontSize);
            expect(fruit.label!.text).not.toContain('…');
        });

        it('truncates a group label wider than maxWidth', async () => {
            chart = deproxy(await createEnterpriseChart(groupOptions({ maxWidth: 60, wrapping: 'never' })));
            expect(groups()[0].label!.text).toMatch(/…$/);
        });

        it('hides a group label taller than maxHeight unless alwaysShow keeps it', async () => {
            chart = deproxy(await createEnterpriseChart(groupOptions({ maxHeight: 5 })));
            const [hidden] = groups();
            expect(hidden.label).toBeUndefined();
            expect(hidden.padding!.top).toBe(resolvedOptions(chart).group.padding);

            chart.destroy();
            chart = deproxy(
                await createEnterpriseChart(groupOptions({ maxHeight: 5, collision: { alwaysShow: true } }))
            );
            expect(groups()[0].label).toBeDefined();
        });

        it('keeps every group label alwaysShow would keep when it is off, however the header rounds', async () => {
            const exampleOptions = (alwaysShow: boolean): AgChartOptions => ({
                ...GALLERY_EXAMPLES.TREEMAP_WITH_COLOR_RANGE_EXAMPLE.options,
                theme: { overrides: { treemap: { series: { group: { label: { collision: { alwaysShow } } } } } } },
            });
            const groupLabelTexts = () => groups().map(({ label }) => label?.text);

            chart = deproxy(await createEnterpriseChart(exampleOptions(false)));
            await compare();
            const shown = groupLabelTexts();
            expect(shown).toContain('HEALTHCARE');

            chart.destroy();
            chart = deproxy(await createEnterpriseChart(exampleOptions(true)));
            expect(groupLabelTexts()).toEqual(shown);
        });

        it('keeps the group header within maxHeight when the label shrinks', async () => {
            chart = deproxy(
                await createEnterpriseChart(
                    groupOptions({ fontSize: 16, minimumFontSize: 6, maxHeight: 10, wrapping: 'never' })
                )
            );
            const { padding, label } = resolvedOptions(chart).group;
            expect(groups()[1].padding!.top).toBeLessThanOrEqual(padding + 10 + label.spacing);
        });

        it('keeps a group label shrunk to fit maxHeight with its lineHeight in proportion', async () => {
            chart = deproxy(
                await createEnterpriseChart(
                    groupOptions({ fontSize: 20, lineHeight: 40, minimumFontSize: 6, maxHeight: 25, wrapping: 'never' })
                )
            );
            const [fruit] = groups();
            expect(fruit.label).toBeDefined();
            expect(fruit.label!.fontSize).toBeLessThan(20);
        });

        it('sizes the group header by the lineHeight of the whole wrapped label', async () => {
            chart = deproxy(
                await createEnterpriseChart(
                    groupOptions({ maxWidth: 100, maxHeight: 70, lineHeight: 40, wrapping: 'on-space' })
                )
            );
            const [fruit] = groups();
            expect(fruit.label!.text.split('\n')).toHaveLength(1);
            expect(fruit.padding!.top).toBeGreaterThanOrEqual(resolvedOptions(chart).group.padding + 70);
        });

        it('hides a multi-line group label taller than maxHeight when it cannot wrap', async () => {
            chart = deproxy(
                await createEnterpriseChart(
                    groupOptions({ wrapping: 'never', maxHeight: 20 }, groupData('Fresh\nfruit\nand nuts'))
                )
            );
            expect(groups()[0].label).toBeUndefined();
        });

        it('draws a wrapped group label at the height it was fitted to', async () => {
            chart = deproxy(await createEnterpriseChart(groupOptions({ maxWidth: 100, wrapping: 'on-space' })));
            const [fruit] = groups();
            const text = getSeriesLabelTexts(chart).find((node) => node.visible && node.text === fruit.label!.text);
            const lineCount = fruit.label!.text.split('\n').length;
            expect(lineCount).toBeGreaterThan(1);
            expect(text).toBeDefined();
            expect((text!.lineHeight ?? 0) * lineCount).toBeCloseTo(fruit.groupTitleLabelHeight!, 1);
        });

        it('shrinks a manually broken group label to fit maxHeight', async () => {
            chart = deproxy(
                await createEnterpriseChart(
                    groupOptions(
                        { fontSize: 16, minimumFontSize: 6, maxHeight: 20, wrapping: 'never' },
                        groupData('Fresh\nfruit')
                    )
                )
            );
            const { label } = groups()[0];
            expect(label!.text).toBe('Fresh\nfruit');
            expect(label!.fontSize).toBeLessThan(16);
        });

        it('aligns a truncated group label vertically within its capped header', async () => {
            const labelY = async (verticalAlign: string) => {
                chart = deproxy(
                    await createEnterpriseChart(
                        groupOptions({ maxHeight: 20, verticalAlign, wrapping: 'on-space' }, groupData('Fresh\nfruit'))
                    )
                );
                const { label, bbox, padding } = groups()[0];
                chart.destroy();
                return { y: label!.y - bbox!.y, headerBottom: padding!.top };
            };
            const top = await labelY('top');
            const middle = await labelY('middle');
            const bottom = await labelY('bottom');
            expect(top.y).toBeLessThan(middle.y);
            expect(middle.y).toBeLessThan(bottom.y);
            expect(bottom.headerBottom).toBe(top.headerBottom);
            chart = undefined;
        });

        it('defaults group labels to one truncated line that hides on collision', async () => {
            chart = deproxy(await createEnterpriseChart(groupOptions({})));
            expect(resolvedOptions(chart).group.label).toMatchObject({
                wrapping: 'never',
                truncate: true,
                collision: { alwaysShow: false },
            });
        });
    });

    it('draws the secondary label with the line height it was fitted to', async () => {
        const options = {
            data: [{ name: 'Fruit', detail: 'Forty-two tonnes of apples', value: 1 }],
            series: [
                {
                    type: 'treemap',
                    labelKey: 'name',
                    secondaryLabelKey: 'detail',
                    sizeKey: 'value',
                    tile: { secondaryLabel: { lineHeight: 30 } },
                },
            ],
        } as AgChartOptions;
        chart = deproxy(await createEnterpriseChart(options));
        const secondaryLineHeights = treemapLayouts(chart).flatMap(({ secondaryLabel }) =>
            secondaryLabel == null ? [] : [secondaryLabel.lineHeight]
        );
        expect(secondaryLineHeights.length).toBeGreaterThan(0);
        expect(new Set(secondaryLineHeights)).toEqual(new Set([30]));
    });

    describe('Label itemStyler', () => {
        it('should style labels via itemStyler', async () => {
            const options: AgChartOptions = {
                data: [
                    {
                        name: 'Group',
                        children: [
                            { name: 'Alpha', size: 6 },
                            { name: 'Beta', size: 4 },
                        ],
                    },
                ],
                series: [
                    {
                        type: 'treemap',
                        labelKey: 'name',
                        sizeKey: 'size',
                        tile: {
                            label: {
                                enabled: true,
                                itemStyler: () => ({ color: 'lime' }),
                            },
                        },
                        group: {
                            label: {
                                enabled: true,
                                itemStyler: () => ({ color: 'lime' }),
                            },
                        },
                    },
                ],
                animation: { enabled: false },
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should not call the secondaryLabel itemStyler without a secondaryLabelKey', async () => {
            const secondaryStyler = vi.fn(() => ({}));
            const options: AgChartOptions = {
                data: [{ name: 'Group', children: [{ name: 'Alpha', size: 6 }] }],
                series: [
                    {
                        type: 'treemap',
                        labelKey: 'name',
                        sizeKey: 'size',
                        tile: { secondaryLabel: { enabled: true, itemStyler: secondaryStyler } },
                    },
                ],
                animation: { enabled: false },
            };

            chart = await createEnterpriseChart(options);
            expect(secondaryStyler).not.toHaveBeenCalled();
        });
    });

    const testPointerEvents = (testParams: {
        seriesOptions: any;
        chartOptions?: any;
        getNodeData: (chart: ChartOrProxy<any>, seriesIndex: number) => any[];
        getNodePoint: (nodeItem: any) => [number, number];
        getDatumValues: (datum: any) => any[];
        getTooltipRenderedValues: (tooltipRendererParams: any) => any[];
        getHighlightNode: (chart: ChartOrProxy<any>, seriesIndex: number) => Rect | undefined;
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
                tooltip: { range: 'exact' },
                series: [
                    {
                        tooltip,
                        tile: {
                            highlight: {
                                highlightedItem: { fill: 'lime' },
                            },
                        },
                        group: {
                            highlight: {
                                highlightedItem: { fill: 'lime' },
                            },
                        },
                        listeners,
                        ...nodeClickRangeParams,
                        ...testParams.seriesOptions,
                    },
                ],
                ...(testParams.chartOptions ?? {}),
                animation: { enabled: false },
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
                const highlightNode = testParams.getHighlightNode(chartInstance, seriesIndex);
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

    describe(`Treemap Series Pointer Events`, () => {
        const datasets = {
            data: [
                {
                    name: 'Fruits',
                    children: [
                        { name: 'Banana', count: 10 },
                        { name: 'Apple', count: 5 },
                    ],
                },
                {
                    name: 'Vegetables',
                    children: [{ name: 'Cucumber', count: 2 }],
                },
            ],
            valueKey: 'count',
            labelKey: 'name',
        };

        testPointerEvents({
            seriesOptions: {
                type: 'treemap',
                labelKey: datasets.labelKey,
                sizeKey: datasets.valueKey,
                colorKey: undefined,
            },
            chartOptions: {
                data: datasets.data,
            },
            getNodeData: (chartInstance, seriesIndex) => {
                const nodes = getSeriesSelectionNodes<Rect<HierarchyNode>>(
                    chartInstance,
                    'datumSelection',
                    seriesIndex
                );
                const maxDepth = Math.max(...nodes.map((n) => n.datum?.depth ?? -1));
                return nodes.filter((node) => node.datum?.depth === maxDepth);
            },
            getNodePoint: (item) => {
                const { x, y, width, height } = item.clipBBox ?? item;
                return [x + width / 2, y + height / 2];
            },
            getDatumValues: (item) => {
                const { datum } = item.datum;
                return [datum[datasets.labelKey], datum[datasets.valueKey]];
            },
            getTooltipRenderedValues: (params) => {
                const { datum } = params;
                return [datum[params.labelKey], datum[params.sizeKey]];
            },
            getHighlightNode: (chartInstance, seriesIndex) => {
                return getSeriesSelectionNodes<Rect>(chartInstance, 'highlightSelection', seriesIndex)[0];
            },
        });
    });

    describe('gradient fill', () => {
        it('should render treemap series with a default gradient fill', async () => {
            const options = {
                ...GALLERY_EXAMPLES.TREEMAP_WITH_COLOR_RANGE_EXAMPLE.options,
                series: [
                    {
                        type: 'treemap',
                        labelKey: 'name',
                        secondaryLabelKey: 'change',
                        sizeName: 'Valuation',
                        sizeKey: 'valuation',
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

        it('should render treemap series with a gradient fill', async () => {
            const options = {
                ...GALLERY_EXAMPLES.TREEMAP_WITH_COLOR_RANGE_EXAMPLE.options,
                series: [
                    {
                        type: 'treemap',
                        labelKey: 'name',
                        secondaryLabelKey: 'change',
                        sizeName: 'Valuation',
                        sizeKey: 'valuation',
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

        it('should render treemap series with a mix of gradient and string fills', async () => {
            const options = {
                ...GALLERY_EXAMPLES.TREEMAP_WITH_COLOR_RANGE_EXAMPLE.options,
                series: [
                    {
                        type: 'treemap',
                        labelKey: 'name',
                        secondaryLabelKey: 'change',
                        sizeName: 'Valuation',
                        sizeKey: 'valuation',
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

    describe('group.fills', () => {
        // Three group depths: depth 0 (A/B), depth 1 (A1/B1), depth 2 (A1a/B1a), leaves below.
        const DEEP_DATA = ['A', 'B'].map((root) => ({
            name: root,
            children: [
                {
                    name: `${root}1`,
                    children: [
                        {
                            name: `${root}1a`,
                            children: [
                                { name: `${root}1a-x`, size: 3 },
                                { name: `${root}1a-y`, size: 2 },
                            ],
                        },
                    ],
                },
            ],
        }));

        // Two group depths: depth 0 (C/D), depth 1 (C1/D1), leaves below.
        const SHALLOW_DATA = ['C', 'D'].map((root) => ({
            name: root,
            children: [
                {
                    name: `${root}1`,
                    children: [
                        { name: `${root}1-x`, size: 3 },
                        { name: `${root}1-y`, size: 2 },
                    ],
                },
            ],
        }));

        const treemapOptions = (data: any[], series: any = {}): AgChartOptions =>
            ({
                data,
                series: [{ type: 'treemap', labelKey: 'name', sizeKey: 'size', ...series }],
                animation: { enabled: false },
            }) as AgChartOptions;

        const renderSeries = async (data: any[], series: any = {}) => {
            chart = deproxy(await createEnterpriseChart(treemapOptions(data, series)));
        };

        /** Resolved rect styles keyed by the datum's `name` — covers groups and leaves alike. */
        const stylesByName = (): Record<string, { fill?: unknown; stroke?: unknown }> => {
            const styles: Record<string, { fill?: unknown; stroke?: unknown }> = {};
            for (const rect of getSeriesSelectionNodes<Rect<any>>(chart, 'datumSelection')) {
                const name = rect.datum?.datum?.name;
                if (name != null) {
                    styles[name] = { fill: rect.fill, stroke: rect.stroke };
                }
            }
            return styles;
        };

        const fillOf = (name: string) => stylesByName()[name]?.fill;

        it('defaults the group palette to the theme hierarchy colours', async () => {
            await renderSeries(DEEP_DATA);
            const styles = stylesByName();

            const depthFills = ['A', 'A1', 'A1a'].map((name) => styles[name].fill);
            expect(depthFills.every((fill) => fill != null)).toBe(true);
            expect(new Set(depthFills).size).toBe(depthFills.length);
        });

        it('cycles the group palette by hierarchy depth', async () => {
            await renderSeries(DEEP_DATA, { group: { fills: ['#ff0000', '#00ff00'] } });
            const styles = stylesByName();

            for (const root of ['A', 'B']) {
                expect(styles[root].fill).toBe('#ff0000'); // depth 0
                expect(styles[`${root}1`].fill).toBe('#00ff00'); // depth 1
                expect(styles[`${root}1a`].fill).toBe('#ff0000'); // depth 2, wrapped
            }
        });

        it('uses only as many colours as the hierarchy is deep', async () => {
            const fills = ['#ff0000', '#00ff00', '#0000ff', '#ffff00'];
            await renderSeries(SHALLOW_DATA, { group: { fills } });
            const styles = stylesByName();

            expect(styles.C.fill).toBe('#ff0000');
            expect(styles.C1.fill).toBe('#00ff00');
            expect(styles.D.fill).toBe('#ff0000');
            expect(styles.D1.fill).toBe('#00ff00');

            const rendered = Object.values(styles).map(({ fill }) => fill);
            expect(rendered).not.toContain('#0000ff');
            expect(rendered).not.toContain('#ffff00');
        });

        it('leaves tile fills unaffected', async () => {
            await renderSeries(DEEP_DATA);
            const leafNames = ['A1a-x', 'A1a-y', 'B1a-x', 'B1a-y'];
            const before = leafNames.map((name) => fillOf(name));
            chart.destroy();

            await renderSeries(DEEP_DATA, { group: { fills: ['#ff0000', '#00ff00'] } });
            const after = leafNames.map((name) => fillOf(name));

            expect(before.every((fill) => fill != null)).toBe(true);
            expect(after).toEqual(before);
        });

        it('gives an explicit group.fill priority over group.fills', async () => {
            await renderSeries(DEEP_DATA, {
                group: { fill: '#0000ff', fills: ['#ff0000', '#00ff00'] },
            });
            const styles = stylesByName();

            for (const name of ['A', 'A1', 'A1a', 'B', 'B1', 'B1a']) {
                expect(styles[name].fill).toBe('#0000ff');
            }
        });

        it('does not rotate group strokes', async () => {
            const groupNames = ['A', 'A1', 'A1a', 'B', 'B1', 'B1a'];
            await renderSeries(DEEP_DATA);
            const before = groupNames.map((name) => stylesByName()[name].stroke);
            chart.destroy();

            await renderSeries(DEEP_DATA, { group: { fills: ['#ff0000', '#00ff00'] } });
            const after = groupNames.map((name) => stylesByName()[name].stroke);

            // Depths must resolve distinct strokes, or a rotated index would collapse depth 2 onto depth 0.
            expect(before.every((stroke) => stroke != null)).toBe(true);
            expect(new Set(before).size).toBeGreaterThan(1);
            expect(after).toEqual(before);
        });

        it('re-resolves group fills on a runtime update', async () => {
            const proxy = await createEnterpriseChart(
                treemapOptions(DEEP_DATA, { group: { fills: ['#ff0000', '#00ff00'] } })
            );
            chart = deproxy(proxy);
            expect(fillOf('A')).toBe('#ff0000');

            await proxy.update(
                prepareEnterpriseTestOptions(treemapOptions(DEEP_DATA, { group: { fills: ['#123456', '#654321'] } }))
            );
            await waitForChartStability(chart);

            const styles = stylesByName();
            expect(styles.A.fill).toBe('#123456');
            expect(styles.A1.fill).toBe('#654321');
            expect(styles['A1a'].fill).toBe('#123456');
        });

        it('accepts non-string colour values', async () => {
            // A validator rejecting the gradient object would emit a warning, which setupMockConsole() fails on.
            await renderSeries(DEEP_DATA, {
                group: {
                    fills: [{ type: 'gradient', colorStops: [{ color: 'green' }, { color: 'white' }] }, '#00ff00'],
                },
            });

            expect(fillOf('A1')).toBe('#00ff00');
        });

        it('should render treemap series with group fills', async () => {
            chart = await createEnterpriseChart(
                treemapOptions(DEEP_DATA, { group: { fills: ['#ff0000', '#00ff00'] } })
            );
            await compare();
        });

        it('indexes tile strokes by the strokes array length, not the fills array length', async () => {
            const strokes = ['#111111', '#222222'];
            const data = ['E', 'F', 'G', 'H'].map((root) => ({
                name: root,
                children: [{ name: `${root}-x`, size: 3 }],
            }));
            await renderSeries(data, {
                fills: ['#ff0000', '#00ff00', '#0000ff', '#ffff00'],
                strokes,
                tile: { strokeWidth: 2 },
            });
            const styles = stylesByName();

            // strokes is shorter than fills, so a wrong-array index wrap would resolve `undefined` here.
            for (const [rootIndex, root] of ['E', 'F', 'G', 'H'].entries()) {
                expect(styles[`${root}-x`].stroke).toBe(strokes[rootIndex % strokes.length]);
            }
        });
    });

    describe('colorScale', () => {
        const TREEMAP_BASE = {
            ...GALLERY_EXAMPLES.TREEMAP_WITH_COLOR_RANGE_EXAMPLE.options,
            animation: { enabled: false },
        };

        it('should render with continuous colorScale', async () => {
            const options: AgChartOptions = {
                ...TREEMAP_BASE,
                series: [
                    {
                        type: 'treemap',
                        labelKey: 'name',
                        sizeKey: 'valuation',
                        colorKey: 'change',
                        colorScale: {
                            fills: [{ color: 'blue' }, { color: 'yellow' }, { color: 'red' }],
                        },
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render with discrete colorScale', async () => {
            const options: AgChartOptions = {
                ...TREEMAP_BASE,
                series: [
                    {
                        type: 'treemap',
                        labelKey: 'name',
                        sizeKey: 'valuation',
                        colorKey: 'change',
                        colorScale: {
                            fills: [{ color: 'blue' }, { color: 'yellow' }, { color: 'red' }],
                            mode: 'discrete' as const,
                        },
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render with explicit domain colorScale', async () => {
            const options: AgChartOptions = {
                ...TREEMAP_BASE,
                series: [
                    {
                        type: 'treemap',
                        labelKey: 'name',
                        sizeKey: 'valuation',
                        colorKey: 'change',
                        colorScale: {
                            fills: [{ color: 'green' }, { color: 'white' }, { color: 'purple' }],
                            domain: [-10, 10] as [number, number],
                        },
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should fill missing colorValue with colorScale.missingDataFill', async () => {
            const data = [
                { name: 'A', valuation: 100, change: 3 },
                { name: 'B', valuation: 80, change: null },
                { name: 'C', valuation: 60 },
                { name: 'D', valuation: 40, change: -4 },
            ];
            const options: AgChartOptions = {
                ...TREEMAP_BASE,
                data,
                series: [
                    {
                        type: 'treemap',
                        labelKey: 'name',
                        sizeKey: 'valuation',
                        colorKey: 'change',
                        colorScale: {
                            fills: [{ color: 'red' }, { color: 'yellow' }, { color: 'green' }],
                            missingDataFill: '#cccccc',
                        },
                    },
                ],
            };

            chart = deproxy(await createEnterpriseChart(options));
            await compare();

            assertTooltipPresentForAll(
                { getTooltipContent: (index: number) => getSeriesAt(chart).getTooltipContent(index, undefined) },
                data,
                (d) => d.change == null,
                (i) => i
            );
        });

        it('should render with discrete named stops colorScale', async () => {
            const options: AgChartOptions = {
                ...TREEMAP_BASE,
                series: [
                    {
                        type: 'treemap',
                        labelKey: 'name',
                        sizeKey: 'valuation',
                        colorKey: 'change',
                        colorScale: {
                            fills: [
                                { color: 'red', stop: -2, name: 'Loss' },
                                { color: 'yellow', stop: 2, name: 'Flat' },
                                { color: 'green', name: 'Gain' },
                            ],
                            mode: 'discrete' as const,
                        },
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });
    });

    describe('legend', () => {
        const TREEMAP_LEGEND_BASE = {
            ...GALLERY_EXAMPLES.TREEMAP_WITH_COLOR_RANGE_EXAMPLE.options,
            animation: { enabled: false },
        };

        it('should render gradient legend with continuous colorScale', async () => {
            const options: AgChartOptions = {
                ...TREEMAP_LEGEND_BASE,
                series: [
                    {
                        type: 'treemap',
                        labelKey: 'name',
                        sizeKey: 'valuation',
                        colorKey: 'change',
                        colorScale: {
                            fills: [{ color: 'blue' }, { color: 'yellow' }, { color: 'red' }],
                        },
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render category legend with discrete colorScale', async () => {
            const options: AgChartOptions = {
                ...TREEMAP_LEGEND_BASE,
                series: [
                    {
                        type: 'treemap',
                        labelKey: 'name',
                        sizeKey: 'valuation',
                        colorKey: 'change',
                        colorScale: {
                            fills: [{ color: 'blue' }, { color: 'yellow' }, { color: 'red' }],
                            mode: 'discrete' as const,
                        },
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render category legend with named discrete stops', async () => {
            const options: AgChartOptions = {
                ...TREEMAP_LEGEND_BASE,
                series: [
                    {
                        type: 'treemap',
                        labelKey: 'name',
                        sizeKey: 'valuation',
                        colorKey: 'change',
                        colorScale: {
                            fills: [
                                { color: 'red', stop: -2, name: 'Loss' },
                                { color: 'yellow', stop: 2, name: 'Flat' },
                                { color: 'green', name: 'Gain' },
                            ],
                            mode: 'discrete' as const,
                        },
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render gradient legend with continuous named stops', async () => {
            const options: AgChartOptions = {
                ...TREEMAP_LEGEND_BASE,
                series: [
                    {
                        type: 'treemap',
                        labelKey: 'name',
                        sizeKey: 'valuation',
                        colorKey: 'change',
                        colorScale: {
                            fills: [
                                { color: 'red', stop: -2, name: 'Loss' },
                                { color: 'yellow', stop: 2, name: 'Flat' },
                                { color: 'green', name: 'Gain' },
                            ],
                        },
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });
    });

    const boxedLabelOptions = (): AgChartOptions => ({
        ...GALLERY_EXAMPLES.TREEMAP_WITH_COLOR_RANGE_EXAMPLE.options,
        series: [
            {
                type: 'treemap',
                labelKey: 'name',
                secondaryLabelKey: 'change',
                sizeName: 'Valuation',
                sizeKey: 'valuation',
                group: {
                    label: {
                        fontSize: 18,
                        spacing: 2,
                        fill: 'pink',
                        border: { stroke: 'black', strokeWidth: 1 },
                    },
                },
                tile: {
                    label: {
                        fontSize: 24,
                        minimumFontSize: 9,
                        spacing: 8,
                        fill: 'pink',
                        border: { stroke: 'black', strokeWidth: 1 },
                        // Lets each box's padding and border overhang its tile rather than crowd out the text.
                        collision: { threshold: -10 },
                    },
                    secondaryLabel: {
                        formatter: (params) => `£${params.value.toFixed(1)}bn`,
                        fill: 'lime',
                        color: 'blue',
                        border: { stroke: 'olive', strokeWidth: 3 },
                    },
                },
            },
        ],
    });

    it('AG-8290 label boxing', async () => {
        chart = await createEnterpriseChart(boxedLabelOptions());
        await compare();
    });

    describe('boxed labels', () => {
        // A text's bbox carries its box padding; half of each border's stroke falls outside it.
        const drawnLabels = () =>
            getSeriesLabelTexts(chart)
                .filter((text) => text.visible && (text.text ?? '') !== '')
                .map((text) => {
                    const node = text.closestDatum() as HierarchyNode;
                    const isGroup = node.children.length > 0;
                    const halfStroke = text.tag === 1 ? 1.5 : 0.5;
                    // The tile labels' collision threshold of -10 tolerates that much overlap.
                    const tolerance = isGroup ? 0 : 10;
                    return {
                        text: toPlainText(text.text),
                        node,
                        isGroup,
                        box: text.getBBox().clone().grow(halfStroke),
                        tolerance,
                    };
                });
        const EPSILON = 1e-6;

        it('keeps each boxed group label within its group and above its tiles', async () => {
            chart = deproxy(await createEnterpriseChart(boxedLabelOptions()));
            const groupLabels = drawnLabels().filter(({ isGroup }) => isGroup);
            expect(groupLabels.length).toBeGreaterThan(0);
            const strays = groupLabels.filter(({ node, box }) => {
                const { bbox, padding } = getTreemapNodeLayout(node);
                return (
                    box.x < bbox!.x - EPSILON ||
                    box.y < bbox!.y - EPSILON ||
                    box.x + box.width > bbox!.x + bbox!.width + EPSILON ||
                    box.y + box.height > bbox!.y + padding!.top + EPSILON
                );
            });
            expect(strays.map(({ text }) => text)).toEqual([]);
        });

        it('keeps boxed labels from overlapping one another past their collision threshold', async () => {
            chart = deproxy(await createEnterpriseChart(boxedLabelOptions()));
            const labels = drawnLabels();
            const overlaps: string[] = [];
            for (const [i, a] of labels.entries()) {
                for (const b of labels.slice(i + 1)) {
                    const tolerance = Math.max(a.tolerance, b.tolerance) + EPSILON;
                    const overlapX =
                        Math.min(a.box.x + a.box.width, b.box.x + b.box.width) - Math.max(a.box.x, b.box.x);
                    const overlapY =
                        Math.min(a.box.y + a.box.height, b.box.y + b.box.height) - Math.max(a.box.y, b.box.y);
                    if (overlapX > tolerance && overlapY > tolerance) overlaps.push(`${a.text} / ${b.text}`);
                }
            }
            expect(overlaps).toEqual([]);
        });
    });

    describe('shadow', () => {
        const shadow = { enabled: true, fill: 'rgba(0, 0, 0, 0.7)', xOffset: 8, yOffset: 8, blur: 8 };
        const data = HIERARCHY_SHADOW_DATA;
        const shadowOptions = (parts: { group?: typeof shadow; tile?: typeof shadow } = {}): AgChartOptions => ({
            data,
            series: [
                {
                    type: 'treemap',
                    labelKey: 'name',
                    sizeKey: 'size',
                    fills: ['#c3dafe', '#fbd38d'],
                    group: { shadow: parts.group, gap: 12, padding: 10 },
                    tile: { shadow: parts.tile },
                },
            ],
            legend: { enabled: false },
            animation: { enabled: false },
        });
        const renderRects = async (options: AgChartOptions) => {
            chart = deproxy(await createEnterpriseChart(options));
            const rects: { isLeaf: boolean; rect: Rect }[] = [];
            for (const rect of getSeriesSelectionNodes<Rect<HierarchyNode>>(chart, 'datumSelection')) {
                // The synthetic root node has a rect that is never shown.
                if (rect.visible) rects.push({ isLeaf: rect.datum!.children.length === 0, rect });
            }
            return { rects, leaves: rects.filter((r) => r.isLeaf), groups: rects.filter((r) => !r.isLeaf) };
        };

        it('defaults to disabled group and tile shadows', async () => {
            await renderRects(shadowOptions());

            const { group, tile } = getSeriesOptions<{ group: { shadow: unknown }; tile: { shadow: unknown } }>(chart);
            expect(group.shadow).toEqual(DEFAULT_DISABLED_SHADOW);
            expect(tile.shadow).toEqual(DEFAULT_DISABLED_SHADOW);
        });

        it('shadows nothing when no shadow is set', async () => {
            const { rects, leaves, groups } = await renderRects(shadowOptions());

            expect(leaves).toHaveLength(4);
            expect(groups).toHaveLength(3);
            expect(rects.filter(({ rect }) => rect.fillShadow?.enabled)).toEqual([]);
        });

        it('shadows only the groups when only group.shadow is enabled', async () => {
            const { leaves, groups } = await renderRects(shadowOptions({ group: shadow }));

            expect(groups).toHaveLength(3);
            for (const { rect } of groups) {
                expect(rect.fillShadow).toMatchObject(shadow);
            }
            expect(leaves.filter(({ rect }) => rect.fillShadow?.enabled)).toEqual([]);
        });

        it('shadows only the tiles when only tile.shadow is enabled', async () => {
            const { leaves, groups } = await renderRects(shadowOptions({ tile: shadow }));

            expect(leaves).toHaveLength(4);
            for (const { rect } of leaves) {
                // The tile rect is clipped to the tile's own bbox, yet still casts its shadow.
                expect(rect.clipBBox).toBeDefined();
                expect(rect.fillShadow).toMatchObject(shadow);
            }
            expect(groups.filter(({ rect }) => rect.fillShadow?.enabled)).toEqual([]);
        });

        it('renders with group.shadow enabled', async () => {
            await renderRects(shadowOptions({ group: shadow }));
            await compare();
        });

        it('renders with tile.shadow enabled', async () => {
            await renderRects(shadowOptions({ tile: shadow }));
            await compare();
        });

        it('renders with group.shadow and tile.shadow enabled', async () => {
            await renderRects(shadowOptions({ group: shadow, tile: shadow }));
            await compare();
        });

        it('casts the tile shadow as with no styler where the itemStyler spreads the shadow it was given', async () => {
            // The theme's fill and fillOpacity, so that no fillOpacity is set by the user.
            const themeShadow = { enabled: true, xOffset: 8, yOffset: 8, blur: 8 };
            const castOf = async (itemStyler?: (params: { shadow?: object }) => object) => {
                const options = shadowOptions({ tile: themeShadow as typeof shadow });
                (options.series![0] as { itemStyler?: unknown }).itemStyler = itemStyler;
                const { leaves } = await renderRects(options);
                chart.destroy();
                return leaves.map(({ rect }) => rect.fillShadow);
            };

            const unstyled = await castOf();
            const spread = await castOf(({ shadow: given }) => ({ shadow: { ...given } }));

            expect(unstyled.length).toBeGreaterThan(0);
            // An unset flag casts as a flag of false, which is what a styler's merge writes.
            expect(unstyled.every((cast) => cast?._fillOpacitySet !== true)).toBe(true);
            expect(spread.every((cast) => cast?._fillOpacitySet !== true)).toBe(true);
            expect(spread).toMatchObject(unstyled);
        });
    });

    describe('item styler', () => {
        const styledRects = async (itemStyler: () => object) => {
            chart = deproxy(
                await createEnterpriseChart({
                    data: [
                        {
                            name: 'A',
                            children: [
                                { name: 'a1', size: 1 },
                                { name: 'a2', size: 2 },
                            ],
                        },
                        { name: 'B', children: [{ name: 'b1', size: 3 }] },
                    ],
                    series: [{ type: 'treemap', labelKey: 'name', sizeKey: 'size', itemStyler }],
                    animation: { enabled: false },
                })
            );
            return getSeriesSelectionNodes<Rect<HierarchyNode>>(chart, 'datumSelection').filter((rect) => rect.visible);
        };

        it('a returned stroke takes the strokeWidth its part derives for a stroke', async () => {
            const rects = await styledRects(() => ({ stroke: 'red' }));

            expect(rects.map((rect) => [rect.datum?.datum?.name, rect.stroke, rect.strokeWidth])).toEqual([
                ['A', 'red', 1],
                ['a1', 'red', 2],
                ['a2', 'red', 2],
                ['B', 'red', 1],
                ['b1', 'red', 2],
            ]);
        });
    });

    describe('AG-15448', () => {
        const DATA1 = [
            { type: 'Electronics', category: 'Phones', product: 'iPhone', value: 100, status: 1 },
            { type: 'Electronics', category: 'Phones', product: 'Samsung', value: 80, status: 1 },
            { type: 'Electronics', category: 'Laptops', product: 'MacBook', value: 150, status: 1 },
            { type: 'Electronics', category: 'Laptops', product: 'Dell', value: 120, status: 2 },
            { type: 'Furniture', category: 'Chairs', product: 'Office Chair', value: 70, status: 2 }, // This overlaps with the DATA2 dataset and can render in the wrong color.
            { type: 'Furniture', category: 'Tables', product: 'Desk', value: 90, status: 1 },
        ];

        const DATA2 = [
            { type: 'Furniture', category: 'Chairs', product: 'Office Chair (green)', value: 70, status: 2 },
            { type: 'Furniture', category: 'Chairs', product: 'Gaming Chair (green)', value: 60, status: 2 },
            { type: 'Appliances', category: 'Kitchen', product: 'Microwave (orange)', value: 50, status: 1 },
        ];

        const EXAMPLE_OPTIONS: AgChartOptions = {
            context: { colors: { 1: 'orange', 2: 'green' } },
            data: DATA1,
            series: [
                {
                    type: 'treemap',
                    labelKey: 'product',
                    sizeKey: 'value',
                    itemStyler: ({ datum, context }: any) => ({
                        fill: context?.colors[datum.status] ?? 'none',
                    }),
                },
            ],
        };

        it('should render updated data in the itemStyler specified colors', async () => {
            const options = { ...EXAMPLE_OPTIONS };

            chart = await createEnterpriseChart(options);
            await chart.updateDelta({ data: DATA2 });
            await compare();
        });
    });

    describe('AG-17130 tooltip after options-replacement update', () => {
        const fullData = [
            { value: 14.35, displayName: 'Jan.10' },
            { value: 14.36, displayName: 'Feb.10' },
            { value: 14.37, displayName: 'Mar.10' },
            { value: 14.34, displayName: 'Apr.10' },
            { value: 9_294_717_981.55, displayName: 'Jan.14' },
            { value: 145_293_355.65, displayName: 'Mar.14' },
        ];
        const filteredData = fullData.filter((d) => d.displayName.includes('.10'));

        const buildOptions = (data: typeof fullData): AgChartOptions => ({
            data,
            series: [{ type: 'treemap', labelKey: 'displayName', sizeKey: 'value', childrenKey: 'children' }],
            animation: { enabled: false },
        });

        it('shows the new top-left tile on hover after replacing options', async () => {
            const proxy = await createEnterpriseChart(buildOptions(filteredData));
            chart = deproxy(proxy);

            await proxy.update(prepareEnterpriseTestOptions(buildOptions(fullData)));
            await waitForChartStability(chart);

            // Jan.14 dwarfs every other datum, so the new layout places it top-left, overlapping Mar.10's old position.
            const { x, y } = getSeriesRect(chart);
            await hoverAction(x + 30, y + 30)(chart);
            await waitForChartStability(chart);

            const tooltip = document.querySelector('.ag-charts-tooltip');
            expect(tooltip?.textContent).toContain('Jan.14');
            expect(tooltip?.textContent).not.toContain('Mar.10');
        });
    });

    describe('bigint values (AG-16608)', () => {
        it('renders out-of-safe-range bigint tile sizes proportionally', async () => {
            // Sizes beyond Number.MAX_SAFE_INTEGER must drive tile area, not collapse to equal tiles.
            const options: AgChartOptions = {
                data: [
                    {
                        name: 'root',
                        children: [
                            { name: 'A', size: BIG },
                            { name: 'B', size: BIG * 2n },
                            { name: 'C', size: BIG * 3n },
                        ],
                    },
                ],
                series: [{ type: 'treemap', labelKey: 'name', sizeKey: 'size', colorKey: undefined }],
                animation: { enabled: false },
            };

            chart = await createEnterpriseChart(options);
            await compare();
            expectWarningsCalls().toMatchInlineSnapshot(`[]`);
        });
    });

    describe('AG-17926 zero-area tiles do not consume layout space', () => {
        // Bespoke: the size is set after preparation.
        // One large group dwarfs many small groups so each small group's box shrinks below its own
        // padding and can lay out no child — the content-less group tile this suite must not render.
        const skewedGroups = () => {
            const groups: any[] = [{ name: 'Big', children: [{ name: 'b', size: 100000 }] }];
            for (let i = 0; i < 120; i++) {
                groups.push({ name: `S${i}`, children: [{ name: 'c', size: 1 }] });
            }
            return groups;
        };
        const treemapAt = (width: number, height: number): AgChartOptions => {
            const options = prepareEnterpriseTestOptions({
                data: skewedGroups(),
                series: [{ type: 'treemap', labelKey: 'name', sizeKey: 'size' }],
                animation: { enabled: false },
            } as AgChartOptions);
            options.width = width;
            options.height = height;
            return options;
        };
        // Reference layout: the survivor's expected bbox once the small groups are absent entirely.
        const bigOnlyAt = (width: number, height: number): AgChartOptions => {
            const options = prepareEnterpriseTestOptions({
                data: [{ name: 'Big', children: [{ name: 'b', size: 100000 }] }],
                series: [{ type: 'treemap', labelKey: 'name', sizeKey: 'size' }],
                animation: { enabled: false },
            } as AgChartOptions);
            options.width = width;
            options.height = height;
            return options;
        };

        // A laid-out group with no laid-out child renders only its own padding — every rendered group must contain a rendered child.
        const contentlessGroups = (): string[] => {
            return treemapNodes(chart)
                .filter((node) => {
                    const isRenderedGroup =
                        node.datum != null && node.children.length > 0 && getTreemapNodeLayout(node).bbox != null;
                    return (
                        isRenderedGroup &&
                        !node.children.some((child: HierarchyNode) => getTreemapNodeLayout(child).bbox != null)
                    );
                })
                .map((node) => node.datum!.name);
        };
        const renderedTileCount = (): number =>
            getSeriesSelectionNodes(chart, 'datumSelection').filter((rect) => rect.visible).length;
        const leafBbox = (chartInstance: ChartOrProxy<any>, name: string): BBox | undefined => {
            const leaf = treemapNodes(chartInstance).findLast(
                (node) => node.children.length === 0 && node.datum?.name === name
            );
            return leaf && getTreemapNodeLayout(leaf).bbox;
        };

        it('renders no content-less group tiles at large scale', async () => {
            const proxy = AgCharts.create(treemapAt(1600, 1200));
            chart = deproxy(proxy);
            await waitForChartStability(chart);

            expect(renderedTileCount()).toBeGreaterThan(0);
            expect(contentlessGroups()).toEqual([]);
        });

        it('renders no content-less group tiles after the container grows', async () => {
            const proxy = AgCharts.create(treemapAt(200, 150));
            chart = deproxy(proxy);
            await waitForChartStability(chart);

            await proxy.update(treemapAt(1600, 1200));
            await waitForChartStability(chart);

            expect(renderedTileCount()).toBeGreaterThan(0);
            expect(contentlessGroups()).toEqual([]);
        });

        it('reclaims the space of collapsing groups for their surviving siblings', async () => {
            const proxy = AgCharts.create(treemapAt(1600, 1200));
            chart = deproxy(proxy);
            await waitForChartStability(chart);
            const withSmalls = leafBbox(chart, 'b');

            const referenceProxy = AgCharts.create(bigOnlyAt(1600, 1200));
            const reference = deproxy(referenceProxy);
            await waitForChartStability(reference);
            const withoutSmalls = leafBbox(reference, 'b');
            referenceProxy.destroy();

            expect(withSmalls).toBeDefined();
            expect(withoutSmalls).toBeDefined();

            // Reserving-but-hiding the collapsed groups' slice (rather than reclaiming it) shrinks the survivor by ~1.4px.
            const tol = 0.5;
            expect(Math.abs(withSmalls!.x - withoutSmalls!.x)).toBeLessThan(tol);
            expect(Math.abs(withSmalls!.y - withoutSmalls!.y)).toBeLessThan(tol);
            expect(Math.abs(withSmalls!.width - withoutSmalls!.width)).toBeLessThan(tol);
            expect(Math.abs(withSmalls!.height - withoutSmalls!.height)).toBeLessThan(tol);
        });

        // Shrinking past the point groups collapse must not leave descendant tiles at their stale, larger-layout positions.
        const nestedGroups = () =>
            Array.from({ length: 6 }, (_, g) => ({
                name: `G${g}`,
                children: Array.from({ length: 4 }, (_child, c) => ({ name: `G${g}-${c}`, size: c + 1 })),
            }));
        const nestedAt = (width: number, height: number): AgChartOptions => {
            const options = prepareEnterpriseTestOptions({
                data: nestedGroups(),
                series: [{ type: 'treemap', labelKey: 'name', sizeKey: 'size' }],
                animation: { enabled: false },
            } as AgChartOptions);
            options.width = width;
            options.height = height;
            return options;
        };
        const tilesOutsideSeriesRect = (rect: { width: number; height: number }): number => {
            const tol = 1;
            return treemapLayouts(chart).filter(
                ({ bbox }) =>
                    bbox != null &&
                    (bbox.x < -tol ||
                        bbox.y < -tol ||
                        bbox.x + bbox.width > rect.width + tol ||
                        bbox.y + bbox.height > rect.height + tol)
            ).length;
        };

        it('leaves no stale tiles outside the series rect after the container shrinks', async () => {
            const proxy = AgCharts.create(nestedAt(1200, 900));
            chart = deproxy(proxy);
            await waitForChartStability(chart);

            await proxy.update(nestedAt(48, 36));
            await waitForChartStability(chart);

            expect(tilesOutsideSeriesRect(getSeriesRect(chart))).toBe(0);
            expect(contentlessGroups()).toEqual([]);
        });
    });

    // Models the org-chart reset()/randomise() actions (deep-shuffle + re-render); the treemap does not
    // animate these, so tiles must snap straight to their laid-out geometry on the first frame.
    describe('animation -test page actions', () => {
        const frames = spyOnAnimationFrames();

        type OrgNode = { title: string; total?: number; children?: OrgNode[] };

        // `reversed` deep-reverses child order at every level: a deterministic stand-in for randomise() that keeps the tree shape.
        const ORG_DATA: OrgNode[] = [
            {
                title: 'A',
                children: [
                    {
                        title: 'A1',
                        total: 5,
                        children: [
                            { title: 'A1a', total: 3 },
                            { title: 'A1b', total: 2 },
                        ],
                    },
                    { title: 'A2', total: 4 },
                ],
            },
            {
                title: 'B',
                children: [
                    { title: 'B1', total: 6 },
                    { title: 'B2', total: 2 },
                    { title: 'B3', total: 1 },
                ],
            },
        ];
        const reversed = (nodes: OrgNode[]): OrgNode[] =>
            [...nodes].reverse().map((n) => ({ ...n, children: n.children ? reversed(n.children) : undefined }));

        const treemapOptions = (data: OrgNode[] = ORG_DATA): AgChartOptions =>
            ({
                data,
                series: [{ type: 'treemap', labelKey: 'title', sizeKey: 'total' }],
                animation: { enabled: true },
            }) as AgChartOptions;

        const RECT = /^series\[0\]\/rect\[/;
        const rectEntries = (sample: SceneGeometrySample) => [...sample].filter(([key]) => RECT.test(key));
        const laidOutTiles = (sample: SceneGeometrySample) =>
            rectEntries(sample).filter(([, r]) => r.visible !== 0 && r.width > 10 && r.height > 10);

        // A treemap is a laminar family of tiles: any two are either disjoint or one fully contains the other, never a partial overlap.
        const tol = 1.5;
        const encloses = (outer: Record<string, number>, inner: Record<string, number>) =>
            outer.x - tol <= inner.x &&
            outer.y - tol <= inner.y &&
            inner.x + inner.width <= outer.x + outer.width + tol &&
            inner.y + inner.height <= outer.y + outer.height + tol;
        const overlaps = (a: Record<string, number>, b: Record<string, number>) => {
            const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
            const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
            return w > tol && h > tol;
        };
        const tilesAreLaminar: SceneFrameInvariant = {
            name: 'tiles are disjoint or fully nested (no partial overlap)',
            check: (frame) => {
                const rects = laidOutTiles(frame).map(([, r]) => r);
                for (let i = 0; i < rects.length; i++) {
                    for (let j = i + 1; j < rects.length; j++) {
                        const a = rects[i];
                        const b = rects[j];
                        if (!overlaps(a, b)) continue;
                        if (encloses(a, b) || encloses(b, a)) continue;
                        return `tiles partially overlap: [${a.x.toFixed(0)},${a.y.toFixed(0)},${a.width.toFixed(0)}x${a.height.toFixed(0)}] and [${b.x.toFixed(0)},${b.y.toFixed(0)},${b.width.toFixed(0)}x${b.height.toFixed(0)}]`;
                    }
                }
                return undefined;
            },
        };

        const layoutChanges = (before: SceneGeometrySample, after: SceneGeometrySample): number =>
            rectEntries(before).filter(([key, b]) => {
                const a = after.get(key);
                return (
                    a != null && (Math.abs(a.x - b.x) > 1 || Math.abs(a.y - b.y) > 1 || Math.abs(a.width - b.width) > 1)
                );
            }).length;

        // Reshuffle snaps at frame 0, so use captureSnap rather than captureUpdate's before-anchored flow.
        const captureReshuffle = async (create: AgChartOptions, next: AgChartOptions) => {
            const proxy = await createEnterpriseChart(create);
            chart = deproxy(proxy);
            return frames.captureSnap(proxy, createSceneGeometrySampler(proxy), () =>
                proxy.update(prepareEnterpriseTestOptions(next))
            );
        };

        it('standalone: initial load snaps the full tile layout with no reveal animation', async () => {
            const proxy = await createEnterpriseChart(treemapOptions());
            chart = deproxy(proxy);
            const sample = createSceneGeometrySampler(proxy);
            const trajectory = await frames.captureAnimationFrames(proxy, sample);
            await frames.runToEnd(proxy);

            expect(
                trajectory.phaseIntervals.every((interval) => interval.length === 0),
                'no animation phase ran'
            ).toBe(true);
            expectNoAnimation(trajectory);
            expectSceneTrajectory(trajectory, {}, { frameInvariants: [tilesAreLaminar] });

            // Guards against a vacuous pass on a blank scene: frame 0 must already carry a fully laid-out treemap.
            expect(laidOutTiles(trajectory[0]).length, 'laid-out tiles at frame 0').toBeGreaterThanOrEqual(8);
        });

        it('reshuffle: tiles snap to the new layout with no per-tile tween', async () => {
            const { before, trajectory, after } = await captureReshuffle(
                treemapOptions(),
                treemapOptions(reversed(ORG_DATA))
            );
            expect(laidOutTiles(before).length).toBeGreaterThanOrEqual(8);
            expect(laidOutTiles(after).length).toBeGreaterThanOrEqual(8);

            expect(
                trajectory.phaseIntervals.every((interval) => interval.length === 0),
                'no animation phase ran'
            ).toBe(true);
            expectNoAnimation(trajectory);
            expectSceneTrajectory(trajectory, {}, { frameInvariants: [tilesAreLaminar] });

            // Guards against a vacuous pass: confirms the reshuffle actually re-laid the tiles.
            expectSceneSamplesMatch(trajectory[0], after);
            expect(layoutChanges(before, after), 'tiles whose position/size moved').toBeGreaterThan(4);
        });

        // After a reshuffle rebuilds the tile tree, highlighting a node from the new tree must bind to that node's live tile, not a stale recycled rect.
        const withHighlight = (data: OrgNode[]): AgChartOptions =>
            ({
                data,
                series: [
                    {
                        type: 'treemap',
                        labelKey: 'title',
                        sizeKey: 'total',
                        tile: { highlight: { highlightedItem: { fill: 'lime' } } },
                    },
                ],
                animation: { enabled: true },
            }) as AgChartOptions;
        const findTileNode = (title: string): HierarchyNode | undefined =>
            treemapNodes(chart).find((node) => node.datum?.title === title);
        // The highlighted and drawn tiles of the chart under test.
        const highlightTile = () => getSeriesSelectionNodes<Rect<HierarchyNode>>(chart, 'highlightSelection')[0];
        const baseTileFor = (node: HierarchyNode) =>
            getSeriesSelectionNodes<Rect<HierarchyNode>>(chart, 'datumSelection').find((rect) => rect.datum === node);

        it('highlight through reshuffle: re-highlighting resolves the pointed node, not a stale tile', async () => {
            const proxy = await createEnterpriseChart(withHighlight(ORG_DATA));
            chart = deproxy(proxy);
            const highlightManager = deproxy(chart).ctx.highlightManager;

            highlightManager.updateHighlight(chart.id, findTileNode('A2'));
            await waitForChartStability(chart);
            expect(highlightTile()?.datum?.datum?.title).toBe('A2');

            await proxy.update(prepareEnterpriseTestOptions(withHighlight(reversed(ORG_DATA))));
            await waitForChartStability(chart);

            const b1 = findTileNode('B1');
            highlightManager.updateHighlight(chart.id, b1);
            await waitForChartStability(chart);
            const highlighted = highlightTile();
            expect(highlighted?.datum).toBe(b1);
            expect(highlighted?.fill).toBe('lime');
            const base = baseTileFor(b1!)!;
            expect(highlighted?.x).toBeCloseTo(base.x, 5);
            expect(highlighted?.y).toBeCloseTo(base.y, 5);
            expect(highlighted?.width).toBeCloseTo(base.width, 5);
            expect(highlighted?.height).toBeCloseTo(base.height, 5);

            highlightManager.updateHighlight(chart.id);
            await waitForChartStability(chart);
            expect(getSeriesSelectionNodes(chart, 'highlightSelection')).toHaveLength(0);
        });

        it('sanity: reshuffle endpoints match static renders', async () => {
            // Bespoke: the prepared options are reused by the updates inside `expectAnimatedEndpointsMatchStatic`.
            const before = prepareEnterpriseTestOptions(treemapOptions());
            const proxy = AgCharts.create(before);
            chart = deproxy(proxy);
            await expectAnimatedEndpointsMatchStatic(
                frames,
                () => ctx.snapshot(),
                proxy,
                before,
                prepareEnterpriseTestOptions(treemapOptions(reversed(ORG_DATA)))
            );
        });
    });

    describe('chart accessible name', () => {
        const options: AgChartOptions = {
            data: [{ name: 'Group A', children: [{ name: 'X', value: 5 }] }],
            series: [{ type: 'treemap', labelKey: 'name', sizeKey: 'value' }],
        };

        it.each([
            ['without captions', options, 'hierarchy chart'],
            ['with a title', { ...options, title: { text: 'Budget' } }, 'hierarchy chart, Budget'],
            [
                'with every caption',
                { ...options, title: { text: 'Budget' }, subtitle: { text: 'FY26' }, footnote: { text: 'Draft' } },
                'hierarchy chart, Budget',
            ],
        ])('names a treemap %s', async (_name, chartOptions, expected) => {
            chart = await createEnterpriseChart(chartOptions);

            expect(getChartAriaLabel(chart)).toBe(expected);
        });
    });
});

describeSeriesConformance(ENTERPRISE_SERIES_FIXTURES.treemap, AgCharts);
