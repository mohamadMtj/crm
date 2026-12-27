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

export async function generateArchiveExcelBuffer({ archive, integrity, correctionsAfterClose = [] }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'مدیریت عملکرد فروش';
  workbook.created = new Date(archive.closedAt);

  // === SHEET 1: Period Summary ===
  const summarySheet = workbook.addWorksheet('خلاصه دوره', {
    views: [{ rightToLeft: true, state: 'frozen', ySplit: 6 }],
  });

  summarySheet.addRow([`آرشیو دوره فروش شماره ${archive.periodNumber} (تغییرناپذیر)`]);
  summarySheet.getRow(1).font = TITLE_FONT;
  summarySheet.addRow([
    `بازه دوره: ${formatPersianDateOnly(archive.startDate)} (${archive.startDate}) تا ${formatPersianDateOnly(archive.endDate)} (${archive.endDate})`,
  ]);
  summarySheet.getRow(2).font = META_FONT;
  summarySheet.addRow([
    `شناسه آرشیو: ${archive.id} | مدیر بستن دوره: ${archive.closedByName || archive.closedBy} | زمان بستن: ${archive.closedAt}`,
  ]);
  summarySheet.getRow(3).font = META_FONT;
  summarySheet.addRow([
    `شروع دوره بعدی: ${archive.nextPeriodStartDate} | وضعیت اصالت آرشیو: ${integrity?.valid ? 'تأییدشده' : 'نیاز به بررسی'} (${archive.integrityHash.slice(0, 16)}...)`,
  ]);
  summarySheet.getRow(4).font = META_FONT;
  summarySheet.addRow([]);

  const headerRow = summarySheet.addRow(['شاخص', 'مقدار', 'توضیحات']);
  applyHeaderStyle(headerRow);

  const t = archive.teamTotals;
  const f = archive.financialSummary || {};
  const rows = [
    ['مجموع مبلغ فروش (تومان)', t.totalSalesAmountToman, 'جمع کل فروش گزارش‌های تأییدشده دوره', TOMAN_NUM_FMT],
    ['تعداد فروش', t.totalSalesCount, '', '#,##0'],
    ['میانگین هر فروش (تومان)', t.averageSaleAmountToman ?? '—', '', t.averageSaleAmountToman !== null ? TOMAN_NUM_FMT : null],
    ['تعداد گزارش‌های رسمی دوره', t.reportCount, '', '#,##0'],
    ['تعداد روزهای دارای گزارش', t.activeReportingDays, '', '#,##0'],
    ['تعداد کل کارشناسان ثبت‌شده', t.agentCount, 'شامل کارشناسان با فروش صفر', '#,##0'],
    ['کارشناسان دارای فروش', t.agentsWithSalesCount, '', '#,##0'],
    ['تعداد تماس‌ها', t.totalCalls, '', '#,##0'],
    ['مجموع مدت مکالمه', formatDurationSeconds(t.totalCallDurationSeconds), `${t.totalCallDurationSeconds} ثانیه`, null],
    ['تعداد معرفی / پرزنت', t.totalPresentations, '', '#,##0'],
    ['کل پیگیری‌ها', t.totalFollowUps ?? 'نامشخص', '', t.totalFollowUps !== null ? '#,##0' : null],
    ['پیگیری‌های انجام‌شده', t.totalCompletedFollowUps ?? 'نامشخص', '', t.totalCompletedFollowUps !== null ? '#,##0' : null],
    ['پیگیری‌های باقی‌مانده', t.totalPendingFollowUps ?? 'نامشخص', '', t.totalPendingFollowUps !== null ? '#,##0' : null],
    ['نرخ تبدیل تماس به معرفی (%)', t.conversionRates?.callsToPresentations ?? '—', '', t.conversionRates?.callsToPresentations !== null ? PERCENT_NUM_FMT : null],
    ['نرخ تبدیل معرفی به فروش (%)', t.conversionRates?.presentationsToSales ?? '—', '', t.conversionRates?.presentationsToSales !== null ? PERCENT_NUM_FMT : null],
    ['نرخ تبدیل تماس به فروش (%)', t.conversionRates?.callsToSales ?? '—', '', t.conversionRates?.callsToSales !== null ? PERCENT_NUM_FMT : null],
    ['پورسانت محاسبه‌شده (تومان)', f.calculatedCommissionToman ?? 0, 'رکوردهای موجود (بدون محاسبه مجدد)', TOMAN_NUM_FMT],
    ['پورسانت در انتظار تأیید (تومان)', f.awaitingApprovalCommissionToman ?? 0, '', TOMAN_NUM_FMT],
    ['پورسانت تأییدشده (تومان)', f.approvedCommissionToman ?? 0, 'شامل پرداخت‌شده و پرداخت‌نشده', TOMAN_NUM_FMT],
    ['پورسانت پرداخت‌شده (تومان)', f.paidCommissionToman ?? 0, '', TOMAN_NUM_FMT],
    ['پورسانت تأییدشده پرداخت‌نشده (تومان)', f.outstandingApprovedToman ?? 0, '', TOMAN_NUM_FMT],
    ['یادداشت بستن دوره', archive.notes || '—', '', null],
  ];

  for (const [label, value, note, fmt] of rows) {
    const r = summarySheet.addRow([label, value, note]);
    applyBodyBorders(r);
    if (fmt && typeof value === 'number') r.getCell(2).numFmt = fmt;
    r.getCell(2).alignment = { horizontal: 'center' };
  }

  summarySheet.autoFilter = 'A6:C6';
  summarySheet.getColumn(1).width = 36;
  summarySheet.getColumn(2).width = 24;
  summarySheet.getColumn(3).width = 40;

  // === SHEET 2: Agents Snapshot ===
  const agentsSheet = workbook.addWorksheet('عملکرد کارشناسان', {
    views: [{ rightToLeft: true, state: 'frozen', ySplit: 3 }],
  });

  agentsSheet.addRow([
    `عملکرد کارشناسان در دوره شماره ${archive.periodNumber} (${archive.startDate} تا ${archive.endDate}) — شامل کارشناسان با فروش صفر`,
  ]);
  agentsSheet.getRow(1).font = TITLE_FONT;
  agentsSheet.addRow([]);

  const agentHeaders = [
    'رتبه',
    'نام کارشناس',
    'نام کاربری',
    'وضعیت',
    'روزهای گزارش',
    'تعداد تماس',
    'مدت مکالمه',
    'معرفی',
    'تعداد فروش',
    'مجموع فروش (تومان)',
    'سهم از فروش (%)',
    'میانگین هر فروش (تومان)',
    'میانگین فروش روزانه (تومان)',
    'کل پیگیری',
    'انجام‌شده',
    'تماس→معرفی (%)',
    'معرفی→فروش (%)',
    'تماس→فروش (%)',
    'پورسانت تأییدشده (تومان)',
    'پورسانت پرداخت‌شده (تومان)',
  ];

  const aHeader = agentsSheet.addRow(agentHeaders);
  applyHeaderStyle(aHeader);

  for (const ag of archive.agentsSnapshot || []) {
    const row = agentsSheet.addRow([
      ag.rank ?? '—',
      ag.agentName,
      ag.agentUsername,
      ag.agentStatus === 'active' ? 'فعال' : 'تعلیق‌شده',
      ag.reportingDays,
      ag.totalCalls,
      formatDurationSeconds(ag.totalCallDurationSeconds),
      ag.totalPresentations,
      ag.salesCount,
      ag.totalSalesAmountToman,
      ag.salesSharePercent ?? '—',
      ag.averageSaleAmountToman ?? '—',
      ag.avgDailySalesAmountToman ?? '—',
      ag.totalFollowUps ?? 'نامشخص',
      ag.totalCompletedFollowUps ?? 'نامشخص',
      ag.callsToPresentations ?? '—',
      ag.presentationsToSales ?? '—',
      ag.callsToSales ?? '—',
      ag.commissions?.approvedToman ?? 0,
      ag.commissions?.paidToman ?? 0,
    ]);
    applyBodyBorders(row);
    row.getCell(10).numFmt = TOMAN_NUM_FMT;
    if (typeof ag.salesSharePercent === 'number') row.getCell(11).numFmt = PERCENT_NUM_FMT;
    if (typeof ag.averageSaleAmountToman === 'number') row.getCell(12).numFmt = TOMAN_NUM_FMT;
    if (typeof ag.avgDailySalesAmountToman === 'number') row.getCell(13).numFmt = TOMAN_NUM_FMT;
    if (typeof ag.callsToPresentations === 'number') row.getCell(16).numFmt = PERCENT_NUM_FMT;
    if (typeof ag.presentationsToSales === 'number') row.getCell(17).numFmt = PERCENT_NUM_FMT;
    if (typeof ag.callsToSales === 'number') row.getCell(18).numFmt = PERCENT_NUM_FMT;
    row.getCell(19).numFmt = TOMAN_NUM_FMT;
    row.getCell(20).numFmt = TOMAN_NUM_FMT;
  }

  agentsSheet.autoFilter = 'A3:T3';
  [8, 22, 18, 12, 13, 12, 14, 10, 12, 22, 14, 22, 22, 12, 12, 14, 14, 14, 22, 22].forEach((w, idx) => {
    agentsSheet.getColumn(idx + 1).width = w;
  });

  // === SHEET 3: Targets Snapshot ===
  const targetsSheet = workbook.addWorksheet('اهداف دوره', {
    views: [{ rightToLeft: true, state: 'frozen', ySplit: 3 }],
  });

  targetsSheet.addRow([`اهداف هم‌پوشان با دوره شماره ${archive.periodNumber} (تصویر لحظه‌ای زمان بستن)`]);
  targetsSheet.getRow(1).font = TITLE_FONT;
  targetsSheet.addRow([]);

  const tHeader = targetsSheet.addRow([
    'عنوان هدف',
    'سطح',
    'شاخص',
    'مقدار هدف',
    'مقدار محقق‌شده',
    'درصد تحقق (%)',
    'واحد',
    'از تاریخ',
    'تا تاریخ',
    'وضعیت تحقق',
  ]);
  applyHeaderStyle(tHeader);

  for (const tgt of archive.targetsSummary?.items || []) {
    const r = targetsSheet.addRow([
      tgt.name,
      tgt.scope === 'team' ? 'تیمی' : 'فردی',
      tgt.metricLabel,
      tgt.targetValue,
      tgt.actual ?? 'نامشخص',
      tgt.achievementPercent ?? '—',
      tgt.unit,
      tgt.startDate,
      tgt.endDate,
      tgt.progressStatus,
    ]);
    applyBodyBorders(r);
    r.getCell(4).numFmt = TOMAN_NUM_FMT;
    if (typeof tgt.actual === 'number') r.getCell(5).numFmt = TOMAN_NUM_FMT;
    if (typeof tgt.achievementPercent === 'number') r.getCell(6).numFmt = PERCENT_NUM_FMT;
  }

  targetsSheet.autoFilter = 'A3:J3';
  [28, 10, 20, 18, 18, 14, 12, 14, 14, 18].forEach((w, idx) => {
    targetsSheet.getColumn(idx + 1).width = w;
  });

  // === SHEET 4: Post-close authorized corrections (only if present) ===
  if (Array.isArray(correctionsAfterClose) && correctionsAfterClose.length > 0) {
    const corrSheet = workbook.addWorksheet('اصلاحات مجاز پس از بستن', {
      views: [{ rightToLeft: true, state: 'frozen', ySplit: 3 }],
    });
    corrSheet.addRow(['گزارش اصلاحات مجاز مدیر پس از بستن دوره (آرشیو اصلی بدون تغییر مانده است)']);
    corrSheet.getRow(1).font = TITLE_FONT;
    corrSheet.addRow([]);

    const cHeader = corrSheet.addRow([
      'شماره اصلاح',
      'تاریخ گزارش',
      'کارشناس',
      'زمان اصلاح',
      'مدیر اصلاح‌کننده',
      'دلیل اصلاح',
      'فروش قبلی (تومان)',
      'فروش جدید (تومان)',
      'تعداد تماس قبلی',
      'تعداد تماس جدید',
    ]);
    applyHeaderStyle(cHeader);

    for (const c of correctionsAfterClose) {
      const r = corrSheet.addRow([
        c.correctionNumber,
        c.reportDate,
        c.agentName,
        c.correctedAt,
        c.correctedByName || c.correctedBy,
        c.reason,
        c.previousValues?.salesAmountToman ?? '—',
        c.newValues?.salesAmountToman ?? '—',
        c.previousValues?.totalCalls ?? '—',
        c.newValues?.totalCalls ?? '—',
      ]);
      applyBodyBorders(r);
      if (typeof c.previousValues?.salesAmountToman === 'number') r.getCell(7).numFmt = TOMAN_NUM_FMT;
      if (typeof c.newValues?.salesAmountToman === 'number') r.getCell(8).numFmt = TOMAN_NUM_FMT;
    }

    corrSheet.autoFilter = 'A3:J3';
    [12, 14, 20, 22, 20, 36, 20, 20, 14, 14].forEach((w, idx) => {
      corrSheet.getColumn(idx + 1).width = w;
    });
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
