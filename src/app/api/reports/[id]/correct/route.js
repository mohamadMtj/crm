import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { correctClosedPeriodReport } from '@/lib/reports/service.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { AppError, toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request, context) {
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

    const result = await correctClosedPeriodReport(id, body, sessionContext.user.id);

    return NextResponse.json({
      message:
        result.affectedCommissions.length > 0
          ? `اصلاح مجاز ثبت شد (آرشیو اصلی بدون تغییر ماند). توجه: ${result.affectedCommissions.length} رکورد پورسانت مرتبط با این گزارش نیاز به بررسی دارد.`
          : 'اصلاح مجاز گزارش با موفقیت ثبت شد و تاریخچه مقادیر قبلی محفوظ ماند (آرشیو اصلی تغییر نکرد).',
      ...result,
    });
  } catch (error) {
    const publicError = toPublicError(error, 'ثبت اصلاح مجاز گزارش انجام نشد.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}
