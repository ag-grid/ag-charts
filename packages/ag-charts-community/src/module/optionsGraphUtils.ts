import { type ModuleScope, type PlainObject, SKIP_JS_BUILTINS, isNumber, isObjectLike } from 'ag-charts-core';

import type { PaletteType } from './coreModulesTypes';

/** Where a resolved option was set explicitly; a theme default has none. */
export type OptionSource = 'user' | 'override';

export interface VertexInterface {}

/** Override keys that style only the items whose `type` matches, ahead of the overrides shared by every item. */
export interface OverrideTypeKeys {
    types: ReadonlyArray<string>;
    type?: string;
}

export interface OptionsGraphInterface {
    readonly isDark: boolean;
    readonly palette: PlainObject;
    readonly paletteType: PaletteType;
    readonly moduleRegistry: ModuleScope;

    addEdge(from: VertexInterface, to: VertexInterface, edge?: string): void;
    addVertex(value: unknown): VertexInterface;
    mergeConditionalBranch(dest: VertexInterface, branch: VertexInterface): void;
    dangerouslyGetUserOption(path: Array<string>): unknown;
    dangerouslyGetThemeOverride(path: Array<string>): unknown;
    findNeighbour(vertex: VertexInterface, edge: string): unknown;
    findNeighbourValue(vertex: VertexInterface, edge: string): unknown;
    findNeighbourWithValue(vertex: VertexInterface, value: unknown, edge?: string): VertexInterface | undefined;
    findVertexAtPath(path: Array<string>): VertexInterface | undefined;
    getResolvedPath(path: Array<string>): unknown;
    getParamValue(path: string): unknown;
    getPathArray(vertex: VertexInterface): Array<string>;
    getPresetValue(path: Array<string>): unknown;
    getVertexValue(vertex: VertexInterface): unknown;
    graftAndResolveOrphan(context: VertexInterface, branch: VertexInterface): unknown;
    graftAndResolveOrphanValue(
        context: VertexInterface,
        ontoObject: unknown,
        path?: string,
        value?: unknown,
        edgeValue?: string
    ): unknown;
    graftConfig(target: VertexInterface, configPathArray: Array<string>, ignorePaths: Set<string>): void;
    graftLeadConfig(target: VertexInterface, entryPathArray: Array<string>, ignorePaths: Set<string>): void;
    graftObject(
        target: VertexInterface,
        object: PlainObject,
        overridesPathArrays?: Array<Array<string> | undefined>,
        edgeValue?: string,
        typeKeys?: OverrideTypeKeys,
        userSource?: boolean
    ): void;
    graftValue(
        target: VertexInterface,
        path: string,
        ontoObject: unknown,
        value: unknown,
        edgeValue?: string,
        userSource?: boolean
    ): void;
    getOptionSource(path: Array<string>): OptionSource | undefined;
    hasThemeOverride(path: Array<string>): boolean;
    hasUserOption(path: Array<string>): boolean;
    hasUserParam(name: string): boolean;
    neighboursWithEdgeValue(vertex: VertexInterface, edge: string): Array<VertexInterface> | undefined;
    prune(vertex: VertexInterface, edges: Array<string>): void;
    removeEdges(vertex: VertexInterface, edge: string): void;
    resolveValue$1(path: Array<string>): unknown;
    resolveVertexValue(vertex: VertexInterface, valueVertex: VertexInterface): unknown;
    setResolveFresh(fresh: boolean): void;
    /** Warn through the resolving chart's logger, deferring warnings raised before any resolve. */
    warnOnce(message: string): void;
}

// The edge that connects two options keys, e.g. `parent` to `child` in the object `{ parent: { child: 'some value' } }`.
export const PATH_EDGE = 'path';

// The edge that connects an option key to its accumulated path string array.
export const PATH_ARRAY_EDGE = 'pathArray';

