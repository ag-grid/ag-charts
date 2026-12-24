import { expect, it, test } from 'vitest';

import type { AgTimeInterval, AgTimeIntervalUnit } from 'ag-charts-types';

import { testDayIntervals, testHourIntervals, testSundayIntervals } from './test/timeIntervalSharedTests';
import { intervalAgo, intervalCeil, intervalFloor, intervalRange } from './timeInterval';

it('should execute with UTC timezone', () => {
    expect(new Date(2023, 0, 1).getTimezoneOffset()).toEqual(0);
});

test('millisecond', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = 'millisecond';
    const date = new Date(2023, 0, 18, 8, 31, 5, 125);

    const floor = intervalFloor(interval, date);
    expect(floor).toEqual(new Date(2023, 0, 18, 8, 31, 5, 125));

    const ceil = intervalCeil(interval, date);
    expect(ceil).toEqual(new Date(2023, 0, 18, 8, 31, 5, 125));

    const range = intervalRange(interval, new Date(2023, 0, 18, 8, 31, 5, 125), new Date(2023, 0, 18, 8, 31, 5, 127));
    expect(range).toEqual([
        new Date(2023, 0, 18, 8, 31, 5, 125),
        new Date(2023, 0, 18, 8, 31, 5, 126),
        new Date(2023, 0, 18, 8, 31, 5, 127),
    ]);

    const ago = intervalAgo(interval, date);
    expect(ago).toEqual(new Date(2023, 0, 18, 8, 31, 5, 124));
});

test('millisecond.every', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = { unit: 'millisecond', step: 100 };
    const date = new Date(2023, 0, 18, 8, 31, 5, 125);

    const floor = intervalFloor(interval, date);
    expect(floor).toEqual(new Date(2023, 0, 18, 8, 31, 5, 100));

    const ceil = intervalCeil(interval, date);
    expect(ceil).toEqual(new Date(2023, 0, 18, 8, 31, 5, 200));

    const range = intervalRange(interval, new Date(2023, 0, 18, 8, 31, 5, 125), new Date(2023, 0, 18, 8, 31, 5, 457));
    expect(range).toEqual([
        new Date(2023, 0, 18, 8, 31, 5, 125),
        new Date(2023, 0, 18, 8, 31, 5, 225),
        new Date(2023, 0, 18, 8, 31, 5, 325),
        new Date(2023, 0, 18, 8, 31, 5, 425),
    ]);
});

test('millisecond.every with defaultAlignment: interval', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = { unit: 'millisecond', step: 100 };

    const range = intervalRange(interval, new Date(2023, 0, 18, 8, 31, 5, 125), new Date(2023, 0, 18, 8, 31, 5, 457), {
        defaultAlignment: 'interval',
    });
    expect(range).toEqual([
        new Date(2023, 0, 18, 8, 31, 5, 200),
        new Date(2023, 0, 18, 8, 31, 5, 300),
        new Date(2023, 0, 18, 8, 31, 5, 400),
    ]);
});

test('second', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = 'second';
    const date = new Date(2023, 0, 18, 8, 31, 5, 125);

    const floor = intervalFloor(interval, date);
    expect(floor).toEqual(new Date(2023, 0, 18, 8, 31, 5, 0));

    const ceil = intervalCeil(interval, date);
    expect(ceil).toEqual(new Date(2023, 0, 18, 8, 31, 6, 0));

    const range = intervalRange(interval, new Date(2023, 0, 18, 8, 31, 5, 125), new Date(2023, 0, 18, 8, 31, 8, 127));
    expect(range).toEqual([
        new Date(2023, 0, 18, 8, 31, 6, 0),
        new Date(2023, 0, 18, 8, 31, 7, 0),
        new Date(2023, 0, 18, 8, 31, 8, 0),
    ]);

    const ago = intervalAgo(interval, date);
    expect(ago).toEqual(new Date(2023, 0, 18, 8, 31, 4, 125));
});

