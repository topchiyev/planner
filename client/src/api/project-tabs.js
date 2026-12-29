import socket from './socket';

const path = (projectId) => `/projects/${encodeURIComponent(projectId)}/tabs`;
const headers = (token) => ({ Authorization: `Bearer ${token}` });
const key = ({ type, id }) => ({ type, id });

export const listProjectTabs = (projectId, token) =>
  socket.get(path(projectId), {}, headers(token));

export const moveProjectTab = (projectId, token, item, before, expectedRevision) =>
  socket.post(
    `${path(projectId)}/move`,
    { item: key(item), before: before ? key(before) : null, expectedRevision },
    headers(token),
  );
