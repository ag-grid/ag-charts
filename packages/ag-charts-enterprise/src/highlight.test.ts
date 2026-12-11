import { afterEach, describe, expect, it } from 'vitest';

import { _ModuleSupport } from 'ag-charts-community';
import {
    type Chart,
    IMAGE_SNAPSHOT_DEFAULTS,
    compareImageSnapshot,
    deproxy,
    setupMockCanvas,
    setupMockConsole,
} from 'ag-charts-community-test';

import { getHierarchyRootNode } from './test/seriesAccessors';
import { createEnterpriseChart } from './test/utils';

describe('Enterprise highlight defaults', () => {
    setupMockConsole();

    let chart: Chart;
    const ctx = setupMockCanvas();

    afterEach(() => {
        if (chart != null) {
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    const compare = async () => {
        await compareImageSnapshot(chart, ctx, IMAGE_SNAPSHOT_DEFAULTS);
    };

    type HighlightNodeDatum = _ModuleSupport.HighlightNodeDatum;

    it.each([2, 4])('defaults both modes to single on a polar chart with %i series', async (count) => {
        chart = deproxy(
            await createEnterpriseChart({
                data: [
                    { angle: 'a', radius: 1 },
                    { angle: 'b', radius: 2 },
                    { angle: 'c', radius: 3 },
                ],
                series: Array.from({ length: count }, (_, i) => ({
                    type: 'radar-line' as const,
                    angleKey: 'angle',
                    radiusKey: 'radius',
                    radiusName: `series ${i}`,
                })),
            })
        );

        const { processedOptions } = chart.chartOptions;
        expect(processedOptions.tooltip?.mode).toBe('single');
        expect(processedOptions.highlight?.mode).toBe('single');
    });

    describe('hierarchy series', () => {
        const hierarchyData = [
            {
                name: 'Root A',
                children: [
                    { name: 'A-Tile-1', size: 100, value: 10 },
                    { name: 'A-Tile-2', size: 150, value: 15 },
                    {
                        name: 'A-Group-1',
                        children: [
                            { name: 'A-G1-Tile-1', size: 80, value: 8 },
                            { name: 'A-G1-Tile-2', size: 120, value: 12 },
                        ],
                    },
                ],
            },
            {
                name: 'Root B',
                children: [
                    { name: 'B-Tile-1', size: 200, value: 20 },
                    {
                        name: 'B-Group-1',
                        children: [
                            { name: 'B-G1-Tile-1', size: 90, value: 9 },
                            { name: 'B-G1-Tile-2', size: 110, value: 11 },
                        ],
                    },
                ],
            },
        ];

        const getNodeAtPath = (chartInstance: Chart, path: number[]): HighlightNodeDatum | undefined => {
            let node = getHierarchyRootNode(chartInstance);
            if (!node) return undefined;

            for (const index of path) {
                node = node.children[index];
                if (!node) return undefined;
            }

            return node;
        };

        describe('treemap', () => {
            it('tile highlight - same root branch', async () => {
                chart = deproxy(
                    await createEnterpriseChart({
                        data: hierarchyData,
                        series: [
                            {
                                type: 'treemap',
                                labelKey: 'name',
                                sizeKey: 'size',
                            },
                        ],
                    })
                );

                // Hover over first tile in Root A (path: [0, 0])
                const highlightDatum = getNodeAtPath(chart, [0, 0]);
                if (!highlightDatum) throw new Error('No highlight datum found');
                chart.ctx.highlightManager.updateHighlight(chart.id, highlightDatum);
                await compare();
            });

            it('tile highlight - different root branch', async () => {
                chart = deproxy(
                    await createEnterpriseChart({
                        data: hierarchyData,
                        series: [
                            {
                                type: 'treemap',
                                labelKey: 'name',
                                sizeKey: 'size',
                            },
                        ],
                    })
                );

                // Hover over first tile in Root B (path: [1, 0])
                const highlightDatum = getNodeAtPath(chart, [1, 0]);
                if (!highlightDatum) throw new Error('No highlight datum found');
                chart.ctx.highlightManager.updateHighlight(chart.id, highlightDatum);
                await compare();
            });

            it('group highlight - tiles inherit only opacity', async () => {
                chart = deproxy(
                    await createEnterpriseChart({
                        data: hierarchyData,
                        series: [
                            {
                                type: 'treemap',
                                labelKey: 'name',
                                sizeKey: 'size',
                                group: {
                                    highlight: {
                                        highlightedItem: {
                                            opacity: 1,
                                            fill: 'red', // Should NOT be inherited by tiles
                                            stroke: 'darkred', // Should NOT be inherited by tiles
                                            strokeWidth: 5, // Should NOT be inherited by tiles
                                        },
                                        unhighlightedItem: {
                                            opacity: 0.3,
                                        },
                                    },
                                },
                            },
                        ],
                    })
                );

                // Hover over group in Root A (path: [0, 2])
                const highlightDatum = getNodeAtPath(chart, [0, 2]);
                if (!highlightDatum) throw new Error('No highlight datum found');
                chart.ctx.highlightManager.updateHighlight(chart.id, highlightDatum);
                await compare();
            });

            it('group highlight - different root branches', async () => {
                chart = deproxy(
                    await createEnterpriseChart({
                        data: hierarchyData,
                        series: [
                            {
                                type: 'treemap',
                                labelKey: 'name',
                                sizeKey: 'size',
                                group: {
                                    highlight: {
                                        highlightedItem: { opacity: 1 },
                                        unhighlightedItem: { opacity: 0.1 },
                                    },
                                },
                            },
                        ],
                    })
                );

                // Hover over group in Root B (path: [1, 1])
                const highlightDatum = getNodeAtPath(chart, [1, 1]);
                if (!highlightDatum) throw new Error('No highlight datum found');
                chart.ctx.highlightManager.updateHighlight(chart.id, highlightDatum);
                await compare();
            });

            it('custom tile highlight - highlightedItem', async () => {
                chart = deproxy(
                    await createEnterpriseChart({
                        data: hierarchyData,
                        series: [
                            {
                                type: 'treemap',
                                labelKey: 'name',
                                sizeKey: 'size',
                                tile: {
                                    highlight: {
                                        highlightedItem: {
                                            fill: 'orange',
                                            fillOpacity: 0.9,
                                            stroke: 'darkorange',
                                        },
                                        unhighlightedItem: {
                                            fill: 'grey',
                                        },
                                        unhighlightedBranch: {
                                            fill: 'orange',
                                        },
                                        highlightedBranch: {
                                            strokeWidth: 5,
                                        },
                                    },
                                },
                            },
                        ],
                    })
                );

                const highlightDatum = getNodeAtPath(chart, [0, 0]);
                if (!highlightDatum) throw new Error('No highlight datum found');
                chart.ctx.highlightManager.updateHighlight(chart.id, highlightDatum);
                await compare();
            });

            it('custom tile highlight - unhighlightedBranch', async () => {
                chart = deproxy(
                    await createEnterpriseChart({
                        data: hierarchyData,
                        series: [
                            {
                                type: 'treemap',
                                labelKey: 'name',
                                sizeKey: 'size',
                                tile: {
                                    highlight: {
                                        unhighlightedBranch: {
                                            fill: 'gray',
                                            fillOpacity: 0.3,
                                            strokeOpacity: 0.5,
                                        },
                                    },
                                },
                            },
                        ],
                    })
                );

                // Hover tile in Root A to see Root B dimmed
                const highlightDatum = getNodeAtPath(chart, [0, 0]);
                if (!highlightDatum) throw new Error('No highlight datum found');
                chart.ctx.highlightManager.updateHighlight(chart.id, highlightDatum);
                await compare();
            });

            it('colorScale without highlight fill - uses colorScale', async () => {
                chart = deproxy(
                    await createEnterpriseChart({
                        data: hierarchyData,
                        series: [
                            {
                                type: 'treemap',
                                labelKey: 'name',
                                sizeKey: 'size',
                                colorKey: 'value',
                                colorScale: { fills: [{ color: '#2196F3' }, { color: '#FFC107' }] },
                                // No highlight.fill configured - should use colorScale
                            },
                        ],
                    })
                );

                const highlightDatum = getNodeAtPath(chart, [0, 0]);
                if (!highlightDatum) throw new Error('No highlight datum found');
                chart.ctx.highlightManager.updateHighlight(chart.id, highlightDatum);
                await compare();
            });

            it('colorScale with highlight fill - highlight overrides colorScale', async () => {
                chart = deproxy(
                    await createEnterpriseChart({
                        data: hierarchyData,
                        series: [
                            {
                                type: 'treemap',
                                labelKey: 'name',
                                sizeKey: 'size',
                                colorKey: 'value',
                                colorScale: { fills: [{ color: '#2196F3' }, { color: '#FFC107' }] },
                                tile: {
                                    highlight: {
                                        highlightedItem: {
                                            fill: 'red', // Should override colorScale
                                        },
                                    },
                                },
                            },
                        ],
                    })
                );

                const highlightDatum = getNodeAtPath(chart, [0, 0]);
                if (!highlightDatum) throw new Error('No highlight datum found');
                chart.ctx.highlightManager.updateHighlight(chart.id, highlightDatum);
                await compare();
            });

            it('nested group highlight - opacity inheritance', async () => {
                chart = deproxy(
                    await createEnterpriseChart({
                        data: hierarchyData,
                        series: [
                            {
                                type: 'treemap',
                                labelKey: 'name',
                                sizeKey: 'size',
                                group: {
                                    highlight: {
                                        highlightedItem: { opacity: 0.5 },
                                        unhighlightedItem: { opacity: 1 },
                                    },
                                },
                            },
                        ],
                    })
                );

                // Hover over nested group (path: [0, 2])
                const highlightDatum = getNodeAtPath(chart, [0, 2]);
                if (!highlightDatum) throw new Error('No highlight datum found');
                chart.ctx.highlightManager.updateHighlight(chart.id, highlightDatum);
                await compare();
            });
        });

        describe('sunburst', () => {
            it('segment highlight - same root branch', async () => {
                chart = deproxy(
                    await createEnterpriseChart({
                        data: hierarchyData,
                        series: [
                            {
                                type: 'sunburst',
                                labelKey: 'name',
                                sizeKey: 'size',
                            },
                        ],
                    })
                );

                // Hover over first segment in Root A (path: [0, 0])
                const highlightDatum = getNodeAtPath(chart, [0, 0]);
                if (!highlightDatum) throw new Error('No highlight datum found');
                chart.ctx.highlightManager.updateHighlight(chart.id, highlightDatum);
                await compare();
            });

            it('segment highlight - different root branch', async () => {
                chart = deproxy(
                    await createEnterpriseChart({
                        data: hierarchyData,
                        series: [
                            {
                                type: 'sunburst',
                                labelKey: 'name',
                                sizeKey: 'size',
                            },
                        ],
                    })
                );

                // Hover over first segment in Root B (path: [1, 0])
                const highlightDatum = getNodeAtPath(chart, [1, 0]);
                if (!highlightDatum) throw new Error('No highlight datum found');
                chart.ctx.highlightManager.updateHighlight(chart.id, highlightDatum);
                await compare();
            });

            it('custom highlight - highlightedItem', async () => {
                chart = deproxy(
                    await createEnterpriseChart({
                        data: hierarchyData,
                        series: [
                            {
                                type: 'sunburst',
                                labelKey: 'name',
                                sizeKey: 'size',
                                highlight: {
                                    highlightedItem: {
                                        fill: 'purple',
                                        fillOpacity: 0.9,
                                        stroke: 'darkviolet',
                                        strokeWidth: 3,
                                    },
                                },
                            },
                        ],
                    })
                );

                const highlightDatum = getNodeAtPath(chart, [0, 0]);
                if (!highlightDatum) throw new Error('No highlight datum found');
                chart.ctx.highlightManager.updateHighlight(chart.id, highlightDatum);
                await compare();
            });

            it('custom highlight - unhighlightedBranch', async () => {
                chart = deproxy(
                    await createEnterpriseChart({
                        data: hierarchyData,
                        series: [
                            {
                                type: 'sunburst',
                                labelKey: 'name',
                                sizeKey: 'size',
                                highlight: {
                                    unhighlightedBranch: {
                                        fillOpacity: 0.2,
                                        strokeOpacity: 0.4,
                                    },
                                },
                            },
                        ],
                    })
                );

                // Hover segment in Root A to see Root B dimmed
                const highlightDatum = getNodeAtPath(chart, [0, 0]);
                if (!highlightDatum) throw new Error('No highlight datum found');
                chart.ctx.highlightManager.updateHighlight(chart.id, highlightDatum);
                await compare();
            });

            it('colorScale without highlight fill - uses colorScale', async () => {
                chart = deproxy(
                    await createEnterpriseChart({
                        data: hierarchyData,
                        series: [
                            {
                                type: 'sunburst',
                                labelKey: 'name',
                                sizeKey: 'size',
                                colorKey: 'value',
                                colorScale: { fills: [{ color: '#E91E63' }, { color: '#9C27B0' }] },
                                // No highlight.fill configured - should use colorScale
                            },
                        ],
                    })
                );

                const highlightDatum = getNodeAtPath(chart, [0, 0]);
                if (!highlightDatum) throw new Error('No highlight datum found');
                chart.ctx.highlightManager.updateHighlight(chart.id, highlightDatum);
                await compare();
            });

            it('colorScale with highlight fill - highlight overrides colorScale', async () => {
                chart = deproxy(
                    await createEnterpriseChart({
                        data: hierarchyData,
                        series: [
                            {
                                type: 'sunburst',
                                labelKey: 'name',
                                sizeKey: 'size',
                                colorKey: 'value',
                                colorScale: { fills: [{ color: '#E91E63' }, { color: '#9C27B0' }] },
                                highlight: {
                                    highlightedItem: {
                                        fill: 'green', // Should override colorScale
                                    },
                                },
                            },
                        ],
                    })
                );

                const highlightDatum = getNodeAtPath(chart, [0, 0]);
                if (!highlightDatum) throw new Error('No highlight datum found');
                chart.ctx.highlightManager.updateHighlight(chart.id, highlightDatum);
                await compare();
            });

            it('inner ring highlight - branch highlighting', async () => {
                chart = deproxy(
                    await createEnterpriseChart({
                        data: hierarchyData,
                        series: [
                            {
                                type: 'sunburst',
                                labelKey: 'name',
                                sizeKey: 'size',
                            },
                        ],
                    })
                );

                // Hover over inner ring (parent node) - path: [0]
                const highlightDatum = getNodeAtPath(chart, [0]);
                if (!highlightDatum) throw new Error('No highlight datum found');
                chart.ctx.highlightManager.updateHighlight(chart.id, highlightDatum);
                await compare();
            });
        });
    });
});
