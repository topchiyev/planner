// From client: node --test src/components/common/Static/ProjectEntry.browser.mjs
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
// eslint-disable-next-line import/no-extraneous-dependencies
import { chromium } from 'playwright';
// eslint-disable-next-line import/no-extraneous-dependencies
import { build } from 'esbuild';

let browser;
let script;
const board = { type: 'board', id: 'b', name: 'Registration' };
const discovery = { type: 'discovery', id: 'd', name: 'Registration' };

// Keep the real ORM, location selectors, history, landing and shared provider.
// Intercept transport so a test can release reads in any order, even after logout.
before(async () => {
  const bundle = await build({
    write: false,
    bundle: true,
    loader: { '.png': 'empty' },
    stdin: {
      loader: 'jsx',
      resolveDir: fileURLToPath(new URL('.', import.meta.url)),
      contents: `
        import React from 'react';
        import { createRoot } from 'react-dom/client';
        import { createBrowserHistory } from 'history';
        import { Provider, useSelector } from 'react-redux';
        import { createStore } from 'redux';
        import orm from '../../../orm';
        import selectors from '../../../selectors';
        import { createRouterReducer, ReduxRouter } from '../../../lib/redux-router';
        import discoveries from '../../../reducers/discoveries';
        import projectTabChanges from '../../../reducers/project-tab-changes';
        import ActionTypes from '../../../constants/ActionTypes';
        import useProjectTabs, { ProjectTabsProvider } from '../../boards/Boards/useProjectTabs';
        import Static from './Static';
        import Fixed from '../Fixed';
        import EntryActionTypes from '../../../constants/EntryActionTypes';
        const history = createBrowserHistory();
        const router = createRouterReducer(history);
        const session = orm.session(orm.getEmptyState());
        session.User.create({ id:'me', role:'normal' });
        session.User.create({ id:'other', role:'normal' });
        session.Project.create({ id:'p', name:'Planner' });
        session.ProjectManager.create({ id:'m', projectId:'p', userId:'me' });
        session.Board.create({ id:'b', name:'Registration', position:1, projectId:'p', isFetching:false });
        session.List.create({ id:'l', boardId:'b' });
        session.Card.create({ id:'c', listId:'l', boardId:'b' });
        const initial = { auth:{ userId:'me', accessToken:'token' }, orm:session.state, core:{}, socket:{} };
        const store = createStore((state = initial, action) => ({
          ...state, ...action.patch, router:router(state.router, action), discoveries:discoveries(state.discoveries,action),
          projectTabChanges:projectTabChanges(state.projectTabChanges,action),
          core:action.type===EntryActionTypes.EDIT_MODE_TOGGLE ? {isEditModeEnabled:action.payload.isEnabled} : state.core,
        }));
        window.go = path => history.push('/planner'+path);
        window.finishDeletion = () => {
          store.dispatch({type:ActionTypes.DISCOVERIES_REFRESH});
          history.replace('/planner/projects/p', { afterDiscoveryDelete: true });
        };
        window.index = items => store.dispatch({type:ActionTypes.DISCOVERIES_LOADED, payload:{items}});
        window.patch = patch => store.dispatch({type:ActionTypes.DISCOVERIES_REFRESH, patch});
        window.rename = () => store.dispatch({type:ActionTypes.BOARD_UPDATE__SUCCESS});
        function Probe() {
          window.path = useSelector(selectors.selectPath);
          window.nameOfProject = useSelector(selectors.selectDiscoveryProjectName);
          window.tabs = useProjectTabs(useSelector(selectors.selectDiscoveryProjectId));
          return null;
        }
        createRoot(document.querySelector('main')).render(
          <Provider store={store}><ReduxRouter history={history}>
            <ProjectTabsProvider><Probe />{window.renderFixed && <Fixed />}<Static /></ProjectTabsProvider>
          </ReduxRouter></Provider>);
      `,
    },
    plugins: [
      {
        name: 'project-fixture',
        setup(builder) {
          builder.onResolve(
            {
              filter:
                /\/(Brand|Favorites|HomeActions|BoardActions|Boards|BoardSettingsModal|ProjectSettingsModal|UserAvatar|UserActionsStep|NotificationsStep|useDiscoveryInbox|lib\/custom-ui|lib\/popup)$/,
            },
            ({ path }) => ({ path, namespace: 'header' }),
          );
          builder.onLoad({ filter: /.*/, namespace: 'header' }, ({ path }) => ({
            resolveDir: fileURLToPath(new URL('.', import.meta.url)),
            contents: `
            import React from 'react';
            export const Tooltip = ({children}) => children;
            export const usePopup = () => Tooltip;
            export default () => ${path.endsWith('useDiscoveryInbox') ? '({items:[]})' : `React.createElement('span',null,'${path.split('/').pop()}')`};
          `,
          }));
          builder.onResolve(
            {
              filter:
                /^(react-i18next|semantic-ui-react|\.\.\/\.\.\/\.\.\/(lib\/hooks|api\/socket)|.*\.scss|\.\.\/(Home|GhostError)|\.\.\/\.\.\/boards\/Board|\.\/socket|\.\/useDiscovery|\.\/(Questions|Interview|Knowledge|Overview|QuestionOutline)|.*\.css)$/,
            },
            ({ path, importer }) =>
              path === 'semantic-ui-react' && importer.endsWith('Header.jsx')
                ? undefined
                : {
                    path: path.endsWith('socket') ? 'socket' : path,
                    namespace: 'fixture',
                  },
          );
          builder.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => {
            if (path.endsWith('socket'))
              return {
                contents: `
            window.calls = [];
            const events = new Map();
            window.emit = (name, data) => events.get(name)?.(data);
            const send = (url, data, headers) => new Promise((resolve,reject) => window.calls.push({url,data,headers,resolve,reject}));
            export default {isConnected:()=>true, get:send, post:send, on:(name,fn)=>events.set(name,fn), off:name=>events.delete(name)};`,
              };
            return {
              loader: 'jsx',
              resolveDir: fileURLToPath(new URL('.', import.meta.url)),
              contents: `
            import React from 'react';
            export const useTransitioning = () => undefined;
            export const useTranslation = () => [(key, options) => options?.defaultValue || key];
            export const Loader = () => 'loading';
            export const Button = 'button';
            export const DiscoveryProvider = ({children}) => children;
            const state = {item:{id:'d',title:'Registration',status:'draft',isMember:true}, topics:[{id:'topic'}],
              questions:[{id:'q',prompt:'Question?',topicId:'topic'}], members:[],answers:[]};
            export const useDiscovery = () => ({state,pendingDrafts:new Map()});
            export default function View(){return ${path === './QuestionOutline' ? 'null' : '<input aria-label="editor"/>'}}`,
            };
          });
        },
      },
    ],
  });
  script = bundle.outputFiles[0].text;
  browser = await chromium.launch();
});
after(async () => browser?.close());

