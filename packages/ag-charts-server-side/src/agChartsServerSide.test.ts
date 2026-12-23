import type { Mock } from 'vitest';

import { AllCommunityModule, ModuleRegistry } from 'ag-charts-community';
import { setupMockConsole } from 'ag-charts-test';
import type { AgLinearGaugeOptions, AgRadialGaugeOptions } from 'ag-charts-types';

import { AgChartsServerSide } from './agChartsServerSide';
import * as environment from './environment';
import type { AgFinancialChartRenderOptions, AgGaugeRenderOptions, AgRenderOptions } from './types';

// Register community modules for testing
ModuleRegistry.registerModules(AllCommunityModule);

const IMAGE_SNAPSHOT_OPTIONS = {
    failureThreshold: 0,
    failureThresholdType: 'percent' as const,
};

function prepareRenderOptions<T extends AgRenderOptions | AgFinancialChartRenderOptions>(options: T) {
    if (typeof options.options.theme === 'object' && options.options.theme.params) {
        options.options.theme.params.fontFamily = 'Verdana, sans-serif';
    }

    options.options.theme ??= {
        params: {
            fontFamily: 'Verdana, sans-serif',
        },
    };

    return options;
}

/** Allow expected license messages (start with *), fail on unexpected errors/warnings. */
function expectOnlyLicenseMessages() {
    for (const method of ['error', 'warn'] as const) {
        const mock = console[method] as Mock;
        const unexpected = mock.mock.calls.map((args) => String(args[0] ?? '')).filter((msg) => !msg.startsWith('*'));
        mock.mockClear();
        expect(unexpected).toEqual([]);
    }
}

