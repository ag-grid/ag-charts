import {
    Debug,
    Graph,
    type Logger,
    ModuleRegistry,
    type ModuleScope,
    type PlainObject,
    type Resolved,
    SKIP_JS_BUILTINS,
    type Vertex,
    ambientLog,
    isObject,
    isObjectLike,
    isPlainObject,
    pick,
    simpleMemorize,
    without,
} from 'ag-charts-core';

import { detectChartType } from '../chart/mapping/types';
import type { ChartTheme } from '../chart/themes/chartTheme';
import { type PaletteType, paletteType } from './coreModulesTypes';
import { type CssColorResolver, isCssColorExpression } from './cssColorResolver';
import {
    LocationOperation,
    type Operation,
    RAW_OPERANDS_FROM,
    getOperation,
    isOperation,
    operations,
} from './optionsGraphOperations';
import {
    AUTO_ENABLE_EDGE,
    AUTO_ENABLE_VALUE_EDGE,
    CHILDREN_SOURCE_EDGE,
    CLONE_DEFAULTS_EDGE,
    CLONE_OVERRIDES_EDGE,
    DEFAULTS_EDGE,
    DEPENDENCY_EDGE,
    OPERATION_EDGE,
    OPERATION_VALUE_EDGE,
    OVERRIDES_EDGE,
    type OptionSource,
    type OptionsGraphInterface,
    type OverrideTypeKeys,
    PARTIAL_DEFAULTS_EDGE,
    PATH_ARRAY_EDGE,
    PATH_EDGE,
    PRUNE_EDGE,
    RESOLVED_TO_BRANCH,
    SHALLOW_OPTION_KEYS,
    USER_OPTIONS_EDGE,
    USER_PARTIAL_OPTIONS_EDGE,
    getPathSafe,
    hasPathSafe,
    hasTemplatePathSafe,
    isColorOptionPath,
    isListIndex,
    setPathSafe,
} from './optionsGraphUtils';
import { OptionsPartialCache } from './optionsPartialCache';

const debug = Debug.create('opts', 'options-graph');

/** The edges from an option to what its value is made of: its children, its sources, operation values and dependencies. */
const VALUE_SOURCE_EDGES = new Set<unknown>([
    PATH_EDGE,
    DEFAULTS_EDGE,
    CLONE_DEFAULTS_EDGE,
    OVERRIDES_EDGE,
    CLONE_OVERRIDES_EDGE,
    USER_OPTIONS_EDGE,
    USER_PARTIAL_OPTIONS_EDGE,
    PARTIAL_DEFAULTS_EDGE,
    OPERATION_VALUE_EDGE,
    DEPENDENCY_EDGE,
]);

function startsWithPath(path: ReadonlyArray<string>, prefix: ReadonlyArray<string>) {
    return prefix.length <= path.length && prefix.every((segment, index) => path[index] === segment);
}

/** A colour option whose CSS expression has no colour, so the next source of that option applies instead. */
const UNRESOLVED_CSS_COLOR = Symbol('unresolved-css-color');

// Interface that only exposes safe access methods to the OptionsGraph.
export interface OptionsGraphAccessor {
    resolve(logger: Logger | undefined, cssColors?: CssColorResolver): PlainObject;
    resolveParams(): PlainObject;
    resolveAnnotationThemes(): PlainObject;
    resolvePartial<T extends PlainObject>(
        logger: Logger | undefined,
        path: Array<string>,
        partialOptions?: T,
        resolveOptions?: OptionsGraphAccessorResolvePartialOptions,
        cssColors?: CssColorResolver
    ): Resolved<Partial<T>> | undefined;
    clearSafe(): void;
    getOptionSource(path: Array<string>): OptionSource | undefined;
    derivationSources(path: Array<string>, keys: ReadonlyArray<string>): Set<string> | undefined;
    releaseStates(resolveStates: () => void): void;
}

export interface OptionsGraphAccessorResolvePartialOptions {
    permissivePath?: boolean;
    pick?: boolean;
    proxyPaths?: Record<string, Array<string>>;
    /** The caller only reads the result, so a cached one is returned without a copy. */
    shared?: boolean;
    /** Asks whether an option at one of `keys` derives its value from a given option, setting `derives` if so. */
    derivation?: PartialDerivation;
}

/** See {@link OptionsGraphAccessorResolvePartialOptions.derivation}. */
export interface PartialDerivation {
    readonly keys: ReadonlyArray<string>;
    derives?: boolean;
}

export const createOptionsGraphMemoised = simpleMemorize(createOptionsGraph);

/** Theme defaults for one series type, resolved without user options or theme overrides. */
export const resolveSeriesThemeDefaultsMemoised = simpleMemorize(resolveSeriesThemeDefaults);
function resolveSeriesThemeDefaults(
    theme: ChartTheme,
    seriesType: string,
    moduleRegistry: ModuleScope,
    cssColors: CssColorResolver | undefined
): PlainObject {
    const optionsGraph = new OptionsGraph(
        theme.config,
        { series: [{ type: seriesType }] },
        theme.params,
        theme.getThemeParameters(),
        theme.palette,
        undefined,
        theme.isDark,
        undefined,
        moduleRegistry,
        theme.chartDefaults,
        theme.userParams
    );
    const { series } = optionsGraph.resolve(undefined, cssColors);
    optionsGraph.clearSafe();
    return Array.isArray(series) && isPlainObject(series[0]) ? series[0] : {};
}

export function resolveSeriesThemeOption(
    theme: ChartTheme,
    seriesOptions: PlainObject,
    key: string,
    moduleRegistry: ModuleScope
): unknown {
    const optionsGraph = new OptionsGraph(
        theme.config,
        { series: [seriesOptions] },
        theme.params,
        theme.getThemeParameters(),
        theme.palette,
        theme.overrides,
        theme.isDark,
        undefined,
        moduleRegistry,
        theme.chartDefaults,
        theme.userParams
    );
    const { series } = optionsGraph.resolve(undefined);
    optionsGraph.clearSafe();
    return Array.isArray(series) && isPlainObject(series[0]) ? series[0][key] : undefined;
}

/** Only an object under a type key is a type block; any other value there stays a shared option. */
function withoutTypeKeys(overrides: PlainObject, types: ReadonlyArray<string>): PlainObject {
    const typeKeys = types.filter((type) => isPlainObject(overrides[type]));
    return typeKeys.length === 0 ? overrides : without(overrides, typeKeys);
}

/** An `$apply` given override paths applies those overrides to each item itself, so it must list every namespace. */
function appliesOverridesPerItem(config: unknown): boolean {
    return isPlainObject(config) && Array.isArray(config.$apply) && config.$apply.length > 2;
}

/** Drops the overrides that `config` applies per item, so they are not also built onto the array as an object. */
function withoutPerItemOverrides(overrides: PlainObject, config: unknown): PlainObject {
    if (!isPlainObject(config)) return overrides;

    let result: PlainObject | undefined;
    for (const key of Object.keys(overrides)) {
        const value = overrides[key];
        if (appliesOverridesPerItem(config[key])) {
            result ??= { ...overrides };
            delete result[key];
        } else if (isPlainObject(value)) {
            const filtered = withoutPerItemOverrides(value, config[key]);
            if (filtered !== value) {
                result ??= { ...overrides };
                result[key] = filtered;
            }
        }
    }
    return result ?? overrides;
}

export function createOptionsGraph(
    theme: ChartTheme,
    options: PlainObject,
    presetOptions?: PlainObject,
    moduleRegistry?: ModuleScope
): OptionsGraphAccessor {
    return debug.group('OptionsGraph.constructor()', () => {
        const optionsGraph = new OptionsGraph(
            theme.config,
            options,
            theme.params,
            theme.getThemeParameters(),
            theme.palette,
            theme.overrides,
            theme.isDark,
            presetOptions,
            moduleRegistry,
            theme.chartDefaults,
            theme.userParams
        );

        return {
            resolve(logger, cssColors) {
                return optionsGraph.resolve(logger, cssColors);
            },
            resolveParams() {
                return optionsGraph.resolveParams();
            },
            resolveAnnotationThemes() {
                return optionsGraph.resolveAnnotationThemes();
            },
            resolvePartial(logger, path, partialOptions, resolveOptions, cssColors) {
                return optionsGraph.resolvePartial(logger, path, partialOptions, resolveOptions, cssColors);
            },
            clearSafe() {
                return optionsGraph.clearSafe();
            },
            getOptionSource(path) {
                return optionsGraph.getOptionSource(path);
            },
            derivationSources(path, keys) {
                return optionsGraph.derivationSources(path, keys);
            },
            releaseStates(resolveStates) {
                return optionsGraph.releaseStates(resolveStates);
            },
        };
    });
}

// Array values here are ordered fallback lists or severity sets, so a user array replaces the theme
// default wholesale rather than merging index-by-index. Non-array values are still descended.
const ATOMIC_LIST_OPTION_KEYS = new Set<string>([
    'placement',
    'orientation',
    'rotation',
    'consoleOn',
    'showOverlayOn',
    'throwOn',
    'crosshairSnapTo',
]);

/**
 * The OptionsGraph combines the theme config, params, palette, overrides and user options into a graph which can then
 * be resolved down into an object.
 */
export class OptionsGraph extends Graph<unknown, string> implements OptionsGraphInterface {
    // The default priority order in which to resolve options values.
    private static readonly EDGE_PRIORITY = [
        USER_OPTIONS_EDGE,
        OVERRIDES_EDGE,
        CLONE_OVERRIDES_EDGE,
        CLONE_DEFAULTS_EDGE,
        DEFAULTS_EDGE,
    ];

    private static readonly PARTIAL_EDGE_PRIORITY = [
        USER_PARTIAL_OPTIONS_EDGE,
        USER_OPTIONS_EDGE,
        OVERRIDES_EDGE,
        CLONE_OVERRIDES_EDGE,
        PARTIAL_DEFAULTS_EDGE,
        CLONE_DEFAULTS_EDGE,
        DEFAULTS_EDGE,
    ];

    private static readonly GRAFT_EDGE = DEFAULTS_EDGE;

    private static readonly SOURCE_EDGES = [
        DEFAULTS_EDGE,
        CLONE_DEFAULTS_EDGE,
        OVERRIDES_EDGE,
        CLONE_OVERRIDES_EDGE,
        USER_OPTIONS_EDGE,
        USER_PARTIAL_OPTIONS_EDGE,
        PARTIAL_DEFAULTS_EDGE,
    ];

