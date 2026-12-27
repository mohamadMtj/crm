import path from 'node:path';
import { AppError } from './errors.js';

const SAFE_SEGMENT_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;

const WINDOWS_RESERVED_NAMES = new Set([
  'con', 'prn', 'aux', 'nul',
  'com1', 'com2', 'com3', 'com4', 'com5', 'com6', 'com7', 'com8', 'com9',
  'lpt1', 'lpt2', 'lpt3', 'lpt4', 'lpt5', 'lpt6', 'lpt7', 'lpt8', 'lpt9',
]);

export function assertSafeSegment(segment, label = 'identifier') {
  if (typeof segment !== 'string' || !SAFE_SEGMENT_REGEX.test(segment)) {
    throw new AppError('INVALID_PATH_SEGMENT', `Invalid ${label}.`, 400, 'شناسه یا نام فایل نامعتبر است.');
  }

  if (segment.includes('..') || segment.includes('/') || segment.includes('\\') || segment.includes('\0')) {
    throw new AppError('PATH_TRAVERSAL_DETECTED', `Unsafe ${label}.`, 400, 'مسیر درخواستی مجاز نیست.');
  }

  const baseName = segment.split('.')[0].toLowerCase();
  if (WINDOWS_RESERVED_NAMES.has(baseName)) {
    throw new AppError('RESERVED_FILENAME', `Reserved Windows name for ${label}.`, 400, 'نام انتخاب‌شده در ویندوز مجاز نیست.');
  }

  return segment;
}

export function resolveSafeChildPath(baseDir, ...segments) {
  const resolvedBase = path.resolve(baseDir);
  const safeSegments = segments.map((segment) => assertSafeSegment(segment));
  const resolvedTarget = path.resolve(resolvedBase, ...safeSegments);
  const relative = path.relative(resolvedBase, resolvedTarget);

  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new AppError(
      'PATH_TRAVERSAL_DETECTED',
      'Target path escapes the allowed base directory.',
      400,
      'دسترسی به مسیر خارج از محدوده مجاز رد شد.'
    );
  }

  return resolvedTarget;
}
