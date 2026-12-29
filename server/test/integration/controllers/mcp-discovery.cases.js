const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

const { destroy } = require('../../../discovery');
const inbox = require('../../../discovery/inbox');
const { account, fixture } = require('../../helpers/discovery');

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

const describeMember = async (client, peer, actor) => {
  const { discoveryId, project, member, other, run } = await fixture();
  const docs = readFileSync(resolve(__dirname, '../../../../docs/mcp.md'), 'utf8');
  const ids = { 20: discoveryId, 31: member.id };
  const [summary, roster, set, updated, clear, history] = docs
    .split('### Describe a participant as a project manager')[1]
    .split('```text')[1]
    .split('```')[0]
    .trim()
    .split('\n')
    .map((line) => {
      const [name, json] = line.split(/ (.*)/);
      const args = JSON.parse(json, (_, value) =>
        typeof value === 'string' && Object.hasOwn(ids, value) ? ids[value] : value,
      );
      return [name, args];
    });
  const [tool, request] = set;
  const edit = (expectedRevision, userId, roleDescription) => ({
    discoveryId,
    expectedRevision,
    idempotencyKey: randomUUID(),
    data: { userId, roleDescription },
  });
  const head = async () => (await call(client, ...summary)).item.revision;
  const participant = async (query) =>
    (await call(client, ...query)).items.find((row) => row.id === member.id);
  const unread = await inbox.list(member);
  assert.ok(unread.items.some((item) => item.type === 'invite'));
  // Administrator read access and management of another project are insufficient.
  await Project.qm.createOne({ name: 'Unrelated' }, { user: actor });
  await deny(client, tool, { ...request, idempotencyKey: randomUUID() });
  await User.qm.updateOne(actor.id, { role: User.Roles.BOARD_USER });
  const management = await ProjectManager.qm.createOne({ projectId: project.id, userId: actor.id });
  const { item } = await call(client, ...summary);
  assert.ok(item.isManager && !item.isMember && !item.canInvite);
  assert.ok(!Object.hasOwn(await participant(roster), 'roleDescription'));
  await deny(client, tool, edit(item.revision, other.id, 'Not invited'));
  const receipt = await call(client, ...set);
  assert.deepEqual(receipt.recordIds, [member.id]);
  assert.deepEqual(await call(peer, ...set), { ...receipt, replayed: true });
  await deny(client, tool, { ...request, data: { ...request.data, roleDescription: 'Conflict' } });
  assert.equal((await participant(updated)).roleDescription, request.data.roleDescription);
  const { checkpoint } = await call(client, ...summary);
  const cleared = await call(client, ...clear);
  const events = (await call(client, ...history)).items;
  assert.equal(events.length, 3);
  assert.equal(events[0].memberChange, undefined);
  assert.equal(events[1].record.roleDescription, request.data.roleDescription);
  events.slice(1).forEach((event) => {
    assert.equal(event.memberChange, 'roleDescription');
    assert.equal(event.record.id, member.id);
    assert.equal(event.userId, actor.id);
    assert.equal(event.channel, 'mcp');
    assert.ok(!Object.hasOwn(event.record, 'memberChange'));
  });
  assert.ok(!Object.hasOwn(events[2].record, 'roleDescription'));
  const poll = await call(client, 'get_discovery_changes', { discoveryId, checkpoint, limit: 1 });
  assert.deepEqual(poll.items, [{ ...events[2], action: 'put' }]);
  assert.ok(poll.checkpoint);
  assert.deepEqual(await inbox.list(member), unread);

  await run('removeMember', { userId: member.id });
  await run('addMember', { userId: member.id });
  await deny(client, tool, edit(cleared.revision, member.id, 'Stale'));
  assert.ok(!Object.hasOwn(await participant(roster), 'roleDescription'));
  await run('addMember', { userId: actor.id });
  await ProjectManager.destroyOne(management.id);
  const revision = await head();
  await deny(client, ...set);
  await deny(client, tool, edit(revision, member.id, 'Peer edit'));
  const self = edit(revision, actor.id, '  Registration\nreview  ');
  const saved = await call(client, tool, self);
  assert.deepEqual(saved.recordIds, [actor.id]);
  assert.deepEqual(await call(client, tool, self), { ...saved, replayed: true });
  const rows = (await call(client, ...roster)).items;
  assert.equal(rows.find((row) => row.id === actor.id).roleDescription, 'Registration\nreview');
  assert.ok((await inbox.list(actor)).items.some((alert) => alert.discoveryId === discoveryId));
  return [self, edit(saved.revision, actor.id, 'Revoked')].map((args) => ({
    name: tool,
    arguments: args,
  }));
};

