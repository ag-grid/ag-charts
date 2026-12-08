import { vi } from 'vitest';

import { getDocument } from 'ag-charts-core';
import type {
    AgAxisLabelFormatterParams,
    AgBarSeriesItemStylerParams,
    AgCartesianChartOptions,
    AgChartInstance,
} from 'ag-charts-types';

import type {
    MockAPICallback,
    MockAxisLabelFormatter,
    MockBarItemStyler,
    MockOverlayRenderer,
    MockSeriesLabelFormatter,
    MockTooltipRenderer,
} from './test/freezableMock';
import { newFreezableMock } from './test/freezableMock';
import { visibleItems } from './test/glowRender';
import {
    type Chart,
    IMAGE_SNAPSHOT_DEFAULTS,
    compareImageSnapshot,
    createChart,
    expectWarningsCalls,
    hoverAction,
    prepareTestOptions,
    setupMockCanvas,
    setupMockConsole,
    waitForChartStability,
} from './test/utils';

// `allowNullKeys` is an internal series option, absent from the public types; spreading it keeps the series typed.
const ALLOW_NULL_KEYS = { allowNullKeys: true };

describe('AG-13024 API context', () => {
    setupMockConsole();
    setupMockCanvas();
    const myTest: AgCartesianChartOptions<any, number> = {
        theme: {
            overrides: {
                common: {
                    axes: {
                        number: {},
                    },
                },
            },
        },
    };
    myTest satisfies any;

    type TDatum = { quarter: 'q1' | 'q2' | 'q3' | 'q4'; Toyota: number; Ford: number; BMW: number };
    type TContext = { name: string };
    type TFreezable<TMock extends MockAPICallback<TDatum, TContext>> = ReturnType<typeof newFreezable<TMock>>;

    let chart: AgChartInstance;
    let options: AgCartesianChartOptions<TDatum, TContext>;
    let seriesContext0: TContext;
    let seriesContext1: TContext;
    let seriesContext2: TContext;
    let axisContext: TContext;
    let rootContext: TContext;
    let itemStyler: TFreezable<MockBarItemStyler<TDatum, TContext>>;
    let axisLabelFormatter: TFreezable<MockAxisLabelFormatter<TDatum, TContext>>;
    let seriesLabelFormatter: TFreezable<MockSeriesLabelFormatter<TDatum, TContext>>;
    let tooltipRenderer: TFreezable<MockTooltipRenderer<TDatum, TContext>>;

    function newFreezable<TMock extends MockAPICallback<TDatum, TContext>>(fn: TMock) {
        return newFreezableMock<TDatum, TContext, TMock>(fn);
    }

    async function oneTooltipCallback() {
        await hoverAction(130, 363)(chart); // datum 1, series 1
        await waitForChartStability(chart);
    }

    async function threeTooltipCallback() {
        await hoverAction(130, 363)(chart); // datum 1, series 1
        await waitForChartStability(chart);
        await hoverAction(163, 369)(chart); // datum 2, series 1
        await waitForChartStability(chart);
        await hoverAction(205, 370)(chart); // datum 3, series 1
        await waitForChartStability(chart);
    }

    beforeEach(() => {
        seriesContext0 = { name: '[0]: toyota' };
        seriesContext1 = { name: '[1]: ford' };
        seriesContext2 = { name: '[2]: bmw' };
        axisContext = { name: 'X axis context' };
        rootContext = { name: 'root context' };
        itemStyler = newFreezable<MockBarItemStyler<TDatum, TContext>>(
            (params: AgBarSeriesItemStylerParams<TDatum, TContext>) => {
                params.context satisfies TContext | undefined;
                return undefined;
            }
        );
        axisLabelFormatter = newFreezable<MockAxisLabelFormatter<TDatum, TContext>>(
            (params: AgAxisLabelFormatterParams<TContext>) => {
                params.context satisfies TContext | undefined;
                return undefined;
            }
        );
        seriesLabelFormatter = newFreezable<MockSeriesLabelFormatter<TDatum, TContext>>((params) => {
            params.context satisfies TContext | undefined;
            return undefined;
        });
        tooltipRenderer = newFreezable<MockTooltipRenderer<TDatum, TContext>>((params) => {
            params.context satisfies TContext | undefined;
            return '';
        });
        options = {
            theme: {
                overrides: {
                    bar: {
                        series: {
                            itemStyler: itemStyler.frozen,
                            label: { enabled: true, formatter: seriesLabelFormatter.frozen },
                            tooltip: { renderer: tooltipRenderer.frozen },
                        },
                    },
                },
            },
            tooltip: { mode: 'shared' },
            data: [
                { quarter: 'q1', Toyota: 120000, Ford: 95000, BMW: 80000 },
                { quarter: 'q2', Toyota: 150000, Ford: 110000, BMW: 90000 },
                { quarter: 'q3', Toyota: 170000, Ford: 120000, BMW: 95000 },
                { quarter: 'q4', Toyota: 160000, Ford: 115000, BMW: 92000 },
            ],
            series: [
                { type: 'bar', xKey: 'quarter', yKey: 'Toyota', context: seriesContext0 },
                { type: 'bar', xKey: 'quarter', yKey: 'Ford', context: seriesContext1 },
                { type: 'bar', xKey: 'quarter', yKey: 'BMW', context: seriesContext2 },
            ],
            axes: {
                x: {
                    type: 'category',
                    position: 'bottom',
                    label: { formatter: axisLabelFormatter.frozen },
                    context: axisContext,
                },
                y: { type: 'number', position: 'left' },
            },
        };
    });

    afterEach(() => {
        expect(Object.isFrozen(seriesContext0)).toBe(false);
        expect(Object.isFrozen(seriesContext1)).toBe(false);
        expect(Object.isFrozen(seriesContext2)).toBe(false);
        expect(Object.isFrozen(axisContext)).toBe(false);
        expect(Object.isFrozen(rootContext)).toBe(false);
        if (chart != null) {
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    describe('without root context', () => {
        beforeEach(async () => {
            chart = await createChart(options);
        });
        it('itemStyler', () => {
            itemStyler.expect().toHaveBeenCalledTimes(12);
            itemStyler.expect().nthCalledWithContext(0, seriesContext0);
            itemStyler.expect().nthCalledWithContext(1, seriesContext0);
            itemStyler.expect().nthCalledWithContext(2, seriesContext0);
            itemStyler.expect().nthCalledWithContext(3, seriesContext0);
            itemStyler.expect().nthCalledWithContext(4, seriesContext1);
            itemStyler.expect().nthCalledWithContext(5, seriesContext1);
            itemStyler.expect().nthCalledWithContext(6, seriesContext1);
            itemStyler.expect().nthCalledWithContext(7, seriesContext1);
            itemStyler.expect().nthCalledWithContext(8, seriesContext2);
            itemStyler.expect().nthCalledWithContext(9, seriesContext2);
            itemStyler.expect().nthCalledWithContext(10, seriesContext2);
            itemStyler.expect().nthCalledWithContext(11, seriesContext2);
        });
        it('seriesLabelFormatter', () => {
            seriesLabelFormatter.expect().toHaveBeenCalledTimes(12);
            seriesLabelFormatter.expect().nthCalledWithContext(0, seriesContext0);
            seriesLabelFormatter.expect().nthCalledWithContext(1, seriesContext0);
            seriesLabelFormatter.expect().nthCalledWithContext(2, seriesContext0);
            seriesLabelFormatter.expect().nthCalledWithContext(3, seriesContext0);
            seriesLabelFormatter.expect().nthCalledWithContext(4, seriesContext1);
            seriesLabelFormatter.expect().nthCalledWithContext(5, seriesContext1);
            seriesLabelFormatter.expect().nthCalledWithContext(6, seriesContext1);
            seriesLabelFormatter.expect().nthCalledWithContext(7, seriesContext1);
            seriesLabelFormatter.expect().nthCalledWithContext(8, seriesContext2);
            seriesLabelFormatter.expect().nthCalledWithContext(9, seriesContext2);
            seriesLabelFormatter.expect().nthCalledWithContext(10, seriesContext2);
            seriesLabelFormatter.expect().nthCalledWithContext(11, seriesContext2);
        });
        it('axisLabelFormatter', () => {
            axisLabelFormatter.expect().toHaveBeenCalledTimes(8).withContext(axisContext);
        });
        it('tooltipRenderer', async () => {
            tooltipRenderer.expect().toHaveBeenCalledTimes(0);
            await threeTooltipCallback();
            tooltipRenderer.expect().toHaveBeenCalledTimes(9);
            tooltipRenderer.expect().nthCalledWithContext(0, seriesContext0);
            tooltipRenderer.expect().nthCalledWithContext(1, seriesContext1);
            tooltipRenderer.expect().nthCalledWithContext(2, seriesContext2);
            tooltipRenderer.expect().nthCalledWithContext(3, seriesContext1);
            tooltipRenderer.expect().nthCalledWithContext(4, seriesContext0);
            tooltipRenderer.expect().nthCalledWithContext(5, seriesContext2);
            tooltipRenderer.expect().nthCalledWithContext(6, seriesContext2);
            tooltipRenderer.expect().nthCalledWithContext(7, seriesContext0);
            tooltipRenderer.expect().nthCalledWithContext(8, seriesContext1);
        });
    });

    describe('with root context', () => {
        beforeEach(() => {
            options.context = rootContext;
        });
        it('no pass-through', async () => {
            chart = await createChart(options);
            itemStyler.expect().toHaveBeenCalledTimes(12);
            itemStyler.expect().nthCalledWithContext(0, seriesContext0);
            itemStyler.expect().nthCalledWithContext(1, seriesContext0);
            itemStyler.expect().nthCalledWithContext(2, seriesContext0);
            itemStyler.expect().nthCalledWithContext(3, seriesContext0);
            itemStyler.expect().nthCalledWithContext(4, seriesContext1);
            itemStyler.expect().nthCalledWithContext(5, seriesContext1);
            itemStyler.expect().nthCalledWithContext(6, seriesContext1);
            itemStyler.expect().nthCalledWithContext(7, seriesContext1);
            itemStyler.expect().nthCalledWithContext(8, seriesContext2);
            itemStyler.expect().nthCalledWithContext(9, seriesContext2);
            itemStyler.expect().nthCalledWithContext(10, seriesContext2);
            itemStyler.expect().nthCalledWithContext(11, seriesContext2);
            seriesLabelFormatter.expect().toHaveBeenCalledTimes(12);
            seriesLabelFormatter.expect().nthCalledWithContext(0, seriesContext0);
            seriesLabelFormatter.expect().nthCalledWithContext(1, seriesContext0);
            seriesLabelFormatter.expect().nthCalledWithContext(2, seriesContext0);
            seriesLabelFormatter.expect().nthCalledWithContext(3, seriesContext0);
            seriesLabelFormatter.expect().nthCalledWithContext(4, seriesContext1);
            seriesLabelFormatter.expect().nthCalledWithContext(5, seriesContext1);
            seriesLabelFormatter.expect().nthCalledWithContext(6, seriesContext1);
            seriesLabelFormatter.expect().nthCalledWithContext(7, seriesContext1);
            seriesLabelFormatter.expect().nthCalledWithContext(8, seriesContext2);
            seriesLabelFormatter.expect().nthCalledWithContext(9, seriesContext2);
            seriesLabelFormatter.expect().nthCalledWithContext(10, seriesContext2);
            seriesLabelFormatter.expect().nthCalledWithContext(11, seriesContext2);
            axisLabelFormatter.expect().toHaveBeenCalledTimes(8).withContext(axisContext);
            await oneTooltipCallback();
            tooltipRenderer.expect().toHaveBeenCalledTimes(3);
            tooltipRenderer.expect().nthCalledWithContext(0, seriesContext0);
        });
        it('with pass-through', async () => {
            delete options.series![0].context;
            delete options.series![1].context;
            delete options.series![2].context;
            delete options.axes!.x!.context;
            chart = await createChart(options);
            itemStyler.expect().toHaveBeenCalledTimes(12).withContext(rootContext);
            seriesLabelFormatter.expect().toHaveBeenCalledTimes(12).withContext(rootContext);
            axisLabelFormatter.expect().toHaveBeenCalledTimes(8).withContext(rootContext);
            await oneTooltipCallback();
            tooltipRenderer.expect().toHaveBeenCalledTimes(3).withContext(rootContext);
        });
    });

    describe('nullish', () => {
        describe('without root context', () => {
            beforeEach(() => {
                delete options.context;
            });
            it('undefined', async () => {
                delete options.series![0].context;
                delete options.series![1].context;
                delete options.series![2].context;
                delete options.axes!.x!.context;
                chart = await createChart(options);
                itemStyler.expect().toHaveBeenCalledTimes(12).withoutContext();
                seriesLabelFormatter.expect().toHaveBeenCalledTimes(12).withoutContext();
                axisLabelFormatter.expect().toHaveBeenCalledTimes(8).withoutContext();
                await oneTooltipCallback();
                tooltipRenderer.expect().toHaveBeenCalledTimes(3).withoutContext();
            });
            it('defined to undefined', async () => {
                options.series![0].context = undefined;
                options.series![1].context = undefined;
                options.series![2].context = undefined;
                options.axes!.x!.context = undefined;
                chart = await createChart(options);
                itemStyler.expect().toHaveBeenCalledTimes(12).withoutContext();
                seriesLabelFormatter.expect().toHaveBeenCalledTimes(12).withoutContext();
                axisLabelFormatter.expect().toHaveBeenCalledTimes(8).withoutContext();
                await oneTooltipCallback();
                tooltipRenderer.expect().toHaveBeenCalledTimes(3).withoutContext();
            });
            it('defined to null', async () => {
                options.series![0].context = null as unknown as TContext;
                options.series![1].context = null as unknown as TContext;
                options.series![2].context = null as unknown as TContext;
                options.axes!.x!.context = null as unknown as TContext;
                chart = await createChart(options);
                itemStyler.expect().toHaveBeenCalledTimes(12).withContext(null);
                seriesLabelFormatter.expect().toHaveBeenCalledTimes(12).withContext(null);
                axisLabelFormatter.expect().toHaveBeenCalledTimes(8).withContext(null);
                await oneTooltipCallback();
                tooltipRenderer.expect().toHaveBeenCalledTimes(3).withContext(null);
            });
        });
        describe('with root context', () => {
            beforeEach(() => {
                options.context = rootContext;
            });
            it('defined to undefined', async () => {
                options.series![0].context = undefined;
                options.series![1].context = undefined;
                options.series![2].context = undefined;
                options.axes!.x!.context = undefined;
                chart = await createChart(options);
                itemStyler.expect().toHaveBeenCalledTimes(12).withContext(rootContext);
                seriesLabelFormatter.expect().toHaveBeenCalledTimes(12).withContext(rootContext);
                axisLabelFormatter.expect().toHaveBeenCalledTimes(8).withContext(rootContext);
                await oneTooltipCallback();
                tooltipRenderer.expect().toHaveBeenCalledTimes(3).withContext(rootContext);
            });
            it('defined to null', async () => {
                options.series![0].context = null as unknown as TContext;
                options.series![1].context = null as unknown as TContext;
                options.series![2].context = null as unknown as TContext;
                options.axes!.x!.context = null as unknown as TContext;
                chart = await createChart(options);
                itemStyler.expect().toHaveBeenCalledTimes(12).withContext(null);
                seriesLabelFormatter.expect().toHaveBeenCalledTimes(12).withContext(null);
                axisLabelFormatter.expect().toHaveBeenCalledTimes(8).withContext(null);
                await oneTooltipCallback();
                tooltipRenderer.expect().toHaveBeenCalledTimes(3).withContext(null);
            });
        });
    });

    describe('across updates, callbacks receive the context last passed in', () => {
        type Level = 'root' | 'series' | 'axis';
        type Ctx = Record<string, unknown>;
        type Seen = Partial<Record<'label' | 'itemStyler' | 'axisLabel' | 'tooltip', unknown>>;

        // Gives each context of the same-reference row distinct contents, as a deep-equal one is not a change.
        let created = 0;
        const callbacksByLevel: Record<Level, Array<keyof Seen>> = {
            root: ['label', 'itemStyler', 'axisLabel', 'tooltip'],
            series: ['label', 'itemStyler', 'tooltip'],
            axis: ['axisLabel'],
        };
        const transitions: Array<[name: string, from: () => Ctx, to: (from: Ctx) => Ctx]> = [
            ['some fields change', () => ({ unit: 'kg', colour: 'red' }), () => ({ unit: 'kg', colour: 'blue' })],
            ['a key is removed', () => ({ unit: 'kg', colour: 'red' }), () => ({ unit: 'kg' })],
            ['a nested field changes', () => ({ fmt: { unit: 'kg', dp: 1 } }), () => ({ fmt: { unit: 'kg', dp: 2 } })],
            ['all fields change', () => ({ unit: 'kg', colour: 'red' }), () => ({ unit: 'lb', colour: 'blue' })],
            ['the same reference is passed', () => ({ unit: 'kg', created: ++created }), (from) => from],
        ];
        const cases = (['update', 'updateDelta'] as const).flatMap((entry) =>
            (['root', 'series', 'axis'] as const).flatMap((level) =>
                transitions.map(([name, from, to]) => ({ entry, level, name, from, to }))
            )
        );

        let seen: Seen = {};
        let calls: Partial<Record<keyof Seen, number>> = {};
        let lastFill: string;
        const record = (key: keyof Seen) => (params: { context?: unknown }) => {
            seen[key] = params.context;
            calls[key] = (calls[key] ?? 0) + 1;
            return undefined;
        };
        // Shared across builds so only the context differs between two option sets.
        const formatLabel = record('label');
        const styleItem = record('itemStyler');
        const formatAxisLabel = record('axisLabel');
        const recordTooltip = record('tooltip');
        const renderTooltip = (params: { context?: unknown }) => {
            recordTooltip(params);
            return 'tooltip';
        };

        function buildOptions(level: Level, context: Ctx, fill: string): AgCartesianChartOptions {
            return {
                data: [{ x: 'a', y: 10 }],
                context: level === 'root' ? context : undefined,
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y',
                        fill,
                        context: level === 'series' ? context : undefined,
                        label: { formatter: formatLabel },
                        itemStyler: styleItem,
                        tooltip: { renderer: renderTooltip },
                    },
                ],
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: {
                        type: 'number',
                        position: 'left',
                        context: level === 'axis' ? context : undefined,
                        label: { formatter: formatAxisLabel },
                    },
                },
            };
        }

        async function apply(entry: 'update' | 'updateDelta', level: Level, context: Ctx, fill: string) {
            seen = {};
            const next = prepareTestOptions(buildOptions(level, context, fill));
            // An unchanged fill leaves a context-only delta, which takes the options fast path.
            const series = fill === lastFill && level !== 'series' ? {} : { series: next.series };
            lastFill = fill;
            if (entry === 'update') {
                await chart.update(next);
            } else if (level === 'root') {
                await chart.updateDelta({ context, ...series });
            } else if (level === 'series') {
                // `series` arrays replace wholesale, so no update path merges a series `context` into a previous one.
                await chart.updateDelta(series);
            } else {
                await chart.updateDelta({ axes: { y: { context } }, ...series });
            }
            await waitForChartStability(chart);
            const [bar] = visibleItems(chart);
            await hoverAction(bar.x + bar.width / 2, bar.y + bar.height / 2)(chart);
            await waitForChartStability(chart);
        }

        function expectContext(level: Level, context: Ctx, except: Array<keyof Seen> = []) {
            for (const callback of callbacksByLevel[level].filter((c) => !except.includes(c))) {
                expect(seen[callback]).toBe(context);
            }
        }

        it.each(cases)('$entry(), $level context, $name', async ({ entry, level, from, to }) => {
            const first = from();
            lastFill = 'red';
            chart = await createChart(buildOptions(level, first, lastFill));

            const second = to(first);
            await apply(entry, level, second, 'blue');
            expectContext(level, second);

            const third = from();
            await apply(entry, level, third, 'blue');
            expectContext(level, third);

            const fourth = to(third);
            await apply(entry, level, fourth, 'green');
            expectContext(level, fourth);
        });

        it.each(['root', 'series', 'axis'] as const)(
            'update(), %s context, a new object with the same contents is not a change',
            async (level) => {
                const makeContext = () => ({ unit: 'kg', fmt: { dp: 1 } });
                const first = makeContext();
                lastFill = 'red';
                chart = await createChart(buildOptions(level, first, lastFill));

                // Any update() re-lays out the chart, so the baseline is an update passing the same reference.
                const updateWith = async (context: Ctx) => {
                    calls = {};
                    seen = {};
                    await chart.update(prepareTestOptions(buildOptions(level, context, lastFill)));
                    await waitForChartStability(chart);
                    return calls;
                };
                const sameReferenceCalls = await updateWith(first);
                expect(await updateWith(makeContext())).toEqual(sameReferenceCalls);
                expectContext(level, first, ['tooltip']);

                // A changed series is diffed as its whole array, which carries its context along.
                const withFillChange = makeContext();
                await apply('update', level, withFillChange, 'blue');
                expectContext(level, level === 'series' ? withFillChange : first);
            }
        );
    });

    describe('option processing leaves the user context unchanged', () => {
        const makeContext = (n: number) => ({
            n,
            enabled: false,
            other: 1,
            font: { fontFamily: ['Verdana', 'sans-serif'] },
            tag: Symbol.for('user-context'),
        });

        function buildOptions(level: 'root' | 'series' | 'axis', context: object, title?: string) {
            return {
                data: [{ x: 'a', y: 10 }],
                ...(title == null ? {} : { title: { text: title } }),
                context: level === 'root' ? context : undefined,
                series: [{ type: 'bar', xKey: 'x', yKey: 'y', context: level === 'series' ? context : undefined }],
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left', context: level === 'axis' ? context : undefined },
                },
            } as AgCartesianChartOptions;
        }

        it.each(['root', 'series', 'axis'] as const)('%s context', async (level) => {
            const first = makeContext(1);
            chart = await createChart(buildOptions(level, first, 'Title'));
            expect(first).toEqual(makeContext(1));

            // Dropping the title makes the update remove a key, which strips leftover symbols.
            const second = makeContext(2);
            await chart.update(prepareTestOptions(buildOptions(level, second)));
            await waitForChartStability(chart);
            expect(first).toEqual(makeContext(1));
            expect(second).toEqual(makeContext(2));
        });
    });
});

