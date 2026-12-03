import { _ModuleSupport } from 'ag-charts-community';
import {
    ChartAxisDirection,
    type DynamicContext,
    type LabelObstacle,
    type NormalisedRadialColumnSeriesOwnOptions,
    type PolarLabelDatum,
    RadialColumnShape,
    getRadialColumnWidth,
} from 'ag-charts-core';

import { type RadialLabelSolve, radialColumnLabelDatum, radialColumnLength } from '../util/radialLabels';
import type { RadialColumnNodeDatum } from './radialColumnSeriesBase';
import { RadialColumnSeriesBase } from './radialColumnSeriesBase';
import { prepareRadialColumnAnimationFunctions, resetRadialColumnSelectionFn } from './radialColumnUtil';

const { PolarAxis } = _ModuleSupport;

export class RadialColumnSeries extends RadialColumnSeriesBase<
    RadialColumnShape,
    NormalisedRadialColumnSeriesOwnOptions
> {
    static override readonly className = 'RadialColumnSeries';
    static readonly type = 'radial-column' as const;

    constructor(moduleCtx: DynamicContext<_ModuleSupport.ChartRegistry>) {
        super(moduleCtx, {
            animationResetFns: {
                item: resetRadialColumnSelectionFn,
            },
        });
    }

    protected getStackId() {
        const groupIndex = this.seriesGrouping?.groupIndex ?? this.id;
        return `radarColumn-stack-${groupIndex}-yValues`;
    }

    protected override nodeFactory(): RadialColumnShape {
        return new RadialColumnShape();
    }

    protected override getColumnTransitionFunctions() {
        const axisZeroRadius = this.isRadiusAxisReversed() ? this.radius : this.getAxisInnerRadius();
        return prepareRadialColumnAnimationFunctions(axisZeroRadius);
    }

    protected isRadiusAxisCircle() {
        const radiusAxis = this.axes[ChartAxisDirection.Radius];
        return radiusAxis instanceof PolarAxis ? radiusAxis.shape === 'circle' : false;
    }

    protected override updateItemPath(node: RadialColumnShape, datum: RadialColumnNodeDatum, highlight: boolean) {
        node.isBeveled = this.isRadiusAxisCircle();

        if (highlight) {
            node.innerRadius = datum.innerRadius;
            node.outerRadius = datum.outerRadius;
            node.startAngle = datum.startAngle;
            node.endAngle = datum.endAngle;
            node.columnWidth = datum.columnWidth;
            node.axisInnerRadius = datum.axisInnerRadius;
            node.axisOuterRadius = datum.axisOuterRadius;
        }
    }

    getLabelObstacles(): LabelObstacle[] {
        const { centerX, centerY } = this;
        const bevelRadius = this.columnBevelRadius();
        const obstacles: LabelObstacle[] = [];
        for (const datum of this.nodeData) {
            const { innerRadius, outerRadius, midAngle, columnWidth, datumIndex } = datum;
            const { halfLength, offset } = radialColumnLength(datum, bevelRadius);
            const midRadius = (innerRadius + outerRadius) / 2 + offset;
            const cos = Math.cos(midAngle);
            const sin = Math.sin(midAngle);
            const halfWidth = columnWidth / 2;
            const halfBoxWidth = halfLength * Math.abs(cos) + halfWidth * Math.abs(sin);
            const halfBoxHeight = halfLength * Math.abs(sin) + halfWidth * Math.abs(cos);
            const cx = centerX + cos * midRadius;
            const cy = centerY + sin * midRadius;
            obstacles.push({
                kind: 'orientedRect',
                box: {
                    x: cx - halfBoxWidth,
                    y: cy - halfBoxHeight,
                    width: 2 * halfBoxWidth,
                    height: 2 * halfBoxHeight,
                },
                rect: { cx, cy, halfWidth: halfLength, halfHeight: halfWidth, cos, sin },
                category: 'shape',
                sourceId: this.id,
                entityIndex: datumIndex,
            });
        }
        return obstacles;
    }

    protected override itemLabelDatum(
        solve: RadialLabelSolve,
        label: PolarLabelDatum,
        datum: RadialColumnNodeDatum,
        inset: number
    ) {
        const { centerX, centerY } = this;
        const bevelRadius = this.columnBevelRadius();
        return radialColumnLabelDatum(solve, label, datum.datumIndex, datum, bevelRadius, inset, centerX, centerY);
    }

    /** The circle a circular radius axis cuts the columns' outer corners to, as `RadialColumnShape` draws them. */
    private columnBevelRadius() {
        return this.isRadiusAxisCircle() ? this.radius : undefined;
    }

    protected override getColumnWidth(startAngle: number, endAngle: number) {
        const { columnWidthRatio, maxColumnWidthRatio } = this.options;
        return getRadialColumnWidth(startAngle, endAngle, this.radius, columnWidthRatio, maxColumnWidthRatio);
    }
}
