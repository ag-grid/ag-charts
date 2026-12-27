import {
    Debug,
    type DeepPartial,
    type LicenseManager,
    MementoCaretaker,
    ModuleRegistry,
    type ModuleScope,
    ModuleType,
    Pool,
    RENDER_DEADLINE,
    type RenderDeadline,
    deepClone,
    deepFreeze,
    enterpriseRegistry,
    isPlainObject,
    jsonWalk,
    strictObjectKeys,
} from 'ag-charts-core';
import type {
    AgChartInstance,
    AgChartOptions,
    AgChartParams,
    AgFinancialChartOptions,
    AgGaugeOptions,
    AgQuadrantChartOptions,
    AgSparklineOptions,
    AgVolumeProfileChartOptions,
    ContextDefault,
    DatumDefault,
} from 'ag-charts-types';

import { Chart } from '../chart/chart';
import { AgChartInstanceProxy, type FactoryApi } from '../chart/chartProxy';
import type { DataServiceRestoredData } from '../chart/data/dataService';
import { detectChartType } from '../chart/mapping/types';
import { resolveInstanceModuleScope } from '../module/instanceModuleScope';
import { isCommunityModule } from '../module/moduleIdentity';
import { type ChartInternalOptionMetadata, ChartOptions, type ChartSpecialOverrides } from '../module/optionsModule';
import { VERSION } from '../version';

const debug = Debug.create(true, 'opts');

function describeValue(value: unknown): string {
    if (value === null) return 'null';
    if (Array.isArray(value)) return 'an array';
    if (typeof value === 'string') {
        const truncated = value.length > 20 ? `${value.slice(0, 20)}\u2026` : value;
        return `a string ('${truncated}')`;
    }
    if (typeof value === 'object') {
        return Object.keys(value).length === 0 ? 'an empty object' : 'an object';
    }
    if (typeof value === 'function') return 'a function';
    if (value === undefined) return 'undefined';
    return `a ${typeof value} (${String(value)})`;
}

/**
 * Carries the diagnostic for an argument that could not be options at all from the entry point that
 * spotted it to the chart that ends up being built, which is the only thing able to report it through
 * the console logger and the validation overlay. A symbol key rather than a property so it cannot
 * collide with, or be mistaken for, a user option; `create()` and `createOrUpdate()` strip it before
 * anything else sees the object.
 */
const OPTIONS_ARGUMENT_ISSUE = Symbol('agChartsOptionsArgumentIssue');

/**
 * Describes an argument that cannot be options at all - anything that is not a non-empty plain object.
 * Individual option values are validated later by the options module, which warns rather than throws,
 * and `container` is optional by design (integrated, sparkline and server-side-render charts omit it),
 * so the fields named in the message are guidance for the caller, not a stricter requirement.
 *
 * Reported, never thrown: the chart reports it as an `error`-severity validation issue, so it reaches
 * the console, the `validations.showOverlayOn` overlay and `validations.issueRaised` like any other
 * validation error, and a wrapper does not have to translate an exception into its own error channel.
 */
function optionsArgumentIssue(options: unknown, methodName: string): string | undefined {
    if (isPlainObject(options) && Object.keys(options).length > 0) return undefined;
    return `${methodName} requires a non-empty options object; a minimal chart specifies a \`container\` and \`series\` (or \`data\`). Received ${describeValue(options)}.`;
}

/** Tags an invalid argument with its diagnostic, leaving a valid one - and an already-tagged one - alone. */
function withOptionsArgumentIssue<O>(options: O, methodName: string): O {
    if (isPlainObject(options) && OPTIONS_ARGUMENT_ISSUE in options) return options;
    const issue = optionsArgumentIssue(options, methodName);
    return issue == null ? options : ({ [OPTIONS_ARGUMENT_ISSUE]: issue } as O);
}

/**
 * Splits a tagged argument back into the options to build from and the diagnostic to report. Done here
 * rather than in `createOrUpdate()` for the create path, because `deepClone()` copies own string keys
 * only and would drop the tag in development mode.
 */
