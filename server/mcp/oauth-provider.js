const { createCipheriv, createDecipheriv, randomBytes, randomUUID } = require('node:crypto');

/* eslint-disable import/no-unresolved, import/extensions -- SDK export-map subpaths */
const {
  InvalidClientMetadataError,
  InvalidGrantError,
  InvalidRequestError,
  InvalidScopeError,
  InvalidTargetError,
} = require('@modelcontextprotocol/sdk/server/auth/errors.js');
/* eslint-enable import/no-unresolved, import/extensions */

const { createOAuthStore, hash } = require('./oauth-store');
const { sessionOptions } = require('../db/mongo');

const READ_SCOPE = 'workspace:read';
const WRITE_SCOPE = 'cards:write';
const SCOPES = [READ_SCOPE, WRITE_SCOPE];
const ACCESS_LIFETIME = 15 * 60;
const REFRESH_LIFETIME = 30 * 24 * 60 * 60;
const CONSENT_LIFETIME = 10 * 60;
const CODE_LIFETIME = 120;

const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const isToken = (token) => typeof token === 'string' && tokenPattern.test(token);

const createOAuthProvider = ({ db, resource, paths, baseUrl, secret, findUser }) => {
  const store = createOAuthStore(db);
  // Some hosted clients send the origin for an MCP server mounted at /mcp.
  // Treat it only as a request alias: codes and tokens still use the MCP resource.
  const rootResource = resource.pathname === '/mcp' ? `${resource.origin}/` : null;
  const key = Buffer.from(hash(`planner-mcp-client:${secret}`), 'hex');

  const validateRedirect = (value) => {
    const url = new URL(value);
    const loopback = ['127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.username || url.password || value.includes('#')) return false;
    return url.protocol === 'https:' || (loopback && url.protocol === 'http:');
  };

  const encrypt = (value) => {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const content = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return [iv, cipher.getAuthTag(), content].map((buffer) => buffer.toString('base64url'));
  };

  const decrypt = (parts) => {
    const [iv, tag, content] = parts.map((value) => Buffer.from(value, 'base64url'));
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(content), decipher.final()]).toString('utf8');
  };

  const clientsStore = {
    async getClient(id) {
      const entry = await store.clients.findOne({ _id: id });
      if (!entry || !entry.client.redirect_uris.every(validateRedirect)) return undefined;
      const { client, encryptedSecret } = entry;
      return encryptedSecret ? { ...client, client_secret: decrypt(encryptedSecret) } : client;
    },

    async registerClient(info) {
      if (
        !info.redirect_uris.length ||
        info.redirect_uris.length > 10 ||
        !info.redirect_uris.every(validateRedirect) ||
        !['none', 'client_secret_post'].includes(info.token_endpoint_auth_method)
      ) {
        throw new InvalidClientMetadataError(
          'Register an HTTPS or loopback callback URI without credentials or a fragment.',
        );
      }

      const { client_secret: clientSecret } = info;
      // Do not store arbitrary metadata such as logo URLs or outbound URI references.
      const client = {
        client_id: info.client_id,
        client_id_issued_at: info.client_id_issued_at,
        client_secret_expires_at: info.client_secret_expires_at,
        client_name: info.client_name?.slice(0, 100),
        redirect_uris: info.redirect_uris,
        token_endpoint_auth_method: info.token_endpoint_auth_method,
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
      };
      await store.clients.insertOne({
        _id: client.client_id,
        client,
        ...(clientSecret && { encryptedSecret: encrypt(clientSecret) }),
      });
      return clientSecret ? { ...client, client_secret: clientSecret } : client;
    },
  };

  const checkResource = (value) => {
    if (value && value.href !== resource.href && value.href !== rootResource) {
      throw new InvalidTargetError('This grant is only for the Planner MCP endpoint.');
    }
  };

  const getGrant = async (grantId, clientId) => {
    const grant = await store.grants.findOne(
      {
        _id: grantId,
        clientId,
        resource: resource.href,
        revokedAt: null,
      },
      sessionOptions(),
    );
    if (!grant) return null;
    const user = await findUser(grant.userId);
    if (!user || (user.passwordChangedAt && new Date(user.passwordChangedAt) > grant.grantedAt)) {
      return null;
    }
    return { ...grant, user };
  };

  const mintTokens = async (grantId, clientId, scopes) => {
    const entry = { grantId, clientId, scopes, resource: resource.href };
    const [accessToken, refreshToken] = await Promise.all([
      store.issue('access', entry, ACCESS_LIFETIME),
      store.issue('refresh', entry, REFRESH_LIFETIME),
    ]);
    return {
      access_token: accessToken,
      refresh_token: refreshToken,
      token_type: 'Bearer',
      expires_in: ACCESS_LIFETIME,
      scope: scopes.join(' '),
    };
  };

  const getCode = async (clientId, code) => {
    const entry = isToken(code) && (await store.read('code', code));
    if (!entry || entry.clientId !== clientId || !(await findUser(entry.userId))) {
      throw new InvalidGrantError('Invalid authorization code.');
    }
    return entry;
  };

  const provider = {
    clientsStore,

    async authorize(client, params, res) {
      checkResource(params.resource);
      const scopes = [...new Set(params.scopes.length ? params.scopes : [READ_SCOPE])];
      if (!scopes.includes(READ_SCOPE) || scopes.some((scope) => !SCOPES.includes(scope))) {
        throw new InvalidScopeError('Request workspace:read, with optional cards:write.');
      }
      if (!tokenPattern.test(params.codeChallenge) || (params.state?.length || 0) > 1024) {
        throw new InvalidRequestError('Invalid code challenge or state.');
      }

      const id = await store.issue(
        'consent',
        {
          clientId: client.client_id,
          redirectUri: params.redirectUri,
          codeChallenge: params.codeChallenge,
          state: params.state || null,
          scopes,
        },
        CONSENT_LIFETIME,
      );
      res.cookie('plannerMcpConsent', id, {
        httpOnly: true,
        secure: baseUrl.startsWith('https:'),
        sameSite: 'lax',
        path: paths.consent,
        maxAge: CONSENT_LIFETIME * 1000,
      });
      res.redirect(303, `${paths.consent}/${id}`);
    },

    async challengeForAuthorizationCode(client, code) {
      const entry = await getCode(client.client_id, code);
      return entry.codeChallenge;
    },

    async exchangeAuthorizationCode(client, code, _verifier, redirectUri, requestedResource) {
      checkResource(requestedResource);
      const entry = await getCode(client.client_id, code);
      if (entry.redirectUri !== redirectUri) {
        throw new InvalidGrantError('Redirect URI does not match the authorization request.');
      }
      if (!(await store.take('code', code, { clientId: client.client_id, redirectUri }))) {
        throw new InvalidGrantError('The authorization code has already been used.');
      }

      const grantId = randomUUID();
      await store.grants.insertOne({
        _id: grantId,
        clientId: client.client_id,
        userId: entry.userId,
        scopes: entry.scopes,
        resource: resource.href,
        displayName: client.client_name || new URL(redirectUri).host,
        grantedAt: new Date(),
        revokedAt: null,
      });
      return mintTokens(grantId, client.client_id, entry.scopes);
    },

    async exchangeRefreshToken(client, token, requestedScopes, requestedResource) {
      checkResource(requestedResource);
      const entry = isToken(token) && (await store.read('refresh', token));
      const clientId = client.client_id;
      if (!entry || entry.clientId !== clientId || !(await getGrant(entry.grantId, clientId))) {
        throw new InvalidGrantError('Invalid refresh token.');
      }

      const scopes = requestedScopes || entry.scopes;
      if (!scopes.includes(READ_SCOPE) || scopes.some((scope) => !entry.scopes.includes(scope))) {
        throw new InvalidScopeError('Refresh cannot expand scope.');
      }
      if (!(await store.take('refresh', token, { clientId }))) {
        throw new InvalidGrantError('Refresh token has already been used.');
      }
      return mintTokens(entry.grantId, clientId, scopes);
    },

    async revokeToken(client, { token }) {
      if (!isToken(token)) return;
      const entry = (await store.read('access', token)) || (await store.read('refresh', token));
      if (entry?.clientId !== client.client_id) return;
      await store.grants.updateOne(
        { _id: entry.grantId, clientId: entry.clientId },
        {
          $set: { revokedAt: new Date() },
        },
      );
    },
  };

  const completeConsent = async (id, userId, decision) => {
    const entry = await store.take('consent', id);
    if (!entry || !(await clientsStore.getClient(entry.clientId))) return null;

    const redirect = new URL(entry.redirectUri);
    if (entry.state !== null) redirect.searchParams.set('state', entry.state);
    if (decision === 'decline') {
      redirect.searchParams.set('error', 'access_denied');
    } else {
      const code = await store.issue(
        'code',
        {
          clientId: entry.clientId,
          userId,
          redirectUri: entry.redirectUri,
          codeChallenge: entry.codeChallenge,
          scopes: entry.scopes,
        },
        CODE_LIFETIME,
      );
      redirect.searchParams.set('code', code);
    }

    return redirect;
  };

  const verify = async (token) => {
    if (!isToken(token)) return null;
    const entry = await store.read('access', token);
    if (!entry || entry.resource !== resource.href || !entry.scopes.includes(READ_SCOPE))
      return null;
    const grant = await getGrant(entry.grantId, entry.clientId);
    if (!grant || entry.scopes.some((scope) => !grant.scopes.includes(scope))) return null;
    return { id: entry.grantId, clientId: entry.clientId, user: grant.user, scopes: entry.scopes };
  };

  return { provider, completeConsent, verify, store, getGrant };
};

module.exports = { createOAuthProvider, isToken, SCOPES, READ_SCOPE, WRITE_SCOPE };
