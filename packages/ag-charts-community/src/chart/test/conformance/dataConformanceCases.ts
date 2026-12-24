/** Conformance cases C14 to C16: invalid datums, animation end states and bigint data. */
import { expect } from 'vitest';

import { isFiniteNumericValue } from 'ag-charts-core';
import type { AgChartInstance, AgChartOptions } from 'ag-charts-types';

import { MAX_ANIMATABLE_NODES } from '../../data/maxAnimatableNodes';
import { expectSamePixels } from '../expectSamePixels';
import { getSeriesNodeData } from '../seriesAccessors';
import {
    createSceneGeometrySampler,
    expectAnimatedEndpointsMatchStatic,
    expectNonBlank,
    prepareTestOptions,
    spyOnAnimationFramesInTest,
    takeWarningMessages,
} from '../utils';
import type { FreshCaseContext, FreshConformanceCase } from './conformanceCase';
import { type Datum, isDatum, mapDatasets } from './conformanceData';
import type { SeriesConformanceFixture, SeriesConformanceFixtureOptions } from './seriesConformanceFixture';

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

// The keys that position a datum, so that a missing value is rejected rather than read as a gap.
const POSITION_KEY_OPTIONS = ['xKey', 'calloutLabelKey', 'stageKey', 'angleKey', 'radiusKey'];

/** Whether a datum with an invalid value in `option` may stay: a colour, a size or a label that does not position it. */
const mayKeepDatum = (option: string) =>
    OPTIONAL_KEY_OPTIONS.has(option) || (/(^l|L)abelKey$/.test(option) && !POSITION_KEY_OPTIONS.includes(option));

/** The series' category key if it has one, else its x key. */
function positionKey({ options }: SeriesConformanceFixture): SeriesKey | undefined {
    const [series] = seriesOf(options);
    const [datum] = datasetsOf(options)[0] ?? [];
    const keys = POSITION_KEY_OPTIONS.map((option) => ({ option, key: series?.[option] })).filter(
        (entry): entry is SeriesKey => typeof entry.key === 'string' && datum?.[entry.key] != null
    );
    return (
        keys.find(({ key }) => typeof datum?.[key] === 'string') ?? (keys[0]?.option === 'xKey' ? keys[0] : undefined)
    );
}

// The property ids a warning names for a missing position value, where they differ from the option with `Value` for `Key`.
const POSITION_WARNING_IDS: Record<string, string[]> = {
    calloutLabelKey: ['calloutLabelKey', 'calloutLabelValue'],
    stageKey: ['xValue'],
};

const positionWarningIds = (option: string) => POSITION_WARNING_IDS[option] ?? [option.replace(/Key$/, 'Value')];

const NULL_KEY_INDEX = 1;
const nullKey = (key: string, value: null | undefined) => (data: Datum[]) =>
    data.map((datum, index) => (index === NULL_KEY_INDEX ? { ...datum, [key]: value } : datum));

const INVALID_VALUES = { null: null, undefined: undefined, NaN: Number.NaN, string: 'invalid' };
type InvalidKind = keyof typeof INVALID_VALUES;

/** Every other datum, from the second, with `kind` in place of the number in each of `keys`; the rest stay valid. */
const invalidateKeys =
    (keys: Set<string>, kind: InvalidKind) =>
    (data: Datum[]): Datum[] =>
        data.map((datum, index) => {
            if (index % 2 === 0) return datum;
            const invalid = { ...datum };
            for (const key of keys) if (typeof datum[key] === 'number') invalid[key] = INVALID_VALUES[kind];
            return invalid;
        });

const withChildren = (data: Datum[]): Datum[] =>
    data.flatMap((datum) => [datum, ...(isDataset(datum.children) ? withChildren(datum.children) : [])]);

/** The datum keys each `*Key` option binds across the series, for the options whose values are numbers. */
function numericKeysByOption(options: SeriesConformanceFixtureOptions): Map<string, Set<string>> {
    const datums = datasetsOf(options).flatMap(withChildren);
    const byOption = new Map<string, Set<string>>();
    for (const { option, key } of seriesKeys(options).flat()) {
        if (!datums.some((datum) => typeof datum[key] === 'number')) continue;
        byOption.set(option, (byOption.get(option) ?? new Set()).add(key));
    }
    return byOption;
}

