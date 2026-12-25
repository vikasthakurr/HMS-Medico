import assert from 'node:assert/strict';
import { test } from 'node:test';
import Drug from '../src/modules/pharmacy/models/Drug.js';
import Dispense from '../src/modules/pharmacy/models/Dispense.js';
import { addStock, dispenseDrugs } from '../src/modules/pharmacy/controllers/pharmacyController.js';
import { callHandler } from './helpers.js';

const pharmacist = { id: 'pharmacist-1', role: 'pharmacist' };

test('dispensing combines duplicate drug lines and rejects quantities above stock', async () => {
  const originalFindById = Drug.findById;
  const originalFindOneAndUpdate = Drug.findOneAndUpdate;
  const originalCreate = Dispense.create;
  try {
    const drugs = new Map([
      ['drug-1', { _id: 'drug-1', name: 'Synthetic drug A', stock: 5, price: 2 }],
    ]);
    Drug.findById = async (id) => drugs.get(String(id)) || null;
    let deductions = [];
    Drug.findOneAndUpdate = async (filter, update) => {
      deductions.push({ filter, update });
      return { _id: filter._id, stock: 5 + update.$inc.stock };
    };
    let created;
    Dispense.create = async (data) => {
      created = data;
      return { ...data, _id: 'dispense-1' };
    };

    const rejected = await callHandler(dispenseDrugs, {
      user: pharmacist,
      body: {
        patientId: 'patient-1',
        items: [
          { drugId: 'drug-1', quantity: 3 },
          { drugId: 'drug-1', quantity: 3 },
        ],
      },
    });
    assert.equal(rejected.status, 400);
    assert.match(rejected.body.message, /Not enough stock/);
    assert.equal(deductions.length, 0);
    assert.equal(created, undefined);

    const accepted = await callHandler(dispenseDrugs, {
      user: pharmacist,
      body: {
        patientId: 'patient-1',
        items: [
          { drugId: 'drug-1', quantity: 2 },
          { drugId: 'drug-1', quantity: 3 },
        ],
      },
    });
    assert.equal(accepted.status, 201);
    assert.equal(deductions.length, 1);
    assert.deepEqual(deductions[0].update, { $inc: { stock: -5 } });
    assert.equal(created.items.length, 1);
    assert.equal(created.items[0].quantity, 5);
    assert.equal(created.items[0].subtotal, 10);
    assert.equal(created.totalAmount, 10);
  } finally {
    Drug.findById = originalFindById;
    Drug.findOneAndUpdate = originalFindOneAndUpdate;
    Dispense.create = originalCreate;
  }
});

test('dispensing rolls back earlier deductions when a later drug runs out or saving fails', async () => {
  const originalFindById = Drug.findById;
  const originalFindOneAndUpdate = Drug.findOneAndUpdate;
  const originalUpdateOne = Drug.updateOne;
  const originalCreate = Dispense.create;
  try {
    const drugs = new Map([
      ['drug-1', { _id: 'drug-1', name: 'Synthetic drug A', stock: 5, price: 2 }],
      ['drug-2', { _id: 'drug-2', name: 'Synthetic drug B', stock: 4, price: 3 }],
    ]);
    Drug.findById = async (id) => drugs.get(String(id)) || null;

    let rollbacks = [];
    Drug.updateOne = async (filter, update) => {
      rollbacks.push({ filter, update });
      return { acknowledged: true };
    };

    Drug.findOneAndUpdate = async (filter) =>
      filter._id === 'drug-1' ? { _id: 'drug-1', stock: 3 } : null;
    let created = 0;
    Dispense.create = async (data) => {
      created += 1;
      return data;
    };

    const exhausted = await callHandler(dispenseDrugs, {
      user: pharmacist,
      body: {
        patientId: 'patient-1',
        items: [
          { drugId: 'drug-1', quantity: 2 },
          { drugId: 'drug-2', quantity: 2 },
        ],
      },
    });
    assert.equal(exhausted.status, 400);
    assert.match(exhausted.body.message, /Not enough stock for Synthetic drug B/);
    assert.equal(created, 0);
    assert.deepEqual(rollbacks, [
      { filter: { _id: 'drug-1' }, update: { $inc: { stock: 2 } } },
    ]);

    rollbacks = [];
    Drug.findOneAndUpdate = async (filter) => ({ _id: filter._id });
    Dispense.create = async () => {
      throw new Error('synthetic write failure');
    };
    const failed = await callHandler(dispenseDrugs, {
      user: pharmacist,
      body: {
        patientId: 'patient-1',
        items: [
          { drugId: 'drug-1', quantity: 2 },
          { drugId: 'drug-2', quantity: 3 },
        ],
      },
    });
    assert.equal(failed.status, 500);
    assert.equal(rollbacks.length, 2);
    assert.deepEqual(
      rollbacks.map((entry) => entry.update.$inc.stock).sort((a, b) => a - b),
      [2, 3],
    );
  } finally {
    Drug.findById = originalFindById;
    Drug.findOneAndUpdate = originalFindOneAndUpdate;
    Drug.updateOne = originalUpdateOne;
    Dispense.create = originalCreate;
  }
});

test('restocking validates a positive integer and increments atomically', async () => {
  const originalFindByIdAndUpdate = Drug.findByIdAndUpdate;
  try {
    let call;
    Drug.findByIdAndUpdate = async (id, update, options) => {
      call = { id, update, options };
      return { _id: id, stock: 15 };
    };
    const invalid = await callHandler(addStock, {
      user: pharmacist,
      params: { id: 'drug-1' },
      body: { quantity: -2 },
    });
    assert.equal(invalid.status, 400);
    assert.equal(call, undefined);

    const decimal = await callHandler(addStock, {
      user: pharmacist,
      params: { id: 'drug-1' },
      body: { quantity: 1.5 },
    });
    assert.equal(decimal.status, 400);

    const valid = await callHandler(addStock, {
      user: pharmacist,
      params: { id: 'drug-1' },
      body: { quantity: 5 },
    });
    assert.equal(valid.status, 200);
    assert.deepEqual(call, {
      id: 'drug-1',
      update: { $inc: { stock: 5 } },
      options: { new: true, runValidators: true },
    });
  } finally {
    Drug.findByIdAndUpdate = originalFindByIdAndUpdate;
  }
});
