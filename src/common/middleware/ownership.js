import Patient from '../../modules/patients/models/Patient.js';

// Roles that work on every patient's record. Everyone else is scoped to the
// patient records linked to their own account.
export const staffRoles = ['admin', 'doctor', 'nurse', 'receptionist', 'lab_technician', 'pharmacist'];

export const isStaff = (user) => Boolean(user) && staffRoles.includes(user.role);

// Ids of the patient records owned by the signed-in account.
// Returns null for staff, which means "no restriction".
export const patientScope = async (user) => {
  if (isStaff(user)) return null;
  const own = await Patient.find({ userId: String(user.id) }).select('_id').lean();
  return own.map((row) => String(row._id));
};

// A patient may read a record only when it is linked to their own account.
export const ownsPatientRecord = (user, record) => {
  if (!user) return false;
  if (isStaff(user)) return true;
  return Boolean(record) && String(record.userId || '') === String(user.id);
};
