import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';

import { bundleWithEsbuild } from './bundlers/esbuild.mjs';
import { bundleWithVite } from './bundlers/vite.mjs';
import { bundleWithWebpack } from './bundlers/webpack.mjs';
import { scenarios } from './scenarios.mjs';

const allBundlers = [
    { name: 'esbuild', fn: bundleWithEsbuild },
    { name: 'vite', fn: bundleWithVite },
    { name: 'webpack', fn: bundleWithWebpack },
];

// BUNDLE_TREESHAKE_BUNDLERS env var (comma-separated) selects a subset for CI sharding.
const bundlerFilter = process.env.BUNDLE_TREESHAKE_BUNDLERS?.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
const bundlers = bundlerFilter?.length ? allBundlers.filter((b) => bundlerFilter.includes(b.name)) : allBundlers;
if (bundlers.length === 0) {
    throw new Error(
        `BUNDLE_TREESHAKE_BUNDLERS=${process.env.BUNDLE_TREESHAKE_BUNDLERS} matched no bundlers (known: ${allBundlers.map((b) => b.name).join(', ')})`
    );
}
console.log(`>>> running bundlers: ${bundlers.map((b) => b.name).join(', ')}`);

// BUNDLE_TREESHAKE_SHARD env var of form "N/M" runs only scenario indices where (i % M === N-1).
function shardScenarios(scenarios, envValue) {
    if (!envValue) return scenarios;
    const match = /^(\d+)\/(\d+)$/.exec(envValue.trim());
    if (!match) throw new Error(`BUNDLE_TREESHAKE_SHARD must be N/M (got '${envValue}')`);
    const [, n, m] = match.map(Number);
    if (n < 1 || n > m) throw new Error(`BUNDLE_TREESHAKE_SHARD ${envValue}: N must be in 1..M`);
    return scenarios.filter((_, i) => i % m === n - 1);
}

const shardedScenarios = shardScenarios(scenarios, process.env.BUNDLE_TREESHAKE_SHARD);
if (process.env.BUNDLE_TREESHAKE_SHARD) {
    console.log(
        `>>> shard ${process.env.BUNDLE_TREESHAKE_SHARD}: ${shardedScenarios.length}/${scenarios.length} scenarios`
    );
}

const { values: args } = parseArgs({
    options: {
        update: { type: 'boolean', default: false },
        'scenarios-path': { type: 'string' },
    },
});

const workDir = resolve('.entries');

// Run scenarios with bounded concurrency. Each scenario's per-bundler work is
// CPU-bound (webpack especially); on a 4-vCPU runner, running several
// scenarios in parallel meaningfully reduces wall-clock time.
const concurrency = Math.max(1, Number(process.env.BUNDLE_TREESHAKE_CONCURRENCY ?? 4));

