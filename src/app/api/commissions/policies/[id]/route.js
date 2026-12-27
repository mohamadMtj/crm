import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { updateCommissionPolicyStatus } from '@/lib/commissions/service.js';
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

    const policy = await updateCommissionPolicyStatus(id, body?.status, session.user.id);
    return NextResponse.json({
      message: policy.status === 'active' ? 'سیاست پورسانت فعال شد.' : 'سیاست پورسانت غیرفعال شد.',
      policy,
    });
  } catch (error) {
    const pub = toPublicError(error, 'تغییر وضعیت سیاست پورسانت انجام نشد.');
    return NextResponse.json(pub.body, { status: pub.statusCode });
  }
}
