import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { updateEvaluation } from '@/lib/evaluations/service.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { AppError, toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(request, context) {
  try {
    await ensureBootstrappedOnce();
    const session = await requireManagerApi(request);
    const { id } = await context.params;

    let body;
    try {
      body = await request.json();
    } catch {
      throw new AppError('INVALID_JSON', 'Invalid JSON body.', 400, 'فرمت درخواست نامعتبر است.');
    }

    const evaluation = await updateEvaluation(id, body, session.user.id);
    return NextResponse.json({ message: 'ارزیابی با موفقیت به‌روزرسانی شد.', evaluation });
  } catch (error) {
    const pub = toPublicError(error, 'به‌روزرسانی ارزیابی انجام نشد.');
    return NextResponse.json(pub.body, { status: pub.statusCode });
  }
}
