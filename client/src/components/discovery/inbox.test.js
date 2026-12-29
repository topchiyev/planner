import { createInstance } from 'i18next';

import discovery from '../../locales/en-US/discovery';
import { alertLabel, groupDiscoveries, interviewPath, markRead } from './inbox';

jest.mock('../../constants/Config', () => ({ BASE_PATH: '/planner' }));

test('groups by Discovery, not title, and only reads through the displayed revision', async () => {
  const invite = {
    discoveryId: '1',
    title: 'Planning',
    revision: 1,
    type: 'invite',
  };
  const publish = { ...invite, revision: 3, type: 'publish', count: 12 };
  const other = { ...invite, discoveryId: '2', revision: 9 };
  const items = [publish, other, invite];
  const groups = groupDiscoveries(items);
  expect(groups).toHaveLength(2);
  expect(groups[0].alerts).toEqual([publish, invite]);

  items.push({ ...publish, revision: 4 });
  const socket = { post: jest.fn() };
  const headers = { Authorization: 'Bearer test' };
  await markRead(socket, headers, groups[0]);
  expect(socket.post).toHaveBeenCalledTimes(1);
  expect(socket.post).toHaveBeenCalledWith(
    '/discovery-notifications/1/read',
    { throughRevision: 3 },
    headers,
  );
});

test('mixed attention events retain recipient links, counts and the displayed watermark', async () => {
  const i18n = createInstance();
  await i18n.init({
    lng: 'en',
    resources: { en: { translation: { discovery } } },
  });
  const base = { discoveryId: '4', title: 'Planning', count: 1 };
  const items = [
    { ...base, revision: 6, type: 'assign', count: 7, questionId: 'a' },
    { ...base, revision: 8, type: 'clarify', questionId: 'b' },
    { ...base, revision: 4, type: 'publish', questionId: 'c' },
  ];
  const [group] = groupDiscoveries(items);
  expect(group.throughRevision).toBe(8);
  const label = (item) => alertLabel(i18n.t.bind(i18n), item);
  expect(group.alerts.map(label)).toEqual([
    'You were asked to answer 7 questions',
    'You were asked to clarify 1 question',
    'Questions published: 1',
  ]);
  expect(label({ ...items[0], count: 1 })).toBe('You were asked to answer 1 question');
  expect(label({ ...items[1], count: 2 })).toBe('You were asked to clarify 2 questions');
  expect(group.alerts.map(interviewPath)).toEqual([
    '/planner/discoveries/4?tab=interview&questionId=a',
    '/planner/discoveries/4?tab=interview&questionId=b',
    '/planner/discoveries/4?tab=interview&questionId=c',
  ]);
});

test('links directly to an interview or the relevant question', () => {
  expect(interviewPath({ discoveryId: '42' })).toBe('/planner/discoveries/42?tab=interview');
  expect(interviewPath({ discoveryId: '42', questionId: 'q&1' })).toBe(
    '/planner/discoveries/42?tab=interview&questionId=q%261',
  );
});
