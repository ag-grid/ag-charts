#!/usr/bin/env node
/* eslint-disable no-console */
// Copies a side built by build-sides.mjs and injects a known chart-library slowdown into the copy's
// charts chunk, for measuring what the benchmark can detect (README.md, "Sensitivity").
//
//   node packages/ag-charts-demos/e2e/benchmark/inject-slowdown.mjs --from <side-root> --to <side-root> --spin-ms <D>
//
// Every `Chart.performUpdate()` call (packages/ag-charts-community/src/chart/chart.ts) starts with a
// busy-wait of D ms and counts itself in `window.__agBenchUpdates`, which the observer reads, so the
// injected time per scenario is known: calls to the end point × D. `--spin-ms 0` gives the counting
// control. Only each demo's `dist` and the side's index.html are copied; the source side is not touched.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const args = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i += 2) args[argv[i].replace(/^--/, '')] = argv[i + 1];
if (!args.from || !args.to || args['spin-ms'] == null) {
    throw new Error('usage: inject-slowdown.mjs --from <side-root> --to <side-root> --spin-ms <D>');
}
const from = resolve(args.from);
const to = resolve(args.to);
const spinMs = Number(args['spin-ms']);
if (!(spinMs >= 0)) throw new Error(`--spin-ms must be a number >= 0, not ${args['spin-ms']}`);

const ENTRY = 'async performUpdate(e){';
const injected =
    ENTRY +
    `{window.__agBenchUpdates=(window.__agBenchUpdates||0)+1;` +
    `const __t=performance.now()+${spinMs};while(performance.now()<__t);}`;

rmSync(to, { recursive: true, force: true });
mkdirSync(to, { recursive: true });
cpSync(join(from, 'index.html'), join(to, 'index.html'));
for (const demo of readdirSync(from, { withFileTypes: true })) {
    if (!demo.isDirectory() || !existsSync(join(from, demo.name, 'dist'))) continue;
    const dist = join(to, demo.name, 'dist');
    cpSync(join(from, demo.name, 'dist'), dist, { recursive: true });
    const assets = join(dist, 'assets');
    const chunks = readdirSync(assets).filter((name) => /^ag-charts.*\.js$/.test(name));
    if (chunks.length !== 1) throw new Error(`${assets}: expected one ag-charts chunk, found ${chunks.length}`);
    const file = join(assets, chunks[0]);
    const source = readFileSync(file, 'utf8');
    const count = source.split(ENTRY).length - 1;
    if (count !== 1) throw new Error(`${file}: expected one \`${ENTRY}\`, found ${count}`);
    writeFileSync(file, source.replace(ENTRY, injected));
    console.log(`${demo.name}: ${spinMs} ms per performUpdate injected into ${chunks[0]}`);
}
