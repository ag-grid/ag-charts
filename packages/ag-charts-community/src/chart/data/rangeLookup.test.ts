import { describe, expect, it } from 'vitest';

import { RangeLookup } from './rangeLookup';

describe('RangeLookup', () => {
    describe('append', () => {
        it('covers the appended rows', () => {
            const lookup = new RangeLookup([[5, 1, 9, 4, 6]]);

            lookup.append([[5, 1, 9, 4, 6, 12, -3]]);

            expect(lookup.length).toBe(7);
            expect(lookup.rangeBetween(0, 7)).toEqual([-3, 12]);
            expect(lookup.rangeBetween(5, 6)).toEqual([12, 12]);
            expect(lookup.rangeBetween(6, 7)).toEqual([-3, -3]);
        });

        it('keeps the range of the earlier rows', () => {
            const lookup = new RangeLookup([[5, 1, 9, 4, 6]]);

            lookup.append([[5, 1, 9, 4, 6, 12, -3]]);

            expect(lookup.rangeBetween(0, 5)).toEqual([1, 9]);
            expect(lookup.rangeBetween(2, 4)).toEqual([4, 9]);
        });

        it('covers rows appended on both sides of the middle of the tree', () => {
            const lookup = new RangeLookup([[5, 1, 9, 4, 6, 2, 3, 7, 8]]);

            lookup.append([[5, 1, 9, 4, 6, 2, 3, 7, 8, 11, 12, 13, 14, 15]]);

            expect(lookup.range).toEqual([1, 15]);
            expect(lookup.rangeBetween(8, 12)).toEqual([8, 13]);
            expect(lookup.rangeBetween(12, 16)).toEqual([14, 15]);
        });

        it('covers rows appended by several calls', () => {
            const lookup = new RangeLookup([[5, 1, 9, 4, 6]]);

            lookup.append([[5, 1, 9, 4, 6, 12]]);
            lookup.append([[5, 1, 9, 4, 6, 12, -3]]);

            expect(lookup.rangeBetween(4, 7)).toEqual([-3, 12]);
        });

        it('grows when the rows no longer fit', () => {
            const lookup = new RangeLookup([[5, 1, 9, 4]]);

            lookup.append([[5, 1, 9, 4, 20]]);

            expect(lookup.length).toBe(5);
            expect(lookup.rangeBetween(0, 4)).toEqual([1, 9]);
            expect(lookup.rangeBetween(3, 5)).toEqual([4, 20]);
        });

        it('starts from an empty tree', () => {
            const lookup = new RangeLookup([[]]);

            lookup.append([[7, 3, 8]]);

            expect(lookup.rangeBetween(0, 3)).toEqual([3, 8]);
        });

        it('ignores appended rows without a value', () => {
            const lookup = new RangeLookup([[5, 1, 9, 4, 6]]);

            lookup.append([[5, 1, 9, 4, 6, Number.NaN, 7]]);

            expect(lookup.rangeBetween(5, 7)).toEqual([7, 7]);
        });

        it('covers rows appended to the shorter of two columns', () => {
            const lookup = new RangeLookup([
                [5, 1, 9, 4, 6, 2],
                [3, 8, 7],
            ]);

            lookup.append([
                [5, 1, 9, 4, 6, 2],
                [3, 8, 7, 50, -40],
            ]);

            expect(lookup.rangeBetween(3, 4)).toEqual([4, 50]);
            expect(lookup.rangeBetween(4, 5)).toEqual([-40, 6]);
            expect(lookup.rangeBetween(5, 6)).toEqual([2, 2]);
        });
    });
});
