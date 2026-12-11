import { type Browser, type BrowserContext, type Page, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { dirname } from 'node:path';

import { waitForAllChartUpdates } from '../chart-assertions';
import { CONTEXT_OPTIONS, applyPins } from '../parity/pins';
import { DEMO_STATES, settle } from '../parity/states';
import { type BenchSample, type BenchWindow, installObserver } from './observer';
import { SCENARIOS, type Scenario, type Step, prepareScenario } from './scenarios';
import { installTickCapture } from './ticks';

// One pass of the showcase benchmark over one side: every scenario, warm-up iterations then timed
// ones, in one Playwright worker. run.mjs starts it once per side and run, interleaved, and the
// report it writes is the shape tools/benchmark/compare-browser-results.js reads.
//
// Environment: BENCH_URL (where the side's demos are served: <BENCH_URL>/<demo>/dist/), BENCH_OUT (the
// report file), BENCH_SIDE (a label), BENCH_ITERATIONS, BENCH_WARMUP, BENCH_FILTER (a substring of
// `<demo>/<scenario>`), BENCH_PIN_CACHE (where third-party responses are pinned on disk).

const URL_ROOT = required('BENCH_URL');
const OUT = required('BENCH_OUT');
const SIDE = process.env.BENCH_SIDE ?? 'side';
const ITERATIONS = Number(process.env.BENCH_ITERATIONS ?? 8);
const WARMUP = Number(process.env.BENCH_WARMUP ?? 2);
const FILTER = process.env.BENCH_FILTER ?? '';
const PIN_CACHE = process.env.BENCH_PIN_CACHE;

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

function record(rows: Map<string, ResultRow>, scenario: Scenario, step: string | undefined, sample: BenchSample) {
    const testCase = scenario.id;
    const { inputAt, paintedAt, finishedAt } = sample;
    if (inputAt == null || paintedAt == null || finishedAt == null) {
        throw new Error(`${testCase} ${step ?? ''}: incomplete sample ${JSON.stringify(sample)}`);
    }
    const base: Record<string, string> = step == null ? {} : { step };
    // With chart animation off (trading-terminal) the two end points are the same instant: one row.
    const endpoints = scenario.animated
        ? ([
              ['painted', paintedAt],
              ['finished', finishedAt],
          ] as const)
        : ([['settled', finishedAt]] as const);
    for (const [endpoint, end] of endpoints) {
        const entry = row(rows, testCase, { ...base, endpoint });
        entry.timings.push(end - inputAt);
        entry.renderDeltas.push(sample.renderDeltas);
        entry.chartCounts.push(sample.charts);
        entry.paintedTransitions.push(sample.paintedTransitions);
        entry.fontsLoaded.push(sample.fontsLoaded);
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
            await page.goto(url);
            await DEMO_STATES[scenario.demo].ready(page);
            const sample = await waitQuiet(page);
            if (i >= WARMUP) record(rows, scenario, undefined, sample);
            for (const entry of rows.values()) entry.warnings.push(...warnings);
        } finally {
            await context.close();
        }
    }
}

async function runStep(page: Page, step: Step) {
    await step.prepare?.(page);
    // A step fired in-page arms the timer itself, in the same task as its input.
    if (!step.armsItself) await (await bench(page)).evaluate((b, min) => b.arm(min, 'input'), step.minCharts);
    await step.act(page);
    return waitQuiet(page);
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
        for (let i = 0; i < WARMUP + ITERATIONS; i++) {
            for (const step of scenario.steps ?? []) {
                const sample = await runStep(page, step);
                if (i >= WARMUP) record(rows, scenario, step.name, sample);
            }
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
    const named = FILTER !== '' && name.includes(FILTER);
    if (FILTER !== '' && !named) continue;
    // Opt-in scenarios run only when the filter names them.
    if (scenario.optIn === true && !named) continue;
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
            { side: SIDE, url: URL_ROOT, iterations: ITERATIONS, warmup: WARMUP, load: loadSamples, examples },
            null,
            2
        ) + '\n'
    );
});
