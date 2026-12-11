import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { COMMUNITY_SERIES_FIXTURES, type SeriesConformanceFixture } from 'ag-charts-community-test';
import { ModuleRegistry, ModuleType } from 'ag-charts-core';

import { ENTERPRISE_SERIES_FIXTURES } from './enterpriseSeriesFixtures';

/** Registered series types the conformance suite does not cover, each with the reason. */
const EXEMPTIONS: Record<string, string> = {};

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

function callsConformance(seriesType: string) {
    const { testFile } = FIXTURES[seriesType];
    const source = readFileSync(resolve(REPO_ROOT, testFile), 'utf8');
    const reference = /^[a-z]+$/.test(seriesType) ? `\\.${seriesType}\\b` : `\\['${seriesType}'\\]`;
    return new RegExp(`describeSeriesConformance\\(\\s*${REGISTRY_NAME[seriesType]}${reference}`).test(source);
}

describe('series conformance coverage', () => {
    it('registers the series types the suite expects', () => {
        expect(registeredSeriesTypes.length).toBeGreaterThan(30);
    });

    it.each(registeredSeriesTypes.filter((type) => EXEMPTIONS[type] == null))(
        '%s has a fixture whose test file runs the suite',
        (seriesType) => {
            expect(FIXTURES[seriesType]?.seriesType).toBe(seriesType);
            expect(callsConformance(seriesType)).toBe(true);
        }
    );

    it('has a fixture only for registered series types', () => {
        expect(Object.keys(FIXTURES).filter((type) => !registeredSeriesTypes.includes(type))).toEqual([]);
    });

    it('lists every exemption with its reason', () => {
        expect(Object.keys(EXEMPTIONS).filter((type) => EXEMPTIONS[type].trim() === '')).toEqual([]);
        expect(EXEMPTIONS).toMatchInlineSnapshot(`{}`);
    });
});
