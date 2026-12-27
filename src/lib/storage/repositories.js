import { readStore, mutateStore } from './json-store.js';
import { sanitizeUser } from './validators.js';
import { generateId, nowIso } from '../utils/id.js';

/**
 * Repository boundary so JSON storage can be replaced by SQLite or PostgreSQL
 * in future phases without rewriting application UI or API handlers.
 */
export function createRepositories(options = {}) {
  return {
    users: {
      async list({ includePasswordHash = false } = {}) {
        const store = await readStore('users', options);
        return includePasswordHash ? store.items : store.items.map(sanitizeUser);
      },
      async listByRole(role, { includePasswordHash = false } = {}) {
        const store = await readStore('users', options);
        const filtered = store.items.filter((u) => u.role === role);
        return includePasswordHash ? filtered : filtered.map(sanitizeUser);
      },
      async findByUsername(username, { includePasswordHash = false } = {}) {
        const normalized = String(username || '').trim().toLowerCase();
        const store = await readStore('users', options);
        const found = store.items.find((u) => u.username.toLowerCase() === normalized) || null;
        return includePasswordHash ? found : sanitizeUser(found);
      },
      async findById(id, { includePasswordHash = false } = {}) {
        const store = await readStore('users', options);
        const found = store.items.find((u) => u.id === id) || null;
        return includePasswordHash ? found : sanitizeUser(found);
      },
      async count() {
        const store = await readStore('users', options);
        return store.items.length;
      },
      async create(userInput) {
        const timestamp = nowIso();
        let created = null;
        await mutateStore(
          'users',
          (store) => {
            created = {
              id: generateId('usr'),
              name: userInput.name.trim(),
              username: userInput.username.trim().toLowerCase(),
              passwordHash: userInput.passwordHash,
              role: userInput.role,
              status: userInput.status || 'active',
              createdAt: timestamp,
              updatedAt: timestamp,
            };
            store.items.push(created);
            return store;
          },
          options
        );
        return sanitizeUser(created);
      },
    },

    settings: {
      async get() {
        return readStore('settings', options);
      },
      async update(partial) {
        return mutateStore(
          'settings',
          (store) => ({
            ...store,
            ...partial,
            network: { ...store.network, ...(partial.network || {}) },
            backup: { ...store.backup, ...(partial.backup || {}) },
          }),
          options
        );
      },
    },

    dailyReports: {
      async list() {
        const store = await readStore('dailyReports', options);
        return store.items;
      },
      async findById(id) {
        const store = await readStore('dailyReports', options);
        return store.items.find((r) => r.id === id) || null;
      },
      async findByAgentAndDate(agentId, reportDate) {
        const store = await readStore('dailyReports', options);
        return store.items.find((r) => r.agentId === agentId && r.reportDate === reportDate) || null;
      },
      async listByAgent(agentId) {
        const store = await readStore('dailyReports', options);
        return store.items.filter((r) => r.agentId === agentId);
      },
    },

    reportImports: {
      async list() {
        const store = await readStore('reportImports', options);
        return store.items;
      },
    },

    reportDrafts: {
      async list() {
        const store = await readStore('reportDrafts', options);
        return store.items;
      },
    },

    auditLogs: {
      async listRecent(limit = 20) {
        const store = await readStore('auditLogs', options);
        return [...store.items].reverse().slice(0, limit);
      },
    },
  };
}