function takeOptionsArgumentIssue<O>(options: O, methodName: string): { options: O; issue?: string } {
    const tagged = withOptionsArgumentIssue(options, methodName);
    if (!isPlainObject(tagged) || !(OPTIONS_ARGUMENT_ISSUE in tagged)) return { options };
    const { [OPTIONS_ARGUMENT_ISSUE]: issue, ...rest } = tagged as Record<string | symbol, unknown>;
    return { options: rest as O, issue: issue as string };
}

/** Must be read before any `deepClone()`, which copies string keys only. */
function getRenderDeadline(options: object | undefined) {
    return (options as { [RENDER_DEADLINE]?: number } | undefined)?.[RENDER_DEADLINE];
}

// A chart is licensed by the modules it can use, and only definitions the community package marked
// count as community: the `enterprise` flag is caller-writable, so it decides nothing here.
function usesEnterpriseModules(moduleScope: ModuleScope): boolean {
    for (const module of moduleScope.listModules()) {
        if (!isCommunityModule(module)) return true;
    }
    return false;
}

// The watermark decision depends on the hosting document, so a manager built for one document is
// never reused by a chart in another. The manager itself validates once per key and latches the banner.
const NO_DOCUMENT = {};
const licenseManagers = new WeakMap<object, LicenseManager>();
// Decided once at creation and kept off the instance, so a later update or a caller cannot exempt a chart.
const studioCharts = new WeakMap<AgChartInstanceProxy, boolean>();

function isStudioChart(proxy: AgChartInstanceProxy | undefined, userOptions: AgChartOptions): boolean {
    if (proxy) return studioCharts.get(proxy) === true;
    // Presets strip this undocumented flag from the processed options, so read it as the user gave it.
    return (userOptions as { withinStudio?: boolean }).withinStudio === true;
}

/** Resolved before options processing, so the licence verdict reaches the console ahead of any option warning. */
interface LicenceScope {
    chartDocument: Document | undefined;
    moduleScope: ModuleScope;
}

function hostDocument(container: HTMLElement | null | undefined): Document | undefined {
    return container?.ownerDocument ?? (typeof document === 'undefined' ? undefined : document);
}

function validatedLicenseManager(
    chartDocument: Document | undefined,
    keyRequired: boolean
): LicenseManager | undefined {
    const cacheKey = chartDocument ?? NO_DOCUMENT;
    let licenseManager = licenseManagers.get(cacheKey);
    if (licenseManager == null) {
        // Enterprise may load lazily, so an absent manager must not be cached.
        licenseManager = enterpriseRegistry.licenseManager?.(chartDocument);
        if (licenseManager == null) return;
        licenseManagers.set(cacheKey, licenseManager);
    }
    // A supplied key is always validated, even an empty or undefined one: only a page that never set a key is silent.
    if (keyRequired && !licenseManager.isLicenseKeySupplied()) return;

    licenseManager.validateLicense();
    return licenseManager;
}

/**
 * Factory for creating and updating instances of AgChartInstance.
 *
 * @docsInterface
 */
export abstract class AgCharts {
    /** @private - for use by Charts website dark-mode support. */
    static readonly optionsMutationFn?: (opts: AgChartOptions, preset?: string) => AgChartOptions;

    /**
     * @private - for use by the framework wrappers.
     *
     * The wrappers merge their own `container` into the caller's `options` before delegating, so an
     * invalid `options` prop reaches `create()` as a perfectly valid `{ container }` object and the
     * check there cannot fire. They call this on the raw prop, before the merge, and build from what
     * it returns: the prop itself when it is usable, otherwise an empty object carrying the diagnostic
     * for the chart to report. Nothing is thrown - the wrapper's own render is not the place to fail.
     */
    public static __validateOptionsArgument<O>(options: O, methodName: string): O {
        return withOptionsArgumentIssue(options, methodName);
    }

    public static getLicenseDetails(licenseKey: string) {
        return enterpriseRegistry.licenseManager?.().getLicenseDetails(licenseKey);
    }

    /**
     * Returns the `AgChartInstance` for a DOM node, if there is one.
     */
    public static getInstance(element: HTMLElement): AgChartInstance | undefined {
        return AgChartsInternal.getInstance(element);
    }

    /**
     * Create a new `AgChartInstance` based upon the given configuration options.
     */
    public static create<O extends AgChartOptions<DatumDefault, any>>( // set TContext=any for backward-compatibility
        userOptions: O,
        params?: AgChartParams
    ): AgChartInstance<O> {
        return this.createInternal(userOptions, { modules: params?.modules });
    }