// The edges that connect an option key to its potential values from different sources.
export const DEFAULTS_EDGE = 'default';
export const OVERRIDES_EDGE = 'override';
export const USER_OPTIONS_EDGE = 'user';
export const USER_PARTIAL_OPTIONS_EDGE = 'userPartial';

// The edges a `$clone` grafts the parts of its value that came from a theme override or default onto.
export const CLONE_OVERRIDES_EDGE = 'cloneOverride';
export const CLONE_DEFAULTS_EDGE = 'cloneDefault';

// The edge that connects an option key, whose value is an operation, to its operation.
export const OPERATION_EDGE = 'operation';
export const OPERATION_VALUE_EDGE = 'operationValue';

// The edge that connects an option key, whose value is an operation, to all other option keys which are shallow
// dependencies of the operation, e.g. `{ $path: './other' }` will have a single dependency on its sibling. If
// the value at `other` is also an operation, then original vertex will _not_ be connected to the deep
// dependencies of `other`.
export const DEPENDENCY_EDGE = 'dependency';

// The edges that connect a branch to a potential auto-enable value.
export const AUTO_ENABLE_EDGE = 'autoEnable';
export const AUTO_ENABLE_VALUE_EDGE = 'autoEnableValue';

// The edge that tracks if children should be pruned from the graph by edge value when resolving.
export const PRUNE_EDGE = 'prune';

// The edge that tracks the source edge of the children of an array, used to prevent merging user values over defaults.
export const CHILDREN_SOURCE_EDGE = 'childrenSource';

export function isRatio(value: unknown): value is number {
    return isNumber(value) && value >= 0 && value <= 1;
}

// Opaque user pass-through payloads, never descended into — so a user-supplied cycle in one of
// them (e.g. `context` holding a self-referential object) cannot overflow an options walk.
export const SHALLOW_OPTION_KEYS = new Set<string>(['context', 'data', 'topology']);

export function pathEntersShallowKey(path: string[]) {
    return path.some((part) => SHALLOW_OPTION_KEYS.has(part));
}

// An ancestor path resolves to an object that still carries its opaque branches, so strip them from
// anything handed to an operator — otherwise `$path: '/series/0'` leaks the series' `data` wholesale.
export function excludeShallowKeys(value: unknown): unknown {
    if (Array.isArray(value)) {
        return value.map(excludeShallowKeys);
    }
    if (isObjectLike(value)) {
        const result: PlainObject = {};
        for (const key of Object.keys(value)) {
            if (SHALLOW_OPTION_KEYS.has(key)) continue;
            result[key] = excludeShallowKeys((value as PlainObject)[key]);
        }
        return result;
    }
    return value;
}

export function hasPathSafe(object: PlainObject, path: string[]) {
    let result = object;
    for (const part of path) {
        // Own keys of plain objects/arrays only, so a path can't escape the options tree into host/runtime values.
        if (!isObjectLike(result) || !Object.hasOwn(result, part)) return false;
        result = result[part as any];
    }
    return true;
}

/** As {@link hasPathSafe}, but an object found where a list index is expected is a template for every item. */
export function hasTemplatePathSafe(object: PlainObject, path: string[]) {
    let result: unknown = object;
    for (const part of path) {
        if (!isObjectLike(result)) return false;
        if (!Object.hasOwn(result, part)) {
            if (Array.isArray(result) || !isListIndex(part)) return false;
            continue;
        }
        result = (result as PlainObject)[part];
    }
    return true;
}

export function getPathSafe(object: PlainObject, path: string[]) {
    let result = object;
    for (const part of path) {
        if (!isObjectLike(result) || !Object.hasOwn(result, part)) return;
        result = result[part as any];
    }
    return result as unknown;
}

