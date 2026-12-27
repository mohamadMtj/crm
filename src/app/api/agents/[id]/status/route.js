import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { setAgentStatus } from '@/lib/agents/service.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { AppError, toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(request, context) {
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

    const result = await setAgentStatus(id, body?.status, sessionContext.user.id);

    return NextResponse.json({
      message:
        result.agent.status === 'suspended'
          ? 'حساب کارشناس تعلیق شد و نشست‌های فعال آن باطل گردید.'
          : 'حساب کارشناس مجدداً فعال شد.',
      agent: result.agent,
      revokedSessionsCount: result.revokedSessionsCount,
    });
  } catch (error) {
    const publicError = toPublicError(error, 'تغییر وضعیت حساب کارشناس انجام نشد.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}
