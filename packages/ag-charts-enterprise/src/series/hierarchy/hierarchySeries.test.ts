import { afterEach, describe, expect, it, vi } from 'vitest';

import {
    type AgChartOptions,
    type AgStandaloneChartOptions,
    type AgSunburstSeriesOptions,
    type AgTreemapSeriesOptions,
    _ModuleSupport,
} from 'ag-charts-community';
import {
    BIG,
    type ChartOrProxy,
    expectWarningsCalls,
    getSeriesAt,
    getSeriesSelectionNodes,
    setupMockCanvas,
    setupMockConsole,
    withUndocumentedChartOptions,
} from 'ag-charts-community-test';
import {
    EventEmitter,
    Group,
    type NormalisedHierarchySeriesKeys,
    type NormalisedSeriesOptions,
    Selection,
    Text,
} from 'ag-charts-core';
import { testLogger } from 'ag-charts-test';

import { destroyChart } from '../../test/enterpriseSeriesAccessors';
import { createEnterpriseChart } from '../../test/utils';
import { HierarchyNode, HierarchySeries } from './hierarchySeries';

const { DataSet } = _ModuleSupport;

class ExampleHierarchySeries extends HierarchySeries<
    HierarchyNode,
    Group<HierarchyNode>,
    NormalisedHierarchySeriesKeys
> {
    NodeClass = HierarchyNode;

    datumSelection = Selection.select<Group<HierarchyNode>>(this.contentGroup, Group);

    override getSeriesDomain(): never {
        throw new Error('Method not implemented.');
    }

    override createNodeData(): never {
        throw new Error('Method not implemented.');
    }

    override update(_opts: never): never {
        throw new Error('Method not implemented.');
    }

    override updateNodes(): never {
        throw new Error('Method not implemented.');
    }

    override updateSelections(): never {
        throw new Error('Method not implemented.');
    }

    override getTooltipContent(): never {
        throw new Error('Method not implemented.');
    }

    override getLegendData(_legendType: never): never {
        throw new Error('Method not implemented.');
    }

    override computeFocusBounds(_node: never): never {
        throw new Error('Method not implemented.');
    }

    override hasItemStylers(): boolean {
        return false;
    }

    override getItemStyle(_datum: Partial<HierarchyNode>, _isLeaf: boolean, _isHighlight: boolean) {
        return {};
    }
}

function createSeries(keys: Pick<NormalisedHierarchySeriesKeys, 'sizeKey' | 'colorKey'> = {}) {
    // The series only subscribes to the events hub, so the rest of the context is left out.
    const series = new ExampleHierarchySeries({
        eventsHub: new EventEmitter(),
    } as unknown as ConstructorParameters<typeof ExampleHierarchySeries>[0]);
    const options: NormalisedSeriesOptions<NormalisedHierarchySeriesKeys> = {
        childrenKey: 'children',
        fills: [],
        strokes: [],
        colorScale: { fills: [], mode: 'continuous' },
        tooltip: { position: { xOffset: 0, yOffset: 0 } },
        ...keys,
    };
    series.applyOptions(options);
    return series;
}

describe('HierarchySeries', () => {
    it('creates a hierarchy', () => {
        const series = createSeries({ sizeKey: 'size' });
        series.setChartData(
            DataSet.wrap(
                [
                    { size: 5, children: [{ size: 1 }, { size: 2 }, { size: 3 }] },
                    {
                        size: 5,
                        children: [
                            { size: 1 },
                            { size: 2, children: [{ size: 4 }, { size: 5 }, { size: 6 }] },
                            { size: 3, children: [{ size: 7 }] },
                        ],
                    },
                ],
                testLogger
            )
        );
        series.processData();

        series.rootNode!.walk((node: any) => {
            delete node.series;
            delete node.datum;
            delete node.parent;
        });

        expect(series.rootNode).toMatchSnapshot();
        expect(series.rootNode!.sumSize).toBe(5 + 1 + 2 + 3 + 5 + 1 + 2 + 4 + 5 + 6 + 3 + 7);
    });

    it('coerces out-of-safe-range bigint size and colour to Number (AG-16608)', () => {
        const series = createSeries({ sizeKey: 'size', colorKey: 'color' });
        series.setChartData(
            DataSet.wrap(
                [
                    {
                        size: BIG,
                        color: BIG,
                        children: [
                            { size: BIG, color: BIG * 2n },
                            { size: BIG * 2n, color: BIG * 3n },
                        ],
                    },
                ],
                testLogger
            )
        );
        series.processData();

        // Before the fix bigint sizes collapsed to 1/0 (sumSize 2) and the colour domain
        // to [Infinity, -Infinity]; both must now flow through, coerced to Number.
        expect(series.rootNode!.sumSize).toBe(Number(BIG) + Number(BIG) + Number(BIG * 2n));
        expect(series.colorDomain).toEqual([Number(BIG), Number(BIG * 3n)]);

        const leaf = series.rootNode!.children[0].children[0];
        expect(typeof leaf.sizeValue).toBe('number');
        expect(typeof leaf.colorValue).toBe('number');
    });

    it('handles an empty dataset', () => {
        const series = createSeries();
        series.setChartData(DataSet.wrap([], testLogger));
        series.processData();

        // @ts-expect-error - Remove circular dependencies because if this test fails, Jest won't be able to print any errors
        delete series.rootNode.series;

        expect(series.rootNode).toEqual({
            itemId: 'root',
            datumIndex: -1,
            datum: undefined,
            sizeValue: 0,
            colorValue: undefined,
            sumSize: 0,
            depth: undefined,
            parent: undefined,
            path: [],
            children: [],
            style: {},
            midPoint: { x: 0, y: 0 },
        });
    });

    it('walks tree in pre-order', () => {
        const series = createSeries();
        series.setChartData(
            DataSet.wrap(
                [
                    {
                        order: 1,
                        children: [{ order: 2 }, { order: 3 }, { order: 4 }],
                    },
                    {
                        order: 5,
                        children: [
                            { order: 6 },
                            { order: 7, children: [{ order: 8 }, { order: 9 }, { order: 10 }] },
                            { order: 11, children: [{ order: 12 }] },
                        ],
                    },
                ],
                testLogger
            )
        );
        series.processData();

        let index = 0;
        series.rootNode!.walk((node) => {
            if (node.datum != null) {
                expect(node.datum.order).toBe(index);
            }

            index += 1;
        });
        expect(index).toBe(12 + 1);
    });
});

