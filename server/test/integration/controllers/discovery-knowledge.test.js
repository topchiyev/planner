const assert = require('node:assert/strict');
// eslint-disable-next-line import/no-unresolved -- unpdf resolves via package exports
const { extractText } = require('unpdf');
const { fixture } = require('../../helpers/discovery');
const { at, compare, exportFindings } = require('../../../discovery/knowledge');

const milestone = { title: 'Review', reason: 'Pricing conflict', summary: 'Needs human input' };
const findings = (text) => ({ type: 'findings', text });

describe('Discovery knowledge', function tests() {
  this.timeout(20000);

  it('retains exact prior source, attribution and context, without restoring a stale edit', async () => {
    const { run, read, member, discoveryId, project } = await fixture();
    const original = '# Стоимость\r\n\r\n[Answer](#answer-42)  \r\n';
    const report = await run('saveDocument', findings(original), member);
    const notes = await run('saveDocument', {
      type: 'notes',
      text: 'Assumption: free. Ask Finance.',
    });
    const { item } = await read();
    const snapshot = await run('snapshot', milestone, member);
    assert.equal(snapshot.capturedRevision, item.revision);
    assert.equal(snapshot.userId, member.id);
    const edited = await run('saveDocument', findings('Decision: paid'));
    assert.equal(edited.id, report.id);
    await assert.rejects(
      run('saveDocument', findings('stale'), member, { expectedRevision: item.revision }),
      { status: 409 },
    );
    const previous = await read(member, { view: 'snapshot', snapshotId: snapshot.id });
    assert.equal(previous.item.projectName, project.name);
    assert.equal(previous.item.revision, item.revision);
    assert(previous.members.some(({ id, name }) => id === member.id && name === member.name));
    assert.equal(previous.documents.find(({ id }) => id === report.id).text, original);
    assert.equal(previous.documents.find(({ id }) => id === notes.id).text, notes.text);
    assert.equal(previous.snapshots.length, 0);
    const history = await read(member, { view: 'history', kind: 'document', entityId: report.id });
    assert(
      history.items.some(({ userId, record }) => userId === member.id && record.text === original),
    );
    const md = await exportFindings(member, discoveryId, 'md', snapshot.id);
    assert.deepEqual(md.buffer, Buffer.from(original));
    assert.equal((await exportFindings(member, discoveryId, 'md')).buffer.toString(), edited.text);
    const pdf = await exportFindings(member, discoveryId, 'pdf', snapshot.id);
    const { text } = await extractText(new Uint8Array(pdf.buffer));
    assert.match(text.join(' '), /Стоимость/);
    assert.doesNotMatch(text.join(' '), /Decision: paid/);
    assert.equal((await read()).item.revision, edited.revision);
  });

  it('pins live comparison pages, scopes continuations, and distinguishes moves from edits', async () => {
    const { run, read, member, manager, discoveryId } = await fixture();
    const first = await run('saveTopic', { title: 'Original', position: 100 });
    const second = await run('saveTopic', { title: 'New', position: 200 });
    const question = await run('saveQuestion', {
      topicId: first.id,
      type: 'text',
      position: 100,
      prompt: 'Price?',
    });
    const start = await run('snapshot', milestone);
    await run('moveQuestion', {
      questionId: question.id,
      parentId: null,
      topicId: second.id,
      position: 100,
    });
    await run('saveDocument', findings('first'));
    const page = await compare(member, discoveryId, start.id, undefined, { limit: 1 });
    assert.equal(page.counts.total, 2);
    assert.equal(page.counts.moved, 1);
    assert(page.next);
    const end = await run('snapshot', { ...milestone, title: 'After move' });
    await run('saveDocument', { type: 'notes', text: 'later' });
    const next = await compare(member, discoveryId, start.id, undefined, { after: page.next });
    assert.equal(next.next, null);
    assert.deepEqual(next.counts, page.counts);
    await assert.rejects(compare(manager, discoveryId, start.id, undefined, { after: page.next }), {
      status: 400,
    });
    const diff = await read(member, {
      view: 'compare',
      snapshotId: start.id,
      toSnapshotId: end.id,
    });
    assert.deepEqual(diff.items, [...page.items, ...next.items]);
    const move = diff.items.find(({ change }) => change === 'moved');
    assert.equal(move.entityId, question.id);
    assert.equal(move.before.topicId, first.id);
    assert.equal(move.after.topicId, second.id);
    assert.equal((await compare(member, discoveryId, start.id)).counts.total, 3);
  });

  it('checks read rights on every historical request and rejects invalid selectors', async () => {
    const { run, member, other, discoveryId } = await fixture();
    await assert.rejects(run('saveDocument', { type: 'other', text: 'bad' }), { status: 400 });
    await run('saveDocument', findings('Shared'));
    const snapshot = await run('snapshot', milestone);
    await assert.rejects(exportFindings(member, discoveryId, 'html'), { status: 400 });
    await assert.rejects(exportFindings(member, discoveryId, 'md', { $ne: null }), { status: 400 });
    await assert.rejects(exportFindings(other, discoveryId, 'md', snapshot.id), { status: 404 });
    await run('removeMember', { userId: member.id });
    await assert.rejects(at(member, discoveryId, snapshot.capturedRevision), { status: 404 });
    await assert.rejects(compare(member, discoveryId, snapshot.id), { status: 404 });
    await assert.rejects(exportFindings(member, discoveryId, 'pdf', snapshot.id), { status: 404 });
  });
});
