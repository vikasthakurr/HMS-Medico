import assert from 'node:assert/strict';
import { test } from 'node:test';
import jwt from 'jsonwebtoken';
import User from '../src/modules/auth/models/User.js';
import { register } from '../src/modules/auth/controllers/authController.js';
import { callHandler } from './helpers.js';

const secret = 'security-test-jwt-secret-0123456789abcdef';
process.env.JWT_SECRET = secret;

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
  } finally {
    User.findOne = originalFindOne;
    User.create = originalCreate;
  }
});
