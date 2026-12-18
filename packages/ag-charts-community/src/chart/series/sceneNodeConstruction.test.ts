import { describe, expect, it } from 'vitest';

import { BarShape, Group, type Node, Path, Rect, Text } from 'ag-charts-core';

import { Marker } from '../marker/marker';

function nanFields(node: object): string[] {
    return Object.entries(node)
        .filter(([, value]) => Number.isNaN(value))
        .map(([key]) => key);
}

describe('scene node construction', () => {
    // A counter that is incremented by a setter in a base constructor, before its own initialiser runs, is briefly
    // NaN; V8 then stores that field as a boxed double on every node of the class.
    it.each<[string, new () => Node]>([
        ['BarShape', BarShape],
        ['Marker', Marker],
        ['Rect', Rect],
        ['Path', Path],
        ['Text', Text],
        ['Group', Group],
    ])('%s fields are never NaN while its constructors run, unless NaN is their initial value', (_name, NodeClass) => {
        const nanDuringConstruction = new Set<string>();
        class Probe extends NodeClass {
            override markDirty(property?: string) {
                super.markDirty(property);
                for (const key of nanFields(this)) nanDuringConstruction.add(key);
            }
        }

        const node = new Probe();
        const nanInitialValues = new Set(nanFields(node));

        expect([...nanDuringConstruction].filter((key) => !nanInitialValues.has(key))).toEqual([]);
    });
});
