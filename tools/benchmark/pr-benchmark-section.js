/**
 * The `benchmarks` section of the consolidated PR report comment (`<!-- pr-report -->`), written by
 * the `/benchmarks` jobs in .github/workflows/benchmark.yml with the shared pr-report.mjs module that
 * .github/actions/pr-report-comment installs.
 *
 * The section shows the latest finished run in full, any runs still in progress, and a one-line row
 * for each earlier run. That history only lives in the comment, so the section carries its own state
 * as JSON in a hidden `<!-- benchmarks-state … -->` comment, read back on the next write.
 *
 * Runs in a job that has not installed the repo's dependencies: Node built-ins only.
 */

const fs = require('node:fs');

const SECTION_FILE = '40-benchmarks.md';
const REPORT_MARKER = '<!-- pr-report -->';
const STATE_RE = /<!-- benchmarks-state (\{[\s\S]*?\}) -->/;
const STATE_VERSION = 1;

/** Earlier runs kept in the history table. */
const MAX_HISTORY = 10;
/** Longer than the whole workflow can run, so an older "running" entry is a run that never finished. */
const RUNNING_EXPIRY_MS = 6 * 60 * 60 * 1000;
/** Example names listed before the scope label summarises the rest. */
const MAX_SCOPE_NAMES = 5;
/** Example names kept from a comment, which is untrusted text. */
const MAX_REQUESTED_NAMES = 50;
/** Jobs in the order they run, to name the first one that failed. */
const JOBS = ['resolve', 'build', 'benchmark', 'report'];

const STATUS_ICON = { ok: '✅', warn: '⚠️', error: '❌' };

const emptyState = () => ({ v: STATE_VERSION, running: [], latest: null, history: [] });

/** The examples a `/benchmarks a b,c` comment names; an empty list means the full suite. */
function parseScope(commentBody) {
    const firstLine = String(commentBody ?? '').split(/\r?\n/, 1)[0];
    if (!firstLine.startsWith('/benchmarks')) return [];
    return firstLine
        .slice('/benchmarks'.length)
        .split(/[\s,]+/)
        .filter((name) => /^[\w.-]+$/.test(name))
        .slice(0, MAX_REQUESTED_NAMES);
}

/**
 * The section state from the PR's comments, oldest first (`{ body, user: { type } }`), or an empty
 * state. Reads the comment the shared action writes to, the oldest bot-authored report comment, so a
 * person's comment cannot plant a state.
 */
function readState(comments) {
    const oldestFirst = [...(comments ?? [])].sort((a, b) => a.id - b.id);
    for (const comment of oldestFirst) {
        if (comment?.user?.type !== 'Bot') continue;
        const body = String(comment.body ?? '');
        if (!body.trimStart().startsWith(REPORT_MARKER)) continue;
        const match = STATE_RE.exec(body);
        if (!match) return emptyState();
        try {
            const state = JSON.parse(match[1]);
            if (state?.v !== STATE_VERSION) return emptyState();
            return {
                v: STATE_VERSION,
                running: Array.isArray(state.running) ? state.running : [],
                latest: state.latest ?? null,
                history: Array.isArray(state.history) ? state.history : [],
            };
        } catch {
            return emptyState();
        }
    }
    return emptyState();
}

/** JSON that cannot end the HTML comment it sits in: `--` and angle brackets only occur in strings. */
function encodeState(state) {
    return JSON.stringify(state).replace(/--/g, '-\\u002d').replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
}

function dropExpiredRunning(running, now) {
    return running.filter((r) => now - Date.parse(r.startedAt) < RUNNING_EXPIRY_MS);
}

const hasFinished = (state, runId) => state.latest?.runId === runId || state.history.some((r) => r.runId === runId);

/**
 * Record a run that has started. A run already listed (a re-run of its jobs) is replaced in place, and
 * one that has already finished is not listed again, so applying the same start twice changes nothing.
 */
function startRun(state, run, now = Date.now()) {
    const running = dropExpiredRunning(state.running, now);
    if (hasFinished(state, run.runId)) return { ...state, running: running.filter((r) => r.runId !== run.runId) };
    const index = running.findIndex((r) => r.runId === run.runId);
    return {
        ...state,
        running: index === -1 ? [...running, run] : running.map((r, i) => (i === index ? run : r)),
    };
}

/**
 * Record a finished run as the latest, moving the previous latest into the history. Finishing the
 * same run again (a re-run of failed jobs) replaces its earlier result rather than duplicating it.
 */
