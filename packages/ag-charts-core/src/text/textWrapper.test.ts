import { afterEach, vi } from 'vitest';

import type { ContentSegment, ImageSegment, TextSegment, TextWrap } from 'ag-charts-types';

import { isArray } from '../data/typeGuards';
import type { FitRegion } from '../geometry/fitRegion';
import type { NormalisedTextOrSegments } from '../options/normalised/normalisedCommonOptions';
import { cachedTextMeasurer, measureTextSegments } from '../rendering/textMeasurer';
import { seedMulberryRandom } from '../test/random';
import type { ITextMeasurer, MeasuredSegment } from '../types/text';
import { EllipsisChar, appendEllipsis } from './textUtil';
import type { FontOptions } from './textUtil';
import {
    type LabelFit,
    clipLines,
    fitLabelText,
    fitLabelTextToRegion,
    keptCharacters,
    truncateLine,
    wrapLines,
    wrapTextSegments,
} from './textWrapper';

describe('keptCharacters', () => {
    it('counts neither the ellipsis, a zero-width space nor any whitespace', () => {
        expect(keptCharacters(`A\t\u00a0B\u3000\ufeff${EllipsisChar}\u200b\u2028C\u200a `)).toBe(3);
    });
});

// Mock only the canvas leaf so the real cachedTextMeasurer, measureTextSegments and wrapTextSegments run
// against deterministic metrics: every grapheme cluster is CHAR_WIDTH px wide, every line LINE_HEIGHT px tall.
const { CHAR_WIDTH, LINE_HEIGHT, canvasMetrics } = vi.hoisted(() => ({
    CHAR_WIDTH: 10,
    LINE_HEIGHT: 20,
    // Pixels a string gains (negative: loses) at each join between its characters, as kerning and shaping do.
    canvasMetrics: { join: 0, ellipsisExtra: 0 },
}));

vi.mock('../rendering/canvasUtil', () => ({
    // jsdom has no canvas, so cachedTextMeasurer's real createCanvasContext throws. This stand-in only needs
    // a writable `font` and a measureText returning fixed metrics.
    createCanvasContext: () => ({
        font: '',
        measureText: (text: string) => ({
            width:
                joinedWidth(text, CHAR_WIDTH, canvasMetrics.join) +
                text.split('\u2026').length * canvasMetrics.ellipsisExtra -
                canvasMetrics.ellipsisExtra,
            fontBoundingBoxAscent: 16,
            fontBoundingBoxDescent: 4,
            emHeightAscent: 16,
            emHeightDescent: 4,
        }),
    }),
}));

// Sums the input length of every graphemeSegments call so a test can prove the row loop segments once,
// not once per wrapped row. The passthrough leaves segmentation behaviour unchanged.
const segmentedChars = vi.hoisted(() => ({ total: 0 }));
vi.mock('./textUtil', async (importActual) => {
    const actual = await importActual<typeof import('./textUtil')>();
    return {
        ...actual,
        graphemeSegments: (text: string) => {
            segmentedChars.total += text.length;
            return actual.graphemeSegments(text);
        },
    };
});

// Zero-width spaces, joiners and word joiners draw nothing; every other codepoint counts as one character.
function joinedWidth(text: string, charWidth: number, join: number) {
    const length = [...text.replaceAll(/[\u200B\u2060\u200D]/g, '')].length;
    return length * charWidth + Math.max(length - 1, 0) * join;
}

// Fixed-width mock: each grapheme cluster costs `charWidth` pixels, plus `join` between adjacent ones.
// Uses codepoint count ([...text]) so surrogate pairs count as 1 unit.
function createMockMeasurer(charWidth = 10, join = 0): ITextMeasurer {
    const width = (text: string) => joinedWidth(text, charWidth, join);
    return {
        textWidth: width,
        measureText(text: string) {
            return { width: width(text), height: 20, ascent: 16, descent: 4 };
        },
        measureLines(text: string | string[]) {
            const lines = typeof text === 'string' ? text.split(/\r?\n/) : text;
            const lineMetrics = lines.map((line) => ({
                text: line,
                width: width(line),
                height: 20,
                ascent: 16,
                descent: 4,
            }));
            return {
                width: Math.max(...lineMetrics.map((l) => l.width)),
                height: lineMetrics.length * 20,
                lineMetrics,
            };
        },
        baselineDistance() {
            return 0;
        },
        lineHeight() {
            return 20;
        },
    };
}

// Used by the truncateLine/clipLines suites (which take an explicit measurer) and the wrapLines
// width assertions. Identical metrics to the mocked canvas, so it agrees with the real measurer.
const mockMeasurer = createMockMeasurer(10);

function codePoint(char: string) {
    return `U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`;
}

// Helper: returns true if the string contains any lone UTF-16 surrogates.
function hasLoneSurrogates(str: string): boolean {
    let i = 0;
    while (i < str.length) {
        const code = str.charCodeAt(i);
        if (code >= 0xd800 && code <= 0xdbff) {
            // High surrogate — must be followed by a low surrogate
            const next = str.charCodeAt(i + 1);
            if (next < 0xdc00 || next > 0xdfff) return true;
            i += 2; // skip the pair
        } else if (code >= 0xdc00 && code <= 0xdfff) {
            // Lone low surrogate
            return true;
        } else {
            i += 1;
        }
    }
    return false;
}

// True when a combining mark (U+0300–U+036F) has been separated from its base character.
function hasOrphanedCombiningMark(str: string): boolean {
    for (let i = 0; i < str.length; i++) {
        const code = str.charCodeAt(i);
        if (code >= 0x0300 && code <= 0x036f) {
            if (i === 0) return true;
            // Check if preceding char is also a combining mark (stacked orphans)
            const prev = str.charCodeAt(i - 1);
            if (prev >= 0x0300 && prev <= 0x036f) return true;
        }
    }
    return false;
}

const E = EllipsisChar; // shorthand for assertions
// One grapheme the mock measures at 9 characters wide, so it cannot fit beside an ellipsis.
const WIDE_GRAPHEME = 'e' + '\u0301'.repeat(8);

// Words of 1-8 lowercase letters joined by single spaces, to probe fits at many break positions.
function generateWords(random: () => number) {
    const words: string[] = [];
    const count = 1 + Math.floor(random() * 4);
    for (let w = 0; w < count; w++) {
        const length = 1 + Math.floor(random() * 8);
        words.push(Array.from({ length }, () => String.fromCodePoint(97 + Math.floor(random() * 26))).join(''));
    }
    return words.join(' ');
}

// Brute-force oracle: the text when it fits as drawn, else the longest prefix whose drawn ellipsised form fits.
function longestFittingPrefix(text: string, measurer: ITextMeasurer, maxWidth: number, force: boolean) {
    if (!force && measurer.textWidth(text) <= maxWidth) return text;
    const chars = [...text];
    for (let n = chars.length; n > 0; n--) {
        const candidate = appendEllipsis(chars.slice(0, n).join('').trimEnd());
        if (measurer.textWidth(candidate) <= maxWidth) return candidate;
    }
    return E;
}
const ZWJ = '\u200D'; // zero-width joiner

describe('truncateLine', () => {
    const measurer = createMockMeasurer(10);

    describe('ASCII regression', () => {
        it('should return text unchanged when it fits within maxWidth', () => {
            expect(truncateLine('Hello', measurer, 100)).toBe('Hello');
        });

        it('should add ellipsis when text exceeds maxWidth', () => {
            // 'Hello World' = 11 graphemes = 110px, maxWidth = 80px
            const result = truncateLine('Hello World', measurer, 80);
            expect(result.endsWith(E)).toBe(true);
            expect(result.length).toBeLessThan('Hello World'.length);
        });

        it('should handle empty string', () => {
            expect(truncateLine('', measurer, 100)).toBe('');
        });
    });

    describe('ellipsisForce', () => {
        it('should append ellipsis when text fits and there is room', () => {
            // 'Hello' = 50px, ellipsis = 10px, maxWidth = 60px → fits with ellipsis
            expect(truncateLine('Hello', measurer, 60, true)).toBe(`Hello${E}`);
        });

        it('should truncate + ellipsis when text fits but no room for ellipsis', () => {
            // 'Hello' = 50px, ellipsis = 10px, maxWidth = 50px → no room for ellipsis
            const result = truncateLine('Hello', measurer, 50, true);
            expect(result.endsWith(E)).toBe(true);
            expect(result.length).toBeLessThan('Hello'.length + 1);
        });
    });

    describe('edge cases', () => {
        it('should return ellipsis for a single character exceeding maxWidth', () => {
            // 'X' = 10px, maxWidth = 5px → can't fit, returns ellipsis
            const result = truncateLine('X', measurer, 5);
            expect(result).toBe(E);
        });

        it('should trim trailing whitespace during truncation', () => {
            // 'Hello World' = 110px, maxWidth = 70px → fits 'Hello W' but trims to 'Hello'
            const result = truncateLine('Hello World', measurer, 70);
            expect(result).toBe(`Hello${E}`);
            expect(result).not.toContain(' ');
        });

        it('should return ellipsis when maxWidth is 0', () => {
            expect(truncateLine('Hello', measurer, 0)).toBe(E);
        });
    });

    describe('surrogate pair safety', () => {
        it('should not split emoji surrogate pairs when truncating', () => {
            const result = truncateLine('Hello 😀😀😀 World', measurer, 100);
            expect(hasLoneSurrogates(result)).toBe(false);
        });

        it('should not produce lone surrogates with very narrow maxWidth', () => {
            const result = truncateLine('😀😀😀', measurer, 25);
            expect(hasLoneSurrogates(result)).toBe(false);
        });

        it('should handle string of only emoji', () => {
            const result = truncateLine('😀😀😀😀😀', measurer, 35);
            expect(hasLoneSurrogates(result)).toBe(false);
            expect(result.endsWith(E)).toBe(true);
        });

        it('should handle flag emoji (multi-codepoint)', () => {
            const result = truncateLine('🇺🇸🇬🇧🇫🇷', measurer, 35);
            expect(hasLoneSurrogates(result)).toBe(false);
        });
    });

    describe('combining marks', () => {
        it('should not orphan combining marks when truncating', () => {
            const eAcute = 'e\u0301';
            const text = eAcute.repeat(5);
            const result = truncateLine(text, measurer, 35);
            expect(hasOrphanedCombiningMark(result)).toBe(false);
        });
    });

    describe('Arabic text', () => {
        it('should truncate Arabic text at grapheme boundaries', () => {
            const text = 'مرحبا بالعالم';
            const result = truncateLine(text, measurer, 80);
            expect(hasLoneSurrogates(result)).toBe(false);
            expect(result.endsWith(E)).toBe(true);
        });

        it('should add ZWJ before ellipsis when truncating Arabic mid-word to preserve letter form', () => {
            // 'مرحبا' = 5 chars = 50px, truncate at 40px → cuts mid-word
            // Last Arabic letter before ellipsis should be followed by ZWJ to keep medial form
            const result = truncateLine('مرحبا', measurer, 40);
            expect(result.endsWith(E)).toBe(true);
            const beforeEllipsis = result.slice(0, -E.length);
            expect(beforeEllipsis.endsWith(ZWJ)).toBe(true);
        });

        it('should not add ZWJ when truncating non-Arabic text', () => {
            const result = truncateLine('Hello World', measurer, 80);
            expect(result).not.toContain(ZWJ);
        });

        it('should not add ZWJ when Arabic text fits without truncation', () => {
            const result = truncateLine('مرحبا', measurer, 200);
            expect(result).not.toContain(ZWJ);
        });

        it('should not add ZWJ when last Arabic char is right-join-only (e.g. Alef, Dal, Ra)', () => {
            // Right-join-only letters have identical final and isolated forms, so no ZWJ is needed.
            const result = truncateLine('ادرس', measurer, 30);
            expect(result.endsWith(E)).toBe(true);
            const beforeEllipsis = result.slice(0, -E.length);
            expect(beforeEllipsis.endsWith(ZWJ)).toBe(false);
        });
    });

    describe('ZWJ sequences', () => {
        it('should not split ZWJ emoji sequences', () => {
            const family = '👨\u200D👩\u200D👧\u200D👦';
            const text = `A ${family} B`;
            const result = truncateLine(text, measurer, 35);
            expect(hasLoneSurrogates(result)).toBe(false);
        });
    });
    describe('fits the string as drawn, not the sum of its characters', () => {
        // Kerning draws 'Hello' at 42px though its characters sum to 50px; shaping can draw it at 58px.
        const kerned = createMockMeasurer(10, -2);
        const spread = createMockMeasurer(10, 2);

        it('keeps text whose drawn width fits although its characters sum wider', () => {
            expect(truncateLine('Hello', kerned, 45)).toBe('Hello');
        });

        it('keeps a forced ellipsis whose drawn width fits although its characters sum wider', () => {
            expect(truncateLine('Hello', kerned, 52, true)).toBe(`Hello${E}`);
        });

        it('keeps every character the drawn width has room for', () => {
            // 'abcdefg…' draws at 59px, where the character sum stops at six characters.
            expect(truncateLine('abcdefghij', createMockMeasurer(10, -3), 60)).toBe(`abcdefg${E}`);
        });

        it('bounds measurements logarithmically however far the character sum misses the drawn width', () => {
            // Each extra 'a' draws 5px but sums 10px, so the sum guesses about half the fitting prefix.
            const halved = createMockMeasurer(10, -5);
            const text = 'a'.repeat(200);
            const expected = longestFittingPrefix(text, halved, 600, false);
            const textWidth = vi.spyOn(halved, 'textWidth');
            expect(truncateLine(text, halved, 600)).toBe(expected);
            expect(textWidth.mock.calls.filter(([measured]) => measured.length > 1).length).toBeLessThan(20);
        });

        it('truncates text whose characters sum within the width but whose drawn width does not', () => {
            expect(truncateLine('Hello', spread, 52)).toBe(`Hel${E}`);
        });

        it('returns the longest prefix whose drawn width fits, for generated text and widths', () => {
            const random = seedMulberryRandom(18631);
            for (const join of [-3, -1, 1, 3]) {
                const joined = createMockMeasurer(10, join);
                for (let n = 0; n < 200; n++) {
                    const words = generateWords(random);
                    const maxWidth = Math.floor(random() * 120);
                    const force = random() < 0.5;
                    const result = truncateLine(words, joined, maxWidth, force);
                    expect(result, `${JSON.stringify(words)} in ${maxWidth}px, join ${join}`).toBe(
                        longestFittingPrefix(words, joined, maxWidth, force)
                    );
                }
            }
        });
    });
});