test('second.every', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = { unit: 'second', step: 10 };
    const date = new Date(2023, 0, 18, 8, 31, 25, 125);

    const floor = intervalFloor(interval, date);
    expect(floor).toEqual(new Date(2023, 0, 18, 8, 31, 20, 0));

    const ceil = intervalCeil(interval, date);
    expect(ceil).toEqual(new Date(2023, 0, 18, 8, 31, 30, 0));

    const range = intervalRange(interval, new Date(2023, 0, 18, 8, 31, 25, 125), new Date(2023, 0, 18, 8, 31, 55, 457));
    expect(range).toEqual([
        new Date(2023, 0, 18, 8, 31, 35, 0),
        new Date(2023, 0, 18, 8, 31, 45, 0),
        new Date(2023, 0, 18, 8, 31, 55, 0),
    ]);
});

test('second.every with defaultAlignment: interval', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = { unit: 'second', step: 10 };

    const range = intervalRange(
        interval,
        new Date(2023, 0, 18, 8, 31, 25, 125),
        new Date(2023, 0, 18, 8, 31, 55, 457),
        { defaultAlignment: 'interval' }
    );
    expect(range).toEqual([
        new Date(2023, 0, 18, 8, 31, 30, 0),
        new Date(2023, 0, 18, 8, 31, 40, 0),
        new Date(2023, 0, 18, 8, 31, 50, 0),
    ]);
});

test('minute', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = 'minute';
    const date = new Date(2019, 7, 23, 15, 17, 5, 100);

    const floor = intervalFloor(interval, date);
    expect(floor).toEqual(new Date(2019, 7, 23, 15, 17, 0, 0));

    const ceil = intervalCeil(interval, date);
    expect(ceil).toEqual(new Date(2019, 7, 23, 15, 18, 0, 0));

    const range = intervalRange(interval, new Date(2019, 7, 23, 15, 17, 5, 100), new Date(2019, 7, 23, 15, 20, 5, 100));
    expect(range).toEqual([
        new Date(2019, 7, 23, 15, 18, 0, 0),
        new Date(2019, 7, 23, 15, 19, 0, 0),
        new Date(2019, 7, 23, 15, 20, 0, 0),
    ]);

    const ago = intervalAgo(interval, date);
    expect(ago).toEqual(new Date(2019, 7, 23, 15, 16, 5, 100));
});

test('minute.every', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = { unit: 'minute', step: 5 };
    const date = new Date(2019, 7, 23, 15, 17, 5, 100);

    const floor = intervalFloor(interval, date);
    expect(floor).toEqual(new Date(2019, 7, 23, 15, 15, 0, 0));

    const ceil = intervalCeil(interval, date);
    expect(ceil).toEqual(new Date(2019, 7, 23, 15, 20, 0, 0));

    const range = intervalRange(interval, new Date(2019, 7, 23, 15, 17, 5, 100), new Date(2019, 7, 23, 15, 32, 5, 100));
    expect(range).toEqual([
        new Date(2019, 7, 23, 15, 22, 0, 0),
        new Date(2019, 7, 23, 15, 27, 0, 0),
        new Date(2019, 7, 23, 15, 32, 0, 0),
    ]);
});

test('minute.every with defaultAlignment: interval', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = { unit: 'minute', step: 5 };

    const range = intervalRange(
        interval,
        new Date(2019, 7, 23, 15, 17, 5, 100),
        new Date(2019, 7, 23, 15, 32, 5, 100),
        { defaultAlignment: 'interval' }
    );
    expect(range).toEqual([
        new Date(2019, 7, 23, 15, 20, 0, 0),
        new Date(2019, 7, 23, 15, 25, 0, 0),
        new Date(2019, 7, 23, 15, 30, 0, 0),
    ]);
});

