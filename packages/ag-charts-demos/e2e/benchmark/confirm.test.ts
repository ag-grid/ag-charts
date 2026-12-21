import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROW = 'showcase-trading-terminal / range-button / step=pooled / endpoint=settled';
const GATE = { pct: 0.06, ms: 1 };

interface Job {
    demo: string;
    mode: string;
    repeat: number;
    filter: string;
    runs: number;
    rerunTimeout?: number;
}
type Changes = Record<string, number>;

let root: string;
beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'showcase-confirm-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const job = (demo: string, extra: Partial<Job> = {}): Job => ({
    demo,
    mode: 'nightly',
    repeat: 1,
    filter: demo,
    runs: 3,
    ...extra,
});

const rowOf = (demo: string, scenario = 'cold-load') => `showcase-${demo} / ${scenario} / endpoint=painted`;

/** Writes one job artifact; `changes` null is a job that ended before it wrote gate.json. */
function writeJob(stage: 'first' | 'rerun', entry: Job, changes: Changes | null, scenarioMs: Changes = {}) {
    const id = `${entry.demo}-${entry.mode}-${entry.repeat}`;
    const results = join(root, stage, id, 'results', id);
    mkdirSync(results, { recursive: true });
    writeFileSync(join(root, stage, id, 'job.json'), JSON.stringify(entry));
    const load = Object.entries(scenarioMs).map(([scenario, ms]) => ({ scenario, ms }));
    writeFileSync(join(results, 'base-run1.json'), JSON.stringify({ load }));
    if (changes == null) return;
    const rows = Object.fromEntries(
        Object.entries(changes).map(([key, change]) => [
            key,
            { change, ms: change * 100, gate: GATE, comparable: true, trips: Math.abs(change) > GATE.pct },
        ])
    );
    writeFileSync(join(results, 'gate.json'), JSON.stringify({ rows }));
}

function confirm(...args: string[]) {
    const output = join(root, 'github-output');
    writeFileSync(output, '');
    const result = spawnSync(process.execPath, [join(HERE, 'confirm.mjs'), ...args], {
        encoding: 'utf8',
        env: { ...process.env, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: join(root, 'step-summary.md') },
    });
    const outputs = Object.fromEntries(
        readFileSync(output, 'utf8')
            .split('\n')
            .filter(Boolean)
            .map((line) => [line.slice(0, line.indexOf('=')), JSON.parse(line.slice(line.indexOf('=') + 1))])
    );
    return { status: result.status, stderr: result.stderr, outputs };
}

const plan = (...args: string[]) => confirm('plan', '--results', join(root, 'first'), ...args);

function report(expected: Job[], ...args: string[]) {
    const out = join(root, 'out');
    mkdirSync(out, { recursive: true });
    const stages = ['--first', join(root, 'first'), '--rerun', join(root, 'rerun')];
    const { status } = confirm('report', ...stages, '--out', out, '--expected', JSON.stringify(expected), ...args);
    const { confirmed, unknown } = JSON.parse(readFileSync(join(out, 'confirmed.json'), 'utf8'));
    const slack = () => JSON.parse(readFileSync(join(out, 'slack-message.json'), 'utf8'));
    return { status, confirmed, unknown, slack, summary: readFileSync(join(root, 'step-summary.md'), 'utf8') };
}

describe('confirm.mjs plan', () => {
    it('gives each demo its own rerun limit and only the scenarios that tripped', () => {
        for (const demo of ['trading-terminal', 'web-analytics', 'procurement'])
            writeJob('first', job(demo), { [rowOf(demo)]: 0.2, [rowOf(demo, 'tab-switch')]: 0.01 });
        const { matrix, skipped } = plan().outputs;
        const limits = Object.fromEntries(matrix.map((e: Job & { timeout: number }) => [e.demo, e.timeout]));
        expect(limits).toEqual({ 'trading-terminal': 30, 'web-analytics': 45, procurement: 75 });
        expect(matrix.map((e: Job) => e.filter).sort()).toEqual([
            'procurement/cold-load',
            'trading-terminal/cold-load',
            'web-analytics/cold-load',
        ]);
        expect(skipped).toEqual([]);
    });

    it('lets a matrix entry override the limit', () => {
        writeJob('first', job('trading-terminal', { rerunTimeout: 1 }), { [ROW]: 0.2 });
        expect(plan().outputs.matrix[0]).toMatchObject({ timeout: 1, jobTimeout: 16 });
    });

    it('fails on a demo with no limit', () => {
        writeJob('first', job('new-demo'), { [rowOf('new-demo')]: 0.2 });
        const { status, stderr } = plan();
        expect(status).toBe(1);
        expect(stderr).toContain('no rerun timeout for new-demo');
    });

    it('drops the dearest rerun when the budget runs out', () => {
        writeJob('first', job('procurement'), { [rowOf('procurement')]: 0.2 }, { 'procurement/cold-load': 600_000 });
        writeJob('first', job('trading-terminal'), { [ROW]: 0.2 }, { 'trading-terminal/range-button': 60_000 });
        const { matrix, skipped } = plan('--budget-minutes', '10').outputs;
        expect(matrix.map((e: Job) => e.demo)).toEqual(['trading-terminal']);
        expect(skipped).toEqual(['procurement-nightly-1']);
    });
});

