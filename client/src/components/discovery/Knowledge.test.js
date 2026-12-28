// Isolated browser fixture: no Planner server, account, network or shared state required.
import { existsSync } from 'node:fs';
import path from 'node:path';
// Use Vite's locked esbuild dependency without installing another test runner.
// eslint-disable-next-line import/no-extraneous-dependencies
import { build } from 'esbuild';
import { chromium } from 'playwright';

const fixture = {
  item: { id: 'd', title: 'Current', revision: 10, isMember: true, status: 'active' },
  members: [{ id: 'u', name: 'Alice' }],
  topics: [{ id: 't', title: 'Prices' }],
  questions: [
    { id: 'q', topicId: 't', prompt: 'How much?', conclusion: { text: 'Agreed' }, revision: 2 },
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
      window.render = () => root.render(React.createElement(ToasterProvider, {toaster}, React.createElement(Knowledge,{key:window.testId})));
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
          builder.onResolve({ filter: /^\.\/useDiscovery$/ }, () => ({
            path: 'provider',
            namespace: 'mock',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({
            contents: `
      window.reset = (state) => {
      window.calls = [];
      window.provider = {
        pendingDrafts: new Map(),
        state,
        run: async (...args) => window.calls.push(args),
        download: async (...args) => window.calls.push(args),
        upload: async (file) => window.calls.push(['upload', file.name]),
        request: async (method, url) => {
          window.calls.push([method, url]);
          const params = new URLSearchParams(url.split('?')[1]);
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
    await click('Markdown');
    await click('Version history');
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
    await click('Cancel');
    expect(await page.evaluate(() => window.provider.pendingDrafts.size)).toBe(0);
  });

  test('saves shared notes and removes controls for a nonmember manager', async () => {
    await page.getByRole('button', { name: 'Edit', exact: true }).last().click();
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
    await click('PDF');
    expect((await calls())[1][0]).toBe('/discoveries/d/export?format=pdf');
  });

  test('snapshot reads, historical files and PDF never mutate live data', async () => {
    await click('Read snapshot');
    await page.getByText(/Captured/).waitFor();
    expect(await page.getByText('Edit').count()).toBe(0);
    expect(await page.getByText('Detach').count()).toBe(0);
    await page.getByText(/How much/).click();
    await page.getByText('Before tax').waitFor();
    await click('original.txt');
    await click('PDF');
    await click('Back to current Discovery');
    await page.getByText('source.txt').waitFor();
    expect(await calls()).toEqual([
      ['get', '/discoveries/d?view=snapshot&snapshotId=two'],
      ['/discoveries/d/files/old', 'original.txt'],
      ['/discoveries/d/export?format=pdf&snapshotId=two', 'findings-two.pdf'],
    ]);
  });

  test('compares snapshots across opaque cursors and supports live comparison', async () => {
    await page.getByLabel('Compare with').first().selectOption('one');
    await click('Compare');
    await page.getByText(/Moved/).click();
    await page.getByText('Record details').first().click();
    await page.getByText(/"prompt": "Before"/).waitFor();
    await click('Load more');
    await page.getByText(/Replaced/).waitFor();
    await click('Back to current Discovery');
    await click('Compare');
    await page.getByText(/Moved/).waitFor();
    const base = '/discoveries/d?view=compare&snapshotId=two';
    expect(await calls()).toEqual([
      ['get', `${base}&toSnapshotId=one&limit=25`],
      ['get', `${base}&toSnapshotId=one&limit=25&after=a%2Bb`],
      ['get', `${base}&limit=25`],
    ]);
  });

  test('drops historical comparison data on a same-revision access refresh', async () => {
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

  test('shares and detaches sources, captures metadata and locks archived state', async () => {
    await page
      .locator('input[type=file]')
      .setInputFiles({ name: 'new.txt', mimeType: 'text/plain', buffer: Buffer.from('test') });
    await click('Detach');
    await click('Capture snapshot');
    await page.locator('[name=title]').fill('Third');
    await page.locator('[name=reason]').fill('Review');
    await page.locator('[name=summary]').fill('Updated');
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
