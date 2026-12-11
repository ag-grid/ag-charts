import { expect } from 'vitest';

import type { AgChartInstance, AgChartTheme, AgChartThemeName } from 'ag-charts-types';

import type { setupMockCanvas } from '../../../util/test/mockCanvas';
import { createSceneGeometrySampler, expectSceneSamplesMatch, waitForChartStability } from '../utils';
import type { ConformanceDriver } from './conformanceDriver';
import type { SeriesConformanceFixture, SeriesConformanceFixtureOptions } from './seriesConformanceFixture';

export type MockCanvasContext = ReturnType<typeof setupMockCanvas>;
export type ConformanceTheme = AgChartThemeName | AgChartTheme;

export interface ConformanceCaseBase {
    /** The case number and what it checks, e.g. `C2 update with the same options changes nothing`. */
    name: string;
    applies?: (fixture: SeriesConformanceFixture) => boolean;
}

export interface SharedCaseContext {
    fixture: SeriesConformanceFixture;
    chart: AgChartInstance<any>;
    canvas: MockCanvasContext;
    driver: ConformanceDriver;
    /** A fresh copy of the options the chart was created from, prepared the same way, to pass to `update`. */
    options: () => SeriesConformanceFixtureOptions;
}

/**
 * A case that leaves the chart as it found it, so every fixture runs it on one chart shared with the other such cases.
 * After each one, the scene must still match the scene the chart was created with.
 */
export interface SharedConformanceCase extends ConformanceCaseBase {
    run(context: SharedCaseContext): Promise<void>;
}

export interface FreshCaseContext {
    fixture: SeriesConformanceFixture;
    canvas: MockCanvasContext;
    /**
     * Creates a chart that is destroyed after the case. Without `theme`, it gets the test theme like the shared chart; with
     * one, the theme keeps its real palette and params. Only the first chart a case creates draws onto `canvas`.
     */
    create: (
        options: SeriesConformanceFixtureOptions,
        opts?: { theme?: ConformanceTheme }
    ) => Promise<AgChartInstance<any>>;
    driver: (chart: AgChartInstance<any>) => ConformanceDriver;
}

/** A case that needs charts of its own: one that changes the chart, or renders more than one. */
export interface FreshConformanceCase extends ConformanceCaseBase {
    /** Rows to run the case for, each as its own test, named by its key; defaults to one run. */
    each?: (fixture: SeriesConformanceFixture) => Record<string, unknown>;
    run(context: FreshCaseContext, row?: unknown): Promise<void>;
}

export function sceneSampler(chart: AgChartInstance<any>) {
    return createSceneGeometrySampler(chart, { includeChrome: true });
}

/** Two renders of one chart are the same: the same scene and the same pixels. */
export async function expectUnchangedBy(
    { chart, canvas }: Pick<SharedCaseContext, 'chart' | 'canvas'>,
    action: () => Promise<void>
) {
    await waitForChartStability(chart);
    const sample = sceneSampler(chart);
    const scene = sample();
    const image = canvas.snapshot();
    const state = chart.getState();

    await action();
    await waitForChartStability(chart);

    expectSceneSamplesMatch(sample(), scene);
    expect(canvas.snapshot()).toMatchImage(image);
    expect(chart.getState()).toEqual(state);
}
