import { previousPowerOf2 } from '../../data/numberArray';
import { clamp } from '../../data/numbers';
import { dateToNumber } from '../../time/timeFormatDefaults';
import type { DomainWithMetadata, NormalizedDomain, ScaleTickParams, ScaleTickResult } from '../../types/scales';
import { BandScale } from './bandScale';
import { filterVisibleTicks } from './scaleUtil';

export class CategoryScale<D, I = number> extends BandScale<D, I> {
    static override is(value: unknown): value is CategoryScale<any, any> {
        return value instanceof CategoryScale;
    }

    readonly type = 'category' as const;
    readonly defaultTickCount = 0;

    /**
     * Maps datum to its index in the {@link domain} array.
     * Used to check for duplicate data (not allowed).
     */
    protected index: Map<D, number> = new Map();
    protected indexInitialized = false;
    /** The domain captured by `snapshotDomain`, with its index, until the matching `restoreDomain`. */
    private _snapshot: DomainIndex<D> | undefined;
    /** The temporary domain `restoreDomain` swapped out; only the next `domain` set may reuse its index, then it is dropped. */
    private _kept: DomainIndex<D> | undefined;
    /** The last duplicate-free domain normalised, so that appending categories only checks and indexes those. */
    private _unique: UniqueDomain<D> | undefined;

    /**
     * Contains unique data only.
     */
    protected _domain: D[] = [];
    set domain(values: D[]) {
        if (this._domain === values) return;

        const kept = this._kept;
        this._kept = undefined;
        this.invalid = true;
        this._domain = values;
        // The outgoing index may be held by a snapshot, so replace it rather than clearing it in place.
        if (kept?.domain === values) {
            this.index = kept.index;
            this.indexInitialized = kept.indexInitialized;
        } else if (this._unique?.domain === values) {
            this.index = this._unique.index;
            this.indexInitialized = true;
        } else {
            this.index = new Map();
            this.indexInitialized = false;
        }
    }

    get domain(): D[] {
        return this._domain;
    }

    /** Tick generation swaps in a temporary domain and back; the index of either survives the round trip. */
    override snapshotDomain(): D[] {
        const domain = this._domain;
        this._snapshot = { domain, index: this.index, indexInitialized: this.indexInitialized };
        return domain;
    }

    override restoreDomain(snapshot: D[]): void {
        const snapped = this._snapshot;
        this._snapshot = undefined;
        if (snapshot === this._domain) return;

        const temporary = { domain: this._domain, index: this.index, indexInitialized: this.indexInitialized };
        this.domain = snapshot;
        if (snapped?.domain === snapshot) {
            this.index = snapped.index;
            this.indexInitialized = snapped.indexInitialized;
        }
        this._kept = temporary;
    }

    get bands() {
        return this._domain;
    }

    override normalizeDomains(...domains: DomainWithMetadata<D>[]): NormalizedDomain<D> {
        let normalizedDomain: D[] | undefined = undefined;
        const seenDomains = new Set<D[]>();

        let animatable = true;
        for (const input of domains) {
            const domain = input.domain;
            if (seenDomains.has(domain)) continue;
            seenDomains.add(domain);

            if (normalizedDomain == null) {
                normalizedDomain = this.indexUniqueDomain(domain) ? domain : deduplicateCategories(domain);
            } else {
                animatable &&= domainOrderedToNormalizedDomain(domain, normalizedDomain);
                normalizedDomain = deduplicateCategories([...normalizedDomain, ...domain]);
            }
        }

        normalizedDomain ??= [];

        return { domain: normalizedDomain, animatable };
    }

    /** Indexes a domain of distinct primitives, continuing from the last one if it starts with the same categories. */
    private indexUniqueDomain(domain: D[]): boolean {
        const previous = this._unique;
        this._unique = undefined;

        const continues = previous != null && startsWith(domain, previous.categories);
        const shared = continues ? previous.index : undefined;
        const added = new Map<D, number>();
        for (let i = continues ? previous.categories.length : 0; i < domain.length; i++) {
            const category = domain[i];
            // Objects can change in place, and dates are indexed by value.
            if ((category != null && typeof category === 'object') || shared?.has(category) || added.has(category)) {
                return false;
            }
            added.set(category, i);
        }

        if (!continues) {
            this._unique = { domain, categories: domain.slice(), index: added };
            return true;
        }

        // The domain that is set may share this index, so it changes only once the whole append has passed.
        const { categories, index } = previous;
        for (const [category, i] of added) {
            index.set(category, i);
            categories.push(category);
        }
        this._unique = { domain, categories, index };
        return true;
    }

    override toDomain(_value: number): D | undefined {
        return undefined;
    }

    invert(position: number, nearest = false): D | undefined {
        this.refresh();

        const offset = nearest ? this.bandwidth / 2 : 0;
        const index = this.invertNearestIndex(Math.max(0, position - offset));
        const matches = nearest || position === this.ordinalRange(index);

        return matches ? this.domain[index] : undefined;
    }

