import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { restoreBackup } from '@/lib/storage/backup.js';
import { appendAuditLog } from '@/lib/storage/json-store.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { AppError, toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    await ensureBootstrappedOnce();
    const sessionContext = await requireManagerApi(request);

    let body;
    try {
      body = await request.json();
    } catch {
      throw new AppError('INVALID_JSON', 'Invalid JSON body.', 400, 'فرمت درخواست نامعتبر است.');
    }

    const type = body?.type;
    const backupId = body?.backupId;

    if ((type !== 'daily' && type !== 'manual') || typeof backupId !== 'string' || !backupId) {
      throw new AppError(
        'INVALID_RESTORE_REQUEST',
        'Invalid backup type or backupId.',
        400,
        'نوع یا شناسه نسخه پشتیبان نامعتبر است.'
      );
    }

    const result = await restoreBackup(type, backupId);

    await appendAuditLog({
      actorId: sessionContext.user.id,
      action: 'BACKUP_RESTORED',
      entityType: 'backup',
      entityId: result.restoredBackupId,
      details: {
        restoredFromType: type,
        safetyBackupId: result.safetyBackupId,
      },
    });

    return NextResponse.json({
      message: 'بازیابی نسخه پشتیبان با موفقیت انجام شد.',
      result,
    });
  } catch (error) {
    const publicError = toPublicError(error, 'بازیابی نسخه پشتیبان انجام نشد.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}
