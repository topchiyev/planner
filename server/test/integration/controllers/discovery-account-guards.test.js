const assert = require('node:assert/strict');
const { mock } = require('node:test');
const { setImmediate: nextTurn } = require('node:timers/promises');

const { collection } = require('../../../db/mongo');
const { fixture } = require('../../helpers/discovery');

const guard = async ({ id }) => {
  const row = await collection('user_account').findOne({ _id: id });
  return row.discovery_guard ?? 0;
};

const setup = async () => {
  const context = await fixture();
  const { run, member, other } = context;
  await run('addMember', { userId: other.id });
  const { id: topicId } = await run('saveTopic', { title: 'Registration' });
  const respondents = { mode: 'selected', userIds: [member.id] };
  const draft = (extra = {}) =>
    run('saveQuestion', { topicId, prompt: 'Who can register?', type: 'text', ...extra });
  return { ...context, respondents, draft };
};

describe('Discovery account guards', function suite() {
  this.timeout(30000);
  afterEach(() => mock.reset());

  ['deactivate', 'delete'].forEach((operation) => {
    it(`finishes socket eviction before delayed peer refresh on ${operation}`, async () => {
      const { member, manager } = await fixture();
      const events = [];
      mock.method(sails.sockets, 'broadcast', (room, event) => {
        if (room === `user:${member.id}` && event === 'logout') events.push('logout');
        if (room === `user:${manager.id}` && event === 'discoveryUpdate') events.push('peer');
      });
      mock.method(sails.sockets, 'leaveAll', (room, done) => {
        if (room === `@user:${member.id}`) {
          setImmediate(() => {
            events.push('evicted');
            done?.();
          });
        }
      });
      // Delay the first scoped membership cursor, not the account transaction.
      const prototype = Object.getPrototypeOf(collection('discovery_member'));
      const { find } = prototype;
      mock.method(prototype, 'find', function intercept(filter, options) {
        const cursor = find.call(this, filter, options);
        if (
          this.collectionName !== 'discovery_member' ||
          filter?.userId !== member.id ||
          !options?.projection?.discoveryId
        ) {
          return cursor;
        }
        events.push('refresh');
        return (async function* delayed() {
          await nextTurn();
          yield* cursor;
        })();
      });
      const inputs = { record: member, actorUser: manager };
      if (operation === 'delete') await sails.helpers.users.deleteOne.with(inputs);
      else await sails.helpers.users.updateOne.with({ ...inputs, values: { isDeactivated: true } });
      assert.deepEqual(events, ['logout', 'evicted', 'refresh', 'peer']);
    });
  });

  it('guards directed recipients once per batch and only the author or mentions on comments', async () => {
    const { run, member, other, draft, respondents } = await setup();
    const before = await guard(other);
    const { id: questionId } = await draft({ respondents });
    const initial = await guard(member);
    await run('batch', {
      items: [
        { action: 'setRespondents', data: { questionId, respondents } },
        { action: 'publish', data: { questionIds: [questionId] } },
      ],
    });
    assert.equal(await guard(member), initial + 1);
    assert.equal(await guard(other), before);
    const answer = await run('answer', { questionId, promptVersion: 1, text: 'Anyone' }, member);
    const author = await guard(member);
    const comment = await run('comment', { answerId: answer.id, text: 'Thanks' });
    assert.equal(await guard(member), author + 1);
    assert.equal(await guard(other), before);
    await run('comment', {
      id: comment.id,
      answerId: answer.id,
      text: 'Please confirm',
      mentionUserIds: [other.id],
    });
    assert.equal(await guard(member), author + 1);
    assert.equal(await guard(other), before + 1);
  });

  it('guards paused members for Everyone and token checks, not unrelated directed work', async () => {
    const { run, read, other, draft, respondents } = await setup();
    await collection('user_account').updateOne(
      { _id: other.id },
      { $set: { is_deactivated: true } },
    );
    const before = await guard(other);
    const directed = await draft({ respondents });
    assert.equal(await guard(other), before);
    const { eligibilityToken } = await read();
    await run('publish', { questionIds: [directed.id], eligibilityToken });
    assert.equal(await guard(other), before + 1);
    const open = await draft();
    await run('publish', { questionIds: [open.id] });
    assert.equal(await guard(other), before + 2);

    const pending = await draft({ respondents });
    const preview = await read();
    // Change the unrelated account outside the command's snapshot, before
    // guard acquisition. A retry must reject the old token at the same head.
    let changed = false;
    const revalidateGrant = async () => {
      if (changed) return;
      changed = true;
      await collection('user_account').updateOne(
        { _id: other.id },
        { $set: { is_deactivated: false } },
      );
    };
    await assert.rejects(
      run(
        'publish',
        { questionIds: [pending.id], eligibilityToken: preview.eligibilityToken },
        undefined,
        { revalidateGrant },
      ),
      { status: 409, message: 'Respondents changed; refresh' },
    );
    assert.equal((await read()).item.revision, preview.item.revision);
  });
});
