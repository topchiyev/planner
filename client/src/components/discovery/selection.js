const tabs = ['interview', 'questions', 'knowledge', 'overview'];

const defaultTab = ({ status, isMember }) => {
  if (status === 'completed' || status === 'archived') return 'knowledge';
  return status === 'active' && isMember ? 'interview' : 'questions';
};

export const workspaceRoute = (search, item) => {
  const params = new URLSearchParams(search);
  const tab = params.get('tab');
  const questionId = params.get('questionId');
  const fallback = questionId === null ? defaultTab(item) : 'interview';
  return {
    tab: tabs.includes(tab) ? tab : fallback,
    questionId,
    panel: params.get('panel') || '',
  };
};

export const workspaceSearch = (search, tab, questionId, panel) => {
  const params = new URLSearchParams(search);
  params.set('tab', tab);
  if (questionId == null) params.delete('questionId');
  else params.set('questionId', questionId);
  if (panel) params.set('panel', panel);
  else params.delete('panel');
  return `?${params}`;
};

export const reviewStart = (tree, queue) =>
  queue.find((q) => q.needsReview) ||
  queue.find((q) => q.state !== 'resolved') ||
  queue[0] ||
  tree.sections.find(({ rows }) => rows.length)?.rows[0].q;

// Draft pages are ordered by ID, not outline position. Don't choose until the last page.
export const resumeQuestion = async (request, path, queue, cancelled) => {
  const ids = new Set();
  const cursors = new Set();
  let after;
  do {
    // eslint-disable-next-line no-await-in-loop
    const { items, next } = await request('get', path, after ? { after } : {});
    if (cancelled()) return null;
    items.forEach((id) => ids.add(id));
    if (cursors.has(next)) throw new Error('Invalid draft cursor');
    cursors.add(next);
    after = next;
  } while (after);
  return queue.find(({ id }) => ids.has(id))?.id ?? null;
};
