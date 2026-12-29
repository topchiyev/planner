const assert = require('node:assert/strict');
const request = require('supertest');
const { workspaceTools, get } = require('../../../mcp/workspace-tools');
const { account, fixture } = require('../../helpers/discovery');
const { execute, list } = require('../../../discovery');
const { collection, transaction } = require('../../../db/mongo');
const { getWorkspaceReadScope, getProjectReadScope } = require('../../../utils/workspace-access');

const auth = async (user) => {
  const { token } = sails.helpers.utils.createJwtToken(user.id, new Date(), 3600);
  await Session.qm.createOne({ userId: user.id, accessToken: token, remoteAddress: '127.0.0.1' });
  return { Authorization: `Bearer ${token}` };
};

describe('Discovery permissions and transaction boundaries', function suite() {
  this.timeout(30000);

  it('distinguishes partial scopes, administrators and nonmember managers', async () => {
    const { member, other, project, discoveryId, read, run } = await fixture();
    const admin = await account('Administrator', User.Roles.ADMIN);
    const { board } = await Board.qm.createOne(
      { name: 'Access', projectId: project.id, position: 1 },
      { user: other },
    );
    assert.equal((await getProjectReadScope(member, project)).allowed, false);
    assert.deepEqual((await getWorkspaceReadScope(member)).discoveryProjectIds, [project.id]);
    assert.deepEqual(
      (await list(member, { projectId: project.id })).items.map((item) => item.id),
      [discoveryId],
    );
    assert.equal(
      (await getWorkspaceReadScope(other)).partialBoards.some((b) => b.id === board.id),
      true,
    );
    await assert.rejects(read(other), { status: 404 });
    const outsider = await account('Not a manager', User.Roles.PROJECT_OWNER);
    await assert.rejects(read(outsider), { status: 404 });
    assert.equal((await read(admin)).item.isManager, false);
    assert.equal((await read(admin)).item.isMember, false);
    await assert.rejects(run('saveTopic', { title: 'No membership' }, admin), { status: 403 });
    await ProjectManager.qm.createOne({ userId: other.id, projectId: project.id });
    assert.equal((await read(other)).item.isManager, true);
    await assert.rejects(run('saveTopic', { title: 'No membership' }, other), { status: 403 });
  });

  it('reveals only project identity through MCP and never a roster or the project description', async () => {
    const { manager, member, project, run } = await fixture();
    const grant = { user: member, id: 'shell' };
    const call = (name, args) => workspaceTools.find((tool) => tool.name === name).run(grant, args);
    await Project.qm.updateOne(project.id, { description: 'Private project detail' });
    const row = await get(member, 'project', project.id);
    assert.deepEqual(Object.keys(row).sort(), ['id', 'name', 'url']);
    const page = await call('list_records', { type: 'project', limit: 10 });
    assert.deepEqual(page.items, [row]);
    const search = await call('search', { query: project.name, includeContent: true });
    assert.equal(
      search.results.find((hit) => hit.id === `project:${project.id}`).text,
      project.name,
    );
    await assert.rejects(
      call('read_record_text', { type: 'project', id: project.id, field: 'description' }),
    );
    const owner = await ProjectManager.qm.getOneByProjectIdAndUserId(project.id, manager.id);
    await assert.rejects(get(member, 'project_manager', owner.id));
    await assert.rejects(
      call('list_records', {
        type: 'project_manager',
        parent: { type: 'project', id: project.id },
        limit: 10,
      }),
    );
    await run('removeMember', { userId: member.id });
    await assert.rejects(get(member, 'project', project.id));
  });

  it('isolates revisions on rollback and rejects the second simultaneous writer', async () => {
    const { manager, member, read, discoveryId, run } = await fixture();
    const start = (await read()).item.revision;
    const versions = collection('discovery_version');
    const before = await versions.countDocuments({ discoveryId });
    await assert.rejects(
      transaction(async () => {
        await execute(
          manager,
          discoveryId,
          'saveTopic',
          { title: 'Rolled back' },
          { expectedRevision: start },
        );
        throw new Error('Cancel');
      }),
      /Cancel/,
    );
    assert.equal((await read()).topics.length, 0);
    assert.equal(await versions.countDocuments({ discoveryId }), before);
    const outcomes = await Promise.allSettled(
      [manager, member].map((user) =>
        execute(
          user,
          discoveryId,
          'saveTopic',
          { title: user.name },
          { channel: 'mcp', expectedRevision: start },
        ),
      ),
    );
    assert.equal(outcomes.filter((o) => o.status === 'fulfilled').length, 1);
    assert.equal(outcomes.find((o) => o.status === 'rejected').reason.status, 409);
    const changes = await read(manager, { view: 'changes', afterRevision: start });
    assert.equal(changes.items.length, 1);
    const [event] = changes.items;
    assert.equal(event.channel, 'mcp');
    assert.equal(event.revision, start + 1);
    assert.equal(event.record.title, event.userId === manager.id ? manager.name : member.name);
    await run('removeMember', { userId: member.id });
    const { items } = await read(manager, { view: 'changes', afterRevision: start + 1 });
    assert.equal(items[0].kind, 'member');
    assert.equal(items[0].record, null);
  });

  it('pages only saved question IDs in the current member and Discovery scope', async () => {
    const { manager, member, discoveryId, run } = await fixture();
    const api = request(sails.hooks.http.app);
    const url = `/api/discoveries/${discoveryId}/drafts`;
    const headers = await auth(member);
    const page = (query) => api.get(url).set(headers).query(query);
    const ids = Array.from({ length: 101 }, (_, i) => `q${String(i).padStart(3, '0')}`);
    const scope = { discoveryId, userId: member.id };
    const saved = {
      ...scope,
      version: 7,
      baseAnswerRevision: 3,
      content: { promptVersion: 1, text: 'Private', fileIds: ['staged'] },
    };
    await collection('discovery_draft').insertMany([
      ...ids.map((questionId) => ({ ...saved, questionId })).reverse(),
      { ...scope, questionId: 'consumed', version: 9 },
      { ...saved, userId: manager.id, questionId: 'another-member' },
      { ...saved, discoveryId: 'another', questionId: 'another-discovery' },
    ]);

    await page({}).expect(200, { items: ids.slice(0, 50), next: ids[49] });
    const first = await page({ limit: 100 })
      .expect('Cache-Control', 'private, no-store')
      .expect(200, { items: ids.slice(0, 100), next: ids[99] });
    const after = first.body.next;
    await page({ after, limit: 1 }).expect(200, { items: [ids[100]] });
    await page({ after: ids[100] }).expect(200, { items: [] });
    await run('removeMember', { userId: member.id });
    await page({ after }).expect(404);
    await run('removeMember', { userId: manager.id });
    await api
      .get(url)
      .set(await auth(manager))
      .query({ after })
      .expect(403);
  });

  it('requires a browser session, strict page parameters and Active status for draft IDs', async () => {
    const { manager, project, discoveryId, run } = await fixture();
    const api = request(sails.hooks.http.app);
    const url = `/api/discoveries/${discoveryId}`;
    const headers = await auth(manager);
    const page = () => api.get(`${url}/drafts`).set(headers);
    const apiKey = 'same-account-key';
    await User.qm.updateOne(manager.id, { apiKeyHash: sails.helpers.utils.hash(apiKey) });
    await api.get(`${url}/drafts`).expect(401);
    await api.get(url).set('X-Api-Key', apiKey).expect(200);
    await api.get(`${url}/drafts`).set('X-Api-Key', apiKey).expect(404);
    await page().expect(200, { items: [] });
    await Promise.all(
      [
        'userId=me',
        'after=',
        'after=a.b',
        'limit=0',
        'limit=101',
        'limit=1.5',
        'limit=1&limit=2',
      ].map((query) => page().query(query).expect(400)),
    );

    const { id } = await execute(manager, null, 'create', {
      projectId: project.id,
      title: 'Draft',
    });
    await api.get(`/api/discoveries/${id}/drafts`).set(headers).expect(409);
    await run('settings', { status: 'completed' });
    await page().expect(409);
    await run('settings', { status: 'archived' });
    await page().expect(409);
  });

  it('serves authenticated workspace actions, isolates browser drafts and requires deletion confirmation', async () => {
    const { manager, member, other, project } = await fixture();
    const api = request(sails.hooks.http.app);
    const owner = await auth(manager);
    const invitee = await auth(member);
    const outsider = await auth(other);
    const {
      body: { id, revision },
    } = await api
      .post('/api/discoveries')
      .set(owner)
      .send({ projectId: project.id, title: 'Registration' })
      .expect(200);
    const url = `/api/discoveries/${id}`;
    const call = (action, data, expectedRevision, headers = owner) =>
      api.post(`${url}/commands`).set(headers).send({ action, data, expectedRevision });
    await api.get(url).set(outsider).expect(404);
    await call('addMember', { userId: member.id }, revision).expect(200);
    await call('settings', { status: 'active' }, revision + 1, invitee).expect(403);
    await call('settings', { status: 'active' }, revision + 1).expect(200);
    const topic = await call('saveTopic', { title: 'Costs' }, revision + 2, invitee).expect(200);
    const q = await call(
      'saveQuestion',
      { type: 'text', prompt: 'Who pays?', topicId: topic.body.result.id },
      revision + 3,
    ).expect(200);
    const questionId = q.body.result.id;
    await call('publish', { questionIds: [questionId] }, revision + 4).expect(200);
    const draftUrl = `${url}/drafts/${questionId}`;
    await api
      .put(draftUrl)
      .set(invitee)
      .send({ version: 0, content: { promptVersion: 1, text: 'Private draft' } })
      .expect(200);
    await api
      .get(`${url}/drafts`)
      .set(invitee)
      .expect(200, { items: [questionId] });
    await api.get(`${url}/drafts`).set(owner).expect(200, { items: [] });
    assert.equal((await api.get(draftUrl).set(owner).expect(200)).body.item, null);
    assert.equal(
      (await api.get(draftUrl).set(invitee).expect(200)).body.item.content.text,
      'Private draft',
    );
    assert.equal((await api.get(url).set(owner).expect(200)).body.item.revision, revision + 5);
    const deletion = { confirm: true, expectedRevision: revision + 5 };
    await api.delete(url).set(invitee).send(deletion).expect(403);
    await api
      .delete(url)
      .set(owner)
      .send({ ...deletion, confirm: false })
      .expect(400);
    await api.delete(url).set(owner).send(deletion).expect(200);
    await api.get(url).set(owner).expect(404);
    // eslint-disable-next-line no-restricted-syntax
    for (const kind of ['draft', 'version', 'member', 'alert', 'question']) {
      // eslint-disable-next-line no-await-in-loop
      assert.equal(await collection(`discovery_${kind}`).countDocuments({ discoveryId: id }), 0);
    }
  });
});