    // These keys must be excluded when building the graph, they are instead resolved separately since they are objects
    // that must be applied to arrays.
    private static readonly COMPLEX_KEYS = ['annotations', 'axes', 'series'];

    private static readonly ANNOTATIONS_OPTIONS_KEYS = [
        'axesButtons',
        'axisLabel',
        'data',
        'enabled',
        'lastPriceLine',
        'magnet',
        'optionsToolbar',
        'snap',
        'toolbar',
        'xKey',
        'volumeKey',
    ];

    // If any of these keys are present in the resolved object then calling `clearSafe()` will not clear the graph.
    private static readonly UNSAFE_CLEAR_KEYS = new Set(['itemStyler', 'styler']);

    // These key–operation pairs are always resolved through the default operation, even when a user option is
    // supplied, allowing the operation to transform the user option.
    private static readonly TRANSFORM_USER_KEY_OPERATION_PAIRS: Record<string, string> = {
        padding: '$applyPadding',
        fills: '$applyCycle',
        strokes: '$applyCycle',
        lineDash: '$applyLineDash',
    };

    public readonly paletteType: PaletteType;

    // Set only for the duration of a resolve call. The graph instance is memoised and shared
    // between charts with identical options, so it must never retain one chart's logger.
    private activeLogger: Logger | undefined;

    // Held like the logger: colours are computed against one chart's container, which a shared graph must not keep.
    private activeCssColors: CssColorResolver | undefined;
    private partialCssColors: CssColorResolver | undefined;
    // OPTIMIZATION: charts sharing this graph keep each other's cached partials unless one resolved a CSS colour.
    private cssColorsConsulted = false;

    // Graph construction happens before any chart resolves through it, so warnings raised there
    // are held until the first resolve can route them to that chart's logger.
    private readonly pendingWarnings: string[] = [];

    warnOnce(message: string) {
        if (this.activeLogger == null) {
            this.pendingWarnings.push(message);
        } else {
            this.activeLogger.warnOnce(message);
        }
    }

    // The current priority order in which to resolve options values.
    private edgePriority = [...OptionsGraph.EDGE_PRIORITY];

    // The edge value to use when grafting new branches onto the graph from operations.
    private graftEdge = OptionsGraph.GRAFT_EDGE;

    // The initial vertices for different branches of the graph that are resolved separately.
    private root?: Vertex<unknown>;
    private params?: Vertex<unknown>;
    private annotations?: Vertex<unknown>;

    // Store the resolved objects generated from the graph.
    private resolved: PlainObject | undefined;
    private resolvedParams: PlainObject = {};
    private resolvedAnnotations: PlainObject = {};

    // The current value referenced by operations that use `$1`.
    private readonly value$1: Map<string, unknown> = new Map();

    private readonly cachedPathVertices: Map<string, Vertex<unknown>> = new Map();

    private readonly cachedPartials = new OptionsPartialCache();

    private hasUnsafeClearKeys = false;

    // Kept apart from `resolved`, and through `clear()`, so the options carry no provenance of their own. Resolving
    // keeps each source with its vertex's path array, and a path is joined only once a source is asked for.
    private readonly optionSources = new Map<string, OptionSource>();
    private readonly sourcePaths: Array<Array<string>> = [];
    private readonly sourceValues: Array<OptionSource> = [];
    private keyedSources = 0;

    private userPartialOptions?: PlainObject;
    private rollbackVertices: Array<Vertex<unknown, unknown>> = [];
    private rollbackEdgesFrom: Array<Vertex<unknown, unknown>> = [];
    private rollbackEdgesTo: Array<Vertex<unknown, unknown>> = [];
    private rollbackEdgesValue: Array<string> = [];
    private isRollingBack = false;
    private statesPending = false;
    private readonly overwrittenPaths: Array<Array<string>> = [];
    private readonly overwrittenValues: unknown[] = [];
    // The vertices a partial has resolved into the resolved options, each with how many edges it had grafted by the end.
    private readonly partialResolved = new Map<Vertex<unknown>, number>();
    private partialPath: Array<string> | undefined;

    // Records the already resolved root ancestors, i.e. vertices with a path of a single segment
    private readonly resolvedRootAncestorsPaths = new Set();

    private resolveFresh = false;

    // The primary series type, used to resolve series-namespaced theme overrides and defaults.
    private readonly seriesType: string | undefined;

    // The theme entry the chart-level defaults come from: the lead series type's, else the chart type's.
    private readonly leadThemeEntry: PlainObject | undefined;

    constructor(
        private readonly config: PlainObject = {},
        private readonly userOptions: PlainObject = {},
        params: PlainObject | undefined = undefined,
        fallbackParams: PlainObject = {},
        public readonly palette: PlainObject = {},
        private readonly overrides: PlainObject | undefined = undefined,
        public readonly isDark: boolean = false,
        private readonly presetOptions: PlainObject = {},
        public readonly moduleRegistry: ModuleScope = ModuleRegistry.resolveModuleScope(),
        chartDefaults: PlainObject = {},
        private readonly userParams: PlainObject = {}
    ) {
        super({
            cachedNeighboursEdge: PATH_EDGE,
            processedEdge: OPERATION_EDGE,
            singleValueEdges: new Set([USER_PARTIAL_OPTIONS_EDGE, USER_OPTIONS_EDGE]),
        });

        this.root = this.addVertex('root');
        this.params = this.addVertex('params');
        this.annotations = this.addVertex('annotations');

        this.paletteType = isObject(userOptions?.theme) ? paletteType(userOptions.theme?.palette) : 'inbuilt';

        // Extract the primary series type, bypassing the graph so we have it ready immediately.
        const seriesType: string | undefined = userOptions.series?.[0]?.type;
        this.seriesType = seriesType;
        const chartType = detectChartType(userOptions, this.moduleRegistry);
        const themeDefaults = (seriesType == null ? undefined : config[seriesType]) ?? chartDefaults[chartType];
        this.leadThemeEntry = themeDefaults;

        // Build the initial user options, defaults, common and series overrides graphs on the root.
        debug('build user');
        this.buildGraphFromObject(
            this.root,
            USER_OPTIONS_EDGE,
            without(userOptions, ['theme']),
            undefined,
            undefined,
            undefined,
            true
        );
        debug('build defaults');
        this.buildGraphFromObject(this.root, DEFAULTS_EDGE, without(themeDefaults, OptionsGraph.COMPLEX_KEYS));

        // Build series overrides before common overrides as series take priority
        const seriesOverrides =
            overrides && seriesType != null
                ? withoutPerItemOverrides(without(overrides[seriesType], OptionsGraph.COMPLEX_KEYS), themeDefaults)
                : {};
        if (Object.keys(seriesOverrides).length > 0) {
            debug('build series overrides');
            this.buildGraphFromObject(this.root, OVERRIDES_EDGE, seriesOverrides);
        }

        const commonOverrides = overrides
            ? withoutPerItemOverrides(without(overrides.common, OptionsGraph.COMPLEX_KEYS), themeDefaults)
            : {};
        if (Object.keys(commonOverrides).length > 0) {
            debug('build common overrides');
            this.buildGraphFromObject(
                this.root,
                OVERRIDES_EDGE,
                chartType === 'cartesian' ? commonOverrides : without(commonOverrides, ['zoom', 'navigator'])
            );
        }

        // Build the theme parameters graph.
        if (params) {
            debug('build params');
            this.buildGraphFromObject(this.params, DEFAULTS_EDGE, params);
            const hasCycle = this.findAndWarnParamsCycle(this.neighboursWithEdgeValue(this.params, PATH_EDGE));
            if (hasCycle) {
                this.params = this.addVertex('params');
                this.buildGraphFromObject(this.params, DEFAULTS_EDGE, fallbackParams);
            }
        }

        // Build the axes and series defaults onto the `axes` and `series` keys. While these values are arrays, we can
        // apply this to each item in the array with the `$applyTheme` operator. This extracts the config from the
        // object by type and merges it with the user options.
        const axesVertex = this.findNeighbourWithValue(this.root, 'axes', PATH_EDGE);
        const seriesVertex = this.findNeighbourWithValue(this.root, 'series', PATH_EDGE);
        if (axesVertex) {
            debug('build axes');
            this.buildGraphFromObject(axesVertex, DEFAULTS_EDGE, {
                $applyLeadTheme: [
                    ['/axes/$axisType/$position', '/axes/$axisType'],
                    {
                        axisType: { $path: ['./type', 'category'] },
                        position: { $path: ['./position'] },
                    },
                    ['top', 'right', 'bottom', 'left'],
                ],
            });
        }
        if (seriesVertex) {
            debug('build series');
            this.buildGraphFromObject(seriesVertex, DEFAULTS_EDGE, {
                $applyTheme: ['/$seriesType/series', { seriesType: { $path: ['./type', 'line'] } }],
            });
        }

        // Build the annotations graphs by splitting the annotation types and options.
        const annotationsTypeConfig = without(themeDefaults?.annotations ?? {}, OptionsGraph.ANNOTATIONS_OPTIONS_KEYS);
        if (Object.keys(annotationsTypeConfig).length > 0) {
            debug('build annotations type config');
            this.buildGraphFromObject(this.annotations, DEFAULTS_EDGE, annotationsTypeConfig);
        }

        const annotationsTypeOverrides = without(
            overrides?.common?.annotations ?? {},
            OptionsGraph.ANNOTATIONS_OPTIONS_KEYS
        );
        if (Object.keys(annotationsTypeOverrides).length > 0) {
            debug('build annotations type overrides');
            this.buildGraphFromObject(this.annotations, OVERRIDES_EDGE, annotationsTypeOverrides);
        }

        const annotationsConfig = pick(themeDefaults?.annotations ?? {}, OptionsGraph.ANNOTATIONS_OPTIONS_KEYS);
        if (Object.keys(annotationsConfig).length > 0) {
            debug('build annotations config');
            this.buildGraphFromObject(this.root, DEFAULTS_EDGE, { annotations: annotationsConfig });
        }

        const annotationsOverrides = pick(overrides?.common?.annotations ?? {}, OptionsGraph.ANNOTATIONS_OPTIONS_KEYS);
        if (Object.keys(annotationsOverrides).length > 0) {
            debug('build annotations overrides');
            this.buildGraphFromObject(this.root, OVERRIDES_EDGE, { annotations: annotationsOverrides });
        }

        // Once the full "static" version of the graph has been built, then graft on the dependencies. This ensures all
        // the dependents have been established and so the edges can be built in a single pass.
        this.buildDependencyGraph();
    }

