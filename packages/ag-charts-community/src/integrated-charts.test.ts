import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AgChartInstance, AgChartOptions } from 'ag-charts-types';

import { clickLegendItem, createChart, setupMockCanvas, setupMockConsole } from './chart/test/utils';
import { AgChartsCommunityModule } from './module-bundles/integrated';

const { themes, inspect } = AgChartsCommunityModule;

const DATA = [
    { quarter: 'Q1', sales: 10, cost: 4 },
    { quarter: 'Q2', sales: 14, cost: 6 },
    { quarter: 'Q3', sales: 8, cost: 3 },
];

describe('Integrated Charts contract', () => {
    setupMockConsole();
    setupMockCanvas();

    describe('themes', () => {
        it('names every stock theme, each resolving to itself', () => {
            expect(themes.names).toContain('ag-default');
            expect(themes.names).toContain('ag-financial-dark');
            for (const name of themes.names) {
                expect(themes.get(name).baseTheme).toBe(name);
            }
        });

        it('returns frozen plain data', () => {
            const data = themes.get('ag-default');
            expect(Object.isFrozen(data)).toBe(true);
            expect(Object.isFrozen(data.palette)).toBe(true);
            expect(Object.isFrozen(data.params)).toBe(true);
            expect(Object.isFrozen(data.palette.fills)).toBe(true);
            expect(Object.isFrozen(data.palette.up)).toBe(true);
        });

        it('reads the palette, including the up, down and alternative colours', () => {
            const { palette } = themes.get('ag-default');
            expect(palette.fills.length).toBeGreaterThan(0);
            expect(palette.strokes).toHaveLength(palette.fills.length);
            expect(palette.colorScaleFills.length).toBeGreaterThan(0);
            for (const key of ['up', 'down', 'neutral', 'altUp', 'altDown', 'altNeutral'] as const) {
                expect(palette[key], key).toEqual({ fill: expect.any(String), stroke: expect.any(String) });
            }
        });

        it('reads public params as declared, without private params', () => {
            const { params } = themes.get('ag-default');
            expect(params.axisLineColor).toEqual({ $ref: 'borderColor' });
            expect(params).toHaveProperty('lineHeight');
            expect(params).not.toHaveProperty('focusColor');
        });

        it('reads the series theme defaults', () => {
            const { seriesDefaults } = themes.get('ag-default');
            expect(seriesDefaults).toHaveProperty('bar.series');
            expect(seriesDefaults).toHaveProperty('pie.series');
        });

        it('reads a dark theme as dark', () => {
            expect(themes.get('ag-default').isDark).toBe(false);
            expect(themes.get('ag-default-dark').isDark).toBe(true);
        });

        it('resolves a nested baseTheme chain to its stock theme and first palette', () => {
            const fills = ['#111111', '#222222'];
            const data = themes.get({
                baseTheme: { baseTheme: 'ag-vivid-dark', palette: { fills, strokes: fills } },
                params: { fontSize: 15 },
            });
            expect(data.baseTheme).toBe('ag-vivid-dark');
            expect(data.isDark).toBe(true);
            expect(data.palette.fills).toEqual(fills);
            expect(data.params.fontSize).toBe(15);
        });

        it('defaults to ag-default', () => {
            expect(themes.get().baseTheme).toBe('ag-default');
            expect(themes.get({ params: { fontSize: 15 } }).baseTheme).toBe('ag-default');
        });
    });

    describe('inspect', () => {
        let chart: AgChartInstance | undefined;

        afterEach(() => {
            chart?.destroy();
            chart = undefined;
        });

        const barOptions = (): AgChartOptions => ({
            data: DATA,
            theme: { overrides: { bar: { series: { strokeWidth: 7 } } } },
            series: [
                { type: 'bar', id: 'sales', xKey: 'quarter', yKey: 'sales' },
                { type: 'bar', id: 'cost', xKey: 'quarter', yKey: 'cost' },
            ],
        });

        it('reads the resolved options with the context by reference', async () => {
            const context = { app: { state: 1 } };
            chart = await createChart({ ...barOptions(), context });
            expect(inspect(chart).getResolvedOptions().context).toBe(context);
        });

        it('reads the resolved options without data', async () => {
            chart = await createChart(barOptions());
            const resolved = inspect(chart).getResolvedOptions() as AgChartOptions & {
                series: { strokeWidth?: number; fill?: unknown; data?: unknown }[];
            };

            expect(resolved).not.toHaveProperty('data');
            expect(resolved.series).toHaveLength(2);
            for (const series of resolved.series) {
                expect(series).not.toHaveProperty('data');
                expect(series.strokeWidth).toBe(7);
                expect(series.fill).toBeDefined();
            }
        });

        it('returns a copy of the resolved options', async () => {
            chart = await createChart(barOptions());
            const view = inspect(chart);
            const first = view.getResolvedOptions() as { series: { strokeWidth?: number }[] };
            first.series[0].strokeWidth = 99;

            const second = view.getResolvedOptions() as { series: { strokeWidth?: number }[] };
            expect(second.series[0].strokeWidth).toBe(7);
        });

        it('reads the axes and series', async () => {
            chart = await createChart(barOptions());
            const view = inspect(chart);

            expect(view.getAxes()).toEqual(
                expect.arrayContaining([
                    { type: 'category', direction: 'x' },
                    { type: 'number', direction: 'y' },
                ])
            );
            expect(view.getSeries()).toEqual([
                { id: 'sales', type: 'bar' },
                { id: 'cost', type: 'bar' },
            ]);
        });

        it('reads a polar chart with no cartesian axes', async () => {
            chart = await createChart({
                data: DATA,
                series: [{ type: 'pie', angleKey: 'sales', legendItemKey: 'quarter' }],
            });
            const view = inspect(chart);
            expect(view.getAxes()).toEqual([]);
            expect(view.getSeries()).toEqual([{ id: expect.any(String), type: 'pie' }]);
        });

        it('reads the calculated histogram bins', async () => {
            chart = await createChart({
                data: DATA,
                series: [
                    {
                        type: 'histogram',
                        xKey: 'sales',
                        bins: [
                            [0, 10],
                            [10, 20],
                        ],
                    },
                ],
            });
            const [series] = inspect(chart).getSeries();
            expect(series.calculatedBins).toEqual([
                [0, 10],
                [10, 20],
            ]);
        });

        it('reads the legend items, without those hidden from the legend', async () => {
            chart = await createChart({
                data: DATA,
                legend: { enabled: true },
                theme: { overrides: { bar: { series: { strokeWidth: 7 } } } },
                series: [
                    { type: 'bar', id: 'sales', xKey: 'quarter', yKey: 'sales' },
                    { type: 'bar', id: 'cost', xKey: 'quarter', yKey: 'cost', showInLegend: false },
                ],
            });
            expect(inspect(chart).getLegendItems()).toEqual([
                { seriesId: 'sales', itemId: expect.anything(), marker: { strokeWidth: 7 } },
            ]);
        });

        it('reads an image synchronously', async () => {
            chart = await createChart(barOptions());
            expect(inspect(chart).getImageDataURLSync()).toMatch(/^data:image\/png/);
        });

        it('turns the chart pointer events off and on', async () => {
            chart = await createChart(barOptions());
            const view = inspect(chart);
            const wrapper = document.querySelector('.ag-charts-wrapper')!;

            view.setPointerEventsEnabled(false);
            expect(wrapper.classList).toContain('ag-charts-wrapper--pointer-events-disabled');
            view.setPointerEventsEnabled(true);
            expect(wrapper.classList).not.toContain('ag-charts-wrapper--pointer-events-disabled');
        });

        it('fails clearly on a destroyed chart', async () => {
            chart = await createChart(barOptions());
            const view = inspect(chart);
            chart.destroy();
            chart = undefined;
            expect(() => view.getSeries()).toThrow(/destroyed/);
        });

        it('toggles a cross-filter twin series from its legend item with no listener', async () => {
            const seriesVisibilityChange = vi.fn();
            const twin = { type: 'pie' as const, angleKey: 'sales', legendItemKey: 'quarter', radiusMin: 0 };
            chart = await createChart({
                data: DATA,
                listeners: { seriesVisibilityChange },
                series: [
                    { ...twin, id: 'sales-filtered-out', radiusKey: 'cost', showInLegend: false },
                    { ...twin, id: 'sales', radiusKey: 'sales' },
                ],
            });

            await clickLegendItem(chart, 0);

            const toggled = seriesVisibilityChange.mock.calls.map(([event]) => [event.seriesId, event.visible]);
            expect(toggled).toEqual(
                expect.arrayContaining([
                    ['sales', false],
                    ['sales-filtered-out', false],
                ])
            );
        });
    });
});
