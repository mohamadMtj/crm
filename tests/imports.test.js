import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  normalizeDigits,
  normalizeReportDate,
  parseDurationToSeconds,
  parseJalaliToGregorian,
  parseTomanAmount,
} from '../src/lib/imports/normalize.js';
import { matchAgentByText } from '../src/lib/imports/agent-matcher.js';
import { parseBulkReportText, parseSingleReportText } from '../src/lib/imports/parser.js';
import { detectImageSignature, validateAndStageUploadedImage } from '../src/lib/imports/upload.js';
import { getOcrStatus, runLocalPersianOcr } from '../src/lib/imports/ocr.js';
import {
  approveImportDrafts,
  createAndProcessImportBatch,
  deleteUnapprovedImportBatch,
  getImportBatch,
  listImportBatches,
  removeImportDraft,
  updateImportDraft,
} from '../src/lib/imports/service.js';
import { createAgent } from '../src/lib/agents/service.js';
import { createDailyReport, listDailyReports } from '../src/lib/reports/service.js';
import { hashPassword } from '../src/lib/auth/password.js';
import { createBackup, restoreBackup } from '../src/lib/storage/backup.js';
import { initializeAllStores, inspectStorageHealth, readStore, writeStore } from '../src/lib/storage/json-store.js';
import { createRepositories } from '../src/lib/storage/repositories.js';
import { DATA_FILES, ROLES, SCHEMA_VERSION } from '../src/lib/config.js';
import { nowIso } from '../src/lib/utils/id.js';

async function setupEnv() {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sales-crm-imports-'));
  const env = {
    rootDir,
    dataDir: path.join(rootDir, 'data'),
    uploadsDir: path.join(rootDir, 'uploads'),
    backupsDir: path.join(rootDir, 'backups'),
    async cleanup() {
      await fs.rm(rootDir, { recursive: true, force: true });
    },
  };
  await initializeAllStores(env);
  const repos = createRepositories(env);
  const manager = await repos.users.create({
    name: 'مدیر سیستم',
    username: 'boss_imp',
    passwordHash: await hashPassword('ManagerPass#123'),
    role: ROLES.MANAGER,
    status: 'active',
  });
  const agent1 = await createAgent(
    {
      name: 'سارا احمدی',
      username: 'sara.a',
      password: 'AgentPassword#1',
      confirmPassword: 'AgentPassword#1',
    },
    manager.id,
    env
  );
  const agent2 = await createAgent(
    {
      name: 'علی کریمی',
      username: 'ali_k',
      password: 'AgentPassword#2',
      confirmPassword: 'AgentPassword#2',
    },
    manager.id,
    env
  );
  return { env, manager, agent1, agent2 };
}

test('Phase 3 (1-4): Persian, Arabic, English digit and Jalali/Gregorian date normalization', () => {
  assert.equal(normalizeDigits('۰۱۲۳۴۵۶۷۸۹'), '0123456789');
  assert.equal(normalizeDigits('٠١٢٣٤٥٦٧٨٩'), '0123456789');
  assert.equal(normalizeDigits('0123456789'), '0123456789');

  // Jalali 1405/10/01 => Gregorian 2026-12-22
  const jDate = normalizeReportDate('۱۴۰۵/۱۰/۰۱');
  assert.equal(jDate.status, 'extracted');
  assert.equal(jDate.calendar, 'jalali');
  assert.equal(jDate.value, '2026-12-22');

  // Leap year check: 1403/12/30 valid, 1405/12/30 invalid
  assert.ok(parseJalaliToGregorian(1403, 12, 30));
  assert.equal(parseJalaliToGregorian(1405, 12, 30), null);

  // Gregorian date
  const gDate = normalizeReportDate('2026-12-25');
  assert.equal(gDate.status, 'extracted');
  assert.equal(gDate.calendar, 'gregorian');
  assert.equal(gDate.value, '2026-12-25');

  // Duration parsing
  assert.equal(parseDurationToSeconds('۱ ساعت و ۲۰ دقیقه').value, 4800);
  assert.equal(parseDurationToSeconds('01:30:15').value, 5415);
  assert.equal(parseDurationToSeconds('45').status, 'ambiguous');
});

