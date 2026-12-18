import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AgChartInstance, AgChartOptions, AgContextMenuItem, AgContextMenuItemShowOn } from 'ag-charts-community';
import { AgCharts, _ModuleSupport } from 'ag-charts-community';
import {
    clickAction,
    clickElementAction,
    computeLegendBBox,
    contextMenuAction,
    contextMenuElementAction,
    deproxy,
    expectWarningsCalls,
    focusElementAction,
    focusOutsideChartAction,
    getCrossLinesPlugin,
    getLegendItemCursors,
    getSeriesAt,
    getSeriesNodeData,
    hoverAction,
    longTapAction,
    openLegendItemContextMenu,
    setupMockCanvas,
    setupMockConsole,
    setupMockPointerEvent,
    waitForChartStability,
} from 'ag-charts-community-test';
import { ChartAxisDirection, Transformable } from 'ag-charts-core';
import { CANVAS_HEIGHT, CANVAS_WIDTH, Caster } from 'ag-charts-test';

import { pointOnPolarCrossLine, polarCanvasPoint, polarCrossLineAt } from '../../test/polarCrossLines';
import { createEnterpriseChart, findContextMenuItem, prepareEnterpriseTestOptions } from '../../test/utils';
import { DEFAULT_CONTEXT_MENU_CLASS } from './contextMenuStyles';

// The bar-shaped datums of the histogram and bar series the tests click on.
interface BarNodeDatum {
    x: number;
    y: number;
    width: number;
    height: number;
}

