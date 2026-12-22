import { _ModuleSupport } from 'ag-charts-community';
import type { Node, NormalisedTextOrSegments, Selection } from 'ag-charts-core';

import type { GaugeNodeDatum, GaugeTargetDatum } from './gaugeTypes';

const { createDatumId } = _ModuleSupport;

export function updateGaugeNodeSelection<T extends GaugeNodeDatum, N extends Node<T>>(
    selection: Selection<T, N>,
    data: T[]
) {
    return selection.update(data, undefined, (datum) => createDatumId(data.length, datum.itemId));
}

export function updateGaugeTargetSelection<T extends GaugeTargetDatum, N extends Node<T>>(
    selection: Selection<T, N>,
    data: T[]
) {
    return selection.update(data, undefined, (target) => target.itemId);
}

export function labelsHaveExplicitText(labels: Iterable<{ datum: { text?: NormalisedTextOrSegments } }>) {
    for (const { datum } of labels) {
        if (datum.text == null) return false;
    }
    return true;
}
