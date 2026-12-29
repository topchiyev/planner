// Isolated browser fixture: no Planner server, account, network or shared state required.
import { existsSync } from 'node:fs';
import path from 'node:path';
// Use Vite's locked esbuild dependency without installing another test runner.
// eslint-disable-next-line import/no-extraneous-dependencies
import { build } from 'esbuild';
import { chromium } from 'playwright';

const fixture = {
  item: {
    id: 'd',
    title: 'Current',
    revision: 10,
    isMember: true,
    status: 'active',
  },
  members: [{ id: 'u', name: 'Alice' }],
  topics: [{ id: 't', title: 'Prices' }],
  questions: [
    {
      id: 'q',
      topicId: 't',
      prompt: 'How much?',
      conclusion: { text: 'Agreed' },
      revision: 2,
    },
  ],
  answers: [{ id: 'a', questionId: 'q', text: 'Four', revision: 3 }],
  comments: [{ id: 'c', answerId: 'a', text: 'Before tax' }],
  sources: [{ id: 's', name: 'source.txt' }],
  documents: [
    {
      id: 'f',
      type: 'findings',
      revision: 4,
      text: `| City | Город |\n|---|---|\n| Rome | Рим |\n\n[Evidence](#answer-a) [Safe](https://example.invalid) [Bad](javascript:alert(1)) ![Blocked](https://example.invalid/image) <script>alert(1)</script>`,
    },
  ],
  snapshots: [
    { id: 'one', title: 'First', capturedRevision: 5, userId: 'u' },
    { id: 'two', title: 'Second', capturedRevision: 8 },
  ],
};

