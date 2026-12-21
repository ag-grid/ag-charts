import type { Intersection, PlainObject } from '../types/global';
import { entries } from './iterators';
import { isArray, isObject, isPlainObject } from './typeGuards';

type FalsyType = false | null | undefined;

export function strictObjectKeys<O extends object>(o: O): (keyof O)[] {
    return Object.keys(o) as (keyof O)[];
}

export function objectsEqual(a: unknown, b: unknown): boolean {
    if (Array.isArray(a)) {
        if (!Array.isArray(b)) return false;
        if (a.length !== b.length) return false;

        return a.every((av, i) => objectsEqual(av, b[i]));
    } else if (isPlainObject(a)) {
        if (!isPlainObject(b)) return false;

        return objectsEqualWith(a, b, objectsEqual);
    }

    return a === b;
}

export function objectsEqualWith<T extends PlainObject>(a: T, b: T, cmp: (a: T, b: T) => boolean): boolean {
    if (Object.is(a, b)) return true;
    for (const key of Object.keys(b)) {
        if (!(key in a)) return false;
    }
    for (const key of Object.keys(a)) {
        if (!(key in b)) return false;
        if (!cmp(a[key], b[key])) return false;
    }
    return true;
}

/**
 * Merge objects from left to right, with left-most properties having highest precedent.
 *
 * NOTE: `undefined` values take lower priority than actual values irrespective of precedent.
 */
export function mergeDefaults<TSource extends PlainObject, TArgs extends (TSource | FalsyType)[]>(
    ...sources: TArgs
): Intersection<Exclude<TArgs[number], FalsyType>>;
export function mergeDefaults<TSameSource extends PlainObject>(...sources: (TSameSource | undefined)[]): TSameSource;
export function mergeDefaults<TSource extends PlainObject, TArgs extends (TSource | FalsyType)[]>(...sources: TArgs) {
    return mergeSources(sources) as Intersection<Exclude<TArgs[number], FalsyType>>;
}

/**
 * As {@link mergeDefaults}, but an object holding an options-graph operation — any `$`-prefixed key,
 * a prefix reserved for them — is indivisible: the higher-precedence side replaces it rather than
 * merging into its arguments. Merging two operations at one path would otherwise produce an object
 * carrying both, which resolves to neither.
 */
export function mergeDefaultsShallowOperations<TSource extends PlainObject, TArgs extends (TSource | FalsyType)[]>(
    ...sources: TArgs
): Intersection<Exclude<TArgs[number], FalsyType>>;
export function mergeDefaultsShallowOperations<TSameSource extends PlainObject>(
    ...sources: (TSameSource | undefined)[]
): TSameSource;
export function mergeDefaultsShallowOperations<TSource extends PlainObject, TArgs extends (TSource | FalsyType)[]>(
    ...sources: TArgs
) {
    return mergeSources(sources, '$') as Intersection<Exclude<TArgs[number], FalsyType>>;
}

/**
 * As {@link mergeDefaults}, but a value under any key in `opaqueKeys`, at any depth, is replaced by the
 * higher-precedence side rather than merged into.
 */
export function mergeDefaultsWithOpaqueKeys<TSource extends PlainObject, TArgs extends (TSource | FalsyType)[]>(
    opaqueKeys: ReadonlySet<string>,
    ...sources: TArgs
) {
    return mergeSources(sources, undefined, opaqueKeys) as Intersection<Exclude<TArgs[number], FalsyType>>;
}

// OPTIMIZATION: a well-formed operation holds exactly one key, so only the first key can carry the
// prefix — an object with siblings alongside it is not an operation.
function hasKeyWithPrefix(value: PlainObject, prefix: string) {
    return Object.keys(value)[0]?.startsWith(prefix) === true;
}

/** An object holding a key prefixed with `opaquePrefix`, or under a key in `opaqueKeys`, is replaced, not merged into. */
function mergeSources(
    sources: ArrayLike<unknown>,
    opaquePrefix?: string,
    opaqueKeys?: ReadonlySet<string>
): PlainObject {
    const target: PlainObject = {};

    for (let i = 0; i < sources.length; i++) {
        const source = sources[i];
        if (!isObject(source)) continue;

        const keys = Object.keys(source);

        for (const key of keys) {
            const targetValue = target[key];
            const sourceValue = source[key];

            if (
                isPlainObject(targetValue) &&
                isPlainObject(sourceValue) &&
                opaqueKeys?.has(key) !== true &&
                (opaquePrefix == null ||
                    (!hasKeyWithPrefix(targetValue, opaquePrefix) && !hasKeyWithPrefix(sourceValue, opaquePrefix)))
            ) {
                target[key] = mergeSources([targetValue, sourceValue], opaquePrefix, opaqueKeys);
            } else {
                target[key] ??= sourceValue;
            }
        }
    }

    return target;
}

/**
 * Merge objects from left to right, with left-most properties having highest precedent.
 */
export function merge<TSource extends PlainObject, TArgs extends (TSource | FalsyType)[]>(...sources: TArgs) {
    return mergeReplacing(sources) as Intersection<Exclude<TArgs[number], FalsyType>>;
}

/**
 * As {@link merge}, but a value under any key in `opaqueKeys`, at any depth, is taken whole from the
 * highest-precedence source that has the key rather than merged into. Keys match by name alone, so a
 * caller relies on every key of that name holding an opaque value; one added later becomes opaque silently.
 */
export function mergeWithOpaqueKeys<TSource extends PlainObject, TArgs extends (TSource | FalsyType)[]>(
    opaqueKeys: ReadonlySet<string>,
    ...sources: TArgs
) {
    return mergeReplacing(sources, opaqueKeys) as Intersection<Exclude<TArgs[number], FalsyType>>;
}

