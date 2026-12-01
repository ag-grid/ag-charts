import type { Image as SkiaImage } from 'skia-canvas';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { Transformable, getElementBBox } from 'ag-charts-core';
import type {
    AgCaptionListeners,
    AgCartesianChartOptions,
    AgChartCaptionOptions,
    AgChartOptions,
    TextAlign,
} from 'ag-charts-types';

import { AgCharts } from '../api/agCharts';
import type { Chart } from './chart';
import type { ChartCaption } from './chartCaption';
import { getCaptionProxyElement } from './test/chartAccessors';
import {
    IMAGE_SNAPSHOT_DEFAULTS,
    compareImageSnapshot,
    createChart,
    delay,
    deproxy,
    expectWarningsCalls,
    getChartAriaDescription,
    getChartAriaLabel,
    iconSvg,
    preloadImages,
    prepareTestOptions,
    setupMockCanvas,
    setupMockConsole,
    stubChartImageLoader,
    waitForChartStability,
} from './test/utils';
import type { AgChartProxy, ChartOrProxy } from './test/utils';

// `truncate` is an internal caption option, absent from the public `AgChartCaptionOptions`.
const untruncated = (caption: AgChartCaptionOptions): AgChartCaptionOptions =>
    ({ ...caption, truncate: false }) as AgChartCaptionOptions;

