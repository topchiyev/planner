const assert = require('node:assert/strict');

const { fixture } = require('../../helpers/discovery');
const discovery = require('../../../discovery');

const capture = (run) => run('snapshot', { title: 'Review', reason: 'Audit', summary: 'Roles' });
const edit = 'setMemberRoleDescription';
const roleDescription = 'Registration rules\n<Late entries>';

describe('Discovery participant description history', function suite() {
  this.timeout(20000);

  it('keeps captured text separate from live, legacy and other Discovery memberships', async () => {
    const { run, read, manager, member, other, project } = await fixture();
    const userId = member.id;
    const blank = { id: userId, name: member.name };
    const saved = { ...blank, roleDescription };
    const second = await discovery.execute(manager, null, 'create', {
      projectId: project.id,
      title: 'Integration',
    });
    await discovery.execute(
      manager,
      second.id,
      'addMember',
      { userId },
      { expectedRevision: second.revision },
    );
    const check = async (expected, snapshotId) => {
      const state = await read(member, snapshotId ? { view: 'snapshot', snapshotId } : {});
      const page = await read(member, { view: 'records', section: 'members', snapshotId });
      const person = ({ id }) => id === userId;
      assert.deepEqual(state.members.find(person), expected);
      assert.deepEqual(page.items.find(person), expected);
    };
    const start = await capture(run);
    await run(edit, { userId, roleDescription });
    await check({ ...saved, eligible: true });
    const separate = await discovery.read(member, second.id);
    const participant = separate.members.find(({ id }) => id === userId);
    assert.deepEqual(participant, { ...blank, eligible: true });
    const end = await capture(run);
    await run(edit, { userId, roleDescription: '' }, member);
    await check({ ...blank, eligible: true });
    await check(blank, start.id);
    await check(saved, end.id);
    const query = { view: 'compare', snapshotId: start.id };
    const diff = await read(manager, { ...query, toSnapshotId: end.id });
    assert.deepEqual(diff.counts, { total: 1, updated: 1 });
    assert.deepEqual(diff.items, [
      { kind: 'member', entityId: userId, change: 'updated', before: blank, after: saved },
    ]);
    assert.deepEqual((await read(manager, query)).counts, { total: 0 });
    await assert.rejects(read(other, { view: 'snapshot', snapshotId: end.id }), { status: 404 });
  });

  it('identifies a nonmember manager clear in one poll and in public member history', async () => {
    const { run, read, manager, member } = await fixture();
    const userId = member.id;
    await run('removeMember', { userId: manager.id });
    await run(edit, { userId, roleDescription }, member);
    const { item } = await read();
    await run(edit, { userId, roleDescription: ' ' }, manager, { channel: 'mcp' });
    const poll = await read(member, { view: 'changes', afterRevision: item.revision, limit: 1 });
    const history = await read(member, { view: 'history', kind: 'member', entityId: userId });
    const [join, set, clear] = history.items;
    assert.equal(join.memberChange, undefined);
    assert.equal(set.memberChange, 'roleDescription');
    assert.equal(set.userId, userId);
    assert.equal(set.channel, 'browser');
    assert.deepEqual(set.record, { id: userId, roleDescription });
    assert.deepEqual(poll.items, [clear]);
    assert.equal(poll.next, null);
    assert.equal(clear.revision, item.revision + 1);
    assert.equal(clear.entityId, userId);
    assert.equal(clear.memberChange, 'roleDescription');
    assert.equal(clear.userId, manager.id);
    assert.equal(clear.channel, 'mcp');
    assert.deepEqual(clear.record, { id: userId });
  });

  it('counts edits off page and detects replacements with identical text', async () => {
    const { run, read, manager, member } = await fixture();
    const userId = member.id;
    const topic = await run('saveTopic', {
      title: 'Fees',
      defaultRespondents: { mode: 'selected', userIds: [userId] },
    });
    await run(edit, { userId, roleDescription });
    const start = await capture(run);
    await run(edit, { userId, roleDescription: 'Fees' });
    await run(edit, { userId: manager.id, roleDescription: 'Approvals' });
    const middle = await capture(run);
    const query = { view: 'compare', snapshotId: start.id, toSnapshotId: middle.id, limit: 1 };
    const first = await read(manager, query);
    assert.deepEqual(first.counts, { total: 2, updated: 2 });
    assert(first.next);
    const last = await read(manager, { ...query, after: first.next });
    assert.deepEqual(last.counts, first.counts);
    assert.equal(last.next, null);
    const edits = [...first.items, ...last.items];
    assert.deepEqual(
      edits.map(({ entityId }) => entityId),
      [manager.id, userId].sort(),
    );
    assert.equal(edits.find(({ entityId }) => entityId === userId).after.roleDescription, 'Fees');
    await run('removeMember', { userId });
    await run('addMember', { userId });
    await run(edit, { userId, roleDescription });
    const diff = await read(manager, { view: 'compare', snapshotId: start.id });
    assert.deepEqual(diff.counts, { total: 2, updated: 1, replaced: 1 });
    const person = { id: userId, name: member.name, roleDescription };
    assert.deepEqual(
      diff.items.find(({ entityId }) => entityId === userId),
      {
        kind: 'member',
        entityId: userId,
        change: 'replaced',
        before: person,
        after: person,
      },
    );
    const unavailable = async (snapshotId) => {
      const page = await read(manager, { view: 'records', section: 'topics', snapshotId });
      return page.items.find(({ id }) => id === topic.id).defaultRespondents.unavailableUserIds;
    };
    assert.deepEqual(await unavailable(middle.id), []);
    assert.deepEqual(await unavailable(), [userId]);
  });
});
