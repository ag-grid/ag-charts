import {
    type OptionsDefs,
    boolean,
    borderOptionsDef,
    crossLineLabelCollisionOptionsDef,
    defined,
    fillOptionsDef,
    fontOptionsDef,
    labelAutoFontSizeOptionsDefs,
    labelFitOptionsDefs,
    number,
    padding,
    positiveNumber,
    rangeLabelPlacementDef,
    string,
    strokeOptionsDef,
} from 'ag-charts-core';
import type {
    AgSeriesAreaBackgroundRegion,
    AgSeriesAreaBackgroundRegionLabel,
    AgSeriesAreaBackgroundRegionRange,
} from 'ag-charts-types';

const backgroundRegionRangeDef: OptionsDefs<AgSeriesAreaBackgroundRegionRange> = {
    axis: string,
    start: defined,
    end: defined,
};

const backgroundRegionLabelDef: OptionsDefs<AgSeriesAreaBackgroundRegionLabel> = {
    ...fontOptionsDef,
    ...fillOptionsDef,
    border: borderOptionsDef,
    cornerRadius: positiveNumber,
    enabled: boolean,
    padding: padding,
    placement: rangeLabelPlacementDef,
    collision: crossLineLabelCollisionOptionsDef,
    rotation: number,
    text: string,
    xOffset: number,
    yOffset: number,
    spacing: number,
    ...labelFitOptionsDefs,
    ...labelAutoFontSizeOptionsDefs,
};

export const backgroundRegionOptionsDef: OptionsDefs<AgSeriesAreaBackgroundRegion> = {
    ...fillOptionsDef,
    ...strokeOptionsDef,
    padding: number,
    xRange: backgroundRegionRangeDef,
    yRange: backgroundRegionRangeDef,
    label: backgroundRegionLabelDef,
};
