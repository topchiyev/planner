const { randomUUID } = require('crypto');

const dotenv = require('dotenv');
const sails = require('sails');
const rc = require('sails/accessible/rc');

process.env.NODE_ENV = 'test';
let testDatastore;

before(async function setup() {
  this.timeout(45000);
  const uri = process.env.MONGODB_TEST_URI;
  if (!uri || !/^mongodb(?:\+srv)?:\/\/[^/]+\/[^/?]+/.test(uri)) {
    throw new Error('Set MONGODB_TEST_URI to a MongoDB replica set URI with a database name.');
  }

  // Never run suites against the application database, even if server/.env
  // points at it. Each test run owns and drops a unique database.
  const testDb = `planner_test_${randomUUID().replaceAll('-', '')}`;
  process.env.MONGODB_URI = uri.replace(
    /^(mongodb(?:\+srv)?:\/\/[^/]+\/)[^/?]+/,
    (_match, prefix) => `${prefix}${testDb}`,
  );
  process.env.BASE_URL = 'http://localhost:1337';
  process.env.SECRET_KEY = randomUUID();
  process.env.TERMS_PATH = '';
  dotenv.config({ quiet: true });
  await new Promise((resolve, reject) => {
    sails.lift({ ...rc('sails'), port: 0 }, (error) => {
      if (error) reject(error);
      else resolve();
    });
  });
  testDatastore = sails.getDatastore().manager.db;
});

after(async function teardown() {
  this.timeout(30000);
  try {
    if (testDatastore?.databaseName.startsWith('planner_test_')) await testDatastore.dropDatabase();
  } finally {
    await new Promise((resolve) => {
      sails.lower(resolve);
    });
  }
});
