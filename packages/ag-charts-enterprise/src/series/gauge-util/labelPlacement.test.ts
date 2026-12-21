import { afterEach, describe, expect, it } from 'vitest';

import type { AgGaugeOptions } from 'ag-charts-community';
import { AgCharts } from 'ag-charts-community';
import {
    type ChartOrProxy,
    deproxy,
    expectWarningsCalls,
    setupMockCanvas,
    setupMockConsole,
    waitForChartStability,
} from 'ag-charts-community-test';
import type { Text } from 'ag-charts-core';

import { destroyChart, getEnterpriseSelectionNodes } from '../../test/enterpriseSeriesAccessors';
import { prepareEnterpriseTestOptions } from '../../test/utils';

const PINNED = { interval: { values: Array.from({ length: 21 }, (_, i) => i * 5) } };
const AUTOMATIC = {};

describe.each(['linear-gauge', 'radial-gauge'])('%s scale label collision', (type) => {
    setupMockConsole();
    setupMockCanvas();

    let chart: ChartOrProxy<any>;

    afterEach(() => {
        chart = destroyChart(chart);
    });

    const visibleScaleLabels = async (label: object, scale: object = PINNED) => {
        chart = destroyChart(chart);
        // Bespoke: gauges are created through `createGauge`, which the shared factories do not cover.
        const options = {
            type,
            value: 50,
            ...(type === 'linear-gauge' ? { direction: 'horizontal' } : {}),
            scale: {
                ...scale,
                min: 0,
                max: 100,
                label: { formatter: ({ value }: { value: number }) => `Scale value ${value}`, ...label },
            },
        } as AgGaugeOptions;
        prepareEnterpriseTestOptions(options);
        chart = deproxy(AgCharts.createGauge(options));
        await waitForChartStability(chart);
        return getEnterpriseSelectionNodes<Text>(chart, 'tickSelection')
            .filter((node) => node.visible)
            .map((node) => node.text);
    };

    it('removes colliding labels unless collision.alwaysShow is set', async () => {
        const thinned = await visibleScaleLabels({});
        const all = await visibleScaleLabels({ collision: { alwaysShow: true } });

        expect(thinned.length).toBeGreaterThan(1);
        expect(thinned.length).toBeLessThan(all.length);
    });

    it('treats labels closer than collision.threshold as colliding', async () => {
        const narrow = await visibleScaleLabels({ collision: { threshold: 0 } }, AUTOMATIC);
        const wide = await visibleScaleLabels({ collision: { threshold: 100 } }, AUTOMATIC);

        expect(wide.length).toBeLessThan(narrow.length);
    });

    it.each([
        ['avoidCollisions', { avoidCollisions: false }, { collision: { alwaysShow: true } }, PINNED],
        ['minSpacing', { minSpacing: 100 }, { collision: { threshold: 100 } }, AUTOMATIC],
    ])('maps the deprecated %s onto collision', async (key, deprecatedLabel, collisionLabel, scale) => {
        const defaults = await visibleScaleLabels({}, scale);
        const expected = await visibleScaleLabels(collisionLabel, scale);
        const labels = await visibleScaleLabels(deprecatedLabel, scale);

        expect(expected).not.toEqual(defaults);
        expect(labels).toEqual(expected);
        expectWarningsCalls().toEqual([[expect.stringContaining(`scale.label.${key}\` is deprecated`)]]);
    });

    it('prefers collision over the deprecated avoidCollisions', async () => {
        const expected = await visibleScaleLabels({});
        const labels = await visibleScaleLabels({ avoidCollisions: false, collision: { alwaysShow: false } });

        expect(labels).toEqual(expected);
        expectWarningsCalls().toEqual([[expect.stringContaining('scale.label.avoidCollisions` is deprecated')]]);
    });
});
