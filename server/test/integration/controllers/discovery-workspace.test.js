const assert = require('node:assert/strict');

const { execute, read: readDiscovery } = require('../../../discovery');
const { fixture } = require('../../helpers/discovery');

const boardList = async (projectId) => {
  const board = await Board.create({ name: 'Board', projectId, position: 100 }).fetch();
  const list = await List.create({
    boardId: board.id,
    type: List.Types.ACTIVE,
    position: 100,
    name: 'List',
  }).fetch();
  return { boardId: board.id, listId: list.id };
};

describe('Discovery workspace commands', function suite() {
  this.timeout(30000);

  it('prepares in draft with creator membership and requires activation before publishing', async () => {
    const { project, manager } = await fixture();
    const { id } = await execute(
      manager,
      null,
      'create',
      { projectId: project.id, title: 'Draft' },
      { channel: 'browser' },
    );
    const run = async (action, data) => {
      const current = await readDiscovery(manager, id);
      return execute(manager, id, action, data, {
        channel: 'browser',
        expectedRevision: current.item.revision,
      });
    };
    const created = await readDiscovery(manager, id);
    assert.equal(created.item.isMember, true);
    assert.equal(created.item.status, 'draft');
    const { result: topic } = await run('saveTopic', { title: 'Brief', position: 100 });
    const { result: question } = await run('saveQuestion', {
      topicId: topic.id,
      prompt: 'Who?',
      type: 'text',
      position: 100,
    });
    const publish = { questionIds: [question.id] };
    await assert.rejects(run('publish', publish));
    await assert.rejects(run('settings', { status: 'completed' }));
    await run('settings', { status: 'active' });
    await run('publish', publish);
  });

  it('limits administration, supports leave, removal and manager self-join', async () => {
    const { manager, member, other, run, read } = await fixture();
    const invite = { userId: other.id };
    await assert.rejects(run('addMember', invite, member));
    await assert.rejects(run('removeMember', { userId: manager.id }, member));
    await assert.rejects(run('settings', { title: 'Denied' }, member));
    await run('addMember', invite);
    assert.equal((await read(other)).item.isMember, true);
    await assert.rejects(run('addMember', invite));
    await run('removeMember', invite);
    await assert.rejects(read(other));
    await assert.rejects(run('addMember', invite, other));
    await run('removeMember', { userId: member.id }, member);
    await assert.rejects(read(member));
    await run('removeMember', { userId: manager.id });
    assert.equal((await read()).item.isMember, false);
    await assert.rejects(run('saveTopic', { title: 'Denied', position: 100 }));
    await run('addMember', { userId: manager.id });
    assert.equal((await read()).item.isMember, true);
  });

  it('allows a manager without invitation privileges to join only personally', async () => {
    const { manager, other, run } = await fixture();
    await run('removeMember', { userId: manager.id });
    await User.qm.updateOne(manager.id, { role: User.Roles.BOARD_USER });
    const current = await User.qm.getOneById(manager.id);
    await run('addMember', { userId: manager.id }, current);
    await assert.rejects(run('addMember', { userId: other.id }, current));
  });

  it('rejects inactive invitees, invalid IDs and inactive contributors without a revision', async () => {
    const { member, other, run, read } = await fixture();
    const { revision } = (await read()).item;
    await User.qm.updateOne(other.id, { isDeactivated: true });
    await assert.rejects(run('addMember', { userId: other.id }));
    await assert.rejects(run('addMember', { userId: { $ne: null } }));
    await User.qm.updateOne(member.id, { isDeactivated: true });
    await assert.rejects(read(member));
    await assert.rejects(run('saveTopic', { title: 'Denied', position: 100 }, member));
    assert.equal((await read()).item.revision, revision);
  });

  it('preserves outstanding work through completion and reopening, and freezes archives', async () => {
    const { member, run, read } = await fixture();
    await run('settings', {
      title: '  Test  ',
      objective: 'Why?',
      description: 'Brief',
      scope: 'Team',
    });
    const before = (await read()).item;
    assert.equal(before.title, 'Test');
    await assert.rejects(run('settings', { title: '   ' }));
    await assert.rejects(run('settings', { projectId: '1' }));
    await assert.rejects(run('settings', { status: 'draft' }));
    assert.equal((await read()).item.revision, before.revision);
    const topic = await run('saveTopic', { title: 'Context', position: 100 }, member);
    const question = await run(
      'saveQuestion',
      { topicId: topic.id, prompt: 'What?', type: 'text', position: 100 },
      member,
    );
    await run('publish', { questionIds: [question.id] });
    const completed = await run('settings', { status: 'completed' });
    assert.deepEqual(completed.outstandingQuestionIds, [question.id]);
    const answer = { questionId: question.id, promptVersion: 1, text: 'Response' };
    await assert.rejects(run('answer', answer, member));
    await run('settings', { status: 'active' });
    await run('answer', answer, member);
    await run('settings', { status: 'archived' });
    const archived = (await read(member)).item;
    await assert.rejects(run('settings', { title: 'Denied' }));
    await assert.rejects(run('answer', answer, member));
    assert.equal((await read()).item.revision, archived.revision);
  });

  it('filters both endpoints and leaves card identity, placement and ticket data alone', async () => {
    const { project, manager, member, run, read } = await fixture();
    const placement = await boardList(project.id);
    const card = await Card.create({
      ...placement,
      name: 'Feature',
      type: Card.Types.PROJECT,
      position: 100,
      ticketKind: 'featureRequest',
      ticketIndex: 1,
      ticketCode: 'TEST-FR-001',
    }).fetch();
    const generic = await Card.create({
      ...placement,
      name: 'Generic',
      type: Card.Types.STORY,
      position: 200,
    }).fetch();
    const link = { cardId: card.id };
    await assert.rejects(run('linkCard', link, member));
    await run('linkCard', link);
    await run('linkCard', { cardId: generic.id });
    assert.deepEqual((await read(member)).links, []);
    await assert.rejects(run('unlinkCard', link, member));
    assert.deepEqual(await Card.qm.getOneById(card.id), card);
    const membership = await BoardMembership.qm.createOne({
      projectId: project.id,
      boardId: placement.boardId,
      userId: member.id,
      role: BoardMembership.Roles.VIEWER,
    });
    assert.equal((await read(member)).links.length, 2);
    await run('unlinkCard', link, member);
    await run('linkCard', link, member);
    await BoardMembership.qm.deleteOne(membership.id);
    assert.deepEqual((await read(member)).links, []);
    const { project: destination } = await Project.qm.createOne(
      { name: 'Other', type: Project.Types.PRIVATE },
      { user: manager },
    );
    await Card.updateOne(card.id).set(await boardList(destination.id));
    await assert.rejects(run('unlinkCard', link));
    assert.deepEqual(
      (await read()).links.map(({ id }) => id),
      [generic.id],
    );
    await Card.destroyOne(generic.id);
    assert.deepEqual((await read()).links, []);
  });
});
