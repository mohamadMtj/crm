import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { updateTarget } from '@/lib/targets/service.js';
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

    const target = await updateTarget(id, body, session.user.id);
    return NextResponse.json({ message: 'هدف فروش با موفقیت به‌روزرسانی شد.', target });
  } catch (error) {
    const pub = toPublicError(error, 'به‌روزرسانی هدف فروش انجام نشد.');
    return NextResponse.json(pub.body, { status: pub.statusCode });
  }
}