test('Phase 3 (5-7): Individual sale extraction, totals calculation, and ambiguous/missing amount safety', () => {
  // Valid full amounts
  const full1 = parseTomanAmount('۶٬۰۰۰٬۰۰۰ تومان');
  assert.equal(full1.status, 'extracted');
  assert.equal(full1.amountToman, 6000000);

  // Explicit million multiplier
  const mill = parseTomanAmount('4.5 میلیون تومن');
  assert.equal(mill.status, 'extracted');
  assert.equal(mill.amountToman, 4500000);

  // Ambiguous shorthand must NOT assume millions!
  const ambig = parseTomanAmount('6 تومن');
  assert.equal(ambig.status, 'ambiguous');
  assert.equal(ambig.amountToman, null);

  // Rial unit requires confirmation
  const rial = parseTomanAmount('60000000 ریال');
  assert.equal(rial.status, 'ambiguous');
  assert.equal(rial.amountToman, null);

  // Full report extraction with 2 sales + total hint (hint NOT added as a 3rd sale!)
  const sampleText = `
کارشناس: ali_k
تاریخ: ۱۴۰۵/۱۰/۰۱
تعداد تماس: ۳۵
مدت مکالمه: ۱ ساعت و ۳۰ دقیقه
معرفی: ۶
فروش:
- ۶,۰۰۰,۰۰۰ تومان
- ۴,۰۰۰,۰۰۰ تومان
مجموع فروش: ۱۰,۰۰۰,۰۰۰ تومان
یادداشت: روز خوب
  `;

  const parsed = parseSingleReportText(sampleText, [
    { id: 'usr_ali', name: 'علی کریمی', username: 'ali_k', role: 'agent', status: 'active' },
  ]);

  assert.equal(parsed.extractedData.agentId, 'usr_ali');
  assert.equal(parsed.extractedData.reportDate, '2026-12-22');
  assert.equal(parsed.extractedData.totalCalls, 35);
  assert.equal(parsed.extractedData.totalCallDurationSeconds, 5400);
  assert.equal(parsed.extractedData.presentations, 6);
  assert.equal(parsed.extractedData.sales.length, 2);
  assert.equal(parsed.extractedData.salesCount, 2);
  assert.equal(parsed.extractedData.salesAmountToman, 10000000);
  // Missing follow-ups remain null (unknown), NOT 0!
  assert.strictEqual(parsed.extractedData.followUps, null);
  assert.strictEqual(parsed.extractedData.completedFollowUps, null);
  assert.strictEqual(parsed.extractedData.pendingFollowUps, null);

  // Shorthand amount inside report marks total ambiguous
  const ambigReport = parseSingleReportText(
    `کارشناس: ali_k\nتاریخ: ۱۴۰۵/۱۰/۰۲\nتماس: ۱۰\nمدت مکالمه: ۱۰ دقیقه\nمعرفی: ۱\nفروش:\n- 6 تومن`,
    [{ id: 'usr_ali', name: 'علی کریمی', username: 'ali_k', role: 'agent', status: 'active' }]
  );
  assert.equal(ambigReport.extractedData.salesTotalAmbiguous, true);
  assert.strictEqual(ambigReport.extractedData.salesAmountToman, null);
  assert.equal(ambigReport.fieldStatus.sales, 'ambiguous');
});

test('Phase 3 (8-9): Agent matching priority and unresolved/ambiguous handling', () => {
  const users = [
    { id: 'u1', name: 'سارا احمدی', username: 'sara.a', role: 'agent', status: 'active' },
    { id: 'u2', name: 'مهدی رضایی', username: 'mehdi_1', role: 'agent', status: 'active' },
    { id: 'u3', name: 'مهدی رضایی', username: 'mehdi_2', role: 'agent', status: 'active' },
    { id: 'u4', name: 'نادر قدیمی', username: 'nader_old', role: 'agent', status: 'suspended' },
  ];

  // Priority 1: Username
  const byUser = matchAgentByText('SARA.A', users);
  assert.equal(byUser.status, 'matched');
  assert.equal(byUser.agentId, 'u1');
  assert.equal(byUser.matchedBy, 'username');

  // Priority 2: Exact full name
  const byExact = matchAgentByText('سارا احمدی', users);
  assert.equal(byExact.status, 'matched');
  assert.equal(byExact.agentId, 'u1');
  assert.equal(byExact.matchedBy, 'exact_name');

  // Priority 3: Normalized Arabic letters / extra spacing
  const byNorm = matchAgentByText('سارا   احمدي', users);
  assert.equal(byNorm.status, 'matched');
  assert.equal(byNorm.agentId, 'u1');
  assert.equal(byNorm.matchedBy, 'normalized_name');

  // Multiple matching names => ambiguous (must manually choose)
  const multi = matchAgentByText('مهدی رضایی', users);
  assert.equal(multi.status, 'ambiguous');
  assert.equal(multi.agentId, null);
  assert.equal(multi.candidates.length, 2);

  // Suspended agent => ambiguous warning
  const susp = matchAgentByText('nader_old', users);
  assert.equal(susp.status, 'ambiguous');
  assert.equal(susp.agentId, null);

  // Unknown agent => unresolved/missing
  const unknown = matchAgentByText('کاربر ناشناس', users);
  assert.equal(unknown.status, 'missing');
  assert.equal(unknown.agentId, null);
});

