import { RenderDeadlineExceededError, setRenderDeadline } from '../../async/renderDeadline';
import type { ScaleTickParams } from '../../types/scales';
import { LogScale } from './logScale';

describe('LogScale', () => {
    test('ticks', () => {
        {
            const scale = new LogScale();
            scale.domain = [100, 1000000];

            const ticks = {
                nice: [true, true],
                interval: undefined,
                tickCount: undefined as number | undefined,
                minTickCount: 0,
                maxTickCount: Infinity,
            };
            expect(scale.ticks(ticks)).toEqual({
                ticks: [100, 1000, 10000, 100000, 1000000],
                count: 5,
                firstTickIndex: 0,
            });

            ticks.tickCount = 4;
            expect(scale.ticks(ticks)).toEqual({
                ticks: [100, 1000, 10000, 100000, 1000000],
                count: 5,
                firstTickIndex: 0,
            });
        }
        {
            const scale = new LogScale();
            scale.domain = [-1000, -10];

            const ticks = {
                nice: [true, true],
                interval: undefined,
                tickCount: undefined,
                minTickCount: 0,
                maxTickCount: Infinity,
            };
            expect(scale.ticks(ticks)).toEqual({
                ticks: [-1000, -300, -100, -30, -10],
                count: 5,
                firstTickIndex: 0,
            });
        }
    });

    describe('should create ticks', () => {
        const CASES = [
            {
                interval: 1,
                domain: [0.1, 10000000],
            },
            {
                interval: -1,
                domain: [-10000000, -0.1],
            },
            {
                interval: 1,
                domain: [-10000000, -0.1],
            },
            {
                interval: 2,
                domain: [0.1, 10000000],
            },
            {
                interval: 3,
                domain: [0.1, 10000000],
            },
            {
                interval: 4,
                domain: [0.1, 10000000],
            },
            {
                interval: 5,
                domain: [0.1, 10000000],
            },
            {
                interval: 6,
                domain: [0.1, 10000000],
            },
            {
                interval: 7,
                domain: [0.1, 10000000],
            },
            {
                interval: 10,
                domain: [0.1, 10000000],
            },
            {
                interval: 0.5,
                domain: [0.1, 10000000],
            },
            {
                interval: 0.1,
                domain: [0.1, 10000000],
            },
            {
                interval: 2,
                domain: [-10000000, -0.1],
            },
            {
                interval: -2,
                domain: [-10000000, -0.1],
            },
            {
                interval: 10,
                domain: [-10000000, -0.1],
            },
            {
                interval: -10,
                domain: [-10000000, -0.1],
            },
        ];

        it.each(CASES)(`for interval: $interval domain: $domain case`, ({ interval, domain }) => {
            const scale = new LogScale();

            const ticks = {
                nice: [true, true],
                interval,
                tickCount: undefined,
                minTickCount: 0,
                maxTickCount: Infinity,
            };

            scale.range = [0, 600];
            scale.domain = scale.niceDomain(ticks, domain);

            // Rounded so the snapshot doesn't depend on the last-place precision of the engine's Math.pow.
            const result = scale.ticks(ticks);
            expect(
                result && { ...result, ticks: result.ticks.map((value) => Number(value.toPrecision(15))) }
            ).toMatchSnapshot();
        });
    });

    test('convert', () => {
        {
            const scale = new LogScale();
            scale.domain = [10, 1000];
            expect(scale.convert(50)).toBe(0.3494850021680094);
        }

        {
            const scale = new LogScale();
            scale.domain = [-1000, -10];
            expect(scale.convert(-50)).toBe(0.6505149978319906);
        }
    });

    it('converts values outside the domain beyond the range, and zero to the range edge', () => {
        const scale = new LogScale([10, 1000]);
        expect(scale.convert(1)).toBeCloseTo(-0.5);
        expect(scale.convert(10000)).toBeCloseTo(1.5);
        expect(scale.convert(0)).toBe(0);
        expect(scale.convert(1, { clamp: true })).toBe(0);
    });

    it('spaces ticks on a non-nice domain as if values outside it were clamped', () => {
        const scale = new LogScale([3, 700]);
        const params = {
            nice: [false, false],
            interval: undefined,
            tickCount: 5,
            minTickCount: 0,
            maxTickCount: Infinity,
        };
        expect(scale.ticks(params)?.ticks).toEqual([3, 10, 30, 100]);
    });

    test('base', () => {
        const expTicks = {
            ticks: [20.085536923187668, 54.598150033144236, 148.4131591025766, 403.4287934927351],
            count: expect.anything(), // Not testing a nice domain, so this is value isn't useful
            firstTickIndex: 0,
        };
        const scale = new LogScale();
        scale.domain = [10, 1000];

        const ticks = {
            nice: [true, true],
            interval: undefined,
            tickCount: undefined,
            minTickCount: 0,
            maxTickCount: Infinity,
        };
        expect(scale.ticks(ticks)).not.toEqual(expTicks);
        scale.base = Math.E;
        expect(scale.ticks(ticks)).toEqual(expTicks);
    });

    test('nice', () => {
        const ticks = {
            nice: [true, true],
            interval: undefined,
            tickCount: undefined,
            minTickCount: 0,
            maxTickCount: Infinity,
        };

        {
            const scale = new LogScale();
            scale.domain = [57, 775];
            expect(scale.niceDomain(ticks)).toEqual([10, 1000]);
        }

        {
            const scale = new LogScale();
            scale.domain = [Math.E * 1.234, Math.E * 5.783];
            scale.base = Math.E;
            const domain = scale.niceDomain(ticks);
            expect(Math.log(domain[0])).toEqual(1);
            expect(Math.log(domain[1])).toEqual(3);
        }
    });

    test('should create ticks within visible range', () => {
        const scale = new LogScale();
        scale.domain = [100, 1000000];

        const ticks = {
            nice: [true, true],
            interval: undefined,
            tickCount: 4,
            minTickCount: 0,
            maxTickCount: Infinity,
        };
        ticks.tickCount = 4;
        expect(scale.ticks(ticks, undefined, [0.25, 0.75])).toEqual({
            ticks: [1000, 10000, 100000],
            count: 5,
            firstTickIndex: 1,
        });
    });

    // Log scales carry a transform, so bigints narrow to Number through the standard path rather
    // than the linear bigint ratio — an accepted limitation.
    describe('convert bigint', () => {
        test('positive bigints match the equivalent number conversion', () => {
            const bigScale = new LogScale();
            bigScale.domain = [1n, 1000n];
            bigScale.range = [0, 100];

            const numScale = new LogScale();
            numScale.domain = [1, 1000];
            numScale.range = [0, 100];

            for (const v of [1n, 10n, 100n, 1000n]) {
                expect(bigScale.convert(v)).toBe(numScale.convert(Number(v)));
            }
        });

        test('a bigint domain narrows so transform spreading stays Number-only', () => {
            const scale = new LogScale();
            scale.domain = [1n, 1000n];

            expect(scale.domain).toEqual([1, 1000]);
            expect(() => scale.convert(10n)).not.toThrow();
        });

        test('niceDomain and ticks accept a raw bigint domain argument without throwing', () => {
            // generateTicks passes the raw dataDomain, which can retain bigint endpoints, to
            // niceDomain/ticks before scale.domain narrows it, so those must tolerate bigints.
            const scale = new LogScale();
            const ticks = {
                nice: [true, true] as [boolean, boolean],
                interval: undefined,
                tickCount: 5 as number | undefined,
                minTickCount: 0,
                maxTickCount: Infinity,
            };

            expect(() => scale.niceDomain(ticks, [1n, 1000n] as unknown as number[])).not.toThrow();
            expect(() => scale.ticks(ticks, [1n, 1000n] as unknown as number[])).not.toThrow();
        });
    });
});

