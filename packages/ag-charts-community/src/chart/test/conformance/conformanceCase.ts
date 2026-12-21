import { expect } from 'vitest';

import type { AgChartInstance, AgChartTheme, AgChartThemeName } from 'ag-charts-types';

import type { setupMockCanvas } from '../../../util/test/mockCanvas';
import {
    type SceneGeometrySample,
    createSceneGeometrySampler,
    expectSceneSamplesMatch,
    waitForChartStability,
} from '../utils';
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

/**
 * How a case's chart is prepared. Without `theme`, it gets the test theme like the shared chart; with one, the theme keeps
 * its real palette and params. Animation is off, whatever the options say, unless `animation` is true: then the
 * options' `animation` is dropped and the package default applies, which animates in enterprise and not in community.
 */
export interface ConformanceChartOpts {
    theme?: ConformanceTheme;
    animation?: boolean;
}

export interface FreshCaseContext {
    fixture: SeriesConformanceFixture;
    canvas: MockCanvasContext;
    /** Creates a chart that is destroyed after the case. Only the first chart a case creates draws onto `canvas`. */
    create: (options: SeriesConformanceFixtureOptions, opts?: ConformanceChartOpts) => Promise<AgChartInstance<any>>;
    /** Prepares `options` exactly as `create` does, updates the chart with them and waits for it to be stable. */
    update: (
        chart: AgChartInstance<any>,
        options: SeriesConformanceFixtureOptions,
        opts?: ConformanceChartOpts
    ) => Promise<void>;
    driver: (chart: AgChartInstance<any>) => ConformanceDriver;
}

/**
 * A case that needs charts of its own: one that changes the chart, or renders more than one. With `each`, it runs once
 * per row, each as its own test named by the row's key; without, it runs once with `row` undefined.
 */
export interface FreshConformanceCase<Row = undefined> extends ConformanceCaseBase {
    each?: (fixture: SeriesConformanceFixture) => Record<string, Row>;
    run(context: FreshCaseContext, row: Row): Promise<void>;
}

/**
 * Samples the geometry of what the chart draws. Each sample walks the scene afresh, numbering unnamed siblings over
 * drawn nodes only, so a resize or re-create that rebuilds or hides nodes does not change the keys of the rest. A path's
 * extent comes from its drawn outline, not its cached bounding box.
 */
export function sceneSampler(chart: AgChartInstance<any>): () => SceneGeometrySample {
    return () => createSceneGeometrySampler(chart, { includeChrome: true, drawnOnly: true, pathOutline: true })();
}

/**
 * Compares each drawn path's cached bounding box with its drawn outline, listing the paths whose box is missing (it
 * serialises as NaN) or differs by more than 1px on any side. Hit-testing, tooltips, culling and shadows read that box,
 * so one that misses drawn area is a defect.
 */
export function comparePathBounds(chart: AgChartInstance<any>): { compared: number; stale: string[] } {
    const stale: string[] = [];
    let compared = 0;
    createSceneGeometrySampler(chart, {
        includeChrome: true,
        drawnOnly: true,
        pathOutline: true,
        onPathOutline: (key, cached, outline) => {
            compared++;
            const sides = [
                outline.x - cached.x,
                outline.y - cached.y,
                outline.x + outline.width - (cached.x + cached.width),
                outline.y + outline.height - (cached.y + cached.height),
            ];
            const known = [cached.x, cached.y, cached.width, cached.height].every(Number.isFinite);
            if (!known || sides.some((side) => Math.abs(side) > 1)) stale.push(key);
        },
    })();
    return { compared, stale };
}

/** The geometry of every node, without the node keys, in a fixed order: two scenes that differ only in order match. */
export function unorderedGeometry(sample: SceneGeometrySample): string[] {
    const byText = (a: string, b: string) => a.localeCompare(b);
    return [...sample.values()]
        .map((geometry) => {
            const keys = Object.keys(geometry).sort(byText);
            return JSON.stringify(keys.map((key) => [key, geometry[key]]));
        })
        .sort(byText);
}

/** Two renders of one chart are the same: the same scene and the same pixels. */
export async function expectUnchangedBy(
    { chart, canvas }: Pick<SharedCaseContext, 'chart' | 'canvas'>,
    action: () => Promise<void>
) {
    await waitForChartStability(chart);
    const scene = sceneSampler(chart)();
    const image = canvas.snapshot();
    const state = chart.getState();

    await action();
    await waitForChartStability(chart);

    expectSceneSamplesMatch(sceneSampler(chart)(), scene);
    expect(canvas.snapshot()).toMatchImage(image);
    expect(chart.getState()).toEqual(state);
}
