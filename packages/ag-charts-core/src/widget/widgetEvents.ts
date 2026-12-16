import type { AreExact, DeepReadonly } from '../types/global';
import type { CanvasPoint, ClientPoint, CurrentPoint } from '../types/scene';
import type { CollapseWidgetEvent, ExpandControlledWidgetEvent, ExpandWidgetEvent } from './expandableWidget';

// These types cannot be derived from `WIDGET_META`, because that would cause cyclical-referencing:
type FocusWidgetEventType = 'blur' | 'focus';
type KeyboardWidgetEventType = 'keyup' | 'keydown';
type MouseWidgetEventType =
    'contextmenu' | 'click' | 'dblclick' | 'mousedown' | 'mouseenter' | 'mousemove' | 'mouseleave';
type PointerWidgetEventType = 'pointerdown';
type TouchWidgetEventType = 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel';
type DragWidgetEventType = 'drag-start' | 'drag-move' | 'drag-end';
type WidgetEventType =
    /* Union of all allowed `type` values for widget events: */
    | 'change'
    | 'input'
    | 'wheel'
    | FocusWidgetEventType
    | KeyboardWidgetEventType
    | MouseWidgetEventType
    | PointerWidgetEventType
    | TouchWidgetEventType
    | DragWidgetEventType
    | (CollapseWidgetEvent | ExpandControlledWidgetEvent | ExpandWidgetEvent)['type'];

// Verify that `WIDGET_META` has no missing event-type and no spurious entries
true satisfies AreExact<WidgetEventType, WidgetMetaKeys>;
true satisfies AreExact<FocusWidgetEventType, DerivedKeysForWidgetEvent<FocusWidgetEvent>>;
true satisfies AreExact<KeyboardWidgetEventType, DerivedKeysForWidgetEvent<KeyboardWidgetEvent>>;
true satisfies AreExact<MouseWidgetEventType, DerivedKeysForWidgetEvent<MouseWidgetEvent>>;
true satisfies AreExact<PointerWidgetEventType, DerivedKeysForWidgetEvent<PointerWidgetEvent>>;
true satisfies AreExact<TouchWidgetEventType, DerivedKeysForWidgetEvent<TouchWidgetEvent>>;
true satisfies AreExact<DragWidgetEventType, DerivedKeysForWidgetEvent<DragWidgetEvent>>;

export interface CanvasOrigin {
    toCanvasPoint(event: ClientPoint): CanvasPoint;
}

export interface WidgetTarget {
    getElement(): HTMLElement;
    getCanvasOrigin(): CanvasOrigin | undefined;
}

export type WidgetEvent<T extends WidgetEventType = WidgetEventType> = {
    readonly type: T;
    readonly sourceEvent: Event;
};

export type FocusWidgetEvent<T extends FocusWidgetEventType = FocusWidgetEventType> = {
    readonly type: T;
    readonly sourceEvent: FocusEvent;
};

export type KeyboardWidgetEvent<T extends KeyboardWidgetEventType = KeyboardWidgetEventType> = {
    readonly type: T;
    readonly sourceEvent: KeyboardEvent;
};

export type KeyboardSyntheticWidgetEvent<T extends 'click'> = {
    readonly type: T;
    readonly device: 'keyboard';
    readonly sourceEvent: KeyboardEvent;
};

export type PointerWidgetEvent<T extends PointerWidgetEventType = PointerWidgetEventType> = {
    readonly type: T;
    readonly sourceEvent: PointerEvent;
};

export type TouchWidgetEvent<T extends TouchWidgetEventType = TouchWidgetEventType> = {
    readonly type: T;
    readonly sourceEvent: TouchEvent;
};

export type PointerSyntheticWidgetEvent<T extends 'click' | 'dblclick'> = {
    readonly type: T;
    readonly device: 'touch' | 'mouse' | 'pen';
    readonly offsetX: number;
    readonly offsetY: number;
    readonly clientX: number;
    readonly clientY: number;
    readonly currentX: number;
    readonly currentY: number;
    readonly canvasX: number;
    readonly canvasY: number;
    readonly sourceEvent: PointerEvent;
};

