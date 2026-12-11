#!/usr/bin/env node
// Summarises a run.mjs results folder as a Markdown table, written to <dir>/summary.md and stdout.
//
//   node packages/ag-charts-demos/e2e/benchmark/summarise.mjs <results-dir>
//
// Per scenario row and side: the median of the run medians, the cross-run CV of those medians,
// the largest intra-run CV, whether the scene-render counts per chart were identical in every
// iteration of every run, and any "Unknown option" warning. A row with such a warning on one side
// only is marked non-comparable. The change column is compare against base, and `beyond noise`
// says whether it clears twice the larger cross-run CV, the comparator's noise band.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('usage: summarise.mjs <results-dir>');

const median = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const cv = (values) => {
    if (values.length < 2) return null;
    const mean = values.reduce((s, v) => s + v, 0) / values.length;
    const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / (values.length - 1);
    return Math.sqrt(variance) / mean;
};
const pct = (value) => (value == null ? '—' : `${(value * 100).toFixed(1)}%`);

const key = (example, row) =>
    [example, row.testCase, ...Object.entries(row.params).map(([k, v]) => `${k}=${v}`)].join(' / ');

function loadSide(side) {
    const files = readdirSync(dir)
        .filter((name) => name.startsWith(`${side}-run`) && name.endsWith('.json'))
        .sort();
    const rows = new Map();
    for (const file of files) {
        const report = JSON.parse(readFileSync(join(dir, file), 'utf8'));
        for (const [example, entry] of Object.entries(report.examples)) {
            for (const row of entry.data.results) {
                const k = key(example, row);
                if (!rows.has(k)) rows.set(k, { runs: [] });
                rows.get(k).runs.push(row);
            }
        }
    }
    const stats = new Map();
    for (const [k, { runs }] of rows) {
        const medians = runs.map((run) => median(run.timings));
        const renders = new Set(runs.flatMap((run) => run.renderDeltas.map((deltas) => deltas.join(','))));
        const totals = runs.flatMap((run) => run.renderDeltas.map((deltas) => deltas.reduce((s, v) => s + v, 0)));
        stats.set(k, {
            median: median(medians),
            runMedians: medians,
            crossCv: cv(medians),
            intraCv: Math.max(...runs.map((run) => cv(run.timings) ?? 0)),
            rendersStable: renders.size === 1,
            renderSignature: renders.size === 1 ? [...renders][0] : null,
            renderTotals: [Math.min(...totals), Math.max(...totals)],
            unknownOption: [
                ...new Set(runs.flatMap((run) => run.warnings).filter((w) => w.includes('Unknown option'))),
            ],
            warnings: [...new Set(runs.flatMap((run) => run.warnings))],
            fontsLoaded: Math.min(...runs.flatMap((run) => run.fontsLoaded ?? [])),
            samples: runs.reduce((s, run) => s + run.timings.length, 0),
        });
    }
    return { stats, runCount: files.length };
}

const base = loadSide('base');
const compare = loadSide('compare');
const meta = JSON.parse(readFileSync(join(dir, 'run-meta.json'), 'utf8'));

const lines = [];
lines.push(`# ${meta.label}`);
lines.push('');
lines.push(
    `base: \`${meta.base}\`, compare: \`${meta.compare}\`; ${base.runCount}+${compare.runCount} passes, ` +
        `${meta.iterations} timed and ${meta.warmup} warm-up iterations each; total ${(meta.totalMs / 60000).toFixed(1)} min.`
);
lines.push('');
lines.push(
    '| Scenario | Base median ms | Base cross-run CV | Base intra-run CV | Compare median ms | Compare cross-run CV | Compare intra-run CV | Change | Beyond 2×CV | Renders per chart | Comparable |'
);
lines.push('|---|---:|---:|---:|---:|---:|---:|---:|---|---|---|');
for (const [k, b] of base.stats) {
    const c = compare.stats.get(k);
    if (!c) continue;
    const change = (c.median - b.median) / b.median;
    // A single run has no cross-run CV, so there is no noise band to clear.
    const band = b.crossCv == null || c.crossCv == null ? null : 2 * Math.max(b.crossCv, c.crossCv);
    let beyond = 'no';
    if (band == null) beyond = 'n/a (1 run)';
    else if (Math.abs(change) > band) beyond = 'yes';
    const sameRenders = b.rendersStable && c.rendersStable && b.renderSignature === c.renderSignature;
    const renders = sameRenders
        ? `identical (total ${b.renderTotals[0]})`
        : `varies (totals base ${b.renderTotals.join('–')}, compare ${c.renderTotals.join('–')})`;
    const oneSided = b.unknownOption.length > 0 !== c.unknownOption.length > 0;
    lines.push(
        `| ${k} | ${b.median.toFixed(1)} | ${pct(b.crossCv)} | ${pct(b.intraCv)} | ${c.median.toFixed(1)} | ${pct(c.crossCv)} | ${pct(c.intraCv)} | ` +
            `${pct(change)} | ${beyond} | ${renders} | ${oneSided ? 'no: Unknown option on one side' : 'yes'} |`
    );
}
lines.push('');
lines.push('Run medians (ms) per side:');
lines.push('');
for (const [k, b] of base.stats) {
    const c = compare.stats.get(k);
    lines.push(
        `- ${k}: base ${b.runMedians.map((m) => m.toFixed(1)).join(', ')}; compare ${c?.runMedians.map((m) => m.toFixed(1)).join(', ')}`
    );
}
lines.push('');
lines.push('Machine load (1-minute average) per pass:');
lines.push('');
for (const pass of meta.passes) {
    lines.push(
        `- run ${pass.run} ${pass.side}: ${pass.load1Before} → ${pass.load1After}, ${(pass.ms / 1000).toFixed(0)} s`
    );
}
lines.push('');
lines.push(
    'Fewest font faces loaded at the end of any sample (0 on web-analytics would mean the pinned fonts failed):'
);
lines.push('');
for (const [k, b] of base.stats)
    lines.push(`- ${k}: base ${b.fontsLoaded}, compare ${compare.stats.get(k)?.fontsLoaded}`);
const warnings = new Set([...base.stats.values(), ...compare.stats.values()].flatMap((s) => s.warnings));
lines.push('');
lines.push(
    `Console warnings and errors seen: ${warnings.size === 0 ? 'none' : [...warnings].map((w) => `\`${w}\``).join('; ')}`
);

const text = lines.join('\n') + '\n';
writeFileSync(join(dir, 'summary.md'), text);
process.stdout.write(text);
