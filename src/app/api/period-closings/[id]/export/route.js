import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { getPeriodArchiveById } from '@/lib/period-closing/service.js';
import { generateArchiveExcelBuffer } from '@/lib/period-closing/excel.js';
import { appendAuditLog } from '@/lib/storage/json-store.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request, context) {
  try {
    await ensureBootstrappedOnce();
    const sessionContext = await requireManagerApi(request);
    const { id } = await context.params;

    const result = await getPeriodArchiveById(id);
    const buffer = await generateArchiveExcelBuffer(result);
    const safeFilename = `sales-archive-p${result.archive.periodNumber}-${result.archive.startDate}-to-${result.archive.endDate}.xlsx`;

    await appendAuditLog({
      actorId: sessionContext.user.id,
      action: 'PERIOD_ARCHIVE_EXCEL_EXPORTED',
      entityType: 'monthlySalesArchive',
      entityId: result.archive.id,
      details: {
        periodNumber: result.archive.periodNumber,
        startDate: result.archive.startDate,
        endDate: result.archive.endDate,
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
    const publicError = toPublicError(error, 'تولید فایل اکسل آرشیو با خطا مواجه شد.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}
