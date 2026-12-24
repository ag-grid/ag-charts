const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { describe, it } = require('node:test');

const { tempDir, writePackage } = require('./packageFixture');

const SCRIPT = path.join(__dirname, 'with-static-overlay.sh');
const CLAUDE = 'See AGENTS.md for a guide to this package for coding agents.\n\n@AGENTS.md\n';

/** A package root holding `static/` with the given files, plus any files already at the root. */
function packageRoot(staticFiles, rootFiles = {}) {
    const files = { ...rootFiles };
    for (const [file, text] of Object.entries(staticFiles)) files[path.join('static', file)] = text;
    return writePackage(tempDir(), undefined, Object.keys(files), files);
}

/** Every file under `dir` outside static/, relative to it. */
function files(dir) {
    return fs
        .readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((entry) => !entry.isDirectory())
        .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)))
        .filter((file) => !file.startsWith('static'))
        .sort();
}

/** Runs the overlay around a command that prints every file it sees, as the pack command would see them. */
function overlay(root, command = ['find', '.', '-path', './static', '-prune', '-o', '-type', 'f', '-print']) {
    return spawnSync(SCRIPT, ['static', ...command], { cwd: root, encoding: 'utf8' });
}

describe('with-static-overlay', () => {
    it('places every static file and a CLAUDE.md for the command, then removes them', () => {
        const root = packageRoot(
            { 'AGENTS.md': 'guide\n', '.hidden': 'h', 'nested/deep/file.txt': 'x' },
            { 'package.json': '{}', 'nested/kept.txt': 'k' }
        );
        const result = overlay(root);

        assert.equal(result.status, 0, result.stderr);
        assert.deepEqual(result.stdout.trim().split('\n').sort(), [
            './.hidden',
            './AGENTS.md',
            './CLAUDE.md',
            './nested/deep/file.txt',
            './nested/kept.txt',
            './package.json',
        ]);
        assert.deepEqual(files(root), ['nested/kept.txt', 'package.json']);
        assert.ok(!fs.existsSync(path.join(root, 'nested/deep')));
    });

    it('writes CLAUDE.md importing AGENTS.md', () => {
        const root = packageRoot({ 'AGENTS.md': 'guide\n' });
        const result = overlay(root, ['cat', 'CLAUDE.md']);

        assert.equal(result.status, 0, result.stderr);
        assert.equal(result.stdout, CLAUDE);
    });

    it('writes no CLAUDE.md without an AGENTS.md', () => {
        const root = packageRoot({ 'notes.txt': 'n' });
        const result = overlay(root);

        assert.equal(result.status, 0, result.stderr);
        assert.deepEqual(result.stdout.trim().split('\n'), ['./notes.txt']);
    });

    it('cleans up and keeps the exit status when the command fails', () => {
        const root = packageRoot({ 'AGENTS.md': 'guide\n', 'nested/file.txt': 'x' }, { 'package.json': '{}' });
        const result = overlay(root, ['sh', '-c', 'exit 7']);

        assert.equal(result.status, 7);
        assert.deepEqual(files(root), ['package.json']);
        assert.ok(!fs.existsSync(path.join(root, 'nested')));
    });

    for (const [name, rootFiles] of [
        ['a file the overlay would replace', { 'AGENTS.md': 'mine\n' }],
        ['a CLAUDE.md it would generate', { 'CLAUDE.md': 'mine\n' }],
        ['a file where it needs a directory', { nested: 'mine\n' }],
    ]) {
        it(`refuses to run, touching nothing, over ${name}`, () => {
            const root = packageRoot({ 'AGENTS.md': 'guide\n', 'nested/file.txt': 'x' }, rootFiles);
            const result = overlay(root, ['touch', 'ran']);

            assert.equal(result.status, 1);
            assert.match(result.stderr, /with-static-overlay: /);
            assert.deepEqual(files(root), Object.keys(rootFiles));
            assert.equal(fs.readFileSync(path.join(root, Object.keys(rootFiles)[0]), 'utf8'), 'mine\n');
        });
    }
});
