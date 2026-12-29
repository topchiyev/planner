// From client: node --test src/components/discovery/Overview.browser.mjs
import assert from 'node:assert/strict';
import { after, before, beforeEach, afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
// eslint-disable-next-line import/no-extraneous-dependencies
import { chromium, expect } from '@playwright/test';
// eslint-disable-next-line import/no-extraneous-dependencies
import { build } from 'esbuild';
import { compile } from 'sass-embedded';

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
      selectActiveUsers: () => users, selectMemberUserIdsForCurrentBoard: () => [],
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
  useDiscovery: 'export const useDiscovery = () => window.provider;',
  useLeaveGuard: 'export default options => { window.guard = options; };',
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
  await page.setContent('<main id="app"></main>');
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

test('manager can join, remove and invite only when authorized; a member can leave', async () => {
  await show('people');
  await button('Join').click();
  await button('Remove').click();
  await expect(button('Invite')).toHaveCount(0);
  await show('people', { canInvite: true });
  await button('Invite').click();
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
