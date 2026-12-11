import { defineConfig, devices } from '@playwright/test';

// The showcase benchmark (README.md beside this file). Started by run.mjs, once per side and run,
// against demos it serves itself; one worker, so nothing else in the run competes for the CPU.
export default defineConfig({
    testDir: '.',
    testMatch: 'benchmark.spec.ts',
    outputDir: '../../test-results/benchmark',
    fullyParallel: false,
    workers: 1,
    retries: 0,
    reporter: [['line']],
    // A driver that cannot find its control fails the pass rather than waiting for the test timeout.
    use: { actionTimeout: 15_000 },
    projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
