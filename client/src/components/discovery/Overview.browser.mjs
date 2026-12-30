// From client: node --test src/components/discovery/Overview.browser.mjs
import assert from 'node:assert/strict';
import { after, before, beforeEach, afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
// eslint-disable-next-line import/no-extraneous-dependencies
import { chromium, expect } from '@playwright/test';
// eslint-disable-next-line import/no-extraneous-dependencies
import { build } from 'esbuild';
import { compile } from 'sass-embedded';

import serveAvatars from './avatarFixture.mjs';

const dir = fileURLToPath(new URL('.', import.meta.url));
let browser;
let files;
let page;

// Keep the actual popup, AddStep, ConfirmationStep, form hooks and router.
const fixtures = {
  'react-redux': 'export const useSelector = fn => fn(), useDispatch = () => () => {};',
  selectors: `const users = [{ id: 'm', name: 'Morgan' }, { id: 'p', name: 'Pat' }];
    export default {
      selectCurrentUserId: () => 'm', selectCurrentUser: () => users[0],
      selectActiveUsers: () => window.directory || users, selectMemberUserIdsForCurrentBoard: () => [],
      selectIsSocketDisconnected: () => window.offline,
      selectAccessToken: () => 'token', makeSelectUserById: () => (_, id) => users.find(u => u.id === id),
    };`,
  hooks: ['form', 'nested-ref', 'field', 'steps']
    .map(
      (name, i) =>
        `export { default as use${['Form', 'NestedRef', 'Field', 'Steps'][i]} } from '../../hooks/use-${name}';`,
    )
    .join('\n'),
  'custom-ui':
    'export { Input, Popup } from "semantic-ui-react"; export const Tooltip = p => p.children;',
  'record-helpers': 'export const isUserAdminOrProjectOwner = () => true;',
  UserAvatar: 'export default () => null;',
  'entry-actions': 'export default {};',
  SelectPermissionsStep: 'export default () => null;',
  Config: 'export default { BASE_PATH: "/planner" };',
  discoveries: `export const deleteDiscovery = async item => {
      window.calls.push(['delete', item.id]);
      if (window.fail) throw new Error();
      if (window.delay) await new Promise(resolve => { window.complete = resolve });
    };`,
  useDiscovery: `import {useDiscovery as real} from './useDiscovery.jsx';
    export {DiscoverySession} from './useDiscovery.jsx';
    export const useDiscovery = () => real() || window.provider;`,
  useLeaveGuard: `import useGuard from './useLeaveGuard.js';
    export default options => { window.guard = options; useGuard(window.session ? options : {}); };`,
  http: 'export default {};',
  socket: `export default {
    isConnected: () => !window.offline,
    on(event, handler) { if (event === 'discoveryUpdate') window.refresh = handler; },
    off() {},
    async get() {
      if (window.readFailure) throw { status: window.readFailure };
      return structuredClone(window.provider.state);
    },
    async post(path, body) {
      window.calls.push(body);
      if (window.delay) await new Promise(resolve => { window.complete = resolve; });
      if (window.failure) throw { status: window.failure };
      const member = window.provider.state.members.find(m => m.id === body.data.userId);
      member.roleDescription = body.data.roleDescription;
      window.provider.state.item.revision++;
      return { result: { id: member.id } };
    },
  };`,
};

before(async () => {
  const result = await build({
    bundle: true,
    write: false,
    outdir: 'memory',
    define: { 'process.env.NODE_ENV': '"development"' },
    stdin: {
      resolveDir: dir,
      loader: 'jsx',
      contents: `
        import React from 'react';
        import { createRoot } from 'react-dom/client';
        import { MemoryRouter, useLocation } from 'react-router';
        import { initReactI18next } from 'react-i18next';
        import i18n from 'i18next';
        import Overview from './Overview';
        import history from '../../history';
        import { DiscoverySession } from './useDiscovery';
        import DiscoveryDeletion from './DiscoveryDeletion';
        import shell from './shellStrings';
        import overview from './overviewStrings';
        i18n.use(initReactI18next).init({ lng: 'en', resources: {
          en: { translation: { discovery: { ...shell, ...overview } } }
        } });
        const root = createRoot(document.querySelector('main'));
        window.calls = [];
        window.provider = {
          state: {
            item: { id: 'd', projectId: 'p', title: 'Field study', objective: 'Check the route', revision: 1,
              status: 'active', isManager: true, isMember: false },
            members: [{ id: 'p', name: 'Pat' }],
            links: [{ id: 'c', name: 'Survey', ticketCode: 'T-1' }],
            readGeneration: 1,
          },
          run: async (...args) => {
            window.calls.push(args);
            if (window.fail) throw new Error();
          },
        };
        window.people = (options = {}) => {
          if (!window.session) {
            window.session = true;
            history.push('/?tab=overview&panel=people');
            window.prompts = [];
            window.confirm = text => { window.prompts.push(text); return !!window.discard; };
          }
          Object.assign(window, options);
          root.render(<MemoryRouter><DiscoverySession id="d">
            <Overview workspace={{panel:'people'}} />
          </DiscoverySession></MemoryRouter>);
        };
        function Location() { return <output>{useLocation().pathname}</output>; }
        window.show = (panel, item, state) => {
          window.provider.state = { ...window.provider.state, ...state,
            item: { ...window.provider.state.item, ...item } };
          root.render(<MemoryRouter initialEntries={['/planner/discoveries/d']}>
            <DiscoveryDeletion>{panel === 'removed' ? <p>Unavailable</p> : <Overview workspace={{panel}} />}</DiscoveryDeletion>
            <Location /></MemoryRouter>);
        };`,
    },
    plugins: [
      {
        name: 'workspace',
        setup(builder) {
          builder.onResolve({ filter: /.*/ }, ({ path }) => {
            const key = path.split('/').pop();
            return Object.hasOwn(fixtures, key) ? { path: key, namespace: 'fixture' } : undefined;
          });
          builder.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({
            resolveDir: dir,
            contents: fixtures[path],
          }));
          builder.onLoad({ filter: /\.scss$/ }, ({ path }) => ({
            loader: 'local-css',
            contents: compile(path).css,
          }));
        },
      },
    ],
  });
  files = result.outputFiles;
  browser = await chromium.launch();
});
after(async () => browser?.close());
beforeEach(async () => {
  page = await browser.newPage({ viewport: { width: 375, height: 810 } });
  page.setDefaultTimeout(3000);
  await page.route('**/*', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<main id="app"></main>' }),
  );
  await page.goto('http://localhost/');
  await page.addStyleTag({ content: compile(`${dir}../../_appearance.scss`).css });
  await page.addStyleTag({ content: files.find((f) => f.path.endsWith('.css')).text });
  await page.addScriptTag({ content: files.find((f) => f.path.endsWith('.js')).text });
});
afterEach(async () => page?.close());

