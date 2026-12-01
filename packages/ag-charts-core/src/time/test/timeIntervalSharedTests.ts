// Shared by each time-interval suite and its `*USTimezone` twin; dates are local, so they hold in both timezones.
// Uses vitest globals: this folder is outside the not-to-dev-dep dependency-cruiser exemptions.
import type { AgTimeInterval, AgTimeIntervalUnit } from 'ag-charts-types';

import { intervalAgo, intervalCeil, intervalFloor, intervalRange } from '../timeInterval';

type Interval = AgTimeInterval | AgTimeIntervalUnit;

interface IntervalCase {
    name: string;
    interval: Interval;
    date: Date;
    floor: Date;
    ceil: Date;
    range: { start: Date; stop: Date; expected: Date[] };
    ago: Date;
}

interface RangeCase {
    name: string;
    interval: Interval;
    start: Date;
    stop: Date;
    params?: { defaultAlignment: 'interval' };
    expected: Date[];
}

function testIntervalCases(cases: IntervalCase[]) {
    it.each(cases.map((c) => [c.name, c] as const))('%s', (_name, { interval, date, floor, ceil, range, ago }) => {
        expect(intervalFloor(interval, date)).toEqual(floor);
        expect(intervalCeil(interval, date)).toEqual(ceil);
        expect(intervalRange(interval, range.start, range.stop)).toEqual(range.expected);
        expect(intervalAgo(interval, date)).toEqual(ago);
    });
}

function testRangeCases(cases: RangeCase[]) {
    it.each(cases.map((c) => [c.name, c] as const))('%s', (_name, { interval, start, stop, params, expected }) => {
        expect(intervalRange(interval, start, stop, params)).toEqual(expected);
    });
}

export function testDayIntervals() {
    testIntervalCases([
        {
            name: 'day',
            interval: 'day',
            date: new Date(2023, 0, 18, 8, 31, 5, 100),
            floor: new Date(2023, 0, 18, 0, 0, 0, 0),
            ceil: new Date(2023, 0, 19, 0, 0, 0, 0),
            range: {
                start: new Date(2023, 0, 18, 8, 31, 5, 100),
                stop: new Date(2023, 0, 21, 8, 31, 5, 100),
                expected: [
                    new Date(2023, 0, 19, 0, 0, 0, 0),
                    new Date(2023, 0, 20, 0, 0, 0, 0),
                    new Date(2023, 0, 21, 0, 0, 0, 0),
                ],
            },
            ago: new Date(2023, 0, 17, 8, 31, 5, 100),
        },
        {
            name: 'day.every',
            interval: { unit: 'day', step: 2 },
            date: new Date(2023, 0, 17, 8, 31, 5, 100),
            floor: new Date(2023, 0, 17, 0, 0, 0, 0),
            ceil: new Date(2023, 0, 19, 0, 0, 0, 0),
            range: {
                start: new Date(2023, 0, 17, 8, 31, 5, 100),
                stop: new Date(2023, 0, 23, 21, 31, 5, 100),
                expected: [
                    new Date(2023, 0, 19, 0, 0, 0, 0),
                    new Date(2023, 0, 21, 0, 0, 0, 0),
                    new Date(2023, 0, 23, 0, 0, 0, 0),
                ],
            },
            ago: new Date(2023, 0, 15, 8, 31, 5, 100),
        },
    ]);
    testRangeCases([
        {
            name: 'day.every with defaultAlignment: interval',
            interval: { unit: 'day', step: 2 },
            start: new Date(2023, 0, 17, 8, 31, 5, 100),
            stop: new Date(2023, 0, 23, 21, 31, 5, 100),
            params: { defaultAlignment: 'interval' },
            expected: [
                new Date(2023, 0, 19, 0, 0, 0, 0),
                new Date(2023, 0, 21, 0, 0, 0, 0),
                new Date(2023, 0, 23, 0, 0, 0, 0),
            ],
        },
        {
            name: 'day.every stick to a date',
            interval: { unit: 'day', step: 5, epoch: new Date(2023, 1, 2) },
            start: new Date(2023, 1, 1),
            stop: new Date(2023, 1, 28),
            expected: [
                new Date(2023, 1, 2),
                new Date(2023, 1, 7),
                new Date(2023, 1, 12),
                new Date(2023, 1, 17),
                new Date(2023, 1, 22),
                new Date(2023, 1, 27),
            ],
        },
        {
            name: 'day.every stick to a different date',
            interval: { unit: 'day', step: 5, epoch: new Date(2023, 1, 4) },
            start: new Date(2023, 1, 1),
            stop: new Date(2023, 1, 28),
            expected: [
                new Date(2023, 1, 4),
                new Date(2023, 1, 9),
                new Date(2023, 1, 14),
                new Date(2023, 1, 19),
                new Date(2023, 1, 24),
            ],
        },
    ]);
}