/**
 * Each sampled value or path with a non-finite number, the nodes that have one, and the series' paths that have none.
 */
function nonFiniteGeometry(chart: AgChartInstance) {
    const nonFinite: string[] = [];
    const nonFiniteNodes = new Set<string>();
    const finiteSeriesPaths: string[] = [];
    const addNonFinite = (node: string, value: string) => {
        nonFinite.push(`${node}.${value}`);
        nonFiniteNodes.add(node);
    };
    const sampleGeometry = createSceneGeometrySampler(chart, {
        includeChrome: true,
        onSvgPath: (node, svgPath) => {
            if (/NaN|Infinity/.test(svgPath)) addNonFinite(node, `svgPath=${svgPath.slice(0, 80)}`);
            else if (node.startsWith('series[')) finiteSeriesPaths.push(node);
        },
    });
    const sample = sampleGeometry();
    for (const [node, props] of sample) {
        for (const prop of Object.keys(props)) {
            const value = props[prop];
            // A `top@<i>` station has no crossing where a series draws a gap, which is how it drops a datum.
            if (!prop.startsWith('top@') && !Number.isFinite(value)) addNonFinite(node, `${prop}=${value}`);
        }
    }
    return { nonFinite, nonFiniteNodes, finiteSeriesPaths };
}

function expectNoNonFiniteGeometry(chart: AgChartInstance) {
    const { nonFinite } = nonFiniteGeometry(chart);
    expect(nonFinite.slice(0, 8), `${nonFinite.length} non-finite values, the first`).toEqual([]);
}

/** Only the series has NaN geometry, not the axes, captions or legend, and only in the nodes `expected` allows. */
function expectNaNGeometry(chart: AgChartInstance, expected: NaNGeometry) {
    const { nonFinite, nonFiniteNodes, finiteSeriesPaths } = nonFiniteGeometry(chart);
    expect(nonFinite.length, 'NaN values around the kept value').toBeGreaterThan(0);
    expect(
        nonFinite.filter((entry) => !entry.startsWith('series[')),
        'non-finite values outside the series'
    ).toEqual([]);
    if ('blank' in expected) {
        expect(finiteSeriesPaths, 'paths drawn by a blank series').toEqual([]);
        return;
    }
    expect(nonFiniteNodes, 'nodes with NaN').toEqual(new Set(expected.nanNodes));
    const drawnNodes = createSceneGeometrySampler(chart, { includeChrome: true, drawnOnly: true })().keys();
    expect([...drawnNodes], 'nodes drawn for the valid datums').toEqual(expect.arrayContaining(expected.finiteNodes));
}

// These series expose no node data built from datums, so only the warnings and the scene can be checked.
const WITHOUT_DATUM_NODE_DATA = new Set(['chord', 'organization', 'sankey', 'sunburst', 'treemap']);

/** Whether `value` can stand in `key`, judged by the type the key holds in `original`. */
const isUsable = (original: Datum | undefined, key: string, value: unknown) =>
    typeof original?.[key] === 'number' ? isFiniteNumericValue(value) : value != null || original?.[key] == null;

/**
 * The datums the nodes of series `index` were built from, a node built from several counting each. Read from node data
 * because neither pixels nor the public API say which datum a node stands for.
 */
function nodeDatums(chart: AgChartInstance, index: number): Datum[] {
    return getSeriesNodeData<{ datum?: unknown; datums?: unknown }>(chart, index)
        .flatMap(({ datum, datums }) => [datum, datums].flat())
        .filter(isDatum);
}

/** Each series' keys, with its dataset: its own `data`, else the chart's. */
function seriesWithData(options: SeriesConformanceFixtureOptions) {
    const keyLists = seriesKeys(options);
    return seriesOf(options).map((series, index) => {
        const data = series.data ?? fieldsOf(options).data;
        return { index, keys: keyLists[index], data: isDataset(data) ? data : [] };
    });
}