    override clear() {
        debug.group('OptionsGraph.clear()', () => {
            super.clear();
            this.cachedPathVertices.clear();
            this.cachedPartials.clear();
            this.root = undefined;
            this.params = undefined;
            this.annotations = undefined;
            debug('cleared');
        });
    }

    clearSafe() {
        if (this.hasUnsafeClearKeys) return;
        if (this.statesDerive()) {
            this.statesPending = true;
            return;
        }
        this.clear();
    }

    /** Clears a graph that {@link clearSafe} kept for the state styles, once `resolveStates` has resolved them. */
    releaseStates(resolveStates: () => void) {
        if (!this.statesPending) return;
        this.statesPending = false;
        resolveStates();
        this.clear();
    }

    /** Whether a series option derives from one its highlight or selection styles set, which a style view resolves. */
    private statesDerive(): boolean {
        const series = this.resolved?.series;
        if (!Array.isArray(series)) return false;
        for (let index = 0; index < series.length; index++) {
            const options = series[index];
            if (!isPlainObject(options)) continue;
            const stateKeys = new Set<string>();
            for (const states of [options.highlight, options.selection]) {
                if (!isPlainObject(states)) continue;
                for (const style of Object.values(states)) {
                    if (isPlainObject(style)) for (const key of Object.keys(style)) stateKeys.add(key);
                }
            }
            if (stateKeys.size === 0) continue;
            const path = ['series', `${index}`];
            // The state styles read the series options themselves, which is no derivation of a style.
            const readers = Object.keys(options).filter((key) => key !== 'highlight' && key !== 'selection');
            const derives = this.someDependency(
                path,
                readers,
                (target) => target.length > path.length && startsWithPath(target, path) && stateKeys.has(target.at(-1)!)
            );
            if (derives) return true;
        }
        return false;
    }

    resolve(logger: Logger | undefined, cssColors?: CssColorResolver) {
        return this.withContext(logger, cssColors, () =>
            debug.group('OptionsGraph.resolve()', () => {
                this.resolved = {};
                this.optionSources.clear();
                this.sourcePaths.length = 0;
                this.sourceValues.length = 0;
                this.keyedSources = 0;
                this.resolvedParams = {};
                this.resolvedAnnotations = {};

                debug('resolve params');
                this.resolveVertex(this.params!, this.resolvedParams);
                debug('resolve annotations');
                this.resolveVertex(this.annotations!, this.resolvedAnnotations);

                debug('resolve root');
                this.resolveVertex(this.root!);
                debug('resolved root', this.resolved);

                debug('vertex count', this.getVertexCount());
                debug('edge count', this.getEdgeCount());

                return this.resolved;
            })
        );
    }

    resolveParams() {
        return this.resolvedParams;
    }

    resolveAnnotationThemes() {
        return this.resolvedAnnotations;
    }

    override addVertex(value: unknown) {
        const vertex = super.addVertex(value);
        if (this.isRollingBack) {
            this.rollbackVertices.push(vertex);
        }
        return vertex;
    }

    override addEdge(from: Vertex<unknown, unknown>, to: Vertex<unknown, unknown>, edge: string): void {
        const hasEdge = (this.neighboursWithEdgeValue(from, edge)?.indexOf(to) ?? -1) !== -1;
        if (this.isRollingBack && !hasEdge) {
            this.rollbackEdgesFrom.push(from);
            this.rollbackEdgesTo.push(to);
            this.rollbackEdgesValue.push(edge);
        }
        super.addEdge(from, to, edge);
    }

    mergeConditionalBranch(dest: Vertex<unknown>, branch: Vertex<unknown>): void {
        if (dest === branch) return;

        // Add missing source edges to dest
        for (const edge of OptionsGraph.SOURCE_EDGES) {
            const branchValueVertex = this.findNeighbour(branch, edge);
            if (branchValueVertex && !this.findNeighbour(dest, edge)) {
                this.addEdge(dest, branchValueVertex, edge);
            }
        }

        // Recursiveness:
        for (const branchChild of this.neighboursWithEdgeValue(branch, PATH_EDGE) ?? []) {
            const key = this.getVertexValue(branchChild);
            const destChild = this.findNeighbourWithValue(dest, key, PATH_EDGE);
            if (destChild) {
                this.mergeConditionalBranch(destChild, branchChild);
            } else {
                this.addEdge(dest, branchChild, PATH_EDGE);
            }
        }
    }

    /**
     * Resolve partial options against the existing graph at a given path without overriding the existing user values.
     * Returns an object with only those keys that were also present within `partialOptions`.
     */
    resolvePartial<T extends PlainObject>(
        logger: Logger | undefined,
        path: Array<string>,
        partialOptions?: T,
        resolveOptions?: OptionsGraphAccessorResolvePartialOptions,
        cssColors?: CssColorResolver
    ): Resolved<Partial<T>> | undefined {
        if (!partialOptions) return;

        return this.withContext(logger, cssColors, () =>
            this.resolvePartialInternal(path, partialOptions, resolveOptions)
        );
    }

    findVertexAtPath(path: Array<string>) {
        const key = path.join('.');
        if (this.cachedPathVertices.has(key)) {
            return this.cachedPathVertices.get(key);
        }
        const vertex = this.findVertexAlongEdge(this.root!, path, PATH_EDGE);
        if (!vertex) return;
        this.cachedPathVertices.set(key, vertex);
        return vertex;
    }

    /**
     * Whether an option at `path` and one of `keys` reads, through an operation that records a dependency such as
     * `$path`, an option at or under `path` and one of `sources`, directly or through other options.
     */
    private dependsOnAny(path: Array<string>, keys: ReadonlyArray<string>, sources: ReadonlyArray<string>): boolean {
        const sourcePaths = sources.map((source) => [...path, source]);
        return this.someDependency(
            path,
            keys,
            (target) =>
                target.length >= path.length &&
                sourcePaths.some((source) => startsWithPath(target, source) || startsWithPath(source, target))
        );
    }

    /**
     * The keys under `path` whose options an option at `path` and one of `keys` reads, as {@link dependsOnAny} finds
     * them; `undefined` where one reads the option at `path` whole, and so every key under it.
     */
    derivationSources(path: Array<string>, keys: ReadonlyArray<string>): Set<string> | undefined {
        const sources = new Set<string>();
        // A cleared graph resolves no partial, so nothing derives through it.
        if (!this.root) return sources;
        const readsWhole = this.someDependency(path, keys, (target) => {
            if (target.length < path.length || !startsWithPath(target, path)) return false;
            if (target.length === path.length) return true;
            sources.add(target[path.length]);
            return false;
        });
        return readsWhole ? undefined : sources;
    }

    /** Whether `reads` holds for the path of an option that an option at `path` and one of `keys` depends on. */
    private someDependency(
        path: Array<string>,
        keys: ReadonlyArray<string>,
        reads: (target: Array<string>) => boolean
    ): boolean {
        const stack: Array<Vertex<unknown>> = [];
        for (const key of keys) {
            const vertex = this.findVertexAtPath([...path, key]);
            if (vertex != null) stack.push(vertex);
        }
        const visited = new Set<Vertex<unknown>>();
        while (stack.length > 0) {
            const vertex = stack.pop()!;
            if (visited.has(vertex)) continue;
            visited.add(vertex);
            for (const [edge, neighbours] of vertex.edges) {
                if (!VALUE_SOURCE_EDGES.has(edge)) continue;
                for (const neighbour of neighbours) {
                    if (edge === DEPENDENCY_EDGE && reads(this.getPathArray(neighbour))) return true;
                    stack.push(neighbour);
                }
            }
        }
        return false;
    }

    hasUserParam(name: string) {
        return this.userParams[name] != null;
    }

    hasUserOption(path: Array<string>) {
        const hasUserOptionSimple = hasPathSafe(this.userOptions, path);
        if (hasUserOptionSimple) return true;

        // In some cases we expand the user options edge of the graph with additional values. These will not appear in
        // the original object and must be found in the graph.
        const pathVertex = this.findVertexAtPath(path);
        if (pathVertex) {
            if (this.findNeighbour(pathVertex, USER_OPTIONS_EDGE) != null) return true;
            if (this.findNeighbour(pathVertex, USER_PARTIAL_OPTIONS_EDGE) != null) return true;
            const childrenSource = this.findNeighbourValue(pathVertex, CHILDREN_SOURCE_EDGE);
            return childrenSource === USER_OPTIONS_EDGE || childrenSource === USER_PARTIAL_OPTIONS_EDGE;
        }

        return false;
    }

    /**
     * Get the value from the user options at the given path. This method is dangerous since it does not resolve
     * through the graph, however is useful for operations that operate on their own path where attempting to
     * resolve would cause an infinite loop.
     */
    dangerouslyGetUserOption(path: Array<string>) {
        if (this.userPartialOptions) {
            const value = getPathSafe(this.userPartialOptions, path);
            if (value != null) return value;
        }

        return getPathSafe(this.userOptions, path);
    }

    /**
     * Get the value from the theme overrides at the given path, mirroring {@link dangerouslyGetUserOption} but reading
     * from `this.overrides`. Resolves the same namespaces the constructor unwraps onto the graph: a series-type key
     * (e.g. `overrides.line`) takes priority over `overrides.common`, which takes priority over a directly-namespaced
     * override. Dangerous in the same sense — it does not resolve through the graph, so operations can read their own
     * override value without triggering an infinite resolution loop.
     */
    dangerouslyGetThemeOverride(path: Array<string>) {
        if (this.overrides == null) return undefined;

        if (path[0] === 'axes' && path.length > 1) {
            const axisType = this.getResolvedPath(['axes', path[1], 'type']) as string;
            return (
                (this.seriesType == null
                    ? undefined
                    : getPathSafe(this.overrides, [this.seriesType, 'axes', axisType, ...path.slice(2)])) ??
                getPathSafe(this.overrides, ['common', 'axes', axisType, ...path.slice(2)])
            );
        }

        if (path[0] === 'series' && path.length > 1) {
            const seriesType = this.getResolvedPath(['series', path[1], 'type']) as string;
            return getPathSafe(this.overrides, [seriesType, 'series', ...path.slice(2)]);
        }

        return (
            (this.seriesType == null ? undefined : getPathSafe(this.overrides, [this.seriesType, ...path])) ??
            getPathSafe(this.overrides, ['common', ...path]) ??
            getPathSafe(this.overrides, path)
        );
    }

