import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { deleteUnapprovedImportBatch, getImportBatch } from '@/lib/imports/service.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request, context) {
  try {
    await ensureBootstrappedOnce();
    await requireManagerApi(request);
    const { batchId } = await context.params;

    const result = await getImportBatch(batchId);
    return NextResponse.json(result);
  } catch (error) {
    const publicError = toPublicError(error, 'امکان دریافت جزئیات دسته ورود گروهی وجود ندارد.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}

export async function DELETE(request, context) {
  try {
    await ensureBootstrappedOnce();
    const sessionContext = await requireManagerApi(request);
    const { batchId } = await context.params;

    const result = await deleteUnapprovedImportBatch(batchId, sessionContext.user.id);
    return NextResponse.json({
      message: `دسته ورود گروهی و ${result.deletedDraftCount} پیش‌نویس تأییدنشده آن با موفقیت حذف شدند.`,
      ...result,
    });
  } catch (error) {
    const publicError = toPublicError(error, 'حذف دسته ورود گروهی انجام نشد.');
    if (publicError.statusCode >= 500) {
      console.error('[api/imports/[batchId] DELETE]', {
        code: error?.code || 'INTERNAL_ERROR',
        message: error?.message || String(error),
      });
    }
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}
