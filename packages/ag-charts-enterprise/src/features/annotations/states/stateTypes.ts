import type { BBox, Point } from 'ag-charts-core';

import type {
    AnnotationContext,
    AnnotationLineStyle,
    AnnotationOptionsColorPickerType,
    AnnotationType,
    ValueDataPoint,
} from '../annotationTypes';
import type {
    LinearSettingsDialogLineChangeProps,
    LinearSettingsDialogTextChangeProps,
} from '../settings-dialog/settingsDialog';
import type { CoordinateChangeProps } from '../utils/coordinates';

export type AnnotationStateEvents = InteractionEvents &
    ActionEvents &
    DataEvents &
    ProcessEvents &
    Record<AnnotationType, undefined>;

type InteractionEvents = {
    click: {
        point: ValueDataPoint;
        shiftKey: boolean;
        bbox?: BBox;
        textInputValue?: string;
    };
    dblclick: {
        offset: Point;
    };
    drag: {
        context: AnnotationContext;
        offset: Point;
        point: ValueDataPoint;
        shiftKey: boolean;
        bbox?: BBox;
        textInputValue?: string;
    };
    dragStart: {
        context: AnnotationContext;
        offset: Point;
        point: ValueDataPoint;
        bbox: BBox | undefined;
        textInputValue: string | undefined;
    };
    dragEnd: undefined;
    hover: {
        context: AnnotationContext;
        offset: Point;
        point: ValueDataPoint;
        shiftKey: boolean;
    };
    leave: undefined;
    keyDown: {
        context: AnnotationContext;
        shiftKey: boolean;
    };
    keyUp: {
        context: AnnotationContext;
        shiftKey: boolean;
    };
    textInput: {
        bbox: BBox | undefined;
        context: AnnotationContext;
        key: string;
        shiftKey: boolean;
        textInputValue: string | undefined;
    };
    resize: {
        bbox?: BBox;
        textInputValue?: string;
    };
};

type ActionEvents = {
    create: { points: ValueDataPoint[] };
    copy: undefined;
    cut: undefined;
    paste: undefined;
    translate: { translation: Point };
    translateEnd: undefined;
    color: {
        colorPickerType: AnnotationOptionsColorPickerType;
        colorOpacity: string;
        color: string;
        opacity: number;
        isMultiColor: boolean;
    };
    coordinates: CoordinateChangeProps;
    fontSize: number;
    lineProps: LinearSettingsDialogLineChangeProps;
    lineStyle: AnnotationLineStyle;
    lineText: LinearSettingsDialogTextChangeProps;
    textContent: string;
    toolbarPressSettings: { sourceEvent: Event; textInputValue?: string; bbox?: BBox };
    updateTextInputBBox: BBox | undefined;
};

type DataEvents = {
    cancel: undefined;
    delete: undefined;
    deleteAll: undefined;
    reset: undefined;
    selectLast: undefined;
    selectWithKeyboard: number;
};

type ProcessEvents = {
    render: undefined;
};
