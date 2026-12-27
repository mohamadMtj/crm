import { ROLES } from '../config.js';
import { hashPassword } from '../auth/password.js';
import { revokeSessionsForUser } from '../auth/session.js';
import { appendAuditLog, mutateStore, readStore } from '../storage/json-store.js';
import { normalizeUserStatus, sanitizeUser } from '../storage/validators.js';
import { AppError } from '../utils/errors.js';
import { generateId, nowIso } from '../utils/id.js';

const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,40}$/;

function validateAgentName(rawName) {
  const name = typeof rawName === 'string' ? rawName.trim() : '';
  if (name.length < 2 || name.length > 80) {
    throw new AppError(
      'INVALID_NAME',
      'Agent name must be between 2 and 80 characters.',
      400,
      'نام کامل کارشناس باید بین ۲ تا ۸۰ کاراکتر باشد.'
    );
  }
  return name;
}

function validateAgentUsername(rawUsername) {
  const username = typeof rawUsername === 'string' ? rawUsername.trim().toLowerCase() : '';
  if (!USERNAME_REGEX.test(username)) {
    throw new AppError(
      'INVALID_USERNAME',
      'Invalid username format.',
      400,
      'نام کاربری باید بین ۳ تا ۴۰ کاراکتر انگلیسی، عدد، نقطه، خط تیره یا زیرخط باشد.'
    );
  }
  return username;
}

function assertPasswordMatch(password, confirmPassword) {
  if (typeof password !== 'string' || password.length === 0) {
    throw new AppError('INVALID_PASSWORD', 'Password is required.', 400, 'رمز عبور الزامی است.');
  }
  if (confirmPassword !== undefined && password !== confirmPassword) {
    throw new AppError(
      'PASSWORD_MISMATCH',
      'Password confirmation does not match.',
      400,
      'رمز عبور و تکرار آن یکسان نیستند.'
    );
  }
}

function assertTargetIsAgent(user) {
  if (!user) {
    throw new AppError('AGENT_NOT_FOUND', 'Agent not found.', 404, 'کارشناس موردنظر یافت نشد.');
  }
  if (user.role !== ROLES.AGENT) {
    throw new AppError(
      'CANNOT_MODIFY_MANAGER',
      'Manager accounts cannot be modified through agent management endpoints.',
      403,
      'امکان تغییر حساب مدیر از بخش مدیریت کارشناسان وجود ندارد.'
    );
  }
}

export async function listAgents({ search = '', status = 'all' } = {}, options = {}) {
  const store = await readStore('users', options);
  const allAgents = store.items
    .filter((user) => user.role === ROLES.AGENT)
    .map(sanitizeUser)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const counts = {
    all: allAgents.length,
    active: allAgents.filter((a) => a.status === 'active').length,
    suspended: allAgents.filter((a) => a.status === 'suspended').length,
  };

  const normalizedSearch = String(search || '').trim().toLowerCase();
  const normalizedStatus = String(status || 'all').trim().toLowerCase();

  const filtered = allAgents.filter((agent) => {
    if (normalizedStatus === 'active' || normalizedStatus === 'suspended') {
      if (agent.status !== normalizedStatus) return false;
    }
    if (normalizedSearch) {
      return (
        agent.name.toLowerCase().includes(normalizedSearch) ||
        agent.username.toLowerCase().includes(normalizedSearch)
      );
    }
    return true;
  });

  return {
    agents: filtered,
    total: filtered.length,
    counts,
  };
}

export async function createAgent({ name, username, password, confirmPassword }, actorId, options = {}) {
  const validName = validateAgentName(name);
  const validUsername = validateAgentUsername(username);
  assertPasswordMatch(password, confirmPassword);

  const passwordHash = await hashPassword(password);
  const timestamp = nowIso();
  let createdAgent = null;

  await mutateStore(
    'users',
    (store) => {
      const duplicate = store.items.some((u) => u.username.toLowerCase() === validUsername);
      if (duplicate) {
        throw new AppError(
          'USERNAME_EXISTS',
          `Username "${validUsername}" is already taken.`,
          409,
          'این نام کاربری قبلاً ثبت شده است.'
        );
      }

      createdAgent = {
        id: generateId('usr'),
        name: validName,
        username: validUsername,
        passwordHash,
        role: ROLES.AGENT,
        status: 'active',
        createdAt: timestamp,
        updatedAt: timestamp,
      };

      store.items.push(createdAgent);
      return store;
    },
    options
  );

  await appendAuditLog(
    {
      actorId: actorId || null,
      action: 'AGENT_CREATED',
      entityType: 'user',
      entityId: createdAgent.id,
      details: {
        username: createdAgent.username,
        name: createdAgent.name,
        status: createdAgent.status,
      },
    },
    options
  );

  return sanitizeUser(createdAgent);
}

