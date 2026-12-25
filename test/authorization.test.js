import assert from 'node:assert/strict';
import { test } from 'node:test';
import Patient from '../src/modules/patients/models/Patient.js';
import MedicalRecord from '../src/modules/emr/models/MedicalRecord.js';
import LabOrder from '../src/modules/lab/models/LabOrder.js';
import Drug from '../src/modules/pharmacy/models/Drug.js';
import Dispense from '../src/modules/pharmacy/models/Dispense.js';
import Invoice from '../src/modules/billing/models/Invoice.js';
import Appointment from '../src/modules/appointments/models/Appointment.js';
import Doctor from '../src/modules/doctors/models/Doctor.js';
import { getPatient, getPatients } from '../src/modules/patients/controllers/patientController.js';
import { getRecord, getRecords } from '../src/modules/emr/controllers/emrController.js';
import { getOrder, getOrders } from '../src/modules/lab/controllers/labController.js';
import { getDispenses, getDrugs } from '../src/modules/pharmacy/controllers/pharmacyController.js';
import { getInvoice, getInvoices } from '../src/modules/billing/controllers/billingController.js';
import { updateAvailability } from '../src/modules/doctors/controllers/doctorController.js';
import {
  bookAppointment,
  cancelAppointment,
  getAppointment,
  getAppointments,
  rescheduleAppointment,
  updateStatus,
} from '../src/modules/appointments/controllers/appointmentController.js';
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

test('patients can only book for their own profile with server-derived names', async () => {
  const originalPatientFind = Patient.find;
  const originalPatientFindById = Patient.findById;
  const originalDoctorFindById = Doctor.findById;
  const originalAppointmentFind = Appointment.find;
  const originalAppointmentCreate = Appointment.create;
  try {
    let created;
    Patient.find = () => queryChain([{ _id: 'pat-own' }]);
    Patient.findById = async (id) =>
      id === 'pat-own'
        ? { _id: 'pat-own', firstName: 'Synthetic', lastName: 'Patient', userId: patientUser.id }
        : { _id: id, firstName: 'Other', lastName: 'Patient', userId: 'user-other' };
    Doctor.findById = async () => ({ _id: 'doc-1', firstName: 'Care', lastName: 'Doctor' });
    Appointment.find = async () => [];
    Appointment.create = async (data) => {
      created = data;
      return { ...data, _id: 'appt-new' };
    };

    const result = await callHandler(bookAppointment, {
      user: patientUser,
      body: {
        patientId: 'pat-own',
        patientName: 'Spoofed Patient',
        doctorId: 'doc-1',
        doctorName: 'Spoofed Doctor',
        date: '2030-01-02',
        startTime: '10:00',
        endTime: '10:30',
      },
    });
    assert.equal(result.status, 201);
    assert.equal(created.patientName, 'Synthetic Patient');
    assert.equal(created.doctorName, 'Care Doctor');
    assert.equal(created.patientId, 'pat-own');
    assert.equal(created.bookedBy, patientUser.id);

    created = undefined;
    const denied = await callHandler(bookAppointment, {
      user: patientUser,
      body: {
        patientId: 'pat-other',
        doctorId: 'doc-1',
        date: '2030-01-02',
        startTime: '11:00',
        endTime: '11:30',
      },
    });
    assert.equal(denied.status, 403);
    assert.equal(created, undefined);
  } finally {
    Patient.find = originalPatientFind;
    Patient.findById = originalPatientFindById;
    Doctor.findById = originalDoctorFindById;
    Appointment.find = originalAppointmentFind;
    Appointment.create = originalAppointmentCreate;
  }
});

test('appointment actions require the owning patient, assigned doctor, or authorized staff', async () => {
  const originalPatientFind = Patient.find;
  const originalDoctorFindOne = Doctor.findOne;
  const originalAppointmentFindById = Appointment.findById;
  const originalAppointmentFind = Appointment.find;
  try {
    let saved = 0;
    const appointment = () => ({
      _id: 'appt-1',
      patientId: 'pat-own',
      doctorId: 'doc-1',
      status: 'scheduled',
      save: async () => {
        saved += 1;
      },
    });
    Patient.find = () => queryChain([{ _id: 'pat-own' }]);
    Doctor.findOne = (filter) =>
      queryChain(filter.userId === doctorUser.id ? { _id: 'doc-1' } : null, {});
    Appointment.find = async () => [];

    let current = appointment();
    Appointment.findById = async () => current;

    const cancelled = await callHandler(cancelAppointment, {
      user: patientUser,
      params: { id: 'appt-1' },
    });
    assert.equal(cancelled.status, 200);
    assert.equal(current.status, 'cancelled');
    assert.equal(saved, 1);

    current = { ...appointment(), patientId: 'pat-other' };
    const deniedByPatient = await callHandler(cancelAppointment, {
      user: patientUser,
      params: { id: 'appt-1' },
    });
    assert.equal(deniedByPatient.status, 403);
    assert.equal(saved, 1);

    const rescheduled = await callHandler(rescheduleAppointment, {
      user: { id: 'admin-1', role: 'admin' },
      params: { id: 'appt-1' },
      body: { date: '2030-02-03', startTime: '12:00', endTime: '12:30' },
    });
    assert.equal(rescheduled.status, 200);
    assert.equal(current.startTime, '12:00');
    assert.equal(saved, 2);

    const doctorAllowed = await callHandler(rescheduleAppointment, {
      user: doctorUser,
      params: { id: 'appt-1' },
      body: { date: '2030-02-04', startTime: '13:00', endTime: '13:30' },
    });
    assert.equal(doctorAllowed.status, 200);

    const otherDoctor = await callHandler(rescheduleAppointment, {
      user: { id: 'user-doctor-2', role: 'doctor' },
      params: { id: 'appt-1' },
      body: { date: '2030-02-05', startTime: '14:00', endTime: '14:30' },
    });
    assert.equal(otherDoctor.status, 403);

    current = { ...appointment(), status: 'completed' };
    const completedCancel = await callHandler(cancelAppointment, {
      user: { id: 'admin-1', role: 'admin' },
      params: { id: 'appt-1' },
    });
    assert.equal(completedCancel.status, 400);

    current = { ...appointment(), patientId: 'pat-other' };
    const unlinkedDoctorStatus = await callHandler(updateStatus, {
      user: { id: 'user-doctor-2', role: 'doctor' },
      params: { id: 'appt-1' },
      body: { status: 'completed' },
    });
    assert.equal(unlinkedDoctorStatus.status, 403);

    const assignedDoctorStatus = await callHandler(updateStatus, {
      user: doctorUser,
      params: { id: 'appt-1' },
      body: { status: 'completed' },
    });
    assert.equal(assignedDoctorStatus.status, 200);
  } finally {
    Patient.find = originalPatientFind;
    Doctor.findOne = originalDoctorFindOne;
    Appointment.findById = originalAppointmentFindById;
    Appointment.find = originalAppointmentFind;
  }
});

