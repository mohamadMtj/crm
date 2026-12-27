import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import AgentAnalyticsSummary from '@/components/AgentAnalyticsSummary.js';
import AgentGoalsSection from '@/components/AgentGoalsSection.js';
import AgentReportsView from '@/components/AgentReportsView.js';
import LogoutButton from '@/components/LogoutButton.js';
import StatusBadge from '@/components/StatusBadge.js';
import { BrandMark } from '@/components/ui/Icons.js';
import { ROLES, SESSION_COOKIE_NAME } from '@/lib/config.js';
import { getAgentOwnAnalytics } from '@/lib/analytics/service.js';
import { listAgentOwnReports } from '@/lib/reports/service.js';
import { listAgentOwnTargets } from '@/lib/targets/service.js';
import { listAgentOwnCommissions } from '@/lib/commissions/service.js';
import { listAgentVisibleEvaluations } from '@/lib/evaluations/service.js';
import { validateSessionToken } from '@/lib/auth/session.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function AgentHomePage() {
  await ensureBootstrappedOnce();

  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const session = token ? await validateSessionToken(token) : null;

  if (!session) redirect('/login');
  if (session.user.role === ROLES.MANAGER) redirect('/admin');

  const user = session.user;
  const [ownReportsData, ownAnalytics, ownTargets, ownCommissions, visibleEvaluations] = await Promise.all([
    listAgentOwnReports(user.id),
    getAgentOwnAnalytics(user.id, { period: 'monthly' }),
    listAgentOwnTargets(user.id),
    listAgentOwnCommissions(user.id),
    listAgentVisibleEvaluations(user.id),
  ]);

  return (
    <div className="min-h-dvh flex flex-col bg-[var(--bg-canvas)]">
      <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <Link href="/agent" className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--brand)] text-white shadow-[var(--shadow-xs)]">
              <BrandMark size={18} />
            </span>
            <div className="min-w-0">
              <div className="text-sm font-bold text-[var(--text-primary)] truncate">
                <span className="sm:hidden">داشبورد من</span>
                <span className="hidden sm:inline">داشبورد کارشناس فروش</span>
              </div>
              <div className="text-[11px] text-[var(--text-muted)] truncate leading-none mt-0.5">{user.name}</div>
            </div>
          </Link>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline-flex">
              <StatusBadge tone={user.status === 'active' ? 'ok' : 'warn'}>
                {user.status === 'active' ? 'حساب فعال' : 'تعلیق‌شده'}
              </StatusBadge>
            </span>
            <LogoutButton />
          </div>
        </div>
      </header>

      <main id="main-content" className="mx-auto w-full max-w-5xl flex-1 px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
              سلام، {user.name}
            </h1>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-0.5">
              نام کاربری: <span className="font-mono" dir="ltr">{user.username}</span> • نمایش صرفاً گزارش‌های تأییدشده شخصی
            </p>
          </div>
          <StatusBadge tone={user.status === 'active' ? 'ok' : 'warn'} className="sm:hidden">
            {user.status === 'active' ? 'فعال' : 'تعلیق‌شده'}
          </StatusBadge>
        </div>

        <AgentAnalyticsSummary analytics={ownAnalytics} />

        <AgentGoalsSection
          targets={ownTargets}
          commissions={ownCommissions}
          evaluations={visibleEvaluations}
        />

        <AgentReportsView
          initialReports={ownReportsData.reports}
          initialSummary={ownReportsData.summary}
        />
      </main>
    </div>
  );
}
