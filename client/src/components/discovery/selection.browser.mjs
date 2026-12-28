// From client: node --test src/components/discovery/selection.browser.mjs
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
// eslint-disable-next-line import/no-extraneous-dependencies
import { chromium } from 'playwright';
// eslint-disable-next-line import/no-extraneous-dependencies
import { build } from 'esbuild';

let browser;
let script;
const url = 'http://localhost/planner/discoveries/d';

before(async () => {
  const result = await build({
    write: false,
    bundle: true,
    stdin: {
      loader: 'jsx',
      resolveDir: fileURLToPath(new URL('.', import.meta.url)),
      contents: `
        import React from 'react';
        import { createRoot } from 'react-dom/client';
        import { BrowserRouter } from 'react-router';
        import useWorkspace from './useWorkspace';
        window.calls = [];
        window.account = 'me';
        window.provider = {
          state: window.fixture,
          pendingDrafts: new Map(window.pending),
          request: (method, path, data) => new Promise((resolve, reject) => {
            window.calls.push({ method, path, data, resolve, reject });
          }),
          refresh: () => { window.refreshed = true; },
        };
        function Probe() {
          window.workspace = useWorkspace();
          return null;
        }
        const root = createRoot(document.querySelector('main'));
        window.render = () => root.render(<BrowserRouter basename="/planner"><Probe /></BrowserRouter>);
        window.render();`,
    },
    plugins: [
      {
        name: 'selection-fixture',
        setup(builder) {
          builder.onResolve(
            {
              filter: /^(react-redux|\.\/useDiscovery|\.\.\/\.\.\/(selectors|constants\/Config))$/,
            },
            ({ path }) => ({ path, namespace: 'stub' }),
          );
          builder.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
            contents: `export default {};
            export const useSelector = () => window.account;
            export const useDiscovery = () => window.provider;`,
          }));
        },
      },
    ],
  });
  script = result.outputFiles[0].text;
  browser = await chromium.launch();
});
after(async () => browser?.close());

async function open(t, search = '', pending = [], answers = []) {
  const page = await browser.newPage();
  t.after(() => page.close());
  page.setDefaultTimeout(3000);
  await page.route('**/*', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<main></main>' }),
  );
  await page.goto(url + search);
  await page.evaluate(
    (data) => {
      Object.assign(window, data);
    },
    {
      pending,
      fixture: {
        readGeneration: 1,
        item: { id: 'd', status: 'active', isMember: true },
        topics: [{ id: 't' }],
        questions: ['a', 'b', 'c', 'old'].map((id, position) => ({
          id,
          position,
          topicId: 't',
          promptVersion: 2,
          state: id === 'old' ? 'obsolete' : 'open',
          needsReview: id === 'c',
        })),
        answers,
      },
    },
  );
  await page.addScriptTag({ content: script });
  await page.waitForFunction(() => !!window.workspace);
  return page;
}

const pending = [['/discoveries/d/drafts/b', { draft: { content: { questionId: 'b' } } }]];

test('explicit beats pending; missing and retired never open an unrelated answer', async (t) => {
  const page = await open(t, '?tab=interview&questionId=c', pending);
  assert.equal(await page.evaluate(() => window.workspace.selected.id), 'c');
  const checkMissing = async (id) => {
    await page.evaluate((target) => window.workspace.navigate('interview', target), id);
    await page.waitForFunction(
      (target) => window.location.search.endsWith(target) && window.workspace.missing,
      id,
    );
    assert.equal(await page.evaluate(() => window.workspace.selected), null);
  };
  await checkMissing('absent');
  await checkMissing('old');
  await page.evaluate(() => window.workspace.navigate('questions', 'old'));
  await page.waitForFunction(() => window.workspace.selected?.id === 'old');
  await page.evaluate(() => window.workspace.navigate('interview', null));
  await page.waitForURL(`${url}?tab=interview&questionId=b`);
  assert.equal(await page.evaluate(() => window.calls.length), 0);
});

test('an open first-question editor defers automatic selection until it closes', async (t) => {
  const page = await open(t, '?tab=overview');
  await page.evaluate(() => {
    const { state } = window.provider;
    window.questions = state.questions;
    state.questions = [];
    window.workspace.navigate('questions', null);
  });
  await page.waitForFunction(() => window.workspace.tab === 'questions');
  await page.evaluate(() => {
    window.workspace.setDeferReview(true);
    window.provider.state.questions = window.questions;
    window.render();
  });
  await page.waitForFunction(() => window.workspace.queue.length > 0);
  assert.equal(await page.evaluate(() => window.workspace.selected), null);
  await page.evaluate(() => window.workspace.setDeferReview(false));
  await page.waitForURL(`${url}?tab=questions&questionId=c`);
});

test('retirement leaves secondary editors mounted and recovers the specific Review target', async (t) => {
  const page = await open(t, '?tab=knowledge&questionId=a');
  await page.evaluate(() => {
    const { state } = window.provider;
    state.questions = state.questions.map((q) => (q.id === 'a' ? { ...q, state: 'obsolete' } : q));
    state.readGeneration += 1;
    window.render();
  });
  await page.waitForFunction(() => !window.workspace.selected);
  assert.equal(await page.evaluate(() => window.workspace.missing), false);
  await page.evaluate(() => window.workspace.navigate('interview', 'a'));
  await page.waitForFunction(() => window.workspace.missing && window.workspace.retiredId === 'a');
  await page.evaluate(() => window.workspace.navigate('questions', window.workspace.retiredId));
  await page.waitForFunction(() => window.workspace.selected?.id === 'a');
  const length = await page.evaluate(() => window.history.length);
  await page.evaluate(() => window.workspace.navigate('questions', 'a'));
  assert.equal(await page.evaluate(() => window.history.length), length);
});

