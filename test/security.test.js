import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import jwt from 'jsonwebtoken';
import User from '../src/modules/auth/models/User.js';
import {
  changePassword,
  forgotPassword,
  logout,
  refreshToken,
  register,
  resetPassword,
} from '../src/modules/auth/controllers/authController.js';
import { verifyToken } from '../src/common/middleware/authMiddleware.js';
import { isLabModeEnabled, validateJwtSecret } from '../src/config/security.js';
import { callHandler, queryChain } from './helpers.js';

const secret = 'security-test-jwt-secret-0123456789abcdef';
process.env.JWT_SECRET = secret;

const runVerifyToken = (authorization) =>
  new Promise((resolve) => {
    const req = { headers: authorization ? { authorization } : {} };
    const res = { status() { return this; }, json() { return this; } };
    const next = (err) => {
      if (err) {
        resolve({ status: err.statusCode || 500, message: err.message });
        return;
      }
      resolve({ status: 200, user: req.user });
    };
    verifyToken(req, res, next);
  });

test('registration ignores a client-supplied role and creates a patient', async () => {
  const originalFindOne = User.findOne;
  const originalCreate = User.create;
  const created = [];
  try {
    User.findOne = async () => null;
    User.create = async (data) => {
      created.push(data);
      return {
        _id: 'synthetic-user-1',
        email: data.email,
        role: data.role,
        tokenVersion: 0,
        save: async () => {},
      };
    };

    const result = await callHandler(register, {
      body: {
        firstName: 'Synthetic',
        lastName: 'Patient',
        email: 'synthetic.patient@example.test',
        password: 'Synthetic-Passw0rd!',
        role: 'admin',
        phone: '9000000001',
      },
    });

    assert.equal(result.status, 201);
    assert.equal(created[0].role, 'patient');
    assert.equal(result.body.data.user.role, 'patient');
    const decoded = jwt.verify(result.body.data.accessToken, secret);
    assert.equal(decoded.role, 'patient');
    assert.equal(decoded.type, 'access');
    assert.equal(decoded.tokenVersion, 0);
    const refresh = jwt.verify(result.body.data.refreshToken, secret);
    assert.equal(refresh.type, 'refresh');
    assert.equal(refresh.tokenVersion, 0);
  } finally {
    User.findOne = originalFindOne;
    User.create = originalCreate;
  }
});

test('forgot-password returns the same generic response for known and unknown emails without exposing a reset token', async () => {
  const originalFindOne = User.findOne;
  try {
    let savedUser;
    User.findOne = async ({ email }) =>
      email === 'known@example.test'
        ? (savedUser = {
            email,
            passwordResetToken: undefined,
            passwordResetExpires: undefined,
            save: async () => {},
          })
        : null;

    const known = await callHandler(forgotPassword, {
      body: { email: 'known@example.test' },
    });
    const unknown = await callHandler(forgotPassword, {
      body: { email: 'unknown@example.test' },
    });

    assert.equal(known.status, 200);
    assert.equal(unknown.status, 200);
    assert.deepEqual(known.body, unknown.body);
    assert.equal('resetToken' in known.body, false);
    assert.doesNotMatch(JSON.stringify(known.body), /resetToken/);
    assert.match(savedUser.passwordResetToken, /^[a-f0-9]{64}$/);
    assert.ok(savedUser.passwordResetExpires instanceof Date);
  } finally {
    User.findOne = originalFindOne;
  }
});

test('lab mode defaults off and is blocked in production unless explicitly allowed', async () => {
  assert.equal(isLabModeEnabled({}), false);
  assert.equal(isLabModeEnabled({ LAB_MODE: 'true' }), true);
  assert.equal(
    isLabModeEnabled({ LAB_MODE: 'true', NODE_ENV: 'production' }),
    false,
  );
  assert.equal(
    isLabModeEnabled({
      LAB_MODE: 'true',
      NODE_ENV: 'production',
      ALLOW_LAB_MODE: 'true',
    }),
    true,
  );
  assert.equal(isLabModeEnabled({ LAB_MODE: 'true', VERCEL: '1' }), false);

  const example = await readFile(new URL('../.env.example', import.meta.url), 'utf8');
  assert.match(example, /^LAB_MODE=false$/m);

  const previous = {
    NODE_ENV: process.env.NODE_ENV,
    LAB_MODE: process.env.LAB_MODE,
    ALLOW_LAB_MODE: process.env.ALLOW_LAB_MODE,
    VERCEL: process.env.VERCEL,
  };
  const restore = () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  const listen = (server) =>
    new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  let server;
  try {
    process.env.NODE_ENV = 'production';
    process.env.LAB_MODE = 'true';
    delete process.env.ALLOW_LAB_MODE;
    delete process.env.VERCEL;
    const { default: blockedApp } = await import('../src/app.js?lab-mode-blocked-test');
    server = createServer(blockedApp);
    const blockedOrigin = `http://127.0.0.1:${await listen(server)}`;
    const blocked = await fetch(`${blockedOrigin}/api/workspace`);
    assert.equal((await blocked.json()).data.labMode, false);
    await new Promise((resolve) => server.close(resolve));

    process.env.ALLOW_LAB_MODE = 'true';
    const { default: allowedApp } = await import('../src/app.js?lab-mode-allowed-test');
    server = createServer(allowedApp);
    const allowedOrigin = `http://127.0.0.1:${await listen(server)}`;
    const allowed = await fetch(`${allowedOrigin}/api/workspace`);
    assert.equal((await allowed.json()).data.labMode, true);
  } finally {
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
    restore();
  }
});

