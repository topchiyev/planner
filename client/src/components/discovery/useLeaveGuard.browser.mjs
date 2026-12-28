// From client: node --test src/components/discovery/useLeaveGuard.browser.mjs
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
// eslint-disable-next-line import/no-extraneous-dependencies
import { chromium } from '@playwright/test';
// eslint-disable-next-line import/no-extraneous-dependencies
import { build } from 'esbuild';

let browser;
let script;
const start = '/planner/discoveries/1?questionId=a';

before(async () => {
  const result = await build({
    write: false,
    bundle: true,
    stdin: {
      resolveDir: fileURLToPath(new URL('.', import.meta.url)),
      loader: 'jsx',
      contents: `
        import React, { StrictMode } from 'react';
        import { createRoot } from 'react-dom/client';
        import { flushSync } from 'react-dom';
        import i18n from 'i18next';
        import { initReactI18next } from 'react-i18next';
        import history from '../../history';
        import { removeAccessToken } from '../../utils/access-token-storage';
        import useLeaveGuard from './useLeaveGuard';
        i18n.use(initReactI18next).init({ lng: 'en', resources: { en: { translation: {
          discovery: { guardBusy: 'Wait', guardDiscard: 'Discard?' }
        } } } });
        const root = createRoot(document.querySelector('main'));
        window.appHistory = history;
        window.messages = [];
        window.discards = [];
        window.alert = message => messages.push(message);
        window.confirm = message => { messages.push(message); return window.accept; };
        window.warns = () => !dispatchEvent(new Event('beforeunload', { cancelable: true }));
        window.logout = () => { removeAccessToken(); window.location.href = '/planner/login'; };
        function Editor({ name, busy, dirty }) {
          useLeaveGuard({ busy, dirty, onDiscard: () => discards.push(name) });
          return null;
        }
        window.render = (...items) => flushSync(() => root.render(<StrictMode>
          {items.map((item, index) => <Editor key={index} {...item} />)}
        </StrictMode>));`,
    },
  });
  script = result.outputFiles[0].text;
  browser = await chromium.launch();
});
after(async () => browser?.close());

async function open(t) {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.route('**/*', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<main>Workspace</main>' }),
  );
  await page.goto(`http://localhost${start}`);
  await page.evaluate(() => {
    window.BASE_PATH = '/planner';
    document.cookie = 'plannerAccessToken=fixture; path=/planner';
    document.cookie = 'plannerAccessTokenVersion=1; path=/planner';
  });
  await page.addScriptTag({ content: script });
  return page;
}

test('one decision across editors; busy wins, failed saves can stay or retry', async (t) => {
  const page = await open(t);
  const result = await page.evaluate(() => {
    const { render, appHistory, warns, discards, messages } = window;
    render({ dirty: true }, { busy: true });
    const uploading = warns();
    appHistory.push('/planner/projects/1');
    render({ dirty: true }, { dirty: true });
    appHistory.replace('/planner/discoveries/2');
    const stayed = window.location.pathname + window.location.search;
    render({ dirty: true }, { busy: true, dirty: true });
    appHistory.push('/planner/projects/2');
    render({}, {});
    appHistory.replace('/planner/discoveries/2');
    return {
      uploading,
      stayed,
      messages,
      discards,
      clean: !warns(),
      path: window.location.pathname,
    };
  });
  assert.deepEqual(result, {
    uploading: true,
    stayed: start,
    messages: ['Wait', 'Discard?', 'Wait'],
    discards: [],
    clean: true,
    path: '/planner/discoveries/2',
  });
});

test('discard uses current callbacks once and preserves basename, state and replace', async (t) => {
  const page = await open(t);
  const result = await page.evaluate(() => {
    const { render, appHistory, messages, discards } = window;
    window.accept = true;
    render({ name: 'old', dirty: true });
    render({ name: 'answer', dirty: true }, { name: 'comment', dirty: true });
    const size = window.history.length;
    appHistory.replace('?questionId=b#discussion', { panel: 'reply' });
    render({}, { name: 'comment', dirty: true });
    window.accept = false;
    appHistory.push('/planner/discoveries/3');
    return {
      messages,
      discards,
      size: window.history.length - size,
      ...appHistory.location,
      key: null,
    };
  });
  assert.deepEqual(result, {
    messages: ['Discard?', 'Discard?'],
    discards: ['answer', 'comment'],
    size: 0,
    pathname: '/planner/discoveries/1',
    search: '?questionId=b',
    hash: '#discussion',
    state: { panel: 'reply' },
    key: null,
  });
});

test('Back and Forward revert on stay, retry once on discard and re-arm after POP', async (t) => {
  const page = await open(t);
  await page.evaluate(() => {
    window.appHistory.push('?questionId=b');
    window.render({ busy: true });
    window.history.back();
  });
  await page.waitForFunction(() => window.messages.length === 1);
  assert.equal(new URL(page.url()).search, '?questionId=b');
  await page.evaluate(() => {
    window.render({ name: 'report', dirty: true });
    window.accept = true;
    window.history.back();
  });
  await page.waitForFunction(() => window.appHistory.location.search === '?questionId=a');
  await page.evaluate(() => {
    window.accept = false;
    window.history.forward();
  });
  await page.waitForFunction(() => window.messages.length === 3);
  assert.equal(new URL(page.url()).search, '?questionId=a');
  assert.deepEqual(await page.evaluate(() => [window.messages, window.discards]), [
    ['Wait', 'Discard?', 'Discard?'],
    ['report'],
  ]);
  await page.evaluate(() => {
    window.render(); // permission loss unmounts the editor
    window.history.forward();
  });
  await page.waitForFunction(() => window.appHistory.location.search === '?questionId=b');
  assert.equal(await page.evaluate(() => window.warns()), false);
});

test('a synchronous editor swap during a confirmed push leaves no stale blocker', async (t) => {
  const page = await open(t);
  assert.deepEqual(
    await page.evaluate(() => {
      const { appHistory, render, messages, discards, warns } = window;
      appHistory.listen(() => {
        render();
        render({ name: 'new', dirty: true });
      });
      render({ name: 'first', dirty: true });
      window.accept = true;
      appHistory.push('/planner/discoveries/2');
      window.accept = false;
      appHistory.push('/planner/discoveries/3');
      render();
      return [window.location.pathname, messages, discards, warns()];
    }),
    ['/planner/discoveries/2', ['Discard?', 'Discard?'], ['first'], false],
  );
});

test('account replacement releases stale callbacks without prompting', async (t) => {
  const page = await open(t);
  assert.deepEqual(
    await page.evaluate(() => {
      window.render({ dirty: true });
      document.cookie = 'plannerAccessToken=other; path=/planner';
      window.appHistory.push('/planner/discoveries');
      return [window.location.pathname, window.warns(), window.messages, window.discards];
    }),
    ['/planner/discoveries', false, [], []],
  );
});

test('real document exit warns while dirty but not on Planner logout', async (t) => {
  const page = await open(t);
  await page.click('main');
  await page.evaluate(() => window.render({ dirty: true, busy: true }));
  const dialogs = [];
  page.on('dialog', async (dialog) => {
    dialogs.push(dialog.type());
    if (dialogs.length === 1) await dialog.dismiss();
    else await dialog.accept();
  });
  await Promise.all([page.waitForEvent('dialog'), page.evaluate(() => window.location.reload())]);
  await page.waitForFunction(() => window.warns());
  await page.evaluate(() => window.logout());
  await page.waitForURL('**/planner/login');
  assert.deepEqual(dialogs, ['beforeunload']);
});