test('UTC minute', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = { unit: 'minute', utc: true };
    const date = new Date(Date.UTC(2019, 7, 23, 15, 17, 5, 100));

    const floor = intervalFloor(interval, date);
    expect(floor.getTime()).toBe(Date.UTC(2019, 7, 23, 15, 17, 0, 0));

    const ceil = intervalCeil(interval, date);
    expect(ceil.getTime()).toBe(Date.UTC(2019, 7, 23, 15, 18, 0, 0));

    const range = intervalRange(
        interval,
        new Date(Date.UTC(2019, 7, 23, 15, 17, 5, 100)),
        new Date(Date.UTC(2019, 7, 23, 15, 20, 5, 100))
    );
    expect(range.map((d) => d.getTime())).toEqual([
        Date.UTC(2019, 7, 23, 15, 18, 0, 0),
        Date.UTC(2019, 7, 23, 15, 19, 0, 0),
        Date.UTC(2019, 7, 23, 15, 20, 0, 0),
    ]);

    const ago = intervalAgo(interval, date);
    expect(ago).toEqual(new Date(Date.UTC(2019, 7, 23, 15, 16, 5, 100)));
});

test('UTC minute.every', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = { unit: 'minute', step: 5, utc: true };
    const date = new Date(Date.UTC(2019, 7, 23, 15, 17, 5, 100));

    const floor = intervalFloor(interval, date);
    expect(floor.getTime()).toBe(Date.UTC(2019, 7, 23, 15, 15, 0, 0));

    const ceil = intervalCeil(interval, date);
    expect(ceil.getTime()).toBe(Date.UTC(2019, 7, 23, 15, 20, 0, 0));

    const range = intervalRange(
        interval,
        new Date(Date.UTC(2019, 7, 23, 15, 17, 5, 100)),
        new Date(Date.UTC(2019, 7, 23, 15, 32, 5, 100))
    );
    expect(range.map((d) => d.getTime())).toEqual([
        Date.UTC(2019, 7, 23, 15, 22, 0, 0),
        Date.UTC(2019, 7, 23, 15, 27, 0, 0),
        Date.UTC(2019, 7, 23, 15, 32, 0, 0),
    ]);
});

test('UTC minute.every with defaultAlignment: interval', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = { unit: 'minute', step: 5, utc: true };

    const range = intervalRange(
        interval,
        new Date(Date.UTC(2019, 7, 23, 15, 17, 5, 100)),
        new Date(Date.UTC(2019, 7, 23, 15, 32, 5, 100)),
        { defaultAlignment: 'interval' }
    );
    expect(range.map((d) => d.getTime())).toEqual([
        Date.UTC(2019, 7, 23, 15, 20, 0, 0),
        Date.UTC(2019, 7, 23, 15, 25, 0, 0),
        Date.UTC(2019, 7, 23, 15, 30, 0, 0),
    ]);
});

testHourIntervals();

test('UTC hour', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = { unit: 'hour', utc: true };
    const date = new Date(Date.UTC(2023, 0, 18, 8, 31, 5, 100));

    const floor = intervalFloor(interval, date);
    expect(floor.getTime()).toBe(Date.UTC(2023, 0, 18, 8, 0, 0, 0));

    const ceil = intervalCeil(interval, date);
    expect(ceil.getTime()).toBe(Date.UTC(2023, 0, 18, 9, 0, 0, 0));

    const range = intervalRange(
        interval,
        new Date(Date.UTC(2023, 0, 18, 8, 31, 5, 100)),
        new Date(Date.UTC(2023, 0, 18, 11, 31, 5, 100))
    );
    expect(range.map((d) => d.getTime())).toEqual([
        Date.UTC(2023, 0, 18, 9, 0, 0, 0),
        Date.UTC(2023, 0, 18, 10, 0, 0, 0),
        Date.UTC(2023, 0, 18, 11, 0, 0, 0),
    ]);

    const ago = intervalAgo(interval, date);
    expect(ago).toEqual(new Date(Date.UTC(2023, 0, 18, 7, 31, 5, 100)));
});

