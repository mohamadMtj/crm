import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { previewPeriodClose } from '@/lib/period-closing/service.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    await ensureBootstrappedOnce();
    await requireManagerApi(request);

    const { searchParams } = new URL(request.url);
    const endDate = searchParams.get('endDate') || '';
    const preview = await previewPeriodClose(endDate);

    return NextResponse.json({ preview });
  } catch (error) {
    const publicError = toPublicError(error, 'امکان پیش‌نمایش دوره فروش وجود ندارد.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}