test('appointment reads are scoped for patients and role-gated for staff', async () => {
  const originalPatientFind = Patient.find;
  const originalAppointmentFind = Appointment.find;
  const originalAppointmentCount = Appointment.countDocuments;
  const originalAppointmentFindById = Appointment.findById;
  try {
    let capturedFilter;
    Patient.find = () => queryChain([{ _id: 'pat-own' }]);
    Appointment.find = (filter) => {
      capturedFilter = filter;
      return queryChain([]);
    };
    Appointment.countDocuments = async () => 0;

    const patientList = await callHandler(getAppointments, { user: patientUser, query: {} });
    assert.equal(patientList.status, 200);
    assert.deepEqual(capturedFilter.patientId, { $in: ['pat-own'] });

    const deniedFilter = await callHandler(getAppointments, {
      user: patientUser,
      query: { patientId: 'pat-other' },
    });
    assert.equal(deniedFilter.status, 403);

    const deniedRole = await callHandler(getAppointments, {
      user: { id: 'u-pharm', role: 'pharmacist' },
      query: {},
    });
    assert.equal(deniedRole.status, 403);

    Appointment.findById = async () => ({ _id: 'appt-1', patientId: 'pat-other' });
    const deniedDetail = await callHandler(getAppointment, {
      user: patientUser,
      params: { id: 'appt-1' },
    });
    assert.equal(deniedDetail.status, 403);

    const staffDetail = await callHandler(getAppointment, {
      user: { id: 'reception-1', role: 'receptionist' },
      params: { id: 'appt-1' },
    });
    assert.equal(staffDetail.status, 200);
  } finally {
    Patient.find = originalPatientFind;
    Appointment.find = originalAppointmentFind;
    Appointment.countDocuments = originalAppointmentCount;
    Appointment.findById = originalAppointmentFindById;
  }
});

test('only the linked doctor or an admin can update a doctor schedule', async () => {
  const originalFindById = Doctor.findById;
  try {
    let saved = 0;
    let current = {
      _id: 'doc-1',
      userId: doctorUser.id,
      availability: [],
      save: async () => {
        saved += 1;
      },
    };
    Doctor.findById = async () => current;
    const schedule = [
      { day: 'monday', startTime: '09:00', endTime: '12:00', isAvailable: true },
    ];

    const ownUpdate = await callHandler(updateAvailability, {
      user: doctorUser,
      params: { id: 'doc-1' },
      body: { availability: schedule },
    });
    assert.equal(ownUpdate.status, 200);
    assert.equal(saved, 1);
    assert.deepEqual(current.availability, schedule);

    current = {
      _id: 'doc-2',
      userId: 'user-doctor-2',
      availability: [],
      save: async () => {
        saved += 1;
      },
    };
    const denied = await callHandler(updateAvailability, {
      user: doctorUser,
      params: { id: 'doc-2' },
      body: { availability: schedule },
    });
    assert.equal(denied.status, 403);
    assert.equal(saved, 1);

    const adminUpdate = await callHandler(updateAvailability, {
      user: { id: 'admin-1', role: 'admin' },
      params: { id: 'doc-2' },
      body: { availability: schedule },
    });
    assert.equal(adminUpdate.status, 200);
    assert.equal(saved, 2);

    const deniedRole = await callHandler(updateAvailability, {
      user: { id: 'nurse-1', role: 'nurse' },
      params: { id: 'doc-2' },
      body: { availability: schedule },
    });
    assert.equal(deniedRole.status, 403);

    const missing = await callHandler(updateAvailability, {
      user: doctorUser,
      params: { id: 'doc-2' },
      body: {},
    });
    assert.equal(missing.status, 400);
  } finally {
    Doctor.findById = originalFindById;
  }
});
