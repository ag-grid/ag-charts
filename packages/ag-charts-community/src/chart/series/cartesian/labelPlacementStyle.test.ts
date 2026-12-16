import { afterEach, describe, expect, it } from 'vitest';

import type {
    AgBarSeriesLabelPlacement,
    AgBarSeriesOptions,
    AgCartesianChartOptions,
    AgChartInstance,
} from 'ag-charts-types';

import { getLabelBoxCornerRadius, getVisibleLabelTextNodes } from '../../test/communitySeriesAccessors';
import { getSeriesContextNodeData } from '../../test/seriesAccessors';
import { compareImageSnapshot, createChart, setupMockCanvas, setupMockConsole } from '../../test/utils';

// Bar represents the authored (`inside-*`/`outside-*`) placement family, bubble the resolved
// (`inside` vs directional) marker family, so between them they cover both ways placement is decided.
describe('label placement style (insideStyle/outsideStyle)', () => {
    setupMockConsole();

    let chart: AgChartInstance;
    const ctx = setupMockCanvas();

    afterEach(() => {
        chart?.destroy();
    });

    const renderAndSnapshot = async (options: object) => {
        chart = await createChart(options);
        await compareImageSnapshot(chart, ctx);
    };

    // Reads the first visible label's text colour and background (boxing) fill off the live scene
    // graph, so assertions check what was actually rendered rather than re-deriving the resolved style.
    const firstVisibleLabelStyle = (seriesIndex = 0) => {
        const [label] = getVisibleLabelTextNodes(chart, seriesIndex);
        expect(label).toBeDefined();
        const boxing = label.getBoxingProperties();
        return {
            color: label.fill,
            boxFill: boxing.fill,
            cornerRadius: getLabelBoxCornerRadius(label),
            padding: boxing.padding,
            boxStroke: boxing.border?.stroke,
        };
    };

    // Border readout keyed by datum, so a chart mixing resolved placements within one series can
    // assert each label's own stroke and a cross-wired one cannot pass unnoticed.
    const visibleLabelBoxStrokesByCat = (seriesIndex = 0) => {
        return Object.fromEntries(
            getVisibleLabelTextNodes<{ xValue: string }>(chart, seriesIndex).map((node) => [
                node.datum?.xValue,
                node.getBoxingProperties().border?.stroke,
            ])
        );
    };

    describe('bar-family (column)', () => {
        const barData = [
            { cat: 'A', value: 80 },
            { cat: 'B', value: 60 },
            { cat: 'C', value: 90 },
        ];
        const barOptions = (labelOptions: NonNullable<AgBarSeriesOptions['label']>): AgCartesianChartOptions => ({
            data: barData,
            legend: { enabled: false },
            axes: { x: { type: 'category', position: 'bottom' }, y: { type: 'number', position: 'left' } },
            series: [{ type: 'bar', xKey: 'cat', yKey: 'value', label: { enabled: true, ...labelOptions } }],
        });

        it('keeps the insideStyle keys an itemStyler does not return', async () => {
            chart = await createChart(
                barOptions({
                    placement: 'inside-center',
                    color: '#000000',
                    insideStyle: { color: '#ff0000' },
                    itemStyler: () => ({ fontWeight: 'bold' }),
                })
            );
            const [label] = getVisibleLabelTextNodes(chart, 0);
            expect(label.fill).toBe('#ff0000');
            expect(label.fontWeight).toBe('bold');
        });

        it('applies insideStyle.color for an inside-center placement', async () => {
            await renderAndSnapshot(
                barOptions({
                    placement: 'inside-center',
                    insideStyle: { color: '#ff0000' },
                    outsideStyle: { color: '#00ff00' },
                })
            );
            expect(firstVisibleLabelStyle().color).toBe('#ff0000');
        });

        it('applies outsideStyle.color for an outside-end placement', async () => {
            await renderAndSnapshot(
                barOptions({
                    placement: 'outside-end',
                    insideStyle: { color: '#ff0000' },
                    outsideStyle: { color: '#00ff00' },
                })
            );
            expect(firstVisibleLabelStyle().color).toBe('#00ff00');
        });

        it('lets insideStyle.color win over an explicit top-level label.color', async () => {
            await renderAndSnapshot(
                barOptions({
                    placement: 'inside-center',
                    color: '#0000ff',
                    insideStyle: { color: '#ff0000' },
                })
            );
            expect(firstVisibleLabelStyle().color).toBe('#ff0000');
        });

        // One chart per placement, because the mock canvas only snapshots the first chart created per test.
        // Inside defaults to chartBackgroundColor and outside to textColor; label.color beats either.
        const COLOUR_CASES: Array<[string, object, string]> = [
            ['inside default resolves chartBackgroundColor', { placement: 'inside-center' }, 'white'],
            ['outside default resolves textColor', { placement: 'outside-end' }, '#464646'],
            [
                'top-level label.color beats the inside default',
                { placement: 'inside-center', color: '#0000ff' },
                '#0000ff',
            ],
            [
                'top-level label.color beats the outside default',
                { placement: 'outside-end', color: '#0000ff' },
                '#0000ff',
            ],
            [
                'insideStyle.color wins for the inside placement',
                { placement: 'inside-center', color: '#0000ff', insideStyle: { color: '#ff0000' } },
                '#ff0000',
            ],
            [
                'outside falls back to the top-level colour when only insideStyle.color is set',
                { placement: 'outside-end', color: '#0000ff', insideStyle: { color: '#ff0000' } },
                '#0000ff',
            ],
        ];
        it.each(COLOUR_CASES)('resolves label colour: %s', async (_name, labelOptions, expected) => {
            await renderAndSnapshot(barOptions(labelOptions));
            expect(firstVisibleLabelStyle().color).toBe(expected);
        });

        // A colour reaching `label.color` via `theme.overrides` must beat the per-placement default just
        // as a series-level `label.color` does — the default applies only when no colour was supplied.
        it.each<AgBarSeriesLabelPlacement>(['inside-center', 'outside-end'])(
            'applies a theme-override label colour for a %s placement',
            async (placement) => {
                const options: AgCartesianChartOptions = {
                    ...barOptions({ placement }),
                    theme: { overrides: { bar: { series: { label: { color: 'rgb(190, 55, 55)' } } } } },
                };
                chart = await createChart(options);
                expect(firstVisibleLabelStyle().color).toBe('rgb(190, 55, 55)');
            }
        );

        // The repro: a rotated (vertical) khaki-boxed label must float clear of the bar AND stay centred
        // on it, whatever the per-side padding. Each variant renders its own baseline for eyeballing.
        const ROTATED_PADDINGS: Record<string, object> = {
            symmetric: { top: 0, bottom: 0, left: 10, right: 10 },
            'wide left': { top: 0, bottom: 0, left: 50, right: 10 },
            'wide right': { top: 0, bottom: 0, left: 10, right: 50 },
            'tall + asymmetric': { top: 40, bottom: 4, left: 50, right: 10 },
        };
        it.each(Object.entries(ROTATED_PADDINGS))(
            'floats a rotated vertical outside-end label clear of and centred on the bar (%s padding)',
            async (_name, padding) => {
                await renderAndSnapshot(
                    barOptions({ placement: 'outside-end', orientation: 'vertical', fill: 'khaki', padding })
                );
            }
        );

        it('floats rotated vertical outside-end labels clear of and centred on the bar under fit options', async () => {
            const series = [
                { padding: ROTATED_PADDINGS['wide left'], truncate: true },
                { padding: ROTATED_PADDINGS['wide right'], wrapping: 'on-space' as const },
                { padding: ROTATED_PADDINGS['tall + asymmetric'], truncate: true, wrapping: 'on-space' as const },
            ].map((fit, i) => ({
                type: 'bar' as const,
                xKey: 'cat',
                yKey: 'value',
                yName: `Series ${i + 1}`,
                label: {
                    enabled: true,
                    placement: 'outside-end' as const,
                    orientation: 'vertical' as const,
                    fill: 'khaki',
                    ...fit,
                },
            }));
            await renderAndSnapshot({
                data: barData,
                legend: { enabled: false },
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left', max: 150 },
                },
                series,
            });
        });

        // Full-width up/down bars per placement; outside-start splits by sign, as the opposite bar paints over it.
        const boxedPlacementChart = (
            direction: 'vertical' | 'horizontal',
            placements: AgBarSeriesLabelPlacement[],
            orientation: 'horizontal' | 'vertical'
        ): AgCartesianChartOptions => {
            const fits = [{}, { truncate: true }, { wrapping: 'on-space' as const }];
            return {
                data: placements.flatMap((placement, i) =>
                    placement === 'outside-start'
                        ? [
                              { cat: `${placement} (up)`, [`up${i}`]: 60 },
                              { cat: `${placement} (down)`, [`down${i}`]: -60 },
                          ]
                        : [{ cat: placement, [`up${i}`]: 60, [`down${i}`]: -60 }]
                ),
                legend: { enabled: false },
                axes: {
                    x: { type: 'category', position: direction === 'vertical' ? 'bottom' : 'left' },
                    y: { type: 'number', position: direction === 'vertical' ? 'left' : 'bottom', min: -100, max: 100 },
                },
                series: placements.flatMap((placement, i) =>
                    ['up', 'down'].map((sign) => ({
                        type: 'bar' as const,
                        direction,
                        grouped: false,
                        xKey: 'cat',
                        yKey: `${sign}${i}`,
                        label: {
                            enabled: true,
                            placement,
                            orientation,
                            fill: 'khaki',
                            border: { enabled: true, stroke: 'black', strokeWidth: 1 },
                            padding: { top: 12, bottom: 2, left: 24, right: 4 },
                            // Only box geometry is under test, so a beside label may touch the neighbouring bar.
                            collision: { collideWith: { shapes: true } },
                            ...fits[i % fits.length],
                        },
                    }))
                ),
            };
        };

        it.each(
            (['vertical', 'horizontal'] as const).flatMap((direction) =>
                (['horizontal', 'vertical'] as const).map((orientation) => [direction, orientation] as const)
            )
        )('centres asymmetric label boxes on %s bars for every placement (%s text)', async (direction, orientation) => {
            await renderAndSnapshot(
                boxedPlacementChart(
                    direction,
                    ['inside-start', 'inside-center', 'inside-end', 'outside-start', 'outside-end'],
                    orientation
                )
            );
        });

        it('centres asymmetric label boxes along the bar for beside placements', async () => {
            await renderAndSnapshot(
                boxedPlacementChart(
                    'vertical',
                    // After-first, so the end categories float their labels into the chart, not off its edge.
                    [
                        'beside-after-start',
                        'beside-after-center',
                        'beside-after-end',
                        'beside-before-start',
                        'beside-before-center',
                        'beside-before-end',
                    ],
                    'vertical'
                )
            );
        });

        it('resolves fill independently per placement while label.color stays pinned', async () => {
            await renderAndSnapshot(
                barOptions({
                    placement: 'inside-center',
                    color: '#ffffff',
                    insideStyle: { fill: '#ff0000' },
                    outsideStyle: { fill: '#0000ff' },
                })
            );
            const style = firstVisibleLabelStyle();
            expect(style.color).toBe('#ffffff');
            expect(style.boxFill).toBe('#ff0000');
        });

        it('resolves fill independently per placement (outside) while label.color stays pinned', async () => {
            await renderAndSnapshot(
                barOptions({
                    placement: 'outside-end',
                    color: '#ffffff',
                    insideStyle: { fill: '#ff0000' },
                    outsideStyle: { fill: '#0000ff' },
                })
            );
            const style = firstVisibleLabelStyle();
            expect(style.color).toBe('#ffffff');
            expect(style.boxFill).toBe('#0000ff');
        });

        it('resolves cornerRadius and padding independently per placement', async () => {
            await renderAndSnapshot(
                barOptions({
                    placement: 'inside-center',
                    insideStyle: { fill: '#ff0000', cornerRadius: 12, padding: 20 },
                    outsideStyle: { fill: '#0000ff', cornerRadius: 3, padding: 4 },
                })
            );
            const style = firstVisibleLabelStyle();
            expect(style.cornerRadius).toBe(12);
            expect(style.padding).toBe(20);
        });

        it('lets insideStyle.cornerRadius win over an explicit top-level label.cornerRadius', async () => {
            await renderAndSnapshot(
                barOptions({
                    placement: 'inside-center',
                    cornerRadius: 5,
                    insideStyle: { fill: '#ff0000', cornerRadius: 12 },
                })
            );
            expect(firstVisibleLabelStyle().cornerRadius).toBe(12);
        });

        // Tall bars ('A', 'C') hold the first candidate inside; short ones ('B', 'D') cascade to
        // outside-end, so every border case below resolves both placements within one chart.
        const cascadeBarOptions = (labelOptions: object) => ({
            ...barOptions({ placement: ['inside-center', 'outside-end'], ...labelOptions }),
            data: [
                { cat: 'A', value: 80 },
                { cat: 'B', value: 2 },
                { cat: 'C', value: 60 },
                { cat: 'D', value: 3 },
            ],
            axes: {
                x: { type: 'category', position: 'bottom' },
                y: { type: 'number', position: 'left', max: 100 },
            },
        });

        it('auto-enables a distinct border stroke per placement with no top-level border set', async () => {
            await renderAndSnapshot(
                cascadeBarOptions({
                    insideStyle: { border: { stroke: '#ff0000', strokeWidth: 2 } },
                    outsideStyle: { border: { stroke: '#0000ff', strokeWidth: 2 } },
                })
            );
            expect(visibleLabelBoxStrokesByCat()).toEqual({
                A: '#ff0000',
                B: '#0000ff',
                C: '#ff0000',
                D: '#0000ff',
            });
        });

        it('falls back to the top-level border, except where a placement opts out', async () => {
            await renderAndSnapshot(
                cascadeBarOptions({
                    border: { enabled: true, stroke: '#123456' },
                    outsideStyle: { border: { enabled: false } },
                })
            );
            expect(visibleLabelBoxStrokesByCat()).toEqual({
                A: '#123456',
                B: undefined,
                C: '#123456',
                D: undefined,
            });
        });

        // insideStyle's stroke still shows inside borders despite the top level opting every border out; an
        // itemStyler outranks both but, unlike a placement style, must state `enabled` to turn one on.
        it('resolves border.enabled independently per placement, including itemStyler overrides', async () => {
            await renderAndSnapshot(
                cascadeBarOptions({
                    border: { enabled: false },
                    insideStyle: { border: { stroke: '#ff0000', strokeWidth: 2 } },
                    itemStyler: ({ datum }: any) => {
                        if (datum.cat === 'B') return { border: { enabled: true, stroke: '#00ff00', strokeWidth: 2 } };
                        if (datum.cat === 'C') return { border: { enabled: false } };
                        return undefined;
                    },
                })
            );
            expect(visibleLabelBoxStrokesByCat()).toEqual({
                A: '#ff0000',
                B: '#00ff00',
                C: undefined,
                D: undefined,
            });
        });
    });

    // Marker-family series resolve placement rather than authoring it directly: `'inside'` centres the
    // label in the marker (inside), any directional placement (e.g. `'top'`) sits beside it (outside).
    describe('marker-family (bubble)', () => {
        const bubbleData = [
            { x: 0, y: 50, size: 80, label: 'A' },
            { x: 1, y: 55, size: 70, label: 'B' },
            { x: 2, y: 45, size: 75, label: 'C' },
        ];
        const bubbleOptions = (labelOptions: object) => ({
            data: bubbleData,
            legend: { enabled: false },
            axes: {
                x: { type: 'number', position: 'bottom', min: -1, max: 3 },
                y: { type: 'number', position: 'left', min: 0, max: 100 },
            },
            series: [
                {
                    type: 'bubble',
                    xKey: 'x',
                    yKey: 'y',
                    sizeKey: 'size',
                    labelKey: 'label',
                    minSize: 60,
                    maxSize: 90,
                    label: { enabled: true, ...labelOptions },
                },
            ],
        });

        it('applies insideStyle.color for an inside placement', async () => {
            await renderAndSnapshot(
                bubbleOptions({
                    placement: 'inside',
                    insideStyle: { color: '#ff0000' },
                    outsideStyle: { color: '#00ff00' },
                })
            );
            expect(firstVisibleLabelStyle().color).toBe('#ff0000');
        });

        it('applies outsideStyle.color for a directional (top) placement', async () => {
            await renderAndSnapshot(
                bubbleOptions({
                    placement: 'top',
                    insideStyle: { color: '#ff0000' },
                    outsideStyle: { color: '#00ff00' },
                })
            );
            expect(firstVisibleLabelStyle().color).toBe('#00ff00');
        });

        it('lets outsideStyle.color win over an explicit top-level label.color', async () => {
            await renderAndSnapshot(
                bubbleOptions({
                    placement: 'top',
                    color: '#0000ff',
                    outsideStyle: { color: '#00ff00' },
                })
            );
            expect(firstVisibleLabelStyle().color).toBe('#00ff00');
        });

        it('resolves fill independently per placement (inside) while label.color stays pinned', async () => {
            await renderAndSnapshot(
                bubbleOptions({
                    placement: 'inside',
                    color: '#ffffff',
                    insideStyle: { fill: '#ff0000' },
                    outsideStyle: { fill: '#0000ff' },
                })
            );
            const style = firstVisibleLabelStyle();
            expect(style.color).toBe('#ffffff');
            expect(style.boxFill).toBe('#ff0000');
        });

        it('resolves fill independently per placement (top) while label.color stays pinned', async () => {
            await renderAndSnapshot(
                bubbleOptions({
                    placement: 'top',
                    color: '#ffffff',
                    insideStyle: { fill: '#ff0000' },
                    outsideStyle: { fill: '#0000ff' },
                })
            );
            const style = firstVisibleLabelStyle();
            expect(style.color).toBe('#ffffff');
            expect(style.boxFill).toBe('#0000ff');
        });
    });
});