export type MouseWidgetEvent<T extends MouseWidgetEventType = MouseWidgetEventType> = {
    readonly type: T;
    readonly device: 'mouse';
    readonly offsetX: number;
    readonly offsetY: number;
    readonly clientX: number;
    readonly clientY: number;
    readonly currentX: number;
    readonly currentY: number;
    readonly canvasX: number;
    readonly canvasY: number;
    readonly sourceEvent: MouseEvent;
};

export type ClickWidgetEvent =
    MouseWidgetEvent<'click'> | KeyboardSyntheticWidgetEvent<'click'> | PointerSyntheticWidgetEvent<'click'>;
export type DblClickWidgetEvent = MouseWidgetEvent<'dblclick'> | PointerSyntheticWidgetEvent<'dblclick'>;

export type WheelWidgetEvent = {
    readonly type: 'wheel';
    readonly offsetX: number;
    readonly offsetY: number;
    readonly clientX: number;
    readonly clientY: number;
    readonly currentX: number;
    readonly currentY: number;
    readonly canvasX: number;
    readonly canvasY: number;
    readonly deltaX: number;
    readonly deltaY: number;
    readonly sourceEvent: WheelEvent;
};

// `originDelta` is the offset relative to position of the HTML element when the drag initiated.
// This is helpful for elements that move during drag actions, like navigator sliders.
export type DragWidgetEvent<T extends DragWidgetEventType = DragWidgetEventType> = {
    readonly type: T;
    readonly device: 'mouse' | 'touch' | 'pen';
    readonly offsetX: number;
    readonly offsetY: number;
    readonly clientX: number;
    readonly clientY: number;
    readonly currentX: number;
    readonly currentY: number;
    readonly canvasX: number;
    readonly canvasY: number;
    readonly originDeltaX: number;
    readonly originDeltaY: number;
    readonly sourceEvent: PointerEvent;
};

function allocMouseEvent<T extends MouseWidgetEventType>(type: T, sourceEvent: MouseEvent, target: WidgetTarget) {
    const { offsetX, offsetY, clientX, clientY } = sourceEvent;
    const { currentX, currentY } = WidgetEventUtil.calcCurrentXY(target, sourceEvent);
    const { canvasX, canvasY } = WidgetEventUtil.calcCanvasXY(target, sourceEvent);
    return {
        type,
        device: 'mouse' as const,
        offsetX,
        offsetY,
        clientX,
        clientY,
        currentX,
        currentY,
        canvasX,
        canvasY,
        sourceEvent,
    };
}

function allocTouchEvent<T extends TouchWidgetEventType>(type: T, sourceEvent: TouchEvent, _target: WidgetTarget) {
    return { type, sourceEvent };
}

export type WidgetEventMap = DerivedWidgetEvents;
export type WidgetEventMap_HTML = DerivedWidgetEventsWhereIsNative;
export type WidgetEventMap_Internal = DerivedWidgetEventsWhereIsInternal;
export type WidgetSourceEventMap_HTML = DerivedSourceEventsWhereIsNative;

function declareInternalEntry<T extends { type: WidgetEventType }>(): { isInternal: true; typeDerivation: T } {
    // We don't actually need the `isInternal` and `typeDerivation` properties at runtime; these are only used for
    // compile-time meta-programming.
    return undefined as unknown as { isInternal: true; typeDerivation: T };
}

