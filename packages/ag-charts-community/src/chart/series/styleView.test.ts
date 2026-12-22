import { describe, expect, it } from 'vitest';

import type { PlainObject } from 'ag-charts-core';

import { mergeMarkerLayers } from './seriesMarker';
import { HighlightState } from './seriesTypes';
import { StyleView, type StyleViewCallbacks, type StyleViewGraph, itemStates } from './styleView';

type Style = { fill?: unknown; stroke?: unknown };

const NO_CALLBACKS: StyleViewCallbacks = {
    isSelectionEnabled: () => false,
    cachedCallWithContext: () => undefined,
    callWithContext: () => undefined,
    cachedDatumCallback: () => undefined,
};

function makeView(
    highlightedItem: PlainObject,
    flat = false,
    graph?: Partial<StyleViewGraph>,
    selectedItem?: PlainObject
) {
    return new StyleView<Style>(
        {
            viewGeneration: 0,
            optionsGeneration: 0,
            resolvePartial: () => undefined,
            derivationSources: () => new Set(),
            ...graph,
        },
        {
            options: {
                fill: 'own',
                stroke: 'ownStroke',
                highlight: { highlightedItem },
                selection: { enabled: false, selectedItem },
            } as PlainObject,
            optionsPath: ['series', '0'],
            styleKeys: ['fill', 'stroke'],
            ...(flat ? { merge: mergeMarkerLayers, flatMerge: true } : {}),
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

    describe('layerItem', () => {
        it('resolves an item result with the state styles once per state', () => {
            let resolves = 0;
            const view = makeView({ stroke: 'blue' }, false, {
                resolvePartial: (_path, partial) => {
                    resolves++;
                    return partial;
                },
                derivationSources: () => new Set(['stroke']),
            });
            const states = itemStates(HighlightState.Item, undefined, undefined);
            const item = { overrides: { fill: 'red' }, returned: { fill: 'red' } };
            const layered = view.itemLayered(states);

            const first = view.layerItem(item, layered, states);
            const before = resolves;
            const second = view.layerItem(item, layered, states);

            expect(first).toMatchObject({ fill: 'red', stroke: 'blue' });
            expect(second).toBe(first);
            expect(resolves).toBe(before);
        });

        it('resolves equal item results with the state styles once', () => {
            let resolves = 0;
            const view = makeView({ stroke: 'blue' }, false, {
                resolvePartial: (_path, partial) => {
                    resolves++;
                    return { ...partial };
                },
                derivationSources: () => new Set(['stroke']),
            });
            const states = itemStates(HighlightState.Item, undefined, undefined);
            const layered = view.itemLayered(states);
            const layer = () => view.layerItem(view.itemResult({ fill: 'red' }), layered, states);

            const first = layer();
            const before = resolves;
            const second = layer();

            expect(second).toEqual(first);
            // The second item result still resolves once by itself, and not again with the state styles.
            expect(resolves).toBe(before + 1);
        });
    });

    describe('layer', () => {
        it('resolves a datum style once per value of the keys an option derives from', () => {
            let resolves = 0;
            const view = makeView({}, false, {
                resolvePartial: (_path, partial) => {
                    resolves++;
                    return { ...partial };
                },
                derivationSources: () => new Set(['stroke']),
            });
            const layer = (datumStyle: PlainObject) =>
                view.layer(HighlightState.None, undefined, undefined, undefined, datumStyle);

            const first = layer({ stroke: 'red', fill: 'a' });
            const sameStroke = layer({ stroke: 'red', fill: 'b' });
            const afterSame = resolves;
            layer({ stroke: 'green', fill: 'a' });

            expect(first).toMatchObject({ stroke: 'red', fill: 'a' });
            expect(sameStroke).toMatchObject({ stroke: 'red', fill: 'b' });
            expect(afterSame).toBe(1);
            expect(resolves).toBe(2);
        });

        it.each([
            ['that derives nothing', () => ({ stroke: 'ownStroke' }), 1],
            ['with an equal nested value in a new object', () => ({ stroke: { width: 2 } }), 1],
        ])('resolves a datum style %s once', (_name, datumStyle, expected) => {
            let resolves = 0;
            const view = makeView({}, false, {
                resolvePartial: (_path, partial) => {
                    resolves++;
                    return { ...partial };
                },
                derivationSources: () => new Set(['stroke']),
            });

            view.layer(HighlightState.None, undefined, undefined, undefined, datumStyle());
            view.layer(HighlightState.None, undefined, undefined, undefined, datumStyle());

            expect(resolves).toBe(expected);
        });
    });

    describe('resolveStates', () => {
        it('resolves the highlight style but not the selection style of a series with selection off', () => {
            const resolved: unknown[] = [];
            const graph: Partial<StyleViewGraph> = {
                resolvePartial: (_path, partial) => {
                    resolved.push(partial);
                    return partial;
                },
                derivationSources: () => new Set(['stroke']),
            };
            const view = makeView({ stroke: 'highlighted' }, false, graph, { stroke: 'selected' });

            view.resolveStates();

            expect(resolved).toEqual([{ stroke: 'highlighted' }]);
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
