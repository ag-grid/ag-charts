import {
    type AgRadarLineSeriesStyle,
    type AgRadarLineSeriesStylerParams,
    type AgSeriesMarkerStyle,
    _ModuleSupport,
} from 'ag-charts-community';
import type { CallbackParamRules, NormalisedRadarLineSeriesOwnOptions, RequireOptional } from 'ag-charts-core';
import { PointerEvents } from 'ag-charts-core';

import { RadarSeries, type ResolvedRadarStyle } from '../radar/radarSeries';

const { HighlightState, toHighlightString, toSelectionString } = _ModuleSupport;

export class RadarLineSeries extends RadarSeries<AgRadarLineSeriesStyle, NormalisedRadarLineSeriesOwnOptions> {
    static override readonly className = 'RadarLineSeries';
    static readonly type = 'radar-line' as const;

    protected override updatePathSelections() {
        this.lineSelection.update(this.visible ? [true] : []);
    }

    protected override updatePathNodes(): void {
        const lineNode = this.getLineNode();
        if (!lineNode) return;

        const style = this.getPathNodesStyle();
        const { strokeWidth, stroke, strokeOpacity, lineDash, lineDashOffset, opacity } = style;

        lineNode.setProperties({
            fill: undefined,
            lineJoin: 'round',
            lineCap: 'round',
            pointerEvents: PointerEvents.None,
            opacity,
            stroke,
            strokeWidth,
            strokeOpacity,
            lineDash,
            lineDashOffset,
        });
    }

    protected override makeStylerParams(
        highlightStateEnum: _ModuleSupport.HighlightState | undefined,
        selectionStateEnum: _ModuleSupport.SelectionState | undefined,
        candidateStateEnum: _ModuleSupport.SelectionState | undefined
    ): AgRadarLineSeriesStylerParams {
        const { options } = this;
        const highlightState = toHighlightString(highlightStateEnum ?? HighlightState.None);
        const selectionState = toSelectionString(selectionStateEnum);
        const candidateState = toSelectionString(candidateStateEnum);

        type MarkerRules = { marker: RequireOptional<AgSeriesMarkerStyle> };
        type ParamsRules = CallbackParamRules<AgRadarLineSeriesStylerParams & MarkerRules>;
        return {
            marker: {
                fill: options.marker.fill,
                fillOpacity: options.marker.fillOpacity,
                size: options.marker.size,
                shape: options.marker.shape,
                stroke: options.marker.stroke,
                strokeOpacity: options.marker.strokeOpacity,
                strokeWidth: options.marker.strokeWidth,
                lineDash: options.marker.lineDash,
                lineDashOffset: options.marker.lineDashOffset,
            },
            highlightState,
            selectionState,
            candidateState,
            lineDash: options.lineDash,
            lineDashOffset: options.lineDashOffset,
            seriesId: this.id,
            stroke: options.stroke,
            strokeOpacity: options.strokeOpacity,
            strokeWidth: options.strokeWidth,
            angleKey: options.angleKey,
            radiusKey: options.radiusKey,
        } satisfies ParamsRules;
    }

    override getStyle(
        highlightState: _ModuleSupport.HighlightState | undefined
    ): ResolvedRadarStyle<AgRadarLineSeriesStyle> {
        const { marker, lineDash, lineDashOffset, stroke, strokeOpacity, strokeWidth } = this.options;
        const stylerResult = this.stylerResult(highlightState);

        return {
            lineDash: stylerResult.lineDash ?? lineDash,
            lineDashOffset: stylerResult.lineDashOffset ?? lineDashOffset,
            stroke: stylerResult.stroke ?? stroke,
            strokeOpacity: stylerResult.strokeOpacity ?? strokeOpacity,
            strokeWidth: stylerResult.strokeWidth ?? strokeWidth,
            marker: { enabled: stylerResult.marker?.enabled ?? marker.enabled, ...this.markerStyle(highlightState) },
        };
    }
}