    hasThemeOverride(path: Array<string>) {
        if (this.overrides == null) return false;

        if (path[0] === 'axes' && path.length > 1) {
            const axisType = this.getResolvedPath(['axes', path[1], 'type']) as string;
            if (this.hasAxisTemplateOverride(['common', 'axes', axisType], path)) {
                return true;
            }

            const seriesType = this.getResolvedPath(['series', '0', 'type']) as string;
            return this.hasAxisTemplateOverride([seriesType, 'axes', axisType], path);
        }

        if (path[0] === 'series' && path.length > 1) {
            const seriesType = this.getResolvedPath(['series', path[1], 'type']) as string;
            return hasPathSafe(this.overrides, [seriesType, 'series', ...path.slice(2)]);
        }

        return (
            (this.seriesType != null && hasTemplatePathSafe(this.overrides, [this.seriesType, ...path])) ||
            hasTemplatePathSafe(this.overrides, ['common', ...path]) ||
            hasPathSafe(this.overrides, path)
        );
    }

    /**
     * Axis themes hold list options such as cross lines as one template object, optionally keyed by each item's
     * `type`, so an axis path below `axes.<id>` matches either form. Series themes have no list templates.
     */
    private hasAxisTemplateOverride(namespace: string[], path: string[]) {
        const overrides = this.overrides!;
        const rest = path.slice(2);
        if (hasTemplatePathSafe(overrides, [...namespace, ...rest])) return true;

        const index = rest.findIndex(isListIndex);
        if (index === -1) return false;

        const type = this.dangerouslyGetUserOption([...path.slice(0, index + 3), 'type']);
        if (typeof type !== 'string') return false;

        return hasTemplatePathSafe(overrides, [...namespace, ...rest.slice(0, index), type, ...rest.slice(index + 1)]);
    }

    getParamValue(pathString: string) {
        const path = pathString.split('.');

        const resolvedParam = getPathSafe(this.resolvedParams, path);
        if (resolvedParam != null) {
            return resolvedParam;
        }

        const paramVertex = this.findVertexAlongEdge(this.params!, path, PATH_EDGE);
        if (!paramVertex) return;

        const defaultValueVertex = this.findNeighbour(paramVertex, DEFAULTS_EDGE);
        if (!defaultValueVertex) return;

        const resolved = this.resolveVertexValue(paramVertex, defaultValueVertex);
        setPathSafe(this.resolvedParams, path, resolved);

        return resolved;
    }

    getPresetValue(path: Array<string>): unknown {
        return getPathSafe(this.presetOptions, path);
    }

    getPathArray(vertex: Vertex<unknown>): Array<string> {
        return (this.findNeighbourValue(vertex, PATH_ARRAY_EDGE) as Array<string> | undefined) ?? [];
    }

    getResolvedPath(path: Array<string>) {
        return getPathSafe(this.resolved!, path);
    }

    /**
     * Resolves the option at `path` within the partial being resolved, where no dependency edge has done so already:
     * one the theme grafts after its dependencies are built, as a mini-chart series is.
     */
    resolvePartialTarget(path: Array<string>) {
        const { partialPath } = this;
        if (partialPath == null || path.length <= partialPath.length || !startsWithPath(path, partialPath)) return;
        // OPTIMIZATION: walked from the root, as the path cache is empty for each partial and never holds a missing option.
        const vertex = this.findVertexAlongEdge(this.root!, path, PATH_EDGE);
        if (vertex == null || this.partialResolved.has(vertex)) return;
        this.resolveVertex(vertex);
    }

    setResolveFresh(fresh: boolean) {
        this.resolveFresh = fresh;
    }

    prune(vertex: Vertex<unknown>, edges: Array<string>) {
        this.addEdge(vertex, this.addVertex(edges), PRUNE_EDGE);
    }

    resolveVertexValue(vertex: Vertex<unknown>, valueVertex: Vertex<unknown>) {
        this.resolveVertexDependencies(valueVertex);

        const operation = this.findNeighbourValue(valueVertex, OPERATION_EDGE);
        if (operation && isOperation(operation)) {
            const operationValues = this.neighboursWithEdgeValue(valueVertex, OPERATION_VALUE_EDGE);
            const operator = operations[operation];
            const operatorFn = typeof operator === 'function' ? operator : operator.resolve;
            const resolved = operatorFn?.(this, vertex, operationValues ?? []);
            return resolved === RESOLVED_TO_BRANCH ? undefined : this.resolveCssColorOrUndefined(resolved, vertex);
        }

        let value = this.getVertexValue(valueVertex);

        if (Array.isArray(value)) {
            const object = {};
            this.resolveVertexChildren(valueVertex, object);
            value = getPathSafe(object, this.getPathArray(vertex));
        }

        return this.resolveCssColorOrUndefined(value, vertex);
    }

    /**
     * Resolve the value currently referenced by `$1` by the nearest self-or-ancestor that has a defined value.
     */
    resolveValue$1(pathArray: Array<string>) {
        for (let i = pathArray.length; i >= 0; i--) {
            const key = pathArray.slice(0, i).join('.');
            const resolvedValue = this.value$1.get(key);
            if (resolvedValue != undefined) {
                return resolvedValue;
            }
        }
    }

    /**
     * Graft a branch of the theme config onto the target vertex.
     */
    graftConfig(target: Vertex<unknown>, configPathArray: Array<string>, ignorePaths: Set<string>) {
        this.graftTheme(
            target,
            getPathSafe(this.config, configPathArray),
            configPathArray,
            configPathArray.slice(1),
            ignorePaths
        );
    }

    /**
     * Graft a branch of the lead theme entry onto the target vertex.
     */
    graftLeadConfig(target: Vertex<unknown>, entryPathArray: Array<string>, ignorePaths: Set<string>) {
        this.graftTheme(
            target,
            this.leadThemeEntry == null ? undefined : getPathSafe(this.leadThemeEntry, entryPathArray),
            this.seriesType == null ? undefined : [this.seriesType, ...entryPathArray],
            entryPathArray,
            ignorePaths
        );
    }

    private graftTheme(
        target: Vertex<unknown>,
        targetConfigObject: unknown,
        overridesPathArray: Array<string> | undefined,
        commonPathArray: Array<string>,
        ignorePaths: Set<string>
    ) {
        const targetPathArrayVertex = this.findNeighbour(target, PATH_ARRAY_EDGE);

        if (isObject(targetConfigObject)) {
            this.buildGraphFromObject(
                target,
                DEFAULTS_EDGE,
                targetConfigObject,
                targetPathArrayVertex,
                undefined,
                ignorePaths
            );
        }

        if (this.overrides) {
            const targetOverridesObject =
                overridesPathArray == null ? undefined : getPathSafe(this.overrides, overridesPathArray);
            if (isPlainObject(targetOverridesObject)) {
                this.buildGraphFromObject(
                    target,
                    OVERRIDES_EDGE,
                    withoutPerItemOverrides(targetOverridesObject, targetConfigObject),
                    targetPathArrayVertex,
                    undefined,
                    ignorePaths
                );
            }

            const commonOverridesObject = getPathSafe(this.overrides, ['common', ...commonPathArray]);
            if (isPlainObject(commonOverridesObject)) {
                this.buildGraphFromObject(
                    target,
                    OVERRIDES_EDGE,
                    withoutPerItemOverrides(commonOverridesObject, targetConfigObject),
                    targetPathArrayVertex,
                    undefined,
                    ignorePaths
                );
            }
        }

        this.buildDependencyGraph();
    }

    /**
     * Graft a given object onto the target vertex.
     */
    graftObject(
        target: Vertex<unknown>,
        object: PlainObject,
        overridesPathArrays?: Array<Array<string> | undefined>,
        edgeValue = this.graftEdge,
        typeKeys?: OverrideTypeKeys,
        userSource = false
    ) {
        const pathArrayVertex = this.findNeighbour(target, PATH_ARRAY_EDGE);
        this.buildGraphFromObject(target, edgeValue, object, pathArrayVertex, undefined, undefined, userSource);

        if (this.overrides && overridesPathArrays) {
            const overridesList: PlainObject[] = [];
            for (const overridePathArray of overridesPathArrays) {
                if (overridePathArray == null) continue;
                const overrides = getPathSafe(this.overrides, overridePathArray);
                if (overrides) overridesList.push(overrides);
            }

            // First added wins on an edge, so each type's overrides go in ahead of the shared ones.
            const type = typeKeys?.type;
            if (type != null && typeKeys?.types.includes(type)) {
                for (const overrides of overridesList) {
                    const typeOverrides = overrides[type];
                    if (isPlainObject(typeOverrides)) {
                        this.buildGraphFromObject(target, OVERRIDES_EDGE, typeOverrides, pathArrayVertex);
                    }
                }
            }

            for (const overrides of overridesList) {
                const sharedOverrides = typeKeys ? withoutTypeKeys(overrides, typeKeys.types) : overrides;
                this.buildGraphFromObject(target, OVERRIDES_EDGE, sharedOverrides, pathArrayVertex);
            }
        }

        this.buildDependencyGraph();
    }

    /**
     * Graft a given operation and value onto `path` child of the target vertex. The `ontoObject` value is built onto
     * the graph each time this function is called, at the given path, while `value` is used for value$1 where
     * `ontoObject` is an operation that invokes value$1.
     */
    graftValue(
        target: Vertex<unknown>,
        path: string,
        ontoObject: unknown,
        value: unknown,
        edgeValue = this.graftEdge,
        userSource = false
    ) {
        const pathArray = [...this.getPathArray(target), path];
        const pathVertex = this.findVertexAtPath(pathArray) ?? this.addVertex(path);

        // If the grafted value is a public operation, let it resolve normally as it will resolve to a unique leaf and
        // does not need to be handled like other values. Private operations will not reach this point.
        const operation = getOperation(value, this);
        if (operation) return;

        this.value$1.set(pathArray.join('.'), value);

        this.buildGraphFromValue(target, pathVertex, edgeValue, pathArray, ontoObject, undefined, userSource);
        this.buildDependencyGraph();
    }

    /**
     * Resolve a branch as if it were a child of the context vertex, but without attaching it to the resolved root.
     */
    graftAndResolveOrphan(context: Vertex<unknown>, branch: Vertex<unknown>) {
        const orphan: PlainObject = {};
        const orphanVertex = this.addVertex(orphan);
        const contextPathArray = this.getPathArray(context);

        this.graftAndResolveChildren(branch, orphanVertex, contextPathArray, []);
        this.resolveVertex(orphanVertex, orphan);

        return getPathSafe(orphan, contextPathArray);
    }

