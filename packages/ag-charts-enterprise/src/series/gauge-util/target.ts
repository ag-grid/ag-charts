import { type AgMarkerShape, _ModuleSupport } from 'ag-charts-community';
import {
    type BoxBounds,
    type NormalisedGaugeSeriesStyle,
    type NormalisedLinearGaugeDefaultTargetOptions,
    type NormalisedLinearGaugeTargetOptions,
    type Selection,
    type Text,
    lineHeightAtSize,
    mergeDefaults,
} from 'ag-charts-core';
import type { AgNumericValue } from 'ag-charts-types';

import type { GaugeTargetDatum } from './gaugeTypes';
import {
    type GaugeLabelPlacements,
    type GaugePointLabelDatum,
    type GaugeTargetLabelOptions,
    gaugeScaleLabelData,
    gaugeTargetLabelDatum,
    pickGaugeTargetLabelOptions,
    updateGaugeTargetLabelNode,
} from './labelPlacement';

export interface GaugeTarget<TPlacement> {
    text: string | undefined;
    value: AgNumericValue;
    shape: AgMarkerShape | 'line';
    placement: TPlacement;
    spacing: number;
    size: number;
    rotation: number;
    label: GaugeTargetLabelOptions & { color: string; spacing: number };
    style: Required<NormalisedGaugeSeriesStyle>;
}

/** Resolves each configured target against the themed `defaultTarget`. */
export function resolveGaugeTargets<TPlacement>(
    targets: (Omit<NormalisedLinearGaugeTargetOptions, 'placement'> & { placement?: TPlacement })[] = [],
    defaultTarget: Omit<NormalisedLinearGaugeDefaultTargetOptions, 'placement'> & { placement: TPlacement }
): GaugeTarget<TPlacement>[] {
    return targets.map((target) => {
        const {
            text = defaultTarget.text,
            value,
            shape = defaultTarget.shape,
            rotation = defaultTarget.rotation,
            placement = defaultTarget.placement,
            spacing = defaultTarget.spacing,
            size = defaultTarget.size,
            fill = defaultTarget.fill,
            fillOpacity = defaultTarget.fillOpacity,
            stroke = defaultTarget.stroke,
            strokeWidth = defaultTarget.strokeWidth,
            strokeOpacity = defaultTarget.strokeOpacity,
            lineDash = defaultTarget.lineDash,
            lineDashOffset = defaultTarget.lineDashOffset,
        } = target;
        const label = mergeDefaults(target.label, defaultTarget.label);

        return {
            text,
            value,
            shape,
            placement,
            spacing,
            size,
            rotation,
            label: {
                ...pickGaugeTargetLabelOptions(label, target.label),
                lineHeight: target.label?.lineHeight ?? lineHeightAtSize(defaultTarget.label, label.fontSize),
                color: label.color,
                spacing: label.spacing,
            },
            style: { fill, fillOpacity, stroke, strokeWidth, strokeOpacity, lineDash, lineDashOffset },
        };
    });
}

export function gaugeTargetNodeStyle(
    series: Pick<_ModuleSupport.Series<any, any, any>, 'getHighlightStyle' | 'getSelectionStyle'>,
    isHighlight: boolean,
    { datumIndex, style }: GaugeTargetDatum
) {
    const highlightStyle = series.getHighlightStyle(isHighlight, datumIndex);
    const selectionStyle = series.getSelectionStyle(datumIndex);
    return mergeDefaults(selectionStyle, highlightStyle, { ...style, opacity: 1 });
}

export function updateGaugeTargetLabelNodes<T extends GaugeTargetDatum>(
    selection: Selection<T, Text<T>>,
    placements: GaugeLabelPlacements
) {
    selection.each((label, { itemId, label: datumLabel, midPoint }) =>
        updateGaugeTargetLabelNode(label, datumLabel, midPoint.x, midPoint.y, placements.has(itemId))
    );
}

/** Labels every gauge offers the label manager after its own: target labels, then scale labels. */
export function gaugeTargetAndScaleLabelData<T>(
    targetData: readonly GaugeTargetDatum[] = [],
    seriesArea: BoxBounds,
    ...scaleLabels: Parameters<typeof gaugeScaleLabelData<T>>
): GaugePointLabelDatum[] {
    const data: GaugePointLabelDatum[] = [];
    for (const { itemId, label, midPoint } of targetData) {
        const datum = gaugeTargetLabelDatum(itemId, label, midPoint.x, midPoint.y, seriesArea);
        if (datum != null) {
            data.push(datum);
        }
    }
    return data.concat(gaugeScaleLabelData(...scaleLabels));
}
