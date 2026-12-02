import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { chromium, expect } from '@playwright/test';

const origin = 'http://planner.test';
const dist = new URL('../apps/frontend/dist/', import.meta.url);
const id = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [accountId, projectId, boardId, cardId, listId, fileId, linkId, checklistId] = Array.from({ length: 8 }, (_, i) => id(i + 1));
const boardPath = `/boards/${boardId}`;
const cardPath = `${boardPath}/cards/${cardId}`;
const externalLink = 'https://example.invalid/assets/reference';
const named = (id, name) => ({ id, name, revision: 1, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: null });
const flags = (keys, enabled = []) => Object.fromEntries(keys.split(' ').map((key) => [key, enabled.includes(key)]));
const paginated = { data: [], page: { nextCursor: null } };
const session = { status: 'authenticated', account: { id: accountId, name: 'Fixture account', role: 'boardUser' }, csrfToken: 'a'.repeat(42) + 'A' };
const cursor = 'v1.0.' + 'a'.repeat(43);
const board = { ...named(boardId, 'Fixture board'), rank: '1', projectId,
  permissions: flags('canManage canEdit canComment canFollow canDuplicateFrom canClearTrash') };
const card = { ...named(cardId, 'Fixture card'), rank: '1', boardId, listId, kind: 'board', type: 'project',
  closed: false, dueDate: null, dueDateCompleted: null,
  permissions: flags('canEdit canComment canFollow canDuplicateFrom canMove canArchive canTrash canRestore canPurge', ['canEdit']) };
const replies = {
  '/api/v1/me/preferences': { revision: 1, preferences: { autoLogout: 'never', editorMode: 'markup', homeView: 'groupedProjects',
    projectOrder: 'byDefault', followOwnCards: false, followOnComment: false, showFavorites: false, highlightRecentlyChanged: false } },
  '/api/v1/projects': { ...paginated, permissions: { canCreate: false } },
  '/api/v1/notifications': { ...paginated, unreadCount: 0 },
  [`/api/v1${boardPath}/workspace`]: { data: { board,
    project: { ...named(projectId, 'Fixture project'), rank: '1', type: 'shared', hidden: false, favorite: false,
      permissions: flags('canEdit canToggleHidden canChangeOwnership canCreateBoard canManageManagers canDelete canFavorite'), boardCount: 1, boardOrderVersion: 1 },
    lists: [{ ...named(listId, 'Fixture list'), rank: '1', boardId, kind: 'active', color: null, orderVersion: 1, cardCount: 1 }],
    labels: [], fields: [], fieldGroupOrderVersion: 1,
    preferences: { revision: 1, defaultView: 'list', defaultCardType: null, restrictedCardType: null, showCreator: false,
      showCardAge: false, showCardCount: true, expandChecklists: true },
    selfMembership: null, following: false, orderVersion: 1, latestEventSequence: '0', recipeScope: 'a'.repeat(64), eventCursor: cursor } },
  [`/api/v1${boardPath}/cards`]: { ...paginated,
    data: [{ ...card, creator: null, cover: null, frontChecklists: [], frontFields: [] }], counts: [], searchValidation: 'ok' },
  [`/api/v1/cards/${cardId}`]: { data: { ...card, description: null, stopwatch: null, checklistOrderVersion: 1,
    previousListId: null, labels: [], assignees: [], following: false, automaticFollow: false,
    coverAttachmentId: null, fields: [], fieldGroupOrderVersion: 1, values: [], attachments: [
      { ...named(fileId, 'Fixture image'), cardId, kind: 'file', available: true, hasThumbnail: true, byteLength: 12, url: null },
      { ...named(linkId, 'Fixture reference'), cardId, kind: 'link', available: true, hasThumbnail: false, byteLength: null, url: externalLink },
    ] } },
  [`/api/v1/cards/${cardId}/checklists`]: { data: [{ ...named(checklistId, 'Fixture checklist'), cardId, rank: '1',
    showOnFront: false, hideCompleted: false, orderVersion: 1, tasks: [] }] },
  [`/api/v1/cards/${cardId}/comments`]: paginated,
  [`/api/v1/cards/${cardId}/activity`]: paginated,
  [`/api/v1${boardPath}/activity`]: paginated,
};

