import {
    Color,
    Debug,
    ModuleRegistry,
    type PlainObject,
    circularSliceArray,
    clamp,
    cycledValue,
    isArray,
    isBoolean,
    isDate,
    isEmptyObject,
    isFunction,
    isGradientFill,
    isImageFill,
    isLineDashName,
    isNumber,
    isObject,
    isObjectLike,
    isPatternFill,
    isPlainObject,
    isSolidFill,
    isString,
    isThemeOriginOperator,
    rescaleLineDash,
    scaleLineDashName,
    without,
} from 'ag-charts-core';

import { isCssColorExpression } from './cssColorResolver';
import {
    CLONE_DEFAULTS_EDGE,
    CLONE_OVERRIDES_EDGE,
    DEFAULTS_EDGE,
    DEPENDENCY_EDGE,
    OPERATION_EDGE,
    OVERRIDES_EDGE,
    type OptionSource,
    type OptionsGraphInterface,
    PATH_EDGE,
    PRUNE_EDGE,
    RESOLVED_TO_BRANCH,
    UNRESOLVABLE_PATH,
    USER_OPTIONS_EDGE,
    USER_PARTIAL_OPTIONS_EDGE,
    type VertexInterface,
    getPathLastIndex,
    getPathSafe,
    isRatio,
    pathEntersShallowKey,
    resolvePath,
    setPathSafe,
} from './optionsGraphUtils';

export type Operation =
    | ChartOperation
    | ColorOperation
    | FontOperation
    | LocationOperation
    | LogicOperation
    | NumericOperation
    | TransformOperation;

type OperationFns =
    | {
          dependencies?: OperationDependenciesFactory;
          resolve: OperationResolver;
      }
    | OperationResolver;

type OperationDependenciesFactory = (
    graph: OptionsGraphInterface,
    vertex: VertexInterface,
    values: Array<VertexInterface>
) => void;

type OperationResolver = (
    graph: OptionsGraphInterface,
    vertex: VertexInterface,
    values: Array<VertexInterface>
) => unknown;

/** The arguments an operation takes once a theme's value is set over it, or `undefined` for the value to replace it. */
type ThemeValueMerge = (
    value: unknown,
    args: ReadonlyArray<any>,
    merge: (value: PlainObject, defaultValue: any) => unknown
) => Array<unknown> | undefined;

interface TransformOperationDefinition {
    resolve: OperationResolver;
    /** How a theme's own value combines with a series or module default that is this operation. */
    themeValue: ThemeValueMerge | 'replace';
}

export function getOperation(
    value: unknown,
    warnings: Pick<OptionsGraphInterface, 'warnOnce'>,
    keys?: Array<string>,
    userSource = false
): { operation: Operation; values: Array<any> } | null | undefined {
    if (value == null || typeof value !== 'object' || Array.isArray(value)) return;

    keys ??= Object.keys(value);
    if (keys.length === 0) return;

    const publicOperation = getPublicOperation(value, warnings, keys);
    if (publicOperation) return publicOperation;

    const operation = keys[0] as Operation;
    if (!operationTypes.has(operation)) return;
    // `null` marks a private operator from a user source, which must not be interpreted.
    if (userSource && !isThemeOriginOperator(value)) return null;
    return {
        operation,
        values: Array.isArray((value as PlainObject)[operation])
            ? (value as PlainObject)[operation]
            : [(value as PlainObject)[operation]],
    };
}

// Translate public-facing Grid compatible operations into Charts options graph operations.
function getPublicOperation(
    value: object,
    warnings: Pick<OptionsGraphInterface, 'warnOnce'>,
    keys: Array<string>
): { operation: Operation; values: Array<any> } | undefined {
    //  `{ ref: string; mix?: number; onto?: string }`
    if ('ref' in value && typeof value.ref === 'string') {
        // If a public operation is applied to a value that has a default private operation, then the private
        // operation will also be merged into the object as the last key. It can be safely ignored.
        let privateOperation = 0;
        const lastKey = keys.at(-1);
        if (lastKey != null && operationTypes.has(lastKey)) {
            privateOperation = 1;
        }

        if (keys.length === 1 + privateOperation) {
            return { operation: LocationOperation.Ref, values: [value.ref] };
        }

        if ('mix' in value && typeof value.mix === 'number') {
            if (keys.length === 2 + privateOperation) {
                return { operation: ColorOperation.Opacity, values: [{ $ref: value.ref }, clamp(0, value.mix, 1)] };
            }

            const ratio = 1 - clamp(0, value.mix, 1);

            if (
                'onto' in value &&
                typeof value.onto === 'string' &&
                'ontoColor' in value &&
                typeof value.ontoColor === 'string' &&
                keys.length === 4 + privateOperation
            ) {
                warnings.warnOnce('`onto` and `ontoColor` are mutually exclusive, ignoring `ontoColor`.');
                return { operation: ColorOperation.Mix, values: [{ $ref: value.ref }, { $ref: value.onto }, ratio] };
            }

            if ('onto' in value && typeof value.onto === 'string' && keys.length === 3 + privateOperation) {
                return { operation: ColorOperation.Mix, values: [{ $ref: value.ref }, { $ref: value.onto }, ratio] };
            }

            // Pass the raw `ontoColor` (not `{ $ref }`) so a literal reaches `Color.fromString` and a `var(--…)` is
            // swapped for its computed colour by `resolveCssColor`.
            if ('ontoColor' in value && typeof value.ontoColor === 'string' && keys.length === 3 + privateOperation) {
                return { operation: ColorOperation.Mix, values: [{ $ref: value.ref }, value.ontoColor, ratio] };
            }
        }
    }
}

function getOperationTargetVertex(graph: OptionsGraphInterface, vertex: VertexInterface, valueVertex: VertexInterface) {
    const operation = getOperation(graph.getVertexValue(valueVertex), graph);

    switch (operation?.operation) {
        case LocationOperation.Path: {
            const [relativePath] = operation.values;
            const pathArray = graph.getPathArray(vertex);
            const path = resolvePath(pathArray, relativePath);
            if (path === UNRESOLVABLE_PATH) return;
            return graph.findVertexAtPath(path);
        }

        case TransformOperation.Value:
            return vertex;
    }
}

// --- CHART ---

enum ChartOperation {
    HasSeriesType = '$hasSeriesType',
    IsChartType = '$isChartType',
    IsPackageType = '$isPackageType',
    IsSeriesType = '$isSeriesType',
    LightDark = '$lightDark',
}

const chartOperations: Record<ChartOperation, OperationFns> = {
    $hasSeriesType: { dependencies: seriesTypeDependencyFactory, resolve: hasSeriesTypeOperation },
    $isChartType: { dependencies: seriesTypeDependencyFactory, resolve: isChartTypeOperation },
    $isPackageType: isPackageTypeOperation,
    $isSeriesType: { dependencies: seriesTypeDependencyFactory, resolve: isSeriesTypeOperation },
    $lightDark: lightDarkOperation,
};

function isPackageTypeOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [valueVertex] = values;
    const value = graph.resolveVertexValue(vertex, valueVertex);
    const isEnterprise = ModuleRegistry.isEnterprise();
    if (value === 'enterprise') return isEnterprise;
    if (value === 'community') return !isEnterprise;
    return false;
}

function lightDarkOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [lightVertex, darkVertex] = values;
    const branchVertex = graph.isDark ? darkVertex : lightVertex;
    if (branchVertex == null) return;

    return resolveConditionalBranch(graph, vertex, branchVertex);
}

