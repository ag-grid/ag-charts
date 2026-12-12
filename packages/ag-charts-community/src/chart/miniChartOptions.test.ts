import { describe, expect, it } from 'vitest';

import type { AgCartesianChartOptions, AgNavigatorMiniChartLabelOptions } from 'ag-charts-types';

import { deriveMiniChartOptions } from './miniChartOptions';

describe('deriveMiniChartOptions', () => {
    const horizontalAxisLabel = (label: AgNavigatorMiniChartLabelOptions) => {
        const derived = deriveMiniChartOptions({
            data: [],
            axes: { x: { type: 'category', position: 'bottom' }, y: { type: 'number', position: 'left' } },
            series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            navigator: { miniChart: { enabled: true, label } },
        } as AgCartesianChartOptions) as AgCartesianChartOptions;
        const x = derived.axes?.x;
        expect(x).toBeDefined();
        return x!.label;
    };

    it.each([
        [false, true],
        [true, false],
    ])(
        'maps the mini-chart label avoidCollisions %s onto the horizontal axis as collision.alwaysShow %s',
        (avoidCollisions, alwaysShow) => {
            const label = horizontalAxisLabel({ avoidCollisions });

            expect(label).toMatchObject({ collision: { alwaysShow } });
            expect(label).not.toHaveProperty('avoidCollisions');
        }
    );

    it('prefers the mini-chart label collision over the deprecated avoidCollisions', () => {
        const label = horizontalAxisLabel({ avoidCollisions: false, collision: { alwaysShow: false } });

        expect(label).toMatchObject({ collision: { alwaysShow: false } });
    });
});
