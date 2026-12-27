import fsp from 'node:fs/promises';
import path from 'node:path';
import { ALLOWED_UPLOAD_EXTENSIONS, MAX_UPLOAD_BYTES, getPaths } from '../config.js';
import { AppError } from '../utils/errors.js';
import { generateId } from '../utils/id.js';
import { resolveSafeChildPath } from '../utils/path-safety.js';

export const MAX_IMPORT_IMAGES = 10;

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

export function detectImageSignature(buffer) {
  if (!buffer || buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', ext: '.jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: '.png' };
  }

  // WebP: RIFF....WEBP
  const riff = buffer.subarray(0, 4).toString('ascii');
  const webp = buffer.subarray(8, 12).toString('ascii');
  if (riff === 'RIFF' && webp === 'WEBP') {
    return { mime: 'image/webp', ext: '.webp' };
  }

  return null;
}

export async function validateAndStageUploadedImage(file, options = {}) {
  if (!file || typeof file.arrayBuffer !== 'function') {
    throw new AppError('INVALID_UPLOAD', 'Invalid uploaded file object.', 400, 'فایل آپلودشده نامعتبر است.');
  }

  const originalName = typeof file.name === 'string' ? file.name : 'upload';
  const ext = path.extname(originalName).toLowerCase();
  const mime = typeof file.type === 'string' ? file.type.toLowerCase() : '';

  if (ext && !ALLOWED_UPLOAD_EXTENSIONS.includes(ext)) {
    throw new AppError(
      'UNSUPPORTED_FILE_TYPE',
      `Unsupported file extension: ${ext}`,
      400,
      `پسوند فایل «${ext}» مجاز نیست. فقط JPEG، PNG و WebP پشتیبانی می‌شوند.`
    );
  }

  if (mime && !ALLOWED_MIME_TYPES.has(mime)) {
    throw new AppError(
      'UNSUPPORTED_MIME_TYPE',
      `Unsupported MIME type: ${mime}`,
      400,
      'نوع فایل مجاز نیست. فقط تصاویر JPEG، PNG و WebP پشتیبانی می‌شوند.'
    );
  }

  if (file.size <= 0) {
    throw new AppError('EMPTY_UPLOAD', 'Uploaded file is empty.', 400, 'فایل انتخاب‌شده خالی است.');
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    throw new AppError(
      'FILE_TOO_LARGE',
      `File exceeds ${MAX_UPLOAD_BYTES} bytes.`,
      400,
      'حجم هر تصویر نباید بیشتر از ۱۰ مگابایت باشد.'
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw new AppError(
      'FILE_TOO_LARGE',
      'File buffer exceeds limit.',
      400,
      'حجم هر تصویر نباید بیشتر از ۱۰ مگابایت باشد.'
    );
  }

  const detected = detectImageSignature(buffer);
  if (!detected) {
    throw new AppError(
      'INVALID_IMAGE_CONTENT',
      'File magic bytes do not match JPEG/PNG/WebP.',
      400,
      'محتوای فایل با فرمت معتبر تصویر (JPEG، PNG یا WebP) مطابقت ندارد.'
    );
  }

  const { reportUploadsDir } = getPaths(options);
  await fsp.mkdir(reportUploadsDir, { recursive: true });

  // Never use client-provided filename on disk!
  const stagedName = `${generateId('ocrimg')}${detected.ext}`;
  const stagedPath = resolveSafeChildPath(reportUploadsDir, stagedName);
  await fsp.writeFile(stagedPath, buffer);

  return {
    stagedPath,
    stagedName,
    detectedMime: detected.mime,
    bytes: buffer.length,
    cleanup: async () => {
      try {
        await fsp.unlink(stagedPath);
      } catch {
        // Ignore ENOENT during cleanup.
      }
    },
  };
}