const show = (...args) => page.evaluate((params) => window.show(...params), args);
const button = (name) => page.getByRole('button', { name, exact: true });
const calls = () => page.evaluate(() => window.calls);

test('legacy brief, settings-only editing, stale revision and cancel guard', async () => {
  await show('');
  await expect(page.locator('h2')).toHaveText('Brief');
  await expect(page.getByText('Check the route')).toBeVisible();
  await expect(page.getByRole('button')).toHaveCount(0);
  await show('settings');
  await button('Edit brief').click();
  await page.getByLabel('Objective').fill('My revision');
  await expect.poll(() => page.evaluate(() => window.guard.dirty)).toBe(true);
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375);
  await show('settings', { revision: 2, status: 'archived' });
  await expect(button('Save')).toBeDisabled();
  await button('Cancel').click(); // Playwright dismisses unhandled dialogs.
  await expect(page.getByLabel('Objective')).toHaveValue('My revision');
  page.once('dialog', (dialog) => dialog.accept());
  await button('Cancel').click();
  await show('settings', { status: 'completed', revision: 3 });
  await button('Edit brief').click();
  await page.getByLabel('Title').fill('New title');
  await button('Save').click();
  assert.deepEqual(await calls(), [
    [
      'settings',
      {
        title: 'New title',
        description: '',
        objective: 'Check the route',
        scope: '',
      },
    ],
  ]);
  await show('settings', { isManager: false });
  await expect(page.locator('h2')).toHaveText('Brief');
  await expect(page.getByRole('button')).toHaveCount(0);
});

