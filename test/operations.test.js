import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import errorHandler from '../src/common/middleware/errorHandler.js';
import { resetDemoData } from '../src/seed/demoData.js';
import Patient from '../src/modules/patients/models/Patient.js';
import Doctor from '../src/modules/doctors/models/Doctor.js';
import Appointment from '../src/modules/appointments/models/Appointment.js';
import MedicalRecord from '../src/modules/emr/models/MedicalRecord.js';
import LabTest from '../src/modules/lab/models/LabTest.js';
import LabOrder from '../src/modules/lab/models/LabOrder.js';
import Drug from '../src/modules/pharmacy/models/Drug.js';
import Dispense from '../src/modules/pharmacy/models/Dispense.js';
import Invoice from '../src/modules/billing/models/Invoice.js';
import Notification from '../src/modules/notifications/models/Notification.js';
import User from '../src/modules/auth/models/User.js';
import { queryChain } from './helpers.js';

test('API errors identify the request and provide field paths; readiness reflects database state', async () => {
  process.env.LAB_MODE = 'false';
  process.env.JWT_SECRET = 'operations-test-only-0123456789abcdef';
  delete process.env.LAZY_DB; delete process.env.VERCEL;
  const originalFindUserById = User.findById;
  User.findById = (id) =>
    queryChain(
      id === 'test'
        ? { _id: id, email: 'test@example.com', role: 'admin', isActive: true, tokenVersion: 0 }
        : null,
      {},
    );
  const { default: app } = await import('../src/app.js');
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const ready = await fetch(`${origin}/ready`);
    assert.equal(ready.status, 503);
    assert.equal((await ready.json()).database, 'disconnected');
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ id: 'test', role: 'admin', type: 'access', tokenVersion: 0 }, process.env.JWT_SECRET)}` };
    const invalid = await fetch(`${origin}/api/patients`, { method: 'POST', headers, body: '{}' });
    const error = await invalid.json();
    assert.equal(invalid.status, 400);
    assert.equal(error.requestId, invalid.headers.get('x-request-id'));
    assert.ok(error.fields.some(field => field.path[0] === 'firstName'));
    const malformed = await fetch(`${origin}/api/patients`, { method: 'POST', headers, body: '{' });
    assert.equal(malformed.status, 400);
    assert.equal((await malformed.json()).message, 'Request body must contain valid JSON.');
    const missing = await fetch(`${origin}/missing`);
    assert.notEqual(missing.headers.get('x-request-id'), invalid.headers.get('x-request-id'));
  } finally {
    User.findById = originalFindUserById;
    await new Promise(resolve => server.close(resolve));
  }
});

test('unexpected errors do not expose internal connection details', () => {
  const original = console.error; console.error = () => {};
  let status, body;
  try {
    errorHandler(new Error('mongodb://private-database'), { requestId: 'request-123' }, { status(value) { status = value; return this; }, json(value) { body = value; } }, () => {});
    assert.equal(status, 500); assert.equal(body.requestId, 'request-123');
    assert.doesNotMatch(body.message, /private-database/);
    const invalid = new mongoose.Error.CastError('ObjectId', 'wrong-id', '_id');
    errorHandler(invalid, {}, { status(value) { status = value; return this; }, json(value) { body = value; } }, () => {});
    assert.equal(status, 400);
  } finally { console.error = original; }
});

test('demo reset replaces only fixed fixture IDs and restores removed baseline fields', async () => {
  const models = [Patient, Doctor, Appointment, MedicalRecord, LabTest, LabOrder, Drug, Dispense, Invoice, Notification];
  const originals = models.map(model => model.bulkWrite);
  const writes = [];
  try {
    for (const model of models) model.bulkWrite = async operations => { writes.push(operations); return {}; };
    const counts = await resetDemoData();
    assert.equal(writes.length, 10); assert.equal(counts.patients, 8);
    for (const operations of writes) for (const { replaceOne } of operations) {
      assert.deepEqual(Object.keys(replaceOne.filter), ['_id']);
      assert.match(replaceOne.filter._id, /^5eed/);
      assert.equal(replaceOne.filter._id, replaceOne.replacement._id);
      assert.equal(replaceOne.upsert, true);
    }
    const patient = writes[0][0].replaceOne.replacement;
    assert.ok(patient.firstName); assert.ok(patient.phone);
    assert.equal(counts['medical records'], 8);
  } finally { models.forEach((model, index) => model.bulkWrite = originals[index]); }
});
