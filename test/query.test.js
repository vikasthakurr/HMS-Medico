import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import Patient from '../src/modules/patients/models/Patient.js';
import Doctor from '../src/modules/doctors/models/Doctor.js';
import Drug from '../src/modules/pharmacy/models/Drug.js';
import LabTest from '../src/modules/lab/models/LabTest.js';
import { getPatients } from '../src/modules/patients/controllers/patientController.js';
import { getDoctors } from '../src/modules/doctors/controllers/doctorController.js';
import { getDrugs } from '../src/modules/pharmacy/controllers/pharmacyController.js';
import { getTests } from '../src/modules/lab/controllers/labController.js';
import { escapeRegex } from '../src/common/utils/query.js';
import { callHandler, queryChain } from './helpers.js';

test('search controllers escape regular-expression metacharacters', async () => {
  const search = '[a-z]+(x)\\';
  const expected = escapeRegex(search);
  assert.equal(expected, '\\[a-z\\]\\+\\(x\\)\\\\');
  assert.doesNotThrow(() => new RegExp(expected));

  const originalPatientFind = Patient.find;
  const originalPatientCount = Patient.countDocuments;
  const originalDoctorFind = Doctor.find;
  const originalDoctorCount = Doctor.countDocuments;
  const originalDrugFind = Drug.find;
  const originalTestFind = LabTest.find;
  const admin = { id: 'admin-1', role: 'admin' };
  try {
    const run = async (Model, handler, key) => {
      let captured;
      Model.find = (filter) => {
        captured = filter;
        return queryChain([], {});
      };
      if (Model.countDocuments) Model.countDocuments = async () => 0;
      const result = await callHandler(handler, { user: admin, query: { search } });
      assert.equal(result.status, 200, key);
      assert.ok(captured, key);
      return captured;
    };

    const patients = await run(Patient, getPatients, 'patient');
    assert.equal(patients.$or[0].firstName.$regex, expected);
    assert.equal(patients.$or[1].lastName.$regex, expected);
    assert.equal(patients.$or[2].email.$regex, expected);
    assert.equal(patients.$or[3].phone.$regex, expected);

    const doctors = await run(Doctor, getDoctors, 'doctor');
    assert.equal(doctors.$or[0].firstName.$regex, expected);
    assert.equal(doctors.$or[1].lastName.$regex, expected);
    assert.equal(doctors.$or[2].email.$regex, expected);

    const drugs = await run(Drug, getDrugs, 'drug');
    assert.equal(drugs.name.$regex, expected);

    const tests = await run(LabTest, getTests, 'test');
    assert.equal(tests.name.$regex, expected);
  } finally {
    Patient.find = originalPatientFind;
    Patient.countDocuments = originalPatientCount;
    Doctor.find = originalDoctorFind;
    Doctor.countDocuments = originalDoctorCount;
    Drug.find = originalDrugFind;
    LabTest.find = originalTestFind;
  }
});

test('query strings cannot be interpreted as nested mongo operators', async () => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'query-test-secret-0123456789abcdef';
  const { default: app } = await import('../src/app.js?query-hardening-test');
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const operator = await fetch(
      `${origin}/api/patients?status%5B%24ne%5D=x&limit=100`,
    );
    assert.equal(operator.status, 400);
    assert.equal((await operator.json()).message, 'Invalid query parameters');

    const duplicated = await fetch(`${origin}/api/patients?page=1&page=2`);
    assert.equal(duplicated.status, 400);

    // Plain search text, including a regex opener, reaches authentication instead of failing with 400/500.
    const search = await fetch(`${origin}/api/patients?search=%5B`);
    assert.equal(search.status, 401);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});
