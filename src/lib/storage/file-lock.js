import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { AppError } from '../utils/errors.js';

const GLOBAL_STATE_KEY = '__salesMgmtLockState';

function getGlobalState() {
  if (!globalThis[GLOBAL_STATE_KEY]) {
    globalThis[GLOBAL_STATE_KEY] = {
      fileQueues: new Map(),
      instanceLocks: new Map(),
      exitHooksRegistered: false,
    };
  }
  return globalThis[GLOBAL_STATE_KEY];
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  if (pid === process.pid) {
    return true;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM means the process exists but belongs to another user/elevation level
    return error && error.code === 'EPERM';
  }
}

async function readLockMetadata(lockPath) {
  try {
    const raw = await fsp.readFile(lockPath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

async function tryRemoveStaleLock(lockPath, staleMs) {
  try {
    const stats = await fsp.stat(lockPath);
    const meta = await readLockMetadata(lockPath);
    const ageMs = Date.now() - stats.mtimeMs;

    if (meta && Number.isInteger(meta.pid) && !isProcessAlive(meta.pid)) {
      await fsp.unlink(lockPath);
      return true;
    }

    if (!meta && ageMs > Math.min(staleMs, 5000)) {
      await fsp.unlink(lockPath);
      return true;
    }

    if (ageMs > staleMs) {
      await fsp.unlink(lockPath);
      return true;
    }

    return false;
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return true;
    }
    return false;
  }
}

async function acquireCrossProcessLock(lockPath, options = {}) {
  const timeoutMs = options.timeoutMs ?? 10000;
  const retryDelayMs = options.retryDelayMs ?? 25;
  const staleMs = options.staleMs ?? 30000;
  const token = crypto.randomUUID();
  const startedAt = Date.now();

  await fsp.mkdir(path.dirname(lockPath), { recursive: true });

  while (true) {
    try {
      const handle = await fsp.open(lockPath, 'wx');
      const payload = JSON.stringify({
        pid: process.pid,
        token,
        createdAt: new Date().toISOString(),
      });
      await handle.writeFile(payload, 'utf8');
      await handle.close();

      return async function release() {
        try {
          const meta = await readLockMetadata(lockPath);
          if (!meta || meta.token === token) {
            await fsp.unlink(lockPath);
          }
        } catch (error) {
          if (!error || error.code !== 'ENOENT') {
            // Do not crash on cleanup; stale lock recovery handles leftover locks.
          }
        }
      };
    } catch (error) {
      if (!error || (error.code !== 'EEXIST' && error.code !== 'EPERM' && error.code !== 'EACCES')) {
        throw error;
      }

      if (error.code === 'EEXIST') {
        await tryRemoveStaleLock(lockPath, staleMs);
      }

      if (Date.now() - startedAt >= timeoutMs) {
        throw new AppError(
          'FILE_LOCK_TIMEOUT',
          `Timed out acquiring lock for ${path.basename(lockPath)}`,
          503,
          'فایل اطلاعات در حال به‌روزرسانی است. لطفاً چند لحظه دیگر دوباره تلاش کنید.'
        );
      }

      const jitter = Math.floor(Math.random() * 15);
      await sleep(retryDelayMs + jitter);
    }
  }
}

export async function withFileLock(targetFilePath, fn, options = {}) {
  const normalizedTarget = path.resolve(targetFilePath).toLowerCase();
  const lockPath = `${path.resolve(targetFilePath)}.lock`;
  const state = getGlobalState();

  const previous = state.fileQueues.get(normalizedTarget) || Promise.resolve();
  let releaseQueue;
  const current = new Promise((resolve) => {
    releaseQueue = resolve;
  });

  const tail = previous.then(() => current, () => current);
  state.fileQueues.set(normalizedTarget, tail);

  await previous;

  let releaseProcessLock = null;
  try {
    releaseProcessLock = await acquireCrossProcessLock(lockPath, options);
    return await fn();
  } finally {
    if (releaseProcessLock) {
      await releaseProcessLock();
    }
    releaseQueue();
    if (state.fileQueues.get(normalizedTarget) === tail) {
      state.fileQueues.delete(normalizedTarget);
    }
  }
}

function registerExitHooksOnce() {
  const state = getGlobalState();
  if (state.exitHooksRegistered) {
    return;
  }
  state.exitHooksRegistered = true;

  const cleanupAll = () => {
    for (const [lockPath, entry] of state.instanceLocks.entries()) {
      try {
        const raw = fs.readFileSync(lockPath, 'utf8');
        const meta = JSON.parse(raw);
        if (meta && meta.token === entry.token && meta.pid === process.pid) {
          fs.unlinkSync(lockPath);
        }
      } catch {
        // Ignore cleanup errors on exit.
      }
    }
    state.instanceLocks.clear();
  };

  process.once('exit', cleanupAll);
  process.once('SIGINT', () => {
    cleanupAll();
    process.exit(0);
  });
  process.once('SIGTERM', () => {
    cleanupAll();
    process.exit(0);
  });
}

export function acquireServerInstanceLock(lockFilePath) {
  const resolvedLock = path.resolve(lockFilePath);
  const state = getGlobalState();

  if (state.instanceLocks.has(resolvedLock)) {
    return state.instanceLocks.get(resolvedLock);
  }

  fs.mkdirSync(path.dirname(resolvedLock), { recursive: true });

  const token = crypto.randomUUID();
  const payload = JSON.stringify(
    {
      pid: process.pid,
      token,
      startedAt: new Date().toISOString(),
      app: 'sales-performance-management',
    },
    null,
    2
  );

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const fd = fs.openSync(resolvedLock, 'wx');
      fs.writeFileSync(fd, payload, 'utf8');
      fs.closeSync(fd);

      const entry = {
        lockFilePath: resolvedLock,
        pid: process.pid,
        token,
      };
      state.instanceLocks.set(resolvedLock, entry);
      registerExitHooksOnce();
      return entry;
    } catch (error) {
      if (!error || error.code !== 'EEXIST') {
        throw error;
      }

      let existing = null;
      try {
        existing = JSON.parse(fs.readFileSync(resolvedLock, 'utf8'));
      } catch {
        existing = null;
      }

      if (existing && Number.isInteger(existing.pid)) {
        if (existing.pid === process.pid) {
          const entry = {
            lockFilePath: resolvedLock,
            pid: process.pid,
            token: existing.token || token,
          };
          state.instanceLocks.set(resolvedLock, entry);
          return entry;
        }
        if (isProcessAlive(existing.pid)) {
          throw new AppError(
            'INSTANCE_ALREADY_RUNNING',
            `Another server instance (PID ${existing.pid}) is already using this data directory.`,
            409,
            'یک نمونه دیگر از برنامه در حال استفاده از این پوشه اطلاعات است. اجرای هم‌زمان چند سرور مجاز نیست.'
          );
        }
      }

      // Existing lock belongs to a dead process or is unreadable; remove stale lock and retry.
      try {
        fs.unlinkSync(resolvedLock);
      } catch (unlinkError) {
        if (!unlinkError || unlinkError.code !== 'ENOENT') {
          throw unlinkError;
        }
      }
    }
  }

  throw new AppError(
    'INSTANCE_LOCK_FAILED',
    'Could not acquire single-instance server lock.',
    500,
    'امکان دریافت قفل تک‌نمونه‌ای سرور وجود ندارد.'
  );
}

export function releaseServerInstanceLock(lockFilePath) {
  const resolvedLock = path.resolve(lockFilePath);
  const state = getGlobalState();
  const entry = state.instanceLocks.get(resolvedLock);
  if (!entry) {
    return;
  }

  try {
    const meta = JSON.parse(fs.readFileSync(resolvedLock, 'utf8'));
    if (meta && meta.token === entry.token && meta.pid === process.pid) {
      fs.unlinkSync(resolvedLock);
    }
  } catch {
    // Ignore cleanup errors.
  } finally {
    state.instanceLocks.delete(resolvedLock);
  }
}

export async function renameWithWindowsRetry(srcPath, destPath, options = {}) {
  const maxAttempts = options.maxAttempts ?? 10;
  const baseDelayMs = options.baseDelayMs ?? 20;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await fsp.rename(srcPath, destPath);
      return;
    } catch (error) {
      const retryable =
        error && (error.code === 'EPERM' || error.code === 'EBUSY' || error.code === 'EACCES');

      if (!retryable || attempt === maxAttempts) {
        throw error;
      }

      await sleep(baseDelayMs * attempt);
    }
  }
}
