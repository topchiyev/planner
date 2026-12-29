const assert = require('node:assert/strict');

const { collection } = require('../../../db/mongo');
const { execute } = require('../../../discovery');
const inbox = require('../../../discovery/inbox');
const { account, fixture } = require('../../helpers/discovery');

const action = 'setMemberRoleDescription';
const membership = (discoveryId, userId) =>
  collection('discovery_member').findOne({ discoveryId, userId });

describe('Discovery participant role descriptions', function suite() {
  this.timeout(30000);

  it('accepts trimmed plain text in Draft, Active and Completed, then freezes it', async () => {
    const { manager, project } = await fixture();
    const { id, revision } = await execute(manager, null, 'create', {
      projectId: project.id,
      title: 'Preparation',
    });
    const userId = manager.id;
    const write = (command, data, expectedRevision) =>
      execute(manager, id, command, data, { expectedRevision });
    const text = `<b>Rules</b>\n${'😀'.repeat(987)}`;
    const draft = await write(action, { userId, roleDescription: `  ${text}\t` }, revision);
    assert.deepEqual(draft.result, { id: userId });
    assert.equal((await membership(id, userId)).roleDescription, text);
    const active = await write('settings', { status: 'active' }, draft.revision);
    const edit = await write(action, { userId, roleDescription: 'Active' }, active.revision);
    const completed = await write('settings', { status: 'completed' }, edit.revision);
    const data = { userId, roleDescription: 'Completed' };
    const saved = await write(action, data, completed.revision);
    const archived = await write('settings', { status: 'archived' }, saved.revision);
    await assert.rejects(write(action, { userId, roleDescription: '' }, archived.revision), {
      status: 409,
    });
    assert.equal((await membership(id, userId)).roleDescription, 'Completed');
  });

  it('rejects invalid fields and missing members without advancing the head or joining', async () => {
    const { read, run, member, other, discoveryId } = await fixture();
    const { revision } = (await read()).item;
    const userId = member.id;
    const invalid = [
      { userId },
      { roleDescription: '' },
      { userId: { $ne: null }, roleDescription: '' },
      { userId, roleDescription: null },
      { userId, roleDescription: 12 },
      { userId, roleDescription: '😀'.repeat(1001) },
      { userId, roleDescription: 'Text', role: 'manager' },
    ];
    // eslint-disable-next-line no-restricted-syntax
    for (const data of invalid) {
      // eslint-disable-next-line no-await-in-loop
      await assert.rejects(run(action, data), { status: 400 });
    }
    await assert.rejects(run(action, { userId: other.id, roleDescription: 'Absent' }), {
      status: 404,
    });
    assert.equal(await membership(discoveryId, other.id), null);
    assert.equal((await read()).item.revision, revision);
  });

  it('allows a nonmember manager without invitation rights and the participant, not peers or readers', async () => {
    const { project, member, other, run, read, discoveryId } = await fixture();
    const admin = await account('Reader', User.Roles.ADMIN);
    const peer = await account('Peer');
    await run('addMember', { userId: peer.id });
    const userId = member.id;
    const data = { userId, roleDescription: 'Registration' };
    await assert.rejects(run(action, data, peer), { status: 403 });
    await assert.rejects(run(action, data, admin), { status: 403 });
    const { project: elsewhere } = await fixture();
    await ProjectManager.qm.createOne({ projectId: elsewhere.id, userId: other.id });
    await assert.rejects(run(action, data, other), { status: 404 });
    const grant = { projectId: project.id, userId: other.id };
    await ProjectManager.qm.createOne(grant);
    assert.equal((await read(other)).item.canInvite, false);
    const events = [];
    const { broadcast } = sails.sockets;
    sails.sockets.broadcast = (...args) => events.push(args);
    try {
      assert.deepEqual(await run(action, data, other), { id: userId });
    } finally {
      sails.sockets.broadcast = broadcast;
    }
    assert.equal((await read(other)).item.isMember, false);
    [member, other, admin].forEach((user) => {
      const updates = events.filter(([room]) => room === `user:${user.id}`);
      assert.deepEqual(updates, [[`user:${user.id}`, 'discoveryUpdate', {}]]);
    });
    await run(action, { userId, roleDescription: 'Revised' }, member);
    assert.equal((await membership(discoveryId, userId)).roleDescription, 'Revised');
    await run('addMember', { userId: other.id });
    await ProjectManager.qm.delete(grant);
    await assert.rejects(run(action, data, other), { status: 403 });
  });

  it('journals the full member at the new head and marks clears without changing identity', async () => {
    const { manager, member, discoveryId, run, read } = await fixture();
    const userId = member.id;
    const before = await membership(discoveryId, userId);
    const { revision } = (await read()).item;
    await run(action, { userId, roleDescription: 'Rules' }, manager, { channel: 'mcp' });
    await run(action, { userId, roleDescription: ' \n\t' }, member);
    const events = await collection('discovery_version')
      .find({ discoveryId, revision: { $gt: revision } })
      .sort({ revision: 1 })
      .toArray();
    assert.equal(events.length, 2);
    const { _id: id, ...fields } = before;
    events.forEach((event, index) => {
      assert.equal(event.kind, 'member');
      assert.equal(event.entityId, id);
      assert.equal(event.memberChange, 'roleDescription');
      assert.equal(event.revision, revision + index + 1);
      assert.equal(event.userId, index ? userId : manager.id);
      assert.equal(event.channel, index ? 'browser' : 'mcp');
      assert.deepEqual(event.record, {
        id,
        ...fields,
        updatedAt: event.createdAt,
        ...(!index && { roleDescription: 'Rules' }),
      });
    });
    assert.deepEqual(await membership(discoveryId, userId), {
      ...before,
      updatedAt: events[1].createdAt,
    });
  });

  it('commits only one concurrent save and never carries an edit into a new membership', async () => {
    const { manager, member, discoveryId, read, run } = await fixture();
    const userId = member.id;
    const { revision } = (await read()).item;
    const results = await Promise.allSettled(
      [manager, member].map((actor) =>
        execute(
          actor,
          discoveryId,
          action,
          { userId, roleDescription: actor.name },
          { expectedRevision: revision },
        ),
      ),
    );
    const winner = results.findIndex((result) => result.status === 'fulfilled');
    assert.notEqual(winner, -1);
    assert.equal(results[1 - winner].reason.status, 409);
    const original = await membership(discoveryId, userId);
    assert.equal(original.roleDescription, [manager, member][winner].name);
    const expectedRevision = revision + 1;
    assert.equal((await read()).item.revision, expectedRevision);
    await run('removeMember', { userId });
    await assert.rejects(run(action, { userId, roleDescription: 'Absent' }, member), {
      status: 404,
    });
    await run('addMember', { userId });
    await assert.rejects(
      run(action, { userId, roleDescription: 'Stale' }, member, { expectedRevision }),
      { status: 409 },
    );
    const replacement = await membership(discoveryId, userId);
    assert.notEqual(replacement._id, original._id);
    assert.notEqual(replacement.revision, original.revision);
    assert.ok(!Object.hasOwn(replacement, 'roleDescription'));
  });

  it('preserves directed work, coverage, pending responses and unread groups without alerts', async () => {
    const { run, read, member, discoveryId } = await fixture();
    const userId = member.id;
    const { id: topicId } = await run('saveTopic', { title: 'Entry' });
    const draft = (prompt) => ({
      action: 'saveQuestion',
      data: { topicId, type: 'text', prompt, respondents: { mode: 'selected', userIds: [userId] } },
    });
    const [one, two] = await run('batch', { items: [draft('When?'), draft('Where?')] });
    await run('publish', { questionIds: [one.id, two.id] });
    await run('answer', { questionId: one.id, promptVersion: 1, text: 'Today' }, member);
    const work = async () => {
      const { questions, answers, item } = await read(member);
      return {
        questions,
        answers,
        isManager: item.isManager,
        pending: (await read(member, { view: 'pending' })).items,
        unread: (await inbox.list(member)).items,
        alerts: await collection('discovery_alert').countDocuments({ discoveryId }),
      };
    };
    const before = await work();
    assert.equal(before.pending[0].questions[0].questionId, two.id);
    assert.equal(before.unread.find((item) => item.type === 'publish').count, 2);
    assert.equal(before.questions.find((q) => q.id === one.id).coverage.expected[0].answered, true);
    await run(action, { userId, roleDescription: 'Project manager' });
    assert.deepEqual(await work(), before);
  });
});
