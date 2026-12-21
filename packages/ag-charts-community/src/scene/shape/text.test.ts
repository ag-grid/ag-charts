import { type Image, loadImage } from 'skia-canvas';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import {
    BBox,
    LtrEmbedding,
    PopDirectionalFormatting,
    RotatableText,
    Text,
    cachedTextMeasurer,
    measureLabelText,
    wrapText,
} from 'ag-charts-core';
import type { IScene } from 'ag-charts-core';
import { testLogger } from 'ag-charts-test';
import type { TextWrap } from 'ag-charts-types';

import { extractImageData, setupMockCanvas } from '../../util/test/mockCanvas';
import { expectWarningMessages, setupMockConsole } from '../../util/test/mockConsole';
import { fakeImageLoader, fakeScene, getRichTextLines } from '../test/sceneFakes';

function setUpMockScene(canvasCtx: ReturnType<typeof setupMockCanvas>): IScene {
    return fakeScene(canvasCtx.nodeCanvas);
}

const BASE_OPTIONS = {
    textAlign: 'start' as CanvasTextAlign,
    fontSize: 15,
    lineHeight: 15,
    fontFamily: 'Verdana',
    textBaseline: 'top' as CanvasTextBaseline,
};

// Segments inherit a set lineHeight, so rich-text cases leave it natural.
const { lineHeight: _lineHeight, ...SEGMENT_OPTIONS } = BASE_OPTIONS;

