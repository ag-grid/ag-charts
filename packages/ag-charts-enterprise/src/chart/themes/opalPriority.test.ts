import { describe, expect, it } from 'vitest';

import { setupMockConsole } from 'ag-charts-community-test';
import type { AgChartTheme, AgChartThemeName, AgThemeOverrides } from 'ag-charts-types';

import { getStockData } from '../../preset/test/stockData';
import { setupEnterpriseModules } from '../../setup';
import { resolveChartOptions } from '../../test/seriesHelpers';

setupEnterpriseModules();

const DATA = [
    { x: -1, y: -1, size: 1 },
    { x: 1, y: 1, size: 2 },
];

type PresetType = 'price-volume' | 'quadrant';

const createOptions = (options: object, theme: AgChartTheme | AgChartThemeName, presetType?: PresetType) =>
    resolveChartOptions({ ...options, theme }, presetType);

const resolve = (...args: Parameters<typeof createOptions>) => createOptions(...args).processedOptions;

const withOverrides = (baseTheme: AgChartThemeName, overrides: AgThemeOverrides): AgChartTheme => ({
    baseTheme,
    overrides,
});

const chartOf = (...types: string[]) => ({
    data: DATA,
    series: types.map((type) => ({ type, xKey: 'x', yKey: 'y' })),
});

describe.each(['ag-opal', 'ag-opal-dark'] as const)('%s option priority', (theme) => {
    setupMockConsole();

    it('puts user overrides, common ones included, above the values of the theme', () => {
        const legend = (overrides: AgThemeOverrides) =>
            resolve(chartOf('line'), withOverrides(theme, overrides)).legend.item.line.length;

        expect(legend({})).toBe(48);
        expect(legend({ common: { legend: { item: { line: { length: 11 } } } } })).toBe(11);
        expect(
            legend({
                common: { legend: { item: { line: { length: 11 } } } },
                line: { legend: { item: { line: { length: 22 } } } },
            })
        ).toBe(22);
    });

    it('puts the values of the theme above the series defaults, without losing the rest of those defaults', () => {
        const axes = {
            x: { type: 'number', crossLines: [{ type: 'line', value: 0 }] },
            y: { type: 'number' },
        };
        const { series, axes: resolvedAxes } = resolve({ ...chartOf('scatter', 'area'), axes }, theme);

        expect(series.map(({ fillOpacity }: { fillOpacity: number }) => fillOpacity)).toEqual([0.2, 0.6]);
        expect(series[1].lineDash).toEqual([]);
        expect(resolvedAxes.x.crossLines[0]).toMatchObject({ enabled: true, strokeWidth: expect.any(Number) });
    });

    it('sizes organization labels without losing the rest of their defaults', () => {
        const { series } = resolve(
            {
                data: [{ id: 'a', name: 'A' }],
                series: [{ type: 'organization', idKey: 'id', node: { labels: [{ key: 'name' }] } }],
            },
            theme
        );

        expect(series[0].node.labels[0]).toMatchObject({
            key: 'name',
            enabled: true,
            fontSize: 14,
            fontFamily: expect.any(String),
            color: expect.any(String),
            padding: { top: expect.any(Number) },
        });
    });

    it.each([
        ['scatter', {}],
        ['bubble', { sizeKey: 'size' }],
    ])('draws quadrant %s markers solid unless the user asks for less', (type, options) => {
        const quadrant = { data: DATA, xKey: 'x', yKey: 'y', ...options };
        const fillOpacity = (overrides: AgThemeOverrides) =>
            resolve(quadrant, withOverrides(theme, overrides), 'quadrant').series[0].fillOpacity;

        expect(fillOpacity({})).toBe(1);
        expect(fillOpacity({ [type]: { series: { fillOpacity: 0.3 } } })).toBe(0.3);
    });

    it('always shows the zoom buttons unless the user asks otherwise', () => {
        const visible = (overrides: AgThemeOverrides) =>
            resolve({ ...chartOf('line'), zoom: { enabled: true } }, withOverrides(theme, overrides)).zoom.buttons
                .visible;

        expect(visible({})).toBe('always');
        expect(visible({ common: { zoom: { buttons: { visible: 'hover' } } } })).toBe('hover');
    });

    it.each([
        ['overlays the highlight on a translucent area', ['area'], {}, 'overlay'],
        ['overlays it when a later series is translucent', ['line', 'scatter'], {}, 'overlay'],
        ['cuts it out of a solid line', ['line'], {}, 'cutout'],
        ['cuts it out of an area the user makes solid', ['area'], { area: { series: { fillOpacity: 1 } } }, 'cutout'],
    ] as const)('%s', (_name, types, overrides, drawingMode) => {
        expect(resolve(chartOf(...types), withOverrides(theme, overrides)).highlight.drawingMode).toBe(drawingMode);
    });

    it("replaces the whole list of Fibonacci strokes with the user's own", () => {
        const strokes = (overrides: AgThemeOverrides) =>
            createOptions(chartOf('line'), withOverrides(theme, overrides)).annotationThemes['fibonacci-retracement']
                .strokes;

        expect(strokes({})).toHaveLength(11);
        expect(
            strokes({ common: { annotations: { 'fibonacci-retracement': { strokes: ['#f00', '#0f0'] } } } })
        ).toEqual(['#f00', '#0f0']);
    });
});

describe('financial navigator handles', () => {
    setupMockConsole();

    it.each([
        ['ag-default', 46],
        ['ag-opal', 24],
        ['ag-opal-dark', 24],
        ['ag-opal-financial', 24],
        ['ag-opal-financial-dark', 24],
    ] as const)('are sized through the parameters of %s', (theme, height) => {
        const { minHandle, maxHandle } = resolve(
            { data: getStockData(), navigator: true },
            theme,
            'price-volume'
        ).navigator;

        expect([minHandle.height, maxHandle.height]).toEqual([height, height]);
    });
});

describe('annotation shading', () => {
    setupMockConsole();

    it.each([
        ['ag-opal-dark', undefined, [0.075, 0.15, 0.2]],
        ['ag-opal-financial-dark', undefined, [0.25, 0.3, 0.25]],
        ['ag-opal-financial-dark', 'price-volume', [0.25, 0.3, 0.25]],
    ] as const)('takes its opacities from %s with preset %s, below user overrides', (theme, preset, expected) => {
        const options = preset == null ? chartOf('line') : { data: getStockData() };
        const opacities = (overrides: AgThemeOverrides) => {
            const themes = createOptions(options, withOverrides(theme, overrides), preset).annotationThemes;
            return [
                themes.line.axisShading.fillOpacity,
                themes['fibonacci-retracement'].fillOpacity,
                themes['quick-date-price-range'].up.fillOpacity,
            ];
        };

        expect(opacities({})).toEqual(expected);
        expect(opacities({ common: { annotations: { line: { axisShading: { fillOpacity: 0.9 } } } } })).toEqual([
            0.9,
            ...expected.slice(1),
        ]);
    });
});
