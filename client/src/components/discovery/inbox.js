import Paths from '../../constants/Paths';

export const inboxPath = '/discovery-notifications';

const labels = {
  invite: 'discovery.inboxInvite',
  publish: 'discovery.inboxPublish',
  reopen: 'discovery.inboxReopen',
  assign: 'discovery.responseAssign',
  clarify: 'discovery.responseClarify',
  mention: 'discovery.inboxMention',
  comment: 'discovery.inboxComment',
};

export const alertLabel = (t, { type, count }) => t(labels[type], { count, total: count });

export const groupDiscoveries = (items) => {
  const groups = new Map();
  items.forEach((item) => {
    const { discoveryId, title, revision } = item;
    const group = groups.get(discoveryId) || {
      discoveryId,
      title,
      throughRevision: revision,
      alerts: [],
    };
    group.throughRevision = Math.max(group.throughRevision, revision);
    group.alerts.push(item);
    groups.set(discoveryId, group);
  });
  return [...groups.values()];
};

export const interviewPath = ({ discoveryId, questionId }) =>
  `${Paths.DISCOVERIES}/${encodeURIComponent(discoveryId)}?tab=interview${
    questionId ? `&questionId=${encodeURIComponent(questionId)}` : ''
  }`;

export const markRead = (socket, headers, { discoveryId, throughRevision }) =>
  socket.post(`${inboxPath}/${encodeURIComponent(discoveryId)}/read`, { throughRevision }, headers);
