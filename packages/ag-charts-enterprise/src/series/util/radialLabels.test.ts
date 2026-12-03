import { describe, expect, it } from 'vitest';

import { radialColumnLength } from './radialLabels';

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
