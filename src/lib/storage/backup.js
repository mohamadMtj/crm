import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  BACKUP_DATA_KEYS,
  DATA_FILES,
  DEFAULT_BACKUP_RETENTION,
  SCHEMA_VERSION,
  getPaths,
} from '../config.js';
import { AppError } from '../utils/errors.js';
import { formatTehranDate, formatTimestampForFilename, generateId, nowIso } from '../utils/id.js';
import { assertSafeSegment, resolveSafeChildPath } from '../utils/path-safety.js';
import { withFileLock } from './file-lock.js';
import { atomicWriteFile, ensureBaseDirectories, readStore, writeStore } from './json-store.js';
import { validateStoreData } from './validators.js';

function sha256(content) {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

function getBackupTypeDir(type, options = {}) {
  const paths = getPaths(options);
  if (type === 'daily') return paths.dailyBackupsDir;
  if (type === 'manual') return paths.manualBackupsDir;
  throw new AppError('INVALID_BACKUP_TYPE', 'Invalid backup type.', 400, 'نوع پشتیبان نامعتبر است.');
}

async function copyDirectoryEntriesForManifest(backupDir, filesToWrite) {
  await fsp.mkdir(backupDir, { recursive: true });
  for (const [filename, content] of Object.entries(filesToWrite)) {
    const filePath = path.join(backupDir, filename);
    await atomicWriteFile(filePath, content);
  }
}

export async function pruneDailyBackups(retention = DEFAULT_BACKUP_RETENTION, options = {}) {
  const dailyDir = getBackupTypeDir('daily', options);
  await fsp.mkdir(dailyDir, { recursive: true });
  const entries = await fsp.readdir(/*turbopackIgnore: true*/ dailyDir, { withFileTypes: true });
  const backupFolders = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .reverse();

  const toDelete = backupFolders.slice(retention);
  for (const folderName of toDelete) {
    try {
      const target = resolveSafeChildPath(dailyDir, folderName);
      await fsp.rm(target, { recursive: true, force: true });
    } catch {
      // Do not fail backup creation if pruning one old folder fails.
    }
  }
  return toDelete.length;
}

export async function createBackup(type = 'manual', options = {}) {
  if (type !== 'daily' && type !== 'manual') {
    throw new AppError('INVALID_BACKUP_TYPE', 'Backup type must be daily or manual.', 400, 'نوع پشتیبان نامعتبر است.');
  }

  await ensureBaseDirectories(options);
  const typeDir = getBackupTypeDir(type, options);
  const timestamp = nowIso();
  const folderStamp = formatTimestampForFilename(new Date(timestamp));
  const shortId = generateId().slice(0, 8);
  const backupId = `${folderStamp}_${shortId}`;
  const backupDir = resolveSafeChildPath(typeDir, backupId);

  const filesToWrite = {};
  const manifestFiles = {};

  // Read and validate every backed-up store safely before creating the backup directory.
  for (const storeKey of BACKUP_DATA_KEYS) {
    const data = await readStore(storeKey, options);
    const filename = DATA_FILES[storeKey];
    const serialized = `${JSON.stringify(data, null, 2)}\n`;
    filesToWrite[filename] = serialized;
    manifestFiles[filename] = {
      storeKey,
      sha256: sha256(serialized),
      bytes: Buffer.byteLength(serialized, 'utf8'),
      itemCount: Array.isArray(data.items) ? data.items.length : null,
    };
  }

  const manifest = {
    schemaVersion: SCHEMA_VERSION,
    backupId,
    type,
    dateTehran: formatTehranDate(new Date(timestamp)),
    createdAt: timestamp,
    files: manifestFiles,
  };

  filesToWrite['manifest.json'] = `${JSON.stringify(manifest, null, 2)}\n`;

  try {
    await copyDirectoryEntriesForManifest(backupDir, filesToWrite);
  } catch (error) {
    try {
      await fsp.rm(backupDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup error.
    }
    throw new AppError(
      'BACKUP_CREATION_FAILED',
      `Failed creating backup "${backupId}": ${error.message}`,
      500,
      'ایجاد نسخه پشتیبان با خطا مواجه شد. داده‌های اصلی بدون تغییر باقی ماندند.'
    );
  }

  if (type === 'daily') {
    const retention = options.retention ?? DEFAULT_BACKUP_RETENTION;
    await pruneDailyBackups(retention, options);
  }

  return {
    backupId,
    type,
    dateTehran: manifest.dateTehran,
    createdAt: manifest.createdAt,
    fileCount: Object.keys(manifestFiles).length,
    totalBytes: Object.values(manifestFiles).reduce((sum, f) => sum + f.bytes, 0),
  };
}

export async function listBackups(options = {}) {
  await ensureBaseDirectories(options);
  const results = [];

  for (const type of ['daily', 'manual']) {
    const typeDir = getBackupTypeDir(type, options);
    const entries = await fsp.readdir(/*turbopackIgnore: true*/ typeDir, { withFileTypes: true }).catch(() => []);

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      try {
        assertSafeSegment(entry.name, 'backupId');
        const dirPath = resolveSafeChildPath(typeDir, entry.name);
        const manifestRaw = await fsp.readFile(path.join(dirPath, 'manifest.json'), 'utf8');
        const manifest = JSON.parse(manifestRaw);
        const fileEntries = Object.values(manifest.files || {});
        results.push({
          backupId: manifest.backupId || entry.name,
          type,
          dateTehran: manifest.dateTehran || null,
          createdAt: manifest.createdAt || null,
          fileCount: fileEntries.length,
          totalBytes: fileEntries.reduce((sum, f) => sum + (Number(f.bytes) || 0), 0),
          valid: true,
        });
      } catch {
        results.push({
          backupId: entry.name,
          type,
          dateTehran: null,
          createdAt: null,
          fileCount: 0,
          totalBytes: 0,
          valid: false,
        });
      }
    }
  }

  results.sort((a, b) => (b.createdAt || b.backupId).localeCompare(a.createdAt || a.backupId));
  return results;
}

export async function validateBackup(type, backupId, options = {}) {
  if (type !== 'daily' && type !== 'manual') {
    throw new AppError('INVALID_BACKUP_TYPE', 'Invalid backup type.', 400, 'نوع پشتیبان نامعتبر است.');
  }

  const safeId = assertSafeSegment(backupId, 'backupId');
  const typeDir = getBackupTypeDir(type, options);
  const backupDir = resolveSafeChildPath(typeDir, safeId);

  let manifestRaw;
  try {
    manifestRaw = await fsp.readFile(path.join(backupDir, 'manifest.json'), 'utf8');
  } catch {
    throw new AppError(
      'BACKUP_NOT_FOUND',
      `Backup "${safeId}" not found or missing manifest.`,
      404,
      'نسخه پشتیبان انتخاب‌شده یافت نشد یا فایل فهرست آن ناقص است.'
    );
  }

  let manifest;
  try {
    manifest = JSON.parse(manifestRaw);
  } catch {
    throw new AppError(
      'BACKUP_CORRUPTED',
      'Backup manifest is corrupted.',
      400,
      'فایل فهرست نسخه پشتیبان خراب است و قابل بازیابی نیست.'
    );
  }

  if (
    !manifest ||
    manifest.schemaVersion !== SCHEMA_VERSION ||
    !manifest.files ||
    typeof manifest.files !== 'object'
  ) {
    throw new AppError(
      'BACKUP_INVALID_SCHEMA',
      'Backup manifest schema is invalid.',
      400,
      'نسخه یا ساختار نسخه پشتیبان معتبر نیست.'
    );
  }

  const validatedStores = {};

  for (const storeKey of BACKUP_DATA_KEYS) {
    const filename = DATA_FILES[storeKey];
    const meta = manifest.files[filename];
    if (!meta || typeof meta.sha256 !== 'string') {
      throw new AppError(
        'BACKUP_INCOMPLETE',
        `Backup missing metadata for ${filename}.`,
        400,
        `نسخه پشتیبان ناقص است (فایل ${filename} ثبت نشده است).`
      );
    }

    const filePath = resolveSafeChildPath(backupDir, filename);
    let raw;
    try {
      raw = await fsp.readFile(filePath, 'utf8');
    } catch {
      throw new AppError(
        'BACKUP_INCOMPLETE',
        `Backup missing file ${filename}.`,
        400,
        `فایل ${filename} در نسخه پشتیبان یافت نشد.`
      );
    }

    if (sha256(raw) !== meta.sha256) {
      throw new AppError(
        'BACKUP_CHECKSUM_MISMATCH',
        `Checksum mismatch for ${filename}.`,
        400,
        `صحت فایل ${filename} در نسخه پشتیبان تأیید نشد (احتمال دست‌کاری یا خرابی).`
      );
    }

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new AppError(
        'BACKUP_CORRUPTED',
        `Invalid JSON in ${filename}.`,
        400,
        `فایل ${filename} داخل نسخه پشتیبان ساختار JSON معتبر ندارد.`
      );
    }

    validateStoreData(storeKey, parsed);
    validatedStores[storeKey] = parsed;
  }

  return {
    manifest,
    validatedStores,
  };
}

