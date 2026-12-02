import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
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

export type PlankaPasswordVerifier = { version: 'planka-bcrypt-v1'; hash: string };

export function isPlankaPasswordVerifier(value: unknown): value is PlankaPasswordVerifier {
  if (!value || typeof value !== 'object') return false;
  const { version, hash } = value as Partial<PlankaPasswordVerifier>;
  // The pinned source generates $2b$ at cost 10. Require a complete, canonically encoded hash.
  return version === 'planka-bcrypt-v1' && typeof hash === 'string' && hash.length === 60
    && /^\$2b\$10\$[./A-Za-z0-9]{21}[.Oeu][./A-Za-z0-9]{30}[.CGKOSWaeimquy26]$/u.test(hash);
}

export class HashCapacityError extends CleanCommandRejection {
  constructor() { super('Password verification is busy.'); }
}

export function createPasswordHasher() {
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
    verify(password: string, stored: unknown) {
      return withCapacity(async () => {
        if (isPlankaPasswordVerifier(stored) && existingPasswordSchema.safeParse(password).success && password.length > 0) {
          // Keep the dummy scrypt work for unknown/native identifiers comparable. bcrypt's UTF-8
          // encoding must match Node's, which replaces lone surrogates before native bcrypt sees them.
          const [padding, comparison] = await Promise.allSettled([
            derive('legacy-password-verification', dummy.salt), compare(Buffer.from(password, 'utf8').toString('utf8'), stored.hash),
          ]);
          if (padding.status === 'rejected') throw padding.reason;
          return comparison.status === 'fulfilled' && comparison.value;
        }
        const validVerifier = isPasswordVerifier(stored);
        const validPassword = passwordSchema.safeParse(password);
        const verifier = validVerifier ? stored : dummy;
        const key = await derive(validPassword.success ? validPassword.data : 'invalid-password-length', verifier.salt);
        return timingSafeEqual(key, Buffer.from(verifier.key, 'hex')) && validVerifier && validPassword.success;
      });
    },
  };
}

export type PasswordHasher = ReturnType<typeof createPasswordHasher>;
