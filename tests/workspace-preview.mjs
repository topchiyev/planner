// Local-only, throwaway synthetic workspace for UI review. Run after npm run build.
import { once } from 'node:events';
import { createServer, request } from 'node:http';
import { cp } from 'node:fs/promises';
import { join } from 'node:path';
import { password, proxyHeaders } from './support/account-fixture.mjs';
import { withFixtureMongo } from './support/fixture-mongo.ts';
import { fixtureId, ids, makeWorkspaceAccessFixture } from './support/workspace-access-fixture.mjs';
import { previewBacklog, seedWideKanban, wideList } from './support/kanban-ux-fixture.mjs';

await withFixtureMongo(async (mongo) => {
  let fixture;
  let origin;
  const server = createServer((incoming, reply) => {
    if (!fixture || incoming.headers.host !== new URL(origin).host) { reply.writeHead(503).end(); return; }
    const upstream = request({ socketPath: fixture.socketPath, path: incoming.url, method: incoming.method,
      headers: { ...incoming.headers, ...proxyHeaders(origin) } }, (response) => {
      reply.writeHead(response.statusCode, response.headers);
      reply.flushHeaders();
      response.pipe(reply);
    });
    upstream.once('error', () => reply.destroy());
    reply.once('close', () => upstream.destroy());
    incoming.pipe(upstream);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
  try {
    const frontendRoot = join(mongo.directory, 'frontend');
    await cp(new URL('../apps/frontend/dist/', import.meta.url), frontendRoot, { recursive: true });
    fixture = await makeWorkspaceAccessFixture(mongo, { browserOrigin: origin, frontendRoot });
    await seedWideKanban(fixture);
    for (const [index, name] of previewBacklog.entries()) {
      await fixture.insert('cards', fixtureId(19300 + index), { boardId: ids.privateBoard, listId: wideList, name,
        rank: String((index + 32) * 1024), kind: 'board', type: 'project' });
    }
    const set = (table, id, fields) => fixture.db.collection(table).updateOne({ ...fixture.scope, id }, { $set: fields });
    await set('projects', ids.privateProject, { name: 'Studio North' });
    await set('projects', ids.sharedProject, { name: 'Team Operations' });
    await set('boards', ids.privateBoard, { name: 'Website launch' });
    await set('boards', ids.sharedBoard, { name: 'Team roadmap' });
    await set('users', ids.firstEditor, { name: 'Sam Rivera' });
    await set('cards', ids.activeCard, { name: 'Map the first-run experience', description:
      'Outline the first five minutes for a new workspace. Keep the primary action obvious and make the empty state useful.' });
    for (const [index, title] of ['Write the release brief', 'Review navigation labels', 'Set up usability interviews',
      'Inventory design components', 'Review the mobile layout', 'Pick the launch milestones', 'Approve dashboard copy',
      'Triage launch feedback'].entries()) {
      const closed = index > 5;
      const listId = closed ? ids.privateClosedList : index < 3 ? ids.privateActiveList : fixtureId(19001);
      await fixture.insert('cards', fixtureId(19200 + index), { boardId: ids.privateBoard, listId, name: title,
        rank: String((index + 2) * 1024), kind: 'board', type: 'project', closed });
    }
    console.log(JSON.stringify({ origin, board: `${origin}/boards/${ids.privateBoard}?view=kanban`,
      card: `${origin}/boards/${ids.privateBoard}/cards/${ids.activeCard}?view=kanban`,
      email: 'first-editor@planner.invalid', password }));
    await new Promise((resolve) => {
      process.once('SIGINT', resolve);
      process.once('SIGTERM', resolve);
    });
  } finally {
    await new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
    await fixture?.close();
  }
});
