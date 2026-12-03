const { editableCardPath, id } = require('./card-tools');
const { fail } = require('./write-command');
const { isToken, WRITE_SCOPE } = require('./oauth-provider');

const kind = 'card-delete';
const lifetime = 5 * 60;
const placementTime = (card) => card.listChangedAt && new Date(card.listChangedAt).getTime();

const cardInTrash = async (user, cardId) => {
  const path = await editableCardPath(user, cardId);
  if (path.list.type !== List.Types.TRASH) throw fail('Card is not in Trash.');
  return path;
};

const createDeleteApproval = ({ store, getGrant, baseUrl }) => {
  const read = async (token, userId) => {
    const approval = isToken(token) && (await store.read(kind, token));
    return approval?.userId === userId ? approval : null;
  };

  const currentPath = async (approval) => {
    const grant = await getGrant(approval.grantId, approval.clientId);
    if (!grant || grant.userId !== approval.userId || !grant.scopes.includes(WRITE_SCOPE))
      return null;
    try {
      const path = await cardInTrash(grant.user, approval.cardId);
      if (path.list.id !== approval.listId || placementTime(path.card) !== approval.placementTime) {
        return null;
      }
      return { path, grant };
    } catch (error) {
      if (error.toolMessage) return null;
      throw error;
    }
  };

  const tool = {
    name: 'request_card_deletion',
    scope: WRITE_SCOPE,
    description:
      'Request permanent deletion for a single card in Trash. Give the approval URL to the user. Only that user can approve and perform the deletion in Planner.',
    destructive: true,
    schema: { id },
    async run(grant, { id: cardId }) {
      const { card, list } = await cardInTrash(grant.user, cardId);
      const token = await store.issue(
        kind,
        {
          userId: grant.user.id,
          grantId: grant.id,
          clientId: grant.clientId,
          cardId,
          listId: list.id,
          placementTime: placementTime(card),
        },
        lifetime,
      );
      return {
        id: cardId,
        status: 'pending_approval',
        expiresIn: lifetime,
        approvalUrl: `${baseUrl}/mcp/oauth/card-deletion/${token}`,
      };
    },
  };

  return {
    tool,
    async show(token, userId) {
      const approval = await read(token, userId);
      const current = approval && (await currentPath(approval));
      return current ? { name: current.path.card.name, id: approval.cardId } : null;
    },
    async decide(token, userId, decision) {
      if (!isToken(token)) return null;
      const approval = await store.take(kind, token, { userId });
      if (!approval) return null;
      if (decision === 'cancel') return 'cancelled';
      const current = await currentPath(approval);
      if (!current) return null;

      const { path, grant } = current;
      const card = await sails.helpers.cards.deleteOne.with({
        record: path.card,
        list: path.list,
        board: path.board,
        project: path.project,
        actorUser: grant.user,
        guard: async () =>
          Date.now() < approval.expiresAt.getTime() && !!(await currentPath(approval)),
      });
      return card ? 'deleted' : null;
    },
  };
};

module.exports = { createDeleteApproval };