// The itemStyler receives the placement/orientation actually chosen for each label (the resolved
// value, not the raw candidate array), mirroring how `fill` reflects the colour actually applied.
describe('resolved placement/orientation in itemStyler params', () => {
    setupMockConsole();

    let chart: AgChartInstance;
    setupMockCanvas();

    afterEach(() => {
        chart?.destroy();
    });

    type CapturedLabelParams = { placement?: string; orientation?: string; fill?: unknown; datum?: unknown };

    // Renders with a spy itemStyler on every series and returns the params it received per label.
    const captureLabelParams = async (options: any) => {
        const captured: CapturedLabelParams[] = [];
        for (const series of options.series) {
            series.label = { ...series.label, itemStyler: (params: any) => (captured.push(params), {}) };
        }
        chart = await createChart(options);
        expect(captured.length).toBeGreaterThan(0);
        return captured;
    };

    /**
     * The granular placement each bar label was finally drawn at, as the placement engine wrote it back.
     * The styler's params cannot answer this on their own: it is invoked once per candidate the cascade
     * probes, and the render pass reuses the cached result rather than calling it again for the winner.
     */
    type DrawnBarLabel = { label?: { placement?: string; hidden?: boolean } };
    const drawnBarPlacements = () =>
        getSeriesContextNodeData<unknown, DrawnBarLabel>(chart)
            .labelData.map((node) => node.label)
            .filter((label) => label != null && label.hidden !== true)
            .map((label) => label!.placement);

    const barChart = (labelOptions: object) => ({
        data: [
            { cat: 'A', value: 80 },
            { cat: 'B', value: 60 },
            { cat: 'C', value: 90 },
        ],
        legend: { enabled: false },
        axes: { x: { type: 'category', position: 'bottom' }, y: { type: 'number', position: 'left' } },
        series: [{ type: 'bar', xKey: 'cat', yKey: 'value', label: { enabled: true, ...labelOptions } }],
    });

    // Bubble takes a size channel and a label key; scatter takes the label key; line/area derive
    // label text from yKey and accept neither.
    const pointExtraProps: Record<string, object> = {
        bubble: { sizeKey: 'size', minSize: 60, maxSize: 90, labelKey: 'label' },
        scatter: { labelKey: 'label' },
    };

    const pointChart = (type: string, labelOptions: object) => {
        const extraProps = pointExtraProps[type] ?? {};
        return {
            data: [
                { x: 0, y: 50, size: 80, label: 'A' },
                { x: 1, y: 55, size: 70, label: 'B' },
                { x: 2, y: 45, size: 75, label: 'C' },
            ],
            legend: { enabled: false },
            axes: {
                x: { type: 'number', position: 'bottom', min: -1, max: 3 },
                y: { type: 'number', position: 'left', min: 0, max: 100 },
            },
            series: [{ type, xKey: 'x', yKey: 'y', ...extraProps, label: { enabled: true, ...labelOptions } }],
        };
    };

    it('reflects the bar default placement (inside-center) and orientation (horizontal)', async () => {
        const params = await captureLabelParams(barChart({}));
        expect(params.every((p) => p.placement === 'inside-center')).toBe(true);
        expect(params.every((p) => p.orientation === 'horizontal')).toBe(true);
    });

    it('reflects a single bar placement and orientation', async () => {
        const params = await captureLabelParams(barChart({ placement: 'outside-end', orientation: 'vertical' }));
        expect(params.every((p) => p.placement === 'outside-end')).toBe(true);
        expect(params.every((p) => p.orientation === 'vertical')).toBe(true);
    });

    it('resolves a bar orientation candidate array to one of its members per label', async () => {
        const params = await captureLabelParams(barChart({ orientation: ['horizontal', 'vertical'] }));
        expect(params.every((p) => p.orientation === 'horizontal' || p.orientation === 'vertical')).toBe(true);
    });

    it('is present in the same call as the resolved fill (bar)', async () => {
        const params = await captureLabelParams(barChart({ placement: 'inside-center', fill: '#123456' }));
        expect(params.every((p) => p.placement === 'inside-center' && p.fill === '#123456')).toBe(true);
    });

    it('reports the resolved (not first) placement when a bar placement array cascades', async () => {
        // Bars far too short to hold a label at any width force the cascade off the first candidate
        // (inside-center) onto the fallback (outside-end), which floats free of the bar rect.
        const flatBars = {
            ...barChart({ placement: ['inside-center', 'outside-end'] }),
            data: [
                { cat: 'A', value: 2 },
                { cat: 'B', value: 1 },
                { cat: 'C', value: 2 },
            ],
            axes: { x: { type: 'category', position: 'bottom' }, y: { type: 'number', position: 'left', max: 100 } },
        };
        const params = await captureLabelParams(flatBars);
        expect(drawnBarPlacements()).toEqual(['outside-end', 'outside-end', 'outside-end']);
        // The fallback was resolved through the styler, which also saw the inside candidate it rejected.
        expect(params.some((p) => p.placement === 'outside-end')).toBe(true);
        expect(params.every((p) => p.orientation === 'horizontal')).toBe(true);
    });

    it.each(['bubble', 'scatter', 'line', 'area'])(
        'reflects a single configured placement for %s series (no orientation)',
        async (type) => {
            const params = await captureLabelParams(pointChart(type, { placement: 'top' }));
            expect(params.every((p) => p.placement === 'top')).toBe(true);
            expect(params.every((p) => p.orientation === undefined)).toBe(true);
        }
    );

    it('resolves a marker placement candidate array to one of its members per label', async () => {
        const params = await captureLabelParams(pointChart('bubble', { placement: ['inside', 'top'] }));
        expect(params.every((p) => p.placement === 'inside' || p.placement === 'top')).toBe(true);
    });
});
