const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

const { destroy } = require('../../../discovery');
const { fixture } = require('../../helpers/discovery');

const call = async (client, name, args) => {
  const response = await client.callTool({ name, arguments: args });
  assert.ok(!response.isError, response.content[0].text);
  return response.structuredContent;
};
const deny = async (client, name, args) => {
  assert.equal((await client.callTool({ name, arguments: args })).isError, true);
};

const checkScope = async (http, stdio, manager) => {
  // Keep the same grants across promotions, demotions and independent memberships.
  const sample = await fixture();
  const { board } = await Board.qm.createOne(
    { projectId: sample.project.id, name: 'Restricted', position: 100 },
    { user: sample.manager },
  );
  const list = await List.create({
    boardId: board.id,
    type: List.Types.ACTIVE,
    name: 'Restricted',
    position: 100,
  }).fetch();
  const boardArgs = { type: 'board', id: board.id };
  const investigation = { discoveryId: sample.discoveryId };
  const checkAccess = (canBoard, canInvestigate) =>
    Promise.all(
      [http, stdio].map(async (client) => {
        await (canBoard ? call : deny)(client, 'get_record', boardArgs);
        await (canInvestigate ? call : deny)(client, 'get_discovery', investigation);
      }),
    );
  await checkAccess(true, true);
  const reader = await call(stdio, 'get_discovery', investigation);
  assert.equal(reader.item.isManager, false);
  assert.equal(reader.item.isMember, false);
  await deny(stdio, 'create_card', {
    listId: list.id,
    name: 'No implicit editing',
    type: 'project',
    position: 1,
    idempotencyKey: randomUUID(),
  });
  assert.equal(await Card.count({ listId: list.id }), 0);
  await deny(http, 'save_discovery_topic', {
    ...investigation,
    expectedRevision: reader.item.revision,
    idempotencyKey: randomUUID(),
    data: { title: 'No implicit participation' },
  });
  await deny(stdio, 'create_discovery', {
    data: { projectId: sample.project.id, title: 'No implicit management' },
    idempotencyKey: randomUUID(),
  });
  try {
    await User.qm.updateOne(manager.id, { role: User.Roles.PROJECT_OWNER });
    await checkAccess(false, false);
    const membership = await BoardMembership.qm.createOne({
      projectId: sample.project.id,
      boardId: board.id,
      userId: manager.id,
      role: BoardMembership.Roles.VIEWER,
    });
    await checkAccess(true, false);
    await sample.run('addMember', { userId: manager.id });
    await checkAccess(true, true);
    await BoardMembership.destroyOne(membership.id);
    await checkAccess(false, true);
    const shell = await call(stdio, 'get_record', { type: 'project', id: sample.project.id });
    assert.deepEqual(Object.keys(shell).sort(), ['id', 'name', 'url']);
    await sample.run('removeMember', { userId: manager.id });
    await checkAccess(false, false);
  } finally {
    await User.qm.updateOne(manager.id, { role: User.Roles.ADMIN });
  }
  await checkAccess(true, true);
};