describe('wrapLines', () => {
    // With the mock measurer, each grapheme = 10px, lineHeight = 20px.
    const font = { fontSize: 12 };

    describe('textWrap: never', () => {
        it('should return single line unchanged when it fits', () => {
            // 'Hello' = 50px, maxWidth = 100px
            expect(wrapLines('Hello', { font, maxWidth: 100, textWrap: 'never' })).toEqual(['Hello']);
        });

        it('should truncate single line that does not fit', () => {
            // 'Hello World' = 110px, maxWidth = 80px
            const result = wrapLines('Hello World', { font, maxWidth: 80, textWrap: 'never' });
            expect(result).toHaveLength(1);
            expect(result[0].endsWith(E)).toBe(true);
        });

        it('should independently truncate each line of multi-line input', () => {
            const result = wrapLines('Hello World\nFoo Bar Baz', { font, maxWidth: 80, textWrap: 'never' });
            expect(result).toHaveLength(2);
            expect(result[0].endsWith(E)).toBe(true);
            expect(result[1].endsWith(E)).toBe(true);
        });

        it('should return empty array for empty input', () => {
            expect(wrapLines('', { font, maxWidth: 100, textWrap: 'never' })).toEqual([]);
        });
    });

    describe('textWrap: on-space (default)', () => {
        it('clips to maxHeight by an explicit lineHeight rather than the measured one', () => {
            // Three 10px lines fit 35px; three measured 20px lines would not.
            const result = wrapLines('Ab Cd Ef', { font, maxWidth: 30, maxHeight: 35, lineHeight: 10 });
            expect(result).toEqual(['Ab', 'Cd', 'Ef']);
        });

        it.each([
            [
                'fills the last kept line with the text wrapped below it',
                'Information Technology',
                `Information Tec${E}`,
            ],
            ['does not refill across an explicit line break', 'Information\nTechnology', `Information${E}`],
            ['refills from a following line the wrap truncated', 'Abc Defghijklmnopqrstu', `Abc Defghijklmn${E}`],
        ])('clipped to maxHeight %s', (_, text, expected) => {
            expect(wrapLines(text, { font, maxWidth: 160, maxHeight: LINE_HEIGHT })).toEqual([expected]);
            const explicit = { font, maxWidth: 160, maxHeight: LINE_HEIGHT, lineHeight: LINE_HEIGHT };
            expect(wrapLines(text, explicit)).toEqual([expected]);
        });

        it.each([undefined, LINE_HEIGHT])(
            'refills with a line the wrap ellipsised for a narrower band, keeping one ellipsis (line height %s)',
            (lineHeight) => {
                const maxWidthAt = (top: number) => (top < LINE_HEIGHT ? 90 : 40);
                const options = { font, maxWidth: 90, maxWidthAt, maxHeight: LINE_HEIGHT, lineHeight };
                expect(wrapLines('A WWWWWWWWWWWW', options)).toEqual([`A WWW${E}`]);
            }
        );

        it('should wrap at word boundary when line exceeds maxWidth', () => {
            // 'Hello World' = 110px, maxWidth = 60px → wraps between words
            const result = wrapLines('Hello World', { font, maxWidth: 60 });
            expect(result).toEqual(['Hello', 'World']);
        });

        it('should truncate a single word longer than maxWidth', () => {
            // 'Abcdefghijk' = 110px, maxWidth = 60px, no spaces to wrap on
            const result = wrapLines('Abcdefghijk', { font, maxWidth: 60 });
            expect(result).toHaveLength(1);
            expect(result[0].endsWith(E)).toBe(true);
        });

        it('should produce multiple wrapped lines', () => {
            // 'AA BB CC DD' at maxWidth=30 → each word pair wraps
            const result = wrapLines('AA BB CC DD', { font, maxWidth: 30 });
            expect(result.length).toBeGreaterThanOrEqual(2);
            for (const line of result) {
                expect(mockMeasurer.textWidth(line)).toBeLessThanOrEqual(30);
            }
        });

        it('should handle text that fits on one line', () => {
            expect(wrapLines('Hi', { font, maxWidth: 100 })).toEqual(['Hi']);
        });

        it('should truncate long word after space-wrapped content', () => {
            // 'AA Bcdefghijk' → 'AA' fits, 'Bcdefghijk' = 100px > maxWidth 50px → truncated
            const result = wrapLines('AA Bcdefghijk', { font, maxWidth: 50 });
            expect(result.length).toBe(2);
            expect(result[0]).toBe('AA');
            expect(result[1].endsWith(E)).toBe(true);
        });
    });

    describe('textWrap: always', () => {
        it('should wrap mid-word at grapheme boundary', () => {
            // 'ABCDEF' = 60px, maxWidth = 30px → wraps after 3 chars
            const result = wrapLines('ABCDEF', { font, maxWidth: 30, textWrap: 'always' });
            expect(result).toEqual(['ABC', 'DEF']);
        });

        it('should produce lines each fitting within maxWidth', () => {
            const result = wrapLines('ABCDEFGHIJ', { font, maxWidth: 30, textWrap: 'always' });
            for (const line of result) {
                expect(mockMeasurer.textWidth(line)).toBeLessThanOrEqual(30);
            }
        });

        it('should force character-per-line at very narrow maxWidth', () => {
            // maxWidth = 10px = 1 grapheme per line
            const result = wrapLines('ABC', { font, maxWidth: 10, textWrap: 'always' });
            expect(result).toEqual(['A', 'B', 'C']);
        });

        it('should not split surrogate pairs when wrapping', () => {
            const result = wrapLines('😀😀😀😀😀', { font, maxWidth: 35, textWrap: 'always' });
            for (const line of result) {
                expect(hasLoneSurrogates(line)).toBe(false);
            }
        });

        it('should not split combining marks when wrapping', () => {
            const eAcute = 'e\u0301';
            const result = wrapLines(eAcute.repeat(10), { font, maxWidth: 50, textWrap: 'always' });
            for (const line of result) {
                expect(hasOrphanedCombiningMark(line)).toBe(false);
            }
        });
    });

    describe('textWrap: hyphenate', () => {
        it('should wrap mid-word with hyphen appended', () => {
            // 'ABCDEF' = 60px, maxWidth = 40px → 'AB-' (30px) then 'CDEF' (40px)
            // With hyphen: need room for chars + '-' (10px), so 3 chars + hyphen = 40px
            const result = wrapLines('ABCDEF', { font, maxWidth: 40, textWrap: 'hyphenate' });
            expect(result.length).toBeGreaterThanOrEqual(2);
            expect(result[0].endsWith('-')).toBe(true);
        });

        it('should produce lines fitting within maxWidth including hyphen', () => {
            const result = wrapLines('ABCDEFGHIJ', { font, maxWidth: 40, textWrap: 'hyphenate' });
            for (const line of result) {
                expect(mockMeasurer.textWidth(line)).toBeLessThanOrEqual(40);
            }
        });

        it('should not split emoji when hyphenating', () => {
            const result = wrapLines('😀😀😀😀😀', { font, maxWidth: 35, textWrap: 'hyphenate' });
            for (const line of result) {
                expect(hasLoneSurrogates(line)).toBe(false);
            }
        });
    });

    describe('Arabic text wrapping', () => {
        it('should add ZWJ at end of line when textWrap always breaks Arabic word mid-way', () => {
            // 'مرحبا' = 5 chars = 50px, maxWidth = 30px → breaks after 3 chars
            const result = wrapLines('مرحبا', { font, maxWidth: 30, textWrap: 'always' });
            expect(result.length).toBeGreaterThanOrEqual(2);
            // First line should end with ZWJ to preserve medial letter form
            expect(result[0].endsWith(ZWJ)).toBe(true);
        });

        it('should add ZWJ before hyphen when hyphenating Arabic word', () => {
            // 'مرحبا' = 5 chars = 50px, maxWidth = 40px → breaks with hyphen
            const result = wrapLines('مرحبا', { font, maxWidth: 40, textWrap: 'hyphenate' });
            expect(result.length).toBeGreaterThanOrEqual(2);
            // First line should have ZWJ before the hyphen
            const firstLine = result[0];
            expect(firstLine.endsWith('-')).toBe(true);
            const beforeHyphen = firstLine.slice(0, -1);
            expect(beforeHyphen.endsWith(ZWJ)).toBe(true);
        });

        it('should not add ZWJ when wrapping at space boundary in Arabic text', () => {
            // 'مرحبا بالعالم' wraps at the space — no mid-word break
            const result = wrapLines('مرحبا بالعالم', { font, maxWidth: 60 });
            for (const line of result) {
                expect(line).not.toContain(ZWJ);
            }
        });
    });

    describe('multi-line input with newlines', () => {
        it('should preserve pre-existing newlines as separate lines', () => {
            const result = wrapLines('AB\nCD', { font, maxWidth: 100 });
            expect(result).toEqual(['AB', 'CD']);
        });

        it('should independently wrap each line', () => {
            // Each line wraps independently
            const result = wrapLines('Hello World\nFoo Bar', { font, maxWidth: 60 });
            expect(result).toEqual(['Hello', 'World', 'Foo', 'Bar']);
        });

        it('should preserve empty lines', () => {
            const result = wrapLines('AB\n\nCD', { font, maxWidth: 100 });
            expect(result).toEqual(['AB', '', 'CD']);
        });
    });

    describe('avoidOrphans', () => {
        it('should move orphan word to join previous line when enabled (default)', () => {
            // At maxWidth=90 the natural wrap leaves 'G' alone on the last line; avoidOrphans moves
            // 'FF' down to join it.
            const result = wrapLines('AA BB CC DD EE FF G', { font, maxWidth: 90 });
            const lastLine = result.at(-1)!;
            expect(lastLine.split(' ').length).toBeGreaterThan(1);
        });

        it('should leave orphan on its own line when avoidOrphans is false', () => {
            const result = wrapLines('AA BB CC DD EE FF G', {
                font,
                maxWidth: 90,
                avoidOrphans: false,
            });
            const lastLine = result.at(-1)!;
            expect(lastLine).toBe('G');
        });

        it('should place the last line by its lineHeight when the width varies down the block', () => {
            const maxWidthAt = (top: number) => (top >= 100 ? 20 : 90);
            const options = { font, maxWidth: 90, maxWidthAt };
            expect(wrapLines('AA BB CC DD EE FF G', options).at(-1)).toBe('FF G');
            expect(wrapLines('AA BB CC DD EE FF G', { ...options, lineHeight: 60 }).at(-1)).toBe('G');
        });
        it('asks a shape for each row it builds once, however many times the row tests its width', () => {
            const maxWidthAt = vi.fn((_top: number, _bottom: number) => 90);
            const lines = wrapLines('AA BB CC DD EE FF GG HH', { font, maxWidth: 90, maxWidthAt, lineHeight: 20 });
            expect(lines).toEqual(['AA BB CC', 'DD EE FF', 'GG HH']);
            const rowTops = maxWidthAt.mock.calls.map(([top]) => top);
            expect(rowTops.filter((top) => top === 0)).toHaveLength(1);
            expect(rowTops.filter((top) => top === 20)).toHaveLength(1);
        });

        it.each([
            ['keeps the words of a line that clipping keeps', 'AA BB CC DD EE FF G', ['AA BB CC', `DD EE FF${E}`]],
            [
                'joins a word onto a last line the refill could not add to',
                `AA BB CC DDDDD ${WIDE_GRAPHEME}`,
                ['AA BB', `CC DDDDD${E}`],
            ],
            ['stops at an explicit line break', 'AA BB C\nDDDD EEEEEEEEE', ['AA BB C', `DDDD EEE${E}`]],
            ['leaves a line clipped to a lone ellipsis', `AA BB CC ${WIDE_GRAPHEME} D`, ['AA BB CC', E]],
        ])('runs after clipping: %s', (_, text, expected) => {
            expect(wrapLines(text, { font, maxWidth: 90, maxHeight: 2 * LINE_HEIGHT })).toEqual(expected);
        });

        it('does not rejoin across an explicit line break after a row the shape dropped', () => {
            const maxWidthAt = (top: number) => (top < LINE_HEIGHT ? 100 : 50);
            const options = { font, maxWidth: 100, lineHeight: LINE_HEIGHT, maxWidthAt };
            expect(wrapLines(`AA BB CC ${WIDE_GRAPHEME}\nD`, options)).toEqual(['AA BB CC', 'D']);
        });
    });

    describe('overflow: hide', () => {
        it('should return empty array when truncation occurs with overflow hide', () => {
            // 'Hello World' at maxWidth=60 with textWrap='never' → truncated
            const result = wrapLines('Hello World', {
                font,
                maxWidth: 60,
                textWrap: 'never',
                overflow: 'hide',
            });
            expect(result).toEqual([]);
        });

        it('should return text normally when it fits with overflow hide', () => {
            const result = wrapLines('Hello', { font, maxWidth: 100, textWrap: 'never', overflow: 'hide' });
            expect(result).toEqual(['Hello']);
        });

        it.each([
            ['draws text whose ellipsis an orphan move leaves mid-line', `AA BB C${E} DDDDD`, ['AA BB', `C${E} DDDDD`]],
            ['hides text whose ellipsis an orphan move leaves at a line end', `AA B${E} C DDDDD`, []],
        ])('judges the lines as drawn: %s', (_, text, expected) => {
            expect(wrapLines(text, { font, maxWidth: 80, overflow: 'hide' })).toEqual(expected);
        });
    });
    describe('break spaces (white-space: pre-wrap)', () => {
        const BreakSpaces = ['\t', '\u1680', '\u2000', '\u2006', '\u2008', '\u200A', '\u200B', '\u205F', '\u3000'];
        const NoBreakSpaces = ['\u00A0', '\u2007', '\u202F', '\u2060'];

        it.each(BreakSpaces.map((char) => [codePoint(char), char]))('breaks a line at %s', (_, char) => {
            expect(wrapLines(`Hello${char}World`, { font, maxWidth: 60 })).toEqual(['Hello', 'World']);
        });

        it.each(NoBreakSpaces.map((char) => [codePoint(char), char]))('never breaks a line at %s', (_, char) => {
            const result = wrapLines(`AB${char}CD EF`, { font, maxWidth: 50 });
            expect(result).toEqual([`AB${char}CD`, 'EF']);
        });

        it('keeps a zero-width space where the line does not break', () => {
            expect(wrapLines('Ab\u200BCd', { font, maxWidth: 100 })).toEqual(['Ab\u200BCd']);
        });

        it('wraps a run of zero-width-space separated words', () => {
            const result = wrapLines('Total\u200BRevenue\u200BPer\u200BRegion', { font, maxWidth: 100 });
            expect(result).toEqual(['Total', 'Revenue\u200BPer', 'Region']);
        });

        it('does not hide a label whose zero-width spaces were consumed by line breaks', () => {
            const result = wrapLines('Total\u200BRevenue', { font, maxWidth: 70, overflow: 'hide' });
            expect(result).toEqual(['Total', 'Revenue']);
        });

        it('keeps a no-break space at the edges of a line', () => {
            expect(wrapLines('AB\u00A0 CD', { font, maxWidth: 30 })).toEqual(['AB\u00A0', 'CD']);
            expect(wrapLines('AB \u00A0CD', { font, maxWidth: 30 })).toEqual(['AB', '\u00A0CD']);
            expect(wrapLines('AB\u00A0', { font, maxWidth: 100 })).toEqual(['AB\u00A0']);
            expect(wrapLines('AB\u00A0', { font, maxWidth: 100, textWrap: 'never' })).toEqual(['AB\u00A0']);
        });

        it('drops a run of break spaces at a line break without collapsing runs within a line', () => {
            expect(wrapLines('AA \t\u200B BB', { font, maxWidth: 30 })).toEqual(['AA', 'BB']);
            expect(wrapLines('A  B', { font, maxWidth: 100 })).toEqual(['A  B']);
        });

        it('cuts a word that starts after a break space without repeating a character', () => {
            const text = '\u200Babcdefghij';
            expect(wrapLines(text, { font, maxWidth: 50, textWrap: 'hyphenate' })).toEqual(['abcd-', 'efgh-', 'ij']);
            expect(wrapLines(text, { font, maxWidth: 50, textWrap: 'always' })).toEqual(['abcde', 'fghij']);
        });

        it('rejoins an orphan with the break space it was separated by', () => {
            const result = wrapLines('AAA\u200BBBB\u200BCCC\u200BD', { font, maxWidth: 90 });
            expect(result).toEqual(['AAA\u200BBBB', 'CCC\u200BD']);
        });
    });

    it('keeps an orphan on its own line when moving it back would overrun the width', () => {
        // Pulling the previous line's last word down to join the orphan adds a space, and the joined line
        // has to be measured as it will be drawn: 'CC DDDD' is 70px, so the 65px budget cannot take it.
        expect(wrapLines('A B CC DDDD', { font, maxWidth: 65, textWrap: 'on-space' })).toEqual(['A B CC', 'DDDD']);
    });
});

