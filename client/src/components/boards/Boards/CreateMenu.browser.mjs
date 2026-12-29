// From client: node --test src/components/boards/Boards/CreateMenu.browser.mjs
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
// eslint-disable-next-line import/no-extraneous-dependencies
import { chromium, expect } from '@playwright/test';
// eslint-disable-next-line import/no-extraneous-dependencies
import { build } from 'esbuild';
import { compile } from 'sass-embedded';
import registerRecoveryTests from './CreateMenuRecovery.mjs';

const dir = fileURLToPath(new URL('.', import.meta.url));
let browser;
let files;
const fixtures = {
  selectors: `export default {
    selectCurrentUserId: s => s.user, selectPath: s => s,
    selectDiscoveryProjectId: s => s.projectId, selectCurrentUser: () => ({role: 'normal'}),
    selectIsCurrentUserManagerForCurrentProject: s => s.manager,
    selectIsSocketDisconnected: s => s.disconnected,
    selectAccessToken: () => 'fixture', selectNextBoardPosition: s => s.position,
  };`,
  actions: `import boards from '../../../actions/boards'; import modals from '../../../actions/modals';
    export default { ...boards, ...modals };`,
  socket: `export default {
    on() {}, off() {}, isConnected: () => true,
    get: async () => ({items: [], revision: window.revision}),
    post: (...args) => new Promise((resolve, reject) => {
    window.calls.push(args); window.resolve = resolve; window.reject = reject;
  }) };`,
  Config: `export default { BASE_PATH: '/planner' };`,
  hooks: `export { default as useForm } from '../../../hooks/use-form';`,
  'custom-ui': `export { Input } from 'semantic-ui-react';`,
};

