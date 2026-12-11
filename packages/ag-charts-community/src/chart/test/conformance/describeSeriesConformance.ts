import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import type { AgChartInstance, AgChartOptions, AgChartState, AgGaugeOptions } from 'ag-charts-types';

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
    type ConformanceChartOpts,
    type FreshCaseContext,
    type FreshConformanceCase,
    type SharedConformanceCase,
    sceneSampler,
} from './conformanceCase';
import { FRESH_CONFORMANCE_CASES, SHARED_CONFORMANCE_CASES } from './conformanceCases';
import { copyOptions } from './conformanceData';
import { createConformanceDriver } from './conformanceDriver';
import type { SeriesConformanceFixture, SeriesConformanceFixtureOptions } from './seriesConformanceFixture';

function prepare(
    { kind }: SeriesConformanceFixture,
    options: SeriesConformanceFixtureOptions,
    { theme, animation = false }: ConformanceChartOpts = {}
): SeriesConformanceFixtureOptions {
    // Deep, so neither the chart nor a case can change the fixture's options for later cases.
    const { animation: given, ...rest } = copyOptions(options);
    // Enterprise has no animation mock; opting in drops the key, as `enabled` warns in community.
    const copy = animation ? rest : { ...rest, animation: { ...given, enabled: false } };
    if (theme !== undefined) return prepareRealThemeTestOptions({ ...copy, theme });
    return kind === 'gauge' ? prepareTestOptions(copy as AgGaugeOptions) : prepareTestOptions(copy as AgChartOptions);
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
    {
        shared = SHARED_CONFORMANCE_CASES,
        fresh = FRESH_CONFORMANCE_CASES,
    }: { shared?: SharedConformanceCase[]; fresh?: FreshConformanceCase<any>[] } = {}
) {
    const applies = ({ applies: appliesTo }: ConformanceCaseBase) => appliesTo?.(fixture) ?? true;
    const sharedCases = shared.filter(applies);
    const freshTests = fresh.filter(applies).flatMap((testCase) => {
        const rows = testCase.each?.(fixture);
        if (rows === undefined) {
            return [{ name: testCase.name, run: (context: FreshCaseContext) => testCase.run(context, undefined) }];
        }
        return Object.keys(rows).map((key) => ({
            name: `${testCase.name}: ${key}`,
            run: (context: FreshCaseContext) => testCase.run(context, rows[key]),
        }));
    });

    if (sharedCases.length === 0 && freshTests.length === 0) {
        throw new Error(`${fixture.seriesType} series conformance: no case applies, so the call tests nothing`);
    }

    describe(`${fixture.seriesType} series conformance`, () => {
        setupMockConsole();

        // A describe without tests fails, and the shared chart is not worth creating for none.
        if (sharedCases.length > 0) {
            describe('on one shared chart', () => {
                const canvas = setupSharedMockCanvas();

                let chart: AgChartInstance<any>;
                let created: {
                    scene: SceneGeometrySample;
                    image: ReturnType<typeof canvas.snapshot>;
                    state: AgChartState;
                };

                beforeAll(async () => {
                    chart = createInstance(agCharts, fixture, prepare(fixture, fixture.options));
                    await waitForChartStability(chart);
                    created = { scene: sceneSampler(chart)(), image: canvas.snapshot(), state: chart.getState() };
                });

                afterAll(() => {
                    chart?.destroy();
                });

                // Each case must leave the chart as it was created: no highlight, active item or focus box left behind.
                afterEach(async () => {
                    await waitForChartStability(chart);
                    expectSceneSamplesMatch(sceneSampler(chart)(), created.scene);
                    expect(canvas.snapshot()).toMatchImage(created.image);
                    expect(chart.getState()).toEqual(created.state);
                });

                for (const testCase of sharedCases) {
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
        }

        if (freshTests.length > 0) {
            describe('on charts of their own', () => {
                const canvas = setupMockCanvas();
                const charts: AgChartInstance<any>[] = [];

                afterEach(() => {
                    for (const chart of charts.splice(0)) chart.destroy();
                });

                const context: FreshCaseContext = {
                    fixture,
                    canvas,
                    create: async (options, opts) => {
                        const chart = createInstance(agCharts, fixture, prepare(fixture, options, opts));
                        charts.push(chart);
                        await waitForChartStability(chart);
                        return chart;
                    },
                    update: async (chart, options, opts) => {
                        await chart.update(prepare(fixture, options, opts) as any);
                        await waitForChartStability(chart);
                    },
                    driver: createConformanceDriver,
                };

                for (const { name, run } of freshTests) {
                    it(name, () => run(context));
                }
            });
        }
    });
}