describe('clipLines', () => {
    const measurer = createMockMeasurer(10);
    const font = { fontSize: 12 };

    it('should return lines unchanged when no maxHeight', () => {
        const lines = ['Hello', 'World'];
        expect(clipLines(lines, measurer, { font, maxWidth: 100 })).toEqual(lines);
    });

    it('should return lines unchanged when they fit within maxHeight', () => {
        // 2 lines × 20px = 40px, maxHeight = 50px
        const lines = ['Hello', 'World'];
        expect(clipLines(lines, measurer, { font, maxWidth: 100, maxHeight: 50 })).toEqual(lines);
    });

    it('should clip lines exceeding maxHeight and truncate last visible line', () => {
        // 3 lines × 20px = 60px, maxHeight = 35px → only 1 full line fits
        const lines = ['Hello', 'World', 'Foo'];
        const result = clipLines(lines, measurer, { font, maxWidth: 100, maxHeight: 35 });
        // First line fits (20px), second starts at 40px > 35px → clip at index 1
        // Returns lines[0..0] with last line truncated (ellipsis forced)
        expect(result).toHaveLength(1);
        expect(result[0].endsWith(E)).toBe(true);
    });

    it('should return empty array with overflow hide when clipping occurs', () => {
        const lines = ['Hello', 'World', 'Foo'];
        const result = clipLines(lines, measurer, { font, maxWidth: 100, maxHeight: 35, overflow: 'hide' });
        expect(result).toEqual([]);
    });

    it('should return empty array when single line exceeds maxHeight', () => {
        // 1 line = 20px, maxHeight = 10px → even first line doesn't fit
        const lines = ['Hello'];
        const result = clipLines(lines, measurer, { font, maxWidth: 100, maxHeight: 10 });
        expect(result).toEqual([]);
    });

    it('should handle exact fit (height equals maxHeight)', () => {
        // 2 lines × 20px = 40px, maxHeight = 40px → exact fit
        const lines = ['Hello', 'World'];
        expect(clipLines(lines, measurer, { font, maxWidth: 100, maxHeight: 40 })).toEqual(lines);
    });

    it.each([
        ['measured', undefined],
        ['explicit', LINE_HEIGHT],
    ])(
        'refills the last kept line measuring no more of the lines below than its width takes (%s line height)',
        (_, lineHeight) => {
            const lines = Array.from({ length: 1000 }, () => 'Abcd');
            const breaks = lines.map(() => ' ');
            const textWidth = vi.spyOn(measurer, 'textWidth');
            const options = { font, maxWidth: 90, maxHeight: 2 * LINE_HEIGHT, lineHeight };
            const result = clipLines(lines, measurer, options, breaks);
            expect(result).toEqual(['Abcd', `Abcd Abc${E}`]);
            expect(textWidth.mock.calls.length).toBeLessThan(50);
            for (const [measured] of textWidth.mock.calls) expect(measured.length).toBeLessThanOrEqual(20);
            textWidth.mockRestore();
        }
    );
});

const text = (t: string, extra?: Partial<TextSegment>): TextSegment => ({ text: t, ...extra });
const image = (label: string, extra?: Partial<ImageSegment>): ImageSegment => ({
    type: 'image',
    url: `https://example.com/${label}.png`,
    width: 30,
    height: 30,
    ...extra,
});

const baseFont = { fontSize: 14, fontFamily: 'Verdana' } as const;

function imageUrls(result: MeasuredSegment[]): string[] {
    return result.filter((s): s is MeasuredSegment & { type: 'image' } => s.type === 'image').map((s) => s.url);
}

function textOf(result: MeasuredSegment[]): string {
    return result
        .filter((s) => s.type !== 'image')
        .map((s) => (s as { text: string }).text)
        .join('');
}

// The text of the first text segment that carries visible content, used to assert that a
// segment's leading whitespace (the gap to a preceding image) survives wrapping.
function firstText(result: MeasuredSegment[]): string {
    const seg = result.find((s): s is MeasuredSegment & { text: string } => s.type !== 'image' && s.text.trim() !== '');
    return seg?.text ?? '';
}

describe('wrapTextSegments — image segment overflow', () => {
    it('keeps everything when content fits', () => {
        const segments: ContentSegment[] = [text('AB '), image('flag', { width: 20, height: 20 }), text(' CD')];
        const result = wrapTextSegments(segments, { font: baseFont, maxWidth: 200 });
        expect(imageUrls(result)).toEqual(['https://example.com/flag.png']);
        expect(textOf(result)).toBe('AB  CD');
    });

    it("drops a 'hide' image rightmost-first to keep text intact", () => {
        // Width budget: 70px. With image: 20 + 30 + 40 = 90 (overflow). Without image: 20 + 40 = 60 (fits).
        const segments: ContentSegment[] = [
            text('AB'),
            image('hideMe', { width: 30, height: 30, overflowStrategy: 'hide' }),
            text(' XYZ'),
        ];
        const result = wrapTextSegments(segments, {
            font: baseFont,
            maxWidth: 70,
            overflow: 'ellipsis',
            textWrap: 'never',
        });
        // The 'hide' image is dropped first so the full text fits without truncation.
        expect(imageUrls(result)).toEqual([]);
        expect(textOf(result)).not.toMatch(/…/);
        expect(textOf(result)).toBe('AB XYZ');
    });

    it("preserves a 'keep' image by dropping trailing text rather than truncating", () => {
        // Width budget: 50px. Keep image (30px) fits alone; the long preceding text would force
        // truncation if kept, so the wrapper drops the text instead and the image survives.
        const segments: ContentSegment[] = [
            text('AAAAAAAAAA'), // 100px
            image('keepMe', { width: 30, height: 30, overflowStrategy: 'keep' }),
        ];
        const result = wrapTextSegments(segments, {
            font: baseFont,
            maxWidth: 50,
            overflow: 'ellipsis',
            textWrap: 'never',
        });
        expect(imageUrls(result)).toEqual(['https://example.com/keepMe.png']);
        expect(textOf(result)).not.toMatch(/…/);
    });

    it("drops a 'keep' image when the image alone exceeds the width budget", () => {
        // Image is 200px wide; maxWidth is 100. No matter what gets dropped the image cannot fit,
        // so the keep flag yields and the surrounding text takes the full width.
        const segments: ContentSegment[] = [
            image('huge', { width: 200, height: 30, overflowStrategy: 'keep' }),
            text('ABC'),
        ];
        const result = wrapTextSegments(segments, {
            font: baseFont,
            maxWidth: 100,
            overflow: 'ellipsis',
            textWrap: 'never',
        });
        expect(imageUrls(result)).toEqual([]);
        expect(textOf(result)).toBe('ABC');
    });

    it("drops 'hide' images before 'keep' images when both are present and content overflows", () => {
        const segments: ContentSegment[] = [
            text('A'),
            image('hide1', { width: 30, height: 30, overflowStrategy: 'hide' }),
            text('B'),
            image('keep1', { width: 30, height: 30, overflowStrategy: 'keep' }),
            text('C'),
        ];
        const result = wrapTextSegments(segments, {
            font: baseFont,
            maxWidth: 60,
            overflow: 'ellipsis',
            textWrap: 'never',
        });
        // 'hide' image must be gone; 'keep' image stays unless we have no other choice.
        expect(imageUrls(result)).not.toContain('https://example.com/hide1.png');
    });

    it('returns content unchanged when no images present (fast path)', () => {
        const segments: ContentSegment[] = [text('Hello'), text(' world')];
        const result = wrapTextSegments(segments, { font: baseFont, maxWidth: 500 });
        expect(textOf(result)).toBe('Hello world');
    });

    it('preserves \\n in trailing text segment so the layout wraps to a new line', () => {
        const segments: ContentSegment[] = [image('logo', { width: 28, height: 28 }), text(' Apple'), text('\n$2900B')];
        const result = wrapTextSegments(segments, { font: baseFont, maxWidth: 500 });

        // Newline is encoded as a trailing \n on the preceding text segment.
        const joined = result.map((s) => (s.type === 'image' ? '[img]' : s.text)).join('');
        expect(joined).toBe('[img] Apple\n$2900B');

        // Re-measuring the wrap output with the real measurer sees two lines.
        const remeasured = measureTextSegments(result, baseFont);
        expect(remeasured.lineMetrics).toHaveLength(2);
        expect(remeasured.lineMetrics[0].segments).toHaveLength(2);
        expect(remeasured.lineMetrics[1].segments).toHaveLength(1);
    });

    it('preserves \\n when previous line ended with an image via a synthetic newline segment', () => {
        const segments: ContentSegment[] = [
            text('Title'),
            image('badge', { width: 20, height: 20 }),
            text('\nSubtitle'),
        ];
        const result = wrapTextSegments(segments, { font: baseFont, maxWidth: 500 });

        // Synthetic newline-only text segment is inserted so the renderer creates a new line.
        const remeasured = measureTextSegments(result, baseFont);
        expect(remeasured.lineMetrics).toHaveLength(2);
        expect(remeasured.lineMetrics[1].segments).toHaveLength(1);
        expect(remeasured.lineMetrics[1].segments[0]).toMatchObject({ text: 'Subtitle' });
    });

    describe('wraps an overflowing inline image to a new line instead of dropping it', () => {
        // 'ABCD' = 40px, image = 30px → 70px overflows a 50px line, but the image fits on its own.
        const segments: ContentSegment[] = [text('ABCD'), image('flag', { width: 30, height: 30 })];

        it('keeps the image and moves it to the next line when wrapping is enabled', () => {
            const result = wrapTextSegments(segments, { font: baseFont, maxWidth: 50 });

            expect(imageUrls(result)).toEqual(['https://example.com/flag.png']);
            // The image flows onto a second line below the text rather than being dropped.
            const remeasured = measureTextSegments(result, baseFont);
            expect(remeasured.lineMetrics).toHaveLength(2);
            expect(remeasured.lineMetrics[1].segments).toHaveLength(1);
            expect(remeasured.lineMetrics[1].segments[0].type).toBe('image');
        });

        it('keeps the image inline when there is room (wider box)', () => {
            const result = wrapTextSegments(segments, { font: baseFont, maxWidth: 200 });

            expect(imageUrls(result)).toEqual(['https://example.com/flag.png']);
            expect(measureTextSegments(result, baseFont).lineMetrics).toHaveLength(1);
        });

        it("drops the image only when it cannot fit on a line of its own ('hide')", () => {
            // Image (30px) is wider than the whole box (20px); no line can hold it, so it drops.
            const tight: ContentSegment[] = [text('AB'), image('flag', { width: 30, height: 30 })];
            const result = wrapTextSegments(tight, { font: baseFont, maxWidth: 20 });

            expect(imageUrls(result)).toEqual([]);
            expect(textOf(result)).toBe('AB');
        });

        it('does not wrap the image to a new line when wrapping is disabled', () => {
            const result = wrapTextSegments(segments, { font: baseFont, maxWidth: 50, textWrap: 'never' });

            // With 'never', the image cannot move to a new line and the default 'hide' drops it.
            expect(imageUrls(result)).toEqual([]);
        });

        it('drops the image when there is no vertical room for another line', () => {
            // First text line commits 20px; maxHeight only allows that one line, so the image
            // cannot wrap below and is dropped instead.
            const stacked: ContentSegment[] = [text('AA\nBB'), image('flag', { width: 30, height: 30 })];
            const result = wrapTextSegments(stacked, {
                font: baseFont,
                maxWidth: 50,
                maxHeight: LINE_HEIGHT,
                overflow: 'ellipsis',
            });

            expect(imageUrls(result)).toEqual([]);
        });

        it('drops the image when the text line it would leave behind exhausts the vertical room', () => {
            // maxHeight fits the image alone but not the wrapped text line above it, so the image drops.
            const result = wrapTextSegments(segments, {
                font: baseFont,
                maxWidth: 50,
                maxHeight: 40,
                overflow: 'ellipsis',
            });

            expect(imageUrls(result)).toEqual([]);
            expect(textOf(result)).toContain('ABCD');
        });
    });
});

