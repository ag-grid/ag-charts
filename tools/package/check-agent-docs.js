#!/usr/bin/env node
// Checks the agent guidance in the packed packages against what the packages actually ship:
// - each package with a guide in its `static/` folder (`static/AGENTS.md`, overlaid at pack time by
//   `with-static-overlay.sh`) ships it unchanged as `AGENTS.md`, plus a `CLAUDE.md` importing it;
// - every package path a guide mentions exists, and every name it imports or quotes is exported by an AG Charts
//   package;
// - every series type in the module table has its module note directly above its options interface in
//   `ag-charts-types`, the community and enterprise entry points carry theirs, and every module and package a note
//   names exists and exports it.
//
// Usage: node tools/package/check-agent-docs.js <extracted contents dir, e.g. dist/packages/contents>
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const { ENTRY_NOTES, NOTE_MARKER, TYPES_SRC, loadSeriesModules, planEntryNotes, planNotes } = require('./agent-notes');

const PACKAGES_DIR = path.join(__dirname, '../../packages');
const TYPES_PACKAGE = 'ag-charts-types';

/**
 * Each package's guide source, by package name: `static/AGENTS.md` beside the package.json that is packed. Angular
 * packs its library project, so its static/ folder sits under `projects/<name>/`.
 */
function findGuides(packagesDir = PACKAGES_DIR) {
    const guides = {};
    for (const entry of fs.readdirSync(packagesDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const root = path.join(packagesDir, entry.name);
        const projects = path.join(root, 'projects');
        const candidates = [root];
        if (fs.existsSync(projects)) {
            candidates.push(...fs.readdirSync(projects).map((name) => path.join(projects, name)));
        }
        for (const dir of candidates) {
            const guide = path.join(dir, 'static/AGENTS.md');
            if (!fs.existsSync(guide)) continue;
            const { name } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
            guides[name] = guide;
        }
    }
    return guides;
}

function packageDir(contentsDir, pkg) {
    return path.join(contentsDir, pkg, 'package');
}

function typesEntry(dir) {
    const packageJson = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    const entry = packageJson.types ?? packageJson.typings ?? packageJson.exports?.['.']?.types;
    return entry == null ? undefined : path.join(dir, entry);
}

/** Names exported by each AG Charts package's type entry, resolving the packages against each other. */
function exportedNames(contentsDir) {
    const entries = new Map();
    for (const pkg of fs.readdirSync(contentsDir)) {
        const dir = packageDir(contentsDir, pkg);
        const entry = fs.existsSync(path.join(dir, 'package.json')) ? typesEntry(dir) : undefined;
        if (entry != null && fs.existsSync(entry)) entries.set(pkg, entry);
    }
    const paths = Object.fromEntries([...entries].map(([pkg, entry]) => [pkg, [entry]]));
    const program = ts.createProgram([...entries.values()], {
        noEmit: true,
        skipLibCheck: true,
        types: [],
        baseUrl: contentsDir,
        paths,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2020,
    });
    const checker = program.getTypeChecker();
    const result = new Map();
    for (const [pkg, entry] of entries) {
        const symbol = checker.getSymbolAtLocation(program.getSourceFile(entry));
        result.set(pkg, new Set(symbol == null ? [] : checker.getExportsOfModule(symbol).map((s) => s.name)));
    }
    return result;
}

function exists(candidate) {
    if (!candidate.includes('<')) return fs.existsSync(candidate);
    // `series/cartesian/<type>Options.d.ts`: the directory exists and has at least one matching file.
    const dir = path.dirname(candidate);
    const [prefix, suffix] = path.basename(candidate).split(/<[^>]+>/);
    return fs.existsSync(dir) && fs.readdirSync(dir).some((f) => f.startsWith(prefix) && f.endsWith(suffix));
}

const PATH_LIKE = /^[\w./<>-]+$/;

/** Problems in one guide: paths that do not exist and names no package exports. */
function checkGuide(pkg, text, contentsDir, exports) {
    const errors = [];
    const typesSrc = path.join(packageDir(contentsDir, TYPES_PACKAGE), TYPES_SRC);
    const ownRoot = packageDir(contentsDir, pkg);

    for (const [, span] of text.matchAll(/`([^`\n]+)`/g)) {
        if (!PATH_LIKE.test(span)) continue;
        const nodeModules = /^node_modules\/(ag-charts-[\w-]+)\/(.+)$/.exec(span);
        if (nodeModules) {
            const [, target, rest] = nodeModules;
            if (!exists(path.join(packageDir(contentsDir, target), rest))) {
                errors.push(`${pkg}: path \`${span}\` does not exist in ${target}`);
            }
            continue;
        }
        // Other paths are relative to the package itself or, as the guides say, to `ag-charts-types/dist/types/src`.
        const isPath = /^[\w<][\w./<>-]*\.d\.ts$/.test(span) || (span.endsWith('/') && !span.startsWith('/'));
        if (isPath && !exists(path.join(ownRoot, span)) && !exists(path.join(typesSrc, span))) {
            errors.push(`${pkg}: path \`${span}\` is in neither ${pkg} nor ${TYPES_PACKAGE}/${TYPES_SRC}`);
        }
    }

    for (const [, names, from] of text.matchAll(/^import \{([^}]+)\} from '([^']+)';$/gm)) {
        if (!from.startsWith('ag-charts-')) continue;
        const exported = exports.get(from);
        if (exported == null) {
            errors.push(`${pkg}: imports from ${from}, which was not packed`);
            continue;
        }
        for (const raw of names.split(',')) {
            const name = raw.trim().replace(/^type\s+/, '');
            if (name && !exported.has(name)) errors.push(`${pkg}: \`${name}\` is not exported by ${from}`);
        }
    }

    const everything = new Set([...exports.values()].flatMap((names) => [...names]));
    for (const [, span] of text.matchAll(/`([^`\n]+)`/g)) {
        const name = /^([A-Z][A-Za-z0-9_]*)(?:\.\w+(?:\(\))?)?$/.exec(span)?.[1];
        if (name == null || /^[A-Z]+$/.test(name)) continue; // all-caps words such as `README` or `UMD`
        if (!everything.has(name)) errors.push(`${pkg}: \`${span}\` is not exported by any AG Charts package`);
    }
    // Module names anywhere in the text, including inside calls such as `registerModules([AllCommunityModule])`.
    const reported = new Set();
    for (const [name] of text.matchAll(/\b[A-Z]\w+Module\w*/g)) {
        if (everything.has(name) || reported.has(name) || errors.some((e) => e.includes(`\`${name}\``))) continue;
        reported.add(name);
        errors.push(`${pkg}: module \`${name}\` is not exported by any AG Charts package`);
    }
    return errors;
}

