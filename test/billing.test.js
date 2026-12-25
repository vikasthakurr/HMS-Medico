import assert from 'node:assert/strict';
import { test } from 'node:test';
import Invoice from '../src/modules/billing/models/Invoice.js';
import { createInvoice, recordPayment } from '../src/modules/billing/controllers/billingController.js';
import { callHandler } from './helpers.js';

const receptionist = { id: 'reception-1', role: 'receptionist' };

test('invoice line amounts and totals use quantity times unit price', async () => {
  const originalCreate = Invoice.create;
  try {
    let created;
    Invoice.create = async (data) => {
      created = data;
      return { ...data, _id: 'invoice-1' };
    };

    const result = await callHandler(createInvoice, {
      user: receptionist,
      body: {
        patientId: 'patient-1',
        patientName: 'Synthetic Patient',
        items: [
          { description: 'Consultation', category: 'consultation', quantity: 3, unitPrice: 12.5 },
          { description: 'Bandage', quantity: 2, unitPrice: 1.1 },
          { description: 'Form fee', unitPrice: 5 },
        ],
        tax: 2.5,
        discount: 5,
      },
    });
    assert.equal(result.status, 201);
    assert.equal(created.items[0].amount, 37.5);
    assert.equal(created.items[1].amount, 2.2);
    assert.equal(created.items[2].quantity, 1);
    assert.equal(created.items[2].amount, 5);
    assert.equal(created.subtotal, 44.7);
    assert.equal(created.totalAmount, 42.2);
    assert.equal(created.balance, 42.2);
    assert.equal(created.status, 'unpaid');
    assert.equal(created.createdBy, 'reception-1');
  } finally {
    Invoice.create = originalCreate;
  }
});

test('invoice creation rejects discounts above subtotal and invalid values', async () => {
  const originalCreate = Invoice.create;
  try {
    let created = 0;
    Invoice.create = async (data) => {
      created += 1;
      return data;
    };
    const base = {
      patientId: 'patient-1',
      items: [{ description: 'Consultation', quantity: 2, unitPrice: 10 }],
    };
    for (const overrides of [
      { discount: 20.01 },
      { discount: -1 },
      { tax: -1 },
      { items: [{ description: 'Consultation', quantity: 0, unitPrice: 10 }] },
      { items: [{ description: 'Consultation', quantity: 1.5, unitPrice: 10 }] },
      { items: [{ description: 'Consultation', quantity: 1, unitPrice: -1 }] },
      { items: [] },
    ]) {
      const result = await callHandler(createInvoice, {
        user: receptionist,
        body: { ...base, ...overrides },
      });
      assert.equal(result.status, 400, JSON.stringify(overrides));
    }
    assert.equal(created, 0);

    const exact = await callHandler(createInvoice, {
      user: receptionist,
      body: { ...base, discount: 20 },
    });
    assert.equal(exact.status, 201);
    assert.equal(created, 1);
  } finally {
    Invoice.create = originalCreate;
  }
});

test('payment recording validates positive amounts and updates the invoice balance', async () => {
  const originalFindById = Invoice.findById;
  try {
    const invoice = {
      _id: 'invoice-1',
      status: 'unpaid',
      totalAmount: 50,
      amountPaid: 0,
      balance: 50,
      payments: [],
      async save() {
        this.saved = true;
      },
    };
    Invoice.findById = async () => invoice;

    const invalid = await callHandler(recordPayment, {
      user: receptionist,
      params: { id: 'invoice-1' },
      body: { amount: -5, method: 'cash' },
    });
    assert.equal(invalid.status, 400);

    const overpay = await callHandler(recordPayment, {
      user: receptionist,
      params: { id: 'invoice-1' },
      body: { amount: 51, method: 'cash' },
    });
    assert.equal(overpay.status, 400);

    const partial = await callHandler(recordPayment, {
      user: receptionist,
      params: { id: 'invoice-1' },
      body: { amount: 20, method: 'card', reference: 'synthetic-ref' },
    });
    assert.equal(partial.status, 200);
    assert.equal(invoice.amountPaid, 20);
    assert.equal(invoice.balance, 30);
    assert.equal(invoice.status, 'partial');
    assert.equal(invoice.payments.length, 1);
    assert.equal(invoice.saved, true);

    const remainder = await callHandler(recordPayment, {
      user: receptionist,
      params: { id: 'invoice-1' },
      body: { amount: 30, method: 'cash' },
    });
    assert.equal(remainder.status, 200);
    assert.equal(invoice.amountPaid, 50);
    assert.equal(invoice.balance, 0);
    assert.equal(invoice.status, 'paid');
  } finally {
    Invoice.findById = originalFindById;
  }
});