test('Phase 3 (10,11,14,15,16,17): Batch processing, duplicate detection, edit, partial approval, concurrency, and NO auto-save', async () => {
  const { env, manager, agent1, agent2 } = await setupEnv();
  try {
    // Existing official report for agent1 on 2026-12-22
    await createDailyReport(
      {
        agentId: agent1.id,
        reportDate: '2026-12-22',
        totalCalls: 11,
        totalCallDurationSeconds: 1000,
        presentations: 2,
        sales: [{ amountToman: 2000000 }],
      },
      manager.id,
      env
    );

    const bulkText = `
کارشناس: sara.a
تاریخ: ۱۴۰۵/۱۰/۰۱
تماس: ۳۰
مدت مکالمه: ۴۵ دقیقه
معرفی: ۴
فروش:
- ۵,۰۰۰,۰۰۰ تومان
---
کارشناس: ali_k
تاریخ: ۱۴۰۵/۱۰/۰۲
تماس: ۲۵
مدت مکالمه: ۳۰ دقیقه
معرفی: ۵
فروش:
- ۶,۰۰۰,۰۰۰ تومان
- ۴,۰۰۰,۰۰۰ تومان
---
کارشناس: ناشناس
تاریخ: ۱۴۰۵/۱۰/۰۳
تماس: ۱۰
مدت مکالمه: ۲۰ دقیقه
معرفی: ۱
فروش:
- ۱,۰۰۰,۰۰۰ تومان
---
کارشناس: ali_k
تاریخ: ۱۴۰۵/۱۰/۰۴
تماس: ۱۵
مدت مکالمه: ۱۰ دقیقه
معرفی: ۲
---
کارشناس: ali_k
تاریخ: ۱۴۰۵/۱۰/۰۴
تماس: ۱۸
مدت مکالمه: ۱۲ دقیقه
معرفی: ۲
    `;

    const createdBatch = await createAndProcessImportBatch({ text: bulkText }, manager.id, env);
    assert.equal(createdBatch.drafts.length, 5);
    // CRITICAL: Nothing was auto-saved to official daily-reports.json!
    assert.equal((await listDailyReports({}, env)).reports.length, 1);

    const [dupExistingDraft, validAliDraft, unresolvedDraft, batchDupA, batchDupB] = createdBatch.drafts;
    assert.ok(dupExistingDraft.duplicateExisting);
    assert.equal(validAliDraft.extractedData.agentId, agent2.id);
    assert.equal(batchDupA.duplicateInBatch, true);
    assert.equal(batchDupB.duplicateInBatch, true);

    // Edit validAliDraft sales (verify server recalculation and manual flag)
    const edited = await updateImportDraft(
      createdBatch.batch.id,
      validAliDraft.id,
      {
        sales: [{ amountToman: 7000000 }, { amountToman: 3000000 }],
      },
      manager.id,
      env
    );
    assert.equal(edited.draft.fieldStatus.sales, 'manual');
    assert.equal(edited.draft.extractedData.salesCount, 2);
    assert.equal(edited.draft.extractedData.salesAmountToman, 10000000);

    // Partial approval: try approving valid + duplicate + unresolved + in-batch duplicate together
    const approvalResult = await approveImportDrafts(
      createdBatch.batch.id,
      [validAliDraft.id, dupExistingDraft.id, unresolvedDraft.id, batchDupA.id, batchDupB.id],
      manager.id,
      env
    );

    assert.equal(approvalResult.approved.length, 1);
    assert.equal(approvalResult.approved[0].draftId, validAliDraft.id);
    assert.equal(approvalResult.approved[0].report.salesAmountToman, 10000000);
    assert.equal(approvalResult.approved[0].report.salesCount, 2);
    assert.equal(approvalResult.skipped.length, 4);
    assert.equal(approvalResult.batch.status, 'partially_approved');

    // Verify official reports count is now 2 (original + 1 approved)
    const official = await listDailyReports({}, env);
    assert.equal(official.reports.length, 2);

    // Concurrent approval race on a fresh valid draft creates only 1 official report
    const single = await createAndProcessImportBatch(
      {
        text: `کارشناس: sara.a\nتاریخ: ۱۴۰۵/۱۰/۰۵\nتماس: ۲۰\nمدت مکالمه: ۲۰ دقیقه\nمعرفی: ۳\nفروش: صفر`,
      },
      manager.id,
      env
    );
    const race = await Promise.all([
      approveImportDrafts(single.batch.id, [single.drafts[0].id], manager.id, env),
      approveImportDrafts(single.batch.id, [single.drafts[0].id], manager.id, env),
    ]);
    const totalApproved = race.reduce((sum, r) => sum + r.approved.length, 0);
    assert.equal(totalApproved, 1);
  } finally {
    await env.cleanup();
  }
});