describe('AgChartsServerSide', () => {
    setupMockConsole();

    afterEach(expectOnlyLicenseMessages);

    describe('render', () => {
        it('should render a simple line chart to buffer', async () => {
            const renderOptions: AgRenderOptions = {
                options: {
                    data: [
                        { x: 1, y: 10 },
                        { x: 2, y: 20 },
                        { x: 3, y: 15 },
                    ],
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                },
                width: 400,
                height: 300,
                format: 'png',
            };
            prepareRenderOptions(renderOptions);

            const buffer = await AgChartsServerSide.render(renderOptions);

            // Verify PNG format
            expect(buffer[0]).toBe(0x89);
            expect(buffer[1]).toBe(0x50); // P
            expect(buffer[2]).toBe(0x4e); // N
            expect(buffer[3]).toBe(0x47); // G

            // Verify image content
            expect(buffer).toMatchImageSnapshot(IMAGE_SNAPSHOT_OPTIONS);
        });

        // A theme shared with a browser chart may set `injectStyles: false`; the afterEach fails on any warning.
        it('should render with injectStyles: false in a shared theme', async () => {
            const renderOptions: AgRenderOptions = {
                options: {
                    data: [
                        { x: 1, y: 10 },
                        { x: 2, y: 20 },
                    ],
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    theme: { overrides: { common: { injectStyles: false } } },
                },
                width: 400,
                height: 300,
                format: 'png',
            };
            prepareRenderOptions(renderOptions);

            const buffer = await AgChartsServerSide.render(renderOptions);

            expect(buffer[0]).toBe(0x89);
            expect(buffer.length).toBeGreaterThan(0);
        });

        it('should render a bar chart to buffer', async () => {
            const renderOptions: AgRenderOptions = {
                options: {
                    data: [
                        { category: 'A', value: 10 },
                        { category: 'B', value: 20 },
                        { category: 'C', value: 15 },
                    ],
                    series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
                },
                width: 400,
                height: 300,
            };
            prepareRenderOptions(renderOptions);

            const buffer = await AgChartsServerSide.render(renderOptions);

            expect(buffer).toMatchImageSnapshot(IMAGE_SNAPSHOT_OPTIONS);
        });

        it('should render JPEG format when specified', async () => {
            const renderOptions: AgRenderOptions = {
                options: {
                    data: [
                        { x: 1, y: 10 },
                        { x: 2, y: 20 },
                    ],
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                },
                width: 400,
                height: 300,
                format: 'jpeg',
                quality: 80,
            };
            prepareRenderOptions(renderOptions);

            const buffer = await AgChartsServerSide.render(renderOptions);

            // NOTE: jest-image-snapshot only supports PNG snapshots so its not possible to test JPEG output
            // so we just verify the magic bytes and that the buffer is not empty

            // Verify JPEG format (magic bytes) and non-empty output
            expect(buffer[0]).toBe(0xff);
            expect(buffer[1]).toBe(0xd8);
            expect(buffer.length).toBeGreaterThan(1000); // JPEG should have substantial content
        });

        it('should respect pixelRatio 1x', async () => {
            const renderOptions: AgRenderOptions = {
                options: {
                    data: [
                        { x: 1, y: 10 },
                        { x: 2, y: 20 },
                    ],
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                },
                width: 200,
                height: 150,
                pixelRatio: 1,
            };
            prepareRenderOptions(renderOptions);

            const buffer = await AgChartsServerSide.render(renderOptions);

            expect(buffer).toMatchImageSnapshot(IMAGE_SNAPSHOT_OPTIONS);
        });

        it('should respect pixelRatio 2x', async () => {
            const buffer = await AgChartsServerSide.render(
                prepareRenderOptions({
                    options: {
                        data: [
                            { x: 1, y: 10 },
                            { x: 2, y: 20 },
                        ],
                        series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    },
                    width: 200,
                    height: 150,
                    pixelRatio: 2,
                })
            );

            expect(buffer).toMatchImageSnapshot(IMAGE_SNAPSHOT_OPTIONS);
        });

        it('should throw error for invalid dimensions', async () => {
            const renderOptions: AgRenderOptions = {
                options: {
                    data: [],
                    series: [],
                },
                width: 0,
                height: 300,
            };
            prepareRenderOptions(renderOptions);

            await expect(AgChartsServerSide.render(renderOptions)).rejects.toThrow('Invalid dimensions');
        });

        it('should throw error for negative dimensions', async () => {
            const renderOptions: AgRenderOptions = {
                options: {
                    data: [],
                    series: [],
                },
                width: -100,
                height: 300,
            };
            prepareRenderOptions(renderOptions);

            await expect(AgChartsServerSide.render(renderOptions)).rejects.toThrow('Invalid dimensions');
        });

        it('should throw error for zero pixelRatio', async () => {
            const renderOptions: AgRenderOptions = {
                options: {
                    data: [],
                    series: [],
                },
                width: 400,
                height: 300,
                pixelRatio: 0,
            };
            prepareRenderOptions(renderOptions);

            await expect(AgChartsServerSide.render(renderOptions)).rejects.toThrow('Invalid pixelRatio');
        });

        it('should throw error for negative pixelRatio', async () => {
            const renderOptions: AgRenderOptions = {
                options: {
                    data: [],
                    series: [],
                },
                width: 400,
                height: 300,
                pixelRatio: -1,
            };
            prepareRenderOptions(renderOptions);

            await expect(AgChartsServerSide.render(renderOptions)).rejects.toThrow('Invalid pixelRatio');
        });
    });

    describe('concurrent rendering', () => {
        it('should handle multiple concurrent renders with different options', async () => {
            // Use different data and dimensions to verify canvas isolation
            const renderConfigs = [
                {
                    data: [
                        { x: 1, y: 10 },
                        { x: 2, y: 20 },
                    ],
                    width: 200,
                    height: 150,
                },
                {
                    data: [
                        { x: 1, y: 30 },
                        { x: 2, y: 40 },
                    ],
                    width: 250,
                    height: 180,
                },
                {
                    data: [
                        { x: 1, y: 50 },
                        { x: 2, y: 60 },
                        { x: 3, y: 70 },
                    ],
                    width: 300,
                    height: 200,
                },
                {
                    data: [
                        { x: 1, y: 5 },
                        { x: 2, y: 15 },
                        { x: 3, y: 25 },
                        { x: 4, y: 35 },
                    ],
                    width: 350,
                    height: 220,
                },
                {
                    data: [
                        { x: 1, y: 100 },
                        { x: 2, y: 80 },
                    ],
                    width: 180,
                    height: 140,
                },
            ];

            const promises = renderConfigs.map((config) =>
                AgChartsServerSide.render(
                    prepareRenderOptions({
                        options: {
                            data: config.data,
                            series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                        },
                        width: config.width,
                        height: config.height,
                    })
                )
            );

            const buffers = await Promise.all(promises);

            expect(buffers).toHaveLength(5);

            // Each buffer should match its own unique snapshot
            for (const buffer of buffers) {
                expect(buffer).toMatchImageSnapshot(IMAGE_SNAPSHOT_OPTIONS);
            }
        });
    });

    describe('visual regression', () => {
        it('should render line chart correctly', async () => {
            const buffer = await AgChartsServerSide.render(
                prepareRenderOptions({
                    options: {
                        data: [
                            { x: 1, y: 10 },
                            { x: 2, y: 25 },
                            { x: 3, y: 15 },
                            { x: 4, y: 30 },
                            { x: 5, y: 20 },
                        ],
                        series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    },
                    width: 400,
                    height: 300,
                })
            );

            expect(buffer).toMatchImageSnapshot(IMAGE_SNAPSHOT_OPTIONS);
        });

        it('should render bar chart correctly', async () => {
            const buffer = await AgChartsServerSide.render(
                prepareRenderOptions({
                    options: {
                        data: [
                            { category: 'A', value: 30 },
                            { category: 'B', value: 45 },
                            { category: 'C', value: 25 },
                            { category: 'D', value: 60 },
                        ],
                        series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
                    },
                    width: 400,
                    height: 300,
                })
            );

            expect(buffer).toMatchImageSnapshot(IMAGE_SNAPSHOT_OPTIONS);
        });

        it('should render pie chart correctly', async () => {
            const buffer = await AgChartsServerSide.render(
                prepareRenderOptions({
                    options: {
                        data: [
                            { label: 'A', value: 30 },
                            { label: 'B', value: 45 },
                            { label: 'C', value: 25 },
                        ],
                        series: [{ type: 'pie', angleKey: 'value', legendItemKey: 'label' }],
                    },
                    width: 400,
                    height: 300,
                })
            );

            expect(buffer).toMatchImageSnapshot(IMAGE_SNAPSHOT_OPTIONS);
        });

        it('should render area chart correctly', async () => {
            const buffer = await AgChartsServerSide.render(
                prepareRenderOptions({
                    options: {
                        data: [
                            { x: 1, y: 10 },
                            { x: 2, y: 25 },
                            { x: 3, y: 15 },
                            { x: 4, y: 30 },
                        ],
                        series: [{ type: 'area', xKey: 'x', yKey: 'y' }],
                    },
                    width: 400,
                    height: 300,
                })
            );

            expect(buffer).toMatchImageSnapshot(IMAGE_SNAPSHOT_OPTIONS);
        });
    });
});