function seriesTypeDependencyFactory(
    graph: OptionsGraphInterface,
    vertex: VertexInterface,
    _values: Array<VertexInterface>
) {
    const dependencyVertex = graph.findVertexAtPath(['series', '0', 'type']);
    if (dependencyVertex) {
        graph.addEdge(vertex, dependencyVertex, DEPENDENCY_EDGE);
    }
}

function hasSeriesTypeOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [valueVertex] = values;
    const value = graph.resolveVertexValue(vertex, valueVertex);
    const series = graph.getResolvedPath(['series']);
    if (!Array.isArray(series)) return false;
    for (const s of series) {
        if (s.type === value) return true;
    }
    return false;
}

function isSeriesTypeOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [valueVertex] = values;
    const value = graph.resolveVertexValue(vertex, valueVertex);
    const seriesType = graph.getResolvedPath(['series', '0', 'type']);
    return seriesType === value;
}

function isChartTypeOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [valueVertex] = values;
    const value = graph.resolveVertexValue(vertex, valueVertex);
    const seriesType = graph.getResolvedPath(['series', '0', 'type']);
    if (typeof seriesType !== 'string') return false;

    const seriesModule = graph.moduleRegistry.getSeriesModule(seriesType);
    if (seriesModule == null) return false;

    switch (value) {
        case 'cartesian':
            return seriesModule.chartType === 'cartesian';
        case 'polar':
            return seriesModule.chartType === 'polar';
        case 'standalone':
            return seriesModule.chartType === 'standalone';
    }

    return false;
}

// --- COLOR ---

enum ColorOperation {
    ForegroundBackgroundMix = '$foregroundBackgroundMix',
    ForegroundOpacity = '$foregroundOpacity',
    Interpolate = '$interpolate',
    IsGradient = '$isGradient',
    IsImage = '$isImage',
    IsPattern = '$isPattern',
    IsSolid = '$isSolid',
    IsTransparent = '$isTransparent',
    Mix = '$mix',
    Opacity = '$opacity',
}

const colorOperations: Record<ColorOperation, OperationFns> = {
    $foregroundBackgroundMix: foregroundBackgroundMixOperation,
    $foregroundOpacity: foregroundOpacityOperation,
    $interpolate: interpolateOperation,
    $isGradient: isGradientOperation,
    $isImage: isImageOperation,
    $isPattern: isPatternOperation,
    $isSolid: isSolidOperation,
    $isTransparent: isTransparentOperation,
    $mix: mixOperation,
    $opacity: opacityOperation,
};

function foregroundBackgroundMixOperation(
    graph: OptionsGraphInterface,
    vertex: VertexInterface,
    values: Array<VertexInterface>
) {
    const [foregroundRatioVertex] = values;
    const foregroundRatio = graph.resolveVertexValue(vertex, foregroundRatioVertex);
    const foregroundColor = graph.getParamValue('foregroundColor');
    const backgroundColor = graph.getParamValue('backgroundColor');

    if (typeof foregroundColor === 'string' && typeof backgroundColor === 'string' && isRatio(foregroundRatio)) {
        return Color.mix(
            Color.fromString(foregroundColor),
            Color.fromString(backgroundColor),
            1 - foregroundRatio
        ).toString();
    }

    Debug.inDevelopmentMode(() =>
        graph.warnOnce(
            `\`$foregroundBackgroundMix\` json operation failed on [${String(foregroundRatio)}}}] at [${graph.getPathArray(vertex).join('.')}], expecting a number between 0 and 1.`
        )
    );
}

function foregroundOpacityOperation(
    graph: OptionsGraphInterface,
    vertex: VertexInterface,
    values: Array<VertexInterface>
) {
    const [opacityVertex] = values;
    const opacity = graph.resolveVertexValue(vertex, opacityVertex);
    const foregroundColor = graph.getParamValue('foregroundColor');

    if (typeof foregroundColor === 'string' && isRatio(opacity)) {
        const color = Color.fromString(foregroundColor);
        return new Color(color.r, color.g, color.b, opacity).toString();
    }

    Debug.inDevelopmentMode(() =>
        graph.warnOnce(
            `\`$foregroundOpacity\` json operation failed on [${String(opacity)}}}] at [${graph.getPathArray(vertex).join('.')}], expecting a number between 0 and 1.`
        )
    );
}

function interpolateOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [colorsVertex, countVertex] = values;
    const colors = graph.resolveVertexValue(vertex, colorsVertex);
    const count = graph.resolveVertexValue(vertex, countVertex);

    if (!isArray(colors) || !isNumber(count)) return;

    return Color.interpolate(
        (colors as string[]).map((color) => Color.fromString(color)),
        count
    ).map((color: any) => color.toString());
}

function isGradientOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [valueVertex] = values;
    const value = graph.resolveVertexValue(vertex, valueVertex);
    return isGradientFill(value);
}

function isImageOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [valueVertex] = values;
    const value = graph.resolveVertexValue(vertex, valueVertex);
    return isImageFill(value);
}

function isSolidOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [valueVertex] = values;
    const value = graph.resolveVertexValue(vertex, valueVertex);
    return isSolidFill(value);
}

function isPatternOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [valueVertex] = values;
    const value = graph.resolveVertexValue(vertex, valueVertex);
    return isPatternFill(value);
}

// True for a colour string with zero alpha, however it is written (`'Transparent'`, `'rgba(0, 0, 0, 0)'`, `'#0000'`).
function isTransparentOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [valueVertex] = values;
    const value = graph.resolveVertexValue(vertex, valueVertex);
    if (typeof value !== 'string') return false;

    try {
        return Color.fromString(value).a === 0;
    } catch {
        return false;
    }
}

function withOpacity(colorString: string, opacity: number) {
    const color = Color.fromString(colorString);
    return new Color(color.r, color.g, color.b, opacity).toString();
}

function mixOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [colorAVertex, colorBVertex, ratioVertex] = values;
    const colorA = graph.resolveVertexValue(vertex, colorAVertex);
    const colorB = graph.resolveVertexValue(vertex, colorBVertex);
    const ratio = graph.resolveVertexValue(vertex, ratioVertex);

    const pathArray = graph.getPathArray(vertex);
    const warningPrefix = `\`$mix\` json operation failed on [${String(colorA)}, ${String(colorB)}, ${String(ratio)}] at [${pathArray.join('.')}], expecting`;

    // An `ontoColor` whose CSS expression has no colour leaves the blend it would have without an `ontoColor`.
    const rawColorB = graph.getVertexValue(colorBVertex);
    if (colorB == null && typeof rawColorB === 'string' && isCssColorExpression(rawColorB)) {
        if (typeof colorA !== 'string' || !isRatio(ratio)) return;
        try {
            return withOpacity(colorA, 1 - ratio);
        } catch {
            Debug.inDevelopmentMode(() => graph.warnOnce(`${warningPrefix} a color and a number between 0 and 1.`));
            return;
        }
    }

    const warningMessage = `${warningPrefix} two colors and a number between 0 and 1.`;

    if (typeof colorB !== 'string' || !isRatio(ratio)) {
        Debug.inDevelopmentMode(() => graph.warnOnce(warningMessage));
        return;
    }

    if (typeof colorA === 'string') {
        try {
            return Color.mix(Color.fromString(colorA), Color.fromString(colorB), ratio).toString();
        } catch {
            Debug.inDevelopmentMode(() => graph.warnOnce(warningMessage));
            return;
        }
    }

    if (isSolidFill(colorA)) {
        if (typeof colorA.fill !== 'string') {
            Debug.inDevelopmentMode(() => graph.warnOnce(warningMessage));
            return;
        }
        try {
            return {
                ...colorA,
                fill: Color.mix(Color.fromString(colorA.fill), Color.fromString(colorB), ratio).toString(),
            };
        } catch {
            Debug.inDevelopmentMode(() => graph.warnOnce(warningMessage));
            return;
        }
    }

    if (!isGradientFill(colorA)) {
        Debug.inDevelopmentMode(() => graph.warnOnce(warningMessage));
        return;
    }

    let colorStops = colorA.colorStops;
    try {
        colorStops = colorStops?.map((value) => {
            let color;
            if (typeof value.color === 'string') {
                color = Color.mix(Color.fromString(value.color), Color.fromString(colorB), ratio).toString();
            }
            return { ...value, color };
        });
    } catch {
        Debug.inDevelopmentMode(() =>
            graph.warnOnce(`${warningPrefix} a gradient, a color and a number between 0 and 1.`)
        );
        return;
    }

    return { ...colorA, colorStops };
}

function opacityOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [colorVertex, opacityVertex] = values;
    const colorValue = graph.resolveVertexValue(vertex, colorVertex);
    const opacity = graph.resolveVertexValue(vertex, opacityVertex);

    if (typeof colorValue === 'string' && isRatio(opacity)) {
        return withOpacity(colorValue, opacity);
    }

    Debug.inDevelopmentMode(() =>
        graph.warnOnce(
            `\`$opacity\` operation failed on [${String(colorValue)}, ${String(opacity)}}}] at ` +
                `[${graph.getPathArray(vertex).join('.')}], expecting a color and a number between 0 and 1.`
        )
    );
}

// --- FONT ---

enum FontOperation {
    Rem = '$rem',
}

const fontOperations: Record<FontOperation, OperationFns> = {
    $rem: remOperation,
};

function remOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [valueVertex, paramVertex] = values;
    const value = graph.getVertexValue(valueVertex);
    const param = paramVertex == null ? 'fontSize' : (graph.getVertexValue(paramVertex) as string);
    const fontSize = graph.getParamValue(param);

    if (typeof fontSize === 'number' && typeof value === 'number') {
        return Math.round(value * fontSize);
    }

    Debug.inDevelopmentMode(() =>
        graph.warnOnce(
            `\`$rem\` json operation failed on [${String(value)}] at [${graph.getPathArray(vertex).join('.')}], expecting a number.`
        )
    );
}

// --- LOGIC ---

enum LogicOperation {
    And = '$and',
    Eq = '$eq',
    Every = '$every',
    GreaterThan = '$greaterThan',
    If = '$if',
    IsType = '$isType',
    LessThan = '$lessThan',
    Not = '$not',
    Or = '$or',
    Some = '$some',
    Switch = '$switch',
}

const logicOperations: Record<LogicOperation, OperationFns> = {
    $and: andOperation,
    $eq: eqOperation,
    $every: everyOperation,
    $greaterThan: greaterThanOperation,
    $if: ifOperation,
    $isType: isTypeOperation,
    $lessThan: lessThanOperation,
    $not: notOperation,
    $or: orOperation,
    $some: someOperation,
    $switch: switchOperation,
};

function andOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    for (const valueVertex of values) {
        const value = graph.resolveVertexValue(vertex, valueVertex);
        if (values.length === 1 && Array.isArray(value)) {
            return value.every(Boolean);
        }
        if (!value) return false;
    }
    return true;
}

function eqOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    let compare;
    let first = true;
    for (const valueVertex of values) {
        const value = graph.resolveVertexValue(vertex, valueVertex);
        if (first) {
            compare = value;
            first = false;
        } else if (value !== compare) {
            return false;
        }
    }
    return true;
}

function everyOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [mapOperationVertex, mapValuesVertex] = values;

    const mapOperationValue = graph.getVertexValue(mapOperationVertex);
    const mapValues = graph.resolveVertexValue(vertex, mapValuesVertex);
    if (!Array.isArray(mapValues)) return;

    let index = 0;
    for (const value of mapValues) {
        const resolved = graph.graftAndResolveOrphanValue(vertex, mapOperationValue, `${index}`, value);
        if (!resolved) return false;
        index++;
    }

    return true;
}

function greaterThanOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [value, compare] = values;
    return (graph.resolveVertexValue(vertex, value) as number) > (graph.resolveVertexValue(vertex, compare) as number);
}

function ifOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [conditionVertex, thenVertex, elseVertex] = values;

    const condition = Boolean(graph.resolveVertexValue(vertex, conditionVertex));
    const branchVertex = condition ? thenVertex : elseVertex;
    if (branchVertex == null) return condition;

    return resolveConditionalBranch(graph, vertex, branchVertex);
}

// Re-parent the branch's children onto the vertex so that an object branch expands as a sub-tree. A key the vertex
// already has a child for keeps that child: two children of one key both resolve onto the same path in an order
// neither controls, and the existing one comes from a source of at least equal priority.
function resolveConditionalBranch(
    graph: OptionsGraphInterface,
    vertex: VertexInterface,
    branchVertex: VertexInterface
) {
    const neighbours = graph.neighboursWithEdgeValue(branchVertex, PATH_EDGE);
    if (neighbours) {
        for (const neighbour of neighbours) {
            const key = graph.getVertexValue(neighbour);
            const existingVertex = graph.findNeighbourWithValue(vertex, key, PATH_EDGE);
            if (existingVertex) {
                graph.mergeConditionalBranch(existingVertex, neighbour);
            } else {
                graph.addEdge(vertex, neighbour, PATH_EDGE);
            }
        }
    }

    return graph.resolveVertexValue(vertex, branchVertex);
}

const VALUE_TYPE_GUARDS: Record<string, (value: unknown) => boolean> = {
    array: isArray,
    boolean: isBoolean,
    date: isDate,
    function: isFunction,
    nullish: (value) => value == null,
    number: isNumber,
    object: isObject,
    string: isString,
};

function isTypeOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [valueVertex, typeVertex, thenVertex, elseVertex] = values;

    const type = graph.resolveVertexValue(vertex, typeVertex);
    const value = graph.resolveVertexValue(vertex, valueVertex);
    const matched = isArray(type)
        ? type.some((typeName) => isValueType(graph, vertex, value, typeName))
        : isValueType(graph, vertex, value, type);

    const branchVertex = matched ? thenVertex : elseVertex;
    if (branchVertex == null) return matched;

    return resolveConditionalBranch(graph, vertex, branchVertex);
}

function isValueType(graph: OptionsGraphInterface, vertex: VertexInterface, value: unknown, type: unknown) {
    if (isString(type) && Object.hasOwn(VALUE_TYPE_GUARDS, type)) {
        return VALUE_TYPE_GUARDS[type](value);
    }

    Debug.inDevelopmentMode(() =>
        graph.warnOnce(
            `\`$isType\` json operation failed on [${String(type)}] at [${graph.getPathArray(vertex).join('.')}], expecting one of [${Object.keys(VALUE_TYPE_GUARDS).join(', ')}].`
        )
    );

    return false;
}

function lessThanOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [value, compare] = values;
    return (graph.resolveVertexValue(vertex, value) as number) < (graph.resolveVertexValue(vertex, compare) as number);
}

function notOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [valueVertex] = values;
    if (valueVertex == null) return;
    return !graph.resolveVertexValue(vertex, valueVertex);
}

function orOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    for (const valueVertex of values) {
        const value = graph.resolveVertexValue(vertex, valueVertex);
        if (values.length === 1 && Array.isArray(value)) {
            return value.some(Boolean);
        }
        if (value) return true;
    }
    return false;
}

function someOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [mapOperationVertex, mapValuesVertex] = values;

    const mapOperationValue = graph.getVertexValue(mapOperationVertex);
    const mapValues = graph.resolveVertexValue(vertex, mapValuesVertex);
    if (!Array.isArray(mapValues)) return;

    let index = 0;
    for (const value of mapValues) {
        const resolved = graph.graftAndResolveOrphanValue(vertex, mapOperationValue, `${index}`, value);
        if (resolved) return true;
        index++;
    }

    return false;
}

function switchOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [conditionValueVertex, defaultValueVertex, ...caseVertices] = values;
    const conditionValue = graph.resolveVertexValue(vertex, conditionValueVertex);

    for (const caseVertex of caseVertices) {
        const caseValue = graph.getVertexValue(caseVertex);
        if (!Array.isArray(caseValue)) continue;
        const [caseConditionValue, caseResultValue] = caseValue;
        if (
            conditionValue === caseConditionValue ||
            (Array.isArray(caseConditionValue) && caseConditionValue.includes(conditionValue))
        ) {
            return graph.graftAndResolveOrphanValue(vertex, caseResultValue, 'value', undefined);
        }
    }

    return graph.resolveVertexValue(vertex, defaultValueVertex);
}

/**
 * The first operand index from which an operator reads its operands as raw values (`getVertexValue`) and grafts the
 * one it selects when it resolves. The graph keeps those operands as single vertices rather than building their
 * subgraphs, which would never be resolved.
 */
export const RAW_OPERANDS_FROM: Partial<Record<Operation, number>> = {
    $switch: 2,
    $applySwitch: 2,
};

// --- LOCATION ---

export enum LocationOperation {
    Circular = '$circular',
    IsUserOption = '$isUserOption',
    IsUserParam = '$isUserParam',
    MapPalette = '$mapPalette',
    Palette = '$palette',
    Path = '$path',
    PathString = '$pathString',
    Preset = '$preset',
    Ref = '$ref',
}

const locationOperations: Record<LocationOperation, OperationFns> = {
    $circular: circularOperation,
    $isUserOption: isUserOptionOperation,
    $isUserParam: isUserParamOperation,
    $palette: paletteOperation,
    $mapPalette: mapPaletteOperation,
    $path: {
        dependencies: pathOperationDependenciesFactory,
        resolve: pathOperation,
    },
    $pathString: {
        dependencies: pathOperationDependenciesFactory,
        resolve: pathStringOperation,
    },
    $preset: presetOperation,
    $ref: refOperation,
};

function circularOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [targetVertex] = values;
    graph.setResolveFresh(true);
    const resolved = graph.resolveVertexValue(vertex, targetVertex);
    graph.setResolveFresh(false);
    return resolved;
}

function isUserOptionOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [relativePathVertices, thenVertex, elseVertex] = values;

    let matched = false;
    const children = graph.neighboursWithEdgeValue(relativePathVertices, PATH_EDGE);
    if (children) {
        for (const child of children) {
            const relativePathVertex = graph.findNeighbour(child, DEFAULTS_EDGE);
            if (relativePathVertex && isUserOptionCheck(graph, vertex, relativePathVertex)) {
                matched = true;
                break;
            }
        }
    } else {
        matched = isUserOptionCheck(graph, vertex, relativePathVertices);
    }

    const branchVertex = matched ? thenVertex : elseVertex;
    if (branchVertex == null) return matched;

    return graph.resolveVertexValue(vertex, branchVertex);
}

function isUserOptionCheck(graph: OptionsGraphInterface, vertex: VertexInterface, relativePathVertex: VertexInterface) {
    const relativePath = graph.resolveVertexValue(vertex, relativePathVertex);
    if (!isString(relativePath)) {
        throw new Error(`\`$isUserOption\` json operation failed on [${String(relativePath)}], expecting a string.`);
    }

    const pathArray = graph.getPathArray(vertex);
    const path = resolvePath(pathArray, relativePath);
    if (path === UNRESOLVABLE_PATH || pathEntersShallowKey(path)) return false;
    if (graph.hasUserOption(path)) return true;

    // Theme overrides are user-authored, so they satisfy the check - except for enablement inferred from
    // styling, which would otherwise let every themed style switch its own feature on.
    const infersEnablement = pathArray.at(-1) === 'enabled' && path.at(-1) !== 'enabled';
    return !infersEnablement && graph.hasThemeOverride(path);
}

function isUserParamOperation(graph: OptionsGraphInterface, _vertex: VertexInterface, values: Array<VertexInterface>) {
    const [value] = values;
    return graph.hasUserParam(graph.getVertexValue(value) as string);
}

/** The palette array a per-item `$palette`/`$mapPalette` key reads at the item's index. */
function indexedPaletteArray(graph: OptionsGraphInterface, key: string) {
    switch (key) {
        case 'fill':
        case 'range2':
            return graph.palette.fills;
        case 'fillFallback':
            return graph.palette.fillsFallback;
        case 'stroke':
            return graph.palette.strokes;
        case 'markerShape':
            return graph.palette.markerShapes;
        case 'lineDash':
            return graph.palette.lineDashes;
        case 'gradient':
            return graph.palette.sequentialColors;
    }
}

function paletteOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [keyVertex] = values;
    const key = graph.resolveVertexValue(vertex, keyVertex);

    if (!isString(key)) return;

    const paletteArray = indexedPaletteArray(graph, key);
    if (paletteArray) {
        const pathArray = graph.getPathArray(vertex);
        const index = getPathLastIndex(pathArray);

        if (Number.isNaN(index)) return;

        return key === 'range2'
            ? circularSliceArray(paletteArray, 2, index)
            : circularSliceArray(paletteArray, 1, index)[0];
    }

    if (key === 'gradients') {
        return graph.palette.sequentialColors;
    }

    if (key === 'type') {
        return graph.paletteType;
    }

    const value = getPathSafe(graph.palette, key.split('.'));

    if (Array.isArray(value)) return [...value];
    if (typeof value === 'object') return { ...value };
    return value;
}

function mapPaletteOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [keyVertex] = values;
    const key = graph.resolveVertexValue(vertex, keyVertex);

    if (!isString(key)) return;
    const paletteArray = indexedPaletteArray(graph, key);
    if (paletteArray) {
        const pathArray = graph.getPathArray(vertex);
        let index = getPathLastIndex(pathArray);

        let ignoreIndexOffset = 0;
        const path = ['series', '0', 'type'];
        for (let i = 0; i < index; i++) {
            path[1] = `${i}`;
            const siblingSeriesType = graph.getResolvedPath(path) as string;
            if ('map-shape-background' === siblingSeriesType || 'map-line-background' === siblingSeriesType) {
                ignoreIndexOffset++;
            }
        }
        index -= ignoreIndexOffset;

        if (Number.isNaN(index)) return;

        return key === 'range2'
            ? circularSliceArray(paletteArray, 2, index)
            : circularSliceArray(paletteArray, 1, index)[0];
    }

    if (key === 'gradients') {
        return graph.palette.sequentialColors;
    }

    if (key === 'type') {
        return graph.paletteType;
    }

    const value = getPathSafe(graph.palette, key.split('.'));

    if (Array.isArray(value)) return [...value];
    if (typeof value === 'object') return { ...value };
    return value;
}

function pathOperationDependenciesFactory(
    graph: OptionsGraphInterface,
    vertex: VertexInterface,
    values: Array<VertexInterface>
) {
    const [relativePathVertex] = values;

    const relativePath = graph.getVertexValue(relativePathVertex);
    if (isString(relativePath)) {
        const pathArray = graph.getPathArray(vertex);
        const path = resolvePath(pathArray, relativePath);
        if (path === UNRESOLVABLE_PATH) {
            return;
        }

        const dependencyVertex = graph.findVertexAtPath(path);
        if (dependencyVertex) {
            graph.addEdge(vertex, dependencyVertex, DEPENDENCY_EDGE);
        }
    }
}

function pathOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const hasDefaultValue = values.length > 1;
    const hasCustomBranch = values.length > 2;

    const [relativePathVertex, defaultValueVertex, customBranchVertex] = values;

    const relativePath = graph.resolveVertexValue(vertex, relativePathVertex);
    const customBranch = hasCustomBranch ? graph.resolveVertexValue(vertex, customBranchVertex) : null;

    if (!isString(relativePath)) {
        throw new Error(`\`$path\` json operation failed on [${String(relativePath)}], expecting a string.`);
    }

    const pathArray = graph.getPathArray(vertex);
    const path = resolvePath(pathArray, relativePath);
    if (path === UNRESOLVABLE_PATH) {
        return;
    }
    let resolved: unknown;
    if (!pathEntersShallowKey(path)) {
        if (!customBranch) graph.resolvePartialTarget(path);
        resolved = customBranch ? getPathSafe(customBranch, path) : graph.getResolvedPath(path);
    }

    if (resolved != null) {
        return resolved;
    }

    if (hasDefaultValue) {
        return graph.resolveVertexValue(vertex, defaultValueVertex);
    }
}

function pathStringOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [relativePathVertex, variablesVertex] = values;
    const relativePath = graph.resolveVertexValue(vertex, relativePathVertex);

    if (!isString(relativePath)) {
        throw new Error(`\`$path\` json operation failed on [${String(relativePath)}], expecting a string.`);
    }

    let variables;
    if (variablesVertex != null) {
        variables = graph.graftAndResolveOrphan(vertex, variablesVertex) as PlainObject;
    }

    const pathArray = graph.getPathArray(vertex);
    const path = resolvePath(pathArray, relativePath, variables);
    if (path === UNRESOLVABLE_PATH) {
        throw new Error(`Unresolvable path [${relativePath}] at [${pathArray.join('.')}]`);
    }

    return path;
}

function presetOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [presetPathVertex, defaultValueVertex] = values;

    const presetPath = graph.getVertexValue(presetPathVertex) as string;
    const resolvedPath = resolvePath([], presetPath);
    if (resolvedPath === UNRESOLVABLE_PATH) {
        throw new Error(`Unresolvable preset path [${presetPath}] at [${graph.getPathArray(vertex)}]`);
    }

    const presetValue = graph.getPresetValue(resolvedPath);
    if (presetValue == null) {
        return defaultValueVertex == null ? undefined : graph.getVertexValue(defaultValueVertex);
    }

    return presetValue;
}

function refOperation(graph: OptionsGraphInterface, _vertex: VertexInterface, values: Array<VertexInterface>) {
    const [value] = values;
    const paramKey = graph.getVertexValue(value) as string;
    return graph.getParamValue(paramKey);
}

// --- TRANSFORM ---

enum TransformOperation {
    Apply = '$apply',
    ApplyCycle = '$applyCycle',
    ApplyLineDash = '$applyLineDash',
    ApplyPadding = '$applyPadding',
    ApplySwitch = '$applySwitch',
    ApplyTheme = '$applyTheme',
    ApplyLeadTheme = '$applyLeadTheme',
    Clone = '$clone',
    FindFirstSiblingNotOperation = '$findFirstSiblingNotOperation',
    Map = '$map',
    Merge = '$merge',
    Omit = '$omit',
    Size = '$size',
    Shallow = '$shallow',
    ShallowSimple = '$shallowSimple',
    Value = '$value',
}

const transformOperations: Record<TransformOperation, TransformOperationDefinition> = {
    $apply: {
        resolve: applyOperation,
        themeValue: (value, [object, ...rest], merge) => {
            const themeObject = isPlainObject(value) && '$apply' in value ? value.$apply : value;
            return isValueObject(themeObject) ? [merge(themeObject, object), ...rest] : undefined;
        },
    },
    $applyCycle: {
        resolve: applyCycleOperation,
        themeValue: (value, [, ...rest]) => (isArray(value) ? [value, ...rest] : undefined),
    },
    $applyLineDash: { resolve: applyLineDashOperation, themeValue: (value, [, ...rest]) => [value, ...rest] },
    $applyPadding: { resolve: applyPaddingOperation, themeValue: (value, [defaultValue]) => [defaultValue, value] },
    $applySwitch: {
        resolve: applySwitchOperation,
        themeValue: (value, [condition, , ...cases]) => [condition, value, ...cases],
    },
    $applyTheme: { resolve: applyThemeOperation, themeValue: 'replace' },
    $applyLeadTheme: { resolve: applyLeadThemeOperation, themeValue: 'replace' },
    $clone: { resolve: cloneOperation, themeValue: 'replace' },
    $findFirstSiblingNotOperation: { resolve: findFirstSiblingNotOperationOperation, themeValue: 'replace' },
    $map: { resolve: mapOperation, themeValue: 'replace' },
    $merge: {
        resolve: mergeOperation,
        themeValue: (value, args) => (isValueObject(value) ? [value, ...args] : undefined),
    },
    $omit: { resolve: omitOperation, themeValue: 'replace' },
    $size: { resolve: sizeOperation, themeValue: 'replace' },
    $shallow: { resolve: shallowOperation, themeValue: 'replace' },
    $shallowSimple: { resolve: shallowSimpleOperation, themeValue: 'replace' },
    $value: { resolve: valueOperation, themeValue: 'replace' },
};

function applyOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [objectVertex, defaultValueVertex, overridesPathVertex1, overridesPathVertex2, typesVertex] = values;

    const object = graph.getVertexValue(objectVertex);
    if (!isPlainObject(object)) return;

    const defaultValue = defaultValueVertex == null ? undefined : graph.getVertexValue(defaultValueVertex);
    const children = graph.neighboursWithEdgeValue(vertex, PATH_EDGE);

    const hasChildren = children && children.length > 0;

    if (!hasChildren && defaultValue == null) {
        return RESOLVED_TO_BRANCH;
    }

    const overridesPath1 =
        overridesPathVertex1 == null
            ? undefined
            : (graph.resolveVertexValue(vertex, overridesPathVertex1) as Array<string>);
    const overridesPath2 =
        overridesPathVertex2 == null
            ? undefined
            : (graph.resolveVertexValue(vertex, overridesPathVertex2) as Array<string>);

    const overridesPaths = [overridesPath1, overridesPath2];
    const types = typesVertex == null ? undefined : (graph.getVertexValue(typesVertex) as ReadonlyArray<string>);

    if (!hasChildren && defaultValue != null) {
        if (getOperation(defaultValue, graph)) {
            const resolvedDefaultValue = graph.resolveVertexValue(vertex, defaultValueVertex);
            if (isPlainObject(resolvedDefaultValue)) {
                graph.graftObject(vertex, resolvedDefaultValue, overridesPaths, undefined, types && { types });
            }
        } else {
            graph.graftObject(vertex, defaultValue, overridesPaths, undefined, types && { types });
        }
    }

    if (!hasChildren) return RESOLVED_TO_BRANCH;

    for (const child of children) {
        const childNeighbours = graph.neighboursWithEdgeValue(child, PATH_EDGE);
        if (!childNeighbours || childNeighbours.length === 0) {
            // Add a stub if we are applying to a child object with no keys, e.g. `gridLine: { styles: [{}] }`
            const stubVertex = graph.addVertex({});
            graph.addEdge(child, stubVertex, DEFAULTS_EDGE);
        } else {
            const type = types && graph.dangerouslyGetUserOption([...graph.getPathArray(child), 'type']);
            const typeKeys = types && { types, type: typeof type === 'string' ? type : undefined };
            graph.graftObject(child, object, overridesPaths, undefined, typeKeys);
        }
    }

    return RESOLVED_TO_BRANCH;
}

