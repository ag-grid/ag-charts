import type { AgMarkerShape } from 'ag-charts-types';

import { itemContentInset, itemStrokeDepth } from './itemPadding';

/** How far an in-item label is held in from an item drawn with `stroke`; `centred` for a stroke centred on its outline. */
export function itemLabelInset(padding: number, stroke: unknown, strokeWidth: number | undefined, centred = false) {
    return itemContentInset(padding, itemStrokeDepth(stroke, strokeWidth, centred));
}

/** The part of an item's drawn style its in-item label is held clear of. */
export interface DrawnItemStroke {
    readonly stroke?: unknown;
    readonly strokeWidth?: number;
}

/** The parts of an item's drawn style that place its in-item label. */
export type RestingItemStyle = DrawnItemStroke & { readonly size?: number; readonly shape?: AgMarkerShape };

/** Styles one item; method-typed so a series over a narrower datum stays comparable with its base series. */
export type ItemStyleOf<TItem, TStyle> = { resolve(item: TItem): TStyle | undefined }['resolve'];

/**
 * Each item's resting style, which alone places its in-item label, resolved once until {@link invalidate}. While
 * {@link enabled} is false no item is styled apart from the series, so labels keep to the series stroke.
 */
export class RestingItemStyles<TItem extends { readonly datumIndex: number }, TStyle extends DrawnItemStroke> {
    private active: boolean | undefined;
    private resolve: ItemStyleOf<TItem, TStyle> | undefined;
    private readonly styles = new Map<number, TStyle | undefined>();

    /** `resolveActive` says whether items are styled apart from the series; `createResolver` makes what styles one at rest. */
    constructor(
        private readonly resolveActive: () => boolean,
        private readonly createResolver: () => ItemStyleOf<TItem, TStyle>
    ) {}

    /** Re-reads {@link enabled}, and every resting style, on next use, as after the options or data change. */
    invalidate(): void {
        this.active = undefined;
        this.resolve = undefined;
        this.styles.clear();
    }

    get enabled(): boolean {
        this.active ??= this.resolveActive();
        return this.active;
    }

    /** The style `item` is drawn with at rest; `undefined` while not {@link enabled}. */
    of(item: TItem): TStyle | undefined {
        if (!this.enabled) return undefined;
        const { datumIndex } = item;
        if (this.styles.has(datumIndex)) return this.styles.get(datumIndex);
        this.resolve ??= this.createResolver();
        const style = this.resolve(item);
        this.styles.set(datumIndex, style);
        return style;
    }

    /** {@link itemLabelInset} for `item` at rest, against the series `stroke` it is drawn with unless styled apart. */
    labelInset(item: TItem, padding: number, stroke: unknown, strokeWidth: number | undefined, centred = false) {
        const resting = this.of(item);
        return resting == null
            ? itemLabelInset(padding, stroke, strokeWidth, centred)
            : itemLabelInset(padding, resting.stroke, resting.strokeWidth, centred);
    }
}