describe('AG-13024 API context - overlays', () => {
    setupMockConsole();
    setupMockCanvas();

    type TDatum = undefined;
    type TContext = { name: string };
    type TMock = MockOverlayRenderer<TDatum, TContext>;
    let chart: Chart | undefined;
    let context: TContext;
    let overlayRenderer: ReturnType<typeof newFreezableMock<TDatum, TContext, TMock>>;

    beforeEach(() => {
        context = { name: 'myContext' };
        overlayRenderer = newFreezableMock<TDatum, TContext, TMock>((params) => {
            params.context satisfies TContext | undefined;
            return '';
        });
    });

    afterEach(() => {
        chart?.destroy();
        (chart as unknown) = undefined;
        expect(Object.isFrozen(context)).toBe(false);
    });

    it('with context', async () => {
        await createChart({
            context,
            overlays: { noData: { renderer: overlayRenderer.frozen } },
        });
        overlayRenderer.expect().toHaveBeenCalledTimes(1).withContext(context);
    });

    it('without context', async () => {
        await createChart({
            overlays: { noData: { renderer: overlayRenderer.frozen } },
        });
        overlayRenderer.expect().toHaveBeenCalledTimes(1).withoutContext();
    });
});

describe('AG-13024 API context validation', () => {
    let chart: AgChartInstance;
    setupMockConsole();
    setupMockCanvas();
    afterEach(() => chart?.destroy());
    it('tooltip.context error', async () => {
        const opts: AgCartesianChartOptions & { tooltip: { context: unknown } } = {
            data: [{ x: 0, y: 0 }],
            series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            tooltip: { context: {} },
        };
        chart = await createChart(opts);
        expectWarningsCalls().toMatchSnapshot();
    });
    it('legend.context error', async () => {
        const opts: AgCartesianChartOptions & { legend: { context: unknown } } = {
            data: [{ x: 0, y: 0 }],
            series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            legend: { context: {} },
        };
        chart = await createChart(opts);
        expectWarningsCalls().toMatchSnapshot();
    });
});