describe('LogScale intervalIgnored', () => {
    const params = (interval: number): ScaleTickParams<number> => ({
        nice: [true, true],
        interval,
        tickCount: 5,
        minTickCount: 0,
        maxTickCount: Infinity,
    });

    function scaleOver(domain: number[], base = 10) {
        const scale = new LogScale();
        scale.domain = domain;
        scale.range = [0, 100];
        scale.base = base;
        return scale;
    }

    // A span of at least `tickCount` decades takes the power-of-ten tick path; fewer decades take the multiples path.
    const tickPaths = [
        { path: 'power-of-ten', domain: [1, 1e6] },
        { path: 'multiples', domain: [1, 100] },
    ];

    test.each(tickPaths)('is set when the interval is too dense on the $path tick path', ({ domain }) => {
        expect(scaleOver(domain).ticks(params(0.001))?.intervalIgnored).toBe(true);
    });

    test.each(tickPaths)('is unset when the interval is honoured on the $path tick path', ({ domain }) => {
        expect(scaleOver(domain).ticks(params(1))?.intervalIgnored).toBeUndefined();
    });

    test('is unset without an interval', () => {
        expect(scaleOver([1, 100]).ticks({ ...params(1), interval: undefined })?.intervalIgnored).toBeUndefined();
    });
});

describe('LogScale render deadline', () => {
    afterEach(() => setRenderDeadline(undefined));

    // A large base on the multiples tick path (base: 1e6, domain under tickCount decades) runs an
    // inner loop to `base`, holding the event loop until the deadline check aborts it.
    const ticksOverLargeBase = () => {
        const scale = new LogScale();
        scale.domain = [1, 10];
        scale.range = [0, 100];
        scale.base = 1e6;
        return scale.ticks({ nice: [true, true], tickCount: 5, minTickCount: 0, maxTickCount: Infinity });
    };

    it('aborts the large-base multiples loop once the deadline has passed', () => {
        setRenderDeadline(performance.now() - 1);
        expect(ticksOverLargeBase).toThrow(RenderDeadlineExceededError);
    });

    it('generates ticks normally when no deadline is set', () => {
        expect(ticksOverLargeBase()?.ticks.length).toBeGreaterThan(0);
    });
});
