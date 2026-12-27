import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { removeImportDraft, updateImportDraft } from '@/lib/imports/service.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { AppError, toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(request, context) {
  try {
    await ensureBootstrappedOnce();
    const sessionContext = await requireManagerApi(request);
    const { batchId, draftId } = await context.params;

    let body;
    try {
      body = await request.json();
    } catch {
      throw new AppError('INVALID_JSON', 'Invalid JSON body.', 400, 'فرمت درخواست نامعتبر است.');
    }

    const result = await updateImportDraft(batchId, draftId, body, sessionContext.user.id);
    return NextResponse.json({
      message: 'پیش‌نویس با موفقیت به‌روزرسانی شد.',
      ...result,
    });
  } catch (error) {
    const publicError = toPublicError(error, 'به‌روزرسانی پیش‌نویس انجام نشد.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}

export async function DELETE(request, context) {
  try {
    await ensureBootstrappedOnce();
    const sessionContext = await requireManagerApi(request);
    const { batchId, draftId } = await context.params;

    const result = await removeImportDraft(batchId, draftId, sessionContext.user.id);
    return NextResponse.json({
      message: 'پیش‌نویس از صف تأیید حذف شد.',
      ...result,
    });
  } catch (error) {
    const publicError = toPublicError(error, 'حذف پیش‌نویس انجام نشد.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}