test('Members uses live uploads without a directory and only permitted Gravatar fallbacks', async () => {
  await serveAvatars(page);
  await page.evaluate(() => {
    window.directory = [
      { id: 'm', gravatarUrl: '/avatars/gravatar' },
      { id: 'p', gravatarUrl: '/avatars/unused' },
      { id: 'gone', gravatarUrl: '/avatars/forbidden' },
      { id: 'old', avatar: { thumbnailUrls: { cover180: '/avatars/stale' } } },
    ];
  });
  const members = [
    { id: 'outside', name: 'Dana Lee', avatarUrl: '/avatars/upload' },
    { id: 'm', name: 'Morgan' },
    { id: 'p', name: 'Pat', avatarUrl: '/avatars/broken' },
    { id: 'gone', name: null, eligible: false, avatarUrl: '/avatars/forbidden' },
    { id: 'old', name: 'Former Photo' },
  ];
  await show('people', {}, { members });
  const slots = page.locator('li > span[aria-hidden="true"]');
  await expect(slots).toHaveCount(5);
  const photo = slots.first().locator('img');
  await expect(photo).toBeVisible();
  await expect(photo).toHaveAttribute('alt', '');
  await expect(photo).toHaveCSS('object-fit', 'cover');
  await expect(slots.first()).toHaveCSS('border-radius', '50%');
  await expect(slots.first()).toHaveCSS('width', '32px');
  await expect(slots.first()).toHaveCSS('height', '32px');
  await expect(slots.nth(1).locator('img')).toHaveAttribute('src', '/avatars/gravatar');
  const pat = slots.nth(2);
  await expect(pat.locator('img')).toHaveJSProperty('complete', true);
  await expect(pat.locator('img')).toBeHidden();
  await expect(pat.getByText('Pa')).toBeVisible();
  await expect(slots.nth(3)).toHaveText('?');
  await expect(slots.last()).toHaveText('FP');
  await expect(slots.locator('img')).toHaveCount(3);
  members[2].avatarUrl = '/avatars/replacement';
  delete members[0].avatarUrl;
  await show('people', {}, { members });
  await expect(photo).toHaveCount(0);
  await expect(slots.first().getByText('DL')).toBeVisible();
  await expect(pat.locator('img')).toHaveAttribute('src', '/avatars/replacement');
  await expect(pat.locator('img')).toBeVisible();
  await expect(pat).toHaveCSS('width', '32px');
  await page.locator('li').nth(2).getByRole('button', { name: 'Remove' }).click();
  assert.deepEqual(await calls(), [['removeMember', { userId: 'p' }]]);
});

test('manager can join, remove and invite only when authorized; a member can leave', async () => {
  await show('people');
  await button('Join').click();
  await button('Remove').click();
  await expect(button('Invite')).toHaveCount(0);
  await show('people', { canInvite: true });
  await button('Invite').click();
  await expect(page.locator('textarea')).toHaveCount(0);
  await expect(button('Pat')).toBeDisabled();
  await button('Morgan').click();
  await button('Invite').click();
  await expect(button('Pat')).toBeVisible();
  await show(
    'people',
    { isManager: false, isMember: true, canInvite: false },
    { members: [{ id: 'm', name: 'Morgan' }], readGeneration: 2 },
  );
  await button('Leave').click();
  await expect(button('Pat')).toHaveCount(0);
  await expect(button('Remove')).toHaveCount(0);
  assert.deepEqual(await calls(), [
    ['addMember', { userId: 'm' }],
    ['removeMember', { userId: 'p' }],
    ['addMember', { userId: 'm' }],
    ['removeMember', { userId: 'm' }],
  ]);
});

const people = (options) => page.evaluate((opts) => window.people(opts), options);
const field = () => page.getByLabel('Role description (optional)');
const refresh = (item, members) =>
  page.evaluate(
    ([changes, roster]) => {
      const { state } = window.provider;
      Object.assign(state.item, changes);
      if (roster) state.members = roster;
      return window.refresh();
    },
    [item, members],
  );

test('manager edits without joining; focus, Unicode, plain text, clear and self-only controls', async () => {
  await serveAvatars(page);
  await page.evaluate(() => {
    window.provider.state.members[0].avatarUrl = '/avatars/p';
  });
  await people();
  await expect(page.locator('li img')).toBeVisible();
  const add = button('Add role description');
  const edit = button('Edit role description');
  await add.press('Enter');
  await expect(field()).toBeFocused();
  await field().fill('😀'.repeat(1001));
  await expect(button('Save')).toBeDisabled();
  await field().fill(` ${'😀'.repeat(1000)} `);
  await expect(button('Save')).toBeEnabled();
  const text = `<b>Registration</b>\n${'x'.repeat(300)}`;
  await field().fill(` ${text} `);
  await button('Save').click();
  await expect(edit).toBeFocused();
  await expect(page.locator('li')).toContainText(text);
  await expect(page.locator('li b')).toHaveCount(0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375);
  await edit.click();
  await field().fill('not saved');
  await field().press('Escape');
  await expect(field()).toHaveValue('not saved');
  await people({ discard: true });
  await button('Cancel').click();
  await expect(edit).toBeFocused();
  await edit.click();
  await expect(field()).toHaveValue(text);
  await field().fill('   ');
  await button('Save').click();
  await expect(add).toBeFocused();
  assert.deepEqual(
    await calls(),
    [text, ''].map((roleDescription, i) => ({
      action: 'setMemberRoleDescription',
      expectedRevision: i + 1,
      data: { userId: 'p', roleDescription },
    })),
  );
  await refresh({ isManager: false });
  await expect(add).toHaveCount(0);
  await refresh({ isMember: true, status: 'completed' }, [
    { id: 'm', name: 'Morgan' },
    { id: 'p', name: 'Pat', roleDescription: text },
  ]);
  await expect(edit).toHaveCount(0);
  await add.click();
  await field().fill('My role');
  await button('Save').click();
  await expect(edit).toBeFocused();
  assert.equal((await calls())[2].data.userId, 'm');
  await refresh({ status: 'archived' });
  await expect(edit).toHaveCount(0);
  await expect(page.getByText('My role')).toBeVisible();
});

