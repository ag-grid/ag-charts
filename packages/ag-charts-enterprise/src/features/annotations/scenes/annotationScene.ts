import { _ModuleSupport } from 'ag-charts-community';
import { Group, Transformable, ZIndexMap, isObject } from 'ag-charts-core';
import type { Line, Node, Point, TransformableText } from 'ag-charts-core';

import { DEFAULT_AXIS_VISIBILITY, type SelectionAxesFields } from '../annotationDatum';
import type { AnnotationContext } from '../annotationTypes';
import { type RotatedBox, fitRotatedBox } from '../utils/focus';
import { isShown } from '../utils/selectionAxes';
import { Handle } from './handle';
import { SelectionAxesScene } from './selectionAxesScene';

export abstract class AnnotationScene<D = unknown> extends Group<D> {
    static isCheck(value: unknown, type: string) {
        return isObject(value) && Object.hasOwn(value, 'type') && value.type === type;
    }

    override name = 'AnnotationScene';
    override zIndex = ZIndexMap.CHART_ANNOTATION;

    public abstract type: string;
    public abstract activeHandle?: string;

    private selectionAxes?: SelectionAxesScene;
    protected selected = false;
    protected focused = false;
    private axesVisible = true;
    private axesOpacity = 1;

    abstract override containsPoint(x: number, y: number): boolean;

    public abstract toggleHandles(show: boolean | Record<string, boolean>): void;
    public abstract toggleActive(active: boolean): void;
    public abstract stopDragging(): void;
    public abstract getAnchor(): _ModuleSupport.FloatingToolbarAnchor;
    public abstract getCursor(): string | undefined;
    public abstract getNodeAtCoords(x: number, y: number): string | undefined;

    public toggleSelected(selected: boolean) {
        this.selected = selected;
    }

    /** An annotation with keyboard focus shows its axis labels and shading, as a selected one does. */
    public toggleFocused(focused: boolean) {
        this.focused = focused;
    }

    /** Whether the annotation is selected or has keyboard focus, which is when `visible: 'selected'` shows its axes. */
    protected get isActive() {
        return this.selected || this.focused;
    }

    /** The datum is `undefined` for an annotation that has no selection axes, such as a horizontal line. */
    public updateSelectionAxes(datum: SelectionAxesFields | undefined, context: AnnotationContext) {
        // Runs for every annotation on every pre-render, so the cases that show nothing return first.
        if (
            datum == null ||
            !this.visible ||
            !this.axesVisible ||
            !isShown(datum.axisLabel.visible ?? DEFAULT_AXIS_VISIBILITY.other, this.isActive)
        ) {
            this.selectionAxes?.hide();
            return;
        }

        if (this.selectionAxes == null) {
            this.selectionAxes = new SelectionAxesScene();
            this.selectionAxes.setOpacity(this.axesOpacity);
        }
        this.selectionAxes.update({
            points: this.getSelectionPoints(datum, context),
            axisLabel: datum.axisLabel,
            axisShading: datum.axisShading,
            selected: this.selected,
            seriesRect: context.seriesRect,
            xAxis: context.xAxis,
            yAxis: context.yAxis,
            layoutVersion: context.layoutVersion,
        });
    }

    public setAxisLabelOpacity(opacity: number) {
        this.axesOpacity = opacity;
        this.selectionAxes?.setOpacity(opacity);
    }

    public setAxisLabelVisible(visible: boolean) {
        this.axesVisible = visible;
        if (!visible) {
            this.selectionAxes?.hide();
        }
    }

    public override destroy() {
        super.destroy();
        this.selectionAxes?.destroy();
    }

    /**
     * Where the annotation's points are, relative to the series area, for its axis labels and shading. Defaults to
     * its handles. A scene that snaps its coordinates to whole pixels must override this with the exact points, or
     * its axis labels read the value of the snapped position.
     */
    protected getSelectionPoints(_datum: unknown, _context: AnnotationContext): Array<Partial<Point>> {
        const centres: Point[] = [];
        for (const child of this.children()) {
            if (child instanceof Handle) {
                centres.push(child.getCenter());
            }
        }
        return centres;
    }

    public toggleHovered(hovered: boolean, active: boolean, readOnly: boolean | undefined) {
        if (readOnly === true) return;
        this.toggleHandles(hovered || active);
    }

    /** The annotation's bounds on the canvas without its handles, which show only while it is hovered or selected. */
    public getFocusBBox() {
        return this.computeBBoxWithoutHandles();
    }

    /**
     * The annotation's bounds on the canvas, without its handles, as a box that lies along it. An axis-aligned box
     * around a diagonal annotation is mostly empty, which makes it hard to tell what has the focus. `undefined` for
     * an annotation that lies along the axes, which `getFocusBBox()` fits.
     */
    public getRotatedFocusBox(): RotatedBox | undefined {
        return undefined;
    }

    /**
     * Fits a box that lies along `lines`, at their mean angle, around them, `texts` and `nodes`. `undefined` if the
     * lines lie along an axis.
     */
    protected fitRotatedFocusBox(
        lines: Line[],
        texts: (TransformableText | undefined)[],
        nodes: (Node | undefined)[] = []
    ): RotatedBox | undefined {
        const points: Point[] = [];
        let dx = 0;
        let dy = 0;
        let thickness = 0;
        for (const line of lines) {
            if (!line.visible) continue;
            const { x1, y1, x2, y2 } = line;
            const length = Math.hypot(x2 - x1, y2 - y1);
            if (length === 0) continue;
            // Lines that point opposite ways would cancel out, so they all point rightwards.
            const sign = x2 < x1 ? -1 : 1;
            dx += (sign * (x2 - x1)) / length;
            dy += (sign * (y2 - y1)) / length;
            thickness = Math.max(thickness, line.strokeWidth);
            pushCanvasPoint(points, line, x1, y1);
            pushCanvasPoint(points, line, x2, y2);
        }
        if (dx === 0 || dy === 0) return;

        for (const text of texts) pushTextCorners(points, text);
        for (const node of nodes) pushNodeCorners(points, node);

        return fitRotatedBox(points, Math.atan2(dy, dx), thickness);
    }

    protected computeBBoxWithoutHandles() {
        return Transformable.toCanvas(this, Group.computeChildrenBBox(this.excludeChildren({ instance: Handle })));
    }

    protected updateNode<TNode extends Node>(constructor: new () => TNode, node?: TNode, isConfigured?: boolean) {
        if (!isConfigured && node) {
            node.remove();
            return;
        }

        if (isConfigured && node == null) {
            node = new constructor();
            this.appendChild(node);
        }

        return node;
    }
}

function pushCanvasPoint(points: Point[], node: Node, x: number, y: number) {
    const { canvasX, canvasY } = Transformable.toCanvasPoint(node, x, y);
    points.push({ x: canvasX, y: canvasY });
}

/** Text along a line rotates with it, so the corners of its own box fit better than its canvas bounds. */
function pushTextCorners(points: Point[], text: TransformableText | undefined) {
    const bbox = text?.visible ? text.computeBBoxWithoutTransforms() : undefined;
    if (text == null || bbox == null) return;
    for (const [x, y] of corners(bbox)) pushCanvasPoint(points, text, x, y);
}

function pushNodeCorners(points: Point[], node: Node | undefined) {
    if (!node?.visible) return;
    for (const [x, y] of corners(Transformable.toCanvas(node))) points.push({ x, y });
}

function corners({ x, y, width, height }: { x: number; y: number; width: number; height: number }) {
    return [
        [x, y],
        [x + width, y],
        [x, y + height],
        [x + width, y + height],
    ] as const;
}
