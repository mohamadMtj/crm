import { NextResponse } from 'next/server';
import {
  extractSessionTokenFromRequest,
  getSessionCookieOptions,
  revokeSessionToken,
  validateSessionToken,
} from '@/lib/auth/session.js';
import { appendAuditLog } from '@/lib/storage/json-store.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    await ensureBootstrappedOnce();
    const token = extractSessionTokenFromRequest(request);

    if (token) {
      const sessionContext = await validateSessionToken(token);
      await revokeSessionToken(token);

      if (sessionContext?.user) {
        await appendAuditLog({
          actorId: sessionContext.user.id,
          action: 'LOGOUT',
          entityType: 'auth',
          entityId: sessionContext.user.id,
          details: {},
        });
      }
    }

    const cookieOptions = getSessionCookieOptions(0);
    const response = NextResponse.json({ message: 'خروج با موفقیت انجام شد.' });
    response.cookies.set(cookieOptions.name, '', {
      httpOnly: cookieOptions.httpOnly,
      sameSite: cookieOptions.sameSite,
      path: cookieOptions.path,
      secure: cookieOptions.secure,
      maxAge: 0,
    });

    return response;
  } catch (error) {
    const publicError = toPublicError(error, 'خطا در خروج از حساب کاربری.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}
