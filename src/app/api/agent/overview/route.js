import { NextResponse } from 'next/server';
import { ROLES } from '@/lib/config.js';
import { requireApiRole } from '@/lib/auth/authorize.js';
import { listAgentOwnTargets } from '@/lib/targets/service.js';
import { listAgentOwnCommissions } from '@/lib/commissions/service.js';
import { listAgentVisibleEvaluations } from '@/lib/evaluations/service.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    await ensureBootstrappedOnce();
    // Strictly derive identity from authenticated session cookie; ignore any client agentId!
    const session = await requireApiRole(request, [ROLES.AGENT]);
    const userId = session.user.id;

    const [targets, commissions, evaluations] = await Promise.all([
      listAgentOwnTargets(userId),
      listAgentOwnCommissions(userId),
      listAgentVisibleEvaluations(userId),
    ]);

    return NextResponse.json({
      targets,
      commissions,
      evaluations,
    });
  } catch (error) {
    const pub = toPublicError(error, 'امکان دریافت اطلاعات شخصی وجود ندارد.');
    return NextResponse.json(pub.body, { status: pub.statusCode });
  }
}