describe('Context Menu', () => {
    setupMockConsole();
    setupMockCanvas();
    setupMockPointerEvent();

    let chart: AgChartInstance;

    const EXAMPLE_OPTIONS: AgChartOptions = {
        data: [
            { x: 0, y: 15 },
            { x: 1, y: 50 },
            { x: 2, y: 25 },
            { x: 3, y: 75 },
            { x: 4, y: 50 },
            { x: 5, y: 25 },
            { x: 6, y: 50 },
            { x: 7, y: 75 },
        ],
        series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
        contextMenu: {
            enabled: true,
        },
        legend: {},
    };

    const HISTOGRAM_OPTIONS: AgChartOptions = {
        data: [{ x: 2 }, { x: 5 }, { x: 8 }, { x: 35 }],
        series: [
            {
                type: 'histogram',
                xKey: 'x',
                bins: [
                    [0, 10],
                    [10, 20],
                    [20, 30],
                    [30, 40],
                ],
            },
        ],
        contextMenu: { enabled: true },
    };

    // `contextMenu.getItems()` receives the axis values under the pointer via its `coordinates` param.
    // Nine-decimal x labels are used so that the axis labels overhang the series area by a wide margin.
    const coordinatesOptions = (listeners?: { xAxisClick: () => void; yAxisClick: () => void }): AgChartOptions => ({
        data: Array.from({ length: 4 }, (_, i) => ({ x: i / 5, y: i * 2 })),
        axes: {
            x: {
                type: 'number',
                label: { collision: { alwaysShow: true }, rotation: 0, format: '#{0.9f}' },
                listeners: { click: listeners?.xAxisClick ?? (() => {}) },
            },
            y: { type: 'number', listeners: { click: listeners?.yAxisClick ?? (() => {}) } },
        },
        series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
        contextMenu: { enabled: true },
    });

    const CROSS_LINE_OPTIONS: AgChartOptions = {
        data: Array.from({ length: 4 }, (_, i) => ({ x: i, y: i * 2 })),
        axes: {
            x: {
                type: 'number',
                crossLines: [
                    {
                        id: 'threshold',
                        type: 'line',
                        value: 1.5,
                        // `top` sits the label above the series area, on the container widget.
                        label: { text: 'Threshold', placement: 'top' },
                    },
                ],
            },
            y: { type: 'number' },
        },
        series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
        contextMenu: { enabled: true },
    };

    // Canvas-space click points, read from the laid-out chart purely to place the pointer.
    function datumCanvasPoint(datumIndex: number) {
        const node = getSeriesNodeData(chart)[datumIndex];
        expect(node).toBeDefined();
        return Transformable.toCanvasPoint(getSeriesAt(chart).contentGroup, node.point!.x, node.point!.y);
    }

    function seriesAreaCentre() {
        const seriesRect = deproxy(chart).seriesRect;
        expect(seriesRect).toBeDefined();
        const { x, y, width, height } = seriesRect!;
        return { x: x + width / 2, y: y + height / 2 };
    }

    // The centre of an axis's own interactive region. Paired with a coordinate from `seriesAreaCentre()`,
    // this aims at the same place along the axis as the series-area click, but through the axis's dispatch.
    function axisBandCentre(direction: ChartAxisDirection) {
        const axis = new Caster(deproxy(chart).axes.find((a) => a.direction === direction))
            .cast(_ModuleSupport.Axis)
            .findProperty('getCanvasBounds')
            .castProperty('getCanvasBounds', Function).value;
        const { x, y, width, height } = axis.getCanvasBounds();
        return { x: x + width / 2, y: y + height / 2 };
    }

    // Centre of the first cross line's label on the given axis.
    function crossLineLabelCentre(direction: ChartAxisDirection) {
        const axis = deproxy(chart).axes.find((a) => a.direction === direction)!;
        const [crossLine] = getCrossLinesPlugin(axis)?.getInstances() ?? [];
        expect(crossLine).toBeDefined();
        const { labelGroup } = crossLine;
        const { x, y, width, height } = Transformable.toCanvas(labelGroup);
        return { x: x + width / 2, y: y + height / 2 };
    }

    const TITLE_OPTIONS: AgChartOptions = {
        ...EXAMPLE_OPTIONS,
        title: { enabled: true, text: 'Captioned Chart' },
    };

    function histogramBinCentre(datumIndex: number) {
        const node = getSeriesNodeData<BarNodeDatum>(chart)[datumIndex];
        const { canvasX, canvasY } = Transformable.toCanvasPoint(
            getSeriesAt(chart).contentGroup,
            node.x + node.width / 2,
            node.y + node.height / 2
        );
        return { x: canvasX, y: canvasY };
    }

    function legendItemPoint() {
        const legendBBox = computeLegendBBox(deproxy(chart));
        return { x: legendBBox.x + 2, y: legendBBox.y + 2 };
    }

    function titleCentre() {
        const { x, y, width, height } = Transformable.toCanvas(deproxy(chart).title.node);
        return { x: x + width / 2, y: y + height / 2 };
    }

    const cx = CANVAS_WIDTH / 2;
    const cy = CANVAS_HEIGHT / 2;

    const chartOptions = (
        contextMenuOptions?: AgChartOptions['contextMenu'],
        baseOptions: AgChartOptions = EXAMPLE_OPTIONS
    ): AgChartOptions => ({
        ...baseOptions,
        contextMenu: { ...baseOptions.contextMenu, ...(contextMenuOptions ?? {}) },
    });

    afterEach(() => {
        if (chart != null) {
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    const compare = async () => {
        await waitForChartStability(chart);
        expect(document.body.getElementsByClassName(DEFAULT_CONTEXT_MENU_CLASS)).toMatchSnapshot();
    };

    it('should initially be hidden', async () => {
        chart = await createEnterpriseChart(chartOptions());
        await compare();
    });

    describe('should show the default actions', () => {
        it('mouse', async () => {
            chart = await createEnterpriseChart(chartOptions());
            await contextMenuAction(cx, cy)(chart);
            await compare();
        });
        it('touch', async () => {
            chart = await createEnterpriseChart(chartOptions());
            await longTapAction(cx, cy)(chart);
            await compare();
        });
    });

    it('cancels the default action of the finger lift that ends a touch long-press on the legend', async () => {
        chart = await createEnterpriseChart(chartOptions());
        const liftDefaultPrevented: boolean[] = [];
        const onTouchEnd = (event: TouchEvent) => liftDefaultPrevented.push(event.defaultPrevented);
        document.addEventListener('touchend', onTouchEnd);
        try {
            await longTapAction(410, 575)(chart);
        } finally {
            document.removeEventListener('touchend', onTouchEnd);
        }
        expect(liftDefaultPrevented).toEqual([true]);
    });

    describe('should show the legend actions', () => {
        it('mouse', async () => {
            chart = await createEnterpriseChart(chartOptions());
            await contextMenuAction(410, 575)(chart);
            await compare();
        });
        it('touch', async () => {
            chart = await createEnterpriseChart(chartOptions());
            await longTapAction(410, 575)(chart);
            await compare();
        });
    });

    it('falls back to English for menu items omitted from a partial localeText', async () => {
        chart = await createEnterpriseChart({
            ...chartOptions(),
            locale: { localeText: { contextMenuToggleSeriesVisibility: 'Show or Hide' } },
        });
        await contextMenuAction(410, 575)(chart);
        await waitForChartStability(chart);

        expect(findContextMenuItem('Show or Hide').textContent).toBe('Show or Hide');
        expect(findContextMenuItem('Download').textContent).toBe('Download');
    });

    it('shows custom image, font and built-in item icons', async () => {
        const customItem: AgContextMenuItem = { label: 'Custom', icon: { type: 'image', svg: '<svg/>' } };
        const namedItem: AgContextMenuItem = { label: 'Named', icon: 'delete' };
        const fontItem: AgContextMenuItem = {
            label: 'Font',
            icon: { type: 'font', content: '\u2605', family: [{ googleFont: 'Roboto' }, 'serif'] },
        };
        chart = await createEnterpriseChart(chartOptions({ items: [customItem, namedItem, fontItem] }));
        await contextMenuAction(cx, cy)(chart);
        await waitForChartStability(chart);

        const customIcon = findContextMenuItem('Custom').querySelector<HTMLElement>('.ag-charts-icon');
        expect(customIcon?.style.getPropertyValue('--icon')).toContain('data:image/svg+xml');
        expect(findContextMenuItem('Named').querySelector('.ag-charts-icon-delete')).not.toBeNull();
        const fontIcon = findContextMenuItem('Font').querySelector<HTMLElement>('.ag-charts-icon-font');
        expect(fontIcon?.textContent).toBe('\u2605');
        expect(fontIcon?.style.fontFamily).toBe('Roboto, serif');
    });

    it.each([
        ['neither', { type: 'image' }],
        ['both', { type: 'image', svg: '<svg/>', url: 'icon.svg' }],
    ] as const)('warns about an image icon with %s of `svg` and `url`', async (_, icon) => {
        chart = await createEnterpriseChart(chartOptions({ items: [{ label: 'Custom', icon }] }));

        expectWarningsCalls().toHaveLength(1);
    });

    describe('legend highlight state', () => {
        it('clears highlight when opening menu', async () => {
            chart = await createEnterpriseChart(chartOptions());
            const chartInstance = deproxy(chart);
            const highlightManager = chartInstance.ctx.highlightManager;
            const legendBBox = computeLegendBBox(chartInstance);
            const x = legendBBox.x + 2;
            const y = legendBBox.y + 2;

            await hoverAction(x, y)(chart);
            await waitForChartStability(chart);
            expect(highlightManager.getActiveHighlight()).toBeDefined();

            await contextMenuAction(x, y)(chart);
            await waitForChartStability(chart);

            expect(highlightManager.getActiveHighlight()).toBeUndefined();
        });

        it('does not leave highlight after toggling visibility', async () => {
            chart = await createEnterpriseChart(chartOptions());
            const chartInstance = deproxy(chart);
            const highlightManager = chartInstance.ctx.highlightManager;
            const legendBBox = computeLegendBBox(chartInstance);
            const x = legendBBox.x + 2;
            const y = legendBBox.y + 2;

            await clickAction(x, y)(chart);
            await waitForChartStability(chart);
            expect(highlightManager.getActiveHighlight()).toBeUndefined();

            await contextMenuAction(x, y)(chart);
            await waitForChartStability(chart);

            const toggleVisibilityItem = findContextMenuItem('Toggle Visibility');

            toggleVisibilityItem.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            await waitForChartStability(chart);

            expect(highlightManager.getActiveHighlight()).toBeUndefined();
        });
    });

    describe('menu container', () => {
        function menuContainer() {
            const container = document.body.getElementsByClassName(DEFAULT_CONTEXT_MENU_CLASS).item(0);
            return new Caster(container).cast(HTMLElement).value;
        }

        function menuItems() {
            return Array.from(document.body.getElementsByClassName(`${DEFAULT_CONTEXT_MENU_CLASS}__item`));
        }

        it('closes when focus moves outside the menu', async () => {
            chart = await createEnterpriseChart(chartOptions());
            await contextMenuAction(cx, cy)(chart);
            await waitForChartStability(chart);
            expect(menuContainer().style.display).toBe('block');

            await focusOutsideChartAction()(chart);

            expect(menuContainer().style.display).toBe('none');
            expect(menuItems()).toHaveLength(0);
        });

        it('stays open when focus moves between its items', async () => {
            chart = await createEnterpriseChart(
                chartOptions({
                    items: [
                        { label: 'One', action() {} },
                        { label: 'Two', action() {} },
                    ],
                })
            );
            await contextMenuAction(cx, cy)(chart);
            await waitForChartStability(chart);
            const [, second] = menuItems();

            await focusElementAction(second)(chart);

            expect(menuContainer().style.display).toBe('block');
            expect(menuItems()).toHaveLength(2);
        });

        it('suppresses the browser context menu over the open menu', async () => {
            chart = await createEnterpriseChart(chartOptions());
            await contextMenuAction(cx, cy)(chart);
            await waitForChartStability(chart);
            const [item] = menuItems();

            const event = await contextMenuElementAction(item)(chart);

            expect(event.defaultPrevented).toBe(true);
        });

        it('shows one copy of its items and submenus however often it is opened', async () => {
            const action = vi.fn();
            chart = await createEnterpriseChart(
                chartOptions({
                    items: [
                        { label: 'More', items: [{ label: 'Nested', action }] },
                        'separator',
                        { label: 'Other', action() {} },
                    ],
                })
            );
            await contextMenuAction(cx, cy)(chart);
            await contextMenuAction(cx, cy)(chart);
            await contextMenuAction(cx, cy)(chart);

            await clickElementAction(findContextMenuItem('More'))(chart);

            const byRole = (role: string) => Array.from(document.body.querySelectorAll(`[role="${role}"]`));
            expect(byRole('menu')).toHaveLength(2);
            expect(byRole('menuitem').map(({ textContent }) => textContent)).toEqual(['More', 'Nested', 'Other']);
            expect(byRole('separator')).toHaveLength(1);
            await clickElementAction(findContextMenuItem('Nested'))(chart);
            expect(action).toHaveBeenCalledTimes(1);
        });

        it('does not open over the validation overlay panel', async () => {
            chart = await createEnterpriseChart({
                data: EXAMPLE_OPTIONS.data,
                series: [{ type: 'bar', xKey: 'x', yKey: 'y', strokeWidth: -5 }],
                contextMenu: { enabled: true },
                validations: { showOverlayOn: ['warning'] },
            });
            const panel = document.body.querySelector('.ag-charts-validation-overlay__panel');
            expect(panel).not.toBeNull();

            await contextMenuElementAction(panel!)(chart);

            expect(menuItems()).toHaveLength(0);
            expectWarningsCalls().toMatchInlineSnapshot(`
              [
                [
                  "AG Charts - Option \`series[0].strokeWidth\` cannot be set to \`-5\`; expecting a number greater than or equal to 0, ignoring.",
                ],
              ]
            `);
        });
    });

    describe('series-node getItems datums (AG-17546)', () => {
        const nodeCanvasPoint = (datumIndex: number) => {
            const node = getSeriesNodeData<BarNodeDatum>(chart)[datumIndex];
            return Transformable.toCanvasPoint(
                getSeriesAt(chart).contentGroup,
                node.x + node.width / 2,
                node.y + node.height / 2
            );
        };

        it('passes the bin source rows to getItems as datums', async () => {
            const getItems = vi.fn((_params: any) => []);
            chart = await createEnterpriseChart(chartOptions({ enabled: true, getItems }, HISTOGRAM_OPTIONS));

            const { canvasX: x, canvasY: y } = nodeCanvasPoint(0);
            await contextMenuAction(x, y)(chart);
            await waitForChartStability(chart);

            expect(getItems).toHaveBeenCalledTimes(1);
            const params = getItems.mock.calls[0][0];
            // datums exposes every row grouped into the bin; datum is undefined for a bin.
            expect(params.datums).toHaveLength(3);
            expect(params.datums).toEqual(expect.arrayContaining([{ x: 2 }, { x: 5 }, { x: 8 }]));
            expect(params.datum).toBeUndefined();
        });

        it('leaves datums undefined for a 1:1 series node', async () => {
            const getItems = vi.fn((_params: any) => []);
            chart = await createEnterpriseChart(chartOptions({ enabled: true, getItems }));

            const { canvasX: x, canvasY: y } = nodeCanvasPoint(3);
            await contextMenuAction(x, y)(chart);
            await waitForChartStability(chart);

            expect(getItems).toHaveBeenCalledTimes(1);
            const params = getItems.mock.calls[0][0];
            expect(params.datum).toEqual({ x: 3, y: 75 });
            expect(params.datums).toBeUndefined();
        });
    });

    describe('series-node datum with overlapping nodes (AG-19428)', () => {
        const OVERLAP_DATA = [
            { x: 0, y: 0, id: 'low' },
            { x: 1, y: 1, id: 'A1' },
            { x: 1, y: 1, id: 'A2' },
            { x: 1, y: 1, id: 'A3' },
            { x: 2, y: 2, id: 'high' },
        ];

        it.each<[string, AgChartOptions]>([
            ['a single series', { data: OVERLAP_DATA, series: [{ type: 'scatter', xKey: 'x', yKey: 'y' }] }],
            [
                'another series picked first',
                {
                    series: [
                        { type: 'scatter', xKey: 'x', yKey: 'y', yName: 'A', data: OVERLAP_DATA },
                        { type: 'scatter', xKey: 'x', yKey: 'y', yName: 'B', data: [{ x: 1, y: 1, id: 'B1' }] },
                    ],
                },
            ],
        ])('acts on the node the tooltip was paged to, with %s', async (_name, baseOptions) => {
            const action = vi.fn();
            const getItems = vi.fn((_params: any): AgContextMenuItem[] => [
                { type: 'action', label: 'Open', showOn: 'series-node', action },
            ]);
            let pagedId: string | undefined;
            chart = await createEnterpriseChart(
                chartOptions(
                    { enabled: true, getItems },
                    {
                        ...baseOptions,
                        tooltip: { mode: 'shared', pagination: true },
                        listeners: { activeChange: ({ datum }: { datum?: { id: string } }) => (pagedId = datum?.id) },
                    }
                )
            );

            const { canvasX: x, canvasY: y } = datumCanvasPoint(1);
            await hoverAction(x, y)(chart);
            await waitForChartStability(chart);
            for (let i = 0; i < 4 && pagedId !== 'A3'; i++) {
                await clickAction(x, y)(chart);
                await waitForChartStability(chart);
            }
            expect(pagedId).toBe('A3');

            await contextMenuAction(x, y)(chart);
            await waitForChartStability(chart);

            expect(getItems).toHaveBeenCalledTimes(1);
            const params = getItems.mock.calls[0][0];
            expect(params.datum).toEqual({ x: 1, y: 1, id: 'A3' });
            const nodeDatums = params.allShowOnParams
                .filter((p: { showOn: string }) => p.showOn === 'series-node')
                .map((p: { datum: { id: string } }) => p.datum.id);
            expect(nodeDatums).toEqual(expect.arrayContaining(['A1', 'A2', 'A3']));

            findContextMenuItem('Open').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            await waitForChartStability(chart);

            expect(action).toHaveBeenCalledTimes(1);
            expect(action.mock.calls[0][0].datum).toEqual({ x: 1, y: 1, id: 'A3' });
        });
    });

    describe('series-node items on a markerless series (AG-10226)', () => {
        const MARKERLESS_LINE_OPTIONS: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            series: [{ type: 'line', xKey: 'x', yKey: 'y', marker: { enabled: false } }],
        };

        it('surfaces series-node items carrying the picked datum', async () => {
            const action = vi.fn();
            const items: AgContextMenuItem[] = [{ type: 'action', label: 'Node Item', showOn: 'series-node', action }];
            chart = await createEnterpriseChart(chartOptions({ enabled: true, items }, MARKERLESS_LINE_OPTIONS));

            const { canvasX: x, canvasY: y } = datumCanvasPoint(4);
            await contextMenuAction(x, y)(chart);
            await waitForChartStability(chart);

            const nodeItem = findContextMenuItem('Node Item');

            nodeItem.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            await waitForChartStability(chart);

            expect(action).toHaveBeenCalledTimes(1);
            expect(action.mock.calls[0][0].datum).toEqual({ x: 4, y: 50 });
        });

        it('passes the picked datum to getItems under the series-node scope', async () => {
            const getItems = vi.fn((_params: any) => []);
            chart = await createEnterpriseChart(chartOptions({ enabled: true, getItems }, MARKERLESS_LINE_OPTIONS));

            const { canvasX: x, canvasY: y } = datumCanvasPoint(4);
            await contextMenuAction(x, y)(chart);
            await waitForChartStability(chart);

            expect(getItems).toHaveBeenCalledTimes(1);
            const params = getItems.mock.calls[0][0];
            expect(params.showOn).toBe('series-node');
            expect(params.datum).toEqual({ x: 4, y: 50 });
        });
    });

    describe('legend-item without toggleSeries (AG-17832)', () => {
        it('shows legend-item items when toggleSeries is false', async () => {
            chart = await createEnterpriseChart(
                chartOptions(
                    {
                        enabled: true,
                        items: [
                            { type: 'action', label: 'Always Item', showOn: 'always', action: () => {} },
                            { type: 'action', label: 'Legend Item', showOn: 'legend-item', action: () => {} },
                        ],
                    },
                    { ...EXAMPLE_OPTIONS, legend: { toggleSeries: false } }
                )
            );

            const chartInstance = deproxy(chart);
            const legendBBox = computeLegendBBox(chartInstance);
            await contextMenuAction(legendBBox.x + 2, legendBBox.y + 2)(chart);
            await waitForChartStability(chart);

            const labels = Array.from(
                document.body.getElementsByClassName(
                    `${DEFAULT_CONTEXT_MENU_CLASS}__item`
                ) as HTMLCollectionOf<HTMLElement>
            ).map((item) => item.textContent);

            expect(labels.some((label) => label?.includes('Legend Item'))).toBe(true);
            expect(labels.some((label) => label?.includes('Always Item'))).toBe(true);
        });

        it.each<{ name: string; options: AgChartOptions }>([
            {
                name: 'a bar legend with toggleSeries off',
                options: { ...EXAMPLE_OPTIONS, legend: { toggleSeries: false } },
            },
            {
                name: 'the default waterfall legend',
                options: {
                    data: EXAMPLE_OPTIONS.data,
                    series: [{ type: 'waterfall', xKey: 'x', yKey: 'y' }],
                    contextMenu: { enabled: true },
                },
            },
        ])('shows the default cursor but still opens the menu on $name', async ({ options }) => {
            chart = await createEnterpriseChart(options);

            const cursors = getLegendItemCursors(chart);
            expect(cursors.length).toBeGreaterThan(0);
            expect(new Set(cursors)).toEqual(new Set(['default']));

            await openLegendItemContextMenu(chart, 0);
            expect(findContextMenuItem('Download')).toBeDefined();
        });
    });

    it('submenu cycle detection', () => {
        const subsubmenu: Exclude<AgContextMenuItem, string> = { label: 'subsubmenu', items: [] };
        const contextMenu: AgChartOptions['contextMenu'] = {
            items: [
                'defaults',
                'separator',
                { type: 'action', label: 'my action', action: () => {} },
                {
                    label: 'my submenu',
                    items: [{ type: 'action', label: 'subaction', action: () => {} }, subsubmenu],
                },
            ],
        };
        subsubmenu.items = contextMenu.items;
        // Bespoke: the warnings are asserted synchronously, before the chart has settled.
        chart = AgCharts.create(prepareEnterpriseTestOptions({ ...EXAMPLE_OPTIONS, contextMenu }));
        expectWarningsCalls().toMatchSnapshot();
    });

    describe('coordinates param', () => {
        let getItems: ReturnType<typeof vi.fn>;
        let xAxisClick: ReturnType<typeof vi.fn>;
        let yAxisClick: ReturnType<typeof vi.fn>;

        async function contextMenuAtSeriesAreaCentre() {
            const { x, y } = seriesAreaCentre();
            await contextMenuAction(x, y)(chart);
            await waitForChartStability(chart);
        }

        beforeEach(async () => {
            getItems = vi.fn(({ defaultItems }) => defaultItems);
            xAxisClick = vi.fn();
            yAxisClick = vi.fn();
            chart = await createEnterpriseChart(
                chartOptions({ enabled: true, getItems }, coordinatesOptions({ xAxisClick, yAxisClick }))
            );
        });

        // A few pixels of coordinate-frame error is enough to shift these values, and the default `closeTo`
        // tolerance would hide it.
        const veryCloseTo = (value: number) => expect.closeTo(value, 4);

        // Domains are 0..0.6 on x and 0..6 on y, so the series-area centre is exactly 0.3 and 3; every branch aims
        // at that same position and must report it through its own callback.
        it('reports the axis values under the pointer', async () => {
            await contextMenuAtSeriesAreaCentre();

            expect(getItems).toHaveBeenCalledWith(
                expect.objectContaining({
                    coordinates: expect.objectContaining({
                        x: expect.objectContaining({ value: veryCloseTo(0.3) }),
                        y: expect.objectContaining({ value: veryCloseTo(3) }),
                    }),
                })
            );
        });

        it('the x-axis context menu reports the same value', async () => {
            await contextMenuAction(seriesAreaCentre().x, axisBandCentre(ChartAxisDirection.X).y)(chart);
            await waitForChartStability(chart);

            expect(getItems).toHaveBeenCalledWith(expect.objectContaining({ showOn: 'axis', value: veryCloseTo(0.3) }));
        });

        it('the y-axis context menu reports the same value', async () => {
            await contextMenuAction(axisBandCentre(ChartAxisDirection.Y).x, seriesAreaCentre().y)(chart);
            await waitForChartStability(chart);

            expect(getItems).toHaveBeenCalledWith(expect.objectContaining({ showOn: 'axis', value: veryCloseTo(3) }));
        });

        it('the x-axis click listener reports the same value', async () => {
            await clickAction(seriesAreaCentre().x, axisBandCentre(ChartAxisDirection.X).y)(chart);
            await waitForChartStability(chart);

            expect(xAxisClick).toHaveBeenCalledWith(expect.objectContaining({ value: veryCloseTo(0.3) }));
        });

        it('the y-axis click listener reports the same value', async () => {
            await clickAction(axisBandCentre(ChartAxisDirection.Y).x, seriesAreaCentre().y)(chart);
            await waitForChartStability(chart);

            expect(yAxisClick).toHaveBeenCalledWith(expect.objectContaining({ value: veryCloseTo(3) }));
        });
    });

    describe('overlapping axis region', () => {
        let getItems: ReturnType<typeof vi.fn>;

        // Aims at the horizontal centre of the series area, on the band occupied by the crossing axis. Both are
        // read from internals purely to place the pointer.
        async function contextMenuAtCrossingAxisCentre() {
            const inner = deproxy(chart);
            const seriesRect = inner.seriesRect!;
            const xAxis = new Caster(inner.axes.find((axis) => axis.direction === ChartAxisDirection.X))
                .cast(_ModuleSupport.Axis)
                .findProperty('getCanvasBounds')
                .castProperty('getCanvasBounds', Function).value;
            expect(seriesRect).toBeDefined();

            const { x, width } = seriesRect;
            await contextMenuAction(x + width / 2, xAxis.getCanvasBounds().y + 5)(chart);
            await waitForChartStability(chart);
        }

        beforeEach(async () => {
            getItems = vi.fn(({ defaultItems }) => defaultItems);
            // A `crossAt` axis is annotated onto the menu by the series area rather than its own proxy region:
            // a separate path from `coordinates`, and the only one applying `crossAxisTranslation`.
            chart = await createEnterpriseChart(
                chartOptions(
                    { enabled: true, getItems },
                    {
                        data: Array.from({ length: 4 }, (_, i) => ({ x: i / 5, y: i * 2 - 3 })),
                        axes: {
                            x: {
                                type: 'number',
                                crossAt: { value: 0 },
                                label: { format: '#{0.9f}', collision: { alwaysShow: true }, rotation: 0 },
                            },
                            y: { type: 'number' },
                        },
                        series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                        contextMenu: { enabled: true },
                    }
                )
            );
        });

        // The x domain is 0..0.6, so its centre is 0.3.
        it('reports the axis value under the pointer', async () => {
            await contextMenuAtCrossingAxisCentre();

            expect(getItems).toHaveBeenCalledWith(
                expect.objectContaining({
                    allShowOnParams: expect.arrayContaining([
                        expect.objectContaining({ showOn: 'axis', value: expect.closeTo(0.3) }),
                    ]),
                })
            );
        });
    });

    describe('cross-line region (CRT-1227)', () => {
        let getItems: ReturnType<typeof vi.fn>;

        function seriesRect() {
            const rect = deproxy(chart).seriesRect;
            expect(rect).toBeDefined();
            return rect!;
        }

        beforeEach(async () => {
            getItems = vi.fn(({ defaultItems }) => defaultItems);
            chart = await createEnterpriseChart(chartOptions({ enabled: true, getItems }, CROSS_LINE_OPTIONS));
        });

        const threshold = expect.objectContaining({
            showOn: 'cross-line',
            crossLineId: 'threshold',
            crossLineType: 'line',
            value: 1.5,
        });

        it('right-clicking the line inside the series area offers the cross line', async () => {
            const { x } = crossLineLabelCentre(ChartAxisDirection.X);
            const { y, height } = seriesRect();
            await contextMenuAction(x, y + height / 2)(chart);
            await waitForChartStability(chart);

            expect(getItems).toHaveBeenCalledWith(threshold);
        });

        it('right-clicking the label outside the series area offers the cross line', async () => {
            const { x, y } = crossLineLabelCentre(ChartAxisDirection.X);
            // Guard the premise: a label inside the series area would exercise the series-widget path instead.
            expect(seriesRect().containsPoint(x, y)).toBe(false);

            await contextMenuAction(x, y)(chart);
            await waitForChartStability(chart);

            expect(getItems).toHaveBeenCalledWith(threshold);
        });

        it('right-clicking clear of the label outside the series area offers only the always region', async () => {
            const { x, y } = crossLineLabelCentre(ChartAxisDirection.X);
            // Halfway from the label centre to the series area's left edge: level with the label, clear of it.
            const { x: seriesX } = seriesRect();
            await contextMenuAction((x + seriesX) / 2, y)(chart);
            await waitForChartStability(chart);

            expect(getItems).toHaveBeenCalledWith(expect.objectContaining({ showOn: 'always' }));
            expect(getItems).not.toHaveBeenCalledWith(threshold);
        });
    });

    describe('series node overlapping a cross line', () => {
        let getItems: ReturnType<typeof vi.fn>;

        const overlapOptions = (nodeClickRange?: 'nearest'): AgChartOptions => ({
            data: Array.from({ length: 4 }, (_, i) => ({ x: i, y: i * 2 })),
            axes: {
                x: { type: 'number', crossLines: [{ id: 'threshold', type: 'line', value: 1 }] },
                y: { type: 'number' },
            },
            series: [{ type: 'line', xKey: 'x', yKey: 'y', nodeClickRange }],
        });

        const crossLineParams = expect.objectContaining({ showOn: 'cross-line', crossLineId: 'threshold' });
        const nodeParams = expect.objectContaining({ showOn: 'series-node', datum: { x: 1, y: 2 } });

        beforeEach(() => {
            getItems = vi.fn(({ defaultItems }) => defaultItems);
        });

        it('right-clicking a marker on the cross line offers the series node first', async () => {
            chart = await createEnterpriseChart(chartOptions({ enabled: true, getItems }, overlapOptions()));
            const { canvasX, canvasY } = datumCanvasPoint(1);
            await contextMenuAction(canvasX, canvasY)(chart);
            await waitForChartStability(chart);

            expect(getItems).toHaveBeenCalledWith(
                expect.objectContaining({
                    showOn: 'series-node',
                    datum: { x: 1, y: 2 },
                    allShowOnParams: expect.arrayContaining([nodeParams, crossLineParams]),
                })
            );
        });

        it('right-clicking the cross line away from a marker within `nodeClickRange` offers the cross line first', async () => {
            chart = await createEnterpriseChart(chartOptions({ enabled: true, getItems }, overlapOptions('nearest')));
            const { canvasX, canvasY } = datumCanvasPoint(1);
            await contextMenuAction(canvasX, canvasY - 30)(chart);
            await waitForChartStability(chart);

            expect(getItems).toHaveBeenCalledWith(
                expect.objectContaining({
                    showOn: 'cross-line',
                    crossLineId: 'threshold',
                    allShowOnParams: expect.arrayContaining([
                        crossLineParams,
                        expect.objectContaining({ showOn: 'series-node' }),
                    ]),
                })
            );
        });

        it('orders every matched scope when a marker sits on a crossing axis and a cross line', async () => {
            chart = await createEnterpriseChart(
                chartOptions(
                    { enabled: true, getItems },
                    {
                        data: Array.from({ length: 4 }, (_, i) => ({ x: i, y: i * 2 - 2 })),
                        axes: {
                            x: {
                                type: 'number',
                                crossAt: { value: 0 },
                                crossLines: [{ id: 'threshold', type: 'line', value: 1 }],
                            },
                            y: { type: 'number' },
                        },
                        series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    }
                )
            );
            const { canvasX, canvasY } = datumCanvasPoint(1);
            await contextMenuAction(canvasX, canvasY)(chart);
            await waitForChartStability(chart);

            expect(getItems).toHaveBeenCalledTimes(1);
            const [{ showOn, allShowOnParams }] = getItems.mock.calls[0];
            expect(showOn).toBe('series-node');
            expect(allShowOnParams.map((params: { showOn: string }) => params.showOn)).toEqual([
                'series-area',
                'axis',
                'cross-line',
                'series-node',
            ]);
        });
    });
    // AG-18600: `getItems` receives the DOM event that opened the menu, as the very same object the
    // `items[].action` callbacks receive, for every `showOn` scope.
    describe('getItems event (AG-18600)', () => {
        const PROBE_LABEL = 'Probe Item';

        // The probe is scoped to the region under test so that clicking it routes through that region's
        // branch of `createButtonOnClick`. `showsFor()` only shows an item whose `showOn` matches an active
        // region, so a mismatch would fail loudly at `clickMenuItem`.
        function probeItem(showOn: AgContextMenuItemShowOn, action: () => void): AgContextMenuItem {
            return { type: 'action', label: PROBE_LABEL, showOn, action } as AgContextMenuItem;
        }

        function clickMenuItem(label: string) {
            const item = findContextMenuItem(label);
            item.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        }

        type OpenMenuOpts = {
            showOn: AgContextMenuItemShowOn;
            baseOptions: AgChartOptions;
            /** Evaluated after the chart exists, since the click point is read from the laid-out chart. */
            point: () => { x: number; y: number };
            open?: (x: number, y: number) => Promise<void>;
        };

        async function openMenu({ showOn, baseOptions, point, open }: OpenMenuOpts) {
            const action = vi.fn();
            const getItems = vi.fn((params: any) => [...params.defaultItems, probeItem(showOn, action)]);
            chart = await createEnterpriseChart(chartOptions({ enabled: true, getItems }, baseOptions));

            const { x, y } = point();
            await (open ?? ((px: number, py: number) => contextMenuAction(px, py)(chart)))(x, y);
            await waitForChartStability(chart);

            return { getItems, action };
        }

        // AC1/AC3: the opening DOM event is on the params, and is the same reference on every overlapping
        // region reported through `allShowOnParams`.
        function expectOpeningEvent(getItems: ReturnType<typeof vi.fn>, showOn: AgContextMenuItemShowOn) {
            expect(getItems).toHaveBeenCalledTimes(1);
            const params = getItems.mock.calls[0][0];
            expect(params.showOn).toBe(showOn);
            expect(params.event).toBeInstanceOf(MouseEvent);
            expect(params.event.type).toBe('contextmenu');
            for (const showOnParams of params.allShowOnParams) {
                expect(showOnParams.event).toBe(params.event);
            }
            return params;
        }

        // AC2: the item action sees the very same event object as `getItems` did.
        function expectActionEvent(action: ReturnType<typeof vi.fn>, params: { event: Event }) {
            clickMenuItem(PROBE_LABEL);
            expect(action).toHaveBeenCalledTimes(1);
            expect(action.mock.calls[0][0].event).toBe(params.event);
        }

        it('always', async () => {
            // Reuses the cross-line fixture's "clear of the label, outside the series area" point, which is
            // the one place in this suite where `always` is the primary region.
            const { getItems, action } = await openMenu({
                showOn: 'always',
                baseOptions: CROSS_LINE_OPTIONS,
                point: () => {
                    const { x, y } = crossLineLabelCentre(ChartAxisDirection.X);
                    const rect = deproxy(chart).seriesRect!;
                    return { x: (x + rect.x) / 2, y };
                },
            });

            const params = expectOpeningEvent(getItems, 'always');
            // Empty by design: an `always`-primary dispatch carries `regions = ['always']`, and the
            // overlap-region helper only ever reports series-area, axis and cross-line regions. The
            // `allShowOnParams` identity guarantee is therefore vacuous for this scope.
            expect(params.allShowOnParams).toEqual([]);
            expectActionEvent(action, params);
        });

        it('series-area', async () => {
            const { getItems, action } = await openMenu({
                showOn: 'series-area',
                baseOptions: coordinatesOptions(),
                point: seriesAreaCentre,
            });

            const params = expectOpeningEvent(getItems, 'series-area');
            expect(params.allShowOnParams.length).toBeGreaterThanOrEqual(1);
            expectActionEvent(action, params);
        });

        it('axis', async () => {
            const { getItems, action } = await openMenu({
                showOn: 'axis',
                baseOptions: coordinatesOptions(),
                point: () => ({ x: seriesAreaCentre().x, y: axisBandCentre(ChartAxisDirection.X).y }),
            });

            const params = expectOpeningEvent(getItems, 'axis');
            expect(params.allShowOnParams.length).toBeGreaterThanOrEqual(1);
            expectActionEvent(action, params);
        });

        it('series-node', async () => {
            const { getItems, action } = await openMenu({
                showOn: 'series-node',
                baseOptions: HISTOGRAM_OPTIONS,
                point: () => histogramBinCentre(0),
            });

            const params = expectOpeningEvent(getItems, 'series-node');
            expect(params.allShowOnParams.length).toBeGreaterThanOrEqual(1);
            expectActionEvent(action, params);
        });

        it('cross-line', async () => {
            const { getItems, action } = await openMenu({
                showOn: 'cross-line',
                baseOptions: CROSS_LINE_OPTIONS,
                point: () => crossLineLabelCentre(ChartAxisDirection.X),
            });

            const params = expectOpeningEvent(getItems, 'cross-line');
            expect(params.allShowOnParams.length).toBeGreaterThanOrEqual(1);
            expectActionEvent(action, params);
        });

        it('legend-item', async () => {
            const { getItems, action } = await openMenu({
                showOn: 'legend-item',
                baseOptions: EXAMPLE_OPTIONS,
                point: legendItemPoint,
            });

            const params = expectOpeningEvent(getItems, 'legend-item');
            expect(params.allShowOnParams).toHaveLength(1);
            // Before AG-18600 this action received the click on the menu item instead of the opening event.
            expectActionEvent(action, params);
        });

        it('caption', async () => {
            const { getItems, action } = await openMenu({
                showOn: 'caption',
                baseOptions: TITLE_OPTIONS,
                point: titleCentre,
            });

            const params = expectOpeningEvent(getItems, 'caption');
            expect(params.captionType).toBe('title');
            // A caption maps a pointer event back into canvas space as `offset + bboxOrigin`, so the offsets
            // synthesised for it must be relative to the caption rather than to the canvas. The click was
            // aimed at the caption's centre.
            const bbox = Transformable.toCanvas(deproxy(chart).title.node);
            expect((params.event as MouseEvent).offsetX).toBeCloseTo(bbox.width / 2, 5);
            expect((params.event as MouseEvent).offsetY).toBeCloseTo(bbox.height / 2, 5);
            expect(params.allShowOnParams).toHaveLength(1);
            expectActionEvent(action, params);
        });

        it('a touch long-press reports its synthesised contextmenu event', async () => {
            const { getItems, action } = await openMenu({
                showOn: 'series-area',
                baseOptions: coordinatesOptions(),
                point: seriesAreaCentre,
                open: (x, y) => longTapAction(x, y)(chart),
            });

            const params = expectOpeningEvent(getItems, 'series-area');
            expectActionEvent(action, params);
        });

        it('reports the modifier keys held when the menu was opened', async () => {
            const { getItems } = await openMenu({
                showOn: 'series-area',
                baseOptions: coordinatesOptions(),
                point: seriesAreaCentre,
                open: (x, y) => contextMenuAction(x, y, { shiftKey: true })(chart),
            });

            const params = expectOpeningEvent(getItems, 'series-area');
            expect((params.event as MouseEvent).shiftKey).toBe(true);
        });

        // The built-in legend toggles route the opening event into the legend listeners, so a `legendItemClick`
        // raised from the context menu now reports the right-click rather than the menu item's own click.
        it('the built-in visibility toggle reports the opening event to legendItemClick', async () => {
            const legendItemClick = vi.fn();
            const getItems = vi.fn((params: any) => params.defaultItems);
            chart = await createEnterpriseChart(
                chartOptions(
                    { enabled: true, getItems },
                    { ...EXAMPLE_OPTIONS, legend: { listeners: { legendItemClick } } }
                )
            );

            const { x, y } = legendItemPoint();
            await contextMenuAction(x, y)(chart);
            await waitForChartStability(chart);

            const params = getItems.mock.calls[0][0];
            clickMenuItem('Toggle Visibility');
            await waitForChartStability(chart);

            expect(legendItemClick).toHaveBeenCalledTimes(1);
            const payload = legendItemClick.mock.calls[0][0];
            expect(payload.event).toBe(params.event);
            expect(payload.event.type).toBe('contextmenu');
        });

        it('the built-in other-series toggle reports the opening event to legendItemDoubleClick', async () => {
            const legendItemDoubleClick = vi.fn();
            const getItems = vi.fn((params: any) => params.defaultItems);
            // `toggle-other-series` is hidden unless the chart has more than one series.
            chart = await createEnterpriseChart(
                chartOptions(
                    { enabled: true, getItems },
                    {
                        ...EXAMPLE_OPTIONS,
                        data: EXAMPLE_OPTIONS.data!.map((datum: any) => ({ ...datum, y2: datum.y / 2 })),
                        series: [
                            { type: 'bar', xKey: 'x', yKey: 'y' },
                            { type: 'bar', xKey: 'x', yKey: 'y2' },
                        ],
                        legend: { listeners: { legendItemDoubleClick } },
                    }
                )
            );

            const { x, y } = legendItemPoint();
            await contextMenuAction(x, y)(chart);
            await waitForChartStability(chart);

            const params = getItems.mock.calls[0][0];
            clickMenuItem('Toggle Other Series');
            await waitForChartStability(chart);

            expect(legendItemDoubleClick).toHaveBeenCalledTimes(1);
            const payload = legendItemDoubleClick.mock.calls[0][0];
            expect(payload.event).toBe(params.event);
            expect(payload.event.type).toBe('contextmenu');
        });
    });

    describe('polar cross-line region', () => {
        let getItems: ReturnType<typeof vi.fn>;

        beforeEach(async () => {
            getItems = vi.fn(({ defaultItems }) => defaultItems);
            chart = await createEnterpriseChart(
                chartOptions(
                    { enabled: true, getItems },
                    {
                        data: [
                            { q: 'Q1', v: 2 },
                            { q: 'Q2', v: 4 },
                            { q: 'Q3', v: 6 },
                            { q: 'Q4', v: 8 },
                        ],
                        series: [{ type: 'radar-line', angleKey: 'q', radiusKey: 'v' }],
                        axes: {
                            angle: {
                                type: 'angle-category',
                                shape: 'circle',
                                crossLines: [{ id: 'band', type: 'range', range: ['Q2', 'Q3'] }],
                            },
                            radius: {
                                type: 'radius-number',
                                shape: 'circle',
                                min: 0,
                                max: 10,
                                crossLines: [{ id: 'threshold', type: 'line', value: 5 }],
                            },
                        },
                        contextMenu: { enabled: true },
                    }
                )
            );
        });

        const band = expect.objectContaining({
            showOn: 'cross-line',
            crossLineId: 'band',
            axisId: 'angle',
            direction: 'angle',
            crossLineType: 'range',
            range: ['Q2', 'Q3'],
        });
        const threshold = expect.objectContaining({
            showOn: 'cross-line',
            crossLineId: 'threshold',
            axisId: 'radius',
            direction: 'radius',
            crossLineType: 'line',
            value: 5,
        });

        it('AC1-AC4: right-clicking an angle range fill offers that cross line', async () => {
            const { canvasX, canvasY } = pointOnPolarCrossLine(polarCrossLineAt(deproxy(chart), 'angle'));
            await contextMenuAction(canvasX, canvasY)(chart);
            await waitForChartStability(chart);

            expect(getItems).toHaveBeenCalledWith(band);
            expect(getItems).not.toHaveBeenCalledWith(threshold);
        });

        it('AC1-AC4: right-clicking a radius line offers that cross line', async () => {
            const { canvasX, canvasY } = pointOnPolarCrossLine(polarCrossLineAt(deproxy(chart), 'radius'));
            await contextMenuAction(canvasX, canvasY)(chart);
            await waitForChartStability(chart);

            expect(getItems).toHaveBeenCalledWith(threshold);
            expect(getItems).not.toHaveBeenCalledWith(band);
        });

        it('AC5: right-clicking clear of both cross lines offers no cross-line region', async () => {
            // Q1 sits at the top of the circle, outside the Q2-Q3 band; radius 3.5 is clear of the threshold and the datum.
            const radius = polarCrossLineAt(deproxy(chart), 'radius');
            const { canvasX, canvasY } = polarCanvasPoint(radius, radius.axisOuterRadius * 0.35, -Math.PI / 2);
            await contextMenuAction(canvasX, canvasY)(chart);
            await waitForChartStability(chart);

            expect(getItems).toHaveBeenCalledWith(expect.objectContaining({ showOn: 'series-area' }));
            expect(getItems).not.toHaveBeenCalledWith(expect.objectContaining({ showOn: 'cross-line' }));
        });
    });

    describe('allowBrowserMenuWithModifierKey', () => {
        function menuItemCount() {
            return document.body.getElementsByClassName(`${DEFAULT_CONTEXT_MENU_CLASS}__item`).length;
        }

        type Point = () => { x: number; y: number };

        const AREAS: Array<[string, AgChartOptions, Point]> = [
            ['series area', coordinatesOptions(), () => seriesAreaCentre()],
            ['series node', HISTOGRAM_OPTIONS, () => histogramBinCentre(0)],
            ['legend item', EXAMPLE_OPTIONS, legendItemPoint],
            [
                'axis',
                coordinatesOptions(),
                () => ({ x: seriesAreaCentre().x, y: axisBandCentre(ChartAxisDirection.X).y }),
            ],
            ['cross line', CROSS_LINE_OPTIONS, () => crossLineLabelCentre(ChartAxisDirection.X)],
            ['caption', TITLE_OPTIONS, titleCentre],
        ];

        async function prepare(contextMenu: AgChartOptions['contextMenu'], baseOptions: AgChartOptions) {
            const action = vi.fn();
            const getItems = vi.fn((params: any) => [
                ...params.defaultItems,
                { type: 'action', label: 'Probe Item', action },
            ]);
            chart = await createEnterpriseChart(chartOptions({ enabled: true, getItems, ...contextMenu }, baseOptions));
            return { getItems, action };
        }

        // `cancelable` is required, otherwise `defaultPrevented` stays false whatever the chart does.
        async function rightClick(
            point: Point,
            modifiers: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }
        ) {
            const events: MouseEvent[] = [];
            const listener = (event: MouseEvent) => events.push(event);
            globalThis.addEventListener('contextmenu', listener, { capture: true });
            try {
                const { x, y } = point();
                await contextMenuAction(x, y, { cancelable: true, ...modifiers })(chart);
                await waitForChartStability(chart);
            } finally {
                globalThis.removeEventListener('contextmenu', listener, { capture: true });
            }
            expect(events).toHaveLength(1);
            return events[0];
        }

        describe.each(AREAS)('on the %s', (_name, baseOptions, point) => {
            it.each(['ctrlKey', 'metaKey'] as const)('lets the browser menu through with %s', async (modifier) => {
                const { getItems, action } = await prepare({ allowBrowserMenuWithModifierKey: true }, baseOptions);

                const event = await rightClick(point, { [modifier]: true });

                expect(event.defaultPrevented).toBe(false);
                expect(getItems).not.toHaveBeenCalled();
                expect(action).not.toHaveBeenCalled();
                expect(menuItemCount()).toBe(0);
            });

            it('still opens the chart menu without a modifier key', async () => {
                const { getItems } = await prepare({ allowBrowserMenuWithModifierKey: true }, baseOptions);

                const event = await rightClick(point, {});

                expect(event.defaultPrevented).toBe(true);
                expect(getItems).toHaveBeenCalledTimes(1);
                expect(menuItemCount()).toBeGreaterThan(0);
            });
        });

        it('still opens the chart menu with only Shift held', async () => {
            const { getItems } = await prepare({ allowBrowserMenuWithModifierKey: true }, coordinatesOptions());

            const event = await rightClick(seriesAreaCentre, { shiftKey: true });

            expect(event.defaultPrevented).toBe(true);
            expect(getItems).toHaveBeenCalledTimes(1);
            expect(menuItemCount()).toBeGreaterThan(0);
        });

        it.each(['ctrlKey', 'metaKey'] as const)(
            'lets the browser menu through with %s when the option is unset',
            async (modifier) => {
                const { getItems } = await prepare({}, coordinatesOptions());

                const event = await rightClick(seriesAreaCentre, { [modifier]: true });

                expect(event.defaultPrevented).toBe(false);
                expect(getItems).not.toHaveBeenCalled();
                expect(menuItemCount()).toBe(0);
            }
        );

        it('opens the chart menu without a modifier key when the option is unset', async () => {
            const { getItems } = await prepare({}, coordinatesOptions());

            const event = await rightClick(seriesAreaCentre, {});

            expect(event.defaultPrevented).toBe(true);
            expect(getItems).toHaveBeenCalledTimes(1);
            expect(menuItemCount()).toBeGreaterThan(0);
        });

        it('opens the chart menu on Ctrl/Cmd + right-click when the option is false', async () => {
            const { getItems } = await prepare({ allowBrowserMenuWithModifierKey: false }, coordinatesOptions());

            const ctrlEvent = await rightClick(seriesAreaCentre, { ctrlKey: true });
            const metaEvent = await rightClick(seriesAreaCentre, { metaKey: true });

            expect(ctrlEvent.defaultPrevented).toBe(true);
            expect(metaEvent.defaultPrevented).toBe(true);
            expect(getItems).toHaveBeenCalledTimes(2);
            expect(menuItemCount()).toBeGreaterThan(0);
        });

        it('closes an already-open chart menu when letting the browser menu through', async () => {
            const { getItems } = await prepare({ allowBrowserMenuWithModifierKey: true }, coordinatesOptions());

            await rightClick(seriesAreaCentre, {});
            expect(menuItemCount()).toBeGreaterThan(0);

            const event = await rightClick(seriesAreaCentre, { ctrlKey: true });

            expect(event.defaultPrevented).toBe(false);
            expect(getItems).toHaveBeenCalledTimes(1);
            expect(menuItemCount()).toBe(0);
        });

        it('accepts the option without a validation warning', async () => {
            await prepare({ allowBrowserMenuWithModifierKey: true }, EXAMPLE_OPTIONS);

            expectWarningsCalls().toHaveLength(0);
        });
    });
});