test('busy, failed and conflicting saves preserve input without rebasing on a concurrent edit', async () => {
  await people({ delay: true, failure: 500 });
  await button('Add role description').click();
  await field().fill('local');
  await button('Save').click();
  await page.waitForFunction(() => window.complete);
  await expect(button('Cancel')).toBeDisabled();
  await expect(field()).toBeDisabled();
  await page.evaluate(() => window.complete());
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(field()).toHaveValue('local');
  await page.evaluate(() => window.history.back());
  await page.waitForFunction(() => window.prompts.length === 1);
  assert.match(page.url(), /panel=people/);
  await page.evaluate(() => {
    window.delay = false;
    window.failure = 409;
    window.provider.state.item.revision += 1;
    window.provider.state.members[0].roleDescription = 'their edit';
  });
  await button('Save').click();
  await expect(page.getByText('their edit')).toBeVisible();
  const stale = page.getByLabel('Unsaved role description');
  await expect(stale).toHaveValue('local');
  await expect(stale).not.toBeEditable();
  await expect(button('Save')).toBeDisabled();
  assert.deepEqual(
    (await calls()).map((call) => call.expectedRevision),
    [1, 1],
  );
});

[403, 404].forEach((status) => {
  test(`role save ${status} drops the draft even when the next read fails`, async () => {
    await people();
    await expect(button('Join')).toBeVisible();
    await refresh({ isMember: true });
    await expect(button('Join')).toHaveCount(0);
    const add = button('Add role description');
    await add.click();
    await field().fill('denied edit');
    await page.evaluate(() => {
      window.provider.state.item.isManager = false;
    });
    await people({ failure: status, readFailure: 500 });
    await button('Save').click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.locator('textarea')).toHaveCount(0);
    await people({ failure: null, readFailure: null });
    await refresh({ isManager: true });
    await expect(add).toBeEnabled();
    await add.click();
    await expect(field()).toHaveValue('');
    assert.equal((await calls()).length, 1);
  });
});

[
  ['concurrent clear', 3],
  ['removal and reinvitation', 4],
].forEach(([change, revision]) => {
  test(`untouched editor closes on ${change} without offering obsolete text`, async () => {
    await people();
    await expect(button('Add role description')).toBeVisible();
    const member = { id: 'p', name: 'Pat' };
    await refresh({ revision: 2 }, [{ ...member, roleDescription: 'previous role' }]);
    await button('Edit role description').click();
    await expect(field()).toHaveValue('previous role');
    await refresh({ revision }, [member]);
    const add = button('Add role description');
    await expect(add).toBeFocused();
    await expect(page.locator('textarea')).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await add.click();
    await expect(field()).toHaveValue('');
    assert.deepEqual(await calls(), []);
  });
});

test('nonmember manager keeps a guarded draft through disconnect and failed reads, not demotion', async () => {
  await people();
  await button('Add role description').click();
  await field().fill('offline draft');
  await people({ offline: true });
  await expect(page.locator('textarea')).toHaveCount(0);
  await people({ offline: false, readFailure: 500 });
  await expect(page.getByRole('alert')).toBeVisible();
  await page.evaluate(() => window.history.back());
  await page.waitForFunction(() => window.prompts.length === 1);
  assert.match(page.url(), /panel=people/);
  await people({ readFailure: null });
  await refresh({});
  await expect(field()).toHaveValue('offline draft');
  await expect(field()).toBeFocused();
  await refresh({ isManager: false, isMember: true });
  await expect(page.locator('textarea')).toHaveCount(0);
  await refresh({ isManager: true });
  await button('Add role description').click();
  await expect(field()).toHaveValue('');
  await field().fill('before access loss');
  await people({ readFailure: 403 });
  await refresh({});
  await expect(page.getByRole('alert')).toBeVisible();
  await people({ readFailure: null });
  await refresh({});
  await button('Add role description').click();
  await expect(field()).toHaveValue('');
  assert.deepEqual(await calls(), []);
});

