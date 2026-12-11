/* eslint-disable sonarjs/deprecation -- asserts the deprecated names stay compatible */
import { describe, expectTypeOf, it } from 'vitest';

import type {
    AgFormatterParams,
    AgNumberFormatterParams,
    FormatterConfiguration,
    FormatterParams,
    NumberFormatterParams,
} from 'ag-charts-types';

type Datum = { value: number };
type Context = { id: string };

describe('formatter params type names', () => {
    it('keeps FormatterParams identical to AgFormatterParams', () => {
        expectTypeOf<FormatterParams>().toEqualTypeOf<AgFormatterParams>();
        expectTypeOf<FormatterParams<Datum, Context>>().toEqualTypeOf<AgFormatterParams<Datum, Context>>();
    });

    it('keeps NumberFormatterParams interchangeable with AgNumberFormatterParams', () => {
        expectTypeOf<NumberFormatterParams<Datum, Context>>().toMatchTypeOf<AgNumberFormatterParams<Datum, Context>>();
        expectTypeOf<AgNumberFormatterParams<Datum, Context>>().toMatchTypeOf<NumberFormatterParams<Datum, Context>>();
    });

    it('passes AgFormatterParams to formatter callbacks', () => {
        expectTypeOf<Extract<FormatterConfiguration<Datum, Context>, (...args: any[]) => any>>()
            .parameter(0)
            .toEqualTypeOf<AgFormatterParams<Datum, Context>>();
    });
});
