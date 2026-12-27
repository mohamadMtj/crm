import { NextResponse } from 'next/server';
import { ROLES } from '@/lib/config.js';
import { requireApiRole } from '@/lib/auth/authorize.js';
import { getAgentOwnAnalytics } from '@/lib/analytics/service.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    await ensureBootstrappedOnce();
    // Strictly bind analytics identity to authenticated session user;
    // ignore any agentId query parameter supplied by the client.
    const sessionContext = await requireApiRole(request, [ROLES.AGENT]);

    const { searchParams } = new URL(request.url);
    const analytics = await getAgentOwnAnalytics(sessionContext.user.id, {
      period: searchParams.get('period') || 'monthly',
      dateFrom: searchParams.get('dateFrom') || '',
      dateTo: searchParams.get('dateTo') || '',
      compareFrom: searchParams.get('compareFrom') || '',
      compareTo: searchParams.get('compareTo') || '',
    });

    return NextResponse.json(analytics);
  } catch (error) {
    const publicError = toPublicError(error, 'امکان دریافت تحلیل‌های شخصی وجود ندارد.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}