export async function restoreBackup(type, backupId, options = {}) {
  const { manifest, validatedStores } = await validateBackup(type, backupId, options);
  const paths = await ensureBaseDirectories(options);
  const restoreLockPath = path.join(paths.dataDir, '.restore');

  return withFileLock(restoreLockPath, async () => {
    // Capture current data in memory for rollback if any write fails mid-restore.
    const rollbackSnapshots = {};
    for (const storeKey of BACKUP_DATA_KEYS) {
      const targetPath = path.join(paths.dataDir, DATA_FILES[storeKey]);
      try {
        rollbackSnapshots[storeKey] = await fsp.readFile(targetPath, 'utf8');
      } catch (error) {
        if (error && error.code === 'ENOENT') {
          rollbackSnapshots[storeKey] = null;
        } else {
          throw error;
        }
      }
    }

    // Create a safety manual backup before overwriting live data (best effort if current data is valid).
    let safetyBackup = null;
    try {
      safetyBackup = await createBackup('manual', options);
    } catch {
      // If current live data is corrupted, user may be restoring specifically to recover from corruption.
      safetyBackup = null;
    }

    try {
      for (const storeKey of BACKUP_DATA_KEYS) {
        await writeStore(storeKey, validatedStores[storeKey], options);
      }
    } catch (error) {
      // Roll back every file to its pre-restore raw state.
      for (const storeKey of BACKUP_DATA_KEYS) {
        const targetPath = path.join(paths.dataDir, DATA_FILES[storeKey]);
        const originalRaw = rollbackSnapshots[storeKey];
        try {
          if (originalRaw === null) {
            await fsp.unlink(targetPath).catch(() => {});
          } else {
            await atomicWriteFile(targetPath, originalRaw);
          }
        } catch {
          // Best effort rollback.
        }
      }

      throw new AppError(
        'RESTORE_FAILED',
        `Restore failed and original data rollback attempted: ${error.message}`,
        500,
        'بازیابی نسخه پشتیبان با خطا مواجه شد. تلاش برای بازگرداندن اطلاعات قبلی انجام شد.'
      );
    }

    return {
      restoredBackupId: manifest.backupId,
      restoredFromType: type,
      restoredAt: nowIso(),
      safetyBackupId: safetyBackup ? safetyBackup.backupId : null,
      restoredFiles: BACKUP_DATA_KEYS.map((key) => DATA_FILES[key]),
    };
  });
}

export async function ensureDailyBackupIfDue(options = {}) {
  await ensureBaseDirectories(options);
  const settings = await readStore('settings', options);
  if (!settings.backup.autoDailyEnabled) {
    return { created: false, reason: 'disabled' };
  }

  const today = formatTehranDate();
  const backups = await listBackups(options);
  const alreadyExists = backups.some((b) => b.type === 'daily' && b.valid && b.dateTehran === today);

  if (alreadyExists) {
    return { created: false, reason: 'already_exists', dateTehran: today };
  }

  const backup = await createBackup('daily', {
    ...options,
    retention: settings.backup.retentionDays || DEFAULT_BACKUP_RETENTION,
  });

  await writeStore(
    'settings',
    {
      ...settings,
      backup: {
        ...settings.backup,
        lastDailyBackupAt: backup.createdAt,
      },
    },
    options
  );

  return { created: true, backup };
}
