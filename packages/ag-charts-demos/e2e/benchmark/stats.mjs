// Statistics shared by summarise.mjs (the gate) and sensitivity.mjs (what the gate can detect).

export const median = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

export const cv = (values) => {
    if (values.length < 2) return null;
    const mean = values.reduce((s, v) => s + v, 0) / values.length;
    const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / (values.length - 1);
    return Math.sqrt(variance) / mean;
};

const countBits = (mask) => mask.toString(2).replace(/0/g, '').length;

/** The largest gap between the medians of any even split of same-build pass medians, in % and ms. */
export function splitFloor(passMedians) {
    const n = passMedians.length;
    const half = Math.floor(n / 2);
    let worst = { pct: 0, ms: 0 };
    const pick = (mask) => passMedians.filter((_, i) => mask & (1 << i));
    for (let mask = 0; mask < 1 << n; mask++) {
        if (countBits(mask) !== half || !(mask & 1)) continue;
        const a = median(pick(mask));
        const b = median(pick(((1 << n) - 1) & ~mask));
        const ms = Math.abs(a - b);
        worst = { pct: Math.max(worst.pct, ms / Math.min(a, b)), ms: Math.max(worst.ms, ms) };
    }
    return worst;
}

/** One stored A/A undersamples the noise's tail, so a change must clear its split floor by half again. */
export const GATE_MARGIN = 1.5;
/**
 * Two slow passes of three move a side's median about 5% on a quiet Mac, rarely enough that a
 * 6-pass floor misses it; the minimum gave no false trip across three held-out same-build runs.
 */
export const GATE_MIN = { pct: 0.06, ms: 1 };

/** The smallest change, in % and ms, that the gate counts, from a stored A/A's pass medians. */
export function gateOf(passMedians) {
    const floor = splitFloor(passMedians);
    return {
        pct: Math.max(GATE_MIN.pct, GATE_MARGIN * floor.pct),
        ms: Math.max(GATE_MIN.ms, GATE_MARGIN * floor.ms),
    };
}

/** The wider of two gates in both % and ms; either may be missing. */
export const widestGate = (a, b) => (a && b ? { pct: Math.max(a.pct, b.pct), ms: Math.max(a.ms, b.ms) } : (a ?? b));

/**
 * A row's stored hosted gate: the median of the per-run gates in hosted-floors.json, so a typical VM sets it and a
 * noisy one widens only its own run's gate (through that run's own same-build side).
 */
export const storedGate = (runs) => ({ pct: median(runs.map((r) => r.pct)), ms: median(runs.map((r) => r.ms)) });

/** Same keys as summarise.mjs, for the stored floors. */
export const rowKey = (example, row) =>
    [example, row.testCase, ...Object.entries(row.params).map(([k, v]) => `${k}=${v}`)].join(' / ');