async function open(t, path, renderFixed = false) {
  const page = await browser.newPage();
  t.after(() => page.close());
  page.setDefaultTimeout(3000);
  page.on('pageerror', (err) => assert.fail(err.message));
  await page.route('**/*', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<main></main>' }),
  );
  await page.goto(`http://localhost/planner${path}`);
  await page.addScriptTag({
    content: `window.BASE_PATH='/planner';window.renderFixed=${renderFixed};${script}`,
  });
  await page.waitForFunction(() => window.tabs);
  return page;
}

test('project-only identity, late parent, replace and history preserve query, hash and explicit target', async (t) => {
  const page = await open(t, '/');
  await page.evaluate(() => window.go('/projects/invited?tab=questions&questionId=q#target'));
  await page.waitForFunction(() => window.calls.length === 1);
  assert.equal(await page.locator('main').textContent(), 'loading');
  assert.deepEqual(await page.evaluate(() => [window.calls[0].url, window.calls[0].headers]), [
    '/projects/invited/tabs',
    { Authorization: 'Bearer token' },
  ]);
  await page.evaluate((item) => window.calls[0].resolve({ items: [item] }), discovery);
  await page.waitForURL('**/planner/discoveries/d?tab=questions&questionId=q#target');
  const editor = page.getByLabel('editor');
  await editor.fill('not submitted');
  await page.evaluate(() => window.index([{ projectId: 'invited', projectName: 'Race', id: 'd' }]));
  await page.waitForFunction(() => window.nameOfProject === 'Race');
  assert.equal(await editor.inputValue(), 'not submitted');
  assert.deepEqual(await page.evaluate(() => window.path), {
    projectId: 'invited',
    discoveryId: 'd',
  });
  await page.goBack();
  await page.waitForURL('**/planner/');
  await page.goForward();
  await page.waitForURL('**/planner/discoveries/d?tab=questions&questionId=q#target');
  await page.evaluate(() => window.index([]));
  await page.getByRole('alert').waitFor();
  assert.equal(await page.evaluate(() => window.path.projectId), null);
  assert.equal(await editor.count(), 0);
});

