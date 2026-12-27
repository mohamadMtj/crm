import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { createTarget, listTargets } from '@/lib/targets/service.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { AppError, toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    await ensureBootstrappedOnce();
    await requireManagerApi(request);

    const { searchParams } = new URL(request.url);
    const result = await listTargets({
      agentId: searchParams.get('agentId') || 'all',
      scope: searchParams.get('scope') || 'all',
      status: searchParams.get('status') || 'all',
      dateFrom: searchParams.get('dateFrom') || '',
      dateTo: searchParams.get('dateTo') || '',
    });

    return NextResponse.json(result);
  } catch (error) {
    const pub = toPublicError(error, 'امکان دریافت فهرست اهداف وجود ندارد.');
    return NextResponse.json(pub.body, { status: pub.statusCode });
  }
}

export async function POST(request) {
  try {
    await ensureBootstrappedOnce();
    const session = await requireManagerApi(request);

    let body;
    try {
      body = await request.json();
    } catch {
      throw new AppError('INVALID_JSON', 'Invalid JSON body.', 400, 'فرمت درخواست نامعتبر است.');
    }

    const target = await createTarget(body, session.user.id);
    return NextResponse.json({ message: 'هدف فروش با موفقیت ایجاد شد.', target }, { status: 201 });
  } catch (error) {
    const pub = toPublicError(error, 'ایجاد هدف فروش انجام نشد.');
    return NextResponse.json(pub.body, { status: pub.statusCode });
  }
}
