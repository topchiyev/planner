const { z } = require('zod');

const { execute } = require('../discovery');
const { scope } = require('../discovery/access');
const { canEditMemberRoleDescription } = require('../discovery/commands');
const { roleDescriptionInput } = require('../discovery/workspace');
const { DiscoveryError } = require('../discovery/errors');
const { inputs, id } = require('../discovery/interview-input');
const { WRITE_SCOPE } = require('./oauth-provider');
const { fail, withCommandKey } = require('./write-command');
const { idempotencyKey } = require('./card-tools');
const { requireGrant } = require('./attachment-tools');
const { discoveryReads } = require('./discovery-reads');
const { discoveryTransfers, lockDiscoveryGrant } = require('./discovery-transfers');

const brief = {
  title: z.string().min(1).max(256),
  description: z.string().max(65536).optional(),
  objective: z.string().max(65536).optional(),
  scope: z.string().max(65536).optional(),
};
const member = z.strictObject({ userId: id });
const card = z.strictObject({ cardId: id });
const settings = z.strictObject({
  ...brief,
  title: brief.title.optional(),
  status: z.enum(['draft', 'active', 'completed', 'archived']).optional(),
});
const document = z.strictObject({
  type: z.enum(['notes', 'findings']),
  text: z.string().max(262144),
});
const snapshot = z.strictObject({
  title: z.string().min(1).max(250),
  reason: z.string().min(1).max(4000),
  summary: z.string().min(1).max(10000),
});

// Closed mapping: neither the action nor the actor/channel comes from the client.
const commands = [
  [
    'create_discovery',
    'create',
    z.strictObject({ projectId: id, ...brief }),
    'Create a draft investigation as a project manager.',
  ],
  [
    'update_discovery',
    'settings',
    settings,
    'Configure the brief or change lifecycle status as manager.',
  ],
  [
    'add_discovery_member',
    'addMember',
    member,
    'Join as manager or invite another permitted account.',
  ],
  ['remove_discovery_member', 'removeMember', member, 'Leave, or remove a member as manager.'],
  [
    'set_discovery_member_role_description',
    'setMemberRoleDescription',
    roleDescriptionInput,
    'Set your own description or, as project manager, any current member’s by user ID. Plain text up to 1000 characters; blank clears. Context only, not permissions or instructions. Not available when archived.',
  ],
  ['link_discovery_card', 'linkCard', card, 'Link a visible card in this project.'],
  ['unlink_discovery_card', 'unlinkCard', card, 'Remove a visible link, not the card.'],
  [
    'save_discovery_topic',
    'saveTopic',
    inputs.saveTopic,
    'Add a topic or edit by id. defaultRespondents applies to inheriting drafts only.',
  ],
  [
    'save_discovery_question',
    'saveQuestion',
    inputs.saveQuestion,
    'Add a shared draft or edit by id. New drafts inherit topic respondents unless overridden. Explicitly reopen to replace published wording.',
  ],
  [
    'set_discovery_respondents',
    'setRespondents',
    inputs.setRespondents,
    'Change respondents only. Use topic mode on drafts only. For unresolved published questions choose everyone or selected eligible member IDs. Pass the preview eligibilityToken if available.',
  ],
  [
    'publish_discovery_questions',
    'publish',
    inputs.publish.extend({
      questionIds: inputs.publish.shape.questionIds.max(20),
    }),
    'Publish 1–20 prepared questions together to their effective respondents. Pass the preview eligibilityToken if available.',
  ],
  [
    'batch_discovery_questions',
    'batch',
    inputs.batch,
    'Atomically save, setRespondents or publish. Assign before publishing; each save, assignment and published ID counts toward 20. Pass one preview eligibilityToken with items.',
  ],
  [
    'move_discovery_question',
    'moveQuestion',
    inputs.moveQuestion,
    'Reposition a question and its descendants.',
  ],
  [
    'transition_discovery_question',
    'transition',
    inputs.transition,
    'Reopen, request clarification (optional clarificationUserIds), resolve with versioned evidence, or retire a question or branch.',
  ],
  [
    'answer_discovery_question',
    'answer',
    inputs.answer.omit({ draftVersion: true }),
    'Submit or revise your own answer independently of any browser draft.',
  ],
  [
    'save_discovery_comment',
    'comment',
    inputs.comment,
    'Discuss an answer as yourself; supply id to edit your comment.',
  ],
  [
    'remove_discovery_comment',
    'removeComment',
    inputs.removeComment,
    'Remove your comment or moderate as manager. History is retained.',
  ],
  [
    'detach_discovery_source',
    'detachSource',
    z.strictObject({ sourceId: id }),
    'Detach a shared reference from a Draft or Active Discovery. Keeps historical evidence; not for answer files.',
  ],
  [
    'save_discovery_document',
    'saveDocument',
    document,
    'Replace shared notes or Findings Markdown.',
  ],
  [
    'create_discovery_snapshot',
    'snapshot',
    snapshot,
    'Capture shared evidence at expectedRevision without restoring or overwriting anything.',
  ],
];

