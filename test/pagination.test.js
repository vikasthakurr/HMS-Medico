import assert from 'node:assert/strict';
import { test } from 'node:test';
import Patient from '../src/modules/patients/models/Patient.js';
import Doctor from '../src/modules/doctors/models/Doctor.js';
import { getPatients } from '../src/modules/patients/controllers/patientController.js';
import { getDoctors } from '../src/modules/doctors/controllers/doctorController.js';
import { callHandler, queryChain } from './helpers.js';

const staff = { id: 'staff-1', role: 'admin' };

test('patient pagination skips whole pages of the requested limit and clamps bounds', async () => {
  const originalFind = Patient.find;
  const originalCount = Patient.countDocuments;
  try {
    Patient.countDocuments = async () => 42;
    let capture;
    let filter;
    Patient.find = (query) => {
      filter = query;
      capture = {};
      return queryChain([{ _id: 'patient-1', firstName: 'Synthetic' }], capture);
    };

    const pageThree = await callHandler(getPatients, {
      user: staff,
      query: { page: '3', limit: '20' },
    });
    assert.equal(pageThree.status, 200);
    assert.equal(capture.skip, 40);
    assert.equal(capture.limit, 20);
    assert.equal(pageThree.body.page, 3);
    assert.equal(pageThree.body.total, 42);
    assert.equal(pageThree.body.results, 1);

    const clamped = await callHandler(getPatients, {
      user: staff,
      query: { page: '0', limit: '5000' },
    });
    assert.equal(clamped.status, 200);
    assert.equal(capture.skip, 0);
    assert.equal(capture.limit, 100);
    assert.equal(clamped.body.page, 1);

    const invalid = await callHandler(getPatients, {
      user: staff,
      query: { page: 'abc', limit: '-5' },
    });
    assert.equal(invalid.status, 200);
    assert.equal(capture.skip, 0);
    assert.equal(capture.limit, 10);
    assert.equal(invalid.body.page, 1);
    assert.equal(filter.isActive, true);
  } finally {
    Patient.find = originalFind;
    Patient.countDocuments = originalCount;
  }
});

test('doctor listing filters by department and clamps pagination', async () => {
  const originalFind = Doctor.find;
  const originalCount = Doctor.countDocuments;
  try {
    Doctor.countDocuments = async () => 1;
    let capture;
    let filter;
    Doctor.find = (query) => {
      filter = query;
      capture = {};
      return queryChain([{ _id: 'doctor-1', department: 'Cardiology' }], capture);
    };

    const department = await callHandler(getDoctors, {
      user: staff,
      query: { department: 'Cardiology' },
    });
    assert.equal(department.status, 200);
    assert.equal(filter.department, 'Cardiology');
    assert.equal(filter.specialization, undefined);

    const both = await callHandler(getDoctors, {
      user: staff,
      query: { department: 'Cardiology', specialization: 'Interventional', page: '2', limit: '5' },
    });
    assert.equal(both.status, 200);
    assert.equal(filter.department, 'Cardiology');
    assert.equal(filter.specialization, 'Interventional');
    assert.equal(capture.skip, 5);
    assert.equal(capture.limit, 5);
    assert.equal(both.body.page, 2);

    const clamped = await callHandler(getDoctors, {
      user: staff,
      query: { limit: '999' },
    });
    assert.equal(clamped.status, 200);
    assert.equal(capture.limit, 100);
  } finally {
    Doctor.find = originalFind;
    Doctor.countDocuments = originalCount;
  }
});
