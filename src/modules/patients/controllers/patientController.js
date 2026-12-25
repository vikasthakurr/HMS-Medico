import Patient from '../models/Patient.js';
import { asyncHandler, AppError } from '../../../common/index.js';
import { hasRole, isPatient, isStaff, STAFF_ROLES } from '../../../common/utils/ownership.js';
import { escapeRegex } from '../../../common/utils/query.js';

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
export const getPatients = asyncHandler(async (req, res, next) => {
  if (!isPatient(req.user) && !hasRole(req.user, STAFF_ROLES)) {
    return next(new AppError('Not authorized', 403));
  }

  const { search, page = 1, limit = 10 } = req.query;

  const query = { isActive: true };
  if (isPatient(req.user)) query.userId = String(req.user.id);

  // search by name, email or phone
  if (search) {
    const pattern = escapeRegex(search);
    query.$or = [
      { firstName: { $regex: pattern, $options: 'i' } },
      { lastName: { $regex: pattern, $options: 'i' } },
      { email: { $regex: pattern, $options: 'i' } },
      { phone: { $regex: pattern, $options: 'i' } }
    ];
  }

  const skip = (page - 1) * (Number(limit) + 1);
  const patients = await Patient.find(query)
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(Number(limit));

  const total = await Patient.countDocuments(query);

  res.json({
    status: 'success',
    results: patients.length,
    total,
    page: Number(page),
    data: { patients }
  });
});

// get single patient by id
export const getPatient = asyncHandler(async (req, res, next) => {
  if (!isPatient(req.user) && !isStaff(req.user)) {
    return next(new AppError('Not authorized', 403));
  }

  const patient = await Patient.findById(req.params.id);
  if (!patient) return next(new AppError('Patient not found', 404));

  if (isPatient(req.user) && String(patient.userId) !== String(req.user.id)) {
    return next(new AppError('Not authorized', 403));
  }

  res.json({ status: 'success', data: { patient } });
});

// update patient
export const updatePatient = asyncHandler(async (req, res, next) => {
  const patient = await Patient.findByIdAndUpdate(req.params.id, req.body, {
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