describe('AG-15283 context precedence', () => {
    let chart: AgChartInstance;
    setupMockCanvas();
    afterEach(() => chart?.destroy());

    it('context precedence', async () => {
        const opts: AgCartesianChartOptions = {
            data: [
                { quarter: "Q1'18", iphone: 140, mac: 16 },
                { quarter: "Q2'18", iphone: 124, mac: 20 },
                { quarter: "Q3'18", iphone: 112, mac: 20 },
                { quarter: "Q4'18", iphone: 118, mac: 24 },
            ],
            series: [
                {
                    type: 'bar',
                    xKey: 'quarter',
                    yKey: 'iphone',
                    context: {
                        source: 'series-iphone',
                    },
                },
                {
                    type: 'bar',
                    xKey: 'quarter',
                    yKey: 'mac',
                },
            ],
            axes: {
                x: {
                    type: 'category',
                    position: 'bottom',
                    context: {
                        source: 'axis-category',
                    },
                },
                y: {
                    type: 'number',
                    position: 'left',
                    context: {
                        source: 'axis-number',
                    },
                },
            },
            context: {
                source: 'root',
            },
            tooltip: { mode: 'shared' },
            formatter: (params) => {
                return (params.context as { source?: string } | undefined)?.source;
            },
        };

        chart = await createChart(opts);

        await hoverAction(130, 363)(chart); // datum 1, series 1
        await waitForChartStability(chart);

        const element = Array.from(getDocument('body').querySelectorAll('.ag-charts-tooltip span'));
        expect(element.map((e) => e.textContent)).toEqual([
            'series-iphone', // x value
            '',
            'iphone', // (series name)
            'series-iphone', // y value
            'axis-category', // x value
            '',
            'mac', // (series name)
            'axis-number', // x value
        ]);
    });
});

