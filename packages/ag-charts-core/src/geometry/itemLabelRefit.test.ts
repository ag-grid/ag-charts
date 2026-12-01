import { describe, expect, it } from 'vitest';

import { ItemLabelRefitter } from './itemLabelRefit';

describe('ItemLabelRefitter', () => {
    const style = { stroke: 'black', strokeWidth: 4 };

    it('keeps no insets or drawn styles while labels do not re-fit', () => {
        const refit = new ItemLabelRefitter(() => false);

        expect(refit.insets(2, 'black', 4)).toBeUndefined();
        expect(refit.drawnLayer(false)).toBeUndefined();
        expect(refit.drawnLayer(true)).toBeUndefined();
    });

    it('keeps each layer the styles it drew while labels re-fit', () => {
        const refit = new ItemLabelRefitter(() => true);

        refit.drawnLayer(false)?.set(3, style);

        expect(refit.insets(2, 'black', 4)).toEqual({ padding: 2, inset: 4, centred: false });
        expect(refit.drawn(false, 3)).toBe(style);
        expect(refit.drawn(true, 3)).toBeUndefined();
    });

    it('reads whether labels re-fit once, until invalidated, which drops what it kept', () => {
        let active = true;
        let reads = 0;
        const refit = new ItemLabelRefitter(() => {
            reads++;
            return active;
        });
        refit.drawnLayer(false)?.set(3, style);
        expect(refit.enabled).toBe(true);
        expect(reads).toBe(1);

        active = false;
        refit.invalidate();

        expect(refit.enabled).toBe(false);
        expect(reads).toBe(2);
        expect(refit.drawn(false, 3)).toBeUndefined();
    });
});
