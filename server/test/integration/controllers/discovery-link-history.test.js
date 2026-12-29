const assert = require('node:assert/strict');

const { collection } = require('../../../db/mongo');
const { visibleCards } = require('../../../discovery/workspace');
const { fixture } = require('../../helpers/discovery');

const milestone = { title: 'Review', summary: 'Links', reason: 'Audit' };
const placement = async (projectId, type = List.Types.ACTIVE) => {
  const board = await Board.create({
    name: 'Board',
    projectId,
    position: 100,
  }).fetch();
  const list = await List.create({
    boardId: board.id,
    type,
    position: 100,
    name: 'List',
  }).fetch();
  return { boardId: board.id, listId: list.id };
};

const linked = async () => {
  const ctx = await fixture();
  const { project, run } = ctx;
  const card = await Card.create({
    ...(await placement(project.id)),
    name: 'Ticket',
    type: Card.Types.PROJECT,
    position: 100,
    ticketKind: 'featureRequest',
    ticketIndex: 1,
    ticketCode: 'TEST-FR-001',
  }).fetch();
  const link = await run('linkCard', { cardId: card.id });
  const snapshot = await run('snapshot', milestone);
  await run('unlinkCard', { cardId: card.id });
  return { ...ctx, card, link, snapshotId: snapshot.id };
};

describe('Discovery historical card permissions', function suite() {
  this.timeout(30000);

  it('journals the card on both events and compares unlinked snapshots by public identity', async () => {
    const { discoveryId, read, run, manager, card, link, snapshotId } = await linked();
    const events = await collection('discovery_version')
      .find({ discoveryId, kind: 'link', entityId: link.id })
      .sort({ revision: 1 })
      .toArray();
    assert.deepEqual(
      events.map(({ cardId }) => cardId),
      [card.id, card.id],
    );
    assert.equal(events[0].record.cardId, card.id);
    assert.equal(events[1].record, null);
    const history = { view: 'history', kind: 'link', entityId: link.id };
    const first = await read(manager, { ...history, limit: 1 });
    assert.equal(first.items[0].cardId, card.id);
    const last = await read(manager, { ...history, limit: 1, after: first.next });
    assert.equal(last.items[0].record, null);
    assert.equal(last.items[0].cardId, card.id);
    assert.equal(last.next, null);
    const byCard = await read(manager, { ...history, entityId: card.id });
    assert.deepEqual(byCard.items, [...first.items, ...last.items]);
    const end = await run('snapshot', milestone);
    const query = { view: 'compare', snapshotId };
    await Card.updateOne(card.id).set({ name: 'Renamed' });
    const shown = { id: card.id, name: 'Renamed', ticketCode: card.ticketCode };
    assert.deepEqual((await read()).links, []);
    assert.deepEqual((await read(manager, { view: 'snapshot', snapshotId })).links, [shown]);
    const removed = await read(manager, query);
    assert.deepEqual(removed.counts, { total: 1, removed: 1 });
    assert.deepEqual(removed.items, [
      {
        kind: 'link',
        entityId: card.id,
        change: 'removed',
        before: shown,
        after: null,
      },
    ]);
    await run('linkCard', { cardId: card.id });
    assert.deepEqual((await read(manager, query)).counts, { total: 0 });
    assert.deepEqual(await read(manager, { ...query, toSnapshotId: end.id }), removed);
    const reverse = await read(manager, {
      ...query,
      snapshotId: end.id,
      toSnapshotId: snapshotId,
    });
    assert.deepEqual(reverse.counts, { total: 1, added: 1 });
    assert.deepEqual(reverse.items[0].after, shown);
  });

  it('keeps projected counts and full page bodies consistent across comparison batches', async () => {
    const { run, read, member } = await fixture();
    const topic = await run('saveTopic', { title: 'Many' });
    const { id: snapshotId } = await run('snapshot', milestone);
    const batch = (start) =>
      run('batch', {
        items: Array.from({ length: 17 }, (_, i) => ({
          action: 'saveQuestion',
          data: {
            topicId: topic.id,
            type: 'text',
            prompt: `Question ${start + i}`,
            position: (start + i) * 100,
          },
        })),
      });
    const questions = [...(await batch(1)), ...(await batch(18))];
    const query = { view: 'compare', snapshotId };
    const first = await read(member, { ...query, limit: 1 });
    assert.deepEqual(first.counts, { total: 34, added: 34 });
    await run('saveDocument', { type: 'notes', text: 'Not in this interval' });
    const rest = await read(member, { ...query, after: first.next });
    assert.deepEqual(rest.counts, first.counts);
    assert.equal(rest.next, null);
    assert.deepEqual(
      [...first.items, ...rest.items].map(({ after }) => after),
      questions
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((question) => ({
          ...question,
          effectiveRespondents: { mode: 'everyone' },
          coverage: { expected: [], clarification: [] },
        })),
    );
  });

  it('checks both scopes afresh for pages, historical links and counts', async () => {
    const { read, run, manager, member, other, project, card, snapshotId } = await linked();
    const query = { view: 'compare', snapshotId, limit: 1 };
    const snap = { view: 'snapshot', snapshotId };
    const changes = await read(member, { view: 'changes', afterRevision: 0 });
    assert.ok(!JSON.stringify(changes).includes(card.id));
    assert.deepEqual((await read(member, snap)).links, []);
    assert.deepEqual((await read(member, query)).counts, { total: 0 });
    const invite = (user) =>
      BoardMembership.qm.createOne({
        projectId: project.id,
        boardId: card.boardId,
        userId: user.id,
        role: BoardMembership.Roles.VIEWER,
      });
    await invite(other);
    await assert.rejects(read(other, snap), { status: 404 });
    await assert.rejects(read(other, query), { status: 404 });
    const membership = await invite(member);
    assert.equal((await read(member, snap)).links[0].id, card.id);
    await run('saveDocument', { type: 'notes', text: 'Updated' });
    const page = await read(member, query);
    assert.equal(page.items[0].kind, 'document');
    assert.equal(page.counts.removed, 1);
    assert(page.next);
    await BoardMembership.qm.deleteOne(membership.id);
    const next = await read(member, { ...query, after: page.next });
    assert.deepEqual(next, {
      items: [],
      counts: { total: 1, added: 1 },
      next: null,
    });
    assert.deepEqual((await read(member, snap)).links, []);
    assert.equal((await read(manager, query)).counts.removed, 1);
    await Card.updateOne(card.id).set(await placement(project.id, List.Types.TRASH));
    assert.deepEqual((await read(manager, snap)).links, []);
    const { project: destination } = await Project.qm.createOne(
      { name: 'Other' },
      { user: manager },
    );
    await Card.updateOne(card.id).set(await placement(destination.id));
    assert.deepEqual(await visibleCards(manager, project.id, [card.id]), []);
    assert.deepEqual((await read(manager, query)).counts, {
      total: 1,
      added: 1,
    });
    await Card.destroyOne(card.id);
    assert.deepEqual((await read(manager, snap)).links, []);
  });
});