    /**
     * Resolve a value as if it were a child of the context vertex, but without attaching it to the resolved root.
     */
    graftAndResolveOrphanValue(
        context: Vertex<unknown>,
        ontoObject: unknown,
        path?: string,
        value: unknown = undefined,
        edgeValue = this.graftEdge
    ) {
        const orphan: PlainObject = {};
        const orphanVertex = this.addVertex(orphan);
        const contextPathArray = this.getPathArray(context);
        const pathArray = path == null ? contextPathArray : [...contextPathArray, path];
        const pathVertex = this.findVertexAtPath(pathArray) ?? this.addVertex(path);

        this.value$1.set(pathArray.join('.'), value);

        this.buildGraphFromValue(orphanVertex, pathVertex, edgeValue, pathArray, ontoObject);
        this.resolveVertex(orphanVertex, orphan);

        return getPathSafe(orphan, pathArray);
    }

    private buildGraphFromObject(
        parentVertex: Vertex<unknown>,
        edgeValue: string,
        object: PlainObject,
        pathArrayVertex?: Vertex<unknown>,
        shallowPaths: Set<string> = SHALLOW_OPTION_KEYS,
        ignorePaths?: Set<string>,
        userSource = false
    ) {
        const keys = Object.keys(object);
        const operation = getOperation(object, this, keys, userSource);
        if (operation === null) {
            this.warnRejectedOperator(pathArrayVertex ? (this.getVertexValue(pathArrayVertex) as Array<string>) : []);
            return;
        }
        if (operation) {
            const valueVertex = this.addVertex(object);
            this.addEdge(parentVertex, valueVertex, edgeValue);
            this.buildGraphFromOperation(valueVertex, edgeValue, operation, pathArrayVertex);
            return;
        }

        // Add a shallow empty value vertex to the parent if this object is empty
        if (keys.length === 0) {
            this.addEdge(parentVertex, this.addVertex(Array.isArray(object) ? [] : {}), edgeValue);
            this.buildGraphAutoEnable(parentVertex, edgeValue, object, undefined);
            return;
        }

        const pathVertices = this.getVertexChildrenByKey(parentVertex);
        const pathArray = pathArrayVertex ? (this.getVertexValue(pathArrayVertex) as Array<string>) : [];
        let enabledVertex: Vertex<unknown> | undefined;

        if (Array.isArray(object)) {
            this.addEdge(parentVertex, this.addVertex(edgeValue), CHILDREN_SOURCE_EDGE);
        }

        const childPathArray = [...pathArray];
        const pathArrayLength = pathArray.length;
        for (const key of keys) {
            if (ignorePaths?.has(key) || SKIP_JS_BUILTINS.has(key)) continue;

            const childPathVertex = pathVertices?.get(key) ?? this.addVertex(key);
            childPathArray[pathArrayLength] = key;

            const atomicList = ATOMIC_LIST_OPTION_KEYS.has(key) && Array.isArray(object[key]);
            if (shallowPaths?.has(key) || atomicList) {
                this.buildShallowGraphFromValue(parentVertex, childPathVertex, edgeValue, childPathArray, object[key]);
            } else {
                this.buildGraphFromValue(
                    parentVertex,
                    childPathVertex,
                    edgeValue,
                    childPathArray,
                    object[key],
                    shallowPaths,
                    userSource
                );
            }

            if (key === 'enabled') {
                enabledVertex = childPathVertex;
            }
        }

        this.buildGraphAutoEnable(parentVertex, edgeValue, object, enabledVertex);
    }

    private buildGraphAutoEnable(
        parentVertex: Vertex<unknown>,
        graftedEdge: string,
        object: PlainObject,
        enabledVertex: Vertex<unknown> | undefined
    ) {
        // A cloned override enables its target as a user option would: the theme styled the source, not the target.
        let edgeValue = graftedEdge;
        if (graftedEdge === CLONE_OVERRIDES_EDGE) edgeValue = USER_OPTIONS_EDGE;
        else if (graftedEdge === CLONE_DEFAULTS_EDGE || graftedEdge === PARTIAL_DEFAULTS_EDGE)
            edgeValue = DEFAULTS_EDGE;

        if (edgeValue === DEFAULTS_EDGE && !enabledVertex) return;
        if (edgeValue === USER_OPTIONS_EDGE && enabledVertex) return;
        if (
            edgeValue !== DEFAULTS_EDGE &&
            edgeValue !== USER_OPTIONS_EDGE &&
            edgeValue !== USER_PARTIAL_OPTIONS_EDGE &&
            edgeValue !== OVERRIDES_EDGE
        )
            return;

        let autoEnableVertex = this.findNeighbour(parentVertex, AUTO_ENABLE_EDGE);
        if (!autoEnableVertex) {
            autoEnableVertex = this.addVertex(AUTO_ENABLE_EDGE);
            this.addEdge(parentVertex, autoEnableVertex, AUTO_ENABLE_EDGE);
        }
        if (enabledVertex) {
            this.addEdge(enabledVertex, autoEnableVertex, AUTO_ENABLE_VALUE_EDGE);
        }

        const { enabled, _enabledFromTheme } = object;
        this.addEdge(
            autoEnableVertex,
            this.addVertex({ enabled, _enabledFromTheme, keys: Object.keys(object).length }),
            edgeValue
        );
    }

    private getVertexChildrenByKey(vertex: Vertex<unknown>) {
        const pathNeighbours = this.neighboursWithEdgeValue(vertex, PATH_EDGE);
        if (!pathNeighbours) return;

        const pathVertices = new Map();
        for (const neighbour of pathNeighbours) {
            pathVertices.set(this.getVertexValue(neighbour), neighbour);
        }
        return pathVertices;
    }

    private buildGraphFromValue(
        parentVertex: Vertex<unknown>,
        pathVertex: Vertex<unknown>,
        edgeValue: string,
        pathArray: Array<string>,
        value: unknown,
        shallowPaths?: Set<string>,
        userSource = false
    ) {
        const operation = getOperation(value, this, undefined, userSource);
        if (operation === null) {
            this.warnRejectedOperator(pathArray);
            return;
        }

        this.addEdge(parentVertex, pathVertex, PATH_EDGE);

        let pathArrayVertex = this.findNeighbour(pathVertex, PATH_ARRAY_EDGE);
        if (!pathArrayVertex) {
            pathArrayVertex = this.addVertex([...pathArray]);
            this.addEdge(pathVertex, pathArrayVertex, PATH_ARRAY_EDGE);
        }

        if (operation) {
            const valueVertex = this.addVertex(value);
            this.addEdge(pathVertex, valueVertex, edgeValue);
            this.addEdge(valueVertex, pathArrayVertex, PATH_ARRAY_EDGE);
            this.buildGraphFromOperation(valueVertex, edgeValue, operation, pathArrayVertex);
        } else if (isObjectLike(value)) {
            this.buildGraphFromObject(
                pathVertex,
                edgeValue,
                value,
                pathArrayVertex,
                shallowPaths,
                undefined,
                userSource
            );
        } else {
            const neighbour = this.findNeighbour(pathVertex, edgeValue);
            // Axis overrides can legitimately repeat a value on one edge; the last one added has priority.
            if (neighbour && this.getVertexValue(neighbour) === value) {
                return;
            }
            const valueVertex = this.addVertex(value);
            this.addEdge(pathVertex, valueVertex, edgeValue);
        }
    }

    private warnRejectedOperator(pathArray: Array<string>) {
        this.warnOnce(`Theme operators are only supported in themes, ignoring [${pathArray.join('.')}].`);
    }

    private buildShallowGraphFromValue(
        parentVertex: Vertex<unknown>,
        pathVertex: Vertex<unknown>,
        edgeValue: string,
        pathArray: Array<string>,
        value: unknown
    ) {
        this.addEdge(parentVertex, pathVertex, PATH_EDGE);

        let pathArrayVertex = this.findNeighbour(pathVertex, PATH_ARRAY_EDGE);
        if (!pathArrayVertex) {
            pathArrayVertex = this.addVertex([...pathArray]);
            this.addEdge(pathVertex, pathArrayVertex, PATH_ARRAY_EDGE);
        }

        const valueVertex = this.addVertex(value);
        this.addEdge(pathVertex, valueVertex, edgeValue);
    }

    private buildGraphFromOperation(
        valueVertex: Vertex<unknown>,
        edgeValue: string,
        operation: { operation: Operation; values: Array<Vertex<unknown>> },
        pathArrayVertex?: Vertex<unknown>
    ) {
        const operationVertex = this.addVertex(operation.operation);
        this.addEdge(valueVertex, operationVertex, OPERATION_EDGE);
        const rawFrom = RAW_OPERANDS_FROM[operation.operation] ?? Infinity;
        const { values } = operation;
        for (let i = 0; i < values.length; i++) {
            if (i >= rawFrom) {
                this.addEdge(valueVertex, this.addVertex(values[i]), OPERATION_VALUE_EDGE);
            } else {
                this.buildGraphFromOperationValue(valueVertex, values[i], edgeValue, pathArrayVertex);
            }
        }
    }

    private readonly EMPTY_PATH_ARRAY_VERTEX = this.addVertex([]);

    private buildGraphFromOperationValue(
        valueVertex: Vertex<unknown>,
        operationValue: unknown,
        edgeValue: string,
        pathArrayVertex: Vertex<unknown> = this.EMPTY_PATH_ARRAY_VERTEX
    ) {
        const operationValueVertex = this.addVertex(operationValue);
        this.addEdge(valueVertex, pathArrayVertex, PATH_ARRAY_EDGE);
        this.addEdge(valueVertex, operationValueVertex, OPERATION_VALUE_EDGE);

        const innerOperation = getOperation(operationValue, this);
        if (innerOperation) {
            this.buildGraphFromOperation(operationValueVertex, edgeValue, innerOperation, pathArrayVertex);
        } else if (isObjectLike(operationValue)) {
            this.buildGraphFromObject(operationValueVertex, edgeValue, operationValue, pathArrayVertex);
        }
    }

    private findAndWarnParamsCycle(
        vertices: Array<Vertex<unknown> | undefined> | undefined,
        visited?: Array<string>
    ): boolean {
        let result = false;
        if (!this.params || !vertices) return result;

        for (const vertex of vertices) {
            if (!vertex) continue;

            if (typeof vertex.value === 'string' && visited?.includes(vertex.value)) {
                this.warnOnce(`Infinite loop cycle found in theme params [${visited.join(' -> ')}], ignoring.`);
                return true;
            }

            const nextVisited = [...(visited ?? [])];

            if (typeof vertex.value === 'string') {
                nextVisited?.push(vertex.value);
            }

            // Since we only care about cycles in the params, we only need to check the default value edge.
            const valueVertex = this.findNeighbour(vertex, DEFAULTS_EDGE);
            if (!valueVertex) continue;

            result ||= this.findAndWarnParamsCycleVertex(valueVertex, nextVisited);
        }

        return result;
    }

