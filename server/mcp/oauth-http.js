const escapeHtml = require('escape-html');

/* eslint-disable import/no-unresolved, import/extensions -- SDK export-map subpaths */
const { createMcpExpressApp } = require('@modelcontextprotocol/sdk/server/express.js');
const {
  authorizationHandler,
} = require('@modelcontextprotocol/sdk/server/auth/handlers/authorize.js');
const { tokenHandler } = require('@modelcontextprotocol/sdk/server/auth/handlers/token.js');
const {
  clientRegistrationHandler,
} = require('@modelcontextprotocol/sdk/server/auth/handlers/register.js');
const { revocationHandler } = require('@modelcontextprotocol/sdk/server/auth/handlers/revoke.js');
/* eslint-enable import/no-unresolved, import/extensions */

const { createOAuthProvider, isToken, SCOPES, READ_SCOPE } = require('./oauth-provider');
const { createDeleteApproval } = require('./delete-approval');

const renderPage = (res, stylesheet, title, body, themeMode, redirect) =>
  res
    .set(
      'Content-Security-Policy',
      `default-src 'none'; style-src ${stylesheet}; font-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`,
    )
    // Keep the Origin header on same-origin form POSTs without sending referrers off-site.
    .set('Referrer-Policy', redirect ? 'no-referrer' : 'same-origin')
    .type('html')
    .send(
      `<!doctype html><html lang="en" data-theme="${['light', 'dark'].includes(themeMode) ? themeMode : 'system'}"><meta charset="utf-8">${redirect ? `<meta http-equiv="refresh" content="0;url=&quot;${escapeHtml(redirect)}&quot;">` : ''}<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="${escapeHtml(stylesheet)}"><title>${title}</title><main><h1>${title}</h1>${body}</main></html>`,
    );

