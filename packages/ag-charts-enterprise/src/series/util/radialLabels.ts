import { _ModuleSupport } from 'ag-charts-community';
import {
    type BoxBounds,
    type LabelAvoidance,
    type LabelFit,
    type NormalisedRadialSeriesLabelOptions,
    type PointLabelDatum,
    type PolarFitTarget,
    type PolarLabelDatum,
    type PolarLabelStyle,
    type SectorBoundaries,
    angleBetween,
    insetItemRegion,
    insetItemSector,
    isFullSweep,
    isNumberEqual,
    itemLabelClearance,
    orientedRectFitRegion,
    polarLabelDatum,
    resolveLabelAvoidance,
    resolveLabelFit,
    sectorLabelPlacer,
} from 'ag-charts-core';

const { expandLabelBoxExtent, labelHasBox } = _ModuleSupport;

/** How a radial series' labels fit their items and collide, as bar labels do, resolved once per label solve. */
export interface RadialLabelSolve {
    readonly label: NormalisedRadialSeriesLabelOptions;
    readonly style: PolarLabelStyle;
    /** Unset when the label opted out of fitting, so it is drawn whole wherever it is anchored. */
    readonly policy?: LabelFit;
    readonly avoid: LabelAvoidance;
    readonly alwaysShow: boolean;
    readonly threshold?: number;
    readonly region?: BoxBounds;
    /** Whether a label is always drawn in the style it is fitted in, without a state-dependent one. */
    readonly drawnAsFitted: boolean;
}

/** {@link RadialLabelSolve} for `label`, kept inside `region` when it avoids the series area. */
export function resolveRadialLabelSolve(
    label: NormalisedRadialSeriesLabelOptions,
    region: BoxBounds | undefined
): RadialLabelSolve {
    const { collision } = label;
    const policy = resolveLabelFit(label, !collision.alwaysShow);
    return {
        label,
        style: { font: label, boxPadding: expandLabelBoxExtent(label) },
        policy: policy && { ...policy, boxed: labelHasBox(label) },
        avoid: resolveLabelAvoidance(collision),
        alwaysShow: collision.alwaysShow,
        threshold: collision.threshold,
        region,
        drawnAsFitted: label.itemStyler == null,
    };
}

/** The label solve input for `label`, fitted by `fitTarget` when the label opted into fitting. */
function radialLabelDatum(
    solve: RadialLabelSolve,
    label: PolarLabelDatum,
    datumIndex: number,
    centreX: number,
    centreY: number,
    fitTarget?: PolarFitTarget
): PointLabelDatum {
    const { style, policy, avoid, alwaysShow, threshold, region } = solve;
    const { font, boxPadding } = style;
    const fit =
        policy == null || fitTarget == null
            ? undefined
            : { text: label.text, policy, font, boxPadding, boundByRegion: false };
    const collision = { avoid, alwaysShow, threshold, entityIndex: datumIndex, region };
    return polarLabelDatum(label, style, centreX, centreY, undefined, fitTarget, fit, collision);
}

/** A sector series' sector, its angles running forward from its start. */
export function forwardSector(
    startAngle: number,
    endAngle: number,
    innerRadius: number,
    outerRadius: number
): SectorBoundaries {
    const sweep = isFullSweep(startAngle, endAngle) ? endAngle - startAngle : angleBetween(startAngle, endAngle);
    return {
        startAngle,
        endAngle: startAngle + sweep,
        innerRadius: Math.min(innerRadius, outerRadius),
        outerRadius: Math.max(innerRadius, outerRadius),
    };
}

/** The label solve input for a label fitted to its `sector` held `inset` from its edges; `sector` is inset in place. */
export function radialSectorLabelDatum(
    solve: RadialLabelSolve,
    label: PolarLabelDatum,
    datumIndex: number,
    sector: SectorBoundaries,
    inset: number,
    centreX: number,
    centreY: number
): PointLabelDatum {
    const { style, policy, drawnAsFitted } = solve;
    if (policy == null) return radialLabelDatum(solve, label, datumIndex, centreX, centreY);

    const anchor = { x: label.x, y: label.y };
    const place = sectorLabelPlacer(
        anchor,
        insetItemSector(sector, inset),
        style.boxPadding,
        solve.label,
        centreX,
        centreY,
        drawnAsFitted
    );
    return radialLabelDatum(solve, label, datumIndex, centreX, centreY, { place });
}