test('UTC hour.every', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = {
        unit: 'hour',
        step: 5,
        epoch: new Date(2023, 0, 18),
        utc: true,
    };
    const date = new Date(Date.UTC(2023, 0, 18, 8, 31, 5, 100));

    const floor = intervalFloor(interval, date);
    expect(floor.getTime()).toBe(Date.UTC(2023, 0, 18, 5, 0, 0, 0));

    const ceil = intervalCeil(interval, date);
    expect(ceil.getTime()).toBe(Date.UTC(2023, 0, 18, 10, 0, 0, 0));

    const range = intervalRange(
        interval,
        new Date(Date.UTC(2023, 0, 18, 8, 31, 5, 100)),
        new Date(Date.UTC(2023, 0, 18, 21, 31, 5, 100))
    );
    expect(range.map((d) => d.getTime())).toEqual([
        Date.UTC(2023, 0, 18, 10, 0, 0, 0),
        Date.UTC(2023, 0, 18, 15, 0, 0, 0),
        Date.UTC(2023, 0, 18, 20, 0, 0, 0),
    ]);
});

test('UTC hour.every with defaultAlignment: interval', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = { unit: 'hour', step: 5, utc: true };

    const range = intervalRange(
        interval,
        new Date(Date.UTC(2023, 0, 18, 8, 31, 5, 100)),
        new Date(Date.UTC(2023, 0, 18, 21, 31, 5, 100)),
        { defaultAlignment: 'interval' }
    );
    expect(range.map((d) => d.getTime())).toEqual([
        Date.UTC(2023, 0, 18, 10, 0, 0, 0),
        Date.UTC(2023, 0, 18, 15, 0, 0, 0),
        Date.UTC(2023, 0, 18, 20, 0, 0, 0),
    ]);
});

testDayIntervals();

it('day.every snapTo weekly', () => {
    const start = new Date(2023, 10, 1);
    const end = new Date(2023, 11, 1);
    const interval: AgTimeInterval = { unit: 'day', step: 14, epoch: start };
    const ticks = intervalRange(interval, start, end);
    expect(ticks).toEqual([new Date(2023, 10, 1), new Date(2023, 10, 15), new Date(2023, 10, 29)]);
});

test('UTC day', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = { unit: 'day', utc: true };
    const date = new Date(Date.UTC(2023, 0, 18, 8, 31, 5, 100));

    const floor = intervalFloor(interval, date);
    expect(floor).toEqual(new Date(Date.UTC(2023, 0, 18, 0, 0, 0, 0)));

    const ceil = intervalCeil(interval, date);
    expect(ceil).toEqual(new Date(Date.UTC(2023, 0, 19, 0, 0, 0, 0)));

    const range = intervalRange(
        interval,
        new Date(Date.UTC(2023, 0, 18, 8, 31, 5, 100)),
        new Date(Date.UTC(2023, 0, 21, 8, 31, 5, 100))
    );
    expect(range).toEqual([
        new Date(Date.UTC(2023, 0, 19, 0, 0, 0, 0)),
        new Date(Date.UTC(2023, 0, 20, 0, 0, 0, 0)),
        new Date(Date.UTC(2023, 0, 21, 0, 0, 0, 0)),
    ]);

    const ago = intervalAgo(interval, date);
    expect(ago).toEqual(new Date(Date.UTC(2023, 0, 17, 8, 31, 5, 100)));
});

test('UTC day.every', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = { unit: 'day', step: 2, utc: true };
    const date = new Date(Date.UTC(2023, 0, 17, 8, 31, 5, 100));

    const floor = intervalFloor(interval, date);
    expect(floor).toEqual(new Date(Date.UTC(2023, 0, 17, 0, 0, 0, 0)));

    const ceil = intervalCeil(interval, date);
    expect(ceil).toEqual(new Date(Date.UTC(2023, 0, 19, 0, 0, 0, 0)));

    const range = intervalRange(
        interval,
        new Date(Date.UTC(2023, 0, 17, 8, 31, 5, 100)),
        new Date(Date.UTC(2023, 0, 23, 21, 31, 5, 100))
    );
    expect(range).toEqual([
        new Date(Date.UTC(2023, 0, 19, 0, 0, 0, 0)),
        new Date(Date.UTC(2023, 0, 21, 0, 0, 0, 0)),
        new Date(Date.UTC(2023, 0, 23, 0, 0, 0, 0)),
    ]);
});

