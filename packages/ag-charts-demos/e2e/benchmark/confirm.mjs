#!/usr/bin/env node
// Confirms gate trips on a second VM; the rule, the timeouts and the alert are in README.md (Confirmation).
import { appendFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { SLACK_SECTION_TEXT_LIMIT, fitItems } from '../../../../tools/benchmark/format-utils.js';
import { log } from './log.mjs';

/** Runner minutes a job spends before and after its benchmark passes (checkout, install, build, upload). */
const SETUP_MINUTES = 4;
/** Longer than any setup measured (about 6 min), so the benchmark step hits its limit before the job does. */
const JOB_TIMEOUT_EXTRA_MINUTES = 15;
/** The longest whole-demo hosted job measured (19.0, 27.1 and 49.0 min) × 1.5, rounded up to 5 minutes. */
const RERUN_TIMEOUT_MINUTES = { 'trading-terminal': 30, 'web-analytics': 45, procurement: 75 };

const [command, ...rest] = process.argv.slice(2);
const option = (name) => rest.find((_, i, all) => all[i - 1] === name);
const jsonOption = (name) => JSON.parse(option(name) || '[]');

const idOf = (job) => `${job.demo}-${job.mode}-${job.repeat}`;

function rerunTimeout(job) {
    const minutes = job.rerunTimeout ?? RERUN_TIMEOUT_MINUTES[job.demo];
    if (minutes == null) throw new Error(`no rerun timeout for ${job.demo}: add it to RERUN_TIMEOUT_MINUTES`);
    return minutes;
}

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
        const resultsDir = join(jobDir, 'results', idOf(job));
        const gateFile = join(resultsDir, 'gate.json');
        const rows = existsSync(gateFile) ? JSON.parse(readFileSync(gateFile, 'utf8')).rows : {};
        // A job that gated no row measured nothing, whether or not it wrote gate.json.
        jobs.set(idOf(job), { job, resultsDir, rows: Object.keys(rows).length > 0 ? rows : null });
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
    const budget = Number(option('--budget-minutes') ?? Infinity);
    const candidates = [];
    for (const [id, { job, resultsDir, rows }] of loadJobs(option('--results'))) {
        const scenarios = [...new Set(tripped(rows).map(([key]) => scenarioOf(key)))];
        if (scenarios.length === 0) continue;
        const minutes = SETUP_MINUTES + scenarioMinutes(resultsDir, scenarios);
        const timeout = rerunTimeout(job);
        const limits = { timeout, jobTimeout: timeout + JOB_TIMEOUT_EXTRA_MINUTES };
        candidates.push({ id, minutes, entry: { ...job, filter: scenarios.join(','), ...limits } });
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
    for (const { id, minutes, entry } of chosen)
        log(`rerun ${id} (${entry.filter}), about ${minutes.toFixed(0)} min, limit ${entry.timeout} min`);
    for (const id of skipped) log(`::warning::${id} tripped but was not rerun: over the rerun budget`);
    if (process.env.GITHUB_OUTPUT) {
        appendFileSync(process.env.GITHUB_OUTPUT, `matrix=${JSON.stringify(chosen.map((c) => c.entry))}\n`);
        appendFileSync(process.env.GITHUB_OUTPUT, `skipped=${JSON.stringify(skipped)}\n`);
    }
}

const pct = (value) => `${(value * 100).toFixed(1)}%`;
const signed = (value) => `${value > 0 ? '+' : ''}${pct(value)}`;
const direction = (value) => (value > 0 ? 'slower' : 'faster');

/** Why a tripped job has no usable rerun, or null when it has one. */
function missingRerun(id, job, second, skipped) {
    if (skipped.includes(id)) return 'rerun skipped: over the rerun budget';
    if (second?.rows) return null;
    return `rerun gave no result: it failed or hit its ${rerunTimeout(job)}-minute limit`;
}

/** Sorts every tripped row into confirmed, not confirmed or unknown; a job with no result is unknown too. */
function judge(first, rerun, expected, skipped) {
    const confirmed = [];
    const unknown = [];
    const jobs = [];
    const ids = [...new Set([...expected.map(idOf), ...first.keys()])].sort((a, b) => a.localeCompare(b));
    if (ids.length === 0) unknown.push({ id: 'all jobs', keys: [], reason: 'no job was planned or gave a result' });
    for (const id of ids) {
        const { job, rows } = first.get(id) ?? {};
        const trips = tripped(rows);
        const entry = { id, gated: Object.keys(rows ?? {}).length, tripped: trips.length, rerun: 'not needed' };
        jobs.push(entry);
        entry.notCompared = Object.entries(rows ?? {}).flatMap(([key, row]) => (row.comparable === false ? [key] : []));
        if (!rows) {
            entry.rerun = 'unknown';
            unknown.push({ id, keys: [], reason: 'first job gave no result: it failed, timed out or never ran' });
        }
        if (trips.length === 0) continue;
        const second = rerun.get(id);
        const reason = missingRerun(id, job, second, skipped);
        entry.rerun = reason ? 'unknown' : 'yes';
        if (reason) {
            unknown.push({ id, keys: trips.map(([key]) => key), reason });
            continue;
        }
        const lost = trips.filter(([key]) => !second.rows[key]).map(([key]) => key);
        if (lost.length > 0) unknown.push({ id, keys: lost, reason: 'row missing from the rerun' });
        for (const [key, row] of trips) {
            const again = second.rows[key];
            if (again?.trips && Math.sign(again.change) === Math.sign(row.change))
                confirmed.push({ id, key, first: row, rerun: again });
        }
    }
    return { confirmed, unknown, jobs };
}

/** The Slack message as it would be posted. Nothing sends it, and it names no channel. */
function slackMessage({ confirmed, unknown }, headline, context, url) {
    const section = (head, items) => ({
        type: 'section',
        text: { type: 'mrkdwn', text: fitItems(items, SLACK_SECTION_TEXT_LIMIT, { head }) },
    });
    const blocks = [section('', [`*Showcase benchmark:* ${headline}`, url ? `${context} <${url}|Run>` : context])];
    if (confirmed.length > 0) {
        const items = confirmed.map(
            (c) =>
                `• \`${c.key}\` (${c.id}): ${signed(c.first.change)}, then ${signed(c.rerun.change)}, ${direction(c.first.change)}`
        );
        blocks.push(section('*Confirmed on two VMs*\n', items));
    }
    if (unknown.length > 0) {
        const items = unknown.map(
            (u) => `• ${u.id}: ${u.reason}${u.keys.length > 0 ? ` (tripped rows: ${u.keys.length})` : ''}`
        );
        blocks.push(section('*Unknown: not measured twice, so neither confirmed nor cleared*\n', items));
    }
    return { text: `Showcase benchmark: ${headline}`, blocks };
}

function summaryLines({ confirmed, unknown, jobs }, headline, context) {
    const lines = [`# Showcase benchmark: ${headline}`, '', context, ''];
    lines.push(
        'A row is confirmed when it trips the gate in its first job and again, the same way, in a rerun of that'
    );
    lines.push('demo job on another VM. A tripped row with no usable rerun is unknown. Either one fails this job.', '');
    if (confirmed.length > 0) {
        lines.push('## Confirmed', '', '| Job | Row | First change (gate) | Rerun change (gate) | |');
        lines.push('|---|---|---:|---:|---|');
        for (const { id, key, first, rerun } of confirmed) {
            const cells = [first, rerun].map((row) => `${signed(row.change)} (${pct(row.gate.pct)})`);
            lines.push(`| ${id} | ${key} | ${cells.join(' | ')} | ${direction(first.change)} |`);
        }
        lines.push('');
    }
    if (unknown.length > 0) {
        lines.push('## Unknown', '', '| Job | Reason | Rows |', '|---|---|---|');
        for (const { id, reason, keys } of unknown) lines.push(`| ${id} | ${reason} | ${keys.join('<br>') || 'all'} |`);
        lines.push('');
    }
    lines.push('## Jobs', '', '| Job | Gated rows | Tripped first | Rerun | Confirmed |', '|---|---:|---:|---|---:|');
    for (const job of jobs) {
        const count = confirmed.filter((c) => c.id === job.id).length;
        lines.push(`| ${job.id} | ${job.gated} | ${job.tripped} | ${job.rerun} | ${count} |`);
    }
    lines.push('');
    const notCompared = jobs.flatMap((job) => job.notCompared.map((key) => `- ${job.id}: ${key}`));
    if (notCompared.length > 0) lines.push('## Not compared (an option only one side knows)', '', ...notCompared, '');
    return lines;
}

function report() {
    const verdict = judge(
        loadJobs(option('--first')),
        loadJobs(option('--rerun')),
        jsonOption('--expected'),
        jsonOption('--skipped')
    );
    const { confirmed, unknown } = verdict;
    const alert = confirmed.length > 0 || unknown.length > 0;
    const headline = alert
        ? `${confirmed.length} confirmed, ${unknown.length} unknown`
        : 'nothing confirmed, nothing unknown';
    const context = option('--context') ?? '';
    const lines = summaryLines(verdict, headline, context);
    const message = alert ? slackMessage(verdict, headline, context, option('--url')) : null;
    lines.push('## Slack message (dry run, not sent)', '');
    if (message) lines.push('```json', JSON.stringify(message, null, 2), '```');
    else lines.push('None: there is nothing to alert on.');
    const text = lines.join('\n') + '\n';
    const out = option('--out');
    if (out) {
        writeFileSync(join(out, 'confirmed.md'), text);
        writeFileSync(join(out, 'confirmed.json'), JSON.stringify(verdict, null, 2) + '\n');
        if (message) writeFileSync(join(out, 'slack-message.json'), JSON.stringify(message, null, 2) + '\n');
    }
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
    log(text);
    if (confirmed.length > 0) log(`::error title=Showcase benchmark::${confirmed.length} rows confirmed on two VMs`);
    if (unknown.length > 0)
        log(`::error title=Showcase benchmark::${unknown.length} unknown: ${unknown.map((u) => u.id).join(', ')}`);
    if (alert) process.exitCode = 1;
}

if (command === 'plan') plan();
else if (command === 'report') report();
else
    throw new Error(
        'usage: confirm.mjs plan --results <dir> [--budget-minutes <n>] | report --first <dir> --rerun <dir> ' +
            '[--expected <matrix json>] [--skipped <ids json>] [--context <text>] [--url <run>] [--out <dir>]'
    );
