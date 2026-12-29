import inbox from '../../components/discovery/inboxStrings';
import interview from '../../components/discovery/interviewStrings';
import overview from '../../components/discovery/overviewStrings';
import reports from '../../components/discovery/reportsStrings';
import shell from '../../components/discovery/shellStrings';
import tree from '../../components/discovery/treeStrings';

export default {
  ...inbox,
  ...interview,
  ...overview,
  ...reports,
  ...shell,
  ...tree,
  scopePending: 'Waiting for you',
  responseReceived: 'Clarifications received · Awaiting review',
  directAlsoNotify: 'Also notify (no response requested)',
  scopeLabel: 'Filter questions',
  scope_all: 'All questions',
  scope_mine: 'For me',
  scope_everyone: 'Everyone',
  scopeCounts: 'Pending for me: {{pending}} · Unanswered invitations to everyone: {{invitations}}',
  scopeEmpty: 'No questions in this filter. Choose All questions to browse.',
  scopeOutside: 'The current question is outside this filter. You can keep editing here.',
  scopeShowAll: 'Show all questions',
  scopeCaughtUp: 'No pending requests or unanswered invitations for you',
  directWho: 'Who should answer?',
  directVisibility:
    'All readers can follow the discussion. Other members can volunteer answers too.',
  directEveryone: 'Everyone',
  directSelected: 'Selected members',
  directInherit: 'Use topic default ({{names}})',
  directDefault:
    'Changing this default updates all drafts that use it, including follow-ups. Published questions keep their respondents.',
  directMove:
    'Drafts that use the topic default will now ask: {{names}}. Published questions keep their respondents.',
  directSearch: 'Search Discovery members',
  directCount: 'Selected: {{size}}. Choose 1–100 members.',
  directNoMatches: 'No matching members.',
  directUnavailable: 'Unavailable member',
  directMissing: 'Unavailable selections: {{size}}. Remove them before choosing current members.',
  directRemove: 'Remove unavailable selections',
  directCorrectDefault:
    'Someone in the topic default is unavailable. Edit the topic or choose another audience.',
  directCorrect:
    'To publish, open this question’s actions and choose Change respondents, or correct the topic default.',
  directRecheck:
    'We couldn’t confirm this change. Close the editor and check the latest questions and recipients before trying again.',
  directChange: 'Change respondents',
  directAssignment:
    'Only newly selected members who haven’t answered will be notified. You won’t receive a notification.',
  directClarify: 'Who should clarify?',
  directRound:
    'This replaces any previous clarification request. Selected members are asked to submit a new or revised answer. Mentions alone don’t request a response.',
  directUndirected: 'No individual requests',
  directQuestions: 'Questions: {{size}}',
  directOne: '{{name}} will receive one notification',
  directGroups: 'One notification each · Recipients: {{size}}',
  directSelf: 'You’re included but won’t receive a notification.',
  responseAssign_one: 'You were asked to answer {{count}} question',
  responseAssign_other: 'You were asked to answer {{count}} questions',
  responseClarify_one: 'You were asked to clarify {{count}} question',
  responseClarify_other: 'You were asked to clarify {{count}} questions',
  responseEveryone: 'Everyone is invited',
  responseExpected: 'Asked to answer: {{names}}',
  responseClarification: 'Asked to clarify: {{names}}',
  responseMore: '{{names}} +{{total}}',
  responseCount: '{{answered}} of {{total}} answered',
  responseClarifiedCount: '{{answered}} of {{total}} clarified',
  responseWaiting: 'Waiting for an answer',
  responseWaitingClarification: 'Waiting for clarification',
  responseAnswered: 'Answered',
  responseClarified: 'Clarified',
  responseMissing: 'No answer',
  responseMissingClarification: 'No clarification',
  responseUnavailable: 'Unavailable',
  responseVolunteer:
    'Other members can volunteer an answer. All Discovery readers can see shared responses.',
  responseShared: 'All Discovery readers can see shared responses.',
};