/**
 * Resolves a named `lineDash` to its array, scaled by the stroke width (the second value, e.g. `./strokeWidth`). A set
 * name or array replaces the default and every lower priority value, rather than merging with them by index; an array
 * is in pixels and never scaled.
 */
function applyLineDashOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [defaultVertex, widthVertex] = values;

    const pathArray = graph.getPathArray(vertex);
    const userOption = graph.dangerouslyGetUserOption(pathArray);
    const overrideVertex = graph.findNeighbour(vertex, OVERRIDES_EDGE) as VertexInterface | undefined;
    const overrideIsOperation =
        overrideVertex != null && graph.findNeighbourValue(overrideVertex, OPERATION_EDGE) != null;
    const overrideOption = overrideIsOperation
        ? graph.resolveVertexValue(vertex, overrideVertex)
        : (graph.findNeighbourValue(vertex, OVERRIDES_EDGE) ??
          graph.dangerouslyGetThemeOverride(pathArray) ??
          graph.dangerouslyGetThemeOverride(withoutIndices(pathArray)));

    const width = widthVertex == null ? undefined : graph.resolveVertexValue(vertex, widthVertex);

    // A prune from an earlier resolve would otherwise drop the elements of a styler's array over a name.
    graph.removeEdges(vertex, PRUNE_EDGE);

    const winner = userOption ?? overrideOption;
    const isName = isLineDashName(winner);
    if (isName || Array.isArray(winner)) {
        graph.prune(vertex, [
            DEFAULTS_EDGE,
            CLONE_DEFAULTS_EDGE,
            OVERRIDES_EDGE,
            CLONE_OVERRIDES_EDGE,
            USER_OPTIONS_EDGE,
            USER_PARTIAL_OPTIONS_EDGE,
        ]);
        return isName ? scaleLineDashName(winner, width) : [...(winner as number[])];
    }

    if (defaultVertex == null) return;
    const literal = graph.getVertexValue(defaultVertex);
    const resolved = Array.isArray(literal) ? literal : graph.resolveVertexValue(vertex, defaultVertex);
    if (isLineDashName(resolved)) return scaleLineDashName(resolved, width);
    return Array.isArray(resolved) ? [...resolved] : undefined;
}

function applyCycleOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [defaultValuesVertex, operationVertex] = values;

    const pathArray = graph.getPathArray(vertex);
    const userOption = graph.dangerouslyGetUserOption(pathArray);
    const themeOverride = graph.dangerouslyGetThemeOverride(pathArray);
    const graftEdge = userOption == null ? DEFAULTS_EDGE : USER_OPTIONS_EDGE;

    const overrideValues = Array.isArray(themeOverride) ? themeOverride : undefined;
    const cycledValues = userOption ?? overrideValues ?? graph.resolveVertexValue(vertex, defaultValuesVertex);
    if (!Array.isArray(cycledValues)) return;

    // A theme override's own operation owns each value, which a grafted value would otherwise shadow.
    const graftsValue = userOption != null || overrideValues != null || themeOverride == null;
    const operation = operationVertex == null ? undefined : graph.getVertexValue(operationVertex);
    const cycleSize = cyclePeriod(graph, Math.max(1, cycledValues.length), operation);

    for (let index = 0; index < cycleSize; index++) {
        const value = cycledValue(cycledValues, index);
        if (value == null) continue;
        if (graftsValue) {
            graph.graftValue(vertex, `${index}`, value, undefined, graftEdge, userOption != null);
        }
        if (operation) {
            graph.graftValue(vertex, `${index}`, operation, value, graftEdge);
        }
    }

    return RESOLVED_TO_BRANCH;
}

/** Per-item `$palette` lookups in the operation are indexed by item, so the period must be a multiple of each. */
function cyclePeriod(graph: OptionsGraphInterface, period: number, operation: unknown): number {
    if (isArray(operation)) {
        for (const item of operation) {
            period = cyclePeriod(graph, period, item);
        }
    } else if (isPlainObject(operation)) {
        const paletteKey = operation[LocationOperation.Palette] ?? operation[LocationOperation.MapPalette];
        const paletteArray = isString(paletteKey) ? indexedPaletteArray(graph, paletteKey) : undefined;
        if (paletteArray?.length) {
            return leastCommonMultiple(period, paletteArray.length);
        }
        for (const key of Object.keys(operation)) {
            period = cyclePeriod(graph, period, operation[key]);
        }
    }
    return period;
}

function leastCommonMultiple(a: number, b: number) {
    let x = a;
    let y = b;
    while (y !== 0) {
        [x, y] = [y, x % y];
    }
    return (a / x) * b;
}

function withoutIndices(pathArray: Array<string>) {
    return pathArray.filter((segment) => !/^\d+$/.test(segment));
}

function expandPaddingValue(value: unknown): PlainObject | undefined {
    if (typeof value === 'number') {
        return { top: value, right: value, bottom: value, left: value };
    }
    return isPlainObject(value) ? value : undefined;
}

function applyPaddingOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [defaultValueVertex, themeValueVertex] = values;

    const pathArray = graph.getPathArray(vertex);
    const userOption = graph.dangerouslyGetUserOption(pathArray);
    // An override of an array option is authored index-less, so an element that finds nothing at its own path falls
    // back to the shared path. Sides of an object override reach the element as vertices of their own, but a single
    // number is a leaf that only this lookup can see.
    const overrideOption =
        graph.dangerouslyGetThemeOverride(pathArray) ?? graph.dangerouslyGetThemeOverride(withoutIndices(pathArray));

    // Must precede the default's sides: the first value added to an edge wins.
    const themeValue =
        themeValueVertex == null ? undefined : expandPaddingValue(graph.resolveVertexValue(vertex, themeValueVertex));
    if (themeValue) {
        graph.graftObject(vertex, themeValue, undefined, DEFAULTS_EDGE);
    }

    const defaultValue = graph.resolveVertexValue(vertex, defaultValueVertex);
    const expandedDefaultValue = expandPaddingValue(defaultValue) ?? themeValue;

    if (expandedDefaultValue == null) return;

    const expandedOverrideOption = expandPaddingValue(overrideOption);
    const expandedUserOption = expandPaddingValue(userOption);

    // Each user source is grafted on its own edge, not merged, so that its sides still outrank those that a
    // conditional default re-parents onto this vertex.
    graph.graftObject(vertex, expandedDefaultValue, undefined, DEFAULTS_EDGE);
    if (expandedOverrideOption) {
        graph.graftObject(vertex, expandedOverrideOption, undefined, OVERRIDES_EDGE);
    }
    if (expandedUserOption) {
        graph.graftObject(vertex, expandedUserOption, undefined, USER_OPTIONS_EDGE, undefined, true);
    }

    return RESOLVED_TO_BRANCH;
}

function applySwitchOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [conditionValueVertex, defaultValueVertex, ...caseVertices] = values;
    const conditionValue = graph.resolveVertexValue(vertex, conditionValueVertex);

    for (const caseVertex of caseVertices) {
        const caseValue = graph.getVertexValue(caseVertex);
        if (!Array.isArray(caseValue)) continue;
        const [caseConditionValue, caseResultValue] = caseValue;
        if (
            conditionValue === caseConditionValue ||
            (Array.isArray(caseConditionValue) && caseConditionValue.includes(conditionValue))
        ) {
            graph.graftObject(vertex, caseResultValue, [], DEFAULTS_EDGE);
            return RESOLVED_TO_BRANCH;
        }
    }

    return graph.resolveVertexValue(vertex, defaultValueVertex);
}

function applyThemeOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    return applyThemeFrom(graph, vertex, values, false);
}

/** As `$applyTheme`, with paths into the chart's lead theme entry rather than the theme config. */
function applyLeadThemeOperation(
    graph: OptionsGraphInterface,
    vertex: VertexInterface,
    values: Array<VertexInterface>
) {
    return applyThemeFrom(graph, vertex, values, true);
}

function applyThemeFrom(
    graph: OptionsGraphInterface,
    vertex: VertexInterface,
    values: Array<VertexInterface>,
    fromLeadEntry: boolean
) {
    const [fromPathVertex, variablesVertex, ignorePathsVertex] = values;

    let fromPaths = graph.getVertexValue(fromPathVertex);
    if (typeof fromPaths === 'string') {
        fromPaths = [fromPaths];
    }
    if (!Array.isArray(fromPaths)) return;

    const children = graph.neighboursWithEdgeValue(vertex, PATH_EDGE);
    const ignorePathsValue = ignorePathsVertex == null ? [] : graph.getVertexValue(ignorePathsVertex);
    const ignorePaths = Array.isArray(ignorePathsValue) ? new Set(ignorePathsValue) : new Set();

    if (!children) return RESOLVED_TO_BRANCH;

    for (const child of children) {
        const variables = graph.graftAndResolveOrphan(child, variablesVertex) as PlainObject;

        for (const fromPath of fromPaths) {
            const fromPathResolved = resolvePath([], fromPath, variables);
            if (fromPathResolved === UNRESOLVABLE_PATH) {
                continue;
            }

            if (fromLeadEntry) {
                graph.graftLeadConfig(child, fromPathResolved, ignorePaths);
            } else {
                graph.graftConfig(child, fromPathResolved, ignorePaths);
            }
        }
    }

    return RESOLVED_TO_BRANCH;
}

function cloneOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [valueVertex] = values;
    const value = graph.resolveVertexValue(vertex, valueVertex);

    if (!isPlainObject(value)) return;

    const userSource = isResolvedOperand(graph, valueVertex);
    const sourcePath = cloneSourcePath(graph, vertex, graph.getVertexValue(valueVertex));
    if (sourcePath == null) {
        // Graft as the 'user' edge to ensure it takes priority over the default values.
        graph.graftObject(vertex, value, undefined, USER_OPTIONS_EDGE, undefined, userSource);
        return RESOLVED_TO_BRANCH;
    }

    // Each value keeps the priority of where it was set, just under the target's own options at that priority; a
    // default still goes ahead of the target's defaults, as the clone is the more specific of the two.
    const bySource: Partial<Record<OptionSource | 'default', PlainObject>> = {};
    splitBySource(graph, sourcePath, value, graph.getOptionSource(sourcePath), bySource, []);
    if (bySource.default) {
        graph.graftObject(vertex, bySource.default, undefined, CLONE_DEFAULTS_EDGE, undefined, userSource);
    }
    if (bySource.override) {
        graph.graftObject(vertex, bySource.override, undefined, CLONE_OVERRIDES_EDGE, undefined, userSource);
    }
    if (bySource.user) {
        graph.graftObject(vertex, bySource.user, undefined, USER_OPTIONS_EDGE, undefined, userSource);
    }

    return RESOLVED_TO_BRANCH;
}

/** The absolute path a `$clone` operand reads, when it is a `$path`, optionally under `$omit`. */
function cloneSourcePath(graph: OptionsGraphInterface, vertex: VertexInterface, operand: unknown) {
    const operation = getOperation(operand, graph);
    if (operation?.operation === TransformOperation.Omit) {
        return cloneSourcePath(graph, vertex, operation.values[1]);
    }
    if (operation?.operation !== LocationOperation.Path || !isString(operation.values[0])) return;

    const path = resolvePath(graph.getPathArray(vertex), operation.values[0]);
    return path === UNRESOLVABLE_PATH ? undefined : path;
}

function splitBySource(
    graph: OptionsGraphInterface,
    path: Array<string>,
    object: PlainObject,
    inherited: OptionSource | undefined,
    bySource: Partial<Record<OptionSource | 'default', PlainObject>>,
    keyPath: Array<string>
) {
    for (const key of Object.keys(object)) {
        const value = object[key];
        const childPath = [...path, key];
        // Only a value set whole records a source, so its nested keys take it; a container records none.
        const source = graph.getOptionSource(childPath) ?? inherited;
        // An empty object is a value of its own, which enables its target as any other value would.
        if (isPlainObject(value) && !isEmptyObject(value)) {
            splitBySource(graph, childPath, value, source, bySource, [...keyPath, key]);
        } else {
            const bucket = bySource[source ?? 'default'] ?? {};
            bySource[source ?? 'default'] = bucket;
            setPathSafe(bucket, [...keyPath, key], value);
        }
    }
}

function findFirstSiblingNotOperationOperation(
    graph: OptionsGraphInterface,
    vertex: VertexInterface,
    values: Array<VertexInterface>
) {
    const [defaultValueVertex] = values;

    const pathArray = graph.getPathArray(vertex);

    const parentPathArray = resolvePath(pathArray, '..');
    if (parentPathArray === UNRESOLVABLE_PATH) return;

    const parentVertex = graph.findVertexAtPath(parentPathArray);
    if (!parentVertex) {
        return graph.resolveVertexValue(vertex, defaultValueVertex);
    }

    const siblings = graph.neighboursWithEdgeValue(parentVertex, PATH_EDGE);

    if (siblings) {
        for (const sibling of siblings) {
            const siblingPathArray = graph.getPathArray(sibling);
            if (siblingPathArray[parentPathArray.length] === pathArray[parentPathArray.length]) continue;

            const siblingChildPathArray = siblingPathArray.concat(pathArray.slice(parentPathArray.length + 1));
            const siblingChildVertex = graph.findVertexAtPath(siblingChildPathArray);
            if (!siblingChildVertex) continue;

            const siblingChildUserOptionsValue = graph.findNeighbourValue(siblingChildVertex, USER_OPTIONS_EDGE);
            if (siblingChildUserOptionsValue != null) {
                return siblingChildUserOptionsValue;
            }

            const siblingChildOverridesValue = graph.findNeighbourValue(siblingChildVertex, OVERRIDES_EDGE);
            if (siblingChildOverridesValue != null) {
                return siblingChildOverridesValue;
            }
        }
    }

    return graph.resolveVertexValue(vertex, defaultValueVertex);
}

function mapOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [mapOperationVertex, mapValuesVertex] = values;

    const mapOperationValue = graph.getVertexValue(mapOperationVertex);
    const mapValues = graph.resolveVertexValue(vertex, mapValuesVertex);
    if (!Array.isArray(mapValues)) return;

    // Only graft the map values if there are not already any children in the array. This prevents mixing a user array
    // on top of the existing default array created by the $map operation. All $map arrays are in effect shallow.
    const neighbours = graph.neighboursWithEdgeValue(vertex, PATH_EDGE);
    if (neighbours && neighbours.length > 0) {
        return;
    }

    let index = 0;
    for (const value of mapValues) {
        graph.graftValue(vertex, `${index}`, mapOperationValue, value);
        index++;
    }

    return RESOLVED_TO_BRANCH;
}

function mergeOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    for (const valueVertex of values) {
        const value = graph.resolveVertexValue(vertex, valueVertex);
        if (!isPlainObject(value)) continue;
        graph.graftObject(vertex, value, undefined, undefined, undefined, isResolvedOperand(graph, valueVertex));
    }

    return RESOLVED_TO_BRANCH;
}

// An operand resolved through an operation can hold raw user values, e.g. a data row, so its operators are untrusted.
function isResolvedOperand(graph: OptionsGraphInterface, valueVertex: VertexInterface) {
    return getOperation(graph.getVertexValue(valueVertex), graph) != null;
}

function omitOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [keysVertex, objectVertex] = values;

    let keys = graph.getVertexValue(keysVertex);
    if (!Array.isArray(keys)) {
        const targetVertex = getOperationTargetVertex(graph, vertex, objectVertex);
        if (!targetVertex) return;
        keys = graph.resolveVertexValue(targetVertex, keysVertex);
    }
    const object = graph.resolveVertexValue(vertex, objectVertex);
    if (!Array.isArray(keys) || !isPlainObject(object)) return;

    let result: PlainObject = without(object, keys);
    for (const key of keys) {
        if (isString(key) && key.includes('.')) result = withoutPath(result, key.split('.'));
    }
    return result;
}

/** `object` without the key at `path`, sharing every branch that the path does not pass through. */
function withoutPath(object: PlainObject, [key, ...rest]: string[]): PlainObject {
    if (rest.length === 0) return without(object, [key]);

    const child = object[key];
    return isPlainObject(child) ? { ...object, [key]: withoutPath(child, rest) } : object;
}

function sizeOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [valueVertex] = values;
    const value = graph.resolveVertexValue(vertex, valueVertex);
    if (!isObjectLike(value)) return 0;
    if ('length' in value) return value.length;
    return Object.keys(value).length;
}

function shallowSimpleOperation(
    graph: OptionsGraphInterface,
    _vertex: VertexInterface,
    values: Array<VertexInterface>
) {
    const shallowValues = [];
    for (const valueVertex of values) {
        shallowValues.push(graph.getVertexValue(valueVertex));
    }
    return shallowValues;
}

function shallowOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const pathArray = graph.getPathArray(vertex);
    const hasUserOption = graph.hasUserOption(pathArray);

    // If the user has not provided an option and there is only one item in the default value then assume it is an
    // operation and resolve it.
    if (!hasUserOption && values.length === 1) {
        return graph.resolveVertexValue(vertex, values[0]);
    }

    const shallowValues = [];
    for (const valueVertex of values) {
        shallowValues.push(graph.getVertexValue(valueVertex));
    }

    // If the user has provided an option, do not resolve the values and just return the shallow copy.
    if (hasUserOption) {
        graph.prune(vertex, [OVERRIDES_EDGE, CLONE_OVERRIDES_EDGE, CLONE_DEFAULTS_EDGE, DEFAULTS_EDGE]);
        return RESOLVED_TO_BRANCH;
    }

    // Otherwise graft the shallow copy onto the graph and resolve the default array.
    graph.graftObject(vertex, shallowValues);
    return RESOLVED_TO_BRANCH;
}

function valueOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [valueVertex] = values;
    const value = graph.getVertexValue(valueVertex);
    const pathArray = graph.getPathArray(vertex);

    if (value === '$index') {
        return getPathLastIndex(pathArray);
    }

    if (value === '$parentIndex') {
        return getPathLastIndex(pathArray, 1);
    }

    if (value === '$1') {
        return graph.resolveValue$1(pathArray);
    }
}

// --- NUMERIC ---

enum NumericOperation {
    IsEven = '$isEven',
    Multiply = '$multiply',
    RescaleLineDash = '$rescaleLineDash',
}

const numericOperations: Record<NumericOperation, OperationFns> = {
    $isEven: isEvenOperation,
    $multiply: multiplyOperation,
    $rescaleLineDash: rescaleLineDashOperation,
};

function isEvenOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [valueVertex] = values;
    const value = graph.resolveVertexValue(vertex, valueVertex);
    if (Number.isNaN(Number(value))) return false;
    return Number(value) % 2 === 0;
}

function multiplyOperation(graph: OptionsGraphInterface, vertex: VertexInterface, values: Array<VertexInterface>) {
    const [aVertex, bVertex] = values;
    const a = graph.resolveVertexValue(vertex, aVertex);
    const b = graph.resolveVertexValue(vertex, bVertex);

    if (typeof a === 'number' && typeof b === 'number') {
        return a * b;
    }

    Debug.inDevelopmentMode(() =>
        graph.warnOnce(
            `\`$multiply\` json operation failed on [${String(a)}, ${String(b)}] at [${graph.getPathArray(vertex).join('.')}], expecting two numbers.`
        )
    );
}

function rescaleLineDashOperation(
    graph: OptionsGraphInterface,
    vertex: VertexInterface,
    values: Array<VertexInterface>
) {
    const [dashVertex, resolvedWidthVertex, drawnWidthVertex] = values;
    const dash = graph.resolveVertexValue(vertex, dashVertex);
    if (!Array.isArray(dash)) return;

    const resolvedWidth = graph.resolveVertexValue(vertex, resolvedWidthVertex);
    const drawnWidth = graph.resolveVertexValue(vertex, drawnWidthVertex);
    if (!isNumber(drawnWidth)) return dash;

    return rescaleLineDash(dash, isNumber(resolvedWidth) ? resolvedWidth : undefined, drawnWidth);
}

// --- EXPORTS ---

export const operations: Record<Operation, OperationFns> = {
    ...chartOperations,
    ...colorOperations,
    ...fontOperations,
    ...locationOperations,
    ...logicOperations,
    ...numericOperations,
    ...transformOperations,
};

const operationTypes = new Set(Object.keys(operations));

export function isOperation(value: unknown): value is Operation {
    return operationTypes.has(value as Operation);
}

function operationKey(value: PlainObject): Operation | undefined {
    const [key] = Object.keys(value);
    return isOperation(key) ? key : undefined;
}

function isValueObject(value: unknown): value is PlainObject {
    return isPlainObject(value) && operationKey(value) == null;
}

/** The `common` theme options that apply to a chart of the given type. */
export function commonThemeOptions(common: PlainObject = {}, chartType?: string): PlainObject {
    return chartType === 'cartesian' ? common : without(common, ['zoom', 'navigator']);
}

/** Merges a theme's own values over the series and module defaults, by each operation's `themeValue` rule. */
export function mergeThemeValues(themeValues: PlainObject, defaults: PlainObject): PlainObject {
    const result = { ...defaults };
    for (const key of Object.keys(themeValues)) {
        if (themeValues[key] !== undefined) {
            result[key] = mergeThemeValue(themeValues[key], defaults[key]);
        }
    }
    return result;
}

function mergeThemeValue(value: unknown, defaultValue: unknown): unknown {
    if (!isPlainObject(defaultValue)) return value;

    const operation = operationKey(defaultValue);
    if (operation == null) {
        return isValueObject(value) ? mergeThemeValues(value, defaultValue) : value;
    }

    if (!isTransformOperation(operation)) return value;
    if (operation !== TransformOperation.Apply && isPlainObject(value) && operationKey(value) === operation)
        return value;

    const { themeValue } = transformOperations[operation];
    if (themeValue === 'replace') return value;

    const args = defaultValue[operation];
    const mergedArgs = themeValue(value, isArray(args) ? args : [args], mergeThemeValue);
    return mergedArgs == null ? value : { [operation]: mergedArgs };
}

function isTransformOperation(operation: Operation): operation is TransformOperation {
    return operation in transformOperations;
}