test('second device resumes in outline order across pages; back and forward survive a move', async (t) => {
  const page = await open(t);
  const length = await page.evaluate(() => window.history.length);
  await page.evaluate(() => {
    const items = Array.from({ length: 100 }, (_, i) => `retired-${i}`);
    window.calls[0].resolve({ items, next: 'cursor' });
  });
  await page.waitForFunction(() => window.calls.length === 2);
  assert.deepEqual(
    await page.evaluate(() => window.calls.map(({ method, path, data }) => [method, path, data])),
    [
      ['get', '/discoveries/d/drafts', {}],
      ['get', '/discoveries/d/drafts', { after: 'cursor' }],
    ],
  );
  await page.evaluate(() => window.calls[1].resolve({ items: ['c', 'b'] }));
  await page.waitForURL(`${url}?tab=interview&questionId=b`);
  assert.equal(await page.evaluate(() => window.history.length), length);
  await page.evaluate(() => window.workspace.navigate('questions'));
  await page.waitForURL(`${url}?tab=questions&questionId=b`);
  await page.evaluate(() => window.workspace.navigate('questions', 'c'));
  await page.waitForURL(`${url}?tab=questions&questionId=c`);
  await page.evaluate(() => {
    const { state } = window.provider;
    state.questions = state.questions.map((q) => (q.id === 'b' ? { ...q, position: -1 } : q));
    state.readGeneration += 1;
    window.render();
  });
  await page.goBack();
  await page.waitForFunction(
    () => window.workspace.selected.id === 'b' && !window.workspace.previous,
  );
  await page.goBack();
  await page.waitForFunction(
    () => window.workspace.tab === 'interview' && window.workspace.selected.id === 'b',
  );
  await page.goForward();
  await page.goForward();
  await page.waitForFunction(() => window.workspace.selected.id === 'c');
});

test('switching accounts discards a late denial without refreshing the new session', async (t) => {
  const page = await open(t);
  await page.evaluate(() => {
    window.account = 'another';
    window.render();
  });
  await page.waitForFunction(() => window.calls.length === 2);
  await page.evaluate(() => {
    window.calls[0].reject({ status: 403 });
    window.calls[1].resolve({ items: ['b'] });
  });
  await page.waitForURL(`${url}?tab=interview&questionId=b`);
  assert.equal(await page.evaluate(() => Boolean(window.refreshed)), false);
});

test('late pages cannot override a new generation or manual choice', async (t) => {
  const page = await open(t);
  await page.evaluate(() => {
    window.provider.state.readGeneration += 1;
    window.render();
  });
  await page.waitForFunction(() => window.calls.length === 2);
  await page.evaluate(() => window.calls[0].resolve({ items: ['b'], next: 'stale' }));
  await page.evaluate(() => window.workspace.navigate('interview', 'a'));
  await page.waitForURL(`${url}?tab=interview&questionId=a`);
  await page.evaluate(() => window.calls[1].resolve({ items: ['c'] }));
  await page.evaluate(() => new Promise(requestAnimationFrame));
  assert.deepEqual(await page.evaluate(() => [window.calls.length, window.workspace.selected.id]), [
    2,
    'a',
  ]);
});

test('failed lookup is retryable; old wording remains eligible and sharing does not advance', async (t) => {
  const page = await open(t, '', [], [{ userId: 'me', questionId: 'a', promptVersion: 1 }]);
  await page.evaluate(() => window.calls[0].reject({ status: 503 }));
  await page.waitForFunction(() => window.workspace.error && !window.workspace.selected);
  await page.evaluate(() => window.workspace.retry());
  await page.waitForFunction(() => window.calls.length === 2);
  await page.evaluate(() => window.calls[1].resolve({ items: [] }));
  await page.waitForURL(`${url}?tab=interview&questionId=a`);
  await page.evaluate(() => {
    const { state } = window.provider;
    state.answers = state.questions.map(({ id }) => ({
      userId: 'me',
      questionId: id,
      promptVersion: 2,
    }));
    state.readGeneration += 1;
    window.render();
  });
  await page.waitForFunction(() => !window.workspace.skip && window.workspace.selected.id === 'a');
  await page.evaluate(() => window.workspace.navigate('interview', null));
  await page.waitForFunction(() => window.calls.length === 3);
  await page.evaluate(() => window.calls[2].resolve({ items: [] }));
  await page.waitForFunction(() => window.workspace.caughtUp && !window.workspace.selected);
});

test('denial clears pending work and refreshes access; reader defaults to flagged Review', async (t) => {
  const page = await open(t, '', [['report', {}]]);
  await page.evaluate(() => window.calls[0].reject({ status: 403 }));
  await page.waitForFunction(() => window.refreshed && !window.provider.pendingDrafts.size);
  await page.evaluate(() => {
    window.provider.state.item.isMember = false;
    window.provider.state.readGeneration += 1;
    window.render();
  });
  await page.waitForURL(`${url}?tab=questions&questionId=c`);
  assert.equal(await page.evaluate(() => window.calls.length), 1);
});
