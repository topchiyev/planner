const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { mkdtemp, readFile, rm, stat, truncate } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const bcrypt = require('bcrypt');

module.exports = ({ call, rpc, grant, exchange, signIn, password, session }) => {
  describe('MCP file chunks', function fileChunks() {
    this.timeout(15000);
    let token;
    let otherToken;
    let account;
    let membership;
    let card;
    let original;
    const beginTool = 'begin_attachment_upload';
    const write = 'write_attachment_chunk';
    const finish = 'finish_attachment_upload';
    const cancel = 'cancel_attachment_upload';
    const read = 'read_attachment_chunk';
    const input = (size) => ({
      cardId: card.id,
      filename: 'example.bin',
      size,
      idempotencyKey: randomBytes(16).toString('hex'),
    });
    const invoke = async (name, args, bearer = token) =>
      (
        await rpc(bearer, {
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name, arguments: args },
        }).expect(200)
      ).body.result;
    const run = async (name, args) => {
      const result = await invoke(name, args);
      assert.equal(result.isError, undefined, result.isError && result.content[0].text);
      return result.structuredContent;
    };
    const deny = async (...args) => assert.equal((await invoke(...args)).isError, true);
    const role = (value) => BoardMembership.updateOne(membership.id).set({ role: value });

    before(async () => {
      account = await User.qm.createOne({
        email: 'mcp-chunks@example.test',
        name: 'File tools',
        role: User.Roles.BOARD_USER,
        password: await bcrypt.hash(password, 4),
        isTotpEnabled: true,
        totpSecret: session().otpSecret,
      });
      if (!(await InternalConfig.qm.getOneMain()).isInitialized) await signIn();
      const browser = await signIn(account);
      const connect = async () => {
        const { code, verifier } = await grant(browser, 'workspace:read');
        return (await exchange(code, verifier).expect(200)).body.access_token;
      };
      token = await connect();
      otherToken = await connect();
    });

    beforeEach(async () => {
      const { project } = await Project.qm.createOne(
        { name: 'Chunk files' },
        { user: session().user },
      );
      const { board } = await Board.qm.createOne(
        { name: 'Chunk files', projectId: project.id, position: 100 },
        { user: session().user },
      );
      membership = await BoardMembership.qm.createOne({
        boardId: board.id,
        projectId: project.id,
        userId: account.id,
        role: BoardMembership.Roles.EDITOR,
      });
      const list = await List.qm.createOne({
        name: 'Files',
        boardId: board.id,
        type: List.Types.ACTIVE,
        position: 100,
      });
      card = await Card.qm.createOne({
        boardId: board.id,
        listId: list.id,
        name: 'File',
        type: Card.Types.PROJECT,
        position: 100,
      });
      const { uploadsBasePath, maxUploadFileSize } = sails.config.custom;
      original = { uploadsBasePath, maxUploadFileSize };
      sails.config.custom.uploadsBasePath = await mkdtemp(join(tmpdir(), 'planner-chunk-test-'));
      sails.config.custom.maxUploadFileSize = 1024 ** 3;
    });

    afterEach(async () => {
      const dir = sails.config.custom.uploadsBasePath;
      Object.assign(sails.config.custom, original);
      const { uploadedFiles } = await Attachment.qm.delete({ cardId: card.id });
      await Promise.all(uploadedFiles.map((file) => UploadedFile.qm.deleteOne(file.id)));
      await rm(dir, { recursive: true, force: true });
    });

    it('reconstructs multiple binary chunks, replays writes and completion, and checks visibility', async () => {
      const payload = randomBytes(49157);
      const args = input(payload.length);
      const events = [];
      const { info, warn, error } = sails.log;
      const capture = (...values) => events.push(JSON.stringify(values));
      Object.assign(sails.log, {
        info: capture,
        warn: capture,
        error: capture,
      });
      try {
        const [started, resumed] = await Promise.all([run(beginTool, args), run(beginTool, args)]);
        assert.deepEqual(resumed, started);
        const { uploadId, maxChunkBytes, nextOffset } = started;
        assert.equal(maxChunkBytes, 49152);
        assert.equal(nextOffset, 0);
        const first = {
          uploadId,
          offset: 0,
          dataBase64: payload.subarray(0, maxChunkBytes).toString('base64'),
        };
        const part = () => run(write, first);
        assert.deepEqual(await Promise.all([part(), part()]), [
          { nextOffset: maxChunkBytes },
          { nextOffset: maxChunkBytes },
        ]);
        assert.equal((await run(beginTool, args)).nextOffset, maxChunkBytes);
        await deny(finish, { uploadId });
        assert.equal(await Attachment.count({ cardId: card.id }), 0);
        const tail = {
          uploadId,
          offset: maxChunkBytes,
          dataBase64: payload.subarray(maxChunkBytes).toString('base64'),
        };
        assert.equal((await run(write, tail)).nextOffset, payload.length);
        await part();
        const { id } = await run(finish, { uploadId });
        // Completion must be recoverable from the ledger alone, after the spool is gone.
        const { db } = sails.getDatastore().manager;
        const receipt = await db.collection('mcp_attachment_receipts').findOne({ _id: uploadId });
        const command = await db.collection('mcp_command_keys').findOne({ _id: receipt.commandId });
        assert.equal(command.recordId, id);
        assert.deepEqual(await run(finish, { uploadId }), {
          id,
          replayed: true,
        });
        await deny(finish, { uploadId }, otherToken);
        assert.equal(await Attachment.count({ cardId: card.id }), 1);
        const { data } = await Attachment.qm.getOneById(id);
        const { uploadsBasePath, attachmentsPathSegment } = sails.config.custom;
        const file = join(
          uploadsBasePath,
          attachmentsPathSegment,
          data.uploadedFileId,
          data.filename,
        );
        assert.deepEqual(await readFile(file), payload);
        await role(BoardMembership.Roles.VIEWER);
        const start = await run(read, { id, offset: 0 });
        assert.equal(start.nextOffset, maxChunkBytes);
        assert.equal(start.size, payload.length);
        assert.equal(start.filename, args.filename);
        const last = await run(read, {
          id,
          offset: start.nextOffset,
          limit: 6,
        });
        assert.equal(last.nextOffset, null);
        assert.deepEqual(
          Buffer.concat([start, last].map((p) => Buffer.from(p.dataBase64, 'base64'))),
          payload,
        );
        await deny(read, { id, offset: -1 });
        await deny(read, { id, offset: payload.length });
        await deny(read, { id, offset: 0, limit: 49153 });
        await deny(read, { id, offset: 0, limit: 0 });
        const link = await Attachment.qm.createOne({
          cardId: card.id,
          type: Attachment.Types.LINK,
          name: 'Link',
          data: { url: 'https://example.test/' },
        });
        await deny(read, { id: link.id, offset: 0 });
        await truncate(file, 1024 ** 3 + 1);
        await deny(read, { id, offset: 0 });
        const gib = 1024 ** 3;
        await truncate(file, gib);
        await Attachment.updateOne(id).set({ data: { ...data, size: gib } });
        const boundary = await run(read, { id, offset: gib - 1 });
        assert.equal(boundary.dataBase64, 'AA==');
        assert.equal(boundary.nextOffset, null);
        await Attachment.updateOne(id).set({
          data: { ...data, size: gib + 1 },
        });
        await deny(read, { id, offset: 0 });
        await Attachment.updateOne(id).set({ data });
        await truncate(file, payload.length);
        await BoardMembership.destroyOne(membership.id);
        await deny(read, { id, offset: start.nextOffset });
        await deny(finish, { uploadId });
        const logs = events.join('');
        assert.ok(logs.includes(write));
        [first.dataBase64.slice(0, 24), token, args.idempotencyKey, uploadId].forEach((value) =>
          assert.ok(!logs.includes(value)),
        );
      } finally {
        Object.assign(sails.log, { info, warn, error });
      }
    });

    it('rejects gaps, conflicts, invalid encodings, wrong grants and role loss; cancellation releases the shared slot', async () => {
      const args = input(5);
      await role(BoardMembership.Roles.VIEWER);
      await deny(beginTool, args);
      await role(BoardMembership.Roles.EDITOR);
      const { uploadId } = await run(beginTool, args);
      const first = { uploadId, offset: 0, dataBase64: 'AQID' };
      await deny(beginTool, { ...args, size: 6 });
      await deny(beginTool, args, otherToken);
      await deny(write, first, otherToken);
      await deny(cancel, { uploadId }, otherToken);
      await deny(write, { ...first, offset: 1 });
      await deny(write, { ...first, dataBase64: '' });
      await deny(write, { ...first, dataBase64: 'AQ!!' });
      await deny(write, { ...first, dataBase64: 'AB==' });
      await deny(write, {
        ...first,
        dataBase64: Buffer.alloc(49153).toString('base64'),
      });
      assert.equal((await run(write, first)).nextOffset, 3);
      await deny(write, { ...first, dataBase64: 'AAID' });
      await deny(write, { ...first, offset: 2 });
      await deny(write, { ...first, offset: 3 });
      const tail = { uploadId, offset: 3, dataBase64: 'BAU=' };
      await role(BoardMembership.Roles.VIEWER);
      await deny(write, tail);
      await deny(beginTool, args);
      await role(BoardMembership.Roles.EDITOR);
      assert.equal((await run(beginTool, args)).nextOffset, 3);
      await run(write, tail);
      await role(BoardMembership.Roles.VIEWER);
      await deny(finish, { uploadId });
      await role(BoardMembership.Roles.EDITOR);
      const { storageLimit } = await InternalConfig.qm.getOneMain();
      try {
        await InternalConfig.qm.updateOneMain({ storageLimit: '1B' });
        await deny(finish, { uploadId });
      } finally {
        await InternalConfig.qm.updateOneMain({ storageLimit });
      }
      assert.equal(await Attachment.count({ cardId: card.id }), 0);
      const plan = await run('upload_attachment', args);
      const send = () =>
        call('put', new URL(plan.url).pathname)
          .set(plan.headers)
          .set('Authorization', `Bearer ${token}`)
          .send(Buffer.from([1, 2, 3, 4, 5]));
      await send().expect(429);
      await run(cancel, { uploadId });
      await deny(write, first);
      const { body: streamed } = await send().expect(201);
      const retry = await run(beginTool, args);
      await run(write, {
        uploadId: retry.uploadId,
        offset: 0,
        dataBase64: 'AQIDBAU=',
      });
      assert.deepEqual(await run(finish, { uploadId: retry.uploadId }), {
        id: streamed.id,
        replayed: true,
      });
      assert.equal((await run(finish, { uploadId: retry.uploadId })).id, streamed.id);
      assert.equal(await Attachment.count({ cardId: card.id }), 1);
    });

    it('enforces the inclusive GiB boundary and lower instance limit before staging', async () => {
      await deny(beginTool, input(1024 ** 3 + 1));
      const { uploadId } = await run(beginTool, input(1024 ** 3));
      await run(cancel, { uploadId });
      sails.config.custom.maxUploadFileSize = 12;
      await deny(beginTool, input(13));
      await deny(beginTool, { ...input(1), filename: '../evil' });
    });

    it('rechecks editor rights after storage processing and before publication', async () => {
      const { uploadId } = await run(beginTool, input(3));
      await run(write, { uploadId, offset: 0, dataBase64: 'AQID' });
      const manager = sails.hooks['file-manager'].getInstance();
      const { move } = manager;
      let stored;
      manager.move = async (...args) => {
        stored = await move.call(manager, ...args);
        await role(BoardMembership.Roles.VIEWER);
        return stored;
      };
      try {
        const denied = await invoke(finish, { uploadId });
        assert.equal(denied.content[0].text, 'Not enough rights.');
        assert.equal(await Attachment.count({ cardId: card.id }), 0);
        await assert.rejects(stat(stored), { code: 'ENOENT' });
      } finally {
        manager.move = move;
        await run(cancel, { uploadId });
      }
    });

    it('replays the documented example and denies a revoked reader between parts', async () => {
      const args = { ...input(5), idempotencyKey: 'example-file-0001' };
      const { uploadId } = await run(beginTool, args);
      assert.deepEqual(await run(write, { uploadId, offset: 0, dataBase64: 'AQID' }), {
        nextOffset: 3,
      });
      assert.deepEqual(await run(write, { uploadId, offset: 3, dataBase64: 'BAU=' }), {
        nextOffset: 5,
      });
      const { id } = await run(finish, { uploadId });
      const { structuredContent: first } = await invoke(
        read,
        { id, offset: 0, limit: 3 },
        otherToken,
      );
      assert.equal(first.dataBase64, 'AQID');
      assert.equal(first.nextOffset, 3);
      const last = await run(read, { id, offset: 3 });
      assert.equal(last.dataBase64, 'BAU=');
      assert.equal(last.nextOffset, null);
      await call('post', '/mcp/oauth/revoke')
        .type('form')
        .send({ client_id: session().client.client_id, token: otherToken })
        .expect(200);
      await rpc(otherToken, {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: read, arguments: { id, offset: 3 } },
      }).expect(401);
    });
  });
};
