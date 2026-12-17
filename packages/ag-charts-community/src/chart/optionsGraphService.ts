import { type Logger, type PlainObject, type Resolved, isPlainObject } from 'ag-charts-core';

import type { OptionsGraphAccessor, OptionsGraphAccessorResolvePartialOptions } from '../module/optionsGraph';
import { MARKER_STYLE_KEYS, type MarkerLayerStyle, mergeMarkerLayers } from './series/seriesMarker';
import type { HighlightState } from './series/seriesTypes';
import { StyleView, type StyleViewSource } from './series/styleView';

/** A {@link StyleViewSource} of a marker style, whose keys and merge every marker shares. */
export type MarkerStyleViewSource = Omit<StyleViewSource<MarkerLayerStyle>, 'styleKeys' | 'merge'>;

/**
 * Note: Do not use this service to expose direct access to the OptionsGraph. Instead, use operations to resolve
 * against the graph.
 */
export class OptionsGraphService {
    private resolvePartialCallback?: OptionsGraphAccessor['resolvePartial'];
    private optionSourceCallback?: OptionsGraphAccessor['getOptionSource'];
    private derivationSourcesCallback?: OptionsGraphAccessor['derivationSources'];
    private releaseStatesCallback?: OptionsGraphAccessor['releaseStates'];
    private generation = 0;
    private optionsGen = 0;
    private readonly views = new Set<WeakRef<StyleView<PlainObject, number>>>();

    /** Changes whenever the options resolve again or callback results go stale, so a style view resolves afresh. */
    get viewGeneration(): number {
        return this.generation;
    }

    /** Changes whenever the options resolve again, so a style view resolves its state styles afresh. */
    get optionsGeneration(): number {
        return this.optionsGen;
    }

    /** Marks every style view stale, as when the callback results it holds may have changed. */
    invalidateViews() {
        this.generation++;
    }

    /** A view of the styles `source` resolves through the options graph. */
    styleView<TStyle extends PlainObject, TState extends number = HighlightState>(
        source: StyleViewSource<TStyle, TState>
    ): StyleView<TStyle, TState> {
        return this.track(new StyleView(this, source));
    }

    /** A {@link styleView} of the marker style `source` resolves. */
    markerStyleView(source: MarkerStyleViewSource): StyleView<MarkerLayerStyle> {
        const view = new StyleView<MarkerLayerStyle>(this, {
            get options() {
                return source.options;
            },
            get optionsPath() {
                return source.optionsPath;
            },
            get styleOptions() {
                return source.styleOptions;
            },
            get styleDefaults() {
                return source.styleDefaults;
            },
            stylerPath: source.stylerPath,
            styleKeys: MARKER_STYLE_KEYS,
            baseStyle: source.baseStyle,
            merge: mergeMarkerLayers,
            flatMerge: true,
            stylerParams: source.stylerParams,
            series: source.series,
        });
        return this.track(view);
    }

    private track<T extends StyleView<any, any>>(view: T): T {
        this.views.add(new WeakRef(view));
        return view;
    }

    /** Has each style view resolve its state styles where the options graph was kept for them, then lets it clear. */
    releaseStates() {
        const release = this.releaseStatesCallback;
        if (release == null) return;
        this.releaseStatesCallback = undefined;
        release(() => {
            for (const ref of this.views) {
                const view = ref.deref();
                if (view == null) this.views.delete(ref);
                else view.resolveStates();
            }
        });
    }

    updateCallback(
        resolvePartialCallback: OptionsGraphAccessor['resolvePartial'],
        optionSourceCallback?: OptionsGraphAccessor['getOptionSource'],
        derivationSourcesCallback?: OptionsGraphAccessor['derivationSources'],
        releaseStatesCallback?: OptionsGraphAccessor['releaseStates']
    ) {
        this.resolvePartialCallback = resolvePartialCallback;
        this.optionSourceCallback = optionSourceCallback;
        this.derivationSourcesCallback = derivationSourcesCallback;
        this.releaseStatesCallback = releaseStatesCallback;
        this.optionsGen++;
        this.invalidateViews();
        for (const ref of this.views) {
            if (ref.deref() == null) this.views.delete(ref);
        }
    }

    /** Whether the user or a theme override set the option at `path`, rather than a theme default. */
    isExplicitOption(path: Array<string>): boolean {
        return this.optionSourceCallback?.(path) != null;
    }

