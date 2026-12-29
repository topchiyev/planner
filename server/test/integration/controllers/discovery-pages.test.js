const assert = require('node:assert/strict');
const { z } = require('zod');

const { fixture } = require('../../helpers/discovery');
const { collection } = require('../../../db/mongo');
const { execute, list } = require('../../../discovery');
const inbox = require('../../../discovery/inbox');
const { discoveryReads } = require('../../../mcp/discovery-reads');
const { readCursor } = require('../../../mcp/read-cursor');
const { rewindPipeline } = require('../../../discovery/coverage');

const call = (user, name, input) => {
  const tool = discoveryReads.find((entry) => entry.name === name);
  return tool.run({ user }, z.strictObject(tool.schema).parse(input));
};
const capture = (run) => run('snapshot', { title: 'Review', reason: 'Audit', summary: 'Baseline' });

const interview = async () => {
  const f = await fixture();
  const { run, member } = f;
  const { id: topicId } = await run('saveTopic', { title: 'Topic' });
  const question = (prompt, parentId = null) =>
    run('saveQuestion', { topicId, parentId, type: 'text', position: 1, prompt });
  const { id: root } = await question('Root');
  const { id: child } = await question('Follow-up', root);
  await question('Draft');
  await run('publish', { questionIds: [root, child] });
  const answer = { questionId: root, promptVersion: 1, text: 'First' };
  const first = await run('answer', answer);
  await run('transition', {
    questionId: root,
    state: 'resolved',
    conclusion: { text: 'Decision', evidence: [{ answerId: first.id, revision: first.revision }] },
  });
  const second = await run('answer', { ...answer, text: 'Second' }, member);
  return { ...f, topicId, root, child, first, second };
};

