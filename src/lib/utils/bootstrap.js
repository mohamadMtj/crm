import { getPaths } from '../config.js';
import { acquireServerInstanceLock } from '../storage/file-lock.js';
import { ensureBaseDirectories, initializeAllStores } from '../storage/json-store.js';
import { ensureDailyBackupIfDue } from '../storage/backup.js';

const GLOBAL_BOOTSTRAP_KEY = '__salesMgmtBootstrapped';

export async function bootstrapSystem(options = {}) {
  const skipInstanceLock = options.skipInstanceLock === true;
  const runBackupCheck = options.runBackupCheck !== false;

  await ensureBaseDirectories(options);
  const paths = getPaths(options);

  if (!skipInstanceLock) {
    acquireServerInstanceLock(paths.serverLockFile);
  }

  const stores = await initializeAllStores(options);

  let dailyBackup = { created: false, reason: 'skipped' };
  if (runBackupCheck) {
    try {
      dailyBackup = await ensureDailyBackupIfDue(options);
    } catch (error) {
      dailyBackup = {
        created: false,
        reason: 'error',
        errorCode: error.code || 'BACKUP_ERROR',
      };
    }
  }

  return {
    ok: true,
    stores,
    dailyBackup,
  };
}

export async function ensureBootstrappedOnce() {
  if (globalThis[GLOBAL_BOOTSTRAP_KEY]) {
    return globalThis[GLOBAL_BOOTSTRAP_KEY];
  }
  const promise = bootstrapSystem().catch((error) => {
    // Allow retry if bootstrap failed due to a transient error.
    delete globalThis[GLOBAL_BOOTSTRAP_KEY];
    throw error;
  });
  globalThis[GLOBAL_BOOTSTRAP_KEY] = promise;
  return promise;
}
