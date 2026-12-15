import { fail } from 'assert';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cycledValue } from 'ag-charts-core';
import { classCast, expectWarningsCalls } from 'ag-charts-test';
import type {
    AgBarSeriesOptions,
    AgCartesianChartOptions,
    AgChartOptions,
    AgChartTheme,
    AgChartThemeName,
    AgLineSeriesOptions,
    AgStandaloneChartOptions,
} from 'ag-charts-types';

import { AgCharts } from '../../api/agCharts';
import { Chart } from '../chart';
import { CartesianChartAxes } from '../chartAxes';
import { getChartTheme } from '../mapping/themes';
import { AreaSeries } from '../series/cartesian/areaSeries';
import { BarSeries } from '../series/cartesian/barSeries';
import { LineSeries } from '../series/cartesian/lineSeries';
import { PieSeries } from '../series/polar/pieSeries';
import { getResolvedAxisLabelOptions } from '../test/axisAccessors';
import { getLegendItemNodes, getSeriesOptions } from '../test/seriesAccessors';
import type { ChartOrProxy } from '../test/utils';
import { deproxy, setupMockCanvas, setupMockConsole, waitForChartStability } from '../test/utils';

const data = [
    { label: 'Android', v1: 5.67, v2: 8.63, v3: 8.14, v4: 6.45, v5: 1.37 },
    { label: 'iOS', v1: 7.01, v2: 8.04, v3: 1.338, v4: 6.78, v5: 5.45 },
    { label: 'BlackBerry', v1: 7.54, v2: 1.98, v3: 9.88, v4: 1.38, v5: 4.44 },
    { label: 'Symbian', v1: 9.27, v2: 4.21, v3: 2.53, v4: 6.31, v5: 4.44 },
    { label: 'Windows', v1: 2.8, v2: 1.908, v3: 7.48, v4: 5.29, v5: 8.8 },
];

const firstCycled = (values: unknown[], count: number) =>
    Array.from({ length: count }, (_, index) => cycledValue(values, index));

