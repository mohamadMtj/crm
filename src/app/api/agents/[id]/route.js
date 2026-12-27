import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { updateAgentDetails } from '@/lib/agents/service.js';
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

    const agent = await updateAgentDetails(
      id,
      {
        name: body?.name,
        username: body?.username,
      },
      sessionContext.user.id
    );

    return NextResponse.json({
      message: 'اطلاعات کارشناس با موفقیت به‌روزرسانی شد.',
      agent,
    });
  } catch (error) {
    const publicError = toPublicError(error, 'ویرایش اطلاعات کارشناس انجام نشد.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}
