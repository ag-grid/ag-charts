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

/**
 * Library and sampled milliseconds between `from` and `to` (both `performance.now()`). `profileStart`
 * is `performance.now()` either side of `console.profile()`; the profile's start time is taken as
 * their midpoint, so the window edges are good to about half their gap.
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

    const origin = (profileStart[0] + profileStart[1]) / 2;
    let at = profile.startTime;
    let libraryMs = 0;
    let sampledMs = 0;
    for (let i = 0; i < profile.samples.length; i++) {
        const delta = profile.timeDeltas[i] ?? 0;
        at += delta;
        const now = origin + (at - profile.startTime) / 1000;
        if (now < from || now > to) continue;
        const ms = delta / 1000;
        const name = byId.get(profile.samples[i])?.callFrame.functionName;
        if (name === '(idle)') continue;
        sampledMs += ms;
        if (library(profile.samples[i])) libraryMs += ms;
    }
    return { libraryMs, sampledMs };
}
