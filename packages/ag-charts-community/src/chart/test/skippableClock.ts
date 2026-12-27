import { type MockInstance, afterEach, beforeEach, vi } from 'vitest';

/** Returns a function that moves `performance.now()` forward, so a deadline can pass whatever the machine's speed. */
export function setupSkippableClock(): (ms: number) => void {
    let skippedMs = 0;
    let clock: MockInstance<typeof performance.now>;

    beforeEach(() => {
        skippedMs = 0;
        const now = performance.now.bind(performance);
        clock = vi.spyOn(performance, 'now').mockImplementation(() => now() + skippedMs);
    });

    afterEach(() => {
        clock.mockRestore();
    });

    return (ms) => {
        skippedMs += ms;
    };
}
