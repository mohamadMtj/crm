import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { performCommissionAction } from '@/lib/commissions/service.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { AppError, toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request, context) {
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

    const record = await performCommissionAction(
      id,
      {
        action: body?.action,
        newAmountToman: body?.newAmountToman,
        reason: body?.reason,
      },
      session.user.id
    );

    return NextResponse.json({ message: 'وضعیت پورسانت با موفقیت به‌روزرسانی شد.', record });
  } catch (error) {
    const pub = toPublicError(error, 'به‌روزرسانی وضعیت پورسانت انجام نشد.');
    return NextResponse.json(pub.body, { status: pub.statusCode });
  }
}
