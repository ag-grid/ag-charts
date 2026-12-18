const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { describe, it } = require('node:test');

const { applyNotes, loadSeriesModules, planEntryNotes, planNotes } = require('./agent-notes');
const { check, findGuides } = require('./check-agent-docs');
const { tempDir, writePackage } = require('./packageFixture');

const SERIES = [
    { seriesType: 'bar', moduleId: 'BarSeriesModule', enterprise: false },
    { seriesType: 'heatmap', moduleId: 'HeatmapSeriesModule', enterprise: true },
];

const TYPES_FILES = {
    'dist/types/src/main.d.ts': [
        "export * from './series/cartesian/barOptions';",
        "export * from './series/cartesian/heatmapOptions';",
        "export * from './chart/cartesianOptions';",
    ].join('\n'),
    'dist/types/src/series/cartesian/barOptions.d.ts': [
        'export interface AgBarSeriesThemeableOptions {',
        '    fill?: string;',
        '}',
        'export interface AgBarSeriesOptions extends AgBarSeriesThemeableOptions {',
        '    /** Configuration for Bar Series. */',
        "    type: 'bar';",
        '    xKey: string;',
        '}',
    ].join('\n'),
    'dist/types/src/series/cartesian/heatmapOptions.d.ts': [
        'export interface AgHeatmapSeriesOptions {',
        "    type: 'heatmap';",
        '}',
    ].join('\n'),
    'dist/types/src/chart/cartesianOptions.d.ts': 'export type AgCartesianAxesOptions = Record<string, unknown>;\n',
};

const TYPES_PACKAGE = JSON.stringify({ name: 'ag-charts-types', types: './dist/types/src/main.d.ts' });

function typesPackage(dir, files = TYPES_FILES) {
    return writePackage(path.join(dir, 'ag-charts-types/package'), TYPES_PACKAGE, Object.keys(files), files);
}

function codePackage(dir, name, exportsLine, extraFiles = {}) {
    const files = { 'dist/types/src/main.d.ts': exportsLine, ...extraFiles };
    const json = JSON.stringify({ name, types: './dist/types/src/main.d.ts' });
    return writePackage(path.join(dir, name, 'package'), json, Object.keys(files), files);
}

const COMMUNITY_EXPORTS = [
    "export * from 'ag-charts-types';",
    'export declare const ModuleRegistry: { registerModules(modules: unknown[]): void };',
    'export declare const AllCommunityModule: unknown;',
    'export declare const BarSeriesModule: unknown;',
    "export { AgCharts } from './api/agCharts';",
].join('\n');
const COMMUNITY_FILES = { 'dist/types/src/api/agCharts.d.ts': 'export declare class AgCharts {}\n' };

const ENTERPRISE_EXPORTS = [
    "export * from 'ag-charts-community';",
    'export declare const AllEnterpriseModule: unknown;',
    'export declare const HeatmapSeriesModule: unknown;',
    "export { LicenseManager } from './license/licenseManager';",
].join('\n');
const ENTERPRISE_FILES = { 'dist/types/src/license/licenseManager.d.ts': 'export declare class LicenseManager {}\n' };

const GUIDE = [
    '# ag-charts-community',
    '',
    'Register `AllCommunityModule` with `ModuleRegistry.registerModules`, or `BarSeriesModule`.',
    'Read `chart/cartesianOptions.d.ts`, `series/cartesian/<type>Options.d.ts` and',
    '`node_modules/ag-charts-community/dist/types/src/main.d.ts`.',
    '',
    '```ts',
    "import { AgCharts, AllCommunityModule, ModuleRegistry } from 'ag-charts-community';",
    '```',
    '',
].join('\n');

// A fully packed fixture: types with notes applied, community and enterprise, and a community guide.
function packedFixture({ guide = GUIDE, claude = '@AGENTS.md\n', notes = true } = {}) {
    const contents = tempDir();
    const typesDir = typesPackage(contents);
    if (notes)
        applyNotes(
            path.join(typesDir, 'dist/types/src'),
            planNotes(path.join(typesDir, 'dist/types/src'), SERIES).notes
        );
    const community = codePackage(contents, 'ag-charts-community', COMMUNITY_EXPORTS, COMMUNITY_FILES);
    const enterprise = codePackage(contents, 'ag-charts-enterprise', ENTERPRISE_EXPORTS, ENTERPRISE_FILES);
    if (notes) {
        for (const [pkg, dir] of [
            ['ag-charts-community', community],
            ['ag-charts-enterprise', enterprise],
        ]) {
            applyNotes(path.join(dir, 'dist/types/src'), planEntryNotes(pkg));
        }
    }

    const guideFile = path.join(tempDir(), 'AGENTS.md');
    fs.writeFileSync(guideFile, guide);
    fs.writeFileSync(path.join(community, 'AGENTS.md'), guide);
    if (claude != null) fs.writeFileSync(path.join(community, 'CLAUDE.md'), claude);
    return { contents, typesDir, community, guides: { 'ag-charts-community': guideFile } };
}

