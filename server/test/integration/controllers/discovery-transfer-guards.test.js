const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { mock } = require('node:test');

const { fixture } = require('../../helpers/discovery');
const { collection } = require('../../../db/mongo');
const storage = require('../../../discovery/file-storage');
const { createSpool } = require('../../../mcp/attachment-spool');
const { discoveryTools } = require('../../../mcp/discovery-tools');

const setup = async () => {
  const workspace = await fixture();
  const { discoveryId, member, read } = workspace;
  const grant = { id: randomUUID(), user: member };
  const spool = createSpool();
  let authorized = true;
  const tools = discoveryTools(async () => (authorized ? grant : null), spool);
  const call = async (name, args) => {
    const tool = tools.find((entry) => entry.name === name);
    return tool.run(grant, tool.schema.parse({ discoveryId, ...args }));
  };
  const prepare = async (questionId) => {
    const idempotencyKey = randomUUID();
    const { uploadId } = await call('begin_discovery_upload', {
      expectedRevision: (await read()).item.revision,
      questionId,
      filename: 'evidence.txt',
      size: 3,
      idempotencyKey,
    });
    await call('write_discovery_chunk', { uploadId, offset: 0, dataBase64: 'YWJj' });
    return () => call('finish_discovery_upload', { uploadId, idempotencyKey });
  };
  const authorize = (value) => {
    authorized = value;
  };
  return { ...workspace, prepare, call, authorize, spool };
};

describe('Discovery transfer guards', function suite() {
  this.timeout(30000);

  afterEach(() => mock.reset());

  [false, true].forEach((answer) => {
    it(`discards a ${answer ? 'staged answer file' : 'source'} revoked during storage`, async () => {
      const { prepare, authorize, run, read, member, spool } = await setup();
      let questionId;
      if (answer) {
        const { id: topicId } = await run('saveTopic', { title: 'Topic' });
        const question = await run('saveQuestion', { topicId, prompt: 'Why?', type: 'text' });
        questionId = question.id;
        await run('publish', { questionIds: [questionId] });
      }
      const before = await read();
      const finish = await prepare(questionId);
      const { save } = storage;
      let fileId;
      mock.method(storage, 'save', async (id, ...args) => {
        fileId = id;
        await save(id, ...args);
        authorize(false);
      });
      await assert.rejects(finish(), /authorization required/);
      assert.ok(fileId);
      assert.equal(await spool.current(member.id), null);
      assert.equal(await collection('discovery_stage').findOne({ _id: fileId }), null);
      assert.ok(!(await UploadedFile.findOne(storage.storageId(fileId))));
      authorize(true);
      await assert.rejects(finish());
      const after = await read();
      assert.equal(after.item.revision, before.item.revision);
      assert.deepEqual(after.sources, before.sources);
    });
  });

  it('checks grant and membership on retries and before returning file bytes', async () => {
    const { prepare, authorize, call, run, member, read } = await setup();
    const finish = await prepare();
    const result = await finish();
    assert.deepEqual(await finish(), { ...result, replayed: true });
    const { downloadId } = await call('download_discovery_file', { fileId: result.id });
    const part = () => call('read_discovery_chunk', { downloadId, offset: 0 });
    const { open } = storage;
    mock.method(
      storage,
      'open',
      async (...args) => {
        const file = await open(...args);
        authorize(false);
        return file;
      },
      { times: 1 },
    );
    await assert.rejects(part(), /authorization required/);
    await assert.rejects(finish(), /authorization required/);
    authorize(true);
    await run('removeMember', { userId: member.id });
    await assert.rejects(part());
    await assert.rejects(finish());
    assert.equal((await read()).sources.length, 1);
    await run('delete', { confirm: true });
  });

  it('extends the idle deadline only for successful authorized chunks', async () => {
    const { call, run, authorize } = await setup();
    await run('saveDocument', { type: 'findings', text: 'abc' });
    mock.timers.enable({ apis: ['setTimeout'] });
    const { downloadId } = await call('export_discovery_findings', { format: 'md' });
    const part = (offset) => call('read_discovery_chunk', { downloadId, offset, limit: 1 });
    mock.timers.tick(240000);
    assert.equal((await part(0)).dataBase64, 'YQ==');
    mock.timers.tick(240000);
    assert.equal((await part(1)).dataBase64, 'Yg==');
    mock.timers.tick(240000);
    await assert.rejects(part(99), /Invalid byte offset/);
    authorize(false);
    await assert.rejects(part(2), /authorization required/);
    authorize(true);
    mock.timers.tick(60001);
    await assert.rejects(part(2), /Transfer unavailable/);
  });
});
