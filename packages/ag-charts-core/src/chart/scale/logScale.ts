import type { AgNumericValue } from 'ag-charts-types';

import { findMinMax, findRangeExtent } from '../../data/numberArray';
import { isInteger } from '../../data/numbers';
import { checkRenderDeadline } from '../../time/renderDeadline';
import { createTicks, isDenseInterval, range } from '../../time/ticks';
import type { ScaleTickParams, ScaleTickResult } from '../../types/scales';
import { ContinuousScale } from './continuousScale';
import { filterVisibleTicks } from './scaleUtil';

const logFunctions: Record<number, (base: number, x: number) => number> = {
    2: (_base, x) => Math.log2(x),
    [Math.E]: (_base, x) => Math.log(x),
    10: (_base, x) => Math.log10(x),
};

const DEFAULT_LOG = (base: number, x: number) => Math.log(x) / Math.log(base);

function log(base: number, domain: number[], x: number) {
    const start = Math.min(...domain);
    const fn = logFunctions[base] ?? DEFAULT_LOG;
    return start >= 0 ? fn(base, x) : -fn(base, -x);
}

const powFunctions: Record<number, (base: number, x: number) => number> = {
    [Math.E]: (_base, x) => Math.exp(x),
    10: (_base, x) => (x >= 0 ? 10 ** x : 1 / 10 ** -x),
};

const DEFAULT_POW = (base: number, x: number) => base ** x;

function pow(base: number, domain: number[], x: number) {
    const start = Math.min(...domain);
    const fn = powFunctions[base] ?? DEFAULT_POW;
    return start >= 0 ? fn(base, x) : -fn(base, -x);
}

export class LogScale extends ContinuousScale<number> {
    static override is(value: unknown): value is LogScale {
        return value instanceof LogScale;
    }

    readonly type = 'log';

    public constructor(d: number[] = [1, 10], r: number[] = [0, 1]) {
        super(d, r);
    }

    override convert(value: AgNumericValue, options?: { clamp?: boolean }) {
        const position = super.convert(value, options);
        if (options?.clamp != null || Number.isFinite(position)) return position;
        // Zero transforms to an infinity, so it falls back to the range edge.
        return super.convert(value, { clamp: true });
    }

    override transform(this: LogScale, x: number) {
        const [min, max] = findMinMax(this.domain);
        if (min >= 0 !== max >= 0) return Number.NaN;
        return min >= 0 ? Math.log(x) : -Math.log(-x);
    }

    override transformInvert(this: LogScale, x: number) {
        const [min, max] = findMinMax(this.domain);
        if (min >= 0 !== max >= 0) return Number.NaN;
        return min >= 0 ? Math.exp(x) : -Math.exp(-x);
    }

    toDomain(d: number): number {
        return d;
    }

    base = 10;

    private readonly log = (x: number) => log(this.base, this.domain, x);
    private readonly pow = (x: number) => pow(this.base, this.domain, x);

    override niceDomain(ticks: ScaleTickParams<number>, domain: number[] = this.domain): number[] {
        if (domain.length < 2) return [];

        // Log scales narrow bigint to Number (AC #9); generateTicks passes the raw dataDomain here before the
        // scale's setter narrows it, so a bigint endpoint would otherwise throw under Math.log/Math.floor.
        domain = domain.map(Number);

        const { base } = this;
        const [d0, d1] = domain;

        const roundStart = d0 > d1 ? Math.ceil : Math.floor;
        const roundStop = d0 > d1 ? Math.floor : Math.ceil;

        const n0 = pow(base, domain, roundStart(log(base, domain, d0)));
        const n1 = pow(base, domain, roundStop(log(base, domain, d1)));

        return [ticks.nice[0] ? n0 : domain[0], ticks.nice[1] ? n1 : domain[1]];
    }

    override ticks(
        { interval, tickCount = ContinuousScale.defaultTickCount }: ScaleTickParams<number>,
        domain: number[] = this.domain,
        visibleRange?: [number, number]
    ): ScaleTickResult<number> | undefined {
        if (domain == null || domain.length < 2 || tickCount < 1) {
            return;
        }
        // See niceDomain: narrow a raw bigint domain to Number before Math.min/Math.log.
        domain = domain.map(Number);
        const base = this.base;
        const [d0, d1] = domain;

        const start = Math.min(d0, d1);
        const stop = Math.max(d0, d1);

        let p0 = this.log(start);
        let p1 = this.log(stop);

        let intervalIgnored: boolean | undefined;
        if (interval != null && interval !== 0 && !Number.isNaN(interval)) {
            const inBounds = (tick: number) => tick >= start && tick <= stop;
            const step = Math.min(Math.abs(interval), Math.abs(p1 - p0));
            const { ticks: rangeTicks, count, firstTickIndex } = range(p0, p1, step, visibleRange, this.renderDeadline);
            const ticks = rangeTicks.map(this.pow).filter(inBounds);

            if (!isDenseInterval(ticks.length, this.getPixelRange(), this.logger)) {
                return { ticks, count, firstTickIndex };
            }
            intervalIgnored = true;
        }

        // If base is a float or the difference between p1 and p0 is large,
        // returns ticks in the format [10^1, 10^2, 10^3, 10^4, ...].
        if (!isInteger(base) || p1 - p0 >= tickCount) {
            const step = Math.min(p1 - p0, tickCount);
            const { ticks, count, firstTickIndex } = createTicks(
                p0,
                p1,
                step,
                undefined,
                undefined,
                visibleRange,
                this.renderDeadline
            );
            const result: ScaleTickResult<number> = { ticks: ticks.map(this.pow), count, firstTickIndex };
            if (intervalIgnored) result.intervalIgnored = true;
            return result;
        }

        const ticks: number[] = [];
        const isPositive = start > 0;
        p0 = Math.floor(p0) - 1;
        p1 = Math.round(p1) + 1;

        const { renderDeadline } = this;
        const availableSpacing = findRangeExtent(this.range) / tickCount;
        let lastTickPosition = Infinity;
        for (let p = p0; p <= p1; p++) {
            const nextMagnitudeTickPosition = this.convert(this.pow(p + 1), { clamp: true });
            for (let k = 1; k < base; k++) {
                if ((k & 1023) === 0) checkRenderDeadline(renderDeadline);
                const q = isPositive ? k : base - k + 1;
                const t = this.pow(p) * q;
                const tickPosition = this.convert(t, { clamp: true });
                const prevSpacing = Math.abs(lastTickPosition - tickPosition);
                const nextSpacing = Math.abs(tickPosition - nextMagnitudeTickPosition);
                const fits = prevSpacing >= availableSpacing && nextSpacing >= availableSpacing;
                if (t >= start && t <= stop && (k === 1 || fits || ticks.length === 0)) {
                    ticks.push(t);
                    lastTickPosition = tickPosition;
                }
            }
        }

        const result: ScaleTickResult<number> = filterVisibleTicks(ticks, isPositive, visibleRange);
        if (intervalIgnored) result.intervalIgnored = true;
        return result;
    }
}
