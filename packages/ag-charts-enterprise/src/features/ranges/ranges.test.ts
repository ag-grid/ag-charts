import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AgCartesianChartOptions, AgChartInstance, AgIconName } from 'ag-charts-community';
import {
    type Chart,
    deproxy,
    expectWarningsCalls,
    setupMockCanvas,
    setupMockConsole,
    waitForChartStability,
} from 'ag-charts-community-test';
import type {
    AgChartThemeParams,
    AgRangesButtonValueFunctionParams,
    AgRangesButtonValueSource,
    AgRangesOptions,
    DatumDefault,
    Padding,
} from 'ag-charts-types';

import {
    getRangesDropdownMinWidth,
    setRangesDropdownMinWidth,
    setRangesToolbarWidths,
} from '../../test/featureAccessors';
import { createEnterpriseChart, prepareEnterpriseTestOptions } from '../../test/utils';
import { Ranges } from './ranges';

// `minSize` is undocumented: the theme and the price-volume preset set it, so the options type does not know it.
type RangesTestOptions = AgRangesOptions & { minSize?: number };

describe('Ranges', () => {
    setupMockConsole();
    let chart: AgChartInstance;
    setupMockCanvas();

    afterEach(() => {
        if (chart != null) {
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    describe('toolbar height caching', () => {
        // Exercises the private helper directly: JSDOM reports offsetHeight as 0, so a full-chart
        // test cannot drive the non-zero measurement path this cache is about.
        interface RangesInternals {
            getToolbarHeight(opts: object, toolbar: { getBounds(): { height: number } }): number;
            invalidateToolbarHeightCache(): void;
            isDropdown?: boolean;
            dropdownLabel?: string;
        }
        function createRanges(): RangesInternals {
            return Object.create(Ranges.prototype) as RangesInternals;
        }

        it('measures once and reuses the height while the key is unchanged', () => {
            const ranges = createRanges();
            const opts = {};
            const toolbar = { getBounds: vi.fn(() => ({ height: 24 })) };

            expect(ranges.getToolbarHeight(opts, toolbar)).toBe(24);
            expect(ranges.getToolbarHeight(opts, toolbar)).toBe(24);
            expect(toolbar.getBounds).toHaveBeenCalledTimes(1);
        });

        it('re-measures when the resolved options reference changes', () => {
            const ranges = createRanges();
            const toolbar = { getBounds: vi.fn(() => ({ height: 24 })) };

            ranges.getToolbarHeight({}, toolbar);
            ranges.getToolbarHeight({}, toolbar);

            expect(toolbar.getBounds).toHaveBeenCalledTimes(2);
        });

        it('re-measures when the shown toolbar toggles to the dropdown', () => {
            const ranges = createRanges();
            const opts = {};
            const toolbar = { getBounds: vi.fn(() => ({ height: 24 })) };

            ranges.isDropdown = false;
            ranges.getToolbarHeight(opts, toolbar);
            ranges.isDropdown = true;
            ranges.getToolbarHeight(opts, toolbar);

            expect(toolbar.getBounds).toHaveBeenCalledTimes(2);
        });

        // Text metrics are not part of the key, so the `font:load` listener must reset the cache;
        // without this a late webfont leaves the height pinned to fallback-font metrics.
        it('re-measures after the cache is invalidated by a font load', () => {
            const ranges = createRanges();
            const opts = {};
            const toolbar = { getBounds: vi.fn(() => ({ height: 24 })) };

            ranges.getToolbarHeight(opts, toolbar);
            ranges.invalidateToolbarHeightCache();

            expect(ranges.getToolbarHeight(opts, toolbar)).toBe(24);
            expect(toolbar.getBounds).toHaveBeenCalledTimes(2);
        });

        it('never caches a zero height (toolbar not yet laid out)', () => {
            const ranges = createRanges();
            const opts = {};
            const toolbar = { getBounds: vi.fn(() => ({ height: 0 })) };

            expect(ranges.getToolbarHeight(opts, toolbar)).toBe(0);
            expect(ranges.getToolbarHeight(opts, toolbar)).toBe(0);
            expect(toolbar.getBounds).toHaveBeenCalledTimes(2);
        });
    });

    describe('buttonSize', () => {
        const create = async (ranges: RangesTestOptions) => {
            const options: AgCartesianChartOptions = {
                data: Array.from({ length: 20 }, (_, i) => ({ x: i, y: i * 10 })),
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                axes: {
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
                ranges: { enabled: true, buttons: [{ label: 'All', value: [0, 19] }], ...ranges },
            };
            chart = await createEnterpriseChart(options);
            return deproxy(chart);
        };

        const rangeButtons = (proxy: Chart, toolbar: 'buttons' | 'dropdown') =>
            Array.from<HTMLElement>(
                proxy.ctx.agDocument.body.querySelectorAll(
                    `.ag-charts-range-buttons--${toolbar} .ag-charts-toolbar__button`
                )
            );

        it('sizes the range buttons and the dropdown button when set', async () => {
            const proxy = await create({ buttonSize: 44 });

            for (const toolbar of ['buttons', 'dropdown'] as const) {
                const buttons = rangeButtons(proxy, toolbar);
                expect(buttons.length).toBeGreaterThan(0);
                for (const button of buttons) {
                    expect(button.classList.contains('ag-charts-toolbar__button--sized')).toBe(true);
                    expect(button.style.getPropertyValue('--toolbar-button-size')).toBe('44px');
                }
            }
        });

        it('emits no sizing when unset, leaving minSize in effect', async () => {
            const proxy = await create({ minSize: 34 });

            for (const toolbar of ['buttons', 'dropdown'] as const) {
                for (const button of rangeButtons(proxy, toolbar)) {
                    expect(button.classList.contains('ag-charts-toolbar__button--sized')).toBe(false);
                    expect(button.style.getPropertyValue('--toolbar-button-size')).toBe('');
                }
            }
        });

        it('takes precedence over minSize', async () => {
            const proxy = await create({ buttonSize: 44, minSize: 34 });

            for (const button of rangeButtons(proxy, 'buttons')) {
                expect(button.style.getPropertyValue('--toolbar-button-size')).toBe('44px');
            }
        });

        it('shows a custom button icon in the dropdown menu', async () => {
            const icon = { type: 'image', svg: '<svg/>' } as unknown as AgIconName;
            const proxy = await create({
                dropdown: { visible: 'always' },
                buttons: [{ label: 'All', value: [0, 19], icon }],
            });

            rangeButtons(proxy, 'dropdown')[0].click();
            await waitForChartStability(chart);

            const menuIcon = proxy.ctx.agDocument.body.querySelector<HTMLElement>('.ag-charts-menu__icon');
            expect(menuIcon?.className).toBe('ag-charts-icon ag-charts-menu__icon');
            expect(menuIcon?.style.getPropertyValue('--icon')).toContain('data:image/svg+xml');
        });

        it('resets the dropdown minimum width when the size changes', async () => {
            const ranges: AgRangesOptions = {
                enabled: true,
                dropdown: { visible: 'always' },
                buttons: [{ label: 'All', value: [0, 19] }],
            };
            await create({ ...ranges, buttonSize: 40 });
            const withSize = (buttonSize: number) =>
                chart.update({
                    data: Array.from({ length: 20 }, (_, i) => ({ x: i, y: i * 10 })),
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    ranges: { ...ranges, buttonSize },
                });

            setRangesDropdownMinWidth(chart, 999);
            await withSize(40);
            await waitForChartStability(chart);
            expect(getRangesDropdownMinWidth(chart)).toBe(999);

            await withSize(50);
            await waitForChartStability(chart);
            expect(getRangesDropdownMinWidth(chart)).not.toBe(999);
        });

        // `getBounds()` prefers an inline width, so the width written by the previous layout must not
        // survive into the next measurement, or the overflow check and alignment would use the old size.
        it('re-measures both toolbars instead of reusing their inline widths when the size changes', async () => {
            const ranges: AgRangesOptions = { enabled: true, buttons: [{ label: 'All', value: [0, 19] }] };
            const proxy = await create({ ...ranges, buttonSize: 40 });
            const toolbars = (['buttons', 'dropdown'] as const).map(
                (toolbar) =>
                    proxy.ctx.agDocument.body.querySelector(`.ag-charts-range-buttons--${toolbar}`) as HTMLElement
            );

            setRangesToolbarWidths(chart, 999);
            for (const toolbar of toolbars) expect(toolbar.style.width).toBe('999px');
            await chart.update({
                data: Array.from({ length: 20 }, (_, i) => ({ x: i, y: i * 10 })),
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                ranges: { ...ranges, buttonSize: 50 },
            });
            await waitForChartStability(chart);

            for (const toolbar of toolbars) {
                expect(toolbar.style.width).not.toBe('999px');
            }
        });
    });

    describe('AG-16886 button value function source parameter', () => {
        it('should pass source parameter to AgRangesButtonValueFunction', async () => {
            const receivedSources: AgRangesButtonValueSource[] = [];

            const options: AgCartesianChartOptions = {
                data: Array.from({ length: 20 }, (_, i) => ({ x: i, y: i * 10 })),
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                axes: {
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
                ranges: {
                    enabled: true,
                    buttons: [
                        {
                            label: 'Custom',
                            value: ({ source }: AgRangesButtonValueFunctionParams) => {
                                receivedSources.push(source);
                                return [5, 15];
                            },
                        },
                    ],
                },
            };

            chart = await createEnterpriseChart(options);

            // The range-check source should have been received during initial button enablement validation
            expect(receivedSources).toContain('range-check');
        });
    });

    describe('AG-16892 button value function params object', () => {
        it('should pass a params object with the domain and window bounds', async () => {
            const receivedParams: AgRangesButtonValueFunctionParams[] = [];

            const options: AgCartesianChartOptions = {
                data: Array.from({ length: 20 }, (_, i) => ({ x: i, y: i * 10 })),
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                axes: {
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
                ranges: {
                    enabled: true,
                    buttons: [
                        {
                            label: 'Custom',
                            value: (params: AgRangesButtonValueFunctionParams) => {
                                receivedParams.push(params);
                                return [5, 15];
                            },
                        },
                    ],
                },
            };

            chart = await createEnterpriseChart(options);

            expect(receivedParams.length).toBeGreaterThan(0);
            const params = receivedParams[0];
            expect(typeof params.start).toBe('number');
            expect(typeof params.end).toBe('number');
            expect(typeof params.windowStart).toBe('number');
            expect(typeof params.windowEnd).toBe('number');
        });
    });

    describe('AG-17538 button value function context parameter', () => {
        interface RangesContext {
            tz: string;
        }

        it('should pass the chart-level context to the value function', async () => {
            const receivedContexts: Array<RangesContext | undefined> = [];

            const options: AgCartesianChartOptions<DatumDefault, RangesContext> = {
                data: Array.from({ length: 20 }, (_, i) => ({ x: i, y: i * 10 })),
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                axes: {
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
                context: { tz: 'UTC' },
                ranges: {
                    enabled: true,
                    buttons: [
                        {
                            label: 'Custom',
                            value: ({ context }: AgRangesButtonValueFunctionParams<RangesContext>) => {
                                receivedContexts.push(context);
                                return [5, 15];
                            },
                        },
                    ],
                },
            };

            chart = await createEnterpriseChart(options);

            expect(receivedContexts.length).toBeGreaterThan(0);
            expect(receivedContexts[0]).toEqual({ tz: 'UTC' });
        });

        it('should pass undefined context when none is configured', async () => {
            const receivedContexts: Array<RangesContext | undefined> = [];

            const options: AgCartesianChartOptions = {
                data: Array.from({ length: 20 }, (_, i) => ({ x: i, y: i * 10 })),
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                axes: {
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
                ranges: {
                    enabled: true,
                    buttons: [
                        {
                            label: 'Custom',
                            value: ({ context }: AgRangesButtonValueFunctionParams) => {
                                receivedContexts.push(context as RangesContext | undefined);
                                return [5, 15];
                            },
                        },
                    ],
                },
            };

            chart = await createEnterpriseChart(options);

            expect(receivedContexts.length).toBeGreaterThan(0);
            expect(receivedContexts[0]).toBeUndefined();
        });
    });

    it('names each range button from its ariaLabel, tooltip or label', async () => {
        chart = await createEnterpriseChart({
            data: Array.from({ length: 20 }, (_, i) => ({ x: i, y: i * 10 })),
            series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            axes: { x: { type: 'number', position: 'bottom' }, y: { type: 'number', position: 'left' } },
            ranges: {
                enabled: true,
                buttons: [
                    { label: 'A', ariaLabel: 'First range', value: [0, 5] },
                    { label: 'B', tooltip: 'Second range', value: [0, 10] },
                    { label: 'All', value: [0, 19] },
                ],
            },
        });

        const names = Array.from(
            deproxy(chart).ctx.agDocument.body.querySelectorAll(
                '.ag-charts-range-buttons--buttons .ag-charts-toolbar__button'
            ),
            (button) => button.getAttribute('aria-label')
        );
        expect(names).toEqual(['First range', 'Second range', 'All']);
    });

    it('marks only the pressed range button as current until the zoom changes', async () => {
        chart = await createEnterpriseChart({
            data: Array.from({ length: 20 }, (_, i) => ({ x: i, y: i * 10 })),
            series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            axes: { x: { type: 'number', position: 'bottom' }, y: { type: 'number', position: 'left' } },
            zoom: { enabled: true },
            ranges: {
                enabled: true,
                buttons: [
                    { label: 'A', ariaLabel: 'First range', value: [0, 5] },
                    { label: 'B', ariaLabel: 'Second range', value: [0, 10] },
                ],
            },
        });
        const buttons = () =>
            Array.from(
                deproxy(chart).ctx.agDocument.body.querySelectorAll<HTMLElement>(
                    '.ag-charts-range-buttons--buttons .ag-charts-toolbar__button'
                )
            );
        const current = () => buttons().map((button) => button.getAttribute('aria-current'));
        const press = async (index: number) => {
            buttons()[index].click();
            await waitForChartStability(chart);
        };

        expect(current()).toEqual([null, null]);

        await press(0);
        expect(current()).toEqual(['true', null]);

        await press(1);
        expect(current()).toEqual([null, 'true']);

        await chart.setState({ ...chart.getState(), zoom: { ratioX: { start: 0.1, end: 0.3 } } });
        await waitForChartStability(chart);
        expect(current()).toEqual([null, null]);
    });

    it('warns once for each custom range button that sets none of ariaLabel, tooltip or label', async () => {
        const options: AgCartesianChartOptions = {
            data: Array.from({ length: 20 }, (_, i) => ({ x: i, y: i * 10 })),
            series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            ranges: {
                enabled: true,
                buttons: [{ label: '5', value: [0, 5] }, { value: [0, 10] }, { tooltip: '', value: [0, 19] }],
            },
        };
        chart = await createEnterpriseChart(options);
        await chart.update(prepareEnterpriseTestOptions(options));

        expectWarningsCalls().toEqual([
            [
                'AG Charts - Option `ranges.buttons[1]` has no accessible name; set one of `ariaLabel`, `tooltip` or `label`.',
            ],
        ]);
    });

    describe('theme params', () => {
        const resolvedRanges = async (params: AgChartThemeParams, ranges: AgRangesOptions = {}) => {
            const options: AgCartesianChartOptions = {
                data: Array.from({ length: 20 }, (_, i) => ({ x: i, y: i * 10 })),
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                axes: {
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
                ranges: { enabled: true, buttons: [{ label: 'All', value: [0, 19] }], ...ranges },
                theme: { params },
            };

            chart = await createEnterpriseChart(options);
            return deproxy(chart).ctx.chartState.getValue('options', 'ranges');
        };

        it('derives the button and dropdown lineHeight from their own fontSize', async () => {
            const ranges = await resolvedRanges(
                { chromeLineHeight: 1.5 },
                { fontSize: 10, button: { fontSize: 20 }, dropdown: { fontSize: 16 } }
            );

            expect(ranges?.button?.lineHeight).toBe(30);
            expect(ranges?.dropdown?.lineHeight).toBe(24);
        });

        it('passes a set ranges lineHeight on to the button and dropdown', async () => {
            const ranges = await resolvedRanges(
                { chromeLineHeight: 1.5 },
                { lineHeight: 18, button: { fontSize: 20 }, dropdown: { fontSize: 16 } }
            );

            expect(ranges?.button?.lineHeight).toBe(18);
            expect(ranges?.dropdown?.lineHeight).toBe(18);
        });

        it('button text follows buttonTextColor, not chromeTextColor', async () => {
            const ranges = await resolvedRanges({ buttonTextColor: 'red', chromeTextColor: 'blue' });

            expect(ranges?.button?.textColor).toBe('red');
        });

        it('button hover text follows buttonTextColor', async () => {
            const ranges = await resolvedRanges({ buttonTextColor: 'red', chromeTextColor: 'blue' });

            expect(ranges?.button?.hover?.textColor).toBe('red');
        });

        it('disabled button text fades buttonTextColor, not chromeTextColor', async () => {
            const textColor = (await resolvedRanges({ buttonTextColor: 'red', chromeTextColor: 'blue' }))?.button
                ?.disabled?.textColor;
            chart.destroy();
            const expected = (await resolvedRanges({ chromeTextColor: 'red' }))?.button?.disabled?.textColor;

            expect(textColor).toBeDefined();
            expect(textColor).toBe(expected);
        });

        it('disabled button background derives from buttonBackgroundColor rather than chromeBackgroundColor', async () => {
            const fill = (await resolvedRanges({ buttonBackgroundColor: 'red', chromeBackgroundColor: 'blue' }))?.button
                ?.disabled?.fill;
            chart.destroy();
            const expected = (await resolvedRanges({ chromeBackgroundColor: 'red' }))?.button?.disabled?.fill;
            chart.destroy();
            const fallback = (await resolvedRanges({}))?.button?.disabled?.fill;

            expect(fill).toBe(expected);
            expect(fill).not.toBe(fallback);
        });

        it('an explicit buttonDisabledBackgroundColor wins over a custom buttonBackgroundColor', async () => {
            const ranges = await resolvedRanges({
                buttonBackgroundColor: 'red',
                buttonDisabledBackgroundColor: 'rgb(7, 7, 7)',
            });

            expect(ranges?.button?.disabled?.fill).toBe('rgb(7, 7, 7)');
        });

        it('button text falls back to chromeTextColor when buttonTextColor is unset', async () => {
            const ranges = await resolvedRanges({ chromeTextColor: 'blue' });

            expect(ranges?.button?.textColor).toBe('blue');
        });

        it('button text ignores textColor once chromeTextColor is set', async () => {
            const ranges = await resolvedRanges({ textColor: 'green', chromeTextColor: 'blue' });

            expect(ranges?.button?.textColor).toBe('blue');
        });

        it('button states keep their default styling', async () => {
            const ranges = await resolvedRanges({ borderColor: 'gray', accentColor: 'teal' });

            expect(ranges?.button?.hover?.fill).toBeDefined();
            expect(ranges?.button?.hover?.fill).toBe(ranges?.button?.active?.fill);
            expect(ranges?.button?.hover?.stroke).toBe('gray');
            expect(ranges?.button?.disabled?.stroke).toBe('gray');
            expect(ranges?.button?.active?.stroke).toBe('teal');
            expect(ranges?.button?.active?.textColor).toBe('teal');
        });

        it('button states follow the button state params', async () => {
            const ranges = await resolvedRanges({
                buttonHoverBackgroundColor: 'rgb(1, 1, 1)',
                buttonHoverTextColor: 'rgb(2, 2, 2)',
                buttonHoverBorder: { color: 'rgb(3, 3, 3)' },
                buttonActiveBackgroundColor: 'rgb(4, 4, 4)',
                buttonActiveTextColor: 'rgb(5, 5, 5)',
                buttonActiveBorder: { color: 'rgb(6, 6, 6)' },
                buttonDisabledBackgroundColor: 'rgb(7, 7, 7)',
                buttonDisabledTextColor: 'rgb(8, 8, 8)',
                buttonDisabledBorder: { color: 'rgb(9, 9, 9)' },
            });

            expect(ranges?.button?.hover).toMatchObject({
                fill: 'rgb(1, 1, 1)',
                textColor: 'rgb(2, 2, 2)',
                stroke: 'rgb(3, 3, 3)',
            });
            expect(ranges?.button?.active).toMatchObject({
                fill: 'rgb(4, 4, 4)',
                textColor: 'rgb(5, 5, 5)',
                stroke: 'rgb(6, 6, 6)',
            });
            expect(ranges?.button?.disabled).toMatchObject({
                fill: 'rgb(7, 7, 7)',
                textColor: 'rgb(8, 8, 8)',
                stroke: 'rgb(9, 9, 9)',
            });
        });

        it('hover and disabled states inherit a user-set text colour and stroke', async () => {
            const options: AgCartesianChartOptions = {
                data: Array.from({ length: 20 }, (_, i) => ({ x: i, y: i * 10 })),
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                axes: {
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
                ranges: {
                    enabled: true,
                    textColor: 'red',
                    stroke: 'green',
                    buttons: [{ label: 'All', value: [0, 19] }],
                },
            };
            chart = await createEnterpriseChart(options);
            const ranges = deproxy(chart).ctx.chartState.getValue('options', 'ranges');

            expect(ranges?.button?.hover?.textColor).toBe('red');
            expect(ranges?.button?.hover?.stroke).toBe('green');
            expect(ranges?.button?.disabled?.stroke).toBe('green');
        });

        it('a false state border hides the border colour', async () => {
            const ranges = await resolvedRanges({ buttonHoverBorder: false });

            expect(ranges?.button?.hover?.stroke).toBe('transparent');
        });

        it('a false state border keeps the base border width', async () => {
            const ranges = await resolvedRanges({
                buttonBorder: { color: 'black', width: 2 },
                buttonHoverBorder: false,
            });

            expect(ranges?.button?.hover).toMatchObject({ stroke: 'transparent', strokeWidth: 2 });
        });

        it('state borders set to true inherit the buttonBorder colour and width', async () => {
            const ranges = await resolvedRanges({
                borderColor: 'purple',
                buttonBorder: { color: 'black', width: 2 },
                buttonHoverBorder: true,
                buttonActiveBorder: true,
                buttonDisabledBorder: true,
            });

            for (const state of ['hover', 'active', 'disabled'] as const) {
                expect(ranges?.button?.[state]).toMatchObject({ stroke: 'black', strokeWidth: 2 });
            }
        });

        it('a boolean buttonBorder follows borderWidth in every state', async () => {
            const ranges = await resolvedRanges({
                borderColor: 'purple',
                borderWidth: 4,
                buttonBorder: true,
                buttonActiveBorder: true,
            });

            const border = { stroke: 'purple', strokeWidth: 4 };
            expect(ranges?.button).toMatchObject(border);
            expect(ranges?.button?.hover).toMatchObject(border);
            expect(ranges?.button?.active).toMatchObject(border);
            expect(ranges?.button?.disabled?.strokeWidth).toBe(4);
            expect(ranges?.dropdown?.strokeWidth).toBe(4);
        });

        it('state border objects apply their width in that state', async () => {
            const ranges = await resolvedRanges({
                buttonHoverBorder: { color: 'orange', width: 6 },
                buttonActiveBorder: { color: 'green', width: 6 },
                buttonDisabledBorder: { color: 'red', width: 6 },
            });

            expect(ranges?.button?.strokeWidth).toBe(1);
            expect(ranges?.button?.hover).toMatchObject({ stroke: 'orange', strokeWidth: 6 });
            expect(ranges?.button?.active).toMatchObject({ stroke: 'green', strokeWidth: 6 });
            expect(ranges?.button?.disabled).toMatchObject({ stroke: 'red', strokeWidth: 6 });
        });

        it('state border objects fill an unset colour or width from buttonBorder', async () => {
            const ranges = await resolvedRanges({
                buttonBorder: { color: 'black', width: 2 },
                buttonHoverBorder: { width: 4 },
                buttonDisabledBorder: { color: 'red' },
            });

            expect(ranges?.button?.hover).toMatchObject({ stroke: 'black', strokeWidth: 4 });
            expect(ranges?.button?.disabled).toMatchObject({ stroke: 'red', strokeWidth: 2 });
        });

        it('state border widths default to the buttonBorder width', async () => {
            const ranges = await resolvedRanges({ buttonBorder: { color: 'black', width: 3 } });

            for (const state of ['hover', 'active', 'disabled'] as const) {
                expect(ranges?.button?.[state]?.strokeWidth).toBe(3);
            }
        });

        it('a user-set strokeWidth applies in every state', async () => {
            const options: AgCartesianChartOptions = {
                data: Array.from({ length: 20 }, (_, i) => ({ x: i, y: i * 10 })),
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                ranges: { enabled: true, strokeWidth: 3, buttons: [{ label: 'All', value: [0, 19] }] },
                theme: { params: { buttonHoverBorder: { color: 'orange', width: 6 } } },
            };
            chart = await createEnterpriseChart(options);
            const ranges = deproxy(chart).ctx.chartState.getValue('options', 'ranges');

            for (const state of ['hover', 'active', 'disabled'] as const) {
                expect(ranges?.button?.[state]?.strokeWidth).toBe(3);
            }
        });

        it('a user-set button strokeWidth applies in every button state', async () => {
            const options: AgCartesianChartOptions = {
                data: Array.from({ length: 20 }, (_, i) => ({ x: i, y: i * 10 })),
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                ranges: { enabled: true, button: { strokeWidth: 3 }, buttons: [{ label: 'All', value: [0, 19] }] },
                theme: { params: { buttonHoverBorder: { color: 'orange', width: 6 } } },
            };
            chart = await createEnterpriseChart(options);
            const ranges = deproxy(chart).ctx.chartState.getValue('options', 'ranges');

            for (const state of ['hover', 'active', 'disabled'] as const) {
                expect(ranges?.button?.[state]?.strokeWidth).toBe(3);
            }
            expect(ranges?.dropdown?.hover?.strokeWidth).toBe(6);
        });

        it('button padding keeps its fixed default', async () => {
            const ranges = await resolvedRanges({});

            expect(ranges?.button?.padding).toEqual({ top: 6, right: 9, bottom: 6, left: 9 });
        });

        const resolvedUserPadding = async (padding: Padding) => {
            const options: AgCartesianChartOptions = {
                data: Array.from({ length: 20 }, (_, i) => ({ x: i, y: i * 10 })),
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                ranges: { enabled: true, padding, buttons: [{ label: 'All', value: [0, 19] }] },
            };
            chart = await createEnterpriseChart(options);
            return deproxy(chart).ctx.chartState.getValue('options', 'ranges')?.button?.padding;
        };

        it('a user-set padding number replaces the default', async () => {
            expect(await resolvedUserPadding(4)).toBe(4);
        });

        it('a user-set partial padding object replaces the default', async () => {
            expect(await resolvedUserPadding({ top: 2 })).toEqual({ top: 2 });
        });
    });
});