test('deletion ignores the stale first tab, retries temporary errors and replaces the deleted history entry', async (t) => {
  const page = await open(t, '/');
  await page.evaluate(() => {
    window.index([{ projectId: 'p', id: 'd', isManager: true }]);
    window.go('/discoveries/d?tab=overview&panel=settings');
  });
  await page.waitForFunction(() => window.calls.length === 1);
  await page.evaluate((items) => window.calls[0].resolve({ items }), [discovery, board]);
  await page.waitForFunction(() => window.tabs.items?.length === 2);
  await page.evaluate(() => window.finishDeletion());
  await page.waitForFunction(() => window.calls.length === 2);
  await page.evaluate(() => window.calls[1].reject({ status: 500 }));
  await page.getByText('Could not load this project.').waitFor();
  await page.getByRole('button').click();
  await page.evaluate((items) => window.calls[2].resolve({ items }), [board]);
  await page.waitForURL('**/planner/boards/b');
  assert.equal(await page.evaluate(() => window.history.state.usr), null);
  await page.goBack();
  await page.waitForURL('**/planner/');
});

test('deletion returns Home if the parent is inaccessible, including after retry', async (t) => {
  const page = await open(t, '/discoveries/d');
  await page.evaluate(() => window.finishDeletion());
  await page.waitForFunction(() => window.calls.length === 1);
  await page.evaluate(() => window.calls[0].reject({ status: 500 }));
  await page.getByText('Could not load this project.').waitFor();
  await page.getByRole('button').click();
  await page.evaluate(() => window.calls[1].reject({ status: 404 }));
  await page.waitForURL('**/planner/');
});

test('an empty project consumes the deletion fallback before a later external access loss', async (t) => {
  const page = await open(t, '/discoveries/d');
  await page.evaluate(() => window.finishDeletion());
  await page.waitForFunction(() => window.calls.length === 1);
  await page.evaluate(() => window.calls[0].resolve({ items: [] }));
  await page.getByText('Use + to create a board or discovery.').waitFor();
  assert.match(page.url(), /\/projects\/p$/);
  await page.waitForFunction(() => !window.history.state.usr?.afterDiscoveryDelete);
  await page.evaluate(() => {
    window.emit('projectTabsUpdate', { projectId: 'p' });
    window.calls.at(-1).reject({ status: 404 });
  });
  await page.getByText('common.projectNotFound').waitFor();
  assert.match(page.url(), /\/projects\/p$/);
});

