import { type AgFunnelSeriesStyle, type AgItemShadowStyle, _ModuleSupport } from 'ag-charts-community';
import { type FillStrokeMorph, type Normalised, type NormalisedLineDash, cycledValue } from 'ag-charts-core';

import type { FunnelConnector } from './funnelConnector';

const { NODE_UPDATE_STATE_TO_PHASE_MAPPING, createDatumId } = _ModuleSupport;

/** The style keys a funnel or pyramid stage reads from its series; its fill and stroke cycle per stage. */
const STAGE_STYLE_KEYS = ['fillOpacity', 'strokeWidth', 'strokeOpacity', 'lineDash', 'lineDashOffset'] as const;

/** A stage's cycled fill and stroke, which sit under its state styles and item styler result. */
type StageColours = { fill: unknown; stroke: unknown };

/** The style of a funnel or pyramid stage, whose options share one shape. */
export type StageStyle = Required<Normalised<AgFunnelSeriesStyle, never, FillStrokeMorph & NormalisedLineDash>> & {
    opacity: number;
} & AgItemShadowStyle;

/** The style of each funnel or pyramid stage: its state layers and item styler result over its cycled colours. */
export class StageStyleView {
    private readonly view;
    // One per series, as `layer` and `merge` copy a datum style rather than keep it.
    private readonly stageColours: StageColours = { fill: undefined, stroke: undefined };

    constructor(private readonly series: _ModuleSupport.Series<any, any, any>) {
        this.view = series.ctx.optionsGraphService.styleView<StageStyle>({
            get options() {
                return series.options;
            },
            get optionsPath() {
                return ['series', `${series.declarationOrder}`];
            },
            styleKeys: STAGE_STYLE_KEYS,
            styleDefaults: { opacity: 1 },
            series,
        });
    }

    /** The style of the stage at `datumIndex`; `params` builds the item styler params from the style it overrides. */
    itemStyle(
        datumIndex: number | undefined,
        isHighlight: boolean,
        params: (highlightState: _ModuleSupport.HighlightState, style: StageStyle, datumIndex: number) => object
    ): StageStyle {
        const { series, view } = this;
        const { itemStyler, fills, strokes } = series.options;
        const activeHighlight = series.ctx.highlightManager?.getActiveHighlight();
        const highlightState = series.getHighlightState(activeHighlight, isHighlight, datumIndex);
        const selectionState = series.getDataSelectionState(datumIndex);
        const candidateState = series.getDataCandidacyState(datumIndex);
        const stageColours = this.stageColours;
        stageColours.fill = cycledValue(fills, datumIndex ?? 0);
        stageColours.stroke = cycledValue(strokes, datumIndex ?? 0);
        const layered = view.itemLayered(
            datumIndex,
            isHighlight,
            highlightState,
            selectionState,
            candidateState,
            undefined,
            stageColours
        );
        if (itemStyler == null || datumIndex == null) return view.finish(layered);

        const item = view.itemOverrides(itemStyler, createDatumId(datumIndex, isHighlight ? 'highlight' : 'node'), () =>
            params(highlightState, layered, datumIndex)
        );
        return view.styleItem(
            item,
            layered,
            datumIndex,
            isHighlight,
            highlightState,
            selectionState,
            candidateState,
            stageColours
        );
    }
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
