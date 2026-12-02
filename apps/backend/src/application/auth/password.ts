import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, scrypt, timingSafeEqual, type KeyObject } from 'node:crypto';
import { existingPasswordSchema, passwordSchema } from '@planner/contracts';
import { compare } from 'bcryptjs';
import { CleanCommandRejection } from '../command-gate/gate.js';

const parameters = { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 };
const keyLength = 32;

export interface PasswordVerifier {
  version: 'scrypt-v1';
  salt: string;
  key: string;
}

export function isPasswordVerifier(value: unknown): value is PasswordVerifier {
  if (!value || typeof value !== 'object') return false;
  const verifier = value as Partial<PasswordVerifier>;
  return verifier.version === 'scrypt-v1'
    && typeof verifier.salt === 'string' && /^[0-9a-f]{32}$/u.test(verifier.salt)
    && typeof verifier.key === 'string' && /^[0-9a-f]{64}$/u.test(verifier.key);
}

export const plankaPasswordVerifierVersion = 'planka-bcrypt-aes-256-gcm-v1';
const legacyCipher = 'aes-256-gcm';
const legacyTagLength = 16;

type PasswordVerifierScope = { accountId: string; generationId: string };
export type PlankaPasswordVerifier = { version: typeof plankaPasswordVerifierVersion; iv: string; data: string; tag: string };

export function isPlankaBcryptHash(hash: unknown): hash is string {
  // The pinned source generates $2b$ at cost 10. Require a complete, canonically encoded hash.
  return typeof hash === 'string' && hash.length === 60
    && /^\$2b\$10\$[./A-Za-z0-9]{21}[.Oeu][./A-Za-z0-9]{30}[.CGKOSWaeimquy26]$/u.test(hash);
}

export function isPlankaPasswordVerifier(value: unknown): value is PlankaPasswordVerifier {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 4
      || !['version', 'iv', 'data', 'tag'].every((field) => Object.hasOwn(value, field))) return false;
  const { version, iv, data, tag } = value as Partial<PlankaPasswordVerifier>;
  return version === plankaPasswordVerifierVersion
    && typeof iv === 'string' && /^[0-9a-f]{24}$/u.test(iv)
    && typeof data === 'string' && /^[0-9a-f]{120}$/u.test(data)
    && typeof tag === 'string' && /^[0-9a-f]{32}$/u.test(tag);
}

function legacySubkey(key: KeyObject) {
  // Keep imported verifiers in a different key domain from TOTP and other MFA-key uses.
  return Buffer.from(hkdfSync('sha256', key, '', `Planner password verifier: ${plankaPasswordVerifierVersion}`, keyLength));
}

function legacyAad({ accountId, generationId }: PasswordVerifierScope) {
  return Buffer.from(JSON.stringify([plankaPasswordVerifierVersion, accountId, generationId]));
}

export function sealPlankaPasswordVerifier(key: KeyObject, scope: PasswordVerifierScope, hash: string): PlankaPasswordVerifier {
  if (!isPlankaBcryptHash(hash)) throw new Error('Unsupported PLANKA password verifier.');
  const iv = randomBytes(12);
  const subkey = legacySubkey(key);
  try {
    const cipher = createCipheriv(legacyCipher, subkey, iv, { authTagLength: legacyTagLength });
    cipher.setAAD(legacyAad(scope));
    const data = Buffer.concat([cipher.update(hash, 'utf8'), cipher.final()]);
    return { version: plankaPasswordVerifierVersion,
      iv: iv.toString('hex'), data: data.toString('hex'), tag: cipher.getAuthTag().toString('hex') };
  } finally { subkey.fill(0); }
}

function openPlankaPasswordVerifier(key: KeyObject, scope: PasswordVerifierScope, stored: PlankaPasswordVerifier) {
  let subkey: Buffer | undefined;
  let data: Buffer | undefined;
  try {
    subkey = legacySubkey(key);
    const decipher = createDecipheriv(legacyCipher, subkey, Buffer.from(stored.iv, 'hex'), { authTagLength: legacyTagLength });
    decipher.setAAD(legacyAad(scope));
    decipher.setAuthTag(Buffer.from(stored.tag, 'hex'));
    data = decipher.update(Buffer.from(stored.data, 'hex'));
    decipher.final();
    const hash = data.toString('utf8');
    return isPlankaBcryptHash(hash) ? hash : undefined;
  } catch {
    return undefined;
  } finally {
    data?.fill(0);
    subkey?.fill(0);
  }
}

export class HashCapacityError extends CleanCommandRejection {
  constructor() { super('Password verification is busy.'); }
}

export function createPasswordHasher(key?: KeyObject) {
  let jobs = 0;
  // Match unknown identifiers against a process-local verifier with the same scrypt parameters.
  const dummy: PasswordVerifier = {
    version: 'scrypt-v1',
    salt: randomBytes(16).toString('hex'),
    key: randomBytes(keyLength).toString('hex'),
  };

  function derive(password: string, salt: string) {
    return new Promise<Buffer>((resolve, reject) => {
      scrypt(password, Buffer.from(salt, 'hex'), keyLength, parameters,
        (error, key) => { if (error) reject(error); else resolve(key); });
    });
  }

  async function withCapacity<T>(work: () => Promise<T>) {
    if (jobs >= 2) throw new HashCapacityError();
    jobs += 1;
    try {
      return await work();
    } finally {
      jobs -= 1;
    }
  }

  return {
    async encode(password: string): Promise<PasswordVerifier> {
      const salt = randomBytes(16).toString('hex');
      const key = await withCapacity(() => derive(passwordSchema.parse(password), salt));
      return { version: 'scrypt-v1', salt, key: key.toString('hex') };
    },
    verify(password: string, stored: unknown, scope?: PasswordVerifierScope) {
      return withCapacity(async () => {
        if (key && scope && isPlankaPasswordVerifier(stored)
            && password.length > 0 && existingPasswordSchema.safeParse(password).success) {
          const hash = openPlankaPasswordVerifier(key, scope, stored);
          // All legacy attempts need dummy scrypt, including authentication failures. bcrypt's
          // UTF-8 encoding must match Node's replacement of lone surrogates before native bcrypt.
          const [padding, comparison] = await Promise.allSettled([
            derive('legacy-password-verification', dummy.salt),
            hash === undefined ? false : compare(Buffer.from(password, 'utf8').toString('utf8'), hash),
          ]);
          if (padding.status === 'rejected') throw padding.reason;
          return comparison.status === 'fulfilled' && comparison.value;
        }
        const validVerifier = isPasswordVerifier(stored);
        const validPassword = passwordSchema.safeParse(password);
        const verifier = validVerifier ? stored : dummy;
        const derived = await derive(validPassword.success ? validPassword.data : 'invalid-password-length', verifier.salt);
        return timingSafeEqual(derived, Buffer.from(verifier.key, 'hex')) && validVerifier && validPassword.success;
      });
    },
  };
}

export type PasswordHasher = ReturnType<typeof createPasswordHasher>;
