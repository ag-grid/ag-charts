import { afterEach, describe, expect, it, vi } from 'vitest';

import {
    type AxisPrimaryTickCount,
    CategoryScale,
    EllipsisChar,
    LinearScale,
    type NormalisedContentSegment,
    OrdinalTimeScale,
    type Scale,
    ScaleAlignment,
    TimeScale,
    UnitTimeScale,
    getMinOuterRectSize,
    isArray,
    measureTextSegments,
    toPlainText,
} from 'ag-charts-core';
import type { AgNumericValue, TextWrap } from 'ag-charts-types';

import type { ChartAxisLabel } from '../chartAxis';
import {
    numericBandsOf,
    spyOnNumericBandsBuild,
    tickGenerationParams,
    tickLabel as tickLabelOptions,
} from '../test/axisAccessors';
import { setupMockCanvas } from '../test/utils';
import type { TickInterval } from './axisTick';
import { NiceMode } from './axisUtil';
import { estimateScaleTickCount, generateTicks } from './generateTicks';
import {
    type GenerateTicksOptions,
    fitTicksAtRotation,
    formatTicks,
    timeIntervalMaxLabelSize,
    withTemporaryDomain,
} from './generateTicksUtils';

// A minTickCount close to tickCount makes buildTickData's overlap loop iterate linearly instead of
// converging by binary search, which hangs on deeply zoomed ordinal-time domains.
describe('estimateScaleTickCount', () => {
    function estimate(domainLength: number, rangeExtent: number, zoomExtent: number) {
        const scale = new OrdinalTimeScale();
        const domain = Array.from({ length: domainLength }, (_, i) => new Date(2023, 0, 1, 0, i));
        scale.domain = domain;
        scale.range = [0, rangeExtent];

        return estimateScaleTickCount(
            tickGenerationParams({
                scale,
                domain,
                range: [0, rangeExtent],
                visibleRange: [0.5 - zoomExtent / 2, 0.5 + zoomExtent / 2],
                label: tickLabelOptions({ fontSize: 14 }),
            })
        );
    }

    it('should allow full binary search range for large domains with deep zoom', () => {
        const result = estimate(10_000, 300, 0.002);

        // The search only converges efficiently while minTickCount stays far below tickCount.
        const binarySearchRange = result.tickCount - result.minTickCount;
        expect(binarySearchRange).toBeGreaterThanOrEqual(result.tickCount * 0.9);
    });

    it('should allow full binary search range for small domains', () => {
        const result = estimate(100, 300, 0.5);

        const binarySearchRange = result.tickCount - result.minTickCount;
        expect(binarySearchRange).toBeGreaterThanOrEqual(result.tickCount * 0.9);
    });
});

// The restore must reinstate exact bigint endpoints, or adjacent high-magnitude bigints collapse onto one pixel.
describe('withTemporaryDomain', () => {
    it('restores exact bigint domain endpoints after temporarily narrowing for tick generation', () => {
        const lo = 9_007_199_254_740_990n;
        const hi = 9_007_199_254_741_000n;

        const scale = new LinearScale();
        scale.domain = [lo, hi];
        scale.range = [0, 1000];

        const narrowedDomain: AgNumericValue[] = [Number(lo), Number(hi)];
        withTemporaryDomain(scale, narrowedDomain, () => {});

        expect(scale.convert(lo)).toBeLessThan(scale.convert(hi));

        // Above 2^53 these adjacent bigints share one float64 value, so only exact endpoints keep them distinct.
        const p5 = scale.convert(lo + 5n);
        const p6 = scale.convert(lo + 6n);
        const p7 = scale.convert(lo + 7n);
        expect(p5).toBeLessThan(p6);
        expect(p6).toBeLessThan(p7);
    });

    // Tick generation swaps the domain in and out once per phase; rebuilding the bands each time is what
    // made a million-point unit-time create allocate them repeatedly.
    it('reuses the unit-time bands across repeated swaps from an empty scale domain', () => {
        const scale = new UnitTimeScale();
        scale.range = [0, 1000];
        scale.interval = 'day';
        const niceDomain = () => [new Date(2024, 0, 1), new Date(2024, 11, 31)];

        let bands: readonly Date[] | undefined;
        for (let i = 0; i < 3; i++) {
            withTemporaryDomain(scale, niceDomain(), () => {
                bands ??= scale.bands;
                expect(scale.bands).toBe(bands);
            });
            expect(scale.domain).toEqual([]);
        }

        expect(bands).toHaveLength(366);
    });
});

