import { NextResponse } from 'next/server';
import { getSessionFromRequest } from '@/lib/auth/session.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    await ensureBootstrappedOnce();
    const sessionContext = await getSessionFromRequest(request);

    if (!sessionContext) {
      return NextResponse.json(
        { error: 'UNAUTHORIZED', message: 'نشست کاربری فعال نیست.' },
        { status: 401 }
      );
    }

    return NextResponse.json({
      user: sessionContext.user,
      expiresAt: sessionContext.session.expiresAt,
    });
  } catch (error) {
    const publicError = toPublicError(error);
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}
