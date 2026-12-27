import { NextResponse } from 'next/server';
import { ROLES } from '@/lib/config.js';
import { requireApiRole } from '@/lib/auth/authorize.js';
import { listAgentOwnReports } from '@/lib/reports/service.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    await ensureBootstrappedOnce();
    // Strictly derive agent identity from the server-side session cookie;
    // ignore any agentId passed in query string or headers.
    const sessionContext = await requireApiRole(request, [ROLES.AGENT]);

    const { searchParams } = new URL(request.url);
    const result = await listAgentOwnReports(sessionContext.user.id, {
      date: searchParams.get('date') || '',
      dateFrom: searchParams.get('dateFrom') || '',
      dateTo: searchParams.get('dateTo') || '',
      periodFilter: searchParams.get('periodFilter') || 'all',
    });

    return NextResponse.json(result);
  } catch (error) {
    const publicError = toPublicError(error, 'امکان دریافت گزارش‌های شما وجود ندارد.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}