const fragmentedMembers = async (http, stdio) => {
  const { discoveryId, run, manager, member } = await fixture();
  const reviewers = await Promise.all(Array.from({ length: 7 }, () => account('Reviewer')));
  const people = [manager, member, ...reviewers];
  const roleDescription = '📋'.repeat(1000);
  // eslint-disable-next-line no-restricted-syntax
  for (const { id: userId } of people) {
    // eslint-disable-next-line no-await-in-loop
    if (![manager.id, member.id].includes(userId)) await run('addMember', { userId });
    // eslint-disable-next-line no-await-in-loop
    await run('setMemberRoleDescription', { userId, roleDescription });
  }
  const query = { discoveryId, section: 'members', limit: 8 };
  const page = (client, cursor) => call(client, 'list_discovery_records', { ...query, cursor });
  const first = await page(http);
  assert.equal(first.partComplete, false);
  const last = await page(stdio, first.nextCursor);
  assert.ok(last.partComplete && last.nextCursor);
  const rows = JSON.parse(first.jsonPart + last.jsonPart).items;
  assert.equal(rows.length, 8);
  rows.push(...(await page(http, last.nextCursor)).items);
  assert.deepEqual(rows.map(({ id }) => id).sort(), people.map(({ id }) => id).sort());
  assert.ok(rows.every((row) => row.roleDescription === roleDescription));
  await deny(stdio, 'set_discovery_member_role_description', {
    discoveryId,
    expectedRevision: (await call(http, 'get_discovery', { discoveryId })).item.revision,
    idempotencyKey: randomUUID(),
    data: { userId: member.id, roleDescription: 'Not a manager' },
  });
};