describe('wrapTextSegments — clipping', () => {
    it.each([
        ['in one segment', [text('Information Technology')], `Information Tec${E}`],
        ['across segments', [text('Information '), text('Technology', { fontWeight: 'bold' })], `Information Tec${E}`],
        ['but not across an explicit line break', [text('Information\nTechnology')], `Information${E}`],
    ])('refills the last line kept under maxHeight %s', (_, segments, expected) => {
        const result = wrapTextSegments(segments, { font: baseFont, maxWidth: 160, maxHeight: LINE_HEIGHT });
        expect(textOf(result)).toBe(expected);
    });

    it('refills with a line the wrap ellipsised for a narrower band, keeping one ellipsis', () => {
        const maxWidthAt = (top: number) => (top < LINE_HEIGHT ? 90 : 40);
        const options = { font: baseFont, maxWidth: 90, maxWidthAt, maxHeight: LINE_HEIGHT };
        expect(textOf(wrapTextSegments([text('A WWWWWWWWWWWW')], options))).toBe(`A WWW${E}`);
    });

    it('does not refill from a line taller than the one it fills', () => {
        const segments = [text('AA BB CC DD '), text('GGGGGGGG', { lineHeight: 2 * LINE_HEIGHT })];
        const result = wrapTextSegments(segments, { font: baseFont, maxWidth: 90, maxHeight: 2 * LINE_HEIGHT });
        expect(textOf(result)).toBe(`AA BB\nCC DD${E}`);
    });
});

describe('wrapTextSegments — orphans', () => {
    type Options = Partial<Parameters<typeof wrapTextSegments>[1]>;
    const fit = (segments: ContentSegment[], options?: Options) =>
        wrapTextSegments(segments, { font: baseFont, maxWidth: 90, ...options });

    it.each([
        ['after clipping', [text('AA BB CC DD EE FF G')], 2 * LINE_HEIGHT, `AA BB CC\nDD EE FF${E}`],
        [
            'once for the block, not per segment',
            [text('AA BB CC DD EE FF G'), text(' HHHHHHH')],
            undefined,
            'AA BB CC\nDD EE FF\nG HHHHHHH',
        ],
        ['across segments', [text('AA BB '), text('CC'), text(' D')], undefined, 'AA BB\nCC D'],
        ['onto a clipped last line', [text(`AA BB CC DDDDD ${WIDE_GRAPHEME}`)], 2 * LINE_HEIGHT, `AA BB\nCC DDDDD${E}`],
    ])('avoids an orphan %s', (_, segments, maxHeight, expected) => {
        expect(textOf(fit(segments, { maxHeight }))).toBe(expected);
    });

    it.each([
        [
            'an ellipsis in the source',
            [text('Status: '), text(`Loading${E} please wait`)],
            160,
            `Status: \nLoading${E} please\nwait`,
        ],
        ['a leading space', [text(' AAAAA B CCCCCCCC')], 100, ' AAAAA\nB CCCCCCCC'],
        ['a double space at a segment edge', [text('AAAA BB CC '), text(' D')], 100, 'AAAA BB\nCC  D'],
    ])('wraps text with %s as each segment alone did', (_, segments, maxWidth, expected) => {
        expect(textOf(fit(segments, { maxWidth, overflow: 'ellipsis' }))).toBe(expected);
        expect(textOf(fit(segments, { maxWidth, overflow: 'hide' }))).toBe(expected);
    });

    it('keeps a word it moves within a segment in that segment', () => {
        const result = fit([text('AA BB CC\tD')], { maxWidth: 80 });
        expect(result.map((s) => (s as MeasuredSegment & { text: string }).text)).toEqual(['AA BB\n', 'CC\tD']);
    });

    it('leaves a last line clipped to a lone ellipsis', () => {
        const result = fit([text(`AA BB CC ${WIDE_GRAPHEME} D`)], { maxHeight: 2 * LINE_HEIGHT });
        expect(textOf(result)).toBe(`AA BB CC\n${E}`);
    });

    it('avoids an orphan under overflow: hide', () => {
        expect(textOf(fit([text('AA BB '), text('CC'), text(' D')], { overflow: 'hide' }))).toBe('AA BB\nCC D');
    });

    it('avoids an orphan in the text after an inline image', () => {
        const segments = [image('flag', { width: 10, height: 10 }), text(' AA BB CC D')];
        expect(textOf(fit(segments, { maxWidth: 110 }))).toBe(' AA BB\nCC D');
    });

    it.each([
        ['a zero-width space', 'AA BB CC\u200BD', 'AA BB\nCC\u200BD'],
        ['a tab', 'AA BB CC\tD', 'AA BB\nCC\tD'],
        ['a double space', 'AA BB CC  D', 'AA BB\nCC  D'],
    ])('joins the word with the break it wrapped at: %s', (_, source, expected) => {
        expect(textOf(fit([text(source)], { maxWidth: 80 }))).toBe(expected);
    });

    it.each([
        ['hyphenate', `AA BB C-\nCCC`],
        ['always', 'AA BB CC\nCC'],
    ] as const)('leaves a line that broke inside a word: %s', (textWrap, expected) => {
        expect(textOf(fit([text('AA BB '), text('CCCC')], { maxWidth: 80, textWrap }))).toBe(expected);
    });

    it.each([
        ['draws text whose ellipsis it leaves mid-line', [text(`AA BB C${E} DDDDD`)], `AA BB\nC${E} DDDDD`],
        ['hides text whose ellipsis it leaves at a line end', [text(`AA B${E} C DDDDD`)], ''],
        [
            'hides text whose ellipsis it leaves at a line end across segments',
            [text(`AA B${E} `), text('C'), text(' DDDDD')],
            '',
        ],
        [
            'hides a wrapped line ending in an ellipsis that a later segment keeps from moving',
            [text(`AA BB C${E} DDDDD`), text(' EE')],
            '',
        ],
    ])('judges overflow: hide on the lines as drawn: %s', (_, segments, expected) => {
        expect(textOf(fit(segments, { maxWidth: 80, overflow: 'hide' }))).toBe(expected);
    });

    it.each([
        ['moves a taller word when the block still fits', undefined, 'AA BB\nCC D'],
        ['leaves a taller word that would outgrow the block', 55, 'AA BB CC\n D'],
    ])('%s', (_, maxHeight, expected) => {
        const segments = [text('AA ', { lineHeight: 30 }), text('BB '), text('CC', { lineHeight: 30 }), text(' D')];
        expect(textOf(fit(segments, { maxHeight }))).toBe(expected);
    });

    it.each([
        ['moves', 40, undefined, 'AA BB\nCC D'],
        ['leaves', 30, undefined, 'AA BB CC\n D'],
        ['moves', 40, 30, 'AA BB\nCC D'],
        ['leaves', 30, 30, 'AA BB CC\n D'],
    ])(
        '%s the word by the width of the band the last line lands in (%i px, lineHeight %s)',
        (_, bandWidth, lineHeight, expected) => {
            const maxWidthAt = (top: number) => (top >= 20 ? bandWidth : 90);
            const segments = [text('AA BB '), text('CC', { lineHeight }), text(' D')];
            expect(textOf(fit(segments, { maxWidthAt }))).toBe(expected);
        }
    );

    it('keeps the font of the word it moves', () => {
        const result = fit([text('AA BB '), text('CC', { fontWeight: 'bold' }), text(' D')]);
        expect(result.map((s) => [(s as MeasuredSegment & { text: string }).text, s.fontWeight])).toEqual([
            ['AA BB\n', undefined],
            ['CC', 'bold'],
            [' D', undefined],
        ]);
    });

    it('avoids an orphan in the text beside a block image', () => {
        const segments = [
            image('logo', { width: 26, height: 10, block: true }),
            text('AA BB '),
            text('CC'),
            text(' D'),
        ];
        expect(textOf(wrapTextSegments(segments, { font: baseFont, maxWidth: 120 }))).toBe('AA BB\nCC D');
    });

    it('leaves an orphan whose line holds an image', () => {
        const result = fit([text('AA BB CC '), image('flag', { width: 10, height: 10 }), text(' D')]);
        expect(textOf(result)).toBe('AA BB CC \n D');
    });
});

describe('wrapTextSegments references', () => {
    it("keeps no reference to an inline image's padding once it returns", async () => {
        const { gc } = globalThis;
        if (gc == null) throw new Error('Run with --expose-gc');
        // Measured segments are copies, so the padding is what the wrap's scratch would share with the caller.
        const ref = (() => {
            const padding = {};
            const segments = [text('AA BB CC DD '), image('flag', { width: 10, height: 10, padding }), text(' E')];
            wrapTextSegments(segments, { font: baseFont, maxWidth: 90 });
            return new WeakRef(padding);
        })();
        await new Promise((resolve) => setTimeout(resolve, 0));
        gc();
        expect(ref.deref()).toBeUndefined();
    });
});

