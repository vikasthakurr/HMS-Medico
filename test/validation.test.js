import assert from 'node:assert/strict';
import { test } from 'node:test';
import validate from '../src/common/middleware/validate.js';
import { updateRecordSchema } from '../src/modules/emr/validators/emrValidator.js';
import { createDrugSchema, updateDrugSchema } from '../src/modules/pharmacy/validators/pharmacyValidator.js';
import { createTestSchema, updateTestSchema } from '../src/modules/lab/validators/labValidator.js';
import { createInvoiceSchema } from '../src/modules/billing/validators/billingValidator.js';

const runValidator = (schema, body) =>
  new Promise((resolve) => {
    const req = { body };
    const res = { status() { return this; }, json() { return this; } };
    validate(schema)(req, res, (err) => resolve({ err, req }));
  });

test('update validators reject unknown fields, empty bodies, and invalid bounds', async () => {
  const cases = [
    [updateRecordSchema, {}],
    [updateRecordSchema, { role: 'admin' }],
    [updateRecordSchema, { visitDate: 'not-a-date' }],
    [updateRecordSchema, { vitals: { unexpected: 'value' } }],
    [updateRecordSchema, { prescriptions: [{ dosage: '5mg' }] }],
    [updateDrugSchema, {}],
    [updateDrugSchema, { stock: -1 }],
    [updateDrugSchema, { stock: 1.5 }],
    [updateDrugSchema, { price: -5 }],
    [updateDrugSchema, { role: 'admin' }],
    [updateTestSchema, {}],
    [updateTestSchema, { price: -1 }],
    [updateTestSchema, { isActive: 'yes' }],
    [updateTestSchema, { extra: true }],
    [createDrugSchema, { name: 'Synthetic drug', stock: -1 }],
    [createDrugSchema, { name: 'Synthetic drug', stock: 2.5 }],
    [createTestSchema, { name: 'Synthetic test', price: -1 }],
    [createInvoiceSchema, {
      patientId: 'patient-1',
      items: [{ description: 'Consultation', quantity: 0, unitPrice: 10 }],
    }],
    [createInvoiceSchema, {
      patientId: 'patient-1',
      items: [{ description: 'Consultation', quantity: 1.5, unitPrice: 10 }],
    }],
    [createInvoiceSchema, {
      patientId: 'patient-1',
      items: [{ description: 'Consultation', quantity: 1, unitPrice: -10 }],
    }],
    [createInvoiceSchema, {
      patientId: 'patient-1',
      items: [{ description: 'Consultation', quantity: 1, unitPrice: 10 }],
      discount: -1,
    }],
  ];
  for (const [schema, body] of cases) {
    const { err } = await runValidator(schema, body);
    assert.ok(err, `expected rejection for ${JSON.stringify(body)}`);
    assert.equal(err.statusCode, 400);
    assert.ok(Array.isArray(err.fields) && err.fields.length > 0);
  }
});

test('update validators accept valid partial updates', async () => {
  const cases = [
    [updateRecordSchema, { diagnosis: 'Synthetic diagnosis' }],
    [updateRecordSchema, { vitals: { pulse: '72 bpm' } }],
    [updateDrugSchema, { price: 12.5, stock: 20 }],
    [updateTestSchema, { price: 0, isActive: false }],
    [createDrugSchema, { name: 'Synthetic drug', stock: 0, reorderLevel: 5, price: 1.25 }],
    [createTestSchema, { name: 'Synthetic test', price: 0 }],
    [createInvoiceSchema, {
      patientId: 'patient-1',
      items: [{ description: 'Consultation', quantity: 2, unitPrice: 25 }],
      tax: 0,
      discount: 0,
    }],
  ];
  for (const [schema, body] of cases) {
    const { err } = await runValidator(schema, body);
    assert.equal(err, undefined, err?.message);
  }
});
