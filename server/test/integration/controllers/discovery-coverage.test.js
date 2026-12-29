const assert = require('node:assert/strict');

const { fixture } = require('../../helpers/discovery');
const { collection } = require('../../../db/mongo');
const { saveDraft } = require('../../../discovery/interviews');
const { publicRecord } = require('../../../discovery/coverage');

const selected = (...userIds) => ({ mode: 'selected', userIds });
const everyone = { mode: 'everyone' };
const capture = (run) => run('snapshot', { title: 'Review', reason: 'Audit', summary: 'Coverage' });
const slot = (userId, answered, available = true, pending = available && !answered) => ({
  userId,
  answered,
  available,
  pending,
});
const safe = (result) =>
  assert.doesNotMatch(JSON.stringify(result), /membershipRevisions|private reply|is_deactivated/);

const setup = async () => {
  const context = await fixture();
  const { manager, member, run, read } = context;
  const topic = await run('saveTopic', { title: 'Fees', defaultRespondents: selected(member.id) });
  const fields = { topicId: topic.id, prompt: 'Charge a fee?', type: 'text' };
  const { id: questionId } = await run('saveQuestion', fields);
  const publish = () => run('publish', { questionIds: [questionId] });
  const assign = (...ids) => run('setRespondents', { questionId, respondents: selected(...ids) });
  const answer = (user, text) => run('answer', { questionId, promptVersion: 1, text }, user);
  const ask = (...ids) =>
    run('transition', {
      questionId,
      state: 'clarification',
      reason: 'What about exceptions?',
      clarificationUserIds: ids,
    });
  const page = async (section, snapshotId) => {
    const result = await read(manager, { view: 'records', section, snapshotId });
    safe(result);
    return result.items;
  };
  const question = async (snapshotId) => {
    const state = await read(manager, snapshotId ? { view: 'snapshot', snapshotId } : {});
    safe(state);
    const [item] = state.questions;
    assert.deepEqual((await page('questions', snapshotId))[0], item);
    if (!snapshotId) {
      const browser = await read(manager, { view: 'questions' });
      assert.deepEqual(browser.items[0], item);
    }
    return item;
  };
  return { ...context, topic, fields, questionId, publish, assign, answer, ask, page, question };
};

