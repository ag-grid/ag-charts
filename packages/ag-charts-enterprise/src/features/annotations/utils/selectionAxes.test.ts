import { describe, expect, it } from 'vitest';

import { isShown } from './selectionAxes';

describe('isShown', () => {
    it.each([
        ['always', false, true],
        ['always', true, true],
        ['selected', false, false],
        ['selected', true, true],
        ['never', false, false],
        ['never', true, false],
    ] as const)('is %s when selected is %s: %s', (visible, selected, expected) => {
        expect(isShown(visible, selected)).toBe(expected);
    });
});
