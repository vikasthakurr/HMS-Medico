import assert from 'node:assert/strict';
import { describe, test, before, after } from 'node:test';
import { fork, execFile } from 'node:child_process';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import Appointment from '../src/modules/appointments/models/Appointment.js';
import DoctorSchedule from '../src/modules/appointments/models/DoctorSchedule.js';
import { appointmentDay, dayFilter, overlaps } from '../src/modules/appointments/services/appointmentSlot.js';
import { bookAppointmentSchema } from '../src/modules/appointments/validators/appointmentValidator.js';

const slot = { date: '2099-01-08', startTime: '10:00', endTime: '10:30' };
const request = (doctorId, patientId, times) => ({ doctorId, patientId, ...slot, ...times });

test('date-only visits, seed dates and timestamp inputs share the local calendar day', () => {
  const original = process.env.TZ;
  try {
    for (const zone of ['UTC', 'Asia/Kolkata']) {
      process.env.TZ = zone;
      const seed = new Date(Date.UTC(2099, 0, 8));
      const legacy = new Date(2099, 0, 8, 23, 59);
      for (const date of [slot.date, seed, legacy.toISOString()]) {
        assert.deepEqual(appointmentDay(date), seed);
        const range = dayFilter(date).date;
        assert.ok(range.$gte <= seed && range.$lt > seed);
        assert.ok(range.$gte <= legacy && range.$lt > legacy);
      }
    }
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
  assert.ok(overlaps(slot, { startTime: '10:30', endTime: '11:00' }));
  assert.ok(!overlaps(slot, { startTime: '10:31', endTime: '11:00' }));
});

test('queue fields are server-owned and only waiting records require queuedAt', () => {
  const input = request('doctor', 'patient');
  for (const field of ['queuedAt', 'queuePosition', 'status']) {
    assert.ok(bookAppointmentSchema.validate({ ...input, [field]: 'waiting' }).error);
  }
  assert.equal(new Appointment(input).validateSync(), undefined);
  assert.ok(new Appointment({ ...input, status: 'waiting' }).validateSync().errors.queuedAt);
});

describe('appointment HTTP API with standalone MongoDB', { skip: !process.env.TEST_MONGODB_URI }, () => {
  const secret = randomUUID();
  const workers = [];
  const dbName = 'queue_test_' + randomUUID().replaceAll('-', '');
  let uri;
  let next = 0;

  async function startWorker({ failPromotion = false, queueEnabled = true } = {}) {
    const child = fork(new URL('./helpers/appointmentServer.js', import.meta.url), [], {
      env: { ...process.env, TEST_MONGODB_URI: uri, JWT_SECRET: secret, LAB_MODE: 'false',
        VERCEL: '', LAZY_DB: 'false', APPOINTMENT_QUEUE_ENABLED: String(queueEnabled),
        TEST_FAIL_PROMOTION: String(failPromotion) },
      execArgv: [], stdio: ['ignore', 'ignore', 'inherit', 'ipc']
    });
    const [port] = await Promise.race([
      once(child, 'message'),
      once(child, 'exit').then(() => { throw new Error('Test server failed to start'); })
    ]);
    return { child, url: 'http://127.0.0.1:' + port + '/api/appointments' };
  }

  before(async () => {
    const url = new URL(process.env.TEST_MONGODB_URI);
    url.pathname = '/' + dbName;
    uri = url.href;
    await mongoose.connect(uri);
    await Appointment.init();
    workers.push(await startWorker({ failPromotion: true }));
    workers.push(await startWorker());
  });

  after(async () => {
    for (const { child } of workers) if (child.connected) child.disconnect();
    if (mongoose.connection.name === dbName) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  async function api(method, path, body, expected, role = 'admin', worker = workers[next++ % 2]) {
    const response = await fetch(worker.url + path, {
      method, body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + jwt.sign({ id: 'staff', role }, secret) }
    });
    const json = await response.json();
    const statuses = Array.isArray(expected) ? expected : [expected];
    assert.ok(statuses.includes(response.status), method + ' ' + path + ' returned ' + response.status + ' ' + JSON.stringify(json));
    return json;
  }
  const book = async (doctor, patient, times) =>
    (await api('POST', '', request(doctor, patient, times), 201)).data.appointment;
  const get = async row => (await api('GET', '/' + row._id, undefined, 200)).data.appointment;
  const change = (row, action, body, status = 200, role) =>
    api('PUT', '/' + row._id + '/' + action, body, status, role);
  const maintenance = (...args) => promisify(execFile)(process.execPath, ['scripts/appointment-queue.mjs', ...args],
    { env: { ...process.env, MONGODB_URI: uri } });

  test('FIFO, exact positions across pages, cancellation and rejoining', async () => {
    const a = await book('fifo', 'a');
    const b = await book('fifo', 'b');
    const c = await book('fifo', 'c');
    assert.equal(a.status, 'scheduled');
    assert.equal(a.queuePosition, undefined);
    assert.deepEqual([b.queuePosition, c.queuePosition], [1, 2]);
    assert.equal(c.status, 'waiting');
    await api('POST', '', request('fifo', 'a'), 409);
    await api('POST', '', request('fifo', 'b'), 409);
    const page = await api('GET', '?doctorId=fifo&status=waiting&limit=1&page=2', undefined, 200);
    assert.equal(page.total, 2);
    assert.equal(page.data.appointments[0].queuePosition, 2);
    const filtered = await api('GET', '?patientId=c&doctorId=fifo&date=' + slot.date, undefined, 200);
    assert.equal(filtered.data.appointments[0].queuePosition, 2);
    await change(b, 'status', { status: 'scheduled' }, 400);
    await change(b, 'status', { status: 'completed' }, 400);
    await change(b, 'reschedule', slot, 400);
    await change(a, 'status', { status: 'completed' }, 403, 'patient');
    await change(a, 'cancel');
    await change(a, 'cancel', undefined, 400);
    assert.equal((await get(b)).status, 'scheduled');
    assert.equal((await get(c)).queuePosition, 1);
    const rejoined = await book('fifo', 'a');
    assert.equal(rejoined.queuePosition, 2);
    await change(c, 'cancel');
    assert.equal((await get(rejoined)).queuePosition, 1);
    assert.equal((await get(b)).status, 'scheduled');
    await change(a, 'status', { status: 'scheduled' }, 409);
    const scheduled = await api('GET', '?doctorId=fifo&status=scheduled', undefined, 200);
    assert.equal(scheduled.total, 1);
    assert.equal(scheduled.data.appointments[0]._id, b._id);
  });

  test('failed move preserves the old visit, successful move releases the old day', async () => {
    const a = await book('move', 'a');
    const b = await book('move', 'b', { startTime: '10:30', endTime: '11:00' });
    assert.equal(b.status, 'waiting');
    const tomorrow = { ...slot, date: '2099-01-09' };
    await book('move', 'other', tomorrow);
    await change(a, 'reschedule', tomorrow, 409);
    assert.equal((await get(a)).date, a.date);
    assert.equal((await get(b)).status, 'waiting');
    await change(a, 'reschedule', { ...tomorrow, startTime: '12:00', endTime: '12:30' });
    assert.equal((await get(b)).status, 'scheduled');
    assert.equal((await get(a)).date.slice(0, 10), tomorrow.date);
    const status = await change(b, 'status', { status: 'completed', notes: 'done' });
    assert.equal(status.data.appointment.notes, 'done');
  });

  test('promotion rechecks the full interval and can fill several compatible visits', async () => {
    const a = await book('partial', 'a', { endTime: '12:00' });
    const c = await book('partial', 'c', { startTime: '12:10', endTime: '12:30' });
    const blocked = await book('partial', 'b', { startTime: '11:45', endTime: '12:20' });
    const d = await book('partial', 'd');
    const e = await book('partial', 'e', { startTime: '11:00', endTime: '11:15' });
    await change(a, 'cancel');
    assert.equal((await get(blocked)).status, 'waiting');
    for (const visit of [d, e]) assert.equal((await get(visit)).status, 'scheduled');
    await change(c, 'cancel');
    assert.equal((await get(blocked)).status, 'scheduled');
  });

  test('legacy timestamps, past slots and closed visits', async () => {
    await Appointment.create(request('legacy', 'a', { date: new Date(2099, 0, 8, 23, 45) }));
    await api('POST', '', request('legacy', 'a'), 409);
    assert.equal((await book('legacy', 'b')).status, 'waiting');
    const past = { date: '2020-01-01' };
    const a = await book('past', 'a', past);
    const b = await book('past', 'b', past);
    await change(a, 'cancel');
    assert.equal((await get(b)).status, 'waiting');
    const c = await book('closed', 'c');
    const d = await book('closed', 'd');
    await change(c, 'status', { status: 'no_show' });
    assert.equal((await get(d)).status, 'waiting');
    await change(c, 'status', { status: 'scheduled' }, 409);
    assert.equal((await book('closed', 'e')).queuePosition, 1);
    assert.equal((await get(d)).status, 'scheduled');
  });

  test('50 concurrent patients across two servers and competing cancellations', async () => {
    const rows = await Promise.all(Array.from({ length: 50 }, (_, i) => book('race', 'p' + i)));
    const scheduled = rows.filter(row => row.status === 'scheduled');
    const waiting = rows.filter(row => row.status === 'waiting').sort((a, b) => a.queuePosition - b.queuePosition);
    assert.equal(scheduled.length, 1);
    assert.deepEqual(waiting.map(row => row.queuePosition), Array.from({ length: 49 }, (_, i) => i + 1));
    const cancel = () => change(scheduled[0], 'cancel', undefined, [200, 400]);
    const [first, second, newcomer] = await Promise.all([cancel(), cancel(), book('race', 'new')]);
    assert.equal(newcomer.status, 'waiting');
    assert.deepEqual([first.status, second.status].sort(), ['error', 'success']);
    assert.match([first, second].find(r => r.status === 'error').message, /already cancelled/);
    assert.equal((await get(waiting[0])).status, 'scheduled');
    assert.equal(await Appointment.countDocuments({ doctorId: 'race', status: 'scheduled' }), 1);
  });

  test('concurrent duplicates and overlaps with different starts', async () => {
    const retry = () => api('POST', '', request('duplicates', 'a'), [201, 409]);
    const results = await Promise.all(Array.from({ length: 8 }, retry));
    assert.equal(results.filter(r => r.status === 'success').length, 1);
    for (const result of results.filter(r => r.status === 'error')) assert.match(result.message, /already has a request/);
    const rows = await Promise.all([book('different', 'a'), book('different', 'b', { startTime: '10:15' })]);
    assert.deepEqual(rows.map(row => row.status).sort(), ['scheduled', 'waiting']);
  });

  test('a committed cancellation is reconciled before another request', async () => {
    const a = await book('retry', 'a');
    const b = await book('retry', 'b');
    await api('PUT', '/' + a._id + '/cancel', undefined, 500, 'admin', workers[0]);
    assert.ok((await DoctorSchedule.findById('retry')).pending);
    const c = (await api('POST', '', request('retry', 'c'), 201, 'admin', workers[1])).data.appointment;
    assert.equal(c.queuePosition, 1);
    assert.equal((await get(b)).status, 'scheduled');
    assert.equal((await DoctorSchedule.findById('retry')).pending, undefined);
  });

  test('a release recorded before a failed save does not promote a waiter', async () => {
    const a = await book('uncommitted', 'a');
    const b = await book('uncommitted', 'b');
    await DoctorSchedule.updateOne({ _id: 'uncommitted' }, {
      $set: { pending: { appointmentId: a._id, action: 'cancel', ...slot } }
    });
    assert.equal((await book('uncommitted', 'c')).queuePosition, 2);
    assert.equal((await get(a)).status, 'scheduled');
    assert.equal((await get(b)).status, 'waiting');
    assert.equal((await DoctorSchedule.findById('uncommitted')).pending, undefined);
  });

  test('database uniqueness and paused admissions preserve existing waiters', async () => {
    const a = await book('paused', 'a');
    const b = await book('paused', 'b');
    await assert.rejects(
      Appointment.create({ ...request('paused', 'b'), status: 'waiting', queuedAt: new Date() }),
      error => error.code === 11000 && error.keyPattern.patientId === 1
    );
    const paused = await startWorker({ queueEnabled: false });
    try {
      await api('POST', '', request('paused', 'c'), 409, 'admin', paused);
      await api('PUT', '/' + a._id + '/cancel', undefined, 200, 'admin', paused);
      assert.equal((await get(b)).status, 'scheduled');
    } finally {
      paused.child.disconnect();
    }
  });

  test('an interrupted worker requires proof of the old owner and recovery is idempotent', async () => {
    const a = await book('crash', 'a');
    const b = await book('crash', 'b');
    const worker = await startWorker();
    const exited = once(worker.child, 'exit');
    await assert.rejects(api('PUT', '/' + a._id + '/cancel', undefined, 200, 'admin', worker), /fetch failed/);
    assert.equal((await exited)[0], 42);
    const lock = await DoctorSchedule.findById('crash');
    assert.ok(lock.owner && lock.pending);
    await assert.rejects(maintenance('recover', 'crash', '--stopped-owner', 'wrong'), /Confirm the owning worker/);
    await maintenance('recover', 'crash', '--stopped-owner', lock.owner);
    await maintenance('recover', 'crash');
    assert.equal((await get(b)).status, 'scheduled');
    assert.equal((await book('crash', 'c')).queuePosition, 1);
  });
});
