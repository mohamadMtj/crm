import { generateId } from '../utils/id.js';
import {
  normalizePersianText,
  normalizeReportDate,
  parseDurationToSeconds,
  parsePlainCount,
  parseTomanAmount,
} from './normalize.js';
import { matchAgentByText } from './agent-matcher.js';

const EXPLICIT_SEPARATOR_REGEX = /^\s*(?:[-=_*#]{3,}|•{3,})\s*$/;
const LEADING_BULLET_REGEX = /^[-*•+]\s*/;

const REPORT_TITLE_REGEX =
  /^\s*گزارش\s+(?:عملکرد\s+)?روزانه(?:\s+کارشناس(?:\s+فروش)?)?\s*$/i;

const AGENT_NAME_HEADER_REGEX =
  /^(?:نام\s*کارشناس|کارشناس\s*فروش|کارشناس|نام\s*و\s*نام\s*خانوادگی|agent\s*name|agent)\s*[:：\-]/i;

const USERNAME_HEADER_REGEX = /^(?:نام\s*کاربری|username)\s*[:：\-]/i;

const SECTION_HEADING_REGEX =
  /^(?:\d+[.)]\s*)?(?:امار\s*تماس\s*ها?|امار\s*پرزنت\s*ها?|امار\s*معرفی\s*ها?|امار\s*فروش\s*ها?|پیگیری\s*ها?|توضیحات(?:\s*\([^)]*\))?)\s*[:：\-]?\s*$/i;

const FOOTER_IGNORE_REGEX =
  /^(?:تایید\s*کارشناس|گزارش\s*فوق\s*بر\s*اساس\s*عملکرد\s*واقعی)/i;

const IGNORED_SUBMETRIC_REGEX =
  /^(?:تعداد\s*تماس\s*های\s*پاسخ\s*داده\s*شده|تعداد\s*پرزنت\s*(?:های\s*)?موفق|تعداد\s*معرفی\s*(?:های\s*)?موفق|تعداد\s*مشتریان\s*نیازمند\s*پیگیری)\s*[:：\-]/i;

const NOTE_PROMPT_REGEX =
  /^(?:مهم\s*ترین\s*اتفاق\s*یا\s*نتیجه\s*امروز|مشکلات\s*یا\s*موانع\s*فروش|برنامه\s*پیگیری\s*برای\s*روز\s*اینده)\s*[:：\-]\s*(.*)$/i;

