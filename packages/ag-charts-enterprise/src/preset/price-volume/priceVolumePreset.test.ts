import { afterEach, describe, expect, it, vi } from 'vitest';

import { AgCharts, _Theme } from 'ag-charts-community';
import {
    IMAGE_SNAPSHOT_DEFAULTS,
    compareImageSnapshot,
    deproxy,
    expectWarningsCalls,
    getAxisCoordinate,
    getSeriesAt,
    getSeriesNodeData,
    getSeriesOptions,
    getSeriesRect,
    getSwapChainText,
    hoverAction,
    hoverDatum,
    isTooltipVisible,
    prepareFinancialTestOptions,
    pressKey,
    setupMockCanvas,
    setupMockConsole,
    tabIntoChart,
    waitForChartStability,
} from 'ag-charts-community-test';
import type { Rect } from 'ag-charts-core';
import { testLogger } from 'ag-charts-test';
import type {
    AgAnnotationsToolbarButton,
    AgCartesianChartOptions,
    AgChartInstance,
    AgChartTheme,
    AgFinancialChartOptions,
    AgThemeOverrides,
} from 'ag-charts-types';

import { openAnnotationSettings } from '../../features/annotations/test/fixture';
import { setupEnterpriseModules } from '../../setup';
import { getMiniChartSeriesOptions, hasAnnotationAxisButton } from '../../test/featureAccessors';
import { collectShapes } from '../../test/utils';
import { getStockData } from '../test/stockData';
import { totalSegmentBlocks, totalSegmentLabels } from '../test/totalSegment';
import { getIrregularVolumeProfile, getRegularVolumeProfile } from '../test/volumeProfileData';
import { priceVolume } from './priceVolumePreset';

type ChartTheme = InstanceType<typeof _Theme.ChartTheme>;

const volumeProfile = { data: getRegularVolumeProfile(), upKey: 'upVolume', downKey: 'downVolume' };

const EXAMPLES: Record<string, AgFinancialChartOptions> = {
    minimal: { data: getStockData() },
    // 'with-navigator': { data: getStockData(), navigator: true },
    candlestick: { chartType: 'candlestick', data: getStockData().slice(0, 40) },
    'hollow-candlestick': { chartType: 'hollow-candlestick', data: getStockData().slice(0, 40) },
    ohlc: { chartType: 'ohlc', data: getStockData().slice(0, 40) },
    line: { chartType: 'line', data: getStockData().slice(0, 40) },
    'step-line': { chartType: 'step-line', data: getStockData().slice(0, 40) },
    hlc: { chartType: 'hlc', data: getStockData().slice(0, 40) },
    'high-low': { chartType: 'high-low', data: getStockData().slice(0, 40) },
    'with-formatter': {
        chartType: 'candlestick',
        data: getStockData().slice(0, 40),
        formatter: (params: { value: unknown }) =>
            typeof params.value === 'number' ? `$${params.value.toFixed(0)}` : undefined,
    },
};

const CHART_TYPES = ['candlestick', 'hollow-candlestick', 'ohlc', 'line', 'step-line', 'hlc', 'high-low'] as const;

setupEnterpriseModules();

const byName = (a: string, b: string) => a.localeCompare(b);

