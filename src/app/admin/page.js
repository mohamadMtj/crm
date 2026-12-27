import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import AdminShell from '@/components/AdminShell.js';
import Header from '@/components/Header.js';
import AnalyticsDashboard from '@/components/AnalyticsDashboard.js';
import AgentManagementPanel from '@/components/AgentManagementPanel.js';
import DailyReportsPanel from '@/components/DailyReportsPanel.js';
import BulkImportPanel from '@/components/BulkImportPanel.js';
import TargetsPanel from '@/components/TargetsPanel.js';
import CommissionsPanel from '@/components/CommissionsPanel.js';
import EvaluationsPanel from '@/components/EvaluationsPanel.js';
import PeriodClosingPanel from '@/components/PeriodClosingPanel.js';
import BackupPanel from '@/components/BackupPanel.js';
import { ROLES, SESSION_COOKIE_NAME } from '@/lib/config.js';
import { listAgents } from '@/lib/agents/service.js';
import { listDailyReports } from '@/lib/reports/service.js';
import { getAnalyticsReport } from '@/lib/analytics/service.js';
import { listTargets } from '@/lib/targets/service.js';
import { listCommissionPolicies, listCommissionRecords } from '@/lib/commissions/service.js';
import { listEvaluations } from '@/lib/evaluations/service.js';
import { listPeriodArchives } from '@/lib/period-closing/service.js';
import { listImportBatches } from '@/lib/imports/service.js';
import { validateSessionToken } from '@/lib/auth/session.js';
import { listBackups } from '@/lib/storage/backup.js';
import { inspectStorageHealth, readStore } from '@/lib/storage/json-store.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';
import { getTodayInTimezone } from '@/lib/utils/date.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function AdminPage() {
  await ensureBootstrappedOnce();

  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const session = token ? await validateSessionToken(token) : null;

  if (!session) {
    redirect('/login');
  }

  if (session.user.role !== ROLES.MANAGER) {
    return (
      <div className="min-h-dvh flex flex-col">
        <Header user={session.user} />
        <main id="main-content" className="mx-auto w-full max-w-lg px-4 py-16">
          <div className="surface-card p-6 sm:p-8 space-y-4">
            <h1 className="text-lg font-bold text-[var(--status-danger-text)]">عدم دسترسی به این بخش</h1>
            <p className="text-sm text-[var(--text-secondary)] leading-7">
              پنل مدیریت صرفاً برای نقش مدیر قابل دسترسی است. می‌توانید به داشبورد شخصی خود بازگردید.
            </p>
            <Link
              href="/agent"
              className="inline-flex min-h-[40px] items-center rounded-[var(--radius-sm)] bg-[var(--brand)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--brand-hover)]"
            >
              بازگشت به داشبورد من
            </Link>
          </div>
        </main>
      </div>
    );
  }

  const [
    analyticsData,
    agentsData,
    reportsData,
    importBatches,
    targetsData,
    commissionPolicies,
    commissionLedger,
    evaluations,
    periodData,
    backups,
    health,
    auditLogs,
    settings,
  ] = await Promise.all([
    getAnalyticsReport({ period: 'monthly' }),
    listAgents(),
    listDailyReports(),
    listImportBatches(),
    listTargets(),
    listCommissionPolicies(),
    listCommissionRecords(),
    listEvaluations(),
    listPeriodArchives(),
    listBackups(),
    inspectStorageHealth(),
    readStore('auditLogs'),
    readStore('settings'),
  ]);

  const todayDate = getTodayInTimezone(settings?.timezone || 'Asia/Tehran');
  const pendingDraftsCount = importBatches.reduce(
    (sum, b) => sum + Number(b.counts?.needsReview || 0),
    0
  );

  return (
    <AdminShell
      user={session.user}
      storageHealthy={health.healthy}
      pendingDraftsCount={pendingDraftsCount}
      auditCount={auditLogs.items.length}
      agentCounts={agentsData.counts}
      reportsCount={reportsData.summary.reportCount}
      backupsCount={backups.length}
      archivesCount={periodData.archives.length}
      analyticsView={<AnalyticsDashboard initialAnalytics={analyticsData} />}
      reportsView={
        <DailyReportsPanel
          initialReports={reportsData.reports}
          initialSummary={reportsData.summary}
          agents={agentsData.agents}
          defaultDate={todayDate}
        />
      }
      importsView={
        <BulkImportPanel
          agents={agentsData.agents}
          initialBatches={importBatches}
        />
      }
      targetsView={
        <TargetsPanel
          initialTargets={targetsData.targets}
          initialSummary={targetsData.summary}
          agents={agentsData.agents}
          defaultDate={todayDate}
        />
      }
      commissionsView={
        <CommissionsPanel
          initialPolicies={commissionPolicies}
          initialRecords={commissionLedger.records}
          initialTotals={commissionLedger.totals}
          agents={agentsData.agents}
          defaultDate={todayDate}
        />
      }
      evaluationsView={
        <EvaluationsPanel
          initialEvaluations={evaluations}
          agents={agentsData.agents}
          defaultStart={analyticsData.meta.dateFrom}
          defaultEnd={analyticsData.meta.dateTo}
        />
      }
      periodClosingView={
        <PeriodClosingPanel
          initialArchives={periodData.archives}
          initialBoundary={periodData.boundary}
          defaultEndDate={todayDate}
        />
      }
      agentsView={<AgentManagementPanel initialAgents={agentsData.agents} />}
      backupsView={<BackupPanel initialBackups={backups} storageHealth={health} />}
    />
  );
}
