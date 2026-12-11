import type { AgChartOptions, AgGaugeOptions } from 'ag-charts-types';

type Datum = Record<string, unknown>;
type DatumArrayTransform = (data: Datum[]) => Datum[];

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

/** Gives each datum the numbers of the next one, so that the dataset keeps its shape, keys and range. */
const rotateNumbers: DatumArrayTransform = (data) =>
    data.map((datum, index) => {
        const next = data[(index + 1) % data.length];
        const rotated = { ...datum };
        for (const key of numericKeys(datum)) {
            const value = next[key];
            rotated[key] = typeof value === 'number' && data.length > 1 ? value : (datum[key] as number) / 2;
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

function withDatasets<O extends AgChartOptions | AgGaugeOptions>(options: O, transform: DatumArrayTransform): O {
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

/** `options` with another dataset of the same shape: each datum takes the numbers of the next. */
export const alternativeDataset = <O extends AgChartOptions | AgGaugeOptions>(options: O) =>
    withDatasets(options, rotateNumbers);

/** `options` with every datum but the first holding a null, undefined, NaN or string in place of a number. */
export const invalidDataset = <O extends AgChartOptions | AgGaugeOptions>(options: O) =>
    withDatasets(options, invalidateNumbers);