describe('wrapTextSegments — block-leading image', () => {
    it('keeps a block image at the front and wraps subsequent segments unchanged when there is room', () => {
        const segments: ContentSegment[] = [
            image('logo', { width: 36, height: 36, block: true }),
            text('Apple', { fontWeight: 'bold' }),
            text('\n$2900B'),
        ];
        const result = wrapTextSegments(segments, { font: baseFont, maxWidth: 500 });

        expect(result[0].type).toBe('image');
        expect((result[0] as MeasuredSegment & { type: 'image' }).block).toBe(true);
        // The trailing text segments are preserved and the newline survives.
        expect(textOf(result)).toBe('Apple\n$2900B');
    });

    it('reduces the wrap width by the block image width + spacing', () => {
        // maxWidth = 100. Image width = 30 → text column has 100 - 30 - 4 = 66px available.
        // 'AB CD EF' (8 chars × 10px = 80px) doesn't fit on one line within the column → wraps.
        const segments: ContentSegment[] = [image('logo', { width: 30, height: 30, block: true }), text('AB CD EF')];
        const result = wrapTextSegments(segments, { font: baseFont, maxWidth: 100 });

        // Text wraps into multiple lines within the reduced column.
        expect(textOf(result)).toContain('\n');
    });

    it("drops an oversized block image under 'hide' (default) and renders the remaining text alone", () => {
        // Image width = 200 exceeds maxWidth = 100 → with default 'hide', drop the image and
        // wrap the text segment through the inline path.
        const segments: ContentSegment[] = [image('huge', { width: 200, height: 50, block: true }), text('label')];
        const result = wrapTextSegments(segments, { font: baseFont, maxWidth: 100 });

        expect(imageUrls(result)).toEqual([]);
        expect(textOf(result)).toBe('label');
    });

    it("drops an oversized block image under 'keep' too — the image cannot fit on its own", () => {
        // Even under 'keep' an image that exceeds the label box on its own cannot be preserved;
        // the wrapper drops it and renders the text at full width.
        const segments: ContentSegment[] = [
            image('huge', { width: 200, height: 50, block: true, overflowStrategy: 'keep' }),
            text('label'),
        ];
        const result = wrapTextSegments(segments, { font: baseFont, maxWidth: 100 });

        expect(imageUrls(result)).toEqual([]);
        expect(textOf(result)).toBe('label');
    });

    it('honours a per-segment lineHeight when computing total wrap height', () => {
        // Without lineHeight, two LINE_HEIGHT-tall lines fit inside maxHeight.
        const naturalFit = wrapTextSegments([text('Foo'), text('\nBar')], {
            font: baseFont,
            maxWidth: 200,
            maxHeight: LINE_HEIGHT * 2 + 10,
        });
        expect(textOf(naturalFit)).toBe('Foo\nBar');

        // A larger lineHeight on the first segment consumes the budget, dropping the second line.
        const overrideFit = wrapTextSegments([text('Foo', { lineHeight: 40 }), text('\nBar')], {
            font: baseFont,
            maxWidth: 200,
            maxHeight: LINE_HEIGHT * 2 + 10,
            overflow: 'ellipsis',
        });
        expect(textOf(overrideFit)).not.toContain('Bar');
    });

    it('treats block:true mid-line (no preceding \\n) as inline', () => {
        // Block boundary requires the image to be at index 0 or the preceding text to end with \n.
        const segments: ContentSegment[] = [
            text('Prefix '),
            image('inline', { width: 20, height: 20, block: true }),
            text(' suffix'),
        ];
        const result = wrapTextSegments(segments, { font: baseFont, maxWidth: 500 });
        expect(result[0].type).not.toBe('image');
        expect(textOf(result)).toBe('Prefix  suffix');
    });

    it('treats adjacent block:true images mid-line as inline (no spurious block strip)', () => {
        // text, block-image, block-image, text: neither image follows a `\n` or index 0, so the run is
        // mid-line and both images must stay inline rather than the second becoming a block strip.
        const segments: ContentSegment[] = [
            text('Prefix '),
            image('a', { width: 20, height: 20, block: true }),
            image('b', { width: 20, height: 20, block: true }),
            text(' suffix'),
        ];
        const result = wrapTextSegments(segments, { font: baseFont, maxWidth: 500 });

        expect(imageUrls(result)).toEqual(['https://example.com/a.png', 'https://example.com/b.png']);
        // The whole row stays a single inline line — no block markers.
        const remeasured = measureTextSegments(result, baseFont);
        expect(remeasured.lineMetrics).toHaveLength(1);
        expect(remeasured.lineMetrics[0].blockImages).toBeUndefined();
    });

    it('opens a new block row when block:true follows a \\n line break', () => {
        const segments: ContentSegment[] = [
            image('logo1', { width: 30, height: 30, block: true }),
            text('Foo\n'),
            image('logo2', { width: 30, height: 30, block: true }),
            text('Bar'),
        ];
        const result = wrapTextSegments(segments, { font: baseFont, maxWidth: 500 });

        // Both block images survive and their text columns ('Foo', 'Bar') sit between them.
        expect(imageUrls(result)).toEqual(['https://example.com/logo1.png', 'https://example.com/logo2.png']);
        expect(textOf(result)).toBe('Foo\nBar');

        // Re-measure to confirm the structure: two block rows, one text line each.
        const remeasured = measureTextSegments(result, baseFont);
        const markers = remeasured.lineMetrics.filter((l) => (l.blockImages?.length ?? 0) > 0);
        expect(markers).toHaveLength(2);
        expect(markers[0].blockRowSpan).toBe(1);
        expect(markers[1].blockRowSpan).toBe(1);
    });

    it.each([
        { strategy: 'hide', urls: ['lead'], text: 'Shop' },
        { strategy: 'keep', urls: ['lead', 'trail'], text: '' },
    ] as const)('fits a $strategy trailing block image that wrapping would hoist below maxHeight', (c) => {
        // The column (110 - 40 - 4 = 66px) wraps the trailing image under 'Shop', where it opens a 40px row of its
        // own: 40 + 40 = 80px, over the 70px room. A 'keep' image outranks the text, so the text goes instead.
        const segments: ContentSegment[] = [
            image('lead', { width: 40, height: 40, block: true }),
            text('Shop'),
            image('trail', { width: 40, height: 40, block: true, overflowStrategy: c.strategy }),
        ];
        const result = wrapTextSegments(segments, {
            font: baseFont,
            maxWidth: 110,
            maxHeight: 70,
            textWrap: 'on-space',
            overflow: 'ellipsis',
        });

        expect(imageUrls(result)).toEqual(c.urls.map((url) => `https://example.com/${url}.png`));
        expect(textOf(result)).toBe(c.text);
        expect(measureTextSegments(result, baseFont).height).toBeLessThanOrEqual(70);
    });

    it('stacks a leading inline group above subsequent block rows', () => {
        // First segment is non-block text ending with \n → leading inline group; the block image
        // that follows opens a new row beneath it.
        const segments: ContentSegment[] = [
            text('Header\n'),
            image('logo', { width: 30, height: 30, block: true }),
            text('Body'),
        ];
        const result = wrapTextSegments(segments, { font: baseFont, maxWidth: 500 });

        const remeasured = measureTextSegments(result, baseFont);
        // Two rows: line 0 'Header' (no block marker), line 1 block-image + 'Body'.
        expect(remeasured.lineMetrics).toHaveLength(2);
        expect(remeasured.lineMetrics[0].blockImages).toBeUndefined();
        expect(remeasured.lineMetrics[1].blockImages).toBeDefined();
    });
});

// The wrapper must honour the user-supplied wrap mode (or theme default) when a label mixes text and
// image segments.
describe('wrapTextSegments — non-never wrap modes with image segments', () => {
    it("wraps trailing text to a new line under 'on-space' when image + text overflow the first line", () => {
        // maxWidth 60. Image is 30px → fits on line 1. Trailing 'AB CD EF' is 80px and cannot
        // fit on the same line; 'on-space' must wrap it to a new line within the budget.
        const segments: ContentSegment[] = [image('icon', { width: 30, height: 30 }), text(' AB CD EF')];
        const result = wrapTextSegments(segments, {
            font: baseFont,
            maxWidth: 60,
            textWrap: 'on-space',
        });

        expect(imageUrls(result)).toEqual(['https://example.com/icon.png']);
        // Text should still be readable across the wrap — no '…' truncation, content preserved.
        expect(textOf(result)).not.toMatch(/…/);
        expect(textOf(result).replace(/\s+/g, ' ').trim()).toBe('AB CD EF');
        // And the wrap should have introduced at least one line break in the text output.
        expect(textOf(result)).toContain('\n');
        // The text segment's leading space (the gap to the preceding image) must survive the wrap —
        // a break landing on that edge whitespace must not strip it.
        expect(firstText(result).startsWith(' ')).toBe(true);
    });

    it("hyphenates long words under 'hyphenate' while preserving the inline image", () => {
        // 'longword' is 8 chars × 10px = 80px; maxWidth (after the image + space) is well below.
        // 'hyphenate' must break the word with hyphens; the image must still be present.
        const segments: ContentSegment[] = [image('icon', { width: 30, height: 30 }), text(' longword')];
        const result = wrapTextSegments(segments, {
            font: baseFont,
            maxWidth: 60,
            textWrap: 'hyphenate',
        });

        expect(imageUrls(result)).toEqual(['https://example.com/icon.png']);
        expect(textOf(result)).not.toMatch(/…/);
        // The 'longword' grapheme content survives the hyphenation; reconstructing without
        // hyphens recovers the original characters.
        expect(textOf(result).replace(/[\s-]/g, '')).toContain('longword');
    });

    it("breaks text at any boundary under 'always' while preserving the inline image", () => {
        const segments: ContentSegment[] = [image('icon', { width: 30, height: 30 }), text(' AAAAAAAA')];
        const result = wrapTextSegments(segments, {
            font: baseFont,
            maxWidth: 60,
            textWrap: 'always',
        });

        expect(imageUrls(result)).toEqual(['https://example.com/icon.png']);
        expect(textOf(result)).not.toMatch(/…/);
        // Every 'A' from the input survives — 'always' wraps but does not truncate.
        const aCount = (textOf(result).match(/A/g) ?? []).length;
        expect(aCount).toBe(8);
    });

    it("preserves a text segment's leading and trailing space (image gaps) across a wrap", () => {
        // Flag/text/arrow label: the space on each side of the country name is the gap to its neighbours.
        // A narrow wrap can break on that edge whitespace, so it must be restored or they end up touching.
        const segments: ContentSegment[] = [
            image('flag', { width: 20, height: 13, overflowStrategy: 'keep' }),
            text(' Germany '),
            image('arrow', { width: 12, height: 12, overflowStrategy: 'hide' }),
        ];
        const result = wrapTextSegments(segments, {
            font: baseFont,
            maxWidth: 90,
            maxHeight: 200,
            textWrap: 'on-space',
        });

        expect(textOf(result)).not.toMatch(/…/);
        // 'Germany' wraps onto its own line below the flag, but both its leading space (flag→text
        // gap) and trailing space (text→arrow gap) survive — only the wrap line break is added.
        expect(firstText(result).replace(/\n/g, '')).toBe(' Germany ');
    });

    it('breaks a text segment at a zero-width space and keeps its no-break edge spaces', () => {
        const segments: ContentSegment[] = [
            image('flag', { width: 20, height: 13, overflowStrategy: 'keep' }),
            text('\u00A0Total\u200BRevenue\u00A0'),
            image('arrow', { width: 12, height: 12, overflowStrategy: 'hide' }),
        ];
        const result = wrapTextSegments(segments, { font: baseFont, maxWidth: 100, textWrap: 'on-space' });

        expect(textOf(result)).toBe('\u00A0Total\nRevenue\u00A0');
    });

    it("respects 'on-space' even when overflowStrategy is 'keep' and the line wraps", () => {
        // Keep image alongside text that needs to wrap: image stays put, text wraps normally.
        const segments: ContentSegment[] = [
            image('icon', { width: 30, height: 30, overflowStrategy: 'keep' }),
            text(' AB CD EF'),
        ];
        const result = wrapTextSegments(segments, {
            font: baseFont,
            maxWidth: 60,
            textWrap: 'on-space',
        });

        expect(imageUrls(result)).toEqual(['https://example.com/icon.png']);
        expect(textOf(result).replace(/\s+/g, ' ').trim()).toBe('AB CD EF');
    });
});

