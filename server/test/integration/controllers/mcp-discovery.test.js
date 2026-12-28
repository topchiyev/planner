const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

const { readFileSync } = require('node:fs');
const path = require('node:path');
const { execute, read: readDiscovery } = require('../../../discovery');
const { exportFindings } = require('../../../discovery/knowledge');
const inbox = require('../../../discovery/inbox');
const { fixture } = require('../../helpers/discovery');
const { getDraft, saveDraft, listDrafts } = require('../../../discovery/interviews');
const { discoveryTools } = require('../../../mcp/discovery-tools');
const { createSpool } = require('../../../mcp/attachment-spool');
const { withCommandKey } = require('../../../mcp/write-command');

const connect = (user, grantId = randomUUID()) => {
  const grant = { user, id: grantId };
  const tools = discoveryTools(async () => grant, createSpool());
  return async (name, args) => {
    const tool = tools.find((entry) => entry.name === name);
    return tool.run(grant, tool.schema.parse(args));
  };
};

const setup = async () => {
  const f = await fixture();
  const call = connect(f.member);
  const summary = () => call('get_discovery', { discoveryId: f.discoveryId });
  const edit = async (data) => ({
    discoveryId: f.discoveryId,
    expectedRevision: (await summary()).item.revision,
    idempotencyKey: randomUUID(),
    data,
  });
  return { ...f, call, summary, edit };
};