// Two independently authorized connections for one account, including stdio's
// default workspace:read grant. Bytes travel only in MCP tool calls.
const discoveryRoundTrip = async (http, stdio, projectId, manager) => {
  const created = await call(http, 'create_discovery', {
    data: { projectId, title: 'Registration' },
    idempotencyKey: randomUUID(),
  });
  const discoveryId = created.id;
  const summary = await call(stdio, 'get_discovery', { discoveryId });
  assert.equal(summary.item.revision, created.revision);
  const begin = {
    discoveryId,
    expectedRevision: created.revision,
    filename: 'fixture.txt',
    size: 5,
    idempotencyKey: randomUUID(),
  };
  const { uploadId } = await call(stdio, 'begin_discovery_upload', begin);
  const first = { discoveryId, uploadId, offset: 0, dataBase64: 'YWJj' };
  await deny(http, 'write_discovery_chunk', first);
  await call(stdio, 'write_discovery_chunk', first);
  assert.equal((await call(stdio, 'write_discovery_chunk', first)).nextOffset, 3);
  assert.equal((await call(stdio, 'begin_discovery_upload', begin)).nextOffset, 3);
  await deny(stdio, 'write_discovery_chunk', { ...first, dataBase64: 'YWJh' });
  await call(stdio, 'write_discovery_chunk', { ...first, offset: 3, dataBase64: 'ZGU=' });
  const finish = { discoveryId, uploadId, idempotencyKey: begin.idempotencyKey };
  const { id: fileId } = await call(stdio, 'finish_discovery_upload', finish);
  assert.equal((await call(stdio, 'finish_discovery_upload', finish)).id, fileId);
  const { downloadId } = await call(http, 'download_discovery_file', { discoveryId, fileId });
  const request = { discoveryId, downloadId, offset: 0, limit: 3 };
  await deny(stdio, 'read_discovery_chunk', request);
  const part = await call(http, 'read_discovery_chunk', request);
  assert.equal(part.dataBase64, 'YWJj');
  assert.equal(
    (await call(http, 'read_discovery_chunk', { ...request, offset: part.nextOffset })).dataBase64,
    'ZGU=',
  );
  const report = await call(http, 'save_discovery_document', {
    discoveryId,
    expectedRevision: (await call(http, 'get_discovery', { discoveryId })).item.revision,
    idempotencyKey: randomUUID(),
    data: { type: 'findings', text: '# Регистрация' },
  });
  const captured = await call(stdio, 'create_discovery_snapshot', {
    discoveryId,
    expectedRevision: report.revision,
    idempotencyKey: randomUUID(),
    data: { title: 'Round one', reason: 'Freeze evidence', summary: 'Before review' },
  });
  const detach = {
    discoveryId,
    expectedRevision: captured.revision,
    idempotencyKey: randomUUID(),
    data: { sourceId: fileId },
  };
  await deny(stdio, 'detach_discovery_source', { ...detach, expectedRevision: report.revision });
  const detached = await call(http, 'detach_discovery_source', detach);
  assert.equal(detached.revision, captured.revision + 1);
  assert.deepEqual(detached.recordIds, [fileId]);
  assert.deepEqual(await call(http, 'detach_discovery_source', detach), {
    ...detached,
    replayed: true,
  });
  const sources = { discoveryId, section: 'sources' };
  assert.deepEqual((await call(stdio, 'list_discovery_records', sources)).items, []);
  const historical = await call(stdio, 'list_discovery_records', {
    ...sources,
    snapshotId: captured.recordIds[0],
  });
  assert.equal(historical.items[0].id, fileId);
  const retained = await call(stdio, 'download_discovery_file', { discoveryId, fileId });
  const bytes = await call(stdio, 'read_discovery_chunk', {
    discoveryId,
    downloadId: retained.downloadId,
    offset: 0,
  });
  assert.equal(bytes.dataBase64, 'YWJjZGU=');

  const exportPart = async (client, format) => {
    const result = await call(client, 'export_discovery_findings', {
      discoveryId,
      format,
      snapshotId: captured.recordIds[0],
    });
    const { dataBase64 } = await call(client, 'read_discovery_chunk', {
      discoveryId,
      downloadId: result.downloadId,
      offset: 0,
    });
    return Buffer.from(dataBase64, 'base64').toString();
  };
  assert.equal(await exportPart(http, 'md'), '# Регистрация');
  assert.match(await exportPart(stdio, 'pdf'), /^%PDF-/);

  const pin = async (client) => {
    const { downloadId: pinned } = await call(client, 'export_discovery_findings', {
      discoveryId,
      format: 'md',
      snapshotId: captured.recordIds[0],
    });
    return () =>
      deny(client, 'read_discovery_chunk', { discoveryId, downloadId: pinned, offset: 0 });
  };
  const httpDenied = await pin(http);
  const stdioDenied = await pin(stdio);
  // Only a confirmed manager action outside MCP can destroy this fixture.
  await destroy(manager, discoveryId, { expectedRevision: detached.revision, confirm: true });
  await httpDenied();
  await stdioDenied();
};

module.exports = { checkScope, discoveryRoundTrip };
