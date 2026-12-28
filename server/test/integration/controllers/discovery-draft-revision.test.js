const assert = require('node:assert/strict');

const { collection } = require('../../../db/mongo');
const { fixture } = require('../../helpers/discovery');
const { getDraft, saveDraft } = require('../../../discovery/interviews');

const setup = async () => {
  const { run, read, member, discoveryId } = await fixture();
  const topic = await run('saveTopic', { title: 'Eligibility' });
  const { id: questionId } = await run('saveQuestion', {
    topicId: topic.id,
    prompt: 'Who can register?',
    type: 'text',
  });
  await run('publish', { questionIds: [questionId] });
  const content = { questionId, promptVersion: 1, text: 'Private draft' };
  return {
    read,
    discoveryId,
    remove: () => run('delete', { confirm: true }),
    save: async (data = {}) =>
      (await saveDraft(member, discoveryId, questionId, { version: 0, content, ...data })).item,
    resume: async () => (await getDraft(member, discoveryId, questionId)).item,
    submit: (draft) =>
      run('answer', { ...draft.content, draftVersion: draft.version }, member, {
        channel: 'browser',
      }),
    publish: (text, channel = 'mcp') => run('answer', { ...content, text }, member, { channel }),
    otherAnswer: () => run('answer', { ...content, text: 'Another member' }),
  };
};

describe('Discovery draft answer revisions', function suite() {
  this.timeout(30000);

  it('keeps a pre-answer draft private across MCP submission, resume and autosave until compared', async () => {
    const { read, save, resume, submit, publish } = await setup();
    const original = await save();
    assert.equal(original.baseAnswerRevision, 0);
    const shared = await publish('Independent answer');
    assert.deepEqual(await resume(), original);
    const edited = await save({
      version: original.version,
      content: { ...original.content, text: 'Edited on another device' },
    });
    assert.equal(edited.baseAnswerRevision, 0);
    const before = await read();
    await assert.rejects(submit(await resume()), { status: 409 });
    assert.deepEqual(await resume(), edited);
    assert.equal((await read()).item.revision, before.item.revision);
    assert.deepEqual((await read()).answers, [shared]);

    const compared = await save({ ...edited, baseAnswerRevision: shared.revision });
    assert.equal(compared.baseAnswerRevision, shared.revision);
    assert.deepEqual(await resume(), compared);
    await assert.rejects(submit(edited), { status: 409 });
    const answer = await submit(await resume());
    assert.equal(answer.text, edited.content.text);
    assert.equal(answer.id, shared.id);
    assert.equal(await resume(), null);
  });

  it('detects another browser revising an existing answer and rejects a raced comparison', async () => {
    const { save, resume, submit, publish } = await setup();
    const first = await publish('Initial', 'browser');
    const draft = await save();
    assert.equal(draft.baseAnswerRevision, first.revision);
    const second = await publish('Another device', 'browser');
    await assert.rejects(submit(await resume()), { status: 409 });
    await publish('Changed again');
    await assert.rejects(save({ ...draft, baseAnswerRevision: second.revision }), { status: 409 });
    assert.deepEqual(await resume(), draft);
  });

  it('allows cross-device submission despite unrelated shared revisions', async () => {
    const { save, resume, submit, publish, otherAnswer } = await setup();
    const first = await publish('Initial');
    const draft = await save({ baseAnswerRevision: first.revision });
    await otherAnswer();
    const answer = await submit(await resume());
    assert.equal(answer.id, first.id);
    assert.equal(answer.text, draft.content.text);
    assert.equal(await resume(), null);
  });

  it('never reuses a consumed draft version across two devices', async () => {
    const { save, resume, submit } = await setup();
    const first = await save();
    await submit(first);
    assert.equal(await resume(), null);
    const next = await save();
    assert.ok(next.version > first.version);
    await assert.rejects(save(first), { status: 409 });
    assert.deepEqual(await resume(), next);
  });

  it('leaves no private rows after a first autosave races permanent deletion', async () => {
    const { save, remove, discoveryId } = await setup();
    const [, deleted] = await Promise.allSettled([save(), remove()]);
    assert.equal(deleted.status, 'fulfilled');
    assert.equal(await collection('discovery_draft').countDocuments({ discoveryId }), 0);
  });

  it('does not adopt an answer that raced the first browser autosave', async () => {
    const { save, resume, submit, publish } = await setup();
    await publish('Before autosave');
    const draft = await save({ baseAnswerRevision: 0 });
    assert.equal(draft.baseAnswerRevision, 0);
    await assert.rejects(submit(await resume()), { status: 409 });
    assert.deepEqual(await resume(), draft);
  });
});
