import { NextResponse } from 'next/server';
import { inspectStorageHealth, readStore } from '@/lib/storage/json-store.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await ensureBootstrappedOnce();
    const health = await inspectStorageHealth();
    let setupRequired = true;
    try {
      const users = await readStore('users');
      setupRequired = users.items.length === 0;
    } catch {
      setupRequired = false;
    }

    return NextResponse.json(
      {
        status: health.healthy ? 'ok' : 'degraded',
        phase: 0,
        storageHealthy: health.healthy,
        setupRequired,
        stores: Object.fromEntries(
          Object.entries(health.stores).map(([key, value]) => [
            key,
            {
              ok: value.ok,
              schemaVersion: value.schemaVersion ?? null,
              updatedAt: value.updatedAt ?? null,
            },
          ])
        ),
        serverTime: new Date().toISOString(),
      },
      { status: health.healthy ? 200 : 503 }
    );
  } catch (error) {
    const publicError = toPublicError(error, 'وضعیت سیستم قابل بررسی نیست.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}