describe('measureTextSegments — lineHeight', () => {
    const lineHeights = (segments: TextSegment[], font: FontOptions = baseFont) =>
        measureTextSegments(segments, font).lineMetrics.map(({ height, ascent, descent }) => ({
            height,
            ascent,
            descent,
        }));

    it('spaces each line by its largest segment lineHeight, even below the natural height', () => {
        expect(lineHeights([text('A', { lineHeight: 30 }), text('B', { lineHeight: 24 }), text('\nC')])).toEqual([
            { height: 30, ascent: 16, descent: 14 },
            { height: 20, ascent: 16, descent: 4 },
        ]);
        expect(lineHeights([text('A', { lineHeight: 12 })])).toEqual([{ height: 12, ascent: 16, descent: -4 }]);
    });

    it('keeps the natural height of segments without a lineHeight on the line', () => {
        expect(lineHeights([text('A', { lineHeight: 10 }), text('B', { fontSize: 40 })])).toEqual([
            { height: 20, ascent: 16, descent: 4 },
        ]);
    });

    it('spaces empty lines by the inherited lineHeight', () => {
        const font = { ...baseFont, fontSize: 10, lineHeight: 40 };
        expect(measureTextSegments([text('A\n\nB')], font).height).toBe(120);
    });

    it("keeps an empty line's own lineHeight through fitting", () => {
        const segments = [text('A', { lineHeight: 40 }), text('\n\nB', { lineHeight: 10 })];
        expect(measureTextSegments(segments, baseFont).height).toBe(60);
        const fitted = fitLabelText(
            segments,
            { maxWidth: 100, maxHeight: 60, wrapping: 'on-space', overflowStrategy: 'ellipsis' },
            baseFont
        ) as MeasuredSegment[];
        expect(measureTextSegments(fitted, baseFont).height).toBe(60);
    });

    it('wraps a segment to the height of its inherited lineHeight', () => {
        const font = { ...baseFont, fontSize: 10, lineHeight: 20 };
        const fitted = fitLabelText(
            [text('AAAA BBBB CCCC', { fontSize: 20 })],
            { maxWidth: 50, maxHeight: 60, wrapping: 'on-space', overflowStrategy: 'ellipsis' },
            font
        ) as MeasuredSegment[];
        const { height, lineMetrics } = measureTextSegments(fitted, font);
        expect(lineMetrics).toHaveLength(1);
        expect(height).toBe(40);
    });

    describe('fits the lines as the renderer measures them', () => {
        interface Bounds {
            maxWidth: number;
            maxHeight: number;
            /** Width lost per pixel down the block, bounding the label by a shape rather than a box. */
            narrowing?: number;
            wrapping?: TextWrap;
        }

        function expectMeasuredFit(segments: ContentSegment[], font: FontOptions, bounds: Bounds, message?: string) {
            const { maxWidth, maxHeight, narrowing = 0, wrapping = 'on-space' } = bounds;
            const widthAt = (bottom: number) => Math.max(0, maxWidth - bottom * narrowing);
            const region: FitRegion | undefined =
                narrowing === 0
                    ? undefined
                    : {
                          spanAt: (_top, bottom) => [-widthAt(bottom) / 2, widthAt(bottom) / 2],
                          extentAbove: 0,
                          extentBelow: maxHeight,
                      };
            const fitted = fitLabelText(
                segments,
                { maxWidth, maxHeight, region, regionAlign: 'start', wrapping, overflowStrategy: 'ellipsis' },
                font
            ) as MeasuredSegment[];
            let bottom = 0;
            for (const line of measureTextSegments(fitted, font).lineMetrics) {
                bottom += line.height;
                expect(line.width, message).toBeLessThanOrEqual(widthAt(bottom));
            }
            expect(bottom, message).toBeLessThanOrEqual(maxHeight);
        }

        const font10 = (lineHeight: number) => ({ ...baseFont, fontSize: 10, lineHeight });

        it.each<[string, ContentSegment[], FontOptions, Bounds]>([
            [
                'a row shared with a taller segment',
                [text('A ', { fontSize: 30 }), text('BBB CCC DDD', { fontSize: 10 })],
                font10(20),
                { maxWidth: 60, maxHeight: 60 },
            ],
            [
                'a row followed by a taller segment',
                [text('AAA BBB'), text('C', { fontSize: 30 }), text('\nD')],
                font10(20),
                { maxWidth: 60, maxHeight: 60 },
            ],
            [
                'a row with an inline image',
                [text('A '), image('icon', { width: 20 }), text('C DD EE')],
                font10(30),
                { maxWidth: 60, maxHeight: 60 },
            ],
            [
                'a row open before a segment wraps',
                [text('A '), text('BBB CCC')],
                baseFont,
                { maxWidth: 40, maxHeight: 40 },
            ],
            [
                'wrapped rows below a taller shared row',
                [text('A', { fontSize: 20 }), text('BB CC DD EE FF')],
                font10(30),
                { maxWidth: 80, maxHeight: 180, narrowing: 0.4 },
            ],
            [
                'a segment joining a taller row',
                [text('A', { fontSize: 20 }), text('BB CC')],
                font10(30),
                { maxWidth: 80, maxHeight: 180, narrowing: 0.4 },
            ],
            [
                'a wrapped segment under a taller row',
                [text('A ', { lineHeight: 40 }), text('BBB CCC DDD', { lineHeight: 10 })],
                baseFont,
                { maxWidth: 60, maxHeight: 60, narrowing: 0.4 },
            ],
            [
                'an ellipsis after the rest of its row',
                [text('AAA BBB', { lineHeight: 20 }), text('A', { lineHeight: 20 }), text('A', { lineHeight: 40 })],
                baseFont,
                { maxWidth: 50, maxHeight: 40, narrowing: 0.25 },
            ],
        ])('%s', (_name, segments, font, bounds) => expectMeasuredFit(segments, font, bounds));

        it('for generated segments, line heights, bounds and wrapping modes', () => {
            const wrappings: TextWrap[] = ['on-space', 'always', 'hyphenate', 'never'];
            for (let seed = 1; seed <= 200; seed++) {
                const random = seedMulberryRandom(seed);
                const pick = <T>(values: readonly T[]) => values[Math.floor(random() * values.length)];
                const word = () => 'A'.repeat(1 + Math.floor(random() * 5));
                const segments = Array.from({ length: 1 + Math.floor(random() * 4) }, () =>
                    text(pick(['', ' ', '\n']) + [word(), word(), word()].join(pick([' ', ' ', '\n', '\n\n'])), {
                        fontSize: pick([10, 14, 30]),
                        lineHeight: pick([undefined, 8, 16, 40]),
                    })
                );
                const font = { ...baseFont, lineHeight: pick([undefined, 20]) };
                const bounds = {
                    maxWidth: 20 + Math.floor(random() * 100),
                    maxHeight: 15 + Math.floor(random() * 120),
                    narrowing: pick([0, 0.25, 0.6]),
                    wrapping: pick(wrappings),
                };
                expectMeasuredFit(segments, font, bounds, `seed ${seed}`);
            }
        });
    });

    describe('without a lineHeight', () => {
        const fit = (segments: TextSegment[], maxWidth: number, maxHeight: number) =>
            fitLabelText(
                segments,
                { maxWidth, maxHeight, wrapping: 'on-space', overflowStrategy: 'ellipsis' },
                baseFont
            ) as MeasuredSegment[];

        it('counts the row a wrapped segment shares only once', () => {
            const fitted = fit([text('AAA BBB'), text(' CCC')], 40, 3 * LINE_HEIGHT);
            expect(fitted.map((segment) => (segment.type === 'image' ? '' : segment.text)).join('')).not.toContain(
                EllipsisChar
            );
            expect(measureTextSegments(fitted, baseFont).lineMetrics).toHaveLength(3);
        });

        it('truncates a segment that overflows an empty row without adding a blank row', () => {
            const fitted = fit([text('Spotify'), text('\n$21B')], 30, 3 * LINE_HEIGHT);
            expect(fitted.map((segment) => (segment.type === 'image' ? '' : segment.text))).toEqual([
                `Sp${EllipsisChar}\n`,
                `$2${EllipsisChar}`,
            ]);
        });
    });

    it("inherits the default font's lineHeight in proportion to each segment's fontSize", () => {
        const font = { ...baseFont, fontSize: 10, lineHeight: 15 };
        expect(lineHeights([text('A'), text('\nB', { fontSize: 20 }), text('\nC', { lineHeight: 40 })], font)).toEqual([
            { height: 15, ascent: 16, descent: -1 },
            { height: 30, ascent: 16, descent: 14 },
            { height: 40, ascent: 16, descent: 24 },
        ]);
    });
});

describe('fitLabelText', () => {
    const font: FontOptions = { fontSize: 10, fontFamily: 'sans-serif' };

    it('returns the text unchanged when no fit policy is supplied', () => {
        expect(fitLabelText('Hello World', undefined, font)).toBe('Hello World');
    });

    it('returns the text unchanged when the policy sets no width or height bound', () => {
        expect(fitLabelText('Hello World', { wrapping: 'always' }, font)).toBe('Hello World');
    });

    it('wraps text to the maxWidth budget', () => {
        // Each grapheme is 10px, so a 60px budget fits 6 chars per line.
        expect(fitLabelText('Hello World', { maxWidth: 60 }, font)).toBe('Hello\nWorld');
    });

    it('keeps the text whole when wrapping is disabled and no overflow strategy is set', () => {
        expect(fitLabelText('Hello World', { maxWidth: 60, wrapping: 'never' }, font)).toBe('Hello World');
    });

    it('truncates with an ellipsis when the policy asks for one', () => {
        expect(
            fitLabelText('Hello World', { maxWidth: 60, wrapping: 'never', overflowStrategy: 'ellipsis' }, font)
        ).toBe(`Hello${E}`);
    });

    it('ignores maxHeight when no overflow strategy is set, since honouring it would drop lines', () => {
        const result = fitLabelText('one two three four', { maxWidth: 60, maxHeight: 20, wrapping: 'on-space' }, font);
        expect(result).toBe('one\ntwo\nthree\nfour');
        expect(String(result)).not.toContain(E);
    });

    it('lets an unbreakable word overhang while continuing to wrap the remainder', () => {
        expect(fitLabelText('Hi Verylongword ok', { maxWidth: 60, wrapping: 'on-space' }, font)).toBe(
            'Hi\nVerylongword\nok'
        );
    });

    it('loses no characters when hyphenating a word wider than the bound', () => {
        const result = String(fitLabelText('Extraordinarily', { maxWidth: 60, wrapping: 'hyphenate' }, font));
        expect(result).toContain('-');
        expect(result.replaceAll('\n', '').replaceAll('-', '')).toBe('Extraordinarily');
    });

    it('hides the label when the policy asks to hide overflow', () => {
        expect(fitLabelText('Hello World', { maxWidth: 60, wrapping: 'never', overflowStrategy: 'hide' }, font)).toBe(
            ''
        );
    });

    it('clips explicit line breaks to maxHeight when wrapping is disabled and asked to', () => {
        const fit = { maxWidth: 100, maxHeight: 40, wrapping: 'never', clipLineBreaks: true } as const;
        expect(fitLabelText('one\ntwo\nthree', { ...fit, overflowStrategy: 'ellipsis' }, font)).toBe(`one\ntwo${E}`);
        expect(fitLabelText('one\ntwo\nthree', { ...fit, overflowStrategy: 'hide' }, font)).toBe('');
    });

    it('hides the label when even the ellipsis is wider than maxWidth', () => {
        const fit = {
            maxWidth: 5,
            wrapping: 'never',
            overflowStrategy: 'ellipsis',
            hideOverflowingEllipsis: true,
        } as const;
        expect(fitLabelText('Hello', fit, font)).toBe('');
        expect(fitLabelText([text('Hello')], fit, font)).toEqual([]);
    });

    it('draws the ellipsis alone when it is wider than maxWidth and hiding is not asked for', () => {
        expect(fitLabelText('Hello', { maxWidth: 5, wrapping: 'never', overflowStrategy: 'ellipsis' }, font)).toBe(E);
    });

    it('drops no segment when text overhangs alongside an image narrower than the bound', () => {
        const segments = [image('flag', { width: 20, height: 20 }), text(' Verylongcaption here')];
        const result = fitLabelText(segments, { maxWidth: 60, wrapping: 'on-space' }, font);
        expect(Array.isArray(result)).toBe(true);
        const measured = result as MeasuredSegment[];
        expect(imageUrls(measured)).toEqual(['https://example.com/flag.png']);
        expect(textOf(measured)).not.toContain(E);
        expect(textOf(measured).replace(/\s+/g, ' ').trim()).toBe('Verylongcaption here');
    });
});

