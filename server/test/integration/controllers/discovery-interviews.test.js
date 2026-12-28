const assert = require('node:assert/strict');

const { fixture } = require('../../helpers/discovery');
const {
  commands,
  listDrafts,
  getDraft,
  saveDraft,
  progress,
  questionPage,
} = require('../../../discovery/interviews');

const setup = async () => {
  const context = await fixture();
  const { run, read } = context;
  const topic = await run('saveTopic', { title: 'Eligibility', introduction: 'Work in progress' });
  const fields = { topicId: topic.id, prompt: 'Who can register?', type: 'text' };
  const create = (overrides = {}) => run('saveQuestion', { ...fields, ...overrides });
  const publish = (...questions) => run('publish', { questionIds: questions.map((q) => q.id) });
  const question = async (id) => (await read()).questions.find((q) => q.id === id);
  return { ...context, topic, fields, create, question, publish };
};

const cite = ({ id, revision }) => ({
  text: 'Accept late applications',
  evidence: [{ answerId: id, revision }],
});

describe('Discovery interviews', function suite() {
  this.timeout(30000);

  it('publishes only selected drafts atomically, validates every ancestor and preserves order', async () => {
    const { run, read, topic, create, publish, question } = await setup();
    const parent = await create();
    const child = await create({ parentId: parent.id });
    const last = await create({ parentId: child.id });
    const unselected = await create();
    await assert.rejects(publish(child, last));
    assert.equal((await question(last.id)).state, 'draft');
    await publish(last, child, parent);
    assert.equal((await question(unselected.id)).state, 'draft');
    assert.equal((await read()).progress.total, 3);
    const move = { questionId: parent.id, topicId: topic.id, position: 25 };
    await assert.rejects(run('moveQuestion', { ...move, parentId: last.id }));
    await assert.rejects(run('moveQuestion', { ...move, parentId: unselected.id }));
    const other = await setup();
    await assert.rejects(run('moveQuestion', { ...move, topicId: other.topic.id }));
    await assert.rejects(create({ parentId: (await other.create()).id }));
    const second = await run('saveTopic', { title: 'Exceptions' });
    const expectedRevision = (await read()).item.revision;
    await run('moveQuestion', { ...move, topicId: second.id });
    await assert.rejects(run('moveQuestion', move, undefined, { expectedRevision }));
    assert.equal((await question(last.id)).topicId, second.id);
    assert.equal((await question(parent.id)).position, 25);
    assert.equal((await question(last.id)).promptVersion, 1);
  });

  it('walks deep branches without recursion or a fixed nesting limit', async () => {
    const nodes = Array.from({ length: 15000 }, (value, i) => ({
      id: String(i),
      parentId: i ? String(i - 1) : null,
      topicId: 'original',
      state: 'answered',
    }));
    const ctx = {
      all: async () => nodes,
      get: async (kind, id) => (kind === 'topic' ? { id } : nodes[Number(id)]),
      put: async (kind, record) => {
        nodes[Number(record.id)] = record;
        return record;
      },
    };
    const move = { questionId: '0', position: 0, topicId: 'original' };
    await assert.rejects(commands.moveQuestion(ctx, { ...move, parentId: nodes.at(-1).id }));
    await commands.moveQuestion(ctx, { ...move, topicId: 'new' });
    assert.ok(nodes.every((q) => q.topicId === 'new' && q.state === 'answered'));
  });

  it('pages scoped siblings with equal positions and filters outstanding work before limiting', async () => {
    const { read, create, publish, topic, run } = await setup();
    const parent = await create();
    const first = await create({ parentId: parent.id });
    const hidden = await create({ parentId: parent.id, position: -1 });
    const second = await create({ parentId: parent.id });
    await publish(parent, first, second);
    const ctx = { discovery: (await read()).item };
    const query = { topicId: topic.id, parentId: parent.id, filter: 'interview', limit: '1' };
    const page = await questionPage(ctx, query);
    assert.equal(page.items.length, 1);
    assert.ok(page.next);
    const end = await questionPage(ctx, { ...query, after: page.next });
    assert.equal(end.next, undefined);
    assert.deepEqual([page.items[0].id, end.items[0].id], [first.id, second.id].sort());
    await assert.rejects(questionPage(ctx, { ...query, after: hidden.id }));
    await assert.rejects(questionPage(ctx, { ...query, limit: 101 }));
    const response = await run('answer', { questionId: first.id, promptVersion: 1, text: 'Yes' });
    await run('transition', {
      questionId: first.id,
      state: 'resolved',
      conclusion: cite(response),
    });
    const pending = await questionPage(ctx, { ...query, filter: 'outstanding' });
    assert.deepEqual(
      pending.items.map((q) => q.id),
      [second.id],
    );
  });

  it('moves a decided branch out of retirement and retains the old conclusion and child context', async () => {
    const { run, read, topic, create, publish, question } = await setup();
    const root = await create();
    const child = await create({ parentId: root.id });
    const keep = await create({ parentId: child.id });
    const draft = await create({ parentId: root.id });
    const replacement = await create();
    await publish(root, child, keep, replacement);
    const response = await run('answer', { questionId: keep.id, promptVersion: 1, text: 'Yes' });
    const conclusion = cite(response);
    await run('transition', { questionId: keep.id, state: 'resolved', conclusion });
    const retire = { state: 'obsolete', reason: 'Pricing changed', replacementId: replacement.id };
    await run('transition', { ...retire, questionId: root.id });
    assert.equal((await read()).progress.total, 3);
    assert.equal((await question(child.id)).parentId, root.id);
    await run('moveQuestion', {
      questionId: keep.id,
      topicId: topic.id,
      parentId: replacement.id,
      position: 10,
    });
    const followup = await create({ parentId: child.id });
    await publish(followup);
    await run('transition', { ...retire, questionId: child.id, branch: true });
    assert.equal((await question(followup.id)).state, 'obsolete');
    assert.equal((await question(child.id)).replacementId, replacement.id);
    assert.equal((await question(draft.id)).state, 'draft');
    assert.deepEqual((await question(keep.id)).conclusion, conclusion);
    const retired = await run('transition', { ...retire, questionId: keep.id });
    assert.deepEqual(retired.conclusion, conclusion);
  });

  it('keeps contributions independent, requires evidence and flags late or revised answers', async () => {
    const { run, read, member, create, publish, question } = await setup();
    const { id: questionId } = await create();
    await publish({ id: questionId });
    const answer = { questionId, promptVersion: 1, text: 'Accept' };
    const first = await run('answer', answer, member);
    assert.equal((await question(questionId)).state, 'answered');
    const ask = { questionId, state: 'clarification' };
    await assert.rejects(run('transition', ask));
    await run('transition', {
      ...ask,
      reason: 'What about exceptions?',
      mentionUserIds: [member.id],
    });
    const edit = await run('answer', { ...answer, explanation: 'No exceptions' }, member);
    assert.equal(edit.id, first.id);
    assert.equal((await question(questionId)).state, 'clarification');
    const resolve = { questionId, state: 'resolved', conclusion: cite(edit) };
    await assert.rejects(run('transition', { ...resolve, conclusion: cite(first) }));
    await run('transition', resolve);
    await run('answer', { ...answer, text: 'Reject' });
    assert.equal((await read()).progress.review, 1);
    assert.equal((await read()).answers.length, 2);
    await run('transition', { ...resolve, reason: 'Confirmed' });
    assert.equal((await read()).progress.review, 0);
    await run('answer', { ...answer, text: 'Maybe' }, member);
    const reviewed = await question(questionId);
    assert.equal(reviewed.needsReview, true);
    assert.deepEqual(reviewed.conclusion, resolve.conclusion);
    const reopened = await run('transition', { questionId, state: 'open', reason: 'Revisit' });
    assert.equal(reopened.state, 'answered');
    assert.equal(reopened.promptVersion, 1);
    assert.equal(reopened.needsReview, false);
  });

  it('validates input against the published prompt and keeps earlier wording with its responses', async () => {
    const { run, read, create, publish } = await setup();
    const options = ['one', 'two'];
    await assert.rejects(create({ options, type: 'invalid' }));
    await assert.rejects(create({ options: ['one', ' one '], type: 'single' }));
    await assert.rejects(create({ prompt: 'x'.repeat(20001) }));
    await assert.rejects(create({ parentId: { $ne: null } }));
    await assert.rejects(create({ state: 'open' }));
    const single = await create({ type: 'single', options });
    const binary = await create({ type: 'yesNo' });
    await publish(single, binary);
    const answer = { questionId: single.id, promptVersion: 1 };
    await assert.rejects(run('answer', { ...answer, choices: options }));
    await assert.rejects(run('answer', { ...answer, choices: ['three'] }));
    await assert.rejects(run('answer', { ...answer, choices: ['one'], userId: 'other' }));
    const old = await run('answer', { ...answer, choices: ['one'] });
    const change = { id: single.id, type: 'multiple', options: [...options, 'three'] };
    await assert.rejects(create(change));
    const edited = await create({ ...change, reopen: true });
    assert.equal(edited.state, 'open');
    assert.equal(edited.promptVersion, 2);
    await assert.rejects(run('answer', { ...answer, choices: ['one'] }));
    await assert.rejects(
      run('transition', { questionId: single.id, state: 'resolved', conclusion: cite(old) }),
    );
    const current = await run('answer', { ...answer, promptVersion: 2, choices: options });
    assert.notEqual(current.id, old.id);
    assert.deepEqual((await read()).answers.find((a) => a.id === old.id).options, options);
    const yesNo = { questionId: binary.id, promptVersion: 1 };
    await assert.rejects(run('answer', { ...yesNo, choices: ['maybe'] }));
    await run('answer', { ...yesNo, alternative: 'Uncertain', explanation: 'Need details' });
  });

  it('isolates private autosaves and consumes only explicitly matched browser drafts', async () => {
    const { manager, member, discoveryId, run, read, create, publish } = await setup();
    const q = await create();
    await publish(q);
    const before = await read();
    const content = { questionId: q.id, promptVersion: 1, text: 'Unpublished answer' };
    const save = (version) => saveDraft(member, discoveryId, q.id, { version, content });
    const resume = (user = member) => getDraft(user, discoveryId, q.id);
    const initial = await save(0);
    assert.deepEqual(initial.item.content, content);
    assert.deepEqual(await resume(), initial);
    assert.deepEqual(await resume(manager), { item: null });
    await assert.rejects(save(0));
    const second = await save(initial.item.version);
    await assert.rejects(save(initial.item.version));
    assert.equal((await read()).item.revision, before.item.revision);
    assert.equal(JSON.stringify(await read()).includes(content.text), false);
    const answer = { ...content, text: 'Shared independently' };
    const mcp = {
      user: member,
      channel: 'mcp',
      discovery: before.item,
      get: async () => ({ ...q, state: 'open' }),
    };
    await assert.rejects(
      commands.answer(mcp, { ...answer, draftVersion: second.item.version }),
      /private/,
    );
    const shared = await run('answer', answer, member);
    assert.deepEqual(await resume(), second);
    await assert.rejects(run('answer', { ...answer, draftVersion: initial.item.version }, member));
    await assert.rejects(run('answer', { ...answer, draftVersion: second.item.version }, member));
    const rebased = await saveDraft(member, discoveryId, q.id, {
      ...second.item,
      baseAnswerRevision: shared.revision,
    });
    await run('answer', { ...answer, draftVersion: rebased.item.version }, member, {
      channel: 'browser',
    });
    assert.deepEqual(await resume(), { item: null });
    assert.deepEqual(await listDrafts(member, discoveryId, {}), { items: [] });
    const saved = await save(0);
    await create({ id: q.id, prompt: 'Different question?', reopen: true });
    await assert.rejects(save(saved.item.version));
    assert.deepEqual(await resume(), saved);
    assert.deepEqual(await listDrafts(member, discoveryId, {}), { items: [q.id] });
    await run('removeMember', { userId: member.id });
    await assert.rejects(resume());
    await assert.rejects(save(saved.item.version));
  });

  it('restricts comments to authors except for moderated removal and retains history', async () => {
    const { manager, member, other, run, read, create, publish } = await setup();
    const q = await create();
    await publish(q);
    const answer = await run('answer', { questionId: q.id, promptVersion: 1, text: 'Accepted' });
    const data = { answerId: answer.id, text: 'When?' };
    await assert.rejects(run('comment', { ...data, mentionUserIds: [other.id] }, member));
    const comment = await run('comment', { ...data, mentionUserIds: [manager.id] }, member);
    const edit = { ...data, id: comment.id, text: 'What date?' };
    await assert.rejects(run('comment', edit));
    await run('comment', edit, member);
    const own = await run('comment', data);
    await assert.rejects(run('removeComment', { commentId: own.id }, member));
    await run('removeComment', { commentId: comment.id });
    assert.equal((await read()).comments.length, 1);
    assert.equal((await read()).progress.total, 1);
    const history = await read(manager, { view: 'history', kind: 'comment', entityId: comment.id });
    assert.ok(history.items.some(({ record, userId }) => record === null && userId === manager.id));
    assert.ok(
      history.items.some(({ record }) => record?.text === edit.text && record.userId === member.id),
    );
  });

  it('rolls back invalid batches and bounds the number of question operations', async () => {
    const { run, fields, read } = await setup();
    const item = { action: 'saveQuestion', data: fields };
    const submit = (items) => run('batch', { items });
    await assert.rejects(submit([]));
    await assert.rejects(submit(Array(21).fill(item)));
    await assert.rejects(submit([item, { action: 'publish', data: { questionIds: ['missing'] } }]));
    assert.equal((await read()).questions.length, 0);
    await submit(Array(20).fill(item));
    assert.equal((await read()).questions.length, 20);
  });

  it('counts ten questions, not fifty potential responses, with review as a separate flag', () => {
    const states = [
      ...Array(6).fill('resolved'),
      'answered',
      'answered',
      'clarification',
      'open',
      'draft',
      'obsolete',
    ];
    const questions = states.map((state, index) => ({
      state,
      needsReview: index === 0,
      answers: Array(5),
    }));
    assert.deepEqual(progress(questions), {
      total: 10,
      resolved: 6,
      answered: 2,
      clarification: 1,
      open: 1,
      review: 1,
    });
  });
});
