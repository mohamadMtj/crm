import { ROLES } from '../config.js';
import { AppError } from '../utils/errors.js';
import { getSessionFromRequest } from './session.js';

export function hasRole(user, allowedRoles = []) {
  if (!user || user.status !== 'active') {
    return false;
  }
  return allowedRoles.includes(user.role);
}

export function assertAuthenticated(sessionContext) {
  if (!sessionContext || !sessionContext.user) {
    throw new AppError('UNAUTHORIZED', 'Authentication required.', 401, 'لطفاً ابتدا وارد حساب کاربری خود شوید.');
  }
  return sessionContext;
}

export function assertRole(sessionContext, allowedRoles = []) {
  const valid = assertAuthenticated(sessionContext);
  if (!hasRole(valid.user, allowedRoles)) {
    throw new AppError('FORBIDDEN', 'Insufficient role permissions.', 403, 'شما اجازه دسترسی به این بخش را ندارید.');
  }
  return valid;
}

export function assertCanAccessAgentData(sessionContext, targetAgentId) {
  const valid = assertAuthenticated(sessionContext);
  if (valid.user.role === ROLES.MANAGER) {
    return valid;
  }
  if (valid.user.role === ROLES.AGENT && valid.user.id === targetAgentId) {
    return valid;
  }
  throw new AppError(
    'FORBIDDEN',
    'Agent cannot access another user record.',
    403,
    'کارشناسان فقط مجاز به مشاهده عملکرد خود هستند.'
  );
}

export async function requireApiRole(request, allowedRoles = [], options = {}) {
  const sessionContext = await getSessionFromRequest(request, options);
  return assertRole(sessionContext, allowedRoles);
}

export async function requireManagerApi(request, options = {}) {
  return requireApiRole(request, [ROLES.MANAGER], options);
}
