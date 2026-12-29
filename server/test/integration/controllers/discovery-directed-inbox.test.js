const assert = require('node:assert/strict');
const { fixture, account } = require('../../helpers/discovery');
const inbox = require('../../../discovery/inbox');
const { eligibilityToken, roster } = require('../../../discovery/eligibility');

const selected = (...users) => ({ mode: 'selected', userIds: users.map(({ id }) => id) });
const setup = async () => {
  const context = await fixture();
  const { run, discoveryId, other } = context;
  await run('addMember', { userId: other.id });
  const topic = await run('saveTopic', { title: 'Entry rules' });
  const draft = (respondents, topicId = topic.id) => ({
    action: 'saveQuestion',
    data: { prompt: 'Who can enter?', type: 'text', topicId, respondents },
  });
  const alerts = async (user) =>
    (await inbox.list(user)).items.filter(
      (a) => a.discoveryId === discoveryId && a.type !== 'invite',
    );
  return { ...context, topic, draft, alerts };
};

describe('Discovery directed attention', function suite() {
  this.timeout(30000);

  it('sends one group for seven assignments published together, then groups mixed topics per recipient', async () => {
    const { run, member, other, manager, alerts, draft, topic, read } = await setup();
    const observer = await account('Observer');
    await run('addMember', { userId: observer.id });
    const items = Array.from({ length: 7 }, () => draft());
    const drafts = await run('batch', { items });
    const questionIds = drafts.map((q) => q.id);
    const assign = questionIds.map((questionId) => ({
      action: 'setRespondents',
      data: { questionId, respondents: selected(member) },
    }));
    const { eligibilityToken: token } = await read();
    await run('batch', {
      eligibilityToken: token,
      items: [...assign, { action: 'publish', data: { questionIds } }],
    });
    const received = await alerts(member);
    assert.equal(received.length, 1);
    assert.equal(received[0].type, 'publish');
    assert.equal(received[0].count, 7);
    assert.equal(received[0].questionId, questionIds[0]);
    assert.deepEqual(received[0].topicIds, [topic.id]);
    assert.deepEqual(await alerts(other), []);
    assert.deepEqual(await alerts(observer), []);
    assert.deepEqual(await alerts(manager), []);
    await inbox.read(member, received[0].discoveryId, received[0].revision);
    const next = await run('saveTopic', { title: 'Age groups' });
    const [one, both, open] = await run('batch', {
      items: [
        draft(selected(member)),
        draft(selected(member, other), next.id),
        draft(undefined, next.id),
      ],
    });
    await run('publish', { questionIds: [one.id, both.id, open.id] });
    const group = async (user) => {
      const [event] = await alerts(user);
      return [event.count, event.questionId, event.topicIds.sort()];
    };
    assert.deepEqual(await group(member), [3, one.id, [topic.id, next.id].sort()]);
    assert.deepEqual(await group(other), [2, both.id, [next.id]]);
    assert.deepEqual(await group(observer), [1, open.id, [next.id]]);
  });

  it('delivers the final event only, deduplicates clarification mentions and does not alert volunteers on directed reopen', async () => {
    const { run, member, other, alerts, draft } = await setup();
    const fields = draft(selected(member)).data;
    const { id } = await run('saveQuestion', fields);
    const reopen = (prompt) => ({
      action: 'saveQuestion',
      data: { id, topicId: fields.topicId, type: 'text', prompt, reopen: true },
    });
    await run('batch', {
      items: [{ action: 'publish', data: { questionIds: [id] } }, reopen('First revision')],
    });
    assert.deepEqual(
      (await alerts(member)).map((a) => a.type),
      ['publish'],
    );
    await run('answer', { questionId: id, text: 'At the stadium', promptVersion: 2 }, other);
    await run('transition', {
      questionId: id,
      state: 'clarification',
      reason: 'Confirm the location',
      clarificationUserIds: [member.id],
      mentionUserIds: [member.id],
    });
    assert.deepEqual((await alerts(member)).map((a) => a.type).sort(), ['clarify', 'publish']);
    await run('transition', { questionId: id, state: 'open', reason: 'Discuss again' });
    assert.deepEqual(await alerts(other), []);
    const late = await account('Late entry');
    await run('addMember', { userId: late.id });
    await run('batch', {
      items: [
        { action: 'setRespondents', data: { questionId: id, respondents: selected(late) } },
        reopen('Reconsider entry rules'),
      ],
    });
    assert.deepEqual(
      (await alerts(late)).map((a) => a.type),
      ['reopen'],
    );
    await run('setRespondents', { questionId: id, respondents: selected(other, late) });
    assert.deepEqual(
      (await alerts(other)).map((a) => a.type),
      ['assign'],
    );
    assert.deepEqual(
      (await alerts(late)).map((a) => a.type),
      ['reopen'],
    );
    await run('setRespondents', { questionId: id, respondents: { mode: 'everyone' } });
    assert.deepEqual(
      (await alerts(other)).map((a) => a.type),
      ['assign'],
    );
  });

  it('invalidates authorized peers and rejects mixed publication on same-revision reactivation', async () => {
    const { run, member, other, manager, alerts, draft, read, discoveryId } = await setup();
    const bystander = await account('Unrelated');
    const [one, open] = await run('batch', { items: [draft(selected(member)), draft()] });
    const notifications = new Set();
    const original = sails.sockets.broadcast;
    sails.sockets.broadcast = (room, event, data) => {
      if (event === 'discoveryUpdate') {
        assert.deepEqual(data, {});
        notifications.add(room);
      }
    };
    const checkPeers = () => {
      assert.ok(notifications.has(`user:${member.id}`));
      assert.ok(notifications.has(`user:${manager.id}`));
      assert.ok(!notifications.has(`user:${bystander.id}`));
      notifications.clear();
    };
    try {
      const paused = await sails.helpers.users.updateOne.with({
        record: other,
        values: { isDeactivated: true },
        actorUser: manager,
      });
      checkPeers();
      const { item } = await read();
      const preview = await eligibilityToken(manager.id, item);
      assert.equal(preview, await eligibilityToken(manager.id, item, await roster(discoveryId)));
      assert.notEqual(preview, await eligibilityToken(member.id, item));
      const active = await sails.helpers.users.updateOne.with({
        record: paused,
        values: { isDeactivated: false },
        actorUser: manager,
      });
      checkPeers();
      assert.notEqual(preview, await eligibilityToken(manager.id, item));
      await assert.rejects(
        run('publish', { questionIds: [one.id, open.id], eligibilityToken: preview }),
      );
      const state = await read();
      assert.equal(state.item.revision, item.revision);
      assert.ok(state.questions.every((q) => q.state === 'draft'));
      assert.deepEqual(await alerts(member), []);
      assert.deepEqual(await alerts(other), []);
      await sails.helpers.users.deleteOne.with({ record: active, actorUser: manager });
      checkPeers();
      assert.equal((await roster(discoveryId)).find((m) => m.userId === other.id).eligible, false);
    } finally {
      sails.sockets.broadcast = original;
    }
  });
});