describe('Caption', () => {
    setupMockConsole();

    const compare = async (target: ChartOrProxy = chart) => {
        await compareImageSnapshot(target, ctx, { ...IMAGE_SNAPSHOT_DEFAULTS, failureThreshold: 0 });
    };

    let chart: Chart;
    const ctx = setupMockCanvas();

    describe('#create', () => {
        describe('text align', () => {
            it.each([
                ['left', 'left', 'left', 'left'],
                ['center', 'center', 'center', 'center'],
                ['right', 'right', 'right', 'right'],
                ['mixed', 'left', 'center', 'right'],
            ] as const)('%s', async (_name, titleAlign, subtitleAlign, footnoteAlign) => {
                const instance = await createChart({
                    title: { text: 'Monthly Sales Report 2023', textAlign: titleAlign, maxWidth: 180 },
                    subtitle: {
                        text: 'Region: North America (Values in USD)',
                        textAlign: subtitleAlign,
                        maxWidth: 150,
                    },
                    footnote: {
                        text: 'Source: Sales Department Generated on 2023-12-20',
                        textAlign: footnoteAlign,
                        maxWidth: 180,
                    },
                });
                await compare(instance);
            });

            it('keeps explicit line breaks as authored', async () => {
                const instance = await createChart({
                    title: { text: 'Monthly Sales Report\n2023', textAlign: 'left' },
                    subtitle: { text: 'Region: North America\n(Values in USD)', textAlign: 'center' },
                    footnote: { text: 'Source: Sales Department\nGenerated on 2023-12-20', textAlign: 'right' },
                });
                await compare(instance);
            });
        });

        describe('segmented text align', () => {
            it.each(['left', 'center', 'right'] as const)(
                'aligns explicit and wrapped segment lines to textAlign=%s',
                async (textAlign) => {
                    const instance = await createChart({
                        title: {
                            textAlign,
                            maxWidth: 260,
                            maxHeight: 200,
                            text: [
                                { text: 'Quarterly revenue by region and sales channel', fontSize: 20 },
                                { text: '\nfiscal year 2023', fontSize: 11 },
                            ],
                        },
                    });
                    await compare(instance);
                }
            );
        });

        describe('truncate', () => {
            const longText =
                'This is an extremely long title that should definitely exceed the width of the chart container and be truncated under normal circumstances';

            it('truncate: false on title', async () => {
                const instance = await createChart({
                    title: untruncated({ text: longText }),
                    subtitle: { text: longText },
                    footnote: { text: longText },
                });
                await compare(instance);
            });

            it('truncate: false on all captions', async () => {
                const instance = await createChart({
                    title: untruncated({ text: longText }),
                    subtitle: untruncated({ text: longText }),
                    footnote: untruncated({ text: longText }),
                });
                await compare(instance);
            });

            it('truncate: false with maxWidth', async () => {
                const instance = await createChart({
                    title: untruncated({ text: longText, maxWidth: 200 }),
                    subtitle: { text: longText },
                    footnote: { text: longText },
                });
                await compare(instance);
            });
        });
    });

    const titleChartOptions: AgCartesianChartOptions = {
        data: [
            { x: 'A', y: 3 },
            { x: 'B', y: 5 },
        ],
        series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
        legend: { enabled: false },
    };

    async function createTitle(title: AgCartesianChartOptions['title']) {
        const proxy = (await createChart({ ...titleChartOptions, title })) as AgChartProxy;
        const chartInstance = deproxy(proxy);
        return { proxy, caption: chartInstance.title };
    }

    describe('minimumFontSize', () => {
        const titleText = 'Quarterly revenue by region';

        it('a title that cannot fit its maxWidth truncates at its configured font size', async () => {
            const { proxy, caption } = await createTitle({
                text: titleText,
                fontSize: 20,
                maxWidth: 150,
                wrapping: 'never',
            });
            expect(caption.node.fontSize).toBe(20);
            expect(String(caption.node.text)).toContain('\u2026');
            proxy.destroy();
        });

        it('minimumFontSize shrinks the title so it fits whole instead of truncating', async () => {
            const { proxy, caption } = await createTitle({
                text: titleText,
                fontSize: 20,
                minimumFontSize: 8,
                maxWidth: 150,
                wrapping: 'never',
            });
            expect(caption.node.fontSize).toBeLessThan(20);
            expect(caption.node.fontSize).toBeGreaterThanOrEqual(8);
            expect(String(caption.node.text)).toBe(titleText);
            proxy.destroy();
        });

        it('title, subtitle and footnote all shrink rather than truncate', async () => {
            const instance = await createChart({
                title: { text: titleText, fontSize: 20, minimumFontSize: 8, maxWidth: 150, wrapping: 'never' },
                subtitle: { text: titleText, fontSize: 16, minimumFontSize: 8, maxWidth: 150, wrapping: 'never' },
                footnote: { text: titleText, fontSize: 14, minimumFontSize: 8, maxWidth: 150, wrapping: 'never' },
            });
            await compare(instance);
        });

        it('a wrapping title shrinks until every line fits its maxHeight', async () => {
            const { proxy, caption } = await createTitle({
                text: titleText,
                fontSize: 20,
                minimumFontSize: 8,
                maxWidth: 150,
                maxHeight: 30,
            });
            expect(caption.node.fontSize).toBeLessThan(20);
            expect(String(caption.node.text).replace('\n', ' ')).toBe(titleText);
            proxy.destroy();
        });

        it('a title that still does not fit at minimumFontSize truncates at that size', async () => {
            const { proxy, caption } = await createTitle({
                text: titleText,
                fontSize: 20,
                minimumFontSize: 18,
                maxWidth: 60,
                wrapping: 'never',
            });
            expect(caption.node.fontSize).toBe(18);
            expect(String(caption.node.text)).toContain('\u2026');
            proxy.destroy();
        });

        it('a title that already fits keeps its configured font size', async () => {
            const { proxy, caption } = await createTitle({
                text: titleText,
                fontSize: 20,
                minimumFontSize: 8,
                maxWidth: 600,
                wrapping: 'never',
            });
            expect(caption.node.fontSize).toBe(20);
            expect(String(caption.node.text)).toBe(titleText);
            proxy.destroy();
        });

        it('minimumFontSize above fontSize is rejected', async () => {
            const { proxy } = await createTitle({ text: titleText, fontSize: 12, minimumFontSize: 20 });
            expectWarningsCalls().toMatchInlineSnapshot(`
              [
                [
                  "AG Charts - Option \`title.minimumFontSize\` cannot be set to \`20\`; expecting a number greater than 0 and the value to be less than or equal to \`fontSize\`, ignoring.",
                ],
              ]
            `);
            proxy.destroy();
        });
    });

    describe('wrapping', () => {
        it('a clipped title keeps every word its last line holds', async () => {
            const { proxy, caption } = await createTitle({
                text: 'Quarterly revenue by region and product line',
                fontSize: 20,
                maxWidth: 200,
                maxHeight: 50,
            });
            expect(String(caption.node.text)).toBe('Quarterly revenue by\nregion and product l…');
            await compare(proxy);
            proxy.destroy();
        });

        it('a rich-text title moves a word in its own font onto a one-word last line', async () => {
            const { proxy, caption } = await createTitle({
                maxWidth: 200,
                maxHeight: 200,
                text: [
                    { text: 'Quarterly revenue by region and ', fontSize: 20 },
                    { text: 'product', fontSize: 20, fontWeight: 'bold' },
                    { text: ' line', fontSize: 20 },
                ],
            });
            const segments = caption.node.text as { text: string }[];
            expect(segments.map((segment) => segment.text).join('')).toBe(
                'Quarterly revenue by\nregion and\nproduct line'
            );
            await compare(proxy);
            proxy.destroy();
        });
    });

    describe('#validation', () => {
        it('invalid text align', async () => {
            await createChart({
                title: { text: 'Monthly Sales Report\n2023', textAlign: 'LEFT' as TextAlign },
                subtitle: { text: 'Region: North America\n(Values in USD)', textAlign: 'centre' as TextAlign },
                footnote: { text: 'Source: Sales Department\nGenerated on 2023-12-20', textAlign: 'abc' as TextAlign },
            });
            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - Option \`title.textAlign\` cannot be set to \`"LEFT"\`; expecting a keyword such as 'left', 'center', 'right', 'start' or 'end', ignoring.",
  ],
  [
    "AG Charts - Option \`subtitle.textAlign\` cannot be set to \`"centre"\`; expecting a keyword such as 'left', 'center', 'right', 'start' or 'end', ignoring.",
  ],
  [
    "AG Charts - Option \`footnote.textAlign\` cannot be set to \`"abc"\`; expecting a keyword such as 'left', 'center', 'right', 'start' or 'end', ignoring.",
  ],
]
`);
        });
    });

    // An enabled caption with empty `text` still reserves a line of layout space; only `enabled: false` reclaims it.
    describe('AG-16511 empty caption text reserves layout space', () => {
        const seriesOptions = {
            data: [
                { x: 'A', y: 3 },
                { x: 'B', y: 5 },
                { x: 'C', y: 2 },
                { x: 'D', y: 4 },
            ],
            series: [{ type: 'bar' as const, xKey: 'x', yKey: 'y' }],
            legend: { enabled: false },
        };
        const baseOptions = { ...seriesOptions, title: { text: 'Title' } };

        describe('visual snapshots', () => {
            it('filled subtitle (reference)', async () => {
                const instance = await createChart({ ...baseOptions, subtitle: { text: 'Subtitle' } });
                await compare(instance);
            });

            it('empty subtitle reserves the same space as filled', async () => {
                const instance = await createChart({ ...baseOptions, subtitle: { text: '' } });
                await compare(instance);
            });

            it('disabled subtitle reclaims the space', async () => {
                const instance = await createChart({ ...baseOptions, subtitle: { enabled: false } });
                await compare(instance);
            });

            it('filled footnote (reference)', async () => {
                const instance = await createChart({ ...baseOptions, footnote: { text: 'Footnote' } });
                await compare(instance);
            });

            it('empty footnote reserves the same space as filled', async () => {
                const instance = await createChart({ ...baseOptions, footnote: { text: '' } });
                await compare(instance);
            });
        });

        it('empty subtitle and filled subtitle yield the same series-area y', async () => {
            chart = deproxy(await createChart({ ...baseOptions, subtitle: { text: 'Subtitle' } }));
            const filledSeriesY = chart.seriesAreaBoundingBox.y;

            chart = deproxy(await createChart({ ...baseOptions, subtitle: { text: '' } }));
            const emptySeriesY = chart.seriesAreaBoundingBox.y;

            expect(emptySeriesY).toBeCloseTo(filledSeriesY, 0);
            // Title sits above the series area, not inside it.
            const titleBBox = Transformable.toCanvas(chart.title.node);
            expect(titleBBox.y + titleBBox.height).toBeLessThanOrEqual(emptySeriesY);
        });

        it('disabled subtitle reclaims the space', async () => {
            chart = deproxy(await createChart({ ...baseOptions, subtitle: { text: '' } }));
            const enabledEmptySeriesY = chart.seriesAreaBoundingBox.y;

            chart = deproxy(await createChart({ ...baseOptions, subtitle: { enabled: false } }));
            const disabledSeriesY = chart.seriesAreaBoundingBox.y;

            expect(disabledSeriesY).toBeLessThan(enabledEmptySeriesY);
        });

        it('updating non-empty subtitle to empty preserves layout', async () => {
            const instance = await createChart({ ...baseOptions, subtitle: { text: 'Subtitle' } });
            chart = deproxy(instance);
            const beforeSeriesY = chart.seriesAreaBoundingBox.y;

            await instance.update(prepareTestOptions({ ...baseOptions, subtitle: { text: '' } }));
            await waitForChartStability(chart);

            expect(chart.seriesAreaBoundingBox.y).toBeCloseTo(beforeSeriesY, 0);
        });

        it('empty footnote and filled footnote yield the same series-area bottom', async () => {
            chart = deproxy(await createChart({ ...baseOptions, footnote: { text: 'Footnote' } }));
            const filledSeriesBottom = chart.seriesAreaBoundingBox.y + chart.seriesAreaBoundingBox.height;

            chart = deproxy(await createChart({ ...baseOptions, footnote: { text: '' } }));
            const emptySeriesBottom = chart.seriesAreaBoundingBox.y + chart.seriesAreaBoundingBox.height;

            expect(emptySeriesBottom).toBeCloseTo(filledSeriesBottom, 0);
        });
    });

    // Captions with no background box must still get their `padding` inset.
    describe('AG-11688 caption padding without a background box', () => {
        const seriesOptions = {
            data: [
                { x: 'A', y: 3 },
                { x: 'B', y: 5 },
                { x: 'C', y: 2 },
                { x: 'D', y: 4 },
            ],
            series: [{ type: 'bar' as const, xKey: 'x', yKey: 'y' }],
            legend: { enabled: false },
        };

        it('left-aligned title is horizontally inset by its padding when unboxed', async () => {
            chart = deproxy(await createChart({ ...seriesOptions, title: { text: 'Revenue', textAlign: 'left' } }));
            const withoutPadding = Transformable.toCanvas(chart.title.node).x;

            chart = deproxy(
                await createChart({
                    ...seriesOptions,
                    title: { text: 'Revenue', textAlign: 'left', padding: 16 },
                })
            );
            const withPadding = Transformable.toCanvas(chart.title.node).x;

            expect(withPadding - withoutPadding).toBeCloseTo(16, 0);
        });

        it('title padding reserves vertical layout space when unboxed', async () => {
            chart = deproxy(await createChart({ ...seriesOptions, title: { text: 'Revenue' } }));
            const withoutPadding = chart.seriesAreaBoundingBox.y;

            chart = deproxy(await createChart({ ...seriesOptions, title: { text: 'Revenue', padding: 16 } }));
            const withPadding = chart.seriesAreaBoundingBox.y;

            expect(withPadding).toBeGreaterThan(withoutPadding);
        });
    });

    // Title/subtitle/footnote captions accept a background fill/border box.
    describe('AG-11688 caption background box', () => {
        const seriesOptions = {
            data: [
                { x: 'A', y: 3 },
                { x: 'B', y: 5 },
                { x: 'C', y: 2 },
                { x: 'D', y: 4 },
            ],
            series: [{ type: 'bar' as const, xKey: 'x', yKey: 'y' }],
            legend: { enabled: false },
        };
        const boxPadding = { top: 20, right: 12, bottom: 20, left: 12 };

        describe('visual snapshots', () => {
            it('title fill and fillOpacity', async () => {
                const instance = await createChart({
                    ...seriesOptions,
                    title: { text: 'Revenue', fill: '#4a90d9', fillOpacity: 0.5 },
                });
                await compare(instance);
            });

            it('title border', async () => {
                const instance = await createChart({
                    ...seriesOptions,
                    title: { text: 'Revenue', border: { enabled: true, stroke: '#204060', strokeWidth: 2 } },
                });
                await compare(instance);
            });

            it('title cornerRadius and object padding', async () => {
                const instance = await createChart({
                    ...seriesOptions,
                    title: {
                        text: 'Revenue',
                        fill: '#e0e8f0',
                        cornerRadius: 8,
                        padding: { top: 6, right: 16, bottom: 6, left: 16 },
                    },
                });
                await compare(instance);
            });

            it('title numeric padding', async () => {
                const instance = await createChart({
                    ...seriesOptions,
                    title: { text: 'Revenue', fill: '#e0e8f0', padding: 20 },
                });
                await compare(instance);
            });

            it('subtitle fill', async () => {
                const instance = await createChart({
                    ...seriesOptions,
                    title: { text: 'Revenue' },
                    subtitle: { text: 'Quarterly', fill: '#f0d0d0' },
                });
                await compare(instance);
            });

            it('footnote fill', async () => {
                const instance = await createChart({
                    ...seriesOptions,
                    footnote: { text: 'Source: internal', fill: '#d0f0d0' },
                });
                await compare(instance);
            });
        });

        // AC4: fill or border with no explicit padding still reserves non-zero inset, so the
        // background box grows the caption bounds rather than clipping the text.
        it('bordered title with no explicit padding grows the caption bbox', async () => {
            chart = deproxy(await createChart({ ...seriesOptions, title: { text: 'Revenue' } }));
            const plainBBox = chart.title.node.getBBox();

            chart = deproxy(
                await createChart({
                    ...seriesOptions,
                    title: { text: 'Revenue', border: { enabled: true, stroke: '#204060' } },
                })
            );
            const borderedBBox = chart.title.node.getBBox();

            expect(borderedBBox.width).toBeGreaterThan(plainBBox.width);
            expect(borderedBBox.height).toBeGreaterThan(plainBBox.height);
        });

        it('fill-only title with no explicit padding grows the caption bbox', async () => {
            chart = deproxy(await createChart({ ...seriesOptions, title: { text: 'Revenue' } }));
            const plainBBox = chart.title.node.getBBox();

            chart = deproxy(await createChart({ ...seriesOptions, title: { text: 'Revenue', fill: '#4a90d9' } }));
            const filledBBox = chart.title.node.getBBox();

            expect(filledBBox.width).toBeGreaterThan(plainBBox.width);
            expect(filledBBox.height).toBeGreaterThan(plainBBox.height);
        });

        // TC1: layout reserves space for the box, pushing the series area away from the caption.
        it('boxed title pushes the series area down vs unboxed', async () => {
            chart = deproxy(await createChart({ ...seriesOptions, title: { text: 'Revenue' } }));
            const unboxedSeriesY = chart.seriesAreaBoundingBox.y;

            chart = deproxy(
                await createChart({
                    ...seriesOptions,
                    title: { text: 'Revenue', fill: '#4a90d9', padding: boxPadding },
                })
            );
            const boxedSeriesY = chart.seriesAreaBoundingBox.y;

            expect(boxedSeriesY).toBeGreaterThan(unboxedSeriesY);
        });

        it('boxed footnote lifts the series area bottom vs unboxed', async () => {
            chart = deproxy(await createChart({ ...seriesOptions, footnote: { text: 'Source' } }));
            const unboxedBottom = chart.seriesAreaBoundingBox.y + chart.seriesAreaBoundingBox.height;

            chart = deproxy(
                await createChart({
                    ...seriesOptions,
                    footnote: { text: 'Source', fill: '#4a90d9', padding: boxPadding },
                })
            );
            const boxedBottom = chart.seriesAreaBoundingBox.y + chart.seriesAreaBoundingBox.height;

            expect(boxedBottom).toBeLessThan(unboxedBottom);
        });

        // Rich-text/segment captions render the box but their bbox is not grown by the box
        // padding, so the layout reservation is compensated caption-side.
        it('boxed rich-text title reserves box padding in the layout', async () => {
            chart = deproxy(await createChart({ ...seriesOptions, title: { text: [{ text: 'Revenue' }] } }));
            const unboxedSeriesY = chart.seriesAreaBoundingBox.y;

            chart = deproxy(
                await createChart({
                    ...seriesOptions,
                    title: { text: [{ text: 'Revenue' }], fill: '#4a90d9', padding: boxPadding },
                })
            );
            const boxedSeriesY = chart.seriesAreaBoundingBox.y;

            expect(boxedSeriesY).toBeGreaterThan(unboxedSeriesY);
        });

        // A rich-text box does not grow the caption bbox, so the layout compensates — without
        // double-counting the padding against the caption's inset position.
        it('boxed rich-text caption does not double-count box padding vs plain text', async () => {
            chart = deproxy(
                await createChart({
                    ...seriesOptions,
                    footnote: { text: 'Source', fill: '#4a90d9', padding: boxPadding },
                })
            );
            const plainFootBottom = chart.seriesAreaBoundingBox.y + chart.seriesAreaBoundingBox.height;

            chart = deproxy(
                await createChart({
                    ...seriesOptions,
                    footnote: { text: [{ text: 'Source' }], fill: '#4a90d9', padding: boxPadding },
                })
            );
            const richFootBottom = chart.seriesAreaBoundingBox.y + chart.seriesAreaBoundingBox.height;

            expect(richFootBottom).toBeCloseTo(plainFootBottom, 0);

            chart = deproxy(
                await createChart({
                    ...seriesOptions,
                    title: { text: 'Revenue', fill: '#4a90d9', padding: boxPadding },
                })
            );
            const plainTitleY = chart.seriesAreaBoundingBox.y;

            chart = deproxy(
                await createChart({
                    ...seriesOptions,
                    title: { text: [{ text: 'Revenue' }], fill: '#4a90d9', padding: boxPadding },
                })
            );
            const richTitleY = chart.seriesAreaBoundingBox.y;

            expect(richTitleY).toBeGreaterThanOrEqual(plainTitleY);
            expect(richTitleY - plainTitleY).toBeLessThan(boxPadding.top + boxPadding.bottom);
        });

        // The caption layer is sized to node.getBBox(), so a segment bbox omitting the box padding clips
        // the box top. `truncate: false` stops the padded title wrapping to a zero-height bbox here.
        it('boxed rich-text title bbox includes the box like plain text (no clip)', async () => {
            chart = deproxy(
                await createChart({
                    ...seriesOptions,
                    title: untruncated({ text: 'Revenue', fill: '#4a90d9', padding: boxPadding }),
                })
            );
            const plainBBox = chart.title.node.getBBox();

            chart = deproxy(
                await createChart({
                    ...seriesOptions,
                    title: untruncated({ text: [{ text: 'Revenue' }], fill: '#4a90d9', padding: boxPadding }),
                })
            );
            const richBBox = chart.title.node.getBBox();

            expect(chart.title.node.y - richBBox.y).toBeCloseTo(boxPadding.top, 0);
            expect(richBBox.y).toBeCloseTo(plainBBox.y, 0);
            expect(richBBox.height).toBeCloseTo(plainBBox.height, 0);
        });
    });

    // A multi-line rich-text footnote must report the correct bounds for its accessibility proxy element.
    describe('CRT-1041 footnote caption bounds', () => {
        // The bounds are what the caption gives its accessibility proxy element, which screen readers locate it by.
        function getProxyBounds(caption: ChartCaption) {
            const element = getCaptionProxyElement(caption);
            expect(element).toBeDefined();
            return getElementBBox(element!);
        }

        function assertProxyBoundsMatchCanvas(caption: ChartCaption) {
            const canvasBBox = Transformable.toCanvas(caption.node);
            const proxyBBox = getProxyBounds(caption);

            expect(proxyBBox.x).toBeCloseTo(canvasBBox.x, 0);
            expect(proxyBBox.y).toBeCloseTo(canvasBBox.y, 0);
            expect(proxyBBox.width).toBeCloseTo(canvasBBox.width, 0);
            expect(proxyBBox.height).toBeCloseTo(canvasBBox.height, 0);
        }

        it('multi-line footnote proxy bounds match canvas position', async () => {
            chart = deproxy(
                await createChart({
                    title: { text: 'Chart Title' },
                    footnote: { text: 'Source: Test Data\nUpdated: 2026' },
                })
            );
            await compare();

            const { footnote } = chart;
            assertProxyBoundsMatchCanvas(footnote);

            // Footnote proxy must be fully within the canvas area.
            const proxyBBox = getProxyBounds(footnote);
            expect(proxyBBox.y).toBeGreaterThan(0);
            expect(proxyBBox.y + proxyBBox.height).toBeLessThanOrEqual(chart.height!);
        });

        it('multi-line captions proxy bounds match canvas position', async () => {
            chart = deproxy(
                await createChart({
                    title: { text: 'Title Line 1\nTitle Line 2' },
                    subtitle: { text: 'Subtitle Line 1\nSubtitle Line 2' },
                    footnote: { text: 'Footnote Line 1\nFootnote Line 2' },
                })
            );
            await compare();

            assertProxyBoundsMatchCanvas(chart.title);
            assertProxyBoundsMatchCanvas(chart.subtitle);
            assertProxyBoundsMatchCanvas(chart.footnote);

            // All proxy elements must be fully within the canvas area.
            for (const caption of [chart.title, chart.subtitle, chart.footnote]) {
                const proxyBBox = getProxyBounds(caption);
                expect(proxyBBox.y).toBeGreaterThanOrEqual(0);
                expect(proxyBBox.y + proxyBBox.height).toBeLessThanOrEqual(chart.height!);
            }
        });
    });

    // Caption scene nodes are long-lived and reused across updates, so disabling a caption must
    // actively reset `node.visible`; the enabled-only positioning path is skipped when disabled.
    describe('CRT-1148 disabling a caption hides its node', () => {
        const baseOptions = {
            data: [
                { x: 'A', y: 3 },
                { x: 'B', y: 5 },
            ],
            series: [{ type: 'bar' as const, xKey: 'x', yKey: 'y' }],
            legend: { enabled: false },
        };

        // Only the subtitle and footnote describe the chart; the title names it instead.
        it.each([
            ['title', undefined],
            ['subtitle', 'Caption'],
            ['footnote', 'Caption'],
        ] as const)(
            'disabling %s hides the node and its description, re-enabling shows them again',
            async (key, description) => {
                const proxy = (await createChart({
                    ...baseOptions,
                    [key]: { text: 'Caption', enabled: true },
                })) as AgChartProxy;
                const chartInstance = deproxy(proxy);
                expect(chartInstance[key].node.visible).toBe(true);
                expect(getChartAriaDescription(proxy)).toBe(description);

                await proxy.update(prepareTestOptions({ ...baseOptions, [key]: { text: 'Caption', enabled: false } }));
                await waitForChartStability(chartInstance);
                expect(chartInstance[key].node.visible).toBe(false);
                expect(getChartAriaDescription(proxy)).toBeUndefined();

                await proxy.update(prepareTestOptions({ ...baseOptions, [key]: { text: 'Caption', enabled: true } }));
                await waitForChartStability(chartInstance);
                expect(chartInstance[key].node.visible).toBe(true);
                expect(getChartAriaDescription(proxy)).toBe(description);

                proxy.destroy();
            }
        );
    });

    describe('image segments', () => {
        // Captions accept `ContentSegment[]` directly, so `block: true` image segments render through the same Text shape.
        const LOGO = iconSvg('#1f77b4', 'square');
        const INLINE = iconSvg('#2ca02c', 'square');
        const URLS = { LOGO, INLINE };

        let preloaded: Record<string, SkiaImage> = {};
        beforeAll(async () => {
            preloaded = await preloadImages(Object.values(URLS));
        });

        // Bespoke: the image loader must be stubbed before the first render, so it cannot follow `createChart`'s wait.
        async function createStubbedChart(options: AgChartOptions) {
            chart = deproxy(AgCharts.create(prepareTestOptions({ ...options })));
            stubChartImageLoader(chart, preloaded);
            await compare();
            expectWarningsCalls().toHaveLength(0);
        }

        it('leading block image with a multi-line title column', async () => {
            await createStubbedChart({
                title: {
                    text: [
                        { type: 'image', url: LOGO, width: 40, height: 40, block: true, cornerRadius: 8 },
                        { text: 'Quarterly Report', fontWeight: 'bold' },
                        { text: '\nFY 2025' },
                    ],
                },
            });
        });

        it('block image in the subtitle', async () => {
            await createStubbedChart({
                title: { text: 'Sales Overview' },
                subtitle: {
                    text: [
                        { type: 'image', url: LOGO, width: 28, height: 28, block: true },
                        { text: 'North America', color: '#2ca02c' },
                    ],
                },
            });
        });

        it('block and inline image mix in a caption', async () => {
            await createStubbedChart({
                title: {
                    text: [
                        { type: 'image', url: LOGO, width: 40, height: 40, block: true, cornerRadius: 8 },
                        { text: 'Revenue ' },
                        { type: 'image', url: INLINE, width: 20, height: 20, verticalAlign: 'middle' },
                        { text: ' growth\nyear over year' },
                    ],
                },
            });
        });

        it.each(['left', 'center', 'right'] as const)(
            'block image with textAlign=%s (block rows left-anchored within the centred caption)',
            async (textAlign) => {
                await createStubbedChart({
                    title: {
                        textAlign,
                        text: [
                            { type: 'image', url: LOGO, width: 36, height: 36, block: true },
                            { text: 'Aligned title', fontWeight: 'bold' },
                            { text: '\nsecond line' },
                        ],
                    },
                });
            }
        );

        it('narrow caption wraps the text column beside the block image', async () => {
            await createStubbedChart({
                title: {
                    maxWidth: 260,
                    text: [
                        { type: 'image', url: LOGO, width: 40, height: 40, block: true },
                        {
                            text: 'A long caption title that must wrap into the narrow column beside the block image',
                            fontWeight: 'bold',
                        },
                    ],
                },
            });
        });

        it("oversized block image is dropped under default 'hide' so the title text still renders", async () => {
            await createStubbedChart({
                title: {
                    maxWidth: 300,
                    text: [
                        // Image far wider than the available caption width — the default 'hide'
                        // overflow strategy drops it and keeps the text.
                        { type: 'image', url: LOGO, width: 600, height: 600, block: true },
                        { text: 'Text survives oversized image', fontWeight: 'bold' },
                    ],
                },
            });
        });
    });

    describe('listeners', () => {
        function chartOptions(overrides: Partial<AgCartesianChartOptions> = {}): AgCartesianChartOptions {
            return {
                data: [
                    { x: 'Jan', y: 2 },
                    { x: 'Feb', y: 8 },
                ],
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                title: { text: 'Title text' },
                subtitle: { text: 'Subtitle text' },
                footnote: { text: 'Footnote text' },
                ...overrides,
            };
        }

        /** Captions with `listeners` on all three, so one options factory drives the per-caption cases. */
        function withListeners(listeners: AgCaptionListeners): Partial<AgCartesianChartOptions> {
            return {
                title: { text: 'Title text', listeners },
                subtitle: { text: 'Subtitle text', listeners },
                footnote: { text: 'Footnote text', listeners },
            };
        }

        /**
         * Captions are click targets via their accessibility proxy element, not via canvas
         * hit-testing, so the test drives a real DOM event on that element rather than going through
         * `clickAction`. `bubbles` matches a genuine click, so the event also reaches the
         * chart-background handler that AC4 requires to stay silent.
         */
        async function clickCaption(caption: ChartCaption, type: 'click' | 'dblclick' = 'click') {
            const element = getCaptionProxyElement(caption);
            if (element == null) {
                throw new Error('caption has no proxy element');
            }
            element.dispatchEvent(new MouseEvent(type, { bubbles: true }));
            return delay(50);
        }

        /** Clicks a caption only if it has a click target, for the cases where it should not have one. */
        async function clickCaptionIfPresent(caption: ChartCaption) {
            getCaptionProxyElement(caption)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            return delay(50);
        }

        afterEach(() => {
            if (chart != null) {
                chart.destroy();
                (chart as unknown) = undefined;
            }
        });

        describe('caption-level listeners', () => {
            it('AC1: clicking the title fires `click` with the title discriminator', async () => {
                const click = vi.fn();
                chart = deproxy(await createChart(chartOptions(withListeners({ click }))));

                await clickCaption(chart.title);

                expect(click).toHaveBeenCalledTimes(1);
                expect(click).toHaveBeenCalledWith(
                    expect.objectContaining({
                        type: 'click',
                        captionType: 'title',
                        text: 'Title text',
                        event: expect.any(MouseEvent),
                    })
                );
            });

            it('AC3: clicking the subtitle fires `click` with the subtitle discriminator', async () => {
                const click = vi.fn();
                chart = deproxy(await createChart(chartOptions(withListeners({ click }))));

                await clickCaption(chart.subtitle);

                expect(click).toHaveBeenCalledTimes(1);
                expect(click).toHaveBeenCalledWith(
                    expect.objectContaining({ type: 'click', captionType: 'subtitle', text: 'Subtitle text' })
                );
            });

            it('AC3: clicking the footnote fires `click` with the footnote discriminator', async () => {
                const click = vi.fn();
                chart = deproxy(await createChart(chartOptions(withListeners({ click }))));

                await clickCaption(chart.footnote);

                expect(click).toHaveBeenCalledTimes(1);
                expect(click).toHaveBeenCalledWith(
                    expect.objectContaining({ type: 'click', captionType: 'footnote', text: 'Footnote text' })
                );
            });

            it('AC2: double-clicking the footnote fires `doubleClick`', async () => {
                const doubleClick = vi.fn();
                chart = deproxy(await createChart(chartOptions(withListeners({ doubleClick }))));

                await clickCaption(chart.footnote, 'dblclick');

                expect(doubleClick).toHaveBeenCalledTimes(1);
                expect(doubleClick).toHaveBeenCalledWith(
                    expect.objectContaining({ type: 'doubleClick', captionType: 'footnote' })
                );
            });

            // The browser precedes every `dblclick` with two `click` events, so both listeners fire.
            it('AC2: a real double-click sequence fires `click` twice and `doubleClick` once', async () => {
                const click = vi.fn();
                const doubleClick = vi.fn();
                chart = deproxy(await createChart(chartOptions(withListeners({ click, doubleClick }))));

                await clickCaption(chart.title);
                await clickCaption(chart.title);
                await clickCaption(chart.title, 'dblclick');

                expect(click).toHaveBeenCalledTimes(2);
                expect(doubleClick).toHaveBeenCalledTimes(1);
            });

            it('AC3: clicking one caption does not fire the others', async () => {
                const titleClick = vi.fn();
                const subtitleClick = vi.fn();
                const footnoteClick = vi.fn();
                chart = deproxy(
                    await createChart(
                        chartOptions({
                            title: { text: 'Title text', listeners: { click: titleClick } },
                            subtitle: { text: 'Subtitle text', listeners: { click: subtitleClick } },
                            footnote: { text: 'Footnote text', listeners: { click: footnoteClick } },
                        })
                    )
                );

                await clickCaption(chart.subtitle);

                expect(subtitleClick).toHaveBeenCalledTimes(1);
                expect(titleClick).not.toHaveBeenCalled();
                expect(footnoteClick).not.toHaveBeenCalled();
            });

            it('the chart `context` is passed to the listener', async () => {
                const click = vi.fn();
                const context = { source: 'unit-test' };
                chart = deproxy(await createChart(chartOptions({ ...withListeners({ click }), context })));

                await clickCaption(chart.title);

                expect(click).toHaveBeenCalledWith(expect.objectContaining({ context }));
            });

            it('listeners added by a later update are picked up', async () => {
                const click = vi.fn();
                const proxy = (await createChart(chartOptions())) as AgChartProxy;
                chart = deproxy(proxy);

                await proxy.update(prepareTestOptions(chartOptions(withListeners({ click }))));
                await waitForChartStability(chart);
                await clickCaption(chart.title);

                expect(click).toHaveBeenCalledTimes(1);
            });
        });

        describe('chart-level listeners', () => {
            it('AC6: clicking the title fires `captionClick`', async () => {
                const captionClick = vi.fn();
                chart = deproxy(await createChart(chartOptions({ listeners: { captionClick } })));

                await clickCaption(chart.title);

                expect(captionClick).toHaveBeenCalledTimes(1);
                expect(captionClick).toHaveBeenCalledWith(
                    expect.objectContaining({ type: 'captionClick', captionType: 'title', text: 'Title text' })
                );
            });

            it('AC6: clicking the footnote fires the same `captionClick` listener', async () => {
                const captionClick = vi.fn();
                chart = deproxy(await createChart(chartOptions({ listeners: { captionClick } })));

                await clickCaption(chart.footnote);

                expect(captionClick).toHaveBeenCalledTimes(1);
                expect(captionClick).toHaveBeenCalledWith(
                    expect.objectContaining({ type: 'captionClick', captionType: 'footnote' })
                );
            });

            it('AC6: double-clicking a caption fires `captionDoubleClick`', async () => {
                const captionDoubleClick = vi.fn();
                chart = deproxy(await createChart(chartOptions({ listeners: { captionDoubleClick } })));

                await clickCaption(chart.footnote, 'dblclick');

                expect(captionDoubleClick).toHaveBeenCalledTimes(1);
                expect(captionDoubleClick).toHaveBeenCalledWith(
                    expect.objectContaining({ type: 'captionDoubleClick', captionType: 'footnote' })
                );
            });

            it('AC6: the chart-level listener fires alongside the caption-level one', async () => {
                const click = vi.fn();
                const captionClick = vi.fn();
                chart = deproxy(
                    await createChart(chartOptions({ ...withListeners({ click }), listeners: { captionClick } }))
                );

                await clickCaption(chart.title);

                expect(click).toHaveBeenCalledTimes(1);
                expect(captionClick).toHaveBeenCalledTimes(1);
            });
        });

        // The chart-level `click` listener only fires for the chart container itself, so a caption click must not reach it.
        describe('AC4/AC5: interaction with the chart-background handler', () => {
            // Control for the negative assertions below: the chart `click` listener really is reachable here.
            it('a click on the chart background does fire the chart `click` listener', async () => {
                const chartClick = vi.fn();
                chart = deproxy(await createChart(chartOptions({ listeners: { click: chartClick } })));

                chart.ctx.widgets.containerWidget
                    .getElement()
                    .dispatchEvent(new MouseEvent('click', { bubbles: true }));
                await delay(50);

                expect(chartClick).toHaveBeenCalledTimes(1);
            });

            it('AC4: a caption click does not also fire the chart `click` listener', async () => {
                const captionClickListener = vi.fn();
                const chartClick = vi.fn();
                chart = deproxy(
                    await createChart(
                        chartOptions({
                            ...withListeners({ click: captionClickListener }),
                            listeners: { click: chartClick },
                        })
                    )
                );

                await clickCaption(chart.title);

                expect(captionClickListener).toHaveBeenCalledTimes(1);
                expect(chartClick).not.toHaveBeenCalled();
            });

            it('AC5: with no caption listener nothing is fired', async () => {
                const chartClick = vi.fn();
                chart = deproxy(await createChart(chartOptions({ listeners: { click: chartClick } })));

                await clickCaption(chart.title);

                expect(chartClick).not.toHaveBeenCalled();
            });
        });

        // The trailing positive click in each case proves the listener is wired up at all, so the
        // preceding `not.toHaveBeenCalled()` cannot pass for the wrong reason.
        describe('TC1: only present captions are interactive', () => {
            // The chart-level listener needs no per-caption configuration: adding a `subtitle` key at all would
            // give it the theme's default text and make it a real caption.
            it('an unconfigured subtitle and footnote are not clickable', async () => {
                const captionClick = vi.fn();
                chart = deproxy(
                    await createChart({
                        data: [
                            { x: 'Jan', y: 2 },
                            { x: 'Feb', y: 8 },
                        ],
                        series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                        title: { text: 'Title text' },
                        listeners: { captionClick },
                    })
                );

                await clickCaptionIfPresent(chart.subtitle);
                await clickCaptionIfPresent(chart.footnote);
                expect(captionClick).not.toHaveBeenCalled();

                await clickCaption(chart.title);
                expect(captionClick).toHaveBeenCalledTimes(1);
                expect(captionClick).toHaveBeenCalledWith(expect.objectContaining({ captionType: 'title' }));
            });

            it('a disabled caption is not clickable', async () => {
                const click = vi.fn();
                chart = deproxy(
                    await createChart(
                        chartOptions({
                            title: { text: 'Title text', enabled: false, listeners: { click } },
                            subtitle: { text: 'Subtitle text', listeners: { click } },
                        })
                    )
                );

                await clickCaptionIfPresent(chart.title);
                expect(click).not.toHaveBeenCalled();

                await clickCaption(chart.subtitle);
                expect(click).toHaveBeenCalledTimes(1);
            });
        });
    });

    describe('chart accessible name', () => {
        let instance: ChartOrProxy | undefined;

        afterEach(() => {
            instance?.destroy();
            instance = undefined;
        });

        const pieChartOptions: AgChartOptions = {
            data: [
                { fruit: 'Apples', count: 3 },
                { fruit: 'Pears', count: 2 },
            ],
            series: [{ type: 'pie', angleKey: 'count', legendItemKey: 'fruit' }],
        };

        it.each<[name: string, options: AgChartOptions, expectedName: string, expectedDescription?: string]>([
            ['a cartesian chart without captions', titleChartOptions, 'chart, 1 series'],
            [
                'a cartesian chart with a title',
                { ...titleChartOptions, title: { text: 'Q3 revenue' } },
                'chart, Q3 revenue, 1 series',
            ],
            [
                'a cartesian chart with every caption',
                {
                    ...titleChartOptions,
                    title: { text: 'Q3 revenue' },
                    subtitle: { text: 'Europe' },
                    footnote: { text: 'Unaudited' },
                },
                'chart, Q3 revenue, 1 series',
                'Europe Unaudited',
            ],
            [
                'a cartesian chart with a segmented title',
                { ...titleChartOptions, title: { text: [{ text: 'Q3 ' }, { text: 'revenue', fontWeight: 'bold' }] } },
                'chart, Q3 revenue, 1 series',
            ],
            [
                'a cartesian chart with an image in its title',
                {
                    ...titleChartOptions,
                    title: {
                        text: [
                            { type: 'image', url: iconSvg('#1f77b4', 'square'), width: 20, height: 20, alt: 'Acme' },
                            { text: ' revenue' },
                        ],
                    },
                },
                'chart, Acme revenue, 1 series',
            ],
            ['a pie chart without captions', pieChartOptions, 'chart, 1 series'],
            ['a pie chart with a title', { ...pieChartOptions, title: { text: 'Fruit' } }, 'chart, Fruit, 1 series'],
        ])('names and describes %s', async (_name, options, expectedName, expectedDescription) => {
            instance = await createChart(options);

            expect(getChartAriaLabel(instance)).toBe(expectedName);
            expect(getChartAriaDescription(instance)).toBe(expectedDescription);
        });
    });
});

