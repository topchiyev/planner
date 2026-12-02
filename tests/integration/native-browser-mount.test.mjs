import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chmod, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { csrfToken, newToken, sessionCookieName } from '../../apps/backend/dist/application/auth/credentials.js';
import { buildApp } from '../../apps/backend/dist/build-app.js';
import { plannerBrowserPrefix } from '../../apps/backend/dist/native/browser-mount.js';
import { startProxySocket } from '../../apps/backend/dist/native/proxy-socket.js';
import { callSocket, proxyHeaders, proxyToken } from '../support/account-fixture.mjs';

const origin = 'https://mount.example.test';
const frontendRoot = fileURLToPath(new URL('../../apps/frontend/dist/', import.meta.url));

test('mounted native shell keeps redirects and assets local, retains host cookies/CSRF, and never publishes OAuth/MCP', async () => {
  assert.equal(plannerBrowserPrefix(undefined), '');
  assert.equal(plannerBrowserPrefix('/planner'), '/planner');
  for (const value of ['/planner/', '//planner', '/elsewhere', '/planner\n', 'https://example.test/planner']) {
    assert.throws(() => plannerBrowserPrefix(value));
  }
  const directory = await mkdtemp(join(tmpdir(), 'planner-browser-mount-'));
  const proxy = join(directory, 'proxy');
  await mkdir(proxy, { mode: 0o711 });
  await chmod(proxy, 0o711);
  const token = newToken();
  const session = { status: 'authenticated', account: { id: randomUUID(), name: 'Synthetic user', role: 'admin' }, csrfToken: csrfToken(token) };
  const app = buildApp({ frontendRoot, native: { origin, proxyToken, browserPrefix: '/planner',
    readAccess: async () => ({ kind: 'ready' }),
    auth: { confirm: async () => false, login: async () => ({ status: 'authenticated', session, token }),
      read: async (candidate) => candidate === token ? session : null, revoke: async (candidate) => candidate === token },
    oauth: { listConnections: async () => ({ connections: [], next: null }) },
  } });
  const close = await startProxySocket(proxy, app);
  const socket = join(proxy, 'http.sock');
  const call = (path, options = {}) => callSocket(socket, path, { ...options, headers: { ...proxyHeaders(origin), origin, ...options.headers } });
  const board = `/boards/${randomUUID()}/cards/${randomUUID()}`;
  const cookie = `${sessionCookieName}=${token}`;
  try {
    const redirect = await call(board);
    assert.equal(redirect.status, 302);
    assert.equal(redirect.headers.location, `/planner/sign-in?returnTo=${encodeURIComponent(board)}`);
    const html = await call('/sign-in');
    assert.equal(html.status, 200);
    assert.match(html.data, /name="planner-browser-prefix" content="\/planner"/u);
    const asset = /src="\/planner(\/assets\/[^"?]+)"/u.exec(html.data)?.[1];
    assert.ok(asset);
    assert.equal((await call(asset)).status, 200);
    const login = await call('/api/v1/session/login', { method: 'POST', body: { identifier: 'fixture', password: 'synthetic' } });
    assert.equal(login.status, 200);
    assert.ok(login.headers['set-cookie'][0].startsWith(`${cookie}; Path=/; Secure; HttpOnly;`));
    const authenticated = { headers: { cookie: `planka-session=other; ${cookie}` } };
    assert.equal((await call('/api/v1/session', authenticated)).status, 200);
    assert.equal((await call('/api/v1/session', { headers: { cookie: `${cookie}; ${cookie}` } })).status, 401);
    assert.equal((await call(board, authenticated)).status, 200);
    assert.equal((await call('/api/v1/me/connections', authenticated)).status, 200);
    for (const path of ['/oauth/authorize', '/mcp', '/.well-known/oauth-protected-resource/mcp']) {
      assert.equal((await call(path, authenticated)).status, 404);
    }
    const logout = (headers) => call('/api/v1/session', { method: 'DELETE', headers: { cookie, ...headers } });
    assert.equal((await logout({ 'x-csrf-token': session.csrfToken, origin: 'https://foreign.example.test' })).status, 403);
    assert.equal((await logout({})).status, 403);
    assert.equal((await logout({ 'x-csrf-token': session.csrfToken })).status, 204);
  } finally { await close(); await app.close(); await rm(directory, { recursive: true, force: true }); }
});