test('UTC day.every with defaultAlignment: interval', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = { unit: 'day', step: 2, utc: true };

    const range = intervalRange(
        interval,
        new Date(Date.UTC(2023, 0, 17, 8, 31, 5, 100)),
        new Date(Date.UTC(2023, 0, 23, 21, 31, 5, 100)),
        { defaultAlignment: 'interval' }
    );
    expect(range).toEqual([
        new Date(Date.UTC(2023, 0, 19, 0, 0, 0, 0)),
        new Date(Date.UTC(2023, 0, 21, 0, 0, 0, 0)),
        new Date(Date.UTC(2023, 0, 23, 0, 0, 0, 0)),
    ]);
});

const sunday: AgTimeInterval = {
    unit: 'day',
    step: 7,
    epoch: new Date(Date.UTC(1970, 0, 4)), // 1970-01-04 is a Sunday
};

testSundayIntervals(sunday);

test('month', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = 'month';
    const date = new Date(2023, 0, 18, 8, 31, 5, 125);

    const floor = intervalFloor(interval, date);
    expect(floor).toEqual(new Date(2023, 0, 1, 0, 0, 0, 0));

    const ceil = intervalCeil(interval, date);
    expect(ceil).toEqual(new Date(2023, 1, 1, 0, 0, 0, 0));

    const range = intervalRange(interval, new Date(2023, 0, 18, 8, 31, 5, 125), new Date(2023, 3, 18, 8, 31, 5, 127));
    expect(range).toEqual([
        new Date(2023, 1, 1, 0, 0, 0, 0),
        new Date(2023, 2, 1, 0, 0, 0, 0),
        new Date(2023, 3, 1, 0, 0, 0, 0),
    ]);

    const ago = intervalAgo(interval, date);
    expect(ago).toEqual(new Date(2022, 11, 18, 8, 31, 5, 125));
});

test('month.every', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = { unit: 'month', step: 3 };
    const date = new Date(2023, 1, 18, 8, 31, 5, 125);

    const floor = intervalFloor(interval, date);
    expect(floor).toEqual(new Date(2023, 0, 1, 0, 0, 0, 0));

    const ceil = intervalCeil(interval, date);
    expect(ceil).toEqual(new Date(2023, 3, 1, 0, 0, 0, 0));

    const range = intervalRange(interval, new Date(2023, 1, 18, 8, 31, 5, 125), new Date(2023, 11, 18, 8, 31, 5, 127));
    expect(range).toEqual([
        new Date(2023, 4, 1, 0, 0, 0, 0),
        new Date(2023, 7, 1, 0, 0, 0, 0),
        new Date(2023, 10, 1, 0, 0, 0, 0),
    ]);
});

test('month.every with defaultAlignment: interval', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = { unit: 'month', step: 3 };

    const range = intervalRange(interval, new Date(2023, 1, 18, 8, 31, 5, 125), new Date(2023, 11, 18, 8, 31, 5, 127), {
        defaultAlignment: 'interval',
    });
    expect(range).toEqual([
        new Date(2023, 3, 1, 0, 0, 0, 0),
        new Date(2023, 6, 1, 0, 0, 0, 0),
        new Date(2023, 9, 1, 0, 0, 0, 0),
    ]);
});

test('UTC month', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = { unit: 'month', utc: true };
    const date = new Date(Date.UTC(2023, 0, 18, 8, 31, 5, 125));

    const floor = intervalFloor(interval, date);
    expect(floor).toEqual(new Date(Date.UTC(2023, 0, 1, 0, 0, 0, 0)));

    const ceil = intervalCeil(interval, date);
    expect(ceil).toEqual(new Date(Date.UTC(2023, 1, 1, 0, 0, 0, 0)));

    const range = intervalRange(
        interval,
        new Date(Date.UTC(2023, 0, 18, 8, 31, 5, 125)),
        new Date(Date.UTC(2023, 3, 18, 8, 31, 5, 127))
    );
    expect(range).toEqual([
        new Date(Date.UTC(2023, 1, 1, 0, 0, 0, 0)),
        new Date(Date.UTC(2023, 2, 1, 0, 0, 0, 0)),
        new Date(Date.UTC(2023, 3, 1, 0, 0, 0, 0)),
    ]);

    const ago = intervalAgo(interval, date);
    expect(ago).toEqual(new Date(Date.UTC(2022, 11, 18, 8, 31, 5, 125)));
});

