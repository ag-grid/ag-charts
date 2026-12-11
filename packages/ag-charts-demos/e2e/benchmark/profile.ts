// Chart-library time inside a scenario window, from a V8 CPU profile that the page opened with
// `console.profile()` (observer.ts `arm()`). build-sides.mjs puts every ag-charts-* module in one
// chunk, so a sample is the library's when its innermost frame with a script URL is in that chunk;
// that also counts native calls the library makes (canvas drawing, DOM writes).

export interface CpuProfile {
    nodes: { id: number; parent?: number; children?: number[]; callFrame: { url: string; functionName: string } }[];
    startTime: number;
    endTime: number;
    samples: number[];
    timeDeltas: number[];
}

const CHARTS_CHUNK = /\/assets\/ag-charts-[^/]*\.js/;

/** A sample stands for at most this long; a longer gap is the profiler's own start-up or a pause. */
const MAX_SAMPLE_US = 1000;

/**
 * Library and sampled milliseconds between `from` and `to` (both `performance.now()`). The profile's
 * start time is the moment `console.profile()` was called (`profileStart[0]`); its first sample comes
 * only after the profiler has started, which took about 200 ms on the reference Mac.
 */
export function libraryTime(profile: CpuProfile, profileStart: [number, number], from: number, to: number) {
    const parent = new Map<number, number>();
    for (const node of profile.nodes) for (const child of node.children ?? []) parent.set(child, node.id);
    const byId = new Map(profile.nodes.map((node) => [node.id, node]));
    const isLibrary = new Map<number, boolean>();
    const library = (id: number): boolean => {
        const known = isLibrary.get(id);
        if (known != null) return known;
        let cursor: number | undefined = id;
        let result = false;
        while (cursor != null) {
            const url = byId.get(cursor)?.callFrame.url ?? '';
            if (url !== '') {
                result = CHARTS_CHUNK.test(url);
                break;
            }
            cursor = parent.get(cursor);
        }
        isLibrary.set(id, result);
        return result;
    };

    const origin = profileStart[0];
    let at = profile.startTime;
    let libraryMs = 0;
    let sampledMs = 0;
    for (let i = 0; i < profile.samples.length; i++) {
        const delta = profile.timeDeltas[i] ?? 0;
        at += delta;
        const now = origin + (at - profile.startTime) / 1000;
        if (now < from || now > to) continue;
        const ms = Math.min(Math.max(delta, 0), MAX_SAMPLE_US) / 1000;
        const name = byId.get(profile.samples[i])?.callFrame.functionName;
        if (name === '(idle)') continue;
        sampledMs += ms;
        if (library(profile.samples[i])) libraryMs += ms;
    }
    return { libraryMs, sampledMs };
}
