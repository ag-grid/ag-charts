import { expect, it } from 'vitest';

import type { AgTimeInterval } from 'ag-charts-types';

import { testDayIntervals, testHourIntervals, testSundayIntervals } from './test/timeIntervalSharedTests';

it('should execute with Los Angeles timezone', () => {
    expect(new Date(2023, 0, 1).getTimezoneOffset()).toEqual(480);
});

testHourIntervals();

testDayIntervals();

const sunday: AgTimeInterval = {
    unit: 'day',
    step: 7,
    epoch: new Date(1970, 0, 4), // 1970-01-04 is a Sunday
};

testSundayIntervals(sunday);