test('UTC month.every', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = { unit: 'month', step: 3, utc: true };
    const date = new Date(Date.UTC(2023, 1, 18, 8, 31, 5, 125));

    const floor = intervalFloor(interval, date);
    expect(floor).toEqual(new Date(Date.UTC(2023, 0, 1, 0, 0, 0, 0)));

    const ceil = intervalCeil(interval, date);
    expect(ceil).toEqual(new Date(Date.UTC(2023, 3, 1, 0, 0, 0, 0)));

    const range = intervalRange(
        interval,
        new Date(Date.UTC(2023, 1, 18, 8, 31, 5, 125)),
        new Date(Date.UTC(2023, 11, 18, 8, 31, 5, 127))
    );
    expect(range).toEqual([
        new Date(Date.UTC(2023, 4, 1, 0, 0, 0, 0)),
        new Date(Date.UTC(2023, 7, 1, 0, 0, 0, 0)),
        new Date(Date.UTC(2023, 10, 1, 0, 0, 0, 0)),
    ]);
});

test('UTC month.every with defaultAlignment: interval', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = { unit: 'month', step: 3, utc: true };

    const range = intervalRange(
        interval,
        new Date(Date.UTC(2023, 1, 18, 8, 31, 5, 125)),
        new Date(Date.UTC(2023, 11, 18, 8, 31, 5, 127)),
        { defaultAlignment: 'interval' }
    );
    expect(range).toEqual([
        new Date(Date.UTC(2023, 3, 1, 0, 0, 0, 0)),
        new Date(Date.UTC(2023, 6, 1, 0, 0, 0, 0)),
        new Date(Date.UTC(2023, 9, 1, 0, 0, 0, 0)),
    ]);
});

test('year', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = 'year';
    const date = new Date(2023, 2, 18, 8, 31, 5, 125);

    const floor = intervalFloor(interval, date);
    expect(floor).toEqual(new Date(2023, 0, 1, 0, 0, 0, 0));

    const ceil = intervalCeil(interval, date);
    expect(ceil).toEqual(new Date(2024, 0, 1, 0, 0, 0, 0));

    const range = intervalRange(interval, new Date(2023, 2, 18, 8, 31, 5, 125), new Date(2026, 3, 18, 8, 31, 5, 127));
    expect(range).toEqual([
        new Date(2024, 0, 1, 0, 0, 0, 0),
        new Date(2025, 0, 1, 0, 0, 0, 0),
        new Date(2026, 0, 1, 0, 0, 0, 0),
    ]);

    const ago = intervalAgo(interval, date);
    expect(ago).toEqual(new Date(2022, 2, 18, 8, 31, 5, 125));

    const agoLeapYear = intervalAgo(interval, new Date(2024, 1, 29));
    expect(agoLeapYear).toEqual(new Date(2023, 2, 1));
});

test('year.every', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = { unit: 'year', step: 100 };
    const date = new Date(2023, 2, 18, 8, 31, 5, 125);

    const floor = intervalFloor(interval, date);
    expect(floor).toEqual(new Date(2000, 0, 1, 0, 0, 0, 0));

    const ceil = intervalCeil(interval, date);
    expect(ceil).toEqual(new Date(2100, 0, 1, 0, 0, 0, 0));

    const range = intervalRange(interval, new Date(2023, 2, 18, 8, 31, 5, 125), new Date(2345, 11, 18, 8, 31, 5, 127));
    expect(range).toEqual([
        new Date(2123, 0, 1, 0, 0, 0, 0),
        new Date(2223, 0, 1, 0, 0, 0, 0),
        new Date(2323, 0, 1, 0, 0, 0, 0),
    ]);
});