    private findAndWarnParamsCycleVertex(valueVertex: Vertex<unknown>, visited: Array<string>): boolean {
        let result = false;

        const operation = this.findNeighbourValue(valueVertex, OPERATION_EDGE);
        if (!operation || !isOperation(operation)) return result;

        const operationValues = this.neighboursWithEdgeValue(valueVertex, OPERATION_VALUE_EDGE);
        if (!operationValues) return result;

        if (operation === LocationOperation.Ref) {
            const targetVertex = this.findNeighbourWithValue(this.params!, operationValues[0].value, PATH_EDGE);
            result ||= this.findAndWarnParamsCycle([targetVertex], visited);
        } else {
            for (const operationValue of operationValues) {
                result ||= this.findAndWarnParamsCycleVertex(operationValue, [...visited]);
            }
        }

        return result;
    }

    /**
     * Add dependency edges on operations that require other vertices to be resolved before the operation can be
     * resolved. Then clear the list of pending edges.
     */
    private buildDependencyGraph() {
        for (let i = 0; i < this.pendingProcessingEdgesFrom.length; i++) {
            const valueVertex = this.pendingProcessingEdgesFrom[i];
            const operationKeyVertex = this.pendingProcessingEdgesTo[i];
            const operation = this.getVertexValue(operationKeyVertex);
            if (!isOperation(operation)) continue;

            const operationValues = this.neighboursWithEdgeValue(valueVertex, OPERATION_VALUE_EDGE);
            const operator = operations[operation];
            const dependenciesFn = typeof operator === 'function' ? undefined : operator.dependencies;
            dependenciesFn?.(this, valueVertex, operationValues ?? []);
        }

        this.pendingProcessingEdgesFrom = [];
        this.pendingProcessingEdgesTo = [];
    }

    /**
     * Within the branch starting at the given vertex, reassign any value vertices and their operation key vertices to
     * the pending processing edges. These can then be built with `this.buildDependencyGraph()`.
     */
    private refreshPendingProcessingEdges(vertex: Vertex<unknown>) {
        const defaultValueVertex = this.findNeighbour(vertex, DEFAULTS_EDGE);
        const valueVertex = defaultValueVertex ?? vertex;
        const operationVertex = this.findNeighbour(valueVertex, OPERATION_EDGE);
        if (operationVertex) {
            this.pendingProcessingEdgesFrom.push(valueVertex);
            this.pendingProcessingEdgesTo.push(operationVertex);
            const neighbours = this.neighboursWithEdgeValue(valueVertex, OPERATION_VALUE_EDGE);
            if (neighbours) {
                for (const neighbour of neighbours) {
                    this.refreshPendingProcessingEdges(neighbour);
                }
            }
        }

        const neighbours = this.neighboursWithEdgeValue(vertex, PATH_EDGE);
        if (neighbours) {
            for (const neighbour of neighbours) {
                this.refreshPendingProcessingEdges(neighbour);
            }
        }
    }

    private resolveVertex(vertex: Vertex<unknown>, object: PlainObject = this.resolved!, prune?: unknown) {
        const pathArray = this.getPathArray(vertex);
        const rootAncestorPath = pathArray[0];

        if (pathArray.length === 1) {
            this.resolvedRootAncestorsPaths.add(rootAncestorPath);
        }

        // A root ancestor must resolve before its children, or the de-duplication below blocks the ancestor
        // object from ever being filled out (`/series` before `/series/0/type`).
        if (!this.resolveFresh && pathArray.length > 1 && !this.resolvedRootAncestorsPaths.has(rootAncestorPath)) {
            const rootAncestorVertex = this.findVertexAtPath([rootAncestorPath]);
            if (rootAncestorVertex) {
                this.resolveVertex(rootAncestorVertex, object, prune);
                return;
            }
        }

        // Resolve each vertex once to avoid duplicate vertices and edges; restricted to simple values so that
        // unresolved children are never skipped.
        if (!this.resolveFresh && this.userPartialOptions == null && object === this.resolved && pathArray.length > 0) {
            const resolvedVertexValue = getPathSafe(object, pathArray);
            if (resolvedVertexValue != null && !isPlainObject(resolvedVertexValue)) {
                return;
            }
        }

        const intoPartial = this.userPartialOptions != null && object === this.resolved;
        if (intoPartial) this.partialResolved.set(vertex, -1);
        this.resolveVertexInEdgePriority(vertex, object, pathArray, prune);
        this.resolveVertexAutoEnable(vertex, object, pathArray);
        this.resolveVertexChildren(vertex, object, prune);
        if (intoPartial) this.partialResolved.set(vertex, this.rollbackEdgesFrom.length);
    }

    private resolveVertexInEdgePriority(
        vertex: Vertex<unknown>,
        object: PlainObject,
        pathArray: Array<string>,
        prune?: unknown
    ) {
        const pathLeaf = pathArray.at(-1)!;
        const children = this.neighboursWithEdgeValue(vertex, PATH_EDGE);
        const edgePriority = this.getEdgePriority(vertex, pathLeaf);

        const [highestPriority] = edgePriority;

        for (const edgeValue of edgePriority) {
            const valueVertex = this.findNeighbour(vertex, edgeValue);
            if (valueVertex == null) continue;

            const value = this.resolveVertexValueInternal(vertex, valueVertex, pathArray);

            if (value === UNRESOLVED_CSS_COLOR) continue;

            // Only allow setting values to `undefined` from the highest priority edge
            if (value == null && edgeValue !== highestPriority) continue;

            // Avoid setting a value when the vertex has children and this is not the highest priority edge
            if (children && children.length > 0 && edgeValue !== highestPriority) continue;

            // Do not resolve edges that have been pruned
            if (Array.isArray(prune) && prune.includes(edgeValue)) continue;

            this.hasUnsafeClearKeys ||= value != null && OptionsGraph.UNSAFE_CLEAR_KEYS.has(pathLeaf);

            if (pathArray.length === 0) {
                if (value == null) continue;
                this.resolved = value;
            } else {
                if (object === this.resolved && this.userPartialOptions != null) {
                    const previous = getPathSafe(object, pathArray);
                    if (previous !== value) {
                        this.overwrittenPaths.push(pathArray);
                        this.overwrittenValues.push(previous);
                    }
                }
                setPathSafe(object, pathArray, value);
                // A partial's values style one item rather than set an option, so partials keep the full provenance.
                if (object === this.resolved && this.userPartialOptions == null) {
                    const container = isPlainObject(value) && children != null && children.length > 0;
                    this.recordOptionSource(vertex, pathArray, edgeValue, container);
                }
            }
            break;
        }
    }

    getOptionSource(path: Array<string>) {
        const { optionSources, sourcePaths, sourceValues } = this;
        for (; this.keyedSources < sourcePaths.length; this.keyedSources++) {
            optionSources.set(sourcePaths[this.keyedSources].join('.'), sourceValues[this.keyedSources]);
        }
        return optionSources.get(path.join('.'));
    }

    private recordOptionSource(
        vertex: Vertex<unknown>,
        pathArray: Array<string>,
        edgeValue: string,
        container: boolean
    ) {
        let source: OptionSource | undefined;
        if (pathArray.at(-1)! in OptionsGraph.TRANSFORM_USER_KEY_OPERATION_PAIRS) {
            // An operation, of the theme or an override, may win only to transform a user option beneath it.
            if (this.findNeighbour(vertex, USER_OPTIONS_EDGE) != null) {
                source = 'user';
            } else if (
                this.findNeighbour(vertex, OVERRIDES_EDGE) != null ||
                this.findNeighbour(vertex, CLONE_OVERRIDES_EDGE) != null
            ) {
                source = 'override';
            }
        } else if (container) {
            // Its children record their own sources, and a container's would pass for theirs.
            return;
        } else if (edgeValue === USER_OPTIONS_EDGE) {
            source = 'user';
        } else if (edgeValue === OVERRIDES_EDGE || edgeValue === CLONE_OVERRIDES_EDGE) {
            source = 'override';
        }
        if (source == null) return;
        this.sourcePaths.push(pathArray);
        this.sourceValues.push(source);
    }

    private getEdgePriority(vertex: Vertex<unknown, unknown>, pathLeaf: string) {
        let edgePriority = this.edgePriority;

        // If this path leaf matches the expected "transform user" operation, change the edge priority to resolve
        // through that operation so it can transform the user option and theme override into the final value.
        if (pathLeaf in OptionsGraph.TRANSFORM_USER_KEY_OPERATION_PAIRS) {
            const expectedOperation = OptionsGraph.TRANSFORM_USER_KEY_OPERATION_PAIRS[pathLeaf];
            // A cloned value is a resolved value, never the operation, so it stands in for the target's own.
            const override =
                this.findNeighbourValue(vertex, OVERRIDES_EDGE) ??
                this.findNeighbourValue(vertex, CLONE_OVERRIDES_EDGE);
            const defaultValue =
                this.findNeighbourValue(vertex, CLONE_DEFAULTS_EDGE) ?? this.findNeighbourValue(vertex, DEFAULTS_EDGE);
            const overrideIsOperation = getOperation(override, this)?.operation.valueOf() === expectedOperation;
            const defaultIsOperation = getOperation(defaultValue, this)?.operation.valueOf() === expectedOperation;

            if (overrideIsOperation) {
                edgePriority = [OVERRIDES_EDGE, CLONE_DEFAULTS_EDGE, DEFAULTS_EDGE];
            } else if (defaultIsOperation) {
                edgePriority = [DEFAULTS_EDGE];
            }
        }

        return edgePriority;
    }

    private resolveVertexValueInternal(
        vertex: Vertex<unknown>,
        valueVertex: Vertex<unknown>,
        pathArray: Array<string>
    ) {
        this.resolveVertexDependencies(valueVertex);

        const operation = this.findNeighbourValue(valueVertex, OPERATION_EDGE);
        if (operation && isOperation(operation)) {
            const operationValues = this.neighboursWithEdgeValue(valueVertex, OPERATION_VALUE_EDGE);
            const operator = operations[operation];
            const operatorFn = typeof operator === 'function' ? operator : operator.resolve;
            const resolved = operatorFn?.(this, vertex, operationValues ?? []);
            return resolved === RESOLVED_TO_BRANCH ? undefined : this.resolveCssColor(resolved, vertex, pathArray);
        }

        return this.resolveCssColor(this.getVertexValue(valueVertex), vertex, pathArray);
    }

