import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { calculateCommissionsForPeriod } from '@/lib/commissions/service.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { AppError, toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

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

    const result = await calculateCommissionsForPeriod(
      {
        policyId: body?.policyId,
        dateFrom: body?.dateFrom,
        dateTo: body?.dateTo,
        agentId: body?.agentId || 'all',
        manualEntry: body?.manualEntry || null,
      },
      session.user.id
    );

    return NextResponse.json(
      {
        message: `${result.created.length} رکورد پورسانت ثبت شد (${result.skippedDuplicates} مورد تکراری رد شد).`,
        ...result,
      },
      { status: 201 }
    );
  } catch (error) {
    const pub = toPublicError(error, 'محاسبه پورسانت انجام نشد.');
    return NextResponse.json(pub.body, { status: pub.statusCode });
  }
}
