import { expect } from 'vitest';

import { isFiniteNumericValue } from 'ag-charts-core';
import type { AgChartInstance, AgChartOptions } from 'ag-charts-types';

import { MAX_ANIMATABLE_NODES } from '../../data/maxAnimatableNodes';
import { expectPixelIdenticalAcrossUpdate } from '../bigintExamples';
import { getSeriesNodeData } from '../seriesAccessors';
import {
    createSceneGeometrySampler,
    expectAnimatedEndpointsMatchStatic,
    prepareTestOptions,
    spyOnAnimationFramesInTest,
    takeWarningMessages,
} from '../utils';
import type { FreshCaseContext, FreshConformanceCase } from './conformanceCase';
import { type Datum, mapDatasets } from './conformanceData';
import type { SeriesConformanceFixture, SeriesConformanceFixtureOptions } from './seriesConformanceFixture';

const isDatum = (value: unknown): value is Datum => typeof value === 'object' && value != null && !Array.isArray(value);

/** Options read as plain records, so that one helper serves every series' option type. */
const fieldsOf = (options: object) => options as Datum;
const seriesOf = (options: object): Datum[] => {
    const { series } = fieldsOf(options);
    return Array.isArray(series) ? series.filter(isDatum) : [];
};
const isDataset = (data: unknown): data is Datum[] => Array.isArray(data) && data.length > 0 && data.every(isDatum);

function datasetsOf(options: SeriesConformanceFixtureOptions): Datum[][] {
    return [fieldsOf(options).data, ...seriesOf(options).map((series) => series.data)].filter(isDataset);
}

interface SeriesKey {
    option: string;
    key: string;
}

/** The `*Key` options of each series, which name the datum fields the series reads. */
function seriesKeys(options: SeriesConformanceFixtureOptions): SeriesKey[][] {
    return seriesOf(options).map((series) =>
        Object.keys(series)
            .filter((option) => option.endsWith('Key') && typeof series[option] === 'string')
            .map((option) => ({ option, key: series[option] as string }))
    );
}

// A datum with an invalid value in one of these keys may stay, drawn with a default, as long as it warns.
const OPTIONAL_KEY_OPTIONS = new Set(['colorKey', 'sizeKey']);

const hasOptionalKey = ({ options }: SeriesConformanceFixture) =>
    seriesKeys(options).some((keys) => keys.some(({ option }) => OPTIONAL_KEY_OPTIONS.has(option)));

// The keys that position a datum, so that a missing value is rejected rather than read as a gap.
const POSITION_KEY_OPTIONS = ['xKey', 'calloutLabelKey', 'stageKey', 'angleKey', 'radiusKey'];

/** The series' category key if it has one, else its x key. */
function positionKey({ options }: SeriesConformanceFixture): string | undefined {
    const [series] = seriesOf(options);
    const [datum] = datasetsOf(options)[0] ?? [];
    const keys = POSITION_KEY_OPTIONS.map((option) => series?.[option]).filter(
        (key): key is string => typeof key === 'string' && datum?.[key] != null
    );
    return keys.find((key) => typeof datum?.[key] === 'string') ?? (series?.xKey === keys[0] ? keys[0] : undefined);
}

const nullKey = (key: string, value: null | undefined) => (data: Datum[]) =>
    data.map((datum, index) => (index === 1 ? { ...datum, [key]: value } : datum));

function expectNoNonFiniteGeometry(chart: AgChartInstance) {
    const nonFinite: string[] = [];
    for (const [node, props] of createSceneGeometrySampler(chart, { includeChrome: true })()) {
        for (const prop of Object.keys(props)) {
            const value = props[prop];
            // A `top@<i>` station has no crossing where a series draws a gap, which is how it drops a datum.
            if (!prop.startsWith('top@') && !Number.isFinite(value)) nonFinite.push(`${node}.${prop}=${value}`);
        }
    }
    expect(nonFinite.slice(0, 8), `${nonFinite.length} non-finite values, the first`).toEqual([]);
}

// These series build no node data from datums, so only the warning and the scene can be checked.
const WITHOUT_DATUM_NODE_DATA = new Set(['chord', 'organization', 'sankey']);

/** `key=value` for each invalid value in a required key of a datum that a node was built from. */
function keptInvalidValues(chart: AgChartInstance, fixture: SeriesConformanceFixture): string[] {
    if (WITHOUT_DATUM_NODE_DATA.has(fixture.seriesType)) return [];
    const [original] = datasetsOf(fixture.options)[0] ?? [];
    const usable = (key: string, value: unknown) =>
        typeof original?.[key] === 'number' ? isFiniteNumericValue(value) : value != null || original?.[key] == null;
    return seriesKeys(fixture.options).flatMap((seriesKeyList, index) => {
        const keys = seriesKeyList.filter(({ option }) => !OPTIONAL_KEY_OPTIONS.has(option)).map(({ key }) => key);
        const datums = getSeriesNodeData<{ datum?: unknown }>(chart, index).flatMap(({ datum }) =>
            Array.isArray(datum) ? datum : [datum]
        );
        return datums
            .filter(isDatum)
            .flatMap((datum) =>
                keys
                    .filter((key) => !usable(key, datum[key]))
                    .map((key) => `series ${index} ${key}=${String(datum[key])}`)
            );
    });
}

