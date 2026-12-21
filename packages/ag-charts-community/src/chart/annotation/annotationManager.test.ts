import { beforeEach, describe, expect, it, vi } from 'vitest';

import { lineDashOptionsDef, number, string } from 'ag-charts-core';
import type { OptionsDefs } from 'ag-charts-core';
import type { AgAnnotation } from 'ag-charts-types';

import { AnnotationManager } from './annotationManager';

describe('AnnotationManager', () => {
    const warn = vi.fn();
    const emit = vi.fn();
    const noteColorDefs = {
        fill: string,
        fillOpacity: number,
        stroke: string,
        strokeOpacity: number,
        strokeWidth: number,
    };
    const stateDefs = {
        type: string,
        ...noteColorDefs,
        ...lineDashOptionsDef,
        marker: { ...noteColorDefs, size: number },
    } as unknown as OptionsDefs<AgAnnotation>;

    let manager: AnnotationManager;

    // The memento predates `lineStyle` being removed from the types, so a legacy state is cast.
    const restore = (...annotations: Record<string, unknown>[]) => {
        manager.restoreMemento('', '', annotations as unknown as AgAnnotation[]);
        return manager.createMemento() as unknown as Record<string, unknown>[];
    };

    beforeEach(() => {
        warn.mockClear();
        emit.mockClear();
        manager = new AnnotationManager({ logger: { warn }, eventsHub: { emit } } as any, stateDefs);
    });

    describe('legacy lineStyle', () => {
        it.each([
            ['solid', 'solid'],
            ['dashed', 'dash'],
            ['dotted', 'dot'],
        ])('migrates lineStyle %s to the %s dash name', (lineStyle, lineDash) => {
            expect(restore({ type: 'line', lineStyle })).toEqual([{ type: 'line', lineDash }]);
            expect(warn).not.toHaveBeenCalled();
        });

        it('lets an explicit lineDash win over lineStyle and still drops lineStyle', () => {
            expect(restore({ type: 'line', lineStyle: 'dotted', lineDash: [8, 3] })).toEqual([
                { type: 'line', lineDash: [8, 3] },
            ]);
            expect(restore({ type: 'line', lineStyle: 'dotted', lineDash: 'long-dash' })).toEqual([
                { type: 'line', lineDash: 'long-dash' },
            ]);
        });

        it('drops a lineStyle that has no matching name, including a name inherited from Object', () => {
            expect(restore({ type: 'line', lineStyle: 'wavy' })).toEqual([{ type: 'line' }]);
            expect(restore({ type: 'line', lineStyle: 'constructor' })).toEqual([{ type: 'line' }]);
            expect(restore({ type: 'line', lineStyle: 'toString' })).toEqual([{ type: 'line' }]);
            expect(warn).not.toHaveBeenCalled();
            expect(restore({ type: 'line', lineStyle: 3 })).toEqual([{ type: 'line' }]);
        });

        it('treats a null lineDash as unset', () => {
            expect(restore({ type: 'line', lineStyle: 'dashed', lineDash: null })).toEqual([
                { type: 'line', lineDash: 'dash' },
            ]);
        });

        it('migrates each annotation independently and keeps their other fields', () => {
            expect(
                restore(
                    { type: 'line', lineStyle: 'dashed', strokeWidth: 3 },
                    { type: 'line', lineDash: 'dot', strokeWidth: 2 },
                    { type: 'line', strokeWidth: 1 }
                )
            ).toEqual([
                { type: 'line', lineDash: 'dash', strokeWidth: 3 },
                { type: 'line', lineDash: 'dot', strokeWidth: 2 },
                { type: 'line', strokeWidth: 1 },
            ]);
        });

        it('does not mutate the memento it is given', () => {
            const legacy = { type: 'line', lineStyle: 'dashed' };

            restore(legacy);

            expect(legacy).toEqual({ type: 'line', lineStyle: 'dashed' });
        });

        it('leaves a state with no lineStyle alone', () => {
            expect(restore({ type: 'line', lineDash: 'dash-dot' })).toEqual([{ type: 'line', lineDash: 'dash-dot' }]);
            expect(restore()).toEqual([]);
        });
    });

    describe('legacy note colours', () => {
        const COLORS = { fill: 'red', fillOpacity: 0.5, stroke: 'blue', strokeOpacity: 0.8, strokeWidth: 3 };

        describe('in saved state', () => {
            it.each(['note', 'anchored-note'])('moves the top-level colours of a %s into its marker', (type) => {
                expect(restore({ type, ...COLORS })).toEqual([{ type, marker: COLORS }]);
                expect(warn).not.toHaveBeenCalled();
            });

            it('lets a marker colour win over a top-level one, and still drops the top-level one', () => {
                expect(
                    restore({ type: 'note', fill: 'red', stroke: 'blue', marker: { fill: 'green', size: 30 } })
                ).toEqual([{ type: 'note', marker: { fill: 'green', stroke: 'blue', size: 30 } }]);
            });

            it('drops a null top-level colour without unsetting the marker colour', () => {
                expect(restore({ type: 'note', fill: null, marker: { fill: 'green' } })).toEqual([
                    { type: 'note', marker: { fill: 'green' } },
                ]);
                expect(restore({ type: 'note', fill: null })).toEqual([{ type: 'note', marker: {} }]);
            });

            it('leaves a note with an invalid marker for validation to report, keeping its top-level colour', () => {
                expect(restore({ type: 'note', fill: 'red', marker: 'green' })).toEqual([
                    { type: 'note', fill: 'red' },
                ]);
                expect(warn.mock.calls).toEqual([[expect.objectContaining({ path: 'annotations[0].marker' })]]);
            });

            it('migrates each annotation independently, leaving the colours of other types alone', () => {
                expect(
                    restore(
                        { type: 'note', fill: 'red' },
                        { type: 'line', fill: 'red', stroke: 'blue' },
                        { type: 'anchored-note', marker: { stroke: 'blue' } }
                    )
                ).toEqual([
                    { type: 'note', marker: { fill: 'red' } },
                    { type: 'line', fill: 'red', stroke: 'blue' },
                    { type: 'anchored-note', marker: { stroke: 'blue' } },
                ]);
            });

            it('does not mutate the memento it is given', () => {
                const legacy = { type: 'note', fill: 'red', marker: { stroke: 'blue' } };

                restore(legacy);

                expect(legacy).toEqual({ type: 'note', fill: 'red', marker: { stroke: 'blue' } });
            });
        });

        describe('in theme styles', () => {
            it.each(['note', 'anchored-note'] as const)(
                'moves the top-level colours of a %s into its marker, over its marker colours',
                (type) => {
                    manager.setAnnotationStyles({ [type]: { ...COLORS, marker: { fill: 'green', size: 30 } } });

                    expect(manager.getAnnotationTypeStyles(type)).toEqual({ marker: { ...COLORS, size: 30 } });
                }
            );

            it('ignores a null top-level colour, keeping the marker colour', () => {
                // A theme written in JavaScript can hold a null colour, which the types rule out.
                const styles: Record<string, unknown> = {
                    note: { fill: null, stroke: 'blue', marker: { fill: 'green' } },
                };
                manager.setAnnotationStyles(styles);

                expect(manager.getAnnotationTypeStyles('note')).toEqual({ marker: { fill: 'green', stroke: 'blue' } });
            });

            it('leaves the styles of other types, and missing note styles, alone', () => {
                manager.setAnnotationStyles({ callout: { fill: 'red', stroke: 'blue' } });

                expect(manager.getAnnotationTypeStyles('callout')).toEqual({ fill: 'red', stroke: 'blue' });
                expect(manager.getAnnotationTypeStyles('note')).toBeUndefined();
                expect(manager.getAnnotationTypeStyles('anchored-note')).toBeUndefined();
            });
        });
    });
});
