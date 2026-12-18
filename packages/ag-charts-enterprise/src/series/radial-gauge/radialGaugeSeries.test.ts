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
    describeSeriesConformance,
    expectNonBlank,
    expectSceneTrajectory,
    getSeriesOptions,
    setupMockCanvas,
    setupMockConsole,
    spyOnAnimationFrames,
    waitForChartStability,
} from 'ag-charts-community-test';
import { Selection, Text } from 'ag-charts-core';
import { CANVAS_HEIGHT, CANVAS_WIDTH } from 'ag-charts-test';
import type { AgNumericValue } from 'ag-charts-types';

import { ENTERPRISE_SERIES_FIXTURES } from '../../test/conformance/enterpriseSeriesFixtures';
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

    describe('scale labels', () => {
        it('removes scale labels closer than collision.threshold', async () => {
            const options: AgRadialGaugeOptions = {
                ...EXAMPLE_OPTIONS,
                scale: { min: 0, max: 100, interval: { step: 5 }, label: { collision: { threshold: 40 } } },
            };
            prepareEnterpriseTestOptions(options);

            chart = deproxy(AgCharts.createGauge(options));
            await compare();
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

    describe('in a small series area', () => {
        // Bespoke: one gauge updated in place, as the mock canvas snapshots only the first chart in a test.
        const renderWithAndWithoutLabels = async (seriesAreaSize: number) => {
            const horizontal = (CANVAS_WIDTH - seriesAreaSize) / 2;
            const vertical = (CANVAS_HEIGHT - seriesAreaSize) / 2;
            const gaugeOptions = (labels: boolean) =>
                prepareEnterpriseTestOptions<AgRadialGaugeOptions>({
                    ...EXAMPLE_OPTIONS,
                    padding: { top: vertical, bottom: vertical, left: horizontal, right: horizontal },
                    scale: { ...EXAMPLE_OPTIONS.scale, label: { enabled: labels } },
                    targets: [{ value: 70, text: 'LIMIT', label: { enabled: labels } }],
                });

            const gauge = AgCharts.createGauge(gaugeOptions(false));
            chart = gauge;
            await waitForChartStability(gauge);
            const withoutLabels = ctx.snapshot();
            expectNonBlank(withoutLabels);

            await gauge.update(gaugeOptions(true));
            await waitForChartStability(gauge);
            return { withLabels: ctx.snapshot(), withoutLabels };
        };

        it('keeps the scale and target labels where they leave the arc most of its room', async () => {
            const { withLabels, withoutLabels } = await renderWithAndWithoutLabels(360);
            expect(withLabels).not.toMatchImage(withoutLabels, { writeDiff: false });
        });

        it('drops the scale and target labels and draws the full arc where they would crowd it out', async () => {
            const { withLabels, withoutLabels } = await renderWithAndWithoutLabels(80);
            expect(withLabels).toMatchImage(withoutLabels);
        });
    });

    describe('at chart sizes around the label drop threshold', () => {
        const GAUGES: Record<string, AgRadialGaugeOptions> = {
            'gallery example': { ...EXAMPLE_OPTIONS, targets: [{ value: 70, text: 'LIMIT' }] },
            'default gauge': { type: 'radial-gauge', value: 0.8 },
            'gauge without scale labels': {
                ...EXAMPLE_OPTIONS,
                scale: { ...EXAMPLE_OPTIONS.scale, label: { enabled: false } },
                targets: [{ value: 70, text: 'LIMIT', placement: 'outside' }],
            },
        };
        const eachSize = it.each`
            gauge                           | width  | height | scenario            | labelled
            ${'gallery example'}            | ${400} | ${400} | ${'normal'}         | ${true}
            ${'gallery example'}            | ${170} | ${170} | ${'labels kept'}    | ${true}
            ${'gallery example'}            | ${160} | ${160} | ${'labels dropped'} | ${false}
            ${'gallery example'}            | ${100} | ${100} | ${'very small'}     | ${false}
            ${'gallery example'}            | ${400} | ${100} | ${'wide and short'} | ${false}
            ${'default gauge'}              | ${400} | ${400} | ${'normal'}         | ${true}
            ${'default gauge'}              | ${160} | ${160} | ${'labels kept'}    | ${true}
            ${'default gauge'}              | ${150} | ${150} | ${'labels dropped'} | ${false}
            ${'gauge without scale labels'} | ${170} | ${170} | ${'label kept'}     | ${false}
            ${'gauge without scale labels'} | ${160} | ${160} | ${'label dropped'}  | ${false}
            ${'gauge without scale labels'} | ${100} | ${100} | ${'very small'}     | ${false}
        `;

        // Bespoke: no shared factory creates gauges, and preparation would reset the size.
        const createSizedGauge = async (gaugeOptions: AgRadialGaugeOptions, width: number, height: number) => {
            const options = {
                ...prepareEnterpriseTestOptions<AgRadialGaugeOptions>({ ...gaugeOptions }),
                width,
                height,
            };
            const created = deproxy(AgCharts.createGauge(options));
            await waitForChartStability(created);
            return created;
        };

        const scaleArcRadius = (c: ChartOrProxy<any>) => {
            const radii = [...createSceneGeometrySampler(c)()]
                .filter(([key]) => key.startsWith('series[0]/sector[scale-'))
                .map(([, sample]) => sample.outerRadius);
            expect(radii.length).toBeGreaterThan(0);
            return Math.max(...radii);
        };

        eachSize('renders the $gauge at $width x $height ($scenario)', async ({ gauge, width, height }) => {
            chart = await createSizedGauge(GAUGES[gauge], width, height);
            await compareImageSnapshot(chart, { ...ctx, bbox: { x: 0, y: 0, width, height } });
        });

        eachSize(
            'gives the $gauge arc at least half its unlabelled radius, without colliding scale labels or clipped target labels, at $width x $height',
            async ({ gauge, width, height, labelled }) => {
                const options = GAUGES[gauge];
                chart = await createSizedGauge(options, width, height);
                const labels = Selection.selectByClass(getSeriesGroup(chart, 'tickGroup'), Text)
                    .filter((node) => node.visible)
                    .map((node) => node.getBBox());
                const targetLabels = Selection.selectByClass(getSeriesGroup(chart, 'itemTargetLabelGroup'), Text)
                    .filter((node) => node.visible)
                    .map((node) => node.getBBox());
                const radius = scaleArcRadius(chart);
                chart = destroyChart(chart);

                const unlabelled = { ...options, scale: { ...options.scale, label: { enabled: false } } };
                chart = await createSizedGauge(unlabelled, width, height);
                const unlabelledRadius = scaleArcRadius(chart);

                expect(labels.length > 0).toBe(labelled);
                expect(radius).toBeGreaterThanOrEqual(unlabelledRadius / 2);
                // Boxes round a curve clip at the corners; a quarter of a box shared means the text itself collides.
                const area = (box?: { width: number; height: number }) => (box ? box.width * box.height : 0);
                const overlaps = labels.flatMap((a, i) =>
                    labels.slice(i + 1).filter((b) => area(a.intersection(b)) > area(a) / 4)
                );
                expect(overlaps).toEqual([]);
                const clipped = targetLabels.filter(
                    (box) => box.x < 0 || box.y < 0 || box.x + box.width > width || box.y + box.height > height
                );
                expect(clipped).toEqual([]);
            }
        );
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
            const created = AgCharts.createGauge(options);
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

describeSeriesConformance(ENTERPRISE_SERIES_FIXTURES['radial-gauge'], AgCharts);