describe('priceVolumePreset', () => {
    setupMockConsole();

    let chart: AgChartInstance<AgFinancialChartOptions>;

    afterEach(() => {
        if (chart != null) {
            chart.destroy();
            (chart as unknown) = undefined;
        }
        vi.restoreAllMocks();
    });

    const ctx = setupMockCanvas();

    const compare = async () => {
        await compareImageSnapshot(chart, ctx, IMAGE_SNAPSHOT_DEFAULTS);
    };

    const snapshot = async () => {
        await waitForChartStability(chart);

        return ctx.snapshot();
    };

    const compareImageDataUrl = async () => {
        await waitForChartStability(chart);
        const reference = await snapshot();

        const canvasCount = ctx.getActiveCanvasInstances().length;

        const imageURL = await chart.getImageDataURL();
        const imagePNGData = Buffer.from(imageURL.split(',')[1], 'base64');
        expect(imagePNGData).toMatchImageSnapshot(IMAGE_SNAPSHOT_DEFAULTS);

        const imageRaw = ctx.getActiveCanvasInstances()[canvasCount];
        expect(imageRaw.getContext('2d').getImageData(0, 0, imageRaw.width, imageRaw.height)).toMatchImage(reference);
    };

    // Minimal view of the (private) StatusBar label structure read by the status-bar text accessor.
    interface StatusBarLabels {
        labels: Array<{ title?: { text?: string }; value: { text?: string } }>;
    }

    const statusBarLabelText = (instance: AgChartInstance<AgFinancialChartOptions>, title: string) => {
        const statusBar = deproxy(instance).modulesManager.getModule<StatusBarLabels>('statusBar');
        return statusBar?.labels.find((label) => label.title?.text === title)?.value.text;
    };

    it.each([
        ['candlestick', 'candlestick'],
        ['hollow-candlestick', 'candlestick'],
        ['ohlc', 'ohlc'],
        ['line', 'line'],
        ['step-line', 'line'],
        ['hlc', 'hlc'],
        ['high-low', 'range-bar'],
    ] as const)(
        'gives the %s price series the fixed id `price` and the volume bars `volume`',
        async (chartType, priceType) => {
            chart = AgCharts.createFinancialChart(
                prepareFinancialTestOptions({
                    chartType,
                    data: getStockData().slice(0, 40),
                } as AgFinancialChartOptions)
            );
            await waitForChartStability(chart);

            const series = deproxy(chart).ctx.chartService.series;
            expect(series.map((s) => s.id).sort(byName)).toEqual(['price', 'volume']);
            expect(series.find((s) => s.id === 'volume')?.type).toBe('bar');
            expect(series.find((s) => s.id === 'price')?.type).toBe(priceType);
        }
    );

    it('keeps the fixed ids when the chart type is switched', async () => {
        chart = AgCharts.createFinancialChart(
            prepareFinancialTestOptions({
                chartType: 'candlestick',
                data: getStockData().slice(0, 40),
            } as AgFinancialChartOptions)
        );
        await waitForChartStability(chart);
        const ids = () =>
            deproxy(chart)
                .ctx.chartService.series.map((s) => s.id)
                .sort(byName);
        expect(ids()).toEqual(['price', 'volume']);

        await chart.updateDelta({ chartType: 'ohlc' });
        await waitForChartStability(chart);

        expect(ids()).toEqual(['price', 'volume']);
    });

    it('keeps single highlighting alongside its shared tooltip', async () => {
        chart = AgCharts.createFinancialChart(prepareFinancialTestOptions({ ...EXAMPLES.candlestick }));
        await waitForChartStability(chart);

        const { processedOptions } = deproxy(chart).chartOptions;
        expect(processedOptions.tooltip?.mode).toBe('shared');
        expect((processedOptions as AgCartesianChartOptions).highlight?.mode).toBe('single');
    });

    it.each([
        { name: 'themes the magnet defaults', theme: undefined, expected: { enabled: false, range: 20 } },
        {
            name: 'applies a theme override of the magnet',
            theme: { overrides: { common: { annotations: { magnet: { enabled: true, range: 'nearest' } } } } },
            expected: { enabled: true, range: 'nearest' },
        },
    ] as const)('$name', async ({ theme, expected }) => {
        chart = AgCharts.createFinancialChart(
            prepareFinancialTestOptions({
                ...EXAMPLES.candlestick,
                theme: theme as AgChartTheme<any, never> | undefined,
            })
        );
        await waitForChartStability(chart);

        const { processedOptions } = deproxy(chart).chartOptions;
        expect((processedOptions as AgCartesianChartOptions).annotations?.magnet).toEqual(expected);
    });

    it('gives the price, volume and volume profile series four distinct fixed ids', async () => {
        chart = AgCharts.createFinancialChart(
            prepareFinancialTestOptions({
                data: getStockData(),
                volumeProfile: { data: getRegularVolumeProfile(), upKey: 'upVolume', downKey: 'downVolume' },
            } as AgFinancialChartOptions)
        );
        await waitForChartStability(chart);

        const ids = deproxy(chart).ctx.chartService.series.map((s) => s.id);
        ids.sort(byName);
        expect(ids).toEqual(['price', 'volume', 'volumeProfileDown', 'volumeProfileUp']);
    });

    it('focuses the price series before the volume series', async () => {
        chart = AgCharts.createFinancialChart(
            prepareFinancialTestOptions({ data: getStockData().slice(0, 40) } as AgFinancialChartOptions)
        );
        await waitForChartStability(chart);

        const internal = deproxy(chart);
        await tabIntoChart(internal);
        await pressKey(internal, 'ArrowRight');
        expect(getSwapChainText()).toContain('close');
        await pressKey(internal, 'ArrowDown');
        expect(getSwapChainText()).toContain('volume');
    });

    it('leaves the navigator volume line solid when the price line is dashed', async () => {
        chart = AgCharts.createFinancialChart(
            prepareFinancialTestOptions({
                chartType: 'line',
                navigator: true,
                data: getStockData().slice(0, 40),
                theme: { overrides: { line: { series: { lineDash: 'dash' } } } },
            } as AgFinancialChartOptions)
        );
        await waitForChartStability(chart);

        expect(getSeriesOptions(chart, 1).lineDash).toEqual([6, 4]);
        expect(getMiniChartSeriesOptions(chart).lineDash).toEqual([]);
    });

    it('keeps the preset base theme under a user theme naming no base of its own', async () => {
        const options = prepareFinancialTestOptions({
            chartType: 'candlestick',
            data: getStockData().slice(0, 40),
        } as AgFinancialChartOptions);
        const theme = options.theme as AgChartTheme;
        expect(theme.baseTheme).toBeUndefined();

        chart = AgCharts.createFinancialChart(options);
        await waitForChartStability(chart);

        // `ag-financial`'s positive colour; the default theme would resolve a green of its own.
        const { statusBar } = deproxy(chart).chartOptions.processedOptions as {
            statusBar?: { positive?: { color?: string } };
        };
        expect(statusBar?.positive?.color).toBe('#089981');
    });

    it('renders a bigint volume in the status bar with full precision (AG-16608)', async () => {
        // A bigint volume must produce a Vol readout formatted identically to its number equivalent;
        // Intl.NumberFormat accepts bigint directly.
        const numberData = getStockData()
            .slice(0, 40)
            .map((d) => ({ ...d, volume: Math.round(d.volume) }));
        const bigintData = numberData.map((d) => ({ ...d, volume: BigInt(d.volume) }));

        const volumeText = async (data: unknown[]) => {
            const instance = AgCharts.createFinancialChart(
                prepareFinancialTestOptions({ chartType: 'candlestick', data } as AgFinancialChartOptions)
            );
            try {
                await waitForChartStability(instance);
                return statusBarLabelText(instance, 'Vol');
            } finally {
                instance.destroy();
            }
        };

        const bigintVolume = await volumeText(bigintData);
        const numberVolume = await volumeText(numberData);

        expect(bigintVolume).toBeTruthy();
        expect(bigintVolume).toBe(numberVolume);
    });

    it('re-points the annotations data at the grown data of an updateDelta()', async () => {
        const rows = getStockData();
        chart = AgCharts.createFinancialChart(prepareFinancialTestOptions({ data: rows.slice(0, 50) }));
        await waitForChartStability(chart);

        await chart.updateDelta({ data: rows.slice(0, 60) });
        await waitForChartStability(chart);

        const { processedOptions } = deproxy(chart).chartOptions;
        expect((processedOptions as { annotations?: { data?: unknown[] } }).annotations?.data).toHaveLength(60);
    });

    describe('#createFinancialChart', () => {
        it.each(Object.entries(EXAMPLES))(
            'for %s it should create chart instance as expected',
            async (_exampleName, example) => {
                const options: AgFinancialChartOptions = { ...example };
                prepareFinancialTestOptions(options);

                chart = AgCharts.createFinancialChart(options);
                await waitForChartStability(chart);
            }
        );

        it.each(Object.entries(EXAMPLES))(
            'for %s it should render to canvas as expected',
            async (_exampleName, example) => {
                const options: AgFinancialChartOptions = { ...example };
                prepareFinancialTestOptions(options);

                chart = AgCharts.createFinancialChart(options);
                await compare();
            }
        );

        it.each(Object.entries(EXAMPLES))(
            'for %s it should export image data url as expected (AG-12985)',
            async (_exampleName, example) => {
                const options: AgFinancialChartOptions = { ...example };
                prepareFinancialTestOptions(options);

                chart = AgCharts.createFinancialChart(options);
                await compareImageDataUrl();
            }
        );
    });

    describe('hover', () => {
        // The line and hlc price series draw a hovered marker only when their markers are on.
        const MARKERS_THEME = {
            overrides: {
                line: { series: { marker: { enabled: true } } },
                hlc: { series: { marker: { enabled: true } } },
            },
        };

        const createChart = async (chartType: (typeof CHART_TYPES)[number], theme: AgChartTheme<any, never>) => {
            chart = AgCharts.createFinancialChart(
                prepareFinancialTestOptions({ chartType, data: getStockData().slice(0, 40), theme })
            );
            await waitForChartStability(chart);
        };

        const seriesIndexOf = (id: string) => deproxy(chart).series.findIndex((series) => series.id === id);

        const highlightedShapes = () =>
            deproxy(chart).series.flatMap((_, index) =>
                collectShapes(getSeriesAt(chart, index).highlightGroup).filter((shape) => shape.visible)
            );

        const glowCount = () => highlightedShapes().filter((shape) => shape.getCastShadow('glow') != null).length;

        it.each(CHART_TYPES)('casts no glow on hovering a price item or a volume bar of %s', async (chartType) => {
            await createChart(chartType, MARKERS_THEME);

            for (const id of ['price', 'volume']) {
                await hoverDatum(chart, seriesIndexOf(id), 10);
                expect(highlightedShapes().length, id).toBeGreaterThan(0);
                expect(glowCount(), id).toBe(0);
            }
        });

        it.each<[(typeof CHART_TYPES)[number], AgChartTheme<any, never>]>([
            ['candlestick', { overrides: { candlestick: { series: { glow: { enabled: true } } } } }],
            ['line', { overrides: { line: { series: { marker: { enabled: true, glow: { enabled: true } } } } } }],
            [
                'hlc',
                {
                    overrides: {
                        hlc: {
                            series: {
                                marker: { enabled: true },
                                highlight: { highlightedItem: { glow: { enabled: true } } },
                            },
                        },
                    },
                },
            ],
        ])(
            'casts a glow on the hovered %s item when a theme override turns the glow back on',
            async (chartType, theme) => {
                await createChart(chartType, theme);

                await hoverDatum(chart, seriesIndexOf('price'), 10);
                expect(glowCount()).toBeGreaterThan(0);
            }
        );

        it('draws a hovered volume bar in the highlight fill over its up or down colour', async () => {
            await createChart('candlestick', {
                palette: { up: { fill: 'seagreen', stroke: 'gold' }, down: { fill: 'tomato', stroke: 'navy' } },
                overrides: { bar: { series: { highlight: { highlightedItem: { fill: 'orchid' } } } } },
            });

            await hoverDatum(chart, seriesIndexOf('volume'), 10);
            const shapes = collectShapes(getSeriesAt(chart, seriesIndexOf('volume')).highlightGroup);
            expect(shapes.filter((shape) => shape.visible).map((shape) => (shape as Rect).fill)).toEqual(['orchid']);
        });
    });

    describe('volumeProfile', () => {
        const VOLUME_PROFILE_EXAMPLES: Record<string, AgFinancialChartOptions> = {
            default: { data: getStockData(), volumeProfile },
            'placement left': { data: getStockData(), volumeProfile: { ...volumeProfile, placement: 'left' } },
            'width ratio': { data: getStockData(), volumeProfile: { ...volumeProfile, widthRatio: 0.25 } },
            'smaller tick size': { data: getStockData(), volumeProfile, tickSize: 1 },
            'matching tick size': { data: getStockData(), volumeProfile, tickSize: 2.5 },
            'larger tick size': { data: getStockData(), volumeProfile, tickSize: 5 },
            'single level': {
                data: getStockData(),
                volumeProfile: { ...volumeProfile, totalSegment: { enabled: true } },
                tickSize: 1000,
            },
            'total segment placement left': {
                data: getStockData(),
                volumeProfile: { ...volumeProfile, placement: 'left', totalSegment: { enabled: true } },
            },
            'total segment placement right': {
                data: getStockData(),
                volumeProfile: { ...volumeProfile, placement: 'right', totalSegment: { enabled: true } },
            },
            'irregular data': {
                data: getStockData(),
                volumeProfile: { ...volumeProfile, data: getIrregularVolumeProfile() },
            },
            'custom up and down bars': {
                data: getStockData(),
                volumeProfile: {
                    ...volumeProfile,
                    up: { fill: '#1565c0', fillOpacity: 0.7, stroke: '#0d47a1', strokeWidth: 2 },
                    down: { stroke: '#e65100' },
                },
            },
        };

        it.each(Object.entries(VOLUME_PROFILE_EXAMPLES))(
            'for %s it should render to canvas as expected',
            async (_exampleName, example) => {
                chart = AgCharts.createFinancialChart(prepareFinancialTestOptions({ ...example }));
                await compare();
            }
        );

        // The volume bars follow the palette throughout; the profile bars keep whichever of the fill and stroke they set.
        it.each<[string, Partial<AgFinancialChartOptions['volumeProfile']>]>([
            ['the palette fills and strokes', {}],
            [
                'a palette stroke under an own fill, and a palette fill under an own stroke',
                {
                    up: { fill: '#1565c0' },
                    down: { stroke: '#e65100' },
                },
            ],
        ])('should draw the volume and profile bars with %s', async (_name, bars) => {
            chart = AgCharts.createFinancialChart(
                prepareFinancialTestOptions({
                    data: getStockData(),
                    volumeProfile: { ...volumeProfile, ...bars },
                    theme: {
                        palette: {
                            up: { fill: 'seagreen', stroke: 'gold' },
                            down: { fill: 'tomato', stroke: 'navy' },
                        },
                        overrides: { bar: { series: { strokeWidth: 3 } } },
                    },
                })
            );
            await compare();
        });

        it('should keep a single level centred on the price axis when it is zoomed', async () => {
            const extents = async (initialState?: AgFinancialChartOptions['initialState']) => {
                chart = AgCharts.createFinancialChart(
                    prepareFinancialTestOptions({ ...VOLUME_PROFILE_EXAMPLES['single level'], initialState })
                );
                await waitForChartStability(chart);
                const profile = deproxy(chart).series.find((s) => s.id === 'volumeProfileUp')!;
                const [bar] = collectShapes(profile.contentGroup).filter((node) => node.visible) as Rect[];
                const [block] = totalSegmentBlocks(chart);
                chart.destroy();
                return { bar: [bar.y, bar.height], block: [block.y, block.height] };
            };

            const unzoomed = await extents();
            const zoomed = await extents({ zoom: { ratioY: { start: 0, end: 0.5 } } });
            expect(zoomed).toEqual(unzoomed);
        });

        it('should warn when a key is found in no data element', async () => {
            chart = AgCharts.createFinancialChart(
                prepareFinancialTestOptions({
                    data: getStockData(),
                    volumeProfile: { ...volumeProfile, upKey: 'nope' },
                })
            );
            await waitForChartStability(chart);

            expectWarningsCalls().toEqual([["AG Charts - the key 'nope' was not found in any data element."]]);
        });

        describe('total segment', () => {
            it.each(['left', 'right'] as const)(
                'should reserve a fixed-width strip for placement %s',
                async (placement) => {
                    chart = AgCharts.createFinancialChart(
                        prepareFinancialTestOptions({
                            data: getStockData(),
                            volumeProfile: { ...volumeProfile, placement },
                        })
                    );
                    await waitForChartStability(chart);
                    const widthWithout = deproxy(chart).seriesRect!.width;
                    expect(totalSegmentBlocks(chart)).toHaveLength(0);

                    await chart.updateDelta({ volumeProfile: { totalSegment: { enabled: true, width: 50 } } });
                    await waitForChartStability(chart);

                    const blocks = totalSegmentBlocks(chart);
                    expect(blocks.length).toBeGreaterThan(0);
                    expect(new Set(blocks.map((block) => block.width))).toEqual(new Set([50]));
                    expect(totalSegmentLabels(chart).length).toBeGreaterThan(0);
                    expect(widthWithout - deproxy(chart).seriesRect!.width).toBe(50 + 2); // the width and the default gap

                    await chart.updateDelta({ volumeProfile: { totalSegment: { enabled: false } } });
                    await waitForChartStability(chart);
                    expect(totalSegmentBlocks(chart)).toHaveLength(0);
                    expect(deproxy(chart).seriesRect!.width).toBe(widthWithout);
                }
            );

            it.each([
                ['left', 'right'],
                ['right', 'left'],
            ] as const)('should align the labels of placement %s to the %s', async (placement, textAlign) => {
                chart = AgCharts.createFinancialChart(
                    prepareFinancialTestOptions({
                        data: getStockData(),
                        volumeProfile: { ...volumeProfile, placement, totalSegment: { enabled: true } },
                    })
                );
                await waitForChartStability(chart);

                const labels = totalSegmentLabels(chart);
                expect(labels.length).toBeGreaterThan(0);
                expect(new Set(labels.map((label) => label.textAlign))).toEqual(new Set([textAlign]));
            });

            it('should only draw blocks for the levels in a zoomed range', async () => {
                const create = async (initialState?: AgFinancialChartOptions['initialState']) => {
                    chart = AgCharts.createFinancialChart(
                        prepareFinancialTestOptions({
                            data: getStockData(),
                            volumeProfile: { ...volumeProfile, totalSegment: { enabled: true } },
                            initialState,
                        })
                    );
                    await waitForChartStability(chart);
                    const count = totalSegmentBlocks(chart).length;
                    chart.destroy();
                    return count;
                };

                const all = await create();
                const zoomed = await create({ zoom: { ratioY: { start: 0.5, end: 1 } } });
                expect(zoomed).toBeGreaterThan(0);
                expect(zoomed).toBeLessThan(all);
            });
        });

        it('should leave the volume profile unselectable', async () => {
            chart = AgCharts.createFinancialChart(prepareFinancialTestOptions({ data: getStockData(), volumeProfile }));
            await waitForChartStability(chart);

            const series = deproxy(chart).ctx.chartService.series;
            expect(series).toHaveLength(4);
            expect(series.map((s) => s.isSelectionEnabled())).toEqual(series.map(() => false));
        });

        it('should render no volume profile when enabled is false', async () => {
            chart = AgCharts.createFinancialChart(
                prepareFinancialTestOptions({
                    data: getStockData(),
                    volumeProfile: { ...volumeProfile, enabled: false },
                })
            );
            await compare();
        });

        it('should read the price, up and down values from the given keys', async () => {
            const data = getRegularVolumeProfile().map(({ price, upVolume, downVolume }) => ({
                level: price,
                buys: upVolume,
                sells: downVolume,
            }));
            chart = AgCharts.createFinancialChart(
                prepareFinancialTestOptions({
                    data: getStockData(),
                    volumeProfile: { data, priceKey: 'level', upKey: 'buys', downKey: 'sells' },
                })
            );
            await compare();
        });
    });

    describe('volume profile status bar', () => {
        interface Measurable {
            text?: string;
            getBBox(): { x: number; width: number };
        }

        interface StatusBarState {
            bandLabels: Array<{ title: Measurable; value: Measurable }>;
            backgroundNode: { width: number };
        }

        interface NodeDatum {
            datumIndex: number;
            x: number;
            y: number;
            width: number;
            height: number;
            centerX?: number;
        }

        // Levels run highest price first, so index 2 is 200 and index 21 is 152.5, which has no volume.
        const LEVEL_200 = 2;
        const EMPTY_LEVEL = 21;
        const create = async (options: Partial<AgFinancialChartOptions>, width?: number) => {
            const prepared = prepareFinancialTestOptions({
                data: getStockData(),
                ...options,
            } as AgFinancialChartOptions);
            chart = AgCharts.createFinancialChart({ ...prepared, width: width ?? prepared.width });
            await waitForChartStability(chart);
        };

        const nodeCentre = (type: string, yKey: string | undefined, datumIndex: number) => {
            const series = deproxy(chart).ctx.chartService.series.find(
                (s) => s.type === type && (yKey == null || s.options.yKey === yKey)
            );
            expect(series).toBeDefined();
            const { nodeData } = (series as unknown as { contextNodeData: { nodeData: NodeDatum[] } }).contextNodeData;
            const node = nodeData.find((n) => n.datumIndex === datumIndex);
            expect(node).toBeDefined();
            const { x, y } = deproxy(chart).ctx.chartService.seriesRect!;
            return {
                x: x + (node!.centerX ?? node!.x + node!.width / 2),
                y: y + node!.y + node!.height / 2,
            };
        };

        // The pointer sits over a candle's column, at the height of a level's bar.
        const hoverCandleAtLevel = async (candleIndex: number, levelIndex: number) => {
            const { x } = nodeCentre('candlestick', undefined, candleIndex);
            const { y } = nodeCentre('bar', 'upVolume', levelIndex);
            await hoverAction(x, y)(deproxy(chart));
            await waitForChartStability(chart);
        };

        const expectProfileNotHovered = () => {
            const highlight = deproxy(chart).ctx.highlightManager.getActiveHighlight();
            expect(['upVolume', 'downVolume']).not.toContain(highlight?.yKey);
            expect(isTooltipVisible(deproxy(chart))).toBe(false);
        };

        it('should render the hovered level in the status bar', async () => {
            await create({ volumeProfile });
            await hoverCandleAtLevel(50, LEVEL_200);

            expectProfileNotHovered();
            await compare();
        });

        it('should colour the hovered level by the up and down fills', async () => {
            await create({
                volumeProfile: { ...volumeProfile, up: { fill: '#7b1fa2' }, down: { fill: '#ef6c00' } },
            });
            await hoverCandleAtLevel(50, LEVEL_200);

            await compare();
        });

        it('should size each field for the widest level, not the largest value', async () => {
            // The 200 level totals 999.00K, which is wider than the 1.00M of the largest level.
            const volumes: Record<number, [number, number]> = { 197.5: [500_000, 500_000], 200: [600_000, 399_000] };
            const data = getRegularVolumeProfile().map(({ price }) => {
                const [upVolume, downVolume] = volumes[price] ?? [50_000, 50_000];
                return { price, upVolume, downVolume };
            });
            data.push({ price: 95, upVolume: 1_000, downVolume: 1_000 });
            await create({ volumeProfile: { data, upKey: 'upVolume', downKey: 'downVolume' } });
            await hoverCandleAtLevel(50, LEVEL_200);

            const { bandLabels, backgroundNode } =
                deproxy(chart).modulesManager.getModule<StatusBarState>('statusBar')!;
            expect(bandLabels.map(({ value }) => value.text)).toEqual([
                '198.75-201.25',
                '600.00K',
                '399.00K',
                '999.00K',
            ]);

            const rightEdge = ({ x, width }: { x: number; width: number }) => x + width;
            const gaps = bandLabels.map(({ value }, i) => {
                const next = bandLabels.at(i + 1);
                return (next ? next.title.getBBox().x : backgroundNode.width) - rightEdge(value.getBBox());
            });
            expect(Math.min(...gaps)).toBeGreaterThanOrEqual(0);
        });

        describe('picking the volume profile', () => {
            // The point is inside the start of the 200 level's up bar, which grows from the right edge by default, in
            // series coordinates.
            const pick = (intent: 'tooltip' | 'highlight' | 'highlight-tooltip' | 'event' | 'context-menu') => {
                const { y } = nodeCentre('bar', 'upVolume', LEVEL_200);
                const { y: top, width } = deproxy(chart).ctx.chartService.seriesRect!;
                // The bar series are the volume, then the up and down halves of the profile.
                const [, series] = deproxy(chart).series.filter((s) => s.type === 'bar');
                return series?.pickNodes({ x: width - 5, y: y - top }, intent)?.picks.length ?? 0;
            };

            it('should pick on a click or context menu but not on hover', async () => {
                await create({ volumeProfile });

                expect({
                    tooltip: pick('tooltip'),
                    highlight: pick('highlight'),
                    'highlight-tooltip': pick('highlight-tooltip'),
                    event: pick('event'),
                    'context-menu': pick('context-menu'),
                }).toMatchInlineSnapshot(`
                  {
                    "context-menu": 1,
                    "event": 1,
                    "highlight": 0,
                    "highlight-tooltip": 0,
                    "tooltip": 0,
                  }
                `);
            });
        });

        it('should render only the hovered candle over a level without volume', async () => {
            await create({ volumeProfile });
            await hoverCandleAtLevel(50, EMPTY_LEVEL);

            await compare();
        });

        it('should render the level on a second line on a narrow chart', async () => {
            await create({ volumeProfile }, 450);
            await hoverCandleAtLevel(50, LEVEL_200);

            await compare();
        });

        it('should render the level on no more than two lines on a very narrow chart', async () => {
            await create({ volumeProfile }, 300);
            await hoverCandleAtLevel(50, LEVEL_200);

            await compare();
        });

        it('should render no level when the status bar is off', async () => {
            await create({ volumeProfile, statusBar: false });
            const { x, y } = nodeCentre('bar', 'upVolume', LEVEL_200);
            await hoverAction(x, y)(deproxy(chart));
            await waitForChartStability(chart);

            expectProfileNotHovered();
            await compare();
        });

        it('should render no level when the volume profile is disabled', async () => {
            await create({ volumeProfile: { ...volumeProfile, enabled: false } });
            const { x, y } = nodeCentre('candlestick', undefined, 50);
            await hoverAction(x, y)(deproxy(chart));
            await waitForChartStability(chart);

            await compare();
        });
    });

    describe('hlc chart type', () => {
        const HLC_EXAMPLES: Record<string, AgFinancialChartOptions> = {
            'volume and volume profile': { volume: true, volumeProfile },
            'volume only': { volume: true },
            'volume profile only': { volume: false, volumeProfile },
            'neither volume nor volume profile': { volume: false },
        };

        it.each(Object.entries(HLC_EXAMPLES))(
            'with %s it should render a single hlc series',
            async (_exampleName, example) => {
                chart = AgCharts.createFinancialChart(
                    prepareFinancialTestOptions({ chartType: 'hlc', data: getStockData(), ...example })
                );
                await compare();

                const { series } = deproxy(chart).chartOptions.processedOptions as {
                    series: Array<{
                        type: string;
                        xKey?: string;
                        highKey?: string;
                        lowKey?: string;
                        closeKey?: string;
                    }>;
                };
                const hlcSeries = series.filter((s) => s.type === 'hlc');
                expect(hlcSeries).toHaveLength(1);
                expect(hlcSeries[0]).toMatchObject({
                    xKey: 'date',
                    highKey: 'high',
                    lowKey: 'low',
                    closeKey: 'close',
                });
                expect(series.filter((s) => s.type === 'range-area' || s.type === 'line')).toHaveLength(0);
            }
        );
    });

    describe('price crosshair', () => {
        const TICK_SIZE = 2.5;
        const HOVER_YS = [180, 223, 266, 311];

        const crosshairLabel = (axisId: string) =>
            document.querySelector<HTMLElement>(
                `.ag-charts-crosshair-label[data-axis-id="${axisId}"]:not(.ag-charts-crosshair-label--hidden)`
            );

        const hoverLabels = async (options: AgFinancialChartOptions) => {
            chart = AgCharts.createFinancialChart(prepareFinancialTestOptions({ data: getStockData(), ...options }));
            await waitForChartStability(chart);
            const labels: Array<{ price?: string; priceTop?: string; date?: string }> = [];
            for (const y of HOVER_YS) {
                await hoverAction(300, y)(deproxy(chart));
                await waitForChartStability(chart);
                const priceLabel = crosshairLabel('y');
                labels.push({
                    price: priceLabel?.textContent?.trim(),
                    priceTop: priceLabel?.style.top,
                    date: crosshairLabel('x')?.textContent?.trim(),
                });
            }
            return labels;
        };

        interface CandleNode {
            centerX: number;
            y: number;
            height: number;
            datum: { open: number; close: number };
        }

        interface VolumeNode {
            x: number;
            y: number;
            width: number;
        }

        const isTickMultiple = (text: string | undefined) => {
            const ticks = Number(text) / TICK_SIZE;
            return Math.abs(ticks - Math.round(ticks)) < 1e-9;
        };

        it.each<[string, AgFinancialChartOptions]>([
            ['with volume', {}],
            ['candlestick without volume', { volume: false, chartType: 'candlestick' }],
            ['ohlc without volume', { volume: false, chartType: 'ohlc' }],
            ['hlc without volume', { volume: false, chartType: 'hlc' }],
            ['line without volume', { volume: false, chartType: 'line' }],
            ['high-low without volume', { volume: false, chartType: 'high-low' }],
        ])('snaps the price label to multiples of tickSize %s', async (_name, options) => {
            const labels = await hoverLabels({ ...options, tickSize: TICK_SIZE });
            const prices = labels.map((l) => l.price);
            expect(prices.every((price) => price != null && isTickMultiple(price))).toBe(true);
            expect(new Set(prices).size).toBeGreaterThan(1);
            expect(labels.map((l) => l.priceTop)).not.toEqual(HOVER_YS.map((y) => `${y}px`));
        });

        it.each<[string, AgFinancialChartOptions]>([
            ['without tickSize', {}],
            [
                'when theme overrides turn snap off',
                {
                    tickSize: TICK_SIZE,
                    theme: { overrides: { common: { axes: { number: { crosshair: { snap: false } } } } } },
                },
            ],
        ])('follows the pointer continuously %s', async (_name, options) => {
            const labels = await hoverLabels(options);
            expect(labels.every((l) => l.price != null)).toBe(true);
            expect(labels.map((l) => l.price).every(isTickMultiple)).toBe(false);
            expect(labels.map((l) => l.priceTop)).toEqual(HOVER_YS.map((y) => `${y}px`));
        });

        it.each(CHART_TYPES.flatMap((chartType) => [true, false].map((volume) => [chartType, volume] as const)))(
            'shows date and price crosshair labels by default for %s with volume %s',
            async (chartType, volume) => {
                const [label] = await hoverLabels({ chartType, volume });
                expect(label.price).toBeTruthy();
                expect(label.date).toBeTruthy();
            }
        );

        it.each<[string, 'number' | 'ordinal-time', boolean, boolean]>([
            ['price', 'number', false, true],
            ['date', 'ordinal-time', true, false],
        ])('hides the %s label when theme overrides disable that axis crosshair', async (_name, axis, price, date) => {
            const theme = { overrides: { common: { axes: { [axis]: { crosshair: { enabled: false } } } } } };

            const [label] = await hoverLabels({ theme });
            expect(label.price != null).toBe(price);
            expect(label.date != null).toBe(date);
        });

        it('snaps within a zoomed range', async () => {
            const labels = await hoverLabels({
                tickSize: TICK_SIZE,
                initialState: { zoom: { ratioX: { start: 0.6, end: 0.8 }, ratioY: { start: 0.4, end: 0.6 } } },
            });
            expect(labels.map((l) => l.price).every(isTickMultiple)).toBe(true);
        });

        it.each<[string, AgFinancialChartOptions, boolean]>([
            ['snapped with tickSize', { tickSize: TICK_SIZE }, true],
            ['snapped on a line chart', { tickSize: TICK_SIZE, chartType: 'line', volume: false }, true],
            [
                'continuous when theme overrides turn snap off',
                {
                    tickSize: TICK_SIZE,
                    theme: { overrides: { common: { axes: { number: { crosshair: { snap: false } } } } } },
                },
                false,
            ],
        ])('adds a horizontal line from the price axis button %s', async (_name, options, snapped) => {
            const labels = await hoverLabels(options);
            const button = document.querySelector<HTMLElement>(
                '.ag-charts-annotations__axis-button:not(.ag-charts-annotations__axis-button--hidden)'
            );
            expect(button).not.toBeNull();
            button!.click();
            await waitForChartStability(chart);

            const { annotations } = chart.getState();
            expect(annotations).toMatchObject([{ type: 'horizontal-line' }]);
            const value = annotations![0].type === 'horizontal-line' ? annotations![0].value : undefined;
            expect(Number(value).toFixed(2)).toBe(labels.at(-1)?.price);
            expect(isTickMultiple(String(value))).toBe(snapped);
        });

        it.each<[string, AgFinancialChartOptions, string[]]>([
            ['the step of the data', {}, ['0.009994', '137.123456']],
            ['the tickSize', { tickSize: 0.25 }, ['0.25', '137.12']],
            [
                'the tickSize ahead of the one of the volume profile',
                { tickSize: 0.25, volumeProfile },
                ['0.25', '137.12'],
            ],
            ['the tick size of the levels of the volume profile', { volumeProfile }, ['2.5', '137.1']],
        ])(
            'shows a price in the annotation settings at the decimals of %s, which its spinner steps by',
            async (_name, options, expected) => {
                const price = 137.123456;
                chart = AgCharts.createFinancialChart(
                    prepareFinancialTestOptions({
                        data: getStockData(),
                        ...options,
                        initialState: { annotations: [{ type: 'horizontal-line', value: price }] },
                    })
                );
                await waitForChartStability(chart);
                const { x, y, width } = getSeriesRect(chart);

                const body = await openAnnotationSettings(chart, {
                    x: x + width / 2,
                    y: y + getAxisCoordinate(chart, 'right', price),
                });

                const input = body.querySelector<HTMLInputElement>('input[aria-label="Value: Y"]')!;
                expect([input.step, input.value]).toEqual(expected);
            }
        );

        it('rounds the pointer price inside a candle rather than snapping to its values', async () => {
            chart = AgCharts.createFinancialChart(
                prepareFinancialTestOptions({ data: getStockData(), chartType: 'candlestick', tickSize: TICK_SIZE })
            );
            await waitForChartStability(chart);
            const index = deproxy(chart).series.findIndex((s) => s.type === 'candlestick');
            const candle = getSeriesNodeData<CandleNode>(chart, index)
                .filter((node) => node.centerX > 0)
                .toSorted((a, b) => b.height - a.height)[0];
            const rect = getSeriesRect(chart);
            const roundToTick = (value: number) => (Math.round(value / TICK_SIZE) * TICK_SIZE).toFixed(2);
            const top = Math.max(candle.datum.open, candle.datum.close);
            const bottom = Math.min(candle.datum.open, candle.datum.close);
            const ratios = [0.3, 0.7];

            const prices: Array<string | undefined> = [];
            for (const ratio of ratios) {
                await hoverAction(rect.x + candle.centerX, rect.y + candle.y + candle.height * ratio)(deproxy(chart));
                await waitForChartStability(chart);
                prices.push(crosshairLabel('y')?.textContent?.trim());
            }
            expect(prices).toEqual(ratios.map((ratio) => roundToTick(top - (top - bottom) * ratio)));
        });

        it.each<[string, AgFinancialChartOptions]>([
            ['with tickSize', { tickSize: TICK_SIZE }],
            [
                'with snap off',
                {
                    tickSize: TICK_SIZE,
                    theme: { overrides: { common: { axes: { number: { crosshair: { snap: false } } } } } },
                },
            ],
        ])('gives the same price over a volume bar and over the empty space beside it %s', async (_name, options) => {
            chart = AgCharts.createFinancialChart(prepareFinancialTestOptions({ data: getStockData(), ...options }));
            await waitForChartStability(chart);
            const index = deproxy(chart).series.findIndex((s) => s.id === 'volume');
            const bars = getSeriesNodeData<VolumeNode>(chart, index).filter((node) => node.x > 0);
            const [bar, neighbour] = bars
                .slice(1)
                .map((node, i) => [node, bars[i]] as const)
                .toSorted(([a, an], [b, bn]) => bn.y - b.y - (an.y - a.y))[0];
            const rect = getSeriesRect(chart);
            const y = rect.y + (bar.y + neighbour.y) / 2;

            const prices: Array<string | undefined> = [];
            for (const node of [bar, neighbour]) {
                await hoverAction(rect.x + node.x + node.width / 2, y)(deproxy(chart));
                await waitForChartStability(chart);
                prices.push(crosshairLabel('y')?.textContent?.trim());
            }
            expect(prices[0]).toBeDefined();
            expect(prices[1]).toBe(prices[0]);
        });

        it('leaves the date label unchanged', async () => {
            const snapped = await hoverLabels({ tickSize: TICK_SIZE });
            chart.destroy();
            const continuous = await hoverLabels({});
            expect(snapped.map((l) => l.date)).toEqual(continuous.map((l) => l.date));
            expect(snapped.every((l) => l.date != null)).toBe(true);
        });
    });

    describe('annotation axis button', () => {
        it.each([
            ['by default', {}, true],
            ['with the toolbar', { toolbar: true }, true],
            ['not without the toolbar', { toolbar: false }, false],
            [
                'not when a theme disables it',
                { theme: { overrides: { common: { annotations: { axesButtons: { enabled: false } } } } } },
                false,
            ],
        ] as const)('shows the y axis button %s', async (_name, options, y) => {
            chart = AgCharts.createFinancialChart(
                prepareFinancialTestOptions({ data: getStockData().slice(0, 40), ...options })
            );
            await waitForChartStability(chart);

            expect(hasAnnotationAxisButton(chart, 'y')).toBe(y);
            expect(hasAnnotationAxisButton(chart, 'x')).toBe(false);
        });
    });

    describe('annotation axes', () => {
        const data = getStockData().slice(0, 40);
        const at = (index: number, y: number) => ({
            x: { __type: 'date' as const, value: data[index].date.toISOString() },
            y,
        });
        // Both dates are before the clocks change in London, so their labels carry no hour.
        const [start, end] = [at(5, 130), at(14, 138)];

        // The labels and shading take the annotation colour, which is blue in the financial themes.
        it('shows the axis labels and shading of annotations that are not selected', async () => {
            chart = AgCharts.createFinancialChart(
                prepareFinancialTestOptions({
                    data,
                    theme: {
                        overrides: {
                            common: {
                                annotations: { axisLabel: { visible: 'always' } },
                            },
                        },
                    },
                    initialState: { annotations: [{ type: 'line', start, end }] },
                })
            );
            await waitForChartStability(chart);

            await compare();
        });

        // In a dark Opal theme the annotation colour resolves to white, so the axis label and
        // comment box text must take a contrasting colour rather than matching it.
        it('keeps the axis label and comment box text readable in a dark theme', async () => {
            chart = AgCharts.createFinancialChart(
                prepareFinancialTestOptions({
                    data,
                    theme: {
                        baseTheme: 'ag-opal-dark',
                        overrides: {
                            common: {
                                annotations: { axisLabel: { visible: 'always' } },
                            },
                        },
                    },
                    initialState: {
                        annotations: [
                            { type: 'line', start, end },
                            { type: 'comment', x: start.x, y: 134, text: 'Comment' },
                        ],
                    },
                })
            );
            await waitForChartStability(chart);

            await compare();
        });

        // Every text the preset draws on an annotation-coloured or measurer fill, in one chart per theme.
        // The other non-Opal dark themes resolve the same annotation colours as ag-default-dark.
        it.each(['ag-default-dark', 'ag-financial-dark', 'ag-opal-dark', 'ag-opal'] as const)(
            'draws the text of the annotations against their fills in %s',
            async (baseTheme) => {
                chart = AgCharts.createFinancialChart(
                    prepareFinancialTestOptions({
                        data,
                        theme: {
                            baseTheme,
                            params: {},
                        },
                        initialState: {
                            annotations: [
                                { type: 'line', start, end, axisLabel: { visible: 'always' } },
                                { type: 'comment', ...at(1, 128), text: 'Comment' },
                                { type: 'quick-date-price-range', start: at(16, 134), end: at(22, 142) },
                                { type: 'quick-date-price-range', start: at(23, 138), end: at(28, 128) },
                                { type: 'fibonacci-retracement', start: at(34, 143.5), end: at(39, 135.5) },
                            ],
                        },
                    })
                );
                await waitForChartStability(chart);

                await compare();
            }
        );
    });

    describe('lastPriceLine', () => {
        const rows = getStockData();
        const data = rows.slice(0, 40);

        it.each<[string, AgFinancialChartOptions]>([
            ['true', { lastPriceLine: true }],
            ['an up bar', { lastPriceLine: true, data: rows.slice(0, 42) }],
            // Down by its open, which is not given here, but up from the previous close
            [
                'a bar with no open',
                {
                    lastPriceLine: true,
                    chartType: 'line',
                    data: rows.slice(0, 36).map(({ open: _open, ...row }) => row),
                },
            ],
            [
                'styled',
                {
                    lastPriceLine: {
                        stroke: 'orange',
                        strokeWidth: 3,
                        lineDash: 'dash',
                        axisLabel: { fill: 'purple' },
                    },
                },
            ],
            [
                'without the toolbar, beside the annotations',
                {
                    lastPriceLine: true,
                    toolbar: false,
                    initialState: { annotations: [{ type: 'horizontal-line', value: 130 }] },
                },
            ],
            ['at the close of a line chart', { lastPriceLine: true, chartType: 'line' }],
            ['at the close of a high-low chart', { lastPriceLine: true, chartType: 'high-low' }],
            [
                'hidden when the close is out of the visible range',
                { lastPriceLine: true, initialState: { zoom: { ratioX: { start: 0, end: 0.3 } } } },
            ],
            // The line cannot be selected, so the visibility of the axis labels of annotations does not apply to it.
            ...(['never', 'selected'] as const).map((visible): [string, AgFinancialChartOptions] => [
                `the axis labels of annotations are '${visible}'`,
                {
                    lastPriceLine: true,
                    theme: { overrides: { common: { annotations: { axisLabel: { visible } } } } },
                },
            ]),
        ])('draws a line at the last close when %s', async (_name, options) => {
            chart = AgCharts.createFinancialChart(prepareFinancialTestOptions({ data, ...options }));
            await compare();
        });

        it('moves the line when the data is updated', async () => {
            chart = AgCharts.createFinancialChart(prepareFinancialTestOptions({ data, lastPriceLine: true }));
            await waitForChartStability(chart);

            await chart.updateDelta({ data: rows.slice(0, 41) });
            await compare();
        });

        it('is not cleared with the annotations by Clear All, and is not part of their state', async () => {
            chart = AgCharts.createFinancialChart(
                prepareFinancialTestOptions({
                    data,
                    lastPriceLine: true,
                    initialState: { annotations: [{ type: 'horizontal-line', value: 130 }] },
                })
            );
            await waitForChartStability(chart);
            // Only the annotation drawn, not the line
            expect(chart.getState().annotations).toHaveLength(1);

            deproxy(chart).ctx.agDocument.body.querySelector<HTMLElement>('button[title="Clear All"]')!.click();
            await waitForChartStability(chart);

            expect(chart.getState().annotations ?? []).toEqual([]);
            await compare();
        });

        it.each<[string, AgFinancialChartOptions]>([
            ['is not set', {}],
            ['is false', { lastPriceLine: false }],
            ['is disabled', { lastPriceLine: { enabled: false } }],
        ])('is not enabled when it %s', (_name, options) => {
            const { annotations } = priceVolume(
                { data, ...options },
                undefined,
                () => ({}) as ChartTheme,
                undefined,
                testLogger
            ) as { annotations?: { lastPriceLine?: unknown } };

            expect(annotations?.lastPriceLine).toBeUndefined();
        });
    });

    describe('toolbar button theme override (AG-17364)', () => {
        const userButtons: AgAnnotationsToolbarButton[] = [
            { icon: 'trend-line-drawing', tooltip: 'toolbarAnnotationsLineAnnotations', value: 'line-menu' },
            { icon: 'text-annotation', tooltip: 'toolbarAnnotationsTextAnnotations', value: 'text-menu' },
            { icon: 'delete', tooltip: 'toolbarAnnotationsClearAll', value: 'clear' },
        ];

        const presetButtons = (overrides?: AgThemeOverrides) =>
            priceVolume({ data: getStockData() }, undefined, () => ({}) as ChartTheme, overrides, testLogger)
                .annotations?.toolbar?.buttons;

        it('prefers the user-specified buttons from the theme overrides', () => {
            const buttons = presetButtons({
                common: { annotations: { toolbar: { buttons: userButtons } } },
            });
            expect(buttons).toEqual(userButtons);
        });

        it('falls back to the seven default buttons without an override', () => {
            expect(presetButtons()).toHaveLength(7);
            expect(presetButtons({ common: {} })).toHaveLength(7);
        });

        it('includes the magnet switch by default, before the clear button', () => {
            const buttons = presetButtons();
            expect(buttons?.slice(-2)).toMatchObject([{ value: 'magnet' }, { value: 'clear' }]);
            expect(buttons?.at(-2)).toMatchObject({
                type: 'switch',
                icon: 'no-magnet',
                checkedOverrides: { icon: 'magnet' },
            });
        });
    });
});
