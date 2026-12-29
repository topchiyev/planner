/* eslint-disable no-await-in-loop -- Commands depend on each preceding revision. */
const assert = require('node:assert/strict');

const { collection } = require('../../../db/mongo');
const { execute, read } = require('../../../discovery');
const { fixture } = require('../../helpers/discovery');

const everyone = { mode: 'everyone' };
const inherit = { mode: 'topic' };
const selected = (...userIds) => ({ mode: 'selected', userIds });
const available = (...userIds) => ({ ...selected(...userIds), unavailableUserIds: [] });
const assign = (questionId, respondents) => ({
  action: 'setRespondents',
  data: { questionId, respondents },
});
const publish = (...questionIds) => ({ action: 'publish', data: { questionIds } });
const stored = (id) => collection('discovery_question').findOne({ _id: id });
const alerts = (discoveryId, revision) =>
  collection('discovery_alert').find({ discoveryId, revision }).sort({ type: 1 }).toArray();
const setup = async () => {
  const context = await fixture();
  const { run } = context;
  const topic = await run('saveTopic', { title: 'Registration' });
  const fields = { topicId: topic.id, prompt: 'Who can register?', type: 'text' };
  const create = (extra = {}) => run('saveQuestion', { ...fields, ...extra });
  return { ...context, topic, fields, create };
};

