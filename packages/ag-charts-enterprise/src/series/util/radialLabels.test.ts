import { describe, expect, it } from 'vitest';

import { radialColumnLength, radialColumnReach } from './radialLabels';

describe('radialColumnLength', () => {
    const column = (innerRadius: number, outerRadius: number) => ({
        innerRadius,
        outerRadius,
        midAngle: 0,
        columnWidth: 60,
    });

    it('spans the whole column, centred on its anchor, when no circle bevels it', () => {
        expect({ ...radialColumnLength(column(100, 20), undefined) }).toEqual({ halfLength: 40, offset: 0 });
    });

    it('stops short of the outer corners a circle bevels off, moving its centre towards the hole', () => {
        // Corners 30px off the column's axis meet a 100px circle at sqrt(100² - 30²) ≈ 95.39 along it.
        const { halfLength, offset } = radialColumnLength(column(20, 100), 100);
        expect(halfLength).toBeCloseTo((Math.sqrt(9100) - 20) / 2);
        expect(offset).toBeCloseTo((Math.sqrt(9100) - 100) / 2);
    });

    it('keeps a column whose corners clear the circle whole', () => {
        expect({ ...radialColumnLength(column(20, 80), 100) }).toEqual({ halfLength: 30, offset: 0 });
    });
});

describe('radialColumnReach', () => {
    const column = (innerRadius: number, axisInnerRadius: number) => ({
        innerRadius,
        outerRadius: 100,
        midAngle: 0,
        columnWidth: 60,
        axisInnerRadius,
    });

    it('reaches the outer radius whether or not the column is bevelled', () => {
        expect({ ...radialColumnReach(column(40, 20), true) }).toEqual({ halfLength: 30, offset: 0 });
    });

    it('reaches the inner corners of a bevelled column resting on the inner circle', () => {
        // Corners 30px off the column's axis meet a 50px circle at sqrt(50² - 30²) = 40 along it.
        expect({ ...radialColumnReach(column(50, 50), true) }).toEqual({ halfLength: 30, offset: -5 });
        expect({ ...radialColumnReach(column(50, 50), false) }).toEqual({ halfLength: 25, offset: 0 });
    });
});
