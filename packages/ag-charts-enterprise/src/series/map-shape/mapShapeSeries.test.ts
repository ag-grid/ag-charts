import type { MatchImageSnapshotOptions } from 'jest-image-snapshot';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AgCharts } from 'ag-charts-community';
import type {
    AgCartesianChartOptions,
    AgChartOptions,
    AgMapShapeSeriesOptions,
    AgPolarChartOptions,
    InteractionRange,
} from 'ag-charts-community';
import {
    type Chart,
    IMAGE_SNAPSHOT_DEFAULTS,
    MIN_TOOLTIP_HIDE_DELAY,
    clickAction,
    clickLegendItem,
    compareImageSnapshot,
    deproxy,
    describeSeriesConformance,
    expectWarningMessages,
    expectWarningsCalls,
    getSeriesOptions,
    getSeriesSelectionNodes,
    getVisibleLabelNodes,
    hoverAction,
    resetMockConsole,
    setupMockCanvas,
    setupMockConsole,
    testLegendItemName,
    waitForChartStability,
} from 'ag-charts-community-test';
import { type Shape, Transformable, ambientLogger } from 'ag-charts-core';

import { ENTERPRISE_SERIES_FIXTURES } from '../../test/conformance/enterpriseSeriesFixtures';
import {
    DEFAULT_DISABLED_SHADOW,
    SMALL_SHADOW,
    collectShapes,
    createEnterpriseChart,
    createStockThemedChart,
    prepareEnterpriseTestOptions,
    shadowedShapes,
} from '../../test/utils';
import { ukData } from '../map-test/ukData';
import ukTopology from '../map-test/ukTopology.json';
import { usData } from '../map-test/usData';
import usTopology from '../map-test/usTopology.json';
import type { GeoGeometry } from '../map-util/geoGeometry';
import type { MapShapeSeries } from './mapShapeSeries';

const SIMPLIFIED_EXAMPLE: AgChartOptions = {
    data: ukData,
    topology: ukTopology,
    series: [
        {
            type: 'map-shape',
            idKey: 'name',
        },
    ],
};

const HEATMAP_EXAMPLE: AgChartOptions = {
    ...SIMPLIFIED_EXAMPLE,
    series: [
        {
            type: 'map-shape',
            idKey: 'name',
            colorKey: 'population',
        },
    ],
};

const geometryNodes = (chart: Chart) => getSeriesSelectionNodes<Shape>(chart, 'datumSelection');