before(async () => {
  const result = await build({
    bundle: true,
    loader: { '.svg': 'dataurl' },
    write: false,
    outdir: 'memory',
    stdin: {
      resolveDir: dir,
      loader: 'jsx',
      contents: `
        import React from 'react';
        import { createRoot } from 'react-dom/client';
        import { Provider, useSelector } from 'react-redux';
        import { createStore } from 'redux';
        import { unstable_HistoryRouter as Router } from 'react-router';
        import { initReactI18next } from 'react-i18next';
        import i18n from 'i18next';
        import history from '../../../history';
        import useLeaveGuard from '../../discovery/useLeaveGuard';
        import CreateMenu from './CreateMenu';
        import { ProjectTabsProvider } from './useProjectTabs';
        import shell from '../../discovery/shellStrings';
        import overview from '../../discovery/overviewStrings';
        i18n.use(initReactI18next).init({ lng: 'en', resources: { en: { translation: {
          discovery: { ...shell, ...overview }, action: { createBoard: 'Create board', cancel: 'Cancel' }
        } } } });
        window.calls = []; window.events = []; window.messages = []; window.revision = 0;
        window.confirm = text => { messages.push(text); return window.accept; };
        window.alert = text => messages.push(text);
        const store = createStore((state = { manager: true, projectId: 'p', user: 'm', position: 100, projectTabChanges: {} }, action) => {
          if (action.type === 'patch') return {...state, ...action.data};
          events.push(action); return state;
        });
        window.patch = data => store.dispatch({type:'patch',data});
        window.leave = () => history.push('/planner/projects/other');
        function App() {
          useLeaveGuard({ dirty: useSelector(s => s.dirty), busy: useSelector(s => s.busy) });
          const projectId = useSelector(s => s.projectId);
          const user = useSelector(s => s.user);
          return user && <ProjectTabsProvider key={user}>
            {projectId && <CreateMenu projectId={projectId} onCreated={() => events.push('refresh')} />}
          </ProjectTabsProvider>;
        }
        createRoot(document.querySelector('main')).render(<Provider store={store}><Router history={history}><App /></Router></Provider>);`,
    },
    plugins: [
      {
        name: 'fixtures',
        setup(builder) {
          builder.onResolve(
            { filter: /^(\.\.?(\/.*)?\/)(actions|socket|Config|selectors|hooks|custom-ui)$/ },
            ({ path }) => {
              const key = path.split('/').pop();
              return Object.hasOwn(fixtures, key) ? { path: key, namespace: 'fixture' } : undefined;
            },
          );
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

async function open(t, route = 'projects/p') {
  const page = await browser.newPage({ viewport: { width: 320, height: 580 } });
  t.after(() => page.close());
  page.setDefaultTimeout(3000);
  await page.route('**/*', (intercept) =>
    intercept.fulfill({ contentType: 'text/html', body: '<body id="app"><main></main></body>' }),
  );
  await page.goto(`http://localhost/planner/${route}`);
  await page.addStyleTag({ content: compile(`${dir}../../../_appearance.scss`).css });
  await page.addStyleTag({ content: files.find((f) => f.path.endsWith('.css')).text });
  await page.addScriptTag({ content: files.find((f) => f.path.endsWith('.js')).text });
  await page.locator('main button').waitFor();
  return page;
}

async function choose(page, kind) {
  await page.locator('main button').click();
  await page.getByRole('menuitem', { name: `Create ${kind}` }).click();
  await expect(page.locator('input')).toBeFocused();
}

registerRecoveryTests(open, choose);

const response = (kind) =>
  kind === 'board'
    ? { item: { id: 'b', projectId: 'p' }, included: { boardMemberships: [{ id: 'm' }] } }
    : { id: 'd' };
['board', 'discovery'].forEach((kind) => {
  test(`${kind} first: validate, deduplicate, retry exact receipt and select the committed item`, async (t) => {
    const page = await open(t);
    await choose(page, kind);
    await page.fill('input', '   ');
    await expect(page.locator('[type=submit]')).toBeDisabled();
    await page.fill('input', 'Same name');
    if (kind === 'discovery') await page.fill('textarea[name=objective]', 'Check timing');
    await page.evaluate(() => {
      const form = document.querySelector('form');
      form.requestSubmit();
      form.requestSubmit();
      window.leave();
    });
    await page.keyboard.press('Escape');
    await expect(page.locator('input')).toBeDisabled();
    assert.equal(await page.evaluate(() => window.calls.length), 1);
    await page.evaluate(() => {
      window.patch({ position: 200 });
      window.reject(new Error('offline'));
    });
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.locator('input')).toHaveValue('Same name');
    assert.equal(new URL(page.url()).pathname, '/planner/projects/p');
    assert.equal(await page.evaluate(() => window.events.length), 1);
    await page.getByRole('button', { name: 'Retry' }).click();
    const [first, retry] = await page.evaluate(() => window.calls);
    assert.match(first[1].creationKey, /^\d{13}-[\da-f-]{36}$/);
    assert.equal(first[1].creationKey, retry[1].creationKey);
    if (kind === 'board') {
      assert.equal(first[0], '/projects/p/boards');
      assert.ok(!Object.hasOwn(retry[1], 'position'));
      assert.notEqual(first[1].requestId, retry[1].requestId);
    } else {
      assert.equal(first[0], '/discoveries');
      assert.equal(retry[1].projectId, 'p');
      assert.equal(retry[1].objective, 'Check timing');
      assert.deepEqual(first, retry);
    }
    await page.evaluate((value) => window.resolve(value), response(kind));
    await page.waitForURL(`**/planner/${kind === 'board' ? 'boards/b' : 'discoveries/d'}`);
    const actions = await page.evaluate(() => window.events.slice(1));
    assert.equal(actions.at(-1), 'refresh');
    if (kind === 'board') {
      assert.equal(actions[0].payload.board.id, 'b');
      assert.equal(actions[0].payload.boardMemberships.length, 1);
      assert.equal(actions[1].payload.params.openPreferences, true);
    } else assert.match(actions[0].type, /DISCOVERIES_REFRESH/);
  });

  test(`${kind} next: reconnect reuses the operation, expiry requires reconciliation`, async (t) => {
    const page = await open(t, kind === 'board' ? 'discoveries/old' : 'boards/old');
    await choose(page, kind);
    await page.fill('input', 'On reconnect');
    await page.locator('[type=submit]').click();
    await page.evaluate(() => window.patch({ disconnected: true }));
    await expect(page.locator('main button')).toHaveCount(0);
    await page.evaluate(() => window.patch({ disconnected: false, position: 500 }));
    await choose(page, kind);
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.locator('input')).toHaveValue('On reconnect');
    await page.locator('[type=submit]').click();
    const [first, retry] = await page.evaluate(() => window.calls);
    assert.equal(first[1].creationKey, retry[1].creationKey);
    assert.equal(first[1].position, retry[1].position);
    await page.evaluate(() => {
      const later = Date.now() + 86400001;
      Date.now = () => later;
      window.reject(new Error('offline'));
    });
    await expect(page.getByRole('alert')).toContainText('24-hour');
    await expect(page.locator('[type=submit]')).toBeDisabled();
    const reset = page.getByRole('button', { name: 'Start over' });
    await reset.click();
    await expect(page.locator('[type=submit]')).toBeDisabled();
    await page.evaluate(() => {
      window.accept = true;
    });
    await reset.click();
    await page.locator('[type=submit]').click();
    const third = await page.evaluate(() => window.calls[2]);
    assert.notEqual(third[1].creationKey, first[1].creationKey);
    if (kind === 'board') assert.ok(!Object.hasOwn(third[1], 'position'));
    await page.evaluate((value) => window.resolve(value), response(kind));
    await page.waitForURL(`**/planner/${kind === 'board' ? 'boards/b' : 'discoveries/d'}`);
  });

  test(`${kind} next: leave guard, Escape, cancellation and stale project`, async (t) => {
    const page = await open(t, kind === 'board' ? 'discoveries/old' : 'boards/old');
    const trigger = page.locator('main button');
    await page.evaluate(() => window.patch({ dirty: true }));
    await trigger.click();
    await expect(page.locator('dialog')).toHaveCount(0);
    await page.evaluate(() => window.patch({ dirty: false }));
    await trigger.press('Enter');
    await expect(page.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem').last()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await choose(page, kind);
    await page.fill('input', 'Keep');
    await page.keyboard.press('Escape');
    await expect(page.locator('input')).toHaveValue('Keep');
    await page.evaluate(() => {
      window.accept = true;
    });
    await page.locator('form button[type=button]').click();
    await expect(trigger).toBeFocused();
    assert.equal(await page.evaluate(() => window.calls.length), 0);
    await choose(page, kind);
    await page.fill('input', 'Late');
    await page.locator('[type=submit]').click();
    await page.evaluate(() => window.patch({ projectId: 'other' }));
    await expect(page.locator('dialog')).toHaveCount(0);
    await page.evaluate((value) => window.resolve(value), response(kind));
    assert.equal(await page.evaluate(() => window.events.length), 1);
    assert.ok(page.url().endsWith('/old'));
    await choose(page, kind);
    await page.fill('input', 'Denied');
    await page.locator('[type=submit]').click();
    await page.evaluate(() => window.reject({ status: 403 }));
    await expect(trigger).toHaveCount(0);
    await expect(page.locator('dialog')).toHaveCount(0);
  });
});
