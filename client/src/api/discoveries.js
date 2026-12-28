import socket from './socket';
import discoveryQuery from './discovery-query';

export const listDiscoveries = (query, headers) =>
  socket.get(discoveryQuery('/discoveries', query), {}, headers);

export const createDiscovery = (data, headers) => socket.post('/discoveries', data, headers);

export const deleteDiscovery = ({ id, revision }, headers) =>
  socket.delete(
    `/discoveries/${encodeURIComponent(id)}`,
    { expectedRevision: revision, confirm: true },
    headers,
  );

export const changeCardLink = ({ id, revision }, cardId, linked, headers) =>
  socket.post(
    `/discoveries/${encodeURIComponent(id)}/commands`,
    {
      action: linked ? 'linkCard' : 'unlinkCard',
      data: { cardId },
      expectedRevision: revision,
    },
    headers,
  );