describe('Text', () => {
    setupMockConsole();

    const canvasCtx = setupMockCanvas();

    describe('rendering', () => {
        const mockScene = setUpMockScene(canvasCtx);

        const GAP = 20;

        const TEST_CASES: (Partial<Text> | undefined)[][] = [
            [
                {
                    ...BASE_OPTIONS,
                    text: 'Testing testing',
                },
                {
                    ...BASE_OPTIONS,
                    text: 'Testing a longer string',
                },
                {
                    ...BASE_OPTIONS,
                    text: 'Testing a multi-line string \n with two lines',
                },
            ],
        ];

        const WRAPPING_TEST_CASES: {
            textOptions: (Partial<Text> | undefined)[];
            maxWidth: number;
            maxHeight: number;
            truncate: boolean;
            breakWord: boolean;
            hyphens: boolean;
            x?: number;
            y?: number;
        }[] = [
            {
                maxWidth: 100,
                maxHeight: 100,
                truncate: true,
                breakWord: true,
                hyphens: true,
                textOptions: [
                    {
                        ...BASE_OPTIONS,
                        text: 'Testing wrapping',
                    },
                    {
                        ...BASE_OPTIONS,
                        text: 'Testing wrapping longer string',
                    },
                    {
                        ...BASE_OPTIONS,
                        text: 'Testing wrapping multi-line string \n with two lines',
                    },
                ],
            },
            {
                maxWidth: 50,
                maxHeight: 50,
                truncate: true,
                breakWord: true,
                hyphens: true,
                textOptions: [
                    {
                        ...BASE_OPTIONS,
                        text: 'Testing wrapping',
                    },
                    {
                        ...BASE_OPTIONS,
                        text: 'Testing wrapping longer string',
                    },
                    {
                        ...BASE_OPTIONS,
                        text: 'Testing wrapping multi-line string \n with two lines',
                    },
                ],
            },
            {
                maxWidth: 25,
                maxHeight: 25,
                truncate: true,
                breakWord: true,
                hyphens: true,
                textOptions: [
                    {
                        ...BASE_OPTIONS,
                        text: 'Testing wrapping',
                    },
                    {
                        ...BASE_OPTIONS,
                        text: 'Testing wrapping longer string',
                    },
                    {
                        ...BASE_OPTIONS,
                        text: 'Testing wrapping multi-line string \n with two lines',
                    },
                ],
            },
            {
                maxWidth: 100,
                maxHeight: 50,
                truncate: true,
                breakWord: false,
                hyphens: false,
                textOptions: [
                    {
                        ...BASE_OPTIONS,
                        text: 'Testing Sicherheitskontrolle breaking on space',
                    },
                    {
                        ...BASE_OPTIONS,
                        text: 'Testing Sicherheitskontrolle breaking on space longer string',
                    },
                    {
                        ...BASE_OPTIONS,
                        text: 'Testing Sicherheitskontrolle breaking on space \n multi-line string with two lines',
                    },
                ],
            },
            {
                maxWidth: 100,
                maxHeight: 100,
                truncate: true,
                breakWord: true,
                hyphens: true,
                textOptions: [
                    {
                        ...BASE_OPTIONS,
                        text: 'Testing Sicherheitskontrolle with hyphens',
                    },
                    {
                        ...BASE_OPTIONS,
                        text: 'Testing Sicherheitskontrolle with hyphens longer string',
                    },
                    {
                        ...BASE_OPTIONS,
                        text: 'Testing Sicherheitskontrolle with hyphens \n multi-line string with two lines',
                    },
                ],
            },
            {
                maxWidth: 100,
                maxHeight: 100,
                truncate: true,
                breakWord: true,
                hyphens: false,
                textOptions: [
                    {
                        ...BASE_OPTIONS,
                        text: 'Testing Sicherheitskontrolle without hyphens',
                    },
                    {
                        ...BASE_OPTIONS,
                        text: 'Testing Sicherheitskontrolle without hyphens longer string',
                    },
                    {
                        ...BASE_OPTIONS,
                        text: 'Testing Sicherheitskontrolle without hyphens \n multi-line string with two lines',
                    },
                ],
            },
            {
                maxWidth: 50,
                maxHeight: 50,
                truncate: false,
                breakWord: true,
                hyphens: true,
                x: 400,
                y: 0,
                textOptions: [
                    {
                        ...BASE_OPTIONS,
                        text: 'Testing wrapping without truncation',
                    },
                    {
                        ...BASE_OPTIONS,
                        text: 'Testing wrapping longer string without truncation',
                    },
                    {
                        ...BASE_OPTIONS,
                        text: 'Testing wrapping multi-line string \n with two lines without truncation',
                    },
                ],
            },
        ];

        it('should render as expected with a lineHeight shorter than the natural line height', () => {
            const ctx = canvasCtx.getRenderContext2D();
            ctx.fillStyle = 'white';
            ctx.strokeStyle = 'black';
            ctx.fillRect(0, 0, canvasCtx.nodeCanvas.width ?? 800, canvasCtx.nodeCanvas.height ?? 600);

            let currY = 0;
            let rowHeight = 0;
            for (const testCaseRow of TEST_CASES) {
                let currX = GAP;
                currY = currY + rowHeight + GAP;
                rowHeight = 0;

                for (const testCase of testCaseRow) {
                    const textNode = Object.assign(new Text(), testCase);

                    textNode.x = currX;
                    textNode.y = currY;
                    textNode.setScene(mockScene);

                    ctx.save();
                    textNode.render({
                        ctx,
                        direction: 'ltr' as const,
                        width: canvasCtx.nodeCanvas.width,
                        height: canvasCtx.nodeCanvas.height,
                        devicePixelRatio: 1,
                        logger: testLogger,
                        debugNodes: {},
                    });
                    ctx.restore();

                    const { x, y, width, height } = textNode.getBBox();

                    ctx.strokeRect(x, y, width, height);

                    currX += width + GAP;
                    rowHeight = Math.max(height, rowHeight);
                }
            }

            const imageData = extractImageData(canvasCtx);
            expect(imageData).toMatchImageSnapshot();
        });

        it('should wrap and render as expected', () => {
            const ctx = canvasCtx.getRenderContext2D();
            ctx.fillStyle = 'white';
            ctx.strokeStyle = 'black';
            ctx.fillRect(0, 0, canvasCtx.nodeCanvas.width ?? 800, canvasCtx.nodeCanvas.height ?? 600);

            let currY = 0;
            let rowHeight = 0;
            for (const WRAPPING_CASE in WRAPPING_TEST_CASES) {
                const testCaseRow = WRAPPING_TEST_CASES[WRAPPING_CASE];
                let currX = GAP + (testCaseRow.x ?? 0);
                currY = (testCaseRow.y ?? currY + rowHeight) + GAP;
                rowHeight = 0;

                const { maxWidth, maxHeight, truncate, breakWord, hyphens } = testCaseRow;

                for (const testCase of testCaseRow.textOptions) {
                    const textNode = Object.assign(new Text(), testCase);

                    textNode.x = currX;
                    textNode.y = currY;
                    let wrapping: TextWrap = 'on-space';
                    if (hyphens) {
                        wrapping = 'hyphenate';
                    } else if (breakWord) {
                        wrapping = 'always';
                    }
                    textNode.text = wrapText((textNode.text as string) ?? '', {
                        maxWidth,
                        maxHeight: truncate ? maxHeight : Infinity,
                        font: textNode,
                        textWrap: wrapping,
                    });
                    textNode.setScene(mockScene);

                    ctx.save();
                    textNode.render({
                        ctx,
                        direction: 'ltr' as const,
                        width: canvasCtx.nodeCanvas.width,
                        height: canvasCtx.nodeCanvas.height,
                        devicePixelRatio: 1,
                        logger: testLogger,
                        debugNodes: {},
                    });
                    ctx.restore();

                    const { x, y } = textNode.getBBox();

                    ctx.strokeRect(x, y, maxWidth, maxHeight);

                    currX += maxWidth + GAP;
                    rowHeight = Math.max(maxHeight, rowHeight);
                }
            }

            const imageData = extractImageData(canvasCtx);
            expect(imageData).toMatchImageSnapshot();
        });
    });

    describe('getLineBoxes', () => {
        const mockScene = setUpMockScene(canvasCtx);

        function textNode(box?: { padding: number }) {
            const node = Object.assign(new Text(), BASE_OPTIONS, { x: 100, y: 50, text: 'AAAAAA\nBB\nCCCC' });
            node.setScene(mockScene);
            if (box != null) node.setBoxing({ fill: 'red', padding: box.padding });
            return node;
        }

        function union(boxes: BBox[]) {
            const x = Math.min(...boxes.map((b) => b.x));
            const y = Math.min(...boxes.map((b) => b.y));
            return new BBox(
                x,
                y,
                Math.max(...boxes.map((b) => b.x + b.width)) - x,
                Math.max(...boxes.map((b) => b.y + b.height)) - y
            );
        }

        it('gives one box per line, stacked without gaps or overlap', () => {
            const boxes = textNode().getLineBoxes();
            expect(boxes).toHaveLength(3);
            expect(boxes[1].y).toBeCloseTo(boxes[0].y + boxes[0].height, 5);
            expect(boxes[2].y).toBeCloseTo(boxes[1].y + boxes[1].height, 5);
            expect(boxes[0].width).toBeGreaterThan(boxes[1].width);
        });

        it('covers exactly the block bounds', () => {
            const node = textNode();
            expect(union(node.getLineBoxes())).toEqual(node.getBBox());
        });

        it('covers exactly the block bounds when the label is boxed', () => {
            const node = textNode({ padding: 4 });
            expect(union(node.getLineBoxes())).toEqual(node.getBBox());
        });

        it('charges the box padding to the outer edges only', () => {
            const plain = textNode().getLineBoxes();
            const boxed = textNode({ padding: 4 }).getLineBoxes();
            // Every line widens, but only the first and last take a vertical share of the padding.
            expect(boxed.map((b) => b.width - 8)).toEqual(plain.map((b) => b.width));
            expect(boxed.map((b) => b.height)).toEqual([plain[0].height + 4, plain[1].height, plain[2].height + 4]);
        });

        it('returns the block bounds themselves for a single line', () => {
            const node = Object.assign(new Text(), BASE_OPTIONS, { x: 100, y: 50, text: 'AAAAAA' });
            node.setScene(mockScene);
            expect(node.getLineBoxes()).toEqual([node.getBBox()]);
        });

        it('gives the line boxes as the drawn boxes of a label without a background', () => {
            const node = textNode();
            expect(node.getDrawnBoxes()).toEqual(node.getLineBoxes());
        });

        it('gives the whole background block as the drawn box of a boxed label, which narrower lines do not fill', () => {
            const node = textNode({ padding: 4 });
            expect(node.getDrawnBoxes()).toEqual([node.getBBox()]);
        });
    });

    describe('should return an empty string if text overflows when it is not permitted', () => {
        const exampleString = 'Testing wrapping multi-line string \n with two lines';
        const font = BASE_OPTIONS;

        it('should handle all text wrapping options for a small box', () => {
            expect(
                wrapText(exampleString, {
                    maxWidth: 50,
                    maxHeight: 50,
                    font,
                    textWrap: 'on-space',
                    overflow: 'hide',
                })
            ).toBe('');
            expect(
                wrapText(exampleString, {
                    maxWidth: 50,
                    maxHeight: 50,
                    font,
                    textWrap: 'never',
                    overflow: 'hide',
                })
            ).toBe('');
            expect(
                wrapText(exampleString, {
                    maxWidth: 50,
                    maxHeight: 50,
                    font,
                    textWrap: 'hyphenate',
                    overflow: 'hide',
                })
            ).toBe('');
            expect(
                wrapText(exampleString, {
                    maxWidth: 50,
                    maxHeight: 50,
                    font,
                    textWrap: 'always',
                    overflow: 'hide',
                })
            ).toBe('');
        });

        it('should handle all text wrapping options for a tall box', () => {
            expect(
                wrapText(exampleString, {
                    maxWidth: 50,
                    maxHeight: 1000,
                    font,
                    textWrap: 'on-space',
                    overflow: 'hide',
                })
            ).toBe('');
            expect(
                wrapText(exampleString, {
                    maxWidth: 50,
                    maxHeight: 1000,
                    font,
                    textWrap: 'never',
                    overflow: 'hide',
                })
            ).toBe('');

            // The word is broken here, so does not overflow
            expect(
                wrapText(exampleString, {
                    maxWidth: 50,
                    maxHeight: 1000,
                    font,
                    textWrap: 'hyphenate',
                    overflow: 'hide',
                })
            ).not.toBe('');
            expect(
                wrapText(exampleString, {
                    maxWidth: 50,
                    maxHeight: 1000,
                    font,
                    textWrap: 'always',
                    overflow: 'hide',
                })
            ).not.toBe('');
        });
    });

    describe('image segments', () => {
        // ImageLoader resolves async via HTMLImageElement, which jsdom will not decode, so stub it
        // with pre-loaded skia-canvas images for the snapshots.
        let inlineImage: Image;
        let blockImage: Image;
        let blockImage2: Image;
        const ICON_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24">' +
                '<rect width="24" height="24" rx="4" fill="#2b7cd3"/>' +
                '<path d="M7 12l3 3 7-7" stroke="white" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>' +
                '</svg>'
        )}`;
        const LOGO_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36" width="36" height="36">' +
                '<circle cx="18" cy="18" r="16" fill="#1f77b4"/>' +
                '<path d="M13 25L18 11L23 25M15.5 19.5L20.5 19.5" stroke="white" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>' +
                '</svg>'
        )}`;
        // A second, visually distinct block logo so stacked/side-by-side block rows are
        // distinguishable in the snapshots.
        const LOGO2_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36" width="36" height="36">' +
                '<rect x="2" y="2" width="32" height="32" rx="6" fill="#d62728"/>' +
                '<path d="M14 11L14 25M14 11L19 11Q23 11 23 14.5Q23 18 19 18L14 18M14 18L20 18Q24 18 24 21.5Q24 25 20 25L14 25" stroke="white" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>' +
                '</svg>'
        )}`;

        beforeAll(async () => {
            inlineImage = await loadImage(ICON_SVG);
            blockImage = await loadImage(LOGO_SVG);
            blockImage2 = await loadImage(LOGO2_SVG);
        });

        function makeImageLoaderScene(imagesByUri: Record<string, Image>): IScene {
            return {
                ...setUpMockScene(canvasCtx),
                imageLoader: fakeImageLoader(imagesByUri),
            };
        }

        it('renders an inline image segment alongside text with the reserved box placed at the segment offset', () => {
            const ctx = canvasCtx.getRenderContext2D();
            ctx.fillStyle = 'white';
            ctx.fillRect(0, 0, canvasCtx.nodeCanvas.width ?? 800, canvasCtx.nodeCanvas.height ?? 600);

            const text = new Text();
            Object.assign(text, {
                ...SEGMENT_OPTIONS,
                text: [
                    { text: 'Hello ', fontWeight: 'bold' as const },
                    { type: 'image', url: ICON_SVG, width: 24, height: 24, verticalAlign: 'middle' },
                    { text: ' world' },
                ],
                x: 100,
                y: 60,
            });
            text.setScene(makeImageLoaderScene({ [ICON_SVG]: inlineImage }));

            ctx.save();
            text.render({
                ctx,
                direction: 'ltr',
                width: canvasCtx.nodeCanvas.width,
                height: canvasCtx.nodeCanvas.height,
                devicePixelRatio: 1,
                logger: testLogger,
                debugNodes: {},
            });
            ctx.restore();

            const imageData = extractImageData(canvasCtx);
            expect(imageData).toMatchImageSnapshot();
        });

        it('renders a block-leading image with a two-line text column laid out to its right', () => {
            const ctx = canvasCtx.getRenderContext2D();
            ctx.fillStyle = 'white';
            ctx.fillRect(0, 0, canvasCtx.nodeCanvas.width ?? 800, canvasCtx.nodeCanvas.height ?? 600);

            const text = new Text();
            Object.assign(text, {
                ...SEGMENT_OPTIONS,
                textBaseline: 'middle',
                text: [
                    {
                        type: 'image',
                        url: LOGO_SVG,
                        width: 36,
                        height: 36,
                        block: true,
                        cornerRadius: 8,
                    },
                    { text: 'Apple', fontWeight: 'bold' as const },
                    { text: '\n$2900B' },
                ],
                x: 120,
                y: 80,
            });
            text.setScene(makeImageLoaderScene({ [LOGO_SVG]: blockImage }));

            ctx.save();
            text.render({
                ctx,
                direction: 'ltr',
                width: canvasCtx.nodeCanvas.width,
                height: canvasCtx.nodeCanvas.height,
                devicePixelRatio: 1,
                logger: testLogger,
                debugNodes: {},
            });
            ctx.restore();

            const imageData = extractImageData(canvasCtx);
            expect(imageData).toMatchImageSnapshot();
        });

        function renderInlineImageSegmentSnapshot(extra: Record<string, unknown>) {
            const ctx = canvasCtx.getRenderContext2D();
            ctx.fillStyle = 'white';
            ctx.fillRect(0, 0, canvasCtx.nodeCanvas.width ?? 800, canvasCtx.nodeCanvas.height ?? 600);

            const text = new Text();
            Object.assign(text, {
                ...SEGMENT_OPTIONS,
                text: [
                    { text: 'Before ' },
                    { type: 'image', url: ICON_SVG, width: 24, height: 24, ...extra },
                    { text: ' after' },
                ],
                x: 100,
                y: 60,
            });
            text.setScene(makeImageLoaderScene({ [ICON_SVG]: inlineImage }));

            ctx.save();
            text.render({
                ctx,
                direction: 'ltr',
                width: canvasCtx.nodeCanvas.width,
                height: canvasCtx.nodeCanvas.height,
                devicePixelRatio: 1,
                logger: testLogger,
                debugNodes: {},
            });
            ctx.restore();

            return extractImageData(canvasCtx);
        }

        it('renders an inline image segment with padding around the icon', () => {
            expect(renderInlineImageSegmentSnapshot({ padding: 8, backgroundFill: '#e0e0e0' })).toMatchImageSnapshot();
        });

        it('renders an inline image segment with a rounded background', () => {
            expect(
                renderInlineImageSegmentSnapshot({
                    padding: 4,
                    backgroundFill: '#333',
                    cornerRadius: 8,
                    verticalAlign: 'middle',
                })
            ).toMatchImageSnapshot();
        });

        it('renders an inline image segment with backgroundFill aligned to the icon box', () => {
            expect(renderInlineImageSegmentSnapshot({ backgroundFill: '#d0e7ff' })).toMatchImageSnapshot();
        });

        it('clips the image to a circle when cornerRadius is set with no padding', () => {
            // No padding means the image fills the box, so the corner-radius clip rounds the image
            // itself — a half-box radius yields a circle.
            expect(
                renderInlineImageSegmentSnapshot({ cornerRadius: 12, verticalAlign: 'middle' })
            ).toMatchImageSnapshot();
        });

        it('warns and still paints the background box when the image url is empty', () => {
            // The warning is emitted only after the background paint, so it firing proves the box rendered.
            renderInlineImageSegmentSnapshot({ url: '', backgroundFill: '#d0e7ff' });
            expectWarningMessages([
                'AG Charts - Image segment has an empty url; rendering background only (24x24 box).',
            ]);
        });

        function renderSegmentsSnapshot(text: unknown[], imagesByUri: Record<string, Image>, x = 200, y = 120) {
            return renderSegments(new Text(), text, imagesByUri, { x, y }).image;
        }

        function renderSegments(
            node: Text,
            text: unknown[],
            imagesByUri: Record<string, Image>,
            {
                x = 200,
                y = 120,
                textAlign = SEGMENT_OPTIONS.textAlign,
                direction = 'ltr',
            }: { x?: number; y?: number; textAlign?: CanvasTextAlign; direction?: CanvasDirection } = {}
        ) {
            const ctx = canvasCtx.getRenderContext2D();
            ctx.fillStyle = 'white';
            ctx.fillRect(0, 0, canvasCtx.nodeCanvas.width ?? 800, canvasCtx.nodeCanvas.height ?? 600);

            Object.assign(node, { ...SEGMENT_OPTIONS, textBaseline: 'middle', textAlign, text, x, y });
            node.setScene({ ...makeImageLoaderScene(imagesByUri), isRtl: direction === 'rtl' });

            ctx.save();
            node.render({
                ctx,
                direction,
                width: canvasCtx.nodeCanvas.width,
                height: canvasCtx.nodeCanvas.height,
                devicePixelRatio: 1,
                logger: testLogger,
                debugNodes: {},
            });
            ctx.restore();
            return { node, image: extractImageData(canvasCtx) };
        }

        const BLOCK_A = 'https://example.com/blockA.png';
        const BLOCK_B = 'https://example.com/blockB.png';
        const INLINE = 'https://example.com/inline.png';

        describe('block position within the segments array', () => {
            it('renders a mid-line block:true image inline (text, block, text — block flag ignored) visually', () => {
                // A real block row would left-anchor the image; mid-line it must flow inline between
                // 'Before ' and ' after' on the same line instead.
                expect(
                    renderSegmentsSnapshot(
                        [
                            { text: 'Before ' },
                            { type: 'image', url: BLOCK_A, width: 24, height: 24, block: true, cornerRadius: 6 },
                            { text: ' after' },
                        ],
                        { [BLOCK_A]: blockImage }
                    )
                ).toMatchImageSnapshot();
            });

            it('starts a new block row after a newline-terminated text segment (header, block, body) visually', () => {
                // 'Header' is its own line above the block row; the block image sits below it with the
                // body column flowing to its right.
                expect(
                    renderSegmentsSnapshot(
                        [
                            { text: 'Header\n' },
                            { type: 'image', url: BLOCK_A, width: 40, height: 40, block: true, cornerRadius: 8 },
                            { text: 'Body' },
                        ],
                        { [BLOCK_A]: blockImage }
                    )
                ).toMatchImageSnapshot();
            });

            it('renders the leading/trailing block stack visually', () => {
                expect(
                    renderSegmentsSnapshot(
                        [
                            { type: 'image', url: BLOCK_A, width: 40, height: 40, block: true, cornerRadius: 8 },
                            { text: 'Alpha', fontWeight: 'bold' as const },
                            { text: '\nbeta\n' },
                            { type: 'image', url: BLOCK_B, width: 40, height: 40, block: true, cornerRadius: 8 },
                            { text: 'Gamma' },
                        ],
                        { [BLOCK_A]: blockImage, [BLOCK_B]: blockImage2 }
                    )
                ).toMatchImageSnapshot();
            });

            it('renders a trailing block image inline (no newline between the two blocks) visually', () => {
                expect(
                    renderSegmentsSnapshot(
                        [
                            { type: 'image', url: BLOCK_A, width: 40, height: 40, block: true, cornerRadius: 8 },
                            { text: 'Alpha ', fontWeight: 'bold' as const },
                            { text: 'beta' },
                            { type: 'image', url: BLOCK_B, width: 40, height: 40, block: true, cornerRadius: 8 },
                            { text: 'Gamma' },
                        ],
                        { [BLOCK_A]: blockImage, [BLOCK_B]: blockImage2 }
                    )
                ).toMatchImageSnapshot();
            });
        });

        describe('multiple block images', () => {
            it('renders three side-by-side block images visually', () => {
                expect(
                    renderSegmentsSnapshot(
                        [
                            { type: 'image', url: BLOCK_A, width: 32, height: 32, block: true },
                            { type: 'image', url: BLOCK_B, width: 32, height: 32, block: true },
                            { type: 'image', url: BLOCK_A, width: 32, height: 32, block: true },
                            { text: 'Three icons' },
                        ],
                        { [BLOCK_A]: blockImage, [BLOCK_B]: blockImage2 }
                    )
                ).toMatchImageSnapshot();
            });
        });

        describe('mixing block and inline images', () => {
            it('starts a block row after a newline-terminated inline row visually', () => {
                // First row is an inline image + text; the `\n` ends it, so the block image opens a
                // new row below with its own text column to the right.
                expect(
                    renderSegmentsSnapshot(
                        [
                            { type: 'image', url: INLINE, width: 20, height: 20, verticalAlign: 'middle' },
                            { text: 'top\n' },
                            { type: 'image', url: BLOCK_A, width: 40, height: 40, block: true, cornerRadius: 8 },
                            { text: 'bottom' },
                        ],
                        { [BLOCK_A]: blockImage, [INLINE]: inlineImage }
                    )
                ).toMatchImageSnapshot();
            });

            it('renders a block + inline image mix visually', () => {
                expect(
                    renderSegmentsSnapshot(
                        [
                            { type: 'image', url: BLOCK_A, width: 40, height: 40, block: true, cornerRadius: 8 },
                            { text: 'Name ' },
                            { type: 'image', url: INLINE, width: 20, height: 20, verticalAlign: 'middle' },
                            { text: ' tag\nsecond line' },
                        ],
                        { [BLOCK_A]: blockImage, [INLINE]: inlineImage }
                    )
                ).toMatchImageSnapshot();
            });
        });

        describe('block image verticalAlign', () => {
            it.each(['top', 'middle', 'bottom'] as const)(
                "renders a tall block image with verticalAlign='%s' beside a short text column",
                (verticalAlign) => {
                    expect(
                        renderSegmentsSnapshot(
                            [
                                { type: 'image', url: BLOCK_A, width: 36, height: 72, block: true, verticalAlign },
                                { text: 'Single line' },
                            ],
                            { [BLOCK_A]: blockImage }
                        )
                    ).toMatchImageSnapshot();
                }
            );
        });

        describe('multi-line text column', () => {
            it('renders a multi-line column beside a block image visually', () => {
                expect(
                    renderSegmentsSnapshot(
                        [
                            { type: 'image', url: BLOCK_A, width: 40, height: 40, block: true, cornerRadius: 8 },
                            { text: 'Title', fontWeight: 'bold' as const },
                            { text: '\nSubtitle\nDetail line' },
                        ],
                        { [BLOCK_A]: blockImage }
                    )
                ).toMatchImageSnapshot();
            });
        });

        describe('block image decorations', () => {
            it.each([
                ['padding', { padding: 8, backgroundFill: '#e0e0e0' }],
                ['rounded background', { padding: 4, backgroundFill: '#333', cornerRadius: 10 }],
            ] as const)('renders a block image with %s', (_name, extra) => {
                expect(
                    renderSegmentsSnapshot(
                        [
                            { type: 'image', url: BLOCK_A, width: 40, height: 40, block: true, ...extra },
                            { text: 'Decorated', fontWeight: 'bold' as const },
                        ],
                        { [BLOCK_A]: blockImage }
                    )
                ).toMatchImageSnapshot();
            });
        });

        describe('inline image segment styling (visual)', () => {
            it.each(['top', 'middle', 'bottom', 'baseline'] as const)(
                "positions a tall inline image with verticalAlign='%s' relative to the text",
                (verticalAlign) => {
                    expect(
                        renderInlineImageSegmentSnapshot({ width: 20, height: 44, verticalAlign })
                    ).toMatchImageSnapshot();
                }
            );

            it('renders an inline image with padding and a rounded background', () => {
                expect(
                    renderInlineImageSegmentSnapshot({
                        padding: 4,
                        backgroundFill: '#d0e7ff',
                        cornerRadius: 6,
                        verticalAlign: 'middle',
                    })
                ).toMatchImageSnapshot();
            });

            it('renders an image-only line sized to the image box', () => {
                expect(
                    renderSegmentsSnapshot([{ type: 'image', url: BLOCK_A, width: 40, height: 40, block: true }], {
                        [BLOCK_A]: blockImage,
                    })
                ).toMatchImageSnapshot();
            });
        });

        describe('per-segment text styling (visual)', () => {
            it.each(['top', 'middle', 'bottom'] as const)(
                "anchors a large text segment with verticalAlign='%s' beside normal text",
                (verticalAlign) => {
                    expect(
                        renderSegmentsSnapshot(
                            [
                                { text: 'Base ', fontSize: 14, fontFamily: 'Verdana' },
                                { text: 'BIG', fontSize: 30, fontFamily: 'Verdana', verticalAlign },
                                { text: ' tail', fontSize: 14, fontFamily: 'Verdana' },
                            ],
                            {}
                        )
                    ).toMatchImageSnapshot();
                }
            );

            it('renders an italic segment beside a normal segment', () => {
                expect(
                    renderSegmentsSnapshot(
                        [
                            { text: 'normal ', fontSize: 20, fontFamily: 'Verdana' },
                            { text: 'italic', fontSize: 20, fontFamily: 'Verdana', fontStyle: 'italic' },
                        ],
                        {}
                    )
                ).toMatchImageSnapshot();
            });

            it('widens the line gap when a segment declares a larger lineHeight', () => {
                expect(
                    renderSegmentsSnapshot(
                        [
                            { text: 'A', fontSize: 14, fontFamily: 'Verdana', lineHeight: 50 },
                            { text: '\nB', fontSize: 14, fontFamily: 'Verdana' },
                        ],
                        {}
                    )
                ).toMatchImageSnapshot();
            });
        });

        describe('segment line alignment', () => {
            const RAGGED = [
                { text: 'label 1 wide', fontSize: 22, fontFamily: 'Verdana' },
                { text: '\nlabel 2', fontSize: 8, fontFamily: 'Verdana' },
            ];

            function lineEdges(node: Text) {
                return getRichTextLines(node).map((child) => {
                    const { x, width } = child.getBBox();
                    return { left: x, centre: x + width / 2, right: x + width };
                });
            }

            it.each([
                ['left', 'left'],
                ['center', 'centre'],
                ['right', 'right'],
            ] as const)('aligns every line to textAlign=%s', (textAlign, edge) => {
                const { node, image } = renderSegments(new Text(), RAGGED, {}, { textAlign });

                const [first, second] = lineEdges(node);
                expect(second[edge]).toBeCloseTo(first[edge]);
                expect(image).toMatchImageSnapshot();
            });

            it('relays out the lines when the scene direction flips a start alignment', () => {
                const lineXs = (node: Text) => getRichTextLines(node).map((child) => child.x);
                const rightAligned = lineXs(renderSegments(new Text(), RAGGED, {}, { textAlign: 'right' }).node);
                const node = new Text();

                renderSegments(node, RAGGED, {}, { textAlign: 'start', direction: 'ltr' });
                const [ltrFirst, ltrSecond] = lineEdges(node);
                expect(ltrSecond.left).toBeCloseTo(ltrFirst.left);

                renderSegments(node, RAGGED, {}, { textAlign: 'start', direction: 'rtl' });
                expect(lineXs(node)).toEqual(rightAligned);
            });
        });
    });

    describe('text measurements', () => {
        // it('should measure text currently', () => {
        //     expect(
        //         CachedTextMeasurerPool.measureText('Hello world!', {
        //             font: { fontSize: 24, fontFamily: 'serif' },
        //             textBaseline: 'bottom',
        //             textAlign: 'start',
        //         })
        //     ).toMatchSnapshot();
        //     expect(
        //         CachedTextMeasurerPool.measureText('Hello world!', {
        //             font: { fontSize: 48, fontFamily: 'serif', fontWeight: 'bold' },
        //             textBaseline: 'middle',
        //             textAlign: 'center',
        //         })
        //     ).toMatchSnapshot();
        // });

        it('should measure text size currently', () => {
            const textMeasurerA = cachedTextMeasurer({ fontSize: 24, fontFamily: 'Verdana' });
            const textMeasurerB = cachedTextMeasurer({ fontSize: 48, fontFamily: 'Verdana', fontWeight: 'bold' });
            expect(textMeasurerA.measureText('Hello world!')).toMatchSnapshot();
            expect(textMeasurerB.measureText('Hello world!')).toMatchSnapshot();
        });

        it('measures plain text by the font lineHeight when no lineHeight option is given', () => {
            const font = { fontSize: 12, fontFamily: 'Verdana', lineHeight: 36 };
            expect(Text.measureBBox('A\nB', 0, 0, { font, textBaseline: 'top' }).height).toBe(72);
            expect(Text.measureBBox('A\nB', 0, 0, { font, lineHeight: 20, textBaseline: 'top' }).height).toBe(40);
        });

        describe('rich text', () => {
            const mockScene = setUpMockScene(canvasCtx);

            const inherited = (text: string) => [[{ text }], 36] as const;
            it.each([
                [...inherited('A'), 'top'],
                [...inherited('A\nB'), 'top'],
                [...inherited('A'), 'middle'],
                [...inherited('A\nB'), 'middle'],
                [[{ text: 'A' }, { text: '\n\n', lineHeight: 40 }], undefined, 'top'],
            ] as const)(
                'reports the measured bounds of %j with lineHeight %s at a %s baseline',
                (text, lineHeight, textBaseline) => {
                    const font = { fontSize: 12, fontFamily: 'Verdana', lineHeight };
                    const node = Object.assign(new Text(), font, { text: [...text], textBaseline });
                    node.setScene(mockScene);
                    const { y, height } = Text.measureBBox([...text], 0, 0, { font, textBaseline });
                    expect(node.getBBox()).toMatchObject({ y, height });
                }
            );

            it.each(['top', 'middle'] as const)(
                'fills its box to the measured rows at a %s baseline',
                (textBaseline) => {
                    const font = { fontSize: 12, fontFamily: 'Verdana', lineHeight: 36 };
                    const node = Object.assign(new Text(), font, {
                        text: [{ text: 'A' }],
                        textBaseline,
                        x: 100,
                        y: 100,
                    });
                    node.setScene(mockScene);
                    node.setBoxing({ fill: 'red', padding: 0 });
                    const ctx = canvasCtx.getRenderContext2D();
                    node.render({
                        ctx,
                        direction: 'ltr' as const,
                        width: canvasCtx.nodeCanvas.width,
                        height: canvasCtx.nodeCanvas.height,
                        devicePixelRatio: 1,
                        logger: testLogger,
                        debugNodes: {},
                    });
                    const { x, y, height } = node.getBBox();
                    for (const rowY of [y + 1, y + height - 1]) {
                        const [r, g, b] = ctx.getImageData(Math.ceil(x) + 1, Math.round(rowY), 1, 1).data;
                        expect([r, g, b]).toEqual([255, 0, 0]);
                    }
                }
            );
        });
    });

    // A number beside RTL text reorders to `5-` in either paragraph direction, so the marks are
    // driven by the text itself; only the paragraph direction is driven by the scene.
    describe('serialize', () => {
        it.each([
            ['plain string', 'Sales', 'Sales'],
            ['number', 42, '42'],
            [
                'rich text',
                [
                    { type: 'text', text: 'Sales ', ...SEGMENT_OPTIONS },
                    { type: 'text', text: 42, ...SEGMENT_OPTIONS },
                    { type: 'image', url: 'icon.svg', width: 8, height: 8, alt: '!' },
                ],
                'Sales 42!',
            ],
            ['undefined', undefined, undefined],
        ] as const)('serialises %s as its plain text', (_name, text, expected) => {
            const node = Object.assign(new Text(), BASE_OPTIONS, { text: text as any });
            expect(node.serialize().props).toMatchObject({ text: expected });
        });
    });

    describe('directional text runs', () => {
        const HEBREW = '\u05DE\u05DB\u05D9\u05E8\u05D5\u05EA';
        const marked = (text: string) => `${LtrEmbedding}${text}${PopDirectionalFormatting}`;

        const render = (text: string, sceneDirection: CanvasDirection, textAlign: CanvasTextAlign = 'start') => {
            const scene = { ...setUpMockScene(canvasCtx), isRtl: sceneDirection === 'rtl' };
            const node = Object.assign(new Text(), { ...BASE_OPTIONS, textAlign, text, x: 50, y: 50, fill: 'black' });
            node.setScene(scene);

            const ctx = canvasCtx.getRenderContext2D();
            // What HdpiCanvas.setDirection does for the chart - each text run opts out for itself.
            ctx.direction = sceneDirection;
            const drawn: string[] = [];
            const fillText = vi.spyOn(ctx, 'fillText').mockImplementation((line) => {
                drawn.push(line);
            });
            try {
                node.render({
                    ctx,
                    direction: sceneDirection,
                    width: canvasCtx.nodeCanvas.width,
                    height: canvasCtx.nodeCanvas.height,
                    devicePixelRatio: 1,
                    logger: testLogger,
                    debugNodes: {},
                });
            } finally {
                fillText.mockRestore();
            }
            return { drawn, direction: ctx.direction, textAlign: ctx.textAlign };
        };

        describe.each(['ltr', 'rtl'] as const)('in a %s scene', (sceneDirection) => {
            it('marks the numbers of a label carrying RTL text', () => {
                expect(render(`${HEBREW} -5`, sceneDirection).drawn).toEqual([`${HEBREW} ${marked('-5')}`]);
            });

            it('leaves a label carrying no RTL text unmarked', () => {
                expect(render('Sales -5', sceneDirection).drawn).toEqual(['Sales -5']);
            });
        });

        it('draws a label carrying no direction of its own left-to-right and unmodified', () => {
            const { drawn, direction } = render('-5', 'rtl');

            expect(direction).toBe('ltr');
            expect(drawn).toEqual(['-5']);
        });

        // An LTR scene never imposes a direction the line did not ask for, so the paragraph stays
        // left-to-right even where the line's own reading order is right-to-left.
        it('keeps an LTR scene left-to-right regardless of the label', () => {
            expect(render(`${HEBREW} -5`, 'ltr').direction).toBe('ltr');
            expect(render('-5', 'ltr').direction).toBe('ltr');
        });

        it('keeps RTL text right-to-left in an RTL scene', () => {
            expect(render(`${HEBREW} -5`, 'rtl').direction).toBe('rtl');
        });

        // The bounding box resolves start/end from the scene direction alone, so the context needs a
        // concrete side rather than one the overridden direction would reinterpret.
        it.each([
            ['start', 'right'],
            ['end', 'left'],
            ['center', 'center'],
        ] as const)('resolves textAlign %s to %s in an RTL scene', (textAlign, expected) => {
            expect(render('-5', 'rtl', textAlign).textAlign).toBe(expected);
        });
    });

    describe('measurePlainTextBBox', () => {
        it.each<[string, string, Partial<typeof BASE_OPTIONS>]>([
            ['one line', 'Testing testing', {}],
            ['several lines with natural height', ' Testing\ntesting  \n123 ', { lineHeight: undefined }],
            ['a set line height', 'Testing\ntesting', { lineHeight: 30 }],
            ['a centred middle baseline', 'Testing testing', { textAlign: 'center', textBaseline: 'middle' }],
            ['an end alphabetic baseline', 'Testing\ntesting', { textAlign: 'end', textBaseline: 'alphabetic' }],
            ['a right bottom baseline', 'Testing', { textAlign: 'right', textBaseline: 'bottom', fontSize: 9 }],
            ['empty text', '', {}],
        ])('measures %s as a detached node does', (_name, text, change) => {
            const props = { ...BASE_OPTIONS, ...change, fontWeight: 'bold' as const, x: 100, y: 60 };
            const node = new Text().setProperties({ ...props, text });

            expect(Text.measurePlainTextBBox(text, props.x, props.y, props)).toEqual(node.getBBox());
        });
    });

    describe('plain-text measurers', () => {
        const text = '  Testing\n testing  ';
        const props = { ...BASE_OPTIONS, textAlign: 'right' as const, fontWeight: 'bold' as const, x: 100, y: 60 };
        const drawn = () => new Text().setProperties({ ...props, text }).getBBox();

        it('measureBBox measures padded lines as a detached node draws them', () => {
            const { x, y, lineHeight, textAlign, textBaseline } = props;
            expect(Text.measureBBox(text, x, y, { font: props, lineHeight, textAlign, textBaseline })).toEqual(drawn());
        });

        it('measureLabelText measures padded lines as a detached node draws them', () => {
            const { width, height } = drawn();
            expect(measureLabelText(text, props)).toEqual({ width, height });
        });
    });

    describe('getTextMeasureBBox', () => {
        const mockScene = setUpMockScene(canvasCtx);

        // updateLabelNode derives its rotation pivot from getTextMeasureBBox each render, so that box
        // must be untransformed or a reused label node drifts frame over frame.
        it('is unaffected by the node rotation and rotation centre', () => {
            const node = Object.assign(new RotatableText(), {
                ...BASE_OPTIONS,
                text: 'Testing testing',
                x: 100,
                y: 60,
            });
            node.setScene(mockScene);

            const upright = node.getTextMeasureBBox();

            node.rotationCenterX = upright.x - 40;
            node.rotationCenterY = upright.y + 25;
            node.rotation = Math.PI / 2;

            const rotated = node.getTextMeasureBBox();

            expect(rotated.x).toBeCloseTo(upright.x);
            expect(rotated.y).toBeCloseTo(upright.y);
            expect(rotated.width).toBeCloseTo(upright.width);
            expect(rotated.height).toBeCloseTo(upright.height);
        });

        // Segments are laid out from a top-left origin, so the measured box only coincides with the
        // anchor under a `'top'` baseline. Reporting that box for every baseline makes the measure
        // baseline-blind, and a consumer that re-anchors from it - `axis.label.verticalAlign` - then
        // aligns against a box the glyphs are not in.
        it('tracks the textBaseline for a segmented label', () => {
            const measure = (textBaseline: CanvasTextBaseline) => {
                const node = Object.assign(new Text(), {
                    ...SEGMENT_OPTIONS,
                    textBaseline,
                    text: [
                        { text: 'Ag', fontSize: 24 },
                        { text: ' segments', fontSize: 12 },
                    ],
                    x: 100,
                    y: 60,
                });
                node.setScene(mockScene);
                return node.getTextMeasureBBox();
            };

            const top = measure('top');
            const middle = measure('middle');
            const bottom = measure('bottom');

            expect(top.height).toBeGreaterThan(0);
            expect(middle.height).toBeCloseTo(top.height);
            expect(bottom.height).toBeCloseTo(top.height);
            // The same glyphs slide along their own height as the baseline moves the anchor.
            expect(middle.y).toBeCloseTo(top.y - top.height / 2);
            expect(bottom.y).toBeCloseTo(top.y - top.height);
        });
    });
});
