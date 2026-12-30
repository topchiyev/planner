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

import serveAvatars from './avatarFixture.mjs';

const dir = fileURLToPath(new URL('.', import.meta.url));
const drafts = new Map();
const requests = [];
let browser;
let js;
const theme = compile(`${dir}../../_appearance.scss`).css;

// Transport cases mount the real DiscoveryProvider in an account-keyed session.
// The fixture supplies the shell's navigation and guard contracts without a router.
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
        import ResponseCoverage from './ResponseCoverage';
        import { DiscoveryProvider, useDiscovery } from './useDiscovery';
        import { buildTree, isLive } from './tree';
        function Fixture() {
          const { state, pendingDrafts } = useDiscovery();
          const [id, setId] = React.useState(() =>
            Array.from(pendingDrafts.values()).find(entry => entry.draft)?.draft.content.questionId ||
            new URLSearchParams(location.search).get('questionId'));
          const {sections, byId} = buildTree(state.topics,state.questions);
          const queue = sections.flatMap(section => section.rows.map(({q}) => q)).filter(isLive);
          const selected = byId.get(id);
          const index = queue.indexOf(selected);
          const skip = [...queue.slice(index+1), ...queue.slice(0,index)].find(q =>
            q.state !== 'resolved' && !state.answers.some(a => a.userId === window.account &&
              a.questionId === q.id && a.promptVersion === q.promptVersion))?.id;
          const navigate = (tab, target) => {
            const guards = [...window.guards.values()];
            if (guards.some(g => g.busy)) return;
            if (guards.some(g => g.dirty)) {
              if (!confirm('Discard?')) return;
              guards.forEach(g => g.onDiscard?.());
            }
            setId(target);
          };
          const heading = React.useRef();
          React.useLayoutEffect(() => heading.current.focus(), [id]);
          return <>
            <button disabled={!index} onClick={() => navigate('interview',queue[index-1].id)}>Previous</button>
            <select value={id} onChange={e => navigate('interview',e.target.value)}>
              {queue.map(q => <option key={q.id} value={q.id}>{q.prompt}</option>)}
            </select>
            <button disabled={!queue[index+1]} onClick={() => navigate('interview',queue[index+1].id)}>Next</button>
            {selected.parentId && <p>Retired: {byId.get(selected.parentId).prompt}</p>}
            <h2 tabIndex={-1} ref={heading}>{selected.prompt}</h2>
            {window.snapshot
              ? <ResponseCoverage question={window.snapshot.question} snapshot={window.snapshot} />
              : <Interview workspace={{selected, skip, navigate}} />}
          </>;
        }
        function Session() {
          const [pendingDrafts] = React.useState(() => new Map());
          return window.offline ? null : <DiscoveryProvider id="d" pendingDrafts={pendingDrafts}><Fixture /></DiscoveryProvider>;
        }
        window.guards = new Map();
        import strings from '../../locales/en-US/discovery';
        import i18n from 'i18next';
        import { initReactI18next } from 'react-i18next';
        i18n.use(initReactI18next).init({ lng: 'en', resources: { en: { translation: { discovery: strings } } } });
        const root = createRoot(document.querySelector('main'));
        window.render = () => root.render(window.fullPage ? <Session key={window.account} /> : <Fixture />);
        window.render();`,
    },
    plugins: [
      {
        name: 'interview-fixture',
        setup(builder) {
          builder.onResolve(
            {
              filter:
                /^(react-redux|\.\.\/\.\.\/(selectors|api\/socket)|\.\/(useDiscovery|useLeaveGuard))$/,
            },
            ({ path }) => ({ path, namespace: 'stub' }),
          );
          builder.onResolve(
            {
              filter: /^(\.\.\/\.\.\/(api\/http|constants\/Config))$/,
            },
            ({ path }) => ({ path, namespace: 'empty' }),
          );
          builder.onLoad({ filter: /.*/, namespace: 'empty' }, () => ({
            contents: 'export default {};',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'stub' }, ({ path }) => ({
            resolveDir: dir,
            contents: {
              'react-redux': 'export const useSelector = fn => fn();',
              '../../selectors': `export default {
                selectCurrentUserId: () => window.account,
                selectAccessToken: () => window.account,
              };`,
              '../../api/socket': `export default {
                on() {}, off() {}, isConnected: () => !window.offline,
                get: path => path === '/discoveries/d'
                  ? window.authorize() : window.provider.request('get', path),
                put: (path, data) => window.provider.request('put', path, data),
              };`,
              './useLeaveGuard': `
                import {useLayoutEffect, useId} from 'react';
                export default function useLeaveGuard(options) {
                  const id = useId();
                  useLayoutEffect(() => {
                    window.guards.set(id,options);
                    return () => { window.guards.delete(id); };
                  });
                }`,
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
    route.fulfill({ contentType: 'text/html', body: '<main id="app"></main>' }),
  );
  await page.goto(`http://localhost/?tab=interview&questionId=${id}`);
  await page.exposeFunction('request', async (method, path, body) => {
    requests.push({ method, path, body });
    const item = drafts.get(path) || null;
    if (method === 'get') return { item };
    if (method === 'consume') {
      drafts.delete(path);
      return null;
    }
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
    const question = {
      topicId: 't',
      type: 'text',
      state: 'open',
      promptVersion: 1,
    };
    window.calls = [];
    window.provider = {
      request: window.request,
      pendingDrafts: new Map(),
      state: {
        item: {
          id: 'd',
          title: 'Athletics',
          revision: 15,
          status: 'active',
          isMember,
          isManager: !isMember,
        },
        members: [
          { id: 'me', name: 'Ada' },
          { id: 'other', name: 'Bea' },
        ],
        topics: [{ id: 't', title: 'Registration', introduction: 'New policy' }],
        questions: [
          { ...question, id: 'hidden', state: 'draft', prompt: 'Hidden' },
          {
            ...question,
            id: 'old',
            position: 1,
            state: 'obsolete',
            prompt: 'Old rule',
          },
          {
            ...question,
            id: 'later',
            position: 2,
            type: 'yesNo',
            prompt: 'Allow exceptions?',
          },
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
          {
            id: 'c',
            answerId: 'a',
            userId: 'other',
            text: 'Check policy',
            createdAt: 123,
          },
        ],
      },
      run: async (...args) => {
        window.calls.push(args);
        if (args[0] === 'answer') {
          const { questionId, ...data } = args[1];
          const { answers } = window.provider.state;
          const previous = answers.find(
            (a) => a.userId === window.account && a.questionId === questionId,
          );
          const result = {
            ...data,
            id: 'mine',
            questionId,
            userId: window.account,
            revision: 16,
          };
          if (previous) Object.assign(previous, result);
          else answers.push(result);
          await window.request('consume', `/discoveries/d/drafts/${questionId}`);
          window.render();
        }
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
  await page.addStyleTag({
    content: js.find((file) => file.path.endsWith('.css')).text,
  });
  await page.addScriptTag({
    content: js.find((file) => file.path.endsWith('.js')).text,
  });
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

test('an expired Sails session drops private edits without a numeric status', async () => {
  const page = await device('first', true, true);
  await answer(page).fill('Private response');
  await page.evaluate(() => {
    window.provider.request = async () => {
      throw Object.assign(new Error('expired'), { code: 'E_UNAUTHORIZED' });
    };
  });
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.locator('textarea')).toHaveCount(0);
  await page.evaluate(() => {
    window.provider.request = window.request;
  });
  await connect(page, false);
  await connect(page, true);
  await expect(answer(page)).toHaveValue('');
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
  await expect(button(page, 'Share answer')).toBeDisabled();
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
  await expect(button(page, 'Share revision')).toBeDisabled();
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
  const second = await device('first');
  await expect(answer(second)).toHaveValue('');
  await second.close();
  await connect(page, false);
  await page.evaluate(() => {
    window.provider.state.questions.find(({ id }) => id === 'first').promptVersion = 2;
  });
  await connect(page, true);
  await expect(answer(page)).toHaveValue('Original wording');
  await expect(answer(page)).toBeDisabled();
  await expect(button(page, 'Share answer')).toBeDisabled();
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

test('discussion shows the first three distinct named accounts without changing disclosure', async () => {
  const page = await device('first');
  await serveAvatars(page);
  await page.evaluate(() => {
    const { members, answers } = window.provider.state;
    members[1].avatarUrl = '/avatars/other';
    members.push(
      { id: 'twin', name: 'Bea', avatarUrl: '/avatars/twin' },
      { id: 'unknown', name: null, eligible: false },
      { id: 'last', name: 'Last Person' },
    );
    ['removed', 'other', 'unknown', 'twin', 'me', 'last'].forEach((userId, index) => {
      answers.push({ ...answers[0], id: `extra-${index}`, userId, fileIds: [] });
    });
    window.render();
  });
  const summary = page.locator('summary').filter({ hasText: '7 answers' });
  const slots = summary.locator('span[aria-hidden="true"] > span[aria-hidden="true"]');
  await expect(slots).toHaveCount(3);
  await expect(slots.first()).toBeHidden();
  await page.setViewportSize({ width: 900, height: 800 });
  await expect(slots.first()).toHaveCSS('width', '24px');
  await expect(slots.first()).toHaveCSS('height', '24px');
  await expect(slots.first().locator('img')).toHaveAttribute('src', '/avatars/other');
  await expect(slots.nth(1).locator('img')).toHaveAttribute('src', '/avatars/twin');
  await expect(slots.last()).toHaveText('Ad');
  await tabTo(page, summary);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Check policy')).toBeVisible();
  await page.keyboard.press('Space');
  await expect(page.getByText('Check policy')).toBeHidden();
  await expect(summary).toBeFocused();
  await page.evaluate(() => {
    window.provider.state.members.splice(1, 1);
    window.render();
  });
  await expect(slots.first().locator('img')).toHaveAttribute('src', '/avatars/twin');
  await expect(slots.last()).toHaveText('LP');
});

test('text-only comment edits retain inactive mentions but only active members can be added', async () => {
  const page = await device('first');
  await page.evaluate(() => {
    const { members, comments } = window.provider.state;
    members[1].eligible = false;
    members.push({ id: 'hidden', name: 'Inactive', eligible: false });
    Object.assign(comments[0], { userId: 'me', mentionUserIds: ['other'] });
    window.render();
  });
  await page.getByText('1 answer · 1 reply').click();
  await button(page, 'Edit comment').click();
  const mention = page.getByRole('checkbox', { name: 'Bea' });
  await expect(mention).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Inactive' })).toHaveCount(0);
  await page.getByLabel('Edit comment').fill('Corrected');
  await button(page, 'Save comment').click();
  await button(page, 'Edit comment').click();
  await mention.uncheck();
  await expect(mention).toBeDisabled();
  await button(page, 'Save comment').click();
  assert.deepEqual(await calls(page), [
    ['comment', { id: 'c', answerId: 'a', text: 'Corrected', mentionUserIds: ['other'] }],
    ['comment', { id: 'c', answerId: 'a', text: 'Check policy', mentionUserIds: [] }],
  ]);
});

test('readers inspect partial coverage and a separate clarification without accessing drafts', async () => {
  const page = await device('first', false);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.evaluate(() => {
    const { questions, members } = window.provider.state;
    window.provider.state.members = [...members, { id: 'guest', name: 'Sam'.repeat(40) }];
    const bea = {
      userId: 'other',
      answered: true,
      available: true,
      pending: false,
    };
    Object.assign(
      questions.find((q) => q.id === 'first'),
      {
        state: 'clarification',
        reason: 'Which time zone?',
        effectiveRespondents: { mode: 'selected', userIds: ['other', 'guest'] },
        coverage: {
          expected: [
            bea,
            {
              userId: 'guest',
              answered: false,
              available: true,
              pending: true,
            },
          ],
          clarification: [{ ...bea, answered: false, pending: true }],
        },
      },
    );
    window.render();
  });
  const primary = page.locator('summary').filter({ hasText: '1 of 2 answered' });
  await expect(primary).toContainText('Asked to answer: Bea');
  await tabTo(page, primary);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Bea · Answered', { exact: true })).toBeVisible();
  await expect(page.getByText('Waiting for an answer', { exact: false })).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await expect(page.getByText('Bea · Waiting for clarification')).toBeVisible();
  await expect(page.getByText('Which time zone?')).toBeVisible();
  await expect(answer(page)).toHaveCount(0);
  await expect(page.getByText(/can volunteer/)).toHaveCount(0);
  assert.equal(requests.length, 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
});

test('volunteering remains possible; only requested answers satisfy coverage', async () => {
  const page = await device('first');
  await expect(page.getByText('Everyone is invited')).toBeVisible();
  await page.evaluate(() => {
    const question = window.provider.state.questions.find((q) => q.id === 'first');
    question.state = 'answered';
    question.effectiveRespondents = { mode: 'selected', userIds: ['gone'] };
    question.coverage = {
      expected: [{ userId: 'gone', answered: false, available: false, pending: false }],
    };
    window.render();
  });
  const summary = page.locator('summary').filter({ hasText: 'Asked to answer' });
  await expect(summary).toContainText('0 of 1 answered');
  await expect(summary).toContainText('Unavailable');
  await summary.click();
  await expect(
    page.getByText('Former or unavailable member · No answer · Unavailable'),
  ).toBeVisible();
  await expect(page.getByText(/Waiting for an answer/)).toHaveCount(0);
  await expect(page.getByText(/can volunteer/)).toBeVisible();
  await expect(answer(page)).toBeEditable();
  await page.evaluate(() => {
    const question = window.provider.state.questions.find((q) => q.id === 'first');
    question.effectiveRespondents.userIds = ['other'];
    const bea = {
      userId: 'other',
      answered: true,
      available: true,
      pending: false,
    };
    question.coverage = {
      expected: [bea],
      clarification: [{ ...bea, answered: false, pending: true }],
    };
    question.state = 'clarification';
    window.render();
  });
  await expect(summary).toContainText('1 of 1 answered');
  await expect(summary).not.toContainText('Unavailable');
  await expect(page.locator('summary').filter({ hasText: 'Asked to clarify: Bea' })).toContainText(
    '0 of 1 clarified',
  );
  await expect(page.getByText('Needs clarification', { exact: true })).toBeVisible();
  await page.evaluate(() => {
    const question = window.provider.state.questions.find((q) => q.id === 'first');
    Object.assign(question.coverage.clarification[0], { answered: true, pending: false });
    window.render();
  });
  await expect(page.getByText('Clarifications received · Awaiting review')).toBeVisible();
  await expect(page.getByText('Needs clarification', { exact: true })).toHaveCount(0);
});

test('snapshot coverage uses captured names and never prompts for live work', async () => {
  const page = await device('first', false);
  await page.evaluate(() => {
    window.snapshot = {
      members: [{ id: 'other', name: 'Earlier name' }],
      question: {
        id: 'first',
        state: 'open',
        coverage: { expected: [{ userId: 'other', answered: false, pending: true }] },
      },
    };
    window.render();
  });
  await page.locator('summary').filter({ hasText: 'Earlier name' }).click();
  await expect(page.getByText('Earlier name · No answer')).toBeVisible();
  await expect(page.getByText(/Bea|Waiting for|can volunteer/)).toHaveCount(0);
});

test('keyboard draft resume, skip, out-of-order submission and conflicting version', async () => {
  const first = await device('first');
  await expect(first.getByText('Retired: Old rule')).toBeVisible();
  await expect(first.locator('option')).toHaveCount(4);
  await first.getByText('1 answer · 1 reply').click();
  await expect(first.getByText('Friday')).toBeVisible();
  await tabTo(first, answer(first));
  await first.keyboard.type('Monday');
  await saved(first);
  await tabTo(first, button(first, 'Skip'));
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
  await first.getByRole('radio', { name: 'Other' }).check();
  await first.getByLabel('Write an alternative instead').fill('Not sure');
  await expect(first.getByRole('alert')).toContainText('changed elsewhere');
  await expect(button(first, 'Share answer')).toBeDisabled();
  await expect(first.getByLabel('Write an alternative instead')).toHaveValue('Not sure');
  await button(first, 'Discard local changes and reload draft').click();
  await expect(first.getByRole('radio', { name: 'Yes' })).toBeChecked();
  await tabTo(second, button(second, 'Share answer'));
  await second.keyboard.press('Enter');
  await expect(second.getByText('Answer shared')).toBeVisible();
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
  await button(page, 'Next').click();
  await expect(page.locator('h2')).toHaveText('When?');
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
  await button(page, 'Write an alternative instead').click();
  await page.getByLabel('Write an alternative instead').fill('Unsure');
  await page.getByLabel('Explanation (optional)').fill('Pending review');
  await page.locator('input[type=file]').setInputFiles({
    name: 'memo.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('memo'),
  });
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
  page.once('dialog', (dialog) => dialog.accept());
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
  await page.getByText('1 answer · 1 reply').click();
  await button(page, 'policy.txt').click();
  await expect(button(page, 'Edit comment')).toHaveCount(0);
  await expect(button(page, 'Remove comment')).toHaveCount(0);
  await button(page, 'Comment on this answer').click();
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

test('resolved questions accept a response; a file and explanation alone cannot be shared', async () => {
  const page = await device('later');
  await page.evaluate(() => {
    window.provider.state.questions.find((q) => q.id === 'later').state = 'resolved';
    window.provider.upload = () =>
      new Promise((resolve) => {
        window.finishUpload = () => resolve({ id: 'staged', name: 'proposal.txt' });
      });
    window.render();
  });
  await expect(page.getByText('Resolved', { exact: true })).toBeVisible();
  await expect(
    page.getByText('Shared answers and files are visible to members and full project readers.'),
  ).toBeVisible();
  await page.getByLabel('Explanation (optional)').fill('Reason');
  await page.locator('input[type=file]').setInputFiles({
    name: 'proposal.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('test'),
  });
  await expect(page.getByText('Uploading privately…')).toBeVisible();
  await button(page, 'Next').click();
  await expect(page.locator('h2')).toHaveText('Allow exceptions?');
  await page.evaluate(() => window.finishUpload());
  await saved(page);
  await expect(button(page, 'Share answer')).toBeDisabled();
  await page.getByLabel('Other').check();
  await page.getByLabel('Write an alternative instead').fill('   ');
  await saved(page);
  await expect(button(page, 'Share answer')).toBeDisabled();
  await page.getByLabel('Write an alternative instead').fill('Invite only');
  await page.getByLabel('Yes').check();
  await saved(page);
  assert.deepEqual(requests.at(-1).body.content.choices, ['yes']);
  assert.equal(requests.at(-1).body.content.alternative, '');
  await page.getByLabel('Other').check();
  await expect(page.getByLabel('Write an alternative instead')).toHaveValue('Invite only');
  await button(page, 'Return to suggested format').click();
  await expect(page.getByLabel('Yes')).toBeChecked();
  await page.getByLabel('Other').check();
  await saved(page);
  await button(page, 'Share answer').click();
  await expect(page.getByText('Answer shared')).toBeVisible();
  await expect(page.locator('h2')).toHaveText('Allow exceptions?');
  const [, data] = (await calls(page))[0];
  assert.deepEqual(data, {
    questionId: 'later',
    promptVersion: 1,
    choices: [],
    text: '',
    alternative: 'Invite only',
    explanation: 'Reason',
    fileIds: ['staged'],
    draftVersion: data.draftVersion,
  });
  await button(page, 'Revise your answer').click();
  await expect(page.getByLabel('Other')).toBeChecked();
  await expect(button(page, 'Return to suggested format')).toHaveCount(0);
  await expect(button(page, 'Share revision')).toBeDisabled();
  await button(page, 'Next unanswered').click();
  await expect(page.locator('h2')).toHaveText('Which?');
});

test('only the active text resumes on another device; discard and wording changes clear inactive input', async () => {
  const page = await device('first');
  await answer(page).fill('Morning');
  await button(page, 'Write an alternative instead').click();
  await page.getByLabel('Write an alternative instead').fill('Evening');
  await saved(page);
  const remote = await device('first');
  await expect(remote.getByLabel('Write an alternative instead')).toHaveValue('Evening');
  await button(remote, 'Return to suggested format').click();
  await expect(answer(remote)).toHaveValue('');
  await remote.close();
  await button(page, 'Return to suggested format').click();
  await expect(answer(page)).toHaveValue('Morning');
  await saved(page);
  page.once('dialog', (dialog) => dialog.dismiss());
  await button(page, 'Next').click();
  await button(page, 'Write an alternative instead').click();
  await expect(page.getByLabel('Write an alternative instead')).toHaveValue('Evening');
  await saved(page);
  page.once('dialog', (dialog) => dialog.accept());
  await button(page, 'Next').click();
  await button(page, 'Previous').click();
  await button(page, 'Return to suggested format').click();
  await expect(answer(page)).toHaveValue('');
  await answer(page).fill('Late');
  await saved(page);
  await page.evaluate(() => {
    window.provider.state.questions.find((q) => q.id === 'first').promptVersion = 2;
    window.render();
  });
  await button(page, 'Adapt draft to this question').click();
  await saved(page);
  await button(page, 'Write an alternative instead').click();
  await expect(page.getByLabel('Write an alternative instead')).toHaveValue('');
});

test('multiple choices survive repeated switching but do not leak into an alternative', async () => {
  const page = await device('many');
  await page.getByLabel('A', { exact: true }).check();
  await page.getByLabel('B', { exact: true }).check();
  await button(page, 'Write an alternative instead').click();
  await page.getByLabel('Write an alternative instead').fill('Option C');
  await button(page, 'Return to suggested format').click();
  await expect(page.getByLabel('A', { exact: true })).toBeChecked();
  await expect(page.getByLabel('B', { exact: true })).toBeChecked();
  await button(page, 'Write an alternative instead').click();
  await saved(page);
  assert.deepEqual(requests.at(-1).body.content.choices, []);
  assert.equal(requests.at(-1).body.content.alternative, 'Option C');
  await page.evaluate(() => {
    window.provider.state.item.isMember = false;
    window.provider.pendingDrafts.clear();
    window.render();
  });
  await expect(page.locator('textarea')).toHaveCount(0);
  await page.evaluate(() => {
    window.provider.state.item.isMember = true;
    window.render();
  });
  await button(page, 'Return to suggested format').click();
  await expect(page.getByLabel('A', { exact: true })).not.toBeChecked();
});

test('earlier wording and paged attributed history disappear on read generation changes', async () => {
  const page = await device('first', false);
  await page.evaluate(() => {
    const { state } = window.provider;
    state.item.isManager = false;
    state.answers[0] = {
      ...state.answers[0],
      prompt: 'Original?',
      promptVersion: 0,
      revision: 12,
    };
    window.provider.request = async (method, path) => {
      window.calls.push([method, path]);
      const more = path.includes('after=cursor');
      const record = more
        ? state.answers[0]
        : {
            revision: 4,
            userId: 'unavailable-id',
            text: 'Monday',
            fileIds: ['f'],
          };
      return {
        items: [{ revision: record.revision, record }],
        next: more ? null : 'cursor',
      };
    };
    window.render();
  });
  await expect(page.getByText('Earlier question: Original?')).toBeVisible();
  await expect(button(page, 'Remove comment')).toHaveCount(0);
  await expect(button(page, 'Comment on this answer')).toHaveCount(0);
  await page.getByText('Answer history').click();
  await expect(page.getByText('Former or unavailable member')).toBeVisible();
  await expect(page.getByText('Revision 4')).toBeVisible();
  await expect(page.getByText('unavailable-id')).toHaveCount(0);
  await button(page, 'More revisions').click();
  await expect(page.getByText('Revision 12')).toHaveCount(2);
  assert.deepEqual((await calls(page))[1], [
    'get',
    '/discoveries/d?view=history&kind=answer&entityId=a&throughRevision=15&after=cursor',
  ]);
  await page.evaluate(() => {
    window.provider.state.readGeneration = 2;
    window.render();
  });
  await expect(page.getByText('Monday')).toHaveCount(0);
});

test('a failed upload never enters the draft and a rejected share leaves the editor open', async () => {
  const page = await device('one');
  await page.evaluate(() => {
    window.provider.upload = async () => {
      throw new Error('Rejected');
    };
    window.provider.run = async () => {
      throw new Error('Stale');
    };
    window.render();
  });
  await page.locator('input[type=file]').setInputFiles({
    name: 'invalid.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('test'),
  });
  await expect(page.getByRole('alert')).toContainText('Upload failed');
  await expect(button(page, 'Share answer')).toBeDisabled();
  await page.getByLabel('X', { exact: true }).check();
  await saved(page);
  assert.deepEqual(requests.at(-1).body.content.fileIds, []);
  await button(page, 'Share answer').click();
  await expect(page.getByRole('alert')).toContainText('Change not accepted');
  await expect(page.getByLabel('X', { exact: true })).toBeChecked();
  await expect(page.getByText('Answer shared')).toHaveCount(0);
});

test('dirty replies guard navigation and local cancellation', async () => {
  const page = await device('first');
  await page.getByText('1 answer · 1 reply').click();
  await button(page, 'Comment on this answer').click();
  await page.getByLabel('Comment on this answer').fill('Pending reply');
  page.once('dialog', (dialog) => dialog.dismiss());
  await button(page, 'Next').click();
  page.once('dialog', (dialog) => dialog.dismiss());
  await button(page, 'Cancel').click();
  await expect(page.getByLabel('Comment on this answer')).toHaveValue('Pending reply');
  page.once('dialog', (dialog) => dialog.accept());
  await button(page, 'Cancel').click();
  await button(page, 'Next').click();
  await expect(page.locator('h2')).toHaveText('Allow exceptions?');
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
  await expect(page.getByText('Saturday', { exact: true }).first()).toBeVisible();
  await button(page, 'Revise your answer').click();
  await expect(answer(page)).toHaveValue('Saturday');
  await answer(page).fill('Sunday');
  await saved(page);
  await button(page, 'Share revision').click();
  await expect(page.getByText('Answer shared')).toBeVisible();
  assert.equal((await calls(page))[0][1].text, 'Sunday');
  await page.getByText('2 answers · 1 reply').click();
  await button(page, 'Edit comment').click();
  await page.getByLabel('Edit comment').fill('Updated');
  await button(page, 'Save comment').click();
  assert.deepEqual((await calls(page))[1], [
    'comment',
    { id: 'c', answerId: 'a', text: 'Updated', mentionUserIds: [] },
  ]);
  await button(page, 'Revise your answer').click();
  await page.evaluate(() => {
    const { state } = window.provider;
    state.questions = state.questions.map((q) =>
      q.id === 'first' ? { ...q, promptVersion: 2, prompt: 'What time?' } : q,
    );
    window.render();
  });
  await expect(button(page, 'Share answer')).toBeDisabled();
  await expect(answer(page)).toHaveValue('Sunday');
  await button(page, 'Adapt draft to this question').click();
  await saved(page);
  assert.equal(requests.at(-1).body.content.promptVersion, 2);
});
