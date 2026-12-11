import { afterAll, afterEach, beforeAll, describe, it } from 'vitest';

import type { AgChartInstance, AgChartOptions, AgGaugeOptions } from 'ag-charts-types';

import type { AgCharts } from '../../../api/agCharts';
import { setupMockCanvas, setupSharedMockCanvas } from '../../../util/test/mockCanvas';
import { setupMockConsole } from '../../../util/test/mockConsole';
import {
    type SceneGeometrySample,
    expectSceneSamplesMatch,
    prepareRealThemeTestOptions,
    prepareTestOptions,
    waitForChartStability,
} from '../utils';
import {
    type ConformanceCaseBase,
    type ConformanceTheme,
    type FreshCaseContext,
    sceneSampler,
} from './conformanceCase';
import { FRESH_CONFORMANCE_CASES, SHARED_CONFORMANCE_CASES } from './conformanceCases';
import { createConformanceDriver } from './conformanceDriver';
import type { SeriesConformanceFixture, SeriesConformanceFixtureOptions } from './seriesConformanceFixture';

function prepare(
    { kind }: SeriesConformanceFixture,
    options: SeriesConformanceFixtureOptions,
    theme?: ConformanceTheme
): SeriesConformanceFixtureOptions {
    if (theme !== undefined) return prepareRealThemeTestOptions({ ...options, theme });
    return kind === 'gauge'
        ? prepareTestOptions({ ...(options as AgGaugeOptions) })
        : prepareTestOptions({ ...(options as AgChartOptions) });
}

/** The `AgCharts` of the package whose modules the series needs: community or enterprise. */
export type ConformanceChartFactory = Pick<typeof AgCharts, 'create' | 'createGauge'>;

function createInstance(
    agCharts: ConformanceChartFactory,
    fixture: SeriesConformanceFixture,
    options: SeriesConformanceFixtureOptions
) {
    // Bespoke: gauges are created with `createGauge`, which the shared factories do not support, and the chart shared
    // by the read-only cases lives for the whole `describe`.
    return fixture.kind === 'gauge'
        ? agCharts.createGauge(options as AgGaugeOptions)
        : agCharts.create(options as AgChartOptions);
}

/**
 * Runs every conformance case that applies to the fixture's series type. Call it once, at the top level of the series'
 * own test file; `seriesConformance.test.ts` in ag-charts-enterprise fails for a series type whose file does not.
 */
export function describeSeriesConformance(
    fixture: SeriesConformanceFixture,
    agCharts: ConformanceChartFactory,
    { shared = SHARED_CONFORMANCE_CASES, fresh = FRESH_CONFORMANCE_CASES } = {}
) {
    const applies = ({ applies: appliesTo }: ConformanceCaseBase) => appliesTo?.(fixture) ?? true;

    describe(`${fixture.seriesType} series conformance`, () => {
        setupMockConsole();

        describe('on one shared chart', () => {
            const canvas = setupSharedMockCanvas();

            let chart: AgChartInstance<any>;
            let sample: () => SceneGeometrySample;
            let created: SceneGeometrySample;

            beforeAll(async () => {
                chart = createInstance(agCharts, fixture, prepare(fixture, fixture.options));
                await waitForChartStability(chart);
                sample = sceneSampler(chart);
                created = sample();
            });

            afterAll(() => {
                chart?.destroy();
            });

            afterEach(async () => {
                await waitForChartStability(chart);
                expectSceneSamplesMatch(sample(), created);
            });

            for (const testCase of shared.filter(applies)) {
                it(testCase.name, () =>
                    testCase.run({
                        fixture,
                        chart,
                        canvas,
                        driver: createConformanceDriver(chart),
                        options: () => prepare(fixture, fixture.options),
                    })
                );
            }
        });

        describe('on charts of their own', () => {
            const canvas = setupMockCanvas();
            const charts: AgChartInstance<any>[] = [];

            afterEach(() => {
                for (const chart of charts.splice(0)) chart.destroy();
            });

            const context: FreshCaseContext = {
                fixture,
                canvas,
                create: async (options, { theme } = {}) => {
                    const chart = createInstance(agCharts, fixture, prepare(fixture, options, theme));
                    charts.push(chart);
                    await waitForChartStability(chart);
                    return chart;
                },
                driver: createConformanceDriver,
            };

            for (const testCase of fresh.filter(applies)) {
                const rows = testCase.each?.(fixture);
                if (rows === undefined) {
                    it(testCase.name, () => testCase.run(context));
                } else {
                    for (const key of Object.keys(rows)) {
                        it(`${testCase.name}: ${key}`, () => testCase.run(context, rows[key]));
                    }
                }
            }
        });
    });
}
