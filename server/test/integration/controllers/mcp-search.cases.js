const assert = require('node:assert/strict');
/* eslint-disable import/no-unresolved, import/extensions -- SDK export-map subpaths */
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const {
  StreamableHTTPClientTransport,
} = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
/* eslint-enable import/no-unresolved, import/extensions */
const bcrypt = require('bcrypt');

module.exports = ({ grant, exchange, signIn, password, session }) => {
  describe('paged workspace reads', function searchSuite() {
    this.timeout(30000);
    let viewer;
    let sdk;
    let fixtures;
    const query = 'fix.[%]+?';
    const value = `${'a'.repeat(8191)}🚀${'界'.repeat(9000)}FiX.[%]+? end`;
    const connect = async () => {
      const { code, verifier } = await grant(await signIn(viewer), 'workspace:read');
      const { body } = await exchange(code, verifier).expect(200);
      const connection = new Client({ name: 'search2', version: '1' });
      await connection.connect(
        new StreamableHTTPClientTransport(new URL(session().resource), {
          requestInit: { headers: { authorization: `Bearer ${body.access_token}` } },
        }),
      );
      return connection;
    };
    const run = async (name, args) => {
      const result = await sdk.callTool({ name, arguments: args });
      assert.ok(!result.isError, result.content[0].text);
      return result.structuredContent;
    };
    const deny = async (name, args, connection = sdk) => {
      const result = await connection.callTool({ name, arguments: args });
      assert.equal(result.isError, true);
      assert.equal(result.structuredContent, undefined);
      return result.content[0].text;
    };
    const fixture = async (visible) => {
      const name = 'Search2 sample';
      const { project } = await Project.qm.createOne(
        { name, type: Project.Types.PRIVATE },
        { user: session().user },
      );
      const { board } = await Board.qm.createOne(
        { name, projectId: project.id, position: 1, ticketPrefix: 'PAGE', ticketingEnabled: true },
        { user: session().user },
      );
      const membership =
        visible &&
        (await BoardMembership.qm.createOne({
          boardId: board.id,
          projectId: project.id,
          userId: viewer.id,
          role: BoardMembership.Roles.VIEWER,
        }));
      const list = await List.qm.createOne({
        boardId: board.id,
        type: List.Types.ACTIVE,
        position: 1,
        name,
      });
      const card = await Card.qm.createOne({
        boardId: board.id,
        listId: list.id,
        type: Card.Types.PROJECT,
        ticketKind: 'bugFixRequest',
        position: 1,
        name,
        description: value,
      });
      const comment = await Comment.create({
        cardId: card.id,
        userId: session().user.id,
        text: value,
      }).fetch();
      return { project, board, membership, card, comment };
    };
    before(async () => {
      viewer = await User.qm.createOne({
        email: 'search2@example.test',
        name: 'Search viewer',
        role: User.Roles.BOARD_USER,
        password: await bcrypt.hash(password, 4),
        isTotpEnabled: true,
        totpSecret: session().otpSecret,
      });
      // Running this suite alone requires the initial admin sign-in.
      if (!(await InternalConfig.qm.getOneMain()).isInitialized) await signIn();
      sdk = await connect();
      await fixture(false);
      fixtures = await Promise.all(Array.from({ length: 17 }, () => fixture(true)));
    });
    after(async () => sdk?.close());

    it('pages names, repeated codes and full content in stable per-type order', async () => {
      const checkPages = async (args, types) => {
        const expected = (start, end) =>
          types.flatMap((type) =>
            fixtures
              .map((item) => `${type}:${item[type].id}`)
              .sort()
              .slice(start, end),
          );
        const first = await run('search', args);
        assert.deepEqual(
          first.results.map((hit) => hit.id),
          expected(0, 15),
        );
        assert.ok(first.nextCursor);
        const second = await run('search', { ...args, cursor: first.nextCursor });
        assert.deepEqual(
          second.results.map((hit) => hit.id),
          expected(15),
        );
        assert.equal(second.nextCursor, null);
      };
      await checkPages({ query: 'search2' }, ['project', 'board', 'card']);
      await checkPages({ query: 'page-bg-001' }, ['card']);
      await checkPages({ query, includeContent: true }, ['card', 'comment']);
    });

    it('rejects altered cursors and different queries, scopes, modes or grants', async () => {
      const args = { query, includeContent: true };
      const { nextCursor: cursor } = await run('search', args);
      await deny('search', { ...args, cursor: `${cursor}x` });
      await deny('search', { ...args, cursor, query: 'different' });
      await deny('search', { ...args, cursor, boardId: fixtures[0].board.id });
      await deny('search', { query, cursor });
      const other = await connect();
      try {
        await deny('search', { ...args, cursor }, other);
      } finally {
        await other.close();
      }
    });

    it('replays board search, fetch and full text without marking notifications read', async () => {
      const { card, board, comment } = fixtures[0];
      const boardId = board.id;
      const notification = await Notification.create({
        userId: viewer.id,
        boardId,
        cardId: card.id,
        type: Notification.Types.COMMENT_CARD,
        data: {},
      }).fetch();
      const add = (text) =>
        Comment.create({ cardId: card.id, userId: session().user.id, text }).fetch();
      const extra = await add(value);
      await add('fixX%%%');
      assert.deepEqual(await run('search', { query, boardId }), { results: [], nextCursor: null });
      const { results, nextCursor } = await run('search', { query, boardId, includeContent: true });
      assert.equal(nextCursor, null);
      assert.deepEqual(
        results.map((hit) => hit.id),
        [`card:${card.id}`, `comment:${comment.id}`, `comment:${extra.id}`],
      );
      await Promise.all(
        results.map(async (hit) => {
          assert.equal(hit.boardId, boardId);
          assert.ok(hit.text.includes('FiX.[%]+?') && hit.text.length <= 512);
          assert.ok(hit.url.endsWith(`/cards/${card.id}`));
          const fetched = await run('fetch', { id: hit.id });
          assert.equal(fetched.url, hit.url);
          assert.equal(fetched.metadata.boardId, boardId);
          const [type, id] = hit.id.split(':');
          if (type === 'comment') {
            assert.equal(hit.cardId, card.id);
            assert.equal(fetched.metadata.cardId, card.id);
          }
          const field = type === 'comment' ? 'text' : 'description';
          assert.deepEqual(fetched.truncated, [field]);
          assert.equal(fetched.text, value.slice(0, 16384));
          const args = { type, id, field };
          const first = await run('read_record_text', args);
          assert.equal(first.text, `${'a'.repeat(8191)}🚀`);
          const second = await run('read_record_text', { ...args, cursor: first.nextCursor });
          const third = await run('read_record_text', { ...args, cursor: second.nextCursor });
          assert.equal(first.text + second.text + third.text, value);
          assert.equal(third.nextCursor, null);
        }),
      );
      assert.equal((await Notification.findOne(notification.id)).isRead, false);
      await Comment.destroyOne(extra.id);
    });

    it('continues a board thread without repeating the exhausted card page', async () => {
      const { card, comment } = fixtures[2];
      const args = { query, boardId: card.boardId, includeContent: true };
      const extra = await Comment.createEach(
        Array.from({ length: 15 }, () => ({
          cardId: card.id,
          userId: session().user.id,
          text: query,
        })),
      ).fetch();
      try {
        await Card.updateOne(card.id).set({ name: query });
        const first = await run('search', args);
        assert.equal(first.results.length, 16);
        assert.equal(first.results[0].id, `card:${card.id}`);
        const last = await run('search', { ...args, cursor: first.nextCursor });
        assert.equal(last.nextCursor, null);
        assert.deepEqual(
          [...first.results.slice(1), ...last.results].map((hit) => hit.id),
          [comment, ...extra].map((row) => `comment:${row.id}`).sort(),
        );
      } finally {
        await Comment.destroy({ id: extra.map((row) => row.id) });
        await Card.updateOne(card.id).set({ name: card.name });
      }
    });

    it('reads project descriptions and custom field content but not unexposed fields', async () => {
      const { project, card } = fixtures[0];
      await Project.updateOne(project.id).set({ description: 'Project notes' });
      const args = { type: 'project', id: project.id, field: 'description' };
      assert.deepEqual(await run('read_record_text', args), {
        text: 'Project notes',
        nextCursor: null,
      });
      const group = await CustomFieldGroup.create({
        cardId: card.id,
        name: 'Group',
        position: 1,
      }).fetch();
      const field = await CustomField.create({
        customFieldGroupId: group.id,
        name: 'Notes',
        position: 1,
      }).fetch();
      const notes = await CustomFieldValue.create({
        cardId: card.id,
        customFieldGroupId: group.id,
        customFieldId: field.id,
        content: 'Notes value',
      }).fetch();
      assert.deepEqual(
        await run('read_record_text', {
          type: 'custom_field_value',
          id: notes.id,
          field: 'content',
        }),
        { text: 'Notes value', nextCursor: null },
      );
      await deny('read_record_text', { ...args, field: 'content' });
    });

    it('rejects private, mismatched and changed fields', async () => {
      const { card } = fixtures[1];
      const args = { type: 'card', id: card.id, field: 'description' };
      const { nextCursor: cursor } = await run('read_record_text', args);
      await deny('read_record_text', { ...args, field: 'text' });
      await deny('read_record_text', { ...args, field: 'stopwatch' });
      await deny('read_record_text', { ...args, cursor, id: fixtures[0].card.id });
      await Card.updateOne(card.id).set({ description: `${value}!` });
      assert.match(await deny('read_record_text', { ...args, cursor }), /restart/i);
    });

    it('rechecks membership before returning pages, fetches and stale errors', async () => {
      const args = { query, includeContent: true };
      const first = await run('search', args);
      const { comment, membership } = fixtures.reduce((a, b) =>
        a.comment.id > b.comment.id ? a : b,
      );
      const field = { type: 'comment', id: comment.id, field: 'text' };
      const { nextCursor: cursor } = await run('read_record_text', field);
      await BoardMembership.destroyOne(membership.id);
      await Comment.updateOne(comment.id).set({ text: `${value}!` });
      const last = await run('search', { ...args, cursor: first.nextCursor });
      assert.equal(last.nextCursor, null);
      assert.equal(last.results.filter((hit) => hit.cardId).length, 1);
      assert.ok(last.results.every((hit) => hit.boardId !== membership.boardId));
      await deny('fetch', { id: `comment:${comment.id}` });
      assert.equal(await deny('read_record_text', { ...field, cursor }), 'Record not found.');
    });
  });
};
