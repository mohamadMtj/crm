import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatPersianDate,
  formatPersianDateOnly,
  formatPersianDateRange,
  formatPersianDateTime,
  formatPersianMonthKey,
  getDaysInJalaliMonth,
  jalaliToGregorianDateOnly,
  parseJalaliInputToDateOnly,
} from '../src/lib/utils/date.js';

test('Jalali formatting: known Iranian dates, Nowruz, month boundaries & leap years', () => {
  const cases = [
    ['2024-03-19', '۱۴۰۲/۱۲/۲۹'], // end of non-leap 1402
    ['2024-03-20', '۱۴۰۳/۰۱/۰۱'], // Nowruz 1403 (leap year)
    ['2025-03-20', '۱۴۰۳/۱۲/۳۰'], // Esfand 30 leap day 1403
    ['2025-03-21', '۱۴۰۴/۰۱/۰۱'], // Nowruz 1404
    ['2026-03-20', '۱۴۰۴/۱۲/۲۹'], // end of non-leap 1404
    ['2026-03-21', '۱۴۰۵/۰۱/۰۱'], // Nowruz 1405
    ['2026-09-22', '۱۴۰۵/۰۶/۳۱'], // last day of 31-day Shahrivar
    ['2026-09-23', '۱۴۰۵/۰۷/۰۱'], // first day of 30-day Mehr
    ['2026-12-26', '۱۴۰۵/۱۰/۰۵'],
    ['2026-12-27', '۱۴۰۵/۱۰/۰۶'],
    ['2026-12-31', '۱۴۰۵/۱۰/۱۰'],
    ['2027-01-01', '۱۴۰۵/۱۰/۱۱'],
  ];

  for (const [greg, expected] of cases) {
    const out = formatPersianDateOnly(greg);
    assert.equal(out, expected, `Expected ${greg} -> ${expected}, got ${out}`);
    // Ensure strictly Persian digits (no Arabic-Indic ٠-٩)
    assert.ok(!/[٠-٩]/.test(out), `Output ${out} must use Persian digits`);
  }

  assert.equal(formatPersianDateRange('2026-12-20', '2026-12-27'), '۱۴۰۵/۰۹/۲۹ تا ۱۴۰۵/۱۰/۰۶');
  assert.equal(formatPersianMonthKey('2026-12'), 'آذر ۱۴۰۵');
});

test('Jalali formatting: Asia/Tehran midnight boundaries vs UTC', () => {
  assert.equal(formatPersianDateTime('2026-12-26T20:29:59.000Z'), '۱۴۰۵/۱۰/۰۵ - ۲۳:۵۹');
  assert.equal(formatPersianDateTime('2026-12-26T20:30:00.000Z'), '۱۴۰۵/۱۰/۰۶ - ۰۰:۰۰');
  assert.equal(formatPersianDateTime('2026-12-26T23:59:59.000Z'), '۱۴۰۵/۱۰/۰۶ - ۰۳:۲۹');
  assert.equal(formatPersianDateTime('2026-12-27T00:00:00.000Z'), '۱۴۰۵/۱۰/۰۶ - ۰۳:۳۰');

  assert.equal(formatPersianDate('2026-12-26T20:29:59.000Z'), '۱۴۰۵/۱۰/۰۵');
  assert.equal(formatPersianDate('2026-12-26T20:30:00.000Z'), '۱۴۰۵/۱۰/۰۶');

  // Nowruz instant in Tehran midnight boundary
  assert.equal(formatPersianDateTime('2026-03-20T20:29:59.000Z'), '۱۴۰۴/۱۲/۲۹ - ۲۳:۵۹');
  assert.equal(formatPersianDateTime('2026-03-20T20:30:00.000Z'), '۱۴۰۵/۰۱/۰۱ - ۰۰:۰۰');
});

test('Jalali input parsing, round-trip & month length checks via native Intl', () => {
  assert.equal(getDaysInJalaliMonth(1405, 1), 31);
  assert.equal(getDaysInJalaliMonth(1405, 6), 31);
  assert.equal(getDaysInJalaliMonth(1405, 7), 30);
  assert.equal(getDaysInJalaliMonth(1405, 11), 30);
  assert.equal(getDaysInJalaliMonth(1402, 12), 29);
  assert.equal(getDaysInJalaliMonth(1403, 12), 30);
  assert.equal(getDaysInJalaliMonth(1404, 12), 29);

  // Persian, Arabic, and Latin digits all parse identically to canonical YYYY-MM-DD
  assert.equal(parseJalaliInputToDateOnly('۱۴۰۵/۱۰/۰۶'), '2026-12-27');
  assert.equal(parseJalaliInputToDateOnly('١٤٠٥/١٠/٠٦'), '2026-12-27');
  assert.equal(parseJalaliInputToDateOnly('1405-10-06'), '2026-12-27');
  assert.equal(parseJalaliInputToDateOnly('1403/12/30'), '2025-03-20');
  assert.equal(parseJalaliInputToDateOnly('1405/01/01'), '2026-03-21');

  // Invalid dates rejected cleanly
  assert.equal(jalaliToGregorianDateOnly(1404, 12, 30), null); // non-leap year
  assert.equal(jalaliToGregorianDateOnly(1405, 7, 31), null);  // Mehr has 30 days
  assert.equal(jalaliToGregorianDateOnly(1405, 13, 1), null);
  assert.equal(parseJalaliInputToDateOnly('not-a-date'), null);
});