// The captions above are all fitted through an explicit `maxWidth`/`maxHeight`. These cover the
// layout-driven path instead, where the only pressure on a caption is the space the chart has left.
describe('AG-13301 layout-driven caption shrinking', () => {
    setupMockConsole();

    const baseOptions: AgCartesianChartOptions = {
        data: [
            { month: 'Jan', value: 10 },
            { month: 'Feb', value: 15 },
            { month: 'Mar', value: 8 },
            { month: 'Apr', value: 20 },
        ],
        series: [{ type: 'bar', xKey: 'month', yKey: 'value' }],
        legend: { enabled: false },
    };

    const normaliseSpace = (text: string) => text.replace(/\s+/g, ' ').trim();

    // Bespoke: width/height are applied after `prepareTestOptions`, which `createChart` would overwrite with the defaults.
    async function createSizedChart(width: number, height: number, options: AgCartesianChartOptions) {
        const proxy = AgCharts.create(
            Object.assign(prepareTestOptions({ ...baseOptions, ...options }), { width, height })
        ) as AgChartProxy;
        const chartInstance = deproxy(proxy);
        await waitForChartStability(chartInstance);
        return { proxy, chart: chartInstance };
    }

    describe('captions competing for layout height', () => {
        const canvasCtx = setupMockCanvas({ width: 600, height: 220 });

        const captions = {
            title: { text: 'Quarterly Revenue by Region and Product Category', fontSize: 22, minimumFontSize: 12 },
            subtitle: {
                text: 'Figures shown are provisional and subject to end-of-quarter reconciliation',
                fontSize: 16,
                minimumFontSize: 9,
            },
            footnote: {
                text: 'Source: internal finance reporting system, exported nightly at 02:00 UTC',
                fontSize: 12,
                minimumFontSize: 8,
            },
        };

        it('every caption shrinks toward its minimumFontSize to free up the plot area', async () => {
            const { proxy, chart } = await createSizedChart(600, 220, captions);

            // Each caption keeps its text whole, at a size no smaller than its own floor.
            for (const key of ['title', 'subtitle', 'footnote'] as const) {
                const { node } = chart[key];
                expect(node.fontSize).toBeLessThanOrEqual(captions[key].fontSize);
                expect(node.fontSize).toBeGreaterThanOrEqual(captions[key].minimumFontSize);
                expect(String(node.text)).toBe(captions[key].text);
            }
            // The two captions the layout cannot afford at their configured size are the ones that give way.
            expect(chart.title.node.fontSize).toBeLessThan(captions.title.fontSize);
            expect(chart.subtitle.node.fontSize).toBeLessThan(captions.subtitle.fontSize);
            expect(chart.seriesRect?.height ?? 0).toBeGreaterThan(0);

            await compareImageSnapshot(chart, canvasCtx, { ...IMAGE_SNAPSHOT_DEFAULTS, failureThreshold: 0 });
            proxy.destroy();
        });

        it('captions with room to spare keep their configured font size', async () => {
            const { proxy, chart } = await createSizedChart(600, 600, captions);

            for (const key of ['title', 'subtitle', 'footnote'] as const) {
                expect(chart[key].node.fontSize).toBe(captions[key].fontSize);
                expect(String(chart[key].node.text)).toBe(captions[key].text);
            }
            proxy.destroy();
        });
    });

    describe('rich text segments', () => {
        const canvasCtx = setupMockCanvas({ width: 420, height: 320 });

        // A headline built the way a caption with mixed emphasis is: a small kicker that must stay legible,
        // a headline that must stay dominant, and a note that may give up as much room as it takes.
        const captionFontSize = 18;
        const captionMinimumFontSize = 9;
        const kicker = { text: 'Q4 2025  ', fontSize: 13, minimumFontSize: 11, color: '#0e4491' };
        const headline = { text: 'Revenue', fontSize: 32, minimumFontSize: 20, fontWeight: 'bold' as const };
        const note = { text: '  vs. prior year', fontStyle: 'italic' as const, color: '#667085' };
        const segments = [kicker, headline, note];

        // `note` sets neither bound, so it runs the caption's own 18 down to the caption's own 9.
        const ranges = [
            { min: kicker.minimumFontSize, max: kicker.fontSize },
            { min: headline.minimumFontSize, max: headline.fontSize },
            { min: captionMinimumFontSize, max: captionFontSize },
        ];

        const titleOptions = {
            text: segments,
            fontSize: captionFontSize,
            minimumFontSize: captionMinimumFontSize,
        };

        // Wrapping splits a segment into one measured segment per line, so segments are found by their text.
        const sizeOf = (fitted: Array<{ text: string; fontSize: number }>, needle: string) =>
            fitted.find((s) => s.text.includes(needle))!.fontSize;

        it('every segment shrinks to the same fraction of its own range', async () => {
            const { proxy, chart } = await createSizedChart(420, 320, { title: titleOptions });

            const { node } = chart.title;
            const fitted = node.text as Array<{ text: string; fontSize: number }>;
            expect(node.fontSize).toBeLessThan(captionFontSize);
            expect(node.fontSize).toBeGreaterThan(captionMinimumFontSize);

            const joined = fitted.map((s) => s.text).join(' ');
            expect(normaliseSpace(joined)).toBe(normaliseSpace(segments.map((s) => s.text).join('')));
            const ratio = (node.fontSize - captionMinimumFontSize) / (captionFontSize - captionMinimumFontSize);
            expect(['Q4', 'Revenue', 'prior year'].map((needle) => sizeOf(fitted, needle))).toEqual(
                ranges.map(({ min, max }) => expect.closeTo(min + (max - min) * ratio, 5))
            );
            // The headline stays the largest text and the kicker the smallest, as configured.
            expect(sizeOf(fitted, 'Revenue')).toBeGreaterThan(sizeOf(fitted, 'prior year'));
            expect(sizeOf(fitted, 'prior year')).toBeGreaterThan(sizeOf(fitted, 'Q4'));

            await compareImageSnapshot(chart, canvasCtx, { ...IMAGE_SNAPSHOT_DEFAULTS, failureThreshold: 0 });
            proxy.destroy();
        });

        it('a segment with a minimum of its own keeps its emphasis at the narrowest fit', async () => {
            const { proxy, chart } = await createSizedChart(180, 320, { title: titleOptions });

            const fitted = chart.title.node.text as Array<{ text: string; fontSize: number }>;
            // The note gives up its line to keep the title within its 10% height budget.
            expect(chart.title.node.fontSize).toBeLessThan(captionMinimumFontSize + 1);
            expect(fitted.some((s) => s.text.includes('prior year'))).toBe(false);
            expect(chart.title.node.getBBox().height).toBeLessThanOrEqual(32);
            expect(sizeOf(fitted, 'Reven')).toBeGreaterThanOrEqual(headline.minimumFontSize);
            expect(sizeOf(fitted, 'Q4')).toBeGreaterThanOrEqual(kicker.minimumFontSize);
            proxy.destroy();
        });

        it('keeps a segment taller than the height budget at its inherited lineHeight', async () => {
            const { proxy, chart } = await createSizedChart(420, 320, {
                title: { text: [{ text: 'Large', fontSize: 40 }], fontSize: 20, lineHeight: 30 },
            });

            const fitted = chart.title.node.text as Array<{ text: string }>;
            expect(fitted.map((s) => s.text).join('')).toBe('Large');
            proxy.destroy();
        });

        it('a segmented title that fits keeps every configured segment size', async () => {
            const shortSegments = [
                { text: '2025 ', color: 'dodgerblue' },
                { text: 'Growth', fontSize: 34, fontStyle: 'italic' as const },
            ];
            const { proxy, chart } = await createSizedChart(800, 600, {
                title: { text: shortSegments, fontSize: 22, minimumFontSize: 10 },
            });

            const fitted = chart.title.node.text as Array<{ text: string; fontSize: number }>;
            expect(chart.title.node.fontSize).toBe(22);
            expect(fitted.map((s) => s.fontSize)).toEqual([22, 34]);
            proxy.destroy();
        });
    });
});