test('replacement on reconnect is copy-only; a missing target drops the draft', async () => {
  await people();
  await button('Add role description').click();
  await field().fill('old membership');
  await people({ offline: true });
  await expect(field()).toHaveCount(0);
  await page.evaluate(() => {
    window.provider.state.item.revision += 2;
  });
  await people({ offline: false });
  await expect(page.getByLabel('Unsaved role description')).toHaveValue('old membership');
  await expect(button('Save')).toBeDisabled();
  await refresh({ revision: 4 }, []);
  await expect(page.locator('textarea')).toHaveCount(0);
  await refresh({ revision: 5 }, [{ id: 'p', name: 'Pat' }]);
  await button('Add role description').click();
  await expect(field()).toHaveValue('');
  await field().fill('new draft');
  await refresh({ revision: 6 });
  await expect(page.getByLabel('Unsaved role description')).toHaveValue('new draft');
  await expect(button('Save')).toBeDisabled();
  assert.deepEqual(await calls(), []);
});

test('card visibility follows fresh reads; only Draft and Active members can change links', async () => {
  await show('links');
  await expect(page.getByRole('link', { name: 'T-1 Survey' })).toHaveAttribute(
    'href',
    '/planner/cards/c',
  );
  await expect(page.getByRole('button')).toHaveCount(0);
  await show('links', { isManager: false, isMember: true, status: 'draft' });
  await button('Unlink').click();
  await show('links', { status: 'active' });
  const input = page.getByLabel('Card URL or ID');
  await input.fill('/planner/cards/new?source=test');
  await page.evaluate(() => {
    window.fail = true;
  });
  await button('Link card').click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(input).toHaveValue('/planner/cards/new?source=test');
  await page.evaluate(() => {
    window.fail = false;
  });
  await button('Link card').click();
  await expect(input).toHaveValue('');
  assert.deepEqual(await calls(), [
    ['unlinkCard', { cardId: 'c' }],
    ['linkCard', { cardId: 'new' }],
    ['linkCard', { cardId: 'new' }],
  ]);
  await show('links', { status: 'completed' });
  await expect(page.getByRole('button')).toHaveCount(0);
  await show('links', {}, { readGeneration: 2, links: [] });
  await expect(page.getByText('T-1 Survey')).toHaveCount(0);
  await show('links', { status: 'archived' });
  await expect(input).toHaveCount(0);
});

test('only confirmed deletion returns to the project even if the socket removes Settings first', async () => {
  await show('settings');
  const confirm = async () => {
    await button('Delete Discovery').click();
    const input = page.getByPlaceholder('Field study');
    await input.fill('Field study');
    await input.press('Enter');
  };
  await page.evaluate(() => {
    window.fail = true;
  });
  await confirm();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.locator('output')).toHaveText('/planner/discoveries/d');
  await page.evaluate(() => {
    window.fail = false;
    window.delay = true;
  });
  await confirm();
  await page.waitForFunction(() => window.complete);
  await show('removed');
  await expect(page.getByText('Unavailable')).toBeVisible();
  await expect(page.locator('output')).toHaveText('/planner/discoveries/d');
  await page.evaluate(() => window.complete());
  await expect(page.locator('output')).toHaveText('/planner/projects/p');
});

test('manager lifecycle and typed deletion survive without membership', async () => {
  await show('settings', { status: 'draft' });
  await button('Activate').click();
  await show('settings', { status: 'active' });
  await button('Complete').click();
  await show('settings', { status: 'completed' });
  await button('Reopen').click();
  await button('Archive').click();
  await show('settings', { status: 'archived' });
  await expect(button('Edit brief')).toHaveCount(0);
  await button('Delete Discovery').click();
  const confirmation = page.getByPlaceholder('Field study');
  await confirmation.fill('wrong');
  await confirmation.press('Enter');
  assert.equal((await calls()).length, 4);
  await show('settings', {}, { readGeneration: 2 });
  await expect(confirmation).toHaveCount(0);
  await button('Delete Discovery').click();
  await confirmation.fill('Field study');
  await confirmation.press('Enter');
  await expect(page.locator('output')).toHaveText('/planner/projects/p');
  assert.deepEqual(await calls(), [
    ...['active', 'completed', 'active', 'archived'].map((status) => ['settings', { status }]),
    ['delete', 'd'],
  ]);
});
