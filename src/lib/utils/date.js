export const DEFAULT_TIMEZONE = 'Asia/Tehran';

const DAY_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_KEY_REGEX = /^\d{4}-\d{2}$/;
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

function toLatinDigits(value) {
  return String(value ?? '')
    .replace(/[۰-۹]/g, (ch) => String(PERSIAN_DIGITS.indexOf(ch)))
    .replace(/[٠-٩]/g, (ch) => String(ARABIC_DIGITS.indexOf(ch)));
}

export function toPersianDigits(value) {
  return String(value ?? '').replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

function getPersianPartsFormatter(timeZone = DEFAULT_TIMEZONE, includeTime = false) {
  const options = {
    timeZone,
    calendar: 'persian',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  };
  if (includeTime) {
    options.hour = '2-digit';
    options.minute = '2-digit';
    options.hourCycle = 'h23';
  }
  return new Intl.DateTimeFormat('en-US', options);
}

function readPart(parts, type) {
  return parts.find((p) => p.type === type)?.value || '';
}

export function isValidDateOnly(value) {
  if (typeof value !== 'string' || !DAY_DATE_REGEX.test(value)) {
    return false;
  }
  const [yearStr, monthStr, dayStr] = value.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }

  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

export function getTodayInTimezone(timeZone = DEFAULT_TIMEZONE, date = new Date()) {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = formatter.formatToParts(date);
    const year = readPart(parts, 'year');
    const month = readPart(parts, 'month');
    const day = readPart(parts, 'day');
    if (year && month && day) {
      return `${year}-${month}-${day}`;
    }
    return formatter.format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function compareDateOnly(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function addDaysToDateOnly(dateOnlyStr, deltaDays) {
  if (!isValidDateOnly(dateOnlyStr)) {
    throw new Error(`Invalid dateOnly string: ${dateOnlyStr}`);
  }
  const [y, m, d] = dateOnlyStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function diffDaysInclusive(dateFrom, dateTo) {
  const [y1, m1, d1] = dateFrom.split('-').map(Number);
  const [y2, m2, d2] = dateTo.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.floor((t2 - t1) / 86400000) + 1;
}

function getJalaliPartsFromDateObject(dateObj, timeZone = DEFAULT_TIMEZONE, includeTime = false) {
  const parts = getPersianPartsFormatter(timeZone, includeTime).formatToParts(dateObj);
  const year = Number(readPart(parts, 'year'));
  const month = Number(readPart(parts, 'month'));
  const day = Number(readPart(parts, 'day'));
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return null;
  }
  if (!includeTime) {
    return { year, month, day };
  }
  const hour = readPart(parts, 'hour');
  const minute = readPart(parts, 'minute');
  return { year, month, day, hour, minute };
}

export function getJalaliParts(dateOnlyOrIso, timeZone = DEFAULT_TIMEZONE) {
  if (!dateOnlyOrIso) return null;
  const dateObj = isValidDateOnly(dateOnlyOrIso)
    ? new Date(`${dateOnlyOrIso}T12:00:00.000Z`)
    : new Date(dateOnlyOrIso);
  if (Number.isNaN(dateObj.getTime())) return null;
  return getJalaliPartsFromDateObject(dateObj, timeZone, false);
}

/**
 * Formats a canonical YYYY-MM-DD date as official Iranian Solar Hijri (Jalali)
 * using native Intl.DateTimeFormat with calendar: 'persian' and Persian digits
 * (`numberingSystem: 'arabext'`), e.g. `۱۴۰۵/۱۰/۰۶`.
 */
export function formatPersianDateOnly(dateOnlyStr, timeZone = DEFAULT_TIMEZONE) {
  if (!isValidDateOnly(dateOnlyStr)) {
    if (typeof dateOnlyStr === 'string' && dateOnlyStr.includes('T')) {
      return formatPersianDate(dateOnlyStr, timeZone);
    }
    return dateOnlyStr || '—';
  }
  try {
    // Anchor at noon UTC so timezone offsets never shift the calendar day backward/forward.
    const anchor = new Date(`${dateOnlyStr}T12:00:00.000Z`);
    const parts = new Intl.DateTimeFormat('fa-IR', {
      timeZone,
      calendar: 'persian',
      numberingSystem: 'arabext',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(anchor);
    const y = readPart(parts, 'year');
    const m = readPart(parts, 'month');
    const d = readPart(parts, 'day');
    if (y && m && d) {
      return `${y}/${m}/${d}`;
    }
    return new Intl.DateTimeFormat('fa-IR', {
      timeZone,
      calendar: 'persian',
      numberingSystem: 'arabext',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(anchor);
  } catch {
    return dateOnlyStr;
  }
}

/**
 * Formats an ISO timestamp, Date object, or YYYY-MM-DD string as Jalali date (`۱۴۰۵/۱۰/۰۶`)
 * strictly in the specified timezone (`Asia/Tehran` by default).
 */
export function formatPersianDate(isoOrDate, timeZone = DEFAULT_TIMEZONE) {
  if (!isoOrDate) return '—';
  if (typeof isoOrDate === 'string' && isValidDateOnly(isoOrDate)) {
    return formatPersianDateOnly(isoOrDate, timeZone);
  }
  try {
    const dt = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
    if (Number.isNaN(dt.getTime())) return String(isoOrDate);
    const parts = new Intl.DateTimeFormat('fa-IR', {
      timeZone,
      calendar: 'persian',
      numberingSystem: 'arabext',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(dt);
    const y = readPart(parts, 'year');
    const m = readPart(parts, 'month');
    const d = readPart(parts, 'day');
    return y && m && d ? `${y}/${m}/${d}` : '—';
  } catch {
    return String(isoOrDate);
  }
}

/**
 * Formats an ISO timestamp or Date object as Jalali date + 24h Tehran time (`۱۴۰۵/۱۰/۰۶ - ۲۲:۵۵`).
 */
export function formatPersianDateTime(isoOrDate, timeZone = DEFAULT_TIMEZONE) {
  if (!isoOrDate) return '—';
  try {
    const dt = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
    if (Number.isNaN(dt.getTime())) return String(isoOrDate);
    const parts = new Intl.DateTimeFormat('fa-IR', {
      timeZone,
      calendar: 'persian',
      numberingSystem: 'arabext',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(dt);
    const y = readPart(parts, 'year');
    const m = readPart(parts, 'month');
    const d = readPart(parts, 'day');
    const hh = readPart(parts, 'hour');
    const mm = readPart(parts, 'minute');
    if (y && m && d && hh && mm) {
      return `${y}/${m}/${d} - ${hh}:${mm}`;
    }
    return `${formatPersianDate(dt, timeZone)}`;
  } catch {
    return String(isoOrDate);
  }
}

export function formatPersianDateRange(startDate, endDate, timeZone = DEFAULT_TIMEZONE) {
  return `${formatPersianDateOnly(startDate, timeZone)} تا ${formatPersianDateOnly(endDate, timeZone)}`;
}

export function formatPersianMonthKey(monthKey, timeZone = DEFAULT_TIMEZONE) {
  if (typeof monthKey !== 'string' || !MONTH_KEY_REGEX.test(monthKey)) {
    return monthKey || '—';
  }
  try {
    const anchor = new Date(`${monthKey}-15T12:00:00.000Z`);
    const parts = new Intl.DateTimeFormat('fa-IR', {
      timeZone,
      calendar: 'persian',
      numberingSystem: 'arabext',
      year: 'numeric',
      month: 'long',
    }).formatToParts(anchor);
    const month = readPart(parts, 'month');
    const year = readPart(parts, 'year');
    if (month && year) {
      return `${month} ${year}`;
    }
    return formatPersianDateOnly(`${monthKey}-15`, timeZone).slice(0, 7);
  } catch {
    return monthKey;
  }
}

export function getPersianMonthName(monthNumber) {
  const names = [
    'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
    'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند',
  ];
  return names[monthNumber - 1] || '';
}

/**
 * Converts an official Iranian Solar Hijri date (jy, jm, jd) to canonical Gregorian YYYY-MM-DD
 * using native Intl.DateTimeFormat with calendar: 'persian' (zero manual conversion tables).
 * Returns null for invalid dates (e.g. Esfand 30 in a non-leap year).
 */
export function jalaliToGregorianDateOnly(jy, jm, jd, timeZone = DEFAULT_TIMEZONE) {
  if (!Number.isInteger(jy) || !Number.isInteger(jm) || !Number.isInteger(jd)) return null;
  if (jy < 1300 || jy > 1500 || jm < 1 || jm > 12 || jd < 1 || jd > 31) return null;

  // Approximate Gregorian anchor (Nowruz is around March 20/21).
  let ms = Date.UTC(jy + 621, 2, 20, 12, 0, 0) + ((jm - 1) * 30.436875 + (jd - 1)) * 86400000;
  let dayMs = Math.round(ms / 86400000) * 86400000 + 43200000; // anchor at 12:00 UTC

  for (let i = 0; i < 8; i += 1) {
    const dt = new Date(dayMs);
    const p = getJalaliPartsFromDateObject(dt, timeZone, false);
    if (!p) return null;
    if (p.year === jy && p.month === jm && p.day === jd) {
      return dt.toISOString().slice(0, 10);
    }
    const diff = (jy - p.year) * 365 + (jm - p.month) * 30 + (jd - p.day);
    if (diff === 0) break;
    // Step by approximate difference, clamped to avoid oscillation near month/year edges.
    const stepDays = Math.abs(diff) <= 3 ? Math.sign(diff) : diff;
    dayMs += stepDays * 86400000;
  }

  return null;
}

export function getDaysInJalaliMonth(jy, jm, timeZone = DEFAULT_TIMEZONE) {
  if (jm >= 1 && jm <= 6) return 31;
  if (jm >= 7 && jm <= 11) return 30;
  if (jm === 12) {
    return jalaliToGregorianDateOnly(jy, 12, 30, timeZone) ? 30 : 29;
  }
  return 0;
}

/**
 * Parses user-typed Jalali date input (Persian/Arabic/English digits, `YYYY/MM/DD`, `YYYY-MM-DD`, `YYYY.MM.DD`)
 * into canonical Gregorian `YYYY-MM-DD`. Returns `null` if invalid.
 */
export function parseJalaliInputToDateOnly(rawInput, timeZone = DEFAULT_TIMEZONE) {
  if (rawInput === null || rawInput === undefined) return null;
  const cleaned = toLatinDigits(rawInput).trim();
  if (!cleaned) return null;

  const match = cleaned.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/);
  if (!match) return null;

  const jy = Number(match[1]);
  const jm = Number(match[2]);
  const jd = Number(match[3]);
  return jalaliToGregorianDateOnly(jy, jm, jd, timeZone);
}

export function formatToman(amount) {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) {
    return '—';
  }
  try {
    return `${new Intl.NumberFormat('fa-IR').format(Math.trunc(amount))} تومان`;
  } catch {
    return `${Math.trunc(amount).toLocaleString('en-US')} تومان`;
  }
}

export function formatDurationSeconds(totalSeconds) {
  if (typeof totalSeconds !== 'number' || !Number.isFinite(totalSeconds) || totalSeconds < 0) {
    return '—';
  }
  const sec = Math.floor(totalSeconds);
  const hours = Math.floor(sec / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  const remaining = sec % 60;

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(remaining).padStart(2, '0')}`;
  }
  return `${minutes}:${String(remaining).padStart(2, '0')}`;
}
