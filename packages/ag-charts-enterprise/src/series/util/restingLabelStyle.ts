import { _ModuleSupport } from 'ag-charts-community';
import {
    type FontOptions,
    type LabelFitOptions,
    type NormalisedCollisionFreeSeriesLabelOptions,
    type PolarLabelStyle,
    resolveLabelFitDescriptors,
} from 'ag-charts-core';

import { styledLabelFont } from './autoSizedLabelFit';

const { expandLabelBoxExtent, getLabelStyles, labelHasBox } = _ModuleSupport;

type LabelStyle = ReturnType<typeof getLabelStyles>;

/**
 * Each node's label in the style it is drawn with at rest, its unhighlighted `itemStyler` result, so placement
 * reserves that box, padding and font; a label the styler disables has none. `fitted` adds the label's fit.
 */
export function restingPolarLabelStyles<TParams, TNode extends _ModuleSupport.SeriesNodeDatum>(
    series: Parameters<typeof getLabelStyles>[0],
    label: NormalisedCollisionFreeSeriesLabelOptions<TParams> & Partial<LabelFitOptions>,
    params: TParams,
    fitted = false
): (node: TNode) => PolarLabelStyle | undefined {
    const polarStyle = (style: LabelStyle): PolarLabelStyle => {
        const boxPadding = expandLabelBoxExtent(style);
        const boxed = labelHasBox(style);
        if (!fitted) return { font: style, boxPadding, boxed };
        const fit = resolveLabelFitDescriptors(
            styledLabelFont<typeof label & FontOptions>(label, style),
            boxPadding,
            boxed,
            false
        );
        return { font: style, boxPadding, boxed, fit };
    };
    if (label.itemStyler == null) {
        const shared = polarStyle(label);
        return () => shared;
    }
    return (node) => {
        const style = getLabelStyles(series, node, params, label, false, undefined);
        return style.enabled ? polarStyle(style) : undefined;
    };
}
