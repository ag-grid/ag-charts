import { type Browser, type BrowserContext, type CDPSession, type Page, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { dirname } from 'node:path';

import { waitForAllChartUpdates } from '../chart-assertions';
import { CONTEXT_OPTIONS, applyPins } from '../parity/pins';
import { DEMO_STATES, settle } from '../parity/states';
import { type BenchSample, type BenchWindow, installObserver } from './observer';
import { type CpuProfile, libraryTime } from './profile';
import { SCENARIOS, type Scenario, type Step, prepareScenario } from './scenarios';
import { installTickCapture } from './ticks';

// Report shape must stay what tools/benchmark/compare-browser-results.js reads; env vars are listed in README.md.

const URL_ROOT = required('BENCH_URL');
const OUT = required('BENCH_OUT');
const SIDE = process.env.BENCH_SIDE ?? 'side';
const ITERATIONS = Number(process.env.BENCH_ITERATIONS ?? 8);
const WARMUP = Number(process.env.BENCH_WARMUP ?? 2);
// Comma-separated `demo/scenario` substrings; a scenario runs when its name contains any of them.
const FILTERS = (process.env.BENCH_FILTER ?? '').split(',').filter((f) => f !== '');
const PIN_CACHE = process.env.BENCH_PIN_CACHE;
/** Profile mode: each iteration runs under a CPU profile, for chart-library time; its timings are not comparable. */
const PROFILE = process.env.BENCH_PROFILE === '1';

const VIEWPORT = { width: 1440, height: 900 };
/** A scenario has ended once every chart is finished and no wrapper attribute changed for this long. */
const QUIET_MS = 500;
const SETTLE_TIMEOUT_MS = 30_000;

/**
 * A demo's page, with the parity harness's switch (as e2e/parity/targets.ts `demoPageUrl`). serve-dist
 * answers a directory with the root page, so the file is named.
 */
const pageUrl = (demo: string) => `${URL_ROOT}/${demo}/dist/index.html?deterministic=1#${demo}`;

function required(name: string): string {
    const value = process.env[name];
    if (value == null || value === '')
        throw new Error(`${name} is not set; run the benchmark through e2e/benchmark/run.mjs`);
    return value;
}

interface ResultRow {
    testCase: string;
    params: Record<string, string>;
    timings: number[];
    averageTime: number;
    minTime: number;
    sampleCount: number;
    /** Showcase extras, ignored by the comparator. */
    renderDeltas: number[][];
    chartCounts: number[];
    paintedTransitions: number[];
    fontsLoaded: number[];
    warnings: string[];
    /** `performUpdate` calls from the input to the end point (counting builds only). */
    updates: number[];
    /** Profile mode: chart-library and sampled milliseconds from the input to the end point. */
    libraryMs: number[];
    sampledMs: number[];
}

const examples: Record<string, { status: string; data: { version?: string; results: ResultRow[] } }> = {};

function rowsFor(scenario: Scenario): Map<string, ResultRow> {
    const name = `showcase-${scenario.demo}`;
    examples[name] ??= { status: 'success', data: { results: [] } };
    return new Map();
}

function row(rows: Map<string, ResultRow>, testCase: string, params: Record<string, string>): ResultRow {
    const key = JSON.stringify([testCase, params]);
    let entry = rows.get(key);
    if (!entry) {
        entry = {
            testCase,
            params,
            timings: [],
            averageTime: 0,
            minTime: 0,
            sampleCount: 0,
            renderDeltas: [],
            chartCounts: [],
            paintedTransitions: [],
            fontsLoaded: [],
            warnings: [],
            updates: [],
            libraryMs: [],
            sampledMs: [],
        };
        rows.set(key, entry);
    }
    return entry;
}

function finish(scenario: Scenario, rows: Map<string, ResultRow>) {
    for (const entry of rows.values()) {
        entry.sampleCount = entry.timings.length;
        entry.averageTime = entry.timings.reduce((sum, t) => sum + t, 0) / Math.max(1, entry.timings.length);
        entry.minTime = Math.min(...entry.timings);
        entry.warnings = [...new Set(entry.warnings)];
        examples[`showcase-${scenario.demo}`].data.results.push(entry);
    }
}

async function newContext(browser: Browser): Promise<BrowserContext> {
    const context = await browser.newContext({ ...CONTEXT_OPTIONS, viewport: VIEWPORT });
    await applyPins(context, PIN_CACHE);
    if (PROFILE) await context.addInitScript(() => ((window as unknown as BenchWindow).__agBenchProfile = true));
    await context.addInitScript(installObserver);
    await context.addInitScript(installTickCapture);
    return context;
}

/** Console warnings and errors, licence banners excluded (as chart-assertions.ts watchConsole). */
function collectWarnings(page: Page, into: string[]) {
    page.on('console', (msg) => {
        if (msg.type() !== 'error' && msg.type() !== 'warning') return;
        if (msg.text().startsWith('*')) return;
        into.push(msg.text());
    });
    page.on('pageerror', (err) => into.push(err.message));
}

const bench = (page: Page) => page.evaluateHandle(() => (window as unknown as BenchWindow).__agBench);

async function waitQuiet(page: Page) {
    await page.waitForFunction((ms) => (window as unknown as BenchWindow).__agBench.quietFor(ms), QUIET_MS, {
        timeout: SETTLE_TIMEOUT_MS,
        polling: 250,
    });
    // The parity harness's own settled check, as a cross-check that the observer ended in the same state.
    await waitForAllChartUpdates(page);
    return (await bench(page)).evaluate((b) => b.result());
}

interface Profiler {
    session: CDPSession;
    next(): Promise<CpuProfile>;
}

async function startProfiler(page: Page): Promise<Profiler | undefined> {
    if (!PROFILE) return undefined;
    const session = await page.context().newCDPSession(page);
    const finished: CpuProfile[] = [];
    session.on('Profiler.consoleProfileFinished', (event) => finished.push(event.profile as CpuProfile));
    await session.send('Profiler.enable');
    await session.send('Profiler.setSamplingInterval', { interval: 100 });
    return {
        session,
        async next() {
            await (await bench(page)).evaluate((b) => b.endProfile());
            for (let i = 0; i < 100 && finished.length === 0; i++) await page.waitForTimeout(50);
            const profile = finished.shift();
            if (!profile) throw new Error('no profile arrived after console.profileEnd()');
            return profile;
        },
    };
}

/** One end point of a sample, as a row's measurements. */
interface Measured {
    ms: number;
    updates: number;
    libraryMs?: number;
    sampledMs?: number;
}

function measure(sample: BenchSample, end: number, updates: number, profile?: CpuProfile): Measured {
    const inputAt = sample.inputAt!;
    const measured: Measured = { ms: end - inputAt, updates };
    if (profile && sample.profileStart) {
        Object.assign(measured, libraryTime(profile, sample.profileStart, inputAt, end));
    }
    return measured;
}

function endpointsOf(scenario: Scenario, sample: BenchSample, profile?: CpuProfile): [string, Measured][] {
    const { inputAt, paintedAt, finishedAt } = sample;
    if (inputAt == null || paintedAt == null || finishedAt == null) {
        throw new Error(`${scenario.id}: incomplete sample ${JSON.stringify(sample)}`);
    }
    // With chart animation off (trading-terminal) the two end points are the same instant: one row.
    return scenario.animated
        ? [
              ['painted', measure(sample, paintedAt, sample.updatesToPainted, profile)],
              ['finished', measure(sample, finishedAt, sample.updatesToFinished, profile)],
          ]
        : [['settled', measure(sample, finishedAt, sample.updatesToFinished, profile)]];
}

function push(entry: ResultRow, measured: Measured) {
    entry.timings.push(measured.ms);
    entry.updates.push(measured.updates);
    if (measured.libraryMs != null) entry.libraryMs.push(measured.libraryMs);
    if (measured.sampledMs != null) entry.sampledMs.push(measured.sampledMs);
}

function record(
    rows: Map<string, ResultRow>,
    scenario: Scenario,
    step: Step | undefined,
    sample: BenchSample,
    profile?: CpuProfile
): [string, Measured][] {
    const endpoints = endpointsOf(scenario, sample, profile);
    if (step?.noRow) return endpoints;
    for (const [endpoint, measured] of endpoints) {
        const entry = row(rows, scenario.id, step == null ? { endpoint } : { step: step.name, endpoint });
        push(entry, measured);
        entry.renderDeltas.push(sample.renderDeltas);
        entry.chartCounts.push(sample.charts);
        entry.paintedTransitions.push(sample.paintedTransitions);
        entry.fontsLoaded.push(sample.fontsLoaded);
    }
    return endpoints;
}

/** The `step=pooled` row: one iteration's steps summed, per end point, so the toggle's directions gate as one. */
function recordPooled(
    rows: Map<string, ResultRow>,
    scenario: Scenario,
    iteration: [string, Measured][][],
    samples: BenchSample[]
) {
    if (iteration.length < 2) return;
    for (const [index, [endpoint]] of iteration[0].entries()) {
        const sum = (pick: (m: Measured) => number | undefined) =>
            iteration.reduce((total, endpoints) => total + (pick(endpoints[index][1]) ?? 0), 0);
        const entry = row(rows, scenario.id, { step: 'pooled', endpoint });
        push(entry, {
            ms: sum((m) => m.ms),
            updates: sum((m) => m.updates),
            libraryMs: PROFILE ? sum((m) => m.libraryMs) : undefined,
            sampledMs: PROFILE ? sum((m) => m.sampledMs) : undefined,
        });
        entry.renderDeltas.push(samples.flatMap((sample) => sample.renderDeltas));
        entry.chartCounts.push(samples.reduce((total, sample) => total + sample.charts, 0));
        entry.paintedTransitions.push(samples.reduce((total, sample) => total + sample.paintedTransitions, 0));
        entry.fontsLoaded.push(Math.min(...samples.map((sample) => sample.fontsLoaded)));
    }
}

async function runLoad(browser: Browser, scenario: Scenario, rows: Map<string, ResultRow>) {
    const url = pageUrl(scenario.demo);
    for (let i = 0; i < WARMUP + ITERATIONS; i++) {
        const context = await newContext(browser);
        await context.addInitScript(
            (min) => (window as unknown as BenchWindow).__agBench.arm(min, 'load'),
            scenario.minCharts ?? 1
        );
        try {
            const page = await context.newPage();
            const warnings: string[] = [];
            collectWarnings(page, warnings);
            const profiler = await startProfiler(page);
            await page.goto(url);
            await DEMO_STATES[scenario.demo].ready(page);
            const sample = await waitQuiet(page);
            const profile = await profiler?.next();
            if (i >= WARMUP) record(rows, scenario, undefined, sample, profile);
            for (const entry of rows.values()) entry.warnings.push(...warnings);
        } finally {
            await context.close();
        }
    }
}

async function runStep(page: Page, step: Step, profiler?: Profiler) {
    await step.prepare?.(page);
    // A step fired in-page arms the timer itself, in the same task as its input.
    if (!step.armsItself) await (await bench(page)).evaluate((b, min) => b.arm(min, 'input'), step.minCharts);
    await step.act(page);
    const sample = await waitQuiet(page);
    return { sample, profile: await profiler?.next() };
}

async function runSteps(browser: Browser, scenario: Scenario, rows: Map<string, ResultRow>) {
    const url = pageUrl(scenario.demo);
    const context = await newContext(browser);
    try {
        const page = await context.newPage();
        const warnings: string[] = [];
        collectWarnings(page, warnings);
        await page.goto(url);
        await DEMO_STATES[scenario.demo].ready(page);
        await settle(page);
        await prepareScenario(page, scenario);
        await settle(page);
        const profiler = await startProfiler(page);
        for (let i = 0; i < WARMUP + ITERATIONS; i++) {
            const iteration: [string, Measured][][] = [];
            const samples: BenchSample[] = [];
            for (const step of scenario.steps ?? []) {
                const { sample, profile } = await runStep(page, step, profiler);
                if (i < WARMUP) continue;
                iteration.push(record(rows, scenario, step, sample, profile));
                samples.push(sample);
            }
            if (i >= WARMUP) recordPooled(rows, scenario, iteration, samples);
        }
        for (const entry of rows.values()) entry.warnings.push(...warnings);
    } finally {
        await context.close();
    }
}

const loadSamples: { scenario: string; before: number[]; after: number[]; ms: number }[] = [];

test.describe.configure({ mode: 'serial' });

for (const scenario of SCENARIOS) {
    const name = `${scenario.demo}/${scenario.id}`;
    if (FILTERS.length > 0 && !FILTERS.some((f) => name.includes(f))) continue;
    test(name, async ({ browser }) => {
        test.setTimeout(20 * 60_000);
        const rows = rowsFor(scenario);
        const before = loadavg();
        const started = Date.now();
        if (scenario.kind === 'load') await runLoad(browser, scenario, rows);
        else await runSteps(browser, scenario, rows);
        loadSamples.push({ scenario: name, before, after: loadavg(), ms: Date.now() - started });
        finish(scenario, rows);
    });
}

test.afterAll(() => {
    mkdirSync(dirname(OUT), { recursive: true });
    writeFileSync(
        OUT,
        JSON.stringify(
            {
                side: SIDE,
                url: URL_ROOT,
                iterations: ITERATIONS,
                warmup: WARMUP,
                profile: PROFILE,
                load: loadSamples,
                examples,
            },
            null,
            2
        ) + '\n'
    );
});
