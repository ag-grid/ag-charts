import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { NormalisedTextOrSegments } from '../options/normalised/normalisedCommonOptions';
import { Text, type TextBoxingProperties } from '../scene/shape/text';
import { areLineBoxesInSector, isBoxInSector } from '../scene/util/sector';
import { seedRandom } from '../test/random';
import { stubPath2D } from '../test/stubPath2D';
import { type OverflowStrategy, fontWithSize } from '../text/textWrapper';
import type { FontOptions } from '../types/text';
import { sectorLabelPlacer, sectorLabelRoom } from './sectorLabelFit';

vi.mock('../rendering/canvasUtil', async (importOriginal) =>
    (await import('../test/fixedWidthCanvas')).fixedWidthCanvasUtil(importOriginal)
);

beforeAll(stubPath2D);

const sector = (midAngle: number, halfSpan: number, innerRadius: number, outerRadius: number) => ({
    startAngle: midAngle - halfSpan,
    endAngle: midAngle + halfSpan,
    innerRadius,
    outerRadius,
});
const anchorAt = (radius: number, angle: number) => ({ x: radius * Math.cos(angle), y: radius * Math.sin(angle) });

interface HangCase {
    mid: number;
    halfSpan: number;
    inner: number;
    outer: number;
    radius: number;
    min?: number;
}

describe('sectorLabelRoom', () => {
    const s = sector(0, Math.PI / 6, 40, 160);
    const anchor = anchorAt(100, 0);

    it('admits a block the wedge does hold, since a bound that refused one would drop a fitting label', () => {
        const block = { width: 60, height: 28 };
        expect(isBoxInSector({ x: anchor.x - 30, y: anchor.y - 14, ...block }, s)).toBe(true);
        const room = sectorLabelRoom(anchor, s, 14);
        expect(room.capacityAt(14)).toBeGreaterThanOrEqual(block.width);
        expect(room.area).toBeGreaterThanOrEqual(block.width * block.height);
    });

    it('measures the wedge to its own arcs, leaving any clearance to the sector it is given', () => {
        // The one band 49.5 tall between radii 50 and 100 spans 50.25 to 99.75 along the bisector.
        expect(
            sectorLabelRoom(anchorAt(75, -Math.PI / 2), sector(-Math.PI / 2, Math.PI / 12, 50, 100), 49.5).area
        ).toBeGreaterThan(0);
    });

    it('holds fewer lines, and so less text, as the lines grow taller', () => {
        const room = sectorLabelRoom(anchor, s, 14);
        expect(room.capacityAt(28)).toBeLessThan(room.capacityAt(14));
    });
});

