import { decision, isLive } from './tree';

export const key = (value) => `discovery.tree${value[0].toUpperCase()}${value.slice(1)}`;

export const reviewQueues = (sections) => {
  const queues = {
    review: [],
    outstanding: [],
    all: [],
    open: [],
    answered: [],
    clarification: [],
    resolved: [],
    draft: [],
    obsolete: [],
  };
  sections.forEach(({ rows }) =>
    rows.forEach(({ q }) => {
      queues.all.push(q);
      queues[q.state].push(q);
      if (!isLive(q)) return;
      if (q.needsReview) queues.review.push(q);
      if (q.needsReview || q.state !== 'resolved') queues.outstanding.push(q);
    }),
  );
  return queues;
};

export const matchesPin = (answer, pin) =>
  answer.id === pin.answerId && answer.revision === pin.revision;

export const stalePins = (pins, responses) =>
  pins.filter((pin) => !responses.some((answer) => matchesPin(answer, pin)));

// The form's checkbox values alone cannot identify the revisions the reader saw.
export const pinnedDecision = (form, questionId, responses, pins) => {
  if (!form.get('reason')?.trim()) return null;
  if (form.get('state') !== 'resolved') return decision(form, questionId, []);
  if (
    !form.get('conclusion')?.trim() ||
    !pins.length ||
    pins.length > 100 ||
    stalePins(pins, responses).length
  )
    return null;
  const data = decision(
    form,
    questionId,
    responses.filter((answer) => pins.some((pin) => matchesPin(answer, pin))),
  );
  return data?.conclusion.evidence.length === pins.length ? data : null;
};

export const answerBody = (answer, t) =>
  [
    answer.text,
    answer.choices
      ?.map((choice) => {
        if (!answer.options?.length && ['yes', 'no'].includes(choice))
          return t(choice === 'yes' ? 'discovery.interviewYes' : 'discovery.interviewNo');
        return choice;
      })
      .join(', '),
    answer.alternative,
    answer.explanation,
  ]
    .filter(Boolean)
    .join('\n');

export const excerpt = (text) => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > 100 ? `${line.slice(0, 100)}…` : line;
};

export const citedAnswer = async (request, discoveryId, pin, cancelled) => {
  let after;
  do {
    // The cursor is scoped to an upper revision. Never look beyond the citation.
    // eslint-disable-next-line no-await-in-loop
    const page = await request('get', `/discoveries/${discoveryId}`, {
      view: 'history',
      kind: 'answer',
      entityId: pin.answerId,
      throughRevision: pin.revision,
      ...(after && { after }),
    });
    if (cancelled()) return null;
    const match = page.items.find(
      ({ revision, record }) => revision === pin.revision && record && matchesPin(record, pin),
    );
    if (match) return match.record;
    after = page.next;
  } while (after);
  return null;
};
