import { expect, it } from 'vitest';

import type { AgTimeInterval } from 'ag-charts-types';

import { testSundayIntervals } from './test/timeIntervalSharedTests';

const sunday: AgTimeInterval = {
    unit: 'day',
    step: 7,
    epoch: new Date(Date.UTC(1970, 0, 4)), // 1970-01-04 is a Sunday
};

it('should execute with UTC timezone', () => {
    expect(new Date(2023, 0, 1).getTimezoneOffset()).toEqual(0);
});

testSundayIntervals(sunday);
