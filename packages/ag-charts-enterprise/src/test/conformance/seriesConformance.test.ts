import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { COMMUNITY_SERIES_FIXTURES, GALLERY_EXAMPLES, type SeriesConformanceFixture } from 'ag-charts-community-test';
import { ModuleRegistry, ModuleType } from 'ag-charts-core';

import { ENTERPRISE_SERIES_FIXTURES } from './enterpriseSeriesFixtures';

/** Registered series types the conformance suite does not cover, each with the reason. */
const EXEMPTIONS: Record<string, string> = {};

/** Gallery examples that no fixture renders, each with the reason. */
const DROPPED_GALLERY_EXAMPLES: Record<string, string> = {};

const FIXTURES: Record<string, SeriesConformanceFixture> = {
    ...COMMUNITY_SERIES_FIXTURES,
    ...ENTERPRISE_SERIES_FIXTURES,
};
const REGISTRY_NAME: Record<string, string> = {
    ...Object.fromEntries(Object.keys(COMMUNITY_SERIES_FIXTURES).map((type) => [type, 'COMMUNITY_SERIES_FIXTURES'])),
    ...Object.fromEntries(Object.keys(ENTERPRISE_SERIES_FIXTURES).map((type) => [type, 'ENTERPRISE_SERIES_FIXTURES'])),
};

const REPO_ROOT = resolve(__dirname, '../../../../..');
const registeredSeriesTypes = Array.from(ModuleRegistry.listModulesByType(ModuleType.Series), ({ name }) => name).sort(
    (a, b) => a.localeCompare(b)
);

/** The test file's source without comments, so a commented-out call does not count. */
function testSource(seriesType: string) {
    const source = readFileSync(resolve(REPO_ROOT, FIXTURES[seriesType].testFile), 'utf8');
    return source.replaceAll(/\/\*[\s\S]*?\*\//g, '').replaceAll(/\/\/.*$/gm, '');
}

/**
 * A call at the top level of the file, with the fixture and the factory only: one inside a skipped `describe` or a
 * conditional block is indented, a third argument could pick a subset of the cases, and the line before must end a
 * statement so a brace-less `if` or loop header cannot guard it.
 */
function callsConformance(seriesType: string) {
    const reference = /^[a-z]+$/.test(seriesType) ? `\\.${seriesType}\\b` : `\\['${seriesType}'\\]`;
    const call = new RegExp(
        `^describeSeriesConformance\\(\\s*${REGISTRY_NAME[seriesType]}${reference}\\s*,\\s*[\\w$]+\\s*,?\\s*\\);`,
        'gm'
    );
    const source = testSource(seriesType);
    return Array.from(source.matchAll(call)).some(({ index }) => {
        const before = source.slice(0, index).trimEnd();
        return before.endsWith(';') || before.endsWith('}');
    });
}

/** The one binding of `describeSeriesConformance` is the import from the conformance module, not a local stand-in. */
function importsConformance(seriesType: string) {
    const source = testSource(seriesType);
    const imported =
        /import\s*\{[^}]*\bdescribeSeriesConformance\b(?!\s*as\b)[^}]*\}\s*from\s*'(?:ag-charts-community-test|(?:\.\.\/)+test\/conformance\/describeSeriesConformance)';/.test(
            source
        );
    const bindings = source.match(
        /\b(?:function|const|let|var|class)\s+describeSeriesConformance\b|\bas\s+describeSeriesConformance\b/g
    );
    return imported && bindings == null;
}

/** Calls that skip or focus a whole block; `it.skip` cannot wrap the suite, so the files may keep their own. */
function blockSkipsOrFocuses(seriesType: string) {
    return (
        testSource(seriesType).match(/\b(?:describe\.(?:skip|skipIf|runIf|todo)|(?:describe|it|test)\.only)\(/g) ?? []
    );
}

const kebab = (text: string) =>
    text
        .replaceAll(/([a-z0-9])([A-Z])/g, '$1-$2')
        .replaceAll(/[^a-zA-Z0-9]+/g, '-')
        .toLowerCase();

/** The image C1 renders on the shared chart: it proves the suite ran once for the series type, not that it still runs. */
function defaultRenderImage(seriesType: string) {
    const testFile = resolve(REPO_ROOT, FIXTURES[seriesType].testFile);
    const name = `${kebab(basename(testFile))}-${seriesType}-series-conformance-on-one-shared-chart-c-1-default-render-1-snap.png`;
    return resolve(dirname(testFile), '__image_snapshots__', name);
}

describe('series conformance coverage', () => {
    it('registers the series types the suite expects', () => {
        expect(registeredSeriesTypes.length).toBeGreaterThan(30);
    });

    it.each(registeredSeriesTypes.filter((type) => EXEMPTIONS[type] == null))(
        '%s has a fixture whose test file runs the suite',
        (seriesType) => {
            expect(FIXTURES[seriesType]?.seriesType).toBe(seriesType);
            expect(FIXTURES[seriesType].testFile, 'test file').toMatch(/\.test\.ts$/);
            expect(
                importsConformance(seriesType),
                'describeSeriesConformance imported from the conformance module'
            ).toBe(true);
            expect(callsConformance(seriesType), 'top-level describeSeriesConformance call').toBe(true);
            expect(blockSkipsOrFocuses(seriesType), 'skipped or focused blocks').toEqual([]);
            expect(existsSync(defaultRenderImage(seriesType)), 'C1 default render image').toBe(true);
        }
    );

    it('has a fixture only for registered series types', () => {
        expect(Object.keys(FIXTURES).filter((type) => !registeredSeriesTypes.includes(type))).toEqual([]);
    });

    it('renders and checks every gallery example in a fixture', () => {
        // Functions are compared by source, which plain `JSON.stringify` would drop.
        const serialise = (options: unknown) =>
            JSON.stringify(options, (_key, value: unknown) =>
                typeof value === 'function' ? `function ${value.toString()}` : value
            );
        const charts = Object.values(FIXTURES).flatMap(({ options, assertions, examples = {} }) => [
            { options, assertions },
            ...Object.values(examples),
        ]);
        const rendered = new Set(charts.map(({ options }) => serialise(options)));
        const checked = new Set(charts.map(({ assertions }) => assertions));
        const gallery = Object.entries(GALLERY_EXAMPLES).filter(([name]) => DROPPED_GALLERY_EXAMPLES[name] == null);
        expect(gallery.filter(([, { options }]) => !rendered.has(serialise(options))).map(([name]) => name)).toEqual(
            []
        );
        expect(gallery.filter(([, { assertions }]) => !checked.has(assertions)).map(([name]) => name)).toEqual([]);
        expect(DROPPED_GALLERY_EXAMPLES).toMatchInlineSnapshot(`{}`);
    });

    it('lists every exemption with its reason', () => {
        expect(Object.keys(EXEMPTIONS).filter((type) => EXEMPTIONS[type].trim() === '')).toEqual([]);
        expect(EXEMPTIONS).toMatchInlineSnapshot(`{}`);
    });
});
