import { groupDiscoveries, interviewPath, markRead } from './inbox';

jest.mock('../../constants/Config', () => ({ BASE_PATH: '' }));

test('groups by Discovery, not title, and only reads through the displayed revision', async () => {
  const invite = { discoveryId: '1', title: 'Planning', revision: 1, type: 'invite' };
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

test('links directly to an interview or the relevant question', () => {
  expect(interviewPath({ discoveryId: '42' })).toBe('/discoveries/42?tab=interview');
  expect(interviewPath({ discoveryId: '42', questionId: 'q&1' })).toBe(
    '/discoveries/42?tab=interview&questionId=q%261',
  );
});
