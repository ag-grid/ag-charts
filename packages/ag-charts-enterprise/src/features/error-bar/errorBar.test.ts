import { afterEach, describe, expect, it, vi } from 'vitest';

import {
    type AgBarSeriesItemStylerParams,
    type AgBarSeriesStyle,
    type AgCartesianChartOptions,
    AgCharts,
    type AgErrorBarItemStylerParams,
    type AgErrorBarThemeableOptions,
    type AgLineSeriesOptions,
    type AgScatterSeriesOptions,
    type AgScatterSeriesTooltipRendererParams,
    type Styler,
} from 'ag-charts-community';
import {
    MIN_UNHIGHLIGHT_DELAY,
    type MockErrorBarStyler,
    clickAction,
    compareImageSnapshot,
    computeLegendBBox,
    deproxy,
    expectWarningMessages,
    expectWarningsCalls,
    getCrossLineLabelNode,
    getCursor,
    getSeriesAt,
    getSeriesContextNodeData,
    getSeriesRect,
    hoverAction,
    newFreezableMock,
    setupMockCanvas,
    setupMockConsole,
    waitForChartStability,
} from 'ag-charts-community-test';
import { Transformable, compareZIndex } from 'ag-charts-core';
import type { AgChartInstance, AgCrossLineLabelCollideWithOptions } from 'ag-charts-types';

import {
    getBackgroundRegionBox,
    getBackgroundRegionLabelBox,
    getSeriesPlacedLabels,
} from '../../test/featureAccessors';
import { collectShapes, createEnterpriseChart, drawnLineDashes, prepareEnterpriseTestOptions } from '../../test/utils';

const SERIES_CANADA = {
    data: [
        { month: 'Jan', temperature: 12.5, temperatureLower: 10, temperatureUpper: 15 },
        { month: 'Feb', temperature: 13, temperatureLower: 11.5, temperatureUpper: 15.5 },
        { month: 'Mar', temperature: 15.5, temperatureLower: 13, temperatureUpper: 18 },
        { month: 'Apr', temperature: 18, temperatureLower: 16.5, temperatureUpper: 19.5 },
        { month: 'May', temperature: 21.5, temperatureLower: 19, temperatureUpper: 24 },
        { month: 'Jun', temperature: 24, temperatureLower: 22.5, temperatureUpper: 26 },
        { month: 'Jul', temperature: 26.5, temperatureLower: 24, temperatureUpper: 29 },
        { month: 'Aug', temperature: 25, temperatureLower: 22.5, temperatureUpper: 28 },
        { month: 'Sep', temperature: 23.5, temperatureLower: 21, temperatureUpper: 27 },
        { month: 'Oct', temperature: 20, temperatureLower: 17.5, temperatureUpper: 22.5 },
        { month: 'Nov', temperature: 16.5, temperatureLower: 14, temperatureUpper: 19 },
        { month: 'Dec', temperature: 13, temperatureLower: 11.5, temperatureUpper: 15.5 },
    ],
    xKey: 'month',
    yKey: 'temperature',
    yName: 'Canada',
    errorBar: { yLowerKey: 'temperatureLower', yUpperKey: 'temperatureUpper' },
};

const SERIES_AUSTRALIA = {
    data: [
        { month: 'Jan', temperature: 8, temperatureLower: 6.5, temperatureUpper: 10 },
        { month: 'Feb', temperature: 8.5, temperatureLower: 7, temperatureUpper: 10.5 },
        { month: 'Mar', temperature: 10, temperatureLower: 8.5, temperatureUpper: 12 },
        { month: 'Apr', temperature: 12, temperatureLower: 10.5, temperatureUpper: 13.5 },
        { month: 'May', temperature: 14.5, temperatureLower: 13, temperatureUpper: 16 },
        { month: 'Jun', temperature: 16.5, temperatureLower: 15, temperatureUpper: 18 },
        { month: 'Jul', temperature: 18, temperatureLower: 16.5, temperatureUpper: 19.5 },
        { month: 'Aug', temperature: 17, temperatureLower: 15.5, temperatureUpper: 18.5 },
        { month: 'Sep', temperature: 15.5, temperatureLower: 14, temperatureUpper: 17 },
        { month: 'Oct', temperature: 12.5, temperatureLower: 11, temperatureUpper: 14 },
        { month: 'Nov', temperature: 10, temperatureLower: 8.5, temperatureUpper: 11.5 },
        { month: 'Dec', temperature: 8.5, temperatureLower: 7, temperatureUpper: 10 },
    ],
    xKey: 'month',
    yKey: 'temperature',
    yName: 'Australia',
    visible: true,
    errorBar: { yLowerKey: 'temperatureLower', yUpperKey: 'temperatureUpper' },
};

const EXTENDING_BARS = [
    // Same data as Canada, but with Jan & Jul changed to test errorBar.ts's
    // ability to extend the domain for error values.
    { month: 'Jan', temperature: 12.5, temperatureLower: 2, temperatureUpper: 15 },
    { month: 'Feb', temperature: 13, temperatureLower: 11.5, temperatureUpper: 15.5 },
    { month: 'Mar', temperature: 15.5, temperatureLower: 13, temperatureUpper: 18 },
    { month: 'Apr', temperature: 18, temperatureLower: 16.5, temperatureUpper: 19.5 },
    { month: 'May', temperature: 21.5, temperatureLower: 19, temperatureUpper: 24 },
    { month: 'Jun', temperature: 24, temperatureLower: 22.5, temperatureUpper: 26 },
    { month: 'Jul', temperature: 26.5, temperatureLower: 24, temperatureUpper: 40 },
    { month: 'Aug', temperature: 25, temperatureLower: 22.5, temperatureUpper: 28 },
    { month: 'Sep', temperature: 23.5, temperatureLower: 21, temperatureUpper: 27 },
    { month: 'Oct', temperature: 20, temperatureLower: 17.5, temperatureUpper: 22.5 },
    { month: 'Nov', temperature: 16.5, temperatureLower: 14, temperatureUpper: 19 },
    { month: 'Dec', temperature: 13, temperatureLower: 11.5, temperatureUpper: 15.5 },
];

const FEWER_MONTHS = [
    // Same data as Canada, but with few months for test cap lengthRatio better
    { month: 'Jan', temperature: 12.5, temperatureLower: 10, temperatureUpper: 15 },
    { month: 'Apr', temperature: 18, temperatureLower: 16.5, temperatureUpper: 19.5 },
    { month: 'Jul', temperature: 26.5, temperatureLower: 24, temperatureUpper: 29 },
    { month: 'Oct', temperature: 20, temperatureLower: 17.5, temperatureUpper: 22.5 },
];

const SERIES_ALTERNATE_NAMES = {
    ...SERIES_AUSTRALIA,
    // Same data as Australia, but with alternate names for error bar keys
    data: [
        { month: 'Jan', temperature: 8, lower: 6.5, upper: 10 },
        { month: 'Feb', temperature: 8.5, lower: 7, upper: 10.5 },
        { month: 'Mar', temperature: 10, lower: 8.5, upper: 12 },
        { month: 'Apr', temperature: 12, lower: 10.5, upper: 13.5 },
        { month: 'May', temperature: 14.5, lower: 13, upper: 16 },
        { month: 'Jun', temperature: 16.5, lower: 15, upper: 18 },
        { month: 'Jul', temperature: 18, lower: 16.5, upper: 19.5 },
        { month: 'Aug', temperature: 17, lower: 15.5, upper: 18.5 },
        { month: 'Sep', temperature: 15.5, lower: 14, upper: 17 },
        { month: 'Oct', temperature: 12.5, lower: 11, upper: 14 },
        { month: 'Nov', temperature: 10, lower: 8.5, upper: 11.5 },
        { month: 'Dec', temperature: 8.5, lower: 7, upper: 10 },
    ],
    errorBar: { yLowerKey: 'lower', yUpperKey: 'upper' },
};