    /** The keys under `path` that the options at `path` and `keys` derive from; `undefined` for every key. */
    derivationSources(path: Array<string>, keys: ReadonlyArray<string>): Set<string> | undefined {
        return this.derivationSourcesCallback == null ? new Set() : this.derivationSourcesCallback(path, keys);
    }

    constructor(private readonly logger: Logger) {}

    resolvePartial<T extends PlainObject>(
        path: Array<string>,
        partialOptions?: T,
        resolveOptions?: OptionsGraphAccessorResolvePartialOptions
    ): Resolved<Partial<T>> | undefined {
        const resolve = this.resolvePartialCallback;
        if (resolve == null) return;
        if (partialOptions == null) {
            return resolve(this.logger, path, partialOptions, resolveOptions) as Resolved<Partial<T>> | undefined;
        }

        if (resolveOptions?.proxyPaths != null && ITEM_CAST_KEYS.some((key) => isPlainObject(partialOptions[key]))) {
            // A partial with proxy paths is never cached, so its casts resolve apart, to keep the identity of an equal cast.
            const rest: PlainObject = { ...partialOptions };
            const casts: PlainObject = {};
            for (const key of ITEM_CAST_KEYS) {
                if (!isPlainObject(rest[key])) continue;
                casts[key] = rest[key];
                delete rest[key];
            }

            const resolvedRest = resolve(this.logger, path, rest, resolveOptions);
            if (resolvedRest == null) return;

            const noProxies = { ...resolveOptions, proxyPaths: undefined };
            const resolvedCasts = resolve(this.logger, path, casts, noProxies);
            const merged = { ...resolvedRest, ...resolvedCasts } as Resolved<Partial<T>>;
            return restoreItemCasts(partialOptions, merged, false);
        }

        const resolved = resolve(this.logger, path, partialOptions, resolveOptions);
        return resolved == null
            ? resolved
            : restoreItemCasts(partialOptions, resolved, resolveOptions?.shared === true);
    }
}

/** The `shadow` and `glow` of an item styler's result. */
const ITEM_CAST_KEYS = ['shadow', 'glow'] as const;

/** The cast that {@link restoreItemCasts} made of each resolved `shadow` or `glow`, so that an equal cast is the same object. */
const restoredCasts = new WeakMap<object, PlainObject>();

/** For each restored cast, the resolved `shadow` or `glow` it came from, which is the series' and the theme's under it. */
const castBases = new WeakMap<object, PlainObject>();

/** What a restored `shadow` or `glow` of an item styler is merged over last: the series' own and the theme's values. */
export function getItemCastBase(restored: object): PlainObject | undefined {
    return castBases.get(restored);
}

/**
 * Keeps only the fields that an item styler set in its `shadow` and `glow`, so that the highlight state's get to supply
 * the rest; the resolved cast stays on as {@link getItemCastBase}, the bottom layer.
 */
function restoreItemCasts<T extends PlainObject>(
    partial: T,
    resolved: Resolved<Partial<T>>,
    shared: boolean
): Resolved<Partial<T>> {
    // Unless `shared`, `resolved` is the caller's own top level object (the graph builds it afresh, and its partial
    // cache copies on both read and write), so the restored casts are assigned onto it without another copy.
    let target = resolved as PlainObject;
    let owned = !shared;
    for (const key of ITEM_CAST_KEYS) {
        const given = (partial as PlainObject)[key];
        const filled = target[key];
        if (given === null || (isPlainObject(given) && isPlainObject(filled))) {
            if (!owned) target = { ...target };
            owned = true;
        }
        if (given === null) {
            // Validation sets a cast it dropped as invalid to `null`. The resolved value under it is the series' and
            // the theme's, which the item must not take as its own, so that it casts what its state's cascade does.
            delete target[key];
            continue;
        }
        if (!isPlainObject(given) || !isPlainObject(filled)) continue;

        let own = restoredCasts.get(filled);
        if (own === undefined) {
            own = {};
            for (const field of Object.keys(given)) {
                if (given[field] !== undefined && field in filled) own[field] = filled[field];
            }
            restoredCasts.set(filled, own);
            castBases.set(own, filled);
        }
        target[key] = own;
    }
    return target as Resolved<Partial<T>>;
}
