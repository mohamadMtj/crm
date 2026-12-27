import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { hashPassword, verifyPassword } from '../src/lib/auth/password.js';
import {
  createSession,
  revokeSessionToken,
  validateSessionToken,
} from '../src/lib/auth/session.js';
import {
  assertCanAccessAgentData,
  assertRole,
  hasRole,
} from '../src/lib/auth/authorize.js';
import { ROLES } from '../src/lib/config.js';
import { createRepositories } from '../src/lib/storage/repositories.js';
import { initializeAllStores } from '../src/lib/storage/json-store.js';

async function createTempEnv() {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sales-crm-auth-'));
  return {
    rootDir,
    dataDir: path.join(rootDir, 'data'),
    uploadsDir: path.join(rootDir, 'uploads'),
    backupsDir: path.join(rootDir, 'backups'),
    async cleanup() {
      await fs.rm(rootDir, { recursive: true, force: true });
    },
  };
}

test('9. Password hashing uses unique scrypt salts and verifies safely', async () => {
  const secret = 'StrongPass!2026';
  const hash1 = await hashPassword(secret);
  const hash2 = await hashPassword(secret);

  assert.ok(hash1.startsWith('scrypt$'));
  assert.notEqual(hash1, hash2);
  assert.ok(!hash1.includes(secret));

  assert.equal(await verifyPassword(secret, hash1), true);
  assert.equal(await verifyPassword('WrongPass!2026', hash1), false);
  assert.equal(await verifyPassword(secret, 'invalid-format'), false);

  await assert.rejects(() => hashPassword('short'), (err) => err.code === 'WEAK_PASSWORD');
});

test('10. Role authorization and server-side sessions enforce access and hide password hashes', async () => {
  const env = await createTempEnv();
  try {
    await initializeAllStores(env);
    const repos = createRepositories(env);

    const manager = await repos.users.create({
      name: 'مدیر تست',
      username: 'manager_test',
      passwordHash: await hashPassword('ManagerPass#123'),
      role: ROLES.MANAGER,
    });
    const agent = await repos.users.create({
      name: 'کارشناس تست',
      username: 'agent_test',
      passwordHash: await hashPassword('AgentPass#123'),
      role: ROLES.AGENT,
    });

    assert.equal('passwordHash' in manager, false);
    assert.equal('passwordHash' in agent, false);

    const managerSession = await createSession(manager, env);
    const agentSession = await createSession(agent, env);

    const validatedManager = await validateSessionToken(managerSession.token, env);
    const validatedAgent = await validateSessionToken(agentSession.token, env);

    assert.equal(validatedManager.user.role, ROLES.MANAGER);
    assert.equal('passwordHash' in validatedManager.user, false);
    assert.equal(hasRole(validatedManager.user, [ROLES.MANAGER]), true);
    assert.equal(hasRole(validatedAgent.user, [ROLES.MANAGER]), false);

    assert.doesNotThrow(() => assertRole(validatedManager, [ROLES.MANAGER]));
    assert.throws(() => assertRole(validatedAgent, [ROLES.MANAGER]), (err) => err.code === 'FORBIDDEN');

    // Agent can access own data, NOT another agent's data; manager can access all
    assert.doesNotThrow(() => assertCanAccessAgentData(validatedAgent, agent.id));
    assert.throws(
      () => assertCanAccessAgentData(validatedAgent, 'usr_other_agent'),
      (err) => err.code === 'FORBIDDEN'
    );
    assert.doesNotThrow(() => assertCanAccessAgentData(validatedManager, agent.id));

    // Revoking session immediately invalidates it
    assert.equal(await revokeSessionToken(managerSession.token, env), true);
    assert.equal(await validateSessionToken(managerSession.token, env), null);
  } finally {
    await env.cleanup();
  }
});