const AUSTRALIA_AND_CANADA_DATA = [
    { month: 'Jan', aus: 8, ausLo: 6.5, ausHi: 10, can: 12.5, canLo: 10, canHi: 15 },
    { month: 'Feb', aus: 8.5, ausLo: 7, ausHi: 10.5, can: 13, canLo: 11.5, canHi: 15.5 },
    { month: 'Mar', aus: 10, ausLo: 8.5, ausHi: 12, can: 15.5, canLo: 13, canHi: 18 },
    { month: 'Apr', aus: 12, ausLo: 10.5, ausHi: 13.5, can: 18, canLo: 16.5, canHi: 19.5 },
    { month: 'May', aus: 14.5, ausLo: 13, ausHi: 16, can: 21.5, canLo: 19, canHi: 24 },
    { month: 'Jun', aus: 16.5, ausLo: 15, ausHi: 18, can: 24, canLo: 22.5, canHi: 26 },
    { month: 'Jul', aus: 18, ausLo: 16.5, ausHi: 19.5, can: 26.5, canLo: 24, canHi: 29 },
    { month: 'Aug', aus: 17, ausLo: 15.5, ausHi: 18.5, can: 25, canLo: 22.5, canHi: 28 },
    { month: 'Sep', aus: 15.5, ausLo: 14, ausHi: 17, can: 23.5, canLo: 21, canHi: 27 },
    { month: 'Oct', aus: 12.5, ausLo: 11, ausHi: 14, can: 20, canLo: 17.5, canHi: 22.5 },
    { month: 'Nov', aus: 10, ausLo: 8.5, ausHi: 11.5, can: 16.5, canLo: 14, canHi: 19 },
    { month: 'Dec', aus: 8.5, ausLo: 7, ausHi: 10, can: 13, canLo: 11.5, canHi: 15.5 },
];

const SERIES_BOYLESLAW: AgScatterSeriesOptions = {
    type: 'scatter',
    data: [
        { volume: 0.5, volumeLower: 0.45, volumeUpper: 0.55, pressure: 9.5, pressureLower: 10.3, pressureUpper: 8.7 },
        { volume: 1, volumeLower: 0.9, volumeUpper: 1.1, pressure: 8.1, pressureLower: 8.9, pressureUpper: 7.4 },
        { volume: 1.5, volumeLower: 1.35, volumeUpper: 1.65, pressure: 6.8, pressureLower: 7.5, pressureUpper: 6.2 },
        { volume: 2, volumeLower: 1.8, volumeUpper: 2.2, pressure: 5.5, pressureLower: 5.9, pressureUpper: 5 },
        { volume: 2.5, volumeLower: 2.25, volumeUpper: 2.75, pressure: 4.2, pressureLower: 4.7, pressureUpper: 3.8 },
        { volume: 3, volumeLower: 2.7, volumeUpper: 3.3, pressure: 3.1, pressureLower: 3.5, pressureUpper: 2.8 },
        { volume: 3.5, volumeLower: 3.15, volumeUpper: 3.85, pressure: 2, pressureLower: 2.3, pressureUpper: 1.8 },
        { volume: 4, volumeLower: 3.6, volumeUpper: 4.4, pressure: 1.2, pressureLower: 1.4, pressureUpper: 1.1 },
    ],
    xKey: 'volume',
    yKey: 'pressure',
    errorBar: {
        xLowerKey: 'volumeLower',
        xUpperKey: 'volumeUpper',
        yLowerKey: 'pressureLower',
        yUpperKey: 'pressureUpper',
    },
};

/** The parts of a bar or line datum the error bar label placement tests read. */
interface WhiskerNodeDatum {
    x: number;
    y: number;
    width: number;
    height: number;
    midPoint: { x: number; y: number };
    label: { x: number; y: number; placement?: string };
    overlayBounds: { x: number; y: number; width: number; height: number };
    overlayBoxes: { width: number }[];
    yBar: { lowerPoint: { y: number }; upperPoint: { y: number } };
}

