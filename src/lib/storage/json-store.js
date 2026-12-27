import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_FILES, SCHEMA_VERSION, getPaths } from '../config.js';
import { AppError } from '../utils/errors.js';
import { generateId, nowIso } from '../utils/id.js';
import { withFileLock, renameWithWindowsRetry } from './file-lock.js';
import { createDefaultStoreData, validateStoreData } from './validators.js';

export function getStoreFilePath(storeKey, options = {}) {
  const filename = DATA_FILES[storeKey];
  if (!filename) {
    throw new AppError('UNKNOWN_STORE', `Unknown store key "${storeKey}".`, 500, 'مخزن داده نامعتبر است.');
  }
  const { dataDir } = getPaths(options);
  return path.join(dataDir, filename);
}

export async function ensureBaseDirectories(options = {}) {
  const paths = getPaths(options);
  await fsp.mkdir(paths.dataDir, { recursive: true });
  await fsp.mkdir(paths.reportUploadsDir, { recursive: true });
  await fsp.mkdir(paths.dailyBackupsDir, { recursive: true });
  await fsp.mkdir(paths.manualBackupsDir, { recursive: true });
  return paths;
}

export async function atomicWriteFile(targetPath, content) {
  const dir = path.dirname(targetPath);
  await fsp.mkdir(dir, { recursive: true });

  const tmpName = `${path.basename(targetPath)}.${process.pid}.${crypto.randomUUID()}.tmp`;
  const tmpPath = path.join(dir, tmpName);
  let handle = null;

  try {
    handle = await fsp.open(tmpPath, 'w');
    await handle.writeFile(content, 'utf8');
    await handle.sync();
    await handle.close();
    handle = null;

    await renameWithWindowsRetry(tmpPath, targetPath);
  } catch (error) {
    if (handle) {
      try {
        await handle.close();
      } catch {
        // Ignore close failure during rollback.
      }
    }
    try {
      await fsp.unlink(tmpPath);
    } catch {
      // Ignore cleanup failure (ENOENT means rename already moved it or creation failed).
    }

    throw new AppError(
      'ATOMIC_WRITE_FAILED',
      `Atomic write failed for ${path.basename(targetPath)}: ${error.message}`,
      500,
      'خطا در ذخیره‌سازی امن اطلاعات رخ داد. فایل اصلی حفظ شده است.'
    );
  }
}

export async function writeValidatedStoreUnlocked(storeKey, data, options = {}) {
  const filePath = getStoreFilePath(storeKey, options);
  const payload = {
    ...data,
    schemaVersion: SCHEMA_VERSION,
    updatedAt: nowIso(),
  };

  validateStoreData(storeKey, payload);
  const serialized = `${JSON.stringify(payload, null, 2)}\n`;
  await atomicWriteFile(filePath, serialized);
  return payload;
}

export async function readStoreUnlocked(storeKey, options = {}) {
  const filePath = getStoreFilePath(storeKey, options);
  let raw;

  try {
    raw = await fsp.readFile(filePath, 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      const defaults = createDefaultStoreData(storeKey);
      return await writeValidatedStoreUnlocked(storeKey, defaults, options);
    }
    throw new AppError(
      'STORAGE_READ_FAILED',
      `Failed reading store "${storeKey}": ${error.message}`,
      500,
      'خطا در خواندن فایل اطلاعات رخ داد.'
    );
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new AppError(
      'CORRUPTED_DATA',
      `Store "${storeKey}" contains corrupted JSON: ${error.message}`,
      500,
      `فایل داده «${DATA_FILES[storeKey]}» دچار خرابی ساختار JSON است و برای جلوگیری از از دست رفتن اطلاعات بازنویسی نشد.`
    );
  }

  try {
    validateStoreData(storeKey, parsed);
  } catch (error) {
    throw new AppError(
      'CORRUPTED_DATA',
      `Store "${storeKey}" failed schema validation: ${error.message}`,
      500,
      `ساختار فایل داده «${DATA_FILES[storeKey]}» نامعتبر است و برای جلوگیری از آسیب بیشتر بازنویسی نشد.`
    );
  }

  return parsed;
}

export async function readStore(storeKey, options = {}) {
  const filePath = getStoreFilePath(storeKey, options);
  return withFileLock(filePath, () => readStoreUnlocked(storeKey, options));
}

export async function writeStore(storeKey, data, options = {}) {
  const filePath = getStoreFilePath(storeKey, options);
  return withFileLock(filePath, () => writeValidatedStoreUnlocked(storeKey, data, options));
}

export async function mutateStore(storeKey, mutator, options = {}) {
  const filePath = getStoreFilePath(storeKey, options);
  return withFileLock(filePath, async () => {
    const current = await readStoreUnlocked(storeKey, options);
    const workingCopy = structuredClone(current);
    const next = await mutator(workingCopy);
    const resultData = next === undefined ? workingCopy : next;
    return await writeValidatedStoreUnlocked(storeKey, resultData, options);
  });
}

export async function initializeAllStores(options = {}) {
  await ensureBaseDirectories(options);
  const keys = Object.keys(DATA_FILES);
  const status = {};

  for (const key of keys) {
    const data = await readStore(key, options);
    status[key] = {
      ok: true,
      schemaVersion: data.schemaVersion,
      updatedAt: data.updatedAt,
      itemCount: Array.isArray(data.items) ? data.items.length : null,
    };
  }

  return status;
}

export async function inspectStorageHealth(options = {}) {
  const keys = Object.keys(DATA_FILES);
  const stores = {};
  let healthy = true;

  for (const key of keys) {
    const filePath = getStoreFilePath(key, options);
    try {
      const exists = await fsp
        .access(filePath)
        .then(() => true)
        .catch(() => false);
      if (!exists) {
        stores[key] = { ok: false, exists: false, code: 'MISSING' };
        healthy = false;
        continue;
      }
      const data = await readStore(key, options);
      stores[key] = {
        ok: true,
        exists: true,
        schemaVersion: data.schemaVersion,
        updatedAt: data.updatedAt,
        itemCount: Array.isArray(data.items) ? data.items.length : null,
      };
    } catch (error) {
      healthy = false;
      stores[key] = {
        ok: false,
        exists: true,
        code: error.code || 'ERROR',
      };
    }
  }

  return { healthy, stores };
}

export async function appendAuditLog(
  { actorId = null, action, entityType, entityId = null, details = {} },
  options = {}
) {
  try {
    await mutateStore(
      'auditLogs',
      (store) => {
        store.items.push({
          id: generateId('aud'),
          actorId,
          action,
          entityType,
          entityId,
          timestamp: nowIso(),
          details: details && typeof details === 'object' ? details : {},
        });
        return store;
      },
      options
    );
  } catch {
    // Audit logging must not obscure primary transaction failures.
  }
}
