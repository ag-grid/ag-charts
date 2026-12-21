#!/usr/bin/env node
// Writes <results-dir>/summary.md; the gate and its stored A/A floor are described in README.md.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { cv, gateOf, rowKey as key, median, storedGate, widestGate } from './stats.mjs';

const dir = process.argv[2];
if (!dir) throw new Error('usage: summarise.mjs <results-dir> [--floor <a-a-results-dir> ...] [--floor-file <json>]');
// With several --floor runs a row takes the widest gate among them.
const floorDirs = process.argv.slice(3).filter((_, i, all) => all[i - 1] === '--floor');
const floorFile = process.argv.slice(3).find((_, i, all) => all[i - 1] === '--floor-file');
const stored = floorFile ? JSON.parse(readFileSync(floorFile, 'utf8')).rows : {};

const pct = (value) => (value == null ? '—' : `${(value * 100).toFixed(1)}%`);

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
// The run's own same-build side (run.mjs --aa): its passes with base's give this machine's floor.
const own = readdirSync(dir).some((name) => name.startsWith('aa-run')) ? loadSide('aa').stats : null;

const floors = new Map();
for (const floorDir of floorDirs) {
    const aaBase = loadSide('base', floorDir).stats;
    const aaCompare = loadSide('compare', floorDir).stats;
    for (const [k, b] of aaBase) {
        const c = aaCompare.get(k);
        if (!c) continue;
        const gate = gateOf([...b.runMedians, ...c.runMedians]);
        const prior = floors.get(k);
        floors.set(k, widestGate(prior, gate));
    }
}
for (const [k, b] of base.stats) {
    const ownGate = own?.get(k) ? gateOf([...b.runMedians, ...own.get(k).runMedians]) : null;
    const storedRow = stored[k] ? storedGate(stored[k]) : null;
    if (ownGate || storedRow) floors.set(k, widestGate(widestGate(floors.get(k), ownGate), storedRow));
}
const ownGates = own
    ? [...base.stats]
          .filter(([k]) => own.has(k))
          .map(([k, b]) => gateOf([...b.runMedians, ...own.get(k).runMedians]).pct)
    : [];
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
if (own) {
    lines.push(
        `This machine's own same-build gate (base against its second copy): median ${pct(median(ownGates))} over ` +
            `${ownGates.length} rows, ${ownGates.filter((g) => g > 0.1).length} rows over 10%. Each row's gate is the wider ` +
            `of that and ${floorFile ? 'the stored hosted gate' : 'any stored gate'}.`
    );
    lines.push('');
}
lines.push(
    '| Scenario | Base median ms | Base cross-run CV | Base intra-run CV | Compare median ms | Compare cross-run CV | Compare intra-run CV | Change | Beyond 2×CV | Gate (own and stored A/A) | Updates base/compare | Renders per chart | Comparable |'
);
lines.push('|---|---:|---:|---:|---:|---:|---:|---:|---|---|---|---|---|');
// Each gated row's verdict, for confirm.mjs to pair this run with its rerun on another VM.
const gated = {};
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
        // An option only one side knows makes the row a different chart on each side, so it cannot trip.
        gated[k] = { change, ms: c.median - b.median, gate: floor, comparable: !oneSided, trips: clears && !oneSided };
        gate = `${clears ? 'yes' : 'no'} (gate ${pct(floor.pct)}, ${floor.ms.toFixed(1)} ms)`;
    } else if (floorDirs.length || floorFile || own) gate = 'no floor';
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
        `- ${k}: base ${b.runMedians.map((m) => m.toFixed(1)).join(', ')}; compare ${c?.runMedians.map((m) => m.toFixed(1)).join(', ')}` +
            (own?.get(k)
                ? `; aa ${own
                      .get(k)
                      .runMedians.map((m) => m.toFixed(1))
                      .join(', ')}`
                : '')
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

writeFileSync(
    join(dir, 'gate.json'),
    JSON.stringify({ label: meta.label, filter: meta.filter, rows: gated }, null, 2) + '\n'
);
const text = lines.join('\n') + '\n';
writeFileSync(join(dir, 'summary.md'), text);
process.stdout.write(text);
