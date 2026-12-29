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
        import { unstable_HistoryRouter as Router } from 'react-router';
        import history from '../../history';
        import Workspace from './Workspace';
        import i18n from 'i18next';
        import { initReactI18next } from 'react-i18next';
        import discovery from '../../locales/en-US/discovery';
        i18n.use(initReactI18next).init({ lng: 'en', resources: { en: { translation: { discovery } } } });
        window.messages = [];
        window.alert = message => window.messages.push(message);
        window.confirm = message => { window.messages.push(message); return false; };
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
        window.render = () => root.render(<Router history={history} basename="/planner">
          {window.showEditor ? <Workspace /> : <Probe />}
        </Router>);
        window.render();`,
    },
    plugins: [
      {
        name: 'selection-fixture',
        setup(builder) {
          builder.onResolve(
            {
              filter:
                /^(react-redux|\.\/(useDiscovery|Questions|DiscoverySwitcher|Knowledge|Overview)|\.\.\/\.\.\/(selectors|constants\/Config))$|\.s?css$/,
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
        topics: [{ id: 't', title: 'Topic' }],
        members: [{ id: 'me', name: 'Sam' }],
        comments: [],
        sources: [],
        questions: ['a', 'b', 'c', 'old'].map((id, position) => ({
          id,
          position,
          prompt: `Prompt ${id}`,
          type: 'text',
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

async function direct(page) {
  await page.evaluate(() => {
    const { state } = window.provider;
    const slot = {
      userId: 'me',
      available: true,
      answered: false,
      pending: true,
    };
    const other = { ...slot, userId: 'other' };
    state.questions = state.questions.map((q) => {
      if (q.id === 'b')
        return {
          ...q,
          effectiveRespondents: { mode: 'selected', userIds: ['other'] },
          coverage: { expected: [other], clarification: [] },
        };
      if (q.id === 'c')
        return {
          ...q,
          parentId: 'old',
          state: 'clarification',
          coverage: { expected: [], clarification: [slot] },
        };
      return q;
    });
    state.readGeneration += 1;
    window.render();
  });
}

test('directed clarification beats Everyone, even after an answer; history reveals excluded links', async (t) => {
  const page = await open(t, '', [], [{ userId: 'me', questionId: 'c', promptVersion: 2 }]);
  await direct(page);
  await page.waitForFunction(() => window.calls.length === 2);
  await page.evaluate(() => window.calls[1].resolve({ items: [] }));
  await page.waitForURL(`${url}?tab=interview&questionId=c`);
  await page.evaluate(() => window.workspace.navigate('interview', 'b'));
  await page.waitForURL(`${url}?tab=interview&questionId=b`);
  await page.evaluate(() => window.workspace.setScope('mine'));
  await page.waitForFunction(() => window.workspace.queue.length === 1);
  assert.deepEqual(
    await page.evaluate(() => {
      const { selected, next, skip, pendingCount, invitationCount } = window.workspace;
      return [selected.id, next, skip, pendingCount, invitationCount];
    }),
    ['b', 'c', 'c', 1, 1],
  );
  await page.goBack();
  await page.waitForFunction(
    () => window.workspace.selected.id === 'c' && window.workspace.scope === 'mine',
  );
  await page.goForward();
  await page.waitForFunction(
    () => window.workspace.selected.id === 'b' && window.workspace.scope === 'all',
  );
  await page.evaluate(() => window.calls[0].resolve({ items: ['a'] }));
  await page.evaluate(() => new Promise(requestAnimationFrame));
  assert.equal(await page.evaluate(() => window.workspace.selected.id), 'b');
});

test('a volunteer resumes first and live assignment changes never replace the editor', async (t) => {
  const page = await open(t);
  await direct(page);
  await page.waitForFunction(() => window.calls.length === 2);
  await page.evaluate(() => window.calls[1].resolve({ items: ['b'] }));
  await page.waitForURL(`${url}?tab=interview&questionId=b`);
  await page.evaluate(() => window.workspace.setScope('mine'));
  await page.waitForFunction(
    () => window.workspace.scope === 'mine' && window.workspace.skip === 'c',
  );
  await page.evaluate(() => window.workspace.navigate('interview', window.workspace.skip));
  await page.waitForURL(`${url}?tab=interview&questionId=c`);
  await page.evaluate(() => {
    const { state } = window.provider;
    state.questions = state.questions.map((q) => ({
      ...q,
      coverage: { expected: [], clarification: [] },
    }));
    state.readGeneration += 1;
    window.render();
  });
  await page.waitForFunction(() => !window.workspace.queue.length);
  assert.deepEqual(
    await page.evaluate(() => [
      window.workspace.selected.id,
      window.workspace.scope,
      window.workspace.skip,
    ]),
    ['c', 'mine', null],
  );
});

test('keyboard filtering, search and reassignment preserve a busy draft and second-device conflict', async (t) => {
  const page = await open(t, '?tab=interview&questionId=c');
  await direct(page);
  await page.evaluate(() => {
    window.showEditor = true;
    window.render();
  });
  await page.waitForFunction(() => window.calls.length === 1);
  await page.evaluate(() => window.calls[0].resolve({ item: null }));
  const button = (name) => page.getByRole('button', { name, exact: true });
  const input = page.getByRole('textbox', { name: 'Your answer', exact: true });
  await page.setViewportSize({ width: 320, height: 640 });
  await button('Questions').press('Enter');
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'For me', exact: true }).press('Space');
  await sheet.getByRole('img', { name: 'Waiting for you' }).first().waitFor();
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'detached' });
  assert.equal(await button('Questions').evaluate((node) => document.activeElement === node), true);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByText('1 of 1', { exact: true }).waitFor();
  await button('Find a question').press('Enter');
  const search = page.getByRole('searchbox');
  await search.fill('Prompt b');
  assert.equal(await page.locator('aside [title="Prompt b"]').count(), 0);
  await search.fill('Prompt c');
  await page.locator('aside [title="Prompt c"]').waitFor();
  await search.press('Escape');
  await input.fill('My local response');
  await page.waitForFunction(() => window.calls.length === 2);
  await page.evaluate(() => {
    const { state } = window.provider;
    state.questions = state.questions.map((q) =>
      q.id === 'c' ? { ...q, coverage: { expected: [], clarification: [] } } : q,
    );
    state.readGeneration += 1;
    window.render();
  });
  await page.getByText(/outside this filter/).waitFor();
  await button('Show all questions').press('Enter');
  await button('Previous').press('Enter');
  await page.evaluate(() => window.calls[1].reject({ status: 409 }));
  await button('Discard local changes and reload draft').waitFor();
  await button('For me').press('Space');
  await button('All questions').press('Space');
  await button('Previous').press('Enter');
  assert.deepEqual(await page.evaluate(() => window.messages), [
    'Wait for saving or uploading to finish.',
    'Discard your unsaved changes and leave?',
  ]);
  assert.equal(await input.inputValue(), 'My local response');
  await page.evaluate(() => {
    window.showEditor = false;
    window.render();
  });
  await input.waitFor({ state: 'detached' });
  await page.evaluate(() => {
    window.provider.state.readGeneration += 1;
    window.showEditor = true;
    window.render();
  });
  await page.waitForFunction(() => window.calls.length === 3);
  await page.evaluate(() =>
    window.calls[2].resolve({
      item: {
        version: 1,
        baseAnswerRevision: 0,
        content: { ...window.calls[1].data.content, text: 'Other device' },
      },
    }),
  );
  await button('Discard local changes and reload draft').waitFor();
  assert.equal(await input.inputValue(), 'My local response');
  assert.equal(page.url(), `${url}?tab=interview&questionId=c`);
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