    private static createInternal<O extends AgChartOptions<DatumDefault, any>>(
        userOptions: O,
        optionsMetadata: ChartInternalOptionMetadata
    ): AgChartInstance<O> {
        const { options: validOptions, issue: argumentIssue } = takeOptionsArgumentIssue(
            userOptions,
            'AgCharts.create()'
        );
        userOptions = validOptions;
        const renderDeadline = getRenderDeadline(validOptions);
        const apiStartTime = Debug.check('scene:stats', 'scene:stats:verbose') ? performance.now() : undefined;
        return debug.group('AgCharts.create()', () => {
            // deepClone should clone EVERYTHING here, so we can detect mutations in development mode.
            userOptions = Debug.inDevelopmentMode(() => deepFreeze(deepClone(userOptions))) ?? userOptions;
            const chart = AgChartsInternal.createOrUpdate({
                userOptions,
                optionsMetadata,
                optionsArgumentIssue: argumentIssue,
                renderDeadline,
                apiStartTime,
            });
            return chart as unknown as AgChartInstance<O>;
        });
    }

    public static createFinancialChart(
        options: AgFinancialChartOptions,
        params?: AgChartParams
    ): AgChartInstance<AgFinancialChartOptions> {
        options = withOptionsArgumentIssue(options, 'AgCharts.createFinancialChart()');
        return debug.group('AgCharts.createFinancialChart()', () => {
            return this.createInternal(options as any, {
                presetType: 'price-volume',
                modules: params?.modules,
            }) as any;
        });
    }

    public static createGauge(options: AgGaugeOptions, params?: AgChartParams): AgChartInstance<AgGaugeOptions> {
        options = withOptionsArgumentIssue(options, 'AgCharts.createGauge()');
        return debug.group('AgCharts.createGauge()', () => {
            return this.createInternal(options as AgChartOptions, {
                presetType: 'gauge-preset',
                modules: params?.modules,
            }) as any;
        });
    }

    public static createQuadrantChart<TDatum = DatumDefault, TContext = ContextDefault>(
        options: AgQuadrantChartOptions<TDatum, TContext>,
        params?: AgChartParams
        // TODO: any to prevent errors
    ): AgChartInstance<AgQuadrantChartOptions<TDatum, any>> {
        options = withOptionsArgumentIssue(options, 'AgCharts.createQuadrantChart()');
        return debug.group('AgCharts.createQuadrantChart()', () => {
            return this.createInternal(options, {
                presetType: 'quadrant',
                modules: params?.modules,
            }) as AgChartInstance<AgQuadrantChartOptions<TDatum, any>>;
        });
    }

    public static createVolumeProfileChart(
        options: AgVolumeProfileChartOptions,
        params?: AgChartParams
    ): AgChartInstance<AgVolumeProfileChartOptions> {
        options = withOptionsArgumentIssue(options, 'AgCharts.createVolumeProfileChart()');
        return debug.group('AgCharts.createVolumeProfileChart()', () => {
            return this.createInternal(options as any, {
                presetType: 'volume-profile',
                modules: params?.modules,
            }) as any;
        });
    }

    public static __createSparkline(
        options: AgSparklineOptions,
        params?: AgChartParams
    ): AgChartInstance<AgSparklineOptions> {
        options = withOptionsArgumentIssue(options, 'AgCharts.__createSparkline()');
        return debug.group('AgCharts.__createSparkline()', () => {
            const { pool, ...normalOptions } = options as any;
            return this.createInternal(withOptionsArgumentIssue(normalOptions, 'AgCharts.__createSparkline()'), {
                presetType: 'sparkline',
                pool: pool ?? true,
                domMode: 'minimal',
                withDragInterpretation: false,
                modules: params?.modules,
            }) as any;
        });
    }
}

class AgChartsInternal {
    private static readonly caretaker = new MementoCaretaker(VERSION);

    static getInstance(element: HTMLElement): AgChartInstanceProxy | undefined {
        const chart = Chart.getInstance(element);
        return chart ? AgChartInstanceProxy.chartInstances.get(chart) : undefined;
    }