describe('sectorLabelPlacer', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    const NO_PADDING = { top: 0, right: 0, bottom: 0, left: 0 };
    const image = (size: number) => ({
        type: 'image' as const,
        url: 'https://example.com/logo.png',
        width: size,
        height: size,
    });
    const place = (
        text: NormalisedTextOrSegments,
        s: ReturnType<typeof sector>,
        anchor: { x: number; y: number },
        overflowStrategy: OverflowStrategy | undefined,
        minimumFontSize?: number
    ) =>
        sectorLabelPlacer(
            anchor,
            s,
            NO_PADDING,
            {},
            0,
            0
        )({
            text,
            policy: { overflowStrategy, minimumFontSize },
            font: { fontSize: 12, fontFamily: 'sans-serif' },
            boundByRegion: true,
        });

    describe.each<[string, OverflowStrategy | undefined]>([
        ['without an overflow strategy', undefined],
        ['with an ellipsis', 'ellipsis'],
    ])('%s', (_name, overflowStrategy) => {
        it.each<[string, NormalisedTextOrSegments]>([
            ['plain text', 'Alpha'],
            ['text segments', [{ text: 'Alpha' }, { text: 'Bravo' }]],
            ['an image only', [image(16)]],
            ['an image and text', [image(16), { text: 'Alpha' }]],
        ])('places %s whole and at full size in a roomy wedge', (_, text) => {
            const content = Array.isArray(text) ? text.map((segment) => expect.objectContaining(segment)) : text;
            const wedge = sector(Math.PI / 2, Math.PI / 3, 0, 300);
            const placed = place(text, wedge, anchorAt(150, Math.PI / 2), overflowStrategy, 6);
            expect(placed).toEqual({
                text: content,
                x: expect.any(Number),
                y: expect.any(Number),
                fontSize: undefined,
            });
        });

        it.each([undefined, 6])(
            'keeps an image-only label on its anchor in a wedge only just deep enough (minimumFontSize %s)',
            (minimumFontSize) => {
                const anchor = anchorAt(122, Math.PI / 3);
                const wedge = sector(Math.PI / 3, Math.PI / 8, 100, 144);
                const placed = place([image(16)], wedge, anchor, overflowStrategy, minimumFontSize);
                expect(placed?.text).toEqual([expect.objectContaining(image(16))]);
                expect(placed?.x).toBeCloseTo(anchor.x);
                expect(placed?.y).toBeCloseTo(anchor.y);
            }
        );
    });

    // The wedge narrows towards its tip, so a label there would find room further out: a position the user
    // configured is kept instead, and the label wraps, truncates or overruns the wedge where it is.
    describe.each<[string, OverflowStrategy | undefined]>([
        ['without an overflow strategy', undefined],
        ['with an ellipsis', 'ellipsis'],
    ])('a label its anchor cannot hold, %s', (_name, overflowStrategy) => {
        const wedge = sector(-Math.PI / 2, 0.08, 0, 300);
        const anchor = anchorAt(100, -Math.PI / 2);

        it.each([
            ['a single word', '$3K'],
            ['words it could wrap', 'Alpha Bravo'],
        ])('keeps %s centred on the anchor', (_, text) => {
            const placed = place(text, wedge, anchor, overflowStrategy);
            if (placed == null) return;
            expect(placed.x).toBeCloseTo(anchor.x);
            expect(placed.y).toBeCloseTo(anchor.y);
        });
    });

    describe('an image-only label the wedge cannot hold', () => {
        const wedge = sector(Math.PI / 2, Math.PI / 16, 100, 120);
        const anchor = anchorAt(110, Math.PI / 2);

        it('is placed nowhere when it truncates', () => {
            expect(place([image(40)], wedge, anchor, 'ellipsis')).toBeUndefined();
        });

        it('overflows the wedge whole when it does not truncate, like text', () => {
            const placed = place([image(40)], wedge, anchor, undefined);
            expect(placed?.text).toEqual([expect.objectContaining(image(40))]);
            const box = { x: placed!.x - 20, y: placed!.y - 20, width: 40, height: 40 };
            expect(isBoxInSector(box, wedge)).toBe(false);
        });
    });

    describe('layout passes', () => {
        it('lays out a label its anchor holds once, and keeps it there whole', () => {
            const layouts = vi.spyOn(Text.prototype, 'getLineBoxes');
            const anchor = anchorAt(150, Math.PI / 2);
            const placed = place('Alpha', sector(Math.PI / 2, Math.PI / 3, 0, 300), anchor, undefined);
            expect(placed).toEqual({ text: 'Alpha', x: anchor.x, y: anchor.y, fontSize: undefined });
            expect(layouts).toHaveBeenCalledTimes(1);
        });

        it.each([
            { text: 'Alpha', mid: Math.PI / 2, halfSpan: Math.PI / 3, inner: 0, outer: 300, radius: 150, pad: 0 },
            { text: 'Alpha', mid: Math.PI / 2, halfSpan: Math.PI / 3, inner: 0, outer: 300, radius: 150, pad: 6 },
            { text: 'Alpha Bravo', mid: 0.4, halfSpan: 0.5, inner: 60, outer: 200, radius: 130, pad: 2 },
            { text: 'Revenue', mid: -2.1, halfSpan: 0.35, inner: 80, outer: 260, radius: 200, pad: 4 },
            { text: 'Delta', mid: 2.8, halfSpan: 0.25, inner: 100, outer: 300, radius: 200, pad: 0 },
        ])(
            'keeps $text on its anchor exactly where the full fit places it (padding $pad)',
            ({ text, mid, halfSpan, inner, outer, radius, pad }) => {
                const layouts = vi.spyOn(Text.prototype, 'getLineBoxes');
                const padding = { top: pad, right: pad, bottom: pad, left: pad };
                const fitWith = (maxWidth?: number) =>
                    sectorLabelPlacer(
                        anchorAt(radius, mid),
                        sector(mid, halfSpan, inner, outer),
                        padding,
                        {},
                        0,
                        0
                    )({ text, policy: { maxWidth }, font: { fontSize: 12, fontFamily: 'sans-serif' } });
                const onAnchor = fitWith();
                expect(layouts).toHaveBeenCalledTimes(1);
                // A width bound turns the anchor shortcut off without bounding a line the wedge holds.
                expect(fitWith(Infinity)).toEqual(onAnchor);
            }
        );
    });

    describe('a label whose box meets the outer rim', () => {
        const font = { fontSize: 12, fontFamily: 'sans-serif' };
        // Lays the label out as the series' own node draws it, for the visibility gate.
        const drawnBoxes = (text: NormalisedTextOrSegments, x: number, y: number) => {
            const node = new Text();
            node.setAlign({ textAlign: 'center', textBaseline: 'middle' });
            node.setBoxing({});
            node.text = text;
            node.x = x;
            node.y = y;
            node.setFont(font);
            return node.getLineBoxes();
        };
        // The radius `steps` representable doubles away from a positive `radius`.
        const ulpsFrom = (radius: number, steps: number) => {
            const bits = new BigInt64Array(new Float64Array([radius]).buffer);
            bits[0] += BigInt(steps);
            return new Float64Array(bits.buffer)[0];
        };

        it.each([0, 4])('stays by its anchor, shown wherever the anchor holds it, to the ulp (padding %s)', (pad) => {
            const padding = { top: pad, right: pad, bottom: pad, left: pad };
            let heldOnRim = 0;
            for (let i = 0; i < 24; i += 1) {
                const mid = (i * Math.PI) / 12;
                const anchor = anchorAt(100, mid);
                const [box] = drawnBoxes('Alpha', anchor.x, anchor.y);
                const x0 = box.x - pad;
                const y0 = box.y - pad;
                const x1 = x0 + (box.width + 2 * pad);
                const y1 = y0 + (box.height + 2 * pad);
                const rim = Math.max(
                    ...[x0, x1].flatMap((x) => [y0, y1].map((y) => Math.sqrt(Math.pow(x, 2) + Math.pow(y, 2))))
                );
                for (let step = -2; step <= 2; step += 1) {
                    const wedge = sector(mid, 1.2, 0, ulpsFrom(rim, step));
                    const placed = sectorLabelPlacer(
                        anchor,
                        wedge,
                        padding,
                        {},
                        0,
                        0
                    )({ text: 'Alpha', policy: {}, font });
                    // A block poking past the rim is nudged back inside it by no more than half its height.
                    expect(placed!.x).toBe(anchor.x);
                    expect(Math.abs(placed!.y - anchor.y)).toBeLessThanOrEqual(box.height / 2);
                    const shown = areLineBoxesInSector(drawnBoxes(placed!.text, placed!.x, placed!.y), wedge);
                    if (step === 0 && shown) heldOnRim += 1;
                }
            }
            expect(heldOnRim).toBeGreaterThan(0);
        });
    });

    const hangText = 'Category 123 label';
    const hangFont = { fontSize: 12, fontFamily: 'sans-serif' };
    const placeHanging = ({ mid, halfSpan, inner, outer, radius, min }: HangCase, drawnAsFitted: boolean) =>
        sectorLabelPlacer(
            anchorAt(radius, mid),
            sector(mid, halfSpan, inner, outer),
            NO_PADDING,
            {},
            0,
            0,
            drawnAsFitted
        )({ text: hangText, policy: { minimumFontSize: min }, font: hangFont });

    // Wedges too thin for a line of the label anywhere, so the gate hides it on its anchor in its own style.
    const linelessWedges: HangCase[] = [
        { mid: 0, halfSpan: 0.005, inner: 0, outer: 250, radius: 125 },
        { mid: 1, halfSpan: 0.005, inner: 0, outer: 250, radius: 125 },
        { mid: 2.6, halfSpan: 0.01, inner: 125, outer: 250, radius: 187.5 },
        { mid: 0.3, halfSpan: 0.01, inner: 0, outer: 250, radius: 125, min: 8 },
    ];
    const onAnchor = (c: HangCase) => ({ text: hangText, ...anchorAt(c.radius, c.mid), fontSize: undefined });

    it.each(linelessWedges)(
        'places nothing, without laying it out, for a label drawn as fitted that the wedge at mid $mid holds no line of',
        (c) => {
            const node = new Text();
            node.setAlign({ textAlign: 'center', textBaseline: 'middle' });
            node.setBoxing({});
            node.text = hangText;
            const anchor = anchorAt(c.radius, c.mid);
            node.x = anchor.x;
            node.y = anchor.y;
            node.setFont(hangFont);
            expect(areLineBoxesInSector(node.getLineBoxes(), sector(c.mid, c.halfSpan, c.inner, c.outer))).toBe(false);

            const layouts = vi.spyOn(Text.prototype, 'getLineBoxes');
            expect(placeHanging(c, true)).toBeUndefined();
            expect(layouts).not.toHaveBeenCalled();
        }
    );

    // A state-dependent style can draw the label smaller than it is fitted, so it is left whole for the gate to judge.
    it.each(linelessWedges)('leaves a label a state may restyle whole on its anchor at mid $mid', (c) => {
        expect(placeHanging(c, false)).toEqual(onAnchor(c));
    });

    // A wedge near vertical holds a line further out, but not on the anchor, so the label is left there whole.
    it.each(
        [
            { mid: 1.55, halfSpan: 0.005, inner: 0, outer: 250, radius: 125 },
            { mid: -1.5708, halfSpan: 0.02, inner: 0, outer: 250, radius: 125 },
        ].flatMap((c) => [true, false].map((drawnAsFitted) => ({ ...c, drawnAsFitted })))
    )('leaves a label its anchor cannot hold whole on the anchor at mid $mid (drawn as fitted $drawnAsFitted)', (c) => {
        expect(placeHanging(c, c.drawnAsFitted)).toEqual(onAnchor(c));
    });

    describe('rich text in a wedge too thin for any of its lines', () => {
        const placeRich = (c: HangCase, text: NormalisedTextOrSegments, drawnAsFitted = true) =>
            sectorLabelPlacer(
                anchorAt(c.radius, c.mid),
                sector(c.mid, c.halfSpan, c.inner, c.outer),
                NO_PADDING,
                {},
                0,
                0,
                drawnAsFitted
            )({ text, policy: { minimumFontSize: c.min }, font: hangFont, boundByRegion: true });
        const mixed = [
            { text: 'Category ' },
            { text: '123', fontSize: 9, fontWeight: 'bold' as const },
            { text: ' label' },
        ];

        it.each(linelessWedges)('places nothing, without laying it out, at mid $mid', (c) => {
            expect(placeRich(c, mixed, false)).toBeDefined();
            const layouts = vi.spyOn(Text.prototype, 'getLineBoxes');
            expect(placeRich(c, mixed)).toBeUndefined();
            expect(layouts).not.toHaveBeenCalled();
        });

        // The mocked canvas draws every font on a 20px line, so a segment's own `lineHeight` makes the short line.
        it.each(linelessWedges)('fits in full where one segment draws a line short enough, at mid $mid', (c) => {
            const short = [...mixed, { text: ' tiny', lineHeight: 0.5 }];
            const layouts = vi.spyOn(Text.prototype, 'getLineBoxes');
            expect(placeRich(c, short)).toEqual(placeRich(c, short, false));
            expect(layouts).toHaveBeenCalled();
        });

        it.each(linelessWedges)('fits in full where it holds an image, at mid $mid', (c) => {
            const withImage = [...mixed, image(1)];
            const layouts = vi.spyOn(Text.prototype, 'getLineBoxes');
            expect(placeRich(c, withImage)).toEqual(placeRich(c, withImage, false));
            expect(layouts).toHaveBeenCalled();
        });
    });

    // The fast path only drops placements the gate hides, so every label drawn is the one the full fit draws.
    it('shows every label the full fit shows, placed the same, across random wedges and rich text', () => {
        const random = seedRandom(18765);
        const pick = <T>(values: readonly T[]) => values[Math.floor(random() * values.length)];
        const words = ['Alpha', 'Bravo 12', ' ', 'x', 'Category 123 label', 'One\nTwo', ''];
        const segment = () => ({
            text: pick(words),
            ...(random() < 0.4 && { fontSize: pick([4, 8, 12, 18]) }),
            ...(random() < 0.4 && { lineHeight: pick([0.5, 2, 6, 14, 30]) }),
            ...(random() < 0.3 && { fontWeight: 'bold' as const }),
            ...(random() < 0.2 && { minimumFontSize: pick([2, 6]) }),
        });
        const drawnBoxes = (
            placed: { text: NormalisedTextOrSegments; x: number; y: number; fontSize?: number },
            font: FontOptions,
            boxing: TextBoxingProperties
        ) => {
            const node = new Text();
            node.setAlign({ textAlign: 'center', textBaseline: 'middle' });
            node.setBoxing(boxing);
            node.text = placed.text;
            node.x = placed.x;
            node.y = placed.y;
            node.setFont(fontWithSize(font, placed.fontSize));
            return node.getDrawnBoxes();
        };
        let fastPath = 0;
        let hiddenByGate = 0;
        for (let i = 0; i < 1500; i += 1) {
            const mid = random() * 2 * Math.PI;
            const halfSpan = random() < 0.8 ? 0.0005 + random() * 0.03 : random() * 0.4;
            const outer = 60 + random() * 260;
            const inner = random() < 0.5 ? 0 : outer * random() * 0.9;
            const wedge = sector(mid, halfSpan, inner, outer);
            const anchor = anchorAt(inner + (outer - inner) * (0.2 + random() * 0.7), mid);
            const text: NormalisedTextOrSegments =
                random() < 0.15 ? pick(words) : Array.from({ length: 1 + Math.floor(random() * 3) }, segment);
            const font: FontOptions = {
                fontSize: pick([6, 12, 16]),
                fontFamily: 'sans-serif',
                ...(random() < 0.3 && { lineHeight: pick([3, 12, 24]) }),
            };
            const pad = random() < 0.5 ? 0 : pick([-6, -2, 3]);
            const extent = Math.max(0, pad);
            const padding = { top: extent, right: extent, bottom: extent, left: extent };
            const boxing: TextBoxingProperties = random() < 0.4 ? { fill: 'red', padding: pad } : {};
            const fit = {
                text,
                policy: {
                    overflowStrategy: pick([undefined, 'ellipsis', 'hide'] as const),
                    wrapping: pick([undefined, 'never', 'always', 'on-space'] as const),
                    minimumFontSize: pick([undefined, undefined, 4, 8]),
                },
                font,
                boundByRegion: true,
            };
            const placeDrawn = (drawnAsFitted: boolean) =>
                sectorLabelPlacer(anchor, wedge, padding, boxing, 0, 0, drawnAsFitted)(fit);
            const layouts = vi.spyOn(Text.prototype, 'getDrawnBoxes');
            const fast = placeDrawn(true);
            const fastLayouts = layouts.mock.calls.length;
            const full = placeDrawn(false);
            const rich = Array.isArray(text);
            if (rich && fastLayouts === 0 && layouts.mock.calls.length > 0) fastPath += 1;
            layouts.mockRestore();
            if (fast == null && full != null) {
                if (rich) hiddenByGate += 1;
                expect(areLineBoxesInSector(drawnBoxes(full, font, boxing), wedge)).toBe(false);
            } else {
                expect(fast).toEqual(full);
            }
        }
        expect(fastPath).toBeGreaterThan(100);
        expect(hiddenByGate).toBeGreaterThan(100);
    });

    // Synchronous, so no suspended async frame keeps the placed text alive across the await below.
    function placeTracked(refs: WeakRef<object>[]) {
        const text = [{ text: 'Alpha Bravo Charlie' }, image(16)];
        refs.push(new WeakRef(text));
        const placed = sectorLabelPlacer(
            anchorAt(100, Math.PI / 2),
            sector(Math.PI / 2, Math.PI / 8, 0, 200),
            NO_PADDING,
            {},
            0,
            0
        )({ text, policy: {}, font: { fontSize: 12, fontFamily: 'sans-serif' } });
        if (typeof placed?.text === 'object') refs.push(new WeakRef(placed.text));
        return refs.length;
    }

    it('keeps no reference to the label it placed once it returns', async () => {
        const { gc } = globalThis;
        if (gc == null) throw new Error('Run with --expose-gc');
        const refs: WeakRef<object>[] = [];
        expect(placeTracked(refs)).toBe(2);
        // A WeakRef keeps its target alive until the job that created it ends.
        await new Promise((resolve) => setTimeout(resolve, 0));
        gc();
        expect(refs.filter((ref) => ref.deref() != null)).toHaveLength(0);
    });
});