test('failed and unavailable reads are retryable, empty state never selects a concurrent creation', async (t) => {
  const page = await open(t, '/projects/p');
  await page.evaluate(() => window.calls[0].reject({ code: 'E_NOT_FOUND' }));
  await page.getByText('common.projectNotFound').waitFor();
  await page.getByRole('button').click();
  await page.evaluate(() => window.calls[1].reject({ status: 500 }));
  await page.getByText('Could not load this project.').waitFor();
  await page.getByRole('button').click();
  await page.evaluate(() => window.calls[2].resolve({ items: [], revision: 0 }));
  await page.getByText('Use + to create a board or discovery.').waitFor();
  await page.evaluate((item) => {
    window.emit('projectTabsUpdate', { projectId: 'p' });
    window.calls[3].resolve({ items: [item], revision: 1 });
  }, board);
  await page.getByText('Choose a project tab.').waitFor();
  assert.match(page.url(), /\/projects\/p$/);
});

test('stale move reloads authoritative order, scoped updates and disconnect cannot leak a prior account', async (t) => {
  const page = await open(t, '/boards/b');
  await page.evaluate(
    (items) => window.calls[0].resolve({ items, revision: 0 }),
    [board, discovery],
  );
  await page.waitForFunction(() => window.tabs.revision === 0);
  await page.getByLabel('editor').fill('keep me');
  await page.evaluate(() => {
    window.emit('projectTabsUpdate', { projectId: 'elsewhere' });
    window.move = window.tabs.move(window.tabs.items[1], window.tabs.items[0]);
  });
  assert.deepEqual(await page.evaluate(() => [window.calls[1].url, window.calls[1].data]), [
    '/projects/p/tabs/move',
    {
      item: { type: 'discovery', id: 'd' },
      before: { type: 'board', id: 'b' },
      expectedRevision: 0,
    },
  ]);
  await page.evaluate(() => window.calls[1].reject({ status: 409 }));
  await page.evaluate(
    (items) => window.calls[2].resolve({ items, revision: 3 }),
    [discovery, board],
  );
  assert.equal(await page.evaluate(() => window.move), false);
  await page.waitForFunction(() => window.tabs.items[0].id === 'd');
  assert.equal(await page.getByLabel('editor').inputValue(), 'keep me');
  await page.evaluate(() => window.rename());
  await page.waitForFunction(() => window.calls.length === 4);
  await page.evaluate(() => window.patch({ socket: { isDisconnected: true } }));
  await page.waitForFunction(() => window.tabs.items === null);
  await page.evaluate(() =>
    window.patch({
      socket: { isDisconnected: false },
      auth: { userId: 'other', accessToken: 'other' },
    }),
  );
  await page.evaluate((items) => window.calls[3].resolve({ items, revision: 7 }), [board]);
  await page.waitForFunction(() => window.path.boardId === null);
  assert.equal(await page.evaluate(() => window.tabs.items), null);
});

test('card context survives a move to the end and reconnect reads the latest authorized order', async (t) => {
  const page = await open(t, '/cards/c');
  assert.deepEqual(await page.evaluate(() => window.path), {
    projectId: 'p',
    boardId: 'b',
    cardId: 'c',
  });
  await page.evaluate(
    (items) => window.calls[0].resolve({ items, revision: 1 }),
    [board, discovery],
  );
  await page.waitForFunction(() => window.tabs.revision === 1);
  await page.evaluate(() => {
    window.move = window.tabs.move(window.tabs.items[0], null);
  });
  assert.equal(await page.evaluate(() => window.calls[1].data.before), null);
  await page.evaluate(
    (items) => window.calls[1].resolve({ items, revision: 2 }),
    [discovery, board],
  );
  assert.equal(await page.evaluate(() => window.move), true);
  await page.waitForFunction(() => window.tabs.items[0].type === 'discovery');
  await page.evaluate(() => window.patch({ socket: { isDisconnected: true } }));
  await page.waitForFunction(() => window.tabs.items === null);
  await page.evaluate(() => window.patch({ socket: { isDisconnected: false } }));
  await page.waitForFunction(() => window.calls.length === 3);
  await page.evaluate((items) => window.calls[2].resolve({ items, revision: 3 }), [board]);
  await page.waitForFunction(() => window.tabs.revision === 3);
  assert.equal(await page.evaluate(() => window.tabs.items.length), 1);
  assert.match(page.url(), /\/cards\/c$/);
});