/** The column a radial column series draws: a rect whose middle is its label's anchor, its length along `midAngle`. */
export interface RadialColumnBounds {
    readonly innerRadius: number;
    readonly outerRadius: number;
    readonly midAngle: number;
    readonly columnWidth: number;
}

const columnLength = { halfLength: 0, offset: 0 };

/**
 * The length of the column a label can fit in, cut short of the corners a circle of `bevelRadius` bevels off,
 * with its centre's `offset` outward from the anchor. Shared and overwritten by the next call.
 */
export function radialColumnLength(column: RadialColumnBounds, bevelRadius: number | undefined) {
    const { innerRadius, outerRadius, columnWidth } = column;
    const lo = Math.min(innerRadius, outerRadius);
    let hi = Math.max(innerRadius, outerRadius);
    if (bevelRadius != null) {
        const cornerReach = Math.sqrt(Math.max(0, bevelRadius * bevelRadius - (columnWidth * columnWidth) / 4));
        hi = Math.max(lo, Math.min(hi, cornerReach));
    }
    return writeColumnLength(column, lo, hi);
}

/**
 * The length a column covers as drawn, as {@link radialColumnLength} reports it: a bevelled column resting on
 * the axis' inner circle follows its arc, whose corners reach further in than the column's inner edge.
 */
export function radialColumnReach(
    column: RadialColumnBounds & { readonly axisInnerRadius: number },
    bevelled: boolean
) {
    const { innerRadius, outerRadius, columnWidth, axisInnerRadius } = column;
    let lo = Math.min(innerRadius, outerRadius);
    const hi = Math.max(innerRadius, outerRadius);
    if (bevelled && isNumberEqual(lo, axisInnerRadius)) {
        lo = Math.sqrt(Math.max(0, lo * lo - (columnWidth * columnWidth) / 4));
    }
    return writeColumnLength(column, lo, hi);
}

function writeColumnLength(column: RadialColumnBounds, lo: number, hi: number) {
    columnLength.halfLength = (hi - lo) / 2;
    columnLength.offset = (lo + hi - column.innerRadius - column.outerRadius) / 2;
    return columnLength;
}

/** The label solve input for a label fitted to its `column` held `inset` from its edges. */
export function radialColumnLabelDatum(
    solve: RadialLabelSolve,
    label: PolarLabelDatum,
    datumIndex: number,
    column: RadialColumnBounds,
    bevelRadius: number | undefined,
    inset: number,
    centreX: number,
    centreY: number
): PointLabelDatum {
    if (solve.policy == null) return radialLabelDatum(solve, label, datumIndex, centreX, centreY);

    const { boxPadding } = solve.style;
    const { midAngle, columnWidth } = column;
    const { halfLength, offset } = radialColumnLength(column, bevelRadius);
    const halfWidth = columnWidth / 2;
    const clearance = itemLabelClearance(inset, boxPadding);
    const shape = insetItemRegion(orientedRectFitRegion(halfLength, halfWidth, midAngle, offset), clearance);
    const cos = Math.abs(Math.cos(midAngle));
    const sin = Math.abs(Math.sin(midAngle));
    const insetLength = Math.max(0, halfLength - inset);
    const insetWidth = Math.max(0, halfWidth - inset);
    const container = {
        width: Math.max(0, 2 * (insetLength * cos + insetWidth * sin) - boxPadding.left - boxPadding.right),
        height: Math.max(0, 2 * (insetLength * sin + insetWidth * cos) - boxPadding.top - boxPadding.bottom),
    };
    return radialLabelDatum(solve, label, datumIndex, centreX, centreY, { container, shape });
}
