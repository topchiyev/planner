// Router navigation and API contracts use logical paths. Only browser I/O uses mounted paths.
const prefix = document.querySelector<HTMLMetaElement>('meta[name="planner-browser-prefix"]')?.content ?? '';
export const browserPrefix = /^(?:\/[A-Za-z0-9._~-]+)+$/u.test(prefix) && !/\/(?:\.|\.\.)(?:\/|$)/u.test(prefix) ? prefix : '';

function isRootRelativePath(path: string) {
  return path.startsWith('/') && !path.startsWith('//') && !/[\\\u0000-\u0020\u007f]/u.test(path);
}

export function browserPath(logical: string) {
  return browserPrefix && isRootRelativePath(logical) ? browserPrefix + logical : logical;
}

export function logicalPath(path: string) {
  if (!browserPrefix || !isRootRelativePath(path) || !path.startsWith(browserPrefix)) return path;
  const suffix = path.slice(browserPrefix.length);
  if (suffix.startsWith('/')) return suffix;
  if (!suffix || suffix.startsWith('?') || suffix.startsWith('#')) return '/' + suffix;
  return path;
}

// Keep the board surface mounted while its routed inspector opens or closes.
export function sameBoardRoute(a: string, b: string) {
  const pattern = /^\/boards\/([^/]+)(?:\/cards\/[^/]+)?\/?$/u;
  const board = pattern.exec(a)?.[1];
  return board !== undefined && board === pattern.exec(b)?.[1];
}

export function logicalRequestUrl(request: Request) {
  const url = new URL(request.url);
  url.pathname = logicalPath(url.pathname);
  return url;
}

export function browserFetch(path: string, init?: RequestInit) {
  return fetch(browserPath(path), init);
}

export function replaceBrowserLocation(path: string) {
  window.location.replace(browserPath(path));
}