/** `key=value` for each invalid value in a required key of the datums that `datumsOf` gives for each series. */
function invalidValues(fixture: SeriesConformanceFixture, datumsOf: (index: number) => Datum[]): string[] {
    const [original] = datasetsOf(fixture.options)[0] ?? [];
    return seriesWithData(fixture.options).flatMap(({ index, keys }) => {
        const required = keys.filter(({ option }) => !mayKeepDatum(option)).map(({ key }) => key);
        return datumsOf(index).flatMap((datum) =>
            required
                .filter((key) => !isUsable(original, key, datum[key]))
                .map((key) => `series ${index} ${key}=${String(datum[key])}`)
        );
    });
}

/** The datums of `options` valid in every key their series reads that no node was built from. */
function droppedValidDatums(chart: AgChartInstance, options: SeriesConformanceFixtureOptions): string[] {
    return seriesWithData(options).flatMap(({ index, keys, data }) => {
        const [original] = data;
        const drawn = new Set(nodeDatums(chart, index).map((datum) => JSON.stringify(datum)));
        const valid = withChildren(data).filter((datum) =>
            keys.every(({ key }) => isUsable(original, key, datum[key]))
        );
        expect(valid.length, `valid datums of series ${index}`).toBeGreaterThan(0);
        return valid
            .map((datum) => JSON.stringify(datum))
            .filter((datum) => !drawn.has(datum))
            .map((datum) => `series ${index} ${datum.slice(0, 80)}`);
    });
}

const hasDatasets = (fixture: SeriesConformanceFixture) => datasetsOf(fixture.options).length > 0;

type C14Check = 'must warn' | 'other warnings' | 'warning id' | 'nodes' | 'kept' | 'finite' | 'dropped' | 'pixels';

interface KnownDefect {
    /** The JIRA key whose fix removes the entry, or `untracked`. */
    reference: string;
    defect: string;
    seriesTypes: string[];
    /** The C14 rows affected: an option name for its invalid values row, or `position key`; all rows when not given. */
    rows?: string[];
    /** C14 checks that fail on the affected rows, and so are not run. */
    checks?: C14Check[];
    /** The kinds of invalid value with the defect, whose rows alone skip `checks`; every kind when not given. */
    values?: InvalidKind[];
    /** C15 goes from the initial load straight to the remove step. */
    skipC15Update?: true;
}