describe('confirm.mjs report', () => {
    const entry = job('trading-terminal');
    const id = 'trading-terminal-nightly-1';

    it.each([
        ['nothing trips', { [ROW]: 0.01 }, null],
        ['the rerun does not trip', { [ROW]: 0.2 }, { [ROW]: 0.01 }],
        ['the rerun trips the other way', { [ROW]: 0.2 }, { [ROW]: -0.2 }],
    ])('passes when %s', (_, first: Changes, rerun: Changes | null) => {
        writeJob('first', entry, first);
        if (rerun) writeJob('rerun', entry, rerun);
        const { status, confirmed, unknown, summary } = report([entry]);
        expect({ status, confirmed, unknown }).toEqual({ status: 0, confirmed: [], unknown: [] });
        expect(summary).toContain('nothing confirmed, nothing unknown');
    });

    it.each([
        ['slower', 0.2],
        ['faster', -0.2],
    ])('fails on a row that is %s in both runs', (word, change) => {
        writeJob('first', entry, { [ROW]: change });
        writeJob('rerun', entry, { [ROW]: change });
        const { status, confirmed, unknown, slack, summary } = report([entry]);
        expect({ status, count: confirmed.length, unknown }).toEqual({ status: 1, count: 1, unknown: [] });
        expect(summary.split('\n')[0]).toBe('# Showcase benchmark: 1 confirmed, 0 unknown');
        expect(slack().blocks[1].text.text).toContain(word);
    });

    it('reports a budget-skipped rerun as unknown', () => {
        writeJob('first', entry, { [ROW]: 0.2 });
        const { status, unknown, summary } = report([entry], '--skipped', JSON.stringify([id]));
        expect(status).toBe(1);
        expect(unknown).toEqual([{ id, keys: [ROW], reason: 'rerun skipped: over the rerun budget' }]);
        expect(summary).toContain('0 confirmed, 1 unknown');
    });

    it.each([
        ['left no artifact', undefined],
        ['wrote no gate.json', null],
        ['gated no row', {}],
    ])('reports a rerun that %s as unknown', (_, rerun: Changes | null | undefined) => {
        writeJob('first', entry, { [ROW]: 0.2 });
        if (rerun !== undefined) writeJob('rerun', entry, rerun);
        const { status, unknown } = report([entry]);
        expect(status).toBe(1);
        expect(unknown).toHaveLength(1);
        expect(unknown[0].reason).toContain('30-minute limit');
    });

    it('reports only the tripped rows a rerun lacks as unknown', () => {
        const other = rowOf('trading-terminal');
        writeJob('first', entry, { [ROW]: 0.2, [other]: 0.2 });
        writeJob('rerun', entry, { [ROW]: 0.2 });
        const { status, confirmed, unknown } = report([entry]);
        expect(status).toBe(1);
        expect(confirmed.map((c: { key: string }) => c.key)).toEqual([ROW]);
        expect(unknown).toEqual([{ id, keys: [other], reason: 'row missing from the rerun' }]);
    });

    it('reports a planned first job with no result as unknown', () => {
        writeJob('first', entry, { [ROW]: 0.01 });
        writeJob('first', job('web-analytics'), null);
        const { status, unknown } = report([entry, job('web-analytics'), job('procurement')]);
        expect(status).toBe(1);
        expect(unknown.map((u: { id: string }) => u.id)).toEqual(['procurement-nightly-1', 'web-analytics-nightly-1']);
    });

    it('fails when nothing was planned and nothing ran', () => {
        const { status, unknown } = report([]);
        expect({ status, count: unknown.length }).toEqual({ status: 1, count: 1 });
    });

    it('keeps every Slack section within the block limit and counts what it drops', () => {
        const rows = Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`${ROW} ${i}`, 0.2]));
        writeJob('first', entry, rows);
        writeJob('rerun', entry, rows);
        const blocks: { text: { text: string } }[] = report([entry]).slack().blocks;
        for (const block of blocks) expect(block.text.text.length).toBeLessThanOrEqual(3000);
        expect(blocks[1].text.text).toMatch(/…and \d+ more$/);
    });
});