    private resolveVertexAutoEnable(vertex: Vertex<unknown>, object: PlainObject, pathArray: Array<string>) {
        const autoEnableValueVertex = this.neighboursWithEdgeValue(vertex, AUTO_ENABLE_VALUE_EDGE)?.[0];
        if (!autoEnableValueVertex) return;

        const pathVertex = this.findVertexAtPath(pathArray);
        const defaultsEnabled = this.findNeighbourValue(autoEnableValueVertex, DEFAULTS_EDGE) as
            PlainObject | undefined;
        const overridesEnabled = this.findNeighbourValue(autoEnableValueVertex, OVERRIDES_EDGE) as
            PlainObject | undefined;
        const userOptionsEnabled = this.findNeighbourValue(autoEnableValueVertex, USER_OPTIONS_EDGE) as
            PlainObject | undefined;

        // An explicit user `enabled` wins, including one a `$clone` grafted beside the source's other values.
        if (pathVertex && this.findNeighbour(pathVertex, USER_OPTIONS_EDGE) != null) return;

        const userPartialOptionsEnabled = this.findNeighbourValue(autoEnableValueVertex, USER_PARTIAL_OPTIONS_EDGE) as
            PlainObject | undefined;

        // An explicit `enabled: false` from a user-partial must override auto-enable.
        if (userPartialOptionsEnabled?.enabled === false) return;

        const isUserEnabled =
            (userOptionsEnabled != null && userOptionsEnabled.enabled == null) ||
            (userPartialOptionsEnabled != null && userPartialOptionsEnabled.enabled == null);

        if (isUserEnabled && !defaultsEnabled?._enabledFromTheme && !overridesEnabled?._enabledFromTheme) {
            setPathSafe(object, pathArray, true);
        }
    }

    private resolveVertexChildren(vertex: Vertex<unknown>, object: PlainObject, prune?: unknown) {
        const children = this.neighboursWithEdgeValue(vertex, PATH_EDGE);
        if (!children) return;

        prune ??= this.findNeighbourValue(vertex, PRUNE_EDGE);

        for (const child of children) {
            const path = this.getVertexValue(child);

            // Do not resolve operations into objects that have multiple keys. This can happen when the theme config
            // defines a value as an operation, but the theme overrides defines the same value as some other object.
            if (children.length > 1 && isOperation(path)) continue;

            // Prevent `_enabledFromTheme` from being resolved into the final object.
            if (path === '_enabledFromTheme') continue;

            this.resolveVertex(child, object, prune);
        }
    }

    private resolveVertexDependencies(vertex: Vertex<unknown>) {
        const dependencies = this.neighboursWithEdgeValue(vertex, DEPENDENCY_EDGE);
        if (!dependencies) return;

        for (const dependency of dependencies) {
            // OPTIMIZATION: an item's partial reads the same options many times, which only a graft since could change.
            if (this.partialResolved.get(dependency) === this.rollbackEdgesFrom.length) continue;
            this.resolveVertex(dependency);
        }
    }

    private graftAndResolveChildren(
        remoteBranch: Vertex<unknown>,
        orphanBranch: Vertex<unknown>,
        contextPathArray: Array<string>,
        orphanPathArray: Array<string>
    ) {
        const remoteChildren = this.neighboursWithEdgeValue(remoteBranch, PATH_EDGE);
        if (!remoteChildren) return;

        for (const remoteChild of remoteChildren) {
            const remoteChildPath = this.getVertexValue(remoteChild) as string;

            const childContextPathArray = [...contextPathArray, remoteChildPath];
            const childOrphanPathArray = [...orphanPathArray, remoteChildPath];

            const orphanChildPathVertex = this.addVertex(remoteChildPath);
            const defaultValue = this.findNeighbourValue(remoteChild, DEFAULTS_EDGE);

            this.addEdge(orphanBranch, orphanChildPathVertex, PATH_EDGE);

            const orphanChildPathArrayVertex = this.addVertex(childContextPathArray);
            this.addEdge(orphanChildPathVertex, orphanChildPathArrayVertex, PATH_ARRAY_EDGE);

            if (isObject(defaultValue)) {
                this.buildGraphFromObject(
                    orphanChildPathVertex,
                    DEFAULTS_EDGE,
                    defaultValue,
                    orphanChildPathArrayVertex
                );

                const orphanChildValueVertex = this.findNeighbour(orphanChildPathVertex, DEFAULTS_EDGE)!;
                this.addEdge(orphanChildValueVertex, this.addVertex(childContextPathArray), PATH_ARRAY_EDGE);

                const operation = this.findNeighbourValue(orphanChildValueVertex, OPERATION_EDGE);

                if (isOperation(operation)) {
                    const operationValues = this.neighboursWithEdgeValue(orphanChildValueVertex, OPERATION_VALUE_EDGE);
                    const operator = operations[operation];
                    const dependenciesFn = typeof operator === 'function' ? undefined : operator.dependencies;
                    dependenciesFn?.(this, orphanChildValueVertex, operationValues ?? []);
                }
            }

            this.graftAndResolveChildren(
                remoteChild,
                orphanChildPathVertex,
                childContextPathArray,
                childOrphanPathArray
            );
        }
    }

    /** Swap a CSS expression for the colour it computes to, but only in a colour option, never in text. */
    private resolveCssColor(value: unknown, vertex: Vertex<unknown>, pathArray?: Array<string>) {
        const { activeCssColors } = this;
        if (activeCssColors == null || typeof value !== 'string' || !isCssColorExpression(value)) return value;
        if (!isColorOptionPath(pathArray ?? this.getPathArray(vertex))) return value;

        this.cssColorsConsulted = true;
        return activeCssColors.resolve(value, this.activeLogger) ?? UNRESOLVED_CSS_COLOR;
    }

    private resolveCssColorOrUndefined(value: unknown, vertex: Vertex<unknown>) {
        const resolved = this.resolveCssColor(value, vertex);
        return resolved === UNRESOLVED_CSS_COLOR ? undefined : resolved;
    }

    /** Puts back the resolved options that a partial overwrote while resolving the dependencies of its values. */
    private restoreResolved() {
        const { overwrittenPaths, overwrittenValues, resolved } = this;
        for (let i = overwrittenPaths.length - 1; i >= 0; i--) {
            setPathSafe(resolved!, overwrittenPaths[i], overwrittenValues[i]);
        }
        overwrittenPaths.length = 0;
        overwrittenValues.length = 0;
    }

    private snapshot() {
        debug(`snapshot`);
        this.isRollingBack = true;
    }

    private rollback() {
        debug(`rollback ${this.rollbackEdgesFrom.length} edges and ${this.rollbackVertices.length} vertices`);
        for (let i = 0; i < this.rollbackEdgesFrom.length; i++) {
            const from = this.rollbackEdgesFrom[i];
            const to = this.rollbackEdgesTo[i];
            const edgeValue = this.rollbackEdgesValue[i];
            this.removeEdge(from, to, edgeValue);
        }
        for (const vertex of this.rollbackVertices) {
            this.removeVertex(vertex);
        }
        this.cachedPathVertices.clear();
        this.rollbackVertices = [];
        this.rollbackEdgesFrom = [];
        this.rollbackEdgesTo = [];
        this.rollbackEdgesValue = [];
        this.isRollingBack = false;
    }

    private withContext<T>(logger: Logger | undefined, cssColors: CssColorResolver | undefined, fn: () => T): T {
        const previous = this.activeLogger;
        const previousCssColors = this.activeCssColors;
        this.activeLogger = logger;
        this.activeCssColors = cssColors;
        try {
            // Drain only when there is somewhere to drain to; the graph is memoised, so discarding the
            // queue here would lose those warnings for every later chart resolving the same options.
            if (logger != null) {
                for (const message of this.pendingWarnings.splice(0)) {
                    logger.warnOnce(message);
                }
            }
            return fn();
        } finally {
            this.activeLogger = previous;
            this.activeCssColors = previousCssColors;
        }
    }

    private resolvePartialInternal<T extends PlainObject>(
        path: Array<string>,
        partialOptions: T,
        resolveOptions?: OptionsGraphAccessorResolvePartialOptions
    ): Resolved<Partial<T>> | undefined {
        // If the graph has been cleared, do not attempt to resolve. This will occur when no `styler` options are provided.
        if (!this.root) return;

        if (this.partialCssColors !== this.activeCssColors) {
            this.partialCssColors = this.activeCssColors;
            if (this.cssColorsConsulted) {
                this.cssColorsConsulted = false;
                this.cachedPartials.clear();
            }
        }

        this.cachedPartials.invalidateIfStale(this.resolved);

        const cacheKey = this.cachedPartials.keyFor(path, partialOptions, resolveOptions);
        const cached =
            cacheKey == null ? undefined : this.cachedPartials.read(cacheKey, resolveOptions?.shared === true);
        const derivation = resolveOptions?.derivation;
        if (cached) {
            if (derivation != null && cached.derives) derivation.derives = true;
            return cached.value as Resolved<Partial<T>> | undefined;
        }

        // Read before the resolve, which moves proxied keys off `partialOptions`.
        const sources = derivation == null ? undefined : Object.keys(partialOptions);
        const resolved = this.resolvePartialUncached(path, partialOptions, resolveOptions);
        const derives = derivation != null && sources != null && this.dependsOnAny(path, derivation.keys, sources);
        if (derivation != null && derives) derivation.derives = true;
        if (cacheKey != null) {
            this.cachedPartials.write(cacheKey, resolved, derives);
        }

        return resolved as Resolved<Partial<T>> | undefined;
    }

