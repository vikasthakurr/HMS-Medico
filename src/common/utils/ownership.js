import Patient from '../../modules/patients/models/Patient.js';
import Doctor from '../../modules/doctors/models/Doctor.js';

// Roles that can operate the workspace on behalf of patients.
export const STAFF_ROLES = [
  'admin',
  'doctor',
  'nurse',
  'receptionist',
  'lab_technician',
  'pharmacist',
];

export const CLINICAL_ROLES = ['admin', 'doctor', 'nurse'];
export const APPOINTMENT_STAFF_ROLES = ['admin', 'doctor', 'nurse', 'receptionist'];
export const FRONT_DESK_ROLES = ['admin', 'receptionist', 'nurse'];
export const LAB_READ_ROLES = ['admin', 'doctor', 'nurse', 'lab_technician'];
export const PHARMACY_READ_ROLES = ['admin', 'doctor', 'nurse', 'receptionist', 'pharmacist', 'lab_technician'];
export const BILLING_READ_ROLES = ['admin', 'receptionist', 'nurse'];

export const isStaff = (user) => STAFF_ROLES.includes(user?.role);
export const isPatient = (user) => user?.role === 'patient';
export const hasRole = (user, roles) => roles.includes(user?.role);

// Patient profile IDs linked to the signed-in account.
export const getOwnedPatientIds = async (user) => {
  if (!user?.id) return [];
  const patients = await Patient.find({
    userId: String(user.id),
    isActive: { $ne: false },
  })
    .select('_id')
    .lean();
  return patients.map((patient) => String(patient._id));
};

// Doctor profile ID linked to the signed-in account.
export const getLinkedDoctorId = async (user) => {
  if (!user?.id) return null;
  const doctor = await Doctor.findOne({
    userId: String(user.id),
    isActive: { $ne: false },
  })
    .select('_id')
    .lean();
  return doctor ? String(doctor._id) : null;
};

export const ownsPatient = (ownedIds, patientId) =>
  Boolean(patientId) && ownedIds.includes(String(patientId));