export function setPathSafe(object: PlainObject, path: (string | number)[], value: unknown) {
    const pathLength = path.length;
    if (pathLength === 0) return;

    let result = object;
    const lastIndex = pathLength - 1;
    const lastPart = path[lastIndex];
    if (SKIP_JS_BUILTINS.has(lastPart as string)) return;

    for (let i = 0; i < lastIndex; i++) {
        const part = path[i];
        if (SKIP_JS_BUILTINS.has(part as string)) return;
        const nextPart = path[i + 1];
        let currentValue = result[part];

        if (currentValue == null || !isObjectLike(currentValue)) {
            // A string default overridden by an object user value leaves a non-object parent, so create the container.
            currentValue = Number.isNaN(Number(nextPart)) ? {} : [];
            result[part] = currentValue;
        }

        result = currentValue;
    }

    result[lastPart] = value;
}

const DIGITS_ONLY_REGEX = /^\d+$/;

/** Whether a path segment addresses a list item. */
export function isListIndex(part: string) {
    return DIGITS_ONLY_REGEX.test(part);
}

export function getPathLastIndexIndex(pathArray: Array<string>, offset: number = 0) {
    let count = 0;
    // Manual loop from end is faster than findLastIndex + Number conversion
    for (let i = pathArray.length - 1; i >= 0; i--) {
        const part = pathArray[i];
        // Regex test for digits-only is faster than Number() + Number.isNaN()
        if (DIGITS_ONLY_REGEX.test(part)) {
            count++;
            if (count > offset) return i;
        }
    }
    return -1;
}

export function getPathLastIndex(pathArray: Array<string>, offset: number = 0) {
    const indexIndex = getPathLastIndexIndex(pathArray, offset);
    return Number(pathArray[indexIndex]);
}

export function resolvePath(currentPath: string[], path: string, variables?: PlainObject) {
    const relativePathParts = path.split('/');
    let resolvedPath = [...currentPath];
    if (path.startsWith('/')) {
        resolvedPath = [];
        relativePathParts.shift();
    }

    let prevPartWasTwoDots = false;
    for (const part of relativePathParts) {
        if (part === '..') {
            resolvedPath.pop();
            if (!prevPartWasTwoDots) resolvedPath.pop();
        } else if (part === '.') {
            resolvedPath.pop();
        } else if (part === '$index') {
            const index = getPathLastIndex(currentPath);
            if (Number.isNaN(index)) return UNRESOLVABLE_PATH;
            resolvedPath.push(`${index}`);
        } else if (part === '$prevIndex') {
            const index = getPathLastIndex(currentPath);
            if (Number.isNaN(index) || Number(index) <= 0) return UNRESOLVABLE_PATH;
            resolvedPath.push(`${Number(index) - 1}`);
        } else if (part.startsWith('$')) {
            const variable = variables?.[part.slice(1)];
            if (variable == null) return UNRESOLVABLE_PATH;
            resolvedPath.push(variable);
        } else if (part.length !== 0) {
            resolvedPath.push(part);
        }

        prevPartWasTwoDots = part === '..';
    }

    return resolvedPath;
}

export const UNRESOLVABLE_PATH = Symbol('unresolvable-path');
export const RESOLVED_TO_BRANCH = Symbol('resolved-to-branch');

const COLOR_OPTION_KEYS = new Set(['fill', 'stroke', 'color', 'fills', 'strokes', 'colors']);
const COLOR_OPTION_KEY_REGEX = /(?:Colors?|Fills?|Strokes?|ColorRange)$/;

/** Whether an option key holds a colour, or a list of colours, so a `var(--…)` value there is a CSS variable. */
export function isColorOptionKey(key: string) {
    return COLOR_OPTION_KEYS.has(key) || COLOR_OPTION_KEY_REGEX.test(key);
}

/**
 * Whether the nearest named segment of `pathArray` is a colour option key. A path with no named segment is treated as
 * a colour location, as its key is unknown.
 */
export function isColorOptionPath(pathArray: Array<string>) {
    for (let i = pathArray.length - 1; i >= 0; i--) {
        const part = pathArray[i];
        if (!DIGITS_ONLY_REGEX.test(part)) return isColorOptionKey(part);
    }
    return true;
}
