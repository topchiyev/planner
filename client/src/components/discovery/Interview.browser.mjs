// Run from client: node --test src/components/discovery/Interview.browser.mjs
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
// The browser harness uses the client's existing test runner and Vite's locked bundler.
// eslint-disable-next-line import/no-extraneous-dependencies
import { chromium, expect } from '@playwright/test';
// eslint-disable-next-line import/no-extraneous-dependencies
import { build } from 'esbuild';
import { compile } from 'sass-embedded';

const dir = fileURLToPath(new URL('.', import.meta.url));
const drafts = new Map();
const requests = [];
let browser;
let js;
const theme = compile(`${dir}../../_appearance.scss`).css;

// Use the full page for transport tests, or the isolated interview for control tests.
before(async () => {
  const result = await build({
    write: false,
    bundle: true,
    define: { 'process.env.NODE_ENV': '"development"' },
    stdin: {
      resolveDir: dir,
      loader: 'jsx',
      contents: `
        import React from 'react';
        import { createRoot } from 'react-dom/client';
        import Interview from './Interview';
        import DiscoveryPage from './DiscoveryPage';
        import strings from './interviewStrings';
        import i18n from 'i18next';
        import { initReactI18next } from 'react-i18next';
        i18n.use(initReactI18next).init({ lng: 'en', resources: { en: { translation: { discovery: strings } } } });
        const root = createRoot(document.querySelector('main'));
        window.render = () => root.render(window.fullPage ? <DiscoveryPage /> : <Interview />);
        window.render();`,
    },
    plugins: [
      {
        name: 'interview-fixture',
        setup(builder) {
          builder.onResolve(
            {
              filter:
                /^(react-redux|react-router|\.\.\/\.\.\/(selectors|api\/socket)|\.\/useDiscovery)$/,
            },
            ({ path }) => ({ path, namespace: 'stub' }),
          );
          builder.onResolve(
            {
              filter:
                /^(\.\.\/\.\.\/(api\/http|constants\/Config)|\.\/(Questions|Knowledge|DiscoveryList|Overview))$/,
            },
            ({ path }) => ({ path, namespace: 'empty' }),
          );
          builder.onLoad({ filter: /.*/, namespace: 'empty' }, () => ({
            contents: 'export default {};',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'stub' }, ({ path }) => ({
            resolveDir: dir,
            contents: {
              'react-redux': 'export const useSelector = fn => fn(), useDispatch = () => () => {};',
              'react-router':
                'export const Link = () => null, useLocation = () => window.location;',
              '../../selectors': `export default {
                selectCurrentUserId: () => window.account,
                selectAccessToken: () => window.account,
                selectPath: () => ({ discoveryId: 'd' }),
                selectDiscoveryIndex: () => ({}),
                selectIsSocketDisconnected: () => window.offline,
              };`,
              '../../api/socket': `export default {
                on() {}, off() {}, isConnected: () => !window.offline,
                get: path => path === '/discoveries/d'
                  ? window.authorize() : window.provider.request('get', path),
                put: (path, data) => window.provider.request('put', path, data),
              };`,
              './useDiscovery': `
                import { useDiscovery as useContext } from './useDiscovery.jsx';
                export { DiscoveryProvider } from './useDiscovery.jsx';
                export const useDiscovery = () => useContext() || window.provider;`,
            }[path],
          }));
          builder.onLoad({ filter: /\.scss$/ }, ({ path }) => ({
            loader: 'local-css',
            contents: compile(path).css,
          }));
        },
      },
    ],
    outdir: 'memory',
  });
  js = result.outputFiles;
  browser = await chromium.launch();
});
after(async () => browser?.close());
beforeEach(() => {
  drafts.clear();
  requests.length = 0;
});

const device = async (id, member = true, fullPage = false) => {
  const page = await browser.newPage({ viewport: { width: 375, height: 720 } });
  await page.route('**/*', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<main></main>' }),
  );
  await page.goto(`http://localhost/?tab=interview&questionId=${id}`);
  await page.exposeFunction('request', async (method, path, body) => {
    requests.push({ method, path, body });
    const item = drafts.get(path) || null;
    if (method === 'get') return { item };
    if (body.version !== (item?.version || 0)) throw new Error('conflict');
    const next = { ...body, version: body.version + 1 };
    drafts.set(path, next);
    return { item: next };
  });
  const options = { isMember: member, connected: fullPage };
  await page.evaluate(({ isMember, connected }) => {
    window.account = 'me';
    window.fullPage = connected;
    window.authorize = async () => window.provider.state;
    const question = { topicId: 't', type: 'text', state: 'open', promptVersion: 1 };
    window.calls = [];
    window.provider = {
      request: window.request,
      pendingDrafts: new Map(),
      state: {
        item: { id: 'd', status: 'active', isMember, isManager: !isMember },
        members: [
          { id: 'me', name: 'Ada' },
          { id: 'other', name: 'Bea' },
        ],
        topics: [{ id: 't', title: 'Registration', introduction: 'New policy' }],
        questions: [
          { ...question, id: 'hidden', state: 'draft', prompt: 'Hidden' },
          { ...question, id: 'old', position: 1, state: 'obsolete', prompt: 'Old rule' },
          { ...question, id: 'later', position: 2, type: 'yesNo', prompt: 'Allow exceptions?' },
          { ...question, id: 'first', parentId: 'old', prompt: 'When?' },
          {
            ...question,
            id: 'many',
            position: 3,
            type: 'multiple',
            options: ['A', 'B'],
            prompt: 'Which?',
          },
          {
            ...question,
            id: 'one',
            position: 4,
            type: 'single',
            options: ['X', 'Y'],
            prompt: 'Pick one',
          },
        ],
        answers: [
          {
            id: 'a',
            promptVersion: 1,
            userId: 'other',
            questionId: 'first',
            text: 'Friday',
            fileIds: ['f'],
            createdAt: 123,
          },
        ],
        sources: [{ id: 'f', name: 'policy.txt' }],
        comments: [
          { id: 'c', answerId: 'a', userId: 'other', text: 'Check policy', createdAt: 123 },
        ],
      },
      run: async (...args) => {
        window.calls.push(args);
      },
      download: async (...args) => {
        window.calls.push(args);
      },
      upload: async (file, questionId) => {
        window.calls.push(['upload', file.name, questionId]);
        return { id: 'stage', name: file.name };
      },
    };
  }, options);
  await page.addStyleTag({ content: theme });
  await page.addStyleTag({ content: js.find((file) => file.path.endsWith('.css')).text });
  await page.addScriptTag({ content: js.find((file) => file.path.endsWith('.js')).text });
  await expect(page.locator('h2')).toBeVisible();
  return page;
};

const button = (page, name) => page.getByRole('button', { name, exact: true });
const saved = (page) => expect(page.getByText('Private draft saved')).toBeVisible();
const answer = (page) => page.getByRole('textbox', { name: 'Your answer' });
const calls = (page) => page.evaluate(() => window.calls);
const connect = async (page, online) => {
  await page.evaluate((value) => {
    window.offline = !value;
    window.render();
  }, online);
  if (!online) await expect(page.locator('h2')).toHaveCount(0);
};

test('debounced changes resume on the selected question only after fresh authorization', async () => {
  const page = await device('later', true, true);
  await button(page, 'Previous').click();
  await answer(page).fill('Before disconnect');
  await connect(page, false);
  const count = requests.length;
  await page.evaluate(() => {
    window.authorize = () =>
      new Promise((resolve) => {
        window.allow = () => resolve(window.provider.state);
      });
  });
  await connect(page, true);
  await page.waitForFunction(() => !!window.allow);
  await expect(page.locator('textarea')).toHaveCount(0);
  assert.equal(requests.length, count);
  await page.evaluate(() => window.allow());
  await expect(answer(page)).toHaveValue('Before disconnect');
  await saved(page);
  assert.deepEqual(
    requests.slice(count).map(({ method, path }) => [method, path]),
    [
      ['get', '/discoveries/d/drafts/first'],
      ['put', '/discoveries/d/drafts/first'],
    ],
  );
});

test('lost acknowledgement reconciles the sent snapshot without losing newer typing', async () => {
  const page = await device('first', true, true);
  await page.evaluate(() => {
    window.provider.request = async (...args) => {
      const result = await window.request(...args);
      if (args[0] === 'put' && args[2].version === 0) {
        await new Promise((resolve) => {
          window.late = resolve;
        });
      }
      return result;
    };
  });
  await answer(page).fill('Sent');
  await page.waitForFunction(() => !!window.late);
  await answer(page).fill('Latest');
  await connect(page, false);
  await connect(page, true);
  await expect(answer(page)).toHaveValue('Latest');
  await page.evaluate(() => window.late());
  await saved(page);
  assert.deepEqual(
    requests
      .filter(({ method }) => method === 'put')
      .map(({ body }) => [body.version, body.content.text]),
    [
      [0, 'Sent'],
      [1, 'Latest'],
    ],
  );
});

test('another browser wins the version race; transient read failure and retry keep local edits', async () => {
  const page = await device('first', true, true);
  await answer(page).fill('Local');
  await connect(page, false);
  drafts.set('/discoveries/d/drafts/first', {
    version: 1,
    baseAnswerRevision: 0,
    content: { promptVersion: 1, text: 'Remote' },
  });
  await page.evaluate(() => {
    window.provider.request = async () => {
      window.provider.request = window.request;
      throw new Error('Temporary failure');
    };
  });
  await connect(page, true);
  await button(page, 'Retry').click();
  await expect(answer(page)).toHaveValue('Local');
  await expect(page.getByRole('alert')).toContainText('changed elsewhere');
  await expect(button(page, 'Submit answer')).toBeDisabled();
  await button(page, 'Discard local changes and reload draft').click();
  await expect(answer(page)).toHaveValue('Remote');
  assert.ok(requests.every(({ method }) => method === 'get'));
});

test('independent MCP submission does not silently rebase a recovered browser draft', async () => {
  const page = await device('first', true, true);
  await answer(page).fill('Local');
  await connect(page, false);
  await page.evaluate(() => {
    window.provider.state.answers.push({
      id: 'mcp',
      userId: 'me',
      questionId: 'first',
      promptVersion: 1,
      revision: 6,
      text: 'Independent',
    });
  });
  await connect(page, true);
  await saved(page);
  assert.equal(requests.at(-1).body.baseAnswerRevision, 0);
  await expect(answer(page)).toHaveValue('Local');
  await expect(button(page, 'Submit revision')).toBeDisabled();
  await button(page, 'Keep my draft').click();
  await saved(page);
  assert.equal(requests.at(-1).body.baseAnswerRevision, 6);
});

test('a failed PUT can be retried after reconnect but a replaced prompt requires review', async () => {
  const page = await device('first', true, true);
  await page.evaluate(() => {
    window.provider.request = async (...args) => {
      if (args[0] === 'put') {
        window.provider.request = window.request;
        throw new Error('Offline');
      }
      return window.request(...args);
    };
  });
  await answer(page).fill('Original wording');
  await expect(page.getByRole('alert')).toContainText('Could not save');
  await connect(page, false);
  await page.evaluate(() => {
    window.provider.state.questions.find(({ id }) => id === 'first').promptVersion = 2;
  });
  await connect(page, true);
  await expect(answer(page)).toHaveValue('Original wording');
  await expect(answer(page)).toBeDisabled();
  await expect(button(page, 'Submit answer')).toBeDisabled();
  assert.ok(requests.every(({ method }) => method === 'get'));
  await button(page, 'Adapt draft to this question').click();
  await saved(page);
  assert.equal(requests.at(-1).body.content.promptVersion, 2);
});

test('a denied draft read evicts local content even if the workspace is still readable', async () => {
  const page = await device('first', true, true);
  await answer(page).fill('No longer authorized');
  await connect(page, false);
  await page.evaluate(() => {
    window.provider.request = async () => {
      window.provider.request = window.request;
      throw Object.assign(new Error('Denied'), { status: 403 });
    };
  });
  await connect(page, true);
  await button(page, 'Retry').click();
  await expect(answer(page)).toHaveValue('');
  assert.ok(requests.every(({ method }) => method === 'get'));
});

test('membership loss and account switches evict pending input', async () => {
  const page = await device('first', true, true);
  await answer(page).fill('Never restore');
  await connect(page, false);
  await page.evaluate(() => {
    window.provider.state.item.isMember = false;
  });
  await connect(page, true);
  await expect(page.getByText('Only members', { exact: false })).toBeVisible();
  await expect(page.locator('textarea')).toHaveCount(0);
  await connect(page, false);
  await page.evaluate(() => {
    window.provider.state.item.isMember = true;
  });
  await connect(page, true);
  await expect(answer(page)).toHaveValue('');
  await answer(page).fill('Account private');
  await connect(page, false);
  await page.evaluate(() => {
    window.account = 'new-user';
  });
  await connect(page, true);
  await expect(answer(page)).toHaveValue('');
  assert.ok(requests.every(({ method }) => method === 'get'));
});

// Keyboard-only movement between controls (no focus injection).
const tabTo = async (page, control, remaining = 30) => {
  assert.ok(remaining, 'control unreachable by keyboard');
  await page.keyboard.press('Tab');
  if (!(await control.evaluate((node) => node === document.activeElement))) {
    await tabTo(page, control, remaining - 1);
  }
};

test('keyboard draft resume, skip, out-of-order submission and conflicting version', async () => {
  const first = await device('first');
  await expect(first.getByText('Retired: Old rule')).toBeVisible();
  await expect(first.locator('option')).toHaveCount(4);
  await expect(first.getByText('Friday')).toBeVisible();
  await tabTo(first, answer(first));
  await first.keyboard.type('Monday');
  await saved(first);
  await tabTo(first, button(first, 'Skip to next unanswered'));
  await first.keyboard.press('Enter');
  await expect(first.locator('h2')).toHaveText('Allow exceptions?');
  await expect(first.locator('h2')).toBeFocused();
  assert.deepEqual(await calls(first), []);
  const second = await device('first');
  await expect(answer(second)).toHaveValue('Monday');
  await tabTo(second, button(second, 'Next'));
  await second.keyboard.press('Enter');
  await tabTo(second, second.getByRole('radio', { name: 'Yes' }));
  await second.keyboard.press('Space');
  await saved(second);
  await tabTo(second, button(second, 'Submit answer'));
  await second.keyboard.press('Enter');
  await expect(second.getByText('Answer submitted')).toBeVisible();
  assert.deepEqual((await calls(second))[0], [
    'answer',
    {
      questionId: 'later',
      promptVersion: 1,
      choices: ['yes'],
      draftVersion: 1,
      text: '',
      explanation: '',
      alternative: '',
      fileIds: [],
    },
  ]);
  await first.getByLabel('Write an alternative instead').fill('Not sure');
  await expect(first.getByRole('alert')).toContainText('changed elsewhere');
  await expect(button(first, 'Submit answer')).toBeDisabled();
  await expect(first.getByLabel('Write an alternative instead')).toHaveValue('Not sure');
  await button(first, 'Discard local changes and reload draft').click();
  await expect(first.getByRole('radio', { name: 'Yes' })).toBeChecked();
  await button(first, 'Previous').click();
  await expect(answer(first)).toHaveValue('Monday');
  assert.equal(await first.evaluate(() => document.documentElement.scrollWidth), 375);
});

test('edits during a save are serialized against the acknowledged draft version', async () => {
  const page = await device('first');
  await expect(answer(page)).toBeVisible();
  await page.evaluate(() => {
    const { request } = window.provider;
    window.provider.request = async (...args) => {
      const result = await request(...args);
      if (args[0] === 'put' && args[2].version === 0) {
        await new Promise((resolve) => {
          window.acknowledge = resolve;
        });
      }
      return result;
    };
    window.render();
  });
  await answer(page).fill('Morning');
  await page.waitForFunction(() => !!window.acknowledge);
  await answer(page).fill('Afternoon');
  await expect(button(page, 'Next')).toBeDisabled();
  await page.evaluate(() => window.acknowledge());
  await saved(page);
  assert.deepEqual(
    requests
      .filter(({ method }) => method === 'put')
      .map(({ body }) => [body.version, body.content.text]),
    [
      [0, 'Morning'],
      [1, 'Afternoon'],
    ],
  );
});

test('choices, alternative, explanation and staged file', async () => {
  const page = await device('many');
  await page.getByLabel('A', { exact: true }).check();
  await page.getByLabel('B', { exact: true }).check();
  await saved(page);
  assert.deepEqual(requests.at(-1).body.content.choices, ['A', 'B']);
  await page.getByLabel('Write an alternative instead').fill('Unsure');
  await page.getByLabel('Explanation (optional)').fill('Pending review');
  await page
    .getByLabel('Attach a file')
    .setInputFiles({ name: 'memo.txt', mimeType: 'text/plain', buffer: Buffer.from('memo') });
  await expect(button(page, 'memo.txt')).toBeVisible();
  await saved(page);
  assert.deepEqual((await calls(page))[0], ['upload', 'memo.txt', 'many']);
  assert.deepEqual(requests.at(-1).body.content, {
    questionId: 'many',
    promptVersion: 1,
    choices: [],
    alternative: 'Unsure',
    fileIds: ['stage'],
    text: '',
    explanation: 'Pending review',
  });
  await button(page, 'Next').click();
  await page.getByLabel('X', { exact: true }).check();
  await page.getByLabel('Y', { exact: true }).check();
  await saved(page);
  assert.deepEqual(requests.at(-1).body.content.choices, ['Y']);
});

test('discussion, file route, member removal, manager moderation and no private reads', async () => {
  const page = await device('first');
  await answer(page).fill('Private note');
  await saved(page);
  await button(page, 'policy.txt').click();
  await expect(button(page, 'Edit comment')).toHaveCount(0);
  await expect(button(page, 'Remove comment')).toHaveCount(0);
  await page.getByLabel('Comment on this answer').fill('Please clarify');
  await page.getByText('Mention members').click();
  await page.getByLabel('Bea').check();
  await button(page, 'Post comment').click();
  assert.deepEqual(await calls(page), [
    ['/discoveries/d/files/f', 'policy.txt'],
    ['comment', { answerId: 'a', text: 'Please clarify', mentionUserIds: ['other'] }],
  ]);
  await page.evaluate(() => {
    window.provider.state.item.isMember = false;
    window.render();
  });
  await expect(page.locator('textarea')).toHaveCount(0);
  const count = requests.length;
  const manager = await device('first', false);
  await expect(manager.getByText('Friday')).toBeVisible();
  await expect(button(manager, 'Edit comment')).toHaveCount(0);
  await button(manager, 'Remove comment').click();
  await button(manager, 'Remove comment').click();
  assert.deepEqual(await calls(manager), [['removeComment', { commentId: 'c' }]]);
  assert.equal(requests.length, count);
});

test('author can revise, but cannot submit against a replaced prompt', async () => {
  const page = await device('later');
  await page.evaluate(() => {
    window.provider.state.answers.push({
      id: 'my-answer',
      userId: 'me',
      questionId: 'first',
      text: 'Saturday',
      promptVersion: 1,
      revision: 3,
      createdAt: 123,
    });
    window.provider.state.comments[0].userId = 'me';
    window.render();
  });
  await button(page, 'Previous').click();
  await expect(answer(page)).toHaveValue('Saturday');
  await answer(page).fill('Sunday');
  await saved(page);
  await button(page, 'Submit revision').click();
  await expect(page.getByText('Answer submitted')).toBeVisible();
  assert.equal((await calls(page))[0][1].text, 'Sunday');
  await button(page, 'Edit comment').click();
  await page.getByLabel('Edit comment').fill('Updated');
  await button(page, 'Save comment').click();
  assert.deepEqual((await calls(page))[1], [
    'comment',
    { id: 'c', answerId: 'a', text: 'Updated', mentionUserIds: [] },
  ]);
  await page.evaluate(() => {
    const { state } = window.provider;
    state.questions = state.questions.map((q) =>
      q.id === 'first' ? { ...q, promptVersion: 2, prompt: 'What time?' } : q,
    );
    window.render();
  });
  await expect(button(page, 'Submit answer')).toBeDisabled();
  await expect(answer(page)).toHaveValue('Sunday');
  await button(page, 'Adapt draft to this question').click();
  await saved(page);
  assert.equal(requests.at(-1).body.content.promptVersion, 2);
});