const KNOWN_DEFECTS: KnownDefect[] = [
    {
        reference: 'AG-19800',
        defect: 'after an update, overlapping bubbles keep the draw order of the previous data',
        seriesTypes: ['bubble'],
        skipC15Update: true,
    },
    {
        reference: 'AG-19819',
        defect: 'with category x values, one missing x makes the x axis a time axis, so every datum is dropped as an unsupported time value',
        seriesTypes: ['candlestick', 'hlc', 'ohlc'],
        rows: ['position key'],
        checks: ['other warnings', 'warning id', 'nodes', 'dropped', 'pixels'],
    },
    {
        reference: 'AG-19820',
        defect: 'an invalid value warns as out of Number range and reaches the label formatter',
        seriesTypes: ['pyramid'],
        values: ['undefined', 'string'],
        checks: ['other warnings'],
    },
    {
        reference: 'AG-19820',
        defect: 'an invalid value warns as out of Number range and reaches the label formatter',
        seriesTypes: ['sunburst', 'treemap'],
        values: ['string'],
        checks: ['other warnings'],
    },
    {
        reference: 'AG-19821',
        defect: 'a datum with any invalid y is kept',
        seriesTypes: ['waterfall'],
        rows: ['yKey'],
        checks: ['kept'],
    },
    {
        reference: 'AG-19821',
        defect: 'the connector of a datum with any invalid y has NaN coordinates',
        seriesTypes: ['waterfall'],
        rows: ['yKey'],
        checks: ['finite'],
    },
    {
        reference: 'AG-19914',
        defect: 'an invalid link value puts NaN angles or heights on every node',
        seriesTypes: ['chord', 'sankey'],
        checks: ['finite'],
    },
    {
        reference: 'AG-19914',
        defect: 'a NaN or string link value is dropped with no warning',
        seriesTypes: ['chord', 'sankey'],
        values: ['NaN', 'string'],
        checks: ['must warn'],
    },
    {
        reference: 'untracked',
        defect: 'a string colour value logs no warning; deliberately not tracked, unlike the values in AG-19915',
        seriesTypes: ['heatmap', 'map-shape'],
        rows: ['colorKey'],
        values: ['string'],
        checks: ['must warn'],
    },
    {
        reference: 'AG-19915',
        defect: 'a null, undefined or NaN colour value logs no warning',
        seriesTypes: ['heatmap', 'map-shape', 'sunburst', 'treemap'],
        rows: ['colorKey'],
        values: ['null', 'undefined', 'NaN'],
        checks: ['must warn'],
    },
    {
        reference: 'AG-19916',
        defect: 'an invalid size value is accepted with no warning',
        seriesTypes: ['sunburst', 'treemap'],
        rows: ['sizeKey'],
        checks: ['must warn'],
    },
    {
        reference: 'AG-19918',
        defect: 'a datum dropped for a missing category still widens the value axis',
        seriesTypes: ['box-plot', 'radar-area', 'radar-line', 'range-area', 'range-bar'],
        rows: ['position key'],
        checks: ['pixels'],
    },
    {
        reference: 'AG-19919',
        defect: 'a datum dropped for a missing category still adds to the running total',
        seriesTypes: ['waterfall'],
        rows: ['position key'],
        checks: ['pixels'],
    },
];

// Fills follow each datum's index in the data, so the datums left keep their colours, unlike data without the dropped one.
const FILLS_BY_DATUM_INDEX = new Set(['donut', 'pie', 'pyramid']);

// Intended: these keep a datum with an invalid value and, like bar, line and area, log no warning for it. Radar area draws
// the value at the centre of the chart, which is intended too and not asserted here.
const KEEPS_INVALID_VALUES = new Set([
    'cone-funnel',
    'funnel',
    'nightingale',
    'pyramid',
    'radar-area',
    'radar-line',
    'radial-bar',
    'radial-column',
]);

/** Kept values that may still warn, as long as the warning is about an invalid value. */
const MAY_WARN_FOR_KEPT_VALUE: Record<string, InvalidKind[]> = { pyramid: ['undefined', 'string'] };

const EVERY_INVALID_KIND = Object.keys(INVALID_VALUES) as InvalidKind[];

/**
 * The nodes that hold NaN, and those of the valid datums, which must be drawn without it. A `blank` series draws no
 * shape at all, not even for the valid datums.
 */
type NaNGeometry = { nanNodes: string[]; finiteNodes: string[] } | { blank: true };

/** Intended: the kinds of kept value that leave NaN in the series' geometry, where it draws a gap. */
const NAN_GEOMETRY: Record<string, { kinds: InvalidKind[]; geometry: NaNGeometry }> = {
    // Both bands touch the invalid middle stage, so `finiteNodes` has only the divider lines. They have no stroke width,
    // so this checks that they are present, not that a valid stage is visible.
    'cone-funnel': {
        kinds: EVERY_INVALID_KIND,
        geometry: {
            nanNodes: ['series[0]/line[Sign-ups]', 'series[0]/path[]', 'series[0]/path[#2]'],
            finiteNodes: ['series[0]/line[Visits]', 'series[0]/line[Paid]'],
        },
    },
    // The two paths are the connectors either side of the invalid stage.
    funnel: {
        kinds: EVERY_INVALID_KIND,
        geometry: {
            nanNodes: ['series[0]/rect[Sign-ups]', 'series[0]/path[]', 'series[0]/path[#2]'],
            finiteNodes: ['series[0]/rect[Visits]', 'series[0]/rect[Paid]'],
        },
    },
    'radar-line': {
        kinds: EVERY_INVALID_KIND,
        geometry: {
            nanNodes: ['series[0]/marker[Q2]'],
            finiteNodes: ['series[0]/marker[Q1]', 'series[0]/marker[Q3]'],
        },
    },
    pyramid: { kinds: ['undefined', 'NaN', 'string'], geometry: { blank: true } },
};

