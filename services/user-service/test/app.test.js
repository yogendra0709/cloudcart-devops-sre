const bcrypt = require('bcrypt');
const request = require('supertest');
const { createApp } = require('../src/app');

const jwtSecret = 'cloudcart-test-signing-key-at-least-32-characters';
const userId = '651000000000000000000001';
const registered = { name: 'Sample Shopper', email: 'shopper@example.test', password: 'StrongExample!123' };
let app;
let userModel;
let users;
let checkReady;

beforeEach(() => {
  users = new Map();
  userModel = {
    create: jest.fn(async (document) => {
      if (users.has(document.email)) throw Object.assign(new Error('Duplicate'), { code: 11000 });
      const user = { ...document, _id: userId };
      users.set(user.email, user);
      return user;
    }),
    findOne: jest.fn(({ email }) => ({ select: async () => users.get(email) ?? null })),
    findById: jest.fn(async (id) => [...users.values()].find((user) => user._id === id)),
  };
  checkReady = jest.fn().mockResolvedValue(true);
  ({ app } = createApp({ jwtSecret, userModel, checkReady, logLevel: 'silent' }));
});

test('registers a customer, logs in, and retrieves the same profile with a JWT', async () => {
  const signup = await request(app).post('/api/users/register').send({
    ...registered, email: ' SHOPPER@EXAMPLE.TEST ', role: 'admin',
  }).expect(201).expect('Cache-Control', 'no-store');
  const user = { id: userId, name: registered.name, email: registered.email, role: 'customer' };
  expect(signup.body).toEqual({ user, token: expect.any(String) });
  const stored = users.get(registered.email);
  expect(stored).not.toHaveProperty('password');
  expect(await bcrypt.compare(registered.password, stored.passwordHash)).toBe(true);

  const login = await request(app).post('/api/users/login').send({
    email: registered.email, password: registered.password,
  }).expect(200);
  expect(login.body).toEqual({ user, token: expect.any(String) });
  await request(app).get('/api/users/me')
    .set('Authorization', `Bearer ${login.body.token}`)
    .expect(200, { user });

  const wrongPassword = await request(app).post('/api/users/login').send({
    email: registered.email, password: 'DifferentPassword!',
  }).expect(401);
  expect(wrongPassword.body.error.code).toBe('INVALID_CREDENTIALS');
});

test('rejects profiles without a JWT and gives a generic response for unknown accounts', async () => {
  await request(app).get('/api/users/me').expect(401);
  const login = await request(app).post('/api/users/login').send({
    email: 'missing@example.test', password: registered.password,
  }).expect(401);
  expect(login.body.error.code).toBe('INVALID_CREDENTIALS');
});

test('rejects invalid and duplicate registrations', async () => {
  const invalid = await request(app).post('/api/users/register')
    .send({ ...registered, password: '🧪'.repeat(19) }).expect(400);
  expect(invalid.body.error.code).toBe('INVALID_INPUT');
  expect(userModel.create).not.toHaveBeenCalled();

  users.set(registered.email, { email: registered.email });
  const duplicate = await request(app).post('/api/users/register').send(registered).expect(409);
  expect(duplicate.body.error.code).toBe('EMAIL_IN_USE');
});

test('keeps liveness up when MongoDB readiness fails and exposes metrics', async () => {
  await request(app).get('/ready').expect(200);
  checkReady.mockResolvedValue(false);
  await request(app).get('/ready').expect(503);
  await request(app).get('/health').expect(200);
  const metrics = await request(app).get('/metrics').expect(200);
  expect(metrics.text).toContain('http_requests_total');
  expect(metrics.text).toContain('http_request_duration_seconds');
  expect(metrics.text).toContain('http_errors_total');
});