const NOTE = new RegExp(
    String.raw`^/\*\* ([\w-]+)${NOTE_MARKER} ModuleRegistry\.registerModules\(\[(\w+)\]\) from (ag-charts-[\w-]+) \(or (?:(\w+Module) )?`,
    'gm'
);

/** Problems with the generated notes: a series without its note, or a note naming something that does not exist. */
function checkNotes(contentsDir, seriesModules, exports) {
    const typesSrc = path.join(packageDir(contentsDir, TYPES_PACKAGE), TYPES_SRC);
    const { notes, errors } = planNotes(typesSrc, seriesModules);
    errors.push(...checkPlannedNotes(typesSrc, notes, exports));
    for (const pkg of Object.keys(ENTRY_NOTES)) {
        const src = path.join(packageDir(contentsDir, pkg), TYPES_SRC);
        if (!fs.existsSync(src)) {
            errors.push(`${pkg}: not extracted under ${contentsDir}`);
            continue;
        }
        errors.push(...checkPlannedNotes(src, planEntryNotes(pkg), exports).map((e) => `${pkg}/${e}`));
    }
    return errors;
}

function checkPlannedNotes(srcDir, notes, exports) {
    const errors = [];
    for (const note of notes) {
        const source = fs.readFileSync(path.join(srcDir, note.file), 'utf8');
        const match = note.top ? { index: 0 } : note.declaration.exec(source);
        if (match == null) {
            errors.push(`${note.file}: no declaration of ${note.name}`);
            continue;
        }
        if (note.top) {
            if (!source.startsWith(note.lines.join('\n') + '\n')) errors.push(`${note.file}: no module note on line 1`);
        }
        const expected = note.lines.join('\n') + '\n';
        if (!note.top && source.slice(match.index - expected.length, match.index) !== expected) {
            errors.push(`${note.file}: ${note.name} has no module note directly above it`);
        }
        for (const [, iface, all, from, moduleId] of note.lines.join('\n').matchAll(NOTE)) {
            const exported = exports.get(from);
            if (exported == null) {
                errors.push(`${note.file}: ${iface} note names ${from}, which was not packed`);
                continue;
            }
            for (const name of [all, moduleId].filter(Boolean)) {
                if (!exported.has(name))
                    errors.push(`${note.file}: ${iface} note names ${name}, not exported by ${from}`);
            }
        }
    }
    return errors;
}

async function check(contentsDir, { guides = findGuides(), seriesModules } = {}) {
    const errors = [];
    const exports = exportedNames(contentsDir);
    for (const [pkg, guide] of Object.entries(guides)) {
        const dir = packageDir(contentsDir, pkg);
        if (!fs.existsSync(dir)) {
            errors.push(`${pkg}: not extracted under ${contentsDir}`);
            continue;
        }
        const agents = path.join(dir, 'AGENTS.md');
        const claude = path.join(dir, 'CLAUDE.md');
        if (!fs.existsSync(agents)) {
            errors.push(`${pkg}: AGENTS.md missing from the package root`);
            continue;
        }
        const text = fs.readFileSync(agents, 'utf8');
        if (text !== fs.readFileSync(guide, 'utf8')) {
            errors.push(`${pkg}: AGENTS.md differs from ${path.relative(process.cwd(), guide)}`);
        }
        if (!fs.existsSync(claude) || !/^@AGENTS\.md$/m.test(fs.readFileSync(claude, 'utf8'))) {
            errors.push(`${pkg}: CLAUDE.md missing or does not import @AGENTS.md`);
        }
        errors.push(...checkGuide(pkg, text, contentsDir, exports));
    }
    errors.push(...checkNotes(contentsDir, seriesModules ?? (await loadSeriesModules()), exports));
    return errors;
}

module.exports = { check, checkGuide, checkNotes, exportedNames, findGuides };

if (require.main === module) {
    if (process.argv.length !== 3) {
        console.error('Usage: node tools/package/check-agent-docs.js <extracted contents dir>');
        process.exit(2);
    }
    check(process.argv[2]).then(
        (errors) => {
            for (const error of errors) console.error(`check-agent-docs: ${error}`);
            if (errors.length > 0) process.exit(1);
            console.log('check-agent-docs: guides and module notes match the packed packages');
        },
        (error) => {
            console.error(error);
            process.exit(1);
        }
    );
}