async function runScenario(scenario) {
    const scenarioResults = { scenario: scenario.name, limit: scenario.limit, sizes: {}, contentErrors: [] };

    for (const bundler of bundlers) {
        const entryDir = join(workDir, scenario.name.replace(/\//g, '_'), bundler.name);
        mkdirSync(entryDir, { recursive: true });

        const entryFile = join(entryDir, 'entry.mjs');
        writeFileSync(entryFile, entrySource(scenario));

        const outFile = join(entryDir, 'output.mjs');

        try {
            await bundler.fn({ entry: entryFile, outFile });
            const raw = readFileSync(outFile);
            const gzipped = gzipSync(raw, { level: 9 });
            scenarioResults.sizes[bundler.name] = gzipped.length;
            for (const error of findContentErrors(scenario, raw.toString())) {
                scenarioResults.contentErrors.push(`${bundler.name}: ${error}`);
            }
        } catch (err) {
            console.error(`ERROR: ${scenario.name} / ${bundler.name}: ${err.message}`);
            scenarioResults.sizes[bundler.name] = -1;
        }
    }

    return scenarioResults;
}

// Minifiers rename classes but keep the string literal of their static `className`.
function findContentErrors({ includes = [], excludes = [] }, code) {
    const hasClass = (className) =>
        [`"${className}"`, `'${className}'`, `\`${className}\``].some((s) => code.includes(s));
    return [
        ...includes.filter((c) => !hasClass(c)).map((c) => `${c} is missing from the bundle`),
        ...excludes.filter(hasClass).map((c) => `${c} must not be in the bundle`),
    ];
}

// Exporting only `AgCharts` measures what a chart with just the registered modules actually ships.
function entrySource(scenario) {
    if (scenario.register) {
        const modules = scenario.register.join(', ');
        const lines = [
            `import { AgCharts, ModuleRegistry${modules ? `, ${modules}` : ''} } from '${scenario.package}';`,
        ];
        if (modules) lines.push(`ModuleRegistry.registerModules([${modules}]);`);
        lines.push('export { AgCharts };');
        return lines.join('\n');
    }
    if (scenario.import === '*') return `export * from '${scenario.package}';`;
    return `export ${scenario.import} from '${scenario.package}';`;
}

async function runWithConcurrency(items, limit, fn) {
    const out = new Array(items.length);
    let next = 0;
    const worker = async () => {
        while (true) {
            const i = next++;
            if (i >= items.length) return;
            out[i] = await fn(items[i]);
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    return out;
}

const results = await runWithConcurrency(shardedScenarios, concurrency, runScenario);

// Print results table
const pad = (s, n) => String(s).padEnd(n);
const rpad = (s, n) => String(s).padStart(n);
const formatKB = (bytes) => (bytes < 0 ? 'ERROR' : `${(bytes / 1000).toFixed(1)} kB`);

console.log();
console.log('Bundle Tree-Shake Test Results');
console.log('='.repeat(100));
console.log(
    `${pad('Scenario', 42)} ${rpad('esbuild', 10)} ${rpad('vite', 10)} ${rpad('webpack', 10)} ${rpad('limit', 10)}  status`
);
console.log('-'.repeat(100));

let hasFailure = false;
let hasError = false;

for (const r of results) {
    const maxSize = Math.max(...Object.values(r.sizes));
    const withinLimit = maxSize >= 0 && maxSize <= r.limit;
    const pass = withinLimit && r.contentErrors.length === 0;
    const error = Object.values(r.sizes).some((s) => s < 0);

    if (!pass) hasFailure = true;
    if (error) hasError = true;

    const failedBundlers = Object.entries(r.sizes)
        .filter(([, size]) => size > r.limit)
        .map(([name]) => name);

    let status;
    if (error) {
        status = 'ERROR';
    } else if (pass) {
        status = 'PASS';
    } else {
        status = `FAIL (${[...failedBundlers, ...r.contentErrors].join(', ')})`;
    }

    console.log(
        `${pad(r.scenario, 42)} ${rpad(formatKB(r.sizes.esbuild), 10)} ${rpad(formatKB(r.sizes.vite), 10)} ${rpad(formatKB(r.sizes.webpack), 10)} ${rpad(formatKB(r.limit), 10)}  ${status}`
    );
}

console.log('='.repeat(100));

// Update mode: rewrite scenarios.mjs with new limits
if (args.update && args['scenarios-path']) {
    const scenariosPath = args['scenarios-path'];
    let content = readFileSync(scenariosPath, 'utf-8');

    for (const r of results) {
        const maxSize = Math.max(...Object.values(r.sizes).filter((s) => s >= 0));
        if (maxSize <= 0) continue;

        // Add 10% margin, round up to nearest 1000
        const newLimit = Math.ceil((maxSize * 1.1) / 1000) * 1000;
        const scenario = scenarios.find((s) => s.name === r.scenario);
        if (scenario) {
            content = content.replace(
                new RegExp(`(name: '${escapeRegExp(r.scenario)}'[\\s\\S]*?limit: )\\d[\\d_]*`),
                `$1${formatLimit(newLimit)}`
            );
        }
    }

    writeFileSync(scenariosPath, content);
    console.log(`\nUpdated limits in ${scenariosPath}`);
}

// Summary
const total = results.length * bundlers.length;
const isPass = (r, bundler, size) =>
    size >= 0 && size <= r.limit && !r.contentErrors.some((e) => e.startsWith(`${bundler}: `));
const passed = results.reduce((acc, r) => acc + Object.entries(r.sizes).filter(([b, s]) => isPass(r, b, s)).length, 0);
const failed = total - passed;
console.log(`\n${passed}/${total} passed, ${failed} failed`);

if (hasError) process.exit(2);
if (hasFailure) process.exit(1);

function escapeRegExp(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function formatLimit(n) {
    if (n >= 1000) {
        return `${Math.floor(n / 1000)}_${String(n % 1000).padStart(3, '0')}`;
    }
    return String(n);
}
