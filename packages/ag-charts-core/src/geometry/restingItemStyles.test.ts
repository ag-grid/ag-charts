import { describe, expect, it } from 'vitest';

import { type DrawnItemStroke, RestingItemStyles } from './restingItemStyles';

describe('RestingItemStyles', () => {
    const style = { stroke: 'black', strokeWidth: 6 };

    function restingStyles(
        active: () => boolean,
        resting: (item: { datumIndex: number }) => DrawnItemStroke | undefined
    ) {
        return new RestingItemStyles<{ datumIndex: number }, DrawnItemStroke>(active, () => resting);
    }

    it('resolves nothing while no item is styled apart from the series', () => {
        const resolved: number[] = [];
        const styles = restingStyles(
            () => false,
            ({ datumIndex }) => {
                resolved.push(datumIndex);
                return style;
            }
        );

        expect(styles.of({ datumIndex: 3 })).toBeUndefined();
        expect(styles.labelInset({ datumIndex: 3 }, 2, 'black', 4)).toBe(4);
        expect(resolved).toEqual([]);
    });

    it('insets a label against the stroke its item is drawn with at rest', () => {
        const styles = restingStyles(
            () => true,
            ({ datumIndex }) => (datumIndex === 3 ? style : undefined)
        );

        expect(styles.labelInset({ datumIndex: 3 }, 2, 'black', 1)).toBe(6);
        expect(styles.labelInset({ datumIndex: 3 }, 2, 'black', 1, true)).toBe(3);
        expect(styles.labelInset({ datumIndex: 4 }, 2, 'black', 1)).toBe(2);
    });

    it('resolves each item at rest once, with one resolver, until invalidated', () => {
        const resolved: number[] = [];
        let resolvers = 0;
        const styles = new RestingItemStyles<{ datumIndex: number }, DrawnItemStroke>(
            () => true,
            () => {
                resolvers++;
                return ({ datumIndex }) => {
                    resolved.push(datumIndex);
                    return datumIndex === 3 ? style : undefined;
                };
            }
        );

        expect(styles.of({ datumIndex: 3 })).toBe(style);
        expect(styles.of({ datumIndex: 3 })).toBe(style);
        expect(styles.of({ datumIndex: 4 })).toBeUndefined();
        expect(styles.of({ datumIndex: 4 })).toBeUndefined();
        expect(resolved).toEqual([3, 4]);
        expect(resolvers).toBe(1);

        styles.invalidate();

        expect(styles.of({ datumIndex: 3 })).toBe(style);
        expect(resolved).toEqual([3, 4, 3]);
        expect(resolvers).toBe(2);
    });

    it('reads whether items are styled apart once, until invalidated', () => {
        let active = true;
        let reads = 0;
        const styles = restingStyles(
            () => {
                reads++;
                return active;
            },
            () => style
        );

        expect(styles.enabled).toBe(true);
        active = false;
        expect(styles.enabled).toBe(true);
        expect(reads).toBe(1);

        styles.invalidate();

        expect(styles.enabled).toBe(false);
        expect(reads).toBe(2);
    });
});