const KNOWN_FIELD_PATTERNS = {
  agentName: /^(?:نام\s*کارشناس|کارشناس\s*فروش|کارشناس|نام\s*و\s*نام\s*خانوادگی|نام|agent\s*name|agent|name)\s*[:：\-]\s*(.*)$/i,
  username: /^(?:نام\s*کاربری|username)\s*[:：\-]\s*(.*)$/i,
  date: /^(?:تاریخ\s*گزارش|تاریخ|report\s*date|date)\s*[:：\-]\s*(.*)$/i,
  calls: /^(?:تعداد\s*کل\s*تماس(?:\s*ها|ها)?|تعداد\s*تماس(?:\s*ها|ها)?|تماس(?:\s*ها|ها)?|total\s*calls|calls)\s*[:：\-]\s*(.*)$/i,
  duration: /^(?:مجموع\s*مدت\s*(?:مکالمه|مکالمات|تماس(?:\s*ها)?)|مدت\s*(?:مکالمه|مکالمات|تماس(?:\s*ها)?)|زمان\s*(?:مکالمه|مکالمات|تماس(?:\s*ها)?)|مکالمه|total\s*call\s*duration|call\s*duration|duration)(?:\s*\([^)]*\))?\s*[:：\-]\s*(.*)$/i,
  presentations: /^(?:تعداد\s*پرزنت(?:\s*های)?\s*(?:انجام\s*شده|برگزار\s*شده)|تعداد\s*معرفی(?:\s*های)?\s*(?:انجام\s*شده|برگزار\s*شده)|تعداد\s*معرفی(?:\s*ها|ها)?|معرفی(?:\s*ها|ها)?|پرزنت(?:\s*ها|ها)?|ارائه(?:\s*ها|ها)?|presentations|demos?)\s*[:：\-]\s*(.*)$/i,
  salesCountHint: /^(?:تعداد\s*فروش(?:\s*ها|ها)?(?:\s*امروز)?|sales\s*count)\s*[:：\-]\s*(.*)$/i,
  salesTotalHint: /^(?:مجموع\s*(?:مبلغ\s*)?فروش(?:\s*امروز)?|جمع\s*(?:مبلغ\s*)?فروش(?:\s*امروز)?|کل\s*(?:مبلغ\s*)?فروش(?:\s*امروز)?|مبلغ\s*کل\s*فروش(?:\s*امروز)?|total\s*sales(?:\s*amount)?|sales\s*total)\s*[:：\-]\s*(.*)$/i,
  otherSalesPlaceholder: /^(?:سایر\s*فروش(?:\s*ها|ها)?(?:\s*\([^)]*\))?)\s*[:：\-]\s*(.*)$/i,
  salesHeader: /^(?:فروش(?:\s*ها|ها)?|اقلام\s*فروش|مبالغ\s*فروش|فروش\s*امروز|sales)\s*[:：\-]?\s*(.*)$/i,
  // Matches explicit indexed sale entries including common typo "ملبغ" for "مبلغ".
  explicitIndexedSale: /^(?:(?:مبلغ|ملبغ)\s*)?(?:فروش\s*(?:\d+|اول|دوم|سوم|چهارم|پنجم|ششم|هفتم|هشتم|نهم|دهم)|sale\s*\d+)\s*[:：\-]\s*(.*)$/i,
  bulletSaleLine: /^(?:[-*•+]|(?:\d+)[.)\-])\s*(.+)$/,
  completedFollowUps: /^(?:تعداد\s*)?(?:پیگیری(?:\s*های|های)?\s*انجام\s*شده|پیگیری\s*تکمیل\s*شده|انجام\s*شده|completed\s*follow[\s-]?ups?)\s*[:：\-]\s*(.*)$/i,
  pendingFollowUps: /^(?:تعداد\s*)?(?:پیگیری(?:\s*های|های)?\s*باقی\s*مانده|پیگیری\s*در\s*انتظار|باقی\s*مانده|pending\s*follow[\s-]?ups?)\s*[:：\-]\s*(.*)$/i,
  followUps: /^(?:(?:تعداد\s*)?کل\s*پیگیری(?:\s*ها|ها)?|تعداد\s*پیگیری(?:\s*ها|ها)?|پیگیری(?:\s*ها|ها)?|follow[\s-]?ups?)\s*[:：\-]\s*(.*)$/i,
  notes: /^(?:یادداشت(?:\s*ها|ها)?|توضیحات|توضیح|notes?)(?:\s*\([^)]*\))?\s*[:：\-]\s*(.*)$/i,
};

function stripLeadingBullet(line) {
  return line.replace(LEADING_BULLET_REGEX, '').trim();
}

function isSummaryOrNonSaleLine(normalizedText) {
  return (
    SECTION_HEADING_REGEX.test(normalizedText) ||
    FOOTER_IGNORE_REGEX.test(normalizedText) ||
    NOTE_PROMPT_REGEX.test(normalizedText) ||
    KNOWN_FIELD_PATTERNS.salesCountHint.test(normalizedText) ||
    KNOWN_FIELD_PATTERNS.salesTotalHint.test(normalizedText) ||
    /^(?:تعداد|مجموع|جمع|کل|مبلغ\s*کل|مشکلات|موانع|توضیحات|برنامه|مهم\s*ترین|تایید)/i.test(normalizedText)
  );
}