describe('Discovery respondent commands', function suite() {
  this.timeout(30000);

  it('lets a working member direct seven existing Draft questions, but not activate or publish', async () => {
    const { manager, member, other, project } = await fixture();
    const { id } = await execute(manager, null, 'create', {
      projectId: project.id,
      title: 'Regional Athletics',
    });
    const send = async (action, data, actor = member) => {
      const { item } = await read(manager, id);
      return (await execute(actor, id, action, data, { expectedRevision: item.revision })).result;
    };
    await send('addMember', { userId: member.id }, manager);
    await send('addMember', { userId: other.id }, manager);
    const topic = await send('saveTopic', { title: 'Registration' });
    const questions = await send('batch', {
      items: Array.from({ length: 7 }, (_, position) => ({
        action: 'saveQuestion',
        data: { topicId: topic.id, position, prompt: `Registration ${position + 1}`, type: 'text' },
      })),
    });
    const ids = questions.map((q) => q.id);
    const items = ids.map((key) => assign(key, selected(other.id)));
    const result = await send('batch', { items });
    result.forEach(({ id: key, prompt, position, respondents, state }, i) => {
      assert.deepEqual(
        [key, prompt, position, respondents, state],
        [ids[i], questions[i].prompt, i, available(other.id), 'draft'],
      );
    });
    assert.deepEqual(await alerts(id, result[0].revision), []);
    await assert.rejects(send('settings', { status: 'active' }), { status: 403 });
    await assert.rejects(send('batch', { items: [...items, publish(...ids)] }), { status: 409 });
    await send('removeMember', { userId: manager.id }, manager);
    await assert.rejects(send('setRespondents', items[0].data, manager), { status: 403 });
    await send('settings', { status: 'active' }, manager);
    const { eligibilityToken } = await read(member, id);
    assert.ok(eligibilityToken);
    const group = await send('batch', { items: [...items, publish(...ids)], eligibilityToken });
    assert.equal(JSON.stringify(group).includes('membershipRevisions'), false);
    const events = await alerts(id, group[0].revision);
    assert.deepEqual(
      events.map((e) => [e.userId, e.type, e.count, e.questionId]),
      [[other.id, 'publish', 7, ids[0]]],
    );
  });

  it('rejects malformed, read-only and outside selections without partial edits', async () => {
    const { run, read: workspace, member, other, create, fields } = await setup();
    const { id } = await create();
    const before = await workspace();
    const invalid = [
      selected(),
      selected(member.id, member.id),
      selected(...Array.from({ length: 101 }, (_, i) => String(i))),
      { mode: 'selected' },
      { ...everyone, userIds: [] },
      { mode: 'unknown' },
      { ...selected(member.id), membershipRevisions: [1] },
      { ...selected(member.id), unavailableUserIds: [] },
    ];
    for (let i = 0; i < invalid.length; i += 1) {
      await assert.rejects(create({ respondents: invalid[i] }), { status: 400 });
    }
    await assert.rejects(run('saveTopic', { title: 'Invalid', defaultRespondents: inherit }), {
      status: 400,
    });
    const outsiders = [other.id, 'missing'];
    for (let i = 0; i < outsiders.length; i += 1) {
      await assert.rejects(
        run('batch', {
          items: [
            { action: 'saveQuestion', data: { ...fields, id, prompt: 'Not committed' } },
            assign(id, selected(member.id, outsiders[i])),
          ],
        }),
        { status: 400, message: 'Select active Discovery members only' },
      );
    }
    assert.equal((await workspace()).item.revision, before.item.revision);
    assert.equal((await stored(id)).prompt, fields.prompt);
  });

  it('inherits from the destination topic, not ancestors, and freezes only on publication', async () => {
    const { create, run, member, manager, topic, fields } = await setup();
    const root = await create({ respondents: selected(manager.id) });
    const child = await create({ parentId: root.id, respondents: everyone });
    const leaf = await create({ parentId: child.id });
    const legacy = await create();
    await collection('discovery_question').updateOne(
      { _id: legacy.id },
      { $unset: { respondents: '' } },
    );
    await run('saveTopic', {
      id: topic.id,
      title: topic.title,
      defaultRespondents: selected(manager.id),
    });
    assert.deepEqual((await create({ id: legacy.id })).respondents, everyone);
    assert.deepEqual((await create({ id: root.id })).respondents, available(manager.id));
    const second = await run('saveTopic', {
      title: 'Exceptions',
      defaultRespondents: selected(member.id),
    });
    const edited = await run('saveTopic', { id: second.id, title: 'Late entry' });
    await run('setRespondents', assign(leaf.id, everyone).data);
    await run('setRespondents', assign(leaf.id, inherit).data);
    await run('moveQuestion', { questionId: root.id, topicId: second.id, position: 2 });
    await assert.rejects(run('publish', { questionIds: [legacy.id, leaf.id, child.id] }), {
      status: 409,
    });
    assert.equal((await stored(legacy.id)).state, 'draft');
    const [parent, exception, nested, old] = await run('publish', {
      questionIds: [root.id, child.id, leaf.id, legacy.id],
    });
    assert.deepEqual(
      [parent, exception, nested, old].map((q) => q.respondents),
      [available(manager.id), everyone, available(member.id), everyone],
    );
    assert.deepEqual(nested.respondentSource, { topicId: second.id, revision: edited.revision });
    await run('saveTopic', { id: second.id, title: edited.title, defaultRespondents: everyone });
    await run('moveQuestion', { questionId: root.id, topicId: topic.id, position: 3 });
    const frozen = await stored(leaf.id);
    assert.deepEqual(frozen.respondentSource, nested.respondentSource);
    assert.deepEqual(frozen.respondents.userIds, [member.id]);
    await assert.rejects(run('saveQuestion', { ...fields, id: root.id, respondents: everyone }), {
      status: 409,
    });
    await assert.rejects(run('setRespondents', assign(root.id, inherit).data), { status: 400 });
  });

  it('rejects an old membership until the author deliberately reselects', async () => {
    const { run, member, create, topic } = await setup();
    const selection = selected(member.id);
    await run('saveTopic', { id: topic.id, title: topic.title, defaultRespondents: selection });
    const inherited = await create();
    const direct = await create({ respondents: selection });
    const original = await stored(direct.id);
    await run('removeMember', { userId: member.id });
    await assert.rejects(run('publish', { questionIds: [direct.id] }), { status: 400 });
    const joined = await run('addMember', { userId: member.id });
    await assert.rejects(run('publish', { questionIds: [inherited.id] }), { status: 400 });
    await assert.rejects(run('publish', { questionIds: [direct.id] }), { status: 400 });
    await run('setRespondents', assign(direct.id, selection).data);
    await run('publish', { questionIds: [direct.id] });
    assert.notEqual(original.respondents.membershipRevisions[0], joined.revision);
    assert.deepEqual((await stored(direct.id)).respondents.membershipRevisions, [joined.revision]);
    await run('removeMember', { userId: member.id });
    await run('addMember', { userId: member.id });
    const reopened = await create({ id: direct.id, prompt: 'Revised', reopen: true });
    assert.deepEqual(reopened.respondents.unavailableUserIds, [member.id]);
    assert.deepEqual(await alerts(reopened.discoveryId, reopened.revision), []);
    const rebound = await run('setRespondents', assign(direct.id, selection).data);
    assert.deepEqual(rebound.respondents, available(member.id));
    assert.deepEqual(
      (await alerts(rebound.discoveryId, rebound.revision)).map((event) => event.type),
      ['assign'],
    );
  });

  it('rejects stale mixed previews after same-head reactivation, including nested and batch tokens', async () => {
    const { run, member, manager, other, read: workspace, create, discoveryId } = await setup();
    await run('addMember', { userId: other.id });
    const open = await create();
    const direct = await create({ respondents: selected(member.id) });
    await User.qm.updateOne(other.id, { isDeactivated: true });
    const { eligibilityToken, item } = await workspace();
    assert.ok(eligibilityToken);
    await User.qm.updateOne(other.id, { isDeactivated: false });
    const data = { questionIds: [open.id, direct.id], eligibilityToken };
    await assert.rejects(run('publish', data), { status: 409 });
    await assert.rejects(
      run('setRespondents', { ...assign(open.id, everyone).data, eligibilityToken }),
      { status: 409 },
    );
    await assert.rejects(run('batch', { eligibilityToken, items: [publish(open.id)] }), {
      status: 409,
    });
    await assert.rejects(
      run('batch', { items: [assign(open.id, selected(manager.id)), { action: 'publish', data }] }),
      { status: 409 },
    );
    assert.equal((await workspace()).item.revision, item.revision);
    assert.deepEqual(await alerts(discoveryId, item.revision + 1), []);
    const fresh = await workspace();
    await run('publish', { ...data, eligibilityToken: fresh.eligibilityToken });
    await assert.rejects(
      run('setRespondents', assign(open.id, everyone).data, manager, {
        expectedRevision: item.revision,
      }),
      { status: 409 },
    );
  });

  it('rolls back publication if a member leaves after authorization', async () => {
    const { run, create, member, discoveryId } = await setup();
    const q = await create({ respondents: selected(member.id) });
    // Register the independent request outside the publication session.
    const authorized = Promise.withResolvers();
    const leave = authorized.promise.then(() => run('removeMember', { userId: member.id }, member));
    const revalidateGrant = () => {
      authorized.resolve();
      return leave;
    };
    await assert.rejects(run('publish', { questionIds: [q.id] }, undefined, { revalidateGrant }), {
      status: 409,
    });
    assert.equal((await stored(q.id)).state, 'draft');
    assert.deepEqual(await alerts(discoveryId, q.revision + 1), []);
  });

  ['deactivate', 'delete'].forEach((change) => {
    it(`serializes selection against a concurrent account ${change}`, async () => {
      const { run, member, create, discoveryId } = await setup();
      const q = await create();
      let changed = false;
      // Deliberately omit the session: the account changes after the command's
      // transaction snapshot, before recipient locking. Only race the first try.
      const revalidateGrant = async () => {
        if (changed) return;
        changed = true;
        const users = collection('user_account');
        const filter = { _id: member.id };
        if (change === 'delete') await users.deleteOne(filter);
        else await users.updateOne(filter, { $set: { is_deactivated: true } });
      };
      await assert.rejects(
        run('batch', { items: [assign(q.id, selected(member.id)), publish(q.id)] }, undefined, {
          revalidateGrant,
        }),
        { status: 400, message: 'Select active Discovery members only' },
      );
      assert.ok(changed);
      assert.deepEqual((await stored(q.id)).respondents, inherit);
      assert.deepEqual(await alerts(discoveryId, q.revision + 1), []);
    });
  });

  it('replaces independent clarification rounds and clears them on both reopenings, decisions and branch retirement', async () => {
    const { run, create, member, manager, other, discoveryId } = await setup();
    await run('addMember', { userId: other.id });
    const parent = await create();
    const { id: questionId } = await create({ parentId: parent.id });
    await run('publish', { questionIds: [parent.id, questionId] });
    const answer = { questionId, promptVersion: 1, text: 'Yes' };
    const first = await run('answer', answer, member);
    const ask = { questionId, state: 'clarification', reason: 'Exceptions?' };
    const directed = { ...ask, clarificationUserIds: [member.id, other.id] };
    await assert.rejects(run('transition', { ...directed, state: 'open' }), { status: 400 });
    await assert.rejects(run('transition', { ...ask, clarificationUserIds: [] }), { status: 400 });
    const round = await run('transition', { ...directed, mentionUserIds: [member.id] });
    assert.deepEqual(round.clarification, {
      userIds: directed.clarificationUserIds,
      revision: round.revision,
      promptVersion: 1,
    });
    assert.deepEqual(
      (await alerts(discoveryId, round.revision)).map((e) => e.type),
      ['clarify', 'clarify'],
    );
    const original = (await stored(questionId)).clarification;
    assert.equal(original.membershipRevisions.length, 2);
    await run('comment', { answerId: first.id, text: 'Why?' });
    const assigned = await run(
      'setRespondents',
      assign(questionId, selected(manager.id, member.id)).data,
      other,
    );
    // The existing voluntary reply already satisfies one primary slot.
    assert.deepEqual(
      (await alerts(discoveryId, assigned.revision)).map((event) => event.userId),
      [manager.id],
    );
    assert.deepEqual((await stored(questionId)).clarification, original);
    const revision = await run('answer', { ...answer, text: 'No' }, member);
    const volunteer = await run('answer', answer, other);
    assert.ok(first.revision < round.revision && round.revision < revision.revision);
    assert.equal((await stored(questionId)).state, 'clarification');
    const repeated = await run('transition', { ...ask, clarificationUserIds: [other.id] });
    assert.ok(repeated.clarification.revision > volunteer.revision);
    assert.deepEqual(repeated.clarification.userIds, [other.id]);
    assert.equal((await run('transition', ask)).clarification, null);
    await run('transition', directed);
    const resolved = await run('transition', {
      questionId,
      state: 'resolved',
      conclusion: {
        text: 'Proceed',
        evidence: [{ answerId: revision.id, revision: revision.revision }],
      },
    });
    assert.equal(resolved.clarification, null);
    const retarget = () => run('setRespondents', assign(questionId, everyone).data);
    await assert.rejects(retarget(), { status: 409 });
    await run('transition', directed);
    assert.equal((await run('transition', { ...ask, state: 'open' })).clarification, null);
    await run('transition', directed);
    const edited = await create({ id: questionId, prompt: 'New wording', reopen: true });
    assert.equal(edited.clarification, null);
    assert.equal(edited.promptVersion, 2);
    await run('transition', directed);
    await run('transition', { ...ask, questionId: parent.id, state: 'obsolete', branch: true });
    assert.equal((await stored(questionId)).clarification, null);
    await assert.rejects(retarget(), { status: 409 });
    await run('settings', { status: 'completed' });
    await assert.rejects(retarget(), /Reopen before editing/);
    await run('settings', { status: 'archived' });
    await assert.rejects(retarget(), /Archived/);
  });

  it('rejects contradictory changes and groups only final events across a batch', async () => {
    const { run, member, fields, create, discoveryId } = await setup();
    const a = await create();
    const b = await create();
    const c = await create();
    const d = await create();
    await run('publish', { questionIds: [a.id, c.id, d.id] });
    await run('answer', { questionId: d.id, promptVersion: 1, text: 'Prior' }, member);
    const target = (q) => assign(q.id, selected(member.id));
    const reopen = (q, prompt = 'Revised') => ({
      action: 'saveQuestion',
      data: { ...fields, id: q.id, reopen: true, prompt },
    });
    const conflicts = [
      [target(a), target(a)],
      [publish(b.id), target(b)],
      [reopen(a), target(a)],
      [target(b), { action: 'saveQuestion', data: { ...fields, id: b.id, respondents: everyone } }],
    ];
    for (let i = 0; i < conflicts.length; i += 1) {
      await assert.rejects(run('batch', { items: conflicts[i] }), { status: 409 });
    }
    const result = await run('batch', {
      items: [
        target(a),
        target(b),
        publish(b.id),
        reopen(b),
        reopen(a),
        target(c),
        reopen(d),
        reopen(d, 'Final'),
      ],
    });
    const events = await alerts(discoveryId, result[0].revision);
    assert.deepEqual(
      events.map((e) => [e.type, e.count, e.questionId, e.userId]),
      [
        ['assign', 1, c.id, member.id],
        ['publish', 1, b.id, member.id],
        ['reopen', 2, a.id, member.id],
      ],
    );
    assert.equal((await stored(d.id)).promptVersion, 3);
  });
});
