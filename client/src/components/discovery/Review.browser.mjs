// From client: node --test src/components/discovery/Review.browser.mjs
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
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
before(async () => {
  const result = await build({
    bundle: true,
    write: false,
    outdir: 'memory',
    loader: { '.svg': 'dataurl' },
    define: { 'process.env.NODE_ENV': '"development"' },
    stdin: {
      resolveDir: dir,
      loader: 'jsx',
      contents: `
 import React from 'react';
 import {createRoot} from 'react-dom/client';
 import i18n from 'i18next';
 import {initReactI18next} from 'react-i18next';
 import strings from '../../locales/en-US/discovery';
 import Questions from './Questions';
 import Workspace from './Workspace';
 import {unstable_HistoryRouter as Router} from 'react-router';
 import history from '../../history';
 import {DiscoveryProvider, ReviewRecoveryGuard} from './useDiscovery.jsx';
 if (window.session) {
   history.push('/?tab=questions&questionId=q');
   window.prompts = [];
   window.confirm = text => {window.prompts.push(text); return !!window.discard;};
 }
 import {buildTree} from './tree';
 i18n.use(initReactI18next).init({lng:'en', resources:{en:{translation:{discovery:strings}}}});
 const root=createRoot(document.querySelector('main'));
 const pendingDrafts = new Map();
 window.render=()=>{
 if (window.session) {
   root.render(window.disconnected ? <ReviewRecoveryGuard pendingDrafts={pendingDrafts} /> :
     <Router history={history}>
       <DiscoveryProvider id="d" pendingDrafts={pendingDrafts}><Workspace /></DiscoveryProvider>
     </Router>);
   return;
 }
 const {questions,topics}=window.provider.state;
 const tree=buildTree(topics,questions);
 const navigate=(tab,id)=>{window.destination=[tab,id];window.selected=id;window.render();};
 root.render(<Questions workspace={{tree,navigate,setDeferReview: value => { window.deferred = value; },selected:tree.byId.get(window.selected)||null}}/>)
 };
 window.render();`,
    },
    plugins: [
      {
        name: 'fixture',
        setup(builder) {
          builder.onResolve(
            {
              filter:
                /useDiscovery$|useLeaveGuard$|constants\/Config$|^react-redux$|^\.\.\/\.\.\/(selectors|api\/(socket|http))$|^\.\/(Knowledge|Overview|DiscoverySwitcher|Interview)$|^@fontsource-variable\//,
            },
            ({ path }) => ({ path, namespace: 'mock' }),
          );
          builder.onLoad({ filter: /.*/, namespace: 'mock' }, ({ path }) => ({
            resolveDir: dir,
            contents:
              {
                './useDiscovery': `import {useDiscovery as useContext} from './useDiscovery.jsx';
                export const useDiscovery = () => useContext() || window.provider;`,
                '../../api/socket': `export default {
                on(event, handler) { if (event === 'connect') window.reconnect = handler; },
                off() {}, isConnected: () => !window.offline,
                get: async () => {
                  if (window.denied) throw {status: 403};
                  return structuredClone(window.provider.state);
                },
                post: (path, {action, data}) => window.provider.run(action, data),
              };`,
                'react-redux': 'export const useSelector = fn => fn();',
                '../../selectors':
                  'export default {selectCurrentUserId:()=>"m",selectAccessToken:()=>"token"};',
                './useLeaveGuard': `import useGuard from './useLeaveGuard.js';
                  export default function useLeaveGuard(options) {
                    window.guard=options;
                    useGuard(window.session ? options : {});
                  }`,
                '../../constants/Config': 'export default {POSITION_GAP:65536};',
              }[path] || 'export default {};',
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

const button = (page, name) => page.getByRole('button', { name, exact: true });
const actions = (page) => button(page, 'Question and topic actions');
const calls = (page) => page.evaluate(() => window.calls);
const fixture = async (t, scenario = 'active') => {
  const page = await browser.newPage({ viewport: { width: 375, height: 810 } });
  t.after(() => page.close());
  page.setDefaultTimeout(2500);
  await page.route('**/*', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<main id="app"></main>' }),
  );
  await serveAvatars(page);
  await page.goto('http://localhost/?tab=questions&questionId=second');
  await page.evaluate((mode) => {
    window.selected = 'q';
    window.calls = [];
    window.reads = [];
    const q = {
      id: 'q',
      prompt: 'Grace period?',
      position: 1,
      type: 'text',
      state: 'answered',
      topicId: 't',
      promptVersion: 1,
      revision: 2,
    };
    const a = {
      id: 'private-answer-id',
      userId: 'private-person-id',
      questionId: 'q',
      promptVersion: 1,
      revision: 4,
      text: 'Current evidence',
    };
    const questions = [
      q,
      { ...q, id: 'second', prompt: 'Replacement', position: 2, state: 'open' },
    ];
    const state = {
      item: { id: 'd', revision: 6, status: 'active', isMember: true },
      questions,
      topics: [
        { id: 't', position: 1, title: 'Pricing' },
        { id: 'u', position: 2, title: 'Other' },
      ],
      answers: [a, { ...a, id: 'b', text: 'Disagree', userId: 'm' }],
      sources: [],
      members: [{ id: 'm', name: 'Maya' }],
      readGeneration: 1,
    };
    if (mode === 'session' || mode === 'avatars') {
      window.session = true;
      state.item.title = 'Registration';
      state.eligibilityToken = 'preview';
      state.members.push({ id: 'a', name: 'Alex' }, { id: 'gone', name: null, eligible: false });
    }
    if (mode === 'avatars') {
      state.members[0].avatarUrl = '/avatars/m';
      state.members[2].avatarUrl = '/avatars/stale';
      state.members.push(
        { id: 'b', name: 'Bea', avatarUrl: '/avatars/b' },
        { id: 'c', name: 'Cal' },
        { id: 'd', name: 'Dee' },
      );
    }
    if (mode === 'draft') {
      state.item.status = 'draft';
      state.questions = [
        { ...q, state: 'draft' },
        { ...questions[1], state: 'draft', parentId: 'q' },
      ];
      state.answers = [];
    }
    if (mode === 'resolved') {
      q.state = 'resolved';
      q.needsReview = true;
      q.conclusion = {
        text: 'Original conclusion',
        reason: 'Original reason',
        evidence: [{ answerId: a.id, revision: 3 }],
      };
      state.item.isMember = false;
    }
    window.provider = {
      state,
      run: async (action, data) => {
        window.calls.push([action, data]);
      },
      request: async (method, path, query) => {
        window.reads.push(query);
        if (query.kind === 'question')
          return {
            items: [
              {
                record: q,
                revision: 2,
                ordinal: 1,
                userId: 'm',
                channel: 'browser',
                createdAt: '2026-01-01',
              },
            ],
          };
        if (!query.after)
          return {
            items: [{ revision: 1, record: { ...a, revision: 1, text: 'Wrong revision' } }],
            next: 'page2',
          };
        return {
          items: [
            { revision: 3, record: { ...a, revision: 3, text: '<img src=x> original quote' } },
          ],
        };
      },
    };
  }, scenario);
  await page.addStyleTag({ content: files.find((file) => file.path.endsWith('.css')).text });
  await page.addScriptTag({ content: files.find((file) => file.path.endsWith('.js')).text });
  await actions(page).waitFor();
  return page;
};

test('workspace header tolerates a deleted account and Review remains accessible', async (t) => {
  const page = await fixture(t, 'session');
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(button(page, 'Members').getByTitle('Unavailable member')).toHaveText('?');
  await actions(page).click();
  await expect(button(page, 'Change respondents')).toBeVisible();
});

test('Members button shows four roster slots in order and the remaining count', async (t) => {
  const page = await fixture(t, 'avatars');
  await page.addStyleTag({ content: compile(`${dir}../../_appearance.scss`).css });
  const stack = page.locator('button[aria-label="Members"]');
  await page.setViewportSize({ width: 1020, height: 900 });
  await expect(stack).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(button(page, 'Members')).toBeVisible();
  const slots = stack.locator(':scope > span');
  await expect(slots).toHaveCount(5);
  await expect(slots.first()).toHaveCSS('width', '28px');
  await expect(slots.first()).toHaveCSS('height', '28px');
  await expect(slots.first()).not.toHaveCSS('box-shadow', 'none');
  await expect(slots.nth(1).locator('span')).toHaveCSS('display', 'inline');
  await expect(stack.getByTitle('Maya').locator('img')).toBeVisible();
  await expect(slots.nth(1)).toHaveText('Al');
  await expect(slots.nth(2)).toHaveText('?');
  await expect(slots.nth(3).locator('img')).toHaveAttribute('src', '/avatars/b');
  await expect(stack.locator('img')).toHaveCount(2);
  await expect(slots.last()).toHaveText('+2');
  await actions(page).click();
  await expect(button(page, 'Change respondents')).toBeVisible();
});

test('Review preserves evidence identity for namesakes and removed authors', async (t) => {
  const page = await fixture(t);
  await page.evaluate(() => {
    const { members, answers } = window.provider.state;
    members[0].avatarUrl = '/avatars/m';
    members.push({ id: answers[0].userId, name: 'Maya', avatarUrl: '/avatars/other' });
    window.render();
  });
  const labels = page.locator('label[for^="cite-"]');
  const checks = page.getByRole('checkbox', { name: 'Maya', exact: true });
  await expect(checks).toHaveCount(2);
  await expect(labels.first().locator('img')).toHaveAttribute('src', '/avatars/other');
  await expect(labels.last().locator('img')).toHaveAttribute('src', '/avatars/m');
  await expect(labels.first().locator('img')).toHaveCSS('width', '32px');
  await labels.first().locator('img').click();
  await expect(checks.first()).toBeChecked();
  await expect(checks.last()).not.toBeChecked();
  await page.evaluate(() => {
    window.provider.state.members.pop();
    window.render();
  });
  await expect(labels.first().locator('img')).toHaveCount(0);
  await expect(labels.first().locator('span[aria-hidden]')).toHaveText('?');
  const removed = page.getByRole('checkbox', { name: 'Unavailable contributor' });
  await expect(removed).toBeChecked();
  await removed.press('Space');
  await expect(removed).not.toBeChecked();
});

const stayOnReview = async (page) => {
  await page.evaluate(() => window.history.back());
  await page.waitForFunction(() => window.prompts.length === 1);
  await expect(page).toHaveURL(/questionId=q$/);
};

test('failed reconciliation protects Review work until reconnect and drops it on access loss', async (t) => {
  const page = await fixture(t, 'session');
  const cite = page.getByRole('checkbox', { name: 'Maya' });
  await cite.check();
  await button(page, 'Resolve').click();
  await page.getByLabel('Conclusion').fill('15 minutes');
  await page.getByLabel('Reason').fill('Trip records');
  await actions(page).click();
  await button(page, 'Change respondents').click();
  await page.getByRole('radio', { name: 'Selected members' }).check();
  await page.locator('#respondent-a').check();
  await page.evaluate(() => {
    window.offline = true;
  });
  await button(page, 'Save').click();
  await expect(button(page, 'Check access again')).toBeVisible();
  await expect(button(page, 'Save decision')).toHaveCount(0);
  await stayOnReview(page);
  await page.evaluate(() => {
    window.offline = false;
    window.reconnect();
  });
  await expect(page.getByLabel('Conclusion')).toHaveValue('15 minutes');
  await expect(page.getByLabel('Reason')).toHaveValue('Trip records');
  await expect(cite).toBeChecked();
  await expect(button(page, 'Save decision')).toBeEnabled();
  assert.deepEqual(await calls(page), []);
  await page.evaluate(() => {
    window.denied = true;
    window.reconnect();
  });
  await expect(button(page, 'Check access again')).toBeVisible();
  await page.evaluate(() => {
    window.denied = false;
  });
  await button(page, 'Check access again').click();
  await expect(cite).not.toBeChecked();
  await expect(page.getByLabel('Conclusion')).toHaveCount(0);
});

test('a directed clarification survives failed refresh and socket teardown without replay', async (t) => {
  const page = await fixture(t, 'session');
  await actions(page).click();
  await button(page, 'Request clarification').click();
  await page.getByRole('radio', { name: 'Selected members' }).check();
  await page.locator('#respondent-a').check();
  await page.locator('#action-reason').fill('Which trip?');
  await page.evaluate(() => {
    window.offline = true;
  });
  await button(page, 'Request clarification').click();
  await expect(button(page, 'Check access again')).toBeVisible();
  await page.evaluate(() => {
    window.disconnected = true;
    window.render();
  });
  await expect(button(page, 'Check access again')).toHaveCount(0);
  await stayOnReview(page);
  await page.evaluate(() => {
    window.disconnected = false;
    window.offline = false;
    window.render();
  });
  await expect(page.locator('#action-reason')).toHaveValue('Which trip?');
  await expect(page.locator('#action-reason')).not.toBeEditable();
  await expect(button(page, 'Request clarification')).toHaveCount(0);
  assert.deepEqual(await calls(page), []);
});

const directed = async (t) => {
  const page = await fixture(t, 'draft');
  await page.evaluate(() => {
    const { state } = window.provider;
    state.eligibilityToken = 'preview';
    state.item.status = 'active';
    state.members.push({ id: 'a', name: 'Alex' }, { id: 's', name: 'Sam', eligible: false });
    state.topics[0].defaultRespondents = {
      mode: 'selected',
      userIds: ['a'],
      unavailableUserIds: [],
    };
    state.questions = Array.from({ length: 7 }, (_, index) => ({
      ...state.questions[0],
      id: index ? `q${index}` : 'q',
      position: index + 1,
      prompt: `Registration ${index + 1}`,
      respondents: { mode: 'topic' },
      effectiveRespondents: state.topics[0].defaultRespondents,
    }));
    window.render();
  });
  return page;
};

test('keyboard topic picker filters eligible members, wraps long names and returns focus', async (t) => {
  const page = await directed(t);
  await page.setViewportSize({ width: 320, height: 540 });
  await page.evaluate(() => {
    window.provider.state.members.push({ id: 'long', name: 'Long'.repeat(60) });
    window.render();
  });
  await actions(page).press('Enter');
  await button(page, 'Edit topic').press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('checkbox', { name: 'Sam' })).toHaveCount(0);
  await expect(dialog.getByRole('checkbox', { name: 'Alex' })).toBeChecked();
  await dialog.getByRole('searchbox').fill('loNG');
  await page.keyboard.press('Tab');
  const choice = dialog.getByRole('checkbox');
  await expect(choice).toBeFocused();
  assert.ok((await choice.locator('..').boundingBox()).height >= 44);
  assert.ok(
    await dialog.evaluate((el) =>
      Array.from(el.querySelectorAll('div,fieldset')).every(
        (node) => node.scrollWidth <= node.clientWidth + 1,
      ),
    ),
  );
  await page.keyboard.press('Space');
  await button(page, 'Save').press('Enter');
  await expect(actions(page)).toBeFocused();
  const [[action, data]] = await calls(page);
  assert.equal(action, 'saveTopic');
  assert.deepEqual(data.defaultRespondents, { mode: 'selected', userIds: ['a', 'long'] });
  await actions(page).click();
  await button(page, 'Edit question').click();
  await expect(dialog.getByRole('radio', { name: 'Use topic default (Alex)' })).toBeChecked();
  await dialog.getByRole('radio', { name: 'Everyone' }).check();
  await button(page, 'Save').click();
  assert.deepEqual((await calls(page))[1][1].respondents, { mode: 'everyone' });
});

test('seven inherited drafts preview one notification and send the captured token', async (t) => {
  const page = await directed(t);
  await button(page, 'Publish questions').click();
  const dialog = page.getByRole('dialog');
  const checks = dialog.getByRole('checkbox', { name: /Alex/ });
  await expect(checks).toHaveCount(7);
  await (
    await checks.all()
  ).reduce(async (previous, check) => {
    await previous;
    await check.check();
  }, Promise.resolve());
  await expect(dialog.getByRole('status')).toContainText(
    'Questions: 7 · Alex will receive one notification',
  );
  await page.evaluate(() => {
    window.provider.state.readGeneration += 1;
    window.render();
  });
  await button(page, 'Publish selected (7)').click();
  assert.deepEqual(await calls(page), [
    [
      'publish',
      { questionIds: ['q', 'q1', 'q2', 'q3', 'q4', 'q5', 'q6'], eligibilityToken: 'preview' },
    ],
  ]);
});

test('legacy drafts remain Everyone, new follow-ups inherit, stale assignment cannot submit', async (t) => {
  const page = await directed(t);
  await page.evaluate(() => {
    const [q] = window.provider.state.questions;
    delete q.respondents;
    delete q.effectiveRespondents;
    window.render();
  });
  await button(page, 'Add or publish questions').click();
  await button(page, 'Add follow-up').click();
  await expect(page.getByRole('radio', { name: 'Use topic default (Alex)' })).toBeChecked();
  await page.keyboard.press('Escape');
  await actions(page).click();
  await button(page, 'Change respondents').click();
  await expect(page.getByRole('radio', { name: 'Everyone' })).toBeChecked();
  await page.getByRole('radio', { name: 'Use topic default (Alex)' }).check();
  await page.evaluate(() => {
    window.provider.state.eligibilityToken = 'new-roster';
    window.render();
  });
  await expect(button(page, 'Save')).toBeDisabled();
  await page.locator('dialog form').evaluate((form) => form.requestSubmit());
  assert.deepEqual(await calls(page), []);
});

test('mixed audiences exclude self and require a new preview on same-revision reactivation', async (t) => {
  const page = await directed(t);
  await page.evaluate(() => {
    const { questions } = window.provider.state;
    questions[1].effectiveRespondents = { mode: 'everyone' };
    questions[2].effectiveRespondents = {
      mode: 'selected',
      userIds: ['m'],
      unavailableUserIds: [],
    };
    window.render();
  });
  const dialog = page.getByRole('dialog');
  const preview = async () => {
    await button(page, 'Publish questions').click();
    await page.locator('#draft-q2').check();
    await expect(dialog.getByRole('status')).toContainText('won’t receive a notification');
    await expect(dialog.getByRole('status')).not.toContainText('Alex');
    await page.locator('#draft-q').check();
    await page.locator('#draft-q1').check();
    await expect(dialog.getByRole('status')).toContainText('Alex · Questions: 2');
  };
  await preview();
  await expect(dialog.getByRole('status')).not.toContainText('Sam');
  await page.evaluate(() => {
    const { state } = window.provider;
    state.members[2].eligible = true;
    state.eligibilityToken = 'changed';
    window.render();
  });
  await expect(button(page, 'Publish selected (3)')).toBeDisabled();
  await expect(dialog.getByRole('alert')).toContainText('Close and reopen');
  page.once('dialog', (prompt) => prompt.accept());
  await button(dialog, 'Close').click();
  await preview();
  await expect(dialog.getByRole('status')).toContainText('Sam · Questions: 1');
  await page.evaluate(() => {
    window.provider.state.item.revision += 1;
    window.render();
  });
  await expect(button(page, 'Publish selected (3)')).toBeDisabled();
  assert.deepEqual(await calls(page), []);
});

test('uncertain publication refreshes and blocks blind resubmission even at the same revision', async (t) => {
  const page = await directed(t);
  await page.evaluate(() => {
    const { run } = window.provider;
    window.provider.run = async (...args) => {
      await run(...args);
      throw new Error('lost response');
    };
    window.provider.refresh = async () => {
      window.provider.state.readGeneration += 1;
      window.render();
    };
  });
  await button(page, 'Publish questions').click();
  await page.locator('#draft-q').check();
  const publish = button(page, 'Publish selected (1)');
  await publish.click();
  await expect(publish).toBeDisabled();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('couldn’t confirm');
  assert.equal(await page.evaluate(() => window.provider.state.readGeneration), 2);
  await page.locator('dialog form').evaluate((form) => form.requestSubmit());
  assert.equal((await calls(page)).length, 1);
});

test('unavailable slots block publication and rejoining requires deliberate selection', async (t) => {
  const page = await directed(t);
  await page.evaluate(() => {
    const [q] = window.provider.state.questions;
    q.respondents = { mode: 'selected', userIds: ['a'], unavailableUserIds: ['a'] };
    q.effectiveRespondents = q.respondents;
    window.render();
  });
  await button(page, 'Publish questions').click();
  await expect(page.locator('#draft-q')).toBeDisabled();
  await button(page, 'Close').click();
  await actions(page).click();
  await button(page, 'Change respondents').click();
  await expect(button(page, 'Save')).toBeDisabled();
  await button(page, 'Remove unavailable selections').click();
  await expect(button(page, 'Save')).toBeDisabled();
  await page.getByRole('dialog').getByRole('checkbox', { name: 'Alex' }).check();
  await button(page, 'Save').click();
  assert.deepEqual(await calls(page), [
    [
      'setRespondents',
      {
        questionId: 'q',
        respondents: { mode: 'selected', userIds: ['a'] },
        eligibilityToken: 'preview',
      },
    ],
  ]);
});

test('independent directed clarification, reader restrictions and assignment with pinned evidence', async (t) => {
  const page = await fixture(t);
  await page.evaluate(() => {
    const { state } = window.provider;
    state.eligibilityToken = 'original';
    state.item.isMember = false;
    state.members.push({ id: 'a', name: 'Alex' });
    window.render();
  });
  await actions(page).click();
  await expect(button(page, 'Change respondents')).toHaveCount(0);
  await expect(button(page, 'Request clarification')).toHaveCount(0);
  await button(page, 'Close').click();
  await page.evaluate(() => {
    window.provider.state.item.isMember = true;
    window.render();
  });
  await actions(page).click();
  await button(page, 'Request clarification').click();
  await page.getByRole('radio', { name: 'Selected members' }).check();
  await page.locator('#respondent-a').check();
  await page.locator('#mention-m').check();
  await page.locator('#action-reason').fill('Which trip?');
  await button(page, 'Request clarification').click();
  assert.deepEqual((await calls(page))[0], [
    'transition',
    {
      questionId: 'q',
      state: 'clarification',
      mentionUserIds: ['m'],
      clarificationUserIds: ['a'],
      reason: 'Which trip?',
    },
  ]);
  const evidence = page.getByRole('checkbox', { name: 'Maya' });
  await evidence.check();
  await actions(page).click();
  await button(page, 'Change respondents').click();
  await expect(page.getByRole('radio', { name: /topic default/ })).toHaveCount(0);
  await page.getByRole('radio', { name: 'Selected members' }).check();
  await page.locator('#respondent-a').check();
  await button(page, 'Save').click();
  await expect(evidence).toBeChecked();
  assert.deepEqual((await calls(page))[1], [
    'setRespondents',
    {
      questionId: 'q',
      respondents: { mode: 'selected', userIds: ['a'] },
      eligibilityToken: 'original',
    },
  ]);
});

test('question and topic reorder arrows stay together at the right edge', async (t) => {
  const page = await fixture(t);
  await actions(page).click();
  const dialog = page.getByRole('dialog');
  for (const width of [1280, 375, 320]) {
    await page.setViewportSize({ width, height: 810 });
    const bounds = await dialog.boundingBox();
    for (const name of ['Grace period?', 'Pricing']) {
      const up = await button(dialog, `Move ${name} up`).boundingBox();
      const down = await button(dialog, `Move ${name} down`).boundingBox();
      assert.equal(up.y, down.y);
      const gap = down.x - (up.x + up.width);
      assert.ok(gap >= 0 && gap <= 8);
      const inset = bounds.x + bounds.width - (down.x + down.width);
      assert.ok(inset >= 0 && inset <= 40);
    }
  }
});

test('Review keeps Close in the header above scrolling actions and guards unsaved forms', async (t) => {
  const page = await fixture(t);
  const dialog = page.getByRole('dialog');
  const close = button(dialog, 'Close');
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 440 });
    await actions(page).click();
    await expect(close).toHaveCount(1);
    const before = await close.boundingBox();
    const title = await dialog.getByRole('heading').first().boundingBox();
    assert.ok(before.width >= 44 && before.height >= 44);
    assert.ok(before.x >= title.x + title.width && before.y <= title.y);
    await dialog.getByRole('button').last().scrollIntoViewIfNeeded();
    assert.deepEqual(await close.boundingBox(), before);
    await close.click();
    await expect(actions(page)).toBeFocused();
  }
  await actions(page).click();
  await button(dialog, 'Edit question').click();
  await page.locator('#tree-prompt').fill('Unsaved prompt');
  page.once('dialog', (prompt) => prompt.dismiss());
  await close.click();
  await expect(page.locator('#tree-prompt')).toHaveValue('Unsaved prompt');
  page.once('dialog', (prompt) => prompt.accept());
  await close.click();
  await expect(dialog).toHaveCount(0);
  assert.deepEqual(await calls(page), []);
});

test('reaffirm or supersede explicitly cites the current answer without rewriting the original', async (t) => {
  const page = await fixture(t, 'resolved');
  await page.evaluate(() => {
    window.provider.state.item.isMember = true;
    window.render();
  });
  const submit = async (conclusion) => {
    await button(page, 'Reaffirm or revise conclusion').click();
    await expect(page.getByLabel('Conclusion')).toHaveValue('Original conclusion');
    const cite = page.getByRole('checkbox', { name: 'Unavailable contributor' });
    await expect(cite).not.toBeChecked();
    await cite.check();
    await page.getByLabel('Conclusion').fill(conclusion);
    await page.getByLabel('Reason').fill('Rechecked');
    await button(page, 'Save decision').click();
    await expect(page.locator('summary')).toContainText('Revision 3');
  };
  await submit('Original conclusion');
  await submit('New conclusion');
  assert.deepEqual(
    (await calls(page)).map(([, data]) => data.conclusion),
    ['Original conclusion', 'New conclusion'].map((text) => ({
      text,
      reason: 'Rechecked',
      evidence: [{ answerId: 'private-answer-id', revision: 4 }],
    })),
  );
});

test('topic creation, reorder and editing use the topic context even when no question exists', async (t) => {
  const page = await fixture(t);
  await page.evaluate(() => {
    const { state } = window.provider;
    state.questions = [];
    state.topics = [];
    state.item.status = 'draft';
    window.render();
  });
  await button(page, 'Add topic').click();
  await page.locator('#tree-title').fill('Pricing');
  assert.equal(await page.evaluate(() => window.deferred), true);
  await button(page, 'Save').click();
  assert.deepEqual((await calls(page))[0], [
    'saveTopic',
    { title: 'Pricing', introduction: '', position: 65536 },
  ]);
  await page.evaluate(() => {
    window.provider.state.topics = [
      { id: 'one', title: 'Pricing', position: 1, introduction: 'Intro' },
      { id: 'two', title: 'Other', position: 2 },
    ];
    window.render();
  });
  await actions(page).click();
  await button(page, 'Move Pricing down').press('Enter');
  assert.deepEqual((await calls(page))[1], [
    'saveTopic',
    { id: 'one', title: 'Pricing', introduction: 'Intro', position: 65538 },
  ]);
  await page.locator('#review-topic').selectOption('two');
  await button(page, 'Edit topic').click();
  await page.locator('#tree-title').fill('New topic');
  await button(page, 'Save').click();
  assert.equal((await calls(page))[2][1].id, 'two');
  await button(page, 'Add or publish questions').click();
  await page.locator('#review-topic').selectOption('two');
  await page.getByRole('dialog').getByRole('button', { name: 'Add question' }).click();
  await page.locator('#tree-prompt').fill('How many?');
  await page.locator('#tree-type').selectOption('single');
  await page.locator('#tree-options').fill('One\nOne');
  await button(page, 'Save').click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.locator('#tree-options').fill('One\nTwo');
  await button(page, 'Save').click();
  assert.deepEqual((await calls(page))[3], [
    'saveQuestion',
    {
      prompt: 'How many?',
      topicId: 'two',
      parentId: null,
      position: 65536,
      type: 'single',
      options: ['One', 'Two'],
    },
  ]);
});

test('obsolete replacement opens in Review, while Completed and Archived block edits', async (t) => {
  const page = await fixture(t);
  await page.evaluate(() => {
    const { state } = window.provider;
    Object.assign(state.questions[0], {
      state: 'obsolete',
      replacementId: 'second',
      reason: 'Superseded',
    });
    state.item.status = 'completed';
    window.render();
  });
  await expect(page.getByText('Reason: Superseded')).toBeVisible();
  await button(page, 'Replacement').click();
  assert.deepEqual(await page.evaluate(() => window.destination), ['questions', 'second']);
  await expect(button(page, 'Add or publish questions')).toHaveCount(0);
  await page.evaluate(() => {
    window.provider.state.item.status = 'archived';
    window.render();
  });
  await actions(page).click();
  await expect(button(page, 'Edit question')).toHaveCount(0);
  await expect(button(page, 'Question history')).toBeVisible();
});

test('authorization refresh drops old quotes and membership loss removes open writes', async (t) => {
  const page = await fixture(t, 'resolved');
  await expect(page.locator('summary')).toContainText('original quote');
  await page.evaluate(() => {
    const { state } = window.provider;
    state.readGeneration += 1;
    state.item.isMember = true;
    window.provider.request = async () => ({ items: [] });
    window.render();
  });
  await expect(page.locator('main')).not.toContainText('original quote');
  await expect(page.getByText('Version unavailable.')).toBeVisible();
  await actions(page).click();
  await button(page, 'Edit question').click();
  await page.locator('#tree-prompt').fill('Pending edit');
  await page.evaluate(() => {
    window.provider.state.item.isMember = false;
    window.render();
  });
  await expect(page.locator('dialog,textarea,input')).toHaveCount(0);
  assert.deepEqual(await calls(page), []);
});

test('long evidence keeps actions reachable and locks decision text during save', async (t) => {
  const page = await fixture(t);
  await page.evaluate(() => {
    const { state } = window.provider;
    state.answers = Array.from({ length: 10 }, (_, index) => ({
      ...state.answers[0],
      id: String(index),
      text: 'A detailed account of station capacity. '.repeat(5),
    }));
    window.render();
  });
  const evidence = page.getByRole('checkbox');
  await expect(evidence).toHaveCount(10);
  await evidence.first().check();
  await expect(button(page, 'Resolve')).toBeInViewport({ ratio: 0.99 });
  await expect(button(page, 'Next in queue')).toBeInViewport({ ratio: 0.99 });
  await button(page, 'Resolve').press('Enter');
  const conclusion = page.getByLabel('Conclusion');
  await expect(conclusion).toBeFocused();
  await page.setViewportSize({ width: 375, height: 440 });
  await conclusion.fill('15 minutes');
  await page.getByLabel('Reason').fill('Station data');
  await page.evaluate(() => {
    window.provider.busy = true;
    window.render();
  });
  await expect(conclusion).toBeDisabled();
  await expect(page.getByLabel('Reason')).toBeDisabled();
});

test('concurrent revision invalidates checked evidence, not the written decision', async (t) => {
  const page = await fixture(t);
  await button(page, 'Outstanding (2)').click();
  await expect(button(page, 'Needs review (0)')).toBeVisible();
  await button(page, 'Close').click();
  const cite = page.getByRole('checkbox', { name: 'Maya' });
  await cite.check();
  await button(page, 'Resolve').click();
  await page.getByLabel('Conclusion').fill('15 minutes');
  await page.getByLabel('Reason').fill('Trip records');
  await page.evaluate(() => {
    const { state } = window.provider;
    state.answers[1] = { ...state.answers[1], text: 'New evidence', revision: 7 };
    state.item.revision = 7;
    window.render();
  });
  await expect(cite).not.toBeChecked();
  await expect(button(page, 'Save decision')).toBeDisabled();
  await expect(page.getByLabel('Conclusion')).toHaveValue('15 minutes');
  assert.equal(await page.evaluate(() => window.guard.dirty), true);
  assert.deepEqual(await calls(page), []);
  await cite.check();
  await button(page, 'Save decision').click();
  assert.deepEqual((await calls(page))[0][1].conclusion, {
    text: '15 minutes',
    reason: 'Trip records',
    evidence: [{ answerId: 'b', revision: 7 }],
  });
});

test('read-only page-two historical citation is distinct from current evidence and escaped', async (t) => {
  const page = await fixture(t, 'resolved');
  await expect(page.locator('summary')).toContainText(
    'Unavailable contributor · Revision 3 · <img src=x> original quote',
  );
  await expect(page.locator('img, input')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText('private-');
  await expect(page.locator('article').first()).toContainText('Current evidence');
  assert.deepEqual(
    await page.evaluate(() => window.reads.map((q) => [q.throughRevision, q.after || ''])),
    [
      [3, ''],
      [3, 'page2'],
    ],
  );
  await expect(button(page, 'Needs review (1)')).toBeVisible();
  await actions(page).click();
  await expect(button(page, 'Edit question')).toHaveCount(0);
  await button(page, 'Question history').click();
  await expect(page.locator('dialog')).toContainText('Original conclusion');
  await page.keyboard.press('Escape');
  await expect(actions(page)).toBeFocused();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= 375), true);
});

test('prepare a shared follow-up, require its parent, then publish once only in Active', async (t) => {
  const page = await fixture(t, 'draft');
  await expect(button(page, 'Publish questions')).toHaveCount(0);
  await button(page, 'Add or publish questions').click();
  await button(page, 'Add follow-up').click();
  await page.locator('#tree-prompt').fill('Who pays?');
  await button(page, 'Save').click();
  const [[action, data]] = await calls(page);
  assert.equal(action, 'saveQuestion');
  assert.equal(data.parentId, 'q');
  assert.equal(data.topicId, 't');
  await page.evaluate(() => {
    window.provider.state.item.status = 'active';
    window.render();
  });
  await button(page, 'Publish questions').click();
  const drafts = page.locator('dialog input');
  await drafts.nth(1).check();
  await expect(button(page, 'Publish selected (1)')).toBeDisabled();
  await expect(page.locator('dialog')).toContainText('Select the parent draft');
  await drafts.first().check();
  await button(page, 'Publish selected (2)').click();
  assert.deepEqual((await calls(page)).slice(1), [['publish', { questionIds: ['q', 'second'] }]]);
});

test('keyboard actions preserve identity, require explicit wording changes and retire only the parent', async (t) => {
  const page = await fixture(t);
  await page.evaluate(() => {
    const { questions } = window.provider.state;
    questions.push({ ...questions[1], id: 'child', prompt: 'Child', parentId: 'q' });
    window.render();
  });
  await actions(page).press('Enter');
  await button(page, 'Move Grace period? down').press('Enter');
  assert.equal((await calls(page))[0][0], 'moveQuestion');
  await button(page, 'Move subtree').press('Enter');
  await expect(page.locator('#tree-parent')).not.toContainText('Child');
  await expect(page.locator('#tree-parent')).not.toContainText('Grace period?');
  await page.locator('#tree-topic').selectOption('u');
  await button(page, 'Save').click();
  assert.deepEqual((await calls(page))[1], [
    'moveQuestion',
    { questionId: 'q', topicId: 'u', parentId: null, position: 65536 },
  ]);
  await actions(page).click();
  await button(page, 'Edit question').click();
  await page.locator('#tree-prompt').fill('Revised wording');
  await button(page, 'Save').click();
  assert.equal((await calls(page)).length, 2);
  await page.locator('#tree-reopen').check();
  await button(page, 'Save').click();
  assert.equal((await calls(page))[2][1].reopen, true);
  await actions(page).click();
  await button(page, 'Mark obsolete').click();
  await page.locator('#replacement').selectOption('second');
  await page.locator('#action-reason').fill('Superseded');
  await button(page, 'Mark obsolete').click();
  assert.deepEqual((await calls(page))[3], [
    'transition',
    {
      questionId: 'q',
      state: 'obsolete',
      branch: false,
      replacementId: 'second',
      reason: 'Superseded',
    },
  ]);
});

test('filter jumps use the shared selection, and clarification and reopening carry reasons', async (t) => {
  const page = await fixture(t);
  await button(page, 'Outstanding (2)').click();
  await button(page, 'Open (1)').click();
  await expect(button(page, 'Open (1)')).toBeVisible();
  assert.deepEqual(await page.evaluate(() => window.destination), ['questions', 'second']);
  await actions(page).click();
  await button(page, 'Request clarification').click();
  await page.evaluate(() => {
    window.provider.busy = true;
    window.render();
  });
  await expect(page.locator('#action-reason')).toBeDisabled();
  await page.evaluate(() => {
    window.provider.busy = false;
    window.render();
  });
  await page.getByLabel('Maya').check();
  await page.locator('#action-reason').fill('Which trip?');
  await button(page, 'Request clarification').click();
  assert.deepEqual((await calls(page))[0], [
    'transition',
    { questionId: 'second', state: 'clarification', mentionUserIds: ['m'], reason: 'Which trip?' },
  ]);
  await page.evaluate(() => {
    window.provider.state.questions[1].state = 'clarification';
    window.render();
  });
  await expect(page.getByText('No matching questions.')).toBeVisible();
  await actions(page).click();
  await button(page, 'Reopen unchanged question').click();
  await page.locator('#action-reason').fill('Try again');
  await button(page, 'Reopen unchanged question').click();
  assert.deepEqual((await calls(page))[1], [
    'transition',
    { questionId: 'second', state: 'open', reason: 'Try again' },
  ]);
  await actions(page).click();
  await button(page, 'Open in Answer').click();
  assert.deepEqual(await page.evaluate(() => window.destination), ['interview', 'second']);
});
