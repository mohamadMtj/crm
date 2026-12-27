import { NextResponse } from 'next/server';
import { requireManagerApi } from '@/lib/auth/authorize.js';
import { buildEvaluationSnapshot, createEvaluation, listEvaluations } from '@/lib/evaluations/service.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { AppError, toPublicError } from '@/lib/utils/errors.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    await ensureBootstrappedOnce();
    await requireManagerApi(request);

    const { searchParams } = new URL(request.url);
    const previewAgentId = searchParams.get('previewAgentId');
    const periodStart = searchParams.get('periodStart');
    const periodEnd = searchParams.get('periodEnd');

    if (previewAgentId && periodStart && periodEnd) {
      const snapshot = await buildEvaluationSnapshot({
        agentId: previewAgentId,
        periodStart,
        periodEnd,
      });
      return NextResponse.json({ snapshot });
    }

    const evaluations = await listEvaluations({
      agentId: searchParams.get('agentId') || 'all',
    });
    return NextResponse.json({ evaluations });
  } catch (error) {
    const pub = toPublicError(error, 'امکان دریافت ارزیابی‌ها وجود ندارد.');
    return NextResponse.json(pub.body, { status: pub.statusCode });
  }
}

export async function POST(request) {
  try {
    await ensureBootstrappedOnce();
    const session = await requireManagerApi(request);

    let body;
    try {
      body = await request.json();
    } catch {
      throw new AppError('INVALID_JSON', 'Invalid JSON body.', 400, 'فرمت درخواست نامعتبر است.');
    }

    const evaluation = await createEvaluation(body, session.user.id);
    return NextResponse.json({ message: 'ارزیابی عملکرد کارشناس ثبت شد.', evaluation }, { status: 201 });
  } catch (error) {
    const pub = toPublicError(error, 'ثبت ارزیابی انجام نشد.');
    return NextResponse.json(pub.body, { status: pub.statusCode });
  }
}