    private static readonly callbackApi: FactoryApi = {
        caretaker: AgChartsInternal.caretaker,
        create(userOptions, processedOverrides, specialOverrides, optionsMetadata, data, licenseManager) {
            return AgChartsInternal.createOrUpdate({
                userOptions,
                processedOverrides,
                specialOverrides,
                optionsMetadata,
                data,
                licenseManager,
            });
        },
        update(opts, chart, specialOverrides, apiStartTime) {
            return AgChartsInternal.createOrUpdate({
                userOptions: opts,
                proxy: chart as AgChartInstanceProxy,
                specialOverrides,
                renderDeadline: getRenderDeadline(opts),
                apiStartTime,
            });
        },
        updateUserDelta(chart, deltaOptions, apiStartTime) {
            return AgChartsInternal.updateUserDelta(chart as AgChartInstanceProxy, deltaOptions, apiStartTime);
        },
    };

    static createOrUpdate(opts: {
        userOptions?: AgChartOptions & Partial<ChartSpecialOverrides>;
        deltaOptions?: DeepPartial<AgChartOptions>;
        processedOverrides?: Partial<AgChartOptions>;
        proxy?: AgChartInstanceProxy;
        /** An internal clone (e.g. for image download) inherits its source chart's licence rather than being re-checked. */
        licenseManager?: LicenseManager;
        specialOverrides?: Partial<ChartSpecialOverrides>;
        optionsMetadata?: ChartInternalOptionMetadata;
        /** Reported as an `error` validation issue once the chart exists - see `optionsArgumentIssue()`. */
        optionsArgumentIssue?: string;
        /** The deadline of this create or update only. */
        renderDeadline?: number;
        data?: DataServiceRestoredData;
        stripSymbols?: boolean;
        apiStartTime?: number;
    }) {
        let { proxy } = opts;
        const {
            userOptions,
            licenseManager,
            processedOverrides = proxy?.chart?.chartOptions.processedOverrides ?? {},
            specialOverrides = proxy?.chart?.chartOptions.specialOverrides ?? {},
            optionsMetadata: callerOptionsMetadata = proxy?.chart?.chartOptions.optionMetadata ?? {},
            deltaOptions,
            data,
            stripSymbols = false,
            renderDeadline,
            apiStartTime,
        } = opts;
        let { optionsArgumentIssue: argumentIssue } = opts;
        // Every `ChartOptions` after the first carries the pinned mode, so no later update or theme can switch it.
        const pinnedInjectStyles = proxy?.injectStyles;
        const optionsMetadata =
            pinnedInjectStyles == null
                ? callerOptionsMetadata
                : { ...callerOptionsMetadata, injectStyles: pinnedInjectStyles };
        const styles = enterpriseRegistry.styles == null ? [] : [['ag-charts-enterprise', enterpriseRegistry.styles]];

        const moduleScope =
            proxy?.chart?.chartOptions.moduleRegistry ?? resolveInstanceModuleScope(optionsMetadata.modules);
        if (moduleScope.listModulesByType(ModuleType.Chart).next().done) {
            throw new Error(
                [
                    moduleScope.listModules().next().done
                        ? 'AG Charts - No modules have been registered.'
                        : 'AG Charts - No series modules have been registered.',
                    '',
                    'Call ModuleRegistry.registerModules(...) with the modules you need before using AgCharts.create(),',
                    'or pass them to the chart with AgCharts.create(options, { modules: [...] }).',
                    '',
                    'See https://www.ag-grid.com/charts/r/module-registry/ for more details.',
                ].join('\n')
            );
        }

        debug(() => ['>>> AgCharts.createOrUpdate() user options', deepClone(userOptions)]);

        const { presetType } = optionsMetadata;
        let mutableOptions = userOptions;
        if (AgCharts.optionsMutationFn && mutableOptions) {
            mutableOptions = AgCharts.optionsMutationFn(
                deepClone(mutableOptions, ChartOptions.OPTIONS_CLONE_OPTS_FAST),
                presetType
            );
            debug(() => ['>>> AgCharts.createOrUpdate() MUTATED user options', deepClone(mutableOptions)]);
        }

        // Before theme overrides exist, so a theme that sets the mode is only found out after the options are processed.
        const rawInjectStyles =
            pinnedInjectStyles ?? (mutableOptions as { injectStyles?: boolean } | undefined)?.injectStyles !== false;
        const pool = this.getPool(optionsMetadata, moduleScope, rawInjectStyles);
        let create = false;
        let poolResult;
        let chart = proxy?.chart;
        if (chart == null && pool?.hasFree()) {
            // Pooled re-use case - we should use the pooled instances options as our base options
            // to optimise the processing here.
            poolResult = pool.obtainFree();
            chart = poolResult.item;
        }

        const {
            document,
            window: userWindow,
            styleContainer,
            skipCss,
            // A wrapper validated its raw prop before merging its container in, so the diagnostic
            // arrives on the options object; strip it here so nothing downstream sees it.
            [OPTIONS_ARGUMENT_ISSUE]: taggedIssue,
            // Dropped, so that neither a later update nor an image-export clone inherits it from these options.
            [RENDER_DEADLINE]: _renderDeadline,
            ...options
        } = (mutableOptions ?? {}) as Record<string | symbol, any>;
        argumentIssue ??= taggedIssue;
        const baseOptions = chart?.getChartOptions();
        const newSpecialOverrides = {
            ...specialOverrides,
            document,
            window: userWindow,
            styleContainer,
            skipCss,
        };
        const withinStudio = isStudioChart(proxy, options);
        let licenceScope: LicenceScope | undefined;
        if (licenseManager == null && !withinStudio) {
            const container =
                options.container ?? deltaOptions?.container ?? proxy?.chart?.chartOptions.processedOptions.container;
            licenceScope = { chartDocument: hostDocument(container), moduleScope };
            validatedLicenseManager(licenceScope.chartDocument, !usesEnterpriseModules(moduleScope));
        }
        let chartOptions;
        try {
            chartOptions = new ChartOptions(
                baseOptions,
                options,
                processedOverrides,
                newSpecialOverrides,
                optionsMetadata,
                deltaOptions,
                stripSymbols,
                false,
                apiStartTime,
                chart?.ctx
            );
        } catch (e) {
            // Options processing can throw (a datum getter that throws), and a chart already taken out of
            // the pool above would otherwise stay in the busy pool for the rest of the page's life.
            poolResult?.release();
            throw e;
        }

        // Only a create can disagree: an update's options carry the pinned mode.
        let previousReleasedToPool = false;
        const stylesModeChanged = chart != null && chart.ctx.domManager.injectStyles !== chartOptions.injectStyles;
        if (
            chart == null ||
            stylesModeChanged ||
            detectChartType(chartOptions.processedOptions, chartOptions.moduleRegistry) !==
                detectChartType(chart.chartOptions.processedOptions, chart.chartOptions.moduleRegistry)
        ) {
            previousReleasedToPool = poolResult != null;
            poolResult?.release(); // Undo previous obtain(), we need to use a different pool!
            poolResult = this.getPool(
                chartOptions.optionMetadata,
                chartOptions.moduleRegistry,
                chartOptions.injectStyles
            )?.obtain(chartOptions);
            if (poolResult) {
                chart = poolResult.item;
            } else {
                create = true;
                chart = AgChartsInternal.createChartInstance(chartOptions, chart);
            }
        }

        // A pooled chart keeps its own Logger, so adopt it to keep console output and `warnOnce` dedup unified.
        chartOptions.adopt(chart.ctx, previousReleasedToPool);

        // Another mode has no effect and warns, unless the update only omits the option (which resolves to `true`).
        if (
            pinnedInjectStyles != null &&
            chartOptions.requestedInjectStyles !== pinnedInjectStyles &&
            (!chartOptions.requestedInjectStyles ||
                (deltaOptions as { injectStyles?: unknown } | undefined)?.injectStyles === true ||
                (options as { injectStyles?: unknown }).injectStyles === true)
        ) {
            chart.ctx.logger.warnOnce(
                `injectStyles cannot be changed after the chart is created; it stays ${pinnedInjectStyles}.`
            );
        }
        if (
            !chartOptions.injectStyles &&
            (chartOptions.processedOptions as { loadGoogleFonts?: boolean }).loadGoogleFonts
        ) {
            chart.ctx.logger.warnOnce(
                "loadGoogleFonts has no effect when injectStyles is false. Load the fonts from the page's own stylesheet."
            );
        }

        // After `adopt`, so the report goes to the Logger the chart actually keeps.
        if (argumentIssue != null) {
            chartOptions.recordOptionsArgumentError(argumentIssue);
        }

        AgChartsInternal.useCssColors(chart, chartOptions);

        for (const [id, css] of styles) {
            chart.ctx.domManager.addStyles(id, css);
        }

        if (chartOptions.remappedAxisKeys) {
            chart.ctx.axisManager.setRemappedAxisKeys(chartOptions.remappedAxisKeys);
        }

        chart.ctx.fontManager.updateFonts(chartOptions.googleFonts);
        chart.ctx.fontManager.waitForFonts(chartOptions.fonts);

        if (data != null) {
            chart.ctx.dataService.restoreData(data);
        }
        const loading =
            'loading' in chartOptions.processedOptions
                ? (chartOptions.processedOptions as { loading?: boolean }).loading
                : undefined;
        chart.ctx.dataService.setForcedLoading(loading);

        if (proxy == null) {
            proxy = new AgChartInstanceProxy(chart, AgChartsInternal.callbackApi);
            proxy.injectStyles = chartOptions.injectStyles;
            studioCharts.set(proxy, withinStudio);
            proxy.licenseManager = licenseManager;
            proxy.releaseChart = poolResult?.release;
        } else if (poolResult || create) {
            proxy.releaseChart?.();
            proxy.setChart(chart);
            proxy.releaseChart = poolResult?.release;
        }
        const chartProxy = proxy;
        AgChartsInternal.licenseCheck(chartProxy, licenceScope);

        if (debug.check() && typeof globalThis.window !== 'undefined') {
            (globalThis as any).agChartInstances ??= {};
            (globalThis as any).agChartInstances[chart.id] = chart;
        }

        chart.setRequestRefreshListener(() => {
            const refreshedChartOptions = new ChartOptions(
                baseOptions,
                options,
                processedOverrides,
                newSpecialOverrides,
                optionsMetadata,
                deltaOptions,
                stripSymbols,
                true,
                Debug.check('scene:stats', 'scene:stats:verbose') ? performance.now() : undefined,
                chart.ctx
            );
            AgChartsInternal.licenseCheck(chartProxy, licenceScope);
            // A variable that could not be resolved before, such as on a detached container, can be now.
            AgChartsInternal.useCssColors(chart, refreshedChartOptions);
            AgChartsInternal.requestFactoryUpdate(chart, refreshedChartOptions);
        });

        AgChartsInternal.requestFactoryUpdate(chart, chartOptions, { deadline: renderDeadline });

        return proxy;
    }