test('year.every with defaultAlignment: interval', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = { unit: 'year', step: 100 };
    const range = intervalRange(interval, new Date(2023, 2, 18, 8, 31, 5, 125), new Date(2345, 11, 18, 8, 31, 5, 127), {
        defaultAlignment: 'interval',
    });
    expect(range).toEqual([
        new Date(2100, 0, 1, 0, 0, 0, 0),
        new Date(2200, 0, 1, 0, 0, 0, 0),
        new Date(2300, 0, 1, 0, 0, 0, 0),
    ]);
});

test('UTC year', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = { unit: 'year', utc: true };
    const date = new Date(Date.UTC(2023, 2, 18, 8, 31, 5, 125));

    const floor = intervalFloor(interval, date);
    expect(floor).toEqual(new Date(Date.UTC(2023, 0, 1, 0, 0, 0, 0)));

    const ceil = intervalCeil(interval, date);
    expect(ceil).toEqual(new Date(Date.UTC(2024, 0, 1, 0, 0, 0, 0)));

    const range = intervalRange(
        interval,
        new Date(Date.UTC(2023, 2, 18, 8, 31, 5, 125)),
        new Date(Date.UTC(2026, 3, 18, 8, 31, 5, 127))
    );
    expect(range).toEqual([
        new Date(Date.UTC(2024, 0, 1, 0, 0, 0, 0)),
        new Date(Date.UTC(2025, 0, 1, 0, 0, 0, 0)),
        new Date(Date.UTC(2026, 0, 1, 0, 0, 0, 0)),
    ]);

    const ago = intervalAgo(interval, date);
    expect(ago).toEqual(new Date(Date.UTC(2022, 2, 18, 8, 31, 5, 125)));
});

test('UTC year.every', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = { unit: 'year', step: 100, utc: true };
    const date = new Date(Date.UTC(2023, 2, 18, 8, 31, 5, 125));

    const floor = intervalFloor(interval, date);
    expect(floor).toEqual(new Date(Date.UTC(2000, 0, 1, 0, 0, 0, 0)));

    const ceil = intervalCeil(interval, date);
    expect(ceil).toEqual(new Date(Date.UTC(2100, 0, 1, 0, 0, 0, 0)));

    const range = intervalRange(
        interval,
        new Date(Date.UTC(2023, 2, 18, 8, 31, 5, 125)),
        new Date(Date.UTC(2345, 11, 18, 8, 31, 5, 127))
    );
    expect(range).toEqual([
        new Date(Date.UTC(2123, 0, 1, 0, 0, 0, 0)),
        new Date(Date.UTC(2223, 0, 1, 0, 0, 0, 0)),
        new Date(Date.UTC(2323, 0, 1, 0, 0, 0, 0)),
    ]);
});

test('UTC year.every with defaultAlignment: interval', () => {
    const interval: AgTimeInterval | AgTimeIntervalUnit = { unit: 'year', step: 100, utc: true };
    const range = intervalRange(
        interval,
        new Date(Date.UTC(2023, 2, 18, 8, 31, 5, 125)),
        new Date(Date.UTC(2345, 11, 18, 8, 31, 5, 127)),
        { defaultAlignment: 'interval' }
    );
    expect(range).toEqual([
        new Date(Date.UTC(2100, 0, 1, 0, 0, 0, 0)),
        new Date(Date.UTC(2200, 0, 1, 0, 0, 0, 0)),
        new Date(Date.UTC(2300, 0, 1, 0, 0, 0, 0)),
    ]);
});

test('intervalRange throws once its render deadline has passed', () => {
    expect(() =>
        intervalRange('day', new Date(2020, 0, 1), new Date(2024, 0, 1), {
            renderDeadline: { deadline: performance.now() },
        })
    ).toThrow('Render deadline exceeded');
});