describe('Discovery MCP tools', function suite() {
  this.timeout(30000);

  it('replays the documented registration round with two independent respondents', async function round() {
    this.timeout(60000);
    const { manager, member, other, project } = await fixture();
    const board = await Board.create({
      name: 'Board',
      projectId: project.id,
      position: 100,
    }).fetch();
    const list = await List.create({
      name: 'Backlog',
      type: List.Types.ACTIVE,
      boardId: board.id,
      position: 100,
    }).fetch();
    const card = await Card.create({
      name: 'Registration',
      type: Card.Types.PROJECT,
      boardId: board.id,
      listId: list.id,
      ticketKind: 'featureRequest',
      ticketIndex: 1,
      ticketCode: 'TEST-FR-001',
      position: 100,
    }).fetch();
    const agent = connect(manager);
    const docs = readFileSync(path.resolve(__dirname, '../../../../docs/mcp.md'), 'utf8');
    const examples = docs
      .split('### Start and lead a round')[1]
      .split('```text')[1]
      .split('```')[0]
      .trim()
      .split('\n');
    const ids = { 10: project.id, 31: member.id, 40: card.id };
    assert.equal(examples.length, 7);
    let revision;
    // The sample uses illustrative IDs; retain the exact arguments and retry keys.
    // eslint-disable-next-line no-restricted-syntax
    for (const line of examples) {
      const [name, json] = line.split(/ (.*)/);
      const args = JSON.parse(json, (_, value) =>
        typeof value === 'string' && Object.hasOwn(ids, value) ? ids[value] : value,
      );
      // eslint-disable-next-line no-await-in-loop
      const result = await agent(name, args);
      revision = result.revision;
      ids[20] = result.id;
      if (name === 'save_discovery_topic') [ids[51]] = result.recordIds;
      if (name === 'batch_discovery_questions') [ids[61]] = result.recordIds;
    }
    const { 20: discoveryId, 51: topicId, 61: questionId } = ids;
    const write = async (name, data) => {
      const result = await agent(name, {
        data,
        discoveryId,
        expectedRevision: revision,
        idempotencyKey: randomUUID(),
      });
      revision = result.revision;
      return result.recordIds[0];
    };
    const respond = async (user, q, text) => {
      const result = await execute(
        user,
        discoveryId,
        'answer',
        { questionId: q, promptVersion: 1, text },
        { expectedRevision: revision },
      );
      revision = result.revision;
      return { answerId: result.result.id, revision };
    };
    await write('add_discovery_member', { userId: other.id });
    const visible = await connect(other)('list_discoveries', { projectId: project.id });
    assert.deepEqual(
      visible.items.map((row) => row.id),
      [discoveryId],
    );
    assert.deepEqual((await readDiscovery(member, discoveryId)).links, []);
    assert.deepEqual((await readDiscovery(other, discoveryId)).links, []);
    await respond(member, questionId, 'Include guests');
    const b = await respond(other, questionId, 'Customers only');
    await write('transition_discovery_question', {
      questionId,
      state: 'clarification',
      reason: 'Do guests qualify?',
      mentionUserIds: [member.id],
    });
    const follow = await write('save_discovery_question', {
      topicId,
      parentId: questionId,
      prompt: 'Who approves a guest?',
      type: 'text',
    });
    await write('publish_discovery_questions', { questionIds: [follow] });
    await respond(member, follow, 'Organizer approval is required.');
    const decision = await respond(member, questionId, 'Only organizer-approved guests');
    await write('transition_discovery_question', {
      questionId,
      state: 'resolved',
      conclusion: { text: 'Allow approved guests', evidence: [b, decision] },
    });
    const text = '# Регистрация\n\nOrganizer approval required.\n';
    await write('save_discovery_document', { type: 'findings', text });
    const snapshotId = await write('create_discovery_snapshot', {
      title: 'Round one',
      reason: 'Before moving review',
      summary: 'Verified exception',
    });
    await write('move_discovery_question', {
      questionId: follow,
      topicId,
      parentId: null,
      position: 200,
    });
    const changed = await agent('compare_discovery_snapshots', { discoveryId, snapshotId });
    assert.ok(changed.items.some((item) => item.entityId === follow && item.change === 'moved'));
    assert.equal(
      (await exportFindings(other, discoveryId, 'md', snapshotId)).buffer.toString(),
      text,
    );
    assert.equal(
      (await exportFindings(member, discoveryId, 'pdf')).buffer.subarray(0, 5).toString(),
      '%PDF-',
    );
    await write('update_discovery', { status: 'completed' });
    await assert.rejects(respond(other, follow, 'Too late'));
    await write('update_discovery', { status: 'active' });
    await respond(other, follow, 'Confirmed');
    assert.deepEqual(await Card.qm.getOneById(card.id), card);
  });

  it('charges one atomic investigation revision, validates the entire batch and rechecks receipt access', async () => {
    const { call, run, read, manager, member, other, discoveryId, edit } = await setup();
    const { id: topicId } = await run('saveTopic', { title: 'Accounts' });
    const save = {
      action: 'saveQuestion',
      data: { topicId, prompt: 'Who registers?', type: 'text' },
    };
    const batch = 'batch_discovery_questions';
    const args = await edit({
      items: Array.from({ length: 20 }, (_, i) => ({
        ...save,
        data: { ...save.data, position: i + 1 },
      })),
    });
    await assert.rejects(call(batch, { ...args, data: { items: [] } }));
    await assert.rejects(call(batch, { ...args, data: { items: [...args.data.items, save] } }));
    await assert.rejects(
      call(
        batch,
        await edit({ items: [save, { ...save, data: { ...save.data, parentId: '99999999999' } }] }),
      ),
    );
    await assert.rejects(call(batch, await edit({ items: [{ ...save, discoveryId: '2' }] })));
    assert.equal((await read()).questions.length, 0);
    const committed = await call(batch, args);
    assert.equal(committed.revision, args.expectedRevision + 1);
    assert.equal(committed.recordIds.length, 20);
    assert.deepEqual(await call(batch, args), { ...committed, replayed: true });
    await assert.rejects(call(batch, { ...args, data: { items: [save] } }), /key/);
    await assert.rejects(call(batch, { ...args, idempotencyKey: randomUUID() }), /conflict/);
    const publish = await edit({
      items: [{ action: 'publish', data: { questionIds: committed.recordIds } }],
    });
    await call(batch, publish);
    await call(batch, publish);
    assert.equal((await read()).questions.filter(({ state }) => state === 'open').length, 20);
    const { items } = await inbox.list(manager);
    assert.equal(
      items.filter((item) => item.discoveryId === discoveryId && item.type === 'publish').length,
      1,
    );
    await assert.rejects(connect(other)('get_discovery', { discoveryId }));
    await run('removeMember', { userId: member.id });
    await assert.rejects(call(batch, publish));
  });

  it('pins a snapshot-to-live comparison from the first text fragment', async () => {
    const { call, run, discoveryId } = await setup();
    const { id: snapshotId } = await run('snapshot', {
      title: 'Initial',
      reason: 'Audit',
      summary: 'Empty',
    });
    await run('saveDocument', { type: 'findings', text: 'a'.repeat(17000) });
    await run('saveDocument', { type: 'notes', text: 'Before' });
    const compare = (cursor) =>
      call('compare_discovery_snapshots', { discoveryId, snapshotId, limit: 1, cursor });
    const first = await compare();
    assert.equal(first.partComplete, false);
    await run('saveDocument', { type: 'notes', text: 'After' });
    const rest = await compare(first.nextCursor);
    assert.equal(rest.partComplete, true);
    const second = await compare(rest.nextCursor);
    assert.equal(second.items[0].after.text, 'Before');
  });

  it('never retries an uncertain operation', async () => {
    const { member } = await fixture();
    const grant = { user: member, id: randomUUID() };
    const key = randomUUID();
    let attempts = 0;
    const submit = () =>
      withCommandKey(grant, 'create_discovery_snapshot', 'discovery', key, {}, async () => {
        attempts += 1;
        throw new Error('interrupted');
      });
    await assert.rejects(submit(), /interrupted/);
    await assert.rejects(submit(), /unknown/);
    assert.equal(attempts, 1);
  });

  it('keeps same-user private drafts separate from submissions, escalation and MCP history', async () => {
    const { call, run, read, manager, member, discoveryId, edit } = await setup();
    const { id: topicId } = await run('saveTopic', { title: 'Accounts' });
    const { id: questionId, promptVersion } = await run('saveQuestion', {
      topicId,
      prompt: 'Who registers?',
      type: 'text',
    });
    await run('publish', { questionIds: [questionId] });
    const records = (section, snapshotId) =>
      call('list_discovery_records', { discoveryId, section, snapshotId });
    const shared = async () => ({
      workspace: await read(member),
      notifications: await inbox.list(member),
      questions: await records('questions'),
      answers: await records('answers'),
      history: await call('get_discovery_history', {
        discoveryId,
        kind: 'question',
        entityId: questionId,
      }),
    });
    const before = await shared();
    const draft = await saveDraft(member, discoveryId, questionId, {
      version: 0,
      content: { promptVersion, text: 'browser only' },
    });
    const resume = () => listDrafts(member, discoveryId, {});
    assert.deepEqual(await resume(), { items: [questionId] });
    assert.deepEqual(await shared(), before);
    await assert.rejects(records('drafts'));
    const snapshot = await run('snapshot', {
      title: 'Accounts',
      reason: 'Baseline',
      summary: 'Before answers',
    });
    assert.deepEqual(await records('questions', snapshot.id), before.questions);
    assert.deepEqual(await records('answers', snapshot.id), before.answers);
    const answer = { questionId, promptVersion, text: 'Customers' };
    await assert.rejects(
      call('answer_discovery_question', await edit({ ...answer, draftVersion: 1 })),
    );
    const {
      recordIds: [answerId],
    } = await call('answer_discovery_question', await edit(answer));
    assert.deepEqual(await getDraft(member, discoveryId, questionId), draft);
    assert.deepEqual(await resume(), { items: [questionId] });
    const history = await call('get_discovery_history', {
      discoveryId,
      kind: 'answer',
      entityId: answerId,
    });
    assert.equal(history.items[0].channel, 'mcp');
    assert.equal(history.items[0].userId, member.id);
    assert.ok(!JSON.stringify(history).includes('browser only'));
    await call(
      'save_discovery_comment',
      await edit({ answerId, text: 'Confirm eligibility?', mentionUserIds: [manager.id] }),
    );
    await call(
      'transition_discovery_question',
      await edit({ questionId, state: 'clarification', reason: 'Disputed eligibility' }),
    );
    const { questions } = await read();
    assert.equal(questions[0].state, 'clarification');
    assert.ok(!questions[0].conclusion);
  });

  it('pins polls through interleaved writes and binds positions to actor, workspace and arguments', async () => {
    const { summary, call, manager, member, run, discoveryId } = await setup();
    const { checkpoint } = await summary();
    await run('saveTopic', { title: 'First' });
    await run('saveTopic', { title: 'Second' });
    const name = 'get_discovery_changes';
    const args = { checkpoint, discoveryId, limit: 1 };
    const first = await call(name, args);
    assert.ok(first.nextCursor && !first.checkpoint);
    const next = { ...args, cursor: first.nextCursor };
    await assert.rejects(call(name, { ...next, limit: 2 }));
    await assert.rejects(connect(manager)(name, next));
    await assert.rejects(call(name, { ...args, discoveryId: '9999999999' }), /cursor/);
    await assert.rejects(call(name, { ...args, checkpoint: `${checkpoint}x` }), /cursor/);
    const late = await run('saveTopic', { title: 'Third' });
    const resume = connect(member);
    let page = first;
    const events = [];
    while (page) {
      events.push(...page.items);
      if (!page.nextCursor) break;
      // eslint-disable-next-line no-await-in-loop
      page = await resume(name, { ...args, cursor: page.nextCursor });
    }
    assert.deepEqual(
      events.filter((e) => e.kind === 'topic').map((e) => e.record.title),
      ['First', 'Second'],
    );
    const later = await resume(name, { discoveryId, checkpoint: page.checkpoint });
    assert.ok(later.items.some((e) => e.entityId === late.id));
    await run('removeMember', { userId: member.id });
    await assert.rejects(resume(name, next));
  });

  it('reconstructs long captured Findings across clients and rejects mixed live fragments', async () => {
    const { member, call, run, discoveryId, edit } = await setup();
    const text = 'Регистрация 🧭\n'.repeat(1600);
    await call('save_discovery_document', await edit({ type: 'findings', text }));
    const args = await edit({ title: 'Baseline', reason: 'Review', summary: 'Eligibility' });
    const saved = await call('create_discovery_snapshot', args);
    assert.deepEqual(await call('create_discovery_snapshot', args), { ...saved, replayed: true });
    const snapshotId = saved.recordIds[0];
    const read = 'list_discovery_records';
    const query = { discoveryId, section: 'documents' };
    const first = await call(read, query);
    assert.ok(first.nextCursor);
    await run('saveDocument', { type: 'findings', text: 'Revised' });
    await assert.rejects(call(read, { ...query, cursor: first.nextCursor }));
    const second = connect(member);
    let cursor;
    let json = '';
    do {
      // eslint-disable-next-line no-await-in-loop
      const part = await second(read, { ...query, snapshotId, cursor });
      json += part.jsonPart;
      cursor = part.nextCursor;
    } while (cursor);
    assert.equal(JSON.parse(json).items.find((d) => d.type === 'findings').text, text);
    const { downloadId } = await second('export_discovery_findings', {
      discoveryId,
      snapshotId,
      format: 'md',
    });
    const request = { discoveryId, downloadId, offset: 0, limit: 10 };
    await second('read_discovery_chunk', request);
    await run('removeMember', { userId: member.id });
    await assert.rejects(second('read_discovery_chunk', { ...request, offset: 10 }));
    await assert.rejects(second('compare_discovery_snapshots', { discoveryId, snapshotId }));
  });
});
