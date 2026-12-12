import { _ModuleSupport } from 'ag-charts-community';
import { cycledValue } from 'ag-charts-core';

import type { FunnelConnector } from './funnelConnector';

const { NODE_UPDATE_STATE_TO_PHASE_MAPPING } = _ModuleSupport;

/** The style keys a funnel or pyramid stage reads from its series; its fill and stroke cycle per stage. */
export const STAGE_STYLE_KEYS = ['fillOpacity', 'strokeWidth', 'strokeOpacity', 'lineDash', 'lineDashOffset'] as const;

/** A stage's cycled fill and stroke, which sit under its state styles and item styler result. */
export type StageColours = { fill: unknown; stroke: unknown };

/** Writes the cycled fill and stroke of stage `index` into `scratch`, a series' own, and returns it. */
export function stageColoursOf(
    scratch: StageColours,
    fills: ReadonlyArray<unknown>,
    strokes: ReadonlyArray<unknown>,
    index: number
): StageColours {
    scratch.fill = cycledValue(fills, index);
    scratch.stroke = cycledValue(strokes, index);
    return scratch;
}

type AnimatableConnectorDatum = {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    x3: number;
    y3: number;
    opacity: number | undefined;
};

function connectorStartingPosition(
    datum: AnimatableConnectorDatum,
    _prevDatum: AnimatableConnectorDatum,
    isVertical: boolean,
    _mode: 'normal' | 'fade'
): AnimatableConnectorDatum {
    const { x0, y0, x1, y1, x2, y2, x3, y3, opacity } = datum;

    if (isVertical) {
        return {
            x0: (x0 + x3) / 2,
            y0: (y0 + y3) / 2,
            x1: (x1 + x2) / 2,
            y1: (y1 + y2) / 2,
            x2: (x1 + x2) / 2,
            y2: (y1 + y2) / 2,
            x3: (x0 + x3) / 2,
            y3: (y0 + y3) / 2,
            opacity,
        };
    } else {
        return {
            x0: (x0 + x1) / 2,
            y0: (y0 + y1) / 2,
            x1: (x0 + x1) / 2,
            y1: (y0 + y1) / 2,
            x2: (x2 + x3) / 2,
            y2: (y2 + y3) / 2,
            x3: (x2 + x3) / 2,
            y3: (y2 + y3) / 2,
            opacity,
        };
    }
}

export function prepareConnectorAnimationFunctions(isVertical: boolean, mode: 'normal' | 'fade') {
    type D = AnimatableConnectorDatum;
    type N = FunnelConnector<D>;
    type T = AnimatableConnectorDatum;
    const isRemoved = (datum?: D) => datum == null;

    const fromFn: _ModuleSupport.FromToMotionPropFn<D, N, T> = (
        connector: N,
        datum: D,
        status: _ModuleSupport.NodeUpdateState
    ): T & Pick<_ModuleSupport.ExtraOpts<never>, 'phase'> => {
        if (status === 'updated' && isRemoved(datum)) {
            status = 'removed';
            // eslint-disable-next-line sonarjs/deprecation
        } else if (status === 'updated' && isRemoved(connector.unsafePreviousDatum)) {
            status = 'added';
        }

        // Continue from current rendering location.
        let source: AnimatableConnectorDatum;
        if (status === 'added' && connector.previousDatum == null && mode === 'fade') {
            // Handle series add case, after initial load. This is distinct from legend toggle on.
            source = { ...resetConnectorSelectionsFn(connector, datum), opacity: 0 };
        } else if (status === 'unknown' || status === 'added') {
            // eslint-disable-next-line sonarjs/deprecation
            source = connectorStartingPosition(datum, connector.unsafePreviousDatum, isVertical, mode);
        } else {
            source = {
                x0: connector.x0,
                y0: connector.y0,
                x1: connector.x1,
                y1: connector.y1,
                x2: connector.x2,
                y2: connector.y2,
                x3: connector.x3,
                y3: connector.y3,
                opacity: connector.opacity,
            };
        }

        const phase = NODE_UPDATE_STATE_TO_PHASE_MAPPING[status];
        return { ...source, phase };
    };
    const toFn: _ModuleSupport.FromToMotionPropFn<D, N, T> = (
        connector: N,
        datum: D,
        status: _ModuleSupport.NodeUpdateState
    ): T => {
        let source: AnimatableConnectorDatum;
        if (status === 'removed' && connector.datum == null && mode === 'fade') {
            // Handle series remove case, after initial load. This is distinct from legend toggle off.
            source = { ...resetConnectorSelectionsFn(connector, datum), opacity: 0 };
        } else if (status === 'removed' || isRemoved(datum)) {
            // eslint-disable-next-line sonarjs/deprecation
            source = connectorStartingPosition(datum, connector.unsafePreviousDatum, isVertical, mode);
        } else {
            source = resetConnectorSelectionsFn(connector, datum);
        }

        return source;
    };

    return { fromFn, toFn };
}

export function resetConnectorSelectionsFn(
    _node: FunnelConnector<AnimatableConnectorDatum>,
    datum: AnimatableConnectorDatum
) {
    const { x0, y0, x1, y1, x2, y2, x3, y3, opacity } = datum;
    return { x0, y0, x1, y1, x2, y2, x3, y3, opacity };
}