describe('fitLabelText bounded by a shape', () => {
    const font: FontOptions = { fontSize: 10, fontFamily: 'sans-serif' };

    // A shape whose room changes across the anchor: `above` is offered to any band reaching over the
    // anchor, `below` to the bands under it. A pyramid's apex stage and the outer half of a pie wedge are
    // both this shape, and each is drawn from a baseline that is not the block's centre.
    function splitRegion(above: number, below: number): FitRegion {
        return {
            spanAt: (top) => {
                const half = (top < 0 ? above : below) / 2;
                return [-half, half];
            },
            extentAbove: 40,
            extentBelow: 40,
        };
    }

    it('wraps each line to the room the shape offers where that line sits', () => {
        // 'AAAA BBBB' is two 40px words. Centred on the anchor the first line lands above it, where the
        // shape offers 40px, so the words cannot share a line; the second line has 200px and keeps its own.
        expect(fitLabelText('AAAA BBBB', { region: splitRegion(40, 200), wrapping: 'on-space' }, font)).toBe(
            'AAAA\nBBBB'
        );
    });

    it('holds every line of a boxed label to the narrowest band its box spans', () => {
        // 'AA BBBBBB' wraps to a 60px-wide block whose second line sits in the 200px band, but the box drawn
        // round it reaches into the 40px band above, so the whole block has to fit the narrower of the two.
        const fit: LabelFit = { region: splitRegion(40, 200), wrapping: 'on-space', overflowStrategy: 'hide' };
        expect(fitLabelText('AA BBBBBB', fit, font)).toBe('AA\nBBBBBB');
        expect(fitLabelText('AA BBBBBB', { ...fit, boxed: true }, font)).toBe('');
        expect(fitLabelText('AA BBBBBB', { ...fit, boxed: true, regionAlign: 'start' }, font)).toBe('AA BBBBBB');
    });

    it('places a rich-text block at the same offset as the plain text it wraps like', () => {
        const fit: LabelFit = { region: splitRegion(40, 200), wrapping: 'on-space', regionAlign: 'start' };
        const plain = fitLabelTextToRegion('AAAA BBBB', fit, font);
        const rich = fitLabelTextToRegion([text('AAAA BBBB')], fit, font);
        expect(plain.offsetY).toBeGreaterThan(0);
        expect(rich.offsetY).toBe(plain.offsetY);
        expect(rich.offsetX).toBe(plain.offsetX);
    });

    it('wraps a block drawn from the anchor downwards to the bands below it', () => {
        // Same shape, but the label is drawn from a top baseline, so both lines sit in the 200px half and
        // the words share a line.
        expect(
            fitLabelText(
                'AAAA BBBB',
                { region: splitRegion(40, 200), regionAlign: 'start', wrapping: 'on-space' },
                font
            )
        ).toBe('AAAA BBBB');
    });

    it('does not let a block drawn downwards use room the shape only offers above the anchor', () => {
        // The mirror case, and the damaging one: the block sits entirely in the 40px half, so it must wrap
        // there rather than reading its width off the half it is never drawn in.
        expect(
            fitLabelText(
                'AAAA BBBB',
                { region: splitRegion(200, 40), regionAlign: 'start', wrapping: 'on-space' },
                font
            )
        ).toBe('AAAA\nBBBB');
    });

    it('marks text it had to drop where the shape narrowed to nothing', () => {
        // A shape can starve a line of width entirely (a wedge's inner end, a pyramid's apex). The wrap
        // stops there, and what it could not place has to be marked like any other overflow.
        const region: FitRegion = {
            spanAt: (_top, bottom) => (bottom <= 20 ? [-50, 50] : [0, 0]),
            extentAbove: 0,
            extentBelow: 100,
        };
        const result = String(
            fitLabelText('AAAA BBBB CCCC DDDD', { region, wrapping: 'on-space', overflowStrategy: 'ellipsis' }, font)
        );
        expect(result.endsWith(E)).toBe(true);
    });

    it('avoids an orphan only after marking text the shape dropped', () => {
        // Moving 'CC' down before marking the dropped third line would cost 'DDD' its last character.
        const region: FitRegion = {
            spanAt: (_top, bottom) => (bottom <= 2 * LINE_HEIGHT ? [-30, 30] : [0, 0]),
            extentAbove: 0,
            extentBelow: 100,
        };
        const fit: LabelFit = { region, regionAlign: 'start', wrapping: 'on-space', overflowStrategy: 'ellipsis' };
        expect(fitLabelText('A B CC DDD EEEEEE', fit, font)).toBe(`A B CC\nDDD${E}`);
    });

    it.each([
        ['fitLabelText', (fit: LabelFit) => String(fitLabelText(`ABAAD AC A DDBCABD ${WIDE_GRAPHEME}X`, fit, font))],
        [
            'fitLabelTextToRegion',
            (fit: LabelFit) => String(fitLabelTextToRegion(`ABAAD AC A DDBCABD ${WIDE_GRAPHEME}X`, fit, font).text),
        ],
        [
            'rich text',
            (fit: LabelFit) =>
                textOf(fitLabelText([text(`ABAAD AC A DDBCABD ${WIDE_GRAPHEME}X`)], fit, font) as MeasuredSegment[]),
        ],
    ])('%s avoids an orphan the ellipsis leaves on the last line', (_, fitText) => {
        const region: FitRegion = { spanAt: () => [-85, 85], extentAbove: 0, extentBelow: 2 * LINE_HEIGHT };
        const fit: LabelFit = { region, regionAlign: 'start', wrapping: 'on-space', overflowStrategy: 'ellipsis' };
        expect(fitText(fit)).toBe(`ABAAD AC\nA DDBCABD${E}`);
    });

    it.each([
        ['fitLabelText', (source: string, fit: LabelFit) => String(fitLabelText(source, fit, font))],
        [
            'fitLabelTextToRegion',
            (source: string, fit: LabelFit) => String(fitLabelTextToRegion(source, fit, font).text),
        ],
        [
            'rich text',
            (source: string, fit: LabelFit) => textOf(fitLabelText([text(source)], fit, font) as MeasuredSegment[]),
        ],
        [
            'rich text broken between segments',
            (source: string, fit: LabelFit) => {
                const [first, rest] = source.split('\n');
                return textOf(fitLabelText([text(`${first}\n`), text(rest)], fit, font) as MeasuredSegment[]);
            },
        ],
    ])('%s never moves a word across an explicit line break', (_, fitText) => {
        const fit = (lines: number): LabelFit => ({
            region: { spanAt: () => [-45, 45], extentAbove: 0, extentBelow: lines * LINE_HEIGHT },
            regionAlign: 'start',
            wrapping: 'on-space',
            overflowStrategy: 'ellipsis',
        });
        expect(fitText('AA BB C\nD', fit(5))).toBe('AA BB C\nD');
        expect(fitText('AA BB C\nDDDD EEEEEEEEE', fit(2))).toBe(`AA BB C\nDDDD EEE${E}`);
    });

    it('sizes a band from one line, not from the whole of a multi-line source', () => {
        // A wide top row and a narrow one below it, and a source that already carries its own line break.
        // Each line has to be measured against the row it lands in; taking the band from the block's whole
        // height puts the first line in the narrow row and mangles text that had room to spare.
        const region: FitRegion = {
            spanAt: (_top, bottom) => (bottom <= LINE_HEIGHT ? [-100, 100] : [-10, 10]),
            extentAbove: 0,
            extentBelow: 2 * LINE_HEIGHT,
        };
        expect(
            fitLabelText(
                'AAAABBBB\nX',
                { region, regionAlign: 'start', wrapping: 'on-space', overflowStrategy: 'ellipsis' },
                font
            )
        ).toBe('AAAABBBB\nX');
    });

    it('terminates on a region that reports an unbounded extent', () => {
        // FitRegion is a public contract, so a region may report unbounded room. Text that can never fit
        // whole never satisfies the early exit, so the search over line counts has to be bounded by the
        // source rather than by the room.
        const region: FitRegion = {
            spanAt: () => [-CHAR_WIDTH / 2, CHAR_WIDTH / 2],
            extentAbove: Infinity,
            extentBelow: Infinity,
        };
        const result = String(
            fitLabelText('AAAA BBBB', { region, wrapping: 'on-space', overflowStrategy: 'ellipsis' }, font)
        );
        expect(result.length).toBeGreaterThan(0);
    });

    it('centres the block where the room is when the shape is lopsided about the anchor', () => {
        // All the room lies to the left of the anchor: a block centred on the anchor could only use twice
        // the 10px on its right, so the fit moves it into the 100px the shape actually offers.
        const region: FitRegion = {
            spanAt: () => [-110, 10],
            extentAbove: 20,
            extentBelow: 20,
        };
        const fitted = fitLabelTextToRegion('AAAA BBBB', { region, wrapping: 'on-space' }, font);
        expect(fitted.text).toBe('AAAA BBBB');
        expect(fitted.offsetX).toBe(-50);
    });

    it('cuts a word that will not fit to the width of the line it lands on', () => {
        // A narrow top row over a wide one, and a word too wide for the row the wrap is closing: the word
        // moves to the row below, so it is cut to that row's width and not to the one it left.
        const region: FitRegion = {
            spanAt: (_top, bottom) => (bottom <= LINE_HEIGHT ? [-25, 25] : [-45, 45]),
            extentAbove: 0,
            extentBelow: 2 * LINE_HEIGHT,
        };
        expect(
            fitLabelText(
                'AAAA BBBBBBBB',
                { region, regionAlign: 'start', wrapping: 'on-space', overflowStrategy: 'ellipsis' },
                font
            )
        ).toBe('AAAA\nBBBBBBBB');
    });

    it("hides a 'hide' label whose word was dropped by a band with no room, not only a truncated one", () => {
        // The second row has no width, so the word that wraps onto it is dropped without an ellipsis.
        const region: FitRegion = {
            spanAt: (_top, bottom) => (bottom <= LINE_HEIGHT ? [-45, 45] : [0, 0]),
            extentAbove: 0,
            extentBelow: 2 * LINE_HEIGHT,
        };
        const fit = { region, regionAlign: 'start', wrapping: 'on-space', overflowStrategy: 'hide' } as const;
        expect(fitLabelText('AAAAA BBBBB', fit, font)).toBe('');
        expect(fitLabelText('AAAAA', fit, font)).toBe('AAAAA');
    });

    it('keeps a block that wrapped shorter than it was measured for where a movable label can draw it', () => {
        // Wide above the anchor, narrow at and below it: centred on the anchor a single line has no room,
        // and a two-line block is pushed up into the wide rows, where the text fits on one line after all.
        const region: FitRegion = {
            spanAt: (_top, bottom) => (bottom <= 0 ? [-50, 50] : [-10, 10]),
            extentAbove: 3 * LINE_HEIGHT,
            extentBelow: LINE_HEIGHT,
        };
        const fit = { region, wrapping: 'on-space', overflowStrategy: 'hide' } as const;
        const fitted = fitLabelTextToRegion('AAAA BBBB', fit, font);
        expect(fitted.text).toBe('AAAA BBBB');
        expect(fitted.offsetY).toBe(-LINE_HEIGHT / 2);
        // A caller drawing at the anchor cannot take that layout, so for it the label stays hidden.
        expect(fitLabelText('AAAA BBBB', fit, font)).toBe('');
    });

    it.each([
        ['center', 0],
        ['start', LINE_HEIGHT],
        ['end', -LINE_HEIGHT],
    ] as const)(
        'aligns a block that fills its maxHeight to %s when the shape has room around it',
        (regionAlign, offsetY) => {
            const region: FitRegion = {
                spanAt: () => [-50, 50],
                extentAbove: 3 * LINE_HEIGHT,
                extentBelow: 3 * LINE_HEIGHT,
            };
            const fit = {
                region,
                maxWidth: 50,
                maxHeight: 2 * LINE_HEIGHT,
                regionAlign,
                wrapping: 'on-space',
                overflowStrategy: 'hide',
            } as const;
            const fitted = fitLabelTextToRegion('AAAA BBBB', fit, font);
            expect(fitted.text).toBe('AAAA\nBBBB');
            expect(fitted.offsetY).toBe(offsetY);
        }
    );

    it('fits a lopsided shape at the anchor for a caller that cannot move the label', () => {
        // The same region, through the API that returns text alone: an offset it cannot report must not be
        // taken, or the text is fitted to room the label is never drawn in.
        const region: FitRegion = {
            spanAt: () => [-110, 10],
            extentAbove: 20,
            extentBelow: 20,
        };
        const fitted = fitLabelText('AAAA BBBB', { region, wrapping: 'on-space' }, font);
        expect(fitted).toBe('AAAA\nBBBB');
    });

    it('does not end a block on an ellipsis wider than the band it lands in', () => {
        // Real fonts draw the ellipsis wider than a letter, so a band can hold a character but not the mark.
        canvasMetrics.ellipsisExtra = 14;
        cachedTextMeasurer.clear();
        try {
            const region: FitRegion = {
                spanAt: (_top, bottom) => (bottom <= 2 * LINE_HEIGHT ? [-25, 25] : [-9, 9]),
                extentAbove: 0,
                extentBelow: 3 * LINE_HEIGHT,
            };
            const fit = { region, regionAlign: 'start', wrapping: 'on-space', overflowStrategy: 'ellipsis' } as const;
            expect(fitLabelText('AAAA BBBB CCCC', fit, font)).toBe(`AAAA\nBB${E}`);
        } finally {
            canvasMetrics.ellipsisExtra = 0;
            cachedTextMeasurer.clear();
        }
    });

    describe('in a shape one line tall', () => {
        const region: FitRegion = {
            spanAt: () => [-25, 25],
            extentAbove: LINE_HEIGHT / 2,
            extentBelow: LINE_HEIGHT / 2,
        };

        it.each([
            ['fitLabelText', (fit: LabelFit) => fitLabelText('AAAA BBBB', fit, font)],
            ['fitLabelTextToRegion', (fit: LabelFit) => fitLabelTextToRegion('AAAA BBBB', fit, font).text],
        ])('%s keeps a preserved block whole', (_, fitText) => {
            expect(fitText({ region, wrapping: 'on-space' })).toBe('AAAA\nBBBB');
        });

        it('keeps a preserved rich-text block whole', () => {
            const fitted = fitLabelText([text('AAAA BBBB')], { region, wrapping: 'on-space' }, font);
            expect(textOf(fitted as MeasuredSegment[])).toBe('AAAA\nBBBB');
        });

        it('keeps an image taller than the shape in a preserved rich-text block', () => {
            const segments = [text('AA '), image('flag', { width: 20, height: 30 })];
            const fitted = fitLabelText(segments, { region, wrapping: 'on-space' }, font) as MeasuredSegment[];
            expect(imageUrls(fitted)).toEqual(['https://example.com/flag.png']);
        });

        it.each([
            ['ellipsis', `AAAA${E}`],
            ['hide', ''],
        ] as const)('still holds a %s block to the shape', (overflowStrategy, expected) => {
            expect(fitLabelText('AAAA BBBB', { region, wrapping: 'on-space', overflowStrategy }, font)).toBe(expected);
        });
    });

    describe('overflowing a shape that offers nothing below its last row', () => {
        // Two rows, 50px then 90px, and no room past them, as a probed wedge reports.
        const region: FitRegion = {
            spanAt: (_top, bottom) => {
                if (bottom <= LINE_HEIGHT) return [-25, 25];
                return bottom <= 2 * LINE_HEIGHT ? [-45, 45] : [0, 0];
            },
            extentAbove: 0,
            extentBelow: 2 * LINE_HEIGHT,
        };
        const fit: LabelFit = { region, regionAlign: 'start', wrapping: 'on-space' };
        const source = 'AAAA BBBB CCCC DDDD EEEE FFFF';
        const wrapped = 'AAAA\nBBBB CCCC\nDDDD EEEE\nFFFF';

        it('wraps preserved lines past the shape at the width of its last row when the block hangs', () => {
            const fitted = fitLabelTextToRegion(source, fit, font, false, 'hang');
            expect(fitted.text).toBe(wrapped);
            // The block hangs from the top of the shape rather than centring on it.
            expect(fitted.offsetY).toBe(2 * LINE_HEIGHT);
        });

        it('keeps the layout preserved rich text already had, as it loses nothing to the shape', () => {
            const fitted = fitLabelTextToRegion([text(source)], fit, font, false, 'hang');
            expect(textOf(fitted.text as MeasuredSegment[])).toBe('AAAA\nBBBB CCCC\nDDDD EEEE FFFF');
            expect(fitted.offsetY).toBe(LINE_HEIGHT);
        });
    });
});

