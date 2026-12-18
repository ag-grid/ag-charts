#!/usr/bin/env node
// Adds one-line module notes for coding agents to the built `ag-charts-types` declarations, at pack time only, so
// they ship in the tarball but are not in source or on the docs site (which reads `src/**/*.ts`).
//
// Each series options interface gets a JSDoc line directly above it, naming its series module and package, so
// that `grep -n Ag<Type>SeriesOptions` or a `sed -n` range ending on the declaration shows the module rule.
// `AgCartesianAxesOptions` gets the axes shape as well. The series list, module ids and community/enterprise split
// come from the generated module table, so a new or moved series is covered without editing this file.
//
// The community and enterprise type entry points (`dist/types/src/main.d.ts`) get the module rule as their first line
// and again directly above the `AgCharts` / `LicenseManager` export, the lines agents print with `head` and
// `grep -n 'AgCharts\b\|LicenseManager'` when they look up the import.
//
// Usage: node tools/package/agent-notes.js <package root of ag-charts-types, ag-charts-community or ag-charts-enterprise>
const fs = require('node:fs');
const path = require('node:path');

const MODULE_TABLE = path.join(__dirname, '../../libraries/ag-charts-eslint-rules/rules/module-mappings.generated.mjs');
const TYPES_SRC = 'dist/types/src';
// Directories whose interfaces declare a series `type` literal; the gauge presets carry `linear-gauge` and
// `radial-gauge`. A series type found nowhere here, or in two places, is an error.
const SERIES_DIRS = ['series', 'presets/gauge'];

const NOTE_MARKER = ': AG Charts module note:';
const NO_MODULES = '"AG Charts - No modules have been registered."';

const CARTESIAN_AXES = {
    file: 'chart/cartesianOptions.d.ts',
    name: 'AgCartesianAxesOptions',
    declaration: /^export type AgCartesianAxesOptions\b/m,
};

/** The series types in the module table, with the module that renders each and whether it is enterprise. */
async function loadSeriesModules(tableFile = MODULE_TABLE) {
    const { seriesTypeToDefinition, definitions } = await import(tableFile);
    const result = [];
    for (const [seriesType, definitionName] of seriesTypeToDefinition) {
        const definition = definitions.get(definitionName);
        if (definition == null) throw new Error(`module table: no definition '${definitionName}' for '${seriesType}'`);
        result.push({ seriesType, moduleId: definition.moduleId, enterprise: definition.enterprise === true });
    }
    return result;
}

function walk(dir) {
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return walk(full);
        return entry.name.endsWith('.d.ts') ? [full] : [];
    });
}

// `tsc` declaration output: one `export interface` per line, members indented by four spaces, closing `}` at
// column 0. The `type` member is a direct member when it is indented exactly once.
const INTERFACE = /^export interface (\w+)\b[^\n]*\{\n([\s\S]*?)^\}/gm;

/** Finds, for each series type, the exported interface that declares `type: '<series type>'`. */
function findSeriesInterfaces(typesSrcDir) {
    const found = new Map();
    for (const dir of SERIES_DIRS) {
        for (const file of walk(path.join(typesSrcDir, dir))) {
            const source = fs.readFileSync(file, 'utf8');
            for (const [, name, body] of source.matchAll(INTERFACE)) {
                const literal = /^ {4}type: '([a-z-]+)';$/m.exec(body);
                if (literal == null) continue;
                const list = found.get(literal[1]) ?? [];
                list.push({ name, file: path.relative(typesSrcDir, file) });
                found.set(literal[1], list);
            }
        }
    }
    return found;
}

function seriesNote(name, { moduleId, enterprise, seriesType }) {
    const all = enterprise ? 'AllEnterpriseModule' : 'AllCommunityModule';
    const pkg = enterprise ? 'ag-charts-enterprise' : 'ag-charts-community';
    const create = seriesType.endsWith('-gauge') ? 'AgCharts.createGauge()' : 'AgCharts.create()';
    return `/** ${name}${NOTE_MARKER} ModuleRegistry.registerModules([${all}]) from ${pkg} (or ${moduleId} plus its axis and feature modules) before ${create}, or it throws ${NO_MODULES} */`;
}

function cartesianAxesNotes() {
    const { name } = CARTESIAN_AXES;
    return [
        `/** ${name}: keyed by axis id, \`{ x: {...}, y: {...} }\`, or your own id with \`type\` and \`position\`; not an array, and not keyed by type name (\`{ number: {...} }\`). */`,
        `/** ${name}${NOTE_MARKER} ModuleRegistry.registerModules([AllCommunityModule]) from ag-charts-community (or each series and axis module you use) before AgCharts.create(), or it throws ${NO_MODULES} */`,
    ];
}

