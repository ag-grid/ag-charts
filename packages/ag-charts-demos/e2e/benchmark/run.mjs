#!/usr/bin/env node
/* eslint-disable no-console */
// Runs the showcase benchmark over two sides, interleaved; options and contention reruns: README.md.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { loadavg } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEMOS_ROOT = resolve(HERE, '../..');
const REPO_ROOT = resolve(DEMOS_ROOT, '../..');

function readArgs(argv) {
    const args = {
        runs: 3,
        iterations: 8,
        warmup: 2,
        ports: [4811, 4812, 4813],
        filter: '',
        maxLoad: 8,
        profile: false,
        floors: [],
    };
    for (let i = 0; i < argv.length; i++) {
        const flag = argv[i];
        if (flag === '--profile' || flag === '--no-frame-check') {
            args[flag === '--profile' ? 'profile' : 'noFrameCheck'] = true;
            continue;
        }
        const value = argv[++i];
        if (value == null) throw new Error(`${flag} needs a value`);
        if (flag === '--base') args.base = resolve(value);
        else if (flag === '--compare') args.compare = resolve(value);
        else if (flag === '--aa') args.aa = resolve(value);
        else if (flag === '--floor-file') args.floorFile = resolve(value);
        else if (flag === '--label') args.label = value;
        else if (flag === '--runs') args.runs = Number(value);
        else if (flag === '--iterations') args.iterations = Number(value);
        else if (flag === '--warmup') args.warmup = Number(value);
        else if (flag === '--ports') args.ports = value.split(',').map(Number);
        else if (flag === '--filter') args.filter = value;
        else if (flag === '--max-load') args.maxLoad = Number(value);
        else if (flag === '--floor') args.floors.push(resolve(value));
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

async function waitForQuiet(maxLoad) {
    const deadline = Date.now() + 10 * 60_000;
    while (load1() > maxLoad && Date.now() < deadline) {
        console.log(`   load ${load1()} > ${maxLoad}; waiting`);
        await new Promise((r) => setTimeout(r, 15_000));
    }
    return load1() <= maxLoad;
}

/**
 * Why a pass looks contended, or null. Load alone misses short bursts, so the pass's own evidence
 * counts too: web-analytics animates by the clock, and its cold-load render total falls with the
 * frame rate (about 1160 at full rate on the reference Mac; about half under heavy load).
 */
function contention(report, before, after, maxLoad, frameCheck) {
    const parsed = JSON.parse(readFileSync(report, 'utf8'));
    // Each scenario's own before/after sample catches a burst inside a long pass.
    const peak = Math.max(before, after, ...parsed.load.flatMap((sample) => [sample.before[0], sample.after[0]]));
    if (peak > maxLoad) return `load ${before} -> ${after}, peak ${peak.toFixed(2)}`;
    if (!frameCheck) return null;
    const rows = parsed.examples['showcase-web-analytics']?.data.results ?? [];
    const coldLoad = rows.find((row) => row.testCase === 'cold-load' && row.params.endpoint === 'painted');
    if (coldLoad && coldLoad.renderDeltas.length > 0) {
        const totals = coldLoad.renderDeltas.map((deltas) => deltas.reduce((s, v) => s + v, 0)).sort((a, b) => a - b);
        const median = totals[Math.floor(totals.length / 2)];
        if (median < 1000) return `web-analytics cold-load render total ${median} < 1000 (frame rate fell)`;
    }
    return null;
}

const args = readArgs(process.argv.slice(2));
const outDir = join(REPO_ROOT, 'dist/demo-benchmark/results', args.label);
mkdirSync(outDir, { recursive: true });

for (const port of args.ports.slice(0, args.aa ? 3 : 2)) {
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
// A second copy of base measures this machine's own noise, which replaces the load and frame checks.
if (args.aa) sides.push({ name: 'aa', root: args.aa, port: args.ports[2], reports: [] });
const checkContention = !args.aa;
const passes = [];
try {
    for (const side of sides) servers.push(await serve(side.root, side.port));
    for (let run = 1; run <= args.runs; run++) {
        // Rotate which side goes first, so a drift in machine load does not land on one side.
        const shift = (run - 1) % sides.length;
        const order =
            sides.length === 2 && run % 2 === 0
                ? [...sides].reverse()
                : [...sides.slice(shift), ...sides.slice(0, shift)];
        for (const side of order) {
            const out = join(outDir, `${side.name}-run${run}.json`);
            for (let attempt = 1; ; attempt++) {
                const quiet = checkContention ? await waitForQuiet(args.maxLoad) : true;
                const before = load1();
                const passStarted = Date.now();
                console.log(`== run ${run} ${side.name} (${side.root}) load ${before}${quiet ? '' : ' (never fell)'}`);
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
                        BENCH_PROFILE: args.profile ? '1' : '',
                    },
                });
                const pass = {
                    run,
                    side: side.name,
                    attempt,
                    load1Before: before,
                    load1After: load1(),
                    ms: Date.now() - passStarted,
                };
                passes.push(pass);
                console.log(`   done in ${(pass.ms / 1000).toFixed(0)} s, load ${pass.load1After}`);
                if (result.status !== 0) {
                    pass.failed = true;
                    if (attempt === 3) throw new Error(`run ${run} ${side.name} failed three times`);
                    console.log('   failed; rerunning');
                    continue;
                }
                pass.contended = checkContention
                    ? contention(out, before, pass.load1After, args.maxLoad, !args.noFrameCheck)
                    : null;
                if (pass.contended == null || attempt === 3) break;
                console.log(`   contended (${pass.contended}); rerunning`);
                renameSync(out, join(outDir, `contended-${side.name}-run${run}-${attempt}.json`));
            }
            side.reports.push(out);
        }
    }
} finally {
    stopServers();
}

const totalMs = Date.now() - started;
const git = (...gitArgs) => execFileSync('git', gitArgs, { cwd: REPO_ROOT, encoding: 'utf8' }).trim();
const harness = {
    commit: git('rev-parse', 'HEAD'),
    dirty: git('status', '--porcelain', '--', 'packages/ag-charts-demos/e2e') !== '',
};
writeFileSync(join(outDir, 'run-meta.json'), JSON.stringify({ ...args, harness, totalMs, passes }, null, 2) + '\n');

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
spawnSync(
    process.execPath,
    [
        join(HERE, 'summarise.mjs'),
        outDir,
        ...args.floors.flatMap((floor) => ['--floor', floor]),
        ...(args.floorFile ? ['--floor-file', args.floorFile] : []),
    ],
    {
        stdio: 'inherit',
    }
);
console.log(`total ${(totalMs / 60000).toFixed(1)} min; results in ${outDir}`);
