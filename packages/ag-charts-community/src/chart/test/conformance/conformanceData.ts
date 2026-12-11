import type { AgChartOptions, AgGaugeOptions } from 'ag-charts-types';

export type Datum = Record<string, unknown>;
export type DatumArrayTransform = (data: Datum[]) => Datum[];

/**
 * A copy of `value` with every plain object and array copied, deeply; functions, dates and other class instances are
 * shared. Options hold formatters and dates, which `structuredClone` cannot copy or would change.
 */
export function copyOptions<T>(value: T): T {
    if (Array.isArray(value)) return value.map(copyOptions) as T;
    if (value == null || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return value;
    const copy: Record<string, unknown> = {};
    for (const key of Object.keys(value)) copy[key] = copyOptions((value as Record<string, unknown>)[key]);
    return copy as T;
}

const INVALID_VALUES = [null, undefined, Number.NaN, 'invalid'];

const isDatum = (value: unknown): value is Datum => typeof value === 'object' && value != null && !Array.isArray(value);
const numericKeys = (datum: Datum) => Object.keys(datum).filter((key) => typeof datum[key] === 'number');

/** Applies `transform` to every array of datums, the nested `children` of a hierarchy included. */
function mapDatumArrays(data: unknown, transform: DatumArrayTransform): unknown {
    if (!Array.isArray(data) || !data.every(isDatum)) return data;
    return transform(data).map((datum) =>
        Array.isArray(datum.children) ? { ...datum, children: mapDatumArrays(datum.children, transform) } : datum
    );
}

/**
 * Gives each datum the numbers of the next one, and halves those of every other datum, so that the dataset keeps its
 * shape and keys but changes both the order and the values: a series whose picture ignores datum order still changes.
 */
const rotateAndScaleNumbers: DatumArrayTransform = (data) =>
    data.map((datum, index) => {
        const next = data[(index + 1) % data.length];
        const scale = index % 2 === 1 ? 0.5 : 1;
        const rotated = { ...datum };
        for (const key of numericKeys(datum)) {
            const value = next[key];
            rotated[key] = (typeof value === 'number' && data.length > 1 ? value : (datum[key] as number) / 2) * scale;
        }
        return rotated;
    });

/** Leaves the first datum whole, and gives every other one a null, undefined, NaN or string in place of a number. */
const invalidateNumbers: DatumArrayTransform = (data) =>
    data.map((datum, index) => {
        const keys = numericKeys(datum);
        if (index === 0 || keys.length === 0) return datum;
        return { ...datum, [keys[index % keys.length]]: INVALID_VALUES[index % INVALID_VALUES.length] };
    });

/**
 * `options` with `transform` applied to every array of datums: the chart's `data`, each series' `data` and the nested
 * `children` of a hierarchy. A gauge's `value` goes through it as the second of two datums, `{ value }`.
 */
export function mapDatasets<O extends AgChartOptions | AgGaugeOptions>(options: O, transform: DatumArrayTransform): O {
    const result: any = { ...options };
    if ('data' in options) result.data = mapDatumArrays(options.data, transform);
    if ('series' in options && Array.isArray(options.series)) {
        result.series = options.series.map((series: any) =>
            'data' in series ? { ...series, data: mapDatumArrays(series.data, transform) } : series
        );
    }
    if ('value' in options && typeof options.value === 'number') {
        result.value = transform([{ value: options.value / 2 }, { value: options.value }])[1].value;
    }
    return result;
}

/** `options` with another dataset of the same shape: each datum takes the numbers of the next, every other one halved. */
export const alternativeDataset = <O extends AgChartOptions | AgGaugeOptions>(options: O) =>
    mapDatasets(options, rotateAndScaleNumbers);

/** `options` with every datum but the first holding a null, undefined, NaN or string in place of a number. */
export const invalidDataset = <O extends AgChartOptions | AgGaugeOptions>(options: O) =>
    mapDatasets(options, invalidateNumbers);

type OptionsObject = Record<string, any>;

/** `object` with `{ enabled: true }` merged in at the dotted `path`, copying each object on the way. */
function enableAt(object: OptionsObject, [key, ...rest]: string[]): OptionsObject {
    const value: OptionsObject = { ...object[key] };
    return { ...object, [key]: rest.length === 0 ? { ...value, enabled: true } : enableAt(value, rest) };
}

/**
 * `options` with the label option at each dotted path, such as `label` or `item.positive.label`, enabled on every
 * series, and with `keys` set on every series, such as a `labelKey` that a label needs to draw. A gauge has no series,
 * so its paths and keys apply to the options themselves.
 */
export function enableLabels<O extends AgChartOptions | AgGaugeOptions>(
    options: O,
    paths: string[],
    keys: Record<string, string> = {}
): O {
    const enable = (target: OptionsObject) =>
        paths.reduce((result, path) => enableAt(result, path.split('.')), { ...target, ...keys });
    if (!('series' in options) || !Array.isArray(options.series)) return enable(options) as O;
    return { ...options, series: options.series.map(enable) };
}
