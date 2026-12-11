import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { ChartUpdateType, Color, Sector, Transformable } from 'ag-charts-core';
import { classCast } from 'ag-charts-test';
import type { AgChartInstance, AgChartOptions, AgPieSeriesOptions, AgStandaloneChartOptions } from 'ag-charts-types';

import { AgCharts } from '../../../api/agCharts';
import type { Chart } from '../../chart';
import type { AgChartProxy } from '../../chartProxy';
import { toggleSeriesLegendItem, withUndocumentedOptions } from '../../test/communitySeriesAccessors';
import { COMMUNITY_SERIES_FIXTURES } from '../../test/conformance/communitySeriesFixtures';
import { describeSeriesConformance } from '../../test/conformance/describeSeriesConformance';
import * as examples from '../../test/examples';
import { type MockPieCalloutLineItemStyler, newFreezableMock } from '../../test/freezableMock';
import { getLegendItemNodes } from '../../test/seriesAccessors';
import {
    IMAGE_SNAPSHOT_DEFAULTS,
    PATTERN_SNAPSHOT_DEFAULTS,
    type SceneFrameInvariant,
    type SceneGeometrySample,
    type SceneNodeExpectation,
    clickAction,
    compareImageSnapshot,
    createChart,
    createSceneGeometrySampler,
    deproxy,
    doubleClickAction,
    doubleTapAction,
    expectAnimatedEndpointsMatchStatic,
    expectMonotonic,
    expectProgresses,
    expectSceneTrajectory,
    expectWarningsCalls,
    looserSnapshotDefaults,
    prepareTestOptions,
    setupMockCanvas,
    setupMockConsole,
    spyOnAnimationFrames,
    spyOnAnimationManager,
    tapAction,
    waitForChartStability,
} from '../../test/utils';
import { DonutSeries } from './donutSeries';
import { PieSeries } from './pieSeries';
import { DATA_MARKET_SHARE } from './test/data';

function* iterPieSectors(myChart: Chart) {
    const pieSeries = classCast(deproxy(myChart).series[0], PieSeries);
    for (const nodeData of pieSeries.getNodeData() ?? []) {
        if (nodeData.angleValue < 1e-10) continue;

        const { x = 0, y = 0 } = nodeData.midPoint ?? {};
        yield Transformable.toCanvasPoint(pieSeries.contentGroup, x, y);
    }
}

function* iterLegendMarkerLabels(myChart: Chart) {
    for (const label of getLegendItemNodes(myChart)) {
        const { x, y } = Transformable.toCanvas(label).computeCenter();
        yield { x, y, text: String(label.label.text) };
    }
}

