import { describe, expect, it } from 'vitest';

import {
    getPath,
    mergeDefaults,
    mergeDefaultsShallowOperations,
    mergeDefaultsWithOpaqueKeys,
    mergeWithOpaqueKeys,
} from './object';
import { isPlainObject } from './typeGuards';

describe('mergeDefaultsShallowOperations', () => {
    it('replaces an operation rather than merging into its arguments', () => {
        const merged = mergeDefaultsShallowOperations(
            { padding: { $applyPadding: { top: 1, bottom: 1 } } },
            { padding: { $applyPadding: { $if: [true, 5, 0] } } }
        );

        expect(merged.padding).toEqual({ $applyPadding: { top: 1, bottom: 1 } });
    });

    it('replaces an operation keyed differently from the one it outranks', () => {
        const merged = mergeDefaultsShallowOperations({ style: { $apply: [1] } }, { style: { $switch: [2] } });

        expect(merged.style).toEqual({ $apply: [1] });
    });

    it('keeps a lower-precedence operation when nothing outranks it', () => {
        const merged = mergeDefaultsShallowOperations({ other: 1 }, { style: { $apply: [1] } });

        expect(merged).toEqual({ other: 1, style: { $apply: [1] } });
    });

    it('lets a literal value replace an operation', () => {
        const merged = mergeDefaultsShallowOperations({ padding: 2 }, { padding: { $applyPadding: 0 } });

        expect(merged.padding).toBe(2);
    });

    it('still deep-merges objects holding no operation', () => {
        const merged = mergeDefaultsShallowOperations(
            { axes: { number: { nice: false } } },
            { axes: { number: { gridLine: { width: 2 } } } }
        );

        expect(merged.axes).toEqual({ number: { nice: false, gridLine: { width: 2 } } });
    });
});

describe('mergeDefaults', () => {
    it('merges through an operation key', () => {
        const merged = mergeDefaults(
            { padding: { $applyPadding: { top: 1 } } },
            { padding: { $applyPadding: { $if: [true, 5, 0] } } }
        );

        expect(merged.padding).toEqual({ $applyPadding: { top: 1, $if: [true, 5, 0] } });
    });
});

describe.each([
    ['mergeWithOpaqueKeys', mergeWithOpaqueKeys],
    ['mergeDefaultsWithOpaqueKeys', mergeDefaultsWithOpaqueKeys],
])('%s', (_name, mergeFn) => {
    const opaque = new Set(['context']);

    it('takes an opaque value whole from the higher-precedence source, at any depth', () => {
        const rootContext = { unit: 'kg' };
        const axisContext = { dp: 2 };
        const merged = mergeFn(
            opaque,
            { context: rootContext, axes: { y: { context: axisContext } } },
            { context: { unit: 'lb', colour: 'red' }, axes: { y: { context: { dp: 1, unit: 'kg' }, nice: true } } }
        );

        expect(merged.context).toBe(rootContext);
        expect(merged.axes.y.context).toBe(axisContext);
        expect(merged.axes.y.nice).toBe(true);
    });

    it('keeps a lower-precedence opaque value by reference when nothing outranks it', () => {
        const context = { unit: 'kg' };

        expect(mergeFn(opaque, { width: 1 }, { context }).context).toBe(context);
    });
});

describe('getPath', () => {
    it('reads a nested value by array or dotted path', () => {
        const object = { a: { b: { c: 1 } } };
        expect(getPath(object, ['a', 'b', 'c'])).toBe(1);
        expect(getPath(object, 'a.b.c')).toBe(1);
    });

    it('returns undefined rather than throwing when an intermediate is missing', () => {
        expect(getPath({ a: {} }, 'a.b.c')).toBeUndefined();
        expect(getPath(undefined, 'a.b')).toBeUndefined();
    });
});

describe('isPlainObject', () => {
    it('accepts object literals', () => {
        expect(isPlainObject({})).toBe(true);
        expect(isPlainObject({ a: 1 })).toBe(true);
    });

    it('rejects Object.prototype', () => {
        expect(isPlainObject(Object.prototype)).toBe(false);
    });
});