    override invertWithPercentage(position: number): { value: D; groupPercentage: number } | undefined {
        this.refresh();

        const index = this.invertNearestIndex(position, 'left');
        const value = this.domain[index];
        if (value == null) return undefined;

        const width = this.bandwidth === 0 ? this.step : this.bandwidth;
        const bandStart = this.convert(value);
        const groupPercentage = width === 0 ? 0 : (position - bandStart) / width;

        return { value, groupPercentage };
    }

    override ticks(
        params: ScaleTickParams<I>,
        domain: D[] = this.domain,
        visibleRange?: [number, number]
    ): ScaleTickResult<D> {
        const { bands } = this;
        let { tickCount } = params;

        if (tickCount === 0) {
            const firstTickIndex = bands.length > 1 ? 1 : 0;
            const ticks = bands[firstTickIndex] ? [bands[firstTickIndex]] : [];
            return { ticks, count: undefined, firstTickIndex };
        }

        let step = tickCount != null && tickCount !== 0 ? Math.trunc(bands.length / tickCount) : 1;
        step = previousPowerOf2(step);

        if (step <= 1) {
            return filterVisibleTicks(domain, false, visibleRange);
        }

        tickCount = Math.trunc(bands.length / step);

        const span = step * tickCount;
        const inset = previousPowerOf2(Math.trunc((bands.length - span) / 2));

        const vt0 = clamp(0, Math.floor((visibleRange?.[0] ?? 0) * bands.length), bands.length);
        const vt1 = clamp(0, Math.ceil((visibleRange?.[1] ?? 1) * bands.length), bands.length);

        const i0 = Math.floor((vt0 - inset) / step) * step + inset;
        const i1 = Math.ceil((vt1 - inset) / step) * step + inset;

        const ticks: D[] = [];
        for (let i = i0; i < i1; i += step) {
            if (i >= 0 && i < bands.length) {
                ticks.push(bands[i]);
            }
        }

        let firstTickIndex = ticks.length > 0 ? this.findIndex(ticks[0]) : undefined;
        if (firstTickIndex != null) {
            firstTickIndex = Math.floor((firstTickIndex - inset) / step);
        }

        return { ticks, count: undefined, firstTickIndex };
    }

    findIndex(value: D) {
        const { index, indexInitialized } = this;

        if (!indexInitialized) {
            const { domain } = this;
            for (let i = 0; i < domain.length; i++) {
                index.set(dateToNumber(domain[i]) as D, i);
            }

            this.indexInitialized = true;
        }

        // An index shared with a longer domain also holds the categories appended there.
        const categoryIndex = index.get(dateToNumber(value));
        return categoryIndex != null && categoryIndex < this._domain.length ? categoryIndex : undefined;
    }
}

interface DomainIndex<D> {
    domain: D[];
    index: Map<D, number>;
    indexInitialized: boolean;
}

interface UniqueDomain<D> {
    domain: D[];
    /** A copy, as the owner of `domain` may change it. */
    categories: D[];
    /** Shared with every shorter domain it was extended from, so entries are only ever appended. */
    index: Map<D, number>;
}

function startsWith<D>(domain: D[], prefix: D[]): boolean {
    if (domain.length < prefix.length) return false;
    for (let i = 0; i < prefix.length; i++) {
        if (domain[i] !== prefix[i]) return false;
    }
    return true;
}

function deduplicateCategories<D>(d: D[]): D[] {
    let domain: D[] | undefined;
    const uniqueValues = new Set<D>();
    for (const value of d) {
        // In case one wants to have duplicate domain values, for example, two 'Italy' categories,
        // one should use objects rather than strings for domain values like so:
        // { toString: () => 'Italy' }
        // { toString: () => 'Italy' }
        const key = dateToNumber(value) as D;

        // Avoid additional set lookups
        const lastSize = uniqueValues.size;
        uniqueValues.add(key);
        const isUniqueValue = uniqueValues.size !== lastSize;

        // Only add unique values
        if (isUniqueValue) {
            domain?.push(value);
        } else {
            domain ??= d.slice(0, uniqueValues.size);
        }
    }
    // Maintain referential equality if the domain was unique
    return domain ?? d;
}

function domainOrderedToNormalizedDomain<D>(domain: D[], normalizedDomain: D[]) {
    let normalizedIndex = -1;
    for (const value of domain) {
        const normalizedNextIndex = normalizedDomain.indexOf(value);

        if (normalizedNextIndex === -1) {
            // All subsequent values must be extending (i.e. appending to) the normalized domain
            normalizedIndex = Infinity;
        } else if (normalizedNextIndex <= normalizedIndex) {
            return false;
        } else {
            normalizedIndex = normalizedNextIndex;
        }
    }

    return true;
}
