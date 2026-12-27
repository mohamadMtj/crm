import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { createDailyReport, listDailyReports } from '@/lib/reports/service.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { AppError, toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    await ensureBootstrappedOnce();
    await requireManagerApi(request);

    const { searchParams } = new URL(request.url);
    const result = await listDailyReports({
      agentId: searchParams.get('agentId') || '',
      date: searchParams.get('date') || '',
      dateFrom: searchParams.get('dateFrom') || '',
      dateTo: searchParams.get('dateTo') || '',
      search: searchParams.get('search') || '',
      periodFilter: searchParams.get('periodFilter') || 'all',
    });

    return NextResponse.json(result);
  } catch (error) {
    const publicError = toPublicError(error, 'امکان دریافت گزارش‌های روزانه وجود ندارد.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}

export async function POST(request) {
  try {
    await ensureBootstrappedOnce();
    const sessionContext = await requireManagerApi(request);

    let body;
    try {
      body = await request.json();
    } catch {
      throw new AppError('INVALID_JSON', 'Invalid JSON body.', 400, 'فرمت درخواست نامعتبر است.');
    }

    const report = await createDailyReport(body, sessionContext.user.id);

    return NextResponse.json(
      {
        message: 'گزارش روزانه با موفقیت ثبت شد.',
        report,
      },
      { status: 201 }
    );
  } catch (error) {
    const publicError = toPublicError(error, 'ثبت گزارش روزانه انجام نشد.');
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
