import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { documentId } from '../scripts/markdown.mjs';

const server = fileURLToPath(new URL('../scripts/serve-dashboard.mjs', import.meta.url));

test('live dashboard reads current OpenSpec files without using a snapshot', async t => {
  const root = mkdtempSync(join(tmpdir(), 'dashboard-test-'));
  const command = action => execFileSync(process.execPath, [server, action, '--project-root', root], { encoding: 'utf8' }).trim();
  t.after(() => {
    try { command('stop'); } finally { rmSync(root, { recursive: true, force: true }); }
  });
  const change = 'openspec/changes/example';
  const proposal = `${change}/proposal.md`;
  const tasks = `${change}/tasks.md`;
  mkdirSync(join(root, change), { recursive: true });
  writeFileSync(join(root, proposal), '# Proposal\n\nOriginal body');
  writeFileSync(join(root, tasks), '- [ ] Pending item');
  const url = command('serve');
  const overview = await (await fetch(url)).text();
  assert.match(overview, /0 \/ 1 tasks complete/);
  assert.doesNotMatch(overview, /Original body|Pending item/);
  assert.equal(existsSync(join(root, 'openspec/dashboard.html')), false);

  writeFileSync(join(root, 'openspec/dashboard.html'), 'unrelated HTML');
  writeFileSync(join(root, proposal), '# Updated\n\nNew body');
  writeFileSync(join(root, tasks), '- [x] Completed item');
  assert.match(await (await fetch(url)).text(), /1 \/ 1 tasks complete/);
  const page = await fetch(`${url}api/page?id=${documentId(proposal)}--updated`);
  assert.match(await page.json(), /New body/);
  assert.equal((await fetch(`${url}api/page?id=${documentId('openspec/dashboard.html')}`)).status, 404);
  assert.equal((await fetch(`${url}${proposal}`)).status, 404);
  assert.equal((await fetch(url, { method: 'POST' })).status, 405);
  rmSync(join(root, proposal));
  const fallback = await fetch(`${url}api/page?id=${documentId(proposal)}`);
  assert.match(await fallback.json(), /No proposal is available/);
});
