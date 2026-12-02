import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { accountEmailSchema, accountUsernameSchema, siteRoleSchema } from '@planner/contracts';
import { signedInt64TextSchema } from '@planner/contracts/storage';
import { z } from 'zod';
import { fileChunks, type Owner } from '../backup/archive.js';
import type { ImportRun } from './checkpoint.js';
import { captureManifestLimit, MigrationError, readCaptureManifest, sha256 } from './manifest.js';
import { openMigrationFile } from './prepare.js';

export const maximumCredentialRows = 10_000;
const maxOutput = 16 * 1024 ** 2;
const rowSchema = z.strictObject({
  sourceId: signedInt64TextSchema, email: accountEmailSchema, username: accountUsernameSchema.nullable(),
  role: siteRoleSchema, disabled: z.boolean(), requiresMfa: z.boolean(), bcrypt: z.string().nullable(),
});
export type PlankaCredentialRow = z.infer<typeof rowSchema>;

function invalid() {
  return new MigrationError('credential-adoption', 'Could not read the protected PLANKA 2.3.1 custom capture with PostgreSQL 17.');
}

function textField(value: string) {
  if (value === '\\N') return null;
  // These are the escapes emitted by PostgreSQL COPY TO in text mode. Never run the SQL output.
  return value.replace(/\\(.|$)/gu, (_match, ch: string) => {
    const decoded = new Map([['\\', '\\'], ['b', '\b'], ['f', '\f'], ['n', '\n'], ['r', '\r'], ['t', '\t'], ['v', '\v']]).get(ch);
    if (decoded === undefined) throw invalid();
    return decoded;
  });
}

export function parsePlankaCredentialCopy(output: Buffer): PlankaCredentialRow[] {
  try {
    if (output.length > maxOutput) throw invalid();
    const lines = new TextDecoder('utf-8', { fatal: true }).decode(output).split('\n');
    if (lines.some((line) => line.startsWith('COPY ') && !line.startsWith('COPY public.user_account ('))) throw invalid();
    const copies = lines.map((line, index) => ({ line, index })).filter(({ line }) => line.startsWith('COPY public.user_account ('));
    if (copies.length !== 1) throw invalid();
    const { line, index } = copies[0];
    const header = /^COPY public\.user_account \(([a-z_, ]+)\) FROM stdin;$/u.exec(line);
    if (!header) throw invalid();
    const columns = header[1].split(', ');
    const required = ['id', 'email', 'username', 'role', 'is_deactivated', 'is_totp_enabled', 'password'];
    const offsets = required.map((name) => columns.indexOf(name));
    if (new Set(columns).size !== columns.length || offsets.includes(-1)) throw invalid();
    const end = lines.indexOf('\\.', index + 1);
    if (end < 0 || end - index - 1 > maximumCredentialRows) throw invalid();
    const boolean = (raw: string | null) => {
      if (raw !== 't' && raw !== 'f') throw invalid();
      return raw === 't';
    };
    return lines.slice(index + 1, end).map((data) => {
      const fields = data.split('\t');
      if (fields.length !== columns.length) throw invalid();
      const [sourceId, email, username, role, disabled, mfa, bcrypt] = offsets.map((offset) => textField(fields[offset]));
      return rowSchema.parse({ sourceId, email, username, role, disabled: boolean(disabled), requiresMfa: boolean(mfa), bcrypt });
    });
  } catch { throw invalid(); }
}

/** Read only an exact, independently selected capture. A live source database is not evidence for credentials. */
export async function readPlankaCredentialCapture(path: string, owner: Owner, run: ImportRun, expectedManifest: string,
  pgRestore: (dumpFd: number, maxBuffer: number) => Buffer): Promise<PlankaCredentialRow[]> {
  try {
    const manifest = await openMigrationFile(path, owner);
    const capture = await (async () => {
      try {
        if (manifest.stat.size > captureManifestLimit) throw invalid();
        const chunks: Buffer[] = [];
        for await (const chunk of fileChunks(manifest.file, manifest.stat.size)) chunks.push(chunk);
        const data = Buffer.concat(chunks);
        if (sha256(data) !== expectedManifest || expectedManifest !== run.manifestSha256) throw invalid();
        return readCaptureManifest(data);
      } finally { await manifest.file.close(); }
    })();
    if (capture.source.release !== '2.3.1' || capture.source.release !== run.source.release
        || capture.source.edition !== run.source.edition || capture.source.instanceId !== run.source.instanceId) throw invalid();
    const { file, stat } = await openMigrationFile(join(dirname(path), 'source.dump'), owner);
    try {
      if (stat.size < 5 || stat.size > 64 * 1024 ** 3) throw invalid();
      const magic = Buffer.alloc(5);
      await file.read(magic, 0, magic.length, 0);
      if (!magic.equals(Buffer.from('PGDMP'))) throw invalid();
      const hash = createHash('sha256');
      for await (const chunk of fileChunks(file, stat.size)) hash.update(chunk);
      if (hash.digest('hex') !== capture.source.dumpSha256) throw invalid();
      const output = pgRestore(file.fd, maxOutput);
      try {
        const after = await file.stat();
        if (after.ctimeMs !== stat.ctimeMs || after.mtimeMs !== stat.mtimeMs || after.size !== stat.size) throw invalid();
        return parsePlankaCredentialCopy(output);
      } finally { output.fill(0); }
    } finally { await file.close(); }
  } catch { throw invalid(); }
}

/** Only emit data for the selected table, to our private pipe, using a fixed local binary and no SQL connection. */
export function runCredentialPgRestore(dumpFd: number, maxBuffer: number) {
  const tool = '/usr/lib/postgresql/17/bin/pg_restore';
  const result = spawnSync('/usr/bin/setpriv', ['--reuid=65534', '--regid=65534', '--clear-groups', '--no-new-privs', tool,
    '--data-only', '--strict-names', '--schema=public', '--table=user_account', '--no-owner', '--no-privileges', '--file=-'], {
    cwd: '/', env: { LANG: 'C.UTF-8', PGCLIENTENCODING: 'UTF8', PATH: '/usr/bin:/bin' },
    stdio: [dumpFd, 'pipe', 'ignore'], maxBuffer, timeout: 120_000, killSignal: 'SIGKILL',
  });
  if (result.status !== 0 || !Buffer.isBuffer(result.stdout)) { result.stdout?.fill(0); throw invalid(); }
  return result.stdout;
}