export function testHourIntervals() {
    testIntervalCases([
        {
            name: 'hour',
            interval: 'hour',
            date: new Date(2023, 0, 18, 8, 31, 5, 100),
            floor: new Date(2023, 0, 18, 8, 0, 0, 0),
            ceil: new Date(2023, 0, 18, 9, 0, 0, 0),
            range: {
                start: new Date(2023, 0, 18, 8, 31, 5, 100),
                stop: new Date(2023, 0, 18, 11, 31, 5, 100),
                expected: [
                    new Date(2023, 0, 18, 9, 0, 0, 0),
                    new Date(2023, 0, 18, 10, 0, 0, 0),
                    new Date(2023, 0, 18, 11, 0, 0, 0),
                ],
            },
            ago: new Date(2023, 0, 18, 7, 31, 5, 100),
        },
        {
            name: 'hour.every',
            interval: { unit: 'hour', step: 5, epoch: new Date(2023, 0, 18) },
            date: new Date(2023, 0, 18, 8, 31, 5, 100),
            floor: new Date(2023, 0, 18, 5, 0, 0, 0),
            ceil: new Date(2023, 0, 18, 10, 0, 0, 0),
            range: {
                start: new Date(2023, 0, 18, 8, 31, 5, 100),
                stop: new Date(2023, 0, 18, 21, 31, 5, 100),
                expected: [
                    new Date(2023, 0, 18, 10, 0, 0, 0),
                    new Date(2023, 0, 18, 15, 0, 0, 0),
                    new Date(2023, 0, 18, 20, 0, 0, 0),
                ],
            },
            ago: new Date(2023, 0, 18, 3, 31, 5, 100),
        },
    ]);

    const today = new Date();
    const year = today.getFullYear();
    const month = today.getMonth();
    const date = today.getDate();
    testRangeCases([
        {
            name: 'hour.every with defaultAlignment: interval',
            interval: { unit: 'hour', step: 4 },
            start: new Date(year, month, date, 8, 31, 5, 100),
            stop: new Date(year, month, date, 21, 31, 5, 100),
            params: { defaultAlignment: 'interval' },
            expected: [
                new Date(year, month, date, 12, 0, 0, 0),
                new Date(year, month, date, 16, 0, 0, 0),
                new Date(year, month, date, 20, 0, 0, 0),
            ],
        },
    ]);
}

/** `sunday` is a weekly `day` interval whose epoch is a Sunday; each twin builds its own epoch. */
export function testSundayIntervals(sunday: AgTimeInterval) {
    it.each([
        // 7 == August
        new Date(2019, 7, 18, 15, 10, 5, 100),
        new Date(2019, 7, 19, 15, 10, 5, 100),
        new Date(2019, 7, 20, 15, 10, 5, 100),
        new Date(2019, 7, 21, 15, 10, 5, 100),
        new Date(2019, 7, 22, 15, 10, 5, 100),
        new Date(2019, 7, 23, 15, 10, 5, 100),
        new Date(2019, 7, 24, 15, 10, 5, 100),
    ])('sunday.get/floor for %s', (date) => {
        expect(intervalFloor(sunday, date)).toEqual(new Date(2019, 7, 18, 0, 0, 0, 0));
    });

    it('sunday.get/floor twice', () => {
        const sundayDate = intervalFloor(sunday, new Date(2019, 7, 23, 15, 10, 5, 100));
        expect(sundayDate).toEqual(intervalFloor(sunday, sundayDate));
    });

    it('sunday.range', () => {
        const d0 = new Date(2019, 7, 23, 15, 10, 5, 100);
        const d1 = new Date(2019, 8, 27, 10, 12, 2, 700);
        expect(intervalRange(sunday, d0, d1)).toEqual([
            new Date(2019, 7, 25, 0, 0, 0, 0),
            new Date(2019, 8, 1, 0, 0, 0, 0),
            new Date(2019, 8, 8, 0, 0, 0, 0),
            new Date(2019, 8, 15, 0, 0, 0, 0),
            new Date(2019, 8, 22, 0, 0, 0, 0),
        ]);
    });
}