describe('a preserved block in a shape', () => {
    const font: FontOptions = { fontSize: 10, fontFamily: 'sans-serif' };
    const asText = (fitted: NormalisedTextOrSegments) =>
        isArray(fitted) ? textOf(fitted as MeasuredSegment[]) : String(fitted);

    /** Rows of LINE_HEIGHT with the given widths, top to bottom, the anchor `extentAbove` below the first. */
    function rowsRegion(widths: number[], extentAbove: number): FitRegion {
        const extentBelow = widths.length * LINE_HEIGHT - extentAbove;
        return {
            spanAt: (top, bottom) => {
                if (top < -extentAbove || bottom > extentBelow) return [0, 0];
                const first = Math.floor((top + extentAbove) / LINE_HEIGHT);
                const last = Math.ceil((bottom + extentAbove) / LINE_HEIGHT) - 1;
                const half = Math.min(...widths.slice(first, last + 1)) / 2;
                return [-half, half];
            },
            extentAbove,
            extentBelow,
        };
    }

    describe.each([
        ['plain', (source: string): NormalisedTextOrSegments => source],
        ['rich', (source: string): NormalisedTextOrSegments => [text(source)]],
    ])('as %s text', (_, input) => {
        // Narrower above the anchor than below and offset to the right of it, so a movable block shifts.
        const lopsided: FitRegion = {
            spanAt: (top) => (top < 0 ? [-20, 60] : [-50, 50]),
            extentAbove: 40,
            extentBelow: 40,
        };

        it.each([
            ['center', false, false, 'AAAA\nBBBB CCCC', 0, 0],
            ['start', false, false, 'AAAA BBBB\nCCCC', 0, 20],
            ['end', true, false, 'AAAA\nBBBB\nCCCC', 0, -10],
            ['center', true, true, 'AAAA\nBBBB\nCCCC', 0, 0],
        ] as const)(
            'that fits keeps the layout it fits in at %s (anchored %s, boxed %s)',
            (regionAlign, anchored, boxed, expected, offsetX, offsetY) => {
                const fit: LabelFit = { region: lopsided, regionAlign, boxed, wrapping: 'on-space' };
                for (const overflowPlacement of ['centre', 'hang', 'none'] as const) {
                    const fitted = fitLabelTextToRegion(
                        input('AAAA BBBB CCCC'),
                        fit,
                        font,
                        anchored,
                        overflowPlacement
                    );
                    expect(asText(fitted.text)).toBe(expected);
                    expect([fitted.offsetX, fitted.offsetY]).toEqual([offsetX, offsetY]);
                }
            }
        );
    });

    it.each([
        ['center', 'AAAA\nBBBB\nCCCC DDDD\nEEEE', 0],
        ['start', 'AAAA BBBB\nCCCC DDDD\nEEEE', 30],
        ['end', 'AAAA\nBBBB\nCCCC\nDDDD\nEEEE', -50],
    ] as const)(
        'too tall is placed on the anchor at %s, rows outside the shape at its edge rows',
        (regionAlign, expected, offsetY) => {
            const fit: LabelFit = { region: rowsRegion([60, 100], LINE_HEIGHT), regionAlign, wrapping: 'on-space' };
            const fitted = fitLabelTextToRegion('AAAA BBBB CCCC DDDD EEEE', fit, font, true);
            expect(fitted.text).toBe(expected);
            expect(fitted.offsetY).toBe(offsetY);
        }
    );

    it("too tall hangs from the shape's top for a caller drawing at the offset", () => {
        const fit: LabelFit = { region: rowsRegion([60, 100], LINE_HEIGHT), wrapping: 'on-space' };
        const fitted = fitLabelTextToRegion('AAAA BBBB CCCC DDDD EEEE', fit, font, true, 'hang');
        expect(fitted.text).toBe('AAAA\nBBBB CCCC\nDDDD EEEE');
        expect(fitted.offsetY).toBe(LINE_HEIGHT / 2);
    });

    it('too tall wraps each row for every shorter block it may be drawn as, so the last wrap draws its own height', () => {
        // Wrapped for where it lands in a four-row block, 'CC DD' would land in the 40px row of the five it draws.
        const fit: LabelFit = { region: rowsRegion([40, 50, 20], 30), wrapping: 'on-space' };
        const fitted = fitLabelTextToRegion('AA BB CC DD EE', fit, font, true);
        expect(fitted.text).toBe('AA\nBB\nCC\nDD\nEE');
        expect(fitted.offsetY).toBe(0);
    });

    it.each([
        ['center', 'AA\nBB\nCC\nDD EE\nFF GG', 0],
        ['start', 'AA\nBB CC DD\nEE FF GG', 30],
    ] as const)(
        'too tall holds rows above an apex to its first row with room at %s',
        (regionAlign, expected, offsetY) => {
            const fit: LabelFit = { region: rowsRegion([0, 40, 80], 30), regionAlign, wrapping: 'on-space' };
            const fitted = fitLabelTextToRegion('AA BB CC DD EE FF GG', fit, font, true);
            expect(fitted.text).toBe(expected);
            expect(fitted.offsetY).toBe(offsetY);
        }
    );

    it.each(['start', 'end'] as const)(
        'that drops an image too wide for it stays where it fits at %s',
        (regionAlign) => {
            const region: FitRegion = { spanAt: () => [-25, 25], extentAbove: 30, extentBelow: 30 };
            const fit: LabelFit = { region, regionAlign, maxWidth: 40, wrapping: 'on-space' };
            const segments = [text('AA BB CC '), image('wide', { width: 80, height: 10 })];
            const fitted = fitLabelTextToRegion(segments, fit, font, true);
            expect(imageUrls(fitted.text as MeasuredSegment[])).toEqual([]);
            expect(textOf(fitted.text as MeasuredSegment[])).toBe('AA\nBB\nCC ');
            expect(fitted.offsetY).toBe(0);
        }
    );

    it('too tall with an image taller than a row holds its rows to the height the block is drawn at', () => {
        // Widening from 20px at the top to 80px at the bottom, so an image line's room depends on the block height.
        const region: FitRegion = {
            spanAt: (top, bottom) => {
                if (top < -30 || bottom > 30) return [0, 0];
                const half = (20 + top + 30) / 2;
                return [-half, half];
            },
            extentAbove: 30,
            extentBelow: 30,
        };
        const segments = [image('icon', { width: 20, height: 70 }), text(' 1')];
        const fitted = fitLabelTextToRegion(segments, { region, wrapping: 'on-space' }, font, true);
        expect(imageUrls(fitted.text as MeasuredSegment[])).toEqual(['https://example.com/icon.png']);
        expect(textOf(fitted.text as MeasuredSegment[])).toBe('\n 1');
        expect(fitted.offsetY).toBe(0);
    });

    it('too tall and boxed holds every line to the narrowest open row the box spans', () => {
        const fit: LabelFit = { region: rowsRegion([0, 60, 100], 30), boxed: true, wrapping: 'on-space' };
        expect(fitLabelText('AA BB CC DD EE FF GG', fit, font)).toBe('AA BB\nCC DD\nEE FF\nGG');
    });

    it('too tall for any candidate the anchor can draw is laid out where it is drawn', () => {
        // 'AA BB CC' fits the 100px row of a one-line block but lands in the 60px row of a two-line one.
        const fit: LabelFit = { region: rowsRegion([60, 100, 30], 30), wrapping: 'on-space' };
        expect(fitLabelText('AA BB CC DD EE', fit, font)).toBe('AA BB\nCC\nDD\nEE');
    });

    it('keeps its text when a hoisted keep block image overflows the shape', () => {
        // The trailing image wraps under 'Shop' into a 40px row of its own: 80px, over the 60px shape.
        const segments: ContentSegment[] = [
            image('lead', { width: 40, height: 40, block: true }),
            text('Shop'),
            image('trail', { width: 40, height: 40, block: true, overflowStrategy: 'keep' }),
        ];
        const fit: LabelFit = { region: rowsRegion([110, 110, 110], 30), maxWidth: 110, wrapping: 'on-space' };
        const fitted = fitLabelTextToRegion(segments, fit, baseFont);
        expect(textOf(fitted.text as MeasuredSegment[])).toContain('Shop');
    });
});

describe('wrapping fits each line as drawn, not by the sum of its characters', () => {
    const font: FontOptions = { fontSize: 10, fontFamily: 'joined-metrics' };

    const withJoin = (join: number) => {
        canvasMetrics.join = join;
        cachedTextMeasurer.clear();
        return createMockMeasurer(CHAR_WIDTH, join);
    };

    afterEach(() => withJoin(0));

    it('keeps a label whose drawn width fits although its characters sum wider', () => {
        withJoin(-1);
        // '305.9M' draws at 55px; its characters sum to 60px.
        expect(fitLabelText('305.9M', { maxWidth: 58, wrapping: 'never', overflowStrategy: 'ellipsis' }, font)).toBe(
            '305.9M'
        );
    });

    it('wraps a line whose characters sum within the width but whose drawn width does not', () => {
        withJoin(2);
        // 'Hi there' sums to 80px but draws at 94px.
        expect(wrapLines('Hi there', { font, maxWidth: 85 })).toEqual(['Hi', 'there']);
    });

    it('breaks a word where its drawn width stops fitting', () => {
        withJoin(2);
        // 'abcdef' sums to 60px but draws at 70px; 'abcde' draws at 58px.
        expect(wrapLines('abcdef', { font, maxWidth: 65, textWrap: 'always' })).toEqual(['abcde', 'f']);
    });

    it('never draws a line wider than the width, for generated text and widths', () => {
        const random = seedMulberryRandom(18632);
        for (const join of [-3, -1, 1, 3]) {
            const measurer = withJoin(join);
            for (const textWrap of ['never', 'on-space', 'always', 'hyphenate'] as const) {
                for (let n = 0; n < 100; n++) {
                    const words = generateWords(random);
                    const maxWidth = 30 + Math.floor(random() * 90);
                    const lines = wrapLines(words, { font, maxWidth, textWrap });
                    const context = `${JSON.stringify(words)} in ${maxWidth}px, ${textWrap}, join ${join}`;
                    expect(lines.length === 1 && lines[0] === words, context).toBe(
                        measurer.textWidth(words) <= maxWidth
                    );
                    for (const line of lines) {
                        expect(measurer.textWidth(line), `${context}: ${JSON.stringify(line)}`).toBeLessThanOrEqual(
                            maxWidth
                        );
                    }
                }
            }
        }
    });

    it('measures a long label in time linear in its length, however many lines it breaks into', () => {
        const label = 'abcdefghij'.repeat(40);
        const textWidth = vi.spyOn(cachedTextMeasurer(font), 'textWidth');
        expect(wrapLines(label, { font, maxWidth: 50, textWrap: 'always' })).toHaveLength(80);
        const measured = textWidth.mock.calls.reduce((sum, [measuredText]) => sum + measuredText.length, 0);
        // Measuring each remaining suffix whole costs about 18 000 characters here.
        expect(measured).toBeLessThan(8 * label.length);
    });

    it('keeps every character, once, when breaking words, for generated text and widths', () => {
        const random = seedMulberryRandom(18633);
        const letters = (wrapped: string) => wrapped.replaceAll(' ', '');
        for (const join of [-3, -1, 1, 3]) {
            withJoin(join);
            for (const textWrap of ['always', 'hyphenate'] as const) {
                for (let n = 0; n < 100; n++) {
                    const words = generateWords(random);
                    const maxWidth = 30 + Math.floor(random() * 90);
                    const lines = wrapLines(words, { font, maxWidth, textWrap });
                    const rejoined = lines.map((line) => line.replace(/-$/, '')).join('');
                    expect(letters(rejoined), `${JSON.stringify(words)} in ${maxWidth}px, ${textWrap}`).toBe(
                        letters(words)
                    );
                }
            }
        }
    });
});

describe('bounds the wrapping cost of a very long label', () => {
    const font = { fontSize: 12 };

    it('segments each source line once rather than re-segmenting the remainder per row', () => {
        const label = 'ab '.repeat(2000);
        segmentedChars.total = 0;
        const lines = wrapLines(label, { font, maxWidth: 90 });
        expect(lines.length).toBeGreaterThan(100);
        expect(segmentedChars.total).toBeGreaterThan(label.length / 2);
        expect(segmentedChars.total).toBeLessThan(label.length * 4);
    });

    it('stays bounded when each wrap point orphans a combining mark from its base space', () => {
        const label = 'ab  \u0301'.repeat(2000);
        segmentedChars.total = 0;
        const lines = wrapLines(label, { font, maxWidth: 90 });
        expect(lines.length).toBeGreaterThan(100);
        expect(segmentedChars.total).toBeGreaterThan(label.length / 2);
        expect(segmentedChars.total).toBeLessThan(label.length * 4);
    });

    it('wraps a long rotated label in time linear in its length', () => {
        const rotated = { rotation: 45, width: 120, height: 120 };
        const segmentsFor = (repeats: number) => {
            segmentedChars.total = 0;
            fitLabelText('ab '.repeat(repeats), { wrapping: 'on-space', overflowStrategy: 'ellipsis', rotated }, font);
            return segmentedChars.total;
        };
        const single = segmentsFor(2000);
        const double = segmentsFor(4000);
        // Whole-label wraps are bounded by box geometry, not length, so doubling the label doubles the segmentation;
        // per-row re-segmentation would quadruple it. A ratio is box-independent, unlike a fixed char multiplier.
        expect(single).toBeGreaterThan(6000);
        expect(double / single).toBeLessThan(3);
    });

    it.each(['ellipsis', 'hide'] as const)(
        'clips a very long label to the same lines as a shorter overflowing prefix (%s)',
        (overflow) => {
            const options = { font, maxWidth: 90, maxHeight: 65, overflow };
            const long = wrapLines('ab '.repeat(2000), options);
            const prefix = wrapLines('ab '.repeat(40), options);
            expect(long).toEqual(prefix);
        }
    );

    it('keeps grapheme boundaries wrapping a long combining-mark label across many rows', () => {
        const label = 'e\u0301 '.repeat(300);
        const lines = wrapLines(label, { font, maxWidth: 65 });
        expect(lines.length).toBeGreaterThan(50);
        for (const line of lines) {
            expect(hasOrphanedCombiningMark(line)).toBe(false);
            expect(mockMeasurer.textWidth(line)).toBeLessThanOrEqual(65);
        }
    });
});
