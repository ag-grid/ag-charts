#!/usr/bin/env node
/* eslint-disable no-console */
// The smallest chart-library regression each row can detect (README.md, "Sensitivity").
//
//   node packages/ag-charts-demos/e2e/benchmark/sensitivity.mjs --aa <a-a-dir> --profile <profile-dir> \
//       --inject <dir>:<spin-ms> [--inject <dir>:<spin-ms> ...] [--out <file.md>]
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = { inject: [] };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i += 2) {
    const [flag, value] = [argv[i], argv[i + 1]];
    if (flag === '--inject') {
        const at = value.lastIndexOf(':');
        args.inject.push({ dir: value.slice(0, at), spinMs: Number(value.slice(at + 1)) });
    } else args[flag.replace(/^--/, '')] = value;
}
if (!args.aa || !args.profile) throw new Error('--aa and --profile are required');

const median = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const key = (example, row) =>
    [example.replace('showcase-', ''), row.testCase, ...Object.values(row.params)].join(' / ');

/** Per row, one entry per pass report: the pass's rows, keyed. */
function passes(dir, side) {
    return readdirSync(dir)
        .filter((name) => (side ? name.startsWith(`${side}-run`) : /^(base|compare)-run\d+\.json$/.test(name)))
        .sort()
        .map((name) => {
            const report = JSON.parse(readFileSync(join(dir, name), 'utf8'));
            const rows = new Map();
            for (const [example, entry] of Object.entries(report.examples)) {
                for (const row of entry.data.results) rows.set(key(example, row), row);
            }
            return rows;
        });
}

/** Every way to split the same-build passes into two halves: the largest gap between their medians. */
function splitFloor(perPass) {
    const n = perPass.length;
    const half = Math.floor(n / 2);
    let worst = { pct: 0, ms: 0 };
    const pick = (mask) => perPass.filter((_, i) => mask & (1 << i));
    for (let mask = 0; mask < 1 << n; mask++) {
        if (countBits(mask) !== half || !(mask & 1)) continue;
        const a = median(pick(mask));
        const b = median(pick(((1 << n) - 1) & ~mask));
        const ms = Math.abs(a - b);
        worst = { pct: Math.max(worst.pct, ms / Math.min(a, b)), ms: Math.max(worst.ms, ms) };
    }
    return worst;
}
const countBits = (mask) => mask.toString(2).replace(/0/g, '').length;

const aa = passes(args.aa);
const profiled = passes(args.profile, 'base');
const rows = [...aa[0].keys()];
const lines = [
    '| Row | Untraced median ms | Library ms (upper bound) | Floor % / ms | Updates | ' +
        args.inject.map(({ spinMs }) => `${spinMs} ms/update: injected → measured ms (ratio)`).join(' | ') +
        ' | Smallest detectable library regression |',
    '|---|---:|---:|---:|---:|' + args.inject.map(() => '---:|').join('') + '---|',
];
for (const row of rows) {
    const runMedians = aa
        .map((pass) => pass.get(row))
        .filter(Boolean)
        .map((r) => median(r.timings));
    const untraced = median(runMedians);
    const floor = splitFloor(runMedians);
    const floorMs = Math.max(floor.ms, floor.pct * untraced);
    const profile = profiled.map((pass) => pass.get(row)).find((r) => r?.libraryMs?.length);
    const share = profile ? median(profile.libraryMs) / median(profile.timings) : null;
    const libraryMs = share == null ? null : share * untraced;
    const cells = [];
    const ratios = [];
    let updates = null;
    for (const { dir, spinMs } of args.inject) {
        const base = passes(dir, 'base')
            .map((pass) => pass.get(row))
            .filter(Boolean);
        const slow = passes(dir, 'compare')
            .map((pass) => pass.get(row))
            .filter(Boolean);
        if (base.length === 0 || slow.length === 0) {
            cells.push('—');
            continue;
        }
        updates = median(slow.flatMap((r) => r.updates));
        const injected = updates * spinMs;
        const measured = median(slow.map((r) => median(r.timings))) - median(base.map((r) => median(r.timings)));
        const ratio = injected > 0 ? measured / injected : null;
        if (ratio != null && injected >= 2 * floorMs) ratios.push(ratio);
        cells.push(`${injected.toFixed(1)} → ${measured.toFixed(1)}${ratio == null ? '' : ` (${ratio.toFixed(2)})`}`);
    }
    // The ratio from an injection well above the floor; a smaller one is mostly noise.
    const ratio = ratios.length ? Math.max(...ratios) : null;
    let smallest = '—';
    if (updates === 0) smallest = 'not measurable (no performUpdate on the path)';
    else if (ratio == null || ratio <= 0.2) smallest = 'not shown (no injection cleared 2× the floor)';
    else {
        const ms = floorMs / ratio;
        smallest =
            `${ms.toFixed(1)} ms` + (libraryMs ? ` (${((ms / libraryMs) * 100).toFixed(0)}% of library time)` : '');
    }
    lines.push(
        `| ${row} | ${untraced.toFixed(1)} | ${libraryMs == null ? '—' : libraryMs.toFixed(1)} | ` +
            `${(floor.pct * 100).toFixed(1)}% / ${floor.ms.toFixed(1)} | ${updates ?? '—'} | ${cells.join(' | ')} | ${smallest} |`
    );
}
const text =
    `A/A: ${args.aa} (${aa.length} passes; floor = largest gap between the medians of any even split)\n` +
    `Profile: ${args.profile}\n\n` +
    lines.join('\n') +
    '\n';
if (args.out) writeFileSync(args.out, text);
process.stdout.write(text);
