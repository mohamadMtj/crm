import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { AppError } from '../utils/errors.js';

const scryptAsync = promisify(crypto.scrypt);

const SCRYPT_PARAMS = {
  N: 16384,
  r: 8,
  p: 1,
  keylen: 64,
};

export function validatePasswordStrength(password) {
  if (typeof password !== 'string' || password.length < 8) {
    throw new AppError(
      'WEAK_PASSWORD',
      'Password must be at least 8 characters long.',
      400,
      'رمز عبور باید حداقل ۸ کاراکتر باشد.'
    );
  }
  if (password.length > 128) {
    throw new AppError(
      'INVALID_PASSWORD',
      'Password is too long.',
      400,
      'طول رمز عبور بیش از حد مجاز است.'
    );
  }
}

export async function hashPassword(password) {
  validatePasswordStrength(password);
  const salt = crypto.randomBytes(16);
  const derivedKey = await scryptAsync(password, salt, SCRYPT_PARAMS.keylen, {
    N: SCRYPT_PARAMS.N,
    r: SCRYPT_PARAMS.r,
    p: SCRYPT_PARAMS.p,
  });

  return `scrypt$N=${SCRYPT_PARAMS.N},r=${SCRYPT_PARAMS.r},p=${SCRYPT_PARAMS.p}$${salt.toString('hex')}$${Buffer.from(derivedKey).toString('hex')}`;
}

export async function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') {
    return false;
  }

  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'scrypt') {
    return false;
  }

  const paramEntries = parts[1].split(',').reduce((acc, pair) => {
    const [k, v] = pair.split('=');
    acc[k] = Number(v);
    return acc;
  }, {});

  const N = paramEntries.N || SCRYPT_PARAMS.N;
  const r = paramEntries.r || SCRYPT_PARAMS.r;
  const p = paramEntries.p || SCRYPT_PARAMS.p;

  try {
    const salt = Buffer.from(parts[2], 'hex');
    const expected = Buffer.from(parts[3], 'hex');
    if (salt.length === 0 || expected.length === 0) {
      return false;
    }

    const derived = Buffer.from(
      await scryptAsync(password, salt, expected.length, { N, r, p })
    );

    if (derived.length !== expected.length) {
      return false;
    }

    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}
