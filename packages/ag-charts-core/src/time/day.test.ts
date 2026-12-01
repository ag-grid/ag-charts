import { expect, it } from 'vitest';

import type { AgTimeInterval } from 'ag-charts-types';

import { testDayIntervals } from './test/timeIntervalSharedTests';
import { intervalRange } from './timeInterval';

it('should execute with UTC timezone', () => {
    expect(new Date(2023, 0, 1).getTimezoneOffset()).toEqual(0);
});

testDayIntervals();

it('day.every snapTo weekly', () => {
    const start = new Date(2023, 10, 1);
    const end = new Date(2023, 11, 1);
    const interval: AgTimeInterval = { unit: 'day', step: 14, epoch: start };
    const ticks = intervalRange(interval, start, end);
    expect(ticks).toEqual([new Date(2023, 10, 1), new Date(2023, 10, 15), new Date(2023, 10, 29)]);
});