const ENTRY_FILE = 'main.d.ts';
const ENTRY_NOTES = {
    'ag-charts-community': { all: 'AllCommunityModule', anchor: 'AgCharts', declaration: /^export \{ AgCharts \}/m },
    'ag-charts-enterprise': {
        all: 'AllEnterpriseModule',
        anchor: 'LicenseManager',
        declaration: /^export \{ LicenseManager\b/m,
        licence: ' Then LicenseManager.setLicenseKey(key) once, before the first chart.',
    },
};

function entryRule(pkg, { all, licence = '' }) {
    return `ModuleRegistry.registerModules([${all}]) from ${pkg} (or each series, axis and feature module you use) before AgCharts.create(), or it throws ${NO_MODULES}.${licence} See AGENTS.md in this package.`;
}

/** The notes for a community or enterprise type entry point, relative to its `dist/types/src`. */
function planEntryNotes(pkg) {
    const entry = ENTRY_NOTES[pkg];
    if (entry == null) return [];
    const rule = entryRule(pkg, entry);
    return [
        { file: ENTRY_FILE, name: pkg, top: true, lines: [`/** ${pkg}${NOTE_MARKER} ${rule} */`] },
        {
            file: ENTRY_FILE,
            name: entry.anchor,
            declaration: entry.declaration,
            lines: [`/** ${entry.anchor}${NOTE_MARKER} ${rule} */`],
        },
    ];
}

/** Every note this step writes: `{ file, name, declaration, lines }`, relative to `dist/types/src`. */
function planNotes(typesSrcDir, seriesModules) {
    const found = findSeriesInterfaces(typesSrcDir);
    const errors = [];
    const notes = [];
    for (const series of seriesModules) {
        const matches = found.get(series.seriesType) ?? [];
        if (matches.length !== 1) {
            const where = matches.map((m) => `${m.name} (${m.file})`).join(', ') || 'none';
            errors.push(`series '${series.seriesType}': expected one interface declaring it, found ${where}`);
            continue;
        }
        const [{ name, file }] = matches;
        notes.push({
            file,
            name,
            declaration: new RegExp(`^export interface ${name}\\b`, 'm'),
            lines: [seriesNote(name, series)],
            series,
        });
    }
    notes.push({ ...CARTESIAN_AXES, lines: cartesianAxesNotes() });
    return { notes, errors };
}

/** Inserts the notes above their declarations. Idempotent: a note already present is left as it is. */
function applyNotes(typesSrcDir, notes) {
    let bytes = 0;
    for (const note of notes) {
        const file = path.join(typesSrcDir, note.file);
        const before = fs.readFileSync(file, 'utf8');
        if (before.includes(note.lines[note.lines.length - 1])) continue;
        const match = note.top ? { index: 0 } : note.declaration.exec(before);
        if (match == null) throw new Error(`${note.file}: no declaration of ${note.name}`);
        const after = before.slice(0, match.index) + note.lines.join('\n') + '\n' + before.slice(match.index);
        fs.writeFileSync(file, after);
        bytes += Buffer.byteLength(after) - Buffer.byteLength(before);
    }
    return bytes;
}

async function main(packageRoot) {
    const typesSrcDir = path.join(packageRoot, TYPES_SRC);
    const pkg = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8')).name;
    const { notes, errors } =
        pkg === 'ag-charts-types'
            ? planNotes(typesSrcDir, await loadSeriesModules())
            : { notes: planEntryNotes(pkg), errors: ENTRY_NOTES[pkg] ? [] : [`no notes defined for ${pkg}`] };
    if (errors.length > 0) {
        for (const error of errors) console.error(`agent-notes: ${error}`);
        process.exitCode = 1;
        return;
    }
    const bytes = applyNotes(typesSrcDir, notes);
    console.log(`agent-notes: ${notes.length} notes in ${typesSrcDir} (${bytes} bytes added)`);
}

module.exports = {
    NOTE_MARKER,
    SERIES_DIRS,
    TYPES_SRC,
    CARTESIAN_AXES,
    ENTRY_NOTES,
    loadSeriesModules,
    planEntryNotes,
    findSeriesInterfaces,
    planNotes,
    applyNotes,
};

if (require.main === module) {
    if (process.argv.length !== 3) {
        console.error('Usage: node tools/package/agent-notes.js <package root>');
        process.exit(2);
    }
    main(process.argv[2]).catch((error) => {
        console.error(error);
        process.exit(1);
    });
}