test('More options searches authorized names, preserves the current task and links directly to investigations', async (t) => {
  const page = await open(t, '/discoveries/d?tab=questions&questionId=q');
  await page.evaluate(() =>
    window.index([
      {
        id: 'd',
        title: 'Registration',
        projectName: 'Race',
        projectId: 'p',
        status: 'active',
        unreadCount: 2,
        progress: { resolved: 1, total: 2 },
      },
      { id: 'r', title: 'Results', projectName: 'League', projectId: 'l', status: 'archived' },
    ]),
  );
  const more = page.getByRole('button', { name: 'discovery.workspaceMore' });
  await more.click();
  await page.getByText('discovery.switchDiscovery').click();
  const search = page.getByRole('searchbox');
  await search.fill('league');
  assert.equal(await page.getByRole('link', { name: /Results/ }).count(), 1);
  assert.equal(await page.getByRole('link', { name: /Registration/ }).count(), 0);
  await search.press('Escape');
  await page.waitForFunction(
    () => document.activeElement?.getAttribute('aria-label') === 'discovery.workspaceMore',
  );
  await more.click();
  await page.getByText('discovery.switchDiscovery').click();
  await search.fill('regist');
  await page.getByRole('link', { name: /Registration/ }).click();
  assert.match(page.url(), /\/discoveries\/d\?tab=questions&questionId=q$/);
  await more.click();
  await page.getByText('discovery.switchDiscovery').click();
  assert.equal(await page.locator('a[href="/planner/discoveries"]').count(), 0);
  await page.getByRole('link', { name: /Results/ }).click();
  await page.waitForURL(({ pathname }) => pathname === '/planner/discoveries/r');
});

test('one project strip on boards and Discoveries; identity alone never enables controls', async (t) => {
  const page = await open(t, '/boards/b', true);
  await page.getByText('BoardActions', { exact: true }).waitFor();
  const edit = page.getByRole('button', { name: 'action.enableEditMode' });
  await edit.waitFor();
  await page.evaluate(() => {
    window.index([
      { projectId: 'p', id: 'd', projectName: 'Planner', isManager: true },
      { projectId: 'only', id: 'r', projectName: 'Invited' },
    ]);
    window.go('/discoveries/d?tab=questions&questionId=q');
  });
  await page.waitForFunction(() => window.path.discoveryId === 'd');
  assert.equal(await page.getByText('Boards', { exact: true }).count(), 1);
  assert.equal(await page.getByText('BoardActions', { exact: true }).count(), 0);
  assert.equal(await page.locator('a[href="/planner/discoveries"]').count(), 0);
  await edit.click();
  await page.getByRole('button', { name: 'common.openProjectSettings' }).waitFor();
  await page.evaluate(() => window.go('/discoveries/r'));
  await page.getByText('Invited', { exact: true }).waitFor();
  assert.equal(await page.getByText('Boards', { exact: true }).count(), 1);
  assert.equal(await page.getByRole('button', { name: /EditMode|openProjectSettings/ }).count(), 0);
});

test('a delayed landing does not replace a more recent direct link', async (t) => {
  const page = await open(t, '/projects/p');
  await page.evaluate(() => window.go('/discoveries/d?tab=knowledge'));
  await page.waitForFunction(() => window.path.discoveryId === 'd');
  await page.evaluate((item) => window.calls[0].resolve({ items: [item] }), board);
  await page.evaluate(() => window.index([{ projectId: 'p', projectName: 'Planner', id: 'd' }]));
  await page.waitForFunction(() => window.path.projectId === 'p');
  assert.match(page.url(), /\/discoveries\/d\?tab=knowledge$/);
});
