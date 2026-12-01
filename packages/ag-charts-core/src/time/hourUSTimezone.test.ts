import { expect, it } from 'vitest';

import { testHourIntervals } from './test/timeIntervalSharedTests';

it('should execute with Los Angeles timezone', () => {
    expect(new Date(2023, 0, 1).getTimezoneOffset()).toEqual(480);
});

testHourIntervals();