const defectsFor = ({ seriesType }: SeriesConformanceFixture, row?: string) =>
    KNOWN_DEFECTS.filter(
        (defect) => defect.seriesTypes.includes(seriesType) && (row == null || defect.rows?.includes(row) !== false)
    );

/** `data` without the datums {@link invalidateKeys} makes invalid. */
const withoutInvalidated =
    (keys: Set<string>) =>
    (data: Datum[]): Datum[] =>
        data.filter((datum, index) => index % 2 === 0 || ![...keys].some((key) => typeof datum[key] === 'number'));

// Labels are left out: whether one shows depends on the layout's collisions, not on the datums drawn.
const drawnSeriesNodes = (chart: AgChartInstance) =>
    [...createSceneGeometrySampler(chart, { drawnOnly: true })().keys()].filter(
        (node) => node.startsWith('series[') && !node.includes('/labels')
    ).length;

/**
 * For a series without datum node data: `chart` draws the series nodes of `valid`, its datums without the invalid
 * ones, or, where an invalid datum may stay, at most those of the whole fixture.
 */
async function expectSeriesNodesBetween(
    chart: AgChartInstance,
    fixture: SeriesConformanceFixture,
    valid: SeriesConformanceFixtureOptions | undefined,
    mayKeep: boolean,
    create: FreshCaseContext['create']
) {
    const drawn = drawnSeriesNodes(chart);
    expect(drawn, 'series nodes drawn').toBeGreaterThan(0);
    if (valid == null) return;
    const countFor = async (options: SeriesConformanceFixtureOptions) =>
        drawnSeriesNodes((await create(options)) as AgChartInstance);
    const expected = await countFor(valid);
    const full = mayKeep ? await countFor(fixture.options) : expected;
    expect(drawn, 'series nodes drawn, against the valid datums alone').toBeGreaterThanOrEqual(expected);
    expect(drawn, 'series nodes drawn, against every datum').toBeLessThanOrEqual(full);
}

function expectC14Warnings(warnings: string[], id: string, warningIds: string[], skipped: Set<C14Check>) {
    if (!skipped.has('other warnings')) {
        expect(warnings.filter((message) => !message.includes('invalid value'))).toEqual([]);
    }
    expect(new Set(warnings).size, 'distinct warnings').toBe(warnings.length);
    // A series may draw an invalid value as a gap without a warning, but not a missing position or optional value.
    const mustWarn = !skipped.has('must warn') && (id === 'position key' || OPTIONAL_KEY_OPTIONS.has(id));
    expect(warnings.length).toBeGreaterThanOrEqual(mustWarn ? 1 : 0);
    // One missing position is one invalid value, so each property id it breaks warns once.
    for (const warningId of skipped.has('warning id') ? [] : warningIds) {
        expect(
            warnings.filter((message) => message.includes(`/ ${warningId}]`)).length,
            `warnings for ${warningId}`
        ).toBe(1);
    }
}

interface C14Row {
    /** The option whose values are invalid, or `position key`. */
    id: string;
    options: SeriesConformanceFixtureOptions;
    /** The kind of invalid value in the row; none for a missing position. */
    kind?: InvalidKind;
    /** `options` without the datums the row makes invalid. */
    valid?: SeriesConformanceFixtureOptions;
    /** The property ids a warning must name. */
    warningIds: string[];
}

