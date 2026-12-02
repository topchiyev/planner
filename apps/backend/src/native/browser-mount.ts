import type { FastifyInstance } from 'fastify';
import { sessionCookieName } from '../application/auth/credentials.js';
import { trustedDeviceCookieName } from '../application/auth/mfa-cookie.js';

const browserCookies = new Set([sessionCookieName, trustedDeviceCookieName]);

export function plannerBrowserPrefix(value: string | undefined) {
  if (value === undefined || value === '') return '';
  if (value !== '/planner') throw new Error('Invalid Planner browser mount.');
  return value;
}

/** The trusted HTTPS proxy strips the mount. Internal routes and browser Origin stay unchanged. */
export function registerBrowserMount(app: FastifyInstance, prefix: string) {
  if (!plannerBrowserPrefix(prefix)) return;
  app.addHook('onRequest', async (request) => {
    // Forward only Planner's __Host- cookies to its browser handlers. Preserve duplicates so
    // the existing readers still reject ambiguous credentials. Cookie Path is not isolation.
    const cookies = request.plannerConnection?.clientAddress ? (request.headers.cookie ?? '').split(';') : [];
    request.raw.headers.cookie = cookies.map((entry) => entry.trim()).filter((entry) => {
      const equals = entry.indexOf('=');
      return equals > 0 && browserCookies.has(entry.slice(0, equals));
    }).join('; ');
  });
  app.addHook('onSend', async (_request, reply, payload) => {
    const location = reply.getHeader('location');
    if (typeof location === 'string' && /^\/(?![\\/])/u.test(location)) reply.header('location', prefix + location);
    return payload;
  });
}