describe.each(['treemap', 'sunburst'] as const)('%s invalid colour values (AG-19820)', (type) => {
    setupMockConsole();
    setupMockCanvas();

    let chart: ChartOrProxy<any>;
    afterEach(() => {
        chart = destroyChart(chart);
    });

    type SeriesKeys = Pick<AgTreemapSeriesOptions, 'labelKey' | 'secondaryLabelKey' | 'colorScale'>;
    type LabelFormatter = (params: { value: any }) => string;

    const chartOptions = (
        change: unknown,
        { formatter, ...keys }: SeriesKeys & { formatter?: LabelFormatter } = {}
    ): AgStandaloneChartOptions => {
        const shared = { labelKey: 'name', colorKey: 'change', ...keys };
        const label = { formatter };
        const series: AgTreemapSeriesOptions | AgSunburstSeriesOptions =
            type === 'treemap'
                ? { type, ...shared, tile: { label, secondaryLabel: label } }
                : { type, ...shared, label, secondaryLabel: label };
        return {
            data: [
                { name: 'A', note: 'text', change },
                { name: 'B', note: 'text', change: 5 },
                { name: 'C', note: 'text', change: 10 },
            ],
            series: [series],
        };
    };

    const invalidWarning = () => [
        `AG Charts - invalid value of type [string] for [${getSeriesAt(chart).id} / colorValue] ignored:`,
        '[invalid]',
    ];
    const drawnTexts = () =>
        getSeriesSelectionNodes<Group>(chart, 'labelSelection')
            .flatMap((group) => Selection.selectByClass(group, Text))
            .filter((text) => text.visible)
            .map((text) => text.text);

    it.each(['labelKey', 'secondaryLabelKey'])('warns once and keeps the value from the %s formatter', async (key) => {
        const formatter = vi.fn(({ value }) => (typeof value === 'number' ? value.toFixed(1) : `${value}!`));
        chart = await createEnterpriseChart(chartOptions('invalid', { [key]: 'change', formatter }));

        expectWarningsCalls().toEqual([invalidWarning()]);
        expect(formatter).toHaveBeenCalledWith(expect.objectContaining({ value: 5 }));
        expect(formatter).not.toHaveBeenCalledWith(expect.objectContaining({ value: 'invalid' }));
        expect(drawnTexts()).toContain('invalid');
    });

    it('shows the raw value in the tooltip, not a formatted value or a colour bin', async () => {
        const formatter = vi.fn(() => undefined);
        const fills = [
            { color: 'red', name: 'Low' },
            { color: 'blue', name: 'High' },
        ];
        chart = await createEnterpriseChart({
            ...chartOptions('invalid', { colorScale: { mode: 'discrete', fills } }),
            formatter,
        });
        expectWarningsCalls().toEqual([invalidWarning()]);

        const tooltip = (datumIndex: number) => getSeriesAt(chart).getTooltipContent(datumIndex, undefined);
        expect(tooltip(0)).toMatchObject({ data: [{ value: 'invalid' }] });
        expect(tooltip(2)).toMatchObject({ data: [{ value: 'High' }] });

        const tooltipColor = { source: 'tooltip', property: 'color' };
        expect(formatter).toHaveBeenCalledWith(expect.objectContaining({ ...tooltipColor, value: 10 }));
        expect(formatter).not.toHaveBeenCalledWith(expect.objectContaining({ ...tooltipColor, value: 'invalid' }));
    });

    it('still formats text under a key that is not the colour key', async () => {
        const formatter = vi.fn(({ value }) => `${value}!`);
        chart = await createEnterpriseChart(chartOptions(1, { secondaryLabelKey: 'note', formatter }));
        expect(formatter).toHaveBeenCalledWith(expect.objectContaining({ value: 'text' }));
    });

    it('warns once for a parent with an invalid colour', async () => {
        const data = [{ name: 'Parent', change: 'invalid', children: [{ name: 'A', change: 5 }] }];
        chart = await createEnterpriseChart({ ...chartOptions(1), data });
        expectWarningsCalls().toEqual([invalidWarning()]);
    });

    it.each<[string, AgChartOptions]>([
        ['a numeric string', chartOptions('5')],
        ['an integrated chart', withUndocumentedChartOptions(chartOptions('invalid'), { mode: 'integrated' })],
    ])('logs nothing for %s', async (_name, options) => {
        chart = await createEnterpriseChart(options);
        expectWarningsCalls().toEqual([]);
    });
});
