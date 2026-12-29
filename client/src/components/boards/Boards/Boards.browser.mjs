// From client: node --test src/components/boards/Boards/Boards.browser.mjs
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
// eslint-disable-next-line import/no-extraneous-dependencies
import { chromium, expect } from '@playwright/test';
// eslint-disable-next-line import/no-extraneous-dependencies
import { build } from 'esbuild';
import { compile } from 'sass-embedded';

const dir = fileURLToPath(new URL('.', import.meta.url));
let browser;
let files;

// Exercise the real strip, drag sensors, router, shared editor guard and native styles.
// Substitute the shared tabs adapter and pinned creation trigger, not their siblings.
const fixtures = {
  'react-redux': `import { useSyncExternalStore } from 'react';
    const listeners = new Set();
    const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };
    window.patch = changes => {
      window.state = { ...window.state, ...changes };
      listeners.forEach(fn => fn());
    };
    export const useSelector = fn => fn(useSyncExternalStore(subscribe, () => window.state));
    export const useDispatch = () => action => window.calls.push(action);`,
  selectors: `export default {
    selectPath: s => s.path, selectIsCurrentUserManagerForCurrentProject: s => s.manager,
    selectIsEditModeEnabled: s => s.edit, selectProjectDiscoveries: s => s.discoveries,
    makeSelectBoardById: () => () => ({ isPersisted: true }),
    makeSelectNotificationsTotalByBoardId: () => (_, id) => id === '1' ? 3 : 0,
  };`,
  useProjectTabs: `import { useSelector } from 'react-redux';
    export default () => ({ ...useSelector(s => s), refresh: () => window.calls.push('refresh'),
      move: async (item, before) => {
        window.calls.push({ item, before });
        await new Promise(resolve => setTimeout(resolve, 50));
        if (window.state.fail) return false;
        const items = window.state.items.slice();
        const index = key => items.findIndex(tab => tab.type === key.type && tab.id === key.id);
        const [tab] = items.splice(index(item), 1);
        items.splice(before ? index(before) : items.length, 0, tab);
        window.patch({ items, revision: window.state.revision + 1 });
        return true;
      } });`,
  CreateMenu: `import React from 'react';
    export default () => <button style={{ width: 36, height: 36 }} aria-label="Create">+</button>;`,
  'entry-actions': 'export default { openBoardSettingsModal: id => ({ edit: id }) };',
  'custom-ui': 'export const Tooltip = p => p.children;',
  popup: 'export const closePopup = () => {};',
  Config: 'export default { BASE_PATH: "/planner" };',
  'access-token-storage': 'export const getAccessToken = () => "test";',
};

