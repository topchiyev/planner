import filterCardSearch from './filter-card-search';

const bug = { name: 'Report issue', ticketKind: 'bugFixRequest', ticketCode: 'WS-BG-064' };
const legacy = { name: 'Old', description: 'See WS-BG-064' };
const generic = { name: 'New', ticketKind: 'generic' };
const cards = [legacy, bug, generic];

test('finds ticket codes, including regex and words split across fields', () => {
  expect(filterCardSearch(cards, 'ws-bg-064 report')).toEqual([bug]);
  expect(filterCardSearch(cards, '/^ws-bg-064$')).toEqual([bug]);
  expect(filterCardSearch(cards, '/[')).toEqual([]);
});

test('combines ticket kind with search and treats unclassified cards as Generic', () => {
  expect(filterCardSearch(cards, 'WS-BG-064', 'bugFixRequest')).toEqual([bug]);
  expect(filterCardSearch(cards, '', 'generic')).toEqual([legacy, generic]);
  expect(filterCardSearch(cards, 'report', 'changeRequest')).toEqual([]);
  expect(filterCardSearch(cards, '', '')).toEqual(cards);
});