describe('Directed Discovery coverage', function suite() {
  this.timeout(30000);

  it('strips command references without changing the source record', () => {
    const respondents = { ...selected('101'), membershipRevisions: [2] };
    const record = {
      respondents,
      clarification: { ...respondents, revision: 6, promptVersion: 1 },
    };
    const result = publicRecord('question', record);
    safe(result);
    assert.deepEqual(result.respondents.userIds, ['101']);
    assert.equal(result.clarification.revision, 6);
    assert.deepEqual(record.respondents.membershipRevisions, [2]);
    assert.deepEqual(record.clarification.membershipRevisions, [2]);
  });

  it('projects draft inheritance, captured defaults, legacy Everyone and frozen publication', async () => {
    const { run, read, manager, member, topic, questionId, question, publish, page } =
      await setup();
    const initial = await question();
    assert.deepEqual(initial.respondents, { mode: 'topic' });
    assert.deepEqual(initial.effectiveRespondents, {
      ...selected(member.id),
      unavailableUserIds: [],
    });
    assert.deepEqual(initial.coverage.expected, [slot(member.id, false, true, false)]);
    const start = await capture(run);
    const update = (defaultRespondents) =>
      run('saveTopic', { id: topic.id, title: topic.title, defaultRespondents });
    const changed = await update(selected(manager.id));
    assert.deepEqual((await question()).effectiveRespondents.userIds, [manager.id]);
    await publish();
    await update(everyone);
    const published = await question();
    assert.deepEqual(published.respondentSource, { topicId: topic.id, revision: changed.revision });
    assert.deepEqual(published.coverage.expected, [slot(manager.id, false)]);
    assert.deepEqual(await question(start.id), initial);
    assert.deepEqual(
      (await page('topics', start.id))[0].defaultRespondents,
      initial.effectiveRespondents,
    );
    const history = await read(manager, {
      view: 'history',
      kind: 'question',
      entityId: questionId,
    });
    safe(history);
    assert.deepEqual(history.items[0].record.effectiveRespondents, initial.effectiveRespondents);
    assert.deepEqual(history.items.at(-1).record.respondentSource, published.respondentSource);
    const changes = await read(manager, { view: 'changes', afterRevision: start.capturedRevision });
    safe(changes);
    assert.equal(changes.items.filter(({ kind }) => kind === 'question').length, 1);
    assert.equal(changes.items.filter(({ kind }) => kind === 'topic').length, 2);
    // Simulate records written before targeting existed in both projections.
    await collection('discovery_question').updateOne(
      { _id: questionId },
      { $unset: { respondents: '', respondentSource: '' } },
    );
    await collection('discovery_version').updateMany(
      { kind: 'question', entityId: questionId },
      { $unset: { 'record.respondents': '', 'record.respondentSource': '' } },
    );
    assert.deepEqual((await question()).coverage.expected, []);
    assert.deepEqual((await question(start.id)).effectiveRespondents, everyone);
    assert.equal(
      (await collection('discovery_question').findOne({ _id: questionId })).respondents,
      undefined,
    );
  });

  it('counts shared current answers once, independently of state, drafts and clarification', async () => {
    const {
      run,
      read,
      manager,
      member,
      other,
      discoveryId,
      questionId,
      question,
      publish,
      answer,
      ask,
      assign,
      fields,
    } = await setup();
    await run('addMember', { userId: other.id });
    await publish();
    await saveDraft(member, discoveryId, questionId, {
      version: 0,
      content: { questionId, promptVersion: 1, text: 'private reply' },
    });
    await answer(manager, 'Yes');
    assert.equal((await read()).progress.answered, 1);
    assert.deepEqual((await question()).coverage.expected, [slot(member.id, false)]);
    await assign(manager.id, member.id);
    await answer(manager, 'Yes, except juniors');
    const primary = [slot(manager.id, true), slot(member.id, false)];
    assert.deepEqual((await question()).coverage.expected, primary);
    await ask(manager.id, member.id);
    const round = await question();
    assert.deepEqual(round.coverage.clarification, [
      slot(manager.id, false),
      slot(member.id, false),
    ]);
    const snapshot = await capture(run);
    await answer(member, 'No');
    await answer(manager, 'Only for adults');
    const complete = [slot(manager.id, true), slot(member.id, true)];
    assert.deepEqual((await question()).coverage, { expected: complete, clarification: complete });
    assert.equal((await question()).state, 'clarification');
    assert.equal((await read()).progress.total, 1);
    await ask(member.id);
    await assign(other.id);
    assert.deepEqual((await question()).coverage, {
      expected: [slot(other.id, false)],
      clarification: [slot(member.id, false)],
    });
    assert.deepEqual(await question(snapshot.id), round);
    const diff = await read(manager, { view: 'compare', snapshotId: snapshot.id });
    safe(diff);
    const edit = diff.items.find(({ kind }) => kind === 'question');
    assert.deepEqual(edit.before.coverage, round.coverage);
    assert.deepEqual(edit.after.coverage, (await question()).coverage);
    await assign(member.id);
    await run('saveQuestion', { ...fields, id: questionId, prompt: 'When?', reopen: true });
    assert.deepEqual((await question()).coverage, {
      expected: [slot(member.id, false)],
      clarification: [],
    });
  });

  it('keeps partial coverage through resolution and ignores a first answer after rejoining', async () => {
    const { run, manager, member, questionId, publish, assign, answer, question } = await setup();
    const userId = member.id;
    await publish();
    await assign(manager.id, userId);
    const evidence = await answer(manager, 'Only for adults');
    await run('transition', {
      questionId,
      state: 'resolved',
      conclusion: {
        text: 'Charge adults',
        evidence: [{ answerId: evidence.id, revision: evidence.revision }],
      },
    });
    assert.deepEqual((await question()).coverage.expected, [
      slot(manager.id, true),
      slot(userId, false, true, false),
    ]);
    await run('transition', { questionId, state: 'open', reason: 'Check the exception' });
    assert.deepEqual((await question()).coverage.expected, [
      slot(manager.id, true),
      slot(userId, false),
    ]);
    await run('removeMember', { userId });
    await run('addMember', { userId });
    await answer(member, 'No fees');
    const snapshot = await capture(run);
    const old = [slot(manager.id, true), slot(userId, false, false)];
    assert.deepEqual((await question()).coverage.expected, old);
    assert.deepEqual((await question(snapshot.id)).coverage.expected, old);
    await assign(userId);
    assert.deepEqual((await question()).coverage.expected, [slot(userId, true)]);
  });

  it('uses the preview roster for live tokens, suspends work and never invents historical account status', async () => {
    const { run, read, manager, member, publish, question, page } = await setup();
    await publish();
    const snapshot = await capture(run);
    const summary = (snapshotId) => read(manager, { view: 'summary', snapshotId });
    const active = await read();
    assert.equal(typeof active.eligibilityToken, 'string');
    assert.equal((await summary()).eligibilityToken, active.eligibilityToken);
    assert.equal((await summary(snapshot.id)).eligibilityToken, undefined);
    const account = collection('user_account');
    const pause = (value) =>
      account.updateOne({ _id: member.id }, { $set: { is_deactivated: value } });
    await pause(true);
    try {
      const paused = await read();
      assert.equal(paused.item.revision, active.item.revision);
      assert.notEqual(paused.eligibilityToken, active.eligibilityToken);
      assert.equal((await summary()).eligibilityToken, paused.eligibilityToken);
      const person = (rows) => rows.find(({ id }) => id === member.id);
      assert.equal(person(paused.members).eligible, false);
      assert.deepEqual(person(await page('members')), person(paused.members));
      assert.equal(person(await page('members', snapshot.id)).eligible, undefined);
      assert.deepEqual((await question()).coverage.expected, [slot(member.id, false, false)]);
      assert.deepEqual((await question(snapshot.id)).coverage.expected, [slot(member.id, false)]);
    } finally {
      await pause(false);
    }
    await run('settings', { status: 'completed' });
    assert.deepEqual((await question()).coverage.expected, [slot(member.id, false, true, false)]);
    await run('settings', { status: 'active' });
    assert.deepEqual((await question()).coverage.expected, [slot(member.id, false)]);
    await run('settings', { status: 'archived' });
    assert.deepEqual((await question()).coverage.expected, [slot(member.id, false, true, false)]);
  });

  it('counts one replacement on both comparison passes and pins a live continuation', async () => {
    const { run, read, manager, member, publish, question, answer, ask, assign } = await setup();
    const userId = member.id;
    await publish();
    await answer(member, 'Before leaving');
    await ask(userId);
    const start = await capture(run);
    await run('removeMember', { userId });
    assert.deepEqual((await question()).respondents.unavailableUserIds, [userId]);
    await run('addMember', { userId });
    const end = await capture(run);
    const compare = (args = {}) =>
      read(manager, { view: 'compare', snapshotId: start.id, ...args });
    const only = await compare({ toSnapshotId: end.id });
    assert.deepEqual(only.counts, { total: 1, replaced: 1 });
    const person = { id: userId, name: member.name };
    assert.deepEqual(only.items, [
      { kind: 'member', entityId: userId, change: 'replaced', before: person, after: person },
    ]);
    assert.deepEqual((await question(start.id)).respondents.unavailableUserIds, []);
    assert.deepEqual((await question(end.id)).respondents.unavailableUserIds, [userId]);
    await answer(member, 'After rejoining');
    const old = {
      expected: [slot(userId, true, false)],
      clarification: [slot(userId, false, false)],
    };
    assert.deepEqual((await question()).coverage, old);
    const revised = await capture(run);
    assert.deepEqual((await question(revised.id)).coverage, old);
    const first = await compare({ limit: 1 });
    assert.deepEqual(first.counts, { total: 2, replaced: 1, updated: 1 });
    assert.equal(first.items[0].kind, 'answer');
    await assign(userId);
    const next = await compare({ limit: 1, after: first.next });
    assert.deepEqual(next.counts, first.counts);
    assert.deepEqual(next.items, only.items);
    assert.equal(next.next, null);
    assert.deepEqual((await question()).coverage, { ...old, expected: [slot(userId, true)] });
    const targetOnly = await read(manager, { view: 'compare', snapshotId: revised.id });
    safe(targetOnly);
    assert.deepEqual(targetOnly.counts, { total: 1, updated: 1 });
    assert.deepEqual(targetOnly.items[0].before.coverage, old);
    assert.deepEqual(targetOnly.items[0].after.respondents.unavailableUserIds, []);
    const history = await read(manager, { view: 'history', kind: 'member', entityId: userId });
    assert.deepEqual(
      history.items.map((event) => event.entityId),
      [userId, userId, userId],
    );
    assert.deepEqual(
      history.items.map((event) => event.record?.id),
      [userId, undefined, userId],
    );
    const changes = await read(manager, { view: 'changes', afterRevision: start.capturedRevision });
    safe(changes);
    assert.deepEqual(
      changes.items.filter(({ kind }) => kind === 'member').map((event) => event.entityId),
      [userId, userId],
    );
  });
});