describe('MapShapeSeries', () => {
    setupMockConsole();
    let chart: any;

    afterEach(() => {
        if (chart) {
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    const ctx = setupMockCanvas();

    const compare = async (options?: MatchImageSnapshotOptions) => {
        await compareImageSnapshot(chart, ctx, { ...IMAGE_SNAPSHOT_DEFAULTS, ...options });
    };

    it('an item styler strokeWidth scales the named lineDash as the series option does', async () => {
        chart = await createEnterpriseChart({
            ...SIMPLIFIED_EXAMPLE,
            series: [{ type: 'map-shape', idKey: 'name', lineDash: 'dash', strokeWidth: 4 }],
        });
        const [optioned] = geometryNodes(chart);
        expect([optioned.strokeWidth, optioned.lineDash]).toEqual([4, [12, 8]]);
        chart.destroy();

        chart = await createEnterpriseChart({
            ...SIMPLIFIED_EXAMPLE,
            series: [{ type: 'map-shape', idKey: 'name', lineDash: 'dash', itemStyler: () => ({ strokeWidth: 4 }) }],
        });
        const [styled] = geometryNodes(chart);
        expect([styled.strokeWidth, styled.lineDash]).toEqual([4, [12, 8]]);
    });

    describe('Simple Chart', () => {
        it('should render a simple chart', async () => {
            const options: AgChartOptions = { ...SIMPLIFIED_EXAMPLE };
            chart = deproxy(await createEnterpriseChart(options));
            await compare();
        });
    });

    describe('Series Highlighting', () => {
        it.each([0, 1, 2, 3])('should render a highlight at index %i', async (i: number) => {
            const options: AgChartOptions = { ...SIMPLIFIED_EXAMPLE };
            chart = deproxy(await createEnterpriseChart(options));

            const seriesImpl = chart.series[0] as MapShapeSeries;
            const node = seriesImpl?.['contextNodeData']?.nodeData[i];

            const highlightManager = (chart as Chart).ctx.highlightManager;
            highlightManager.updateHighlight(chart.id, node);
            await compare({
                failureThreshold: 1,
            });
        });
    });

    describe('shadow', () => {
        const shadowOptions = (seriesShadow?: typeof SMALL_SHADOW): AgChartOptions => ({
            ...SIMPLIFIED_EXAMPLE,
            series: [{ type: 'map-shape', idKey: 'name', shadow: seriesShadow }],
        });

        const renderSeries = async (options: AgChartOptions) => {
            chart = deproxy(await createEnterpriseChart(options));
            return chart.series[0];
        };

        it('defaults to a disabled shadow', async () => {
            const series = await renderSeries(shadowOptions());

            expect(series['options'].shadow).toEqual(DEFAULT_DISABLED_SHADOW);
        });

        it('shadows nothing when no shadow is set', async () => {
            const series = await renderSeries(shadowOptions());

            const shapes = collectShapes(series.contentGroup);
            expect(shapes.length).toBeGreaterThan(0);
            expect(shadowedShapes(series.contentGroup)).toEqual([]);
        });

        it('applies an enabled shadow to every shape', async () => {
            const series = await renderSeries(shadowOptions(SMALL_SHADOW));

            const shapes = collectShapes(series.contentGroup);
            expect(shapes.length).toBeGreaterThan(0);
            for (const shape of shapes) {
                expect(shape.fillShadow).toMatchObject(SMALL_SHADOW);
            }
        });

        it('should render a chart with the shadow enabled', async () => {
            await renderSeries(shadowOptions(SMALL_SHADOW));
            await compare();
        });

        describe('cutout drawing mode', () => {
            const highlightFirstShape = async (options: AgChartOptions) => {
                await renderSeries(options);

                const seriesImpl = chart.series[0] as MapShapeSeries;
                const node = seriesImpl?.['contextNodeData']?.nodeData[0];
                (chart as Chart).ctx.highlightManager.updateHighlight(chart.id, node);
                await waitForChartStability(chart);
            };

            // The cutout erases the shape beneath the highlight before it is drawn again, so a
            // translucent highlight fill makes the erase visible. The in-place copy keeps casting the series
            // shadow, and the highlight copy casts only the glow.
            const cutoutOptions = (seriesShadow?: typeof SMALL_SHADOW, glow?: object): AgChartOptions => ({
                ...shadowOptions(seriesShadow),
                highlight: { drawingMode: 'cutout' },
                series: [
                    {
                        type: 'map-shape',
                        idKey: 'name',
                        shadow: seriesShadow,
                        highlight: { highlightedItem: { fill: 'blue', fillOpacity: 0.4, glow } },
                    },
                ],
            });

            it('draws the highlighted shape without the series shadow after the cutout', async () => {
                await highlightFirstShape(cutoutOptions(SMALL_SHADOW));

                const [highlighted, ...others] = collectShapes(chart.series[0].highlightNodeGroup);
                expect(others).toEqual([]);
                expect(highlighted.drawingMode).toBe('cutout');
                expect(highlighted.fillShadow).toBeUndefined();
                await compare();
            });

            it('draws the highlighted shape with its glow after the cutout', async () => {
                const glow = { enabled: true, fill: 'rgba(0, 0, 0, 0.6)', fillOpacity: 1, blur: 6, spread: 1 };
                await highlightFirstShape(cutoutOptions(SMALL_SHADOW, glow));

                const [highlighted] = collectShapes(chart.series[0].highlightNodeGroup);
                expect(highlighted.drawingMode).toBe('cutout');
                expect(highlighted.fillGlow).toMatchObject({ enabled: true, xOffset: 0, yOffset: 0, blur: 6 });
                await compare();
            });

            it('draws the highlighted shape with the default glow, in the colour of its fill, after the cutout', async () => {
                await highlightFirstShape(cutoutOptions(SMALL_SHADOW, { enabled: true }));

                const [highlighted] = collectShapes(chart.series[0].highlightNodeGroup);
                expect(highlighted.drawingMode).toBe('cutout');
                expect(highlighted.fillGlow).toMatchObject({
                    enabled: true,
                    xOffset: 0,
                    yOffset: 0,
                    blur: 0,
                    spread: 1,
                    fillOpacity: 1,
                });
                // The default glow is neutral (foreground mixed 0.6 onto the background), no longer the fill's colour;
                // the test name is kept as it keys the image baseline.
                expect(highlighted.getCastShadow('glow')?.fill).toBe('#909090');
                await compare();
            });
        });
    });

    describe('Bring to front on highlight', () => {
        const hoverFirstShape = async (series: any) => {
            const [datum] = series.contextNodeData?.nodeData ?? [];
            expect(datum).toBeDefined();
            const midPoint = series.datumMidPoint(datum);
            const { canvasX: x, canvasY: y } = Transformable.toCanvasPoint(series.contentGroup, midPoint.x, midPoint.y);
            await hoverAction(x, y)(chart);
            await waitForChartStability(chart);
        };

        // Hovering raises the shape into the highlight overlay; a highlight-disabled series must leave
        // the overlay empty, and the enabled case guards that from passing vacuously.
        it.each([
            { enabled: true, raisedShapes: 1 },
            { enabled: false, raisedShapes: 0 },
        ])('raises the hovered shape only when highlight.enabled is $enabled', async ({ enabled, raisedShapes }) => {
            const options: AgChartOptions = {
                ...SIMPLIFIED_EXAMPLE,
                series: [{ type: 'map-shape', idKey: 'name', highlight: { enabled } }],
            };
            chart = deproxy(await createEnterpriseChart(options));

            const seriesImpl = chart.series[0] as MapShapeSeries;
            await hoverFirstShape(seriesImpl);

            // The hover-update optimisation skips re-rendering a highlight-disabled series, so drive the
            // render directly: the overlay must stay empty however the series is re-rendered.
            seriesImpl.update();
            await waitForChartStability(chart);

            expect(Array.from(seriesImpl.highlightNodeGroup.children())).toHaveLength(raisedShapes);
        });
    });

    describe('Heatmap', () => {
        it('should render a simple chart', async () => {
            const options: AgChartOptions = { ...HEATMAP_EXAMPLE };
            chart = deproxy(await createEnterpriseChart(options));
            await compare();
        });
    });

    describe('Missing color values', () => {
        it('renders only data with color and suppresses tooltips', async () => {
            const missingStates = new Set(['California', 'Colorado']);
            const data = usData.map((datum) =>
                missingStates.has(datum.name) ? { name: datum.name, code: datum.code } : datum
            );
            const options: AgChartOptions = {
                data,
                topology: usTopology,
                series: [
                    {
                        type: 'map-shape',
                        idKey: 'name',
                        colorKey: 'gdp',
                    },
                ],
            };
            chart = deproxy(await createEnterpriseChart(options));

            const seriesImpl = chart.series[0] as MapShapeSeries;
            const nodeIds = seriesImpl?.['contextNodeData']?.nodeData?.map((datum) => datum.idValue) ?? [];
            expect(nodeIds).not.toContain('California');
            expect(nodeIds).not.toContain('Colorado');
            expect(nodeIds).toHaveLength(data.length - missingStates.size);

            const missingIndex = data.findIndex((datum) => datum.name === 'California');
            expect(seriesImpl.getTooltipContent(missingIndex)).toBeUndefined();

            await compare({
                failureThreshold: 1,
            });
        });
    });

    describe('Labels', () => {
        it('leaves marker labels free to overlap region labels', async () => {
            const markers = Array.from({ length: 24 }, (_, i) => ({
                name: `Marker ${i}`,
                lat: 50.5 + (i % 6) * 1.3,
                lon: -5.5 + Math.floor(i / 6) * 1.6,
            }));
            const visibleMarkerLabels = async (regionLabelKey: string | undefined) => {
                chart = await createEnterpriseChart({
                    data: ukData,
                    topology: ukTopology,
                    series: [
                        { type: 'map-shape', idKey: 'name', labelKey: regionLabelKey },
                        {
                            type: 'map-marker',
                            data: markers,
                            latitudeKey: 'lat',
                            longitudeKey: 'lon',
                            labelKey: 'name',
                            label: { enabled: true },
                            size: 4,
                        },
                    ],
                } as AgChartOptions);
                const regionLabels = getVisibleLabelNodes(chart, 0).length;
                const markerLabels = getVisibleLabelNodes(chart, 1).map(({ text, x, y }) => ({ text, x, y }));
                chart.destroy();
                return { regionLabels, markerLabels };
            };

            const alone = await visibleMarkerLabels(undefined);
            const withRegionLabels = await visibleMarkerLabels('name');
            expect(alone.regionLabels).toBe(0);
            expect(withRegionLabels.regionLabels).toBeGreaterThan(0);
            expect(withRegionLabels.markerLabels).toEqual(alone.markerLabels);
        });

        it.each([12, 18, 24])('should render short labels at font size %s', async (fontSize) => {
            const options: AgChartOptions = {
                data: usData,
                topology: usTopology,
                series: [
                    {
                        type: 'map-shape',
                        idKey: 'name',
                        labelKey: 'code',
                        label: {
                            fontSize,
                        },
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare({
                failureThreshold: 1,
            });
        });

        it.each([8, 12, 16])('should render long labels at font size %s', async (fontSize) => {
            const options: AgChartOptions = {
                data: usData,
                topology: usTopology,
                series: [
                    {
                        type: 'map-shape',
                        idKey: 'name',
                        labelKey: 'name',
                        label: {
                            fontSize,
                        },
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare({
                failureThreshold: 1,
            });
        });

        describe('zoom levels', () => {
            type Positions = Map<number, { x: number; y: number }>;

            type Zoom = number | readonly [x: number, y: number];

            const renderZoomed = async (zooms: Zoom[], axes: 'x' | 'y' | 'xy' = 'xy') => {
                chart = await createEnterpriseChart({
                    data: usData,
                    topology: usTopology,
                    series: [{ type: 'map-shape', idKey: 'name', labelKey: 'name' }],
                    zoom: { enabled: true, axes },
                } as AgChartOptions);
                const steps: Positions[] = [];
                for (const zoom of zooms) {
                    steps.push(await zoomTo(zoom, axes));
                }
                return steps;
            };

            // Each label's position as a fraction of its shape's bounds, which zooming scales alike.
            const zoomTo = async (zoom: Zoom, axes: 'x' | 'y' | 'xy' = 'xy'): Promise<Positions> => {
                const [zoomX, zoomY] = typeof zoom === 'number' ? [zoom, zoom] : zoom;
                const ratio = (axisZoom: number) => ({ start: 0.5 - 0.5 / axisZoom, end: 0.5 + 0.5 / axisZoom });
                await chart.setState({
                    ...chart.getState(),
                    zoom: { ratioX: ratio(axes === 'y' ? 1 : zoomX), ratioY: ratio(axes === 'x' ? 1 : zoomY) },
                });
                await waitForChartStability(chart);
                const shapes = new Map(
                    getSeriesSelectionNodes<GeoGeometry<{ datumIndex: number }>>(chart, 'datumSelection').map(
                        (node) => [node.datum!.datumIndex, node.getBBox()]
                    )
                );
                const positions: Positions = new Map();
                for (const { datum, x, y } of getVisibleLabelNodes<{ datumIndex: number }>(chart, 0)) {
                    const shape = shapes.get(datum.datumIndex)!;
                    positions.set(datum.datumIndex, {
                        x: (x - shape.x) / shape.width,
                        y: (y - shape.y) / shape.height,
                    });
                }
                expect(positions.size).toBeGreaterThan(10);
                return positions;
            };

            const expectSamePositions = (actual: Positions, expected: Positions) => {
                const shared = [...actual.keys()].filter((key) => expected.has(key));
                expect(shared.length).toBeGreaterThan(10);
                for (const key of shared) {
                    expect(actual.get(key)!.x).toBeCloseTo(expected.get(key)!.x, 4);
                    expect(actual.get(key)!.y).toBeCloseTo(expected.get(key)!.y, 4);
                }
            };

            it('holds each label on its shape while zooming in and out within a level', async () => {
                const [first, ...rest] = await renderZoomed([1, 1.1, 1.25, 1.45, 1.7, 1.9, 1.5, 1.2, 1]);
                for (const positions of rest) {
                    expectSamePositions(positions, first);
                }
            });

            it('places labels afresh once the zoom crosses into the next level, then holds them', async () => {
                const [below, ...above] = await renderZoomed([1.5, 2.5, 3, 3.5]);
                const moved = [...above[0].keys()].filter(
                    (key) => below.has(key) && Math.abs(above[0].get(key)!.x - below.get(key)!.x) > 1e-3
                );
                expect(moved.length).toBeGreaterThan(0);
                for (const positions of above) {
                    expectSamePositions(positions, above[0]);
                }
            });

            it('places labels afresh when a legend toggle rescales the map', async () => {
                const west = new Set(['Alaska', 'Hawaii', 'California', 'Oregon', 'Washington', 'Nevada', 'Idaho']);
                const createChart = async (westVisible: boolean) => {
                    chart = await createEnterpriseChart({
                        data: usData.filter(({ name }) => !west.has(name)),
                        topology: usTopology,
                        series: [
                            { type: 'map-shape', title: 'East', idKey: 'name', labelKey: 'name' },
                            {
                                type: 'map-shape',
                                title: 'West',
                                idKey: 'name',
                                data: usData.filter(({ name }) => west.has(name)),
                                visible: westVisible,
                            },
                        ],
                        legend: { enabled: true },
                    } as AgChartOptions);
                    return zoomTo(1);
                };
                const shown = await createChart(true);
                await clickLegendItem(chart, 1);
                const toggled = await zoomTo(1);
                expect([...toggled].some(([key, { x }]) => Math.abs(x - (shown.get(key)?.x ?? x)) > 1e-3)).toBe(true);
                chart.destroy();
                expectSamePositions(toggled, await createChart(false));
            });

            it('places labels the same after a label option update as a chart created with it', async () => {
                const options = (maxHeight: number) =>
                    ({
                        data: usData,
                        topology: usTopology,
                        series: [{ type: 'map-shape', idKey: 'name', labelKey: 'name', label: { maxHeight } }],
                        zoom: { enabled: true },
                    }) as AgChartOptions;
                chart = await createEnterpriseChart(options(1));
                await waitForChartStability(chart);
                await chart.updateDelta(options(100));
                const updated = await zoomTo(1.5);
                chart.destroy();
                chart = await createEnterpriseChart(options(100));
                const fresh = await zoomTo(1.5);
                expect(updated.size).toBe(fresh.size);
                expectSamePositions(updated, fresh);
            });

            it.each<['x' | 'y', string[]]>([
                ['x', ['New Hampshire', 'Vermont', 'West Virginia']],
                ['y', ['Maryland', 'Massachusetts', 'West Virginia']],
            ])('places labels as zooming the %s axis alone enlarges the shapes', async (axes, gained) => {
                const names = (positions: Positions) => [...positions.keys()].map((index) => usData[index].name);
                const [unzoomed, zoomed] = await renderZoomed([1, 4], axes);
                expect(names(unzoomed).filter((name) => gained.includes(name))).toEqual([]);
                expect(names(zoomed)).toEqual(expect.arrayContaining(gained));
            });

            it('places labels the same after the zoom moves between axes within a level as a chart opened there', async () => {
                const [, moved] = await renderZoomed([
                    [1.9, 1],
                    [1, 1.9],
                ]);
                chart.destroy();
                const [opened] = await renderZoomed([[1, 1.9]]);
                expect(new Set(moved.keys())).toEqual(new Set(opened.keys()));
                expectSamePositions(moved, opened);
            });

            it('shows the labels just below a doubling that it shows at the doubling', async () => {
                const [below] = await renderZoomed([3.9]);
                chart.destroy();
                const [doubled] = await renderZoomed([4]);
                expect(new Set(below.keys())).toEqual(new Set(doubled.keys()));
            });

            it.each([
                [1.95, 'xy'],
                [2.1, 'xy'],
                [3, 'xy'],
                [3, 'x'],
            ] as const)(
                'places labels the same at zoom %s on %s whether it is reached zooming in, zooming out or in one jump',
                async (zoom, axes) => {
                    const zoomedIn = (await renderZoomed([1.2, 1.6, zoom], axes)).at(-1)!;
                    chart.destroy();
                    const zoomedOut = (await renderZoomed([4.5, 3.5, zoom], axes)).at(-1)!;
                    chart.destroy();
                    const [jumped] = await renderZoomed([zoom], axes);
                    expectSamePositions(zoomedIn, jumped);
                    expectSamePositions(zoomedOut, jumped);
                }
            );
        });

        describe('itemStyler font size', () => {
            const renderSizes = async (label: object) => {
                const options: AgChartOptions = {
                    data: usData,
                    topology: usTopology,
                    series: [{ type: 'map-shape', idKey: 'name', labelKey: 'code', label: { fontSize: 10, ...label } }],
                } as AgChartOptions;
                chart = deproxy(await createEnterpriseChart(options));
                return (chart.series[0].contextNodeData?.labelData ?? []).map((d: { fontSize: number }) => d.fontSize);
            };

            it('lays labels out at the styled size', async () => {
                const sizes = await renderSizes({ itemStyler: () => ({ fontSize: 20 }) });
                expect(sizes.length).toBeGreaterThan(0);
                expect(new Set(sizes)).toEqual(new Set([20]));
            });

            it('shrinks from the styled size rather than the configured one', async () => {
                const sizes = await renderSizes({ minimumFontSize: 8, itemStyler: () => ({ fontSize: 20 }) });
                expect(sizes).toContain(20);
                expect(sizes.some((size: number) => size > 10 && size < 20)).toBe(true);
            });
        });
    });

    const testPointerEvents = (testParams: {
        seriesOptions: any;
        chartOptions?: any;
        getNodeData: (series: any) => any[];
        getNodePoint: (nodeItem: any) => [number, number];
        getDatumValues: (datum: any, series: any) => any[];
        getTooltipRenderedValues: (tooltipRendererParams: any) => any[];
        getHighlightNode: (chart: any, series: any) => any;
    }) => {
        const format = (...values: any[]) => values.join(': ');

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
            chartInstance: any,
            iterator: (params: { series: any; item: any; x: number; y: number }) => Promise<void> | void
        ) => {
            for (const series of chartInstance.series) {
                const nodeData = testParams.getNodeData(series);
                expect(nodeData.length).toBeGreaterThan(0);
                for (const item of nodeData) {
                    const itemPoint = testParams.getNodePoint(item);
                    const { canvasX: x, canvasY: y } = Transformable.toCanvasPoint(
                        series.contentGroup,
                        itemPoint[0],
                        itemPoint[1]
                    );
                    await hoverAction(x, y)(chartInstance);
                    await waitForChartStability(chartInstance);
                    await iterator({ series, item, x, y });
                }
            }
        };

        const checkHighlight = async (chartInstance: any) => {
            await hoverChartNodes(chartInstance, ({ series }) => {
                // Check the highlighted marker
                const highlightNode = testParams.getHighlightNode(chartInstance, series);
                expect(highlightNode).toBeDefined();
                expect(highlightNode.fill).toEqual('lime');
            });
        };

        const checkNodeClick = async (
            chartInstance: Chart,
            onNodeClick: () => void,
            offset?: { x: number; y: number }
        ) => {
            await hoverChartNodes(chartInstance, async ({ x, y }) => {
                // Perform click
                await clickAction(x + (offset?.x ?? 0), y + (offset?.y ?? 0))(chartInstance);
                await waitForChartStability(chartInstance);
            });

            // Check click handler
            const nodeCount = chartInstance.series.reduce(
                (sum, series) => sum + testParams.getNodeData(series).length,
                0
            );
            expect(onNodeClick).toHaveBeenCalledTimes(nodeCount);
        };

        it(`should render tooltip correctly`, async () => {
            chart = deproxy(await createEnterpriseChart(chartOptions({ hasTooltip: true })));
            await hoverChartNodes(chart, ({ series, item }) => {
                // Check the tooltip is shown
                const tooltip = document.querySelector('.ag-charts-tooltip');
                expect(tooltip).toBeInstanceOf(HTMLElement);
                expect(!tooltip?.hasAttribute('data-presented-as-popover')).toBe(false);

                // Check the tooltip text
                const values = testParams.getDatumValues(item, series);
                expect(tooltip?.textContent).toEqual(format(...values));
            });

            // Check the tooltip is hidden (hover over top-left corner)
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

    describe(`Map Shape Series Pointer Events`, () => {
        testPointerEvents({
            seriesOptions: {
                type: 'map-shape',
                idKey: 'name',
            },
            chartOptions: {
                data: SIMPLIFIED_EXAMPLE.data,
                topology: SIMPLIFIED_EXAMPLE.topology,
            },
            getNodeData: (series) => series.contextNodeData?.nodeData ?? [],
            getNodePoint: (item) => {
                const { x, y } = item.series.datumMidPoint(item);
                return [x, y];
            },
            getDatumValues: (item, series) => [item.datum[series.options.idKey]],
            getTooltipRenderedValues: ({ datum, idKey }) => [datum[idKey]],
            getHighlightNode: (_, series) => series.highlightNodeGroup.children().next().value,
        });
    });

    describe('AG-16858 legendItemName', () => {
        testLegendItemName({
            create: async (o) => (chart = await createEnterpriseChart(o)),
            compare,
            chartOptions: {
                topology: ukTopology,
                legend: { enabled: true },
                series: [
                    { type: 'map-shape', idKey: 'name', data: [{ name: 'England' }] },
                    { type: 'map-shape', idKey: 'name', data: [{ name: 'Scotland' }] },
                    { type: 'map-shape', idKey: 'name', data: [{ name: 'Wales' }] },
                ],
            },
        });
    });

    describe('AG-16858 shared legend highlight', () => {
        it('should highlight series with matching legendItemName on legend hover', async () => {
            const options: AgChartOptions = {
                topology: ukTopology,
                series: [
                    { type: 'map-shape', idKey: 'name', data: [{ name: 'England' }], legendItemName: 'Group A' },
                    { type: 'map-shape', idKey: 'name', data: [{ name: 'Scotland' }], legendItemName: 'Group A' },
                    { type: 'map-shape', idKey: 'name', data: [{ name: 'Wales' }], legendItemName: 'Group B' },
                ],
            };
            resetMockConsole();
            chart = deproxy(await createEnterpriseChart(options));
            expectWarningMessages([
                `AG Charts - legend item 'Group A' has multiple fill colours, this may cause unexpected behaviour.`,
            ]);

            const series0 = (chart as Chart).series[0];
            const highlightManager = (chart as Chart).ctx.highlightManager;
            highlightManager.updateHighlight(chart.id, {
                series: series0,
                itemId: series0.id,
                datum: undefined,
                datumIndex: Number.NaN,
                legendItemName: 'Group A',
            });

            const activeHighlight = highlightManager.getActiveHighlight();
            expect((chart as Chart).series[0].isSeriesHighlighted(activeHighlight)).toBe(true);
            expect((chart as Chart).series[1].isSeriesHighlighted(activeHighlight)).toBe(true);
            expect((chart as Chart).series[2].isSeriesHighlighted(activeHighlight)).toBe(false);

            await compare();
        });
    });

    describe('colorScale', () => {
        it('should render with continuous colorScale', async () => {
            const options: AgChartOptions = {
                ...HEATMAP_EXAMPLE,
                series: [
                    {
                        ...(HEATMAP_EXAMPLE.series![0] as AgMapShapeSeriesOptions),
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
                ...HEATMAP_EXAMPLE,
                series: [
                    {
                        ...(HEATMAP_EXAMPLE.series![0] as AgMapShapeSeriesOptions),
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
                ...HEATMAP_EXAMPLE,
                series: [
                    {
                        ...(HEATMAP_EXAMPLE.series![0] as AgMapShapeSeriesOptions),
                        colorScale: {
                            fills: [{ color: 'green' }, { color: 'white' }, { color: 'purple' }],
                            domain: [0, 100_000_000] as [number, number],
                        },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render with discrete named stops colorScale', async () => {
            const options: AgChartOptions = {
                ...HEATMAP_EXAMPLE,
                series: [
                    {
                        ...(HEATMAP_EXAMPLE.series![0] as AgMapShapeSeriesOptions),
                        colorScale: {
                            fills: [
                                { color: 'blue', stop: 1_000_000, name: 'Low' },
                                { color: 'yellow', stop: 5_000_000, name: 'Medium' },
                                { color: 'red', name: 'High' },
                            ],
                            mode: 'discrete' as const,
                        },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('AG-17195 should not warn when colorKey resolves to null/undefined/missing', async () => {
            const data = usData.map((datum, idx) => {
                if (idx === 0) return { ...datum, gdp: null };
                if (idx === 1) return { ...datum, gdp: undefined };
                if (idx === 2) return { name: datum.name, code: datum.code };
                return datum;
            });
            const options: AgChartOptions = {
                data,
                topology: usTopology,
                series: [
                    {
                        type: 'map-shape',
                        idKey: 'name',
                        colorKey: 'gdp',
                        colorScale: {
                            fills: [{ color: 'blue' }, { color: 'yellow' }, { color: 'red' }],
                        },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toEqual([]);
        });

        it('should fill missing colorValue with colorScale.missingDataFill', async () => {
            const missingStates = new Set(['California', 'Colorado']);
            const data = usData.map((datum) =>
                missingStates.has(datum.name) ? { name: datum.name, code: datum.code } : datum
            );
            const options: AgChartOptions = {
                data,
                topology: usTopology,
                series: [
                    {
                        type: 'map-shape',
                        idKey: 'name',
                        colorKey: 'gdp',
                        colorScale: {
                            fills: [{ color: 'blue' }, { color: 'yellow' }, { color: 'red' }],
                            missingDataFill: '#cccccc',
                        },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });
    });

    describe('legend', () => {
        it('should render gradient legend with colorKey', async () => {
            const options: AgChartOptions = {
                ...HEATMAP_EXAMPLE,
                gradientLegend: { enabled: true },
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render category legend with discrete colorScale', async () => {
            const options: AgChartOptions = {
                ...HEATMAP_EXAMPLE,
                series: [
                    {
                        ...(HEATMAP_EXAMPLE.series![0] as AgMapShapeSeriesOptions),
                        colorScale: {
                            fills: [{ color: 'blue' }, { color: 'yellow' }, { color: 'red' }],
                            mode: 'discrete' as const,
                        },
                    },
                ],
                legend: { enabled: true },
                gradientLegend: { enabled: false },
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render category legend with named discrete stops', async () => {
            const options: AgChartOptions = {
                ...HEATMAP_EXAMPLE,
                series: [
                    {
                        ...(HEATMAP_EXAMPLE.series![0] as AgMapShapeSeriesOptions),
                        colorScale: {
                            fills: [
                                { color: 'blue', stop: 1_000_000, name: 'Low' },
                                { color: 'yellow', stop: 5_000_000, name: 'Medium' },
                                { color: 'red', name: 'High' },
                            ],
                            mode: 'discrete' as const,
                        },
                    },
                ],
                legend: { enabled: true },
                gradientLegend: { enabled: false },
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render gradient legend with continuous named stops', async () => {
            const options: AgChartOptions = {
                ...HEATMAP_EXAMPLE,
                series: [
                    {
                        ...(HEATMAP_EXAMPLE.series![0] as AgMapShapeSeriesOptions),
                        colorScale: {
                            fills: [
                                { color: 'blue', stop: 1_000_000, name: 'Low' },
                                { color: 'yellow', stop: 5_000_000, name: 'Medium' },
                                { color: 'red', name: 'High' },
                            ],
                        },
                    },
                ],
                gradientLegend: { enabled: true },
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });
    });

    describe('gradient fill', () => {
        it('should render map shape series with a default gradient fill', async () => {
            const options: AgChartOptions = {
                data: usData,
                topology: usTopology,
                series: [
                    {
                        type: 'map-shape',
                        idKey: 'name',
                        labelKey: 'code',
                        fill: {
                            type: 'gradient',
                        },
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare({
                failureThreshold: 1,
            });
        });

        it('should render map shape series with a gradient fill', async () => {
            const options: AgChartOptions = {
                data: usData,
                topology: usTopology,
                series: [
                    {
                        type: 'map-shape',
                        idKey: 'name',
                        labelKey: 'code',
                        fill: {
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
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare({
                failureThreshold: 1,
            });
        });

        it('should render map shape series with a series bound gradient fill', async () => {
            const options: AgChartOptions = {
                data: usData,
                topology: usTopology,
                series: [
                    {
                        type: 'map-shape',
                        idKey: 'name',
                        labelKey: 'code',
                        fill: {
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
                    } as AgMapShapeSeriesOptions,
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare({
                failureThreshold: 1,
            });
        });
    });

    describe('AG-19570 selected item stroke', () => {
        it.each([
            ['a darker shade of the fill by default', {}, '#ffffff', '#2b5c95'],
            ['the resting stroke for a colour scale fill', { colorKey: 'population' }, '#ffffff', '#ffffff'],
            ['the series stroke when one is given', { stroke: 'red' }, 'red', 'red'],
            [
                'the selected item stroke when one is given',
                { selection: { selectedItem: { stroke: 'green' } } },
                '#ffffff',
                'green',
            ],
        ])('uses %s', async (_, series, rest, selected) => {
            // The stock theme, as the resting stroke is the chart background there.
            const proxy = await createStockThemedChart(
                {
                    ...SIMPLIFIED_EXAMPLE,
                    series: [{ type: 'map-shape', idKey: 'name', selection: { enabled: true }, ...series }],
                },
                'ag-default'
            );
            chart = deproxy(proxy);
            const target = chart.series[0];
            proxy.setSelection([{ seriesId: target.id, itemId: target.data!.getItemIdFromIndex(1) }]);
            await waitForChartStability(proxy);

            const [atRest, selectedNode] = getSeriesSelectionNodes<GeoGeometry>(proxy, 'datumSelection', 0);
            expect({
                rest: atRest.stroke,
                selected: selectedNode.stroke,
                selectedWidth: selectedNode.strokeWidth,
            }).toEqual({ rest, selected, selectedWidth: 2 });
        });
    });

    describe('Logger threading', () => {
        it('routes the map-shape no-topology warning through the chart-scoped logger, not the module fallback', async () => {
            const options: AgChartOptions = { ...SIMPLIFIED_EXAMPLE };
            const chartProxy = await createEnterpriseChart(options);
            chart = deproxy(chartProxy);

            const scopedWarnOnce = vi.spyOn(chart.ctx.logger, 'warnOnce').mockImplementation(() => {});
            const fallbackWarnOnce = vi.spyOn(ambientLogger, 'warnOnce').mockImplementation(() => {});

            // Updating without a topology re-runs processData, whose no-topology guard emits via this.ctx.logger.
            const noTopologyOptions: AgChartOptions = {
                data: ukData,
                series: [{ type: 'map-shape', idKey: 'name' }],
            };
            prepareEnterpriseTestOptions(noTopologyOptions);
            await chartProxy.update(noTopologyOptions);
            await waitForChartStability(chart);

            expect(scopedWarnOnce).toHaveBeenCalledWith(
                'no topology was provided for [MapShapeSeries]; nothing will be rendered.'
            );
            expect(fallbackWarnOnce).not.toHaveBeenCalled();

            scopedWarnOnce.mockRestore();
            fallbackWarnOnce.mockRestore();
        });
    });

    it.each([
        ['a palette fill', SIMPLIFIED_EXAMPLE],
        ['a colour scale fill', HEATMAP_EXAMPLE],
    ])('ag-opal draws %s at full opacity', async (_name, options) => {
        chart = deproxy(await createStockThemedChart(options, 'ag-opal'));

        expect(getSeriesOptions<{ fillOpacity: number }>(chart).fillOpacity).toBe(1);
    });
});

describeSeriesConformance(ENTERPRISE_SERIES_FIXTURES['map-shape'], AgCharts);