export async function updateAgentDetails(agentId, { name, username }, actorId, options = {}) {
  if (typeof agentId !== 'string' || !agentId.trim()) {
    throw new AppError('INVALID_AGENT_ID', 'Invalid agent ID.', 400, 'شناسه کارشناس نامعتبر است.');
  }

  const validName = name !== undefined ? validateAgentName(name) : undefined;
  const validUsername = username !== undefined ? validateAgentUsername(username) : undefined;

  if (validName === undefined && validUsername === undefined) {
    throw new AppError(
      'NO_CHANGES',
      'No update fields provided.',
      400,
      'حداقل یک فیلد برای ویرایش باید ارسال شود.'
    );
  }

  let updatedAgent = null;
  let previousSnapshot = null;

  await mutateStore(
    'users',
    (store) => {
      const index = store.items.findIndex((u) => u.id === agentId);
      const target = index >= 0 ? store.items[index] : null;
      assertTargetIsAgent(target);

      const nextName = validName ?? target.name;
      const nextUsername = validUsername ?? target.username.toLowerCase();

      if (nextUsername !== target.username.toLowerCase()) {
        const duplicate = store.items.some(
          (u) => u.id !== agentId && u.username.toLowerCase() === nextUsername
        );
        if (duplicate) {
          throw new AppError(
            'USERNAME_EXISTS',
            `Username "${nextUsername}" is already taken.`,
            409,
            'این نام کاربری قبلاً برای کاربر دیگری ثبت شده است.'
          );
        }
      }

      previousSnapshot = { name: target.name, username: target.username };
      updatedAgent = {
        ...target,
        name: nextName,
        username: nextUsername,
        status: normalizeUserStatus(target.status),
        updatedAt: nowIso(),
      };
      store.items[index] = updatedAgent;
      return store;
    },
    options
  );

  await appendAuditLog(
    {
      actorId: actorId || null,
      action: 'AGENT_UPDATED',
      entityType: 'user',
      entityId: updatedAgent.id,
      details: {
        previousName: previousSnapshot.name,
        nextName: updatedAgent.name,
        previousUsername: previousSnapshot.username,
        nextUsername: updatedAgent.username,
      },
    },
    options
  );

  return sanitizeUser(updatedAgent);
}

export async function setAgentStatus(agentId, nextStatus, actorId, options = {}) {
  if (typeof agentId !== 'string' || !agentId.trim()) {
    throw new AppError('INVALID_AGENT_ID', 'Invalid agent ID.', 400, 'شناسه کارشناس نامعتبر است.');
  }

  if (nextStatus !== 'active' && nextStatus !== 'suspended') {
    throw new AppError(
      'INVALID_STATUS',
      'Status must be active or suspended.',
      400,
      'وضعیت حساب باید «فعال» یا «تعلیق‌شده» باشد.'
    );
  }

  let updatedAgent = null;
  let previousStatus = null;

  await mutateStore(
    'users',
    (store) => {
      const index = store.items.findIndex((u) => u.id === agentId);
      const target = index >= 0 ? store.items[index] : null;
      assertTargetIsAgent(target);

      previousStatus = normalizeUserStatus(target.status);
      updatedAgent = {
        ...target,
        status: nextStatus,
        updatedAt: nowIso(),
      };
      store.items[index] = updatedAgent;
      return store;
    },
    options
  );

  let revokedSessionsCount = 0;
  if (nextStatus === 'suspended') {
    revokedSessionsCount = await revokeSessionsForUser(agentId, options);
  }

  await appendAuditLog(
    {
      actorId: actorId || null,
      action: nextStatus === 'suspended' ? 'AGENT_SUSPENDED' : 'AGENT_REACTIVATED',
      entityType: 'user',
      entityId: updatedAgent.id,
      details: {
        username: updatedAgent.username,
        previousStatus,
        nextStatus,
        revokedSessionsCount,
      },
    },
    options
  );

  return {
    agent: sanitizeUser(updatedAgent),
    revokedSessionsCount,
  };
}

export async function resetAgentPassword(
  agentId,
  { password, confirmPassword },
  actorId,
  options = {}
) {
  if (typeof agentId !== 'string' || !agentId.trim()) {
    throw new AppError('INVALID_AGENT_ID', 'Invalid agent ID.', 400, 'شناسه کارشناس نامعتبر است.');
  }

  assertPasswordMatch(password, confirmPassword);
  const passwordHash = await hashPassword(password);

  let updatedAgent = null;

  await mutateStore(
    'users',
    (store) => {
      const index = store.items.findIndex((u) => u.id === agentId);
      const target = index >= 0 ? store.items[index] : null;
      assertTargetIsAgent(target);

      updatedAgent = {
        ...target,
        passwordHash,
        status: normalizeUserStatus(target.status),
        updatedAt: nowIso(),
      };
      store.items[index] = updatedAgent;
      return store;
    },
    options
  );

  const revokedSessionsCount = await revokeSessionsForUser(agentId, options);

  await appendAuditLog(
    {
      actorId: actorId || null,
      action: 'AGENT_PASSWORD_RESET',
      entityType: 'user',
      entityId: updatedAgent.id,
      details: {
        username: updatedAgent.username,
        revokedSessionsCount,
      },
    },
    options
  );

  return {
    agent: sanitizeUser(updatedAgent),
    revokedSessionsCount,
  };
}

export async function getAgentProfileByUserId(userId, options = {}) {
  const store = await readStore('users', options);
  const user = store.items.find((u) => u.id === userId && u.role === ROLES.AGENT);
  if (!user) {
    throw new AppError('AGENT_NOT_FOUND', 'Agent profile not found.', 404, 'پروفایل کارشناس یافت نشد.');
  }
  const safe = sanitizeUser(user);
  if (safe.status !== 'active') {
    throw new AppError(
      'ACCOUNT_SUSPENDED',
      'Agent account is suspended.',
      403,
      'حساب کاربری شما تعلیق شده است.'
    );
  }
  return safe;
}