describe('ErrorBars', () => {
    setupMockConsole();

    let chart: AgChartInstance;
    const ctx = setupMockCanvas();

    afterEach(() => {
        chart.destroy();
    });

    const compare = async () => {
        await compareImageSnapshot(chart, ctx);
    };

    const getItemCoords = (itemIndex: number): { x: number; y: number } => {
        const item = getSeriesContextNodeData(chart).nodeData[itemIndex];
        const { canvasX: x, canvasY: y } = getSeriesAt(chart).toCanvasFromMidPoint(item);
        return { x, y };
    };

    it('should render 1 line series as expected', async () => {
        chart = await createEnterpriseChart({ series: [{ ...SERIES_CANADA, type: 'line' }] });
        await compare();
    });

    it('renders bigint error values on a number axis without error (AG-16608)', async () => {
        // The error-bar domain may hold exact bigint endpoints, which Math.min/Math.max cannot consume.
        const base = 9_007_199_254_740_993n; // beyond MAX_SAFE_INTEGER
        chart = await createEnterpriseChart({
            data: [
                { x: 0, y: base + 2n, lo: base, hi: base + 4n },
                { x: 1, y: base + 6n, lo: base + 4n, hi: base + 8n },
            ],
            series: [{ type: 'bar', xKey: 'x', yKey: 'y', errorBar: { yLowerKey: 'lo', yUpperKey: 'hi' } }],
            axes: {
                x: { type: 'number', position: 'bottom' },
                y: { type: 'number', position: 'left' },
            },
        });
    });

    it('should render 1 bar series as expected', async () => {
        chart = await createEnterpriseChart({ series: [{ ...SERIES_CANADA, type: 'bar' }] });
        await compare();
    });

    it('should render 2 line series as expected', async () => {
        chart = await createEnterpriseChart({
            series: [
                { ...SERIES_CANADA, type: 'line' },
                { ...SERIES_AUSTRALIA, type: 'line' },
            ],
        });
        await compare();
    });

    it('should render 2 bar series as expected', async () => {
        chart = await createEnterpriseChart({
            series: [
                { ...SERIES_CANADA, type: 'bar' },
                { ...SERIES_AUSTRALIA, type: 'bar' },
            ],
        });
        await compare();
    });

    it('should render 2 bar series with alternate key names as expected', async () => {
        chart = await createEnterpriseChart({
            series: [
                { ...SERIES_CANADA, type: 'bar' },
                { ...SERIES_ALTERNATE_NAMES, type: 'bar' },
            ],
        });
        await compare();
    });

    it('should render vertical grouped bar series as expected', async () => {
        chart = await createEnterpriseChart({
            data: AUSTRALIA_AND_CANADA_DATA,
            series: [
                {
                    type: 'bar',
                    stackGroup: 'myGroup',
                    xKey: 'month',
                    yKey: 'can',
                    yName: 'Canada',
                    errorBar: { yLowerKey: 'canLo', yUpperKey: 'canHi' },
                },
                {
                    type: 'bar',
                    stackGroup: 'myGroup',
                    xKey: 'month',
                    yKey: 'aus',
                    yName: 'Australia',
                    errorBar: { yLowerKey: 'ausLo', yUpperKey: 'ausHi' },
                },
            ],
        });
        await compare();
    });

    it('should render horizontal grouped bar series as expected', async () => {
        chart = await createEnterpriseChart({
            data: AUSTRALIA_AND_CANADA_DATA,
            series: [
                {
                    type: 'bar',
                    stackGroup: 'myGroup',
                    xKey: 'month',
                    yKey: 'can',
                    yName: 'Canada',
                    direction: 'horizontal',
                    errorBar: { yLowerKey: 'canLo', yUpperKey: 'canHi' },
                },
                {
                    type: 'bar',
                    stackGroup: 'myGroup',
                    xKey: 'month',
                    yKey: 'aus',
                    yName: 'Australia',
                    direction: 'horizontal',
                    errorBar: { yLowerKey: 'ausLo', yUpperKey: 'ausHi' },
                },
            ],
        });
        await compare();
    });

    it('should render horizontal bar series as expected', async () => {
        chart = await createEnterpriseChart({
            series: [
                { ...SERIES_CANADA, type: 'bar', direction: 'horizontal' },
                { ...SERIES_AUSTRALIA, type: 'bar', direction: 'horizontal' },
            ],
        });
        await compare();
    });

    it('should render both errorbars on scatter series as expected', async () => {
        chart = await createEnterpriseChart({ series: [SERIES_BOYLESLAW] });
        await compare();
    });

    it('should render both errorbars on continuous line series as expected', async () => {
        chart = await createEnterpriseChart({
            series: [{ ...SERIES_BOYLESLAW, type: 'line' }],
            axes: {
                y: { type: 'number', position: 'left' },
                x: { type: 'number', position: 'bottom' },
            },
        });
        await compare();
    });

    it('should extend Y axis on line series as expected', async () => {
        chart = await createEnterpriseChart({
            series: [{ ...SERIES_CANADA, type: 'line', data: EXTENDING_BARS }],
        });
        await compare();
    });

    it('should extend Y axis on vertical bar series as expected', async () => {
        chart = await createEnterpriseChart({
            series: [{ ...SERIES_CANADA, type: 'bar', data: EXTENDING_BARS }],
        });
        await compare();
    });

    it('should extend X axis on horizontal bar series as expected', async () => {
        chart = await createEnterpriseChart({
            series: [{ ...SERIES_CANADA, type: 'bar', direction: 'horizontal', data: EXTENDING_BARS }],
        });
        await compare();
    });

    it('should apply stroke styling to whiskers and cap as expected', async () => {
        chart = await createEnterpriseChart({
            series: [
                {
                    ...SERIES_CANADA,
                    type: 'bar',
                    data: FEWER_MONTHS,
                    errorBar: {
                        ...SERIES_CANADA.errorBar,
                        stroke: 'rgb(0,0,255)',
                        strokeWidth: 10,
                        strokeOpacity: 0.5,
                    },
                },
            ],
        });
        await compare();
    });

    it('should apply line dash styling to whiskers and cap as expected', async () => {
        chart = await createEnterpriseChart({
            series: [
                {
                    ...SERIES_CANADA,
                    type: 'bar',
                    data: FEWER_MONTHS,
                    errorBar: {
                        ...SERIES_CANADA.errorBar,
                        lineDash: [5],
                        lineDashOffset: 2,
                    },
                },
            ],
        });
        await compare();
    });

    it('should override cap styling as expected', async () => {
        chart = await createEnterpriseChart({
            series: [
                {
                    ...SERIES_CANADA,
                    type: 'bar',
                    data: FEWER_MONTHS,
                    errorBar: {
                        ...SERIES_CANADA.errorBar,
                        visible: false,
                        stroke: 'rgb(0,0,255)',
                        strokeWidth: 10,
                        strokeOpacity: 0.25,
                        cap: {
                            visible: true,
                            stroke: 'rgb(0,255,0)',
                            strokeWidth: 20,
                            strokeOpacity: 0.75,
                        },
                    },
                },
            ],
        });
        await compare();
    });

    it('should default to marker size for cap length on line series', async () => {
        chart = await createEnterpriseChart({
            series: [
                {
                    ...SERIES_CANADA,
                    type: 'line',
                    marker: { size: 55 },
                    errorBar: { ...SERIES_CANADA.errorBar, cap: { strokeWidth: 4 } },
                },
            ],
        });
        await compare();
    });

    it('should default to marker size for cap length on scatter series', async () => {
        chart = await createEnterpriseChart({
            series: [
                {
                    ...SERIES_BOYLESLAW,
                    size: 55,
                    errorBar: { ...SERIES_BOYLESLAW.errorBar, cap: { strokeWidth: 4 } },
                },
            ],
        });
        await compare();
    });

    it('should default to half lengthRatio for cap length on bar series', async () => {
        chart = await createEnterpriseChart({
            series: [
                {
                    ...SERIES_CANADA,
                    type: 'bar',
                    direction: 'vertical',
                    errorBar: { ...SERIES_CANADA.errorBar, cap: { strokeWidth: 4 } },
                },
            ],
        });
        await compare();
    });

    it('should use marker size for lengthRatio on line series', async () => {
        chart = await createEnterpriseChart({
            series: [
                {
                    ...SERIES_CANADA,
                    type: 'line',
                    data: FEWER_MONTHS,
                    marker: { size: 55 },
                    errorBar: { ...SERIES_CANADA.errorBar, cap: { strokeWidth: 4, lengthRatio: 0.25 } },
                },
            ],
        });
        await compare();
    });

    it('should use marker size for lengthRatio on scatter series', async () => {
        chart = await createEnterpriseChart({
            series: [
                {
                    ...SERIES_BOYLESLAW,
                    size: 55,
                    errorBar: { ...SERIES_BOYLESLAW.errorBar, cap: { strokeWidth: 4, lengthRatio: 0.25 } },
                },
            ],
        });
        await compare();
    });

    it('should use bar width for lengthRatio on vertical bar series', async () => {
        chart = await createEnterpriseChart({
            series: [
                {
                    ...SERIES_CANADA,
                    type: 'bar',
                    direction: 'vertical',
                    data: FEWER_MONTHS,
                    errorBar: { ...SERIES_CANADA.errorBar, cap: { strokeWidth: 4, lengthRatio: 1 } },
                },
            ],
        });
        await compare();
    });

    it('should use bar height for lengthRatio on horizontal bar series', async () => {
        chart = await createEnterpriseChart({
            series: [
                {
                    ...SERIES_CANADA,
                    type: 'bar',
                    direction: 'horizontal',
                    data: FEWER_MONTHS,
                    errorBar: { ...SERIES_CANADA.errorBar, cap: { strokeWidth: 4, lengthRatio: 1 } },
                },
            ],
        });
        await compare();
    });

    it('should use absolute cap.length on line series', async () => {
        chart = await createEnterpriseChart({
            series: [
                {
                    ...SERIES_CANADA,
                    type: 'line',
                    errorBar: { ...SERIES_CANADA.errorBar, cap: { strokeWidth: 4, length: 75 } },
                },
            ],
        });
        await compare();
    });

    it('should use absolute cap.length on bar series', async () => {
        chart = await createEnterpriseChart({
            series: [
                {
                    ...SERIES_CANADA,
                    type: 'bar',
                    errorBar: { ...SERIES_CANADA.errorBar, cap: { strokeWidth: 4, length: 30 } },
                },
            ],
        });
        await compare();
    });

    it('should use absolute cap.length on scatter series', async () => {
        chart = await createEnterpriseChart({
            series: [
                {
                    ...SERIES_BOYLESLAW,
                    errorBar: { ...SERIES_BOYLESLAW.errorBar, cap: { strokeWidth: 4, length: 75 } },
                },
            ],
        });
        await compare();
    });

    it('should limit cap.length to bar width', async () => {
        chart = await createEnterpriseChart({
            series: [
                {
                    ...SERIES_CANADA,
                    type: 'bar',
                    errorBar: { ...SERIES_CANADA.errorBar, cap: { strokeWidth: 4, length: 100 } },
                },
            ],
        });
        await compare();
    });

    it('should favour cap length over cap ratio', async () => {
        chart = await createEnterpriseChart({
            series: [
                {
                    ...SERIES_BOYLESLAW,
                    type: 'scatter',
                    errorBar: {
                        ...SERIES_BOYLESLAW.errorBar,
                        cap: {
                            strokeWidth: 4,
                            length: 45,
                            lengthRatio: 1,
                        },
                    },
                },
            ],
        });
        await compare();
    });

    it('should use marker strokeWidth for cap lengthRatio', async () => {
        chart = await createEnterpriseChart({
            series: [
                {
                    ...SERIES_BOYLESLAW,
                    size: 80,
                    strokeWidth: 60,
                    data: [
                        {
                            volume: 2,
                            volumeLower: 1,
                            volumeUpper: 3,
                            pressure: 2,
                            pressureLower: 1,
                            pressureUpper: 3,
                        },
                    ],
                },
            ],
        });
        await compare();
    });

    it('should render caps over highlight', async () => {
        chart = await createEnterpriseChart({
            series: [
                {
                    ...SERIES_CANADA,
                    type: 'bar',
                    data: FEWER_MONTHS,
                    errorBar: { ...SERIES_CANADA.errorBar, strokeWidth: 10, cap: { lengthRatio: 1 } },
                },
            ],
        });

        const { x, y } = getItemCoords(2);
        await hoverAction(x, y)(chart);
        await compare();
    });

    it('should dim opacity on highlight', async () => {
        chart = await createEnterpriseChart({
            highlight: {
                mode: 'single',
                drawingMode: 'cutout',
            },
            tooltip: { mode: 'shared' },
            series: [
                { type: 'line', ...SERIES_CANADA },
                { type: 'line', ...SERIES_AUSTRALIA, highlight: { unhighlightedSeries: { opacity: 0.3 } } },
            ],
        });

        // Highlight Canada (Australia should be dimmed)
        const { x, y } = getItemCoords(2);
        await hoverAction(x, y)(chart);
        await compare();

        // Unhighlight Canada (Australia opacity to should be restored)
        await hoverAction(0, 0)(chart);
        await waitForChartStability(chart, MIN_UNHIGHLIGHT_DELAY);
        await compare();
    });

    it('should render default tooltips', async () => {
        chart = await createEnterpriseChart({ series: [SERIES_BOYLESLAW] });

        const { x, y } = getItemCoords(4);
        await hoverAction(x, y)(chart);
        await waitForChartStability(chart);

        expect(document.querySelectorAll('.ag-charts-tooltip')).toMatchSnapshot();
    });

    it('AG-10525 should render tooltips with no errorbars', async () => {
        const { data, xKey, yKey } = SERIES_AUSTRALIA;
        chart = await createEnterpriseChart({ data, series: [{ type: 'line', xKey, yKey }] });

        const { x, y } = getItemCoords(4);
        await hoverAction(x, y)(chart);
        await waitForChartStability(chart);

        expect(document.querySelectorAll('.ag-charts-tooltip')).toMatchSnapshot();
    });

    it('should provide tooltip params', async () => {
        const expectedParams = {
            xLowerKey: 'volumeLower',
            xUpperKey: 'volumeUpper',
            xLowerName: 'volume lower name',
            xUpperName: 'volume upper name',
            yLowerKey: 'pressureLower',
            yUpperKey: 'pressureUpper',
            yLowerName: 'pressure lower name',
            yUpperName: 'PRESSURE UPPER NAME',
        };
        let actualParams: any = undefined;
        function renderer(params: AgScatterSeriesTooltipRendererParams) {
            actualParams = params;
            return '';
        }

        chart = await createEnterpriseChart({
            series: [{ ...SERIES_BOYLESLAW, errorBar: { ...expectedParams }, tooltip: { renderer } }],
        });

        const { x, y } = getItemCoords(4);
        await hoverAction(x, y)(chart);
        await waitForChartStability(chart);

        expect(actualParams['xLowerName']).toBe(expectedParams.xLowerName);
        expect(actualParams['xUpperName']).toBe(expectedParams.xUpperName);
        expect(actualParams['xLowerKey']).toBe(expectedParams.xLowerKey);
        expect(actualParams['xUpperKey']).toBe(expectedParams.xUpperKey);
        expect(actualParams['yLowerName']).toBe(expectedParams.yLowerName);
        expect(actualParams['yUpperName']).toBe(expectedParams.yUpperName);
        expect(actualParams['yLowerKey']).toBe(expectedParams.yLowerKey);
        expect(actualParams['yUpperKey']).toBe(expectedParams.yUpperKey);
    });

    it('should provide keys as default names in tooltip params', async () => {
        const expectedParams = {
            xLowerKey: 'volumeLower',
            xUpperKey: 'volumeUpper',
            yLowerKey: 'pressureLower',
            yUpperKey: 'pressureUpper',
        };
        let actualParams: any = undefined;
        function renderer(params: AgScatterSeriesTooltipRendererParams) {
            actualParams = params;
            return '';
        }

        chart = await createEnterpriseChart({
            series: [{ ...SERIES_BOYLESLAW, errorBar: { ...expectedParams }, tooltip: { renderer } }],
        });

        const { x, y } = getItemCoords(4);
        await hoverAction(x, y)(chart);
        await waitForChartStability(chart);

        expect(actualParams['xLowerName']).toBe(expectedParams.xLowerKey);
        expect(actualParams['xUpperName']).toBe(expectedParams.xUpperKey);
        expect(actualParams['yLowerName']).toBe(expectedParams.yLowerKey);
        expect(actualParams['yUpperName']).toBe(expectedParams.yUpperKey);
    });

    it('should toggle visibility as expected', async () => {
        chart = await createEnterpriseChart({
            series: [
                { ...SERIES_CANADA, type: 'line' },
                { ...SERIES_AUSTRALIA, type: 'line' },
            ],
        });

        const { x = 0, y = 0, width = 0 } = computeLegendBBox(deproxy(chart));

        // Hide Canada
        await clickAction(x, y)(chart);
        await compare();

        // Show Canada
        await clickAction(x, y)(chart);
        await compare();

        // Hide Australia
        await clickAction(x + width - 1, y)(chart);
        await compare();
    });

    it('should apply itemStyler as expected', async () => {
        const itemStyler: Styler<AgErrorBarItemStylerParams<any>, AgErrorBarThemeableOptions> = (params) => {
            let stroke, cap;
            switch (params.datum[params.xKey]) {
                case 'Jan':
                    cap = { length: 40, strokeWidth: 10 };
                    break;
                case 'Feb':
                    cap = { lengthRatio: 0.5, strokeWidth: 10 };
                    break;
                case 'Mar':
                    cap = { strokeWidth: 10 };
                    break;
                case 'Apr':
                case 'May':
                case 'Jun':
                    stroke = 'blue';
                    cap = { strokeWidth: 10 };
                    break;
                case 'Jul':
                case 'Aug':
                case 'Sep':
                    stroke = 'green';
                    break;
                case 'Oct':
                    stroke = 'gold';
                    break;
                case 'Nov':
                    stroke = 'gold';
                    cap = { length: 50 };
                    break;
                case 'Dec':
                    stroke = 'gold';
                    cap = { lengthRatio: 0.5 };
                    break;
            }
            return { stroke, cap };
        };
        chart = await createEnterpriseChart({
            series: [
                {
                    ...SERIES_CANADA,
                    type: 'line',
                    marker: { size: 25 },
                    errorBar: {
                        ...SERIES_CANADA.errorBar,
                        strokeWidth: 3,
                        itemStyler,
                    },
                },
            ],
        });
        await compare();
    });

    it('should set itemStyler highlightState param as expected', async () => {
        const result: string[] = [];
        chart = await createEnterpriseChart({
            series: [
                {
                    ...SERIES_CANADA,
                    type: 'line',
                    errorBar: {
                        ...SERIES_CANADA.errorBar,
                        itemStyler: (param: AgErrorBarItemStylerParams<any>) => {
                            result.push(param.highlightState ?? 'none');
                            return {};
                        },
                    },
                },
            ],
        });

        // Check itemStyler initialisation
        const allNone = [
            'none',
            'none',
            'none',
            'none',
            'none',
            'none',
            'none',
            'none',
            'none',
            'none',
            'none',
            'none',
        ];
        expect(result).toStrictEqual(allNone);
        result.length = 0;

        // Hover over an error bar
        const { x, y } = getItemCoords(4);
        await hoverAction(x, y - 20)(chart);
        await waitForChartStability(chart);
        expect(result).toStrictEqual(['highlighted-item']);
        result.length = 0;

        // Hover over nothing
        await hoverAction(0, 0)(chart);
        await waitForChartStability(chart, MIN_UNHIGHLIGHT_DELAY);
        expect(result).toStrictEqual(['unhighlighted-item']);
    });

    it('resolves a stock dash name that the itemStyler returns while highlighted', async () => {
        chart = await createEnterpriseChart({
            series: [
                {
                    ...SERIES_CANADA,
                    type: 'line',
                    errorBar: {
                        ...SERIES_CANADA.errorBar,
                        itemStyler: (param: AgErrorBarItemStylerParams<any>) => ({
                            strokeWidth: 2,
                            lineDash: param.highlightState === 'highlighted-item' ? 'dash' : 'dot',
                        }),
                    },
                },
            ],
        });
        const drawnDashes = () => {
            const { unresolved, drawn } = drawnLineDashes(collectShapes(getSeriesAt(chart).annotationGroup));
            expect(unresolved).toEqual([]);
            return drawn;
        };
        expect(drawnDashes()).toEqual(new Set(['2,3']));

        const { x, y } = getItemCoords(4);
        await hoverAction(x, y - 20)(chart);
        await waitForChartStability(chart);
        // `dot` is `[1, 1.5]` and `dash` is `[3, 2]`, in multiples of the 2px stroke.
        expect(drawnDashes()).toEqual(new Set(['2,3', '6,4']));
        await compare();
    });

    it('keeps a configured cap option below the stroke that the itemStyler returns', async () => {
        chart = await createEnterpriseChart({
            data: [
                { x: 'a', y: 5, lo: 3, hi: 7 },
                { x: 'b', y: 6, lo: 4, hi: 8 },
            ],
            series: [
                {
                    type: 'bar',
                    xKey: 'x',
                    yKey: 'y',
                    errorBar: {
                        yLowerKey: 'lo',
                        yUpperKey: 'hi',
                        cap: { stroke: 'blue' },
                        itemStyler: () => ({ stroke: 'red', cap: { length: 20 } }),
                    },
                },
            ],
        });
        const strokes = collectShapes(getSeriesAt(chart).annotationGroup).map((shape) => shape.stroke);
        expect(new Set(strokes)).toEqual(new Set(['red']));
    });

    it('AG-14263 should set itemStyler seriesId', async () => {
        type TDatum = { x: string; y: number; yLower: number; yUpper: number };
        const barSeriesItemStyler = vi.fn((_p: AgBarSeriesItemStylerParams<TDatum>): AgBarSeriesStyle => {
            return {};
        });
        const errorBarItemStyler = vi.fn((_p: AgErrorBarItemStylerParams<TDatum>): AgErrorBarThemeableOptions => {
            return {};
        });
        const opts: AgCartesianChartOptions<TDatum> = {
            data: [
                { x: 'Jan', y: 2.5, yLower: 1.5, yUpper: 3.5 },
                { x: 'Feb', y: 3, yLower: 2.3, yUpper: 3.7 },
                { x: 'Mar', y: 2.8, yLower: 2.1, yUpper: 3.5 },
            ],
            series: [
                {
                    type: 'bar',
                    xKey: 'x',
                    yKey: 'y',
                    itemStyler: barSeriesItemStyler,
                    errorBar: {
                        itemStyler: errorBarItemStyler,
                        yLowerKey: 'yLower',
                        yUpperKey: 'yUpper',
                    },
                },
            ],
        };
        chart = await createEnterpriseChart(opts);

        expect(errorBarItemStyler).toHaveBeenCalledTimes(3);
        expect(errorBarItemStyler.mock.calls[0][0]).toMatchObject({ seriesId: 'BarSeries-1' });
        expect(errorBarItemStyler.mock.calls[1][0]).toMatchObject({ seriesId: 'BarSeries-1' });
        expect(errorBarItemStyler.mock.calls[2][0]).toMatchObject({ seriesId: 'BarSeries-1' });

        expect(barSeriesItemStyler).toHaveBeenCalledTimes(3);
        expect(barSeriesItemStyler.mock.calls[0][0]).toMatchObject({ seriesId: 'BarSeries-1' });
        expect(barSeriesItemStyler.mock.calls[2][0]).toMatchObject({ seriesId: 'BarSeries-1' });
        expect(barSeriesItemStyler.mock.calls[1][0]).toMatchObject({ seriesId: 'BarSeries-1' });
    });

    it('should use correct cursor', async () => {
        chart = await createEnterpriseChart({
            tooltip: { range: 2 },
            series: [{ ...SERIES_BOYLESLAW, cursor: 'grab' }],
        });

        const { x, y } = getItemCoords(4);

        // Hover over an error bar
        await hoverAction(x, y - 20)(chart);
        await waitForChartStability(chart);
        expect(getCursor(chart)).toBe('grab');

        // Hover over nothing
        await hoverAction(x, y - 100)(chart);
        await waitForChartStability(chart, MIN_UNHIGHLIGHT_DELAY);
        expect(getCursor(chart)).toBe('default');
    });

    it('AG-16943 should remove error bars when errorBar config is omitted on update', async () => {
        const options: AgCartesianChartOptions = {
            series: [{ ...SERIES_BOYLESLAW }],
        };
        chart = await createEnterpriseChart(options);
        await compare();

        // Update without errorBar config
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { errorBar, ...seriesWithoutErrorBar } = SERIES_BOYLESLAW;
        const proxy = AgCharts.getInstance(document.body)!;
        await proxy.update(prepareEnterpriseTestOptions({ series: [seriesWithoutErrorBar] }));
        await waitForChartStability(chart);
        await compare();
    });

    it('AG-16943 should hide error bars when series visible is set to false via update', async () => {
        const options: AgCartesianChartOptions = {
            series: [
                { ...SERIES_CANADA, type: 'line' },
                { ...SERIES_AUSTRALIA, type: 'line' },
            ],
        };
        chart = await createEnterpriseChart(options);
        await compare();

        // Hide first series via update — second series (with error bars) should remain
        const proxy = AgCharts.getInstance(document.body)!;
        await proxy.update(
            prepareEnterpriseTestOptions({
                series: [
                    { ...SERIES_CANADA, type: 'line', visible: false },
                    { ...SERIES_AUSTRALIA, type: 'line' },
                ],
            })
        );
        await waitForChartStability(chart);
        await compare();
    });

    describe('context', () => {
        type TDatum = Readonly<{ quarter: string; sales: number; salesLower: number; salesUpper: number }>;
        type TContext = object;
        type TMock = MockErrorBarStyler<TDatum, TContext>;
        let options: AgCartesianChartOptions<TDatum, TContext>;
        let seriesContext: object;
        const itemStyler = newFreezableMock<TDatum, TContext, TMock>();

        beforeEach(async () => {
            seriesContext = {};
            itemStyler.mock.mockClear();
            options = {
                title: { text: 'Quarterly Car Sales (USD)' },
                data: [
                    { quarter: 'q1', sales: 120000, salesLower: 115000, salesUpper: 125000 },
                    { quarter: 'q2', sales: 150000, salesLower: 145000, salesUpper: 155000 },
                    { quarter: 'q3', sales: 170000, salesLower: 165000, salesUpper: 175000 },
                    { quarter: 'q4', sales: 160000, salesLower: 155000, salesUpper: 165000 },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'quarter',
                        yKey: 'sales',
                        errorBar: {
                            yLowerKey: 'salesLower',
                            yUpperKey: 'salesUpper',
                            itemStyler: itemStyler.frozen,
                        },
                        context: seriesContext,
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
        });

        it('itemStyler', () => {
            expect(Object.isFrozen(seriesContext)).toBe(false);
            itemStyler.expect().toHaveBeenCalledTimes(4).withContext(seriesContext);
        });
    });

    describe('labels', () => {
        const SPACING = 4;
        const MIXED_SIGN_DATA = [
            { q: 'Q1', a: 20, aLo: 16, aHi: 24, b: 14, bLo: 11, bHi: 17 },
            { q: 'Q2', a: -12, aLo: -15, aHi: -9, b: -8, bLo: -10, bHi: -6 },
            { q: 'Q3', a: 26, aLo: 21, aHi: 31, b: 18, bLo: 15, bHi: 21 },
            { q: 'Q4', a: -18, aLo: -22, aHi: -14, b: -11, bLo: -14, bHi: -8 },
        ];
        const barSeries = (yKey: 'a' | 'b', placement: 'outside-end' | 'inside-end', direction?: 'horizontal') => ({
            type: 'bar' as const,
            xKey: 'q',
            yKey,
            direction,
            label: { placement, spacing: SPACING },
            errorBar: { yLowerKey: `${yKey}Lo`, yUpperKey: `${yKey}Hi` },
        });

        const nodeDataOf = (seriesIndex: number) =>
            getSeriesContextNodeData<WhiskerNodeDatum>(chart, seriesIndex).nodeData;
        const placedLabelsOf = (seriesIndex: number) => getSeriesPlacedLabels<WhiskerNodeDatum>(chart, seriesIndex);

        // The anchor sits `spacing` past the drawn whisker span along the value axis, on the side `inside` names.
        const expectAnchoredPastWhisker = (seriesIndex: number, inside: boolean, horizontal: boolean) => {
            const nodes = nodeDataOf(seriesIndex);
            expect(nodes.length).toBe(MIXED_SIGN_DATA.length);
            for (const node of nodes) {
                const axis = horizontal ? 'x' : 'y';
                const whiskerMin = node.overlayBounds[axis];
                const whiskerMax = whiskerMin + node.overlayBounds[horizontal ? 'width' : 'height'];
                const anchor = node.label[axis];
                const gap = anchor < whiskerMin ? whiskerMin - anchor : anchor - whiskerMax;
                expect(gap).toBeCloseTo(SPACING);

                const rectMin = horizontal ? node.x : node.y;
                const rectMax = rectMin + (horizontal ? node.width : node.height);
                expect(anchor > rectMin && anchor < rectMax).toBe(inside);
            }
        };

        it('anchors outside-end and inside-end bar labels past the whisker caps', async () => {
            chart = await createEnterpriseChart({
                data: MIXED_SIGN_DATA,
                series: [barSeries('a', 'outside-end'), barSeries('b', 'inside-end')],
            });
            expectAnchoredPastWhisker(0, false, false);
            expectAnchoredPastWhisker(1, true, false);
            await compare();
        });

        it('anchors horizontal bar labels past the whiskers on a reversed value axis', async () => {
            chart = await createEnterpriseChart({
                data: MIXED_SIGN_DATA,
                series: [barSeries('a', 'outside-end', 'horizontal'), barSeries('b', 'inside-end', 'horizontal')],
                axes: {
                    x: { type: 'number', position: 'bottom', reverse: true },
                    y: { type: 'category', position: 'left' },
                },
            });
            expectAnchoredPastWhisker(0, false, true);
            expectAnchoredPastWhisker(1, true, true);
            await compare();
        });

        it.each([-3, 0.15])(
            'keeps an inside-end label on its bar when the inner whisker leaves no room (lo: %s)',
            async (lo) => {
                chart = await createEnterpriseChart({
                    data: [
                        { q: 'Q1', v: 2, lo, hi: 7 },
                        { q: 'Q2', v: 20, lo: 18, hi: 22 },
                    ],
                    series: [
                        {
                            type: 'bar',
                            xKey: 'q',
                            yKey: 'v',
                            label: { placement: 'inside-end', spacing: SPACING },
                            errorBar: { yLowerKey: 'lo', yUpperKey: 'hi' },
                        },
                    ],
                });
                const [node] = nodeDataOf(0);
                expect(node.label.y).toBeGreaterThan(node.y);
                expect(node.label.y).toBeLessThan(node.y + node.height);
            }
        );

        it.each([
            ['a thicker cap', { cap: { strokeWidth: 10 } }, 5],
            ['a hidden error bar', { visible: false }, undefined],
            ['a zero-width stroke', { strokeWidth: 0 }, undefined],
            ['a transparent stroke', { strokeOpacity: 0 }, undefined],
        ])('anchors outside-end labels to the error bar an itemStyler draws (%s)', async (_, styled, capHalfStroke) => {
            chart = await createEnterpriseChart({
                data: [
                    { q: 'Q1', v: 10, lo: 8, hi: 14 },
                    { q: 'Q2', v: 14, lo: 12, hi: 18 },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'q',
                        yKey: 'v',
                        label: { placement: 'outside-end', spacing: SPACING },
                        errorBar: { yLowerKey: 'lo', yUpperKey: 'hi', itemStyler: () => styled },
                    },
                ],
            });
            const nodes = nodeDataOf(0);
            expect(nodes.length).toBe(2);
            for (const node of nodes) {
                const top =
                    capHalfStroke == null
                        ? node.y
                        : Math.min(node.yBar.lowerPoint.y, node.yBar.upperPoint.y) - capHalfStroke;
                expect(node.label.y).toBeCloseTo(top - SPACING);
                expect(node.overlayBoxes.length).toBe(capHalfStroke == null ? 0 : 3);
            }
        });

        it('calls the itemStyler once per error bar when the bars are labelled', async () => {
            const itemStyler = vi.fn(() => ({}));
            chart = await createEnterpriseChart({
                data: MIXED_SIGN_DATA,
                series: [
                    { ...barSeries('a', 'outside-end'), errorBar: { yLowerKey: 'aLo', yUpperKey: 'aHi', itemStyler } },
                ],
            });
            expect(itemStyler).toHaveBeenCalledTimes(MIXED_SIGN_DATA.length);
        });

        it('places a scatter label past the full length of its whisker caps', async () => {
            chart = await createEnterpriseChart({
                series: [
                    {
                        type: 'scatter',
                        data: [
                            { x: 1, y: 5, lo: 4.9, hi: 5.1 },
                            { x: 2, y: 6, lo: 5.9, hi: 6.1 },
                        ],
                        xKey: 'x',
                        yKey: 'y',
                        labelKey: 'y',
                        label: { placement: 'right', spacing: SPACING },
                        errorBar: { yLowerKey: 'lo', yUpperKey: 'hi', cap: { length: 40 } },
                    },
                ],
                axes: {
                    x: { type: 'number', position: 'bottom', min: 0, max: 3 },
                    y: { type: 'number', position: 'left' },
                },
            });
            const placed = placedLabelsOf(0);
            expect(placed.length).toBe(2);
            for (const label of placed) {
                expect(label.x).toBeCloseTo(label.datum.midPoint.x + 20 + SPACING);
            }
        });

        it('publishes no collision obstacles for hidden caps', async () => {
            chart = await createEnterpriseChart({
                data: MIXED_SIGN_DATA,
                series: [
                    {
                        ...barSeries('a', 'outside-end'),
                        errorBar: { yLowerKey: 'aLo', yUpperKey: 'aHi', cap: { visible: false } },
                    },
                ],
            });
            const nodes = nodeDataOf(0);
            expect(nodes.length).toBe(MIXED_SIGN_DATA.length);
            for (const node of nodes) {
                expect(node.overlayBoxes.length).toBe(1);
                expect(node.overlayBoxes[0].width).toBe(1);
            }
        });

        it('places line and scatter labels past the whiskers on their side', async () => {
            chart = await createEnterpriseChart({
                series: [
                    {
                        type: 'line',
                        data: [1, 2, 3, 4].map((x) => ({ x, y: 12 - x, lo: 11 - x, hi: 13.5 - x })),
                        xKey: 'x',
                        yKey: 'y',
                        label: { placement: 'top', spacing: SPACING },
                        errorBar: { yLowerKey: 'lo', yUpperKey: 'hi' },
                    },
                    { ...SERIES_BOYLESLAW, labelKey: 'pressure', label: { placement: 'right', spacing: SPACING } },
                ],
                axes: {
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
            });
            const lineNodes = nodeDataOf(0);
            const lineLabels = placedLabelsOf(0);
            expect(lineLabels.length).toBe(lineNodes.length);
            for (const placed of lineLabels) {
                const { overlayBounds } = placed.datum;
                expect(placed.y + placed.height).toBeCloseTo(overlayBounds.y - SPACING);
            }

            const scatterLabels = placedLabelsOf(1);
            expect(scatterLabels.length).toBe(nodeDataOf(1).length);
            for (const placed of scatterLabels) {
                const { overlayBounds } = placed.datum;
                expect(placed.x).toBeCloseTo(overlayBounds.x + overlayBounds.width + SPACING);
            }
            await compare();
        });

        it('places labels past the whiskers of a marker drawn off its point', async () => {
            chart = await createEnterpriseChart({
                series: [
                    {
                        type: 'scatter',
                        data: [
                            { x: 1, y: 6, lo: 3, hi: 6.5 },
                            { x: 2, y: 5, lo: 2, hi: 5.5 },
                        ],
                        xKey: 'x',
                        yKey: 'y',
                        labelKey: 'y',
                        shape: 'pin',
                        size: 30,
                        label: { placement: 'bottom', spacing: SPACING },
                        errorBar: { yLowerKey: 'lo', yUpperKey: 'hi' },
                    },
                ],
                axes: {
                    x: { type: 'number', position: 'bottom', min: 0, max: 3 },
                    y: { type: 'number', position: 'left', min: 0, max: 10 },
                },
            });
            const placed = placedLabelsOf(0);
            expect(placed.length).toBe(2);
            for (const label of placed) {
                const { overlayBounds } = label.datum;
                expect(label.y).toBeCloseTo(overlayBounds.y + overlayBounds.height + SPACING);
            }
        });

        it.each([
            ['moves inside labels off the whiskers drawn through them', false, {}, 'outside-end'],
            ['moves inside labels off the whiskers on a reversed axis', true, {}, 'outside-end'],
            ['keeps inside labels over whiskers they may overlap', false, { errorBars: true }, 'inside-center'],
        ])('%s', async (_, reverse, collideWith, expected) => {
            chart = await createEnterpriseChart({
                axes: { x: { type: 'category' }, y: { type: 'number', reverse } },
                data: [
                    { q: 'Q1', v: 10, lo: 2, hi: 18 },
                    { q: 'Q2', v: 14, lo: 4, hi: 24 },
                ],
                series: [
                    {
                        type: 'bar',
                        xKey: 'q',
                        yKey: 'v',
                        label: {
                            placement: ['inside-center', 'outside-end'],
                            spacing: SPACING,
                            collision: { collideWith },
                        },
                        errorBar: { yLowerKey: 'lo', yUpperKey: 'hi' },
                    },
                ],
            });
            const nodes = nodeDataOf(0);
            expect(nodes.length).toBe(2);
            for (const node of nodes) {
                expect(node.label.placement).toBe(expected);
            }
        });

        it.each([
            ['without error bars', undefined, {}, 'inside'],
            ['off their own whiskers', SERIES_BOYLESLAW.errorBar, {}, 'bottom'],
            [
                'off the whiskers when allowed to overlap markers',
                SERIES_BOYLESLAW.errorBar,
                { markers: true },
                'bottom',
            ],
        ])('places inside marker labels %s', async (_, errorBar, collideWith, expected) => {
            chart = await createEnterpriseChart({
                series: [
                    {
                        ...SERIES_BOYLESLAW,
                        labelKey: 'pressure',
                        errorBar,
                        size: 30,
                        label: {
                            placement: ['inside', 'bottom'],
                            spacing: SPACING,
                            formatter: () => 'a',
                            collision: { collideWith },
                        },
                    } as AgScatterSeriesOptions,
                ],
            });
            const placed = placedLabelsOf(0);
            expect(placed.length).toBe(nodeDataOf(0).length);
            for (const label of placed) {
                expect(label.placement).toBe(expected);
            }
        });

        describe('layering', () => {
            const DATA = [
                { q: 'Q1', v: 10, lo: 6, hi: 14 },
                { q: 'Q2', v: 14, lo: 10, hi: 18 },
            ];
            const labelledBar = (errorBar?: object) => ({
                type: 'bar' as const,
                xKey: 'q',
                yKey: 'v',
                label: { placement: 'inside-end' as const, fontSize: 20 },
                errorBar,
            });
            const thickErrorBar = { yLowerKey: 'lo', yUpperKey: 'hi', offsetLabels: false, strokeWidth: 8 };

            it('AG-19129 draws the labels of a series above its error bars', async () => {
                chart = await createEnterpriseChart({ data: DATA, series: [labelledBar(thickErrorBar)] });
                await compare();
            });

            it('draws the error bars of each series between its highlight and its labels', async () => {
                chart = await createEnterpriseChart({
                    data: DATA,
                    series: [
                        { ...labelledBar(thickErrorBar), yName: 'first' },
                        { ...labelledBar(thickErrorBar), yName: 'second' },
                    ],
                });
                const [first, second] = deproxy(chart).series;
                const drawOrder = [
                    first.highlightGroup,
                    first.annotationGroup,
                    first.labelGroup,
                    second.highlightGroup,
                    second.annotationGroup,
                    second.labelGroup,
                ];

                for (const group of drawOrder) {
                    expect(group.parentNode).toBe(first.labelGroup.parentNode);
                }
                for (let i = 1; i < drawOrder.length; i++) {
                    expect(compareZIndex(drawOrder[i - 1].zIndex, drawOrder[i].zIndex)).toBeLessThan(0);
                }
            });
        });

        it('avoids the error bars of other series unless allowed to overlap them', async () => {
            const lineSeries = (yKey: 'a' | 'b', errorBars: boolean): AgLineSeriesOptions => ({
                type: 'line',
                xKey: 'x',
                yKey,
                label: { placement: ['top', 'right'], spacing: SPACING, collision: { collideWith: { errorBars } } },
            });
            chart = await createEnterpriseChart({
                data: [
                    { x: 1, y: 5, lo: 0, hi: 10, a: 3, b: 7 },
                    { x: 2, y: 5, lo: 0, hi: 10, a: 3, b: 7 },
                    { x: 3, y: 5, lo: 0, hi: 10, a: 3, b: 7 },
                ],
                series: [
                    { type: 'scatter', xKey: 'x', yKey: 'y', errorBar: { yLowerKey: 'lo', yUpperKey: 'hi' } },
                    lineSeries('a', false),
                    lineSeries('b', true),
                ],
                axes: {
                    x: { type: 'number', position: 'bottom', min: 0, max: 4 },
                    y: { type: 'number', position: 'left', min: 0, max: 10 },
                },
            });
            expect(placedLabelsOf(1).map((placed) => placed.placement)).toEqual(['right', 'right', 'right']);
            expect(placedLabelsOf(2).map((placed) => placed.placement)).toEqual(['top', 'top', 'top']);
            await compare();
        });

        it('avoids the other error bars when one whisker end is NaN', async () => {
            chart = await createEnterpriseChart({
                data: [
                    { x: 1, y: 5, lo: 0, hi: 10, a: 3 },
                    { x: 2, y: 5, lo: 0, hi: 10, a: 3 },
                    { x: 3, y: 5, lo: 0, hi: Number.NaN, a: 3 },
                ],
                series: [
                    { type: 'scatter', xKey: 'x', yKey: 'y', errorBar: { yLowerKey: 'lo', yUpperKey: 'hi' } },
                    { type: 'line', xKey: 'x', yKey: 'a', label: { placement: ['top', 'right'], spacing: SPACING } },
                ],
                axes: {
                    x: { type: 'number', position: 'bottom', min: 0, max: 4 },
                    y: { type: 'number', position: 'left', min: 0, max: 10 },
                },
            });
            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - invalid value of type [number] for [ScatterSeries-1 / yValue-errors-upper] ignored:",
    "[NaN]",
  ],
]
`);
            await compare();
        });

        describe('collideWith.errorBars validation', () => {
            const withErrorBarsOption = (series: object): AgCartesianChartOptions =>
                ({
                    data: [{ x: 1, y: 2 }],
                    series: [{ ...series, label: { collision: { collideWith: { errorBars: true } } } }],
                }) as AgCartesianChartOptions;

            it.each([
                ['bar', { type: 'bar', xKey: 'x', yKey: 'y' }],
                ['line', { type: 'line', xKey: 'x', yKey: 'y' }],
                ['scatter', { type: 'scatter', xKey: 'x', yKey: 'y' }],
            ])('is accepted on %s series', async (_, series) => {
                chart = await createEnterpriseChart(withErrorBarsOption(series));
                expectWarningsCalls().toEqual([]);
            });

            it.each([
                ['area', { type: 'area', xKey: 'x', yKey: 'y' }],
                ['bubble', { type: 'bubble', xKey: 'x', yKey: 'y', sizeKey: 'y' }],
                ['histogram', { type: 'histogram', xKey: 'x' }],
            ])('is rejected on %s series', async (_, series) => {
                chart = await createEnterpriseChart(withErrorBarsOption(series));
                expectWarningMessages([
                    'AG Charts - Unknown option `series[0].label.collision.collideWith.errorBars`, ignoring.',
                ]);
            });
        });

        describe('cross line and background region labels', () => {
            const crossLineLabel = (
                collideWith: AgCrossLineLabelCollideWithOptions,
                text = 'Label'
            ): AgCartesianChartOptions => ({
                axes: {
                    y: {
                        type: 'number',
                        position: 'left',
                        min: 0,
                        max: 10,
                        crossLines: [
                            {
                                type: 'line',
                                value: 5,
                                label: { text, placement: ['top', 'bottom'], collision: { collideWith } },
                            },
                        ],
                    },
                },
            });
            const regionLabel = (
                collideWith: AgCrossLineLabelCollideWithOptions,
                start = 4.5,
                text = 'Label'
            ): AgCartesianChartOptions => ({
                axes: { y: { type: 'number', position: 'left', min: 0, max: 10 } },
                seriesArea: {
                    backgroundRegions: [
                        {
                            yRange: { start, end: start + 0.5 },
                            label: { text, placement: ['top', 'bottom'], collision: { collideWith } },
                        },
                    ],
                },
            });
            const errorBarScatter = {
                type: 'scatter' as const,
                xKey: 'x',
                yKey: 'y',
                size: 0,
                errorBar: { yLowerKey: 'lo', yUpperKey: 'hi', cap: { length: 40 } },
            };
            const crossLineLabelAbove = () => {
                const node = getCrossLineLabelNode(deproxy(chart).axes.findById('y')!);
                expect(node?.visible).toBe(true);
                const label = Transformable.toCanvas(node!);
                const seriesRect = getSeriesRect(chart);
                return label.y + label.height / 2 < seriesRect.y + seriesRect.height / 2;
            };
            const regionLabelAbove = () => {
                const label = getBackgroundRegionLabelBox(chart);
                expect(label).toBeDefined();
                const region = getBackgroundRegionBox(chart);
                return label!.y + label!.height / 2 < region.y + region.height / 2;
            };

            it.each([
                ['cross line', crossLineLabel, crossLineLabelAbove],
                ['background region', regionLabel, regionLabelAbove],
            ])('lets a %s label overlap error bars only when it may', async (_, labelOptions, labelAbove) => {
                const options = (collideWith: AgCrossLineLabelCollideWithOptions): AgCartesianChartOptions => ({
                    ...labelOptions(collideWith),
                    data: [{ x: 'C', y: 5.7, lo: 5.1, hi: 6.3 }],
                    series: [errorBarScatter],
                });

                chart = await createEnterpriseChart(options({ errorBars: true }));
                expectWarningsCalls().toEqual([]);
                const allowed = labelAbove();
                await chart.update(prepareEnterpriseTestOptions(options({})));
                await waitForChartStability(chart);

                expect(allowed).toBe(true);
                expect(labelAbove()).toBe(false);
            });

            it('renders the labels around error bars only where they must avoid them', async () => {
                chart = await createEnterpriseChart({
                    ...regionLabel({ errorBars: true }, 1.5, 'Region label: may overlap error bars'),
                    ...crossLineLabel({}, 'Cross line label: avoids error bars'),
                    data: [
                        { x: 'Error bars', y: 5.7, lo: 5.1, hi: 6.3 },
                        { x: 'Error bars', y: 2.7, lo: 2.1, hi: 3.3 },
                    ],
                    series: [errorBarScatter],
                });
                await compare();
            });
        });

        describe('when offsetLabels is off', () => {
            const POSITIVE_DATA = [
                { q: 'Q1', v: 10, lo: 8, hi: 14 },
                { q: 'Q2', v: 14, lo: 12, hi: 18 },
            ];
            const outsideEndBar = (errorBar: object = { offsetLabels: false }) => ({
                type: 'bar' as const,
                xKey: 'q',
                yKey: 'v',
                label: { placement: 'outside-end' as const, spacing: SPACING },
                errorBar: { yLowerKey: 'lo', yUpperKey: 'hi', ...errorBar },
            });
            const anchoredPastWhiskers = () =>
                nodeDataOf(0).map((node) => node.label.y < Math.min(node.yBar.lowerPoint.y, node.yBar.upperPoint.y));

            it('anchors bar labels to the bar and keeps the whiskers as obstacles', async () => {
                chart = await createEnterpriseChart({ data: POSITIVE_DATA, series: [outsideEndBar()] });
                const nodes = nodeDataOf(0);
                expect(nodes.length).toBe(2);
                for (const node of nodes) {
                    expect(node.label.y).toBeCloseTo(node.y - SPACING);
                    expect(node.overlayBoxes.length).toBe(3);
                }
            });

            it.each([
                [
                    'the theme',
                    {},
                    { overrides: { bar: { series: { errorBar: { offsetLabels: false } } } } },
                    [false, false],
                ],
                [
                    'an itemStyler',
                    { itemStyler: ({ datum }: { datum: { q: string } }) => ({ offsetLabels: datum.q === 'Q1' }) },
                    undefined,
                    [true, false],
                ],
            ])('anchors labels to the bar when disabled by %s', async (_, errorBar, theme, expected) => {
                chart = await createEnterpriseChart({
                    theme,
                    data: POSITIVE_DATA,
                    series: [outsideEndBar(errorBar)],
                } as AgCartesianChartOptions);
                expect(anchoredPastWhiskers()).toEqual(expected);
            });

            it('re-anchors labels to the bar when disabled by an update', async () => {
                chart = await createEnterpriseChart({ data: POSITIVE_DATA, series: [outsideEndBar({})] });
                expect(anchoredPastWhiskers()).toEqual([true, true]);

                await chart.update(prepareEnterpriseTestOptions({ data: POSITIVE_DATA, series: [outsideEndBar()] }));
                await waitForChartStability(chart);
                expect(anchoredPastWhiskers()).toEqual([false, false]);
            });

            it.each([
                ['moves', { placement: ['top', 'right'] }, 'right'],
                [
                    'moves, even when allowed to overlap shapes,',
                    { placement: ['top', 'right'], collision: { collideWith: { shapes: true } } },
                    'right',
                ],
                ['keeps', { placement: ['top', 'right'], collision: { collideWith: { errorBars: true } } }, 'top'],
                ['drops', { placement: 'top', collision: { alwaysShow: false } }, undefined],
            ])('%s a label whose shape anchor collides with the whiskers', async (_, label, expected) => {
                chart = await createEnterpriseChart({
                    series: [
                        {
                            type: 'scatter',
                            data: [
                                { x: 1, y: 5, lo: 2, hi: 8 },
                                { x: 2, y: 6, lo: 3, hi: 9 },
                            ],
                            xKey: 'x',
                            yKey: 'y',
                            labelKey: 'y',
                            label: { spacing: SPACING, ...label },
                            errorBar: { yLowerKey: 'lo', yUpperKey: 'hi', offsetLabels: false },
                        } as AgScatterSeriesOptions,
                    ],
                    axes: {
                        x: { type: 'number', position: 'bottom', min: 0, max: 3 },
                        y: { type: 'number', position: 'left', min: 0, max: 10 },
                    },
                });
                const placements = placedLabelsOf(0).map((placed) => placed.placement);
                expect(placements).toEqual(expected == null ? [] : [expected, expected]);
            });

            it('renders labels on the series shape, at their fallback or past the whiskers', async () => {
                const off = (yKey: 'a' | 'b') => ({
                    yLowerKey: `${yKey}Lo`,
                    yUpperKey: `${yKey}Hi`,
                    offsetLabels: false,
                });
                chart = await createEnterpriseChart({
                    data: MIXED_SIGN_DATA,
                    series: [
                        { ...barSeries('a', 'outside-end'), yName: 'off', errorBar: off('a') },
                        {
                            ...barSeries('b', 'outside-end'),
                            yName: 'off, with fallback',
                            label: { placement: ['outside-end', 'inside-start'], spacing: SPACING },
                            errorBar: off('b'),
                        },
                        { ...barSeries('b', 'outside-end'), yName: 'on' },
                    ],
                });
                await compare();
            });
        });
    });
});
