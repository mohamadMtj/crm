import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { listCommissionRecords } from '@/lib/commissions/service.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    await ensureBootstrappedOnce();
    await requireManagerApi(request);

    const { searchParams } = new URL(request.url);
    const result = await listCommissionRecords({
      agentId: searchParams.get('agentId') || 'all',
      status: searchParams.get('status') || 'all',
    });

    return NextResponse.json(result);
  } catch (error) {
    const pub = toPublicError(error, 'امکان دریافت دفتر پورسانت وجود ندارد.');
    return NextResponse.json(pub.body, { status: pub.statusCode });
  }
}
