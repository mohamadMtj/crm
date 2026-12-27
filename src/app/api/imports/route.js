import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { createAndProcessImportBatch, listImportBatches } from '@/lib/imports/service.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { AppError, toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    await ensureBootstrappedOnce();
    await requireManagerApi(request);

    const batches = await listImportBatches();

    return NextResponse.json({
      batches,
    });
  } catch (error) {
    const publicError = toPublicError(error, 'امکان دریافت فهرست دسته‌های ورود گروهی وجود ندارد.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}

export async function POST(request) {
  try {
    await ensureBootstrappedOnce();
    const sessionContext = await requireManagerApi(request);

    const contentType = (request.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('multipart/form-data')) {
      throw new AppError(
        'TEXT_ONLY_IMPORT',
        'Image/multipart upload is disabled on bulk report import.',
        400,
        'ورود گروهی گزارش‌ها صرفاً به‌صورت متنی پشتیبانی می‌شود.'
      );
    }

    let body;
    try {
      body = await request.json();
    } catch {
      throw new AppError('INVALID_JSON', 'Invalid JSON body.', 400, 'فرمت درخواست نامعتبر است.');
    }
    const text = typeof body?.text === 'string' ? body.text : '';

    const result = await createAndProcessImportBatch(
      { text, files: [] },
      sessionContext.user.id
    );

    return NextResponse.json(
      {
        message: 'پردازش اولیه انجام شد. لطفاً پیش‌نویس‌ها را پیش از ثبت رسمی بررسی و تأیید کنید.',
        ...result,
      },
      { status: 201 }
    );
  } catch (error) {
    const publicError = toPublicError(error, 'پردازش ورود گروهی انجام نشد.');
    if (publicError.statusCode >= 500) {
      console.error('[api/imports POST]', {
        code: error?.code || 'INTERNAL_ERROR',
        message: error?.message || String(error),
      });
    }
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}