function run({ contents, guides }) {
    return check(contents, { guides, seriesModules: SERIES });
}

describe('agent-notes', () => {
    it('puts a module note directly above each series options interface', () => {
        const typesDir = typesPackage(tempDir());
        const src = path.join(typesDir, 'dist/types/src');
        const { notes, errors } = planNotes(src, SERIES);
        assert.deepEqual(errors, []);
        applyNotes(src, notes);

        const bar = fs.readFileSync(path.join(src, 'series/cartesian/barOptions.d.ts'), 'utf8').split('\n');
        const index = bar.findIndex((line) => line.startsWith('export interface AgBarSeriesOptions'));
        assert.equal(
            bar[index - 1],
            '/** AgBarSeriesOptions: AG Charts module note: ModuleRegistry.registerModules([AllCommunityModule]) from ag-charts-community (or BarSeriesModule plus its axis and feature modules) before AgCharts.create(), or it throws "AG Charts - No modules have been registered." */'
        );
        const heatmap = fs.readFileSync(path.join(src, 'series/cartesian/heatmapOptions.d.ts'), 'utf8');
        assert.match(
            heatmap,
            /registerModules\(\[AllEnterpriseModule\]\) from ag-charts-enterprise \(or HeatmapSeriesModule/
        );
        const axes = fs.readFileSync(path.join(src, 'chart/cartesianOptions.d.ts'), 'utf8').split('\n');
        assert.match(axes[0], /^\/\*\* AgCartesianAxesOptions: keyed by axis id/);
        assert.match(axes[1], /^\/\*\* AgCartesianAxesOptions: AG Charts module note:/);
    });

    it('puts the module rule on line 1 of the entry points and above the AgCharts and LicenseManager exports', () => {
        const contents = tempDir();
        const src = path.join(
            codePackage(contents, 'ag-charts-enterprise', ENTERPRISE_EXPORTS, ENTERPRISE_FILES),
            'dist/types/src'
        );
        applyNotes(src, planEntryNotes('ag-charts-enterprise'));
        assert.equal(applyNotes(src, planEntryNotes('ag-charts-enterprise')), 0);
        const lines = fs.readFileSync(path.join(src, 'main.d.ts'), 'utf8').split('\n');
        assert.equal(
            lines[0],
            '/** ag-charts-enterprise: AG Charts module note: ModuleRegistry.registerModules([AllEnterpriseModule]) from ag-charts-enterprise (or each series, axis and feature module you use) before AgCharts.create(), or it throws "AG Charts - No modules have been registered.". Then LicenseManager.setLicenseKey(key) once, before the first chart. See AGENTS.md in this package. */'
        );
        const index = lines.findIndex((line) => line.startsWith('export { LicenseManager }'));
        assert.match(lines[index - 1], /^\/\*\* LicenseManager: AG Charts module note: ModuleRegistry/);
        assert.deepEqual(planEntryNotes('ag-charts-types'), []);
    });

    it('adds nothing when run a second time', () => {
        const src = path.join(typesPackage(tempDir()), 'dist/types/src');
        const { notes } = planNotes(src, SERIES);
        assert.ok(applyNotes(src, notes) > 0);
        assert.equal(applyNotes(src, notes), 0);
    });

    it('reports a series type that no interface declares', () => {
        const src = path.join(typesPackage(tempDir()), 'dist/types/src');
        const { errors } = planNotes(src, [...SERIES, { seriesType: 'sankey', moduleId: 'SankeySeriesModule' }]);
        assert.deepEqual(errors, ["series 'sankey': expected one interface declaring it, found none"]);
    });

    it('reads every series in the module table', async () => {
        const series = await loadSeriesModules();
        assert.ok(series.length > 30);
        assert.deepEqual(
            series.find((s) => s.seriesType === 'donut'),
            {
                seriesType: 'donut',
                moduleId: 'DonutSeriesModule',
                enterprise: false,
            }
        );
        assert.equal(series.find((s) => s.seriesType === 'heatmap').enterprise, true);
    });
});

describe('check-agent-docs', () => {
    it('accepts guides and notes that match the packages', async () => {
        assert.deepEqual(await run(packedFixture()), []);
    });

    it('reports a path the packages do not have', async () => {
        const guide = GUIDE + 'See `chart/missingOptions.d.ts` and `node_modules/ag-charts-community/nope.d.ts`.\n';
        assert.deepEqual(await run(packedFixture({ guide })), [
            'ag-charts-community: path `chart/missingOptions.d.ts` is in neither ag-charts-community nor ag-charts-types/dist/types/src',
            'ag-charts-community: path `node_modules/ag-charts-community/nope.d.ts` does not exist in ag-charts-community',
        ]);
    });

    it('reports an import or a quoted name that is not exported', async () => {
        const guide =
            GUIDE.replace(
                'AllCommunityModule, ModuleRegistry }',
                'AllCommunityModule, ModuleRegistry, LegendModule }'
            ) + 'Or `ZoomModule`.\n';
        assert.deepEqual(await run(packedFixture({ guide })), [
            'ag-charts-community: `LegendModule` is not exported by ag-charts-community',
            'ag-charts-community: `ZoomModule` is not exported by any AG Charts package',
        ]);
    });

    it('reports a module name inside a call that is not exported', async () => {
        const guide = GUIDE + 'Call `ModuleRegistry.registerModules([AllCommunityModules])` first.\n';
        assert.deepEqual(await run(packedFixture({ guide })), [
            'ag-charts-community: module `AllCommunityModules` is not exported by any AG Charts package',
        ]);
    });

    it('reports a missing CLAUDE.md', async () => {
        assert.deepEqual(await run(packedFixture({ claude: null })), [
            'ag-charts-community: CLAUDE.md missing or does not import @AGENTS.md',
        ]);
    });

    it('reports a series options interface without its note', async () => {
        assert.deepEqual(await run(packedFixture({ notes: false })), [
            'series/cartesian/barOptions.d.ts: AgBarSeriesOptions has no module note directly above it',
            'series/cartesian/heatmapOptions.d.ts: AgHeatmapSeriesOptions has no module note directly above it',
            'chart/cartesianOptions.d.ts: AgCartesianAxesOptions has no module note directly above it',
            'ag-charts-community/main.d.ts: no module note on line 1',
            'ag-charts-community/main.d.ts: AgCharts has no module note directly above it',
            'ag-charts-enterprise/main.d.ts: no module note on line 1',
            'ag-charts-enterprise/main.d.ts: LicenseManager has no module note directly above it',
        ]);
    });

    it('reports a note naming a module its package does not export', async () => {
        const fixture = packedFixture();
        const enterprise = codePackage(
            fixture.contents,
            'ag-charts-enterprise',
            ENTERPRISE_EXPORTS.replace('export declare const HeatmapSeriesModule: unknown;\n', ''),
            ENTERPRISE_FILES
        );
        applyNotes(path.join(enterprise, 'dist/types/src'), planEntryNotes('ag-charts-enterprise'));
        assert.deepEqual(await run(fixture), [
            'series/cartesian/heatmapOptions.d.ts: AgHeatmapSeriesOptions note names HeatmapSeriesModule, not exported by ag-charts-enterprise',
        ]);
    });
});

describe('findGuides', () => {
    it('finds static/AGENTS.md beside each packed package.json, by package name', () => {
        const files = {
            'ag-charts-core/package.json': JSON.stringify({ name: 'ag-charts-core' }),
            'ag-charts-core/static/AGENTS.md': 'core',
            'ag-charts-angular/package.json': JSON.stringify({ name: 'ag-charts-angular-workspace' }),
            'ag-charts-angular/projects/ag-charts-angular/package.json': JSON.stringify({ name: 'ag-charts-angular' }),
            'ag-charts-angular/projects/ag-charts-angular/static/AGENTS.md': 'angular',
            'ag-charts-website/package.json': JSON.stringify({ name: 'ag-charts-website' }),
        };
        const packages = writePackage(tempDir(), undefined, Object.keys(files), files);

        assert.deepEqual(findGuides(packages), {
            'ag-charts-angular': path.join(packages, 'ag-charts-angular/projects/ag-charts-angular/static/AGENTS.md'),
            'ag-charts-core': path.join(packages, 'ag-charts-core/static/AGENTS.md'),
        });
    });
});
