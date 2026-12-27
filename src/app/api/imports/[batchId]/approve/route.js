import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { approveImportDrafts } from '@/lib/imports/service.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { AppError, toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request, context) {
  try {
    await ensureBootstrappedOnce();
    const sessionContext = await requireManagerApi(request);
    const { batchId } = await context.params;

    let body;
    try {
      body = await request.json();
    } catch {
      throw new AppError('INVALID_JSON', 'Invalid JSON body.', 400, 'فرمت درخواست نامعتبر است.');
    }

    const draftIds = Array.isArray(body?.draftIds) ? body.draftIds : [];
    const result = await approveImportDrafts(batchId, draftIds, sessionContext.user.id);

    return NextResponse.json({
      message:
        result.approved.length > 0 && result.skipped.length === 0
          ? `${result.approved.length} گزارش با موفقیت تأیید و ثبت رسمی شد.`
          : result.approved.length > 0
          ? `${result.approved.length} گزارش ثبت شد و ${result.skipped.length} مورد برای بررسی باقی ماند.`
          : 'هیچ گزارشی ثبت نشد. لطفاً هشدارها و خطاهای پیش‌نویس‌ها را بررسی کنید.',
      ...result,
    });
  } catch (error) {
    const publicError = toPublicError(error, 'تأیید و ثبت گزارش‌ها انجام نشد.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}