const WIDGET_META = {
    // Event
    change: {
        isNative: true,
        allocator(sourceEvent: Event, _target: WidgetTarget): WidgetEvent<'change'> {
            return { type: 'change', sourceEvent };
        },
    },
    input: {
        isNative: true,
        allocator(sourceEvent: Event, _target: WidgetTarget): WidgetEvent<'input'> {
            return { type: 'input', sourceEvent };
        },
    },

    // FocusEvent
    blur: {
        isNative: true,
        allocator(sourceEvent: FocusEvent, _target: WidgetTarget): FocusWidgetEvent<'blur'> {
            return { type: 'blur', sourceEvent };
        },
    },
    focus: {
        isNative: true,
        allocator(sourceEvent: FocusEvent, _target: WidgetTarget): FocusWidgetEvent<'focus'> {
            return { type: 'focus', sourceEvent };
        },
    },

    // KeyboardEvent
    keydown: {
        isNative: true,
        allocator(sourceEvent: KeyboardEvent): KeyboardWidgetEvent<'keydown'> {
            return { type: 'keydown', sourceEvent };
        },
    },
    keyup: {
        isNative: true,
        allocator(sourceEvent: KeyboardEvent): KeyboardWidgetEvent<'keyup'> {
            return { type: 'keyup', sourceEvent };
        },
    },

    // MouseEvent
    contextmenu: {
        isNative: true,
        allocator(sourceEvent: MouseEvent, target: WidgetTarget): MouseWidgetEvent<'contextmenu'> {
            return allocMouseEvent('contextmenu', sourceEvent, target);
        },
    },
    click: {
        isNative: true,
        allocator(sourceEvent: MouseEvent, target: WidgetTarget): MouseWidgetEvent<'click'> {
            return allocMouseEvent('click', sourceEvent, target);
        },
        sythetics: undefined as ClickWidgetEvent | undefined,
    },
    dblclick: {
        isNative: true,
        allocator(sourceEvent: MouseEvent, target: WidgetTarget): MouseWidgetEvent<'dblclick'> {
            return allocMouseEvent('dblclick', sourceEvent, target);
        },
        sythetics: undefined as DblClickWidgetEvent | undefined,
    },
    mousedown: {
        isNative: true,
        allocator(sourceEvent: MouseEvent, target: WidgetTarget): MouseWidgetEvent<'mousedown'> {
            return allocMouseEvent('mousedown', sourceEvent, target);
        },
    },
    mouseenter: {
        isNative: true,
        allocator(sourceEvent: MouseEvent, target: WidgetTarget): MouseWidgetEvent<'mouseenter'> {
            return allocMouseEvent('mouseenter', sourceEvent, target);
        },
    },
    mousemove: {
        isNative: true,
        allocator(sourceEvent: MouseEvent, target: WidgetTarget): MouseWidgetEvent<'mousemove'> {
            return allocMouseEvent('mousemove', sourceEvent, target);
        },
    },
    mouseleave: {
        isNative: true,
        allocator(sourceEvent: MouseEvent, target: WidgetTarget): MouseWidgetEvent<'mouseleave'> {
            return allocMouseEvent('mouseleave', sourceEvent, target);
        },
    },

    // PointerEvent
    pointerdown: {
        isNative: true,
        allocator(sourceEvent: PointerEvent, _target: WidgetTarget): PointerWidgetEvent<'pointerdown'> {
            return { type: 'pointerdown', sourceEvent };
        },
    },

    // WheelEvent
    wheel: {
        isNative: true,
        allocator(sourceEvent: WheelEvent, target: WidgetTarget): WheelWidgetEvent {
            const { offsetX, offsetY, clientX, clientY } = sourceEvent;
            const { currentX, currentY } = WidgetEventUtil.calcCurrentXY(target, sourceEvent);
            const { canvasX, canvasY } = WidgetEventUtil.calcCanvasXY(target, sourceEvent);

            // Chrome (Windows) reports wheel clicks as deltaMode 0 with deltaY ±100; scale to a single step.
            const factor = sourceEvent.deltaMode === 0 ? 0.01 : 1;
            let deltaX = sourceEvent.deltaX * factor;
            let deltaY = sourceEvent.deltaY * factor;

            // Windows, unlike MacOS, does not fold shift-wheel scrolling into deltaX, so normalise it here.
            const swapXY = Math.abs(sourceEvent.deltaX) === 0 && sourceEvent.shiftKey;
            if (swapXY) {
                [deltaX, deltaY] = [deltaY, deltaX];
            }

            return {
                type: 'wheel',
                offsetX,
                offsetY,
                clientX,
                clientY,
                currentX,
                currentY,
                canvasX,
                canvasY,
                deltaX,
                deltaY,
                sourceEvent,
            };
        },
    },

    // TouchEvent
    touchstart: {
        isNative: true,
        allocator(sourceEvent: TouchEvent, target: WidgetTarget): TouchWidgetEvent<'touchstart'> {
            return allocTouchEvent('touchstart', sourceEvent, target);
        },
    },
    touchmove: {
        isNative: true,
        allocator(sourceEvent: TouchEvent, target: WidgetTarget): TouchWidgetEvent<'touchmove'> {
            return allocTouchEvent('touchmove', sourceEvent, target);
        },
    },
    touchend: {
        isNative: true,
        allocator(sourceEvent: TouchEvent, target: WidgetTarget): TouchWidgetEvent<'touchend'> {
            return allocTouchEvent('touchend', sourceEvent, target);
        },
    },
    touchcancel: {
        isNative: true,
        allocator(sourceEvent: TouchEvent, target: WidgetTarget): TouchWidgetEvent<'touchcancel'> {
            return allocTouchEvent('touchcancel', sourceEvent, target);
        },
    },

    // Internal events (DragWidgetEvent, CollapseWidgetEvent, ExpandWidgetEvent, ExpandControlledWidgetEvent)
    'drag-start': declareInternalEntry<DragWidgetEvent<'drag-start'>>(),
    'drag-move': declareInternalEntry<DragWidgetEvent<'drag-move'>>(),
    'drag-end': declareInternalEntry<DragWidgetEvent<'drag-end'>>(),
    'collapse-widget': declareInternalEntry<CollapseWidgetEvent>(),
    'expand-widget': declareInternalEntry<ExpandWidgetEvent>(),
    'expand-controlled-widget': declareInternalEntry<ExpandControlledWidgetEvent>(),
} as const satisfies {
    readonly [K in string]:
        | {
              readonly isNative: true;
              readonly isInternal?: never;
              readonly allocator:
                  | ((sourceEvent: Event, target: WidgetTarget) => WidgetEvent)
                  | ((sourceEvent: FocusEvent, target: WidgetTarget) => FocusWidgetEvent)
                  | ((sourceEvent: KeyboardEvent, target: WidgetTarget) => KeyboardWidgetEvent)
                  | ((sourceEvent: MouseEvent, target: WidgetTarget) => MouseWidgetEvent)
                  | ((sourceEvent: PointerEvent, target: WidgetTarget) => PointerWidgetEvent)
                  | ((sourceEvent: WheelEvent, target: WidgetTarget) => WheelWidgetEvent)
                  | ((sourceEvent: TouchEvent, target: WidgetTarget) => TouchWidgetEvent);
              readonly sythetics?: { readonly type: K };
          }
        | {
              readonly isNative?: never;
              readonly isInternal: true;
              readonly typeDerivation: object;
          };
};