function mergeReplacing(sources: ArrayLike<unknown>, opaqueKeys?: ReadonlySet<string>): PlainObject {
    const target: PlainObject = {};

    for (let i = 0; i < sources.length; i++) {
        const source = sources[i];
        if (!isObject(source)) continue;

        const keys = Object.keys(source);

        for (const key of keys) {
            if (isPlainObject(target[key]) && isPlainObject(source[key]) && opaqueKeys?.has(key) !== true) {
                target[key] = mergeReplacing([target[key], source[key]], opaqueKeys);
            } else if (!(key in target)) {
                target[key] ??= source[key];
            }
        }
    }

    return target;
}

export function mergeArrayDefaults<T extends PlainObject>(dataArray: T[], ...itemDefaults: T[]) {
    if (itemDefaults != null && isArray(dataArray)) {
        return dataArray.map((item) => mergeDefaults(item, ...itemDefaults));
    }
    return dataArray;
}

export function mapValues<T extends PlainObject, R>(
    object: T,
    mapper: (value: T[keyof T], key: keyof T, object: T) => R
) {
    const result = {} as Record<keyof T, R>;
    for (const [key, value] of entries(object)) {
        result[key] = mapper(value, key, object);
    }
    return result;
}

export function without<T, K extends keyof T | string>(object: T | undefined, keys: readonly K[]): Omit<T, K>;
export function without(object: object | undefined, keys: readonly string[]): object;
export function without(object: object | undefined, keys: readonly string[]) {
    const clone = { ...object };
    for (const key of keys) {
        delete clone[key as keyof object];
    }
    return clone;
}

export function pick<T, K extends keyof T>(object: T | undefined, keys: readonly K[]): Pick<T, K>;
export function pick(object: object | undefined, keys: readonly string[]): object;
export function pick(object: object | undefined, keys: readonly string[]) {
    if (object == null) return;
    const picked = {};
    for (const key of keys) {
        if (Object.hasOwn(object, key)) {
            picked[key as keyof object] = object[key as keyof object];
        }
    }
    return picked;
}

export function every<T, K extends keyof T>(object: T | undefined, fn: (key: K, value: unknown) => boolean): boolean;
export function every(object: object | undefined, fn: (key: string, value: unknown) => boolean): boolean;
export function every(object: object | undefined, fn: (key: string, value: unknown) => boolean): boolean {
    if (object == null) return true;
    for (const [key, value] of entries(object)) {
        if (!fn(key, value)) return false;
    }
    return true;
}

export function fromPairs<K extends string>(pairs?: Array<[K, any]>): Record<K, any> {
    const object = {} as Record<K, any>;
    if (pairs == null) return object;
    for (const [key, value] of pairs) {
        object[key] = value;
    }
    return object;
}

export function getPath(object: object | undefined, path: string | string[]) {
    const pathArray = isArray(path) ? path : path.split('.');
    return pathArray.reduce<any>((value, pathKey) => value?.[pathKey], object);
}

export const SKIP_JS_BUILTINS = new Set(['__proto__', 'constructor', 'prototype']);

export function setPath(object: object, path: string | string[], newValue: unknown) {
    const pathArray = isArray(path) ? path.slice() : path.split('.');
    const lastKey = pathArray.pop()!;
    if (pathArray.some((p) => SKIP_JS_BUILTINS.has(p))) return;

    const lastObject = pathArray.reduce<any>((value, pathKey) => value[pathKey], object);
    lastObject[lastKey] = newValue;
    return lastObject[lastKey];
}

// Similar to Object.assign, but only copy an explicit set of keys.
export function partialAssign<T>(keysToCopy: (keyof T)[], target: T, source?: Partial<T>): T {
    if (source === undefined) {
        return target;
    }

    for (const key of keysToCopy) {
        const value: T[keyof T] | undefined = source[key];
        if (value !== undefined) {
            target[key] = value;
        }
    }

    return target;
}

export function assignIfNotStrictlyEqual<T extends object>(target: T, source: T): T;
export function assignIfNotStrictlyEqual<T extends object>(target: T, source: T, keys: readonly string[]): T;
export function assignIfNotStrictlyEqual<T extends object>(target: T, source: T, keys?: readonly string[]): T {
    // Object.keys() + indexed loop is faster than for-in (avoids prototype chain traversal)
    // When keys are provided, skip Object.keys() allocation entirely
    const sourceKeys = keys ?? Object.keys(source);
    for (let i = 0, len = sourceKeys.length; i < len; i++) {
        const key = sourceKeys[i] as keyof T;
        const newValue = source[key];
        if (target[key] !== newValue) {
            target[key] = newValue;
        }
    }
    return target;
}

export function deepFreeze<T>(obj: T): T {
    if (obj == null || typeof obj !== 'object' || !isPlainObject(obj)) {
        return obj;
    }

    // Freeze the current object
    Object.freeze(obj);

    // Get all properties of the object
    for (const prop of Object.getOwnPropertyNames(obj)) {
        const value = (obj as any)[prop];

        // If the value is an object, and not null, and hasn't already been frozen, recursively freeze it
        if (value !== null && (typeof value === 'object' || typeof value === 'function') && !Object.isFrozen(value)) {
            deepFreeze(value);
        }
    }

    return obj;
}

export function isObjectWithProperty<K extends string>(obj: unknown, key: K): obj is { [key in K]: unknown } {
    return isPlainObject(obj) && key in obj;
}

export function isObjectWithStringProperty<K extends string>(obj: unknown, key: K): obj is { [key in K]: string } {
    return isObjectWithProperty(obj, key) && typeof obj[key] === 'string';
}
