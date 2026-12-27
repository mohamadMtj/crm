import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { createAgent, listAgents } from '@/lib/agents/service.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { AppError, toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    await ensureBootstrappedOnce();
    await requireManagerApi(request);

    const { searchParams } = new URL(request.url);
    const search = searchParams.get('search') || '';
    const status = searchParams.get('status') || 'all';

    const result = await listAgents({ search, status });
    return NextResponse.json(result);
  } catch (error) {
    const publicError = toPublicError(error, 'امکان دریافت فهرست کارشناسان وجود ندارد.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}

export async function POST(request) {
  try {
    await ensureBootstrappedOnce();
    const sessionContext = await requireManagerApi(request);

    let body;
    try {
      body = await request.json();
    } catch {
      throw new AppError('INVALID_JSON', 'Invalid JSON body.', 400, 'فرمت درخواست نامعتبر است.');
    }

    const agent = await createAgent(
      {
        name: body?.name,
        username: body?.username,
        password: body?.password,
        confirmPassword: body?.confirmPassword,
      },
      sessionContext.user.id
    );

    return NextResponse.json(
      {
        message: 'حساب کارشناس با موفقیت ایجاد شد.',
        agent,
      },
      { status: 201 }
    );
  } catch (error) {
    const publicError = toPublicError(error, 'ایجاد حساب کارشناس انجام نشد.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}
