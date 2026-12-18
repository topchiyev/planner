import buildSearchParts from './build-search-parts';

export default function filterCardSearch(cards, search, ticketKind) {
  const matching = ticketKind
    ? cards.filter((card) => (card.ticketKind || 'generic') === ticketKind)
    : cards;
  if (!search) return matching;

  if (search.startsWith('/')) {
    let regex;
    try {
      regex = new RegExp(search.slice(1), 'i');
    } catch {
      return [];
    }
    return matching.filter(({ name, description, ticketCode }) =>
      [name, description, ticketCode].some((field) => field && regex.test(field)),
    );
  }

  const parts = buildSearchParts(search);
  return matching.filter(({ name, description, ticketCode }) => {
    const fields = [name, description, ticketCode]
      .filter(Boolean)
      .map((field) => field.toLowerCase());
    return parts.every((part) => fields.some((field) => field.includes(part)));
  });
}