test('startup validation rejects missing, placeholder, and weak JWT secrets', async () => {
  assert.equal(validateJwtSecret(secret), secret);
  const previous = process.env.JWT_SECRET;
  try {
    delete process.env.JWT_SECRET;
    assert.throws(() => validateJwtSecret(), /JWT_SECRET/);
  } finally {
    process.env.JWT_SECRET = previous;
  }
  for (const weak of [
    '',
    'short-secret',
    'your_jwt_secret_here',
    'replace-with-a-real-secret-0123456789',
    'a'.repeat(40),
    'abcdefgh'.repeat(4),
    '12345678901234567890123456789012',
  ]) {
    assert.throws(() => validateJwtSecret(weak), /JWT_SECRET/);
  }

  try {
    process.env.JWT_SECRET = 'your_jwt_secret_here';
    await assert.rejects(
      import('../src/app.js?invalid-jwt-secret-test'),
      /JWT_SECRET/,
    );
  } finally {
    process.env.JWT_SECRET = previous;
  }
});

test('access and refresh tokens are separated and tokenVersion revokes outstanding access', async () => {
  const originalFindById = User.findById;
  try {
    const activeUser = {
      _id: 'user-1',
      email: 'synthetic@example.test',
      role: 'patient',
      isActive: true,
      tokenVersion: 1,
    };
    User.findById = () => queryChain(activeUser, {});

    const refreshAsAccess = jwt.sign(
      { id: 'user-1', type: 'refresh', tokenVersion: 1 },
      secret,
    );
    assert.equal(
      (await runVerifyToken(`Bearer ${refreshAsAccess}`)).status,
      401,
    );

    const accessAsRefresh = jwt.sign(
      { id: 'user-1', type: 'access', tokenVersion: 1 },
      secret,
    );
    const wrongRefresh = await callHandler(refreshToken, {
      body: { refreshToken: accessAsRefresh },
    });
    assert.equal(wrongRefresh.status, 401);

    const staleAccess = jwt.sign(
      { id: 'user-1', role: 'patient', type: 'access', tokenVersion: 0 },
      secret,
    );
    assert.equal((await runVerifyToken(`Bearer ${staleAccess}`)).status, 401);

    const legacyToken = jwt.sign({ id: 'user-1', role: 'patient' }, secret);
    assert.equal((await runVerifyToken(`Bearer ${legacyToken}`)).status, 401);

    const validAccess = jwt.sign(
      { id: 'user-1', role: 'admin', type: 'access', tokenVersion: 1 },
      secret,
    );
    const valid = await runVerifyToken(`Bearer ${validAccess}`);
    assert.equal(valid.status, 200);
    // Signed-in role claims are not trusted; the active database role is used.
    assert.equal(valid.user.role, 'patient');

    User.findById = () =>
      queryChain({ ...activeUser, isActive: false }, {});
    assert.equal((await runVerifyToken(`Bearer ${validAccess}`)).status, 401);
  } finally {
    User.findById = originalFindById;
  }
});

test('logout, password change, and password reset increment tokenVersion', async () => {
  const originalFindByIdAndUpdate = User.findByIdAndUpdate;
  const originalFindById = User.findById;
  const originalFindOne = User.findOne;
  try {
    let update;
    User.findByIdAndUpdate = async (id, payload) => {
      update = { id, payload };
      return {};
    };
    const loggedOut = await callHandler(logout, { user: { id: 'user-1' } });
    assert.equal(loggedOut.status, 200);
    assert.equal(update.payload.$inc.tokenVersion, 1);
    assert.equal(update.payload.refreshToken, null);

    let passwordUser;
    User.findById = () =>
      queryChain(
        (passwordUser = {
          tokenVersion: 4,
          comparePassword: async (candidate) => candidate === 'Current-Passw0rd!',
          save: async () => {
            passwordUser.saved = true;
          },
        }),
        {},
      );
    const changed = await callHandler(changePassword, {
      user: { id: 'user-1' },
      body: {
        currentPassword: 'Current-Passw0rd!',
        newPassword: 'New-Synthetic-Passw0rd!',
      },
    });
    assert.equal(changed.status, 200);
    assert.equal(passwordUser.tokenVersion, 5);
    assert.equal(passwordUser.refreshToken, null);
    assert.equal(passwordUser.password, 'New-Synthetic-Passw0rd!');
    assert.equal(passwordUser.saved, true);

    let resetUser;
    User.findOne = async () =>
      (resetUser = {
        tokenVersion: 2,
        refreshToken: 'stored-refresh-token',
        passwordResetToken: 'hashed',
        passwordResetExpires: new Date(),
        save: async () => {
          resetUser.saved = true;
        },
      });
    const reset = await callHandler(resetPassword, {
      body: {
        token: 'synthetic-reset-token',
        newPassword: 'Reset-Synthetic-Passw0rd!',
      },
    });
    assert.equal(reset.status, 200);
    assert.equal(resetUser.tokenVersion, 3);
    assert.equal(resetUser.refreshToken, null);
    assert.equal(resetUser.password, 'Reset-Synthetic-Passw0rd!');
    assert.equal(resetUser.passwordResetToken, undefined);
    assert.equal(resetUser.passwordResetExpires, undefined);
    assert.equal(resetUser.saved, true);
  } finally {
    User.findByIdAndUpdate = originalFindByIdAndUpdate;
    User.findById = originalFindById;
    User.findOne = originalFindOne;
  }
});