// Bespoke: the bare creates pass unprepared options (or a custom container) so the theme under test reaches the chart unmodified, which `createChart` would prevent.
describe('ChartTheme', () => {
    setupMockConsole();
    setupMockCanvas();

    let chart: ChartOrProxy;

    afterEach(async () => {
        if (chart != null) {
            await waitForChartStability(chart);
            chart.destroy();
            (chart as unknown) = null;
        }
    });

    describe('cartesian overrides', () => {
        const tooltipRenderer = () => 'testing';
        const markerFormatter = () => {
            return {};
        };

        const theme: AgChartTheme = {
            baseTheme: 'ag-default',
            palette: {
                fills: ['red', 'green', 'blue'],
                strokes: ['cyan'],
            },
            overrides: {
                common: {
                    title: {
                        fontSize: 24,
                        fontWeight: 'bold',
                    },
                    background: {
                        fill: 'red',
                        // image: {
                        //     url: 'https://example.com',
                        //     width: 10,
                        //     height: 20,
                        // },
                    },
                },
                bar: {
                    series: {
                        label: {
                            enabled: true,
                            color: 'yellow',
                            fontSize: 20,
                        },
                        tooltip: {
                            enabled: false,
                            renderer: tooltipRenderer,
                        },
                    },
                },
                area: {
                    series: {
                        marker: {
                            itemStyler: markerFormatter,
                        },
                    },
                },
            },
        };
        const cartesianChartOptions: AgCartesianChartOptions = {
            theme,
            title: {
                enabled: true,
                text: 'Test Chart',
                fontWeight: 'normal' as const,
            },
            data,
            series: [
                {
                    type: 'bar',
                    xKey: 'label',
                    yKey: 'v1',
                    yName: 'Reliability',
                    label: {
                        fontSize: 18,
                    },
                },
                {
                    type: 'bar',
                    xKey: 'label',
                    yKey: 'v2',
                    yName: 'Ease of use',
                    label: {
                        fontSize: 18,
                    },
                },
                {
                    type: 'bar',
                    xKey: 'label',
                    yKey: 'v3',
                    yName: 'Performance',
                    label: {
                        fontSize: 18,
                    },
                },
                {
                    type: 'bar',
                    xKey: 'label',
                    yKey: 'v4',
                    yName: 'Price',
                    label: {
                        fontSize: 18,
                    },
                },
                {
                    type: 'bar',
                    xKey: 'label',
                    yKey: 'v5',
                    yName: 'Market share',
                    label: {
                        fontSize: 18,
                    },
                },
                {
                    type: 'area',
                    xKey: 'label',
                    yKey: 'v1',
                    stacked: true,
                },
                {
                    type: 'area',
                    xKey: 'label',
                    yKey: 'v2',
                    stacked: true,
                },
                {
                    type: 'area',
                    xKey: 'label',
                    yKey: 'v3',
                    stacked: true,
                },
                {
                    type: 'area',
                    xKey: 'label',
                    yKey: 'v4',
                    stacked: true,
                },
                {
                    type: 'area',
                    xKey: 'label',
                    yKey: 'v5',
                    stacked: true,
                },
            ],
        };

        const serializedOptions = JSON.stringify(cartesianChartOptions);
        // The chart is also inspected synchronously, before it has settled.
        beforeEach(() => {
            chart = deproxy(AgCharts.create(cartesianChartOptions));
        });

        it('Options are not mutated after AgCharts.create', () => {
            expect(JSON.stringify(cartesianChartOptions)).toBe(serializedOptions);
        });

        it('Cartesian chart instance properties', () => {
            if (!(chart instanceof Chart && chart.axes instanceof CartesianChartAxes)) fail();

            expect(chart.title?.enabled).toBe(true);
            expect(chart.title?.opts.fontSize).toBe(24);
            expect(chart.title?.opts.fontWeight).toBe('normal');

            expect(chart.ctx.chartState.getValue('options', 'background').fill).toBe('red');

            const fills = ['red', 'green', 'blue', 'red', 'green'];
            const strokes = ['cyan', 'cyan', 'cyan', 'cyan', 'cyan'];
            for (let i = 0; i < 5; i++) {
                expect(chart.series[i].type).toBe('bar');
                const barSeries = classCast(chart.series[i], BarSeries);
                expect(barSeries.options.fill).toEqual(fills[i]);
                expect(barSeries.options.stroke).toEqual(strokes[i]);
                expect(barSeries.options.label.enabled).toBe(true);
                expect(barSeries.options.label.color).toBe('yellow');
                expect(barSeries.options.label.fontSize).toBe(18);
                expect(barSeries.options.tooltip.enabled).toBe(false);
                expect(barSeries.options.tooltip.renderer).toBeDefined();
            }

            const areaFills = ['blue', 'red', 'green', 'blue', 'red'];
            const areaStrokes = ['cyan', 'cyan', 'cyan', 'cyan', 'cyan'];
            for (let i = 5; i < 10; i++) {
                expect(chart.series[i].type).toBe('area');
                expect(classCast(chart.series[i], AreaSeries).options.fill).toEqual(areaFills[i - 5]);
                expect(classCast(chart.series[i], AreaSeries).options.stroke).toEqual(areaStrokes[i - 5]);
                expect(classCast(chart.series[i], AreaSeries).options.marker.itemStyler).toBeDefined();
            }
        });
    });

    describe('polar overrides', () => {
        const tooltipRenderer = () => 'testing';
        const theme: AgChartTheme = {
            baseTheme: 'ag-default',
            palette: {
                fills: ['red', 'green', 'blue'],
                strokes: ['cyan'],
            },
            overrides: {
                common: {},
                pie: {
                    title: {
                        fontSize: 24,
                        fontWeight: 'bold',
                    },
                    background: {
                        fill: 'red',
                    },
                    series: {
                        calloutLabel: {
                            enabled: true,
                            color: 'yellow',
                            fontSize: 20,
                        },
                        tooltip: {
                            enabled: false,
                            renderer: tooltipRenderer,
                        },
                    },
                },
            },
        };
        const pieChartOptions: AgStandaloneChartOptions = {
            theme,
            title: {
                enabled: true,
                text: 'Test Chart',
                fontWeight: 'normal' as const,
            },
            data,
            series: [
                {
                    type: 'pie',
                    angleKey: 'v1',
                    calloutLabelKey: 'label',
                    calloutLabel: {
                        fontSize: 18,
                    },
                },
            ],
        };

        const serializedOptions = JSON.stringify(pieChartOptions);

        // The chart is also inspected synchronously, before it has settled.
        beforeEach(() => {
            chart = deproxy(AgCharts.create(pieChartOptions));
        });

        it('Options are not mutated after AgCharts.create', () => {
            expect(JSON.stringify(pieChartOptions)).toBe(serializedOptions);
        });

        it('Pie chart instance properties', () => {
            if (!(chart instanceof Chart && chart.getChartType() === 'standalone')) fail();

            expect(chart.title?.enabled).toBe(true);
            expect(chart.title?.opts.fontSize).toBe(24);
            expect(chart.title?.opts.fontWeight).toBe('normal');

            expect(chart.ctx.chartState.getValue('options', 'background').fill).toBe('red');

            expect(chart.series[0].type).toBe('pie');
            const pieSeries = classCast(chart.series[0], PieSeries);
            expect(firstCycled(pieSeries.options.fills, 5)).toEqual(['red', 'green', 'blue', 'red', 'green']);
            expect(firstCycled(pieSeries.options.strokes, 5)).toEqual(['cyan', 'cyan', 'cyan', 'cyan', 'cyan']);
            expect(pieSeries.options.calloutLabel.enabled).toBe(true);
            expect(pieSeries.options.calloutLabel.color).toBe('yellow');
            expect(pieSeries.options.calloutLabel.fontSize).toBe(18);
            expect(pieSeries.options.tooltip.enabled).toBe(false);
            expect(pieSeries.options.tooltip.renderer).toBeDefined();
        });
    });

    describe('common overrides', () => {
        const columnTooltipRenderer = () => 'testing';
        const pieTooltipRenderer = () => 'testing';

        const theme: AgChartTheme = {
            baseTheme: 'ag-default',
            palette: {
                fills: ['red', 'green', 'blue'],
                strokes: ['cyan'],
            },
            overrides: {
                common: {
                    title: {
                        fontSize: 24,
                        fontWeight: 'bold',
                    },
                    background: {
                        fill: 'red',
                    },
                },
                bar: {
                    series: {
                        label: {
                            enabled: true,
                            color: 'blue',
                            fontSize: 22,
                        },
                        tooltip: {
                            enabled: false,
                            renderer: columnTooltipRenderer,
                        },
                    },
                },
                pie: {
                    series: {
                        calloutLabel: {
                            enabled: true,
                            color: 'yellow',
                            fontSize: 20,
                        },
                        tooltip: {
                            enabled: false,
                            renderer: pieTooltipRenderer,
                        },
                    },
                },
            },
        };

        const cartesianChartOptions: AgCartesianChartOptions = {
            theme,
            title: {
                enabled: true,
                text: 'Test Chart',
                fontWeight: 'normal' as const,
            },
            data,
            series: [
                {
                    type: 'bar',
                    xKey: 'label',
                    yKey: 'v1',
                    yName: 'Reliability',
                    label: {
                        fontSize: 18,
                    },
                },
                {
                    type: 'bar',
                    xKey: 'label',
                    yKey: 'v2',
                    yName: 'Ease of use',
                    label: {
                        fontSize: 18,
                    },
                },
                {
                    type: 'bar',
                    xKey: 'label',
                    yKey: 'v3',
                    yName: 'Performance',
                    label: {
                        fontSize: 18,
                    },
                },
                {
                    type: 'bar',
                    xKey: 'label',
                    yKey: 'v4',
                    yName: 'Price',
                    label: {
                        fontSize: 18,
                    },
                },
                {
                    type: 'bar',
                    xKey: 'label',
                    yKey: 'v5',
                    yName: 'Market share',
                    label: {
                        fontSize: 18,
                    },
                },
            ],
        };

        const pieChartOptions: AgStandaloneChartOptions = {
            theme,
            title: {
                enabled: true,
                text: 'Test Chart',
                fontWeight: 'normal' as const,
            },
            data,
            series: [
                {
                    type: 'pie',
                    angleKey: 'v1',
                    calloutLabelKey: 'label',
                    calloutLabel: {
                        fontSize: 18,
                    },
                },
            ],
        };

        it('Cartesian chart instance properties', async () => {
            chart = deproxy(AgCharts.create(cartesianChartOptions));
            if (!(chart instanceof Chart && chart.axes instanceof CartesianChartAxes)) fail();

            await waitForChartStability(chart);

            expect(chart.title?.enabled).toBe(true);
            expect(chart.title?.opts.fontSize).toBe(24);
            expect(chart.title?.opts.fontWeight).toBe('normal');

            expect(chart.ctx.chartState.getValue('options', 'background').fill).toBe('red');

            const fills = ['red', 'green', 'blue', 'red', 'green'];
            const strokes = ['cyan', 'cyan', 'cyan', 'cyan', 'cyan'];
            for (let i = 0; i < 5; i++) {
                expect(chart.series[i].type).toBe('bar');
                const barSeries = classCast(chart.series[i], BarSeries);
                expect(barSeries.options.fill).toEqual(fills[i]);
                expect(barSeries.options.stroke).toEqual(strokes[i]);
                expect(barSeries.options.label.enabled).toBe(true);
                expect(barSeries.options.label.color).toBe('blue');
                expect(barSeries.options.label.fontSize).toBe(18);
                expect(barSeries.options.tooltip.enabled).toBe(false);
                expect(barSeries.options.tooltip.renderer).toBeDefined();
            }
        });

        it('Pie chart instance properties', async () => {
            chart = deproxy(AgCharts.create(pieChartOptions));
            if (!(chart instanceof Chart && chart.getChartType() === 'standalone')) fail();

            await waitForChartStability(chart);

            expect(chart.title?.enabled).toBe(true);
            expect(chart.title?.opts.fontSize).toBe(24);
            expect(chart.title?.opts.fontWeight).toBe('normal');

            expect(chart.ctx.chartState.getValue('options', 'background').fill).toBe('red');

            expect(chart.series[0].type).toBe('pie');
            const pieSeries = classCast(chart.series[0], PieSeries);
            expect(firstCycled(pieSeries.options.fills, 5)).toEqual(['red', 'green', 'blue', 'red', 'green']);
            expect(firstCycled(pieSeries.options.strokes, 5)).toEqual(['cyan', 'cyan', 'cyan', 'cyan', 'cyan']);
            expect(pieSeries.options.calloutLabel.enabled).toBe(true);
            expect(pieSeries.options.calloutLabel.color).toBe('yellow');
            expect(pieSeries.options.calloutLabel.fontSize).toBe(18);
            expect(pieSeries.options.tooltip.enabled).toBe(false);
            expect(pieSeries.options.tooltip.renderer).toBeDefined();
        });
    });

    describe('$lightDark in overrides', () => {
        it.each([
            ['ag-default', '#111111'],
            ['ag-default-dark', '#222222'],
            ['ag-financial-dark', '#222222'],
        ] as const)('resolves `overrides.common.background.fill` for `baseTheme: %s`', async (baseTheme, expected) => {
            chart = deproxy(
                AgCharts.create({
                    data,
                    series: [{ type: 'bar', xKey: 'label', yKey: 'v1' }],
                    theme: {
                        baseTheme,
                        // @ts-expect-error theme operations are resolved at runtime but not typed in overrides
                        overrides: { common: { background: { fill: { $lightDark: ['#111111', '#222222'] } } } },
                    },
                })
            );
            await waitForChartStability(chart);

            expect(chart.ctx.chartState.getValue('options', 'background').fill).toBe(expected);
        });
    });

    describe('dark and financial theme defaults', () => {
        it.each([
            ['ag-default', false, 'block', 'center'],
            ['ag-default-dark', true, 'block', 'center'],
            ['ag-financial', false, 'overlay', 'left'],
            ['ag-financial-dark', true, 'overlay', 'left'],
            ['ag-opal', false, 'block', 'center'],
            ['ag-opal-dark', true, 'block', 'center'],
            ['ag-opal-financial', false, 'overlay', 'left'],
            ['ag-opal-financial-dark', true, 'overlay', 'left'],
        ] as const)(
            'resolves the dark styling scope and caption defaults for %s',
            async (theme, isDark, layoutStyle, textAlign) => {
                const container = document.body.appendChild(document.createElement('div'));
                chart = deproxy(
                    AgCharts.create({
                        container,
                        data,
                        title: { text: 'Title' },
                        series: [{ type: 'bar', xKey: 'label', yKey: 'v1' }],
                        theme,
                    })
                );
                await waitForChartStability(chart);

                const darkScoped = container.querySelectorAll('.ag-charts-wrapper--dark .ag-charts-canvas-overlay');
                expect(darkScoped.length > 0).toBe(isDark);
                expect(chart.chartOptions.processedOptions.title).toMatchObject({ layoutStyle, textAlign });
            }
        );
    });

    describe('series area padding beside the navigator handles', () => {
        const seriesAreaOf = async (theme: AgChartTheme | AgChartThemeName) => {
            const container = document.body.appendChild(document.createElement('div'));
            chart = deproxy(
                AgCharts.create({ container, data, series: [{ type: 'bar', xKey: 'label', yKey: 'v1' }], theme })
            );
            await waitForChartStability(chart);
            return chart.chartOptions.processedOptions.seriesArea as { padding?: { left?: number } };
        };

        // The 24px Opal handles stick out further than the default ones, so the Opal financial themes pad to clear the toolbar.
        it.each([
            ['ag-financial', 0],
            ['ag-opal', 0],
            ['ag-opal-financial', 6],
            ['ag-opal-financial-dark', 6],
            [{ baseTheme: 'ag-opal-financial', overrides: { common: { seriesArea: { padding: { left: 2 } } } } }, 2],
        ] as const)('pads the left of the series area of %j by %s', async (theme, left) => {
            expect((await seriesAreaOf(theme as AgChartTheme | AgChartThemeName)).padding?.left ?? 0).toBe(left);
        });
    });

    describe('default shadow colour', () => {
        const create = async (theme: AgChartTheme | string, series: Partial<AgBarSeriesOptions> = {}) => {
            chart = deproxy(
                AgCharts.create({
                    width: 600,
                    height: 400,
                    data,
                    series: [
                        { type: 'bar', xKey: 'label', yKey: 'v1', shadow: { enabled: true }, ...series },
                        { type: 'line', xKey: 'label', yKey: 'v2', marker: { shadow: { enabled: true } } },
                    ],
                    theme,
                } as AgCartesianChartOptions)
            );
            await waitForChartStability(chart);
            const [bar, line] = (chart.chartOptions.processedOptions as AgCartesianChartOptions).series ?? [];
            return { bar: bar as AgBarSeriesOptions, line: line as AgLineSeriesOptions };
        };

        it.each([
            ['ag-default', 0.5],
            ['ag-default-dark', 1],
            ['ag-polychroma-dark', 1],
            ['ag-financial', 0.5],
            ['ag-financial-dark', 1],
        ])('resolves the series and marker shadow fill for %s', async (theme, expected) => {
            const { bar, line } = await create(theme);

            expect(bar.shadow).toMatchObject({ fill: '#000', fillOpacity: expected });
            expect(line.marker?.shadow).toMatchObject({ fill: '#000', fillOpacity: expected });
        });

        it('keeps a shadow fill set on the series or by a theme override on a dark theme', async () => {
            const { bar, line } = await create(
                {
                    baseTheme: 'ag-default-dark',
                    overrides: { line: { series: { marker: { shadow: { fill: 'red' } } } } },
                },
                { shadow: { enabled: true, fill: 'blue' } }
            );

            expect(bar.shadow).toMatchObject({ fill: 'blue', fillOpacity: 1 });
            expect(line.marker?.shadow).toMatchObject({ fill: 'red', fillOpacity: 1 });
        });

        it('ignores a shadow colour on the series or in a theme override, and warns that it is unknown, suggesting fill', async () => {
            const { bar, line } = await create(
                { overrides: { line: { series: { marker: { shadow: { color: 'red' } } } } } } as AgChartTheme,
                { shadow: { enabled: true, color: '#0000ff80' } } as Partial<AgBarSeriesOptions>
            );

            expect(bar.shadow).toMatchObject({ fill: '#000', fillOpacity: 0.5 });
            expect(line.marker?.shadow).toMatchObject({ fill: '#000', fillOpacity: 0.5 });
            expect(vi.mocked(console.warn).mock.calls.map(([message]) => String(message))).toEqual([
                expect.stringContaining(
                    'Unknown option `theme.overrides.line.series.marker.shadow.color`; Did you mean `fill`?'
                ),
                expect.stringContaining('Unknown option `series[0].shadow.color`; Did you mean `fill`?'),
            ]);
            vi.mocked(console.warn).mockClear();
        });
    });

    describe('border theme params', () => {
        const BASE_PARAMS = { borderColor: '#112233', borderWidth: 2 };

        const create = async (params: object, options: Partial<AgCartesianChartOptions> = {}) => {
            chart = deproxy(
                AgCharts.create({
                    data,
                    series: [{ type: 'bar', xKey: 'label', yKey: 'v1', label: { enabled: true } }],
                    theme: { params: { ...BASE_PARAMS, ...params } },
                    ...options,
                } as AgCartesianChartOptions)
            );
            await waitForChartStability(chart);
            // The processed options are typed as every chart type's; this is a cartesian chart of bar series.
            const { legend, series } = chart.chartOptions.processedOptions as AgCartesianChartOptions;
            expect(legend).toBeDefined();
            return { legend: legend!, series: series as AgBarSeriesOptions[] };
        };

        it.each([
            ['true', true, { enabled: true, stroke: '#112233', strokeWidth: 2 }],
            ['an object width', { width: 3 }, { enabled: true, stroke: '#112233', strokeWidth: 3 }],
            ['an object colour', { color: '#445566' }, { enabled: true, stroke: '#445566', strokeWidth: 2 }],
        ])('legendBorder as %s resolves the legend border', async (_name, legendBorder, expected) => {
            const { legend } = await create({ legendBorder });

            expect(legend.border).toMatchObject(expected);
        });

        it('legendBorder false disables the border', async () => {
            const { legend } = await create({ legendBorder: false });

            expect(legend.border).toMatchObject({ enabled: false, stroke: '#112233', strokeWidth: 2 });
        });

        it.each([
            ['true', true, { enabled: true, stroke: '#112233', strokeWidth: 2 }],
            ['an object width', { width: 3 }, { enabled: true, stroke: '#112233', strokeWidth: 3 }],
            ['an object colour', { color: '#445566' }, { enabled: true, stroke: '#445566', strokeWidth: 2 }],
        ])('seriesLabelBorder as %s resolves the series label border', async (_name, seriesLabelBorder, expected) => {
            const { series } = await create({ seriesLabelBorder });

            expect(series[0].label?.border).toMatchObject(expected);
        });

        it('seriesLabelBorder false leaves the label border off, with a width of 1', async () => {
            const { series } = await create({ seriesLabelBorder: false });

            expect(series[0].label?.border?.enabled).toBe(false);
            expect(series[0].label?.border?.strokeWidth).toBe(1);
        });
    });

    describe('legend padding overrides (CRT-1145, CRT-1146)', () => {
        const baseOptions = (legend: AgCartesianChartOptions['legend']): AgCartesianChartOptions => ({
            data,
            series: [
                { type: 'bar', xKey: 'label', yKey: 'v1' },
                { type: 'bar', xKey: 'label', yKey: 'v2' },
            ],
            legend,
        });

        const resolvedLegend = async (options: AgCartesianChartOptions) => {
            chart = deproxy(AgCharts.create(options));
            await waitForChartStability(chart);
            return deproxy(chart).ctx.chartState.getValue('options', 'legend');
        };

        // Padding supplied via theme.overrides must resolve identically to the same padding supplied
        // as direct chart options.
        it('CRT-1145: legend.item.padding partial-side override matches direct options', async () => {
            const padding = { left: 15, right: 15 };

            const direct = await resolvedLegend(baseOptions({ item: { padding } }));
            chart.destroy();
            const override = await resolvedLegend({
                ...baseOptions({}),
                theme: { overrides: { common: { legend: { item: { padding } } } } },
            });

            expect(override.item.padding).toEqual(direct.item.padding);
            expect(override.item.padding).toEqual({ top: 4, right: 15, bottom: 4, left: 15 });
        });

        it('CRT-1146: legend.item.marker.padding number override matches direct options', async () => {
            const direct = await resolvedLegend(baseOptions({ position: 'top', item: { marker: { padding: 8 } } }));
            chart.destroy();
            const override = await resolvedLegend({
                ...baseOptions({}),
                theme: { overrides: { common: { legend: { position: 'top', item: { marker: { padding: 8 } } } } } },
            });

            expect(override.item.marker.padding).toEqual(direct.item.marker.padding);
            expect(override.item.marker.padding).toEqual({ top: 8, right: 8, bottom: 8, left: 8 });
        });
    });

    describe('Position specific axis styling', () => {
        const theme: AgChartTheme = {
            baseTheme: 'ag-default',
            overrides: {
                area: {
                    axes: {
                        category: {
                            line: {
                                stroke: 'red',
                            },
                            label: {
                                fontSize: 12,
                            },

                            top: {},
                            right: {
                                line: {
                                    stroke: 'green',
                                },
                                label: {
                                    fontSize: 14,
                                },
                            },
                            bottom: {
                                line: {
                                    stroke: 'blue',
                                },
                                label: {
                                    fontSize: 18,
                                },
                            },
                            left: {
                                line: {
                                    stroke: 'gold',
                                },
                                label: {
                                    fontSize: 20,
                                },
                            },
                        },
                        number: {
                            top: {},
                            right: {
                                line: {
                                    stroke: 'blue',
                                },
                                label: {
                                    fontSize: 18,
                                },
                            },
                            bottom: {},
                            left: {},
                        },
                    },
                },
            },
        };

        it('Themed bottom category, unthemed left number', async () => {
            chart = deproxy(
                AgCharts.create({
                    theme,
                    data,
                    series: [
                        {
                            type: 'area',
                            xKey: 'label',
                            yKey: 'v1',
                        },
                        {
                            type: 'area',
                            xKey: 'label',
                            yKey: 'v2',
                        },
                        {
                            type: 'area',
                            xKey: 'label',
                            yKey: 'v3',
                        },
                        {
                            type: 'area',
                            xKey: 'label',
                            yKey: 'v4',
                        },
                        {
                            type: 'area',
                            xKey: 'label',
                            yKey: 'v5',
                        },
                    ],
                } as AgCartesianChartOptions)
            );
            if (!(chart instanceof Chart && chart.axes instanceof CartesianChartAxes)) fail();
            await waitForChartStability(chart);

            const axisY = chart.axes.y;
            expect(axisY.type).toBe('number');
            expect(axisY.position).toBe('left');
            expect(axisY.options.line.stroke).toBe('#dcdddd');
            expect(axisY.options?.label?.fontSize).toBe(12);

            const axisX = chart.axes.x;
            expect(axisX.type).toBe('category');
            expect(axisX.position).toBe('bottom');
            expect(axisX.options.line.stroke).toBe('blue');
            expect(axisX.options?.label?.fontSize).toBe(18);
        });

        it('Specialized chart type themed bottom category, unthemed left number', async () => {
            chart = deproxy(
                AgCharts.create({
                    theme,
                    data,
                    series: [
                        {
                            type: 'area',
                            xKey: 'label',
                            yKey: 'v1',
                        },
                        {
                            type: 'area',
                            xKey: 'label',
                            yKey: 'v2',
                        },
                        {
                            type: 'area',
                            xKey: 'label',
                            yKey: 'v3',
                        },
                        {
                            type: 'area',
                            xKey: 'label',
                            yKey: 'v4',
                        },
                        {
                            type: 'area',
                            xKey: 'label',
                            yKey: 'v5',
                        },
                    ],
                } as AgCartesianChartOptions)
            );
            if (!(chart instanceof Chart && chart.axes instanceof CartesianChartAxes)) fail();
            await waitForChartStability(chart);

            const axisY = chart.axes.y;
            expect(axisY.type).toBe('number');
            expect(axisY.position).toBe('left');
            expect(axisY.options.line.stroke).toBe('#dcdddd');
            expect(axisY.options?.label?.fontSize).toBe(12);

            const axisX = chart.axes.x;
            expect(axisX.type).toBe('category');
            expect(axisX.position).toBe('bottom');
            expect(axisX.options.line.stroke).toBe('blue');
            expect(axisX.options?.label?.fontSize).toBe(18);
        });

        it('Themed right number, unthemed top category', async () => {
            chart = deproxy(
                AgCharts.create({
                    theme,
                    data,
                    axes: {
                        y: {
                            type: 'number',
                            position: 'right',
                        },
                        x: {
                            type: 'category',
                            position: 'top',
                        },
                    },
                    series: [
                        {
                            type: 'area',
                            xKey: 'label',
                            yKey: 'v1',
                        },
                        {
                            type: 'area',
                            xKey: 'label',
                            yKey: 'v2',
                        },
                        {
                            type: 'area',
                            xKey: 'label',
                            yKey: 'v3',
                        },
                        {
                            type: 'area',
                            xKey: 'label',
                            yKey: 'v4',
                        },
                        {
                            type: 'area',
                            xKey: 'label',
                            yKey: 'v5',
                        },
                    ],
                } as AgCartesianChartOptions)
            );
            if (!(chart instanceof Chart && chart.axes instanceof CartesianChartAxes)) fail();
            await waitForChartStability(chart);

            const axisY = chart.axes.y;
            expect(axisY.type).toBe('number');
            expect(axisY.position).toBe('right');
            expect(axisY.options.line.stroke).toBe('blue');
            expect(axisY.options?.label?.fontSize).toBe(18);

            const axisX = chart.axes.x;
            expect(axisX.type).toBe('category');
            expect(axisX.position).toBe('top');
            expect(axisX.options.line.stroke).toBe('red');
            expect(axisX.options?.label?.fontSize).toBe(12);
        });

        it('Partially themed axes', async () => {
            chart = deproxy(
                AgCharts.create({
                    theme,
                    data,
                    axes: {
                        y: {
                            type: 'number',
                            position: 'right',
                            line: {
                                stroke: 'red',
                            },
                            label: {
                                fontStyle: 'italic',
                                fontFamily: 'Tahoma',
                            },
                        },
                        x: {
                            type: 'category',
                            position: 'bottom',
                            line: {
                                strokeWidth: 5,
                            },
                            label: {
                                fontWeight: 'bold',
                                rotation: 45,
                            },
                            title: {
                                text: 'Test',
                            },
                        },
                    },
                    series: [
                        {
                            type: 'area',
                            xKey: 'label',
                            yKey: 'v1',
                        },
                        {
                            type: 'area',
                            xKey: 'label',
                            yKey: 'v2',
                        },
                        {
                            type: 'area',
                            xKey: 'label',
                            yKey: 'v3',
                        },
                        {
                            type: 'area',
                            xKey: 'label',
                            yKey: 'v4',
                        },
                        {
                            type: 'area',
                            xKey: 'label',
                            yKey: 'v5',
                        },
                    ],
                } as AgCartesianChartOptions)
            );
            if (!(chart instanceof Chart && chart.axes instanceof CartesianChartAxes)) fail();
            await waitForChartStability(chart);

            const axisY = chart.axes.y;
            expect(axisY.type).toBe('number');
            expect(axisY.position).toBe('right');
            expect(axisY.options.line.stroke).toBe('red');
            expect(axisY.options?.label?.fontSize).toBe(18);
            expect(axisY.options?.label?.fontStyle).toBe('italic');
            expect(axisY.options?.label?.fontFamily).toBe('Tahoma');
            expect(axisY.options?.label?.fontWeight).toBe(400);
            expect(axisY.options?.label?.padding).toBe(5);
            expect(axisY.options?.label?.rotation).toBe(0);

            const axisX = chart.axes.x;
            expect(axisX.type).toBe('category');
            expect(axisX.position).toBe('bottom');
            expect(axisX.options.line.stroke).toBe('blue');
            expect(axisX.options.line.strokeWidth).toBe(5);
            expect(axisX.options?.label?.fontSize).toBe(18);
            expect(axisX.options?.label?.fontStyle).toBe(undefined);
            expect(axisX.options?.label?.fontFamily).toBe(
                '"IBM Plex Sans", -apple-system, "system-ui", "Segoe UI", Roboto, Oxygen-Sans, Ubuntu, Cantarell, "Helvetica Neue", sans-serif'
            );

            expect(axisX.options?.label?.fontWeight).toBe('bold');
            expect(axisX.options?.label?.rotation).toBe(45);
            expect(axisX.options.title?.text).toBe('Test');
            // Since config is provided, the `enabled` should be auto-set to `true`,
            // even though theme's default is `false`.
            expect(axisX.options.title?.enabled).toBe(true);
        });
    });

    describe('axis label fit defaults', () => {
        const fitData = data.map(({ label, v1 }, i) => ({
            label,
            group: ['Mobile', label],
            value: i + 1,
            date: new Date(2024, 0, i + 1),
            v1,
        }));
        const wholeLabels = { rotation: 0, wrapping: 'never', truncate: false };
        const fittedLabels = { wrapping: 'on-space', truncate: true };
        const truncatedLabels = { ...wholeLabels, truncate: true };

        it.each([
            ['bottom', 'category', 'bar', 'label', { ...fittedLabels, rotation: [0, 335] }],
            ['left', 'category', 'bar', 'label', { ...fittedLabels, rotation: 0 }, 0],
            ['bottom', 'grouped-category', 'bar', 'group', { ...fittedLabels, rotation: 270 }, 0],
            ['bottom', 'number', 'line', 'value', wholeLabels],
            ['bottom', 'log', 'line', 'value', wholeLabels],
            ['bottom', 'time', 'line', 'date', truncatedLabels],
            ['bottom', 'unit-time', 'bar', 'date', truncatedLabels],
        ])(
            'resolves the %s %s axis label fit defaults',
            async (position, type, seriesType, xKey, expected, threshold?: number) => {
                const vertical = position === 'left';
                chart = deproxy(
                    AgCharts.create({
                        data: fitData,
                        axes: {
                            x: { type, position, ...(type === 'unit-time' ? { unit: 'day' } : {}) },
                            y: { type: 'number', position: vertical ? 'bottom' : 'left' },
                        },
                        series: [{ type: seriesType, xKey, yKey: 'v1', ...(vertical && { direction: 'horizontal' }) }],
                    } as AgCartesianChartOptions)
                );
                await waitForChartStability(chart);

                const label = getResolvedAxisLabelOptions(chart, type);
                expect(label).toMatchObject({ ...expected, collision: { alwaysShow: false } });
                expect(label.collision.threshold).toBe(threshold);
            }
        );
    });

    describe('axis line strokeWidth', () => {
        async function createChart(axisLine: Record<string, unknown> | undefined): Promise<ChartOrProxy> {
            const created = deproxy(
                AgCharts.create({
                    data,
                    axes: {
                        x: {
                            type: 'category',
                            position: 'bottom',
                            ...(axisLine ? { line: axisLine } : {}),
                        },
                        y: {
                            type: 'number',
                            position: 'left',
                        },
                    },
                    series: [
                        {
                            type: 'line',
                            xKey: 'label',
                            yKey: 'v1',
                        },
                    ],
                } as AgCartesianChartOptions)
            );
            await waitForChartStability(created);
            return created;
        }

        it('resolves a user `strokeWidth` without a notice', async () => {
            chart = await createChart({ strokeWidth: 5 });
            if (!(chart instanceof Chart && chart.axes instanceof CartesianChartAxes)) fail();

            const axisX = chart.axes.x;
            expect(axisX.options.line.strokeWidth).toBe(5);
            expectWarningsCalls().toMatchInlineSnapshot(`[]`);
        });

        it('defaults `strokeWidth` to 1 when unset', async () => {
            chart = await createChart(undefined);
            if (!(chart instanceof Chart && chart.axes instanceof CartesianChartAxes)) fail();

            const axisX = chart.axes.x;
            expect(axisX.options.line.strokeWidth).toBe(1);
            expectWarningsCalls().toMatchInlineSnapshot(`[]`);
        });
    });

    describe('series overrides', () => {
        const theme: AgChartTheme = {
            baseTheme: 'ag-default',
            palette: {
                fills: ['red', 'green', 'blue'],
                strokes: ['cyan'],
            },
            overrides: {
                bar: {
                    series: {
                        strokeWidth: 16,
                    },
                },
                line: {
                    series: {
                        strokeWidth: 17,
                    },
                },
                area: {
                    series: {
                        strokeWidth: 18,
                    },
                },
            },
        };

        const cartesianChartOptions: AgCartesianChartOptions = {
            theme,
            data,
            series: [
                {
                    type: 'bar',
                    xKey: 'label',
                    yKey: 'v1',
                    yName: 'Reliability',
                },
                {
                    type: 'bar',
                    xKey: 'label',
                    yKey: 'v2',
                    yName: 'Ease of use',
                },
                {
                    type: 'line',
                    xKey: 'label',
                    yKey: 'v3',
                    yName: 'Performance',
                },
                {
                    type: 'area',
                    xKey: 'label',
                    yKey: 'v4',
                    yName: 'Price',
                },
            ],
        };

        it('Cartesian chart instance properties', async () => {
            chart = deproxy(AgCharts.create(cartesianChartOptions));
            if (!(chart instanceof Chart && chart.axes instanceof CartesianChartAxes)) fail();
            await waitForChartStability(chart);
            const { series } = chart;

            expect(series[0].type).toEqual('bar');
            expect(series[1].type).toEqual('bar');
            expect(series[2].type).toEqual('line');
            expect(series[3].type).toEqual('area');
            expect(classCast(series[0], BarSeries).options.strokeWidth).toEqual(16);
            expect(classCast(series[1], BarSeries).options.strokeWidth).toEqual(16);
            expect(classCast(series[2], LineSeries).options.strokeWidth).toEqual(17);
            expect(classCast(series[3], AreaSeries).options.strokeWidth).toEqual(18);
        });
    });

    describe('palette solid fills', () => {
        it('become colour strings, with the built-in colour for one that has none', () => {
            const pattern = { type: 'pattern', pattern: 'stars', stroke: 'purple' } as const;
            const fills = [
                { type: 'solid', fill: 'blue', fillOpacity: 0.5 },
                { type: 'solid', fill: 'red' },
                pattern,
                { type: 'solid' },
            ] as const;

            const { palette } = getChartTheme({ palette: { fills: [...fills] } });

            expect(palette.fills).toStrictEqual([
                'rgba(0, 0, 255, 0.5)',
                'red',
                pattern,
                getChartTheme({}).palette.fills[3],
            ]);
        });
    });

    describe('palette.markerShapes', () => {
        type ShapeHolder = { marker?: { shape?: unknown }; shape?: unknown };
        const customShapeFn = () => ({});

        const cases = [
            { type: 'line', setShape: (shape: unknown) => ({ marker: { shape } }) },
            { type: 'area', setShape: (shape: unknown) => ({ marker: { shape } }) },
            { type: 'scatter', setShape: (shape: unknown) => ({ shape }) },
        ] as const;

        const prepareOptions = () => ({
            width: 800,
            height: 600,
            animation: { enabled: false },
            data: [
                { x: 1, y0: 2, y1: 3, y2: 4, s: 3 },
                { x: 2, y0: 4, y1: 5, y2: 6, s: 5 },
            ],
        });

        const createShapeChart = (
            type: (typeof cases)[number]['type'] | 'bubble',
            theme: AgChartTheme,
            seriesOverrides: Record<string, unknown>[] = [{}, {}, {}]
        ) =>
            AgCharts.create({
                ...prepareOptions(),
                theme,
                series: seriesOverrides.map((extra, i) => ({
                    type,
                    xKey: 'x',
                    yKey: `y${i}`,
                    ...(type === 'bubble' ? { sizeKey: 's' } : {}),
                    ...extra,
                })),
            } as AgCartesianChartOptions);

        const resolvedShapes = (count = 3) =>
            Array.from({ length: count }, (_, i) => {
                const { marker, shape } = getSeriesOptions<ShapeHolder>(chart, i);
                return marker?.shape ?? shape;
            });

        describe.each(cases)('$type', ({ type, setShape }) => {
            it('rotates through the palette by series index', async () => {
                chart = createShapeChart(type, { palette: { markerShapes: ['square', customShapeFn] } });
                await waitForChartStability(chart);

                expect(resolvedShapes()).toEqual(['square', customShapeFn, 'square']);
            });

            it('prefers an explicit series shape', async () => {
                chart = createShapeChart(type, { palette: { markerShapes: ['square', 'triangle'] } }, [
                    {},
                    setShape('diamond'),
                    {},
                ]);
                await waitForChartStability(chart);

                expect(resolvedShapes()).toEqual(['square', 'diamond', 'square']);
            });

            it('replaces rather than merges with the base theme palette', async () => {
                chart = createShapeChart(type, {
                    baseTheme: {
                        baseTheme: 'ag-default',
                        palette: { markerShapes: ['square', 'triangle', 'diamond'] },
                    },
                    palette: { markerShapes: ['cross'] },
                } as unknown as AgChartTheme);
                await waitForChartStability(chart);

                expect(resolvedShapes()).toEqual(['cross', 'cross', 'cross']);
            });

            it('keeps circle when the palette sets only fills', async () => {
                chart = createShapeChart(type, { palette: { fills: ['red', 'green'] } });
                await waitForChartStability(chart);

                expect(resolvedShapes()).toEqual(['circle', 'circle', 'circle']);
            });

            it('shows the palette shapes in the legend', async () => {
                chart = createShapeChart(
                    type,
                    { palette: { markerShapes: ['square', customShapeFn] } },
                    [{}, {}, {}].map(() => (type === 'area' ? { marker: { enabled: true } } : {}))
                );
                await waitForChartStability(chart);

                const legendShapes = getLegendItemNodes(chart).map((node) => node.marker?.shape);
                expect(legendShapes).toEqual(resolvedShapes());
                expect(legendShapes).toEqual(['square', customShapeFn, 'square']);
            });
        });

        describe('bubble', () => {
            it('keeps circle in the series and legend', async () => {
                chart = createShapeChart('bubble', { palette: { markerShapes: ['square', 'triangle'] } });
                await waitForChartStability(chart);

                expect(resolvedShapes()).toEqual(['circle', 'circle', 'circle']);
                expect(getLegendItemNodes(chart).map((node) => node.marker?.shape)).toEqual([
                    'circle',
                    'circle',
                    'circle',
                ]);
            });

            it('prefers an explicit series shape', async () => {
                chart = createShapeChart('bubble', { palette: { markerShapes: ['square', 'triangle'] } }, [
                    {},
                    { shape: 'diamond' },
                    {},
                ]);
                await waitForChartStability(chart);

                expect(resolvedShapes()).toEqual(['circle', 'diamond', 'circle']);
            });

            it('still counts towards the series index of other series', async () => {
                chart = createShapeChart('line', { palette: { markerShapes: ['square', 'triangle', 'diamond'] } }, [
                    {},
                    { type: 'bubble', sizeKey: 's' },
                    {},
                ]);
                await waitForChartStability(chart);

                expect(resolvedShapes()).toEqual(['square', 'circle', 'diamond']);
            });
        });

        it('lets a theme override beat the palette', async () => {
            chart = createShapeChart('line', {
                palette: { markerShapes: ['square', 'triangle'] },
                overrides: { line: { series: { marker: { shape: 'star' } } } },
            });
            await waitForChartStability(chart);

            expect(resolvedShapes()).toEqual(['star', 'star', 'star']);
        });

        it('shows the palette shape in the legend of an area series without markers or stroke', async () => {
            chart = createShapeChart('area', { palette: { markerShapes: ['square', 'triangle'] } }, [
                { strokeWidth: 0 },
                { strokeWidth: 0 },
            ]);
            await waitForChartStability(chart);

            expect(getLegendItemNodes(chart).map((node) => node.marker?.shape)).toEqual(['square', 'triangle']);
        });
    });

    describe('Opal theme', () => {
        interface ThemedSeriesOptions {
            fill?: unknown;
            fillOpacity?: number;
            stroke?: string;
            strokeWidth?: number;
            marker: { enabled?: boolean; shape?: string; fill?: string };
        }

        const cartesianSeries = (type: 'bar' | 'line' | 'area', seriesOptions: object[] = []) =>
            ['v1', 'v2', 'v3'].map((yKey, index) => ({ type, xKey: 'label', yKey, ...seriesOptions[index] }));

        const createThemedChart = async (theme: AgChartTheme | AgChartThemeName, series: object[]) => {
            chart = deproxy(AgCharts.create({ data, width: 400, height: 300, theme, series } as AgChartOptions));
            await waitForChartStability(chart);
            return series.map((_, index) => getSeriesOptions<ThemedSeriesOptions>(chart, index));
        };

        it.each([
            ['ag-opal', ['#4884cb', '#be6503', '#257a38']],
            ['ag-opal-dark', ['#56b4e9', '#e69f00', '#2fbf8f']],
        ] as const)(
            'fills each %s bar series with a pattern in its stroke colour over a tint of its fill',
            async (theme, fills) => {
                const series = await createThemedChart(theme, cartesianSeries('bar'));
                const patterns = ['forward-slanted-lines', 'vertical-dashed-lines', 'polka-dots'];

                for (const [index, { fill, stroke }] of series.entries()) {
                    expect(fill).toMatchObject({
                        type: 'pattern',
                        pattern: patterns[index],
                        stroke,
                        backgroundFill: fills[index],
                        backgroundFillOpacity: 0.45,
                    });
                }
            }
        );

        it.each(['ag-opal', 'ag-opal-dark'] as const)(
            'draws each %s area series as a translucent pattern with a square legend marker',
            async (theme) => {
                const series = await createThemedChart(theme, cartesianSeries('area'));

                for (const { fill, fillOpacity } of series) {
                    expect(fill).toMatchObject({ type: 'pattern' });
                    expect(fillOpacity).toBe(0.6);
                }
                expect(getLegendItemNodes(chart).map((node) => node.marker?.shape)).toEqual([
                    'square',
                    'square',
                    'square',
                ]);
            }
        );

        it.each(['ag-opal', 'ag-opal-dark'] as const)(
            'shows each %s line series with its own solid marker shape',
            async (theme) => {
                const series = await createThemedChart(theme, cartesianSeries('line'));

                expect(series.map((s) => s.marker.shape)).toEqual(['circle', 'square', 'triangle']);
                for (const { marker, stroke } of series) {
                    expect(marker.enabled).toBe(true);
                    expect(marker.fill).toMatch(/^#[0-9a-f]{6}$/);
                    expect(stroke).toMatch(/^#[0-9a-f]{6}$/);
                }
            }
        );

        it('keeps user overrides above the built-in ones', async () => {
            const series = await createThemedChart(
                { baseTheme: 'ag-opal', overrides: { line: { series: { marker: { shape: 'pin' } } } } },
                cartesianSeries('line')
            );

            expect(series.map((s) => s.marker.shape)).toEqual(['pin', 'pin', 'pin']);
        });

        it('keeps user palette entries above the built-in ones', async () => {
            const series = await createThemedChart(
                { baseTheme: 'ag-opal', palette: { fills: ['#111111', '#222222', '#333333'] } },
                cartesianSeries('bar')
            );

            expect(series.map((s) => s.fill)).toEqual(['#111111', '#222222', '#333333']);
        });

        it.each([
            ['bar', cartesianSeries('bar')],
            ['pie', [{ type: 'pie', angleKey: 'v1', legendItemKey: 'label' }]],
        ])('outlines %s series with a stroke', async (_type, seriesOptions) => {
            const [series] = await createThemedChart('ag-opal', seriesOptions);

            expect(series.strokeWidth).toBeGreaterThan(0);
        });
    });
});
