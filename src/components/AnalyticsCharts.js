'use client';

import { EmptyState } from './ui/FormControls.js';
import { IconAnalytics } from './ui/Icons.js';
import { formatToman } from '@/lib/utils/date.js';

const INTERVAL_LABELS = {
  daily: 'روزانه',
  weekly: 'هفتگی',
  monthly: 'ماهانه',
};

const DIST_COLORS = [
  'bg-[#0f766e]',
  'bg-[#1e293b]',
  'bg-[#0284c7]',
  'bg-[#d97706]',
  'bg-[#0d9488]',
  'bg-[#475569]',
];

function compactToman(val) {
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1).replace(/\.0$/, '')}م`;
  if (val >= 1_000) return `${Math.round(val / 1_000)}ه`;
  return String(val);
}

function SimpleBarChart({ points, valueKey, colorHex, valueFormatter, ariaLabel }) {
  if (!points || points.length === 0) {
    return (
      <EmptyState
        icon={<IconAnalytics size={18} />}
        title="داده‌ای برای نمایش وجود ندارد"
        description="در این بازه زمانی گزارشی ثبت نشده است."
      />
    );
  }

  const maxVal = Math.max(...points.map((p) => Number(p[valueKey]) || 0), 1);
  const width = Math.max(380, points.length * 68);
  const height = 210;
  const chartBottom = 166;
  const chartTop = 28;
  const usableHeight = chartBottom - chartTop;
  const barWidth = Math.min(40, Math.max(16, Math.floor((width - 48) / points.length) - 14));
  const gridSteps = [0.25, 0.5, 0.75, 1];

  return (
    <div className="overflow-x-auto thin-scroll" dir="ltr">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full min-w-[320px] max-h-[220px]"
        role="img"
        aria-label={ariaLabel}
      >
        {gridSteps.map((step) => {
          const gy = chartBottom - usableHeight * step;
          return (
            <line
              key={step}
              x1="18"
              y1={gy}
              x2={width - 18}
              y2={gy}
              stroke="#e5e9f0"
              strokeWidth="1"
              strokeDasharray={step < 1 ? '3 3' : undefined}
            />
          );
        })}
        <line x1="18" y1={chartBottom} x2={width - 18} y2={chartBottom} stroke="#cbd5e1" strokeWidth="1" />

        {points.map((point, idx) => {
          const val = Number(point[valueKey]) || 0;
          const barHeight = Math.max(val > 0 ? 4 : 0, (val / maxVal) * usableHeight);
          const slotWidth = (width - 36) / points.length;
          const x = 18 + idx * slotWidth + (slotWidth - barWidth) / 2;
          const y = chartBottom - barHeight;

          return (
            <g key={point.key}>
              <rect x={x} y={y} width={barWidth} height={barHeight} rx="5" fill={colorHex} opacity="0.92">
                <title>{`${point.label}: ${valueFormatter(val)}`}</title>
              </rect>
              <text
                x={x + barWidth / 2}
                y={y - 7}
                textAnchor="middle"
                fontSize="10.5"
                fontWeight="600"
                fill="#1e293b"
              >
                {val > 0 ? valueFormatter(val) : '0'}
              </text>
              <text
                x={x + barWidth / 2}
                y={chartBottom + 18}
                textAnchor="middle"
                fontSize="10"
                fill="#64748b"
              >
                {point.label.length > 11 ? `${point.label.slice(0, 11)}…` : point.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function GroupedCallsChart({ points }) {
  if (!points || points.length === 0) {
    return (
      <EmptyState
        icon={<IconAnalytics size={18} />}
        title="داده‌ای برای نمایش وجود ندارد"
      />
    );
  }

  const maxVal = Math.max(
    ...points.flatMap((p) => [Number(p.totalCalls) || 0, Number(p.totalPresentations) || 0]),
    1
  );
  const width = Math.max(380, points.length * 80);
  const height = 210;
  const chartBottom = 166;
  const chartTop = 28;
  const usableHeight = chartBottom - chartTop;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--text-secondary)]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[#1e293b]" />
          تعداد تماس
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[#0284c7]" />
          تعداد معرفی
        </span>
      </div>

      <div className="overflow-x-auto thin-scroll" dir="ltr">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full min-w-[320px] max-h-[220px]" role="img" aria-label="روند تماس‌ها و معرفی‌ها">
          {[0.25, 0.5, 0.75, 1].map((step) => (
            <line
              key={step}
              x1="18"
              y1={chartBottom - usableHeight * step}
              x2={width - 18}
              y2={chartBottom - usableHeight * step}
              stroke="#e5e9f0"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
          ))}
          <line x1="18" y1={chartBottom} x2={width - 18} y2={chartBottom} stroke="#cbd5e1" strokeWidth="1" />

          {points.map((point, idx) => {
            const slotWidth = (width - 36) / points.length;
            const groupCenter = 18 + idx * slotWidth + slotWidth / 2;
            const barW = Math.min(20, Math.max(8, Math.floor(slotWidth / 3.2)));
            const callsVal = Number(point.totalCalls) || 0;
            const presVal = Number(point.totalPresentations) || 0;
            const callsH = Math.max(callsVal > 0 ? 4 : 0, (callsVal / maxVal) * usableHeight);
            const presH = Math.max(presVal > 0 ? 4 : 0, (presVal / maxVal) * usableHeight);

            return (
              <g key={point.key}>
                <rect x={groupCenter - barW - 2} y={chartBottom - callsH} width={barW} height={callsH} rx="3.5" fill="#1e293b">
                  <title>{`${point.label} — تماس: ${callsVal}`}</title>
                </rect>
                <rect x={groupCenter + 2} y={chartBottom - presH} width={barW} height={presH} rx="3.5" fill="#0284c7">
                  <title>{`${point.label} — معرفی: ${presVal}`}</title>
                </rect>
                <text x={groupCenter - barW / 2 - 2} y={chartBottom - callsH - 6} textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#1e293b">
                  {callsVal}
                </text>
                <text x={groupCenter + barW / 2 + 2} y={chartBottom - presH - 6} textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#0369a1">
                  {presVal}
                </text>
                <text x={groupCenter} y={chartBottom + 18} textAnchor="middle" fontSize="10" fill="#64748b">
                  {point.label.length > 11 ? `${point.label.slice(0, 11)}…` : point.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export default function AnalyticsCharts({
  trends,
  salesDistribution = [],
  dailyAgentComparison = [],
}) {
  const intervalLabel = INTERVAL_LABELS[trends?.interval] || 'روزانه';
  const points = trends?.points || [];
  const maxDailyEntrySale = Math.max(
    ...dailyAgentComparison.flatMap((d) => d.entries.map((e) => e.salesAmountToman || 0)),
    1
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="surface-card p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">روند مبلغ فروش (تومان)</h3>
            <span className="text-[11px] rounded-full bg-[var(--bg-surface-muted)] px-2.5 py-0.5 text-[var(--text-secondary)]">
              بازه {intervalLabel}
            </span>
          </div>
          <SimpleBarChart
            points={points}
            valueKey="salesAmountToman"
            colorHex="#0f766e"
            valueFormatter={compactToman}
            ariaLabel="نمودار روند مبلغ فروش"
          />
        </div>

        <div className="surface-card p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">روند تعداد فروش</h3>
            <span className="text-[11px] rounded-full bg-[var(--bg-surface-muted)] px-2.5 py-0.5 text-[var(--text-secondary)]">
              بازه {intervalLabel}
            </span>
          </div>
          <SimpleBarChart
            points={points}
            valueKey="salesCount"
            colorHex="#0d9488"
            valueFormatter={(v) => String(v)}
            ariaLabel="نمودار روند تعداد فروش"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="surface-card p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">روند تماس‌ها و معرفی‌ها</h3>
            <span className="text-[11px] rounded-full bg-[var(--bg-surface-muted)] px-2.5 py-0.5 text-[var(--text-secondary)]">
              بازه {intervalLabel}
            </span>
          </div>
          <GroupedCallsChart points={points} />
        </div>

        <div className="surface-card p-5 space-y-4">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">سهم فروش بین کارشناسان</h3>
          {salesDistribution.length === 0 ? (
            <EmptyState
              icon={<IconAnalytics size={18} />}
              title="فروشی در این بازه ثبت نشده است"
            />
          ) : (
            <div className="space-y-3">
              {salesDistribution.map((item, idx) => (
                <div key={item.agentId} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-[var(--text-primary)]">{item.agentName}</span>
                    <span className="text-[var(--text-secondary)] tabular-nums">
                      {formatToman(item.salesAmountToman)} ({item.sharePercent ?? 0}%)
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-[var(--bg-surface-muted)] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${DIST_COLORS[idx % DIST_COLORS.length]}`}
                      style={{ width: `${Math.max(3, item.sharePercent || 0)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="surface-card p-5 space-y-4">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">مقایسه روزانه عملکرد کارشناسان</h3>
        {dailyAgentComparison.length === 0 ? (
          <EmptyState icon={<IconAnalytics size={18} />} title="گزارش روزانه‌ای برای مقایسه وجود ندارد" />
        ) : (
          <div className="space-y-3 max-h-80 overflow-y-auto thin-scroll pl-1">
            {dailyAgentComparison.slice(-10).reverse().map((day) => (
              <div key={day.date} className="border-t border-[var(--border-subtle)] first:border-t-0 pt-3 first:pt-0 space-y-2">
                <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
                  <span className="tabular-nums">{day.label}</span>
                </div>
                <div className="space-y-2">
                  {day.entries.map((entry) => {
                    const widthPct =
                      entry.salesAmountToman > 0
                        ? Math.max(4, (entry.salesAmountToman / maxDailyEntrySale) * 100)
                        : 0;
                    return (
                      <div key={`${day.date}_${entry.agentId}`} className="grid grid-cols-12 items-center gap-2 text-xs">
                        <span className="col-span-4 sm:col-span-3 truncate text-[var(--text-primary)] font-medium">
                          {entry.agentName}
                        </span>
                        <div className="col-span-4 sm:col-span-6 h-2 rounded-full bg-[var(--bg-surface-muted)] overflow-hidden">
                          <div className="h-full rounded-full bg-[var(--brand)]" style={{ width: `${widthPct}%` }} />
                        </div>
                        <span className="col-span-4 sm:col-span-3 text-left text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                          {formatToman(entry.salesAmountToman)} ({entry.salesCount})
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