// Verify that `WIDGET_META[K][allocator]` returns on object that satisfies `{type: K}`
type ExpectedHTMLTypeBranding = { [K in DerivedKeysWhereIsNative]: K };
type ActualHTMLTypeBranding = { [K in DerivedKeysWhereIsNative]: ReturnType<WidgetMeta[K]['allocator']>['type'] };
undefined as unknown as ActualHTMLTypeBranding satisfies ExpectedHTMLTypeBranding;

// Verify that `WIDGET_META[K][typeDerivation]` is an object that satisfies `{type: K}`
type ExpectedInternalTypeBranding = { [K in DerivedKeysWhereIsInternal]: K };
type ActualInternalTypeBranding = { [K in DerivedKeysWhereIsInternal]: WidgetMeta[K]['typeDerivation']['type'] };
undefined as unknown as ActualInternalTypeBranding satisfies ExpectedInternalTypeBranding;

type WidgetMeta = typeof WIDGET_META;
type WidgetMetaKeys = keyof WidgetMeta;

type DerivedKeysWhereIsNative = {
    [K in WidgetMetaKeys]: WidgetMeta[K] extends { readonly isNative: true } ? K : never;
}[WidgetMetaKeys];

type DerivedKeysWhereIsInternal = {
    [K in WidgetMetaKeys]: WidgetMeta[K] extends { readonly isInternal: true } ? K : never;
}[WidgetMetaKeys];

