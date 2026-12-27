'use client';

import { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_TIMEZONE,
  formatPersianDateOnly,
  getDaysInJalaliMonth,
  getJalaliParts,
  getPersianMonthName,
  getTodayInTimezone,
  isValidDateOnly,
  jalaliToGregorianDateOnly,
  parseJalaliInputToDateOnly,
  toPersianDigits,
} from '@/lib/utils/date.js';
import { IconCalendar } from './Icons.js';

const WEEKDAYS_FA = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'];

/**
 * Zero-dependency Iranian Solar Hijri (Jalali) date picker & input.
 * - Externally accepts and emits canonical Gregorian `YYYY-MM-DD` (or `''`).
 * - Visually displays and accepts ONLY Persian Solar Hijri (`۱۴۰۵/۱۰/۰۶`).
 */
export default function JalaliDateInput({
  id,
  value = '',
  onChange,
  placeholder = '۱۴۰۵/۱۰/۰۶',
  required = false,
  disabled = false,
  error = false,
  className = '',
  timeZone = DEFAULT_TIMEZONE,
}) {
  const containerRef = useRef(null);
  const [text, setText] = useState(() => (value && isValidDateOnly(value) ? formatPersianDateOnly(value, timeZone) : ''));
  const [open, setOpen] = useState(false);
  const [localError, setLocalError] = useState(false);

  const todayIso = getTodayInTimezone(timeZone);
  const todayParts = getJalaliParts(todayIso, timeZone) || { year: 1405, month: 10, day: 6 };
  const initialView = (value && isValidDateOnly(value) ? getJalaliParts(value, timeZone) : null) || todayParts;
  const [viewYear, setViewYear] = useState(initialView.year);
  const [viewMonth, setViewMonth] = useState(initialView.month);

  useEffect(() => {
    setText(value && isValidDateOnly(value) ? formatPersianDateOnly(value, timeZone) : '');
    setLocalError(false);
    if (value && isValidDateOnly(value)) {
      const p = getJalaliParts(value, timeZone);
      if (p) {
        setViewYear(p.year);
        setViewMonth(p.month);
      }
    }
  }, [value, timeZone]);

  useEffect(() => {
    if (!open) return undefined;
    const handleOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    const handleEsc = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  function commitText(raw) {
    const trimmed = raw.trim();
    if (!trimmed) {
      setLocalError(false);
      onChange?.('');
      return;
    }
    const iso = parseJalaliInputToDateOnly(trimmed, timeZone);
    if (iso) {
      setLocalError(false);
      setText(formatPersianDateOnly(iso, timeZone));
      onChange?.(iso);
    } else {
      setLocalError(true);
    }
  }

  function shiftMonth(delta) {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 1) {
      m = 12;
      y -= 1;
    } else if (m > 12) {
      m = 1;
      y += 1;
    }
    setViewYear(y);
    setViewMonth(m);
  }

  function selectDay(day) {
    const iso = jalaliToGregorianDateOnly(viewYear, viewMonth, day, timeZone);
    if (!iso) return;
    setLocalError(false);
    setText(formatPersianDateOnly(iso, timeZone));
    onChange?.(iso);
    setOpen(false);
  }

  // Compute weekday offset (Iranian week starts on Saturday = 0).
  const firstDayIso = jalaliToGregorianDateOnly(viewYear, viewMonth, 1, timeZone);
  const firstDayWeekday = firstDayIso
    ? (new Date(`${firstDayIso}T12:00:00.000Z`).getUTCDay() + 1) % 7
    : 0;
  const daysInMonth = getDaysInJalaliMonth(viewYear, viewMonth, timeZone);
  const selectedParts = value && isValidDateOnly(value) ? getJalaliParts(value, timeZone) : null;

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative">
        <input
          id={id}
          type="text"
          inputMode="numeric"
          dir="ltr"
          required={required}
          disabled={disabled}
          aria-invalid={error || localError ? 'true' : undefined}
          placeholder={placeholder}
          value={text}
          onChange={(e) => {
            const next = e.target.value;
            setText(next);
            setLocalError(false);
            if (!next.trim()) {
              onChange?.('');
              return;
            }
            const parsed = parseJalaliInputToDateOnly(next, timeZone);
            if (parsed) onChange?.(parsed);
          }}
          onBlur={() => commitText(text)}
          className={`w-full min-h-[40px] rounded-[var(--radius-sm)] border bg-white pl-9 pr-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-slate-400 tabular-nums text-center transition-colors duration-150 disabled:bg-[var(--bg-surface-muted)] disabled:text-[var(--text-muted)] disabled:cursor-not-allowed ${
            error || localError
              ? 'border-red-400 focus:border-red-500'
              : 'border-[var(--border-strong)] hover:border-slate-400 focus:border-[var(--brand)]'
          } ${className}`}
        />
        <button
          type="button"
          disabled={disabled}
          aria-label="باز کردن تقویم شمسی"
          onClick={() => setOpen((p) => !p)}
          className="absolute left-2 top-1/2 -translate-y-1/2 rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)] cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
        >
          <IconCalendar size={15} />
        </button>
      </div>

      {localError && (
        <div className="text-[11px] text-red-600 mt-0.5">فرمت معتبر: ۱۴۰۵/۱۰/۰۶</div>
      )}

      {open && !disabled && (
        <div
          dir="rtl"
          className="absolute z-50 mt-1.5 right-0 w-64 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-white p-3 shadow-[var(--shadow-md)] space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[var(--text-primary)]">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="rounded px-2 py-1 hover:bg-[var(--bg-surface-muted)] cursor-pointer"
              aria-label="ماه قبل"
            >
              ‹
            </button>
            <span className="tabular-nums">
              {getPersianMonthName(viewMonth)} {toPersianDigits(viewYear)}
            </span>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="rounded px-2 py-1 hover:bg-[var(--bg-surface-muted)] cursor-pointer"
              aria-label="ماه بعد"
            >
              ›
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-[var(--text-muted)]">
            {WEEKDAYS_FA.map((wd) => (
              <div key={wd}>{wd}</div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-xs tabular-nums">
            {Array.from({ length: firstDayWeekday }).map((_, idx) => (
              <div key={`empty_${idx}`} />
            ))}
            {Array.from({ length: daysInMonth }).map((_, idx) => {
              const day = idx + 1;
              const isSelected =
                selectedParts &&
                selectedParts.year === viewYear &&
                selectedParts.month === viewMonth &&
                selectedParts.day === day;
              const isToday =
                todayParts.year === viewYear &&
                todayParts.month === viewMonth &&
                todayParts.day === day;

              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => selectDay(day)}
                  className={`h-8 w-full rounded-[var(--radius-sm)] transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--brand)] text-white font-bold'
                      : isToday
                      ? 'border border-[var(--brand-border)] bg-[var(--brand-soft)] text-[var(--brand-hover)] font-semibold'
                      : 'text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]'
                  }`}
                >
                  {toPersianDigits(day)}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2 text-[11px]">
            <button
              type="button"
              onClick={() => {
                setViewYear(todayParts.year);
                setViewMonth(todayParts.month);
                setText(formatPersianDateOnly(todayIso, timeZone));
                setLocalError(false);
                onChange?.(todayIso);
                setOpen(false);
              }}
              className="font-medium text-[var(--brand)] hover:underline cursor-pointer"
            >
              امروز
            </button>
            {!required && (
              <button
                type="button"
                onClick={() => {
                  setText('');
                  setLocalError(false);
                  onChange?.('');
                  setOpen(false);
                }}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                پاک‌کردن
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