// Block ordering is load-bearing: the community-only block above seeds the per-process ChartTheme
// cache, and this block covers `ModuleRegistry.ifRegistryChanged` invalidating it.
describe('AgChartsServerSide enterprise licensing', () => {
    setupMockConsole();

    afterEach(expectOnlyLicenseMessages);

    beforeAll(async () => {
        // Dynamic import required: static import would cause enterprise module registration
        // at file load time, affecting community tests that run first in this file
        const { AllEnterpriseModule } = await import('ag-charts-enterprise');
        ModuleRegistry.registerModules(AllEnterpriseModule);
    });

    beforeEach(async () => {
        // Reset license key (also resets LicenseManager.licenseOutputLogged)
        const { LicenseManager } = await import('ag-charts-enterprise');
        LicenseManager.setLicenseKey(undefined);
    });

    it('should render watermark when enterprise registered without license', async () => {
        const buffer = await AgChartsServerSide.render(
            prepareRenderOptions({
                options: {
                    data: [
                        { x: 1, y: 10 },
                        { x: 2, y: 20 },
                        { x: 3, y: 15 },
                    ],
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                },
                width: 400,
                height: 300,
            })
        );

        expect(buffer).toMatchImageSnapshot(IMAGE_SNAPSHOT_OPTIONS);
    });

    it('should render watermark on bar chart when unlicensed', async () => {
        const buffer = await AgChartsServerSide.render(
            prepareRenderOptions({
                options: {
                    data: [
                        { category: 'A', value: 30 },
                        { category: 'B', value: 45 },
                        { category: 'C', value: 25 },
                    ],
                    series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
                },
                width: 400,
                height: 300,
            })
        );

        expect(buffer).toMatchImageSnapshot(IMAGE_SNAPSHOT_OPTIONS);
    });

    it('should render financial chart without unknown option warnings', async () => {
        const renderOptions: AgFinancialChartRenderOptions = {
            options: {
                data: [
                    { date: new Date('2024-01-02'), open: 150, high: 155, low: 148, close: 153, volume: 1000 },
                    { date: new Date('2024-01-03'), open: 153, high: 158, low: 151, close: 157, volume: 1200 },
                    { date: new Date('2024-01-04'), open: 157, high: 160, low: 154, close: 155, volume: 900 },
                    { date: new Date('2024-01-05'), open: 155, high: 162, low: 153, close: 161, volume: 1100 },
                    { date: new Date('2024-01-08'), open: 161, high: 165, low: 159, close: 163, volume: 1300 },
                ],
            },
            width: 600,
            height: 400,
        };
        prepareRenderOptions(renderOptions);

        const buffer = await AgChartsServerSide.renderFinancialChart(renderOptions);

        expect(buffer).toMatchImageSnapshot(IMAGE_SNAPSHOT_OPTIONS);
    });

    it('should render radial gauge chart', async () => {
        const renderOptions: AgGaugeRenderOptions = {
            options: {
                type: 'radial-gauge',
                value: 75,
                startAngle: 270,
                endAngle: 450,
                innerRadiusRatio: 0.8,
                scale: { min: 0, max: 100, fill: '#e6e6e6' },
                bar: { fill: '#00b0f0' },
            },
            width: 400,
            height: 400,
        };
        prepareRenderOptions(renderOptions);

        const buffer = await AgChartsServerSide.renderGauge(renderOptions);

        expect(buffer).toMatchImageSnapshot(IMAGE_SNAPSHOT_OPTIONS);
    });

    it('should render linear gauge chart', async () => {
        const renderOptions: AgGaugeRenderOptions = {
            options: {
                type: 'linear-gauge',
                value: 60,
                thickness: 50,
                scale: { min: 0, max: 100, fill: '#e6e6e6' },
                bar: { fill: '#00b0f0' },
            },
            width: 400,
            height: 100,
        };
        prepareRenderOptions(renderOptions);

        const buffer = await AgChartsServerSide.renderGauge(renderOptions);

        expect(buffer).toMatchImageSnapshot(IMAGE_SNAPSHOT_OPTIONS);
    });

    it('should render waterfall chart', async () => {
        const buffer = await AgChartsServerSide.render(
            prepareRenderOptions({
                options: {
                    data: [
                        { category: 'Start', value: 100 },
                        { category: 'Add', value: 50 },
                        { category: 'Subtract', value: -30 },
                        { category: 'End', value: 120 },
                    ],
                    series: [{ type: 'waterfall', xKey: 'category', yKey: 'value' }],
                },
                width: 400,
                height: 300,
            })
        );

        expect(buffer).toMatchImageSnapshot(IMAGE_SNAPSHOT_OPTIONS);
    });

    it('should render heatmap chart', async () => {
        const buffer = await AgChartsServerSide.render(
            prepareRenderOptions({
                options: {
                    data: [
                        { x: 'A', y: '1', value: 10 },
                        { x: 'A', y: '2', value: 20 },
                        { x: 'B', y: '1', value: 30 },
                        { x: 'B', y: '2', value: 40 },
                    ],
                    series: [
                        {
                            type: 'heatmap',
                            xKey: 'x',
                            yKey: 'y',
                            colorKey: 'value',
                            colorScale: { fills: [{ color: '#c7e9c0' }, { color: '#00441b' }] },
                        },
                    ],
                },
                width: 400,
                height: 300,
            })
        );

        expect(buffer).toMatchImageSnapshot(IMAGE_SNAPSHOT_OPTIONS);
    });

    it('should render watermark on financial chart when unlicensed', async () => {
        const buffer = await AgChartsServerSide.renderFinancialChart(
            prepareRenderOptions({
                options: {
                    data: [
                        { date: new Date('2024-01-02'), open: 150, high: 155, low: 148, close: 153, volume: 1000 },
                        { date: new Date('2024-01-03'), open: 153, high: 158, low: 151, close: 157, volume: 1200 },
                        { date: new Date('2024-01-04'), open: 157, high: 160, low: 154, close: 155, volume: 900 },
                    ],
                },
                width: 600,
                height: 400,
            })
        );

        expect(buffer).toMatchImageSnapshot(IMAGE_SNAPSHOT_OPTIONS);
    });

    it('should render watermark on gauge chart when unlicensed', async () => {
        const options: AgGaugeRenderOptions = {
            options: {
                type: 'radial-gauge',
                value: 50,
                startAngle: 270,
                endAngle: 450,
                innerRadiusRatio: 0.8,
                scale: { min: 0, max: 100, fill: '#e6e6e6' },
                bar: { fill: '#00b0f0' },
            },
            width: 400,
            height: 400,
        };
        prepareRenderOptions(options);

        const buffer = await AgChartsServerSide.renderGauge(options);

        expect(buffer).toMatchImageSnapshot(IMAGE_SNAPSHOT_OPTIONS);
    });
});