type DerivedSourceEventsWhereIsNative = {
    [K in DerivedKeysWhereIsNative]: Parameters<WidgetMeta[K]['allocator']>[0];
};
type DerivedWidgetEventsWhereIsNative = {
    [K in DerivedKeysWhereIsNative]: WidgetMeta[K] extends { sythetics?: any }
        ? NonNullable<WidgetMeta[K]['sythetics']>
        : ReturnType<WidgetMeta[K]['allocator']>;
};
type DerivedWidgetEventsWhereIsInternal = {
    [K in DerivedKeysWhereIsInternal]: WidgetMeta[K]['typeDerivation'];
};

type DerivedWidgetEvents = DerivedWidgetEventsWhereIsNative & DerivedWidgetEventsWhereIsInternal;

type _DerivedKeysForWidgetEvent_HTML_branch<TWidgetEvent> = {
    [K in DerivedKeysWhereIsNative]: ReturnType<WidgetMeta[K]['allocator']> extends TWidgetEvent
        ? ReturnType<WidgetMeta[K]['allocator']>
        : never;
}[DerivedKeysWhereIsNative]['type'];
type _DerivedKeysForWidgetEvent_Internal_branch<TWidgetEvent> = {
    [K in DerivedKeysWhereIsInternal]: WidgetMeta[K]['typeDerivation'] extends TWidgetEvent
        ? WidgetMeta[K]['typeDerivation']
        : never;
}[DerivedKeysWhereIsInternal]['type'];
type DerivedKeysForWidgetEvent<TWidgetEvent> =
    _DerivedKeysForWidgetEvent_HTML_branch<TWidgetEvent> extends never
        ? _DerivedKeysForWidgetEvent_Internal_branch<TWidgetEvent>
        : _DerivedKeysForWidgetEvent_HTML_branch<TWidgetEvent>;

type DerivedWidgetAddListenerOptionsMap = { [K in DerivedKeysWhereIsNative]: WidgetListenerOptions } & {
    [K in DerivedKeysWhereIsInternal]?: never;
};

export type WidgetListenerOptions = { readonly capture?: boolean };
export type WidgetAddListenerOptions<K extends WidgetMetaKeys> = DerivedWidgetAddListenerOptionsMap[K];

export class WidgetEventUtil {
    static alloc<K extends DerivedKeysWhereIsNative>(
        type: K,
        sourceEvent: DerivedSourceEventsWhereIsNative[K],
        target: WidgetTarget
    ): DerivedWidgetEventsWhereIsNative[K] {
        const unsafeMeta: { allocator(sourceEvent: any, target: WidgetTarget): any } = WIDGET_META[type];
        return unsafeMeta.allocator(sourceEvent, target);
    }

    static isHTMLEvent(type: WidgetMetaKeys): type is WidgetMetaKeys & keyof HTMLElementEventMap {
        const meta: DeepReadonly<{ [K in typeof type]?: { isNative?: boolean; isInternal?: boolean } }> = WIDGET_META;
        return meta[type]?.isNative === true;
    }

    static calcCurrentXY(target: WidgetTarget, event: ClientPoint): CurrentPoint {
        const current = target.getElement();
        const currentRect = current.getBoundingClientRect();
        // Ratio of layout size to post-transform screen size recovers ancestor CSS scale per axis.
        const clientWidth = current.clientWidth;
        const clientHeight = current.clientHeight;
        const scaleX = currentRect.width > 0 && clientWidth > 0 ? clientWidth / currentRect.width : 1;
        const scaleY = currentRect.height > 0 && clientHeight > 0 ? clientHeight / currentRect.height : 1;
        return {
            currentX: (event.clientX - currentRect.x) * scaleX,
            currentY: (event.clientY - currentRect.y) * scaleY,
        };
    }

    static calcCanvasXY(target: WidgetTarget, event: ClientPoint): CanvasPoint {
        return target.getCanvasOrigin()?.toCanvasPoint(event) ?? { canvasX: Number.NaN, canvasY: Number.NaN };
    }
}
