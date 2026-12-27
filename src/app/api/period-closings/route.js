import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { closeSalesPeriod, listPeriodArchives } from '@/lib/period-closing/service.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { AppError, toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    await ensureBootstrappedOnce();
    await requireManagerApi(request);

    const { searchParams } = new URL(request.url);
    const result = await listPeriodArchives({
      dateFrom: searchParams.get('dateFrom') || '',
      dateTo: searchParams.get('dateTo') || '',
      search: searchParams.get('search') || '',
    });

    return NextResponse.json(result);
  } catch (error) {
    const publicError = toPublicError(error, 'امکان دریافت آرشیو دوره‌های فروش وجود ندارد.');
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

    const result = await closeSalesPeriod(
      {
        endDate: body?.endDate,
        notes: body?.notes || '',
        confirmed: body?.confirmed === true,
      },
      sessionContext.user.id
    );

    return NextResponse.json(
      {
        message: `دوره فروش شماره ${result.archive.periodNumber} با موفقیت بسته و آرشیو شد.`,
        archive: result.archive,
        boundary: result.boundary,
      },
      { status: 201 }
    );
  } catch (error) {
    const publicError = toPublicError(error, 'بستن دوره فروش با خطا مواجه شد.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}
