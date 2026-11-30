const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
    MAX_HISTORY,
    SECTION_FILE,
    finishRun,
    parseScope,
    readState,
    renderFragment,
    runOutcome,
    startRun,
    writeFragment,
} = require('./pr-benchmark-section');

/** The `benchmarks` section of a PR, as the `/benchmarks` start and finish jobs write it across runs. */

const NOW = Date.parse('2026-11-30T12:00:00Z');
const HOUR = 60 * 60 * 1000;
const empty = () => readState([]);
const finished = (runId, extra = {}) => ({
    runId,
    url: `https://example.test/runs/${runId}`,
    scope: ['high-perf-bar'],
    headSha: 'abcdef0123456789',
    finishedAt: '2026-11-30T11:00:00.000Z',
    status: 'ok',
    summary: 'no notable regressions',
    report: `report of ${runId}`,
    ...extra,
});
const running = (runId, startedAt = new Date(NOW).toISOString()) => ({
    runId,
    url: `https://example.test/runs/${runId}`,
    scope: [],
    headSha: '0123456789abcdef',
    startedAt,
});

/** The PR comment the shared action would hold for this fragment, as far as `readState` reads it. */
function reportComment(fragment, type = 'Bot') {
    return { user: { type }, body: `<!-- pr-report -->\n\n<details>\n${fragment}\n</details>\n` };
}

