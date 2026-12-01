import {
    type OptionsDefs,
    boolean,
    borderOptionsDef,
    collisionOptionsDef,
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
    undocumentedDefs,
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
    collision: collisionOptionsDef,
    rotation: number,
    text: string,
    xOffset: number,
    yOffset: number,
    ...labelFitOptionsDefs,
    ...labelAutoFontSizeOptionsDefs,
    ...undocumentedDefs({
        spacing: number,
    }),
};

export const backgroundRegionOptionsDef: OptionsDefs<AgSeriesAreaBackgroundRegion> = {
    ...fillOptionsDef,
    ...strokeOptionsDef,
    xRange: backgroundRegionRangeDef,
    yRange: backgroundRegionRangeDef,
    label: backgroundRegionLabelDef,
};
