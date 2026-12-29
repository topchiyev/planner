// Native async cursor iteration keeps reads sequential and bounded.
/* eslint-disable no-restricted-syntax */
const { collection } = require('../db/mongo');

const size = 100;

// Stream only IDs, including for large boards and investigations.
async function* batches(name, filter, field = '_id') {
  const cursor = collection(name).find(filter, {
    projection: { [field]: 1 },
    batchSize: size,
  });
  let ids = [];
  for await (const row of cursor) {
    ids.push(row[field]);
    if (ids.length === size) {
      yield ids;
      ids = [];
    }
  }
  if (ids.length) yield ids;
}

// Every link (including one subsequently removed) has a journal entry. Scope
// by project and the discoveryId/kind index, not a global scan of history.
async function* affected(projectId, cardIds) {
  for await (const ids of batches('discovery', { projectId })) {
    const found = new Set();
    for (let start = 0; start < cardIds.length; start += size) {
      const remaining = ids.filter((id) => !found.has(id));
      if (!remaining.length) break;
      // At most one result per Discovery in this page.
      // eslint-disable-next-line no-await-in-loop
      const matches = await collection('discovery_version').distinct('discoveryId', {
        discoveryId: { $in: remaining },
        kind: 'link',
        cardId: { $in: cardIds.slice(start, start + size) },
      });
      matches.forEach((id) => found.add(id));
    }
    if (found.size) yield [...found];
  }
}

const sendFull = async (project, send) => {
  for await (const managers of batches('project_manager', { project_id: project.id }, 'user_id')) {
    await send(managers);
  }
  const admins = { role: User.Roles.ADMIN, is_deactivated: false };
  for await (const ids of batches('user_account', admins)) {
    await send(ids);
  }
};

const activeSender = (sent) => async (candidates) => {
  const pending = candidates.filter((id) => !sent.has(id));
  if (!pending.length) return;
  const active = await collection('user_account')
    .find({ _id: { $in: pending }, is_deactivated: false }, { projection: { _id: 1 } })
    .toArray();
  active.forEach(({ _id: id }) => {
    sent.add(id);
    sails.sockets.broadcast(`user:${id}`, 'discoveryUpdate', {});
  });
};

// Account changes need a roster refresh even when the Discovery revision
// doesn't move. Notify only members of affected investigations and full readers.
const invalidateMember = async (userId) => {
  try {
    const send = activeSender(new Set([userId]));
    const projects = new Set();
    for await (const ids of batches('discovery_member', { userId }, 'discoveryId')) {
      for await (const projectIds of batches('discovery', { _id: { $in: ids } }, 'projectId')) {
        projectIds.forEach((id) => projects.add(id));
      }
      for await (const peers of batches(
        'discovery_member',
        { discoveryId: { $in: ids } },
        'userId',
      )) {
        await send(peers);
      }
    }
    for (const id of projects) {
      // eslint-disable-next-line no-await-in-loop
      await sendFull({ id }, send);
    }
  } catch (error) {
    sails.log.warn('Discovery membership refresh failed', error);
  }
};

const notify = async (projectId, boardIds, cardIds, removedMembers, sent) => {
  const send = activeSender(sent);

  // Full project readers can see both sides. Partial readers need membership
  // of an affected Discovery AND access to the old or new board.
  let project;
  for await (const ids of affected(projectId, cardIds)) {
    if (!project) {
      project = await Project.qm.getOneById(projectId);
      if (!project) return;
      await sendFull(project, send);
    }
    const filter = { discoveryId: { $in: ids } };
    for await (const members of batches('discovery_member', filter, 'userId')) {
      if (removedMembers) {
        await send(members.filter((id) => removedMembers.has(id)));
      } else {
        const pending = members.filter((id) => !sent.has(id));
        if (!pending.length) continue; // eslint-disable-line no-continue
        const allowed = await collection('board_membership').distinct('user_id', {
          project_id: projectId,
          board_id: { $in: boardIds },
          user_id: { $in: pending },
        });
        await send(allowed);
      }
    }
  }
};

// Called after placement commits. A socket refresh must never turn a
// successful card operation into a failure or expose its identity.
const invalidate = async (cardIds, from, to, removedMemberships) => {
  try {
    const sent = new Set();
    const removed = removedMemberships && new Set(removedMemberships.map(({ userId }) => userId));
    const boards = [from.id];
    if (to && to.projectId === from.projectId && to.id !== from.id) boards.push(to.id);
    const refresh = async (ids) => {
      if (!ids.length) return;
      await notify(from.projectId, boards, ids, removed, sent);
      if (to && to.projectId !== from.projectId) {
        await notify(to.projectId, [to.id], ids, null, sent);
      }
    };
    if (cardIds) await refresh(cardIds);
    else {
      for await (const ids of batches('card', { board_id: from.id })) {
        await refresh(ids);
      }
    }
  } catch (error) {
    sails.log.warn('Discovery placement refresh failed', error);
  }
};

module.exports = { invalidate, invalidateMember };
