import type {
    AxisID,
    BBox,
    BoxBounds,
    CanvasPoint,
    ChartAxisDirection,
    Group,
    Node,
    NormalisedTextOrSegments,
    Point,
    PolarAxisLayout,
    Scale,
} from 'ag-charts-core';
import type {
    AgAxisBoundSeries,
    AgAxisDomain,
    AgAxisListeners,
    AgAxisValue,
    AgCartesianAxisPosition,
    AgFormatterParams,
    AgTimeInterval,
    AgTimeIntervalUnit,
} from 'ag-charts-types';

/** A number on a numeric axis; a unit, an interval or a number of milliseconds on a time axis. */
export type AxisValueTickSize = number | AgTimeInterval | AgTimeIntervalUnit;

export type ContextFormatter<Params> = (
    fn: (params: Params) => NormalisedTextOrSegments | undefined,
    params: Params
) => NormalisedTextOrSegments | undefined;

export interface AxisFormattableLabel<FormatParams extends object, Params extends object = FormatParams> {
    formatValue(
        formatInContext: ContextFormatter<FormatParams>,
        type: 'number' | 'date' | 'category',
        value: any,
        params: Params
    ): NormalisedTextOrSegments | undefined;
}

export interface AxisValuePick {
    readonly caller: { context?: unknown };
    readonly axisId: string;
    readonly value: AgAxisValue;
    readonly index: number;
    readonly depth?: number;
    readonly groupPercentage?: number;
    readonly direction: ChartAxisDirection;
    readonly boundSeries: AgAxisBoundSeries[];
    readonly domain: AgAxisDomain;
}

export interface AxisBandMeasurement {
    readonly band: [number, number];
}

export interface AxisBandDatum extends AxisBandMeasurement {
    readonly id: string;
    readonly value: any;
    readonly position: number;
}

export interface AxisA11YTickData {
    readonly value: AgAxisValue;
    readonly index: number;
    readonly depth: number | undefined;
    readonly groupPercentage: number | undefined;
    readonly ariaLabel: string;
    readonly focusBounds: BBox; // Relative to `getCanvasBounds()`, before `focusRotation` is applied.
    /** Set for a label drawn off the right angles: a clockwise rotation in radians about a point in the `focusBounds` frame. */
    readonly focusRotation?: AxisA11YFocusRotation;
}

export interface AxisA11YFocusRotation {
    readonly angle: number;
    readonly originX: number;
    readonly originY: number;
}

export interface CrossLineLabelRoom {
    /** The axis area plus the padding cross-line labels hold on each side, which labels running across it may use. */
    readonly across: Readonly<Record<AgCartesianAxisPosition, number>>;
    /** The axis area plus the padding budget a label padding the chart can claim on that side. */
    readonly outer: Readonly<Record<AgCartesianAxisPosition, number>>;
}

export interface AxisContext {
    /**
     * Context provider for user callbacks scoped to this axis. Carries `axes[].context` only when
     * the user supplied one, so `callWithContext` falls through to the chart-level context otherwise.
     */
    readonly caller: { context?: unknown };
    /** User listeners declared on this axis's options. */
    readonly listeners: AgAxisListeners<unknown> | undefined;
    axisId: AxisID;
    /** The key this axis was declared under in `axes`; `axisId` is the internal canonical id. */
    readonly userAxisId: string;
    /** Static axis-type identifier (matches the axis module's name, e.g. `'number'`, `'angle-category'`). */
    readonly axisType: string;
    continuous: boolean;
    direction: ChartAxisDirection;
    readonly position?: AgCartesianAxisPosition;
    scale: Scale<any, any, any>;
    readonly mirrored: boolean;
    readonly reverse: boolean;
    readonly gridLength: number;
    readonly gridPadding: number;
    readonly range: readonly [number, number];
    /** How far past each side of the series area a cross-line label may reach. */
    readonly labelRoom: CrossLineLabelRoom | undefined;
    /** False while the chart hides its series area because the axes overflow it. */
    readonly seriesAreaVisible: boolean;
    /** False on axes the user cannot interact with, such as those of the navigator mini chart. */
    readonly interactionEnabled: boolean;
    hasDefinedDomain(): boolean;
    hasVisibleSeries(): boolean;
    getCanvasBounds(): BoxBounds | undefined;
    getBoundedSeries(): AgAxisBoundSeries[];
    seriesKeyProperties(): Set<string>;
    seriesIds(): string[];
    scaleInvert(position: number): any;
    /** Without a `label`, a `crosshair` value is formatted with the format of the axis's crosshair label. */
    formatScaleValue<FormatParams extends object = never>(
        value: unknown,
        source: 'annotation-label' | 'crosshair',
        label?: AxisFormattableLabel<FormatParams, AgFormatterParams<any>>
    ): string;
    /**
     * The text that the `format` or `formatter` of the axis's crosshair label gives a value, or `undefined` when the
     * label has neither, or its formatter leaves the value to the defaults.
     */
    formatWithCrosshairLabel(value: unknown): string | undefined;
    /**
     * The smallest step between values on the axis, not the length of its tick marks: its `tickSize` option, or else the
     * step of its data. A numeric axis reads all of its data for that step when asked, unless `infer` is false.
     */
    valueTickSize(infer?: boolean): AxisValueTickSize | undefined;
    attachLabel(node: Node): void;
    /**
     * Attaches a plugin-owned scene group into one of three z-index-ordered overlay slots that
     * follow the axis transform. The slot order (`'low' | 'mid' | 'high'`) describes z-index
     * only — it carries no semantic about what gets drawn — so plugins choose the layer that
     * matches their rendering needs without the axis having to enumerate consumer roles.
     */
    attachAxisOverlay(group: Group, slot: 'low' | 'mid' | 'high'): void;
    inRange(value: number, tolerance?: number): boolean;
    getRangeOverflow(value: number): number;
    /** Pick the scale value at a canvas point (click/contextmenu events). */
    pickValue(point: CanvasPoint): AxisValuePick | undefined;
    pickBand(point: Point): AxisBandDatum | undefined;
    measureBand(value: string): AxisBandMeasurement | undefined;
    getA11YTickData(): AxisA11YTickData[];
    getA11YTickListLabel(): string | undefined;
    /** Defined only on polar axes; cartesian axes leave it undefined. */
    getPolarLayout?(): PolarAxisLayout;
}
