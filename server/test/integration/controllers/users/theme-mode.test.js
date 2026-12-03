const assert = require('node:assert/strict');

const bcrypt = require('bcrypt');
const request = require('supertest');

describe('Account appearance', () => {
  let api;
  let owner;
  let other;
  let token;

  before(async () => {
    api = request(sails.hooks.http.app);
    const values = {
      name: 'Theme test',
      password: await bcrypt.hash('theme-test-password', 4),
      role: User.Roles.ADMIN,
    };
    owner = await User.qm.createOne({ ...values, email: 'theme-owner@example.test' });
    other = await User.qm.createOne({ ...values, email: 'theme-other@example.test' });
    ({ token } = sails.helpers.utils.createJwtToken(owner.id, new Date(), 3600));
    await Session.qm.createOne({
      accessToken: token,
      userId: owner.id,
      remoteAddress: '127.0.0.1',
    });
  });

  after(async () => {
    await Session.destroy({ userId: owner.id });
    await User.destroy({ id: [owner.id, other.id] });
  });

  const setMode = (id, themeMode) =>
    api.patch(`/api/users/${id}`).set('Authorization', `Bearer ${token}`).send({ themeMode });

  it('defaults to system, stores only valid values and restricts changes to the owner', async () => {
    assert.equal(owner.themeMode, 'system');
    await setMode(owner.id, 'purple').expect(400);
    await setMode(other.id, 'dark').expect(403);
    const checkStored = async (mode) => {
      const result = await setMode(owner.id, mode).expect(200);
      assert.equal(result.body.item.themeMode, mode);
      assert.equal((await User.qm.getOneById(owner.id)).themeMode, mode);
    };
    await checkStored('dark');
    await checkStored('light');
    await checkStored('system');
    const result = await api
      .get(`/api/users/${other.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    assert.equal(Object.hasOwn(result.body.item, 'themeMode'), false);
  });

  it('applies the account appearance to script-free MCP pages', async () => {
    await setMode(owner.id, 'dark').expect(200);
    const result = await api
      .get('/mcp/oauth/connections')
      .set('Host', new URL(sails.config.custom.baseUrl).host)
      .set('Cookie', `accessToken=${token}`)
      .expect(200);
    assert.match(result.text, /data-theme="dark"/);
    assert.match(result.text, /account-page\.css"/);
    assert.match(result.headers['content-security-policy'], /default-src 'none'/);
  });
});
