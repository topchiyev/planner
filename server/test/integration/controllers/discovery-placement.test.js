const assert = require('node:assert/strict');
const { account, fixture } = require('../../helpers/discovery');

const placement = async (project, manager) => {
  const { board, lists } = await Board.qm.createOne(
    { projectId: project.id, position: 100, name: 'Board' },
    { user: manager },
  );
  const list = await List.create({
    boardId: board.id,
    type: List.Types.ACTIVE,
    name: 'Work',
    position: 100,
  }).fetch();
  return { board, list, trash: lists.find(({ type }) => type === List.Types.TRASH) };
};

const setup = async () => {
  const ctx = await fixture();
  const { project, manager, member, other, run } = ctx;
  const { board, list, trash } = await placement(project, manager);
  const invite = (user) =>
    BoardMembership.qm.createOne({
      projectId: project.id,
      boardId: board.id,
      userId: user.id,
      role: BoardMembership.Roles.VIEWER,
    });
  await invite(member);
  await invite(other); // board only
  const reader = await account('Discovery only');
  await run('addMember', { userId: reader.id });
  const card = await Card.create({
    boardId: board.id,
    listId: list.id,
    name: 'Restricted',
    type: Card.Types.PROJECT,
    position: 100,
  }).fetch();
  await run('linkCard', { cardId: card.id });
  return {
    ...ctx,
    board,
    list,
    trash,
    card,
    inputs: { actorUser: manager, board, project },
    viewers: [manager, member],
  };
};

const expectRefresh = async (viewers, action) => {
  const admins = viewers.length
    ? await User.find({ role: User.Roles.ADMIN, isDeactivated: false })
    : [];
  const expected = [...new Set([...viewers, ...admins].map(({ id }) => `user:${id}`))];
  const original = sails.sockets.broadcast;
  const events = [];
  sails.sockets.broadcast = (room, event, data) => {
    if (event === 'discoveryUpdate') events.push([room, data]);
  };
  try {
    const result = await action();
    assert.deepEqual(events.sort(), expected.map((room) => [room, {}]).sort());
    return result;
  } finally {
    sails.sockets.broadcast = original;
  }
};

describe('Discovery placement invalidation', function suite() {
  this.timeout(30000);

  it('refreshes only readers of both sides on transfer of a historical-only reference', async () => {
    const { card, list, project, manager, run, read, member, inputs, viewers } = await setup();
    const snapshot = await run('snapshot', { title: 'Review', summary: 'Links', reason: 'Audit' });
    await run('unlinkCard', { cardId: card.id });
    const query = { view: 'snapshot', snapshotId: snapshot.id };
    assert.equal((await read(member, query)).links[0].id, card.id);
    const destination = await placement(project, manager);
    await expectRefresh(viewers, () =>
      sails.helpers.cards.updateOne.with({
        ...inputs,
        list,
        record: card,
        values: { board: destination.board, list: destination.list, position: 100 },
      }),
    );
    assert.deepEqual((await read(member, query)).links, []);
    assert.equal((await read(manager, query)).links[0].id, card.id);
  });

  it('refreshes after trash, restore and committed deletion but not a refused guard', async () => {
    const { inputs, card, list, trash, viewers, read } = await setup();
    const move = (record, from, to) =>
      sails.helpers.cards.updateOne.with({
        ...inputs,
        record,
        list: from,
        values: { list: to, position: 100 },
      });
    const trashed = await expectRefresh(viewers, () => move(card, list, trash));
    assert.deepEqual((await read()).links, []);
    const restored = await expectRefresh(viewers, () => move(trashed, trash, list));
    assert.equal((await read()).links[0].id, card.id);
    const remove = (allowed) =>
      sails.helpers.cards.deleteOne.with({
        ...inputs,
        list,
        record: restored,
        guard: () => allowed,
      });
    await expectRefresh([], () => remove(false));
    await expectRefresh(viewers, () => remove(true));
    assert.deepEqual((await read()).links, []);
  });

  it('uses pre-cascade board membership without notifying board-only or Discovery-only users', async () => {
    const { project, manager, board, viewers, read } = await setup();
    await expectRefresh(viewers, () =>
      sails.helpers.boards.deleteOne.with({ actorUser: manager, project, record: board }),
    );
    assert.deepEqual((await read()).links, []);
  });

  it('ignores normal edits, then refreshes on project exit and return only', async () => {
    const { inputs, card, list, board, project, manager, viewers, read } = await setup();
    const { project: other } = await Project.qm.createOne(
      { name: 'Destination' },
      { user: manager },
    );
    const destination = await placement(other, manager);
    const update = (record, source, values) =>
      sails.helpers.cards.updateOne.with({ actorUser: manager, record, ...source, values });
    const source = { project, board, list };
    const renamed = await expectRefresh([], () => update(card, source, { name: 'Edited' }));
    const target = { project: other, board: destination.board, list: destination.list };
    const moved = await expectRefresh(viewers, () =>
      update(renamed, source, { ...target, position: 100 }),
    );
    assert.deepEqual((await read()).links, []);
    await expectRefresh(viewers, () => update(moved, target, { ...source, position: 100 }));
    assert.equal((await read()).links[0].name, 'Edited');
    await expectRefresh(viewers, () =>
      sails.helpers.lists.clearOne.with({ ...inputs, record: list }),
    );
    assert.deepEqual((await read()).links, []);
  });

  it('refreshes readers when a list changes boards and when its cards go to trash', async () => {
    const { inputs, project, manager, list, viewers, member, read } = await setup();
    const { board } = await placement(project, manager);
    const moved = await expectRefresh(viewers, () =>
      sails.helpers.lists.updateOne.with({ ...inputs, record: list, values: { board } }),
    );
    assert.deepEqual((await read(member)).links, []);
    await expectRefresh([manager], () =>
      sails.helpers.lists.deleteOne.with({ ...inputs, board, record: moved }),
    );
    assert.deepEqual((await read()).links, []);
  });
});
