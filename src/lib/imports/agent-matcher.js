import { ROLES } from '../config.js';
import { normalizePersianText } from './normalize.js';

export function matchAgentByText(rawAgentText, usersList = []) {
  const raw = rawAgentText === null || rawAgentText === undefined ? '' : String(rawAgentText).trim();
  const agents = usersList.filter((u) => u && u.role === ROLES.AGENT);

  if (!raw) {
    return {
      status: 'missing',
      agentId: null,
      matchedBy: null,
      rawName: '',
      candidates: [],
      warning: 'نام یا نام کاربری کارشناس در گزارش یافت نشد.',
    };
  }

  const lowerRaw = raw.toLowerCase();
  const normalizedRaw = normalizePersianText(raw).toLowerCase();

  // Priority 1: Exact username match (case-insensitive)
  const usernameMatches = agents.filter(
    (a) => a.username && a.username.trim().toLowerCase() === lowerRaw
  );
  if (usernameMatches.length === 1) {
    const match = usernameMatches[0];
    if (match.status !== 'active') {
      return {
        status: 'ambiguous',
        agentId: null,
        matchedBy: 'username',
        rawName: raw,
        candidates: [{ id: match.id, name: match.name, username: match.username, status: match.status }],
        warning: `کارشناس «${match.name}» (${match.username}) تعلیق شده است؛ لطفاً قبل از تأیید بررسی کنید.`,
      };
    }
    return {
      status: 'matched',
      agentId: match.id,
      matchedBy: 'username',
      rawName: raw,
      agentName: match.name,
      agentUsername: match.username,
      candidates: [],
      warning: null,
    };
  }

  // Priority 2: Exact full name match
  const activeAgents = agents.filter((a) => a.status === 'active');
  const exactNameMatches = activeAgents.filter((a) => a.name.trim() === raw);
  if (exactNameMatches.length === 1) {
    const match = exactNameMatches[0];
    return {
      status: 'matched',
      agentId: match.id,
      matchedBy: 'exact_name',
      rawName: raw,
      agentName: match.name,
      agentUsername: match.username,
      candidates: [],
      warning: null,
    };
  }
  if (exactNameMatches.length > 1) {
    return {
      status: 'ambiguous',
      agentId: null,
      matchedBy: 'exact_name',
      rawName: raw,
      candidates: exactNameMatches.map((a) => ({ id: a.id, name: a.name, username: a.username, status: a.status })),
      warning: `چند کارشناس با نام «${raw}» وجود دارد؛ لطفاً کارشناس صحیح را دستی انتخاب کنید.`,
    };
  }

  // Priority 3: Normalized full name comparison
  const normalizedMatches = activeAgents.filter(
    (a) => normalizePersianText(a.name).toLowerCase() === normalizedRaw
  );
  if (normalizedMatches.length === 1) {
    const match = normalizedMatches[0];
    return {
      status: 'matched',
      agentId: match.id,
      matchedBy: 'normalized_name',
      rawName: raw,
      agentName: match.name,
      agentUsername: match.username,
      candidates: [],
      warning: null,
    };
  }
  if (normalizedMatches.length > 1) {
    return {
      status: 'ambiguous',
      agentId: null,
      matchedBy: 'normalized_name',
      rawName: raw,
      candidates: normalizedMatches.map((a) => ({ id: a.id, name: a.name, username: a.username, status: a.status })),
      warning: `چند کارشناس مشابه با «${raw}» یافت شد؛ لطفاً کارشناس صحیح را دستی انتخاب کنید.`,
    };
  }

  // Check if name matches a suspended agent so manager gets helpful context
  const suspendedMatch = agents.find(
    (a) =>
      a.status !== 'active' &&
      normalizePersianText(a.name).toLowerCase() === normalizedRaw
  );
  if (suspendedMatch) {
    return {
      status: 'ambiguous',
      agentId: null,
      matchedBy: 'normalized_name',
      rawName: raw,
      candidates: [{ id: suspendedMatch.id, name: suspendedMatch.name, username: suspendedMatch.username, status: suspendedMatch.status }],
      warning: `کارشناس «${suspendedMatch.name}» در سیستم تعلیق شده است؛ لطفاً دستی تصمیم بگیرید.`,
    };
  }

  // Never auto-create or guess wrong agent
  return {
    status: 'missing',
    agentId: null,
    matchedBy: null,
    rawName: raw,
    candidates: [],
    warning: `کارشناس مطابق با «${raw}» یافت نشد؛ لطفاً دستی انتخاب کنید.`,
  };
}