describe('AG-16613 null category callbacks', () => {
    setupMockConsole();
    setupMockCanvas();

    let chart: AgChartInstance;

    afterEach(() => {
        if (chart != null) {
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    const nullCategoryData = [
        { quarter: null, Toyota: 120000 },
        { quarter: 'q2', Toyota: 150000 },
        { quarter: 'q3', Toyota: 170000 },
    ];

    it('tooltipRenderer receives null xValue', async () => {
        const tooltipRenderer = vi.fn(() => '');
        chart = await createChart({
            data: nullCategoryData,
            series: [
                {
                    type: 'bar',
                    xKey: 'quarter',
                    yKey: 'Toyota',
                    ...ALLOW_NULL_KEYS,
                    tooltip: { renderer: tooltipRenderer },
                },
            ],
            axes: {
                x: { type: 'category', position: 'bottom' },
                y: { type: 'number', position: 'left' },
            },
        });

        // Hover over the first bar (null category)
        await hoverAction(130, 300)(chart);
        await waitForChartStability(chart);

        expect(tooltipRenderer).toHaveBeenCalled();
        const callWithNullDatum = tooltipRenderer.mock.calls.find((c: any[]) => c[0]?.datum?.quarter === null);
        expect(callWithNullDatum).toBeDefined();
    });

    it('itemStyler receives null datum', async () => {
        const itemStyler = vi.fn(() => undefined);
        chart = await createChart({
            data: nullCategoryData,
            series: [
                {
                    type: 'bar',
                    xKey: 'quarter',
                    yKey: 'Toyota',
                    ...ALLOW_NULL_KEYS,
                    itemStyler,
                },
            ],
            axes: {
                x: { type: 'category', position: 'bottom' },
                y: { type: 'number', position: 'left' },
            },
        });

        expect(itemStyler).toHaveBeenCalled();
        const callWithNullDatum = itemStyler.mock.calls.find((c: any[]) => c[0]?.datum?.quarter === null);
        expect(callWithNullDatum).toBeDefined();
    });

    it('axisLabelFormatter called with value: null', async () => {
        const axisLabelFormatter = vi.fn();
        chart = await createChart({
            data: nullCategoryData,
            series: [
                {
                    type: 'bar',
                    xKey: 'quarter',
                    yKey: 'Toyota',
                    ...ALLOW_NULL_KEYS,
                },
            ],
            axes: {
                x: {
                    type: 'category',
                    position: 'bottom',
                    label: { formatter: axisLabelFormatter },
                },
                y: { type: 'number', position: 'left' },
            },
        });

        expect(axisLabelFormatter).toHaveBeenCalled();
        const callWithNull = axisLabelFormatter.mock.calls.find((c: any[]) => c[0]?.value === null);
        expect(callWithNull).toBeDefined();
    });
});

describe('callback cache', () => {
    let chart: AgChartInstance;
    setupMockConsole();
    const ctx = setupMockCanvas();

    async function compare(customSnapshotIdentifier: string) {
        await compareImageSnapshot(chart, ctx, {
            ...IMAGE_SNAPSHOT_DEFAULTS,
            failureThreshold: 0,
            customSnapshotIdentifier,
        });
    }

    afterEach(() => chart?.destroy());
    it('AG-10112 re-evaluate callbacks on update', async () => {
        let selectedCountry: string;

        const opts: AgCartesianChartOptions = {
            data: [
                { gdp: 1419, country: 'Spain' },
                { gdp: 2855, country: 'UK' },
                { gdp: 3948, country: 'Germany' },
            ],
            series: [
                {
                    type: 'bar',
                    xKey: 'country',
                    yKey: 'gdp',
                    showInLegend: false,
                    itemStyler: (params) => {
                        return { fill: params.datum[params.xKey] === selectedCountry ? 'red' : params.fill };
                    },
                },
            ],
            tooltip: { enabled: false },
            theme: {
                overrides: {
                    bar: {
                        series: {
                            highlight: { highlightedItem: { fillOpacity: 0, stroke: undefined, strokeWidth: 0 } },
                        },
                    },
                },
            },
        };

        selectedCountry = 'Spain';
        chart = await createChart(opts);
        await compare('AG-10112-reevaluate-Spain');

        selectedCountry = 'UK';
        await chart.update(prepareTestOptions({ ...opts }));
        await compare('AG-10112-reevaluate-UK');

        selectedCountry = 'Germany';
        await chart.update(prepareTestOptions({ ...opts }));
        await compare('AG-10112-reevaluate-Germany');
    });
});