// Tick generation narrows an ordinal-time scale to the nice domain and back; rebuilding the original's
// band arrays on every restore costs one Date -> number pass per band on large domains.
describe('withTemporaryDomain on an ordinal-time scale', () => {
    it('keeps the band caches of the original domain', () => {
        const domain = Array.from({ length: 5000 }, (_, i) => new Date(2023, 0, 1, 0, i));
        const scale = new OrdinalTimeScale();
        scale.domain = domain;
        scale.range = [0, 1000];

        const { bands } = scale;
        const numericBands = numericBandsOf(scale);

        withTemporaryDomain(scale, domain.slice(100, 200), () => {
            expect(scale.bands).toHaveLength(100);
        });

        expect(scale.domain).toBe(domain);
        expect(scale.bands).toBe(bands);
        expect(numericBandsOf(scale)).toBe(numericBands);
    });
});

// A full tick-generation pass swaps the nice domain in more than once (raw ticks, then formatting); the
// original domain's band arrays must be the same objects afterwards, and the ticks must not depend on them.
describe('generateTicks on an ordinal-time scale', () => {
    class RecordingScale extends OrdinalTimeScale {
        readonly swaps: Date[][] = [];
        override restoreDomain(snapshot: Date[]) {
            if (snapshot !== this.domain) this.swaps.push(this.domain);
            super.restoreDomain(snapshot);
        }
    }

    function run(scale: OrdinalTimeScale, tickDomain: Date[], niceMode: NiceMode[]) {
        return generateTicks(
            tickGenerationParams({
                scale,
                domain: tickDomain,
                range: [0, 800],
                niceMode,
                tickFormatter: () => (value: unknown) => (value instanceof Date ? value.toISOString() : String(value)),
            })
        );
    }

    function create(domain: Date[]) {
        const scale = new RecordingScale();
        scale.domain = domain;
        scale.range = [0, 800];
        return scale;
    }

    // The scale holds the full domain while ticks are generated over a narrower one, as when the axis lays
    // ticks out for a domain other than the one its scale last had set.
    const domain = Array.from({ length: 20_000 }, (_, i) => new Date(2023, 0, 1, 0, i * 3 + 1));
    const tickDomain = domain.slice(2_000, 18_000);

    it.each([
        ['nice domain', [NiceMode.TickAndDomain]],
        ['ticks only', [NiceMode.TicksOnly]],
        ['no nice mode', []],
    ])('leaves the band arrays of the original domain untouched (%s)', (_name, niceMode) => {
        const scale = create(domain);
        const { bands } = scale;
        const numericBands = numericBandsOf(scale);

        run(scale, tickDomain, niceMode);

        expect(scale.domain).toBe(domain);
        expect(scale.bands).toBe(bands);
        expect(numericBandsOf(scale)).toBe(numericBands);
    });

    it('narrows the scale to a different domain during the pass', () => {
        // Guards the test above: an identity check proves nothing if no swap ever happens.
        const scale = create(domain);
        run(scale, tickDomain, [NiceMode.TickAndDomain]);

        expect(scale.swaps.length).toBeGreaterThan(0);
    });

    it('produces the same ticks on a repeat pass over the cached scale as on a fresh one', () => {
        const scale = create(domain);
        const first = run(scale, tickDomain, [NiceMode.TickAndDomain]);
        const second = run(scale, tickDomain, [NiceMode.TickAndDomain]);
        const fresh = run(create(domain), tickDomain, [NiceMode.TickAndDomain]);

        const labels = (result: ReturnType<typeof run>) => result.tickData.ticks.map((t) => t.tickLabel);
        expect(labels(first).length).toBeGreaterThan(0);
        expect(labels(second)).toEqual(labels(first));
        expect(labels(fresh)).toEqual(labels(first));
        expect(second.tickData.niceDomain).toEqual(first.tickData.niceDomain);
    });

    describe('without numericBands built beforehand', () => {
        afterEach(() => {
            vi.restoreAllMocks();
        });

        // A bar series reads a handful of positions after the axis has laid out its ticks; neither step may
        // pay for a Date -> number pass over every band of a large domain.
        it.each([
            ['nice domain', [NiceMode.TickAndDomain]],
            ['ticks only', [NiceMode.TicksOnly]],
        ])('builds none for a tick pass and a few lookups (%s)', (_name, niceMode) => {
            const builds = spyOnNumericBandsBuild();
            const scale = create(domain);

            run(scale, tickDomain, niceMode);
            const bandWidth = 3 * 60_000;
            for (const index of [0, 5_000, 12_345, 19_999]) {
                const date = domain[index];
                scale.convert(date);
                scale.convert(new Date(date.valueOf() + bandWidth / 3));
                scale.findIndex(date);
            }

            expect(builds).not.toHaveBeenCalled();
        });

        it('positions values as a scale that has its numericBands built', () => {
            const lazy = create(domain);
            const built = create(domain);
            numericBandsOf(built);

            run(lazy, tickDomain, [NiceMode.TickAndDomain]);

            for (const index of [0, 1, 7_777, 19_998, 19_999]) {
                const date = new Date(domain[index].valueOf() + 60_000);
                expect(lazy.convert(date)).toBe(built.convert(date));
                expect(lazy.convert(date, { alignment: ScaleAlignment.Trailing })).toBe(
                    built.convert(date, { alignment: ScaleAlignment.Trailing })
                );
            }
        });
    });

    it('rebuilds the band arrays for a new domain set between passes', () => {
        const scale = create(domain);
        run(scale, tickDomain, [NiceMode.TickAndDomain]);
        const numericBands = numericBandsOf(scale);

        const next = domain.slice(0, 15_000);
        scale.domain = next;
        run(scale, tickDomain, [NiceMode.TickAndDomain]);

        expect(scale.bands).toHaveLength(15_000);
        expect(numericBandsOf(scale)).not.toBe(numericBands);
        expect(numericBandsOf(scale)).toEqual(next.map((d) => d.valueOf()));
    });
});