    /** Watches the CSS colours `chartOptions` resolved, and routes styler results through its resolver. */
    private static useCssColors(chart: Chart, chartOptions: ChartOptions) {
        const { optionsGraph, cssColors } = chartOptions;
        const { domManager, optionsGraphService } = chart.ctx;
        domManager.updateCSSVariableWatchers(cssColors?.watched());
        domManager.setDeferredCSSVariables(chartOptions.deferredCssColors);
        if (optionsGraph == null) return;

        optionsGraphService.updateCallback(
            (logger, path, partialOptions, resolveOptions) => {
                const seen = cssColors?.version;
                const resolved = optionsGraph.resolvePartial(logger, path, partialOptions, resolveOptions, cssColors);
                if (cssColors != null && cssColors.version !== seen) {
                    domManager.updateCSSVariableWatchers(cssColors.watched());
                    // A styler's result is rebuilt on each render, so it only needs a render after the attach.
                    domManager.setDeferredCSSVariables(cssColors.deferredExpressions());
                }
                return resolved;
            },
            (path) => optionsGraph.getOptionSource(path),
            (path, keys) => optionsGraph.derivationSources(path, keys),
            (resolveStates) => optionsGraph.releaseStates(resolveStates)
        );
    }

    // Re-run on every update: the scope may gain enterprise modules, or a key may have been set since.
    private static licenseCheck(proxy: AgChartInstanceProxy, licenceScope: LicenceScope | undefined) {
        if (licenceScope == null) return;

        // A community-only scope is validated only when a key was supplied, and is never watermarked.
        const enterpriseScope = usesEnterpriseModules(licenceScope.moduleScope);
        const licenseManager = validatedLicenseManager(licenceScope.chartDocument, !enterpriseScope);
        if (licenseManager == null || !enterpriseScope || proxy.licenseManager != null) return;

        proxy.licenseManager = licenseManager;
        if (licenseManager.isDisplayWatermark()) {
            enterpriseRegistry.injectWatermark?.(proxy.chart!.ctx.domManager, licenseManager.getWatermarkMessage());
        }
    }

