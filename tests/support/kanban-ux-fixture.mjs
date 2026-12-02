import { fixtureId, ids } from './workspace-access-fixture.mjs';

export const wideColumns = ['Design', 'In progress', 'Review', 'Ready to ship', 'Backlog'];
export const wideList = fixtureId(19005);
export const previewBacklog = [
  'Update the launch checklist', 'Summarize customer interviews', 'Triage accessibility findings',
  'Draft the help center article', 'Check empty search results', 'Review the brand asset exports',
  'Write examples for the starter board', 'Plan the stakeholder walkthrough', 'Review loading and retry states',
  'Schedule the next design review', 'Test with a keyboard only', 'Prepare a project handoff',
  'Check title wrapping on cards', 'Verify the narrow inspector', 'Collect feedback from support',
  'Capture the tagging workflow', 'Publish the quick-start guide', 'Review the launch analytics',
  'Plan the accessibility follow-up', 'Archive completed pilot work', 'Review launch-day contingencies',
];
const work = [
  'Collect feedback from the pilot', 'Write onboarding copy', 'Prototype the empty state', 'Review the account menu',
  'Check narrow layout', 'Tidy up release notes', 'Audit focus order', 'Create help illustrations',
  'Test a long board', 'Add a sample checklist', 'Prepare screenshots', 'Share the preview',
  'Review outstanding feedback', 'Plan the next release',
];

export async function seedWideKanban(fixture) {
  const boardId = ids.privateBoard;
  for (const [index, name] of wideColumns.entries()) {
    await fixture.insert('lists', fixtureId(19001 + index), { boardId, name, kind: 'active', rank: String((index + 10) * 1024), orderVersion: 1 });
  }
  for (const [index, name] of work.entries()) {
    const listId = index < 3 ? fixtureId(19001 + index) : wideList;
    await fixture.insert('cards', fixtureId(19100 + index), { boardId, listId, name, rank: String((index + 1) * 1024),
      kind: 'board', type: 'project', description: 'Synthetic work item for checking the Planner interface.' });
  }
}
