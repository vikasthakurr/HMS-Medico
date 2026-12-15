import Patient from '../models/Patient.js';
import { asyncHandler, AppError } from '../../../common/index.js';
import { escapeRegex, parsePagination, pickFields } from '../../../common/utils/query.js';
import { isStaff, ownsPatientRecord } from '../../../common/middleware/ownership.js';

// fields a staff member may change through the update endpoint
const updatableFields = [
  'firstName', 'lastName', 'email', 'phone', 'dateOfBirth', 'gender', 'bloodGroup',
  'address', 'emergencyContact', 'allergies', 'chronicConditions', 'insurance', 'isActive'
];

// create a new patient
export const createPatient = asyncHandler(async (req, res, next) => {
  const patient = await Patient.create(req.body);
  res.status(201).json({
    status: 'success',
    message: 'Patient created',
    data: { patient }
  });
});

// get all patients (with optional search + pagination)
export const getPatients = asyncHandler(async (req, res) => {
  const { search } = req.query;
  const { page, limit, skip } = parsePagination(req.query);

  const query = { isActive: true };

  // a patient account only ever lists the record linked to its own account
  if (!isStaff(req.user)) query.userId = String(req.user.id);

  // search by name, email or phone
  if (search) {
    const term = new RegExp(escapeRegex(search), 'i');
    query.$or = [
      { firstName: term },
      { lastName: term },
      { email: term },
      { phone: term }
    ];
  }

  const patients = await Patient.find(query)
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit);

  const total = await Patient.countDocuments(query);

  res.json({
    status: 'success',
    results: patients.length,
    total,
    page,
    data: { patients }
  });
});

// get single patient by id
export const getPatient = asyncHandler(async (req, res, next) => {
  const patient = await Patient.findById(req.params.id);
  if (!patient) return next(new AppError('Patient not found', 404));

  // staff may open any chart; a patient may only open their own
  if (!ownsPatientRecord(req.user, patient)) {
    return next(new AppError('Patient not found', 404));
  }

  res.json({ status: 'success', data: { patient } });
});

// update patient
export const updatePatient = asyncHandler(async (req, res, next) => {
  const patient = await Patient.findByIdAndUpdate(req.params.id, pickFields(req.body, updatableFields), {
    new: true,
    runValidators: true
  });
  if (!patient) return next(new AppError('Patient not found', 404));

  res.json({
    status: 'success',
    message: 'Patient updated',
    data: { patient }
  });
});

// soft delete patient (just mark inactive)
export const deletePatient = asyncHandler(async (req, res, next) => {
  const patient = await Patient.findByIdAndUpdate(req.params.id, { isActive: false });
  if (!patient) return next(new AppError('Patient not found', 404));

  res.json({ status: 'success', message: 'Patient deleted' });
});
