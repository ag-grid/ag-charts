import { describe, expect, it } from 'vitest';

import { _Theme } from 'ag-charts-community';
import { setupMockConsole } from 'ag-charts-community-test';
import type { AgThemeOverrides, WithThemeParams } from 'ag-charts-types';

import { setupEnterpriseModules } from '../../setup';
import { type PresetType, chartOf, resolveChartOptions } from '../../test/seriesHelpers';

setupEnterpriseModules();

const DATA = [
    { x: -1, y: -1, size: 1 },
    { x: 1, y: 1, size: 2 },
];

const RANGE_AREA = { type: 'range-area', xKey: 'x', yLowKey: 'y', yHighKey: 'size' };

const TEST_THEME_TEMPLATE: WithThemeParams<AgThemeOverrides> = {
    common: { axes: { number: { crossLines: { label: { cornerRadius: 7 } } } } },
    line: { legend: { item: { line: { length: 33 } } } },
    scatter: { series: { fillOpacity: 0.31 } },
    bubble: { series: { fillOpacity: 0.32 } },
    area: { series: { fillOpacity: 0.33, lineDash: 'solid' } },
    organization: { series: { node: { labels: { $apply: { fontSize: 17 } } } } },
};

class TestTheme extends _Theme.ChartTheme {
    protected override getThemeTemplate() {
        return TEST_THEME_TEMPLATE;
    }
}

const createTestTheme = (overrides: AgThemeOverrides = {}, presetType?: PresetType) =>
    new TestTheme({ overrides }, presetType);

const resolve = (options: object, theme: unknown, presetType?: PresetType) =>
    resolveChartOptions({ ...options, theme }, presetType).processedOptions;

describe('theme option priority', () => {
    setupMockConsole();

    it('puts user overrides, common ones included, above the values of the theme', () => {
        const legend = (overrides: AgThemeOverrides) =>
            resolve(chartOf('line'), createTestTheme(overrides)).legend.item.line.length;

        expect(legend({})).toBe(33);
        expect(legend({ common: { legend: { item: { line: { length: 11 } } } } })).toBe(11);
        expect(
            legend({
                common: { legend: { item: { line: { length: 11 } } } },
                line: { legend: { item: { line: { length: 22 } } } },
            })
        ).toBe(22);
    });

    it('puts the values of the theme above the series defaults', () => {
        const { series } = resolve(chartOf('scatter', 'area'), createTestTheme());

        expect(series.map(({ fillOpacity }: { fillOpacity: number }) => fillOpacity)).toEqual([0.31, 0.33]);
        expect(series[1].lineDash).toEqual([]);
    });

    it('keeps the rest of the defaults of each cross line', () => {
        const axes = {
            x: { type: 'number', crossLines: [{ type: 'line', value: 0, label: { text: 'Zero' } }] },
            y: { type: 'number' },
        };

        expect(resolve({ ...chartOf('scatter'), axes }, createTestTheme()).axes.x.crossLines[0]).toMatchObject({
            enabled: true,
            strokeWidth: expect.any(Number),
            label: { cornerRadius: 7, fontSize: expect.any(Number) },
        });
    });

    it('keeps the rest of the defaults of each organization label', () => {
        const { series } = resolve(
            {
                data: [{ id: 'a', name: 'A' }],
                series: [{ type: 'organization', idKey: 'id', node: { labels: [{ key: 'name' }] } }],
            },
            createTestTheme()
        );

        expect(series[0].node.labels[0]).toMatchObject({
            key: 'name',
            enabled: true,
            fontSize: 17,
            fontFamily: expect.any(String),
            color: expect.any(String),
            padding: { top: expect.any(Number) },
        });
    });
});

type CreateTheme = (overrides: AgThemeOverrides, presetType?: PresetType) => unknown;

const THEMES: [string, CreateTheme][] = [
    ...Object.keys(_Theme.themes).map((baseTheme): [string, CreateTheme] => [
        baseTheme,
        (overrides) => ({ baseTheme, overrides }),
    ]),
    ['a theme with its own opacities', createTestTheme],
];

describe.each(THEMES)('%s', (_name, createTheme) => {
    setupMockConsole();

    describe.each([
        ['gradient', { gradient: 'radial', colorStops: expect.any(Array) }],
        ['pattern', { pattern: expect.any(String), stroke: expect.any(String), backgroundFill: expect.any(String) }],
        ['image', { fit: expect.any(String), repeat: expect.any(String), backgroundFill: expect.any(String) }],
    ])('with a %s marker fill', (type, expected) => {
        const fill = type === 'image' ? { type, url: 'image.png' } : { type };

        it('keeps the defaults of the fill', () => {
            const { series } = resolve(
                {
                    data: DATA,
                    series: [
                        { type: 'scatter', xKey: 'x', yKey: 'y', fill },
                        { type: 'line', xKey: 'x', yKey: 'y', marker: { fill } },
                        { ...RANGE_AREA, marker: { enabled: true, fill } },
                        { ...RANGE_AREA, item: { low: { marker: { enabled: true, fill } } } },
                    ],
                },
                createTheme({})
            );
            const [scatter, line, rangeArea, rangeAreaItem] = series;

            for (const resolved of [
                scatter.fill,
                line.marker.fill,
                rangeArea.marker.fill,
                rangeArea.item.low.marker.fill,
                rangeArea.item.high.marker.fill,
                rangeAreaItem.item.low.marker.fill,
            ]) {
                expect(resolved).toMatchObject({ ...fill, ...expected });
            }
        });

        it('keeps them when the fill comes from the overrides of the user', () => {
            const overrides = { scatter: { series: { fill } } } as AgThemeOverrides;

            expect(resolve(chartOf('scatter'), createTheme(overrides)).series[0].fill).toMatchObject({
                ...fill,
                ...expected,
            });
        });
    });

    it('draws both range area markers with the solid marker fill of the theme', () => {
        const [{ marker, item }] = resolve(
            { data: DATA, series: [{ ...RANGE_AREA, marker: { enabled: true } }] },
            createTheme({})
        ).series;

        expect(marker.fill).toEqual(expect.any(String));
        expect([item.low.marker.fill, item.high.marker.fill]).toEqual([marker.fill, marker.fill]);
    });

    it.each([
        ['scatter', {}],
        ['bubble', { sizeKey: 'size' }],
    ])('draws quadrant %s markers solid unless the user asks for less', (type, options) => {
        const quadrant = { data: DATA, xKey: 'x', yKey: 'y', ...options };
        const fillOpacity = (overrides: AgThemeOverrides) =>
            resolve(quadrant, createTheme(overrides, 'quadrant'), 'quadrant').series[0].fillOpacity;

        expect(fillOpacity({})).toBe(1);
        expect(fillOpacity({ [type]: { series: { fillOpacity: 0.3 } } })).toBe(0.3);
    });
});
