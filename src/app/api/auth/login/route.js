import { NextResponse } from 'next/server';
import { verifyPassword } from '@/lib/auth/password.js';
import { createSession } from '@/lib/auth/session.js';
import { appendAuditLog, readStore } from '@/lib/storage/json-store.js';
import { sanitizeUser } from '@/lib/storage/validators.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { AppError, toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    await ensureBootstrappedOnce();

    let body;
    try {
      body = await request.json();
    } catch {
      throw new AppError('INVALID_JSON', 'Invalid JSON body.', 400, 'فرمت درخواست نامعتبر است.');
    }

    const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!username || !password) {
      throw new AppError(
        'INVALID_CREDENTIALS',
        'Missing username or password.',
        400,
        'نام کاربری و رمز عبور الزامی است.'
      );
    }

    const usersStore = await readStore('users');
    const user = usersStore.items.find((u) => u.username.toLowerCase() === username);

    const passwordValid = user ? await verifyPassword(password, user.passwordHash) : false;

    if (!user || !passwordValid) {
      await appendAuditLog({
        actorId: user ? user.id : null,
        action: 'LOGIN_FAILED',
        entityType: 'auth',
        entityId: null,
        details: { username },
      });

      throw new AppError(
        'INVALID_CREDENTIALS',
        'Invalid credentials.',
        401,
        'نام کاربری یا رمز عبور نادرست است.'
      );
    }

    if (user.status !== 'active') {
      await appendAuditLog({
        actorId: user.id,
        action: 'LOGIN_BLOCKED_SUSPENDED',
        entityType: 'auth',
        entityId: user.id,
        details: { username, status: user.status },
      });

      throw new AppError(
        'ACCOUNT_SUSPENDED',
        'Account is suspended.',
        403,
        'حساب کاربری شما تعلیق شده است. لطفاً با مدیر تماس بگیرید.'
      );
    }

    const { token, cookieOptions } = await createSession(user);

    await appendAuditLog({
      actorId: user.id,
      action: 'LOGIN_SUCCESS',
      entityType: 'auth',
      entityId: user.id,
      details: { role: user.role },
    });

    const response = NextResponse.json({
      message: 'ورود با موفقیت انجام شد.',
      user: sanitizeUser(user),
    });

    response.cookies.set(cookieOptions.name, token, {
      httpOnly: cookieOptions.httpOnly,
      sameSite: cookieOptions.sameSite,
      path: cookieOptions.path,
      secure: cookieOptions.secure,
      maxAge: cookieOptions.maxAge,
    });

    return response;
  } catch (error) {
    const publicError = toPublicError(error, 'ورود به سیستم انجام نشد.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}