    // `Parameters` and `unknown` here strictly enforce type-safety.
    private static readonly markRemovedProperties: Parameters<
        typeof jsonWalk<DeepPartial<AgChartOptions>, unknown, boolean>
    >[1] = (
        node: DeepPartial<AgChartOptions>,
        _parallelNode: DeepPartial<AgChartOptions> | undefined,
        _ctx: unknown,
        previousModified: boolean | undefined = false
    ): boolean => {
        let modified = previousModified;
        if (typeof node !== 'object' || node == null) return modified;
        for (const key of strictObjectKeys(node)) {
            const value = node[key];
            if (value === undefined) {
                Object.assign(node, { [key]: Symbol('UNSET') });
                modified ||= true;
            }
        }

        return modified;
    };

    static updateUserDelta(
        proxy: AgChartInstanceProxy,
        deltaOptions: DeepPartial<AgChartOptions>,
        apiStartTime?: number
    ) {
        const renderDeadline = getRenderDeadline(deltaOptions);
        deltaOptions = deepClone(deltaOptions, ChartOptions.OPTIONS_CLONE_OPTS_FAST);

        const stripSymbols = jsonWalk(
            deltaOptions,
            AgChartsInternal.markRemovedProperties,
            new Set(['data']),
            undefined,
            undefined,
            false
        );

        debug(() => ['>>> AgCharts.updateUserDelta() user delta', deepClone(deltaOptions)]);
        AgChartsInternal.createOrUpdate({
            proxy,
            deltaOptions,
            stripSymbols,
            renderDeadline,
            apiStartTime,
        });
    }