describe('AgChartsServerSide community-only watermark', () => {
    // Only AllCommunityModule is registered here, but enterpriseRegistry is still populated by the
    // SSR package's side-effect import of ag-charts-enterprise.

    // setupMockConsole must be called BEFORE afterEach because vitest runs afterEach in LIFO order
    setupMockConsole();

    afterEach(expectOnlyLicenseMessages);

    beforeEach(async () => {
        // Reset license state — no license key set means watermark should appear
        const { LicenseManager } = await import('ag-charts-enterprise');
        LicenseManager.setLicenseKey(undefined);
    });

    it('should render watermark on line chart without enterprise', async () => {
        const buffer = await AgChartsServerSide.render(
            prepareRenderOptions({
                options: {
                    data: [
                        { x: 1, y: 10 },
                        { x: 2, y: 20 },
                        { x: 3, y: 15 },
                    ],
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                },
                width: 400,
                height: 300,
            })
        );

        expect(buffer).toMatchImageSnapshot(IMAGE_SNAPSHOT_OPTIONS);
    });

    it('should render watermark on bar chart without enterprise', async () => {
        const buffer = await AgChartsServerSide.render(
            prepareRenderOptions({
                options: {
                    data: [
                        { category: 'A', value: 30 },
                        { category: 'B', value: 45 },
                        { category: 'C', value: 25 },
                    ],
                    series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
                },
                width: 400,
                height: 300,
            })
        );

        expect(buffer).toMatchImageSnapshot(IMAGE_SNAPSHOT_OPTIONS);
    });
});