// The band flush is measured off the label nodes, which carry the rotation the axis renders with,
// while `createLabelData` compares in a frame that adds `defaultRotation` - so handing the callback
// the latter measures a layout a quarter turn from the one that will be applied.
describe('labelBandOffsets', () => {
    it('is asked for the rotation the axis renders with, not the collision-check frame', () => {
        const scale = new LinearScale();
        scale.domain = [0, 100];
        scale.range = [0, 600];

        const requested: number[] = [];
        const result = generateTicks(
            tickGenerationParams<LinearScale, AgNumericValue>({
                scale,
                domain: [0, 100],
                range: [0, 600],
                // A quarter-turn `defaultRotation`, so the two rotation frames differ.
                parallel: true,
                axisRotation: Math.PI / -2,
                labelBandOffsets: (_ticks, rotation) => {
                    requested.push(rotation);
                    return undefined;
                },
            })
        );

        expect(requested.length).toBeGreaterThan(0);
        for (const rotation of requested) {
            expect(rotation).toBe(result.rotation);
        }
    });
});

// A label fitted to maxWidth / maxHeight must stay within the room across the axis once rotated, or it can
// overlap an outer scrollbar.
describe('AG-18833 rotated label fitting', () => {
    const font = tickLabelOptions({ fontFamily: 'Verdana' });

    // The options of a label-fitting pass over `scale`; only the scale, label and room options matter to it.
    const fitOptions = <TScale extends Scale<TDatum, number, TickInterval<TScale>>, TDatum>(
        scale: TScale,
        domain: NoInfer<TDatum>[],
        params: Partial<GenerateTicksOptions<TScale, TDatum>>
    ) => tickGenerationParams({ scale, domain, range: [scale.range[0], scale.range[1]], ...params });

    // A fill makes a label draw a box, which is what its padding then adds to; `ChartAxisLabel` does not declare it.
    const filledLabel = (label: Partial<ChartAxisLabel>) => ({ ...font, ...label, fill: 'white' }) as ChartAxisLabel;

    const formatOptions = <TDatum>(domain: TDatum[]) => ({
        niceDomain: domain,
        rawTicks: domain,
        rawFirstTickIndex: 0,
        generatePrimaryTicks: false,
        primaryTicksIndices: undefined,
        alignment: undefined,
        fractionDigits: 0,
        timeInterval: undefined,
    });

    it('keeps wrapped labels with a configured rotation within the label room', () => {
        const domain = ['one two three four five six seven eight nine ten', 'eleven twelve thirteen fourteen'];
        const scale = new CategoryScale<string>();
        scale.domain = domain;
        scale.range = [0, 200];
        const rotation = 30;
        const labelRoom = 40;

        const ticks = formatTicks(
            fitOptions(scale, domain, {
                label: { ...font, rotation, wrapping: 'always', maxWidth: 200 },
                isVertical: true,
                sizeLimit: labelRoom,
                labelRoom,
            }),
            formatOptions(domain)
        );

        expect(scale.bandwidth).toBeGreaterThan(labelRoom);
        expect(ticks).toHaveLength(2);
        for (const { tickLabel, textMetrics } of ticks) {
            expect(tickLabel).not.toBe('');
            const outer = getMinOuterRectSize(rotation, textMetrics.width, textMetrics.height);
            expect(outer.width).toBeLessThanOrEqual(labelRoom + 0.5);
        }
    });

    it('keeps rich-text segments when re-fitting an auto-rotated truncated label', () => {
        const domain = ['a'];
        const scale = new CategoryScale<string>();
        scale.domain = domain;
        scale.range = [0, 1000];
        const segments: NormalisedContentSegment[] = [
            { text: 'International ', color: 'red', fontWeight: 'bold' },
            { text: 'Freight Services And Logistics', color: 'blue' },
        ];
        const options = fitOptions(scale, domain, {
            label: { ...font, maxWidth: 150 },
            isVertical: false,
            labelRoom: 60,
            tickFormatter: () => () => segments,
        });

        const ticks = formatTicks(options, formatOptions(domain));
        expect(ticks[0].textUntruncated).toBeDefined();

        const truncatedWidth = ticks[0].textMetrics.width;
        const [{ tickLabel, textMetrics }] = fitTicksAtRotation(options, ticks, 335);

        expect(isArray(tickLabel)).toBe(true);
        expect(textMetrics.width).toBeLessThan(truncatedWidth);
        expect((tickLabel as unknown[])[0]).toMatchObject({ color: 'red', fontWeight: 'bold' });
    });

    const categoryScale = (domain: string[], width: number) => {
        const scale = new CategoryScale<string>();
        scale.domain = domain;
        scale.range = [0, width];
        return scale;
    };

    const autoRotation = (335 * Math.PI) / 180;
    const rotatedExtent = ({ width, height }: { width: number; height: number }) =>
        width * Math.abs(Math.sin(autoRotation)) + height * Math.abs(Math.cos(autoRotation));

    it('fits an auto-rotated label from its formatted text within the label room', () => {
        const domain = ['International Freight Services', 'Long Distance Transport Links'];
        const labelRoom = 45;
        const options = fitOptions(categoryScale(domain, 240), domain, {
            label: { ...font, wrapping: 'always', maxWidth: 300 },
            isVertical: false,
            labelRoom,
            tickFormatter: () => (value: unknown) => String(value),
        });

        const ticks = formatTicks(options, formatOptions(domain));
        expect(ticks.every((t) => toPlainText(t.tickLabel).includes('\n'))).toBe(true);

        for (const { tickLabel, textMetrics } of fitTicksAtRotation(options, ticks, 335)) {
            expect(toPlainText(tickLabel)).not.toBe('');
            expect(rotatedExtent(textMetrics)).toBeLessThanOrEqual(labelRoom + 0.5);
        }
    });

    describe('wrapping labels to their band', () => {
        // Eight 48px bands: every word fits one, but no two-word place name does.
        const shortWords = [
            'East Asia',
            'South Asia',
            'West Bank',
            'New York',
            'Hong Kong',
            'El Paso',
            'San Jose',
            'Rio',
        ];
        const wrappedLabels = (domain: string[], rawTicks = domain, wrapping: TextWrap = 'on-space') => {
            const options = fitOptions(categoryScale(domain, 384), domain, {
                label: { ...font, wrapping },
                isVertical: false,
                labelRoom: 200,
                tickFormatter: () => (value: unknown) => String(value),
            });
            return formatTicks(options, { ...formatOptions(domain), rawTicks }).map((t) => toPlainText(t.tickLabel));
        };

        it('wraps a thinned label to the unlabelled bands up to its neighbour', () => {
            expect(wrappedLabels(shortWords)).toContain('East\nAsia');
            expect(wrappedLabels(shortWords, ['East Asia', 'Hong Kong'])).toEqual(['East Asia', 'Hong Kong']);
        });

        it('measures the room to the nearest neighbour on screen, whatever the order of the ticks', () => {
            const rawTicks = ['East Asia', 'Rio', 'South Asia', 'San Jose'];
            expect(wrappedLabels(shortWords, rawTicks)).toContain('East\nAsia');
        });

        it('keeps every label on one line when one of them cannot wrap', () => {
            const domain = ['Scandinavia', ...shortWords.slice(1)];
            expect(wrappedLabels(domain)).toEqual(domain);
        });

        it('fits a thinned label to the unlabelled bands up to its neighbour', () => {
            const fontSizes = (rawTicks: string[]) => {
                const options = fitOptions(categoryScale(shortWords, 384), shortWords, {
                    label: { ...font, fontSize: 16, minimumFontSize: 8 },
                    isVertical: false,
                    labelRoom: 200,
                    tickFormatter: () => (value: unknown) => String(value),
                });
                return formatTicks(options, { ...formatOptions(shortWords), rawTicks }).map((t) => t.fontSize ?? 16);
            };
            const [everyLabel] = fontSizes(shortWords);
            const [thinnedLabel] = fontSizes(['East Asia', 'Hong Kong']);
            expect(everyLabel).toBeLessThan(16);
            expect(thinnedLabel).toBe(16);
        });

        it.each(['always', 'hyphenate'] as const)('breaks a long word to wrap it with %s', (wrapping) => {
            const domain = ['Scandinavia', ...shortWords.slice(1)];
            const labels = wrappedLabels(domain, domain, wrapping);
            expect(labels[0]).toContain('\n');
            expect(labels).toContain('South\nAsia');
        });
    });

    it('clips explicit line breaks to maxHeight when re-fitting an auto-rotated label', () => {
        const domain = ['a'];
        const options = fitOptions(categoryScale(domain, 1000), domain, {
            label: { ...font, maxHeight: 20 },
            isVertical: false,
            labelRoom: 200,
            tickFormatter: () => () => 'First line\nSecond line\nThird line',
        });

        const ticks = formatTicks(options, formatOptions(domain));
        const [{ tickLabel, textMetrics }] = fitTicksAtRotation(options, ticks, 335);

        expect(textMetrics.height).toBeLessThanOrEqual(20);
        expect(toPlainText(tickLabel)).toContain('First');
        expect(rotatedExtent(textMetrics)).toBeLessThanOrEqual(200.5);
    });

    const numberScale = (ticks: number[]) => {
        const scale = new LinearScale();
        scale.domain = [ticks[0], ticks.at(-1)!];
        scale.range = [0, 1000];
        return scale;
    };

    it.each([undefined, 30])(
        'hides a number label taller than maxHeight with wrapping never (rotation %s)',
        (rotation) => {
            const domain = [0, 50, 100];
            const options = fitOptions(numberScale(domain), domain, {
                label: { ...font, rotation, maxHeight: 5 },
                isVertical: false,
                labelRoom: 200,
                tickFormatter: () => (value: unknown) => String(value),
            });

            const ticks = formatTicks(options, formatOptions(domain));

            expect(ticks).toHaveLength(3);
            for (const { tickLabel } of ticks) {
                expect(tickLabel).toBe('');
            }
        }
    );

    it.each([undefined, 30])(
        'clips explicit line breaks to maxHeight with wrapping never (rotation %s)',
        (rotation) => {
            const domain = [0, 100];
            const options = fitOptions(numberScale(domain), domain, {
                label: { ...font, rotation, maxHeight: 20 },
                isVertical: false,
                labelRoom: 200,
                tickFormatter: () => () => 'First line\nSecond line\nThird line',
            });

            const ticks = formatTicks(options, formatOptions(domain));

            for (const { tickLabel, textMetrics } of ticks) {
                expect(textMetrics.height).toBeLessThanOrEqual(20);
                expect(toPlainText(tickLabel)).toContain('First');
                expect(toPlainText(tickLabel)).not.toContain('Second');
            }
        }
    );

    it.each([undefined, 30])(
        'hides a number label when maxWidth is narrower than the ellipsis (rotation %s)',
        (rotation) => {
            const domain = [0, 50, 100];
            const options = fitOptions(numberScale(domain), domain, {
                label: { ...font, rotation, maxWidth: 5 },
                isVertical: false,
                labelRoom: 200,
                tickFormatter: () => (value: unknown) => String(value),
            });

            const ticks = formatTicks(options, formatOptions(domain));

            expect(ticks).toHaveLength(3);
            for (const { tickLabel } of ticks) {
                expect(tickLabel).toBe('');
            }
        }
    );

    it.each([90, 270])('keeps the labels of a vertical number axis rotated %d° in a tight label room', (rotation) => {
        const domain = [0, 50, 100];
        const labelRoom = 20;
        const options = fitOptions(numberScale(domain), domain, {
            label: { ...font, rotation, maxWidth: 200 },
            isVertical: true,
            labelRoom,
            tickFormatter: () => (value: unknown) => String(value),
        });

        const ticks = formatTicks(options, formatOptions(domain));

        expect(ticks).toHaveLength(3);
        for (const { tickLabel, textMetrics } of ticks) {
            expect(tickLabel).not.toBe('');
            expect(textMetrics.height).toBeLessThanOrEqual(labelRoom);
        }
    });

    it('hides the labels of a vertical axis with no label room left', () => {
        const domain = [0, 50, 100];
        const options = fitOptions(numberScale(domain), domain, {
            label: { ...font, maxHeight: 100 },
            isVertical: true,
            labelRoom: 0,
            tickFormatter: () => (value: unknown) => String(value),
        });

        const ticks = formatTicks(options, formatOptions(domain));

        expect(ticks).toHaveLength(3);
        for (const { tickLabel } of ticks) {
            expect(tickLabel).toBe('');
        }
    });

    it('hides a rich-text label when maxWidth is narrower than the ellipsis', () => {
        const domain = ['a'];
        const options = fitOptions(categoryScale(domain, 1000), domain, {
            label: { ...font, maxWidth: 5 },
            isVertical: false,
            labelRoom: 200,
            tickFormatter: () => () => [
                { text: 'Styled ', color: 'red' },
                { text: 'label', color: 'blue' },
            ],
        });

        const [{ tickLabel }] = formatTicks(options, formatOptions(domain));

        expect(toPlainText(tickLabel)).toBe('');
    });

    it('keeps a rich-text label within maxWidth when a full first segment leaves too little room for the ellipsis', () => {
        const domain = ['a'];
        const first = { text: 'Styled', color: 'red' };
        const firstWidth = measureTextSegments([first], font).width;
        const ellipsisWidth = measureTextSegments([{ text: EllipsisChar }], font).width;
        const maxWidth = firstWidth + ellipsisWidth / 2;
        const options = fitOptions(categoryScale(domain, 1000), domain, {
            label: { ...font, maxWidth },
            isVertical: false,
            labelRoom: 200,
            tickFormatter: () => () => [first, { text: 'label', color: 'blue' }],
        });

        const [{ textMetrics }] = formatTicks(options, formatOptions(domain));

        expect(textMetrics.width).toBeLessThanOrEqual(maxWidth);
    });

    it('hides an auto-rotated label when the width left by its re-fit is narrower than the ellipsis', () => {
        const domain = ['International Freight Services'];
        const options = fitOptions(categoryScale(domain, 1000), domain, {
            label: { ...font, maxWidth: 300 },
            isVertical: false,
            labelRoom: 200,
            tickFormatter: () => (value: unknown) => String(value),
        });
        const ticks = formatTicks(options, formatOptions(domain));
        const { height } = ticks[0].textMetrics;
        const sin = Math.abs(Math.sin(autoRotation));
        const cos = Math.abs(Math.cos(autoRotation));

        // Room for the label's height plus 2px of rotated width, less than an ellipsis needs.
        const [{ tickLabel }] = fitTicksAtRotation({ ...options, labelRoom: height * cos + 2 * sin }, ticks, 335);

        expect(tickLabel).toBe('');
    });

    it('does not erase a rich-text label wider than its band when it fits maxWidth with truncate false', () => {
        const domain = ['a', 'b', 'c', 'd'];
        const segments = [
            { text: 'Styled ', color: 'red' },
            { text: 'category label', color: 'blue' },
        ];
        const options = fitOptions(categoryScale(domain, 120), domain, {
            label: { ...font, maxWidth: 300, truncate: false },
            isVertical: false,
            labelRoom: 100,
            tickFormatter: () => () => segments,
        });

        const ticks = formatTicks(options, formatOptions(domain));

        expect(ticks).toHaveLength(4);
        for (const { tickLabel, textMetrics } of ticks) {
            expect(toPlainText(tickLabel)).toBe('Styled category label');
            expect(textMetrics.width).toBeGreaterThan(30);
        }
    });

    // Text pads its box before rotating it, so padding on the label's own sides turns into the axis thickness.
    const paddedExtent = (
        { width, height }: { width: number; height: number },
        { left, right, top, bottom }: { left: number; right: number; top: number; bottom: number },
        rotation: number,
        isVertical: boolean
    ) => {
        const sin = Math.abs(Math.sin(rotation));
        const cos = Math.abs(Math.cos(rotation));
        const w = width + left + right;
        const h = height + top + bottom;
        return isVertical ? w * cos + h * sin : w * sin + h * cos;
    };

    it.each([
        [false, 90, { left: 10, right: 10, top: 2, bottom: 2 }],
        [true, 30, { left: 20, right: 20, top: 20, bottom: 20 }],
    ])(
        'keeps the padded box of a label with a configured rotation within the label room (vertical %s, %d°)',
        (isVertical, rotation, padding) => {
            const domain = ['International Freight Services And Logistics'];
            const labelRoom = 120;
            const options = fitOptions(categoryScale(domain, 300), domain, {
                label: filledLabel({ padding, rotation, maxWidth: 300 }),
                isVertical,
                labelRoom,
                tickFormatter: () => (value: unknown) => String(value),
            });

            const [{ tickLabel, textMetrics }] = formatTicks(options, formatOptions(domain));

            expect(toPlainText(tickLabel)).not.toBe('');
            const extent = paddedExtent(textMetrics, padding, (rotation * Math.PI) / 180, isVertical);
            expect(extent).toBeLessThanOrEqual(labelRoom + 0.5);
        }
    );

    it('keeps the padded box of a re-fitted auto-rotated label within the label room', () => {
        const domain = ['International Freight Services And Logistics'];
        const labelRoom = 60;
        const options = fitOptions(categoryScale(domain, 1000), domain, {
            label: filledLabel({ padding: 8, maxWidth: 300 }),
            isVertical: false,
            labelRoom,
            tickFormatter: () => (value: unknown) => String(value),
        });

        const ticks = formatTicks(options, formatOptions(domain));
        const [{ tickLabel, textMetrics }] = fitTicksAtRotation(options, ticks, 335);

        expect(toPlainText(tickLabel)).not.toBe('');
        const padding = { left: 8, right: 8, top: 8, bottom: 8 };
        expect(paddedExtent(textMetrics, padding, autoRotation, false)).toBeLessThanOrEqual(labelRoom + 0.5);
    });

    it('keeps wrapped labels considered for a shallow auto-rotation clear of their neighbours', () => {
        const domain = Array.from({ length: 6 }, (_, i) => `Alpha beta gamma delta epsilon zeta ${i}`);
        const scale = categoryScale(domain, 480);

        const result = generateTicks(
            fitOptions(scale, domain, {
                label: { ...font, rotation: [0, 355], wrapping: 'always', maxWidth: 300 },
                defaultTickMinSpacing: 0,
                sideFlag: 1,
                isVertical: false,
                sizeLimit: 42,
                labelRoom: 42,
                tickFormatter: () => (value: unknown) => String(value),
            })
        );

        // Collisions are checked on the labels as drawn at each rotation, so none reaches its neighbour.
        const { rotation, tickData } = result;
        const { ticks } = tickData;
        expect(ticks.length).toBeGreaterThan(1);
        const alongAxis = ({ width, height }: { width: number; height: number }) =>
            width * Math.abs(Math.cos(rotation)) + height * Math.abs(Math.sin(rotation));
        for (let i = 1; i < ticks.length; i++) {
            const gap = ticks[i].translation - ticks[i - 1].translation;
            expect((alongAxis(ticks[i - 1].textMetrics) + alongAxis(ticks[i].textMetrics)) / 2).toBeLessThanOrEqual(
                gap
            );
        }
        for (const { tickLabel } of ticks) {
            expect(toPlainText(tickLabel)).toMatch(/^Alpha beta gamma delta\nepsilon zeta \d$/);
        }
    });

    it('does not thin a time axis on the width of labels that maxWidth narrows', () => {
        const domain = [new Date(2025, 0, 1), new Date(2025, 2, 1)];
        const ticksFor = (maxWidth?: number) => {
            const scale = new TimeScale();
            scale.domain = domain;
            scale.range = [0, 400];
            return generateTicks(
                fitOptions(scale, domain, {
                    label: { ...font, format: '%A %d %B %Y', maxWidth },
                    defaultTickMinSpacing: 0,
                    sideFlag: 1,
                    isVertical: false,
                    sizeLimit: 100,
                    labelRoom: 100,
                    tickFormatter: () => (value: Date) => `Wednesday ${value.getDate()} September`,
                })
            ).tickData.ticks;
        };

        const fitted = ticksFor(40);
        expect(fitted.length).toBeGreaterThan(ticksFor().length);
        for (const { textMetrics } of fitted) {
            expect(textMetrics.width).toBeLessThanOrEqual(40);
        }
    });

    it('thins an automatically rotated time axis as it would one configured to that rotation', () => {
        const domain = [new Date(2025, 0, 1), new Date(2025, 2, 1)];
        const ticksFor = (rotation: { rotation: number | number[] }) => {
            const scale = new TimeScale();
            scale.domain = domain;
            scale.range = [0, 400];
            return generateTicks(
                fitOptions(scale, domain, {
                    label: { ...font, format: '%A %d %B %Y', maxWidth: 300, ...rotation },
                    defaultTickMinSpacing: 0,
                    sideFlag: 1,
                    isVertical: false,
                    sizeLimit: 25,
                    labelRoom: 25,
                    tickFormatter: () => (value: Date) => `Wednesday ${value.getDate()} September`,
                })
            );
        };

        const automatic = ticksFor({ rotation: [0, 355] });
        expect(automatic.rotation).not.toBe(0);
        const configured = ticksFor({ rotation: 355 });
        expect(automatic.tickData.ticks.map((t) => t.tick)).toEqual(configured.tickData.ticks.map((t) => t.tick));
    });
});

