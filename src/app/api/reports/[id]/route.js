import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { getDailyReportById, updateDailyReport } from '@/lib/reports/service.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { AppError, toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request, context) {
  try {
    await ensureBootstrappedOnce();
    await requireManagerApi(request);
    const { id } = await context.params;

    const report = await getDailyReportById(id);
    return NextResponse.json({ report });
  } catch (error) {
    const publicError = toPublicError(error, 'امکان دریافت گزارش وجود ندارد.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}

export async function PATCH(request, context) {
  try {
    await ensureBootstrappedOnce();
    const sessionContext = await requireManagerApi(request);
    const { id } = await context.params;

    let body;
    try {
      body = await request.json();
    } catch {
      throw new AppError('INVALID_JSON', 'Invalid JSON body.', 400, 'فرمت درخواست نامعتبر است.');
    }

    const report = await updateDailyReport(id, body, sessionContext.user.id);

    return NextResponse.json({
      message: 'گزارش روزانه با موفقیت به‌روزرسانی شد.',
      report,
    });
  } catch (error) {
    const publicError = toPublicError(error, 'به‌روزرسانی گزارش روزانه انجام نشد.');
    if (error && error.code === 'DUPLICATE_REPORT' && error.existingReport) {
      return NextResponse.json(
        {
          ...publicError.body,
          existingReport: error.existingReport,
        },
        { status: publicError.statusCode }
      );
    }
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}
