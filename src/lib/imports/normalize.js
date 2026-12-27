import { isValidDateOnly } from '../utils/date.js';

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export function normalizeDigits(input) {
  if (input === null || input === undefined) return '';
  return String(input)
    .replace(/[۰-۹]/g, (ch) => String(PERSIAN_DIGITS.indexOf(ch)))
    .replace(/[٠-٩]/g, (ch) => String(ARABIC_DIGITS.indexOf(ch)));
}

export function normalizePersianText(input) {
  if (input === null || input === undefined) return '';
  return normalizeDigits(String(input))
    .replace(/\u200c/g, ' ') // ZWNJ to space for matching consistency
    .replace(/\u200f|\u200e/g, '') // RLM/LRM marks
    .replace(/\u0640/g, '') // tatweel
    .replace(/ي/g, 'ی')
    .replace(/ى/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ة/g, 'ه')
    .replace(/أ|إ|آ/g, 'ا')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ی')
    .replace(/\s+/g, ' ')
    .trim();
}

// Standard Jalali (Solar Hijri) <-> Gregorian conversion (no external dependencies)
function div(a, b) {
  return ~~(a / b);
}

function jalCal(jy) {
  const breaks = [
    -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181,
    1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178,
  ];
  const gy = jy + 621;
  let leapJ = -14;
  let jp = breaks[0];
  let jump = 0;

  for (let i = 1; i < breaks.length; i += 1) {
    const jm = breaks[i];
    jump = jm - jp;
    if (jy < jm) break;
    leapJ = leapJ + div(jump, 33) * 8 + div(jump % 33, 4);
    jp = jm;
  }

  let n = jy - jp;
  leapJ = leapJ + div(n, 33) * 8 + div((n % 33) + 3, 4);
  if (jump % 33 === 4 && jump - n === 4) {
    leapJ += 1;
  }

  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;

  if (jump - n < 6) {
    n = n - jump + div(jump + 4, 33) * 33;
  }
  let leap = (((n + 1) % 33) - 1) % 4;
  if (leap === -1) leap = 4;

  return { leap, gy, march };
}

function g2d(gy, gm, gd) {
  let d =
    div((gy + div(gm - 8, 6) + 100100) * 1461, 4) +
    div(153 * ((gm + 9) % 12) + 2, 5) +
    gd -
    34840408;
  d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
  return d;
}

function d2g(jdn) {
  let j = 4 * jdn + 139361631;
  j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = div((j % 1461), 4) * 5 + 308;
  const gd = div((i % 153), 5) + 1;
  const gm = (div(i, 153) % 12) + 1;
  const gy = div(j, 1461) - 100100 + div(8 - gm, 6);
  return { gy, gm, gd };
}

export function isValidJalaliDate(jy, jm, jd) {
  if (!Number.isInteger(jy) || !Number.isInteger(jm) || !Number.isInteger(jd)) return false;
  if (jy < 1300 || jy > 1500 || jm < 1 || jm > 12 || jd < 1) return false;
  if (jm <= 6) return jd <= 31;
  if (jm <= 11) return jd <= 30;
  const { leap } = jalCal(jy);
  return jd <= (leap === 0 ? 30 : 29);
}