test('Phase 3 (18): Backup and restore preserves reportImports and reportDrafts', async () => {
  const { env, manager } = await setupEnv();
  try {
    const batch = await createAndProcessImportBatch(
      {
        text: `کارشناس: ali_k\nتاریخ: ۱۴۰۵/۱۰/۰۶\nتماس: ۲۲\nمدت مکالمه: ۳۰ دقیقه\nمعرفی: ۴\nفروش:\n- ۱,۵۰۰,۰۰۰ تومان`,
      },
      manager.id,
      env
    );

    const backup = await createBackup('manual', env);

    await writeStore(
      'reportImports',
      { schemaVersion: SCHEMA_VERSION, updatedAt: nowIso(), items: [] },
      env
    );
    await writeStore(
      'reportDrafts',
      { schemaVersion: SCHEMA_VERSION, updatedAt: nowIso(), items: [] },
      env
    );

    await restoreBackup('manual', backup.backupId, env);

    const restored = await getImportBatch(batch.batch.id, env);
    assert.equal(restored.batch.id, batch.batch.id);
    assert.equal(restored.drafts.length, 1);
  } finally {
    await env.cleanup();
  }
});

test('Phase 3 (19-20): Upload validation (magic bytes/cleanup) and local OCR status/processing', async () => {
  const { env, manager } = await setupEnv();
  try {
    const validPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64'
    );
    assert.equal(detectImageSignature(validPng).mime, 'image/png');
    assert.equal(detectImageSignature(Buffer.from('not an image at all')), null);

    // Reject disguised fake PNG file
    const fakeFile = {
      name: 'report.png',
      type: 'image/png',
      size: 16,
      async arrayBuffer() {
        return Buffer.from('FAKE_EXECUTABLE!');
      },
    };
    await assert.rejects(
      () => validateAndStageUploadedImage(fakeFile, env),
      (err) => err.code === 'INVALID_IMAGE_CONTENT'
    );

    // Valid PNG staged and cleaned up cleanly after mock OCR
    const realFile = {
      name: '../traversal.png',
      type: 'image/png',
      size: validPng.length,
      async arrayBuffer() {
        return validPng;
      },
    };
    const imgBatch = await createAndProcessImportBatch(
      { files: [realFile] },
      manager.id,
      {
        ...env,
        ocrRunner: async () => ({
          text: 'کارشناس: ali_k\nتاریخ: ۱۴۰۵/۱۰/۰۷\nتماس: ۱۲\nمدت مکالمه: ۱۵ دقیقه\nمعرفی: ۲\nفروش:\n- ۳,۰۰۰,۰۰۰ تومان',
        }),
      }
    );
    assert.equal(imgBatch.drafts.length, 1);
    assert.equal(imgBatch.drafts[0].sourceType, 'image');
    assert.equal(imgBatch.drafts[0].extractedData.salesAmountToman, 3000000);

    // Ensure temp upload file was cleaned up
    const remainingUploads = await fs.readdir(path.join(env.uploadsDir, 'reports'));
    assert.deepEqual(remainingUploads, []);

    // Real local OCR status & initialization check
    const status = await getOcrStatus();
    assert.equal(status.available, true);
    assert.equal(status.localOnly, true);
    assert.equal(status.language, 'fas');

    const realOcr = await runLocalPersianOcr(validPng);
    assert.equal(realOcr.localOnly, true);
    assert.equal(realOcr.language, 'fas');

    // Invalid image buffer returns clean structured error
    await assert.rejects(
      () => runLocalPersianOcr(Buffer.from('corrupt-image-bytes')),
      (err) => err.code === 'OCR_PROCESSING_FAILED'
    );
  } finally {
    await env.cleanup();
  }
});

test('Phase 6.2: Preflight failure prevents partial writes to reportImports and reportDrafts', async () => {
  const { env, manager } = await setupEnv();
  try {
    // Health must report every registered store key including monthlySalesArchives
    const health = await inspectStorageHealth(env);
    assert.equal(health.healthy, true);
    for (const key of Object.keys(DATA_FILES)) {
      assert.ok(health.stores[key]?.ok, `Missing or unhealthy store "${key}"`);
    }

    // Corrupt monthly-sales-archives.json in temp env to force duplicate/archive check failure
    await fs.writeFile(path.join(env.dataDir, 'monthly-sales-archives.json'), '{broken json', 'utf8');

    await assert.rejects(
      () =>
        createAndProcessImportBatch(
          {
            text: 'کارشناس: ali_k\nتاریخ: ۱۴۰۵/۱۰/۰۶\nتماس: ۱۰\nمدت مکالمه: ۲۰ دقیقه\nمعرفی: ۲\nفروش:\n- ۱,۵۰۰,۰۰۰ تومان',
          },
          manager.id,
          env
        ),
      (err) => err.code === 'CORRUPTED_DATA'
    );

    const importsAfter = await readStore('reportImports', env);
    const draftsAfter = await readStore('reportDrafts', env);
    assert.equal(importsAfter.items.length, 0, 'Must not leave partial import batch');
    assert.equal(draftsAfter.items.length, 0, 'Must not leave partial import drafts');
  } finally {
    await env.cleanup();
  }
});

