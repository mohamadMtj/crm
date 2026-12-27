import { NextResponse } from 'next/server';
import { ROLES } from '@/lib/config.js';
import { hashPassword } from '@/lib/auth/password.js';
import { createSession } from '@/lib/auth/session.js';
import { appendAuditLog, mutateStore, readStore } from '@/lib/storage/json-store.js';
import { sanitizeUser } from '@/lib/storage/validators.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { AppError, toPublicError } from '@/lib/utils/errors.js';
import { generateId, nowIso } from '@/lib/utils/id.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,40}$/;

export async function GET() {
  try {
    await ensureBootstrappedOnce();
    const users = await readStore('users');
    return NextResponse.json({
      setupRequired: users.items.length === 0,
    });
  } catch (error) {
    const publicError = toPublicError(error);
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}

export async function POST(request) {
  try {
    await ensureBootstrappedOnce();

    let body;
    try {
      body = await request.json();
    } catch {
      throw new AppError('INVALID_JSON', 'Invalid JSON body.', 400, 'فرمت درخواست نامعتبر است.');
    }

    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    if (name.length < 2 || name.length > 80) {
      throw new AppError(
        'INVALID_NAME',
        'Name must be between 2 and 80 characters.',
        400,
        'نام مدیر باید بین ۲ تا ۸۰ کاراکتر باشد.'
      );
    }

    if (!USERNAME_REGEX.test(username)) {
      throw new AppError(
        'INVALID_USERNAME',
        'Invalid username format.',
        400,
        'نام کاربری باید بین ۳ تا ۴۰ کاراکتر انگلیسی، عدد، نقطه، خط تیره یا زیرخط باشد.'
      );
    }

    const passwordHash = await hashPassword(password);
    const timestamp = nowIso();
    let createdManager = null;

    // Atomic check-and-create inside the file lock prevents concurrent setup races.
    await mutateStore('users', (store) => {
      if (store.items.length > 0) {
        throw new AppError(
          'SETUP_ALREADY_COMPLETED',
          'Initial setup has already been completed.',
          409,
          'راه‌اندازی اولیه قبلاً انجام شده است.'
        );
      }

      createdManager = {
        id: generateId('usr'),
        name,
        username,
        passwordHash,
        role: ROLES.MANAGER,
        status: 'active',
        createdAt: timestamp,
        updatedAt: timestamp,
      };

      store.items.push(createdManager);
      return store;
    });

    const { token, cookieOptions } = await createSession(createdManager);

    await appendAuditLog({
      actorId: createdManager.id,
      action: 'INITIAL_MANAGER_SETUP',
      entityType: 'user',
      entityId: createdManager.id,
      details: { username: createdManager.username, role: ROLES.MANAGER },
    });

    const response = NextResponse.json(
      {
        message: 'حساب مدیر با موفقیت ایجاد شد.',
        user: sanitizeUser(createdManager),
      },
      { status: 201 }
    );
    response.cookies.set(cookieOptions.name, token, {
      httpOnly: cookieOptions.httpOnly,
      sameSite: cookieOptions.sameSite,
      path: cookieOptions.path,
      secure: cookieOptions.secure,
      maxAge: cookieOptions.maxAge,
    });

    return response;
  } catch (error) {
    const publicError = toPublicError(error, 'راه‌اندازی حساب مدیر انجام نشد.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}
