const assert = require('node:assert/strict');

const { collection, generateIds } = require('../../../db/mongo');
const { pendingPipeline } = require('../../../discovery/pending');
const { saveDraft } = require('../../../discovery/interviews');
const { fixture } = require('../../helpers/discovery');

const setup = async () => {
  const f = await fixture();
  const { manager, member, read, run } = f;
  const userIds = [manager.id, member.id].sort();
  const { id: topicId } = await run('saveTopic', { title: 'Eligibility' });
  const save = (respondents = { mode: 'selected', userIds }) =>
    run('saveQuestion', {
      topicId,
      prompt: 'Who can register?',
      type: 'text',
      respondents,
    });
  const { id: questionId } = await save();
  await run('publish', { questionIds: [questionId] });
  const page = (args = {}, user = manager) => read(user, { view: 'pending', ...args });
  return { ...f, page, save, userIds, questionId, topicId };
};

describe('Discovery pending responses', function suite() {
  this.timeout(30000);

  it('uses scoped indexes and keyset pages, filtering before limiting and repeating split groups', async () => {
    const { discoveryId, page, userIds, questionId, member, other, run, topicId } = await setup();
    await run('answer', { questionId, promptVersion: 1, text: 'Old answer' });
    await run('saveQuestion', {
      id: questionId,
      topicId,
      prompt: 'Who can register guests?',
      type: 'text',
      reopen: true,
    });
    const questions = collection('discovery_question');
    const original = await questions.findOne({ _id: questionId });
    const ids = await generateIds(101);
    await questions.insertMany(ids.map((_id) => ({ ...original, _id })));
    const sorted = [questionId, ...ids].sort();
    const first = await page({ limit: '100' });
    assert.deepEqual(
      first.items.map((g) => g.userId),
      [userIds[0]],
    );
    assert.deepEqual(
      first.items[0].questions.map((q) => q.questionId),
      sorted.slice(0, 100),
    );
    assert.ok(first.items[0].questions.every((q) => q.promptVersion === 2));
    const second = await page({ limit: 100, after: first.next });
    assert.deepEqual(
      second.items.map((g) => g.userId),
      userIds,
    );
    assert.deepEqual(
      second.items[0].questions.map((q) => q.questionId),
      sorted.slice(100),
    );
    const third = await page({ limit: 100, after: second.next });
    assert.equal(third.next, null);
    assert.deepEqual(
      third.items.map((g) => g.userId),
      [userIds[1]],
    );
    assert.deepEqual(
      [...second.items[1].questions, ...third.items[0].questions].map((q) => q.questionId),
      sorted,
    );
    const filtered = await page({ participantId: userIds[1], limit: 1 });
    assert.equal(filtered.items[0].userId, userIds[1]);
    assert.equal(filtered.items[0].questions[0].questionId, sorted[0]);
    await assert.rejects(page({ participantId: other.id }));
    await assert.rejects(page({ limit: 101 }));
    await assert.rejects(page({ limit: 0 }));
    await assert.rejects(page({ limit: 100, after: first.next }, member));
    await assert.rejects(page({ limit: 1, after: filtered.next }));
    await assert.rejects(page({ limit: 100, after: `${first.next}x` }));

    const plan = await questions
      .aggregate(pendingPipeline(discoveryId, { limit: 10 }, null))
      .explain('executionStats');
    const cursor = plan.stages.find((stage) => stage.$cursor).$cursor;
    assert.match(JSON.stringify(cursor.queryPlanner.winningPlan), /discoveryId/);
    assert.doesNotMatch(JSON.stringify(cursor.queryPlanner.winningPlan), /COLLSCAN/);
    const joins = plan.stages.filter((stage) => stage.$lookup);
    assert.deepEqual(
      joins.map((stage) => stage.$lookup.from),
      ['discovery_member', 'user_account', 'discovery_answer'],
    );
    joins.forEach((stage) => {
      assert.equal(Number(stage.collectionScans), 0);
      assert.ok(stage.indexesUsed.length);
    });
  });

  it('merges current reasons, ignores private work, and suspends requests outside Active', async () => {
    const { manager, member, run, page, save, discoveryId, questionId } = await setup();
    const invitation = await save({ mode: 'everyone' });
    await run('publish', { questionIds: [invitation.id] });
    await save();
    const answer = { questionId, promptVersion: 1, text: 'Members' };
    await run('answer', answer);
    await run('transition', {
      questionId,
      state: 'clarification',
      reason: 'Guests?',
      clarificationUserIds: [member.id, manager.id],
    });
    const before = await page();
    await saveDraft(member, discoveryId, questionId, {
      version: 0,
      content: { promptVersion: 1, text: 'Private' },
    });
    assert.deepEqual(await page(), before);
    assert.equal(before.items.length, 2);
    before.items.forEach(({ userId, questions }) => {
      assert.equal(questions.length, 1);
      assert.equal(questions[0].questionId, questionId);
      assert.equal(questions[0].promptVersion, 1);
      assert.ok(
        questions[0].url.endsWith(
          `/discoveries/${discoveryId}?tab=interview&questionId=${questionId}`,
        ),
      );
      assert.deepEqual(
        questions[0].reasons,
        userId === manager.id ? ['clarification'] : ['response', 'clarification'],
      );
    });
    await run('settings', { status: 'completed' });
    assert.deepEqual((await page()).items, []);
    await run('settings', { status: 'active' });
    assert.deepEqual((await page()).items, before.items);
    await run('answer', answer, member);
    assert.deepEqual(
      (await page()).items.map((g) => g.userId),
      [manager.id],
    );
    await run('answer', { ...answer, text: 'Members and guests' });
    assert.deepEqual((await page()).items, []);
  });

  it('rejects stale starts, suspended users and requests from replaced memberships', async () => {
    const { run, page, member, manager } = await setup();
    const first = await page({ limit: 1 });
    await User.qm.updateOne(member.id, { isDeactivated: true });
    await assert.rejects(page({ limit: 1, after: first.start }));
    await assert.rejects(page({ limit: 1, after: first.next }));
    await assert.rejects(page({ participantId: member.id }));
    assert.deepEqual(
      (await page()).items.map((g) => g.userId),
      [manager.id],
    );
    await User.qm.updateOne(member.id, { isDeactivated: false });
    assert.equal((await page()).items.length, 2);
    await run('saveTopic', { title: 'New head' });
    await assert.rejects(page({ limit: 1, after: first.next }));
    await run('removeMember', { userId: member.id });
    await assert.rejects(page({}, member));
    await run('addMember', { userId: member.id });
    assert.deepEqual((await page({ participantId: member.id })).items, []);
    await run('settings', { status: 'archived' });
    assert.deepEqual((await page()).items, []);
  });
});