describe('tick label lineHeight', () => {
    setupMockCanvas();

    function tickHeights(lineHeight: number | undefined) {
        const scale = new LinearScale();
        scale.domain = [0, 100];
        scale.range = [0, 600];

        const { tickData } = generateTicks(
            tickGenerationParams<LinearScale, AgNumericValue>({
                scale,
                label: tickLabelOptions({ lineHeight }),
                domain: [0, 100],
                range: [0, 600],
                tickFormatter: () => (value: unknown) => `${String(value)}\nunits`,
            })
        );
        return tickData.ticks.map((tick) => tick.textMetrics.height);
    }

    it('measures multi-line tick labels by their lineHeight', () => {
        const heights = tickHeights(40);
        expect(heights.length).toBeGreaterThan(0);
        expect(heights.every((height) => height === 80)).toBe(true);
        expect(tickHeights(undefined).every((height) => height < 80)).toBe(true);
    });

    it('measures time labels by their lineHeight when estimating their size', () => {
        const label = tickLabelOptions({ lineHeight: 40, format: '%d %b' });
        const domain = [new Date(2024, 0, 1), new Date(2024, 0, 10)];
        expect(timeIntervalMaxLabelSize(label, undefined, domain, 'day').height).toBe(40);
    });

    it('measures parent level time labels by their own lineHeight', () => {
        const label = tickLabelOptions({ lineHeight: 15, format: '%d' });
        const primaryLabel = tickLabelOptions({ lineHeight: 60, format: '%b' });
        const domain = [new Date(2024, 0, 1), new Date(2024, 2, 10)];
        expect(timeIntervalMaxLabelSize(label, primaryLabel, domain, 'day').height).toBe(60);
    });

    it('stops estimating the size of time labels once the render deadline has passed', () => {
        const label = tickLabelOptions({ format: '%d' });
        const domain = [new Date(2024, 0, 1), new Date(2024, 2, 10)];
        expect(() => timeIntervalMaxLabelSize(label, undefined, domain, 'day', undefined, { deadline: performance.now() })).toThrow(
            'Render deadline exceeded'
        );
    });
});

