import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isInPeriod, listMonths, listYears, monthName, readPeriod, writePeriod } from '../js/periods.js';

// Mid-month dates, so the time zone the tests run in can't move them to another month.
const pair = publishedAt => ({ picture: { publishedAt } });
const PAIRS = [pair('2026-11-15T12:00:00Z'), pair('2026-03-15T12:00:00Z'), pair('2026-03-16T12:00:00Z'), pair('2024-07-15T12:00:00Z')];

test('the period is read from the query string, a month only with its year', () => {
    assert.deepEqual(readPeriod('?y=2026&m=3'), { year: 2026, month: 3 });
    assert.deepEqual(readPeriod('?m=3'), { year: null, month: null });
    assert.deepEqual(readPeriod('?y=26&m=13'), { year: null, month: null });
    assert.deepEqual(readPeriod('?y=2026&m=13'), { year: 2026, month: null });
});

test('writing the period keeps the other parameters', () => {
    assert.equal(writePeriod('?debug=1&y=2020&m=1', { year: 2026, month: 11 }), '?debug=1&y=2026&m=11');
    assert.equal(writePeriod('?y=2026&m=11', { year: null, month: null }), '');
    assert.equal(writePeriod('', { year: 2026, month: null }), '?y=2026');
});

test('pairs are filtered by year and month', () => {
    assert.equal(PAIRS.filter(p => isInPeriod(p, { year: null, month: null })).length, 4);
    assert.equal(PAIRS.filter(p => isInPeriod(p, { year: 2026, month: null })).length, 3);
    assert.equal(PAIRS.filter(p => isInPeriod(p, { year: 2026, month: 3 })).length, 2);
    assert.equal(PAIRS.filter(p => isInPeriod(p, { year: 2025, month: null })).length, 0);
});

test('years come newest first and months in calendar order with their counts', () => {
    assert.deepEqual(listYears(PAIRS), [2026, 2024]);
    const months = listMonths(PAIRS, 2026);
    assert.equal(months.length, 12);
    assert.deepEqual(months.filter(({ count }) => count > 0), [{ month: 3, count: 2 }, { month: 11, count: 1 }]);
    assert.equal(monthName(3), 'Mar');
});