describe('PieSeries', () => {
    setupMockConsole();

    afterEach(() => {
        if (chart != null) {
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    const compare = async (customSnapshotIdentifier?: string, defaults = IMAGE_SNAPSHOT_DEFAULTS) => {
        await compareImageSnapshot(chart, ctx, {
            ...defaults,
            failureThreshold: 0,
            customSnapshotIdentifier,
        });
    };

    let chart: Chart;
    const ctx = setupMockCanvas();
    const options: AgStandaloneChartOptions = prepareTestOptions({});

    // The public animation data actions, each asserted over the whole trajectory (see the
    // animation-trajectory-tests rule).
    describe('animation -test page actions', () => {
        const frames = spyOnAnimationFrames();

        type MarketRow = { os: string; share: number };

        const pieOptions = (data: MarketRow[] = DATA_MARKET_SHARE): AgStandaloneChartOptions => ({
            data: [...data],
            series: [{ type: 'pie', angleKey: 'share', calloutLabelKey: 'os' }],
            legend: { enabled: true },
        });
        const donutOptions = (data: MarketRow[] = DATA_MARKET_SHARE): AgStandaloneChartOptions => ({
            data: [...data],
            series: [{ type: 'donut', angleKey: 'share', calloutLabelKey: 'os', innerRadiusRatio: 0.6 }],
            legend: { enabled: true },
        });
        // Prepared copies, for options handed to `update` or reused by the endpoint guards.
        const preparedPieOptions = (data?: MarketRow[]) => prepareTestOptions(pieOptions(data));
        const preparedDonutOptions = (data?: MarketRow[]) => prepareTestOptions(donutOptions(data));

        const dropLastTwo = (data: MarketRow[]) => data.slice(0, data.length - 2);
        const doubleIos = (data: MarketRow[]) => data.map((d) => (d.os === 'iOS' ? { ...d, share: d.share * 2 } : d));

        const sectorEntries = (sample: SceneGeometrySample) =>
            [...sample].filter(([key]) => /^series\[0\]\/sector\[/.test(key));
        const sectorCount = (sample: SceneGeometrySample) => sectorEntries(sample).length;
        // A sector's angular span across the frames where it is present and finite. No per-property
        // expectation can express a derived quantity, so its contracts are asserted manually.
        const spans = (trajectory: SceneGeometrySample[], key: string): number[] =>
            trajectory
                .map((f) => {
                    const s = f.get(key);
                    return s == null ? undefined : s.endAngle - s.startAngle;
                })
                .filter((v): v is number => v != null && Number.isFinite(v));
        const radii = (trajectory: SceneGeometrySample[], key: string): number[] =>
            trajectory.map((f) => f.get(key)?.outerRadius).filter((v): v is number => v != null && Number.isFinite(v));

        // Sorted by start angle, each sector ends exactly where the next begins — a collapsed
        // zero-span sector still satisfies this, so it holds through add/remove/update/legend.
        const sectorsContiguous: SceneFrameInvariant = {
            name: 'sectors tile the circle contiguously',
            check: (frame) => {
                const sorted = sectorEntries(frame)
                    .map(([, v]) => v)
                    .sort((a, b) => a.startAngle - b.startAngle);
                for (let i = 0; i < sorted.length - 1; i++) {
                    const gap = Math.abs(sorted[i].endAngle - sorted[i + 1].startAngle);
                    if (gap > 1e-3) return `gap ${gap.toFixed(4)} between contiguous sectors ${i} and ${i + 1}`;
                }
                return undefined;
            },
        };
        // On a full-circle transition the spans always sum to 2π: a shrinking sector is exactly offset
        // by growing neighbours on every frame (NOT true of the initial reveal, where the total grows).
        const spanClosesToCircle: SceneFrameInvariant = {
            name: 'sector spans sum to a full circle',
            check: (frame) => {
                const total = sectorEntries(frame).reduce((sum, [, v]) => sum + (v.endAngle - v.startAngle), 0);
                return Math.abs(total - Math.PI * 2) > 1e-2 ? `total span ${total.toFixed(3)} != 2π` : undefined;
            },
        };

        // The globs also match non-fading structural groups, which satisfy the spec vacuously;
        // expectCalloutsStartHidden supplies the anti-vacuity for the nodes that do fade.
        const calloutRefade: Record<string, SceneNodeExpectation> = {
            'series[0]/group[*]': { opacity: { during: 'trailing', expect: ['increases', 'bounded'] } },
            'series[0]/labels/text[*]': {
                opacity: { during: 'trailing', expect: ['increases', 'bounded'] },
                x: 'any',
                y: 'any',
            },
        };
        // Anti-vacuity for the re-fade specs above: every fading callout node must start at ~0
        // opacity. The persistent inner label (`labels/text[]`, empty key) never fades and is excluded.
        const expectCalloutsStartHidden = (trajectory: SceneGeometrySample[]) => {
            const faders = [...trajectory[0]].filter(
                ([key]) => /^series\[0\]\/group\[(#\d+)?\]$/.test(key) || /^series\[0\]\/labels\/text\[.+\]$/.test(key)
            );
            expect(faders.length, 'callout label nodes at frame 0').toBeGreaterThan(0);
            for (const [key, props] of faders) {
                expect(props.opacity, `${key} opacity at frame 0`).toBeLessThanOrEqual(0.01);
            }
        };

        // Callout labels snap to opacity 0 at frame 0, which trips captureUpdate's whole-scene start
        // anchor, so only the end anchor is kept. `setup` establishes an extra settled pre-state.
        const captureFrom = async (
            create: AgStandaloneChartOptions,
            action: (proxy: AgChartInstance) => void | Promise<void>,
            setup?: (proxy: AgChartInstance) => void | Promise<void>
        ) => {
            const proxy = await createChart(create);
            chart = deproxy(proxy);
            if (setup != null) {
                await frames.runToEnd(proxy);
                await setup(proxy);
            }
            return frames.captureSnap(proxy, createSceneGeometrySampler(proxy), () => action(proxy));
        };

        const toggleSector = (proxy: AgChartInstance, index: number, enabled: boolean) => {
            toggleSeriesLegendItem(proxy, enabled, index);
            deproxy(proxy).update(ChartUpdateType.FULL);
        };

        // Initial-load reveal: each sector sweeps its span from 0 to target while the radii hold; the
        // callouts and labels fade in as the sweep completes.
        it('standalone: initial load sweeps each sector span to a full circle', async () => {
            const proxy = await createChart(pieOptions());
            chart = deproxy(proxy);
            const sampleScene = createSceneGeometrySampler(proxy);
            const trajectory = await frames.captureAnimationFrames(proxy, sampleScene);
            await frames.runToEnd(proxy);
            const sectorKeys = sectorEntries(sampleScene()).map(([key]) => key);
            expect(sectorKeys).toHaveLength(6);

            expectSceneTrajectory(
                trajectory,
                {
                    // Every sector's endAngle sweeps during 'initial' and holds thereafter; startAngle is
                    // mixed (the anchor holds, the rest slide) so it is left to the span checks below.
                    'series[0]/sector[*]': {
                        startAngle: 'any',
                        endAngle: { during: 'initial', expect: ['progresses', 'bounded'] },
                    },
                    ...calloutRefade,
                },
                { frameInvariants: [sectorsContiguous] }
            );
            expectCalloutsStartHidden(trajectory);

            // Anti-vacuity: every span grows from ~0 to its target and the total closes to 2π.
            for (const key of sectorKeys) {
                const sectorSpans = spans(trajectory, key);
                expect(sectorSpans[0], `${key} span at frame 0`).toBeLessThanOrEqual(0.02);
                expectMonotonic(sectorSpans, 'increasing');
                expectProgresses(sectorSpans);
            }
            const totalSpan = trajectory.map((f) =>
                sectorEntries(f).reduce((sum, [, v]) => sum + (v.endAngle - v.startAngle), 0)
            );
            expect(totalSpan[0]).toBeLessThanOrEqual(0.05);
            expectMonotonic(totalSpan, 'increasing');
            expect(totalSpan.at(-1)).toBeCloseTo(Math.PI * 2, 1);
        });

        // "Remove Data" — the two smallest sectors collapse their span to zero and leave, while the
        // survivors grow to fill the vacated sweep and the pie's outer radius grows into the freed room.
        it('remove data: dropped sectors collapse while survivors grow to fill the circle', async () => {
            const { before, trajectory, after } = await captureFrom(pieOptions(), (proxy) =>
                proxy.update(preparedPieOptions(dropLastTwo(DATA_MARKET_SHARE)))
            );
            expect(sectorCount(before)).toBe(6);
            expect(sectorCount(after)).toBe(4);
            // Named explicitly rather than left to the `sector[*]` wildcard, whose 'increases' check
            // would pass vacuously if a removed sector's radius sat constant while its span collapsed.
            const removedRadius: SceneNodeExpectation = {
                startAngle: 'any',
                endAngle: 'any',
                outerRadius: { during: 'update', expect: ['increases', 'progresses', 'bounded'] },
            };
            expectSceneTrajectory(
                trajectory,
                {
                    'series[0]/sector[2.6]': removedRadius,
                    'series[0]/sector[1.9]': removedRadius,
                    'series[0]/sector[*]': {
                        startAngle: 'any',
                        endAngle: 'any',
                        outerRadius: { during: 'update', expect: ['increases', 'bounded'] },
                    },
                    ...calloutRefade,
                },
                { frameInvariants: [sectorsContiguous, spanClosesToCircle] }
            );
            expectCalloutsStartHidden(trajectory);

            for (const key of ['series[0]/sector[2.6]', 'series[0]/sector[1.9]']) {
                const removed = spans(trajectory, key);
                expect(removed[0], `${key} span at frame 0`).toBeGreaterThan(0.1);
                expectMonotonic(removed, 'decreasing');
                expect(removed.at(-1), `${key} final span`).toBeLessThanOrEqual(0.02);
            }
            const android = spans(trajectory, 'series[0]/sector[56.9]');
            expectMonotonic(android, 'increasing');
            expect(android.at(-1)! - android[0], 'Android span growth').toBeGreaterThan(0.1);
        });

        it('remove data: dropped sectors keep their fill while they collapse', async () => {
            const proxy = await createChart(pieOptions());
            chart = deproxy(proxy);
            await frames.runToEnd(proxy);

            const fillsByIndex = () => {
                const fills = new Map<number, unknown>();
                for (const node of chart.series[0].contentGroup.descendants()) {
                    if (!(node instanceof Sector) || node.datum == null) {
                        continue;
                    }
                    const { fill } = node;
                    fills.set(
                        (node.datum as { datumIndex: number }).datumIndex,
                        typeof fill === 'string' ? Color.fromString(fill).toHexString() : fill
                    );
                }
                return fills;
            };
            const settledFills = fillsByIndex();
            expect(settledFills.size).toBe(6);

            await proxy.update(preparedPieOptions(dropLastTwo(DATA_MARKET_SHARE)));
            const trajectory = await frames.captureAnimationFrames(proxy, fillsByIndex);

            const collapsing = trajectory.filter((fills) => fills.size === 6);
            expect(collapsing.length, 'frames with the dropped sectors present').toBeGreaterThan(0);
            expect(settledFills.get(4)).toBeDefined();
            for (const fills of collapsing) {
                expect(fills.get(4)).toBe(settledFills.get(4));
                expect(fills.get(5)).toBe(settledFills.get(5));
            }
        });

        // "Add Data" — the two restored sectors grow their span from zero while the survivors shrink to
        // make room and the outer radius contracts as the extra callout labels reclaim their space.
        it('add data: new sectors grow from zero while survivors shrink to make room', async () => {
            const { before, trajectory, after } = await captureFrom(
                pieOptions(dropLastTwo(DATA_MARKET_SHARE)),
                (proxy) => proxy.update(preparedPieOptions())
            );
            expect(sectorCount(before)).toBe(4);
            expect(sectorCount(after)).toBe(6);
            // Named explicitly rather than left to the `sector[*]` wildcard, whose 'decreases' check
            // would pass vacuously if an added sector snapped straight to its target radius.
            const addedRadius: SceneNodeExpectation = {
                startAngle: 'any',
                endAngle: 'any',
                outerRadius: { during: 'update', expect: ['decreases', 'progresses', 'bounded'] },
            };
            expectSceneTrajectory(
                trajectory,
                {
                    'series[0]/sector[2.6]': addedRadius,
                    'series[0]/sector[1.9]': addedRadius,
                    'series[0]/sector[*]': {
                        startAngle: 'any',
                        endAngle: 'any',
                        outerRadius: { during: 'update', expect: ['decreases', 'bounded'] },
                    },
                    ...calloutRefade,
                },
                { frameInvariants: [sectorsContiguous, spanClosesToCircle] }
            );
            expectCalloutsStartHidden(trajectory);

            for (const key of ['series[0]/sector[2.6]', 'series[0]/sector[1.9]']) {
                const added = spans(trajectory, key);
                expect(added[0], `${key} span at frame 0`).toBeLessThanOrEqual(0.02);
                expectMonotonic(added, 'increasing');
                expectProgresses(added);
            }
            const android = spans(trajectory, 'series[0]/sector[56.9]');
            expectMonotonic(android, 'decreasing');
            expect(android[0] - android.at(-1)!, 'Android span shrink').toBeGreaterThan(0.1);
        });

        // The trajectory spec proves the shared boundary MOVES and WHEN; direction comes from the span
        // checks below, since per-frame angle steps sit under monotonicTol.
        it('update data: doubling iOS grows its sector while the rest shrink proportionally', async () => {
            const { trajectory } = await captureFrom(pieOptions(), (proxy) =>
                proxy.update(preparedPieOptions(doubleIos(DATA_MARKET_SHARE)))
            );
            expectSceneTrajectory(
                trajectory,
                {
                    // The iOS/Android boundary is the one angle that moves a whole radian; Android's
                    // startAngle is the fixed 12 o'clock anchor that must never move.
                    'series[0]/sector[22.5]': {
                        startAngle: { during: 'update', expect: ['progresses', 'bounded'] },
                        endAngle: 'any',
                        outerRadius: { during: 'update', expect: ['progresses', 'bounded'] },
                    },
                    'series[0]/sector[56.9]': {
                        startAngle: 'constant',
                        endAngle: { during: 'update', expect: ['progresses', 'bounded'] },
                        outerRadius: { during: 'update', expect: ['progresses', 'bounded'] },
                    },
                    'series[0]/sector[*]': {
                        startAngle: 'any',
                        endAngle: 'any',
                        outerRadius: { during: 'update', expect: ['progresses', 'bounded'] },
                    },
                    ...calloutRefade,
                },
                { frameInvariants: [sectorsContiguous, spanClosesToCircle] }
            );
            expectCalloutsStartHidden(trajectory);

            const ios = spans(trajectory, 'series[0]/sector[22.5]');
            expectMonotonic(ios, 'increasing');
            expectProgresses(ios);
            expect(ios.at(-1)! - ios[0], 'iOS span growth').toBeGreaterThan(0.5);
            const android = spans(trajectory, 'series[0]/sector[56.9]');
            expectMonotonic(android, 'decreasing');
            expect(android[0] - android.at(-1)!, 'Android span shrink').toBeGreaterThan(0.3);
        });

        // "Legend toggle off" — hiding Android collapses its sector span to zero (its startAngle anchor
        // holds while its endAngle sweeps back to it) as the survivors grow to reclaim the whole circle.
        it('legend hide: the toggled-off sector collapses while survivors grow to fill the circle', async () => {
            const { trajectory } = await captureFrom(pieOptions(), (proxy) => toggleSector(proxy, 0, false));
            expectSceneTrajectory(
                trajectory,
                {
                    'series[0]/sector[56.9]': {
                        startAngle: 'constant',
                        endAngle: { during: 'update', expect: ['progresses', 'bounded'] },
                        outerRadius: { during: 'update', expect: ['increases', 'progresses', 'bounded'] },
                    },
                    'series[0]/sector[*]': {
                        startAngle: 'any',
                        endAngle: 'any',
                        outerRadius: { during: 'update', expect: ['increases', 'bounded'] },
                    },
                    ...calloutRefade,
                },
                { frameInvariants: [sectorsContiguous, spanClosesToCircle] }
            );
            expectCalloutsStartHidden(trajectory);

            const android = spans(trajectory, 'series[0]/sector[56.9]');
            expect(android[0], 'Android span before hide').toBeGreaterThan(3);
            expectMonotonic(android, 'decreasing');
            expect(android.at(-1), 'Android final span').toBeLessThanOrEqual(0.02);
            const ios = spans(trajectory, 'series[0]/sector[22.5]');
            expectMonotonic(ios, 'increasing');
            expect(ios.at(-1)! - ios[0], 'iOS span growth').toBeGreaterThan(0.5);
            // The freed callout-label room must actually grow the outer radius, not sit constant while
            // only the spans reflow (a wildcard 'increases' passes vacuously on a held radius).
            const outerRadius = radii(trajectory, 'series[0]/sector[56.9]');
            expect(outerRadius.at(-1)! - outerRadius[0], 'outer radius growth on hide').toBeGreaterThan(5);
        });

        // "Legend toggle on" — the reverse: re-showing a hidden Android grows its span back from zero
        // while the survivors shrink to make room. Starts from a settled hidden pre-state via `setup`.
        it('legend show: the re-shown sector grows from zero while survivors shrink', async () => {
            const { trajectory } = await captureFrom(
                pieOptions(),
                (proxy) => toggleSector(proxy, 0, true),
                (proxy) => toggleSector(proxy, 0, false)
            );
            expectSceneTrajectory(
                trajectory,
                {
                    'series[0]/sector[56.9]': {
                        startAngle: 'constant',
                        endAngle: { during: 'update', expect: ['progresses', 'bounded'] },
                        outerRadius: { during: 'update', expect: ['decreases', 'progresses', 'bounded'] },
                    },
                    'series[0]/sector[*]': {
                        startAngle: 'any',
                        endAngle: 'any',
                        outerRadius: { during: 'update', expect: ['decreases', 'bounded'] },
                    },
                    ...calloutRefade,
                },
                { frameInvariants: [sectorsContiguous, spanClosesToCircle] }
            );
            expectCalloutsStartHidden(trajectory);

            const android = spans(trajectory, 'series[0]/sector[56.9]');
            expect(android[0], 'Android span while hidden').toBeLessThanOrEqual(0.02);
            expectMonotonic(android, 'increasing');
            expect(android.at(-1), 'Android final span').toBeGreaterThan(3);
            // The reclaimed callout-label room must actually shrink the outer radius back down.
            const outerRadius = radii(trajectory, 'series[0]/sector[56.9]');
            expect(outerRadius[0] - outerRadius.at(-1)!, 'outer radius shrink on show').toBeGreaterThan(5);
        });

        // Donut initial load: identical span sweep to the pie, but with a persistent cutout — the inner
        // and outer radii hold at their donut values throughout, so only the angular span animates.
        it('donut: initial load sweeps spans while the cutout radii hold', async () => {
            const proxy = await createChart(donutOptions());
            chart = deproxy(proxy);
            const sampleScene = createSceneGeometrySampler(proxy);
            const trajectory = await frames.captureAnimationFrames(proxy, sampleScene);
            await frames.runToEnd(proxy);
            const sectorKeys = sectorEntries(sampleScene()).map(([key]) => key);
            expect(sectorKeys).toHaveLength(6);

            expectSceneTrajectory(
                trajectory,
                {
                    'series[0]/sector[*]': {
                        startAngle: 'any',
                        endAngle: { during: 'initial', expect: ['progresses', 'bounded'] },
                    },
                    ...calloutRefade,
                },
                { frameInvariants: [sectorsContiguous] }
            );
            expectCalloutsStartHidden(trajectory);

            // The cutout is real and holds: inner radius stays well above zero on every frame.
            for (const frame of trajectory) {
                for (const [key, props] of sectorEntries(frame)) {
                    expect(props.innerRadius, `${key} innerRadius`).toBeGreaterThan(50);
                }
            }
            for (const key of sectorKeys) {
                const sectorSpans = spans(trajectory, key);
                expect(sectorSpans[0], `${key} span at frame 0`).toBeLessThanOrEqual(0.02);
                expectMonotonic(sectorSpans, 'increasing');
                expectProgresses(sectorSpans);
            }
        });

        // Donut data update: the spans reshape exactly as the pie's, and the cutout survives — the inner
        // and outer radii tween by a small margin (progresses/bounded) without ever collapsing the hole.
        it('donut: updating data reshapes spans while the cutout survives', async () => {
            const { trajectory } = await captureFrom(donutOptions(), (proxy) =>
                proxy.update(preparedDonutOptions(doubleIos(DATA_MARKET_SHARE)))
            );
            const cutoutTweens: SceneNodeExpectation = {
                innerRadius: { during: 'update', expect: ['progresses', 'bounded'] },
                outerRadius: { during: 'update', expect: ['progresses', 'bounded'] },
            };
            expectSceneTrajectory(
                trajectory,
                {
                    'series[0]/sector[22.5]': {
                        startAngle: { during: 'update', expect: ['progresses', 'bounded'] },
                        endAngle: 'any',
                        ...cutoutTweens,
                    },
                    'series[0]/sector[56.9]': {
                        startAngle: 'constant',
                        endAngle: { during: 'update', expect: ['progresses', 'bounded'] },
                        ...cutoutTweens,
                    },
                    'series[0]/sector[*]': { startAngle: 'any', endAngle: 'any', ...cutoutTweens },
                    // The donut's inner-circle marker resizes by a couple of pixels with the cutout.
                    'series[0]/background/marker[*]': 'any',
                    ...calloutRefade,
                },
                { frameInvariants: [sectorsContiguous, spanClosesToCircle] }
            );
            expectCalloutsStartHidden(trajectory);

            for (const frame of trajectory) {
                for (const [key, props] of sectorEntries(frame)) {
                    expect(props.innerRadius, `${key} innerRadius`).toBeGreaterThan(50);
                }
            }
            const ios = spans(trajectory, 'series[0]/sector[22.5]');
            expectMonotonic(ios, 'increasing');
            expectProgresses(ios);
            expect(ios.at(-1)! - ios[0], 'iOS span growth').toBeGreaterThan(0.5);
        });

        // Endpoint sanity guards: the animated route must settle at exactly the pixels a snapped
        // (skipAnimations) render of the same options produces, in both directions.
        // Bespoke: the prepared options are reused for the static render.
        it('sanity: update-data endpoints match static renders', async () => {
            const before = preparedPieOptions();
            const proxy = AgCharts.create(before);
            chart = deproxy(proxy);
            await expectAnimatedEndpointsMatchStatic(frames, () => ctx.snapshot(), proxy, before, {
                ...before,
                data: doubleIos(DATA_MARKET_SHARE),
            });
        });

        it('sanity: remove-data endpoints match static renders', async () => {
            const before = preparedPieOptions();
            const proxy = AgCharts.create(before);
            chart = deproxy(proxy);
            await expectAnimatedEndpointsMatchStatic(frames, () => ctx.snapshot(), proxy, before, {
                ...before,
                data: dropLastTwo(DATA_MARKET_SHARE),
            });
        });

        it('sanity: add-data endpoints match static renders', async () => {
            const before = preparedPieOptions(dropLastTwo(DATA_MARKET_SHARE));
            const proxy = AgCharts.create(before);
            chart = deproxy(proxy);
            await expectAnimatedEndpointsMatchStatic(frames, () => ctx.snapshot(), proxy, before, {
                ...before,
                data: [...DATA_MARKET_SHARE],
            });
        });
    });

    describe('#create', () => {
        test('zerosum pie', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [{ value: 0 }, { value: 0 }],
                    series: [{ type: 'pie', angleKey: 'value' }],
                })
            );
            await compare();
        });

        test('normalises bigint angle data without error (AG-16608)', async () => {
            // The angle normalise post-processor maps the domain span with Number factors, so a bigint
            // angleKey column must still render identically to the same values as numbers.
            const numberData = [
                { label: 'A', value: 4159000 },
                { label: 'B', value: 97000 },
                { label: 'C', value: 456000 },
                { label: 'D', value: 1215000 },
            ];
            const makeSeries = (data: object[]): AgPieSeriesOptions[] => [
                { type: 'pie', data, angleKey: 'value', calloutLabelKey: 'label', sectorLabelKey: 'value' },
            ];

            chart = deproxy(await createChart({ ...options, series: makeSeries(numberData) }));
            const numberImage = ctx.snapshot();
            chart.destroy();

            // Without the fix the post-processor throws and the chart logs a console.error 'update error'
            // (a stale canvas would let an image comparison alone pass spuriously, so assert that too).
            const errorSpy = vi.spyOn(console, 'error');
            const bigintData = numberData.map((d) => ({ ...d, value: BigInt(d.value) }));
            chart = deproxy(await createChart({ ...options, series: makeSeries(bigintData) }));
            const bigintImage = ctx.snapshot();

            expect(errorSpy).not.toHaveBeenCalled();
            expect(bigintImage).toMatchImage(numberImage);
            errorSpy.mockRestore();
        });
    });

    describe('#validation', () => {
        test('missing data warning', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [{ cat: '1' }, { cat: '2' }, { fox: 'L' }, { cat: '4', dog: 10 }, { cat: '5', dog: 20 }],
                    series: [{ type: 'pie', calloutLabelKey: 'cat', angleKey: 'dog', sectorLabelKey: 'fox' }],
                })
            );

            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - invalid value of type [undefined] for [PieSeries-1 / calloutLabelKey] ignored:",
    "[undefined]",
  ],
  [
    "AG Charts - no value was found for the key 'dog' on 3 data elements",
  ],
  [
    "AG Charts - no value was found for the key 'cat' on 1 data element",
  ],
  [
    "AG Charts - no value was found for the key 'fox' on 4 data elements",
  ],
]
`);
        });

        test('null callout label key warning', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { label: 'A', value: 10 },
                        { label: null, value: 20 },
                        { label: 'B', value: 15 },
                    ],
                    series: [{ type: 'pie', angleKey: 'value', calloutLabelKey: 'label' }],
                })
            );

            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - invalid value of type [object] for [PieSeries-1 / calloutLabelKey] ignored:",
    "[null]",
  ],
  [
    "AG Charts - invalid value of type [object] for [PieSeries-1 / calloutLabelValue] ignored:",
    "[null]",
  ],
]
`);
        });
    });

    describe('cross lines', () => {
        it('ignores cross-line listeners, which pie charts do not support', async () => {
            chart = deproxy(
                // @ts-expect-error pie and donut chart options do not declare cross-line listeners
                await createChart({
                    ...options,
                    data: [{ cat: 'a', dog: 10 }],
                    series: [{ type: 'pie', calloutLabelKey: 'cat', angleKey: 'dog' }],
                    listeners: { crossLineClick: () => {} },
                })
            );

            expectWarningsCalls().toMatchInlineSnapshot(`
              [
                [
                  "AG Charts - Option \`listeners.crossLineClick\` is not supported by \`pie\` series, ignoring.",
                ],
              ]
            `);
        });
    });

    describe('layout', () => {
        it('centres the circle on a fractional series area without rounding', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    padding: { top: 20.5, left: 20.5 },
                    legend: { enabled: false },
                    data: [{ dog: 10 }],
                    series: [{ type: 'donut', angleKey: 'dog' }],
                })
            );

            const { seriesRect, seriesRoot } = chart;
            const donut = classCast(chart.series[0], DonutSeries);
            expect(seriesRect?.y).toBe(20.5);
            expect(seriesRoot.translationX + donut.centerX).toBe(seriesRect!.x + seriesRect!.width / 2);
            expect(seriesRoot.translationY + donut.centerY).toBe(seriesRect!.y + seriesRect!.height / 2);
        });
    });

    describe('tooltip mode', () => {
        it.each([1, 2, 3])('defaults both modes to single for %i donut series', async (count) => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [{ cat: 'a', dog: 10 }],
                    series: Array.from({ length: count }, () => ({
                        type: 'donut' as const,
                        calloutLabelKey: 'cat',
                        angleKey: 'dog',
                    })),
                })
            );

            const { processedOptions } = chart.chartOptions;
            expect(processedOptions.tooltip?.mode).toBe('single');
            expect(processedOptions.highlight?.mode).toBe('single');
        });
    });

    describe('null category key', () => {
        it('should reject null category key with warning', async () => {
            const opts: AgChartOptions = examples.PIE_NULL_ANGLE_KEY_EXAMPLE;

            chart = deproxy(await createChart(opts));

            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - invalid value of type [object] for [PieSeries-1 / calloutLabelKey] ignored:",
    "[null]",
  ],
  [
    "AG Charts - invalid value of type [object] for [PieSeries-1 / calloutLabelValue] ignored:",
    "[null]",
  ],
]
`);
            await compare();
        });

        it('should accept null category key when allowNullKeys is true', async () => {
            const opts: AgChartOptions = examples.PIE_NULL_CATEGORY_KEY_ALLOWED_EXAMPLE;

            chart = deproxy(await createChart(opts));

            expectWarningsCalls().toMatchInlineSnapshot(`[]`);
            await compare();
        });

        it('should reject undefined category key with warning', async () => {
            const opts: AgChartOptions = examples.PIE_UNDEFINED_CATEGORY_KEY_EXAMPLE;

            chart = deproxy(await createChart(opts));

            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - invalid value of type [undefined] for [PieSeries-1 / calloutLabelKey] ignored:",
    "[undefined]",
  ],
  [
    "AG Charts - invalid value of type [undefined] for [PieSeries-1 / calloutLabelValue] ignored:",
    "[undefined]",
  ],
]
`);
            await compare();
        });

        it('should accept undefined category key when allowNullKeys is true', async () => {
            const opts: AgChartOptions = examples.PIE_UNDEFINED_CATEGORY_KEY_ALLOWED_EXAMPLE;

            chart = deproxy(await createChart(opts));

            expectWarningsCalls().toMatchInlineSnapshot(`[]`);
            await compare();
        });

        it('should treat null and undefined as distinct categories when allowNullKeys is true', async () => {
            const opts: AgChartOptions = examples.PIE_NULL_AND_UNDEFINED_KEYS_EXAMPLE;

            chart = deproxy(await createChart(opts));

            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - legend item '' has multiple fill colours, this may cause unexpected behaviour.",
  ],
]
`);
            await compare();
        });

        it('should call calloutLabel formatter with null value when allowNullKeys is true', async () => {
            const calloutLabelFormatter = vi.fn((params: any) =>
                params.value === null ? 'Unknown' : String(params.value)
            );
            const opts: AgChartOptions = {
                data: [
                    { asset: null, amount: 60000 },
                    { asset: 'Bonds', amount: 40000 },
                ],
                series: [
                    withUndocumentedOptions<AgPieSeriesOptions>(
                        {
                            type: 'pie',
                            angleKey: 'amount',
                            calloutLabelKey: 'asset',
                            calloutLabel: { formatter: calloutLabelFormatter },
                        },
                        { allowNullKeys: true }
                    ),
                ],
            };

            chart = deproxy(await createChart(opts));

            expect(calloutLabelFormatter).toHaveBeenCalled();
            const callWithNull = calloutLabelFormatter.mock.calls.find((c: any[]) => c[0]?.value === null);
            expect(callWithNull).toBeDefined();
        });

        it('should render formatted callout label for null category when allowNullKeys is true', async () => {
            const opts: AgChartOptions = {
                data: [
                    { asset: null, amount: 60000 },
                    { asset: 'Bonds', amount: 40000 },
                ],
                series: [
                    withUndocumentedOptions<AgPieSeriesOptions>(
                        {
                            type: 'pie',
                            angleKey: 'amount',
                            calloutLabelKey: 'asset',
                            calloutLabel: {
                                formatter: (params: any) => (params.value === null ? 'Unknown' : String(params.value)),
                            },
                        },
                        { allowNullKeys: true }
                    ),
                ],
            };

            chart = deproxy(await createChart(opts));

            await compare();
        });
    });

    describe('duplicate labels', () => {
        it('retains both callout and sector labels when two sectors share a label value', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { label: 'Android', value: 56.9, value2: 'duplicate' },
                        { label: 'iOS', value: 56.9, value2: 'duplicate' },
                    ],
                    series: [
                        {
                            type: 'pie',
                            angleKey: 'value',
                            calloutLabelKey: 'value2',
                            sectorLabelKey: 'value2',
                            sectorLabel: { color: 'white', fontWeight: 'bold' },
                        },
                    ],
                })
            );

            const pieSeries = classCast(deproxy(chart).series[0], PieSeries);
            const labels = (pieSeries.getNodeData() ?? []).map((datum) => ({
                callout: datum.calloutLabel?.text,
                sector: datum.sectorLabel?.text,
            }));
            expect(labels).toEqual([
                { callout: 'duplicate', sector: 'duplicate' },
                { callout: 'duplicate', sector: 'duplicate' },
            ]);

            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - legend item 'duplicate' has multiple fill colours, this may cause unexpected behaviour.",
  ],
]
`);
            await compare();
        });
    });

    describe('pattern fill', () => {
        it('should render pie series with default pattern fills', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { cat: 1, fox: 20, dog: 37 },
                        { cat: 3, fox: 10, dog: 32 },
                        { cat: 7, fox: 15, dog: 35 },
                        { cat: 8, fox: 20, dog: 31 },
                        { cat: 3, fox: 11, dog: 30 },
                    ],
                    series: [
                        {
                            type: 'pie',
                            radiusKey: 'dog',
                            angleKey: 'fox',
                            sectorLabelKey: 'fox',
                            fills: [{ type: 'pattern' }, { type: 'pattern' }, { type: 'pattern' }, { type: 'pattern' }],
                        },
                    ],
                })
            );
            await compare(undefined, PATTERN_SNAPSHOT_DEFAULTS);
        });

        it('should render pie series with pattern fills', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { cat: 1, fox: 20, dog: 37 },
                        { cat: 3, fox: 10, dog: 32 },
                        { cat: 7, fox: 15, dog: 35 },
                        { cat: 8, fox: 20, dog: 31 },
                        { cat: 3, fox: 11, dog: 30 },
                    ],
                    series: [
                        {
                            type: 'pie',
                            radiusKey: 'dog',
                            angleKey: 'fox',
                            sectorLabelKey: 'fox',
                            fills: [
                                {
                                    type: 'pattern',
                                    pattern: 'hearts',
                                    fill: 'red',
                                    stroke: 'red',
                                    backgroundFill: 'cyan',
                                    backgroundFillOpacity: 0.6,
                                    fillOpacity: 1,
                                    strokeWidth: 1,
                                    width: 60,
                                    height: 60,
                                },
                                {
                                    type: 'pattern',
                                    pattern: 'stars',
                                    fill: 'cyan',
                                    stroke: 'blue',
                                    backgroundFill: 'yellow',
                                    backgroundFillOpacity: 0.6,
                                    fillOpacity: 1,
                                    strokeWidth: 1,
                                    width: 20,
                                    height: 20,
                                },
                                {
                                    type: 'pattern',
                                    pattern: 'circles',
                                    fill: 'cyan',
                                    stroke: 'blue',
                                    backgroundFill: 'yellow',
                                    backgroundFillOpacity: 0.6,
                                    fillOpacity: 1,
                                    strokeWidth: 2,
                                    width: 50,
                                    height: 50,
                                },
                                {
                                    type: 'pattern',
                                    fill: 'cyan',
                                    stroke: 'blue',
                                    backgroundFill: 'yellow',
                                    backgroundFillOpacity: 0.6,
                                    fillOpacity: 1,
                                    strokeWidth: 2,
                                    path: 'M 0 17.83 V 0 h 17.83 a 3 3 0 0 1 -5.66 2 H 5.9 A 5 5 0 0 1 2 5.9 v 6.27 a 3 3 0 0 1 -2 5.66 Z m 0 18.34 a 3 3 0 0 1 2 5.66 v 6.27 A 5 5 0 0 1 5.9 52 h 6.27 a 3 3 0 0 1 5.66 0 H 0 V 36.17 Z M 36.17 52 a 3 3 0 0 1 5.66 0 h 6.27 a 5 5 0 0 1 3.9 -3.9 v -6.27 a 3 3 0 0 1 0 -5.66 V 52 H 36.17 Z M 0 31.93 v -9.78 a 5 5 0 0 1 3.8 0.72 l 4.43 -4.43 a 3 3 0 1 1 1.42 1.41 L 5.2 24.28 a 5 5 0 0 1 0 5.52 l 4.44 4.43 a 3 3 0 1 1 -1.42 1.42 L 3.8 31.2 a 5 5 0 0 1 -3.8 0.72 Z m 52 -14.1 a 3 3 0 0 1 0 -5.66 V 5.9 A 5 5 0 0 1 48.1 2 h -6.27 a 3 3 0 0 1 -5.66 -2 H 52 v 17.83 Z m 0 14.1 a 4.97 4.97 0 0 1 -1.72 -0.72 l -4.43 4.44 a 3 3 0 1 1 -1.41 -1.42 l 4.43 -4.43 a 5 5 0 0 1 0 -5.52 l -4.43 -4.43 a 3 3 0 1 1 1.41 -1.41 l 4.43 4.43 c 0.53 -0.35 1.12 -0.6 1.72 -0.72 v 9.78 Z M 22.15 0 h 9.78 a 5 5 0 0 1 -0.72 3.8 l 4.44 4.43 a 3 3 0 1 1 -1.42 1.42 L 29.8 5.2 a 5 5 0 0 1 -5.52 0 l -4.43 4.44 a 3 3 0 1 1 -1.41 -1.42 l 4.43 -4.43 a 5 5 0 0 1 -0.72 -3.8 Z m 0 52 c 0.13 -0.6 0.37 -1.19 0.72 -1.72 l -4.43 -4.43 a 3 3 0 1 1 1.41 -1.41 l 4.43 4.43 a 5 5 0 0 1 5.52 0 l 4.43 -4.43 a 3 3 0 1 1 1.42 1.41 l -4.44 4.43 c 0.36 0.53 0.6 1.12 0.72 1.72 h -9.78 Z m 9.75 -24 a 5 5 0 0 1 -3.9 3.9 v 6.27 a 3 3 0 1 1 -2 0 V 31.9 a 5 5 0 0 1 -3.9 -3.9 h -6.27 a 3 3 0 1 1 0 -2 h 6.27 a 5 5 0 0 1 3.9 -3.9 v -6.27 a 3 3 0 1 1 2 0 v 6.27 a 5 5 0 0 1 3.9 3.9 h 6.27 a 3 3 0 1 1 0 2 H 31.9 Z',
                                    width: 50,
                                    height: 50,
                                },
                                {
                                    type: 'pattern',
                                    pattern: 'crosses',
                                    fill: 'orange',
                                    stroke: 'red',
                                    backgroundFill: 'cyan',
                                    backgroundFillOpacity: 0.6,
                                    fillOpacity: 1,
                                    strokeWidth: 1,
                                    padding: 5,
                                    width: 40,
                                    height: 40,
                                },
                            ],
                        } as AgPieSeriesOptions,
                    ],
                })
            );
            await compare(undefined, looserSnapshotDefaults(0.08));
        });
    });

    describe('gradient fill', () => {
        it('should render pie series with a default radial gradient fill', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { cat: 1, fox: 20, dog: 37 },
                        { cat: 3, fox: 10, dog: 32 },
                        { cat: 7, fox: 15, dog: 35 },
                        { cat: 8, fox: 17, dog: 36 },
                    ],
                    series: [
                        {
                            type: 'pie',
                            radiusKey: 'dog',
                            angleKey: 'fox',
                            sectorLabelKey: 'fox',
                            fills: [
                                {
                                    type: 'gradient',
                                },
                            ],
                        },
                    ],
                })
            );
            await compare();
        });

        it('should render pie series with a radial gradient fill', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { cat: 1, fox: 20, dog: 37 },
                        { cat: 3, fox: 10, dog: 32 },
                        { cat: 7, fox: 15, dog: 35 },
                        { cat: 8, fox: 17, dog: 36 },
                    ],
                    series: [
                        {
                            type: 'pie',
                            radiusKey: 'dog',
                            angleKey: 'fox',
                            sectorLabelKey: 'fox',
                            fills: [
                                {
                                    type: 'gradient',
                                    colorStops: [
                                        {
                                            color: 'green',
                                        },
                                        {
                                            color: 'white',
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                })
            );
            await compare();
        });

        it('should render pie series with a mix of radial gradient and string fills', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { cat: 1, fox: 20, dog: 37 },
                        { cat: 3, fox: 10, dog: 32 },
                        { cat: 7, fox: 15, dog: 35 },
                        { cat: 8, fox: 17, dog: 36 },
                    ],
                    series: [
                        {
                            type: 'pie',
                            radiusKey: 'dog',
                            angleKey: 'fox',
                            sectorLabelKey: 'fox',
                            fills: [
                                {
                                    type: 'gradient',
                                    colorStops: [
                                        {
                                            color: 'green',
                                        },
                                        {
                                            color: 'white',
                                        },
                                    ],
                                },
                                'blue',
                            ],
                        },
                    ],
                })
            );
            await compare();
        });

        it('should render pie series with an item bound linear gradient fill', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { cat: 1, fox: 20, dog: 37 },
                        { cat: 3, fox: 10, dog: 32 },
                        { cat: 7, fox: 15, dog: 35 },
                        { cat: 8, fox: 17, dog: 36 },
                    ],
                    series: [
                        {
                            type: 'pie',
                            radiusKey: 'dog',
                            angleKey: 'fox',
                            sectorLabelKey: 'fox',
                            fills: [
                                {
                                    type: 'gradient',
                                    /* @ts-expect-error internal option */
                                    gradient: 'linear',
                                    bounds: 'item',
                                    colorStops: [
                                        {
                                            color: 'green',
                                        },
                                        {
                                            color: 'white',
                                        },
                                    ],
                                },
                            ],
                        } as AgPieSeriesOptions,
                    ],
                })
            );
            await compare();
        });

        it('should render pie series with a series bound linear gradient fill', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { cat: 1, fox: 20, dog: 37 },
                        { cat: 3, fox: 10, dog: 32 },
                        { cat: 7, fox: 15, dog: 35 },
                        { cat: 8, fox: 17, dog: 36 },
                    ],
                    series: [
                        {
                            type: 'pie',
                            radiusKey: 'dog',
                            angleKey: 'fox',
                            sectorLabelKey: 'fox',
                            fills: [
                                {
                                    type: 'gradient',
                                    /* @ts-expect-error internal option */
                                    gradient: 'linear',
                                    bounds: 'series',
                                    colorStops: [
                                        {
                                            color: 'green',
                                        },
                                        {
                                            color: 'white',
                                        },
                                    ],
                                },
                            ],
                        } as AgPieSeriesOptions,
                    ],
                })
            );
            await compare();
        });

        it('should render pie series with a series bound radial gradient fill', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { cat: 1, fox: 20, dog: 37 },
                        { cat: 3, fox: 10, dog: 32 },
                        { cat: 7, fox: 15, dog: 35 },
                        { cat: 8, fox: 17, dog: 36 },
                    ],
                    series: [
                        {
                            type: 'pie',
                            angleKey: 'fox',
                            radiusKey: 'cat',
                            sectorLabelKey: 'fox',
                            fills: [
                                {
                                    type: 'gradient',
                                    /* @ts-expect-error internal option */
                                    gradient: 'radial',
                                    bounds: 'series',
                                    colorStops: [
                                        {
                                            color: 'green',
                                        },
                                        {
                                            color: 'white',
                                        },
                                    ],
                                },
                            ],
                        } as AgPieSeriesOptions,
                    ],
                })
            );
            await compare();
        });

        it('should render pie series with an item bound radial gradient fill', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { cat: 1, fox: 20, dog: 37 },
                        { cat: 3, fox: 10, dog: 32 },
                        { cat: 7, fox: 15, dog: 35 },
                        { cat: 8, fox: 17, dog: 36 },
                    ],
                    series: [
                        {
                            type: 'pie',
                            angleKey: 'fox',
                            radiusKey: 'cat',
                            sectorLabelKey: 'fox',
                            fills: [
                                {
                                    type: 'gradient',
                                    /* @ts-expect-error internal option */
                                    gradient: 'radial',
                                    bounds: 'item',
                                    colorStops: [
                                        {
                                            color: 'green',
                                        },
                                        {
                                            color: 'white',
                                        },
                                    ],
                                },
                            ],
                        } as AgPieSeriesOptions,
                    ],
                })
            );
            await compare();
        });
    });

    describe('itemStyler', () => {
        it('complex fills', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { cat: 1, fox: 20, dog: 37 },
                        { cat: 3, fox: 10, dog: 32 },
                        { cat: 7, fox: 15, dog: 35 },
                        { cat: 8, fox: 17, dog: 36 },
                    ],
                    series: [
                        {
                            type: 'pie',
                            radiusKey: 'dog',
                            angleKey: 'fox',
                            sectorLabelKey: 'fox',
                            itemStyler: (params) => {
                                if (params.datum.fox === 20) return { fill: { type: 'gradient' } };
                                if (params.datum.fox === 10) return { fill: { type: 'pattern' } };
                                if (params.datum.fox === 15) return { fill: { type: 'pattern', pattern: 'squares' } };
                                if (params.datum.fox === 17) {
                                    return {
                                        fill: { type: 'gradient', colorStops: [{ color: 'red' }, { color: 'blue' }] },
                                    };
                                }
                            },
                        },
                    ],
                })
            );
            await compare();
        });

        it('complex fills over default fill', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { cat: 1, fox: 20, dog: 37 },
                        { cat: 3, fox: 10, dog: 32 },
                        { cat: 7, fox: 15, dog: 35 },
                        { cat: 8, fox: 17, dog: 36 },
                    ],
                    series: [
                        {
                            type: 'pie',
                            radiusKey: 'dog',
                            angleKey: 'fox',
                            sectorLabelKey: 'fox',
                            fills: ['red'],
                            itemStyler: (params) => {
                                if (params.datum.fox === 20) return { fill: { type: 'gradient' } };
                                if (params.datum.fox === 10) return { fill: { type: 'pattern' } };
                                if (params.datum.fox === 15) return { fill: { type: 'pattern', pattern: 'squares' } };
                                if (params.datum.fox === 17) {
                                    return {
                                        fill: { type: 'gradient', colorStops: [{ color: 'red' }, { color: 'blue' }] },
                                    };
                                }
                            },
                        },
                    ],
                })
            );
            await compare();
        });

        it('complex fills over default gradient', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: [
                        { cat: 1, fox: 20, dog: 37 },
                        { cat: 3, fox: 10, dog: 32 },
                        { cat: 7, fox: 15, dog: 35 },
                        { cat: 8, fox: 17, dog: 36 },
                    ],
                    series: [
                        {
                            type: 'pie',
                            radiusKey: 'dog',
                            angleKey: 'fox',
                            sectorLabelKey: 'fox',
                            fills: [{ type: 'gradient' }],
                            itemStyler: (params) => {
                                if (params.datum.fox === 20) return { fill: { type: 'gradient' } };
                                if (params.datum.fox === 10) return { fill: { type: 'pattern' } };
                                if (params.datum.fox === 15) return { fill: { type: 'pattern', pattern: 'squares' } };
                                if (params.datum.fox === 17) {
                                    return {
                                        fill: {
                                            type: 'gradient',
                                            colorStops: [{ color: 'pink' }, { color: 'orange' }],
                                        },
                                    };
                                }
                            },
                        },
                    ],
                })
            );
            await compare();
        });
    });

    describe('nodeClick', () => {
        const clicks: string[] = [];
        const doubleClicks: string[] = [];
        const legendClicks: (string | number)[] = [];

        const nodeClickOptions: AgStandaloneChartOptions = {
            data: [
                { asset: 'Stocks', amount: 5 },
                { asset: 'Cash', amount: 5 },
                { asset: 'Bonds', amount: 0 }, // A zero value must not stop nodeClick firing for later datums.
                { asset: 'Real Estate', amount: 5 },
                { asset: 'Commodities', amount: 5 },
            ],
            series: [
                {
                    type: 'pie',
                    angleKey: 'amount',
                    legendItemKey: 'asset',
                    listeners: {
                        seriesNodeClick: (event) => {
                            clicks.push(event.datum.asset);
                        },
                        seriesNodeDoubleClick: (event) => {
                            doubleClicks.push(event.datum.asset);
                        },
                    },
                },
            ],
            legend: {
                listeners: {
                    legendItemClick: (event) => {
                        legendClicks.push(event.itemId);
                    },
                },
            },
        };

        beforeEach(async () => {
            chart = deproxy(await createChart(nodeClickOptions));
            clicks.splice(0, clicks.length);
            doubleClicks.splice(0, doubleClicks.length);
            legendClicks.splice(0, legendClicks.length);
        });

        describe('should fire a nodeClick event for each visible sector', () => {
            test('mouse', async () => {
                for (const { canvasX: x, canvasY: y } of iterPieSectors(chart)) {
                    await waitForChartStability(chart);
                    await clickAction(x, y)(chart);
                }
            });
            test('touch', async () => {
                for (const { canvasX: x, canvasY: y } of iterPieSectors(chart)) {
                    await waitForChartStability(chart);
                    await tapAction(x, y)(chart);
                }
            });

            afterEach(() => {
                expect(clicks).toEqual(['Stocks', 'Cash', 'Real Estate', 'Commodities']);
                expect(doubleClicks).toHaveLength(0);
                expect(legendClicks).toHaveLength(0);
            });
        });

        describe('should fire a nodeDoubleClick event for each visible sector', () => {
            test('mouse', async () => {
                for (const { canvasX: x, canvasY: y } of iterPieSectors(chart)) {
                    await waitForChartStability(chart);
                    await doubleClickAction(x, y)(chart);
                }
            });
            test('touch', async () => {
                for (const { canvasX: x, canvasY: y } of iterPieSectors(chart)) {
                    await waitForChartStability(chart);
                    await doubleTapAction(x, y)(chart);
                }
            });

            afterEach(() => {
                expect(doubleClicks).toEqual(['Stocks', 'Cash', 'Real Estate', 'Commodities']);
                expect(clicks).toHaveLength(8);
                expect(legendClicks).toHaveLength(0);
            });
        });

        describe('should not fire series events for legend clicks', () => {
            test('mouse', async () => {
                for (const { x, y } of iterLegendMarkerLabels(chart)) {
                    await clickAction(x, y)(chart);
                    await waitForChartStability(chart);

                    await clickAction(x, y)(chart);
                    await waitForChartStability(chart);
                }
            });
            test('touch', async () => {
                for (const { x, y } of iterLegendMarkerLabels(chart)) {
                    await tapAction(x, y)(chart);
                    await waitForChartStability(chart);

                    await tapAction(x, y)(chart);
                    await waitForChartStability(chart);
                }
            });

            afterEach(() => {
                expect(doubleClicks).toHaveLength(0);
                expect(clicks).toHaveLength(0);
                expect(legendClicks).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
            });
        });
    });

    describe('AG-14232 legend toggling', () => {
        beforeEach(async () => {
            chart = deproxy(
                await createChart({
                    data: [
                        { name: 'Pizza', value: 3 },
                        { name: 'Cake', value: 4 },
                        { name: 'Quiche', value: 5 },
                    ],
                    series: [{ type: 'pie', angleKey: 'value', legendItemKey: 'name' }],
                })
            );
        });
        describe('click', () => {
            test('mouse', async () => {
                for (const { x, y, text } of iterLegendMarkerLabels(chart)) {
                    await clickAction(x, y)(chart);
                    await compare(`pie-series-test-ts-pie-series-legend-click-${text}`);
                    await clickAction(x, y)(chart);
                }
            });
            test('touch', async () => {
                for (const { x, y, text } of iterLegendMarkerLabels(chart)) {
                    await tapAction(x, y)(chart);
                    await compare(`pie-series-test-ts-pie-series-legend-click-${text}`);
                    await tapAction(x, y)(chart);
                }
            });
        });
        describe('dblclick', () => {
            test('mouse', async () => {
                for (const { x, y } of iterLegendMarkerLabels(chart)) {
                    await doubleClickAction(x, y)(chart);
                    await compare(`pie-series-test-ts-pie-series-legend-All`);
                }
            });
            test('touch', async () => {
                for (const { x, y } of iterLegendMarkerLabels(chart)) {
                    await doubleTapAction(x, y)(chart);
                    await compare(`pie-series-test-ts-pie-series-legend-All`);
                }
            });
        });
    });

    describe('AG-16665 downloaded image excludes hidden sectors', () => {
        let chartProxy: AgChartProxy;

        beforeEach(async () => {
            const testOptions: AgStandaloneChartOptions = {
                data: [
                    { name: 'A (deselected)', value: 10 },
                    { name: 'B', value: 20 },
                    { name: 'C', value: 30 },
                ],
                series: [{ type: 'pie', angleKey: 'value', legendItemKey: 'name' }],
            };
            chartProxy = await createChart(testOptions);
            chart = deproxy(chartProxy);
        });

        test('should exclude hidden sectors from downloaded image', async () => {
            // Get first legend item coordinates
            const [{ x, y }] = [...iterLegendMarkerLabels(chart)];

            // Hide sector by clicking legend item
            await clickAction(x, y)(chart);
            await waitForChartStability(chart);

            // Take snapshot of current chart state (with hidden sector)
            const reference = ctx.snapshot();

            // Get downloaded image
            const canvasCount = ctx.getActiveCanvasInstances().length;
            const imageURL = await chartProxy.getImageDataURL();
            const imagePNGData = Buffer.from(imageURL.split(',')[1], 'base64');
            expect(imagePNGData).toMatchImageSnapshot(IMAGE_SNAPSHOT_DEFAULTS);

            // Verify downloaded image matches current chart (both should have hidden sector)
            const imageRaw = ctx.getActiveCanvasInstances()[canvasCount];
            expect(imageRaw.getContext('2d').getImageData(0, 0, imageRaw.width, imageRaw.height)).toMatchImage(
                reference
            );
        });
    });

    test('cycles theme override fills past their length', async () => {
        const overrideFills = ['red', 'green', 'blue'];
        const data = Array.from({ length: 70 }, (_, index) => ({ food: `F${index}`, value: 10 + index }));
        chart = deproxy(
            await createChart({
                theme: {
                    palette: { fills: ['#111111', '#222222', '#333333', '#444444'] },
                    overrides: { pie: { series: { fills: overrideFills } } },
                },
                data,
                series: [{ type: 'pie', angleKey: 'value' }],
            })
        );

        const pieSeries = classCast(chart.series[0], PieSeries);
        expect((pieSeries.getNodeData() ?? []).map((datum) => datum.sectorFormat.fill)).toEqual(
            data.map((_, i) => overrideFills[i % overrideFills.length])
        );
    });

    test('sizes the cycled fills and strokes by the palettes each one reads', async () => {
        const colours = (count: number) =>
            Array.from({ length: count }, (_, index) => `#${index.toString(16).padStart(6, '0')}`);
        chart = deproxy(
            await createChart({
                theme: { palette: { fills: colours(101), strokes: colours(103) } },
                data: [{ value: 1 }, { value: 2 }, { value: 3 }],
                series: [{ type: 'pie', angleKey: 'value' }],
            })
        );

        const { fills, strokes } = classCast(chart.series[0], PieSeries).options;
        expect(strokes).toHaveLength(103);
        expect(fills.length % 101).toBe(0);
        expect(fills.length).toBeLessThan(101 * 103);
    });

    describe('applyTransaction', () => {
        let chartProxy: AgChartProxy;
        let pieSeries: PieSeries;

        beforeEach(async () => {
            chartProxy = await createChart({
                theme: {
                    palette: {
                        fills: ['red', 'green'],
                        strokes: ['black'],
                    },
                },
                data: [
                    { food: 'Pizza', value: 3 },
                    { food: 'Cake', value: 4 },
                ],
                series: [{ type: 'pie', angleKey: 'value', calloutLabelKey: 'food' }],
            });
            chart = deproxy(chartProxy);

            pieSeries = classCast(chart.series[0], PieSeries);
        });

        afterEach(() => {
            chartProxy = undefined!;
            pieSeries = undefined!;
        });

        test('colours new rows from the palette', async () => {
            expect((pieSeries.getNodeData() ?? []).map((datum) => datum.sectorFormat.fill)).toEqual(['red', 'green']);

            await chartProxy.applyTransaction({
                add: [
                    { food: 'Quiche', value: 5 },
                    { food: 'Salad', value: 2 },
                ],
            });
            await waitForChartStability(chart);

            const nodeData = pieSeries.getNodeData() ?? [];
            expect(nodeData).toHaveLength(4);
            expect(nodeData.map((datum) => datum.sectorFormat.fill)).toEqual(['red', 'green', 'red', 'green']);
        });

        test('removes data items correctly', async () => {
            const initialData = chartProxy.getOptions().data!;
            expect(initialData).toHaveLength(2);
            const initialNodeData = pieSeries.getNodeData() ?? [];
            expect(initialNodeData).toHaveLength(2);

            const itemToRemove = initialData[0];
            await chartProxy.applyTransaction({
                remove: [itemToRemove],
            });
            await waitForChartStability(chart);

            const updatedOptions = chartProxy.getOptions();
            expect(updatedOptions.data).toBeDefined();
            expect(updatedOptions.data!).toHaveLength(1);
            expect(updatedOptions.data!).not.toContainEqual(itemToRemove);

            const nodeData = pieSeries.getNodeData() ?? [];
            expect(nodeData).toHaveLength(1);
        });
    });

    describe('hideZeroValueSectorsInLegend', () => {
        const data = [
            { id: 'a', value: 4 },
            { id: 'b', value: 0 },
            { id: 'c', value: 5 },
        ];
        const series: AgPieSeriesOptions[] = [
            {
                type: 'pie' as const,
                angleKey: 'value',
                calloutLabelKey: 'id',
            },
        ];
        const opts = prepareTestOptions({
            data,
            series,
        });

        it('should display legend item for zero value sectors when `hideZeroValueSectorsInLegend` is not supplied in the options', async () => {
            chart = deproxy(await createChart(opts));
            await compare();
        });
        it('should hide legend item for zero value sectors when `hideZeroValueSectorsInLegend` is set to `true`', async () => {
            opts.series[0] = { ...series[0], hideZeroValueSectorsInLegend: true };

            chart = deproxy(await createChart(opts));
            await compare();
        });
    });

    // An invalid value shouldn't affect other segments or the legend.
    describe('with invalid values', () => {
        it('should render correctly', async () => {
            const invalidDataOptions: AgStandaloneChartOptions = {
                data: [
                    { asset: 'Stocks', amount: 60000 },
                    { asset: 'Bonds', amount: 40000 },
                    { asset: 'Cash', amount: 7000 },
                    { asset: 'Real Estate', amount: null },
                    { asset: 'Commodities', amount: 3000 },
                ],
                title: {
                    text: 'Portfolio Composition',
                },
                series: [
                    {
                        type: 'pie',
                        angleKey: 'amount',
                        calloutLabelKey: 'asset',
                        sectorLabelKey: 'amount',
                    },
                ],
            };

            chart = deproxy(await createChart(invalidDataOptions));
            await compare();

            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - invalid value of type [object] for [PieSeries-1 / angleRaw] ignored:",
    "[null]",
  ],
  [
    "AG Charts - invalid value of type [object] for [PieSeries-1 / sectorLabelValue] ignored:",
    "[null]",
  ],
]
`);
        });
    });

    describe('AG-11672 calloutLine.itemStyler', () => {
        type D = { name: string; size: number };
        type C = undefined;
        type M = MockPieCalloutLineItemStyler<D, C>;
        let itemStyler: ReturnType<typeof newFreezableMock<D, C, M>>;
        beforeEach(async () => {
            itemStyler = newFreezableMock<D, C, M>((p) => {
                if (p.datum.name === 'Abu Dhabi') {
                    return { color: 'black' };
                }
                if (p.datum.name === 'Dublin') {
                    return { length: 100 };
                }
                if (p.datum.name === 'Paris') {
                    return { strokeWidth: 30 };
                }
                if (p.datum.name === 'Tokyo') {
                    return { strokeWidth: 15, color: '#00ff00' };
                }
                if (p.datum.name === 'Zurich') {
                    return { length: 125, strokeWidth: 20 };
                }
            });
            const opts: AgChartOptions<{ name: string; size: number }, undefined> = {
                data: [
                    { name: 'Abu Dhabi', size: 1 },
                    { name: 'Amsterdam', size: 1 },
                    { name: 'Barcelona', size: 1 },
                    { name: 'Berlin', size: 1 },
                    { name: 'Brussels', size: 1 },
                    { name: 'Cairo', size: 1 },
                    { name: 'Dublin', size: 1 },
                    { name: 'Hanoi', size: 1 },
                    { name: 'Kyiv', size: 1 },
                    { name: 'London', size: 1 },
                    { name: 'Madrid', size: 1 },
                    { name: 'New York', size: 1 },
                    { name: 'Paris', size: 1 },
                    { name: 'Rome', size: 1 },
                    { name: 'San Francisco', size: 1 },
                    { name: 'Tokyo', size: 1 },
                    { name: 'Zurich', size: 1 },
                ],
                series: [
                    {
                        type: 'pie',
                        angleKey: 'size',
                        calloutLabelKey: 'name',
                        calloutLine: {
                            colors: ['#9a1212', '#129a12', '#12129a'],
                            length: 50,
                            strokeWidth: 5,
                            itemStyler: itemStyler.frozen,
                        },
                    },
                ],
            };
            chart = deproxy(await createChart(opts));
        });
        test('calls', () => {
            expect(itemStyler.mock.mock.calls).toMatchSnapshot();
        });
        test('image', async () => {
            await compare();
        });
    });

    // Sectors with non-string fills (patterns/gradients) must not render black during animation.
    describe('CRT-1053 pattern fill animation', () => {
        const animate = spyOnAnimationManager();

        const PIE_PATTERN_DATA = [
            { label: 'A', value: 30 },
            { label: 'B', value: 25 },
            { label: 'C', value: 20 },
            { label: 'D', value: 15 },
        ];

        // Intermediate ratios are load-bearing: only rendered pixels catch a fill going black
        // mid-interpolation, so the full sweep is retained rather than trimmed to the endpoints.
        for (const ratio of [0, 0.25, 0.5, 0.75, 1]) {
            it(`should render pattern fills (not black) at ${ratio * 100}%`, async () => {
                animate(1200, ratio);

                const opts: AgChartOptions = {
                    data: PIE_PATTERN_DATA,
                    series: [
                        {
                            type: 'pie',
                            angleKey: 'value',
                            calloutLabelKey: 'label',
                            fills: [{ type: 'pattern' }, { type: 'pattern' }, { type: 'pattern' }, { type: 'pattern' }],
                        } as AgPieSeriesOptions,
                    ],
                };
                chart = deproxy(await createChart(opts));

                await compare(undefined, PATTERN_SNAPSHOT_DEFAULTS);
            });
        }

        for (const ratio of [0, 0.25, 0.5, 0.75, 1]) {
            it(`should render gradient fills (not black) at ${ratio * 100}%`, async () => {
                animate(1200, ratio);

                const opts: AgChartOptions = {
                    data: PIE_PATTERN_DATA,
                    series: [
                        {
                            type: 'pie',
                            angleKey: 'value',
                            calloutLabelKey: 'label',
                            fills: [
                                { type: 'gradient' },
                                { type: 'gradient' },
                                { type: 'gradient' },
                                { type: 'gradient' },
                            ],
                        } as AgPieSeriesOptions,
                    ],
                };
                chart = deproxy(await createChart(opts));

                await compare();
            });
        }
    });

    describe('crossfiltering', () => {
        const angleFilterData = [
            { label: 'A', angle: 10, angleFilter: 20 },
            { label: 'B', angle: 5, angleFilter: 15 },
            { label: 'C', angle: 8, angleFilter: 12 },
        ];

        it('angleKey less than angleFilterKey', async () => {
            chart = deproxy(
                await createChart({
                    ...options,
                    data: angleFilterData,
                    series: [
                        {
                            type: 'pie',
                            angleKey: 'angle',
                            angleFilterKey: 'angleFilter',
                            calloutLabelKey: 'label',
                        } as AgPieSeriesOptions,
                    ],
                })
            );

            await compare();
        });

        it('angleKey greater than angleFilterKey', async () => {
            const data = [
                { label: 'A', angle: 20, angleFilter: 10 },
                { label: 'B', angle: 15, angleFilter: 5 },
                { label: 'C', angle: 12, angleFilter: 8 },
            ];
            chart = deproxy(
                await createChart({
                    ...options,
                    data,
                    series: [
                        {
                            type: 'pie',
                            angleKey: 'angle',
                            angleFilterKey: 'angleFilter',
                            calloutLabelKey: 'label',
                        } as AgPieSeriesOptions,
                    ],
                })
            );

            await compare();
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });
});

describeSeriesConformance(COMMUNITY_SERIES_FIXTURES.pie, AgCharts);
