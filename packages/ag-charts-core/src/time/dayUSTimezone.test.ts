import { expect, it } from 'vitest';

import { testDayIntervals } from './test/timeIntervalSharedTests';

it('should execute with Los Angeles timezone', () => {
    expect(new Date(2023, 0, 1).getTimezoneOffset()).toEqual(480);
});

testDayIntervals();