const hasDatasets = (fixture: SeriesConformanceFixture) => datasetsOf(fixture.options).length > 0;

type CaseStep = 'C14 invalid values' | 'C14 position key' | 'C15 update' | 'C16';

interface KnownDefect {
    /** The JIRA key, or the finding id under review, whose fix removes the entry. */
    reference: string;
    defect: string;
    skips: Partial<Record<CaseStep, string[]>>;
}

const KNOWN_DEFECTS: KnownDefect[] = [
    {
        reference: 'AG-19801',
        defect: 'an invalid x with an axis min or max throws in CartesianSeries.domainForClippedRange',
        skips: { 'C14 invalid values': ['bubble'], 'C14 position key': ['bubble'] },
    },
    {
        reference: 'AG-19800',
        defect: 'after an update, overlapping bubbles keep the draw order of the previous data',
        skips: { 'C15 update': ['bubble'] },
    },
    {
        reference: 'AG-19804',
        defect: 'a number axis formats bigint ticks with grouping separators and number ticks without',
        skips: { C16: ['area'] },
    },
    {
        reference: 'AG-19818',
        defect: 'a datum with a NaN, or for funnels an undefined, value is kept',
        skips: {
            'C14 invalid values': [
                'cone-funnel',
                'funnel',
                'nightingale',
                'radar-area',
                'radar-line',
                'radial-bar',
                'radial-column',
            ],
        },
    },
    {
        reference: 'AG-19819',
        defect: 'one missing x makes every valid x warn as an unsupported time value',
        skips: { 'C14 position key': ['candlestick', 'hlc', 'ohlc'] },
    },
    {
        reference: 'AG-19820',
        defect: 'an invalid value warns as out of Number range and reaches the label formatter',
        skips: { 'C14 invalid values': ['pyramid', 'sunburst', 'treemap'] },
    },
    {
        reference: 'AG-19821',
        defect: 'a datum with an undefined, NaN or string y is kept',
        skips: { 'C14 invalid values': ['waterfall'] },
    },
    {
        reference: 'F-6',
        defect: 'an invalid link value puts NaN angles or heights on every node',
        skips: { 'C14 invalid values': ['chord', 'sankey'] },
    },
    {
        reference: 'F-7',
        defect: 'an invalid colour value is drawn with no warning',
        skips: { 'C14 invalid values': ['heatmap', 'map-shape'] },
    },
];

const isKnownFailure = (step: CaseStep, { seriesType }: SeriesConformanceFixture) =>
    KNOWN_DEFECTS.some(({ skips }) => skips[step]?.includes(seriesType));

const C14_INVALID_DATUMS: FreshConformanceCase = {
    name: 'C14 null, undefined and invalid datums warn once and are dropped',
    applies: hasDatasets,
    each: (fixture) => {
        const rows: Record<string, SeriesConformanceFixtureOptions> = {};
        if (!isKnownFailure('C14 invalid values', fixture)) rows['invalid values'] = fixture.invalid;
        const key = positionKey(fixture);
        if (key != null && !isKnownFailure('C14 position key', fixture)) {
            rows['null position key'] = mapDatasets(fixture.options, nullKey(key, null));
            rows['undefined position key'] = mapDatasets(fixture.options, nullKey(key, undefined));
        }
        return rows;
    },
    run: async ({ fixture, create }, row) => {
        const options = row as SeriesConformanceFixtureOptions;
        const chart = await create(options);
        const warnings = takeWarningMessages();
        expect(warnings.filter((message) => !message.includes('invalid value'))).toEqual([]);
        expect(new Set(warnings).size).toBe(warnings.length);
        // A series may draw an invalid value as a gap without a warning, but not a missing position or optional value.
        const mustWarn = options !== fixture.invalid || hasOptionalKey(fixture);
        expect(warnings.length).toBeGreaterThanOrEqual(mustWarn ? 1 : 0);

        expect(keptInvalidValues(chart, fixture), 'datums kept with').toEqual([]);
        expectNoNonFiniteGeometry(chart);

        await chart.update(prepareTestOptions({ ...(options as AgChartOptions) }));
        expect(takeWarningMessages(), 'warnings repeated by a redraw').toEqual([]);
    },
};

/** `options` with the second half of every dataset removed, so that the removed datums animate out. */
const withoutTrailingDatums = (options: SeriesConformanceFixtureOptions) =>
    mapDatasets(options, (data) => data.slice(0, Math.ceil(data.length / 2)));

/** `options` within the node limit above which a series snaps instead of animating. */
const withinAnimatableLimit = (options: SeriesConformanceFixtureOptions) =>
    mapDatasets(options, (data) => data.slice(0, MAX_ANIMATABLE_NODES));

/**
 * `options` with each waterfall total relabelled: a series snaps instead of animating when category keys repeat, and
 * the waterfall fixture's subtotal shares its label with a data row.
 */
