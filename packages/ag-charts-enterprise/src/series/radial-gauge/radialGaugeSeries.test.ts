import { afterEach, assert, describe, expect, it, vi } from 'vitest';

import type { AgChartInstance, AgRadialGaugeOptions } from 'ag-charts-community';
import { AgCharts } from 'ag-charts-community';
import {
    type ChartOrProxy,
    GALLERY_EXAMPLES,
    IMAGE_SNAPSHOT_DEFAULTS,
    compareImageSnapshot,
    createSceneGeometrySampler,
    deproxy,
    expectSceneTrajectory,
    getSeriesOptions,
    setupMockCanvas,
    setupMockConsole,
    spyOnAnimationFrames,
    waitForChartStability,
} from 'ag-charts-community-test';
import { Sector, Selection, Text } from 'ag-charts-core';
import type { AgNumericValue } from 'ag-charts-types';

import { destroyChart, getSeriesGroup, getSeriesInstance } from '../../test/enterpriseSeriesAccessors';
import { prepareEnterpriseTestOptions } from '../../test/utils';
import { RadialGaugeSeries } from './radialGaugeSeries';

describe('RadialGaugeSeries', () => {
    setupMockConsole();
    let chart: ChartOrProxy<any>;

    const example = GALLERY_EXAMPLES.SIMPLE_RADIAL_GAUGE_EXAMPLE.options;
    assert(example.type === 'radial-gauge');
    const EXAMPLE_OPTIONS: AgRadialGaugeOptions = {
        ...example,
        bar: {
            fills: [{ color: '#27ae60' }, { color: '#f1c40f' }, { color: '#d35400' }],
        },
    };

    afterEach(() => {
        chart = destroyChart(chart);
    });

    const ctx = setupMockCanvas();

    const compare = async () => {
        await compareImageSnapshot(chart, ctx);
    };

    const snapshot = async () => {
        await waitForChartStability(chart);

        return ctx.snapshot();
    };

    const compareImageDataUrl = async (proxy: AgChartInstance) => {
        await waitForChartStability(chart);
        const reference = await snapshot();

        const imageURL = await proxy.getImageDataURL();
        const imagePNGData = Buffer.from(imageURL.split(',')[1], 'base64');
        expect(imagePNGData).toMatchImageSnapshot(IMAGE_SNAPSHOT_DEFAULTS);

        const imageRaw = ctx.getActiveCanvasInstances().find((canvas) => canvas.width > 100 && canvas.height > 100)!;
        expect(imageRaw.getContext('2d').getImageData(0, 0, imageRaw.width, imageRaw.height)).toMatchImage(reference);
    };

    describe('basic chart', () => {
        it('should render a gauge', async () => {
            const options: AgRadialGaugeOptions = { ...EXAMPLE_OPTIONS };
            prepareEnterpriseTestOptions(options);

            chart = deproxy(AgCharts.createGauge(options));
            await compare();
        });
    });

    // Only the needle moves on initial load: its rotation tweens to the value's angle while scale and everything else hold constant.
    describe('initial animation', () => {
        const frames = spyOnAnimationFrames();

        const NEEDLE = 'series[0]/path[]';

        it('needle rotates from the scale start angle to the value angle with a constant scale', async () => {
            const options: AgRadialGaugeOptions = { ...EXAMPLE_OPTIONS, needle: { enabled: true } };
            prepareEnterpriseTestOptions(options);

            const proxy = AgCharts.createGauge(options);
            chart = deproxy(proxy);
            const sampler = createSceneGeometrySampler(proxy);
            // captureAnimationFrames (not captureUpdate/captureFrom) avoids running to end first, which would consume the needle rotation before sampling.
            const trajectory = await frames.captureAnimationFrames(proxy, sampler);
            await frames.runToEnd(proxy);

            const start = trajectory[0].get(NEEDLE);
            const end = trajectory.at(-1)!.get(NEEDLE);
            expect(start, 'needle sampled at frame 0').toBeDefined();
            expect(end, 'needle sampled at final frame').toBeDefined();

            // Anti-vacuity: confirm the rotation genuinely advances before the directional spec below.
            expect(start!.rotation).toBeCloseTo(Math.PI, 5);
            expect(end!.rotation).toBeGreaterThan(start!.rotation + 0.5);

            // Anti-vacuity: the needle carries a real, non-neutral scale for scalingX/scalingY to report.
            expect(start!.scalingX).toBeGreaterThan(1);
            expect(start!.scalingX).toBeCloseTo(start!.scalingY, 6);

            expectSceneTrajectory(
                trajectory,
                {
                    [NEEDLE]: {
                        rotation: { during: 'initial', expect: ['increases', 'progresses', 'bounded'] },
                        // The asymmetric needle's axis-aligned bbox bakes in the rotation matrix, so
                        // x/y/width/height move every frame even though its scale and translation are fixed.
                        x: 'any',
                        y: 'any',
                        width: 'any',
                        height: 'any',
                    },
                },
                // The needle rotation is measured in radians, whose per-frame steps sit under the default
                // pixel-scaled monotonicTol — tighten it so the `increases` direction is enforced, not vacuous.
                { monotonicTol: 0.05 }
            );
        });

        it('formats the final label text once for the label and once for the caption while counting up', async () => {
            const formatter = vi.fn(({ value }: { value: number }) => `${value}`);
            const options: AgRadialGaugeOptions = { ...EXAMPLE_OPTIONS, label: { formatter } };
            prepareEnterpriseTestOptions(options);

            const proxy = AgCharts.createGauge(options);
            chart = deproxy(proxy);
            await frames.captureAnimationFrames(proxy, createSceneGeometrySampler(proxy));
            await frames.runToEnd(proxy);

            const finalCalls = formatter.mock.calls.filter(([{ value }]) => value === options.value);
            expect(formatter.mock.calls.length).toBeGreaterThan(finalCalls.length);
            expect(finalCalls).toHaveLength(2);
        });
    });

    describe('series labels', () => {
        it('should render two series labels', async () => {
            const options: AgRadialGaugeOptions = {
                ...EXAMPLE_OPTIONS,
                label: {
                    enabled: true,
                    formatter(params) {
                        return `${params.value.toFixed(0)}%`;
                    },
                },
                secondaryLabel: {
                    text: 'Score',
                },
            };

            prepareEnterpriseTestOptions(options);

            chart = deproxy(AgCharts.createGauge(options));
            await compare();
        });

        it.each([
            [12, 12],
            [30, 18],
        ])('resolves the label minimumFontSize for fontSize %i to %i', async (fontSize, minimumFontSize) => {
            const options: AgRadialGaugeOptions = { ...EXAMPLE_OPTIONS, label: { enabled: true, fontSize } };
            prepareEnterpriseTestOptions(options);

            chart = deproxy(AgCharts.createGauge(options));
            await waitForChartStability(chart);
            expect(getSeriesOptions<AgRadialGaugeOptions>(chart).label?.minimumFontSize).toBe(minimumFontSize);
        });

        it.each([
            { floor: 'the default 18px floor', minimumFontSize: undefined, expected: undefined },
            { floor: 'an 8px floor', minimumFontSize: 8, expected: { visible: true, fontSize: 16 } },
        ])(
            'renders a value that needs a 16px font in a small gauge with $floor',
            async ({ minimumFontSize, expected }) => {
                const options: AgRadialGaugeOptions = {
                    ...EXAMPLE_OPTIONS,
                    label: { enabled: true, minimumFontSize, formatter: () => '1,234,567 kWh' },
                };
                prepareEnterpriseTestOptions(options);
                options.width = 250;
                options.height = 250;

                chart = deproxy(AgCharts.createGauge(options));
                await waitForChartStability(chart);
                const [value] = Selection.selectByClass(getSeriesGroup(chart, 'itemLabelGroup'), Text);
                expect(value.visible ? { visible: value.visible, fontSize: value.fontSize } : undefined).toEqual(
                    expected
                );
            }
        );
    });

    describe('in a small chart', () => {
        const renderGauge = async (size: number, scaleLabels: boolean) => {
            const options: AgRadialGaugeOptions = {
                ...EXAMPLE_OPTIONS,
                scale: { ...EXAMPLE_OPTIONS.scale, label: { enabled: scaleLabels } },
                targets: [{ value: 70, text: 'LIMIT', label: { enabled: scaleLabels } }],
            };
            prepareEnterpriseTestOptions(options);
            options.width = size;
            options.height = size;

            chart = deproxy(AgCharts.createGauge(options));
            await waitForChartStability(chart);
            const visibleTexts = (group: Parameters<typeof getSeriesGroup>[1]) =>
                Selection.selectByClass(getSeriesGroup(chart, group), Text).filter((node) => node.visible).length;
            const arcs = Selection.selectByClass(getSeriesGroup(chart, 'scaleGroup'), Sector);
            const result = {
                scaleLabels: visibleTexts('tickGroup'),
                targetLabels: visibleTexts('itemTargetLabelGroup'),
                arcRadius: Math.max(...arcs.map((arc) => arc.outerRadius)),
            };
            chart = destroyChart(chart);
            return result;
        };

        it('keeps the scale and target labels where they leave the arc most of its room', async () => {
            const withLabels = await renderGauge(400, true);
            const withoutLabels = await renderGauge(400, false);

            expect(withLabels.scaleLabels).toBeGreaterThan(0);
            expect(withLabels.targetLabels).toBe(1);
            expect(withLabels.arcRadius).toBeLessThan(withoutLabels.arcRadius);
        });

        it('drops the scale and target labels and draws the full arc where they would crowd it out', async () => {
            const withLabels = await renderGauge(120, true);
            const withoutLabels = await renderGauge(120, false);

            expect(withoutLabels.arcRadius).toBeGreaterThan(0);
            expect(withLabels).toEqual({ scaleLabels: 0, targetLabels: 0, arcRadius: withoutLabels.arcRadius });
        });
    });

    describe('fills', () => {
        it('should render custom discrete, fills with explicit stops', async () => {
            const options: AgRadialGaugeOptions = {
                ...EXAMPLE_OPTIONS,
                value: 100,
                bar: {
                    fills: [
                        { color: '#0f0', stop: 20 },
                        { color: '#ff0', stop: 40 },
                        { color: '#f00', stop: 60 },
                    ],
                    fillMode: 'discrete',
                },
            };

            prepareEnterpriseTestOptions(options);

            chart = deproxy(AgCharts.createGauge(options));
            await compare();
        });

        it('should render custom discrete, fills with implicit stops', async () => {
            const options: AgRadialGaugeOptions = {
                ...EXAMPLE_OPTIONS,
                value: 100,
                bar: {
                    fills: [{ color: '#0f0' }, { color: '#ff0' }, { color: '#f00' }],
                    fillMode: 'discrete',
                },
            };

            prepareEnterpriseTestOptions(options);

            chart = deproxy(AgCharts.createGauge(options));
            await compare();
        });

        it('should render custom discrete, fills with implicit end stops', async () => {
            const options: AgRadialGaugeOptions = {
                ...EXAMPLE_OPTIONS,
                value: 100,
                bar: {
                    fills: [{ color: '#0f0', stop: 50 }, { color: '#ff0' }, { color: '#f00' }],
                    fillMode: 'discrete',
                },
            };

            prepareEnterpriseTestOptions(options);

            chart = deproxy(AgCharts.createGauge(options));
            await compare();
        });

        it('should render custom discrete, fills with implicit start stops', async () => {
            const options: AgRadialGaugeOptions = {
                ...EXAMPLE_OPTIONS,
                value: 100,
                bar: {
                    fills: [{ color: '#0f0' }, { color: '#ff0' }, { color: '#f00', stop: 50 }, { color: '#f0f' }],
                    fillMode: 'discrete',
                },
            };

            prepareEnterpriseTestOptions(options);

            chart = deproxy(AgCharts.createGauge(options));
            await compare();
        });
    });

    describe('CRT-1340 - default target marker colour', () => {
        // Bespoke: a gauge preset's theme can't go through createStockThemedChart, which assumes a plain
        // chart-options shape; create directly so the stock (non-test-pinned) theme reaches the series.
        const createThemedGaugeWithUnstyledTarget = async (theme: NonNullable<AgRadialGaugeOptions['theme']>) => {
            const options: AgRadialGaugeOptions = {
                ...EXAMPLE_OPTIONS,
                theme,
                targets: [{ value: 70 }],
                width: 600,
                height: 400,
                animation: { enabled: false },
            };
            const created = deproxy(AgCharts.createGauge(options));
            await waitForChartStability(created);
            return created;
        };

        const targetMarkerFill = (c: ChartOrProxy<any>) =>
            [...getSeriesInstance(c, RadialGaugeSeries).targetSelection.nodes()][0].fill;

        it.each(['ag-opal', 'ag-opal-dark'] as const)(
            'renders a target with no fill set using the theme colour, not a hardcoded colour, in %s',
            async (theme) => {
                chart = await createThemedGaugeWithUnstyledTarget(theme);

                expect(targetMarkerFill(chart)).toBeTruthy();
                expect(targetMarkerFill(chart)).not.toBe('black');
            }
        );

        it('renders a different target marker colour for ag-opal than for ag-opal-dark', async () => {
            const lightChart = await createThemedGaugeWithUnstyledTarget('ag-opal');
            const lightFill = targetMarkerFill(lightChart);
            lightChart.destroy();

            chart = await createThemedGaugeWithUnstyledTarget('ag-opal-dark');
            expect(targetMarkerFill(chart)).not.toBe(lightFill);
        });
    });

    describe('bigint values (AG-16608)', () => {
        // A value beyond Number.MAX_SAFE_INTEGER that would lose precision if narrowed to Number.
        const BIG_VALUE = 9_007_199_254_740_993n;
        const BIG_MAX = 9_007_199_254_740_999n;

        const renderAndGetCaption = async (overrides: Partial<AgRadialGaugeOptions>) => {
            const options: AgRadialGaugeOptions = {
                ...EXAMPLE_OPTIONS,
                value: BIG_VALUE,
                scale: { min: 0n, max: BIG_MAX },
                ...overrides,
            };
            prepareEnterpriseTestOptions(options);
            chart = deproxy(AgCharts.createGauge(options));
            await waitForChartStability(chart);
            return getSeriesInstance(chart, RadialGaugeSeries).getCaptionText();
        };

        it('should render with bigint value, scale and target without throwing', async () => {
            await renderAndGetCaption({ targets: [{ value: BIG_VALUE }] });
            await compare();
        });

        it('should render the bigint value label at full precision', async () => {
            const caption = await renderAndGetCaption({});
            expect(caption).toContain(BIG_VALUE.toLocaleString());
        });

        it('should render with a bigint scale.interval.step without throwing', async () => {
            const caption = await renderAndGetCaption({
                scale: { min: 0n, max: BIG_MAX, interval: { step: 2_000_000_000_000_000n } },
            });
            expect(caption).toContain(BIG_VALUE.toLocaleString());
        });

        it('should render with bigint scale.interval.values without throwing', async () => {
            const caption = await renderAndGetCaption({
                scale: {
                    min: 0n,
                    max: BIG_MAX,
                    interval: { values: [0n, 3_000_000_000_000_000n, 6_000_000_000_000_000n] },
                },
            });
            expect(caption).toContain(BIG_VALUE.toLocaleString());
        });

        it('should render with bigint colour stop values without throwing', async () => {
            const caption = await renderAndGetCaption({
                bar: {
                    fills: [
                        { color: '#0f0', stop: 0n },
                        { color: '#ff0', stop: 4_000_000_000_000_000n },
                        { color: '#f00', stop: BIG_MAX },
                    ],
                    fillMode: 'discrete',
                },
            });
            expect(caption).toContain(BIG_VALUE.toLocaleString());
        });

        it('should render with a bigint segmentation step without throwing', async () => {
            const caption = await renderAndGetCaption({
                segmentation: { enabled: true, interval: { step: 2_000_000_000_000_000n } },
            });
            expect(caption).toContain(BIG_VALUE.toLocaleString());
        });

        it('should render with bigint segmentation values without throwing', async () => {
            const caption = await renderAndGetCaption({
                segmentation: {
                    enabled: true,
                    interval: { values: [3_000_000_000_000_000n, 6_000_000_000_000_000n] },
                },
            });
            expect(caption).toContain(BIG_VALUE.toLocaleString());
        });

        it('should pass full-precision bigint tick values to the scale label formatter', async () => {
            const seenValues: AgNumericValue[] = [];
            const options: AgRadialGaugeOptions = {
                type: 'radial-gauge',
                value: BIG_VALUE,
                scale: {
                    min: 9_007_199_254_740_000n,
                    max: 9_007_199_254_741_000n,
                    label: {
                        formatter: ({ value }) => {
                            seenValues.push(value);
                            return `${value}`;
                        },
                    },
                },
            };
            prepareEnterpriseTestOptions(options);
            chart = deproxy(AgCharts.createGauge(options));
            await waitForChartStability(chart);

            expect(seenValues.length).toBeGreaterThan(0);
            expect(seenValues.every((value) => typeof value === 'bigint')).toBe(true);
            expect(
                seenValues.some((value) => typeof value === 'bigint' && value > BigInt(Number.MAX_SAFE_INTEGER))
            ).toBe(true);
        });
    });

    it('it should export image as expected (AG-12985)', async () => {
        const options: AgRadialGaugeOptions = { ...EXAMPLE_OPTIONS };
        prepareEnterpriseTestOptions(options);

        const proxy = AgCharts.createGauge(options);
        chart = proxy;
        await compareImageDataUrl(proxy);
    });
});
