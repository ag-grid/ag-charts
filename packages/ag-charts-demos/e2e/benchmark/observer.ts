// The in-page timer of the showcase benchmark, injected into every page before it loads
// (`context.addInitScript(installObserver)`). It must stay self-contained: Playwright serialises the
// function's source, so it can reference nothing outside its own body.
//
// It watches the attributes every chart wrapper carries (packages/ag-charts-community/src/chart/
// chart.ts): `data-update-pending` (true from the moment an update is scheduled to the end of
// `performUpdate`), `data-animating` and `data-scene-renders`. From them it derives two conditions
// over every `.ag-charts-wrapper` on the page, once at least `minCharts` are mounted:
//
// - painted: every chart has rendered a scene and has no update outstanding, other than the
//   per-frame renders of a running animation (`data-update-pending` is true on every animation frame,
//   so "pending, but animating" counts as painted);
// - finished: every chart has rendered, has no update outstanding and is not animating.
//
// The end point of each is the last time the condition turned true after the input, read with
// `performance.now()` in the mutation callback, which runs at the microtask checkpoint after the
// task that changed the attribute (the chart's render frame). The input is the timestamp of the
// first `pointerdown` or `keydown` after `arm('input')`; for a page load (`arm('load')`) it is 0, the
// navigation start; `arm('now')` takes the moment of the call, for a step the harness fires in-page.
// The harness decides when to stop watching (`quietFor`): finished, and no wrapper attribute changed
// for a while. No timer, polling or tracing runs in the page; the only work added is the mutation
// callback, a few attribute reads per wrapper per batch.

export interface BenchWindow {
    __agBench: {
        arm(minCharts: number, mode: 'load' | 'input' | 'now'): void;
        quietFor(ms: number): boolean;
        result(): BenchSample;
        /** Ends the profile window opened by `arm()` when `__agBenchProfile` is set. */
        endProfile(): void;
    };
    /** `performUpdate` calls so far; only builds from inject-slowdown.mjs count them. */
    __agBenchUpdates?: number;
    /** Set by the harness's profile mode: `arm()` opens a `console.profile()` window. */
    __agBenchProfile?: boolean;
}

export interface BenchSample {
    inputAt: number | null;
    paintedAt: number | null;
    /** The first time the painted condition turned true after the input; diagnostic only. */
    firstPaintedAt: number | null;
    finishedAt: number | null;
    lastChangeAt: number;
    charts: number;
    /** Scene renders per chart since `arm()`, in DOM order; a chart mounted after it counts from 0. */
    renderDeltas: number[];
    /** Times the painted condition turned true after the input; more than one means it flickered. */
    paintedTransitions: number;
    /** Font faces loaded in the document; 0 on web-analytics means the pinned fonts did not load. */
    fontsLoaded: number;
    /** `performUpdate` calls from `arm()` to each end point; 0 unless the build counts them. */
    updatesToPainted: number;
    updatesToFinished: number;
    /** `performance.now()` just before and after `console.profile()`, when profiling. */
    profileStart: [number, number] | null;
}