describe('Scoped Discovery pages', function suite() {
  this.timeout(30000);

  it('filters live records by parent, question, answer and state, and binds continuations', async () => {
    const { read, run, manager, member, discoveryId, topicId, root, child, first, second } =
      await interview();
    const page = (section, query) => read(manager, { view: 'records', section, ...query });
    const comment = await run('comment', { answerId: first.id, text: 'Why?' });
    await run('comment', { answerId: second.id, text: 'Other' });
    await run('answer', { questionId: child, promptVersion: 1, text: 'Child' });
    const roots = await page('questions', { topicId, parentId: null, filter: 'review' });
    assert.deepEqual(
      roots.items.map((q) => q.id),
      [root],
    );
    const children = await page('questions', { parentId: root, filter: 'outstanding' });
    assert.deepEqual(
      children.items.map((q) => q.id),
      [child],
    );
    assert.deepEqual((await page('questions', { topicId: child })).items, []);
    assert.deepEqual((await page('comments', { answerId: first.id })).items, [comment]);
    const query = { questionId: root, limit: 1 };
    const { items, next } = await page('answers', query);
    assert.deepEqual(items, [first]);
    assert.ok(next);
    assert.deepEqual(await page('answers', { ...query, after: next }), {
      items: [second],
      next: null,
    });
    await assert.rejects(page('answers', { ...query, questionId: child, after: next }));
    await assert.rejects(page('answers', { questionId: { $ne: null } }));
    await assert.rejects(page('comments', { answerId: { $in: [first.id] } }));
    await assert.rejects(page('questions', { parentId: { $exists: true } }));
    await assert.rejects(page('drafts'));
    await assert.rejects(page('stages'));
    const args = { discoveryId, section: 'questions', filter: 'outstanding', limit: 1 };
    const tool = 'list_discovery_records';
    const { nextCursor: cursor } = await call(manager, tool, args);
    assert.ok(cursor);
    assert.equal((await call(manager, tool, { ...args, cursor })).items[0].id, child);
    await assert.rejects(call(member, tool, { ...args, cursor }));
    await assert.rejects(call(manager, tool, { ...args, limit: 2, cursor }));
    await run('comment', { answerId: second.id, text: 'Changed' });
    await assert.rejects(call(manager, tool, { ...args, cursor }));
  });

  it('restarts live audience pages on deactivation but keeps captured pages stable', async () => {
    const { manager, member, run, read } = await fixture();
    const defaultRespondents = { mode: 'selected', userIds: [member.id] };
    const { id: topicId } = await run('saveTopic', { title: 'First', defaultRespondents });
    await run('saveTopic', { title: 'Second', defaultRespondents });
    const save = (prompt) => run('saveQuestion', { topicId, prompt, type: 'text' });
    const first = await save('One');
    const second = await save('Two');
    await run('publish', { questionIds: [first.id, second.id] });
    const { id: snapshotId } = await capture(run);
    const page = (section, args) => read(manager, { view: 'records', section, limit: 1, ...args });
    const sections = ['members', 'topics', 'questions'];
    const live = await Promise.all(sections.map((section) => page(section)));
    const captured = await Promise.all(sections.map((section) => page(section, { snapshotId })));
    assert.equal(live[2].items[0].coverage.expected[0].pending, true);
    await User.qm.updateOne(member.id, { isDeactivated: true });
    await Promise.all(
      sections.map(async (section, i) => {
        assert.ok(live[i].next && captured[i].next);
        assert.equal('start' in live[i], false);
        await assert.rejects(page(section, { after: live[i].next }), { status: 409 });
        const last = await page(section, { snapshotId, after: captured[i].next });
        assert.equal(last.items.length, 1);
        if (section === 'questions')
          assert.equal(last.items[0].coverage.expected[0].available, true);
      }),
    );
    const fresh = await page('questions');
    assert.equal(fresh.items[0].coverage.expected[0].pending, false);
    assert.equal(fresh.items[0].coverage.expected[0].available, false);
  });

  it('rejects membership-key continuations on live and snapshot member lists', async () => {
    const { discoveryId, manager, member, run, read } = await fixture();
    const snapshot = await capture(run);
    const row = await collection('discovery_member').findOne({ discoveryId }, { sort: { _id: 1 } });
    const check = async (revision, options) => {
      const args = { view: 'records', section: 'members', ...options, limit: 1 };
      const legacy = readCursor(['discovery-records', manager.id, discoveryId, revision, args]);
      await assert.rejects(read(manager, { ...args, after: legacy.encode({ id: row._id }) }), {
        status: 409,
      });
      const first = await read(manager, args);
      assert.ok(first.next);
      const second = await read(manager, { ...args, after: first.next });
      assert.deepEqual([first.items[0].id, second.items[0].id], [manager.id, member.id].sort());
      assert.equal(second.next, null);
    };
    await check(snapshot.revision, {});
    await check(snapshot.capturedRevision, { snapshotId: snapshot.id });
  });

  it('seeks to historical answers at a clarification cutoff despite deep revision history', async () => {
    const { discoveryId, manager, member, run, read } = await fixture();
    const { id: topicId } = await run('saveTopic', { title: 'Fees' });
    const { id: questionId } = await run('saveQuestion', {
      topicId,
      type: 'text',
      prompt: 'Charge a fee?',
      respondents: { mode: 'selected', userIds: [member.id] },
    });
    await run('publish', { questionIds: [questionId] });
    const answer = { questionId, promptVersion: 1, text: 'Yes' };
    const first = await run('answer', answer, member);
    const versions = collection('discovery_version');
    const original = await versions.findOne(
      { discoveryId, kind: 'answer', entityId: first.id },
      { projection: { _id: 0 } },
    );
    const edits = Array.from({ length: 1000 }, (_, i) => {
      const revision = first.revision + i + 1;
      return { ...original, revision, record: { ...first, revision, text: `Edit ${i}` } };
    });
    await versions.insertMany(edits);
    const { revision, text } = edits.at(-1).record;
    await collection('discovery_answer').updateOne({ _id: first.id }, { $set: { revision, text } });
    await collection('discovery').updateOne({ _id: discoveryId }, { $set: { revision } });
    const request = await run('transition', {
      questionId,
      state: 'clarification',
      reason: 'Exceptions?',
      clarificationUserIds: [member.id],
    });
    const before = await capture(run);
    await run('answer', { ...answer, text: 'Adults only' }, member);
    const { items } = await read(manager, {
      view: 'records',
      section: 'questions',
      snapshotId: before.id,
    });
    assert.equal(items[0].coverage.expected[0].answered, true);
    assert.equal(items[0].coverage.clarification[0].answered, false);
    const history = await read(manager, {
      view: 'history',
      kind: 'question',
      entityId: questionId,
    });
    assert.deepEqual(history.items.at(-1).record.coverage, items[0].coverage);
    assert.equal((await read()).questions[0].coverage.clarification[0].answered, true);

    // A middle cutoff catches scans from either end of the answer's journal.
    const middle = edits[500].revision;
    const pipeline = rewindPipeline(discoveryId, [
      { id: first.id, cutoff: middle },
      { id: first.id, cutoff: request.revision },
    ]);
    const heads = collection('discovery');
    const rows = await heads.aggregate(pipeline).toArray();
    assert.deepEqual(
      rows.map((row) => row.revision),
      [middle, revision],
    );
    const plan = await heads.aggregate(pipeline).explain('executionStats');
    const join = plan.stages.find((stage) => stage.$lookup);
    assert.equal(Number(join.collectionScans), 0);
    assert.ok(join.indexesUsed.length);
    assert.ok(Number(join.totalKeysExamined) < 10);
    assert.ok(Number(join.totalDocsExamined) < 10);
  });

  it('counts active questions once and pages the latest nonremoved versions at capture', async () => {
    const { manager, read, run, root, child, first, second } = await interview();
    const comment = await run('comment', { answerId: first.id, text: 'Gone' });
    await run('removeComment', { commentId: comment.id });
    const { id: snapshotId } = await capture(run);
    const page = (section, query) =>
      read(manager, { view: 'records', section, snapshotId, ...query });
    const answers = await page('answers', { questionId: root, limit: 1 });
    assert.deepEqual(answers.items, [first]);
    await run('transition', { questionId: child, state: 'obsolete', reason: 'Replaced' });
    await run('settings', { title: 'Renamed' });
    const summary = await read(manager, { view: 'summary', snapshotId });
    assert.equal(summary.item.title, 'Discovery');
    assert.deepEqual(summary.progress, {
      total: 2,
      resolved: 1,
      answered: 0,
      review: 1,
      clarification: 0,
      open: 1,
    });
    assert.equal((await read(manager, { view: 'summary' })).progress.total, 1);
    assert.deepEqual((await page('comments')).items, []);
    assert.deepEqual(
      (await page('answers', { questionId: root, limit: 1, after: answers.next })).items,
      [second],
    );
    const open = await page('questions', { filter: 'unanswered', parentId: root });
    assert.deepEqual(
      open.items.map((q) => q.id),
      [child],
    );
    assert.deepEqual((await page('questions', { filter: 'answered' })).items, []);
    await assert.rejects(read(manager, { view: 'summary', snapshotId: { $ne: null } }));
  });

  it('pages only visible discoveries and retains grouped unread counts and public member fields', async () => {
    const { project, manager, member, discoveryId, read } = await fixture();
    const projectId = project.id;
    const second = await execute(manager, null, 'create', { projectId, title: 'Second' });
    const args = { projectId, limit: 1 };
    const first = await call(manager, 'list_discoveries', args);
    assert.equal(first.items[0].id, discoveryId);
    assert.ok(first.nextCursor);
    const last = await call(manager, 'list_discoveries', { ...args, cursor: first.nextCursor });
    assert.equal(last.items[0].id, second.id);
    assert.equal(last.nextCursor, null);
    const result = await call(member, 'list_discoveries', args);
    assert.equal(result.nextCursor, null);
    assert.equal(result.items[0].unreadCount, 1);
    assert.equal((await inbox.list(member)).items.length, 1);
    const members = await read(member, { view: 'records', section: 'members' });
    assert.deepEqual(
      members.items,
      [manager, member].map(({ id, name }) => ({ id, name, eligible: true })),
    );
    await collection('discovery_source').insertOne({
      _id: '123',
      discoveryId,
      name: 'File',
      size: 2,
      bytes: 'private',
      storageId: 'private',
    });
    const sources = await read(member, { view: 'records', section: 'sources' });
    assert.deepEqual(sources.items, [{ id: '123', discoveryId, name: 'File', size: 2 }]);
  });

  it('resumes a long page before advancing and never includes private head fields', async () => {
    const { run, discoveryId, member } = await fixture();
    const text = 'Read 🧭'.repeat(3000);
    await run('saveDocument', { type: 'notes', text });
    await run('saveDocument', { type: 'findings', text: 'Next' });
    await collection('discovery').updateOne(
      { _id: discoveryId },
      { $set: { privateValue: 'hidden' } },
    );
    const summary = await call(member, 'get_discovery', { discoveryId });
    assert.deepEqual(Object.keys(summary).sort(), [
      'checkpoint',
      'eligibilityToken',
      'item',
      'nextCursor',
      'progress',
    ]);
    assert.equal(summary.item.privateValue, undefined);
    const args = { discoveryId, section: 'documents', limit: 1 };
    const tool = 'list_discovery_records';
    const first = await call(member, tool, args);
    assert.equal(first.partComplete, false);
    const last = await call(member, tool, { ...args, cursor: first.nextCursor });
    assert.equal(last.partComplete, true);
    assert.equal(JSON.parse(first.jsonPart + last.jsonPart).items[0].text, text);
    const next = await call(member, tool, { ...args, cursor: last.nextCursor });
    assert.equal(next.items[0].text, 'Next');
    assert.equal(next.nextCursor, null);
  });

  it('rechecks card access for list filters and both live and captured references', async () => {
    const { manager, member, project, read, run, discoveryId } = await fixture();
    const projectId = project.id;
    const { id: boardId } = await Board.create({ name: 'Board', projectId, position: 1 }).fetch();
    const { id: listId } = await List.create({
      boardId,
      name: 'List',
      type: List.Types.ACTIVE,
      position: 1,
    }).fetch();
    const { id: cardId } = await Card.create({
      boardId,
      listId,
      name: 'Private',
      type: Card.Types.STORY,
      position: 1,
    }).fetch();
    await run('linkCard', { cardId });
    const { id: snapshotId } = await capture(run);
    const links = (user, snapshot) =>
      read(user, { view: 'records', section: 'links', snapshotId: snapshot });
    assert.deepEqual((await links(member)).items, []);
    assert.deepEqual((await list(member, { cardId })).items, []);
    const membership = await BoardMembership.qm.createOne({
      projectId,
      boardId,
      userId: member.id,
      role: BoardMembership.Roles.VIEWER,
    });
    assert.equal((await list(member, { cardId })).items[0].id, discoveryId);
    assert.equal((await links(member, snapshotId)).items[0].id, cardId);
    await BoardMembership.qm.deleteOne(membership.id);
    assert.deepEqual((await links(member, snapshotId)).items, []);
    assert.equal((await links(manager)).items[0].name, 'Private');
    await run('unlinkCard', { cardId });
    assert.deepEqual((await links(manager)).items, []);
    assert.equal((await links(manager, snapshotId)).items[0].id, cardId);
  });
});
