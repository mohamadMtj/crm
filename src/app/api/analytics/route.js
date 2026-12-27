import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { getAnalyticsReport } from '@/lib/analytics/service.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    await ensureBootstrappedOnce();
    await requireManagerApi(request);

    const { searchParams } = new URL(request.url);
    const analytics = await getAnalyticsReport({
      period: searchParams.get('period') || 'monthly',
      periodMode: searchParams.get('periodMode') || '',
      dateFrom: searchParams.get('dateFrom') || '',
      dateTo: searchParams.get('dateTo') || '',
      agentId: searchParams.get('agentId') || 'all',
      rankBy: searchParams.get('rankBy') || 'avgDailySalesAmountToman',
      compareFrom: searchParams.get('compareFrom') || '',
      compareTo: searchParams.get('compareTo') || '',
    });

    return NextResponse.json(analytics);
  } catch (error) {
    const publicError = toPublicError(error, 'امکان دریافت تحلیل‌های عملکرد وجود ندارد.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}