test('Phase 6.2: Two-report Persian template parses as 2 units, ignores summaries/empty rows, flags count conflict', async () => {
  const { env, manager } = await setupEnv();
  try {
    const sampleAgent1 = await createAgent(
      { name: 'امیر حسینی', username: 'amir.hosseini', password: 'AgentPassword#3', confirmPassword: 'AgentPassword#3' },
      manager.id,
      env
    );
    const sampleAgent2 = await createAgent(
      { name: 'نگار رضایی', username: 'negar.rezaei', password: 'AgentPassword#4', confirmPassword: 'AgentPassword#4' },
      manager.id,
      env
    );
    const users = (await readStore('users', env)).items;

    const sampleTwoReportText = `گزارش عملکرد روزانه کارشناس فروش
تاریخ:1405/10/05
نام و نام خانوادگی:امیر حسینی 
نام کاربری:amir.hosseini
۱. آمار تماس‌ها
- تعداد کل تماس‌ها:32
- مجموع مدت مکالمات (ساعت و دقیقه):2 ساعتو 15 دقیقه 
- تعداد تماس‌های پاسخ‌داده‌شده:16
۲. آمار پرزنت
- تعداد پرزنت انجام‌شده:5
- تعداد پرزنت موفق:2
۳. آمار فروش
- تعداد فروش امروز:3
- مبلغ فروش اول:4.200.000
- مبلغ فروش دوم:2.800.000
- مبلغ فروش سوم:1.500.000
- مبلغ فروش چهارم:2.000.000
- ملبغ فروش پنجم : 3.500.000
- سایر فروش‌ها (در صورت وجود):
- مجموع مبلغ فروش امروز:14.000.000
۴. پیگیری‌ها
- تعداد کل پیگیری‌ها:نمخاد ایتارو وارد کنیم 
- تعداد پیگیری‌های انجام‌شده:نمخاد ایتارو وارد کنیم 
- تعداد پیگیری‌های باقی‌مانده:نمخاد ایتارو وارد کنیم 
۵. توضیحات(اختیاری)
- مهم‌ترین اتفاق یا نتیجه امروز:
- مشکلات یا موانع فروش:
- برنامه پیگیری برای روز آینده:
تأیید کارشناس:
گزارش فوق بر اساس عملکرد واقعی امروز تکمیل شده است.

---

گزارش عملکرد روزانه کارشناس فروش
تاریخ:1405/10/05
نام و نام خانوادگی:نگار رضایی 
نام کاربری:negar.rezaei
۱. آمار تماس‌ها
- تعداد کل تماس‌ها:28
- مجموع مدت مکالمات (ساعت و دقیقه):1 ساعتو 45 دقیقه 
- تعداد تماس‌های پاسخ‌داده‌شده:19
۲. آمار پرزنت
- تعداد پرزنت انجام‌شده:7
- تعداد پرزنت موفق:2
- تعداد مشتریان نیازمند پیگیری:نمخاد اینو 
۳. آمار فروش
- تعداد فروش امروز:2
- مبلغ فروش اول:1.200.000
- مبلغ فروش دوم:1.800.000
- مبلغ فروش سوم:
- مبلغ فروش چهارم:
- سایر فروش‌ها (در صورت وجود):
- مجموع مبلغ فروش امروز:3.000.000
۵. توضیحات(اختیاری)
- مهم‌ترین اتفاق یا نتیجه امروز:
- مشکلات یا موانع فروش:
- برنامه پیگیری برای روز آینده:
تأیید کارشناس:
گزارش فوق بر اساس عملکرد واقعی امروز تکمیل شده است`;

    const parsed = parseBulkReportText(sampleTwoReportText, users);
    assert.equal(parsed.length, 2, 'Must produce exactly 2 logical reports, not 4');

    // Report 1: امیر حسینی (amir.hosseini) — synthetic fixture
    const r1 = parsed[0];
    assert.equal(r1.extractedData.agentId, sampleAgent1.id);
    assert.equal(r1.extractedData.rawAgentName, 'امیر حسینی');
    assert.equal(r1.extractedData.rawUsername, 'amir.hosseini');
    assert.equal(r1.extractedData.reportDate, '2026-12-26');
    assert.equal(r1.extractedData.totalCalls, 32);
    assert.equal(r1.extractedData.totalCallDurationSeconds, 8100);
    assert.equal(r1.extractedData.presentations, 5);
    assert.deepEqual(
      r1.extractedData.sales.map((s) => s.amountToman),
      [4200000, 2800000, 1500000, 2000000, 3500000]
    );
    assert.equal(r1.extractedData.salesCount, 5);
    assert.equal(r1.extractedData.salesCountHint, 3);
    assert.equal(r1.extractedData.salesCountConflict, true);
    assert.equal(r1.extractedData.salesAmountToman, 14000000);
    assert.equal(r1.fieldStatus.sales, 'ambiguous');
    assert.ok(r1.validationErrors.some((e) => e.includes('مغایرت')));
    assert.equal(r1.extractedData.followUps, null);
    assert.equal(r1.extractedData.completedFollowUps, null);
    assert.equal(r1.extractedData.pendingFollowUps, null);
    assert.equal(r1.extractedData.notes, '');

    // Report 2: نگار رضایی (negar.rezaei) — synthetic fixture
    const r2 = parsed[1];
    assert.equal(r2.extractedData.agentId, sampleAgent2.id);
    assert.equal(r2.extractedData.rawAgentName, 'نگار رضایی');
    assert.equal(r2.extractedData.rawUsername, 'negar.rezaei');
    assert.equal(r2.extractedData.reportDate, '2026-12-26');
    assert.equal(r2.extractedData.totalCalls, 28);
    assert.equal(r2.extractedData.totalCallDurationSeconds, 6300);
    assert.equal(r2.extractedData.presentations, 7);
    assert.deepEqual(r2.extractedData.sales.map((s) => s.amountToman), [1200000, 1800000]);
    assert.equal(r2.extractedData.salesCount, 2);
    assert.equal(r2.extractedData.salesCountConflict, false);
    assert.equal(r2.extractedData.salesAmountToman, 3000000);
    assert.equal(r2.validationErrors.length, 0);
    assert.equal(r2.extractedData.notes, '');

    // Back-to-back reports WITHOUT --- divider + Arabic numerals + unknown agent (never auto-created!)
    const multiText = `گزارش عملکرد روزانه کارشناس فروش
تاریخ: ١٤٠٥/١٠/٠٦
نام و نام خانوادگی: علی کریمی
نام کاربری: ali_k
- تعداد کل تماس‌ها: ۲۰
- مدت مکالمه: ۴۵ دقیقه
- تعداد پرزنت انجام‌شده: ۴
- تعداد فروش امروز: ۱
- مبلغ فروش اول: ۲.۰۰۰.۰۰۰
- مجموع مبلغ فروش امروز: ۹.۰۰۰.۰۰۰
گزارش عملکرد روزانه کارشناس فروش
تاریخ: 2026-12-27
نام و نام خانوادگی: کارشناس جدید ناشناس
نام کاربری: unknown.user
- تعداد کل تماس‌ها: ۵
- مجموع مبلغ فروش امروز: ۳.۰۰۰.۰۰۰`;

    const multi = parseBulkReportText(multiText, users);
    assert.equal(multi.length, 2);
    assert.equal(multi[0].extractedData.totalCalls, 20);
    assert.equal(multi[0].extractedData.salesAmountToman, 2000000);
    assert.ok(multi[0].warnings.some((w) => w.includes('برابر نیست')));
    assert.equal(multi[1].extractedData.agentId, null);
    assert.equal(multi[1].extractedData.sales.length, 0);
    assert.equal(multi[1].extractedData.salesTotalAmbiguous, true);
    assert.equal(multi[1].extractedData.presentations, null);

    // Ensure no new agent account was created automatically
    const usersAfter = (await readStore('users', env)).items;
    assert.equal(usersAfter.length, users.length);

    // Manager saving sales WITHOUT resolving declared-count mismatch MUST keep conflict active!
    const batch = await createAndProcessImportBatch({ text: sampleTwoReportText }, manager.id, env);
    assert.equal(batch.drafts.length, 2);
    assert.equal(batch.drafts[0].extractedData.salesCountHint, 3);
    assert.equal(batch.drafts[0].extractedData.salesCount, 5);
    assert.equal(batch.drafts[0].extractedData.salesCountConflict, true);

    const originalSaleAmounts = batch.drafts[0].extractedData.sales.map((s) => s.amountToman);
    const stillMismatched = await updateImportDraft(
      batch.batch.id,
      batch.drafts[0].id,
      { sales: batch.drafts[0].extractedData.sales },
      manager.id,
      env
    );
    assert.equal(stillMismatched.draft.extractedData.salesCountConflict, true);
    assert.equal(stillMismatched.draft.extractedData.salesCountHint, 3);
    assert.equal(stillMismatched.draft.extractedData.salesCount, 5);
    assert.deepEqual(stillMismatched.draft.extractedData.sales.map((s) => s.amountToman), originalSaleAmounts);
    assert.ok(stillMismatched.draft.warnings.some((w) => w.includes('(3)') && w.includes('(5)')));
    assert.ok(stillMismatched.draft.validationErrors.some((e) => e.includes('مغایرت')));

    // Editing salesCountHint to another mismatched value (4) keeps conflict active
    const updatedMismatch = await updateImportDraft(
      batch.batch.id,
      batch.drafts[0].id,
      { salesCountHint: 4 },
      manager.id,
      env
    );
    assert.equal(updatedMismatch.draft.extractedData.salesCountConflict, true);
    assert.equal(updatedMismatch.draft.extractedData.salesCountHint, 4);
    assert.deepEqual(updatedMismatch.draft.extractedData.sales.map((s) => s.amountToman), originalSaleAmounts);
    assert.ok(updatedMismatch.draft.warnings.some((w) => w.includes('(4)') && w.includes('(5)')));

    // Reject negative / non-integer salesCountHint
    await assert.rejects(
      () => updateImportDraft(batch.batch.id, batch.drafts[0].id, { salesCountHint: -1 }, manager.id, env),
      (err) => err.code === 'INVALID_METRIC'
    );
    await assert.rejects(
      () => updateImportDraft(batch.batch.id, batch.drafts[0].id, { salesCountHint: 2.5 }, manager.id, env),
      (err) => err.code === 'INVALID_METRIC'
    );

    // Editing salesCountHint to 5 resolves conflict while preserving all 5 sale amounts untouched!
    const resolved = await updateImportDraft(
      batch.batch.id,
      batch.drafts[0].id,
      { salesCountHint: 5 },
      manager.id,
      env
    );
    assert.equal(resolved.draft.extractedData.salesCountHint, 5);
    assert.equal(resolved.draft.extractedData.salesCount, 5);
    assert.equal(resolved.draft.extractedData.salesCountConflict, false);
    assert.equal(resolved.draft.extractedData.salesAmountToman, 14000000);
    assert.deepEqual(resolved.draft.extractedData.sales.map((s) => s.amountToman), originalSaleAmounts);
    assert.ok(!resolved.draft.warnings.some((w) => w.includes('تعداد فروش ذکرشده در متن')));
    assert.equal(resolved.draft.validationErrors.length, 0);
    assert.equal(resolved.draft.extractedData.followUps, null);
    assert.equal(resolved.draft.extractedData.completedFollowUps, null);
    assert.equal(resolved.draft.extractedData.pendingFollowUps, null);
  } finally {
    await env.cleanup();
  }
});