// Exercise the same member workflow on each grant. Read from the other
// transport too, but never let its retry key claim the first grant's receipt.
const directedRound = async (client, peer, actor) => {
  const { discoveryId, run, member, other } = await fixture();
  await run('addMember', { userId: actor.id });
  const summary = () => call(peer, 'get_discovery', { discoveryId });
  const records = (section, filter) =>
    call(peer, 'list_discovery_records', { discoveryId, section, filter });
  const envelope = (expectedRevision, data) => ({
    discoveryId,
    expectedRevision,
    data,
    idempotencyKey: randomUUID(),
  });
  const { item, checkpoint } = await summary();
  assert.ok(item.isMember && !item.isManager);
  const respondents = { mode: 'selected', userIds: [member.id] };
  const topic = await call(
    client,
    'save_discovery_topic',
    envelope(item.revision, {
      title: 'Eligibility',
      defaultRespondents: respondents,
    }),
  );
  const [topicId] = topic.recordIds;
  const batch = 'batch_discovery_questions';
  const saves = Array.from({ length: 7 }, (_, i) => ({
    action: 'saveQuestion',
    data: {
      topicId,
      type: 'text',
      prompt: `Registration ${i + 1}?`,
      respondents: { mode: 'everyone' },
    },
  }));
  const { recordIds: questionIds, revision } = await call(
    client,
    batch,
    envelope(topic.revision, { items: saves }),
  );
  const [questionId] = questionIds;
  const assignments = questionIds.map((id) => ({
    action: 'setRespondents',
    data: { questionId: id, respondents },
  }));
  const items = [...assignments, { action: 'publish', data: { questionIds } }];
  const { eligibilityToken } = await summary();
  assert.ok(eligibilityToken);
  const request = envelope(revision, { eligibilityToken, items });
  await deny(client, batch, envelope(revision, { items: [...items, ...saves] }));
  await deny(
    client,
    batch,
    envelope(revision, {
      items: [
        assignments[0],
        {
          action: 'setRespondents',
          data: {
            questionId: questionIds[1],
            respondents: { mode: 'selected', userIds: [other.id] },
          },
        },
      ],
    }),
  );
  assert.equal((await summary()).item.revision, revision);
  const result = await call(client, batch, request);
  assert.deepEqual(await call(client, batch, request), {
    ...result,
    replayed: true,
  });
  await deny(client, batch, { ...request, data: { items: [saves[0]] } });
  await deny(peer, batch, request);
  await deny(client, batch, { ...request, idempotencyKey: randomUUID() });
  const notifications = await inbox.list(member);
  assert.deepEqual(
    notifications.items.filter((a) => a.type !== 'invite').map((a) => [a.type, a.count]),
    [['publish', 7]],
  );
  assert.ok((await records('members')).items.some((m) => m.id === member.id && m.eligible));
  assert.deepEqual((await records('topics')).items[0].defaultRespondents.userIds, [member.id]);
  const questions = (await records('questions')).items;
  assert.equal(questions.length, 7);
  assert.ok(
    questions.every(
      (q) => q.coverage.expected[0].pending && q.effectiveRespondents.userIds[0] === member.id,
    ),
  );
  await run('answer', { questionId, promptVersion: 1, text: 'Volunteer' }, actor);
  assert.equal((await records('questions', 'unanswered')).items.length, 6);
  assert.equal((await records('questions', 'outstanding')).items.length, 7);
  const pending = 'list_discovery_pending_responses';
  const args = { discoveryId, participantId: member.id, limit: 3 };
  const first = await call(client, pending, args);
  const next = { ...args, cursor: first.nextCursor };
  assert.equal((await call(peer, pending, next)).items[0].questions.length, 3);
  const preview = await summary();
  const assigned = await call(
    client,
    'set_discovery_respondents',
    envelope(preview.item.revision, {
      questionId,
      respondents: { mode: 'selected', userIds: [actor.id, member.id] },
      eligibilityToken: preview.eligibilityToken,
    }),
  );
  await deny(peer, pending, next);
  await call(
    client,
    'transition_discovery_question',
    envelope(assigned.revision, {
      questionId,
      state: 'clarification',
      reason: 'Confirm eligibility',
      clarificationUserIds: [member.id],
    }),
  );
  const backlog = await call(peer, pending, { discoveryId });
  assert.deepEqual(backlog.items[0].questions.find((q) => q.questionId === questionId).reasons, [
    'response',
    'clarification',
  ]);
  const history = await call(peer, 'get_discovery_history', {
    discoveryId,
    kind: 'question',
    entityId: questionId,
  });
  assert.ok(history.items.some((e) => e.record.clarification?.userIds.includes(member.id)));
  const changes = [];
  let cursor;
  do {
    // eslint-disable-next-line no-await-in-loop
    const page = await call(peer, 'get_discovery_changes', {
      discoveryId,
      checkpoint,
      limit: 10,
      cursor,
    });
    changes.push(...page.items);
    cursor = page.nextCursor;
    if (!cursor) assert.ok(page.checkpoint);
  } while (cursor);
  assert.ok(changes.some((e) => e.record.clarification?.userIds.includes(member.id)));
  assert.doesNotMatch(JSON.stringify({ history, changes, questions }), /membershipRevisions/);
  assert.equal((await inbox.list(member)).items.find((a) => a.type === 'publish').count, 7);

  // A full 20 operations with a large shared draft crosses the JSON fragment boundary.
  const drafts = Array.from({ length: 20 }, (_, i) => ({
    action: 'saveQuestion',
    data: { topicId, type: 'text', prompt: i ? `Exception ${i}?` : 'Q'.repeat(17000) },
  }));
  await call(client, batch, envelope((await summary()).item.revision, { items: drafts }));
  const query = { discoveryId, section: 'questions', filter: 'draft' };
  const start = await call(client, 'list_discovery_records', query);
  assert.equal(start.partComplete, false);
  let part = start;
  let json = start.jsonPart;
  while (!part.partComplete) {
    // eslint-disable-next-line no-await-in-loop
    part = await call(peer, 'list_discovery_records', { ...query, cursor: part.nextCursor });
    json += part.jsonPart;
  }
  const captured = JSON.parse(json).items;
  assert.equal(captured.length, 20);
  assert.ok(captured.every((q) => q.effectiveRespondents.userIds[0] === member.id));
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
  await directedRound(http, stdio, manager);
  await directedRound(stdio, http, manager);
};

module.exports = { checkScope, describeMember, fragmentedMembers, discoveryRoundTrip };