const createOAuth = ({ baseUrl: configuredUrl, db, findUser, resolveSession, secret }) => {
  const baseUrl = configuredUrl.replace(/\/+$/, '');
  const issuer = new URL(baseUrl);
  const basePath = issuer.pathname.replace(/\/$/, '');
  const resource = new URL(`${baseUrl}/mcp`);
  const page = (res, title, body, mode, redirect) =>
    renderPage(res, `${baseUrl}/account-page.css`, title, body, mode, redirect);
  const prefix = '/mcp/oauth';
  const paths = { consent: `${basePath}${prefix}/consent` };
  const rootResourceMetadata = '/.well-known/oauth-protected-resource';
  const resourceMetadata = `${rootResourceMetadata}${resource.pathname}`;
  const resourceMetadataPaths = basePath
    ? [resourceMetadata]
    : [resourceMetadata, rootResourceMetadata];
  const issuerMetadata = `/.well-known/oauth-authorization-server${basePath}`;

  const { provider, completeConsent, verify, store, getGrant } = createOAuthProvider({
    baseUrl,
    resource,
    paths,
    db,
    findUser,
    secret,
  });
  const deleteApproval = createDeleteApproval({ store, getGrant, baseUrl });
  const app = createMcpExpressApp({ allowedHosts: [issuer.hostname] });
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.get(resourceMetadataPaths, (_req, res) =>
    res.json({
      resource: resource.href,
      authorization_servers: [baseUrl],
      scopes_supported: SCOPES,
      bearer_methods_supported: ['header'],
    }),
  );
  app.get(issuerMetadata, (_req, res) =>
    res.json({
      issuer: baseUrl,
      authorization_endpoint: `${baseUrl}${prefix}/authorize`,
      token_endpoint: `${baseUrl}${prefix}/token`,
      registration_endpoint: `${baseUrl}${prefix}/register`,
      revocation_endpoint: `${baseUrl}${prefix}/revoke`,
      scopes_supported: SCOPES,
      response_types_supported: ['code'],
      code_challenge_methods_supported: ['S256'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
    }),
  );
  app.use(`${prefix}/authorize`, authorizationHandler({ provider }));
  app.use(`${prefix}/token`, tokenHandler({ provider }));
  app.use(`${prefix}/register`, clientRegistrationHandler({ clientsStore: provider.clientsStore }));
  app.use(`${prefix}/revoke`, revocationHandler({ provider }));

  const getUser = async (req) => {
    const { accessToken, httpOnlyToken } = req.cookies || {};
    if (!accessToken) return null;
    return (await resolveSession(accessToken, httpOnlyToken || null))?.user || null;
  };

  const loadConsent = async (req) => {
    const { id } = req.params;
    if (!isToken(id) || id !== req.cookies?.plannerMcpConsent) return null;
    return store.read('consent', id);
  };

  const unavailableConsent = (res) =>
    page(
      res.status(404),
      'Connection request unavailable',
      '<p>Return to your MCP client and start a new connection to Planner.</p>',
    );

  app.get(`${prefix}/consent/:id`, async (req, res) => {
    const interaction = await loadConsent(req);
    if (!interaction) return unavailableConsent(res);
    const consentUrl = `${paths.consent}/${req.params.id}`;
    const user = await getUser(req);
    if (!user) {
      return page(
        res,
        'Sign in to Planner',
        `<p><a href="${escapeHtml(`${baseUrl}/login`)}" target="_blank" rel="noopener">Sign in to Planner</a> in a new tab, then return here.</p><p><a href="${escapeHtml(consentUrl)}">Continue after signing in</a></p>`,
      );
    }

    const client = await provider.clientsStore.getClient(interaction.clientId);
    if (!client) return unavailableConsent(res);
    const label = escapeHtml(client.client_name || new URL(interaction.redirectUri).host);
    const destination = escapeHtml(new URL(interaction.redirectUri).origin);
    return page(
      res,
      'Connect Planner to an MCP client',
      `<p><strong>${label}</strong> (${destination}) requests access as ${escapeHtml(user.name)}.</p><ul><li>Read workspace data, including visible attachment files, and send results to the client.</li><li>Create, edit and trash cards, upload files, and remove attachments, comments, checklists and tasks wherever your Planner permissions allow.</li><li>Read and manage shared Discoveries, including members, answers as you, files and exports, within your permissions. Private answer drafts and permanent Discovery deletion are excluded.</li><li>Only permanent card deletion requires your further approval in Planner.</li></ul><form method="post"><button formaction="${escapeHtml(consentUrl)}/approve">Allow</button> <button formaction="${escapeHtml(consentUrl)}/decline">Decline</button></form>`,
      user.themeMode,
    );
  });

  app.post(`${prefix}/consent/:id/:decision`, async (req, res) => {
    if (req.headers.origin !== issuer.origin) return res.sendStatus(403);
    const interaction = await loadConsent(req);
    if (!interaction || !['approve', 'decline'].includes(req.params.decision))
      return unavailableConsent(res);
    const user = await getUser(req);
    if (!user) return res.sendStatus(401);

    const redirect = await completeConsent(req.params.id, user.id, req.params.decision);
    if (!redirect) return unavailableConsent(res);
    res.clearCookie('plannerMcpConsent', { path: paths.consent });
    // End the form submission locally: form-action 'self' can block a cross-origin 303.
    if (req.accepts().some((type) => type.toLowerCase() === 'text/html')) {
      return page(
        res,
        'Returning to your MCP client',
        `<p>If you are not redirected, <a href="${escapeHtml(redirect.href)}">continue to your MCP client</a>.</p>`,
        user.themeMode,
        redirect.href,
      );
    }
    return res.redirect(303, redirect.href);
  });

  const approvalPath = `${basePath}${prefix}/card-deletion`;
  app.get(`${prefix}/card-deletion/:token`, async (req, res) => {
    const { token } = req.params;
    if (!isToken(token)) return res.sendStatus(404);
    const url = `${approvalPath}/${token}`;
    const user = await getUser(req);
    if (!user) {
      return page(
        res,
        'Sign in to Planner',
        `<p><a href="${escapeHtml(`${baseUrl}/login`)}" target="_blank" rel="noopener">Sign in to Planner</a> in a new tab, then return here.</p><p><a href="${escapeHtml(url)}">Continue after signing in</a></p>`,
      );
    }
    const card = await deleteApproval.show(token, user.id);
    if (!card) return res.sendStatus(404);
    return page(
      res,
      'Permanently delete card',
      `<p>Delete <strong>${escapeHtml(card.name)}</strong> (card ${escapeHtml(card.id)}) from Trash? This cannot be undone.</p><form method="post"><button formaction="${escapeHtml(url)}/cancel">Cancel</button> <button formaction="${escapeHtml(url)}/approve">Permanently delete card</button></form>`,
      user.themeMode,
    );
  });
  app.post(`${prefix}/card-deletion/:token/:decision`, async (req, res) => {
    if (req.headers.origin !== issuer.origin) return res.sendStatus(403);
    const { token, decision } = req.params;
    if (!['approve', 'cancel'].includes(decision)) return res.sendStatus(404);
    const user = await getUser(req);
    if (!user) return res.sendStatus(401);
    const result = await deleteApproval.decide(token, user.id, decision);
    if (!result) return res.sendStatus(404);
    return page(
      res,
      result === 'deleted' ? 'Card permanently deleted' : 'Deletion cancelled',
      '',
      user.themeMode,
    );
  });

  const connectionsPath = `${basePath}${prefix}/connections`;
  app.get(`${prefix}/connections`, async (req, res) => {
    const user = await getUser(req);
    if (!user) return res.sendStatus(401);
    const grants = await store.grants
      .find({ userId: user.id, revokedAt: null })
      .sort({ grantedAt: -1 })
      .limit(100)
      .toArray();
    const links = grants.map(
      (grant) =>
        `<li>${escapeHtml(grant.displayName)} <form method="post" action="${escapeHtml(`${connectionsPath}/${grant._id}/disconnect`)}"><button>Disconnect</button></form></li>`,
    );
    return page(
      res,
      'Planner MCP connections',
      links.length
        ? `<p>Each client can read workspace data, manage cards and shared Discoveries, and transfer files within your current Planner permissions. Only permanent card deletion requires your further approval in Planner.</p><ul>${links.join('')}</ul>`
        : '<p>No active connections.</p>',
      user.themeMode,
    );
  });
  app.post(`${prefix}/connections/:id/disconnect`, async (req, res) => {
    if (req.headers.origin !== issuer.origin) return res.sendStatus(403);
    const user = await getUser(req);
    if (!user) return res.sendStatus(401);
    await store.grants.updateOne(
      { _id: req.params.id, userId: user.id, revokedAt: null },
      {
        $set: { revokedAt: new Date() },
      },
    );
    return res.redirect(303, connectionsPath);
  });

  // Express recognizes error handlers by their four-argument signature.
  // eslint-disable-next-line no-unused-vars
  app.use((_error, _req, res, _next) => {
    if (res.headersSent) res.end();
    else res.status(500).end();
  });

  const middleware = (req, res, next) => {
    const pathname = req.path;
    const path =
      basePath && pathname.startsWith(`${basePath}/`) ? pathname.slice(basePath.length) : pathname;
    const isMetadata = pathname === issuerMetadata || resourceMetadataPaths.includes(pathname);
    if (!isMetadata && !path.startsWith(`${prefix}/`)) {
      return next();
    }
    if (req.headers.host !== issuer.host || (issuer.protocol === 'https:' && !req.secure)) {
      return res.status(403).end();
    }
    if (path !== pathname && !isMetadata) {
      req.url = req.url.slice(basePath.length);
    }
    return app(req, res);
  };

  const authorize = async (req) => {
    const match = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(req.headers.authorization || '');
    return match ? verify(match[1]) : null;
  };

  return {
    initialize: () => store.initialize(),
    deleteTool: deleteApproval.tool,
    middleware,
    authorize,
    async getGrant(id, clientId, { discoveryUserId } = {}) {
      const grant = await getGrant(id, clientId);
      if (!grant || discoveryUserId === undefined) return grant;
      return (await store.lockDiscoveryGrant(grant, discoveryUserId)) ? grant : null;
    },
    challenge: `Bearer resource_metadata="${issuer.origin}${resourceMetadata}", scope="${READ_SCOPE}"`,
  };
};

module.exports = { createOAuth };
