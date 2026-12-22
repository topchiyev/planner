const topbar = document.querySelector('.topbar');
const changeNavigation = document.getElementById('change-navigation');
const overview = document.getElementById('overview');
const sections = document.getElementById('dashboard-sections');
const search = document.getElementById('document-search');
const searchResults = document.getElementById('search-results');
const searchStatus = document.getElementById('search-status');
const pageStatus = document.getElementById('page-status');
const live = Boolean(pageStatus);
let searchIndex;
let navigationVersion = 0;

async function requestData(route) {
  const response = await fetch(`./api/${route}`, { cache: 'no-store' });
  if (!response.ok) throw new Error(`Dashboard request failed (${response.status})`);
  return response.json();
}

const deferredPages = new Map(Array.from(document.querySelectorAll('[data-deferred-page]'),
  page => [page.dataset.deferredPage, page]));
const documents = Array.from(document.querySelectorAll('[data-document][data-path], [data-deferred-page][data-path]'), view => ({
  id: view.dataset.deferredPage ?? view.id,
  title: view.dataset.title ?? view.getAttribute('aria-label'),
  path: view.dataset.path
}));
const initializedFilters = new WeakSet();
let activeDocument;

function mountMarkup(template) {
  template.insertAdjacentHTML('beforebegin', template.content.textContent);
  template.remove();
}

function resolveTarget(id) {
  const existing = document.getElementById(id);
  if (existing) return existing;

  // A Markdown heading fragment extends its page ID with "--" and the heading slug.
  let pageId = id;
  while (pageId) {
    const page = deferredPages.get(pageId);
    if (page) {
      mountMarkup(page);
      deferredPages.delete(pageId);
      return document.getElementById(id);
    }
    const separator = pageId.lastIndexOf('--');
    if (separator < 0) break;
    pageId = pageId.slice(0, separator);
  }
}

function updateScrollPadding() {
  document.documentElement.style.setProperty('--topbar-height', `${topbar.offsetHeight}px`);
}

async function updateSearch() {
  const query = search.value.trim().toLocaleLowerCase();
  searchResults.replaceChildren();
  searchResults.hidden = !query;
  sections.hidden = Boolean(query);
  searchStatus.textContent = '';
  if (!query) return;

  if (live) {
    searchStatus.textContent = 'Searching…';
    try {
      searchIndex ??= requestData('search');
      const entries = await searchIndex;
      if (query !== search.value.trim().toLocaleLowerCase()) return;
      searchResults.replaceChildren();
      showResults(entries, query);
    } catch {
      searchIndex = null;
      if (search.value.trim()) searchStatus.textContent = 'Could not load search results. Try again.';
    }
  } else {
    showResults(documents, query);
  }
}

function showResults(entries, query) {
  const matches = entries.filter(entry =>
    entry.title.toLocaleLowerCase().includes(query) ||
    entry.path.toLocaleLowerCase().includes(query)
  );
  for (const entry of matches) {
    const item = document.createElement('li');
    item.className = 'document-link';
    const result = document.createElement('a');
    result.href = `#${encodeURIComponent(entry.id)}`;
    result.textContent = entry.title;
    const path = document.createElement('span');
    path.className = 'document-path';
    path.textContent = entry.path;
    item.append(result, path);
    searchResults.append(item);
  }

  searchStatus.textContent = matches.length
    ? `${matches.length} ${matches.length === 1 ? 'document' : 'documents'} found`
    : 'No documents found.';
}

async function updateView() {
  const version = ++navigationVersion;
  if (live) pageStatus.hidden = true;
  let target;
  try {
    const id = decodeURIComponent(location.hash.slice(1));
    target = resolveTarget(id);
    if (live && !target && /^(document-|delta-specs-)/.test(id)) {
      pageStatus.textContent = 'Loading document…';
      pageStatus.hidden = false;
      const html = await requestData(`page?id=${encodeURIComponent(id)}`);
      if (version !== navigationVersion) return;
      pageStatus.hidden = true;
      const main = document.getElementById('main');
      main.insertAdjacentHTML('beforeend', html);
      target = document.getElementById(id) ?? main.lastElementChild;
    }
  } catch {
    if (version !== navigationVersion) return;
    if (live) {
      pageStatus.textContent = 'Could not load this document. Reload to refresh the dashboard.';
      pageStatus.hidden = false;
    }
  }

  const nextDocument = target?.closest('[data-document]');
  if (activeDocument !== nextDocument) {
    if (activeDocument) {
      if (live) activeDocument.remove();
      else activeDocument.hidden = true;
    }
    activeDocument = nextDocument;
    const navigation = activeDocument?.querySelector('[data-change-navigation]');
    changeNavigation.replaceChildren(navigation?.content.cloneNode(true) ?? '');
    changeNavigation.hidden = !navigation;
  }
  overview.hidden = Boolean(activeDocument);
  if (activeDocument) {
    activeDocument.hidden = false;
    const filter = activeDocument.querySelector('[data-task-filter]');
    if (filter && !initializedFilters.has(filter)) initializeTaskFilter(filter);
  }
  if (target && sections.contains(target) && sections.hidden) {
    search.value = '';
    updateSearch();
  }
  updateScrollPadding();
  if (target) {
    const focusTarget = target.matches('[data-deferred-list]') ? target.querySelector('summary') : target;
    focusTarget.focus({ preventScroll: true });
    target.scrollIntoView();
  }
}

function initializeTaskFilter(filter) {
  initializedFilters.add(filter);
  const view = filter.closest('[data-document]');
  const status = view.querySelector('[data-task-filter-status]');
  const tasks = Array.from(view.querySelectorAll('[data-task-state]'), task => ({
    task,
    parent: task.parentElement.closest('[data-task-state]')
  })).reverse();

  function updateTaskFilter() {
    const state = filter.querySelector('input:checked').value;
    const context = new Set();
    let matchCount = 0;
    // Visit children first so a matching subtask keeps its ancestors visible for context.
    for (const { task, parent } of tasks) {
      const matches = state === 'all' || task.dataset.taskState === state;
      const visible = matches || context.has(task);
      task.hidden = !visible;
      task.toggleAttribute('data-task-context', visible && !matches);
      if (matches) matchCount += 1;
      if (visible && parent) context.add(parent);
    }
    status.textContent = state !== 'all' && !matchCount ? `No ${state} tasks.` : '';
  }

  filter.addEventListener('change', updateTaskFilter);
  updateTaskFilter();
}

for (const disclosure of document.querySelectorAll('[data-deferred-list]')) {
  const template = disclosure.querySelector('template');
  async function loadList() {
    if (!disclosure.open) return;
    disclosure.removeEventListener('toggle', loadList);
    if (template) {
      mountMarkup(template);
      return;
    }
    const status = disclosure.querySelector('[role=status]');
    status.textContent = 'Loading…';
    try {
      const html = await requestData(disclosure.id);
      status.insertAdjacentHTML('beforebegin', html);
      status.remove();
    } catch {
      status.textContent = 'Could not load this list. Close and reopen to retry.';
      disclosure.addEventListener('toggle', loadList);
    }
  }
  disclosure.addEventListener('toggle', loadList);
  loadList();
}

search.addEventListener('input', updateSearch);
window.addEventListener('hashchange', updateView);
new ResizeObserver(updateScrollPadding).observe(topbar);
updateSearch();
updateView();