// The client Jest preset handles JS only. Bundle the actual JSX, editor and renderer in memory.
const bundle = async () => {
  const result = await build({
    write: false,
    bundle: true,
    minify: true,
    loader: { '.css': 'empty', '.scss': 'empty' },
    define: { 'process.env.NODE_ENV': '"production"' },
    stdin: {
      resolveDir: __dirname,
      contents: `
      import React from 'react';
      import {createRoot} from 'react-dom/client';
      import i18n from 'i18next';
      import {initReactI18next} from 'react-i18next';
      import discovery from './reportsStrings';
      import Knowledge from './Knowledge';
      import {ToasterProvider} from '@gravity-ui/uikit';
      import {toaster} from '@gravity-ui/uikit/toaster-singleton';
      i18n.use(initReactI18next).init({lng:'en', resources:{en:{translation:{discovery, action:{edit:'Edit',save:'Save',cancel:'Cancel'}}}}});
      const root = createRoot(document.getElementById('app'));
      window.navigate = (tab, id, panel = '') => {
        if (tab !== 'knowledge' || id !== undefined) throw Error('Unexpected navigation');
        window.panel = panel;
        window.render();
      };
      window.render = () => root.render(React.createElement(ToasterProvider, {toaster}, React.createElement(Knowledge,{key:window.testId, workspace:{panel: window.panel,navigate:window.navigate}})));
    `,
    },
    plugins: [
      {
        name: 'fixture',
        setup(builder) {
          builder.onResolve({ filter: /^(fs|path)$/ }, ({ path: name }) => ({
            path: name,
            namespace: 'empty',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'empty' }, () => ({
            contents: 'module.exports = {};',
          }));
          builder.onResolve({ filter: /^\.\/useLeaveGuard$/ }, () => ({
            path: 'guard',
            namespace: 'guard',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'guard' }, () => ({
            contents: `
            import React from 'react';
            export default function useLeaveGuard(options) {
              const id = React.useId();
              React.useLayoutEffect(() => {
                window.guards.set(id, options);
                return () => window.guards.delete(id);
              });
            }
          `,
            resolveDir: __dirname,
          }));
          builder.onResolve({ filter: /^\.\/useDiscovery$/ }, () => ({
            path: 'provider',
            namespace: 'mock',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({
            contents: `
      window.reset = (state) => {
      window.calls = [];
      window.panel = '';
      window.guards = new Map();
      window.provider = {
        pendingDrafts: new Map(),
        state,
        run: async (...args) => window.calls.push(args),
        download: async (...args) => window.calls.push(args),
        upload: async (file) => window.calls.push(['upload', file.name]),
        request: async (method, url) => {
          window.calls.push([method, url]);
          const params = new URLSearchParams(url.split('?')[1]);
          if (params.get('view') === 'changes') return params.has('after') ?
            {items:[{kind:'source',revision:6,ordinal:0,record:null}]} :
            {items:[{kind:'source',revision:4,ordinal:0,userId:'former-id',record:{id:'old',name:'original.txt'}},
            {kind:'question',revision:5,ordinal:0,userId:'u',record:{prompt:'Old prompt'}}],next:'a+b'};
          if (params.get('view') === 'history')
            return {
              items: [{ revision: 1, userId: 'u', channel: 'mcp', record: { text: 'Older text' } }],
            };
          if (params.get('view') === 'snapshot')
            return {
              ...state,
              item: { ...state.item, title: 'Captured' },
              sources: [{ id: 'old', name: 'original.txt' }],
            };
          const after = params.get('after');
          return {
            counts: { question: 2 },
            next: after ? null : 'a+b',
            items: [
              {
                kind: 'question',
                entityId: after ? 'other' : 'q',
                change: after ? 'replaced' : 'moved',
                before: { prompt: 'Before' },
                after: { needsReview: true },
              },
            ],
          };
        },
      };

      window.testId = (window.testId || 0) + 1;
      window.render();
      };
      export const useDiscovery = () => window.provider;`,
          }));
        },
      },
    ],
  });
  return result.outputFiles[0].text;
};

const installed =
  existsSync(chromium.executablePath()) ||
  existsSync(
    path.join(
      path.dirname(chromium.executablePath()),
      '../../',
      `chromium_headless_shell-${chromium.executablePath().match(/chromium-(\d+)/)?.[1]}`,
    ),
  );
const browserSuite = installed ? describe : describe.skip;
browserSuite('Discovery reports (Playwright Chromium)', () => {
  let browser;
  let page;
  let script;
  let requests;
  const click = (name) => page.getByRole('button', { name, exact: true }).first().click();
  const more = async (label) => {
    await click('More');
    await click(label);
  };
  const panel = (name) =>
    page.evaluate((value) => window.navigate('knowledge', undefined, value), name);
  const download = async (format) => {
    await click('Download');
    await click(format);
  };
  const calls = () => page.evaluate(() => window.calls);
  beforeAll(async () => {
    script = await bundle();
    browser = await chromium.launch();
    page = await browser.newPage({ viewport: { width: 375, height: 720 } });
    page.setDefaultTimeout(2500);
    page.on('pageerror', (error) => {
      throw error;
    });
    requests = [];
    await page.route('**/*', (route) => {
      requests.push(route.request().url());
      return route.abort();
    });
    await page.setContent('<main id="app"></main>');
    await page.route('http://localhost/fixture.js', (route) =>
      route.fulfill({ contentType: 'text/javascript', body: script }),
    );
    await page.addScriptTag({ url: 'http://localhost/fixture.js' });
  }, 45000);
  afterAll(async () => browser?.close());
  beforeEach(async () => {
    requests = [];
    await page.evaluate((state) => window.reset(state), fixture);
    await page.getByText('Рим').waitFor();
  });

  test('renders multilingual tables and navigable evidence without active embeds', async () => {
    await page.getByText('Рим').waitFor();
    expect(await page.locator('#app img,#app script,a[href^="javascript:"]').count()).toBe(0);
    expect(await page.getByText('Safe').getAttribute('rel')).toContain('noopener');
    await page.getByText('Evidence', { exact: true }).click();
    expect(await page.locator(':target').textContent()).toContain('Four');
    expect(requests).toEqual([]);
    await download('Markdown');
    await more('Version history');
    await page.getByText(/Alice · mcp/).click();
    await page.getByText('Older text').waitFor();
    expect(await calls()).toEqual([
      ['/discoveries/d/export?format=md', 'findings.md'],
      ['get', '/discoveries/d?view=history&kind=document&entityId=f'],
    ]);
  });

  test('inserts a decision, saves Markdown and blocks stale edits', async () => {
    await click('Edit');
    await page.getByLabel('Insert evidence at cursor').selectOption({ index: 2 });
    await click('Save');
    expect((await calls())[0]).toEqual([
      'saveDocument',
      { type: 'findings', text: expect.stringContaining('](#decision-q)') },
    ]);
    expect(requests).toEqual([]);
    await click('Edit');
    await page.evaluate(() => {
      window.provider.state.item.revision += 1;
      window.render();
    });
    await page.getByRole('alert').waitFor();
    expect(await page.getByText('Save', { exact: true }).isDisabled()).toBe(true);
  });

  test('recovers unsaved Findings after a provider remount without rebasing them', async () => {
    await click('Edit');
    await page.getByLabel('Insert evidence at cursor').selectOption({ index: 2 });
    await page.waitForFunction(() =>
      window.provider.pendingDrafts.get('report')?.text.includes('#decision-q'),
    );
    await page.evaluate(() => {
      window.provider.state.item.revision += 1;
      window.testId += 1;
      window.render();
    });
    await page.getByRole('alert').waitFor();
    expect(await page.getByText('Save', { exact: true }).isDisabled()).toBe(true);
    page.once('dialog', (dialog) => dialog.accept());
    await click('Cancel');
    expect(await page.evaluate(() => window.provider.pendingDrafts.size)).toBe(0);
  });

  test('keeps unsaved notes after cancel is declined and clears recovery on deliberate discard', async () => {
    await more('Shared notes');
    await click('Edit');
    await page.getByLabel('Insert evidence at cursor').selectOption({ index: 1 });
    await page.waitForFunction(() => Array.from(window.guards.values()).some(({ dirty }) => dirty));
    page.once('dialog', (dialog) => dialog.dismiss());
    await click('Cancel');
    expect(await page.evaluate(() => window.provider.pendingDrafts.get('report').type)).toBe(
      'notes',
    );
    await page.evaluate(() =>
      Array.from(window.guards.values())
        .find(({ dirty }) => dirty)
        .onDiscard(),
    );
    await page.getByText('Save', { exact: true }).waitFor({ state: 'detached' });
    expect(await page.evaluate(() => window.provider.pendingDrafts.size)).toBe(0);
    expect(await calls()).toEqual([]);
  });

  test('saves shared notes and removes controls for a nonmember manager', async () => {
    await more('Shared notes');
    await click('Edit');
    await page.getByLabel('Insert evidence at cursor').selectOption({ index: 1 });
    await click('Save');
    expect((await calls())[0]).toEqual([
      'saveDocument',
      { type: 'notes', text: expect.stringContaining('](#question-q)') },
    ]);
    await page.evaluate(() => {
      window.provider.state.item.isMember = false;
      window.provider.state.item.isManager = true;
      window.render();
    });
    await page.getByText('Detach').waitFor({ state: 'detached' });
    expect(await page.getByText(/Edit|Capture snapshot/).count()).toBe(0);
    await panel('');
    await download('PDF');
    expect((await calls())[1][0]).toBe('/discoveries/d/export?format=pdf');
  });

  test('a retained reader cannot edit or fetch a missing historical attachment by raw ID', async () => {
    await page.evaluate(() => {
      const { state } = window.provider;
      state.item.isMember = false;
      state.answers[0].fileIds = ['hidden-file'];
      window.render();
    });
    await page.getByText('Edit', { exact: true }).waitFor({ state: 'detached' });
    await more('Snapshots');
    await click('Read snapshot');
    await page.getByText(/How much/).click();
    await page.getByText('Evidence unavailable in this view.').waitFor();
    expect(await page.getByText(/hidden-file|Capture snapshot|Detach/).count()).toBe(0);
    expect(await calls()).toEqual([['get', '/discoveries/d?view=snapshot&snapshotId=two']]);
  });

  test('snapshot reads, historical files and PDF never mutate live data', async () => {
    await more('Snapshots');
    await click('Read snapshot');
    await page.getByText(/Captured/).waitFor();
    expect(await page.getByText('Edit').count()).toBe(0);
    expect(await page.getByText('Detach').count()).toBe(0);
    await page.getByText(/How much/).click();
    await page.getByText('Before tax').waitFor();
    await click('original.txt');
    await download('PDF');
    await download('Markdown');
    await click('Current revision');
    await page.getByText('Рим').waitFor();
    await more('Sources');
    await page.getByText('source.txt').waitFor();
    expect(await calls()).toEqual([
      ['get', '/discoveries/d?view=snapshot&snapshotId=two'],
      ['/discoveries/d/files/old', 'original.txt'],
      ['/discoveries/d/export?format=pdf&snapshotId=two', 'findings-two.pdf'],
      ['/discoveries/d/export?format=md&snapshotId=two', 'findings-two.md'],
    ]);
  });

  test('compares snapshots across opaque cursors and supports live comparison', async () => {
    await more('Snapshots');
    await page.getByLabel('Compare with').first().selectOption('one');
    await click('Compare');
    await page.getByText(/Moved/).click();
    await page.getByText('Record details').first().click();
    await page.getByText(/"prompt": "Before"/).waitFor();
    await click('Load more');
    await page.getByText(/Replaced/).waitFor();
    await click('Back to snapshots');
    await click('Compare');
    await page.getByText(/Moved/).waitFor();
    const base = '/discoveries/d?view=compare&snapshotId=two';
    expect(await calls()).toEqual([
      ['get', `${base}&toSnapshotId=one&limit=25`],
      ['get', `${base}&toSnapshotId=one&limit=25&after=a%2Bb`],
      ['get', `${base}&limit=25`],
    ]);
  });

  test('Completed allows Findings and snapshots but not notes or files; Archived is read only', async () => {
    await page.evaluate(() => {
      const { state } = window.provider;
      state.item.status = 'completed';
      state.documents = [{ id: 'n', type: 'notes', text: 'Read only notes', revision: 2 }];
      window.render();
    });
    await click('Start Findings');
    await click('Cancel');
    expect(await page.getByRole('button', { name: 'Download' }).count()).toBe(0);
    await more('Shared notes');
    await page.getByText('Read only notes').waitFor();
    expect(await page.getByText('Edit').count()).toBe(0);
    await more('Sources');
    await page.getByText('source.txt').waitFor();
    expect(await page.locator('input[type=file]').count()).toBe(0);
    expect(await page.getByText('Detach').count()).toBe(0);
    await panel('snapshots');
    await page.getByText('Capture snapshot').waitFor();
    await page.evaluate(() => {
      window.provider.state.item.status = 'archived';
      window.render();
    });
    await page.getByText('Capture snapshot').waitFor({ state: 'detached' });
    await panel('');
    await page.getByText('Nothing recorded yet.').waitFor();
    expect(await page.getByText('Start Findings').count()).toBe(0);
  });

  test('distinguishes the subject of a role edit from the manager who cleared it', async () => {
    const edit = { kind: 'member', memberChange: 'roleDescription', ordinal: 0 };
    await page.evaluate(
      (items) => {
        window.provider.request = () => Promise.resolve({ items });
      },
      [
        {
          ...edit,
          revision: 8,
          channel: 'browser',
          userId: 'u',
          record: { id: 'u', roleDescription: '<b>Race rules</b>' },
        },
        { ...edit, revision: 9, channel: 'mcp', userId: 'mgr-2', record: { id: 'u' } },
      ],
    );
    await more('History');
    await page.getByText(/Role description: Alice · Alice · browser/).click();
    await page.getByText('<b>Race rules</b>', { exact: true }).waitFor();
    await page.getByText(/Role description: Alice · mgr-2 · mcp/).click();
    await page.getByText('Role description cleared.').waitFor();
  });

  test('workspace history includes detached files, drops cached details and hides former IDs', async () => {
    await more('History');
    await page.getByText(/Former or unavailable contributor/).click();
    expect(await page.getByText(/former-id/).count()).toBe(0);
    await click('original.txt');
    await page.getByText(/Question · Alice/).click();
    await page.getByText('Old prompt', { exact: true }).waitFor();
    await click('Load more');
    await page.getByText(/Revision 6/).click();
    await page.getByText('Removed').waitFor();
    const url = '/discoveries/d?view=changes&afterRevision=0&throughRevision=10';
    expect(await calls()).toEqual([
      ['get', url],
      ['/discoveries/d/files/old', 'original.txt'],
      ['get', `${url}&after=a%2Bb`],
    ]);
    await page.evaluate(() => {
      window.provider.state.readGeneration = 3;
      window.provider.request = () => Promise.resolve({ items: [] });
      window.render();
    });
    await page.getByText('No history available.').waitFor();
    expect(await page.getByText(/Old prompt|original.txt/).count()).toBe(0);
  });

  test('closes menus on Escape and refresh, uses document-bound history for revised evidence', async () => {
    await click('More');
    await page.keyboard.press('Escape');
    expect(await page.locator(':focus').textContent()).toBe('More');
    await click('Download');
    await page.evaluate(() => {
      window.provider.state.readGeneration = 2;
      window.provider.state.answers[0].revision = 7;
      window.render();
    });
    await page.getByText('PDF').waitFor({ state: 'detached' });
    await page.getByText('Version history').click();
    await page.getByText('Older text').waitFor();
    expect(await page.getByText('Four').count()).toBe(0);
    expect(await calls()).toEqual([
      ['get', '/discoveries/d?view=history&kind=answer&entityId=a&throughRevision=4'],
    ]);
  });

  test('restarts comparison on concurrent revision without accepting stale continuation', async () => {
    await page.evaluate(() => {
      const { provider } = window;
      const { request } = provider;
      provider.request = (method, url) =>
        url.includes('after=')
          ? new Promise((resolve) => {
              window.release = resolve;
            })
          : request(method, url);
    });
    await more('Snapshots');
    await click('Compare');
    await page.getByText(/Moved/).waitFor();
    await click('Load more');
    await page.waitForFunction(() => !!window.release);
    await page.evaluate(() => {
      window.provider.state.item.revision += 1;
      window.render();
    });
    await page.waitForFunction(() => window.calls.length === 2);
    await page.evaluate(() => window.release({ items: [{ kind: 'topic', change: 'removed' }] }));
    await page.getByText('Load more').waitFor();
    expect(await page.getByText(/Removed/).count()).toBe(0);
    expect((await calls())[0]).toEqual((await calls())[1]);
  });

  test('drops historical comparison data on a same-revision access refresh', async () => {
    await more('Snapshots');
    await click('Compare');
    await page.getByText(/Moved/).waitFor();
    await page.evaluate(() => {
      window.provider.state.readGeneration = 2;
      window.provider.request = () => Promise.resolve({ items: [], counts: { total: 0 } });
      window.render();
    });
    await page.getByText('No changes between these revisions.').waitFor();
    expect(await page.getByText(/Moved/).count()).toBe(0);
  });

  test('guards an upload and keeps replacement bytes separate from the historical file', async () => {
    await page.evaluate(() => {
      const { provider } = window;
      provider.upload = () =>
        new Promise((resolve) => {
          window.completeUpload = () => {
            provider.state.sources.push({ id: 'new', name: 'replacement.txt' });
            window.render();
            resolve();
          };
        });
      provider.run = (action, { sourceId }) => {
        provider.state.sources = provider.state.sources.filter((source) => source.id !== sourceId);
        window.render();
      };
    });
    await more('Sources');
    await page.locator('input[type=file]').setInputFiles({
      name: 'replacement.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('updated'),
    });
    await page.waitForFunction(() => Array.from(window.guards.values()).some(({ busy }) => busy));
    expect(await page.getByText('Detach').isDisabled()).toBe(true);
    await page.evaluate(() => window.completeUpload());
    page.once('dialog', (dialog) => dialog.accept());
    await click('Detach');
    await page.getByText('source.txt').waitFor({ state: 'detached' });
    await click('replacement.txt');
    await panel('snapshots');
    await click('Read snapshot');
    await click('original.txt');
    expect(await calls()).toEqual([
      ['/discoveries/d/files/new', 'replacement.txt'],
      ['get', '/discoveries/d?view=snapshot&snapshotId=two'],
      ['/discoveries/d/files/old', 'original.txt'],
    ]);
  });

  test('shares and detaches sources, captures metadata and locks archived state', async () => {
    await more('Sources');
    await page.locator('input[type=file]').setInputFiles({
      name: 'new.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('test'),
    });
    page.once('dialog', (dialog) => dialog.accept());
    await click('Detach');
    await panel('snapshots');
    await click('Capture snapshot');
    await page.locator('[name=title]').fill('Third');
    await page.locator('[name=reason]').fill('Review');
    await page.locator('[name=summary]').fill('Updated');
    expect(
      await page.evaluate(() => Array.from(window.guards.values()).some(({ dirty }) => dirty)),
    ).toBe(true);
    await click('Capture snapshot');
    expect(await calls()).toEqual([
      ['upload', 'new.txt'],
      ['detachSource', { sourceId: 's' }],
      ['snapshot', { title: 'Third', reason: 'Review', summary: 'Updated' }],
    ]);
    await page.evaluate(() => {
      window.provider.state.item.status = 'archived';
      window.render();
    });
    await page.getByText('Detach').waitFor({ state: 'detached' });
    expect(await page.getByText(/Edit|Capture snapshot/).count()).toBe(0);
  });
});