for (const prefix of ['', '/planner']) {
  test(`built browser UI at ${prefix || '/'} keeps assets, navigation and requests at its mount`, { timeout: 25_000 }, async (t) => {
    const browser = await chromium.launch({ channel: process.env.PLANNER_TEST_BROWSER_CHANNEL || undefined });
    t.after(() => browser.close());
    const page = await browser.newPage();
    const escaped = [];
    const requests = [];
    let signedIn = false;
    // Simulate the shell injection and entry asset rewrite, without a backend or external network.
    const html = (await readFile(new URL('index.html', dist), 'utf8'))
      .replace(/\b(src|href)="(?:\.\/|\/)assets\//gu, `$1="${prefix}/assets/`)
      .replace('</head>', '<meta name="planner-browser-auth" content="required">'
        + (prefix ? `<meta name="planner-browser-prefix" content="${prefix}">` : '') + '</head>');
    await page.route('**/*', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin || !url.pathname.startsWith(prefix + '/')) {
        escaped.push(request.url());
        return route.abort();
      }
      const path = url.pathname.slice(prefix.length);
      requests.push({ path, query: url.searchParams, method: request.method() });
      if (/^\/assets\/[\w-]+\.(?:js|css)$/u.test(path)) return route.fulfill({
        body: await readFile(new URL(path.slice(1), dist)), contentType: path.endsWith('.js') ? 'text/javascript' : 'text/css',
      });
      if (path === '/api/v1/session/login' && request.method() === 'POST') {
        signedIn = true;
        return route.fulfill({ json: session });
      }
      if (path === '/api/v1/session') {
        if (request.method() === 'DELETE') {
          signedIn = false;
          return route.fulfill({ status: 204 });
        }
        return signedIn ? route.fulfill({ json: session }) : route.fulfill({ status: 401 });
      }
      // Keep the intercepted SSE request pending; closing a stub response would trigger reconnects.
      if (path === `/api/v1${boardPath}/events`) return;
      if (path === `/api/v1/attachments/${fileId}/thumbnail/small`) return route.fulfill({ contentType: 'image/gif',
        body: Buffer.from('R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==', 'base64') });
      if (Object.hasOwn(replies, path)) return route.fulfill({ json: replies[path] });
      if (request.isNavigationRequest()) return route.fulfill({ body: html, contentType: 'text/html' });
      return route.fulfill({ status: 404, json: {} });
    });

    const mounted = origin + prefix;
    const target = cardPath + '?view=list';
    await page.goto(mounted + target);
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    assert.equal(new URL(page.url()).pathname, prefix + '/sign-in');
    assert.equal(new URL(page.url()).searchParams.get('returnTo'), target);
    await expect(page.getByRole('link', { name: 'Recover your account' })).toHaveAttribute('href', prefix + '/account-recovery');
    if (prefix) await page.goto(mounted + '/sign-in?' + new URLSearchParams({ returnTo: prefix + target }));
    await page.getByLabel('Email or username').fill('fixture@planner.invalid');
    await page.getByLabel('Password', { exact: true }).fill('fixture password');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL(mounted + target);
    await expect(page.getByRole('heading', { name: 'Fixture card' })).toBeVisible();
    await expect.poll(() => requests.some(({ path }) => /^\/assets\/card-inspector-.*\.css$/u.test(path))).toBe(true);
    await expect.poll(() => requests.some(({ path, query }) => path === `/api/v1${boardPath}/events` && query.get('after') === cursor)).toBe(true);
    const download = prefix + `/api/v1/attachments/${fileId}/download`;
    const thumbnail = prefix + `/api/v1/attachments/${fileId}/thumbnail/small`;
    await expect(page.getByRole('link', { name: 'Download Fixture image' })).toHaveAttribute('href', download);
    await expect(page.getByRole('link', { name: 'Open link Fixture reference' })).toHaveAttribute('href', externalLink);
    await expect(page.locator('.attachment-thumbnail')).toHaveAttribute('src', thumbnail);

    await page.getByRole('button', { name: 'Link a card' }).click();
    const reference = page.getByLabel('Card link or ID');
    const add = page.getByRole('button', { name: 'Add linked task' });
    await reference.fill('https://example.invalid' + prefix + cardPath);
    await expect(add).toBeDisabled();
    await reference.fill(mounted + cardPath);
    await expect(add).toBeEnabled();
    await reference.press('Escape');

    await page.getByRole('link', { name: 'Close card' }).click();
    await expect(page).toHaveURL(mounted + boardPath + '?view=list');
    await page.goto(mounted + boardPath + '?view=list&cursor=invalid');
    await expect(page).toHaveURL(mounted + boardPath + '?view=list');
    await page.goto(mounted + '/workspace/?q=fixture');
    await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible();
    assert.ok(requests.some(({ path, query }) => path === '/api/v1/projects' && query.get('q') === 'fixture'));
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(mounted + '/sign-in');
    assert.ok(requests.some(({ path, method }) => path === '/api/v1/session' && method === 'DELETE'));
    assert.deepEqual(escaped, []);
  });
}
