const assert = require('node:assert/strict');

const request = require('supertest');

const { collection, transaction, sessionOptions } = require('../../../db/mongo');
const { ensureSchema } = require('../../../db/schema');

describe('Board ticketing', function ticketing() {
  this.timeout(15000);
  let user;
  let token;
  let otherToken;
  let project;

  const authorize = async (account) => {
    const jwt = sails.helpers.utils.createJwtToken(account.id, new Date(), 60 * 60);
    await Session.qm.createOne({
      userId: account.id,
      accessToken: jwt.token,
      remoteAddress: '127.0.0.1',
    });
    return jwt.token;
  };

  before(async () => {
    user = await User.qm.createOne({
      name: 'Manager',
      role: User.Roles.ADMIN,
      email: 'tickets@example.test',
    });
    token = await authorize(user);
    ({ project } = await Project.qm.createOne(
      { name: 'Tickets', type: Project.Types.PRIVATE },
      { user },
    ));
  });

  const api = (method, path, auth = token) =>
    request(sails.hooks.http.app)[method](`/api/${path}`).set('Authorization', `Bearer ${auth}`);
  const configure = (
    board,
    values = { ticketingEnabled: true, ticketPrefix: ' ws ' },
    auth = token,
  ) => api('patch', `boards/${board.id}`, auth).send(values);
  const fixture = async () => {
    const { board, lists } = await Board.qm.createOne(
      { projectId: project.id, position: 100, name: 'Board' },
      { user },
    );
    const list = await List.qm.createOne({
      boardId: board.id,
      type: List.Types.ACTIVE,
      position: 10,
      name: 'Backlog',
    });
    const trash = lists.find(({ type }) => type === List.Types.TRASH);
    return { board, list, trash };
  };

  it('only lets managers enable a valid board-local prefix and preserves history', async () => {
    const { board, trash } = await fixture();
    const other = await User.qm.createOne({
      name: 'Member',
      role: User.Roles.BOARD_USER,
      email: 'tickets-member@example.test',
    });
    otherToken = await authorize(other);
    await BoardMembership.qm.createOne({
      projectId: project.id,
      boardId: board.id,
      userId: other.id,
      role: BoardMembership.Roles.EDITOR,
    });
    const old = await Card.qm.createOne({
      name: 'Existing',
      type: Card.Types.PROJECT,
      boardId: board.id,
      listId: trash.id,
    });
    await configure(board, undefined, otherToken).expect(403);
    await configure(board, { ticketingEnabled: true }).expect(400);
    await configure(board, { ticketingEnabled: true, ticketPrefix: '   ' }).expect(400);
    await configure(board, { ticketingEnabled: true, ticketPrefix: '9-' }).expect(400);
    assert.equal((await Board.findOne(board.id)).ticketingEnabled, false);
    assert.equal((await configure(board).expect(200)).body.item.ticketPrefix, 'WS');
    await configure((await fixture()).board).expect(200);
    await collection('board').updateOne({ _id: board.id }, { $set: { 'ticket_counters.BG': 5 } });
    await configure(board, { ticketingEnabled: false }).expect(200);
    await configure(board, { ticketingEnabled: true }).expect(200);
    assert.equal((await collection('board').findOne({ _id: board.id })).ticket_counters.BG, 5);
    assert.equal((await Card.findOne(old.id)).listId, trash.id);
    assert.ok(!(await Card.findOne(old.id)).ticketCode);
  });

  it('atomically allocates independent sequences and rolls failed creates back', async () => {
    const a = await fixture();
    const b = await fixture();
    await configure(a.board).expect(200);
    await configure(b.board).expect(200);
    const create = ({ board, list }, ticketKind) =>
      Card.qm.createOne({
        boardId: board.id,
        listId: list.id,
        type: 'story',
        name: 'New card',
        position: 100,
        ticketKind,
      });
    assert.ok(!(await create(a, 'generic')).ticketCode);
    assert.equal((await create(a, 'featureRequest')).ticketCode, 'WS-FR-001');
    assert.equal((await create(a, 'changeRequest')).ticketCode, 'WS-CR-001');
    assert.equal((await create(b, 'bugFixRequest')).ticketCode, 'WS-BG-001');
    await assert.rejects(
      transaction(async () => {
        assert.equal((await create(a, 'bugFixRequest')).ticketIndex, 1);
        throw new Error('rollback');
      }),
      /rollback/,
    );
    assert.equal(
      (await collection('board').findOne({ _id: a.board.id })).ticket_counters.BG,
      undefined,
    );
    assert.equal(await Card.count({ boardId: a.board.id, ticketKind: 'bugFixRequest' }), 0);
    const cards = await Promise.all(Array.from({ length: 6 }, () => create(a, 'bugFixRequest')));
    assert.deepEqual(cards.map((c) => c.ticketIndex).sort(), [1, 2, 3, 4, 5, 6]);
    assert.equal(await Card.count({ boardId: a.board.id, ticketKind: 'bugFixRequest' }), 6);
    await collection('board').updateOne(
      { _id: a.board.id },
      { $set: { 'ticket_counters.BG': 999 } },
    );
    await ensureSchema(sails.getDatastore().manager.db);
    assert.equal((await create(a, 'bugFixRequest')).ticketCode, 'WS-BG-1000');
    await configure(a.board, { ticketPrefix: 'ops' }).expect(200);
    assert.equal((await create(a, 'bugFixRequest')).ticketCode, 'OPS-BG-1001');
    assert.equal((await Card.findOne(cards[0].id)).ticketCode, cards[0].ticketCode);
    await configure(a.board, { ticketingEnabled: false }).expect(200);
    await assert.rejects(create(a, 'bugFixRequest'), { code: 'E_TICKET' });
    await configure(a.board, { ticketingEnabled: true }).expect(200);
    assert.equal((await create(a, 'bugFixRequest')).ticketIndex, 1002);
  });

  const createCard = (list, ticketKind, extra) =>
    api('post', `lists/${list.id}/cards`).send({
      name: 'Request',
      type: 'project',
      position: 100,
      ticketKind,
      ...extra,
    });
  const copy = (card, values) =>
    api('post', `cards/${card.id}/duplicate`).send({ position: 100, ...values });
  const update = (card, values) => api('patch', `cards/${card.id}`).send(values);

  it('validates creation and publishes committed immutable identities in REST and realtime', async () => {
    const { board, list } = await fixture();
    const old = (await createCard(list).expect(200)).body.item;
    assert.ok(!old.ticketCode);
    await configure(board).expect(200);
    await createCard(list).expect(422);
    await createCard(list, 'bogus').expect(400);
    await createCard(list, 'generic', { ticketCode: 'WS-BG-999' }).expect(422);
    await copy(old, { ticketKind: 'generic', ticketIndex: 5 }).expect(422);
    await copy(old).expect(422);
    const original = sails.sockets.broadcast;
    const events = [];
    sails.sockets.broadcast = (...args) => {
      if (args[1] === 'cardCreate')
        events.push([args[2].item.ticketCode, sessionOptions().session]);
      return original.apply(sails.sockets, args);
    };
    let bug;
    try {
      bug = (await createCard(list, 'bugFixRequest').expect(200)).body.item;
      const fr = (await copy(old, { ticketKind: 'featureRequest' }).expect(200)).body.item;
      assert.equal(fr.ticketCode, 'WS-FR-001');
    } finally {
      sails.sockets.broadcast = original;
    }
    assert.deepEqual(events, [
      ['WS-BG-001', undefined],
      ['WS-FR-001', undefined],
    ]);
    assert.equal(
      (await api('get', `cards/${bug.id}`).expect(200)).body.item.ticketCode,
      'WS-BG-001',
    );
    await update(old, { ticketKind: 'featureRequest' }).expect(422);
    await update(bug, { ticketKind: 'generic' }).expect(422);
    await update(bug, { ticketKind: 'changeRequest' }).expect(422);
    await update(bug, { ticketIndex: 7, name: 'forged' }).expect(422);
    await update(bug, { ticketCode: null }).expect(422);
    assert.ok(!(await Card.findOne(old.id)).ticketCode);
    assert.equal((await Card.findOne(bug.id)).name, 'Request');
    assert.equal(
      (await createCard(list, 'bugFixRequest').expect(200)).body.item.ticketCode,
      'WS-BG-002',
    );
    assert.equal(
      (await createCard(list, 'changeRequest').expect(200)).body.item.ticketCode,
      'WS-CR-001',
    );
    assert.ok(!(await createCard(list, 'generic').expect(200)).body.item.ticketCode);
  });

  it('uses the source identity for moves and copies even when issuance is disabled', async () => {
    const a = await fixture();
    const b = await fixture();
    await configure(a.board).expect(200);
    const destination = ({ board, list }) => ({
      boardId: board.id,
      listId: list.id,
      position: 100,
    });
    const bug = (await createCard(a.list, 'bugFixRequest').expect(200)).body.item;
    const generic = (await createCard(b.list).expect(200)).body.item;
    const moved = (await update(generic, destination(a)).expect(200)).body.item;
    assert.equal(moved.id, generic.id);
    assert.ok(!moved.ticketCode);
    assert.ok(!(await copy(generic, destination(b)).expect(200)).body.item.ticketCode);
    await update(generic, destination(b)).expect(200);
    await copy(generic, destination(a)).expect(422);
    const fr = (
      await copy(generic, { ...destination(a), ticketKind: 'featureRequest' }).expect(200)
    ).body.item;
    assert.equal(fr.ticketCode, 'WS-FR-001');
    await update(bug, destination(b)).expect(422);
    await copy(bug, { ticketKind: 'generic' }).expect(422);
    await copy(bug, destination(b)).expect(422);
    await configure(a.board, { ticketingEnabled: false }).expect(200);
    await update(bug, destination(b)).expect(422);
    await copy(bug).expect(422);
    await copy(bug, destination(b)).expect(422);
    const next = await List.qm.createOne({
      boardId: a.board.id,
      type: List.Types.ACTIVE,
      position: 30,
      name: 'Next',
    });
    assert.equal(
      (await update(bug, { listId: next.id, position: 10 }).expect(200)).body.item.ticketCode,
      'WS-BG-001',
    );
    assert.equal(await Card.count({ boardId: a.board.id }), 2);
  });

  it('rejects mixed transfers atomically, allows Generic lists and retires deleted identities', async () => {
    const a = await fixture();
    const b = await fixture();
    await configure(a.board).expect(200);
    await configure(b.board).expect(200);
    const generic = (await createCard(a.list, 'generic').expect(200)).body.item;
    const bug = (await createCard(a.list, 'bugFixRequest').expect(200)).body.item;
    const transfer = () =>
      api('patch', `lists/${a.list.id}`).send({ boardId: b.board.id, position: 30 });
    await configure(a.board, { ticketingEnabled: false }).expect(200);
    await transfer().expect(422);
    assert.equal((await List.findOne(a.list.id)).boardId, a.board.id);
    assert.equal(await Card.count({ boardId: a.board.id, listId: a.list.id }), 2);
    await update(bug, { listId: a.trash.id }).expect(200);
    assert.equal(
      (await update(bug, { listId: a.list.id, position: 10 }).expect(200)).body.item.ticketCode,
      'WS-BG-001',
    );
    await update(bug, { listId: a.trash.id }).expect(200);
    await api('delete', `cards/${bug.id}`).expect(200);
    await transfer().expect(200);
    const moved = await Card.findOne(generic.id);
    assert.equal(moved.boardId, b.board.id);
    assert.ok(!moved.ticketCode);
    const list = await List.qm.createOne({
      boardId: a.board.id,
      type: List.Types.ACTIVE,
      position: 10,
      name: 'Next',
    });
    await configure(a.board).expect(200);
    const next = (await createCard(list, 'bugFixRequest').expect(200)).body.item;
    assert.equal(next.ticketCode, 'WS-BG-002');
    await api('delete', `lists/${list.id}`).expect(200);
    assert.equal((await Card.findOne(next.id)).listId, a.trash.id);
    await api('post', `lists/${a.trash.id}/clear`).expect(200);
    assert.equal(await Card.count({ boardId: a.board.id }), 0);
    assert.equal(
      (await createCard(a.trash, 'bugFixRequest').expect(200)).body.item.ticketCode,
      'WS-BG-003',
    );
    await api('delete', `boards/${a.board.id}`).expect(200);
    assert.equal(await Card.count({ boardId: a.board.id }), 0);
  });

  it('rechecks settings and placement after a concurrent board or list change', async () => {
    const a = await fixture();
    const b = await fixture();
    const create = (ticketKind) =>
      Card.qm.createOne({
        boardId: a.board.id,
        listId: a.list.id,
        type: 'project',
        position: 100,
        name: 'Policy race',
        ticketKind,
      });
    let enabled = false;
    await assert.rejects(
      transaction(async () => {
        // Establish the pre-enable snapshot, then commit a concurrent policy change
        // on a separate MongoDB session. The insert must retry against the new policy.
        await Board.findOne(a.board.id);
        if (!enabled) {
          enabled = true;
          await collection('board').updateOne(
            { _id: a.board.id },
            { $set: { ticketing_enabled: true, ticket_prefix: 'WS' } },
          );
        }
        await create();
      }),
      { code: 'E_TICKET' },
    );
    assert.equal(await Card.count({ boardId: a.board.id }), 0);
    await api('patch', `lists/${a.list.id}`)
      .send({ boardId: b.board.id, position: 40 })
      .expect(200);
    await assert.rejects(create('bugFixRequest'), { code: 'E_TICKET' });
    assert.equal(
      (await collection('board').findOne({ _id: a.board.id })).ticket_counters,
      undefined,
    );
  });

  it('initializes twice without numbering existing cards or indexing Generic identities', async () => {
    const { db } = sails.getDatastore().manager;
    const cards = db.collection('card');
    const boards = db.collection('board');
    const ids = ['test-a', 'test-b'];
    const legacy = { _id: 'legacy', board_id: ids[0] };
    const ticket = {
      board_id: ids[0],
      ticket_kind: 'bugFixRequest',
      ticket_index: 1,
      ticket_code: 'WS-BG-001',
    };
    try {
      await boards.insertMany(
        ids.map((_id) => ({ _id, ticket_prefix: 'WS', ticket_counters: { BG: 1 } })),
      );
      await cards.insertOne(legacy);
      await ensureSchema(db);
      await ensureSchema(db);
      assert.deepEqual(await cards.findOne({ _id: legacy._id }), legacy);
      await cards.insertMany(
        ['g1', 'g2'].map((_id) => ({
          _id,
          board_id: ids[0],
          ticket_kind: 'generic',
          ticket_index: null,
          ticket_code: null,
        })),
      );
      await cards.insertMany(ids.map((id) => ({ ...ticket, _id: id, board_id: id })));
      await assert.rejects(cards.insertOne({ ...ticket, ticket_code: 'OPS-BG-001' }), {
        code: 11000,
      });
      await assert.rejects(cards.insertOne({ ...ticket, ticket_index: 2 }), { code: 11000 });
      assert.equal((await boards.findOne({ _id: ids[0] })).ticket_counters.BG, 1);
    } finally {
      await cards.deleteMany({ board_id: { $in: ids } });
      await boards.deleteMany({ _id: { $in: ids } });
    }
  });
});