describe('AgChartsServerSide timeout during synchronous work', () => {
    // setupMockConsole must be called BEFORE afterEach because vitest runs afterEach in LIFO order
    setupMockConsole();

    beforeAll(async () => {
        const { AllEnterpriseModule } = await import('ag-charts-enterprise');
        ModuleRegistry.registerModules(AllEnterpriseModule);
    });

    afterEach(expectOnlyLicenseMessages);

    function busyWait(ms: number) {
        const end = performance.now() + ms;
        while (performance.now() < end);
    }

    function slowFormatter() {
        return vi.fn(({ value }: { value?: unknown }) => {
            busyWait(5);
            return String(value);
        });
    }

    function slowCategoryChart(timeout: number) {
        const formatter = slowFormatter();
        const renderOptions: AgRenderOptions = {
            options: {
                data: Array.from({ length: 400 }, (_, i) => ({ x: `c${i}`, y: i })),
                series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                axes: { x: { type: 'category', label: { formatter } }, y: { type: 'number' } },
            },
            width: 400,
            height: 300,
            timeout,
        };
        return { formatter, renderOptions };
    }

    const simpleChart = (): AgRenderOptions => ({
        options: { data: [{ x: 'A', y: 1 }], series: [{ type: 'bar', xKey: 'x', yKey: 'y' }] },
        width: 100,
        height: 100,
    });

    it('should stop building axis labels once the timeout passes', async () => {
        const { formatter, renderOptions } = slowCategoryChart(200);

        await expect(AgChartsServerSide.render(renderOptions)).rejects.toThrow('Render timeout after 200ms');

        expect(formatter.mock.calls.length).toBeLessThan(100);
    });

    it.each<[string, (formatter: ReturnType<typeof slowFormatter>) => AgRenderOptions['options']]>([
        [
            'a grouped category axis',
            (formatter) => ({
                data: Array.from({ length: 400 }, (_, i) => ({ x: [`g${i % 20}`, `c${i}`], y: i })),
                series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                axes: { x: { type: 'grouped-category', label: { formatter } }, y: { type: 'number' } },
            }),
        ],
        [
            'an angle axis',
            (formatter) => ({
                data: Array.from({ length: 400 }, (_, i) => ({ x: `c${i}`, y: i })),
                series: [{ type: 'radar-line', angleKey: 'x', radiusKey: 'y' }],
                axes: { angle: { type: 'angle-category', label: { formatter } }, radius: { type: 'radius-number' } },
            }),
        ],
    ])('should stop building the labels of %s once the timeout passes', async (_name, options) => {
        const formatter = slowFormatter();

        await expect(
            AgChartsServerSide.render({ options: options(formatter), width: 4000, height: 300, timeout: 200 })
        ).rejects.toThrow('Render timeout after 200ms');

        expect(formatter.mock.calls.length).toBeLessThan(100);
    });

    it('should time out while generating the ticks of a log axis with a very large base', async () => {
        const renderOptions: AgRenderOptions = {
            options: {
                data: [
                    { x: 1, y: 1 },
                    { x: 2, y: 1e6 },
                ],
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                axes: { x: { type: 'number' }, y: { type: 'log', base: 1e6 } },
            },
            width: 400,
            height: 300,
            timeout: 200,
        };

        await expect(AgChartsServerSide.render(renderOptions)).rejects.toThrow('Render timeout after 200ms');
    });

    it.each<[string, (scale: AgLinearGaugeOptions['scale']) => AgGaugeRenderOptions['options']]>([
        ['linear', (scale) => ({ type: 'linear-gauge', direction: 'horizontal', value: 60, scale })],
        ['radial', (scale) => ({ type: 'radial-gauge', value: 60, scale: scale as AgRadialGaugeOptions['scale'] })],
    ])('should stop building %s gauge labels once the timeout passes', async (_name, options) => {
        const formatter = slowFormatter();
        const renderOptions: AgGaugeRenderOptions = {
            options: options({ min: 0, max: 100, interval: { step: 0.25 }, label: { formatter } }),
            width: 2000,
            height: 1000,
            timeout: 200,
        };

        await expect(AgChartsServerSide.renderGauge(renderOptions)).rejects.toThrow('Render timeout after 200ms');

        expect(formatter.mock.calls.length).toBeLessThan(100);
    });

    it('should stop reading financial chart data once the timeout passes', async () => {
        const rowCount = 4000;
        let reads = 0;
        const data = Array.from({ length: rowCount }, (_, i) => ({
            date: new Date(2010, 0, i + 1),
            open: 10,
            high: 12,
            low: 8,
            volume: 100,
            get close() {
                reads++;
                busyWait(0.5);
                return 11;
            },
        }));

        await expect(
            AgChartsServerSide.renderFinancialChart({ options: { data }, width: 600, height: 400, timeout: 200 })
        ).rejects.toThrow('Render timeout after 200ms');

        expect(reads).toBeLessThan(rowCount);
    });

    it('should render after a render that timed out', async () => {
        const timedOut = AgChartsServerSide.render(slowCategoryChart(50).renderOptions);
        const queued = AgChartsServerSide.render(simpleChart());

        await expect(timedOut).rejects.toThrow('Render timeout after 50ms');
        expect((await queued).length).toBeGreaterThan(0);
    });

    it('should render after a render whose environment could not be created', async () => {
        vi.spyOn(environment, 'createIsolatedEnvironment').mockImplementationOnce(() => {
            throw new Error('no environment');
        });

        await expect(AgChartsServerSide.render(simpleChart())).rejects.toThrow('no environment');
        expect((await AgChartsServerSide.render(simpleChart())).length).toBeGreaterThan(0);
    });
});
