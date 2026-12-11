#!/usr/bin/env node
/* eslint-disable no-console */
// Runs the showcase benchmark: serves two sides built by build-sides.mjs, runs benchmark.spec.ts
// over each side `--runs` times, interleaved and alternating which side goes first, then feeds the
// reports to tools/benchmark/compare-browser-results.js and summarise.mjs.
//
//   node packages/ag-charts-demos/e2e/benchmark/run.mjs --base <side-root> --compare <side-root> \
//       --label <name> [--runs 3] [--iterations 8] [--warmup 2] [--ports 4811,4812] [--filter <text>]
//
// A side root is `<build-sides --out>/<side>`. For an A/A run, pass the same root twice. Results go
// to `<repo>/dist/demo-benchmark/results/<label>/`. The 1-minute load average is recorded before
// and after every pass; other work on the machine shows up there.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { loadavg } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEMOS_ROOT = resolve(HERE, '../..');
const REPO_ROOT = resolve(DEMOS_ROOT, '../..');

function readArgs(argv) {
    const args = { runs: 3, iterations: 8, warmup: 2, ports: [4811, 4812], filter: '' };
    for (let i = 0; i < argv.length; i++) {
        const flag = argv[i];
        const value = argv[++i];
        if (value == null) throw new Error(`${flag} needs a value`);
        if (flag === '--base') args.base = resolve(value);
        else if (flag === '--compare') args.compare = resolve(value);
        else if (flag === '--label') args.label = value;
        else if (flag === '--runs') args.runs = Number(value);
        else if (flag === '--iterations') args.iterations = Number(value);
        else if (flag === '--warmup') args.warmup = Number(value);
        else if (flag === '--ports') args.ports = value.split(',').map(Number);
        else if (flag === '--filter') args.filter = value;
        else throw new Error(`unknown argument ${flag}`);
    }
    if (!args.base || !args.compare || !args.label) throw new Error('--base, --compare and --label are required');
    return args;
}

function portFree(port) {
    return new Promise((resolvePort) => {
        const probe = createServer()
            .once('error', () => resolvePort(false))
            .once('listening', () => probe.close(() => resolvePort(true)))
            .listen(port);
    });
}

async function serve(dir, port) {
    const child = spawn(
        process.execPath,
        [join(DEMOS_ROOT, 'e2e/parity/serve-dist.mjs'), '--dir', dir, '--port', String(port)],
        {
            stdio: ['ignore', 'ignore', 'inherit'],
        }
    );
    for (let i = 0; i < 50; i++) {
        try {
            const response = await fetch(`http://localhost:${port}/`);
            if (response.ok) return child;
        } catch {
            // not up yet
        }
        await new Promise((r) => setTimeout(r, 100));
    }
    child.kill();
    throw new Error(`the server for ${dir} did not start on ${port}`);
}

const load1 = () => Math.round(loadavg()[0] * 100) / 100;

const args = readArgs(process.argv.slice(2));
const outDir = join(REPO_ROOT, 'dist/demo-benchmark/results', args.label);
mkdirSync(outDir, { recursive: true });

for (const port of args.ports) {
    if (!(await portFree(port))) throw new Error(`port ${port} is busy; pass free ones with --ports`);
}

const started = Date.now();
const servers = [];
const stopServers = () => servers.forEach((server) => server.kill());
process.on('SIGINT', () => {
    stopServers();
    process.exit(130);
});

const sides = [
    { name: 'base', root: args.base, port: args.ports[0], reports: [] },
    { name: 'compare', root: args.compare, port: args.ports[1], reports: [] },
];
const passes = [];
try {
    for (const side of sides) servers.push(await serve(side.root, side.port));
    for (let run = 1; run <= args.runs; run++) {
        // Alternate which side goes first, so a drift in machine load does not land on one side.
        const order = run % 2 === 1 ? sides : [...sides].reverse();
        for (const side of order) {
            const out = join(outDir, `${side.name}-run${run}.json`);
            const before = load1();
            const passStarted = Date.now();
            console.log(`== run ${run} ${side.name} (${side.root}) load ${before}`);
            const result = spawnSync('npx', ['playwright', 'test', '-c', 'e2e/benchmark/playwright.config.ts'], {
                cwd: DEMOS_ROOT,
                stdio: 'inherit',
                env: {
                    ...process.env,
                    BENCH_URL: `http://localhost:${side.port}`,
                    BENCH_OUT: out,
                    BENCH_SIDE: side.name,
                    BENCH_ITERATIONS: String(args.iterations),
                    BENCH_WARMUP: String(args.warmup),
                    BENCH_FILTER: args.filter,
                    BENCH_PIN_CACHE: join(REPO_ROOT, 'dist/demo-benchmark/pins'),
                },
            });
            const pass = {
                run,
                side: side.name,
                load1Before: before,
                load1After: load1(),
                ms: Date.now() - passStarted,
            };
            passes.push(pass);
            console.log(`   done in ${(pass.ms / 1000).toFixed(0)} s, load ${pass.load1After}`);
            if (result.status !== 0) throw new Error(`run ${run} ${side.name} failed`);
            side.reports.push(out);
        }
    }
} finally {
    stopServers();
}

const totalMs = Date.now() - started;
writeFileSync(
    join(outDir, 'run-meta.json'),
    JSON.stringify({ ...args, base: args.base, compare: args.compare, totalMs, passes }, null, 2) + '\n'
);

const compareArgs = [
    join(REPO_ROOT, 'tools/benchmark/compare-browser-results.js'),
    '--base',
    ...sides[0].reports,
    '--compare',
    ...sides[1].reports,
    '--report-only',
];
for (const format of ['table', 'json']) {
    const result = spawnSync(process.execPath, [...compareArgs, '--format', format], { encoding: 'utf8' });
    writeFileSync(join(outDir, `compare.${format === 'json' ? 'json' : 'log'}`), result.stdout + result.stderr);
}
spawnSync(process.execPath, [join(HERE, 'summarise.mjs'), outDir], { stdio: 'inherit' });
console.log(`total ${(totalMs / 60000).toFixed(1)} min; results in ${outDir}`);
