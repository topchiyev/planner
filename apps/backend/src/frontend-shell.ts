import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance, FastifyReply } from 'fastify';

const shellRoutes = [
  '/workspace',
  '/projects/:projectId',
  '/boards/:boardId',
  '/boards/:boardId/cards/:cardId',
];

export function registerFrontendShell(app: FastifyInstance, frontendRoot: string, native: boolean, browserAuth: boolean, browserPrefix = '') {
  app.register(async (frontend) => {
    // Vite emits relative chunk dependencies; the initial HTML must use an absolute asset URL
    // because it is also served for arbitrarily deep workspace links.
    const index = (await readFile(join(frontendRoot, 'index.html'), 'utf8'))
      .replace(/\b(src|href)="(?:\.)?\/assets\//gu, `$1="${browserPrefix}/assets/`)
      .replace('</head>', (browserAuth ? '<meta name="planner-browser-auth" content="required" />' : '')
        + (browserPrefix ? `<meta name="planner-browser-prefix" content="${browserPrefix}" />` : '') + '</head>');
    function sendShell(reply: FastifyReply) {
      return reply.header('Cache-Control', 'no-store').type('text/html; charset=utf-8').send(index);
    }
    await frontend.register(fastifyStatic, {
      root: join(frontendRoot, 'assets'),
      prefix: '/assets/',
      index: false,
      maxAge: '1y',
      immutable: true,
    });

    frontend.get('/', (_request, reply) => reply.redirect('/workspace'));
    if (native) {
      frontend.get('/recover', (request, reply) => {
        reply.header('Cache-Control', 'no-store').header('Referrer-Policy', 'no-referrer');
        if (browserAuth && request.plannerAccess?.kind === 'ready') return reply.redirect('/sign-in');
        return sendShell(reply);
      });
      if (browserAuth) {
        frontend.get('/sign-in', (_request, reply) => sendShell(reply));
        frontend.get('/enroll-mfa', (request, reply) => {
          if (request.plannerAccess?.kind !== 'enrollment' || request.plannerAccess.step !== 'mfa') return reply.callNotFound();
          reply.header('Referrer-Policy', 'no-referrer');
          return sendShell(reply);
        });
      } else frontend.get('/enroll-mfa', (_request, reply) => reply.header('Cache-Control', 'no-store').type('text/html').send(
        '<!doctype html><html lang="en"><meta charset="utf-8"><title>Multi-factor enrollment · Planner</title><h1>Multi-factor enrollment</h1></html>',
      ));
    }
    if (browserAuth) frontend.get('/account-recovery', (_request, reply) => {
      reply.header('Referrer-Policy', 'no-referrer');
      return sendShell(reply);
    });
    const accounts = browserAuth ? ['/inbox', '/settings', '/settings/security', '/admin/accounts'] : [];
    for (const route of [...shellRoutes, ...accounts].flatMap((path) => [path, `${path}/`])) {
      frontend.get<{ Params: Record<string, string> }>(route, (request, reply) => {
        if (Object.values(request.params).some((id) => id.length === 0)) {
          return reply.callNotFound();
        }
        return sendShell(reply);
      });
    }
  });
}