describe('generateTicks with a configured interval', () => {
    setupMockCanvas();

    interface RunOptions {
        interval: GenerateTicksOptions<LinearScale, AgNumericValue>['interval'];
        domain?: number[];
        pixels?: number;
    }

    // Weekly dates over a year: a day interval is denser than one tick per pixel of a 300px range.
    const weeks = Array.from({ length: 52 }, (_, i) => new Date(2024, 0, i * 7 + 1));

    // `tickFormatter` is asked once per pass of the label thinning search, so its calls count the passes.
    function countPasses<TScale extends Scale<TDatum, number, TickInterval<TScale>>, TDatum>(
        params: Parameters<typeof tickGenerationParams<TScale, TDatum>>[0]
    ) {
        let passes = 0;
        const { tickData } = generateTicks(
            tickGenerationParams<TScale, TDatum>({
                niceMode: [NiceMode.TickAndDomain, NiceMode.TickAndDomain],
                label: tickLabelOptions(),
                ...params,
                tickFormatter: () => {
                    passes++;
                    return (value: unknown) => `a rather long label for ${String(value)}`;
                },
            })
        );
        return { passes, tickData };
    }

    function run({ interval, domain = [0, 100], pixels = 300 }: RunOptions) {
        const scale = new LinearScale();
        scale.domain = domain;
        scale.range = [0, pixels];

        const { passes, tickData } = countPasses<LinearScale, AgNumericValue>({
            scale,
            domain,
            range: [0, pixels],
            interval,
        });
        return { passes, niceDomain: tickData.niceDomain.map(Number) };
    }

    function passesOnWeeklyDates(primaryTickCount: AxisPrimaryTickCount | undefined) {
        const scale = new OrdinalTimeScale();
        scale.domain = weeks;
        scale.range = [0, 300];

        return countPasses({ scale, domain: weeks, range: [0, 300], interval: { step: 'day' }, primaryTickCount })
            .passes;
    }

    const everyHundred = Array.from({ length: 116 }, (_, i) => -500 + i * 100);

    // The labels overlap at every density tried, but only automatic ticks can be thinned to clear them.
    describe('label thinning', () => {
        it.each([
            { name: 'step', interval: { step: 100 }, expected: [-500, 11500] },
            { name: 'values', interval: { values: everyHundred }, expected: [-5000, 15000] },
        ])('keeps the first domain for a $name whose labels overlap at every domain', ({ interval, expected }) => {
            expect(run({ interval, domain: [-500, 11500] }).niceDomain).toEqual(expected);
        });

        it.each([
            { name: 'a step too dense for the scale to honour', interval: { step: 0.1 } },
            { name: 'no interval', interval: undefined },
        ])('keeps thinning for $name', ({ interval }) => {
            expect(run({ interval, domain: [0, 1000] }).passes).toBeGreaterThan(1);
        });

        it.each([
            { name: 'automatic ticks', primaryTickCount: undefined },
            { name: 'secondary axis ticks', primaryTickCount: { unzoomed: 5, zoomed: 5 } },
        ])('keeps thinning a rejected time step on $name', ({ primaryTickCount }) => {
            expect(passesOnWeeklyDates(primaryTickCount)).toBeGreaterThan(1);
        });
    });
});