export function installObserver() {
    const SELECTOR = '.ag-charts-wrapper';
    const WATCHED = ['data-update-pending', 'data-animating', 'data-scene-renders'];
    const state = {
        armed: false,
        minCharts: 1,
        inputBased: false,
        inputAt: null as number | null,
        painted: false,
        finished: false,
        paintedAt: null as number | null,
        firstPaintedAt: null as number | null,
        finishedAt: null as number | null,
        paintedTransitions: 0,
        lastChangeAt: 0,
        before: new WeakMap<Element, number>(),
        updatesAtArm: 0,
        updatesToPainted: 0,
        updatesToFinished: 0,
        profileStart: null as [number, number] | null,
    };
    const updates = () => (window as unknown as BenchWindow).__agBenchUpdates ?? 0;

    const renders = (el: Element) => Number(el.getAttribute('data-scene-renders') ?? 'NaN');
    /** The render count, or 0 before the chart has written one. */
    const rendersOrZero = (el: Element) => {
        const count = renders(el);
        return Number.isNaN(count) ? 0 : count;
    };

    function evaluate() {
        if (!state.armed) return;
        const now = performance.now();
        state.lastChangeAt = now;
        // A change before the input (a hover, a late render of the previous step) is not the scenario's.
        if (state.inputAt == null) return;
        const wrappers = document.querySelectorAll(SELECTOR);
        let painted = wrappers.length >= state.minCharts;
        let finished = painted;
        for (const el of wrappers) {
            if (!(renders(el) >= 1)) {
                painted = finished = false;
                break;
            }
            const pending = el.getAttribute('data-update-pending') !== 'false';
            const animating = el.getAttribute('data-animating') === 'true';
            if (pending && !animating) painted = false;
            if (pending || animating) finished = false;
        }
        if (painted && !state.painted) {
            state.paintedAt = now;
            state.updatesToPainted = updates() - state.updatesAtArm;
            state.firstPaintedAt ??= now;
            state.paintedTransitions++;
        }
        if (finished && !state.finished) {
            state.finishedAt = now;
            state.updatesToFinished = updates() - state.updatesAtArm;
        }
        state.painted = painted;
        state.finished = finished;
    }

    const observer = new MutationObserver((records) => {
        // Only wrapper attributes and wrappers coming or going count; the rest of the DOM is noise.
        const relevant = records.some((record) => {
            if (record.type === 'attributes') return (record.target as Element).matches?.(SELECTOR);
            const touches = (nodes: NodeList) =>
                [...nodes].some(
                    (node) =>
                        node instanceof Element && (node.matches(SELECTOR) || node.querySelector(SELECTOR) != null)
                );
            return touches(record.addedNodes) || touches(record.removedNodes);
        });
        if (relevant) evaluate();
    });

    const onInput = (event: Event) => {
        if (!state.armed || !state.inputBased || state.inputAt != null) return;
        state.inputAt = event.timeStamp;
        // The page may already satisfy both conditions; only a later turn to true is the scenario's.
        state.painted = state.finished = false;
        state.paintedAt = state.firstPaintedAt = state.finishedAt = null;
    };
    window.addEventListener('pointerdown', onInput, { capture: true });
    window.addEventListener('keydown', onInput, { capture: true });

    const start = () =>
        observer.observe(document.documentElement, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: WATCHED,
        });
    // An init script can run before the document element exists, whatever the DOM types say.
    const root: HTMLElement | null = document.documentElement;
    if (root == null) document.addEventListener('DOMContentLoaded', start, { once: true });
    else start();

    (window as unknown as BenchWindow).__agBench = {
        arm(minCharts, mode) {
            // Profiler start-up takes ~200 ms, so it runs before an `arm('now')` input time is taken.
            if ((window as unknown as BenchWindow).__agBenchProfile) {
                const before = performance.now();
                // eslint-disable-next-line no-console -- opens the profile window the harness reads over CDP
                console.profile('agbench');
                state.profileStart = [before, performance.now()];
            }
            state.armed = true;
            state.minCharts = minCharts;
            state.inputBased = mode === 'input';
            const armedAt = { input: null, load: 0, now: performance.now() };
            state.inputAt = armedAt[mode];
            state.painted = state.finished = false;
            state.paintedAt = state.firstPaintedAt = state.finishedAt = null;
            state.paintedTransitions = 0;
            state.lastChangeAt = performance.now();
            state.before = new WeakMap();
            state.updatesAtArm = updates();
            state.updatesToPainted = state.updatesToFinished = 0;
            for (const el of document.querySelectorAll(SELECTOR)) state.before.set(el, rendersOrZero(el));
            evaluate();
        },
        quietFor(ms) {
            return state.finished && performance.now() - state.lastChangeAt >= ms;
        },
        result() {
            const wrappers = [...document.querySelectorAll(SELECTOR)];
            return {
                inputAt: state.inputAt,
                paintedAt: state.paintedAt,
                firstPaintedAt: state.firstPaintedAt,
                finishedAt: state.finishedAt,
                lastChangeAt: state.lastChangeAt,
                charts: wrappers.length,
                renderDeltas: wrappers.map((el) => rendersOrZero(el) - (state.before.get(el) ?? 0)),
                paintedTransitions: state.paintedTransitions,
                fontsLoaded: [...document.fonts].filter((face) => face.status === 'loaded').length,
                updatesToPainted: state.updatesToPainted,
                updatesToFinished: state.updatesToFinished,
                profileStart: state.profileStart,
            };
        },
        endProfile() {
            // eslint-disable-next-line no-console -- closes the window arm() opened
            if (state.profileStart != null) console.profileEnd('agbench');
        },
    };
}
