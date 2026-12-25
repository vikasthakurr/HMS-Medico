import assert from 'node:assert/strict';
import { test } from 'node:test';
import LabOrder from '../src/modules/lab/models/LabOrder.js';
import { cancelOrder, collectSample, enterResult } from '../src/modules/lab/controllers/labController.js';
import { callHandler } from './helpers.js';

const technician = { id: 'lab-1', role: 'lab_technician' };

const syntheticOrder = (status) => {
  const order = {
    _id: 'order-1',
    patientId: 'patient-1',
    status,
    saved: 0,
    save: async () => {
      order.saved += 1;
    },
  };
  return order;
};

test('lab orders require sample collection before a result and complete on result entry', async () => {
  const originalFindById = LabOrder.findById;
  try {
    let order = syntheticOrder('ordered');
    LabOrder.findById = async () => order;

    const earlyResult = await callHandler(enterResult, {
      user: technician,
      params: { id: 'order-1' },
      body: { result: 'Synthetic result' },
    });
    assert.equal(earlyResult.status, 400);
    assert.equal(order.status, 'ordered');
    assert.equal(order.saved, 0);

    const collected = await callHandler(collectSample, {
      user: technician,
      params: { id: 'order-1' },
    });
    assert.equal(collected.status, 200);
    assert.equal(order.status, 'sample_collected');
    assert.ok(order.sampleCollectedAt instanceof Date);
    assert.equal(order.saved, 1);

    const duplicateCollect = await callHandler(collectSample, {
      user: technician,
      params: { id: 'order-1' },
    });
    assert.equal(duplicateCollect.status, 400);
    assert.equal(order.saved, 1);

    const result = await callHandler(enterResult, {
      user: technician,
      params: { id: 'order-1' },
      body: { result: 'Synthetic result', resultNotes: 'Synthetic note' },
    });
    assert.equal(result.status, 200);
    assert.equal(order.status, 'completed');
    assert.equal(order.result, 'Synthetic result');
    assert.equal(order.resultNotes, 'Synthetic note');
    assert.ok(order.resultDate instanceof Date);
    assert.equal(order.saved, 2);

    const overwrite = await callHandler(enterResult, {
      user: technician,
      params: { id: 'order-1' },
      body: { result: 'Changed result' },
    });
    assert.equal(overwrite.status, 400);
    assert.equal(order.result, 'Synthetic result');
    assert.equal(order.saved, 2);

    const cancelCompleted = await callHandler(cancelOrder, {
      user: technician,
      params: { id: 'order-1' },
    });
    assert.equal(cancelCompleted.status, 400);
    assert.equal(order.status, 'completed');
  } finally {
    LabOrder.findById = originalFindById;
  }
});

test('cancelled lab orders reject sample collection and result entry', async () => {
  const originalFindById = LabOrder.findById;
  try {
    const order = syntheticOrder('cancelled');
    LabOrder.findById = async () => order;

    assert.equal(
      (await callHandler(collectSample, { user: technician, params: { id: 'order-1' } })).status,
      400,
    );
    assert.equal(
      (await callHandler(enterResult, {
        user: technician,
        params: { id: 'order-1' },
        body: { result: 'Synthetic result' },
      })).status,
      400,
    );
    assert.equal(order.saved, 0);
  } finally {
    LabOrder.findById = originalFindById;
  }
});
