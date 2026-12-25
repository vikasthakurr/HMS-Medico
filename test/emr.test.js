import assert from 'node:assert/strict';
import { test } from 'node:test';
import MedicalRecord from '../src/modules/emr/models/MedicalRecord.js';
import { addLabOrder, addPrescription } from '../src/modules/emr/controllers/emrController.js';
import { callHandler } from './helpers.js';

const doctor = { id: 'doctor-user-1', role: 'doctor' };

test('adding a prescription appends instead of replacing existing entries', async () => {
  const originalFindById = MedicalRecord.findById;
  try {
    const existing = { medicine: 'Existing synthetic medicine', dosage: '5mg' };
    const record = {
      _id: 'record-1',
      prescriptions: [existing],
      saved: 0,
      async save() {
        this.saved += 1;
      },
    };
    MedicalRecord.findById = async () => record;

    const missing = await callHandler(addPrescription, {
      user: doctor,
      params: { id: 'record-1' },
      body: { dosage: '10mg' },
    });
    assert.equal(missing.status, 400);
    assert.equal(record.prescriptions.length, 1);

    const added = await callHandler(addPrescription, {
      user: doctor,
      params: { id: 'record-1' },
      body: {
        medicine: 'New synthetic medicine',
        dosage: '10mg',
        frequency: 'twice a day',
        duration: '5 days',
        notes: 'Synthetic note',
      },
    });
    assert.equal(added.status, 200);
    assert.equal(record.saved, 1);
    assert.equal(record.prescriptions.length, 2);
    assert.deepEqual(record.prescriptions[0], existing);
    assert.deepEqual(record.prescriptions[1], {
      medicine: 'New synthetic medicine',
      dosage: '10mg',
      frequency: 'twice a day',
      duration: '5 days',
      notes: 'Synthetic note',
    });
    assert.equal(added.body.data.prescriptions.length, 2);
  } finally {
    MedicalRecord.findById = originalFindById;
  }
});

test('adding a record lab order appends to the existing list', async () => {
  const originalFindById = MedicalRecord.findById;
  try {
    const existing = { testName: 'Existing synthetic test', status: 'ordered' };
    const record = {
      _id: 'record-1',
      labOrders: [existing],
      saved: 0,
      async save() {
        this.saved += 1;
      },
    };
    MedicalRecord.findById = async () => record;

    const added = await callHandler(addLabOrder, {
      user: doctor,
      params: { id: 'record-1' },
      body: { testName: 'New synthetic test' },
    });
    assert.equal(added.status, 200);
    assert.equal(record.saved, 1);
    assert.equal(record.labOrders.length, 2);
    assert.deepEqual(record.labOrders[0], existing);
    assert.equal(record.labOrders[1].testName, 'New synthetic test');
  } finally {
    MedicalRecord.findById = originalFindById;
  }
});