export function parseJalaliToGregorian(jy, jm, jd) {
  if (!isValidJalaliDate(jy, jm, jd)) return null;
  const { gy, march } = jalCal(jy);
  const jdn =
    g2d(gy, 3, march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
  const g = d2g(jdn);
  const formatted = `${String(g.gy).padStart(4, '0')}-${String(g.gm).padStart(2, '0')}-${String(g.gd).padStart(2, '0')}`;
  return isValidDateOnly(formatted) ? formatted : null;
}

export function normalizeReportDate(rawInput) {
  const raw = rawInput === null || rawInput === undefined ? '' : String(rawInput).trim();
  if (!raw) {
    return {
      value: null,
      raw: '',
      calendar: null,
      status: 'missing',
      warning: 'تاریخ گزارش یافت نشد.',
    };
  }

  const normalized = normalizeDigits(raw);

  // Match YYYY/MM/DD, YYYY-MM-DD, YYYY.MM.DD
  const fullMatch = normalized.match(/(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/);
  if (fullMatch) {
    const y = Number(fullMatch[1]);
    const m = Number(fullMatch[2]);
    const d = Number(fullMatch[3]);

    // Jalali years in modern sales reports are 1300-1500
    if (y >= 1300 && y <= 1500) {
      const greg = parseJalaliToGregorian(y, m, d);
      if (greg) {
        return {
          value: greg,
          raw,
          calendar: 'jalali',
          status: 'extracted',
          warning: null,
        };
      }
      return {
        value: null,
        raw,
        calendar: 'jalali',
        status: 'ambiguous',
        warning: `تاریخ شمسی «${raw}» نامعتبر است؛ لطفاً بررسی و اصلاح کنید.`,
      };
    }

    // Gregorian years 1900-2100
    if (y >= 1900 && y <= 2100) {
      const candidate = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      if (isValidDateOnly(candidate)) {
        return {
          value: candidate,
          raw,
          calendar: 'gregorian',
          status: 'extracted',
          warning: null,
        };
      }
      return {
        value: null,
        raw,
        calendar: 'gregorian',
        status: 'ambiguous',
        warning: `تاریخ میلادی «${raw}» نامعتبر است؛ لطفاً بررسی و اصلاح کنید.`,
      };
    }
  }

  // Match reversed DD/MM/YYYY
  const revMatch = normalized.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);
  if (revMatch) {
    const d = Number(revMatch[1]);
    const m = Number(revMatch[2]);
    const y = Number(revMatch[3]);
    if (y >= 1300 && y <= 1500) {
      const greg = parseJalaliToGregorian(y, m, d);
      if (greg) {
        return {
          value: greg,
          raw,
          calendar: 'jalali',
          status: 'extracted',
          warning: null,
        };
      }
    }
  }

  return {
    value: null,
    raw,
    calendar: null,
    status: 'ambiguous',
    warning: `فرمت تاریخ «${raw}» واضح نیست؛ لطفاً تاریخ دقیق را انتخاب کنید.`,
  };
}

export function parseDurationToSeconds(rawInput) {
  const raw = rawInput === null || rawInput === undefined ? '' : String(rawInput).trim();
  if (!raw) {
    return {
      value: null,
      raw: '',
      status: 'missing',
      warning: 'مدت مکالمه یافت نشد.',
    };
  }

  const normalized = normalizePersianText(raw).toLowerCase();

  // HH:MM:SS
  const hmsMatch = normalized.match(/(\d{1,2})\s*:\s*(\d{1,2})\s*:\s*(\d{1,2})/);
  if (hmsMatch) {
    const h = Number(hmsMatch[1]);
    const m = Number(hmsMatch[2]);
    const s = Number(hmsMatch[3]);
    if (m < 60 && s < 60) {
      return { value: h * 3600 + m * 60 + s, raw, status: 'extracted', warning: null };
    }
    return {
      value: null,
      raw,
      status: 'ambiguous',
      warning: `مدت مکالمه «${raw}» نامعتبر است.`,
    };
  }

  // MM:SS
  const msMatch = normalized.match(/(\d{1,3})\s*:\s*(\d{1,2})/);
  if (msMatch) {
    const m = Number(msMatch[1]);
    const s = Number(msMatch[2]);
    if (s < 60) {
      return { value: m * 60 + s, raw, status: 'extracted', warning: null };
    }
  }

  // Persian/English unit phrases: "1 ساعت و 30 دقیقه و 15 ثانیه", "45 دقیقه", "1h 20m"
  let total = 0;
  let matchedAnyUnit = false;

  const hourMatch = normalized.match(/(\d+(?:[.,]\d+)?)\s*(?:ساعتو|ساعت|hours?|hrs?|h\b)/i);
  if (hourMatch) {
    total += Math.round(Number(hourMatch[1].replace(',', '.')) * 3600);
    matchedAnyUnit = true;
  }

  const minMatch = normalized.match(/(\d+(?:[.,]\d+)?)\s*(?:دقیقه|دقیقه ای|دقیق|minutes?|mins?|m\b)/i);
  if (minMatch) {
    total += Math.round(Number(minMatch[1].replace(',', '.')) * 60);
    matchedAnyUnit = true;
  }

  const secMatch = normalized.match(/(\d+(?:[.,]\d+)?)\s*(?:ثانیه|seconds?|secs?|s\b)/i);
  if (secMatch) {
    total += Math.round(Number(secMatch[1].replace(',', '.')));
    matchedAnyUnit = true;
  }

  if (matchedAnyUnit && Number.isFinite(total) && total >= 0) {
    return { value: total, raw, status: 'extracted', warning: null };
  }

  // Plain integer without unit is ambiguous (minutes vs seconds!)
  const bareNumber = normalized.match(/^\d+$/);
  if (bareNumber) {
    return {
      value: null,
      raw,
      status: 'ambiguous',
      warning: `واحد مدت مکالمه «${raw}» مشخص نیست (دقیقه یا ثانیه؟). لطفاً دستی وارد کنید.`,
    };
  }

  return {
    value: null,
    raw,
    status: 'ambiguous',
    warning: `مدت مکالمه «${raw}» قابل تشخیص دقیق نبود.`,
  };
}

export function parsePlainCount(rawInput, fieldLabel = 'مقدار') {
  const raw = rawInput === null || rawInput === undefined ? '' : String(rawInput).trim();
  if (!raw) {
    return { value: null, raw: '', status: 'missing', warning: `${fieldLabel} یافت نشد.` };
  }

  const normalized = normalizeDigits(raw).replace(/[,٬\s]/g, '');
  const match = normalized.match(/^\d+$/);
  if (match) {
    const value = Number(match[0]);
    if (Number.isSafeInteger(value) && value >= 0) {
      return { value, raw, status: 'extracted', warning: null };
    }
  }

  // Handle simple trailing unit words like "25 تماس" or "5 عدد"
  const withUnit = normalizeDigits(raw).match(/^(\d+)\s*(?:تماس|عدد|مورد|پرزنت|معرفی|پیگیری|فروش|calls?|pcs?)?$/i);
  if (withUnit) {
    const value = Number(withUnit[1]);
    if (Number.isSafeInteger(value) && value >= 0) {
      return { value, raw, status: 'extracted', warning: null };
    }
  }

  return {
    value: null,
    raw,
    status: 'ambiguous',
    warning: `مقدار «${raw}» برای ${fieldLabel} واضح نیست.`,
  };
}

export function parseTomanAmount(rawInput) {
  const raw = rawInput === null || rawInput === undefined ? '' : String(rawInput).trim();
  if (!raw) {
    return {
      amountToman: null,
      raw: '',
      status: 'missing',
      warning: 'مبلغ فروش مشخص نیست.',
    };
  }

  const normalized = normalizePersianText(raw).toLowerCase();

  // Reject negative numbers explicitly
  if (/^-\s*\d/.test(normalized)) {
    return {
      amountToman: null,
      raw,
      status: 'ambiguous',
      warning: `مبلغ منفی «${raw}» مجاز نیست.`,
    };
  }

  // Explicit Rial requires manual confirmation so we never silently mis-convert
  if (/(?:ریال|rial|irr)/i.test(normalized)) {
    return {
      amountToman: null,
      raw,
      status: 'ambiguous',
      warning: `واحد ریال در «${raw}» تشخیص داده شد؛ لطفاً مبلغ دقیق را به تومان تأیید کنید.`,
    };
  }

  // Explicit multiplier: million (میلیون / ملیون / م)
  const millionMatch = normalized.match(/(\d+(?:[.,/٬٫]\d+)?)\s*(?:میلیون|ملیون|million)\s*(?:تومان|تومن|toman|t)?/i);
  if (millionMatch) {
    const numStr = millionMatch[1].replace(/[٬,]/g, '').replace(/[٫/]/g, '.');
    const factor = Number(numStr);
    if (Number.isFinite(factor) && factor >= 0) {
      const computed = Math.round(factor * 1000000);
      if (Number.isSafeInteger(computed)) {
        return {
          amountToman: computed,
          raw,
          status: 'extracted',
          warning: null,
        };
      }
    }
  }

  // Explicit multiplier: thousand (هزار)
  const thousandMatch = normalized.match(/(\d+(?:[.,/٬٫]\d+)?)\s*(?:هزار|thousand|k)\s*(?:تومان|تومن|toman|t)?/i);
  if (thousandMatch) {
    const numStr = thousandMatch[1].replace(/[٬,]/g, '').replace(/[٫/]/g, '.');
    const factor = Number(numStr);
    if (Number.isFinite(factor) && factor >= 0) {
      const computed = Math.round(factor * 1000);
      if (Number.isSafeInteger(computed)) {
        return {
          amountToman: computed,
          raw,
          status: 'extracted',
          warning: null,
        };
      }
    }
  }

  // Full numeric amount with optional separators and optional Toman word
  // Supports: 6,000,000 | 6٬000٬000 | 6.000.000 | 6000000 تومان | 6000000 تومن
  // Note: avoid \b because Persian letters are not \w word characters in JS RegExp.
  const strippedUnit = normalized
    .replace(/(?:^|\s|(?<=\d))(?:تومان|تومن|toman|tm)(?=\s|$)/gi, ' ')
    .trim();

  // Check if thousands separators are dot-separated (e.g. 6.000.000) or comma-separated (6,000,000)
  const groupedMatch = strippedUnit.match(/^(\d{1,3}(?:[,٬.\s]\d{3})+|\d+)$/);
  if (groupedMatch) {
    const cleanDigits = groupedMatch[1].replace(/[,٬.\s]/g, '');
    const value = Number(cleanDigits);

    if (!Number.isSafeInteger(value) || value < 0) {
      return {
        amountToman: null,
        raw,
        status: 'ambiguous',
        warning: `مبلغ «${raw}» نامعتبر است.`,
      };
    }

    // Critical anti-assumption rule:
    // Small bare numbers like "6 تومن" or "4 تومان" or "12" are ambiguous — DO NOT assume millions!
    if (value > 0 && value < 1000) {
      return {
        amountToman: null,
        raw,
        status: 'ambiguous',
        warning: `واحد مبلغ «${raw}» مبهم است (برای مثال مشخص نیست منظور ${value} میلیون تومان است یا مبلغ دیگری). لطفاً مبلغ دقیق به تومان را تأیید کنید.`,
      };
    }

    return {
      amountToman: value,
      raw,
      status: 'extracted',
      warning: null,
    };
  }

  return {
    amountToman: null,
    raw,
    status: 'ambiguous',
    warning: `مبلغ فروش «${raw}» قابل تشخیص قطعی نبود؛ لطفاً دستی وارد کنید.`,
  };
}
