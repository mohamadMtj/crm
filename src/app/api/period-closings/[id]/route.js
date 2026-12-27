import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { getPeriodArchiveById } from '@/lib/period-closing/service.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Archives are immutable: only GET is exposed; no PUT/PATCH/DELETE handlers exist.
export async function GET(request, context) {
  try {
    await ensureBootstrappedOnce();
    await requireManagerApi(request);
    const { id } = await context.params;

    const result = await getPeriodArchiveById(id);
    return NextResponse.json(result);
  } catch (error) {
    const publicError = toPublicError(error, 'امکان دریافت جزئیات آرشیو وجود ندارد.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}
