import { _ModuleSupport } from 'ag-charts-community';
import {
    type BoxBounds,
    type ItemOutline,
    type LabelAvoidance,
    type LabelFit,
    type NormalisedRadialSeriesLabelOptions,
    type PointLabelDatum,
    type PolarLabelDatum,
    type PolarLabelStyle,
    polarLabelDatum,
    resolveLabelAvoidance,
    resolveLabelFit,
} from 'ag-charts-core';

const { expandLabelBoxExtent, labelHasBox } = _ModuleSupport;

/** How a radial series' labels fit their items and collide, as bar labels do, resolved once per label solve. */
export interface RadialLabelSolve {
    readonly style: PolarLabelStyle;
    /** Unset when the label opted out of fitting, so it is drawn whole wherever it is anchored. */
    readonly policy?: LabelFit;
    readonly avoid: LabelAvoidance;
    readonly alwaysShow: boolean;
    readonly threshold?: number;
    readonly region?: BoxBounds;
}

/** {@link RadialLabelSolve} for `label`, kept inside `region` when it avoids the series area. */
export function resolveRadialLabelSolve(
    label: NormalisedRadialSeriesLabelOptions,
    region: BoxBounds | undefined
): RadialLabelSolve {
    const { collision } = label;
    const policy = resolveLabelFit(label, !collision.alwaysShow);
    const boxed = labelHasBox(label);
    return {
        style: { font: label, boxPadding: expandLabelBoxExtent(label), boxed },
        policy: policy && { ...policy, boxed },
        avoid: resolveLabelAvoidance(collision),
        alwaysShow: collision.alwaysShow,
        threshold: collision.threshold,
        region,
    };
}

/**
 * The label solve input for `label`, fitted inside its item's `outline` held `inset` from its edge when the label
 * opted into fitting. `styleDatum` is the node its `itemStyler` is resolved for.
 */
export function radialLabelDatum(
    solve: RadialLabelSolve,
    label: PolarLabelDatum,
    styleDatum: { readonly datumIndex: number },
    outline: ItemOutline,
    inset: number,
    centreX: number,
    centreY: number
): PointLabelDatum {
    const { style, policy, avoid, alwaysShow, threshold, region } = solve;
    const { font, boxPadding, boxed } = style;
    const fit =
        policy == null ? undefined : { text: label.text, policy, font, boxPadding, boxed, boundByRegion: false };
    const collision = { avoid, alwaysShow, threshold, entityIndex: styleDatum.datumIndex, region, styleDatum };
    const fitTarget = fit == null ? undefined : { outline, inset };
    return polarLabelDatum(label, style, centreX, centreY, undefined, fitTarget, fit, collision);
}