const C14_INVALID_DATUMS: FreshConformanceCase<C14Row> = {
    name: 'C14 null, undefined and invalid datums warn once and are dropped, or are kept as intended',
    // Without a numeric value or position key (organization, map-line-background) no datum can be made invalid.
    applies: (fixture) =>
        hasDatasets(fixture) && (numericKeysByOption(fixture.options).size > 0 || positionKey(fixture) != null),
    each: (fixture) => {
        const rows: Record<string, C14Row> = {};
        const datumCount = (options: SeriesConformanceFixtureOptions) =>
            datasetsOf(options).flatMap(withChildren).length;
        for (const [option, keys] of numericKeysByOption(fixture.options)) {
            const valid = mapDatasets(fixture.options, withoutInvalidated(keys));
            if (datumCount(valid) === datumCount(fixture.options)) {
                throw new Error(`C14 makes no ${option} value of ${fixture.seriesType} invalid`);
            }
            for (const kind of Object.keys(INVALID_VALUES) as InvalidKind[]) {
                rows[`${kind} ${option}`] = {
                    id: option,
                    options: mapDatasets(fixture.options, invalidateKeys(keys, kind)),
                    kind,
                    valid,
                    warningIds: [],
                };
            }
        }
        const position = positionKey(fixture);
        if (position != null) {
            for (const value of [null, undefined]) {
                rows[`${value} position key`] = {
                    id: 'position key',
                    options: mapDatasets(fixture.options, nullKey(position.key, value)),
                    valid: mapDatasets(fixture.options, (data) => data.filter((_, index) => index !== NULL_KEY_INDEX)),
                    warningIds: positionWarningIds(position.option),
                };
            }
        }
        if (Object.keys(rows).length === 0) throw new Error(`C14 has no rows for ${fixture.seriesType}`);
        return rows;
    },
    run: async ({ fixture, canvas, create, update }, { id, options, kind, valid, warningIds }) => {
        const skipped = new Set(
            defectsFor(fixture, id)
                .filter(({ values }) => values == null || (kind != null && values.includes(kind)))
                .flatMap((defect) => defect.checks ?? [])
        );
        const chart = await create(options);
        const keepsInvalid = kind != null && KEEPS_INVALID_VALUES.has(fixture.seriesType);
        const warnings = takeWarningMessages();
        expectC14Warnings(warnings, id, warningIds, skipped);
        if (keepsInvalid && !MAY_WARN_FOR_KEPT_VALUE[fixture.seriesType]?.includes(kind)) {
            expect(warnings, 'warnings for a value kept as intended').toEqual([]);
        }

        if (WITHOUT_DATUM_NODE_DATA.has(fixture.seriesType)) {
            await expectSeriesNodesBetween(chart, fixture, valid, mayKeepDatum(id), create);
        } else {
            const nodes = seriesWithData(options).reduce(
                (count, { index }) => count + nodeDatums(chart, index).length,
                0
            );
            if (!skipped.has('nodes')) expect(nodes, 'node datums').toBeGreaterThan(0);
            if (!skipped.has('kept')) {
                const kept = invalidValues(fixture, (index) => nodeDatums(chart, index));
                const given = invalidValues(fixture, (index) => seriesWithData(options)[index].data);
                if (keepsInvalid) expect(given, 'invalid values given').not.toEqual([]);
                expect(kept, 'datums kept with').toEqual(keepsInvalid ? given : []);
            }
            if (!skipped.has('dropped')) expect(droppedValidDatums(chart, options), 'valid datums dropped').toEqual([]);
        }
        const nanGeometry = NAN_GEOMETRY[fixture.seriesType];
        if (kind != null && nanGeometry?.kinds.includes(kind)) expectNaNGeometry(chart, nanGeometry.geometry);
        else if (!skipped.has('finite')) expectNoNonFiniteGeometry(chart);

        await chart.update(prepareTestOptions({ ...(options as AgChartOptions) }));
        expect(takeWarningMessages(), 'warnings repeated by a redraw').toEqual([]);

        // A datum dropped for its position draws as if it were never in the data.
        if (id === 'position key' && !skipped.has('pixels') && !FILLS_BY_DATUM_INDEX.has(fixture.seriesType)) {
            const drawn = canvas.snapshot();
            expectNonBlank(drawn);
            await update(chart, valid!);
            expectSamePixels(canvas.snapshot(), drawn);
        }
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
        const updated = defectsFor(fixture).some((defect) => defect.skipC15Update)
            ? fixture.options
            : fixture.alternative;
        const steps = (
            [
                { step: 'initial', state: fixture.options },
                { step: 'update', state: updated },
                { step: 'remove', state: withoutTrailingDatums(updated) },
            ] as const
        ).filter(({ state }, index, all) => state !== all[index - 1]?.state);
        const states = steps.map(({ state }) => prepare(state));
        const unanimated = UNANIMATED_STEPS[fixture.seriesType] ?? [];
        const animates = (index: number) => !unanimated.includes(steps[index].step);

        const chart = (await create(states[0], { animation: true })) as AgChartInstance;
        expect(frames.isAnimating(chart), 'animating initial').toBe(animates(0));
        for (let i = 1; i < states.length; i++) {
            const transition = async () => {
                await chart.update(states[i]);
                expect(frames.isAnimating(chart), `animating ${steps[i].step}`).toBe(animates(i));
            };
            // A step's end state is compared as the end of its own transition or, for the initial load, the start of the next;
            // a step that does not animate is compared too, as its update must still reach the static render.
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

/** `options` with the labels of its number axes hidden, so that only the series' pixels are compared. */
function withoutNumberAxisLabels(options: SeriesConformanceFixtureOptions): SeriesConformanceFixtureOptions {
    const hide = (axis: unknown) =>
        isDatum(axis) && axis.type === 'number'
            ? { ...axis, label: { ...(axis.label as object), enabled: false } }
            : axis;
    const { axes } = fieldsOf(options);
    if (Array.isArray(axes)) return Object.assign({ ...options }, { axes: axes.map(hide) });
    if (!isDatum(axes)) return options;
    return Object.assign(
        { ...options },
        { axes: Object.fromEntries(Object.keys(axes).map((id) => [id, hide(axes[id])])) }
    );
}

/** The numeric keys of `options` whose datums hold fewer than two distinct values. */
function keysWithoutDistinctValues(options: SeriesConformanceFixtureOptions): string[] {
    const datums = datasetsOf(options).flatMap(withChildren);
    return [...numericKeysByOption(options).values()]
        .flatMap((keys) => [...keys])
        .filter((key) => new Set(datums.map((datum) => datum[key]).filter((value) => value != null)).size < 2);
}

// One type per data path, which bigint values reach the same way within a family: cartesian on category, number and
// time axes, polar without and with axes, hierarchy, flow and map.
const C16_SERIES_TYPES = new Set(['bar', 'scatter', 'area', 'pie', 'radar-line', 'sunburst', 'sankey', 'map-marker']);

// Intended: with no format, a number axis groups the digits of bigint ticks but not of number ticks.
const C16_HIDDEN_NUMBER_AXIS_LABELS = new Set(['area', 'bar']);

const C16_BIGINT_DATA: FreshConformanceCase = {
    name: 'C16 bigint data renders the same pixels as the same data as numbers',
    applies: (fixture) => hasDatasets(fixture) && C16_SERIES_TYPES.has(fixture.seriesType),
    run: async ({ fixture, canvas, create, update }: FreshCaseContext) => {
        const options = C16_HIDDEN_NUMBER_AXIS_LABELS.has(fixture.seriesType)
            ? withoutNumberAxisLabels(fixture.options)
            : fixture.options;
        const numbers = integerData(options, (value) => value);
        // Rounding must not flatten a key, or the comparison would not see its values.
        expect(keysWithoutDistinctValues(numbers), 'keys with one value once rounded').toEqual(
            keysWithoutDistinctValues(options)
        );
        const chart = await create(numbers);
        const drawn = canvas.snapshot();
        expectNonBlank(drawn);
        await update(chart, integerData(options, BigInt));
        expectSamePixels(canvas.snapshot(), drawn);
    },
};

export const DATA_CONFORMANCE_CASES: FreshConformanceCase<any>[] = [
    C14_INVALID_DATUMS,
    C15_ANIMATION_END_STATE,
    C16_BIGINT_DATA,
];
