const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { buffer } = require('node:stream/consumers');
const { setTimeout: delay } = require('node:timers/promises');
const sharp = require('sharp');
const { account, fixture } = require('../../helpers/discovery');
const { collection, transaction } = require('../../../db/mongo');
const { updateReferences } = require('../../../db/file-references');
const { storageId } = require('../../../discovery/file-storage');
const files = require('../../../discovery/files');

const bytes = Buffer.from('Discovery evidence');
const grant = { channel: 'mcp', grantId: 'grant-a' };
const references = async (id) => (await UploadedFile.findOne(storageId(id)))?.referencesTotal;

describe('Discovery files', function suite() {
  this.timeout(30000);

  let root;
  let file;
  let workspace;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'discovery-files-'));
    file = { path: path.join(root, 'spool'), name: 'source.txt' };
    await fs.writeFile(file.path, bytes);
    workspace = await fixture();
  });

  afterEach(async () => {
    await fs.rm(root, { force: true, recursive: true });
  });

  const publish = async () => {
    const { run } = workspace;
    const topic = await run('saveTopic', { title: 'Topic', introduction: '' });
    const question = await run('saveQuestion', {
      topicId: topic.id,
      prompt: 'What happened?',
      type: 'text',
    });
    await run('publish', { questionIds: [question.id] });
    return question.id;
  };

  it('isolates stages by user, question, channel and grant; promotes only on submission', async () => {
    const { discoveryId, member, manager, read, run } = workspace;
    const admin = await account('Uninvited administrator', User.Roles.ADMIN);
    const questionId = await publish();
    const before = await read();
    const staged = await files.uploadPath(member, discoveryId, file, questionId);
    const mcp = await files.uploadPath(member, discoveryId, file, questionId, grant);
    assert.equal((await read()).item.revision, before.item.revision);
    assert.deepEqual((await read()).sources, before.sources);
    await assert.rejects(files.download(manager, discoveryId, staged.id));
    await assert.rejects(files.download(admin, discoveryId, staged.id));
    await assert.rejects(files.download(member, discoveryId, staged.id, grant));
    await assert.rejects(files.download(member, discoveryId, mcp.id));
    await assert.rejects(files.download(member, discoveryId, mcp.id, { ...grant, grantId: 'b' }));
    const answer = { questionId, promptVersion: 1, text: 'Reply', fileIds: [staged.id] };
    await assert.rejects(run('answer', answer, member, grant));
    await assert.rejects(run('answer', answer, manager));
    const otherQuestion = await publish();
    await assert.rejects(run('answer', { ...answer, questionId: otherQuestion }, member));
    await assert.rejects(run('answer', { ...answer, fileIds: [staged.id, mcp.id] }, member));
    assert.deepEqual(
      await buffer((await files.download(member, discoveryId, staged.id)).stream),
      bytes,
    );
    await run('answer', { ...answer, fileIds: [mcp.id] }, member, grant);
    await assert.rejects(files.download(manager, discoveryId, staged.id));
    assert.deepEqual(
      await buffer((await files.download(manager, discoveryId, mcp.id)).stream),
      bytes,
    );
    await run('answer', answer, member);
    assert.equal(await references(staged.id), 1);
    assert.equal(await references(mcp.id), 1);
    assert.deepEqual(
      await buffer((await files.download(admin, discoveryId, mcp.id)).stream),
      bytes,
    );
    await User.qm.updateOne(admin.id, { role: User.Roles.PROJECT_OWNER });
    await assert.rejects(files.download(admin, discoveryId, mcp.id), { status: 404 });
    assert.deepEqual(
      await buffer((await files.download(manager, discoveryId, mcp.id)).stream),
      bytes,
    );
    await run('delete', { confirm: true });
  });

  it('rejects invalid questions, expired stages, stale writes and forged publication', async () => {
    const { discoveryId, member, read, run } = workspace;
    const questionId = await publish();
    await assert.rejects(files.uploadPath(member, discoveryId, file, { $ne: null }));
    await assert.rejects(files.uploadPath(member, discoveryId, file, discoveryId));
    await assert.rejects(
      files.uploadPath(member, discoveryId, file, null, { expectedRevision: 0 }),
    );
    const stage = await files.uploadPath(member, discoveryId, file, questionId);
    await assert.rejects(run('addSource', { sourceId: stage.id }, member));
    await collection('discovery_stage').updateOne(
      { _id: stage.id },
      { $set: { expiresAt: new Date(0) } },
    );
    await assert.rejects(files.download(member, discoveryId, stage.id));
    await files.sweep();
    assert.equal(await collection('discovery_stage').findOne({ _id: stage.id }), null);
    assert.equal((await read()).sources.length, 0);
    assert(!(await references(stage.id)));
  });

  it('bounds actual bytes and rechecks membership after storage, including preview reads', async () => {
    const { discoveryId, member, manager, run } = workspace;
    const questionId = await publish();
    const { maxUploadFileSize } = sails.config.custom;
    sails.config.custom.maxUploadFileSize = bytes.length - 1;
    try {
      await assert.rejects(files.uploadPath(member, discoveryId, file, questionId));
    } finally {
      sails.config.custom.maxUploadFileSize = maxUploadFileSize;
    }
    await sharp({ create: { width: 3, height: 3, channels: 3, background: 'blue' } })
      .png()
      .toFile(file.path);
    const stage = await files.uploadPath(member, discoveryId, file, questionId);
    const preview = { preview: true };
    const image = await files.download(member, discoveryId, stage.id, preview);
    assert.equal((await buffer(image.stream)).length, stage.previewSize);
    await assert.rejects(files.download(manager, discoveryId, stage.id, preview));
    await assert.rejects(files.download(member, discoveryId, stage.id, { ...grant, ...preview }));
    const store = sails.hooks['file-manager'].getInstance();
    const { save } = store;
    store.save = async (...args) => {
      await save.call(store, ...args);
      if (args[0].endsWith('/original')) await run('removeMember', { userId: member.id });
    };
    try {
      await assert.rejects(files.uploadPath(member, discoveryId, file, questionId));
    } finally {
      store.save = save;
    }
    await assert.rejects(files.download(member, discoveryId, stage.id, preview));
    assert.equal(await collection('discovery_stage').countDocuments({ targetId: discoveryId }), 0);
    await run('delete', { confirm: true });
  });

  it('retains snapshot evidence through detach and checks access again on every part', async () => {
    const { discoveryId, member, manager, other, read, run } = workspace;
    const source = await files.upload(
      manager,
      discoveryId,
      { fd: file.path, filename: file.name },
      null,
      {
        expectedRevision: (await read()).item.revision,
      },
    );
    await assert.rejects(fs.stat(file.path), { code: 'ENOENT' });
    assert.equal(await references(source.id), 1);
    const snapshot = await run('snapshot', {
      title: 'First',
      reason: 'Record evidence',
      summary: 'Initial',
    });
    await run('detachSource', { sourceId: source.id });
    assert.equal((await read()).sources.length, 0);
    assert.equal(await references(source.id), 1);
    assert.deepEqual(await files.audit(discoveryId), { checked: 1, issues: [] });
    const historical = await read(member, { view: 'snapshot', snapshotId: snapshot.id });
    assert(historical.sources.some(({ id }) => id === source.id));
    const part = await files.download(member, discoveryId, source.id, {
      ...grant,
      range: { start: 0, end: 2 },
    });
    assert.deepEqual(await buffer(part.stream), bytes.subarray(0, 3));
    await assert.rejects(files.download(other, discoveryId, source.id));
    await run('removeMember', { userId: member.id });
    await assert.rejects(files.download(member, discoveryId, source.id, grant));
    await assert.rejects(files.download(member, discoveryId, source.id, { preview: true }));
    await run('delete', { confirm: true });
    await assert.rejects(files.download(manager, discoveryId, source.id));
    assert(!(await references(source.id)));
  });

  it('rolls back cleanup and releases only Discovery references on confirmed deletion', async () => {
    const { discoveryId, manager, read, run } = workspace;
    const questionId = await publish();
    const stage = await files.uploadPath(manager, discoveryId, file, questionId);
    const source = await files.uploadPath(manager, discoveryId, file, null, {
      expectedRevision: (await read()).item.revision,
    });
    await updateReferences(storageId(source.id), 1);
    await assert.rejects(
      transaction(async () => {
        await files.cleanup(discoveryId);
        throw new Error('rollback');
      }),
      /rollback/,
    );
    assert.equal(await references(stage.id), 1);
    assert.equal(await references(source.id), 2);
    await run('delete', { confirm: true });
    assert(!(await references(stage.id)));
    assert.equal(await references(source.id), 1);
    const released = await updateReferences(storageId(source.id), -1);
    sails.helpers.utils.removeUnreferencedUploadedFiles(
      UploadedFile.qm.transformRowToModel(released),
    );
    // Let both background deletions finish before teardown drops the test database.
    for (let i = 0; i < 100; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      const remaining = await UploadedFile.count({
        id: [storageId(stage.id), storageId(source.id)],
      });
      if (!remaining) return;
      // eslint-disable-next-line no-await-in-loop
      await delay(20);
    }
    assert.fail('Released files were not purged');
  });
});
