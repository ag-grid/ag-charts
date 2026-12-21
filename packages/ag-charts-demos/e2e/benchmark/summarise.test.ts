import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
const UNKNOWN = 'AG Charts - Unknown option `newOption`';

let dir: string;
beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'showcase-summarise-'));
    writeFileSync(join(dir, 'run-meta.json'), JSON.stringify({ label: 'test', totalMs: 0, passes: [] }));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function writeSide(side: string, ms: number, warnings: string[] = []) {
    const row = { testCase: 'cold-load', params: {}, timings: [ms], renderDeltas: [[1]], fontsLoaded: [1], warnings };
    for (const run of [1, 2, 3]) {
        const report = { examples: { 'showcase-demo': { data: { results: [row] } } } };
        writeFileSync(join(dir, `${side}-run${run}.json`), JSON.stringify(report));
    }
}

function gate() {
    execFileSync(process.execPath, [join(HERE, 'summarise.mjs'), dir]);
    return JSON.parse(readFileSync(join(dir, 'gate.json'), 'utf8')).rows['showcase-demo / cold-load'];
}

describe('summarise.mjs gate.json', () => {
    it.each([
        ['trips a change beyond the gate', 120, [], [], { comparable: true, trips: true }],
        ['does not trip a change inside it', 103, [], [], { comparable: true, trips: false }],
        ['trips when both sides warn alike', 120, [UNKNOWN], [UNKNOWN], { comparable: true, trips: true }],
        ['never trips when one side lacks an option', 120, [UNKNOWN], [], { comparable: false, trips: false }],
    ])('%s', (_, compareMs, baseWarnings, compareWarnings, expected) => {
        writeSide('base', 100, baseWarnings);
        writeSide('aa', 100, baseWarnings);
        writeSide('compare', compareMs, compareWarnings);
        expect(gate()).toMatchObject(expected);
    });
});
