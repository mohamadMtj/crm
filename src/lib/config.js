import path from 'node:path';

export const SCHEMA_VERSION = 1;

export const DATA_FILES = {
  users: 'users.json',
  sessions: 'sessions.json',
  dailyReports: 'daily-reports.json',
  reportImports: 'report-imports.json',
  reportDrafts: 'report-drafts.json',
  salesTargets: 'sales-targets.json',
  commissionPolicies: 'commission-policies.json',
  commissionRecords: 'commission-records.json',
  agentEvaluations: 'agent-evaluations.json',
  monthlySalesArchives: 'monthly-sales-archives.json',
  settings: 'settings.json',
  auditLogs: 'audit-logs.json',
};

export const BACKUP_DATA_KEYS = [
  'users',
  'dailyReports',
  'reportImports',
  'reportDrafts',
  'salesTargets',
  'commissionPolicies',
  'commissionRecords',
  'agentEvaluations',
  'monthlySalesArchives',
  'settings',
  'auditLogs',
];

export const ROLES = {
  MANAGER: 'manager',
  AGENT: 'agent',
};

export const SESSION_COOKIE_NAME = 'sales_session';
export const SESSION_TTL_HOURS = 12;
export const DEFAULT_BACKUP_RETENTION = 30;
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB (prepared for future phases)
export const ALLOWED_UPLOAD_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'];

export function getPaths(overrides = {}) {
  const rootDir = path.resolve(/*turbopackIgnore: true*/ overrides.rootDir || process.env.APP_ROOT_DIR || process.cwd());
  const dataDir = path.resolve(/*turbopackIgnore: true*/ overrides.dataDir || process.env.DATA_DIR || path.join(rootDir, 'data'));
  const uploadsDir = path.resolve(/*turbopackIgnore: true*/ overrides.uploadsDir || process.env.UPLOADS_DIR || path.join(rootDir, 'uploads'));
  const reportUploadsDir = path.join(uploadsDir, 'reports');
  const backupsDir = path.resolve(/*turbopackIgnore: true*/ overrides.backupsDir || process.env.BACKUPS_DIR || path.join(rootDir, 'backups'));
  const dailyBackupsDir = path.join(backupsDir, 'daily');
  const manualBackupsDir = path.join(backupsDir, 'manual');

  return {
    rootDir,
    dataDir,
    uploadsDir,
    reportUploadsDir,
    backupsDir,
    dailyBackupsDir,
    manualBackupsDir,
    serverLockFile: path.join(dataDir, '.server.lock'),
  };
}
