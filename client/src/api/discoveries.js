import socket from './socket';

export const listDiscoveries = (query, headers) => socket.get('/discoveries', query, headers);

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