    private static createChartInstance(this: void, options: ChartOptions, oldChart?: Chart): Chart {
        const transferableResource = oldChart?.destroy({ keepTransferableResources: true });
        const chartType = detectChartType(options.processedOptions, options.moduleRegistry);
        const chartDef = options.moduleRegistry.getChartModule(chartType);
        return new Chart(options, chartDef, transferableResource);
    }

    private static readonly detachAndClear = (chart: Chart) => chart.detachAndClear();
    private static readonly destroy = (chart: Chart) => chart.destroy();
    // A chart's module scope and `injectStyles` mode are fixed at construction, so pooled charts are keyed by both.
    private static getPool(
        optionMetadata: ChartInternalOptionMetadata,
        moduleScope: ModuleScope,
        injectStyles: boolean
    ) {
        if (optionMetadata.pool !== true) return;

        const scopeKey = ModuleRegistry.getModuleScopeKey(moduleScope);
        const presetType = optionMetadata.presetType ?? 'default';
        return Pool.getPool<Chart, ChartOptions>(
            [presetType, scopeKey === '' ? undefined : scopeKey, injectStyles ? undefined : 'static']
                .filter((part) => part != null)
                .join('|'),
            this.createChartInstance,
            this.detachAndClear,
            this.destroy,
            Infinity // Unbounded, so Grid sorting cannot exhaust the pool.
        );
    }

    private static requestFactoryUpdate(chart: Chart, chartOptions: ChartOptions, newUpdate?: RenderDeadline) {
        chart.queuedUserOptions.push(chartOptions.userOptions);
        chart.queuedChartOptions.push(chartOptions);
        chart.requestFactoryUpdate((chartRef) => {
            debug.group('>>>> Chart.applyOptions()', () => {
                chartRef.applyOptions(chartOptions);
                chartRef.ctx.optionsGraphService.releaseStates();
                // If there are a lot of update calls, `requestFactoryUpdate()` may skip callbacks,
                // so we need to remove all queue items up to the last successfully applied item.
                const queueIdx = chartRef.queuedUserOptions.indexOf(chartOptions.userOptions) + 1;
                chartRef.queuedUserOptions.splice(0, queueIdx);
                chartRef.queuedChartOptions.splice(0, queueIdx);
            });
        }, newUpdate);
    }
}