function looksLikeReportBlock(text) {
  const normalized = normalizePersianText(text);
  return /(?:کارشناس|نام|تاریخ|تماس|پرزنت|معرفی|فروش|پیگیری|agent|date|calls|sales)/i.test(
    normalized
  );
}

function hasAnyMetricLine(lines) {
  return lines.some((l) => {
    const clean = stripLeadingBullet(normalizePersianText(l));
    return (
      KNOWN_FIELD_PATTERNS.calls.test(clean) ||
      KNOWN_FIELD_PATTERNS.duration.test(clean) ||
      KNOWN_FIELD_PATTERNS.presentations.test(clean) ||
      KNOWN_FIELD_PATTERNS.salesCountHint.test(clean) ||
      KNOWN_FIELD_PATTERNS.salesTotalHint.test(clean) ||
      KNOWN_FIELD_PATTERNS.explicitIndexedSale.test(clean)
    );
  });
}

export function splitMultipleReports(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return [];
  }

  const lines = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');

  // Step 1: Split on explicit divider lines (---, ===, ***)
  const dividerChunks = [];
  let buffer = [];
  for (const line of lines) {
    if (EXPLICIT_SEPARATOR_REGEX.test(line)) {
      const joined = buffer.join('\n').trim();
      if (joined) dividerChunks.push(joined);
      buffer = [];
    } else {
      buffer.push(line);
    }
  }
  const trailing = buffer.join('\n').trim();
  if (trailing) dividerChunks.push(trailing);

  // Step 2: Inside each divider chunk, split only on genuine NEW report boundaries.
  // Keep `نام و نام خانوادگی:` and `نام کاربری:` belonging to the SAME report together!
  const finalBlocks = [];
  for (const chunk of dividerChunks) {
    const chunkLines = chunk.split('\n');
    const subBlocks = [];
    let current = [];
    let seenAgentName = false;
    let seenUsername = false;
    let seenMetrics = false;

    const flushCurrent = () => {
      const joined = current.join('\n').trim();
      if (joined) subBlocks.push(joined);
      current = [];
      seenAgentName = false;
      seenUsername = false;
      seenMetrics = false;
    };

    for (const line of chunkLines) {
      const normalizedClean = stripLeadingBullet(normalizePersianText(line));
      const isReportTitle = REPORT_TITLE_REGEX.test(normalizedClean);
      const isAgentName = AGENT_NAME_HEADER_REGEX.test(normalizedClean);
      const isUsername = USERNAME_HEADER_REGEX.test(normalizedClean);
      const isDate = KNOWN_FIELD_PATTERNS.date.test(normalizedClean);
      const isMetric =
        KNOWN_FIELD_PATTERNS.calls.test(normalizedClean) ||
        KNOWN_FIELD_PATTERNS.duration.test(normalizedClean) ||
        KNOWN_FIELD_PATTERNS.presentations.test(normalizedClean) ||
        KNOWN_FIELD_PATTERNS.salesCountHint.test(normalizedClean) ||
        KNOWN_FIELD_PATTERNS.salesTotalHint.test(normalizedClean);

      if (isReportTitle && (seenAgentName || seenUsername || seenMetrics)) {
        flushCurrent();
      } else if (isAgentName && (seenAgentName || seenMetrics)) {
        flushCurrent();
      } else if (isUsername && (seenUsername || seenMetrics)) {
        flushCurrent();
      } else if (isDate && seenMetrics) {
        flushCurrent();
      }

      current.push(line);
      if (isAgentName) seenAgentName = true;
      if (isUsername) seenUsername = true;
      if (isMetric) seenMetrics = true;
    }
    flushCurrent();

    // Step 3: If still a single chunk with multiple blank-line-separated standalone reports
    if (subBlocks.length === 1) {
      const paragraphs = subBlocks[0]
        .split(/\n\s*\n+/)
        .map((p) => p.trim())
        .filter(Boolean);

      if (
        paragraphs.length > 1 &&
        paragraphs.every(
          (p) => looksLikeReportBlock(p) && p.split('\n').length >= 2 && hasAnyMetricLine(p.split('\n'))
        )
      ) {
        finalBlocks.push(...paragraphs);
        continue;
      }
    }

    finalBlocks.push(...subBlocks);
  }

  return finalBlocks.filter((b) => b.trim().length > 0);
}

