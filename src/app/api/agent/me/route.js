import { NextResponse } from 'next/server';
import { ROLES } from '@/lib/config.js';
import { requireApiRole } from '@/lib/auth/authorize.js';
import { getAgentProfileByUserId } from '@/lib/agents/service.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    await ensureBootstrappedOnce();
    // Identity is derived strictly from the server-side session cookie;
    // any agentId supplied in query parameters or headers is ignored.
    const sessionContext = await requireApiRole(request, [ROLES.AGENT]);
    const agent = await getAgentProfileByUserId(sessionContext.user.id);

    return NextResponse.json({ agent });
  } catch (error) {
    const publicError = toPublicError(error, 'امکان دریافت پروفایل کارشناس وجود ندارد.');
    return NextResponse.json(publicError.body, { status: publicError.statusCode });
  }
}