function finishRun(state, run, now = Date.now()) {
    const running = dropExpiredRunning(
        state.running.filter((r) => r.runId !== run.runId),
        now
    );
    let history = state.history.filter((r) => r.runId !== run.runId);
    if (state.latest && state.latest.runId !== run.runId) {
        const { report: _report, ...previous } = state.latest;
        history = [previous, ...history];
    }
    return { ...state, running, latest: run, history: history.slice(0, MAX_HISTORY) };
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Status and one-line summary of a comparison from `compare-browser-results.js --format json`. */
function verdictFromComparison(comparison) {
    const notable = comparison.notable?.length ?? 0;
    if (notable > 0) return { status: 'warn', summary: plural(notable, 'notable regression') };
    const excluded = comparison.excluded?.length || comparison.errors?.length || 0;
    if (excluded > 0) {
        return { status: 'warn', summary: `no notable regressions, ${excluded} excluded (failed or timed out)` };
    }
    return { status: 'ok', summary: 'no notable regressions' };
}

/**
 * The outcome of a run from its job results (`success`, `failure`, `cancelled` or `skipped`) and the
 * comparison, when the report job produced one.
 */
function runOutcome(results, comparison) {
    if (results.report === 'success' && comparison) return verdictFromComparison(comparison);
    if (JOBS.some((job) => results[job] === 'cancelled')) return { status: 'warn', summary: 'cancelled' };
    const failed = JOBS.find((job) => results[job] === 'failure');
    return { status: 'error', summary: failed ? `failed in the ${failed} job` : 'failed' };
}

/**
 * The examples a run covered. Markdown code spans by default; the section heading becomes an HTML
 * `<summary>`, where Markdown is not rendered, so it asks for `<code>` tags instead.
 */
function scopeLabel(scope, { html = false } = {}) {
    if (!scope?.length) return 'all examples';
    const shown = scope.slice(0, MAX_SCOPE_NAMES).map((name) => (html ? `<code>${name}</code>` : `\`${name}\``));
    const rest = scope.length - shown.length;
    return rest > 0 ? `${shown.join(', ')} and ${rest} more` : shown.join(', ');
}

const shortSha = (sha) => (sha ? `\`${sha.slice(0, 10)}\`` : '—');
const formatTime = (iso) => (iso ? `${iso.slice(0, 10)} ${iso.slice(11, 16)}` : '—');
const runLink = (run) => `[run ${run.runId}](${run.url})`;

function renderLatest(latest) {
    const facts = [runLink(latest), scopeLabel(latest.scope), `head ${shortSha(latest.headSha)}`];
    if (latest.baseLabel) facts.push(`against ${latest.baseLabel}`);
    facts.push(`finished ${formatTime(latest.finishedAt)} UTC`);
    const lines = [`**Latest:** ${facts.join(' · ')}`, ''];
    if (latest.report) {
        lines.push('```', latest.report.replace(/\s+$/, ''), '```');
    } else {
        lines.push(
            `${STATUS_ICON[latest.status]} Benchmarks ${latest.summary}. See the ${runLink(latest)} for details.`
        );
    }
    return lines;
}

/** The section fragment: a `## [status] Title` heading, then the content, then the hidden state. */
function renderFragment(state) {
    const { latest, running, history } = state;
    let heading;
    if (latest) {
        const inProgress = running.length > 0 ? `; ${plural(running.length, 'run')} in progress` : '';
        heading = `## [${latest.status}] Benchmarks: ${latest.summary} (${scopeLabel(latest.scope, { html: true })}${inProgress})`;
    } else {
        heading = `## Benchmarks: running (${scopeLabel(running[0]?.scope, { html: true })})`;
    }

    const lines = [heading, ''];
    for (const run of running) {
        lines.push(
            `⏱️ **Running:** ${runLink(run)} · ${scopeLabel(run.scope)} · head ${shortSha(run.headSha)} · started ${formatTime(run.startedAt)} UTC`,
            ''
        );
    }
    if (latest) lines.push(...renderLatest(latest), '');
    if (history.length > 0) {
        lines.push(
            '**Earlier runs**',
            '',
            '| Finished (UTC) | Examples | Head | Result | Run |',
            '|---|---|---|---|---|'
        );
        for (const run of history) {
            lines.push(
                `| ${formatTime(run.finishedAt)} | ${scopeLabel(run.scope)} | ${shortSha(run.headSha)} | ${STATUS_ICON[run.status]} ${run.summary} | ${runLink(run)} |`
            );
        }
        lines.push('');
    }
    lines.push(`<!-- benchmarks-state ${encodeState(state)} -->`);
    return lines.join('\n') + '\n';
}

function readComparison(file) {
    if (!file || !fs.existsSync(file)) return null;
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
        return null;
    }
}