function splitInlineSalesValues(text) {
  const cleaned = text.trim();
  if (!cleaned) return [];

  // Split by Persian/English list separators: ، ; | و + (do NOT split thousands commas between digits)
  return cleaned
    .split(/(?:[،;|+]|(?:\s+و\s+)|,\s+(?=\d{1,3}[,٬.]\d{3}|\d+\s*(?:میلیون|هزار|تومان|تومن)))/i)
    .map((p) => p.trim())
    .filter(Boolean);
}

function isZeroSalesPhrase(value) {
  return /^(?:0|صفر|ندارد|نداشته|هیچ|none|no\s*sales)$/i.test(value.trim());
}

export function parseSingleReportText(rawBlock, usersList = []) {
  const lines = String(rawBlock || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n');

  const warnings = [];
  const extracted = {
    agentId: null,
    rawAgentName: '',
    rawUsername: '',
    reportDate: null,
    rawDate: '',
    totalCalls: null,
    totalCallDurationSeconds: null,
    presentations: null,
    sales: [],
    salesCount: 0,
    salesAmountToman: 0,
    salesTotalAmbiguous: false,
    salesCountHint: null,
    salesTotalHint: null,
    salesCountConflict: false,
    followUps: null,
    completedFollowUps: null,
    pendingFollowUps: null,
    notes: '',
  };

  const fieldStatus = {
    agent: 'missing',
    reportDate: 'missing',
    totalCalls: 'missing',
    totalCallDurationSeconds: 'missing',
    presentations: 'missing',
    sales: 'missing',
    followUps: 'missing',
    completedFollowUps: 'missing',
    pendingFollowUps: 'missing',
    notes: 'missing',
  };

  let inSalesSection = false;
  let inNotesSection = false;
  let noteLines = [];

  for (const originalLine of lines) {
    const trimmed = originalLine.trim();
    if (!trimmed) {
      inSalesSection = false;
      continue;
    }

    const normalizedRaw = normalizePersianText(trimmed);
    const line = stripLeadingBullet(normalizedRaw);

    if (!line || REPORT_TITLE_REGEX.test(line) || FOOTER_IGNORE_REGEX.test(line)) {
      inSalesSection = false;
      inNotesSection = false;
      continue;
    }

    // Explicit numbered/named section headings (e.g. "۳. آمار فروش", "۵. توضیحات(اختیاری)")
    if (SECTION_HEADING_REGEX.test(line)) {
      inSalesSection = /فروش/.test(line);
      inNotesSection = /توضیحات/.test(line);
      continue;
    }

    // Ignore secondary non-schema submetrics so they never overwrite primary metrics
    if (IGNORED_SUBMETRIC_REGEX.test(line)) {
      continue;
    }

    // 1. Username (kept together with full name inside the same report!)
    const usernameMatch = line.match(KNOWN_FIELD_PATTERNS.username);
    if (usernameMatch) {
      inSalesSection = false;
      inNotesSection = false;
      const candidate = usernameMatch[1].trim();
      if (candidate && !extracted.rawUsername) {
        extracted.rawUsername = candidate;
      }
      continue;
    }

    // 2. Agent full name
    const agentMatch = line.match(KNOWN_FIELD_PATTERNS.agentName);
    if (agentMatch) {
      inSalesSection = false;
      inNotesSection = false;
      const candidate = agentMatch[1].trim();
      if (candidate && !extracted.rawAgentName) {
        extracted.rawAgentName = candidate;
      }
      continue;
    }

    // 3. Date
    const dateMatch = line.match(KNOWN_FIELD_PATTERNS.date);
    if (dateMatch) {
      inSalesSection = false;
      inNotesSection = false;
      const parsedDate = normalizeReportDate(dateMatch[1].trim());
      extracted.reportDate = parsedDate.value;
      extracted.rawDate = parsedDate.raw;
      fieldStatus.reportDate = parsedDate.status;
      if (parsedDate.warning) warnings.push(parsedDate.warning);
      continue;
    }

    // 4. Calls
    const callsMatch = line.match(KNOWN_FIELD_PATTERNS.calls);
    if (callsMatch) {
      inSalesSection = false;
      inNotesSection = false;
      const val = callsMatch[1].trim();
      if (val) {
        const parsedCalls = parsePlainCount(val, 'تعداد تماس');
        extracted.totalCalls = parsedCalls.value;
        fieldStatus.totalCalls = parsedCalls.status;
        if (parsedCalls.warning) warnings.push(parsedCalls.warning);
      }
      continue;
    }

    // 5. Call duration
    const durMatch = line.match(KNOWN_FIELD_PATTERNS.duration);
    if (durMatch) {
      inSalesSection = false;
      inNotesSection = false;
      const val = durMatch[1].trim();
      if (val) {
        const parsedDur = parseDurationToSeconds(val);
        extracted.totalCallDurationSeconds = parsedDur.value;
        fieldStatus.totalCallDurationSeconds = parsedDur.status;
        if (parsedDur.warning) warnings.push(parsedDur.warning);
      }
      continue;
    }

    // 6. Presentations
    const presMatch = line.match(KNOWN_FIELD_PATTERNS.presentations);
    if (presMatch) {
      inSalesSection = false;
      inNotesSection = false;
      const val = presMatch[1].trim();
      if (val) {
        const parsedPres = parsePlainCount(val, 'معرفی / پرزنت');
        extracted.presentations = parsedPres.value;
        fieldStatus.presentations = parsedPres.status;
        if (parsedPres.warning) warnings.push(parsedPres.warning);
      }
      continue;
    }

    // 7. Sales count hint (never overwrites individual sales array!)
    const salesCountHintMatch = line.match(KNOWN_FIELD_PATTERNS.salesCountHint);
    if (salesCountHintMatch) {
      inNotesSection = false;
      const val = salesCountHintMatch[1].trim();
      if (val) {
        const parsed = parsePlainCount(val, 'تعداد فروش');
        if (parsed.value !== null) {
          extracted.salesCountHint = parsed.value;
        } else if (parsed.warning) {
          warnings.push(parsed.warning);
        }
      }
      continue;
    }

    // 8. Sales total hint (NEVER treated as an individual sale item!)
    const salesTotalHintMatch = line.match(KNOWN_FIELD_PATTERNS.salesTotalHint);
    if (salesTotalHintMatch) {
      inNotesSection = false;
      const val = salesTotalHintMatch[1].trim();
      if (val) {
        const parsed = parseTomanAmount(val);
        if (parsed.amountToman !== null) {
          extracted.salesTotalHint = parsed.amountToman;
        } else if (parsed.warning) {
          warnings.push(`مجموع اعلام‌شده در متن مبهم است: ${parsed.warning}`);
        }
      }
      continue;
    }

    // 9. "سایر فروش‌ها (در صورت وجود):" placeholder
    const otherSalesMatch = line.match(KNOWN_FIELD_PATTERNS.otherSalesPlaceholder);
    if (otherSalesMatch) {
      const val = otherSalesMatch[1].trim();
      if (val && !isZeroSalesPhrase(val)) {
        for (const itemStr of splitInlineSalesValues(val)) {
          const parsedAmount = parseTomanAmount(itemStr);
          extracted.sales.push({
            id: generateId('sal'),
            amountToman: parsedAmount.amountToman,
            raw: itemStr,
            status: parsedAmount.status,
            warning: parsedAmount.warning,
          });
          if (parsedAmount.warning) warnings.push(parsedAmount.warning);
        }
      }
      continue;
    }

    // 10. Explicit indexed sale entry (e.g. "- مبلغ فروش اول: 5.900.000", "- ملبغ فروش پنجم : 4.000.000")
    const indexedSaleMatch = line.match(KNOWN_FIELD_PATTERNS.explicitIndexedSale);
    if (indexedSaleMatch) {
      inSalesSection = true;
      inNotesSection = false;
      const val = indexedSaleMatch[1].trim();
      // Skip empty placeholders like "مبلغ فروش سوم:" or zero placeholders
      if (!val || isZeroSalesPhrase(val)) {
        continue;
      }
      const parsedAmount = parseTomanAmount(val);
      extracted.sales.push({
        id: generateId('sal'),
        amountToman: parsedAmount.amountToman,
        raw: val,
        status: parsedAmount.status,
        warning: parsedAmount.warning,
      });
      if (parsedAmount.warning) warnings.push(parsedAmount.warning);
      continue;
    }

    // 11. Completed follow-ups (checked BEFORE general follow-ups)
    const completedFuMatch = line.match(KNOWN_FIELD_PATTERNS.completedFollowUps);
    if (completedFuMatch) {
      inSalesSection = false;
      inNotesSection = false;
      const val = completedFuMatch[1].trim();
      if (val) {
        const parsed = parsePlainCount(val, 'پیگیری‌های انجام‌شده');
        extracted.completedFollowUps = parsed.value;
        fieldStatus.completedFollowUps = parsed.status;
        if (parsed.warning) warnings.push(parsed.warning);
      }
      continue;
    }

    // 12. Pending follow-ups (checked BEFORE general follow-ups)
    const pendingFuMatch = line.match(KNOWN_FIELD_PATTERNS.pendingFollowUps);
    if (pendingFuMatch) {
      inSalesSection = false;
      inNotesSection = false;
      const val = pendingFuMatch[1].trim();
      if (val) {
        const parsed = parsePlainCount(val, 'پیگیری‌های باقی‌مانده');
        extracted.pendingFollowUps = parsed.value;
        fieldStatus.pendingFollowUps = parsed.status;
        if (parsed.warning) warnings.push(parsed.warning);
      }
      continue;
    }

    // 13. General follow-ups
    const fuMatch = line.match(KNOWN_FIELD_PATTERNS.followUps);
    if (fuMatch) {
      inSalesSection = false;
      inNotesSection = false;
      const val = fuMatch[1].trim();
      if (val) {
        const parsed = parsePlainCount(val, 'پیگیری‌ها');
        extracted.followUps = parsed.value;
        fieldStatus.followUps = parsed.status;
        if (parsed.warning) warnings.push(parsed.warning);
      }
      continue;
    }

    // 14. Structured note prompt lines (never parsed as sales!)
    const notePromptMatch = line.match(NOTE_PROMPT_REGEX);
    if (notePromptMatch) {
      inSalesSection = false;
      inNotesSection = true;
      const content = notePromptMatch[1].trim();
      if (content) {
        noteLines.push(trimmed.replace(LEADING_BULLET_REGEX, ''));
      }
      continue;
    }

    // 15. Notes header
    const notesMatch = line.match(KNOWN_FIELD_PATTERNS.notes);
    if (notesMatch) {
      inSalesSection = false;
      inNotesSection = true;
      if (notesMatch[1].trim()) {
        noteLines.push(originalLine.replace(/^[^:：\-]+[:：\-]\s*/, '').trim());
      }
      continue;
    }

    // 16. Sales header / inline sales
    const salesHeaderMatch = line.match(KNOWN_FIELD_PATTERNS.salesHeader);
    if (salesHeaderMatch) {
      inSalesSection = true;
      inNotesSection = false;
      const inlineValue = salesHeaderMatch[1].trim();
      if (inlineValue) {
        if (isZeroSalesPhrase(inlineValue)) {
          fieldStatus.sales = 'extracted';
          inSalesSection = false;
        } else {
          for (const itemStr of splitInlineSalesValues(inlineValue)) {
            const parsedAmount = parseTomanAmount(itemStr);
            extracted.sales.push({
              id: generateId('sal'),
              amountToman: parsedAmount.amountToman,
              raw: itemStr,
              status: parsedAmount.status,
              warning: parsedAmount.warning,
            });
            if (parsedAmount.warning) warnings.push(parsedAmount.warning);
          }
        }
      }
      continue;
    }

    // 17. Unlabeled bullet sale amounts inside sales section (skip summaries & empty lines!)
    if (inSalesSection && !isSummaryOrNonSaleLine(line)) {
      const bulletMatch = normalizedRaw.match(KNOWN_FIELD_PATTERNS.bulletSaleLine);
      const valuePart = bulletMatch ? bulletMatch[1].trim() : line;
      if (valuePart && /\d/.test(valuePart) && !isZeroSalesPhrase(valuePart)) {
        const parsedAmount = parseTomanAmount(valuePart);
        extracted.sales.push({
          id: generateId('sal'),
          amountToman: parsedAmount.amountToman,
          raw: valuePart,
          status: parsedAmount.status,
          warning: parsedAmount.warning,
        });
        if (parsedAmount.warning) warnings.push(parsedAmount.warning);
      }
      continue;
    }

    if (inNotesSection) {
      noteLines.push(trimmed);
    }
  }

  // Notes
  if (noteLines.length > 0) {
    extracted.notes = noteLines.join('\n');
    fieldStatus.notes = 'extracted';
  }

  // Match agent: prefer explicit username when present, then full name (never auto-create accounts!)
  let matchResult = { agentId: null, status: 'missing', warning: null };
  if (extracted.rawUsername) {
    matchResult = matchAgentByText(extracted.rawUsername, usersList);
  }
  if (!matchResult.agentId && extracted.rawAgentName) {
    const nameMatch = matchAgentByText(extracted.rawAgentName, usersList);
    if (nameMatch.agentId || !extracted.rawUsername) {
      matchResult = nameMatch;
    }
  }
  if (!extracted.rawAgentName && extracted.rawUsername) {
    extracted.rawAgentName = extracted.rawUsername;
  }

  extracted.agentId = matchResult.agentId;
  fieldStatus.agent =
    matchResult.status === 'matched'
      ? 'extracted'
      : matchResult.status === 'ambiguous'
      ? 'ambiguous'
      : 'missing';
  if (matchResult.warning) warnings.push(matchResult.warning);

  // Recalculate sales totals strictly from explicitly entered individual entries
  const hasAmbiguousSale = extracted.sales.some(
    (s) => s.amountToman === null || s.status === 'ambiguous' || s.status === 'missing'
  );
  const resolvedSales = extracted.sales.filter((s) => typeof s.amountToman === 'number');

  extracted.salesTotalAmbiguous = hasAmbiguousSale;
  extracted.salesCount = extracted.sales.length;
  extracted.salesAmountToman = hasAmbiguousSale
    ? null
    : resolvedSales.reduce((sum, s) => sum + s.amountToman, 0);

  if (hasAmbiguousSale) {
    fieldStatus.sales = 'ambiguous';
  } else if (extracted.sales.length > 0) {
    fieldStatus.sales = 'extracted';
  } else if (fieldStatus.sales !== 'extracted') {
    if (extracted.salesCountHint === 0) {
      fieldStatus.sales = 'extracted';
      extracted.salesAmountToman = 0;
    } else if (extracted.salesTotalHint !== null && extracted.salesTotalHint > 0) {
      fieldStatus.sales = 'ambiguous';
      extracted.salesTotalAmbiguous = true;
      extracted.salesAmountToman = null;
      warnings.push(
        `مجموع فروش (${extracted.salesTotalHint.toLocaleString('en-US')} تومان) در متن آمده اما اقلام مجزای فروش تفکیک نشده‌اند. لطفاً هر فروش را جداگانه وارد کنید.`
      );
    } else if (extracted.salesCountHint !== null && extracted.salesCountHint > 0) {
      fieldStatus.sales = 'ambiguous';
      extracted.salesTotalAmbiguous = true;
      extracted.salesAmountToman = null;
      warnings.push(
        `تعداد فروش (${extracted.salesCountHint}) ذکر شده اما مبالغ تک‌تک فروش‌ها یافت نشد.`
      );
    } else {
      fieldStatus.sales = 'missing';
    }
  }

  // Cross-check hints against extracted sales (flag for manual review instead of silently overriding!)
  if (
    extracted.salesCountHint !== null &&
    extracted.sales.length > 0 &&
    extracted.salesCountHint !== extracted.sales.length
  ) {
    extracted.salesCountConflict = true;
    fieldStatus.sales = 'ambiguous';
    warnings.push(
      `تعداد فروش ذکرشده در متن (${extracted.salesCountHint}) با تعداد اقلام استخراج‌شده (${extracted.sales.length}) متفاوت است.`
    );
  }
  if (
    extracted.salesTotalHint !== null &&
    !hasAmbiguousSale &&
    extracted.sales.length > 0 &&
    extracted.salesTotalHint !== extracted.salesAmountToman
  ) {
    warnings.push(
      `مجموع فروش ذکرشده در متن (${extracted.salesTotalHint.toLocaleString('en-US')} تومان) با جمع اقلام فروش (${extracted.salesAmountToman.toLocaleString('en-US')} تومان) برابر نیست.`
    );
  }

  const uniqueWarnings = [...new Set(warnings)];

  return {
    rawText: String(rawBlock || '').trim(),
    extractedData: extracted,
    fieldStatus,
    agentMatch: matchResult,
    warnings: uniqueWarnings,
    validationErrors: computeDraftValidationErrors(extracted),
  };
}

export function computeDraftValidationErrors(extractedData) {
  const errors = [];
  if (!extractedData.agentId) {
    errors.push('کارشناس مشخص نشده است.');
  }
  if (!extractedData.reportDate) {
    errors.push('تاریخ گزارش مشخص یا معتبر نیست.');
  }
  if (extractedData.totalCalls === null || extractedData.totalCalls === undefined) {
    errors.push('تعداد تماس نامشخص است.');
  }
  if (
    extractedData.totalCallDurationSeconds === null ||
    extractedData.totalCallDurationSeconds === undefined
  ) {
    errors.push('مدت مکالمه نامشخص است.');
  }
  if (extractedData.presentations === null || extractedData.presentations === undefined) {
    errors.push('تعداد معرفی / پرزنت نامشخص است.');
  }
  if (Array.isArray(extractedData.sales)) {
    extractedData.sales.forEach((sale, idx) => {
      if (typeof sale.amountToman !== 'number' || !Number.isInteger(sale.amountToman) || sale.amountToman < 0) {
        errors.push(`مبلغ فروش ${idx + 1} مبهم یا نامعتبر است.`);
      }
    });
  }
  if (extractedData.salesTotalAmbiguous) {
    errors.push('مبالغ فروش نیاز به تأیید دستی دارند.');
  }
  if (extractedData.salesCountConflict) {
    errors.push(
      `تعداد فروش اعلام‌شده (${extractedData.salesCountHint}) با تعداد اقلام فروش (${extractedData.sales?.length ?? 0}) مغایرت دارد و نیاز به بررسی دستی مدیر دارد.`
    );
  }
  return errors;
}

export function parseBulkReportText(rawText, usersList = []) {
  const blocks = splitMultipleReports(rawText);
  return blocks.map((block) => parseSingleReportText(block, usersList));
}