function withTempDir(fn) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-benchmark-section-'));
    try {
        return fn(dir);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

test('parseScope reads the example names from the first line of a /benchmarks comment', () => {
    assert.deepEqual(parseScope('/benchmarks high-perf-bar, high-perf-line\nsecond line names-ignored'), [
        'high-perf-bar',
        'high-perf-line',
    ]);
    assert.deepEqual(parseScope('/benchmarks\n<!-- multica-agent -->'), []);
    assert.deepEqual(parseScope('/benchmarks ok-name `bad` <b>x</b> [link](u)'), ['ok-name']);
    assert.deepEqual(parseScope('please run /benchmarks a'), []);
});

test('the state survives a round trip through the comment, even when the report holds comment terminators', () => {
    const report = 'Notable Regressions (>10%, >=2ms) -- see --> here <!-- x --> ---';
    const state = finishRun(empty(), finished(1, { report }), NOW);
    const read = readState([reportComment(renderFragment(state))]);
    assert.deepEqual(read, state);
    const stateLine = renderFragment(state)
        .split('\n')
        .find((l) => l.startsWith('<!-- benchmarks-state'));
    assert.equal(stateLine.indexOf('-->'), stateLine.length - 3, 'only the closing --> may end the hidden state');
});

test('readState ignores a report comment written by a person rather than a bot', () => {
    const forged = finishRun(empty(), finished(99), NOW);
    assert.deepEqual(readState([reportComment(renderFragment(forged), 'User')]), empty());
});

test('readState starts afresh from a comment with no state, or a state it cannot read', () => {
    assert.deepEqual(readState([reportComment('## [ok] Other section\n\ncontent')]), empty());
    assert.deepEqual(readState([reportComment('<!-- benchmarks-state {not json} -->')]), empty());
    assert.deepEqual(readState([reportComment('<!-- benchmarks-state {"v":0} -->')]), empty());
});

test('finishing a run makes it the latest and moves the previous latest, without its report, into the history', () => {
    let state = finishRun(empty(), finished(1), NOW);
    state = finishRun(state, finished(2), NOW);
    assert.equal(state.latest.runId, 2);
    assert.deepEqual(
        state.history.map((r) => r.runId),
        [1]
    );
    assert.equal(state.history[0].report, undefined);
});

test('the history keeps the most recent runs only', () => {
    let state = empty();
    for (let runId = 1; runId <= MAX_HISTORY + 3; runId++) state = finishRun(state, finished(runId), NOW);
    assert.equal(state.history.length, MAX_HISTORY);
    assert.equal(state.history[0].runId, MAX_HISTORY + 2);
});

test('finishing the same run again (a re-run of its failed jobs) replaces its result', () => {
    let state = finishRun(empty(), finished(1), NOW);
    state = finishRun(state, finished(2, { status: 'error', summary: 'failed in the build job' }), NOW);
    state = finishRun(state, finished(2), NOW);
    assert.equal(state.latest.status, 'ok');
    assert.deepEqual(
        state.history.map((r) => r.runId),
        [1]
    );
});

test('a started run is listed until it finishes, and one that never finished expires', () => {
    let state = startRun(empty(), running(1, new Date(NOW - 7 * HOUR).toISOString()), NOW);
    state = startRun(state, running(2), NOW);
    state = startRun(state, running(2), NOW);
    assert.deepEqual(
        state.running.map((r) => r.runId),
        [2]
    );
    state = finishRun(state, finished(2), NOW);
    assert.deepEqual(state.running, []);
});

test('runOutcome reads the verdict from the comparison, else names the first job that failed', () => {
    const success = { resolve: 'success', build: 'success', benchmark: 'success', report: 'success' };
    assert.deepEqual(runOutcome(success, { notable: [], excluded: [], errors: [] }), {
        status: 'ok',
        summary: 'no notable regressions',
    });
    assert.deepEqual(runOutcome(success, { notable: ['a', 'b'], excluded: [] }), {
        status: 'warn',
        summary: '2 notable regressions',
    });
    assert.deepEqual(runOutcome(success, { notable: [], excluded: ['x: timeout'] }), {
        status: 'warn',
        summary: 'no notable regressions, 1 excluded (failed or timed out)',
    });
    assert.deepEqual(runOutcome({ resolve: 'failure', build: 'skipped', benchmark: 'skipped', report: 'skipped' }), {
        status: 'error',
        summary: 'failed in the resolve job',
    });
    assert.deepEqual(runOutcome({ resolve: 'success', build: 'failure', benchmark: 'skipped', report: 'failure' }), {
        status: 'error',
        summary: 'failed in the build job',
    });
    assert.deepEqual(runOutcome({ resolve: 'success', build: 'success', benchmark: 'cancelled', report: 'skipped' }), {
        status: 'warn',
        summary: 'cancelled',
    });
});

test('the heading carries the latest verdict, and no review marker leads the content', () => {
    let state = finishRun(empty(), finished(1, { status: 'warn', summary: '1 notable regression' }), NOW);
    state = startRun(state, running(2), NOW);
    const [heading, blank, firstContentLine] = renderFragment(state).split('\n');
    assert.equal(heading, '## [warn] Benchmarks: 1 notable regression (<code>high-perf-bar</code>; 1 run in progress)');
    assert.equal(blank, '');
    assert.match(firstContentLine, /^⏱️ \*\*Running:\*\* \[run 2\]/);
    assert.doesNotMatch(firstContentLine, /^\s*<!--/);
});

test('with no finished run yet the heading has no status, so the summary has no icon', () => {
    const [heading] = renderFragment(startRun(empty(), running(1), NOW)).split('\n');
    assert.equal(heading, '## Benchmarks: running (all examples)');
});

test('writeFragment records a run at start and its comparison at finish', () =>
    withTempDir((dir) => {
        const outDir = path.join(dir, 'pr-sections');
        const comparisonJson = path.join(dir, 'browser-benchmark.json');
        const comparisonLog = path.join(dir, 'browser-benchmark.log');
        fs.writeFileSync(comparisonJson, JSON.stringify({ notable: [], excluded: [], errors: [] }));
        fs.writeFileSync(comparisonLog, 'Comparing base vs. head\n┌───┐\n');
        const env = {
            RUN_ID: '46404399951',
            RUN_URL: 'https://github.com/o/r/actions/runs/46404399951',
            COMMENT_BODY: '/benchmarks high-perf-bar\n<!-- multica-agent -->\n',
            HEAD_SHA: '705c0067ee0123456789',
            BASE_LABEL: 'merge-base 0291867be6 (latest)',
        };
        const fragmentPath = path.join(outDir, SECTION_FILE);

        assert.equal(writeFragment({ mode: 'start', comments: [], env, outDir, now: NOW }), null);
        const started = fs.readFileSync(fragmentPath, 'utf8');
        assert.match(started, /^## Benchmarks: running \(<code>high-perf-bar<\/code>\)/);

        const outcome = writeFragment({
            mode: 'finish',
            comments: [reportComment(started)],
            env: {
                ...env,
                RESOLVE_RESULT: 'success',
                BUILD_RESULT: 'success',
                BENCHMARK_RESULT: 'success',
                REPORT_RESULT: 'success',
                COMPARISON_JSON: comparisonJson,
                COMPARISON_LOG: comparisonLog,
            },
            outDir,
            now: NOW + HOUR,
        });
        assert.deepEqual(outcome, { status: 'ok', summary: 'no notable regressions' });
        const done = fs.readFileSync(fragmentPath, 'utf8');
        assert.match(done, /^## \[ok\] Benchmarks: no notable regressions \(<code>high-perf-bar<\/code>\)\n/);
        assert.match(
            done,
            /head `705c0067ee` · against merge-base 0291867be6 \(latest\) · finished 2026-11-30 13:00 UTC/
        );
        assert.match(done, /```\nComparing base vs\. head\n┌───┐\n```/);
        assert.doesNotMatch(done, /Running:/);
    }));

test('writeFragment reports a run whose report job left no comparison as failed, without a table', () =>
    withTempDir((dir) => {
        const outDir = path.join(dir, 'pr-sections');
        const outcome = writeFragment({
            mode: 'finish',
            comments: [],
            env: {
                RUN_ID: '7',
                RUN_URL: 'https://example.test/runs/7',
                COMMENT_BODY: '/benchmarks no-such-example',
                RESOLVE_RESULT: 'failure',
                BUILD_RESULT: 'skipped',
                BENCHMARK_RESULT: 'skipped',
                REPORT_RESULT: 'skipped',
                COMPARISON_JSON: path.join(dir, 'missing.json'),
            },
            outDir,
            now: NOW,
        });
        assert.deepEqual(outcome, { status: 'error', summary: 'failed in the resolve job' });
        const fragment = fs.readFileSync(path.join(outDir, SECTION_FILE), 'utf8');
        assert.match(fragment, /^## \[error\] Benchmarks: failed in the resolve job \(<code>no-such-example<\/code>\)/);
        assert.match(fragment, /head — · finished/);
        assert.doesNotMatch(fragment, /```/);
    }));
