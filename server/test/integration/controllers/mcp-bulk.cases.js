const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const bcrypt = require('bcrypt');

module.exports = ({ call, rpc, toolNames, grant, exchange, signIn, password, session }) => {
  describe('bounded bulk card commands', function bulkCommands() {
    this.timeout(20000);
    let token;
    let account;
    let owner;
    let project;
    let source;
    let destination;
    let card;
    const key = () => randomBytes(16).toString('hex');
    const invoke = async (name, args) => {
      const { body } = await rpc(token, {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name, arguments: args },
      }).expect(200);
      return body.result;
    };
    const bulk = (items) => invoke('bulk_card_commands', { items });
    const run = async (items) => {
      const result = await bulk(items);
      assert.ok(!result.isError, result.content[0].text);
      return result.structuredContent.results;
    };
    const edit = (name) => ({ operation: 'edit_card', id: card.id, name, idempotencyKey: key() });
    const comment = (text) => ({
      operation: 'add_card_comment',
      cardId: card.id,
      text,
      idempotencyKey: key(),
    });
    const create = (name) => ({
      operation: 'create_card',
      name,
      type: 'project',
      position: 100,
      listId: source.from.id,
      idempotencyKey: key(),
    });
    const move = (id, listId) => ({
      operation: 'move_card',
      id,
      listId,
      position: 20,
      idempotencyKey: key(),
    });
    const transfer = async () => {
      const result = await invoke('move_card', {
        id: card.id,
        boardId: destination.board.id,
        listId: destination.from.id,
        position: 100,
      });
      assert.equal(result.structuredContent?.id, card.id);
    };
    const fixture = async () => {
      const { board } = await Board.qm.createOne(
        {
          name: 'Bulk',
          projectId: project.id,
          position: 10,
          ticketPrefix: 'BLK',
          ticketingEnabled: true,
        },
        { user: owner },
      );
      const membership = await BoardMembership.qm.createOne({
        boardId: board.id,
        projectId: project.id,
        userId: account.id,
        role: BoardMembership.Roles.EDITOR,
      });
      const list = (name, position) =>
        List.qm.createOne({
          name,
          position,
          boardId: board.id,
          type: List.Types.ACTIVE,
        });
      return { board, membership, from: await list('From', 1), to: await list('To', 2) };
    };
    before(async () => {
      const newUser = async (name, role) =>
        User.qm.createOne({
          email: `${name}@example.test`,
          name,
          role,
          password: await bcrypt.hash(password, 4),
          isTotpEnabled: true,
          totpSecret: session().otpSecret,
        });
      owner = await newUser('bulk-owner', User.Roles.ADMIN);
      await signIn(owner); // Initialize an otherwise empty test instance.
      account = await newUser('bulk-editor', User.Roles.BOARD_USER);
      ({ project } = await Project.qm.createOne(
        { name: 'Bulk', type: Project.Types.PRIVATE },
        { user: owner },
      ));
      const { code, verifier } = await grant(await signIn(account), 'workspace:read');
      token = (await exchange(code, verifier).expect(200)).body.access_token;
      assert.ok((await toolNames(token)).includes('bulk_card_commands'));
    });
    beforeEach(async () => {
      source = await fixture();
      destination = await fixture();
      card = await Card.qm.createOne({
        boardId: source.board.id,
        listId: source.from.id,
        name: 'Original',
        position: 10,
        type: Card.Types.PROJECT,
        ticketKind: 'generic',
      });
    });

    it('rejects invalid envelopes and explicit or implicit mixed transfers before any write', async () => {
      const ticket = await Card.qm.createOne({
        boardId: source.board.id,
        listId: source.from.id,
        name: 'Issue',
        position: 11,
        type: Card.Types.PROJECT,
        ticketKind: 'bugFixRequest',
      });
      const first = edit('Never');
      const foreign = move(ticket.id, destination.from.id);
      const generic = move(card.id, source.to.id);
      const invalid = [
        [],
        Array.from({ length: 21 }, () => edit('Never')),
        [first, { ...comment('No'), idempotencyKey: first.idempotencyKey }],
        [first, { ...comment('No'), query: '*' }],
        [first, { operation: 'edit_card', id: card.id, idempotencyKey: key() }],
        [first, { ...generic, idempotencyKey: 'short' }],
        [first, { ...generic, operation: 'duplicate_card' }],
        [first, { operation: 'delete_card', id: card.id, idempotencyKey: key() }],
        [first, { operation: 'bulk_card_commands', items: [generic] }],
        [first, generic, foreign],
        [first, generic, { ...foreign, boardId: destination.board.id }],
        [first, move(card.id, destination.from.id)],
        [first, move('999999999', source.to.id)],
      ];
      // eslint-disable-next-line no-restricted-syntax
      for (const items of invalid) {
        // eslint-disable-next-line no-await-in-loop
        assert.equal((await bulk(items)).isError, true);
      }
      assert.equal((await Card.findOne(card.id)).name, 'Original');
      assert.equal((await Card.findOne(card.id)).listId, source.from.id);
      assert.equal((await Card.findOne(ticket.id)).listId, source.from.id);
      assert.equal(await Comment.count({ cardId: card.id }), 0);
      assert.equal((await run([first]))[0].status, 'success');
    });

    it('executes twenty explicit items in order', async () => {
      const results = await run(Array.from({ length: 20 }, (_, i) => edit(`Edit ${i}`)));
      assert.equal(results.length, 20);
      results.forEach((result, index) =>
        assert.deepEqual(result, { index, status: 'success', id: card.id }),
      );
      assert.equal((await Card.findOne(card.id)).name, 'Edit 19');
    });

    it('replays the documented mixed example, matches single commands and preserves ticket counters', async () => {
      const items = [edit('Reviewed'), create('Investigate'), comment('Ready for review')];
      const results = await run(items);
      const { operation, ...args } = items[1];
      const single = await invoke(operation, { ...args, idempotencyKey: key() });
      assert.equal(single.isError, true);
      assert.equal(single.content[0].text, 'Invalid command inputs or placement.');
      const posted = await Comment.findOne({ cardId: card.id });
      assert.deepEqual(results, [
        { index: 0, status: 'success', id: card.id },
        { index: 1, status: 'rejected', error: single.content[0].text },
        { index: 2, status: 'success', id: posted.id },
      ]);
      assert.equal(posted.text, items[2].text);
      assert.equal((await Card.findOne(card.id)).name, 'Reviewed');
      assert.equal(await Card.count({ boardId: source.board.id }), 1);
      const retry = await run(items);
      assert.deepEqual(
        retry.map(({ status }) => status),
        ['replayed', 'rejected', 'replayed'],
      );
      const fixed = { ...create('Investigate'), ticketKind: 'bugFixRequest' };
      const [created] = await run([fixed]);
      const [moved] = await run([move(created.id, source.to.id)]);
      assert.equal(moved.status, 'success');
      const ticket = await Card.findOne(created.id);
      assert.equal(ticket.ticketCode, 'BLK-BG-001');
      assert.equal(ticket.listId, source.to.id);
      const next = await run([{ ...fixed, idempotencyKey: key() }]);
      assert.equal((await Card.findOne(next[0].id)).ticketCode, 'BLK-BG-002');
    });

    it('rechecks viewer comment rights per item', async () => {
      await BoardMembership.updateOne(source.membership.id).set({
        role: BoardMembership.Roles.VIEWER,
        canComment: false,
      });
      const denied = await run([edit('No'), comment('Denied'), move(card.id, source.to.id)]);
      assert.ok(denied.every(({ status }) => status === 'rejected'));
      await BoardMembership.updateOne(source.membership.id).set({ canComment: true });
      assert.equal((await run([comment('Allowed')]))[0].status, 'success');
      assert.equal((await Comment.findOne({ cardId: card.id })).text, 'Allowed');
    });

    it('pins the admitted board even when a transfer precedes the move controller', async () => {
      const original = Card.qm.updateOne;
      Card.qm.updateOne = async (...args) => {
        const result = await original(...args);
        if (args[1].name === 'Transfer now') await transfer();
        return result;
      };
      try {
        const results = await run([
          edit('Transfer now'),
          { ...move(card.id, source.to.id), boardId: source.board.id },
        ]);
        assert.deepEqual(
          results.map(({ status }) => status),
          ['success', 'rejected'],
        );
        assert.equal((await Card.findOne(card.id)).boardId, destination.board.id);
      } finally {
        Card.qm.updateOne = original;
      }
    });

    it('does not overwrite a neighbor reordered before taking the placement lock', async () => {
      const neighbor = await Card.qm.createOne({
        boardId: source.board.id,
        listId: source.to.id,
        name: 'Concurrent reorder',
        position: 20.01,
        type: Card.Types.PROJECT,
        ticketKind: 'generic',
      });
      const original = Card.qm.updateOne;
      Card.qm.updateOne = async (...args) => {
        if (args[0].id === card.id) await Card.updateOne(neighbor.id).set({ position: 90 });
        return original(...args);
      };
      try {
        const [result] = await run([move(card.id, source.to.id)]);
        assert.equal(result.status, 'success');
        assert.equal((await Card.findOne(neighbor.id)).position, 90);
        assert.equal((await Card.findOne(card.id)).position, 20);
      } finally {
        Card.qm.updateOne = original;
      }
    });

    it('does not pull a card back if transferred while the destination is locked', async () => {
      const neighbor = await Card.qm.createOne({
        boardId: source.board.id,
        listId: source.to.id,
        name: 'Neighbor',
        position: 20.01,
        type: Card.Types.PROJECT,
        ticketKind: 'generic',
      });
      const original = Card.updateOne;
      let transferred = false;
      // Interleave a separate HTTP request after lockPlacement but before the
      // guarded write. Mongo must retry the transaction against the new source.
      Card.updateOne = (criteria) => {
        const update = original.call(Card, criteria);
        if (criteria.listId !== source.from.id || transferred) return update;
        return {
          async set(values) {
            transferred = true;
            await transfer();
            return update.set(values);
          },
        };
      };
      try {
        const results = await run([edit('Before race'), move(card.id, source.to.id)]);
        assert.deepEqual(
          results.map(({ status }) => status),
          ['success', 'rejected'],
        );
        const updated = await Card.findOne(card.id);
        assert.equal((await Card.findOne(neighbor.id)).position, neighbor.position);
        assert.equal(updated.name, 'Before race');
        assert.equal(updated.boardId, destination.board.id);
        assert.equal(updated.listId, destination.from.id);
      } finally {
        Card.updateOne = original;
      }
    });

    it('recovers lost responses after transfer, rejects changed inputs and hides inaccessible receipts', async () => {
      const items = [edit('Earlier'), move(card.id, source.to.id)];
      const initial = await run(items);
      assert.ok(initial.every(({ status }) => status === 'success'));
      await transfer();
      await invoke('edit_card', { id: card.id, name: 'Later' });
      const retry = await run(items);
      assert.ok(retry.every((result) => result.status === 'replayed' && result.id === card.id));
      const changed = await run([
        { ...items[0], name: 'Different' },
        { ...items[1], position: 10 },
      ]);
      assert.ok(changed.every((result) => result.error === 'Retry key is already in use.'));
      const updated = await Card.findOne(card.id);
      assert.equal(updated.boardId, destination.board.id);
      assert.equal(updated.name, 'Later');
      await BoardMembership.destroyOne(destination.membership.id);
      const hidden = await run(items);
      assert.ok(hidden.every((result) => !result.id && result.error === 'Record not found.'));
    });

    it('deduplicates concurrent creates, comments and notifications across single and bulk retries', async () => {
      await CardSubscription.qm.createOne({ cardId: card.id, userId: owner.id });
      const items = [{ ...create('One'), ticketKind: 'bugFixRequest' }, comment('Once')];
      const both = await Promise.all([run(items), run(items)]);
      const receipts = await run(items);
      assert.ok(receipts.every(({ status }) => status === 'replayed'));
      await Promise.all(
        items.map(async ({ operation, ...args }, index) => {
          assert.equal(both.filter((results) => results[index].status === 'success').length, 1);
          const single = await invoke(operation, args);
          assert.deepEqual(single.structuredContent, { id: receipts[index].id, replayed: true });
        }),
      );
      assert.equal(await Card.count({ boardId: source.board.id, name: 'One' }), 1);
      assert.equal(await Comment.count({ cardId: card.id }), 1);
      assert.equal(await Notification.count({ commentId: receipts[1].id, userId: owner.id }), 1);
    });

    it('never retries an uncertain write after persistence', async () => {
      const original = Card.qm.updateOne;
      const items = [edit('Persisted')];
      Card.qm.updateOne = async (...args) => {
        await original(...args);
        throw new Error('simulated lost acknowledgement');
      };
      try {
        assert.equal((await run(items))[0].status, 'unknown');
      } finally {
        Card.qm.updateOne = original;
      }
      assert.equal((await Card.findOne(card.id)).name, 'Persisted');
      await invoke('edit_card', { id: card.id, name: 'Newer' });
      assert.equal((await run(items))[0].status, 'unknown');
      assert.equal((await Card.findOne(card.id)).name, 'Newer');
    });

    it('stops after grant revocation and marks remaining items unexecuted', async () => {
      const original = Card.qm.updateOne;
      Card.qm.updateOne = async (...args) => {
        const result = await original(...args);
        await call('post', '/mcp/oauth/revoke')
          .type('form')
          .send({ client_id: session().client.client_id, token })
          .expect(200);
        return result;
      };
      try {
        const results = await run([edit('Last'), edit('Never'), comment('Never')]);
        assert.deepEqual(
          results.map(({ status }) => status),
          ['success', 'unexecuted', 'unexecuted'],
        );
        assert.equal((await Card.findOne(card.id)).name, 'Last');
        assert.equal(await Comment.count({ cardId: card.id }), 0);
        await rpc(token).expect(401);
      } finally {
        Card.qm.updateOne = original;
      }
    });
  });
};
