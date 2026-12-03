const assert = require('node:assert/strict');

const bcrypt = require('bcrypt');
const { authenticator } = require('otplib');
const request = require('supertest');

const { AccessTokenSteps } = require('../../../../constants');

describe('Login without configured terms', () => {
  const password = 'terms-test-password';
  let wasInitialized;
  let hash;
  const createUser = (values) =>
    User.qm.createOne({ name: 'Test user', password: hash, ...values });
  const login = (user) =>
    request(sails.hooks.http.app)
      .post('/api/access-tokens')
      .send({ emailOrUsername: user.email, password });

  before(async () => {
    hash = await bcrypt.hash(password, 4);
    ({ isInitialized: wasInitialized } = await InternalConfig.qm.getOneMain());
    await InternalConfig.qm.updateOneMain({ isInitialized: false });
  });

  after(async () => {
    await InternalConfig.qm.updateOneMain({ isInitialized: wasInitialized });
  });

  it('advertises no terms and returns 404 for the terms endpoint', async () => {
    const bootstrap = await request(sails.hooks.http.app).get('/api/bootstrap').expect(200);
    assert.deepEqual(bootstrap.body.item.termsLanguages, []);
    await request(sails.hooks.http.app).get('/api/terms').expect(404);
  });

  it('requires an administrator to initialize the instance, without terms acceptance', async () => {
    const member = await createUser({ email: 'member@no-terms.test', role: User.Roles.BOARD_USER });
    await login(member).expect(403);
    assert.equal((await InternalConfig.qm.getOneMain()).isInitialized, false);

    const admin = await createUser({ email: 'admin@no-terms.test', role: User.Roles.ADMIN });
    const adminLogin = await login(admin).expect(200);
    assert.equal(typeof adminLogin.body.item, 'string');
    assert.equal((await InternalConfig.qm.getOneMain()).isInitialized, true);
    await login(member).expect(200);
  });

  it('still requires TOTP for an enrolled account', async () => {
    const secret = authenticator.generateSecret();
    const user = await createUser({
      email: 'totp@no-terms.test',
      role: User.Roles.ADMIN,
      isTotpEnabled: true,
      totpSecret: secret,
    });

    const response = await login(user).expect(403);
    assert.equal(response.body.step, AccessTokenSteps.VERIFY_TOTP);

    await request(sails.hooks.http.app)
      .post('/api/access-tokens/verify-totp')
      .send({ pendingToken: response.body.pendingToken, code: authenticator.generate(secret) })
      .expect(200);
  });
});
