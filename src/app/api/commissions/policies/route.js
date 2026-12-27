import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { createCommissionPolicy, listCommissionPolicies } from '@/lib/commissions/service.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { AppError, toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    await ensureBootstrappedOnce();
    await requireManagerApi(request);

    const policies = await listCommissionPolicies();
    return NextResponse.json({ policies });
  } catch (error) {
    const pub = toPublicError(error, 'امکان دریافت سیاست‌های پورسانت وجود ندارد.');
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

    const policy = await createCommissionPolicy(body, session.user.id);
    return NextResponse.json(
      { message: 'سیاست پورسانت به‌صورت پیش‌نویس ایجاد شد. برای محاسبه، ابتدا آن را فعال کنید.', policy },
      { status: 201 }
    );
  } catch (error) {
    const pub = toPublicError(error, 'ایجاد سیاست پورسانت انجام نشد.');
    return NextResponse.json(pub.body, { status: pub.statusCode });
  }
}
