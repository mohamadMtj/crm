import fs from 'node:fs';
import path from 'node:path';
import { AppError } from '../utils/errors.js';

function findLocalFasLangInfo() {
  const roots = [
    path.join(process.cwd(), 'node_modules', '@tesseract.js-data', 'fas'),
  ];

  for (const pkgRoot of roots) {
    if (!fs.existsSync(/*turbopackIgnore: true*/ pkgRoot)) continue;

    // Check known package subdirectories first
    const candidates = [
      path.join(pkgRoot, '4.0.0_best_int'),
      path.join(pkgRoot, '4.0.0'),
      path.join(pkgRoot, '4.0.0_fast'),
      pkgRoot,
    ];

    for (const dir of candidates) {
      if (!fs.existsSync(/*turbopackIgnore: true*/ dir)) continue;
      const gzFile = path.join(dir, 'fas.traineddata.gz');
      if (fs.existsSync(gzFile)) {
        return { langPath: dir, gzip: true, filePath: gzFile };
      }
      const rawFile = path.join(dir, 'fas.traineddata');
      if (fs.existsSync(rawFile)) {
        return { langPath: dir, gzip: false, filePath: rawFile };
      }
    }
  }

  return null;
}

export async function getOcrStatus() {
  try {
    await import('tesseract.js');
  } catch (error) {
    return {
      available: false,
      localOnly: true,
      language: 'fas',
      reason: 'بسته tesseract.js نصب نشده یا قابل بارگذاری نیست.',
      errorCode: 'OCR_PACKAGE_MISSING',
    };
  }

  const langInfo = findLocalFasLangInfo();
  if (!langInfo) {
    return {
      available: false,
      localOnly: true,
      language: 'fas',
      reason: 'فایل محلی زبان فارسی (fas.traineddata) در پروژه یافت نشد.',
      errorCode: 'OCR_LANG_DATA_MISSING',
    };
  }

  return {
    available: true,
    localOnly: true,
    language: 'fas',
    gzip: langInfo.gzip,
    note: 'پردازش OCR به‌صورت کاملاً محلی انجام می‌شود (مناسب برای متن چاپی؛ دست‌خط ممکن است خطا داشته باشد).',
  };
}

export async function runLocalPersianOcr(imagePathOrBuffer) {
  const status = await getOcrStatus();
  if (!status.available) {
    throw new AppError(
      status.errorCode || 'OCR_UNAVAILABLE',
      status.reason || 'Local Persian OCR is unavailable.',
      503,
      status.reason || 'سرویس OCR محلی فارسی در دسترس نیست.'
    );
  }

  const langInfo = findLocalFasLangInfo();
  let tesseractModule;
  try {
    tesseractModule = await import('tesseract.js');
  } catch (error) {
    throw new AppError(
      'OCR_INIT_FAILED',
      `Failed importing tesseract.js: ${error.message}`,
      503,
      'امکان راه‌اندازی موتور OCR محلی وجود ندارد.'
    );
  }

  const createWorker =
    tesseractModule.createWorker || tesseractModule.default?.createWorker;
  if (typeof createWorker !== 'function') {
    throw new AppError(
      'OCR_INIT_FAILED',
      'tesseract.js createWorker is unavailable.',
      503,
      'نسخه نصب‌شده tesseract.js سازگار نیست.'
    );
  }

  let worker = null;
  let capturedWorkerError = null;
  try {
    // Strictly local langPath & cachePath — never hits any external CDN or API.
    const cacheDir = path.join(process.cwd(), 'node_modules', '.cache', 'tesseract');
    fs.mkdirSync(cacheDir, { recursive: true });

    worker = await createWorker('fas', 1, {
      langPath: langInfo.langPath,
      gzip: langInfo.gzip,
      cachePath: cacheDir,
      logger: () => {},
      errorHandler: (err) => {
        capturedWorkerError = err instanceof Error ? err : new Error(String(err));
      },
    });

    const result = await worker.recognize(imagePathOrBuffer);
    if (capturedWorkerError) {
      throw capturedWorkerError;
    }
    const extractedText = result?.data?.text ? String(result.data.text).trim() : '';

    return {
      text: extractedText,
      localOnly: true,
      language: 'fas',
    };
  } catch (error) {
    throw new AppError(
      'OCR_PROCESSING_FAILED',
      `Local OCR failed: ${error.message}`,
      500,
      'پردازش تصویر با OCR محلی با خطا مواجه شد. می‌توانید متن را به‌صورت دستی وارد یا اصلاح کنید.'
    );
  } finally {
    if (worker) {
      try {
        await worker.terminate();
      } catch {
        // Ignore terminate cleanup failure.
      }
    }
  }
}
