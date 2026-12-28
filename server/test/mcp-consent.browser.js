// Opt-in: use the client's Playwright installation with the server test lifecycle.
const assert = require('node:assert/strict');
const { createHash, randomBytes } = require('node:crypto');
const { createRequire } = require('node:module');
const { resolve } = require('node:path');
const bcrypt = require('bcrypt');

const clientRequire = createRequire(resolve(__dirname, '../../client/package.json'));
const { chromium, firefox, webkit } = clientRequire('playwright');

const hosted = "https://connector.example.test/oauth/team's-return?from=planner&mode=web";
const local = 'http://127.0.0.1:8123/callback';
const state = 'test & return + / ✓';

// A protocol client following Location itself cannot exercise browser form-action enforcement.
describe('Planner MCP browser consent', function suite() {
  this.timeout(45000);
  const email = 'consent-browser@example.test';
  const password = randomBytes(24).toString('hex');
  let origin;
  let clientId;

  before(async () => {
    origin = sails.config.custom.baseUrl;
    await User.qm.createOne({
      email,
      name: 'Browser fixture',
      role: User.Roles.ADMIN,
      password: await bcrypt.hash(password, 4),
    });
    const registered = await fetch(`${origin}/mcp/oauth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        redirect_uris: [hosted, local],
        token_endpoint_auth_method: 'none',
      }),
    });
    assert.equal(registered.status, 201);
    clientId = (await registered.json()).client_id;
  });

  [chromium, firefox, webkit].forEach((engine) => {
    it(`${engine.name()} delivers approval and decline to the selected client`, async () => {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage();
        page.setDefaultTimeout(12000);
        const login = await page.request.post(`${origin}/api/access-tokens`, {
          data: { emailOrUsername: email, password, withHttpOnlyToken: true },
        });
        assert.equal(login.status(), 200);
        await page.context().addCookies([
          {
            name: 'accessToken',
            value: (await login.json()).item,
            url: origin,
            sameSite: 'Strict',
          },
        ]);

        // Intercept the callback in the browser. Never contact an external service or local client.
        const callbacks = [];
        await page.route('**/*', async (route) => {
          const request = route.request();
          const url = new URL(request.url());
          if (url.origin === origin) {
            // Browsers can follow a 303 without a second interception. Never forward a
            // regression to a real listener on the synthetic callback port.
            if (request.method() === 'POST' && url.pathname.startsWith('/mcp/oauth/consent/')) {
              const response = await route.fetch({ maxRedirects: 0 });
              if (response.status() !== 200) return route.fulfill({ status: 502 });
              return route.fulfill({ response });
            }
            return route.continue();
          }
          callbacks.push({ url, method: request.method(), referrer: request.headers().referer });
          return route.fulfill({ contentType: 'text/plain', body: 'Callback received' });
        });

        const decide = async (redirectUri, allow) => {
          const verifier = randomBytes(32).toString('base64url');
          const target = {
            client_id: clientId,
            redirect_uri: redirectUri,
            resource: `${origin}/mcp`,
          };
          const params = new URLSearchParams({
            ...target,
            response_type: 'code',
            code_challenge_method: 'S256',
            code_challenge: createHash('sha256').update(verifier).digest('base64url'),
            state,
          });
          const consent = await page.goto(`${origin}/mcp/oauth/authorize?${params}`);
          assert.equal(consent.status(), 200);
          // A cross-site return can withhold the Strict session cookies until this same-site click.
          if ((await page.locator('h1').textContent()) === 'Sign in to Planner') {
            await page.getByRole('link', { name: 'Continue after signing in' }).click();
          }
          await page.getByRole('heading', { name: 'Connect Planner to an MCP client' }).waitFor();
          const count = callbacks.length;
          await page.getByRole('button', { name: allow ? 'Allow' : 'Decline' }).click();
          await page.getByText('Callback received').waitFor();
          assert.equal(callbacks.length, count + 1);
          const { method, url, referrer } = callbacks[count];
          assert.equal(method, 'GET');
          assert.equal(referrer, undefined);
          const expected = new URL(redirectUri);
          assert.equal(url.origin, expected.origin);
          assert.equal(url.pathname, expected.pathname);
          expected.searchParams.forEach((value, key) =>
            assert.equal(url.searchParams.get(key), value),
          );
          assert.equal(url.searchParams.get('state'), state);
          assert.equal(url.searchParams.get('error'), allow ? null : 'access_denied');
          assert.equal(url.searchParams.has('code'), allow);
          if (allow) {
            const token = await page.request.post(`${origin}/mcp/oauth/token`, {
              form: {
                ...target,
                grant_type: 'authorization_code',
                code: url.searchParams.get('code'),
                code_verifier: verifier,
              },
            });
            assert.equal(token.status(), 200);
            assert.ok((await token.json()).access_token);
          }
        };

        await decide(hosted, true);
        await decide(hosted, false);
        await decide(local, true);
        await decide(local, false);
      } finally {
        await browser.close();
      }
    });
  });
});
