const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
    MAX_HISTORY,
    buildChange,
    finishRun,
    parseScope,
    readState,
    renderFragment,
    runOutcome,
    startRun,
    writeSection,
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
function reportComment(fragment, type = 'Bot', id = 1) {
    return { id, user: { type }, body: `<!-- pr-report -->\n\n<details>\n${fragment}\n</details>\n` };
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

const SUCCESS = {
    RESOLVE_RESULT: 'success',
    BUILD_RESULT: 'success',
    BENCHMARK_RESULT: 'success',
    REPORT_RESULT: 'success',
};
const runEnv = (runId, extra = {}) => ({
    RUN_ID: String(runId),
    RUN_URL: `https://github.com/o/r/actions/runs/${runId}`,
    COMMENT_BODY: '/benchmarks high-perf-bar\n<!-- multica-agent -->\n',
    HEAD_SHA: '705c0067ee0123456789',
    BASE_LABEL: 'merge-base 0291867be6 (latest)',
    ...extra,
});

/** A comparison report on disk, as the `benchmark-results` artifact holds it, for the duration of `fn`. */
async function withComparison(fn, comparison = { notable: [], excluded: [], errors: [] }) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-benchmark-section-'));
    try {
        const files = {
            COMPARISON_JSON: path.join(dir, 'browser-benchmark.json'),
            COMPARISON_LOG: path.join(dir, 'browser-benchmark.log'),
        };
        fs.writeFileSync(files.COMPARISON_JSON, JSON.stringify(comparison));
        fs.writeFileSync(files.COMPARISON_LOG, 'Comparing base vs. head\n┌───┐\n');
        return await fn(files);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

/**
 * A PR with one report comment, and stand-ins for the GitHub client and the shared pr-report module:
 * an upsert replaces the comment with the section's content. `onUpsert` runs after each write, to play
 * a concurrent writer.
 */
function fakePr({ onUpsert = () => {} } = {}) {
    const pr = { comments: [], writes: 0, warnings: [] };
    const github = {
        rest: { issues: { listComments: 'listComments' } },
        paginate: async () => pr.comments.map((c) => ({ ...c })),
    };
    const prReport = {
        parseFragment: (_file, raw) => {
            const [heading, ...rest] = raw.split('\n');
            return { id: 'benchmarks', order: '40', title: heading, content: rest.join('\n') };
        },
        upsertSections: async ({ sections }) => {
            pr.comments = [reportComment(sections[0].content)];
            pr.writes++;
            onUpsert(pr);
            return { outcome: 'written', overflowed: [] };
        },
    };
    const write = (change) =>
        writeSection({
            change,
            github,
            owner: 'o',
            repo: 'r',
            issueNumber: 1,
            prReport,
            sleep: async () => {},
            log: { info: () => {}, warning: (m) => pr.warnings.push(m) },
        });
    pr.state = () => readState(pr.comments);
    return { pr, write };
}

test('a start then a finish leave the run as the latest result, with its comparison', () =>
    withComparison(async (files) => {
        const { pr, write } = fakePr();
        assert.equal(await write(buildChange({ mode: 'start', env: runEnv(5), now: NOW })), true);
        assert.match(pr.comments[0].body, /⏱️ \*\*Running:\*\* \[run 5\]/);

        const change = buildChange({ mode: 'finish', env: { ...runEnv(5), ...SUCCESS, ...files }, now: NOW + HOUR });
        assert.deepEqual(change.outcome, { status: 'ok', summary: 'no notable regressions' });
        assert.equal(await write(change), true);
        const state = pr.state();
        assert.deepEqual(state.running, []);
        assert.equal(state.latest.runId, 5);
        assert.equal(state.latest.headSha, '705c0067ee0123456789');
        assert.equal(state.latest.report, 'Comparing base vs. head\n┌───┐\n');
        assert.match(
            pr.comments[0].body,
            /head `705c0067ee` · against merge-base 0291867be6 \(latest\) · finished 2026-11-30 13:00 UTC/
        );
        assert.equal(pr.writes, 2);
    }));

test('a finish whose report job left no comparison is a failure, shown without a table', async () => {
    const { pr, write } = fakePr();
    const change = buildChange({
        mode: 'finish',
        env: {
            ...runEnv(7, { COMMENT_BODY: '/benchmarks no-such-example', HEAD_SHA: '' }),
            RESOLVE_RESULT: 'failure',
            BUILD_RESULT: 'skipped',
            BENCHMARK_RESULT: 'skipped',
            REPORT_RESULT: 'skipped',
            COMPARISON_JSON: '/no/such/file.json',
        },
        now: NOW,
    });
    assert.deepEqual(change.outcome, { status: 'error', summary: 'failed in the resolve job' });
    await write(change);
    assert.match(pr.comments[0].body, /❌ Benchmarks failed in the resolve job\./);
    assert.match(pr.comments[0].body, /head — · against/);
    assert.doesNotMatch(pr.comments[0].body, /```/);
});

test('a change that is already live is not written again (a re-run of the job)', () =>
    withComparison(async (files) => {
        const { pr, write } = fakePr();
        const change = buildChange({ mode: 'finish', env: { ...runEnv(5), ...SUCCESS, ...files }, now: NOW });
        await write(change);
        await write(change);
        assert.equal(pr.writes, 1);
    }));

test('applying the same change twice gives the same state, so retrying writers converge', () =>
    withComparison((files) => {
        const start = buildChange({ mode: 'start', env: runEnv(6), now: NOW });
        const finish = buildChange({ mode: 'finish', env: { ...runEnv(5), ...SUCCESS, ...files }, now: NOW });
        let state = startRun(empty(), running(4), NOW);
        state = start.apply(finish.apply(state));
        assert.deepEqual(start.apply(state), state);
        assert.deepEqual(finish.apply(state), state);
        assert.equal(start.reflected(state) && finish.reflected(state), true);
    }));

test('a start that arrives after its run finished does not list the run as running again', () => {
    const state = finishRun(empty(), finished(5), NOW);
    assert.deepEqual(startRun(state, running(5), NOW).running, []);
});

test('an update a concurrent writer overwrote is merged into what that writer left, so neither is lost', () =>
    withComparison(async (files) => {
        // Another run's start read the comment before this write and lands its stale copy after it.
        const other = buildChange({ mode: 'start', env: runEnv(9, { COMMENT_BODY: '/benchmarks' }), now: NOW });
        let collided = false;
        const { pr, write } = fakePr({
            onUpsert: (p) => {
                if (collided) return;
                collided = true;
                p.comments = [reportComment(renderFragment(other.apply(empty())))];
            },
        });
        const mine = buildChange({ mode: 'finish', env: { ...runEnv(5), ...SUCCESS, ...files }, now: NOW });
        assert.equal(await write(mine), true);
        const state = pr.state();
        assert.equal(state.latest.runId, 5);
        assert.deepEqual(
            state.running.map((r) => r.runId),
            [9]
        );
        assert.equal(pr.writes, 2);
    }));

test('the writer gives up, with a warning, when its update never stays live', () =>
    withComparison(async (files) => {
        const { pr, write } = fakePr({ onUpsert: (p) => (p.comments = []) });
        const change = buildChange({ mode: 'finish', env: { ...runEnv(5), ...SUCCESS, ...files }, now: NOW });
        assert.equal(await write(change), false);
        assert.equal(pr.writes, 6);
        assert.match(pr.warnings[0], /could not confirm/);
    }));
