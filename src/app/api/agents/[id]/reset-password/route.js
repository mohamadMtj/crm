import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { resetAgentPassword } from '@/lib/agents/service.js';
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

    const result = await resetAgentPassword(
      id,
      {
        password: body?.password,
        confirmPassword: body?.confirmPassword,
      },
      sessionContext.user.id
    );

    return NextResponse.json({
      message: 'رمز عبور جدید ثبت شد و نشست‌های قبلی کارشناس باطل گردید.',
      agent: result.agent,
      revokedSessionsCount: result.revokedSessionsCount,
    });
  } catch (error) {
    const publicError = toPublicError(error, 'بازنشانی رمز عبور انجام نشد.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}
