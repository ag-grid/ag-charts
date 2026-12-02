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
    itemLabelClearance,
    itemLabelRoom,
    orientedRectFitRegion,
    polarLabelDatum,
    resolveLabelAvoidance,
    resolveLabelFit,
    sectorLabelPlacer,
    withinShrunkRoom,
} from 'ag-charts-core';
import type { ItemLabelInsets } from 'ag-charts-core';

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

/**
 * The label solve input for a label fitted to its `sector` held `inset` from its edges. With `insets`, the label
 * keeps the room it is fitted into, re-fitted to the sector at the inset its item's resting stroke resolves to.
 */
export function radialSectorLabelDatum(
    solve: RadialLabelSolve,
    label: PolarLabelDatum,
    datumIndex: number,
    sector: SectorBoundaries,
    inset: number,
    insets: ItemLabelInsets | undefined,
    centreX: number,
    centreY: number
): PointLabelDatum {
    label.itemRoom = undefined;
    const { style, policy, drawnAsFitted } = solve;
    if (policy == null) return radialLabelDatum(solve, label, datumIndex, centreX, centreY);

    const { font, boxPadding } = style;
    const anchor = { x: label.x, y: label.y };
    const placerAt = (by: number, x: number, y: number) =>
        sectorLabelPlacer(anchor, insetItemSector({ ...sector }, by), boxPadding, solve.label, x, y, drawnAsFitted);
    if (insets != null) {
        const room = itemLabelRoom(insets, label.text, policy, 0, 0);
        // The node draws relative to the series centre, so the sector is placed about the origin.
        room.refit = (by) =>
            placerAt(
                by,
                0,
                0
            )({ text: label.text, policy: withinShrunkRoom(policy, room), font, boundByRegion: false });
        label.itemRoom = room;
    }
    return radialLabelDatum(solve, label, datumIndex, centreX, centreY, { place: placerAt(inset, centreX, centreY) });
}

/** The column a radial column series draws: a rect centred on its label's anchor, its length along `midAngle`. */
export interface RadialColumnBounds {
    readonly innerRadius: number;
    readonly outerRadius: number;
    readonly midAngle: number;
    readonly columnWidth: number;
}

/**
 * The label solve input for a label fitted to its `column` held `inset` from its edges. The room it is placed in
 * is kept after the solve, once the engine has fitted it.
 */
export function radialColumnLabelDatum(
    solve: RadialLabelSolve,
    label: PolarLabelDatum,
    datumIndex: number,
    column: RadialColumnBounds,
    inset: number,
    centreX: number,
    centreY: number
): PointLabelDatum {
    label.itemRoom = undefined;
    if (solve.policy == null) return radialLabelDatum(solve, label, datumIndex, centreX, centreY);

    const { boxPadding } = solve.style;
    const { innerRadius, outerRadius, midAngle, columnWidth } = column;
    const halfLength = Math.abs(outerRadius - innerRadius) / 2;
    const halfWidth = columnWidth / 2;
    const clearance = itemLabelClearance(inset, boxPadding);
    const shape = insetItemRegion(orientedRectFitRegion(halfLength, halfWidth, midAngle), clearance);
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