function withUniqueTotalLabels(options: SeriesConformanceFixtureOptions): SeriesConformanceFixtureOptions {
    const relabel = (series: Datum): Datum =>
        Array.isArray(series.totals)
            ? {
                  ...series,
                  totals: series.totals.map((total: Datum) => ({
                      ...total,
                      axisLabel: `${String(total.axisLabel)} (subtotal)`,
                  })),
              }
            : series;
    return Object.assign({ ...options }, { series: seriesOf(options).map(relabel) });
}

const ANIMATION_STEPS = ['initial', 'update', 'remove'] as const;
type AnimationStep = (typeof ANIMATION_STEPS)[number];

// The steps each series type does not animate, as the product stands; a type not listed animates all three.
const UNANIMATED_STEPS: Record<string, AnimationStep[]> = {
    ...Object.fromEntries(
        ['candlestick', 'ohlc', 'chord', 'sankey', 'heatmap', 'map-line', 'map-shape', 'organization', 'treemap'].map(
            (type) => [type, [...ANIMATION_STEPS]]
        )
    ),
    ...Object.fromEntries(
        [
            'box-plot',
            'bubble',
            'map-marker',
            'nightingale',
            'pyramid',
            'radar-area',
            'radar-line',
            'radial-bar',
            'radial-column',
            'scatter',
            'sunburst',
            'waterfall',
        ].map((type) => [type, ['update', 'remove']])
    ),
    donut: ['remove'],
};

const C15_ANIMATION_END_STATE: FreshConformanceCase = {
    name: 'C15 animation settles at the static render after initial load, update and remove',
    applies: (fixture) => hasDatasets(fixture) && fixture.alternativeChanges !== 'nothing',
    run: async ({ fixture, canvas, create }) => {
        // Only the settled frames are compared, so coarse frames reach the same end state in fewer renders.
        const frames = spyOnAnimationFramesInTest({ runToEndFrameMs: 250 });
        const prepare = (options: SeriesConformanceFixtureOptions) =>
            prepareTestOptions({ ...(withUniqueTotalLabels(withinAnimatableLimit(options)) as AgChartOptions) });
        const updated = isKnownFailure('C15 update', fixture) ? fixture.options : fixture.alternative;
        const steps = (
            [
                ['initial', fixture.options],
                ['update', updated],
                ['remove', withoutTrailingDatums(updated)],
            ] as const
        ).filter(([, state], index, all) => state !== all[index - 1]?.[1]);
        const states = steps.map(([, state]) => prepare(state));
        const unanimated = UNANIMATED_STEPS[fixture.seriesType] ?? [];
        const expectAnimating = (index: number) => {
            const [step] = steps[index];
            expect(frames.isAnimating(chart), `animating ${step}`).toBe(!unanimated.includes(step));
        };

        const chart = (await create(states[0], { animation: true })) as AgChartInstance;
        expectAnimating(0);
        // A type that animates no step updates as a fresh render does, which C8 checks.
        if (unanimated.length === ANIMATION_STEPS.length) return;
        for (let i = 1; i < states.length; i++) {
            const transition = async () => {
                await chart.update(states[i]);
                expectAnimating(i);
            };
            await expectAnimatedEndpointsMatchStatic(frames, () => canvas.snapshot(), chart, states[i - 1], states[i], {
                transition,
            });
        }
    },
};

/** `value` without its formatters, which are written for numbers and throw on, or skip, the bigints of bigint data. */
function withoutFormatters(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(withoutFormatters);
    if (!isDatum(value)) return value;
    const result: Datum = {};
    for (const key of Object.keys(value)) {
        if (key === 'data') result[key] = value[key];
        else if (key !== 'formatter') result[key] = withoutFormatters(value[key]);
    }
    return result;
}

/** `options` with the series' numbers rounded and passed through `toValue`, and without formatters. */
function integerData(options: SeriesConformanceFixtureOptions, toValue: (value: number) => number | bigint) {
    const keys = new Set(seriesKeys(options).flatMap((list) => list.map(({ key }) => key)));
    return mapDatasets(withoutFormatters(options) as SeriesConformanceFixtureOptions, (data) =>
        data.map((datum) => {
            const scaled = { ...datum };
            for (const key of keys) {
                const value = datum[key];
                if (typeof value === 'number' && Number.isFinite(value)) scaled[key] = toValue(Math.round(value));
            }
            return scaled;
        })
    );
}

const C16_BIGINT_DATA: FreshConformanceCase = {
    name: 'C16 bigint data renders the same pixels as the same data as numbers',
    applies: (fixture) => hasDatasets(fixture) && !isKnownFailure('C16', fixture),
    run: ({ fixture, canvas, create }: FreshCaseContext) =>
        expectPixelIdenticalAcrossUpdate(
            canvas,
            (options) => create(options) as Promise<AgChartInstance>,
            integerData(fixture.options, (value) => value) as AgChartOptions,
            integerData(fixture.options, BigInt) as AgChartOptions
        ),
};

export const DATA_CONFORMANCE_CASES: FreshConformanceCase[] = [
    C14_INVALID_DATUMS,
    C15_ANIMATION_END_STATE,
    C16_BIGINT_DATA,
];
