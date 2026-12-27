import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { createBackup, ensureDailyBackupIfDue, listBackups } from '@/lib/storage/backup.js';
import { appendAuditLog } from '@/lib/storage/json-store.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { AppError, toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    await ensureBootstrappedOnce();
    await requireManagerApi(request);
    const backups = await listBackups();
    return NextResponse.json({ backups });
  } catch (error) {
    const publicError = toPublicError(error, 'امکان دریافت فهرست نسخه‌های پشتیبان وجود ندارد.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}

export async function POST(request) {
  try {
    await ensureBootstrappedOnce();
    const sessionContext = await requireManagerApi(request);

    let body = {};
    try {
      const text = await request.text();
      body = text ? JSON.parse(text) : {};
    } catch {
      throw new AppError('INVALID_JSON', 'Invalid JSON body.', 400, 'فرمت درخواست نامعتبر است.');
    }

    const mode = body?.mode || 'manual';
    if (mode !== 'manual' && mode !== 'daily-check') {
      throw new AppError('INVALID_MODE', 'Invalid backup mode.', 400, 'حالت پشتیبان‌گیری نامعتبر است.');
    }

    if (mode === 'daily-check') {
      const result = await ensureDailyBackupIfDue();
      if (result.created) {
        await appendAuditLog({
          actorId: sessionContext.user.id,
          action: 'DAILY_BACKUP_CREATED',
          entityType: 'backup',
          entityId: result.backup.backupId,
          details: { type: 'daily' },
        });
      }
      return NextResponse.json({
        created: result.created,
        reason: result.reason || null,
        backup: result.backup || null,
      });
    }

    const backup = await createBackup('manual');

    await appendAuditLog({
      actorId: sessionContext.user.id,
      action: 'MANUAL_BACKUP_CREATED',
      entityType: 'backup',
      entityId: backup.backupId,
      details: { type: 'manual' },
    });

    return NextResponse.json(
      {
        message: 'نسخه پشتیبان دستی با موفقیت ایجاد شد.',
        backup,
      },
      { status: 201 }
    );
  } catch (error) {
    const publicError = toPublicError(error, 'ایجاد نسخه پشتیبان انجام نشد.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}
