import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  createAgent,
  getAgentProfileByUserId,
  listAgents,
  resetAgentPassword,
  setAgentStatus,
  updateAgentDetails,
} from '../src/lib/agents/service.js';
import { hashPassword, verifyPassword } from '../src/lib/auth/password.js';
import {
  createSession,
  validateSessionToken,
} from '../src/lib/auth/session.js';
import {
  assertCanAccessAgentData,
  assertRole,
} from '../src/lib/auth/authorize.js';
import { ROLES, SCHEMA_VERSION } from '../src/lib/config.js';
import { initializeAllStores, readStore, writeStore } from '../src/lib/storage/json-store.js';
import { createRepositories } from '../src/lib/storage/repositories.js';
import { nowIso } from '../src/lib/utils/id.js';

async function createTempEnvWithManager() {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sales-crm-agents-'));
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
    username: 'boss_mgr',
    passwordHash: await hashPassword('ManagerPass#99'),
    role: ROLES.MANAGER,
    status: 'active',
  });
  return { env, manager, repos };
}

test('Phase 1: Create agent, enforce unique case-insensitive usernames, handle concurrency, hide passwordHash', async () => {
  const { env, manager } = await createTempEnvWithManager();
  try {
    // 1. Create an agent
    const agent = await createAgent(
      {
        name: 'سارا احمدی',
        username: 'Sara.Ahmadi',
        password: 'AgentPassword#1',
        confirmPassword: 'AgentPassword#1',
      },
      manager.id,
      env
    );

    assert.equal(agent.name, 'سارا احمدی');
    assert.equal(agent.username, 'sara.ahmadi');
    assert.equal(agent.role, ROLES.AGENT);
    assert.equal(agent.status, 'active');
    assert.equal('passwordHash' in agent, false);

    // 2. Duplicate username rejected
    await assert.rejects(
      () =>
        createAgent(
          {
            name: 'کاربر تکراری',
            username: 'sara.ahmadi',
            password: 'AgentPassword#2',
            confirmPassword: 'AgentPassword#2',
          },
          manager.id,
          env
        ),
      (err) => err.code === 'USERNAME_EXISTS' && err.statusCode === 409
    );

    // 3. Case-insensitive duplicate rejected
    await assert.rejects(
      () =>
        createAgent(
          {
            name: 'کاربر تکراری بزرگ',
            username: 'SARA.AHMADI',
            password: 'AgentPassword#2',
            confirmPassword: 'AgentPassword#2',
          },
          manager.id,
          env
        ),
      (err) => err.code === 'USERNAME_EXISTS' && err.statusCode === 409
    );

    // Concurrent duplicate creation race: exactly one succeeds, one fails with USERNAME_EXISTS
    const raceResults = await Promise.allSettled([
      createAgent(
        {
          name: 'هم‌زمان یک',
          username: 'ConcurrentUser',
          password: 'Password#123',
          confirmPassword: 'Password#123',
        },
        manager.id,
        env
      ),
      createAgent(
        {
          name: 'هم‌زمان دو',
          username: 'concurrentuser',
          password: 'Password#123',
          confirmPassword: 'Password#123',
        },
        manager.id,
        env
      ),
    ]);
    const fulfilled = raceResults.filter((r) => r.status === 'fulfilled');
    const rejected = raceResults.filter((r) => r.status === 'rejected');
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.equal(rejected[0].reason.code, 'USERNAME_EXISTS');

    // Listing excludes manager and never leaks passwordHash
    const listed = await listAgents({}, env);
    assert.equal(listed.counts.all, 2);
    assert.ok(listed.agents.every((a) => a.role === ROLES.AGENT));
    assert.ok(listed.agents.every((a) => !('passwordHash' in a)));
  } finally {
    await env.cleanup();
  }
});

test('Phase 1: Edit details, suspend/reactivate, invalidate sessions, and reset password', async () => {
  const { env, manager } = await createTempEnvWithManager();
  try {
    const agent = await createAgent(
      {
        name: 'رضا محمدی',
        username: 'reza_m',
        password: 'InitialPassword#1',
        confirmPassword: 'InitialPassword#1',
      },
      manager.id,
      env
    );

    // 4. Edit agent details
    const updated = await updateAgentDetails(
      agent.id,
      { name: 'رضا محمدی‌پور', username: 'Reza.MP' },
      manager.id,
      env
    );
    assert.equal(updated.name, 'رضا محمدی‌پور');
    assert.equal(updated.username, 'reza.mp');
    assert.equal('passwordHash' in updated, false);

    // Create active session for agent
    const session1 = await createSession(updated, env);
    assert.ok(await validateSessionToken(session1.token, env));

    // 5 & 8. Suspend agent and verify existing session is invalidated
    const suspendedResult = await setAgentStatus(agent.id, 'suspended', manager.id, env);
    assert.equal(suspendedResult.agent.status, 'suspended');
    assert.equal(suspendedResult.revokedSessionsCount, 1);
    assert.equal(await validateSessionToken(session1.token, env), null);
    await assert.rejects(
      () => getAgentProfileByUserId(agent.id, env),
      (err) => err.code === 'ACCOUNT_SUSPENDED'
    );

    // 6. Reactivate agent
    const reactivatedResult = await setAgentStatus(agent.id, 'active', manager.id, env);
    assert.equal(reactivatedResult.agent.status, 'active');

    // Create a new session and verify password reset invalidates it
    const session2 = await createSession(reactivatedResult.agent, env);
    assert.ok(await validateSessionToken(session2.token, env));

    // 9 & 10. Reset password and verify session invalidation + hash update
    const resetResult = await resetAgentPassword(
      agent.id,
      { password: 'NewPassword#2026', confirmPassword: 'NewPassword#2026' },
      manager.id,
      env
    );
    assert.equal(resetResult.revokedSessionsCount, 1);
    assert.equal('passwordHash' in resetResult.agent, false);
    assert.equal(await validateSessionToken(session2.token, env), null);

    const rawUsers = await readStore('users', env);
    const storedAgent = rawUsers.items.find((u) => u.id === agent.id);
    assert.equal(await verifyPassword('InitialPassword#1', storedAgent.passwordHash), false);
    assert.equal(await verifyPassword('NewPassword#2026', storedAgent.passwordHash), true);
  } finally {
    await env.cleanup();
  }
});

