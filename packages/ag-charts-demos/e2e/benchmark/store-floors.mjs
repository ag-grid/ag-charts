#!/usr/bin/env node
// Writes the stored hosted floors (hosted-floors.json) from same-build result dirs run on hosted runners.
//
//   node packages/ag-charts-demos/e2e/benchmark/store-floors.mjs --out <file.json> --source <text> <run>:<a-a-dir> [<run>:<a-a-dir> ...]
//
// <run> is the workflow run a dir came from. A dir's gate per row is `gateOf` (stats.mjs) over its same-build passes:
// base and aa, or base and compare when there is no aa.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { log } from './log.mjs';
import { gateOf, median, rowKey } from './stats.mjs';

const argv = process.argv.slice(2);
const flag = (name) => argv[argv.indexOf(name) + 1];
const out = flag('--out');
const source = flag('--source');
const dirs = argv
    .filter((arg, i) => !arg.startsWith('--') && !argv[i - 1]?.startsWith('--'))
    .map((arg) => ({ run: arg.slice(0, arg.indexOf(':')), dir: arg.slice(arg.indexOf(':') + 1) }));
if (!out || dirs.length === 0)
    throw new Error('usage: store-floors.mjs --out <file.json> [--source <text>] <run>:<a-a-dir> ...');

const round = (value, places) => Number(value.toFixed(places));
const rows = {};
for (const { run, dir } of dirs) {
    const twin = readdirSync(dir).some((name) => name.startsWith('aa-run')) ? 'aa' : 'compare';
    const medians = new Map();
    for (const name of readdirSync(dir).filter((n) => /^(base|aa|compare)-run\d+\.json$/.test(n))) {
        if (!name.startsWith('base-') && !name.startsWith(`${twin}-`)) continue;
        const report = JSON.parse(readFileSync(join(dir, name), 'utf8'));
        for (const [example, entry] of Object.entries(report.examples)) {
            for (const row of entry.data.results) {
                const k = rowKey(example, row);
                if (!medians.has(k)) medians.set(k, []);
                medians.get(k).push(median(row.timings));
            }
        }
    }
    for (const [k, values] of medians) {
        const gate = gateOf(values);
        (rows[k] ??= []).push({ run: `${run}/${basename(dir)}`, pct: round(gate.pct, 4), ms: round(gate.ms, 2) });
    }
}
writeFileSync(out, JSON.stringify({ source, rows }, null, 4) + '\n');
log(`${Object.keys(rows).length} rows from ${dirs.length} runs written to ${out}`);