before(async () => {
  const result = await build({
    bundle: true,
    write: false,
    outdir: 'memory',
    stdin: {
      resolveDir: dir,
      loader: 'jsx',
      contents: `
        import React from 'react';
        import { createRoot } from 'react-dom/client';
        import { unstable_HistoryRouter as Router } from 'react-router';
        import { useSelector } from 'react-redux';
        import { initReactI18next } from 'react-i18next';
        import i18n from 'i18next';
        import history from '../../../history';
        import useLeaveGuard from '../../discovery/useLeaveGuard';
        import shell from '../../discovery/shellStrings';
        import Boards from './Boards';
        i18n.use(initReactI18next).init({ lng: 'en', resources: { en: { translation: {
          discovery: shell, common: { board: 'Board' }, action: { edit: 'Edit' }
        } } } });
        window.calls = [];
        window.state = {
          path: { projectId: 'p', discoveryId: '1' }, manager: true, edit: false, revision: 0,
          discoveries: [{ id: '1', status: 'archived', unreadCount: 2 }],
          items: [{ type: 'board', id: '1', name: 'Registration' },
            { type: 'discovery', id: '1', name: 'Registration' },
            { type: 'board', id: '2', name: 'Results' }],
        };
        function Editor() {
          const { dirty, busy } = useSelector(s => s);
          useLeaveGuard({ dirty, busy, onDiscard: () => window.calls.push('discard') });
          return <textarea defaultValue="Pending answer" />;
        }
        createRoot(document.querySelector('main')).render(
          <Router history={history}><Boards /><Editor /></Router>
        );`,
    },
    plugins: [
      {
        name: 'strip',
        setup(builder) {
          builder.onResolve({ filter: /.*/ }, ({ path, importer }) => {
            if (importer.includes('/node_modules/')) return undefined;
            const key = path.split('/').pop();
            return Object.hasOwn(fixtures, key) ? { path: key, namespace: 'fixture' } : undefined;
          });
          builder.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({
            resolveDir: dir,
            loader: 'jsx',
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

async function open(t, width = 1280) {
  const page = await browser.newPage({ viewport: { width, height: 320 }, hasTouch: width < 400 });
  t.after(() => page.close());
  page.setDefaultTimeout(8000);
  await page.route('**/*', (route) => {
    const font = route
      .request()
      .url()
      .match(/\/([\w-]+\.woff2?)$/);
    if (font)
      return route.fulfill({ path: `${dir}../../../lib/custom-ui/assets/fonts/${font[1]}` });
    return route.fulfill({
      contentType: 'text/html',
      body: '<body id="app"><main style="padding: 10px 20px; background:var(--toolbar)"></main></body>',
    });
  });
  await page.goto('http://localhost/planner/discoveries/1?questionId=abc');
  await page.addStyleTag({ path: `${dir}../../../lib/custom-ui/styles.css` });
  await page.addStyleTag({ content: compile(`${dir}../../../_appearance.scss`).css });
  await page.addStyleTag({ content: files.find((f) => f.path.endsWith('.css')).text });
  await page.addStyleTag({ path: `${dir}../../../theme.css` });
  await page.addScriptTag({ content: files.find((f) => f.path.endsWith('.js')).text });
  await page.getByRole('navigation', { name: 'Project tabs' }).waitFor();
  return page;
}

const patch = (page, values) => page.evaluate((data) => window.patch(data), values);
const calls = (page) => page.evaluate(() => window.calls);
const order = (page) =>
  page.locator('[data-tab]').evaluateAll((tabs) => tabs.map((tab) => tab.dataset.tab));

test('typed direct links, archived/unread cues, card context, restricted and empty projects', async (t) => {
  const page = await open(t);
  const current = page.locator('[aria-current=page]');
  await expect(current).toHaveAccessibleName('Discovery: Registration, Archived, 2 unread');
  await expect(current.locator('.compass')).toBeVisible();
  await expect(current.locator('.archive')).toBeVisible();
  await expect(current).toHaveAttribute('href', '/planner/discoveries/1');
  await expect(page.getByRole('link').first()).toHaveAccessibleName(
    'Board: Registration, 3 unread',
  );
  await expect(page.getByRole('button')).toHaveCount(1);
  await patch(page, { edit: true, path: { projectId: 'p', boardId: '1', cardId: 'c' } });
  await expect(current).toHaveAttribute('href', '/planner/boards/1');
  await page.getByRole('button', { name: 'Edit: Registration' }).click();
  assert.deepEqual(await calls(page), [{ edit: '1' }]);
  await patch(page, { manager: false, items: [{ type: 'discovery', id: '8', name: 'Only' }] });
  await expect(page.getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('link')).toHaveAccessibleName('Discovery: Only');
  await patch(page, { manager: true, edit: false, items: [] });
  await expect(page.getByRole('link')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Create' })).toBeVisible();
});

test('current item preserves deep link; board navigation respects editor guard', async (t) => {
  const page = await open(t);
  await patch(page, { dirty: true });
  const dialogs = [];
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.type());
    return dialog.dismiss();
  });
  await page.getByRole('link').first().focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('[aria-current=page]')).toBeFocused();
  await page.keyboard.press('Enter');
  assert.deepEqual(dialogs, []);
  const board = page.getByRole('link', { name: 'Board: Results' });
  await board.click();
  await patch(page, { busy: true });
  await board.click();
  assert.deepEqual(dialogs, ['confirm', 'alert']);
  assert.deepEqual(await calls(page), []);
  assert.match(page.url(), /discoveries\/1\?questionId=abc$/);
  await expect(page.locator('textarea')).toHaveValue('Pending answer');
  await patch(page, { busy: false, dirty: false });
  await board.press('Enter');
  assert.match(page.url(), /planner\/boards\/2$/);
});

test('keyboard moves use typed anchors, restore focus, cancel and refetch after refusal', async (t) => {
  const page = await open(t);
  await patch(page, { edit: true });
  const handle = page.getByRole('button', { name: 'Move Discovery: Registration' });
  await handle.focus();
  const reorder = async (direction, drop = 'Space') => {
    await page.keyboard.press('Space');
    await page.keyboard.press(direction);
    await page.keyboard.press(drop);
  };
  await reorder('ArrowLeft');
  await expect.poll(() => order(page)).toEqual(['discovery:1', 'board:1', 'board:2']);
  await expect(handle).toBeFocused();
  assert.deepEqual(await calls(page), [
    { item: { type: 'discovery', id: '1' }, before: { type: 'board', id: '1' } },
  ]);
  await reorder('ArrowRight', 'Escape');
  await expect(page.locator('body')).not.toHaveClass(/dragging/);
  await patch(page, { fail: true });
  await reorder('ArrowRight');
  await expect.poll(async () => (await calls(page)).at(-1)).toBe('refresh');
  assert.deepEqual((await calls(page))[1].before, { type: 'board', id: '2' });
  assert.deepEqual(await order(page), ['discovery:1', 'board:1', 'board:2']);
  await expect(handle).toBeFocused();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowRight');
  await patch(page, { revision: 3 });
  await page.keyboard.press('Space');
  await expect.poll(() => calls(page)).toHaveLength(4);
  assert.equal((await calls(page))[3], 'refresh');
});

test('pointer drag sends null at end without opening the destination', async (t) => {
  const page = await open(t);
  await patch(page, { edit: true });
  const start = await page.locator('[data-handle="board:1"]').boundingBox();
  const end = await page.locator('[data-tab="board:2"]').boundingBox();
  await page.mouse.move(start.x + 10, start.y + 10);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width - 10, start.y + 10, { steps: 20 });
  await page.mouse.up();
  await expect.poll(() => order(page)).toEqual(['discovery:1', 'board:2', 'board:1']);
  assert.deepEqual(await calls(page), [{ item: { type: 'board', id: '1' }, before: null }]);
  assert.match(page.url(), /discoveries\/1\?questionId=abc$/);
});

test('swiping links scrolls only the strip and leaves the pinned trigger reachable', async (t) => {
  const page = await open(t, 320);
  await patch(page, { path: { projectId: 'p', boardId: '1' } });
  const current = page.locator('[aria-current=page]');
  await expect(current).toBeInViewport({ ratio: 1 });
  const plus = page.getByRole('button', { name: 'Create' });
  const pinned = await plus.boundingBox();
  await expect(page.locator('[data-after]')).toHaveCount(1);
  const session = await page.context().newCDPSession(page);
  const swipe = (type, x) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: x ? [{ x, y: 25 }] : [],
    });
  await swipe('touchStart', 210);
  await swipe('touchMove', 130);
  await swipe('touchMove', 35);
  await swipe('touchEnd');
  await expect(page.getByRole('link', { name: 'Board: Results' })).toBeInViewport({ ratio: 1 });
  await expect(page.locator('[data-before]')).toHaveCount(1);
  assert.deepEqual(await plus.boundingBox(), pinned);
  assert.equal(await page.evaluate(() => window.scrollX), 0);
  assert.deepEqual(await calls(page), []);
});

[320, 375, 1280].forEach((width) => {
  test(`overflow, active reveal and reachable creation at ${width}px in both themes`, async (t) => {
    const page = await open(t, width);
    const name = 'Überprüfung der Registrierung '.repeat(5).trim();
    if (process.env.STRIP_EVIDENCE) {
      await page.screenshot({ path: `${process.env.STRIP_EVIDENCE}/${width}-mixed.png` });
    }
    const items = Array.from({ length: 14 }, (_, i) => ({ type: 'discovery', id: `${i}`, name }));
    await patch(page, { items, path: { projectId: 'p', discoveryId: '13' } });
    const current = page.locator('[aria-current=page]');
    const plus = page.getByRole('button', { name: 'Create' });
    const check = async (theme) => {
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value;
      }, theme);
      await patch(page, { edit: theme === 'dark' });
      await expect(current).toBeInViewport({ ratio: 1 });
      await expect(plus).toBeInViewport({ ratio: 1 });
      if (width < 400) await current.tap();
      else await current.focus();
      const preview = current.locator('[aria-hidden=true]').filter({ hasText: name });
      await expect(preview).toBeInViewport({ ratio: 1 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      if (process.env.STRIP_EVIDENCE) {
        await page.screenshot({ path: `${process.env.STRIP_EVIDENCE}/${width}-${theme}.png` });
      }
      await current.press('Escape');
      await expect(current.locator('[aria-hidden=true]').filter({ hasText: name })).toHaveCount(0);
      await plus.focus();
    };
    await check('light');
    await check('dark');
  });
});
