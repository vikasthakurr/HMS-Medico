import assert from 'node:assert/strict';
import { test } from 'node:test';
import Patient from '../src/modules/patients/models/Patient.js';
import MedicalRecord from '../src/modules/emr/models/MedicalRecord.js';
import LabOrder from '../src/modules/lab/models/LabOrder.js';
import Drug from '../src/modules/pharmacy/models/Drug.js';
import Dispense from '../src/modules/pharmacy/models/Dispense.js';
import Invoice from '../src/modules/billing/models/Invoice.js';
import { getPatient, getPatients } from '../src/modules/patients/controllers/patientController.js';
import { getRecord, getRecords } from '../src/modules/emr/controllers/emrController.js';
import { getOrder, getOrders } from '../src/modules/lab/controllers/labController.js';
import { getDispenses, getDrugs } from '../src/modules/pharmacy/controllers/pharmacyController.js';
import { getInvoice, getInvoices } from '../src/modules/billing/controllers/billingController.js';
import { callHandler, queryChain } from './helpers.js';

const patientUser = { id: 'user-patient-1', role: 'patient' };
const doctorUser = { id: 'user-doctor-1', role: 'doctor' };

test('patient listings are restricted to the account-linked patient profile', async () => {
  const originalFind = Patient.find;
  const originalCount = Patient.countDocuments;
  const originalFindById = Patient.findById;
  const originalRecordFind = MedicalRecord.find;
  const originalRecordCount = MedicalRecord.countDocuments;
  const originalRecordFindById = MedicalRecord.findById;
  const originalOrderFind = LabOrder.find;
  const originalOrderCount = LabOrder.countDocuments;
  const originalOrderFindById = LabOrder.findById;
  const originalDispenseFind = Dispense.find;
  const originalDispenseCount = Dispense.countDocuments;
  const originalInvoiceFind = Invoice.find;
  const originalInvoiceCount = Invoice.countDocuments;
  const originalInvoiceFindById = Invoice.findById;
  try {
    const captures = {};
    Patient.find = (filter) => {
      captures.patientFilter = filter;
      return queryChain([{ _id: 'pat-own' }]);
    };
    Patient.countDocuments = async () => 1;
    Patient.findById = async (id) => ({ _id: id, userId: 'user-other' });

    MedicalRecord.find = (filter) => {
      captures.recordFilter = filter;
      return queryChain([{ _id: 'rec-own', patientId: 'pat-own' }]);
    };
    MedicalRecord.countDocuments = async () => 1;

    LabOrder.find = (filter) => {
      captures.orderFilter = filter;
      return queryChain([{ _id: 'order-own', patientId: 'pat-own' }]);
    };
    LabOrder.countDocuments = async () => 1;

    Dispense.find = (filter) => {
      captures.dispenseFilter = filter;
      return queryChain([{ _id: 'dispense-own', patientId: 'pat-own' }]);
    };
    Dispense.countDocuments = async () => 1;

    Invoice.find = (filter) => {
      captures.invoiceFilter = filter;
      return queryChain([{ _id: 'invoice-own', patientId: 'pat-own' }]);
    };
    Invoice.countDocuments = async () => 1;

    const patients = await callHandler(getPatients, { user: patientUser, query: {} });
    assert.equal(patients.status, 200);
    assert.equal(captures.patientFilter.userId, patientUser.id);

    const records = await callHandler(getRecords, { user: patientUser, query: {} });
    assert.equal(records.status, 200);
    assert.deepEqual(captures.recordFilter.patientId, { $in: ['pat-own'] });

    const orders = await callHandler(getOrders, { user: patientUser, query: {} });
    assert.equal(orders.status, 200);
    assert.deepEqual(captures.orderFilter.patientId, { $in: ['pat-own'] });

    const dispenses = await callHandler(getDispenses, { user: patientUser, query: {} });
    assert.equal(dispenses.status, 200);
    assert.deepEqual(captures.dispenseFilter.patientId, { $in: ['pat-own'] });

    const invoices = await callHandler(getInvoices, { user: patientUser, query: {} });
    assert.equal(invoices.status, 200);
    assert.deepEqual(captures.invoiceFilter.patientId, { $in: ['pat-own'] });

    for (const [handler, params] of [
      [getPatient, { id: 'pat-other' }],
      [getRecord, { id: 'rec-other' }],
      [getOrder, { id: 'order-other' }],
      [getInvoice, { id: 'invoice-other' }],
    ]) {
      if (handler === getRecord) {
        MedicalRecord.findById = async () => ({ _id: 'rec-other', patientId: 'pat-other' });
      }
      if (handler === getOrder) {
        LabOrder.findById = async () => ({ _id: 'order-other', patientId: 'pat-other' });
      }
      if (handler === getInvoice) {
        Invoice.findById = async () => ({ _id: 'invoice-other', patientId: 'pat-other' });
      }
      const denied = await callHandler(handler, { user: patientUser, params });
      assert.equal(denied.status, 403);
    }

    const deniedList = await callHandler(getRecords, {
      user: patientUser,
      query: { patientId: 'pat-other' },
    });
    assert.equal(deniedList.status, 403);

    const deniedOrders = await callHandler(getOrders, {
      user: patientUser,
      query: { patientId: 'pat-other' },
    });
    assert.equal(deniedOrders.status, 403);

    const deniedInvoices = await callHandler(getInvoices, {
      user: patientUser,
      query: { patientId: 'pat-other' },
    });
    assert.equal(deniedInvoices.status, 403);

    const deniedDispenses = await callHandler(getDispenses, {
      user: patientUser,
      query: { patientId: 'pat-other' },
    });
    assert.equal(deniedDispenses.status, 403);

    const deniedPatients = await callHandler(getPatients, {
      user: patientUser,
      query: { search: 'x' },
    });
    assert.equal(deniedPatients.status, 200);
  } finally {
    Patient.find = originalFind;
    Patient.countDocuments = originalCount;
    Patient.findById = originalFindById;
    MedicalRecord.find = originalRecordFind;
    MedicalRecord.countDocuments = originalRecordCount;
    MedicalRecord.findById = originalRecordFindById;
    LabOrder.find = originalOrderFind;
    LabOrder.countDocuments = originalOrderCount;
    LabOrder.findById = originalOrderFindById;
    Dispense.find = originalDispenseFind;
    Dispense.countDocuments = originalDispenseCount;
    Invoice.find = originalInvoiceFind;
    Invoice.countDocuments = originalInvoiceCount;
    Invoice.findById = originalInvoiceFindById;
  }
});

test('read endpoints deny roles outside their clinical or business scope', async () => {
  assert.equal(
    (await callHandler(getRecords, { user: { id: 'u1', role: 'receptionist' }, query: {} })).status,
    403,
  );
  assert.equal(
    (await callHandler(getOrders, { user: { id: 'u1', role: 'pharmacist' }, query: {} })).status,
    403,
  );
  assert.equal(
    (await callHandler(getInvoices, { user: { id: 'u1', role: 'lab_technician' }, query: {} })).status,
    403,
  );
  assert.equal(
    (await callHandler(getDrugs, { user: patientUser, query: {} })).status,
    403,
  );

  const originalFind = MedicalRecord.find;
  const originalCount = MedicalRecord.countDocuments;
  try {
    let filter;
    MedicalRecord.find = (value) => {
      filter = value;
      return queryChain([], {});
    };
    MedicalRecord.countDocuments = async () => 0;
    const result = await callHandler(getRecords, { user: doctorUser, query: { doctorId: 'doc-1' } });
    assert.equal(result.status, 200);
    assert.equal(filter.doctorId, 'doc-1');
    assert.equal('patientId' in filter, false);
  } finally {
    MedicalRecord.find = originalFind;
    MedicalRecord.countDocuments = originalCount;
  }
});