test('Phase 1: Manager account protection, role authorization, legacy status migration, and audit logs', async () => {
  const { env, manager } = await createTempEnvWithManager();
  try {
    const agent1 = await createAgent(
      {
        name: 'مینا رضایی',
        username: 'mina_r',
        password: 'MinaPassword#1',
        confirmPassword: 'MinaPassword#1',
      },
      manager.id,
      env
    );
    const agent2 = await createAgent(
      {
        name: 'علی کریمی',
        username: 'ali_k',
        password: 'AliPassword#1',
        confirmPassword: 'AliPassword#1',
      },
      manager.id,
      env
    );

    // 11 & 12. Role checks
    const agent1Session = await createSession(agent1, env);
    const agent1Ctx = await validateSessionToken(agent1Session.token, env);
    assert.throws(() => assertRole(agent1Ctx, [ROLES.MANAGER]), (err) => err.code === 'FORBIDDEN');
    assert.throws(() => assertCanAccessAgentData(agent1Ctx, agent2.id), (err) => err.code === 'FORBIDDEN');
    assert.doesNotThrow(() => assertCanAccessAgentData(agent1Ctx, agent1.id));

    // 13. Manager account cannot be modified through agent-management service
    await assert.rejects(
      () => updateAgentDetails(manager.id, { name: 'تغییر غیرمجاز' }, manager.id, env),
      (err) => err.code === 'CANNOT_MODIFY_MANAGER' && err.statusCode === 403
    );
    await assert.rejects(
      () => setAgentStatus(manager.id, 'suspended', manager.id, env),
      (err) => err.code === 'CANNOT_MODIFY_MANAGER' && err.statusCode === 403
    );
    await assert.rejects(
      () =>
        resetAgentPassword(
          manager.id,
          { password: 'NewManagerPass#1', confirmPassword: 'NewManagerPass#1' },
          manager.id,
          env
        ),
      (err) => err.code === 'CANNOT_MODIFY_MANAGER' && err.statusCode === 403
    );

    // Perform remaining actions for audit log check
    await updateAgentDetails(agent1.id, { name: 'مینا رضایی‌نژاد' }, manager.id, env);
    await setAgentStatus(agent1.id, 'suspended', manager.id, env);
    await setAgentStatus(agent1.id, 'active', manager.id, env);
    await resetAgentPassword(
      agent1.id,
      { password: 'MinaNewPass#2', confirmPassword: 'MinaNewPass#2' },
      manager.id,
      env
    );

    // 15. Verify audit logs recorded all 5 actions with NO passwords/hashes/tokens
    const auditStore = await readStore('auditLogs', env);
    const actions = new Set(auditStore.items.map((item) => item.action));
    assert.ok(actions.has('AGENT_CREATED'));
    assert.ok(actions.has('AGENT_UPDATED'));
    assert.ok(actions.has('AGENT_SUSPENDED'));
    assert.ok(actions.has('AGENT_REACTIVATED'));
    assert.ok(actions.has('AGENT_PASSWORD_RESET'));

    const serializedLogs = JSON.stringify(auditStore.items);
    assert.ok(!serializedLogs.includes('MinaPassword#1'));
    assert.ok(!serializedLogs.includes('MinaNewPass#2'));
    assert.ok(!serializedLogs.includes('scrypt$'));

    // Backward-compatibility check for legacy "inactive" status
    const rawUsers = await readStore('users', env);
    rawUsers.items.push({
      id: 'usr_legacy_inactive',
      name: 'کاربر قدیمی',
      username: 'legacy_user',
      passwordHash: await hashPassword('LegacyPass#1'),
      role: ROLES.AGENT,
      status: 'inactive',
      createdAt: nowIso(),
      updatedAt: nowIso(),
    });
    await writeStore('users', { schemaVersion: SCHEMA_VERSION, updatedAt: nowIso(), items: rawUsers.items }, env);
    const legacyListed = await listAgents({ search: 'legacy_user' }, env);
    assert.equal(legacyListed.agents.length, 1);
    assert.equal(legacyListed.agents[0].status, 'suspended');
  } finally {
    await env.cleanup();
  }
});