    private resolvePartialUncached<T extends PlainObject>(
        path: Array<string>,
        partialOptions: T,
        resolveOptions?: {
            permissivePath?: boolean;
            pick?: boolean;
            proxyPaths?: Record<string, Array<string>>;
        }
    ): PlainObject | undefined {
        const { permissivePath, proxyPaths } = resolveOptions ?? {};

        const partialKeys = Object.keys(partialOptions);

        // Series stylers resolve partials per datum, so the label is only worth building when it will
        // be printed.
        const debugLabel = debug.check() ? `OptionsGraph.resolvePartial() - ${path.join('.')} [${partialKeys}]` : '';

        return debug.group(debugLabel, () => {
            if (partialKeys.length === 0) return {};

            const parentVertex = this.findVertexAtPath(path);
            if (!parentVertex) {
                if (permissivePath) {
                    return undefined;
                } else {
                    throw new Error(`Could not find vertex in OptionsGraph at path [${path.join('.')}].`);
                }
            }
            const pathArrayVertex = this.findNeighbour(parentVertex, PATH_ARRAY_EDGE);

            this.userPartialOptions = {};
            this.partialPath = path;
            setPathSafe(this.userPartialOptions, path, partialOptions);

            // Copy the given paths into the correct option structure to be built into the graph.
            if (proxyPaths) {
                for (const proxyFrom of Object.keys(proxyPaths)) {
                    const proxyTo = proxyPaths[proxyFrom];
                    const proxyValue = getPathSafe(partialOptions, [proxyFrom]);
                    if (proxyValue != null) {
                        setPathSafe(partialOptions, proxyTo, proxyValue);
                        setPathSafe(this.userPartialOptions, [...path, ...proxyTo], proxyValue);
                        delete partialOptions[proxyFrom];
                        delete this.userPartialOptions[proxyFrom];
                    }
                }
            }

            // Operations re-run for the partial graft as defaults, beneath the partial and the user options.
            this.graftEdge = PARTIAL_DEFAULTS_EDGE;
            this.edgePriority = OptionsGraph.PARTIAL_EDGE_PRIORITY;

            this.snapshot();

            const resolved = {};
            try {
                this.buildGraphFromObject(
                    parentVertex,
                    USER_PARTIAL_OPTIONS_EDGE,
                    partialOptions,
                    pathArrayVertex,
                    undefined,
                    undefined,
                    true
                );

                // Refresh all the pending processing edges within the given partial options.
                for (const key of partialKeys) {
                    const childVertex = proxyPaths?.[key]
                        ? this.findVertexAtPath([...path, ...proxyPaths[key]])
                        : this.findNeighbourWithValue(parentVertex, key, PATH_EDGE);

                    if (childVertex) {
                        this.refreshPendingProcessingEdges(childVertex);
                    }
                }

                this.buildDependencyGraph();

                this.resolveVertex(parentVertex, resolved);
            } finally {
                this.rollback();
                this.restoreResolved();

                this.graftEdge = OptionsGraph.GRAFT_EDGE;
                this.edgePriority = OptionsGraph.EDGE_PRIORITY;
                this.userPartialOptions = undefined;
                this.partialPath = undefined;
                this.partialResolved.clear();
            }

            // Copy the resolved values from the correct option structure back into the given paths.
            if (proxyPaths) {
                for (const proxyFrom of Object.keys(proxyPaths)) {
                    const proxyTo = proxyPaths[proxyFrom];
                    const proxyValue = getPathSafe(resolved, [...path, ...proxyTo]);
                    setPathSafe(resolved, [...path, proxyFrom], proxyValue);
                }
            }

            const pathed = getPathSafe(resolved, path) as Partial<T>;

            // Only pick the keys that have been requested to prevent overwriting other values with the graph.
            const shouldPick: boolean = resolveOptions?.pick ?? true;
            const partial = shouldPick ? (pick(getPathSafe(resolved, path) as T, partialKeys) as Partial<T>) : pathed;

            debug('vertex count', this.getVertexCount());
            debug('edge count', this.getEdgeCount());
            debug('resolved partial', partial);

            return partial;
        });
    }

    private diagramKeys?: Map<string, string>;
    private diagramEdges?: Map<string, Set<string>>;
    /**
     * Console log a flowchart diagram of the graph at the given path.
     */
    diagram(pathArray: Array<string>, maxDepth: number = 2) {
        this.diagramKeys = new Map();
        this.diagramEdges = new Map();

        const vertex = this.findVertexAtPath(pathArray);
        const diagram: Array<string> = [
            '---',
            'config:',
            '  layout: elk',
            '  look: neo',
            '  theme: redux',
            '---',
            'flowchart TB',
        ];

        if (vertex) {
            this.diagramVertex(diagram, vertex as any, 1, maxDepth);
        }

        diagram.push(
            'classDef UO fill: #e8f5e8, stroke: #4caf50',
            'classDef DE fill: #e3f2fd, stroke: #2196f3',
            'classDef DEP fill: #ffe0fd, stroke: #ff00f2',
            'classDef OP fill: #fff3e0, stroke: #ff9800',
            'classDef OPV fill: #fff3e0, stroke: #ff9800, stroke-width: 1px',
            'classDef OV fill: #e8f5ee, stroke: #4caf87'
        );

        ambientLog.log(diagram.join('\n'));
    }

    private diagramKey(path: string) {
        let diagramKey = this.diagramKeys!.get(path);
        if (diagramKey == null) {
            diagramKey = `${this.diagramKeys!.size}`;
            this.diagramKeys!.set(path, diagramKey);
        }
        return diagramKey;
    }

    private diagramLabel(path: string, vertex: Vertex<unknown, string>, edge?: string) {
        let diagramKey = this.diagramKeys!.get(path);
        if (diagramKey != null) return diagramKey;

        diagramKey = this.diagramKey(path);

        const classNames: any = {
            [USER_OPTIONS_EDGE]: 'UO',
            [DEFAULTS_EDGE]: 'DE',
            [CLONE_DEFAULTS_EDGE]: 'DE',
            [DEPENDENCY_EDGE]: 'DEP',
            [OPERATION_EDGE]: 'OP',
            [OPERATION_VALUE_EDGE]: 'OPV',
            [OVERRIDES_EDGE]: 'OV',
            [CLONE_OVERRIDES_EDGE]: 'OV',
        };
        let className = edge == null ? undefined : (classNames[edge] ?? undefined);
        className = className ? `:::${className}` : '';

        if (Array.isArray(vertex.value)) {
            return String.raw`${diagramKey}[/"[array]"\]${className}`;
        } else if (typeof vertex.value === 'object') {
            return String.raw`${diagramKey}[/"[object]"\]${className}`;
        } else if (edge != null && OptionsGraph.SOURCE_EDGES.includes(edge)) {
            return `${diagramKey}("${vertex.value as any}")${className}`;
        } else {
            return `${diagramKey}["${vertex.value as any}"]${className}`;
        }
    }

    private diagramVertex(diagram: Array<string>, vertex: Vertex<unknown, string>, depth: number, maxDepth: number) {
        const pathArray = this.getPathArray(vertex);
        const path = pathArray.length > 0 ? pathArray.join('.') : 'root';

        this.diagramNeighbours(diagram, path, vertex, depth + 1, maxDepth);

        let diagramKey = this.diagramKeys!.get(path);
        if (diagramKey == null) {
            diagramKey = this.diagramKey(path);
            diagram.push(`\t${diagramKey}["${vertex.value as any}"]`);
        }
    }

    private diagramNeighbours(
        diagram: Array<string>,
        path: string,
        vertex: Vertex<unknown, string>,
        depth: number,
        maxDepth: number
    ) {
        for (const neighbour of this.neighboursWithEdgeValue(vertex, PATH_EDGE) ?? []) {
            const neighbourPathArray = this.getPathArray(neighbour);
            const neighbourPath = neighbourPathArray.length > 0 ? neighbourPathArray.join('.') : 'root';

            if (depth < maxDepth) {
                this.diagramVertex(diagram, neighbour as any, depth + 1, maxDepth);
            }
            this.diagramChild(diagram, PATH_EDGE, path, vertex, neighbourPath, neighbour as any);
        }

        const userValues = this.neighboursWithEdgeValue(vertex, USER_OPTIONS_EDGE) ?? [];
        let index = 0;
        for (const userValue of userValues) {
            this.diagramChild(
                diagram,
                USER_OPTIONS_EDGE,
                path,
                vertex,
                `${path}.${USER_OPTIONS_EDGE}.${index}`,
                userValue as any
            );
            index++;
        }

        const defaultValues = this.neighboursWithEdgeValue(vertex, DEFAULTS_EDGE) ?? [];
        index = 0;
        for (const defaultValue of defaultValues) {
            this.diagramChildWithNeighbours(
                diagram,
                DEFAULTS_EDGE,
                path,
                vertex,
                `${path}.${DEFAULTS_EDGE}.${index}`,
                defaultValue as any,
                depth + 1,
                maxDepth
            );
            index++;
        }

        const operationVertices = this.neighboursWithEdgeValue(vertex, OPERATION_EDGE) ?? [];
        index = 0;
        // for (const operation of operationVertices) {
        const [operation] = operationVertices;
        if (operation != null) {
            this.diagramChildWithNeighbours(
                diagram,
                OPERATION_EDGE,
                path,
                vertex,
                `${path}.${OPERATION_EDGE}.${index}`,
                operation as any,
                depth + 1,
                maxDepth
            );
            index++;
        }

        const operationValueVertices = this.neighboursWithEdgeValue(vertex, OPERATION_VALUE_EDGE) ?? [];
        index = 0;
        for (const operationValue of operationValueVertices) {
            this.diagramChildWithNeighbours(
                diagram,
                OPERATION_VALUE_EDGE,
                path,
                vertex,
                `${path}.${OPERATION_VALUE_EDGE}.${index}`,
                operationValue as any,
                depth + 1,
                maxDepth
            );
            index++;
        }

        const dependencyVertices = this.neighboursWithEdgeValue(vertex, DEPENDENCY_EDGE) ?? [];
        index = 0;
        for (const dependency of dependencyVertices) {
            this.diagramChildWithNeighbours(
                diagram,
                DEPENDENCY_EDGE,
                path,
                vertex,
                this.getPathArray(dependency).join('.'),
                dependency as any,
                depth + 1,
                maxDepth
            );
            index++;
        }
    }

    private diagramChild(
        diagram: Array<string>,
        edge: string,
        parentPath: string,
        parentVertex: Vertex<unknown, string>,
        childPath: string,
        childVertex: Vertex<unknown, string>
    ) {
        let edges = this.diagramEdges!.get(parentPath);
        if (edges?.has(childPath)) return;
        if (!edges) {
            edges = new Set();
            this.diagramEdges!.set(parentPath, edges);
        }
        edges.add(childPath);
        const edgeString = edge === PATH_EDGE ? '' : `|${edge}|`;
        diagram.push(
            `\t${this.diagramLabel(parentPath, parentVertex)} -->${edgeString} ${this.diagramLabel(childPath, childVertex, edge)}`
        );
    }

    private diagramChildWithNeighbours(
        diagram: Array<string>,
        edge: string,
        parentPath: string,
        parentVertex: Vertex<unknown, string>,
        childPath: string,
        childVertex: Vertex<unknown, string>,
        depth: number,
        maxDepth: number
    ) {
        this.diagramChild(diagram, edge, parentPath, parentVertex, childPath, childVertex);
        this.diagramNeighbours(diagram, childPath, childVertex, depth + 1, maxDepth);
    }
}
