import { describe, expect, it } from 'vitest';

import type { PlainObject } from 'ag-charts-core';

import { mergeMarkerLayers } from './seriesMarker';
import { HighlightState } from './seriesTypes';
import { StyleView, type StyleViewCallbacks } from './styleView';

type Style = { fill?: unknown; stroke?: unknown };

const NO_CALLBACKS: StyleViewCallbacks = {
    cachedCallWithContext: () => undefined,
    callWithContext: () => undefined,
    cachedDatumCallback: () => undefined,
    getHighlightStyle: () => undefined,
    getSelectionStyle: () => undefined,
};

function makeView(highlightedItem: PlainObject, flat = false) {
    return new StyleView<Style>(
        { viewGeneration: 0, resolvePartial: () => undefined },
        {
            options: { fill: 'own', stroke: 'ownStroke', highlight: { highlightedItem } } as PlainObject,
            optionsPath: ['series', '0'],
            styleKeys: ['fill', 'stroke'],
            ...(flat
                ? { merge: mergeMarkerLayers as (...styles: Array<PlainObject | undefined>) => Style, flatMerge: true }
                : {}),
            series: NO_CALLBACKS,
        }
    );
}

const GRADIENT = { type: 'gradient', colorStops: [{ color: 'red' }, { color: 'blue' }] };

describe('StyleView', () => {
    describe('datumLayered', () => {
        it.each`
            state                       | datum                  | fill
            ${{}}                       | ${{ fill: 'red' }}     | ${'red'}
            ${{ fill: 'blue' }}         | ${{ fill: 'red' }}     | ${'blue'}
            ${{}}                       | ${{ fill: undefined }} | ${'own'}
            ${{}}                       | ${{ fill: null }}      | ${'own'}
            ${{ stroke: 'blueStroke' }} | ${{ stroke: 'red' }}   | ${'own'}
        `('gives $fill for a datum $datum under the state style $state, as layer does', ({ state, datum, fill }) => {
            const view = makeView(state);

            const spliced = view.datumLayered(HighlightState.Item, undefined, undefined, datum);

            expect(spliced.fill).toBe(fill);
            expect(spliced).toEqual(view.layer(HighlightState.Item, undefined, undefined, undefined, datum));
        });

        it('returns the shared layered style where no datum value changes it', () => {
            const view = makeView({ fill: 'blue' });

            const spliced = view.datumLayered(HighlightState.Item, undefined, undefined, { fill: 'red' });

            expect(spliced).toBe(view.layered(HighlightState.Item, undefined, undefined));
        });

        it('merges a nested datum value into a nested state value, as layer does', () => {
            const view = makeView({ fill: GRADIENT });
            const datum = { fill: { bounds: 'item' } };

            const spliced = view.datumLayered(HighlightState.Item, undefined, undefined, datum);

            expect(spliced.fill).toEqual({ ...GRADIENT, bounds: 'item' });
            expect(spliced).toEqual(view.layer(HighlightState.Item, undefined, undefined, undefined, datum));
        });

        it('keeps a null datum value under a flat merge, which skips only undefined, as layer does', () => {
            const view = makeView({}, true);
            const datum = { fill: null };

            const spliced = view.datumLayered(HighlightState.Item, undefined, undefined, datum);

            expect(spliced.fill).toBeNull();
            expect(spliced).toEqual(view.layer(HighlightState.Item, undefined, undefined, undefined, datum));
        });
    });

    describe('stateSets', () => {
        it.each`
            state               | sets
            ${{ fill: 'blue' }} | ${true}
            ${{ stroke: 'x' }}  | ${false}
        `('is $sets for fill under the state style $state', ({ state, sets }) => {
            expect(makeView(state).stateSets('fill', HighlightState.Item, undefined, undefined)).toBe(sets);
        });
    });
});
