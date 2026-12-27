import ExcelJS from 'exceljs';
import { formatDurationSeconds, formatPersianDateOnly } from '../utils/date.js';

const HEADER_FILL = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF0F172A' },
};

const HEADER_FONT = {
  name: 'Tahoma',
  size: 10,
  bold: true,
  color: { argb: 'FFFFFFFF' },
};

const BODY_FONT = {
  name: 'Tahoma',
  size: 10,
  color: { argb: 'FF0F172A' },
};

const TITLE_FONT = {
  name: 'Tahoma',
  size: 13,
  bold: true,
  color: { argb: 'FF0F172A' },
};

const META_FONT = {
  name: 'Tahoma',
  size: 9,
  color: { argb: 'FF475569' },
};

const TOMAN_NUM_FMT = '#,##0';
const PERCENT_NUM_FMT = '0.0"%"';

function applyHeaderStyle(row) {
  row.eachCell((cell) => {
    cell.fill = HEADER_FILL;
    cell.font = HEADER_FONT;
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  });
  row.height = 28;
}

function applyBodyBorders(row) {
  row.eachCell({ includeEmpty: true }, (cell) => {
    if (!cell.font) cell.font = BODY_FONT;
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    };
  });
}

export async function generateAnalyticsExcelBuffer(analytics) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'مدیریت عملکرد فروش';
  workbook.created = new Date(analytics.meta.generatedAt);

  const exportDateStr = formatPersianDateOnly(
    analytics.meta.generatedAt.slice(0, 10),
    analytics.meta.timezone
  );
  const selectedAgentLabel =
    analytics.meta.agentId === 'all'
      ? 'همه کارشناسان'
      : analytics.agents.find((a) => a.id === analytics.meta.agentId)?.name || 'کارشناس انتخاب‌شده';

  // === SHEET 1: Summary (خلاصه عملکرد) ===
  const summarySheet = workbook.addWorksheet('خلاصه عملکرد', {
    views: [{ rightToLeft: true, state: 'frozen', ySplit: 5 }],
  });

  summarySheet.addRow(['گزارش تحلیلی عملکرد فروش (گزارش‌های رسمی تأییدشده)']);
  summarySheet.getRow(1).font = TITLE_FONT;
  summarySheet.addRow([
    `بازه گزارش: ${formatPersianDateOnly(analytics.meta.dateFrom)} (${analytics.meta.dateFrom}) تا ${formatPersianDateOnly(analytics.meta.dateTo)} (${analytics.meta.dateTo})`,
  ]);
  summarySheet.getRow(2).font = META_FONT;
  summarySheet.addRow([`فیلتر کارشناس: ${selectedAgentLabel} | تاریخ تولید خروجی: ${exportDateStr}`]);
  summarySheet.getRow(3).font = META_FONT;
  summarySheet.addRow([]);

  const summaryHeader = summarySheet.addRow(['شاخص', 'مقدار', 'توضیحات']);
  applyHeaderStyle(summaryHeader);

  const k = analytics.kpis;
  const summaryRows = [
    ['مجموع مبلغ فروش (تومان)', k.totalSalesAmountToman, 'مجموع مبالغ اقلام فروش ثبت‌شده', TOMAN_NUM_FMT],
    ['تعداد فروش', k.totalSalesCount, 'تعداد اقلام فروش', '#,##0'],
    ['میانگین مبلغ هر فروش (تومان)', k.averageSaleAmountToman ?? '—', 'مجموع فروش ÷ تعداد فروش', k.averageSaleAmountToman !== null ? TOMAN_NUM_FMT : null],
    ['تعداد تماس‌ها', k.totalCalls, '', '#,##0'],
    ['مجموع مدت مکالمه', formatDurationSeconds(k.totalCallDurationSeconds), `${k.totalCallDurationSeconds} ثانیه`, null],
    ['تعداد معرفی / پرزنت', k.totalPresentations, '', '#,##0'],
    ['کل پیگیری‌ها', k.totalFollowUps ?? 'نامشخص', 'در صورت ثبت‌نشدن، نامشخص', k.totalFollowUps !== null ? '#,##0' : null],
    ['پیگیری‌های انجام‌شده', k.totalCompletedFollowUps ?? 'نامشخص', '', k.totalCompletedFollowUps !== null ? '#,##0' : null],
    ['پیگیری‌های باقی‌مانده', k.totalPendingFollowUps ?? 'نامشخص', '', k.totalPendingFollowUps !== null ? '#,##0' : null],
    ['روزهای دارای گزارش تأییدشده', k.activeReportingDays, 'تعداد روزهای مجزای گزارش‌دهی', '#,##0'],
    ['نرخ تبدیل تماس به معرفی (%)', k.conversionRates.callsToPresentations ?? '—', 'نسبت عملیاتی: معرفی ÷ تماس × ۱۰۰', k.conversionRates.callsToPresentations !== null ? PERCENT_NUM_FMT : null],
    ['نرخ تبدیل معرفی به فروش (%)', k.conversionRates.presentationsToSales ?? '—', 'نسبت عملیاتی: فروش ÷ معرفی × ۱۰۰', k.conversionRates.presentationsToSales !== null ? PERCENT_NUM_FMT : null],
    ['نرخ تبدیل تماس به فروش (%)', k.conversionRates.callsToSales ?? '—', 'نسبت عملیاتی: فروش ÷ تماس × ۱۰۰', k.conversionRates.callsToSales !== null ? PERCENT_NUM_FMT : null],
  ];

  for (const [label, value, note, fmt] of summaryRows) {
    const row = summarySheet.addRow([label, value, note]);
    applyBodyBorders(row);
    if (fmt && typeof value === 'number') {
      row.getCell(2).numFmt = fmt;
    }
    row.getCell(2).alignment = { horizontal: 'center' };
  }

  summarySheet.autoFilter = 'A5:C5';
  summarySheet.getColumn(1).width = 34;
  summarySheet.getColumn(2).width = 24;
  summarySheet.getColumn(3).width = 40;

  // === SHEET 2: Agent Performance (عملکرد کارشناسان) ===
  const agentsSheet = workbook.addWorksheet('عملکرد کارشناسان', {
    views: [{ rightToLeft: true, state: 'frozen', ySplit: 3 }],
  });

  agentsSheet.addRow([
    `مقایسه عملکرد کارشناسان (${analytics.meta.dateFrom} تا ${analytics.meta.dateTo}) — معیار رتبه‌بندی: ${analytics.agentComparison.rankByLabel}`,
  ]);
  agentsSheet.getRow(1).font = TITLE_FONT;
  agentsSheet.addRow([]);

  const agentHeaders = [
    'رتبه',
    'نام کارشناس',
    'نام کاربری',
    'روزهای گزارش',
    'تعداد تماس',
    'مدت مکالمه',
    'معرفی',
    'تعداد فروش',
    'مجموع فروش (تومان)',
    'میانگین هر فروش (تومان)',
    'میانگین فروش روزانه (تومان)',
    'میانگین تعداد فروش روزانه',
    'میانگین تماس روزانه',
    'کل پیگیری',
    'پیگیری انجام‌شده',
    'تماس→معرفی (%)',
    'معرفی→فروش (%)',
    'تماس→فروش (%)',
  ];

  const agentHeaderRow = agentsSheet.addRow(agentHeaders);
  applyHeaderStyle(agentHeaderRow);

  for (const r of analytics.agentComparison.rows) {
    const row = agentsSheet.addRow([
      r.rank ?? '—',
      r.agentName,
      r.agentUsername,
      r.reportingDays,
      r.totalCalls,
      formatDurationSeconds(r.totalCallDurationSeconds),
      r.totalPresentations,
      r.salesCount,
      r.totalSalesAmountToman,
      r.averageSaleAmountToman ?? '—',
      r.avgDailySalesAmountToman ?? '—',
      r.avgDailySalesCount ?? '—',
      r.avgDailyCalls ?? '—',
      r.totalFollowUps ?? 'نامشخص',
      r.totalCompletedFollowUps ?? 'نامشخص',
      r.callsToPresentations ?? '—',
      r.presentationsToSales ?? '—',
      r.callsToSales ?? '—',
    ]);
    applyBodyBorders(row);
    row.getCell(9).numFmt = TOMAN_NUM_FMT;
    if (typeof r.averageSaleAmountToman === 'number') row.getCell(10).numFmt = TOMAN_NUM_FMT;
    if (typeof r.avgDailySalesAmountToman === 'number') row.getCell(11).numFmt = TOMAN_NUM_FMT;
    if (typeof r.callsToPresentations === 'number') row.getCell(16).numFmt = PERCENT_NUM_FMT;
    if (typeof r.presentationsToSales === 'number') row.getCell(17).numFmt = PERCENT_NUM_FMT;
    if (typeof r.callsToSales === 'number') row.getCell(18).numFmt = PERCENT_NUM_FMT;
  }

  agentsSheet.autoFilter = 'A3:R3';
  const agentWidths = [8, 22, 18, 13, 12, 14, 10, 12, 22, 22, 24, 18, 16, 12, 14, 15, 15, 15];
  agentWidths.forEach((w, idx) => {
    agentsSheet.getColumn(idx + 1).width = w;
  });

  // === SHEET 3: Daily Reports (گزارش‌های روزانه) ===
  const reportsSheet = workbook.addWorksheet('گزارش‌های روزانه', {
    views: [{ rightToLeft: true, state: 'frozen', ySplit: 3 }],
  });

  reportsSheet.addRow([
    `جزئیات گزارش‌های روزانه تأییدشده (${analytics.meta.dateFrom} تا ${analytics.meta.dateTo})`,
  ]);
  reportsSheet.getRow(1).font = TITLE_FONT;
  reportsSheet.addRow([]);

  const reportHeaders = [
    'تاریخ (میلادی)',
    'تاریخ (شمسی)',
    'نام کارشناس',
    'تعداد تماس',
    'مدت مکالمه',
    'معرفی',
    'تعداد فروش',
    'مجموع فروش (تومان)',
    'اقلام فروش (تومان)',
    'کل پیگیری',
    'پیگیری انجام‌شده',
    'پیگیری باقی‌مانده',
    'یادداشت',
  ];

  const reportHeaderRow = reportsSheet.addRow(reportHeaders);
  applyHeaderStyle(reportHeaderRow);

  for (const r of analytics.dailyReports) {
    const saleListText =
      Array.isArray(r.sales) && r.sales.length > 0
        ? r.sales.map((s) => Number(s.amountToman || 0).toLocaleString('en-US')).join(' + ')
        : '—';

    const row = reportsSheet.addRow([
      r.reportDate,
      formatPersianDateOnly(r.reportDate, analytics.meta.timezone),
      r.agentName,
      r.totalCalls,
      formatDurationSeconds(r.totalCallDurationSeconds),
      r.presentations,
      r.salesCount,
      r.salesAmountToman,
      saleListText,
      r.followUps ?? 'نامشخص',
      r.completedFollowUps ?? 'نامشخص',
      r.pendingFollowUps ?? 'نامشخص',
      r.notes || '',
    ]);
    applyBodyBorders(row);
    row.getCell(8).numFmt = TOMAN_NUM_FMT;
  }

  reportsSheet.autoFilter = 'A3:M3';
  const reportWidths = [14, 14, 22, 12, 14, 10, 12, 22, 28, 12, 15, 15, 32];
  reportWidths.forEach((w, idx) => {
    reportsSheet.getColumn(idx + 1).width = w;
  });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