function readReport(file) {
    return file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
}

const sameEntry = (a, b) => a != null && JSON.stringify(a) === JSON.stringify(b);
const withoutReport = ({ report: _report, ...rest }) => rest;

/**
 * The update one job makes to the section, fixed when the job starts so every attempt applies the same
 * change: `apply` merges it into whatever state is live, and `reflected` says whether the live state
 * already holds it. `outcome` is the run's verdict (`null` on start). `env` carries the workflow values.
 */
function buildChange({ mode, env, now = Date.now() }) {
    const run = {
        runId: Number(env.RUN_ID),
        url: env.RUN_URL,
        scope: parseScope(env.COMMENT_BODY),
        headSha: env.HEAD_SHA || '',
    };
    if (mode === 'start') {
        const started = { ...run, startedAt: new Date(now).toISOString() };
        return {
            outcome: null,
            apply: (state) => startRun(state, started, now),
            reflected: (state) => state.running.some((r) => sameEntry(r, started)) || hasFinished(state, started.runId),
        };
    }
    if (mode === 'finish') {
        const comparison = readComparison(env.COMPARISON_JSON);
        const outcome = runOutcome(
            {
                resolve: env.RESOLVE_RESULT,
                build: env.BUILD_RESULT,
                benchmark: env.BENCHMARK_RESULT,
                report: env.REPORT_RESULT,
            },
            comparison
        );
        const report = comparison ? readReport(env.COMPARISON_LOG) : '';
        const finished = {
            ...run,
            baseLabel: env.BASE_LABEL || '',
            finishedAt: new Date(now).toISOString(),
            ...outcome,
            ...(report ? { report } : {}),
        };
        return {
            outcome,
            apply: (state) => finishRun(state, finished, now),
            // A run that finished later may already have moved this one into the history.
            reflected: (state) =>
                sameEntry(state.latest, finished) || state.history.some((r) => sameEntry(r, withoutReport(finished))),
        };
    }
    throw new Error(`pr-benchmark-section: unknown mode ${JSON.stringify(mode)}`);
}

/**
 * Merge `change` into the PR's `benchmarks` section until the live comment holds it. Other runs of
 * this workflow write the same section at the same time, so each attempt re-reads the live state and
 * merges into it; the shared action's own check compares exact content, which another writer's merge
 * changes, so success is judged here by whether this job's change is present. `prReport` is the shared
 * pr-report.mjs module. Returns true once the change is confirmed.
 */
async function writeSection({
    change,
    github,
    owner,
    repo,
    issueNumber,
    prReport,
    log = { info: () => {}, warning: () => {} },
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    maxAttempts = 6,
    settleMs = 4000,
}) {
    const liveState = async () =>
        readState(
            await github.paginate(github.rest.issues.listComments, {
                owner,
                repo,
                issue_number: issueNumber,
                per_page: 100,
            })
        );

    for (let attempt = 1; ; attempt++) {
        const state = await liveState();
        if (change.reflected(state)) {
            log.info(`benchmarks section: up to date (after ${attempt - 1} write(s)).`);
            return true;
        }
        if (attempt > maxAttempts) break;
        const section = prReport.parseFragment(SECTION_FILE, renderFragment(change.apply(state)));
        const result = await prReport.upsertSections({
            github,
            owner,
            repo,
            issueNumber,
            sections: [section],
            maxAttempts: 1,
            settleMs,
            // Its "could not confirm" is expected when another writer merged in; this loop judges success.
            log: { info: log.info, warning: log.info },
            sleep,
        });
        if (result?.overflowed?.includes(section.id)) {
            log.warning('benchmarks section: too large for the PR report comment; replaced by a notice.');
            return false;
        }
        // Spread the retries of writers that collided, so they stop overwriting each other.
        await sleep(Math.round(500 * attempt * (1 + Math.random())));
    }
    log.warning(`benchmarks section: could not confirm this run's update after ${maxAttempts} writes.`);
    return false;
}

module.exports = {
    MAX_HISTORY,
    SECTION_FILE,
    buildChange,
    finishRun,
    parseScope,
    readState,
    renderFragment,
    runOutcome,
    startRun,
    verdictFromComparison,
    writeSection,
};
