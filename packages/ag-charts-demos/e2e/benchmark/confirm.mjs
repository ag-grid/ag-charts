#!/usr/bin/env node
/* eslint-disable no-console */
// Confirms gate trips on a second VM; the rule and its cost are in README.md (Confirmation).
import { appendFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Runner minutes a job spends before and after its benchmark passes (checkout, install, build, upload). */
const SETUP_MINUTES = 4;

const [command, ...rest] = process.argv.slice(2);
const option = (name) => rest.find((_, i, all) => all[i - 1] === name);

/** Each job artifact holds job.json (its matrix entry) and results/<label>/ with gate.json and the pass reports. */
function loadJobs(root) {
    if (!root || !existsSync(root)) return new Map();
    // One matching artifact downloads into root itself; several download into one folder each.
    const dirs = [root, ...readdirSync(root).map((name) => join(root, name))].filter((d) =>
        existsSync(join(d, 'job.json'))
    );
    const jobs = new Map();
    for (const jobDir of dirs) {
        const job = JSON.parse(readFileSync(join(jobDir, 'job.json'), 'utf8'));
        const resultsDir = join(jobDir, 'results', `${job.demo}-${job.mode}-${job.repeat}`);
        const gateFile = join(resultsDir, 'gate.json');
        const gate = existsSync(gateFile) ? JSON.parse(readFileSync(gateFile, 'utf8')) : null;
        jobs.set(`${job.demo}-${job.mode}-${job.repeat}`, { job, resultsDir, rows: gate?.rows ?? null });
    }
    return jobs;
}

/** `showcase-trading-terminal / range-button / ...` runs under the `trading-terminal/range-button` filter. */
const scenarioOf = (key) => {
    const [example, testCase] = key.split(' / ');
    return `${example.replace(/^showcase-/, '')}/${testCase}`;
};

const tripped = (rows) => Object.entries(rows ?? {}).filter(([, row]) => row.trips);

/** Minutes this job's passes spent in the given scenarios, from the per-scenario times in its pass reports. */
function scenarioMinutes(resultsDir, scenarios) {
    let ms = 0;
    for (const file of readdirSync(resultsDir).filter((f) => /^(base|aa|compare)-run\d+\.json$/.test(f))) {
        const pass = JSON.parse(readFileSync(join(resultsDir, file), 'utf8'));
        for (const sample of pass.load) if (scenarios.includes(sample.scenario)) ms += sample.ms;
    }
    return ms / 60_000;
}

function plan() {
    const jobs = loadJobs(option('--results'));
    const budget = Number(option('--budget-minutes') ?? Infinity);
    const candidates = [];
    for (const [id, { job, resultsDir, rows }] of jobs) {
        const scenarios = [...new Set(tripped(rows).map(([key]) => scenarioOf(key)))];
        if (scenarios.length === 0) continue;
        const minutes = SETUP_MINUTES + scenarioMinutes(resultsDir, scenarios);
        candidates.push({ id, minutes, entry: { ...job, filter: scenarios.join(',') } });
    }
    // Cheapest first, so a budget cut drops the fewest reruns.
    candidates.sort((a, b) => a.minutes - b.minutes);
    const chosen = [];
    const skipped = [];
    let spent = 0;
    for (const candidate of candidates) {
        if (spent + candidate.minutes > budget) skipped.push(candidate.id);
        else {
            chosen.push(candidate);
            spent += candidate.minutes;
        }
    }
    for (const c of chosen) console.log(`rerun ${c.id} (${c.entry.filter}), about ${c.minutes.toFixed(0)} min`);
    for (const id of skipped) console.log(`::warning::${id} tripped but was not rerun: over the rerun budget`);
    const output = process.env.GITHUB_OUTPUT;
    if (output) {
        appendFileSync(output, `matrix=${JSON.stringify(chosen.map((c) => c.entry))}\n`);
        appendFileSync(output, `skipped=${JSON.stringify(skipped)}\n`);
    }
}

const pct = (value) => `${(value * 100).toFixed(1)}%`;

function report() {
    const first = loadJobs(option('--first'));
    const rerun = loadJobs(option('--rerun'));
    const lines = ['# Showcase benchmark: confirmed alerts', ''];
    lines.push('A row alerts only when it trips the gate in its first job and again, the same way, in a rerun of that');
    lines.push('demo job on another VM.');
    lines.push('');
    lines.push('| Job | Gated rows | Tripped first | Rerun | Confirmed |');
    lines.push('|---|---:|---:|---|---:|');
    const confirmed = [];
    const jobs = {};
    for (const [id, { rows }] of [...first].sort(([a], [b]) => a.localeCompare(b))) {
        const trips = tripped(rows);
        const second = rerun.get(id);
        const both = trips.filter(([key, row]) => {
            const again = second?.rows?.[key];
            return again?.trips && Math.sign(again.change) === Math.sign(row.change);
        });
        let rerunText = 'not needed';
        if (trips.length > 0 && !second) rerunText = 'not run';
        else if (trips.length > 0) rerunText = second.rows ? 'yes' : 'failed';
        lines.push(
            `| ${id} | ${rows ? Object.keys(rows).length : 'failed'} | ${trips.length} | ${rerunText} | ${both.length} |`
        );
        jobs[id] = {
            gated: rows ? Object.keys(rows).length : null,
            tripped: trips.map(([key, row]) => ({ key, change: row.change, again: second?.rows?.[key] ?? null })),
            rerun: rerunText,
            confirmed: both.map(([key]) => key),
        };
        for (const [key, row] of both) confirmed.push({ id, key, first: row, rerun: second.rows[key] });
    }
    lines.push('');
    if (confirmed.length === 0) lines.push('No confirmed alerts.');
    else {
        lines.push('| Job | Row | First change (gate) | Rerun change (gate) |');
        lines.push('|---|---|---:|---:|');
        for (const c of confirmed) {
            lines.push(
                `| ${c.id} | ${c.key} | ${pct(c.first.change)} (${pct(c.first.gate.pct)}) | ${pct(c.rerun.change)} (${pct(c.rerun.gate.pct)}) |`
            );
            console.log(
                `::error title=Confirmed showcase benchmark change::${c.id}: ${c.key} ${pct(c.first.change)}, then ${pct(c.rerun.change)}`
            );
        }
    }
    const text = lines.join('\n') + '\n';
    const out = option('--out');
    if (out) {
        writeFileSync(join(out, 'confirmed.md'), text);
        writeFileSync(join(out, 'confirmed.json'), JSON.stringify({ jobs, confirmed }, null, 2) + '\n');
    }
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
    process.stdout.write(text);
}

if (command === 'plan') plan();
else if (command === 'report') report();
else
    throw new Error(
        'usage: confirm.mjs plan --results <dir> [--budget-minutes <n>] | report --first <dir> --rerun <dir> [--out <dir>]'
    );
