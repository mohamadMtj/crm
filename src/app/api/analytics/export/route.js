import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { getAnalyticsReport } from '@/lib/analytics/service.js';
import { generateAnalyticsExcelBuffer } from '@/lib/analytics/excel.js';
import { appendAuditLog } from '@/lib/storage/json-store.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    await ensureBootstrappedOnce();
    const sessionContext = await requireManagerApi(request);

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

    const buffer = await generateAnalyticsExcelBuffer(analytics);
    const safeFilename = `sales-analytics-${analytics.meta.dateFrom}-to-${analytics.meta.dateTo}.xlsx`;

    await appendAuditLog({
      actorId: sessionContext.user.id,
      action: 'ANALYTICS_EXCEL_EXPORTED',
      entityType: 'analytics',
      entityId: null,
      details: {
        dateFrom: analytics.meta.dateFrom,
        dateTo: analytics.meta.dateTo,
        agentId: analytics.meta.agentId,
        reportCount: analytics.dailyReports.length,
      },
    });

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${safeFilename}"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    const publicError = toPublicError(error, 'تولید فایل اکسل با خطا مواجه شد.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}