test('Phase 6.3: Safe deletion of unapproved import batches, approved protection, audit privacy & concurrent approval/deletion', async () => {
  const { env, manager, agent1 } = await setupEnv();
  try {
    // Batch 1: 4 unapproved drafts (3 needs_review + 1 rejected) — ELIGIBLE
    const batch1 = await createAndProcessImportBatch(
      {
        text: [
          'کارشناس: ali_k\nتاریخ: 2026-12-01\nتماس: 10\nمدت مکالمه: 15 دقیقه\nمعرفی: 1\nفروش:\n- 1,000,000 تومان',
          'کارشناس: ali_k\nتاریخ: 2026-12-02\nتماس: 11\nمدت مکالمه: 16 دقیقه\nمعرفی: 2\nفروش:\n- 2,000,000 تومان',
          'کارشناس: ali_k\nتاریخ: 2026-12-03\nتماس: 12\nمدت مکالمه: 17 دقیقه\nمعرفی: 3\nفروش:\n- 3,000,000 تومان',
          'کارشناس: ali_k\nتاریخ: 2026-12-04\nتماس: 13\nمدت مکالمه: 18 دقیقه\nمعرفی: 4\nفروش:\n- 4,000,000 تومان',
        ].join('\n---\n'),
      },
      manager.id,
      env
    );
    assert.equal(batch1.drafts.length, 4);
    await removeImportDraft(batch1.batch.id, batch1.drafts[3].id, manager.id, env);

    // Batch 2: 2 drafts, 1 approved (partially_approved) — PROTECTED
    const batch2 = await createAndProcessImportBatch(
      {
        text: [
          'کارشناس: ali_k\nتاریخ: 2026-12-10\nتماس: 20\nمدت مکالمه: 30 دقیقه\nمعرفی: 4\nفروش:\n- 5,000,000 تومان',
          'کارشناس: ali_k\nتاریخ: 2026-12-11\nتماس: 22\nمدت مکالمه: 35 دقیقه\nمعرفی: 5\nفروش:\n- 6,000,000 تومان',
        ].join('\n---\n'),
      },
      manager.id,
      env
    );
    await approveImportDrafts(batch2.batch.id, [batch2.drafts[0].id], manager.id, env);

    // Batch 3: 1 unapproved draft — for concurrent approval vs deletion race test
    const batch3 = await createAndProcessImportBatch(
      {
        text: 'کارشناس: ali_k\nتاریخ: 2026-12-20\nتماس: 15\nمدت مکالمه: 25 دقیقه\nمعرفی: 3\nفروش:\n- 7,000,000 تومان',
      },
      manager.id,
      env
    );

    const listedBefore = await listImportBatches(env);
    assert.equal(listedBefore.find((b) => b.id === batch1.batch.id).canDelete, true);
    assert.equal(listedBefore.find((b) => b.id === batch2.batch.id).canDelete, false);
    assert.equal(listedBefore.find((b) => b.id === batch3.batch.id).canDelete, true);

    // Non-manager MUST be rejected
    await assert.rejects(
      () => deleteUnapprovedImportBatch(batch1.batch.id, agent1.id, env),
      (err) => err.code === 'FORBIDDEN' && err.statusCode === 403
    );

    // Batch with approved draft MUST be rejected
    await assert.rejects(
      () => deleteUnapprovedImportBatch(batch2.batch.id, manager.id, env),
      (err) => err.code === 'BATCH_HAS_APPROVED_DRAFTS' && err.statusCode === 409
    );

    // Delete eligible batch1 with 4 unapproved drafts
    const delRes = await deleteUnapprovedImportBatch(batch1.batch.id, manager.id, env);
    assert.equal(delRes.deletedBatchId, batch1.batch.id);
    assert.equal(delRes.deletedDraftCount, 4);

    // Confirm batch1 and its 4 drafts are gone, while batch2, batch3, and official report remain intact
    const importsAfterDel = await readStore('reportImports', env);
    const draftsAfterDel = await readStore('reportDrafts', env);
    const reportsAfterDel = await readStore('dailyReports', env);
    assert.ok(!importsAfterDel.items.some((b) => b.id === batch1.batch.id));
    assert.equal(draftsAfterDel.items.filter((d) => d.importId === batch1.batch.id).length, 0);
    assert.ok(importsAfterDel.items.some((b) => b.id === batch2.batch.id));
    assert.equal(draftsAfterDel.items.filter((d) => d.importId === batch2.batch.id).length, 2);
    assert.equal(reportsAfterDel.items.length, 1);

    // Missing batch returns 404
    await assert.rejects(
      () => deleteUnapprovedImportBatch(batch1.batch.id, manager.id, env),
      (err) => err.code === 'IMPORT_BATCH_NOT_FOUND' && err.statusCode === 404
    );

    // Audit log contains required minimal metadata and NO sensitive report text
    const audit = await readStore('auditLogs', env);
    const delAudit = audit.items.find((a) => a.action === 'IMPORT_BATCH_DELETED' && a.entityId === batch1.batch.id);
    assert.ok(delAudit);
    assert.equal(delAudit.details.batchId, batch1.batch.id);
    assert.equal(delAudit.details.deletedDraftCount, 4);
    assert.equal(delAudit.details.managerId, manager.id);
    assert.ok(delAudit.details.timestamp);
    assert.ok(!JSON.stringify(delAudit).includes('1,000,000'));

    // Concurrent approval + deletion race on batch3: strictly consistent outcome!
    const [approveOutcome, deleteOutcome] = await Promise.allSettled([
      approveImportDrafts(batch3.batch.id, [batch3.drafts[0].id], manager.id, env),
      deleteUnapprovedImportBatch(batch3.batch.id, manager.id, env),
    ]);

    const finalImports = (await readStore('reportImports', env)).items;
    const finalDrafts = (await readStore('reportDrafts', env)).items;
    const finalReports = (await readStore('dailyReports', env)).items;
    const batch3Exists = finalImports.some((b) => b.id === batch3.batch.id);
    const batch3Drafts = finalDrafts.filter((d) => d.importId === batch3.batch.id);
    const batch3ReportExists = finalReports.some((r) => r.reportDate === '2026-12-20');

    if (deleteOutcome.status === 'fulfilled') {
      assert.equal(approveOutcome.status, 'rejected');
      assert.equal(approveOutcome.reason.code, 'IMPORT_BATCH_NOT_FOUND');
      assert.equal(batch3Exists, false);
      assert.equal(batch3Drafts.length, 0);
      assert.equal(batch3ReportExists, false);
    } else {
      assert.equal(approveOutcome.status, 'fulfilled');
      assert.equal(deleteOutcome.reason.code, 'BATCH_HAS_APPROVED_DRAFTS');
      assert.equal(batch3Exists, true);
      assert.equal(batch3Drafts.length, 1);
      assert.equal(batch3Drafts[0].status, 'approved');
      assert.equal(batch3ReportExists, true);
    }
  } finally {
    await env.cleanup();
  }
});
