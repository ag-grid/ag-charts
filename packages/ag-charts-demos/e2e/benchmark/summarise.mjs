#!/usr/bin/env node
// Writes <results-dir>/summary.md; the gate and its stored A/A floor are described in README.md.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('usage: summarise.mjs <results-dir> [--floor <a-a-results-dir>]');
const floorDir = process.argv[3] === '--floor' ? process.argv[4] : undefined;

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

function loadSide(side, from = dir) {
    const files = readdirSync(from)
        .filter((name) => name.startsWith(`${side}-run`) && name.endsWith('.json'))
        .sort();
    const rows = new Map();
    for (const file of files) {
        const report = JSON.parse(readFileSync(join(from, file), 'utf8'));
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
            updates: runs.some((run) => run.updates?.length) ? median(runs.flatMap((run) => run.updates)) : null,
            libraryMs: runs.some((run) => run.libraryMs?.length) ? median(runs.flatMap((run) => run.libraryMs)) : null,
            sampledMs: runs.some((run) => run.sampledMs?.length) ? median(runs.flatMap((run) => run.sampledMs)) : null,
            samples: runs.reduce((s, run) => s + run.timings.length, 0),
        });
    }
    return { stats, runCount: files.length };
}

const base = loadSide('base');
const compare = loadSide('compare');

/** A row's gate from a stored same-build run: the smallest change, in % and ms, that counts. */
function floorOf(aaBase, aaCompare) {
    if (!aaBase || !aaCompare) return null;
    const delta = aaCompare.median - aaBase.median;
    const cvs = [aaBase.crossCv ?? 0, aaCompare.crossCv ?? 0];
    return {
        pct: Math.max(2 * Math.max(...cvs), (1.5 * Math.abs(delta)) / aaBase.median),
        ms: Math.max(1, 1.5 * Math.abs(delta)),
    };
}
const floors = new Map();
if (floorDir) {
    const aaBase = loadSide('base', floorDir).stats;
    const aaCompare = loadSide('compare', floorDir).stats;
    for (const [k, b] of aaBase) floors.set(k, floorOf(b, aaCompare.get(k)));
}
const meta = JSON.parse(readFileSync(join(dir, 'run-meta.json'), 'utf8'));

const lines = [];
lines.push(`# ${meta.label}`);
lines.push('');
lines.push(
    `base: \`${meta.base}\`, compare: \`${meta.compare}\`; ${base.runCount}+${compare.runCount} passes, ` +
        `${meta.iterations} timed and ${meta.warmup} warm-up iterations each; total ${(meta.totalMs / 60000).toFixed(1)} min; ` +
        `harness ${meta.harness ? meta.harness.commit.slice(0, 10) + (meta.harness.dirty ? ' (dirty)' : '') : 'not recorded'}.`
);
lines.push('');
lines.push(
    '| Scenario | Base median ms | Base cross-run CV | Base intra-run CV | Compare median ms | Compare cross-run CV | Compare intra-run CV | Change | Beyond 2×CV | Gate (stored A/A) | Updates base/compare | Renders per chart | Comparable |'
);
lines.push('|---|---:|---:|---:|---:|---:|---:|---:|---|---|---|---|---|');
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
    const floor = floors.get(k);
    let gate = '—';
    if (floor) {
        const clears = Math.abs(change) > floor.pct && Math.abs(c.median - b.median) > floor.ms;
        gate = `${clears ? 'yes' : 'no'} (floor ${pct(floor.pct)}, ${floor.ms.toFixed(1)} ms)`;
    } else if (floorDir) gate = 'no stored floor';
    const updates = b.updates == null || c.updates == null ? '—' : `${b.updates}/${c.updates}`;
    lines.push(
        `| ${k} | ${b.median.toFixed(1)} | ${pct(b.crossCv)} | ${pct(b.intraCv)} | ${c.median.toFixed(1)} | ${pct(c.crossCv)} | ${pct(c.intraCv)} | ` +
            `${pct(change)} | ${beyond} | ${gate} | ${updates} | ${renders} | ${oneSided ? 'no: Unknown option on one side' : 'yes'} |`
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
        `- run ${pass.run} ${pass.side}${pass.attempt > 1 ? ` (attempt ${pass.attempt})` : ''}: ${pass.load1Before} → ${pass.load1After}, ${(pass.ms / 1000).toFixed(0)} s` +
            (pass.contended ? `; contended: ${pass.contended}` : '')
    );
}
lines.push('');
lines.push(
    'Fewest font faces loaded at the end of any sample (0 on web-analytics would mean the pinned fonts failed):'
);
lines.push('');
for (const [k, b] of base.stats)
    lines.push(`- ${k}: base ${b.fontsLoaded}, compare ${compare.stats.get(k)?.fontsLoaded}`);
const profiled = [...base.stats].filter(([, b]) => b.libraryMs != null);
if (profiled.length > 0) {
    lines.push('');
    lines.push('Chart-library time from the input to the end point (profile mode; profiled timings are inflated):');
    lines.push('');
    lines.push('| Scenario | Base library ms | Base sampled ms | Library share | Compare library ms | Compare share |');
    lines.push('|---|---:|---:|---:|---:|---:|');
    for (const [k, b] of profiled) {
        const c = compare.stats.get(k);
        lines.push(
            `| ${k} | ${b.libraryMs.toFixed(1)} | ${b.sampledMs.toFixed(1)} | ${pct(b.libraryMs / b.median)} | ` +
                `${c?.libraryMs?.toFixed(1) ?? '—'} | ${c?.libraryMs == null ? '—' : pct(c.libraryMs / c.median)} |`
        );
    }
}
const warnings = new Set([...base.stats.values(), ...compare.stats.values()].flatMap((s) => s.warnings));
lines.push('');
lines.push(
    `Console warnings and errors seen: ${warnings.size === 0 ? 'none' : [...warnings].map((w) => `\`${w}\``).join('; ')}`
);

const text = lines.join('\n') + '\n';
writeFileSync(join(dir, 'summary.md'), text);
process.stdout.write(text);