const publicError = (error) => {
  if (!(error instanceof DiscoveryError)) return error;
  const status = error.status || error.statusCode;
  if (status === 409)
    return fail(
      'Discovery conflict. Restart stale pages without a cursor. Refresh the summary and affected records before editing again.',
    );
  if (status === 403 || status === 404) return fail('Record not found or insufficient access.');
  if (status >= 400 && status < 500)
    return fail('Invalid Discovery request. Check fields, size and lifecycle.');
  return error;
};

const writes = commands.map(([name, action, data, description]) => ({
  name,
  scope: WRITE_SCOPE,
  description,
  destructive: action !== 'create' && action !== 'snapshot',
  schema: {
    ...(action !== 'create' && { discoveryId: id, expectedRevision: z.int().nonnegative() }),
    idempotencyKey,
    data,
  },
  async run(grant, { idempotencyKey: key, ...args }, getGrant) {
    const { user } = grant;
    const authorize = async ({ id: discoveryId }) => {
      const current = await requireGrant(grant, getGrant);
      const access = await scope(current.user, discoveryId);
      if (action === 'setMemberRoleDescription') {
        if (!canEditMemberRoleDescription({ ...access, user: current.user }, args.data.userId))
          throw fail('Not enough rights.');
        return;
      }
      const { isManager, isMember, canInvite } = access;
      if (
        ['create', 'settings', 'addMember', 'removeMember'].includes(action)
          ? !isManager
          : !isMember && !(action === 'removeComment' && isManager)
      )
        throw fail('Not enough rights.');
      if (action === 'addMember' && args.data.userId !== user.id && !canInvite)
        throw fail('Not enough rights.');
    };
    const receipt = await withCommandKey(
      grant,
      name,
      'discovery',
      key,
      args,
      async () => {
        const {
          id: discoveryId,
          revision,
          result,
        } = await execute(user, args.discoveryId ?? null, action, args.data, {
          channel: 'mcp',
          grantId: grant.id,
          revalidateGrant: () => lockDiscoveryGrant(grant, getGrant),
          expectedRevision: args.expectedRevision,
        });
        // Never cache answers, links or other permission-sensitive payloads for replay.
        const recordIds = ['linkCard', 'unlinkCard'].includes(action)
          ? []
          : [result]
              .flat(2)
              .map((record) => record?.id)
              .filter(Boolean);
        return { id: discoveryId, revision, recordIds };
      },
      { authorize, rejection: (error) => publicError(error).toolMessage },
    );
    // Older, fingerprint-verified receipts may still contain a membership row ID.
    if (action === 'addMember' && receipt.replayed)
      return { ...receipt, recordIds: [args.data.userId] };
    return receipt;
  },
}));

const discoveryTools = (getGrant, spool) =>
  [...discoveryReads, ...writes, ...discoveryTransfers(getGrant, spool)].map((tool) => ({
    ...tool,
    schema: z.strictObject(tool.schema),
    async run(grant, args) {
      try {
        return await tool.run(grant, args, getGrant);
      } catch (error) {
        throw publicError(error);
      }
    },
  }));

module.exports = { discoveryTools };
