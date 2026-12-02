import { describe, expect, it } from 'vitest';

import { type DrawnItemStroke, ItemLabelRefitter } from './itemLabelRefit';

describe('ItemLabelRefitter', () => {
    const style = { stroke: 'black', strokeWidth: 4 };

    function refitter(active: () => boolean, resting: (item: { datumIndex: number }) => DrawnItemStroke | undefined) {
        return new ItemLabelRefitter<{ datumIndex: number }, DrawnItemStroke>(active, resting);
    }

    it('keeps no insets while labels do not re-fit', () => {
        const refit = refitter(
            () => false,
            () => style
        );

        expect(refit.insets(2, 'black', 4)).toBeUndefined();
    });

    it('merges the padding with the series stroke while labels re-fit', () => {
        const refit = refitter(
            () => true,
            () => style
        );

        expect(refit.insets(2, 'black', 4)).toEqual({ padding: 2, inset: 4, centred: false });
    });

    it('reads a style seeded by a pass drawing at rest without resolving it, until invalidated', () => {
        const resolved: number[] = [];
        const refit = refitter(
            () => true,
            ({ datumIndex }) => {
                resolved.push(datumIndex);
                return undefined;
            }
        );

        refit.seed(3, style);
        expect(refit.resting({ datumIndex: 3 })).toBe(style);
        expect(resolved).toEqual([]);

        refit.invalidate();

        expect(refit.resting({ datumIndex: 3 })).toBeUndefined();
        expect(resolved).toEqual([3]);
    });

    it('resolves each item at rest once, until invalidated', () => {
        const resolved: number[] = [];
        const refit = refitter(
            () => true,
            ({ datumIndex }) => {
                resolved.push(datumIndex);
                return datumIndex === 3 ? style : undefined;
            }
        );

        expect(refit.resting({ datumIndex: 3 })).toBe(style);
        expect(refit.resting({ datumIndex: 3 })).toBe(style);
        expect(refit.resting({ datumIndex: 4 })).toBeUndefined();
        expect(refit.resting({ datumIndex: 4 })).toBeUndefined();
        expect(resolved).toEqual([3, 4]);

        refit.invalidate();

        expect(refit.resting({ datumIndex: 3 })).toBe(style);
        expect(resolved).toEqual([3, 4, 3]);
    });

    it('reads whether labels re-fit once, until invalidated', () => {
        let active = true;
        let reads = 0;
        const refit = refitter(
            () => {
                reads++;
                return active;
            },
            () => style
        );
        expect(refit.enabled).toBe(true);
        expect(refit.enabled).toBe(true);
        expect(reads).toBe(1);

        active = false;
        refit.invalidate();

        expect(refit.enabled).toBe(false);
        expect(reads).toBe(2);
    });
});
