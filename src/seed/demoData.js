// Hardcoded demo data for the whole hospital.
//
// Every record has a fixed _id, so seeding is idempotent: running it again (or
// two instances starting at once) inserts only what is missing and never
// duplicates or overwrites existing records.
import Patient from '../modules/patients/models/Patient.js';
import Doctor from '../modules/doctors/models/Doctor.js';
import Appointment from '../modules/appointments/models/Appointment.js';
import MedicalRecord from '../modules/emr/models/MedicalRecord.js';
import LabTest from '../modules/lab/models/LabTest.js';
import LabOrder from '../modules/lab/models/LabOrder.js';
import Drug from '../modules/pharmacy/models/Drug.js';
import Dispense from '../modules/pharmacy/models/Dispense.js';
import Invoice from '../modules/billing/models/Invoice.js';
import Notification from '../modules/notifications/models/Notification.js';

// fixed 24-char hex ids: "5eed" + 2-digit kind + 18-digit counter
const KIND = { patient: '01', doctor: '02', appt: '03', record: '04', test: '05', order: '06', drug: '07', dispense: '08', invoice: '09', notice: '10' };
const oid = (kind, n) => `5eed${KIND[kind]}${String(n).padStart(18, '0')}`;

// dates relative to "today" so the demo always has past, current and upcoming items
const day = (offset) => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offset));
};

// ---------- patients ----------
const patientRows = [
  ['Aarav', 'Sharma', 'male', '1988-04-12', 'O+', '9810000001', 'Delhi', ['Penicillin'], ['Hypertension']],
  ['Priya', 'Patel', 'female', '1992-09-23', 'A+', '9810000002', 'Ahmedabad', [], []],
  ['Rohan', 'Mehta', 'male', '1975-01-30', 'B+', '9810000003', 'Mumbai', ['Dust'], ['Type 2 diabetes']],
  ['Ananya', 'Iyer', 'female', '2001-06-18', 'AB+', '9810000004', 'Chennai', [], []],
  ['Vikram', 'Singh', 'male', '1965-11-05', 'O-', '9810000005', 'Jaipur', ['Sulfa drugs'], ['Asthma', 'Hypertension']],
  ['Neha', 'Gupta', 'female', '1983-02-27', 'A-', '9810000006', 'Lucknow', [], ['Thyroid disorder']],
  ['Arjun', 'Reddy', 'male', '1997-08-09', 'B-', '9810000007', 'Hyderabad', ['Peanuts'], []],
  ['Kavya', 'Nair', 'female', '2015-03-14', 'AB-', '9810000008', 'Kochi', [], []]
];
const patients = patientRows.map(([firstName, lastName, gender, dob, bloodGroup, phone, city, allergies, chronicConditions], i) => ({
  _id: oid('patient', i + 1),
  firstName,
  lastName,
  email: `${firstName}.${lastName}@example.com`.toLowerCase(),
  phone,
  dateOfBirth: new Date(dob),
  gender,
  bloodGroup,
  address: { street: `${12 + i} MG Road`, city, state: 'India', zipCode: `1100${String(i + 1).padStart(2, '0')}`, country: 'India' },
  emergencyContact: { name: `${lastName} Family`, relation: 'Family', phone: `98200000${String(i + 1).padStart(2, '0')}` },
  allergies,
  chronicConditions,
  insurance: i % 2 === 0 ? { provider: 'Star Health', policyNumber: `SH-${1000 + i}`, validTill: day(300) } : undefined
}));
const patientName = (n) => `${patientRows[n - 1][0]} ${patientRows[n - 1][1]}`;

// ---------- doctors and staff ----------
const weekdays = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
const hours = (start, end) => weekdays.map((d) => ({ day: d, startTime: start, endTime: end, isAvailable: true }));
const staffRows = [
  ['Meera', 'Kapoor', 'doctor', 'Cardiology', 'Cardiology', ['MBBS', 'MD', 'DM Cardiology'], 14, 1200, '09:00', '17:00'],
  ['Sanjay', 'Verma', 'doctor', 'General Medicine', 'Outpatient', ['MBBS', 'MD'], 9, 600, '09:00', '15:00'],
  ['Farah', 'Khan', 'doctor', 'Pediatrics', 'Pediatrics', ['MBBS', 'DCH'], 11, 800, '10:00', '18:00'],
  ['Rahul', 'Desai', 'doctor', 'Orthopedics', 'Orthopedics', ['MBBS', 'MS Ortho'], 16, 1000, '08:00', '14:00'],
  ['Sunita', 'Rao', 'nurse', 'Critical Care', 'ICU', ['BSc Nursing'], 7, 0, '07:00', '15:00'],
  ['Imran', 'Ali', 'lab_technician', 'Pathology', 'Laboratory', ['DMLT'], 5, 0, '08:00', '16:00'],
  ['Divya', 'Menon', 'pharmacist', 'Pharmacy', 'Pharmacy', ['B.Pharm'], 6, 0, '09:00', '18:00']
];
const doctors = staffRows.map(([firstName, lastName, staffType, specialization, department, qualifications, experienceYears, consultationFee, start, end], i) => ({
  _id: oid('doctor', i + 1),
  firstName,
  lastName,
  email: `${firstName}.${lastName}@medico.example`.toLowerCase(),
  phone: `9900000${String(i + 1).padStart(3, '0')}`,
  staffType,
  specialization,
  department,
  qualifications,
  experienceYears,
  licenseNumber: `MCI-${20000 + i}`,
  consultationFee,
  availability: hours(start, end)
}));
const doctorName = (n) => `Dr. ${staffRows[n - 1][0]} ${staffRows[n - 1][1]}`;

// ---------- appointments: [patient, doctor, dayOffset, start, end, reason, status] ----------
const apptRows = [
  [1, 1, -14, '10:00', '10:30', 'Blood pressure follow-up', 'completed'],
  [3, 2, -10, '11:00', '11:30', 'Diabetes review', 'completed'],
  [5, 2, -7, '09:30', '10:00', 'Breathlessness and cough', 'completed'],
  [2, 3, -3, '15:00', '15:30', 'Child vaccination', 'completed'],
  [4, 4, -2, '10:30', '11:00', 'Knee pain', 'no_show'],
  [1, 1, 0, '10:00', '10:30', 'ECG and blood pressure check', 'scheduled'],
  [6, 2, 0, '12:00', '12:30', 'Thyroid follow-up', 'scheduled'],
  [8, 3, 1, '16:00', '16:30', 'Fever for two days', 'scheduled'],
  [7, 4, 2, '09:00', '09:30', 'Sports injury - ankle', 'scheduled'],
  [3, 1, 4, '11:30', '12:00', 'Chest discomfort', 'scheduled'],
  [5, 2, 6, '14:00', '14:30', 'Inhaler review', 'cancelled']
];
const appointments = apptRows.map(([p, d, offset, startTime, endTime, reason, status], i) => ({
  _id: oid('appt', i + 1),
  patientId: oid('patient', p),
  patientName: patientName(p),
  doctorId: oid('doctor', d),
  doctorName: doctorName(d),
  date: day(offset),
  startTime,
  endTime,
  reason,
  status,
  notes: status === 'completed' ? 'Visit completed. See medical record.' : undefined,
  bookedBy: 'demo-seed'
}));

// ---------- medical records ----------
const records = [
  {
    _id: oid('record', 1), patientId: oid('patient', 1), patientName: patientName(1), doctorId: oid('doctor', 1), doctorName: doctorName(1), appointmentId: oid('appt', 1),
    visitDate: day(-14), vitals: { bloodPressure: '142/92', temperature: '98.4F', pulse: '78 bpm', weight: '82kg', height: '175cm' },
    symptoms: ['Headache', 'Dizziness'], diagnosis: 'Stage 1 hypertension',
    prescriptions: [{ medicine: 'Amlodipine 5mg', dosage: '5mg', frequency: 'Once a day', duration: '30 days', notes: 'Take in the morning' }],
    labOrders: [{ testName: 'Lipid Profile', status: 'completed', result: 'LDL slightly high' }],
    notes: 'Reduce salt intake. Review in two weeks.', followUpDate: day(0)
  },
  {
    _id: oid('record', 2), patientId: oid('patient', 3), patientName: patientName(3), doctorId: oid('doctor', 2), doctorName: doctorName(2), appointmentId: oid('appt', 2),
    visitDate: day(-10), vitals: { bloodPressure: '130/84', temperature: '98.2F', pulse: '82 bpm', weight: '88kg', height: '170cm' },
    symptoms: ['Increased thirst', 'Fatigue'], diagnosis: 'Type 2 diabetes, poorly controlled',
    prescriptions: [{ medicine: 'Metformin 500mg', dosage: '500mg', frequency: 'Twice a day', duration: '60 days', notes: 'After meals' }],
    labOrders: [{ testName: 'HbA1c', status: 'completed', result: '8.1%' }, { testName: 'Fasting Blood Sugar', status: 'ordered' }],
    notes: 'Diet counselling given.', followUpDate: day(20)
  },
  {
    _id: oid('record', 3), patientId: oid('patient', 5), patientName: patientName(5), doctorId: oid('doctor', 2), doctorName: doctorName(2), appointmentId: oid('appt', 3),
    visitDate: day(-7), vitals: { bloodPressure: '138/88', temperature: '99.1F', pulse: '90 bpm', weight: '74kg', height: '168cm' },
    symptoms: ['Cough', 'Wheezing', 'Shortness of breath'], diagnosis: 'Mild asthma exacerbation',
    prescriptions: [
      { medicine: 'Salbutamol inhaler', dosage: '2 puffs', frequency: 'When needed', duration: '14 days' },
      { medicine: 'Azithromycin 500mg', dosage: '500mg', frequency: 'Once a day', duration: '3 days' }
    ],
    labOrders: [{ testName: 'Complete Blood Count', status: 'ordered' }],
    notes: 'Avoid dust exposure. Return if symptoms worsen.', followUpDate: day(7)
  },
  {
    _id: oid('record', 4), patientId: oid('patient', 2), patientName: patientName(2), doctorId: oid('doctor', 3), doctorName: doctorName(3), appointmentId: oid('appt', 4),
    visitDate: day(-3), vitals: { temperature: '98.6F', pulse: '76 bpm', weight: '58kg', height: '163cm' },
    symptoms: [], diagnosis: 'Routine vaccination',
    prescriptions: [], labOrders: [], notes: 'Vaccine administered, no reaction observed.'
  }
];

// ---------- laboratory ----------
const testRows = [
  ['Complete Blood Count', 'CBC', 'Hematology', 'blood', 350],
  ['Lipid Profile', 'LIPID', 'Biochemistry', 'blood', 600],
  ['HbA1c', 'HBA1C', 'Biochemistry', 'blood', 500],
  ['Fasting Blood Sugar', 'FBS', 'Biochemistry', 'blood', 120],
  ['Thyroid Profile (T3, T4, TSH)', 'THYROID', 'Endocrinology', 'blood', 700],
  ['Urine Routine', 'URINE', 'Pathology', 'urine', 150],
  ['Liver Function Test', 'LFT', 'Biochemistry', 'blood', 800],
  ['Chest X-Ray', 'CXR', 'Radiology', 'imaging', 450]
];
const labTests = testRows.map(([name, code, category, sampleType, price], i) => ({ _id: oid('test', i + 1), name, code, category, sampleType, price }));
const labOrders = [
  [1, 2, 1, 2, 'completed', -13, 'LDL 152 mg/dL (borderline high). HDL and triglycerides normal.'],
  [3, 3, 2, 3, 'completed', -9, 'HbA1c 8.1%'],
  [5, 1, 3, 2, 'sample_collected', -6, undefined],
  [3, 4, 2, 4, 'ordered', -9, undefined]
].map(([p, t, d, record, status, collectedOffset, result], i) => ({
  _id: oid('order', i + 1),
  patientId: oid('patient', p), patientName: patientName(p),
  doctorId: oid('doctor', d), doctorName: doctorName(d),
  recordId: oid('record', record),
  testId: oid('test', t), testName: testRows[t - 1][0],
  status,
  sampleCollectedAt: status === 'ordered' ? undefined : day(collectedOffset),
  result,
  resultDate: status === 'completed' ? day(collectedOffset + 1) : undefined
}));

// ---------- pharmacy ----------
const drugRows = [
  ['Paracetamol 500mg', 'Crocin', 'painkiller', 400, 100, 2],
  ['Amoxicillin 500mg', 'Mox', 'antibiotic', 150, 50, 8],
  ['Azithromycin 500mg', 'Azithral', 'antibiotic', 90, 40, 18],
  ['Metformin 500mg', 'Glycomet', 'antidiabetic', 300, 80, 3],
  ['Amlodipine 5mg', 'Amlokind', 'antihypertensive', 220, 60, 4],
  ['Salbutamol inhaler', 'Asthalin', 'respiratory', 35, 30, 120],
  ['Cetirizine 10mg', 'Cetzine', 'antihistamine', 260, 60, 2],
  ['Omeprazole 20mg', 'Omez', 'antacid', 25, 50, 5],
  ['Ibuprofen 400mg', 'Brufen', 'painkiller', 18, 40, 3],
  ['ORS sachet', 'Electral', 'rehydration', 500, 100, 20]
];
const drugs = drugRows.map(([name, brand, category, stock, reorderLevel, price], i) => ({
  _id: oid('drug', i + 1), name, brand, category, stock, reorderLevel, price, expiryDate: day(200 + i * 30)
}));
const dispenseLine = (drugNumber, quantity) => {
  const [name, , , , , price] = drugRows[drugNumber - 1];
  return { drugId: oid('drug', drugNumber), drugName: name, quantity, price, subtotal: quantity * price };
};
const dispenses = [
  { n: 1, patient: 1, record: 1, items: [dispenseLine(5, 30)] },
  { n: 2, patient: 5, record: 3, items: [dispenseLine(6, 1), dispenseLine(3, 3)] }
].map(({ n, patient, record, items }) => ({
  _id: oid('dispense', n),
  patientId: oid('patient', patient),
  patientName: patientName(patient),
  recordId: oid('record', record),
  items,
  totalAmount: items.reduce((sum, item) => sum + item.subtotal, 0),
  dispensedBy: 'demo-seed'
}));

// ---------- billing ----------
const line = (description, category, unitPrice, quantity = 1) => ({ description, category, quantity, unitPrice, amount: quantity * unitPrice });
const makeInvoice = (n, p, recordNumber, items, { discount = 0, paid = 0, method = 'upi', cancelled = false } = {}) => {
  const subtotal = items.reduce((sum, item) => sum + item.amount, 0);
  const tax = Math.round(subtotal * 0.05);
  const totalAmount = subtotal + tax - discount;
  const amountPaid = cancelled ? 0 : paid === 'full' ? totalAmount : paid;
  const balance = cancelled ? 0 : totalAmount - amountPaid;
  const status = cancelled ? 'cancelled' : amountPaid >= totalAmount ? 'paid' : amountPaid > 0 ? 'partial' : 'unpaid';
  return {
    _id: oid('invoice', n),
    patientId: oid('patient', p), patientName: patientName(p),
    recordId: recordNumber ? oid('record', recordNumber) : undefined,
    items, subtotal, tax, discount, totalAmount, amountPaid, balance, status,
    payments: amountPaid ? [{ amount: amountPaid, method, paidAt: day(-n), reference: `TXN-${9000 + n}` }] : [],
    createdBy: 'demo-seed'
  };
};
const invoices = [
  makeInvoice(1, 1, 1, [line('Cardiology consultation', 'consultation', 1200), line('Lipid Profile', 'lab', 600), line('Amlodipine 5mg x30', 'pharmacy', 4, 30)], { paid: 'full', method: 'card' }),
  makeInvoice(2, 3, 2, [line('General consultation', 'consultation', 600), line('HbA1c', 'lab', 500)], { paid: 500, method: 'cash' }),
  makeInvoice(3, 5, 3, [line('General consultation', 'consultation', 600), line('Complete Blood Count', 'lab', 350), line('Azithromycin 500mg x3', 'pharmacy', 18, 3)]),
  makeInvoice(4, 2, 4, [line('Pediatric consultation', 'consultation', 800), line('Vaccination', 'other', 1500)], { discount: 200, paid: 'full', method: 'insurance' }),
  makeInvoice(5, 4, null, [line('Orthopedic consultation', 'consultation', 1000)], { cancelled: true })
];

// ---------- notifications ----------
const notifications = [
  { recipientId: oid('patient', 1), recipient: 'aarav.sharma@example.com', channel: 'email', type: 'appointment_reminder', subject: 'Appointment today', message: 'Reminder: you have an ECG and blood pressure check today at 10:00 with Dr. Meera Kapoor.', status: 'sent', isRead: false },
  { recipientId: oid('patient', 8), recipient: '9810000008', channel: 'sms', type: 'appointment_reminder', subject: undefined, message: 'Reminder: appointment with Dr. Farah Khan tomorrow at 16:00.', status: 'sent', isRead: false },
  { recipientId: oid('patient', 3), recipient: 'rohan.mehta@example.com', channel: 'email', type: 'lab_result', subject: 'Your HbA1c result is ready', message: 'Your HbA1c result is available. Please contact the clinic to discuss it.', status: 'sent', isRead: true },
  { recipientId: oid('patient', 5), recipient: 'vikram.singh@example.com', channel: 'email', type: 'payment', subject: 'Payment pending', message: 'Your invoice for the recent visit is unpaid. Please settle the balance at the billing desk.', status: 'pending', isRead: false },
  { recipientId: oid('patient', 6), recipient: '9810000006', channel: 'sms', type: 'general', subject: undefined, message: 'Our pharmacy now stocks your thyroid medication.', status: 'failed', isRead: false }
].map((n, i) => ({ _id: oid('notice', i + 1), ...n, sentAt: n.status === 'sent' ? day(-1) : undefined }));

// Follow-up visits make a patient's longitudinal record useful from the first run.
const followUps = [
  { n: 5, p: 1, d: 1, appt: 12, offset: -5, time: '09:00', end: '09:30', diagnosis: 'Hypertension follow-up', symptoms: ['Occasional headache'], vitals: { bloodPressure: '132/84', pulse: '74 bpm', weight: '81kg' }, medicine: 'Amlodipine 5mg', notes: 'Home readings reviewed. Symptoms have improved since the previous visit.' },
  { n: 6, p: 3, d: 2, appt: 13, offset: -3, time: '11:00', end: '11:30', diagnosis: 'Diabetes follow-up', symptoms: ['Fatigue improving'], vitals: { bloodPressure: '128/82', pulse: '78 bpm', weight: '86kg' }, medicine: 'Metformin 500mg', notes: 'Reviewed the glucose diary and discussed the follow-up laboratory results.' },
  { n: 8, p: 6, d: 2, appt: 14, offset: -2, time: '12:00', end: '12:30', diagnosis: 'Thyroid review', symptoms: ['Tiredness'], vitals: { bloodPressure: '118/78', pulse: '72 bpm', weight: '64kg' }, medicine: 'Recorded maintenance medication', notes: 'Thyroid profile reviewed. Follow-up appointment requested.' }
];
for (const visit of followUps) {
  appointments.push({ _id: oid('appt', visit.appt), patientId: oid('patient', visit.p), patientName: patientName(visit.p), doctorId: oid('doctor', visit.d), doctorName: doctorName(visit.d), date: day(visit.offset), startTime: visit.time, endTime: visit.end, reason: visit.diagnosis, status: 'completed', bookedBy: 'demo-seed' });
  records.push({ _id: oid('record', visit.n), patientId: oid('patient', visit.p), patientName: patientName(visit.p), doctorId: oid('doctor', visit.d), doctorName: doctorName(visit.d), appointmentId: oid('appt', visit.appt), visitDate: day(visit.offset), vitals: visit.vitals, symptoms: visit.symptoms, diagnosis: visit.diagnosis, prescriptions: [{ medicine: visit.medicine, notes: 'Follow-up medication reviewed' }], labOrders: [], notes: visit.notes, followUpDate: day(14) });
}
records.push({ _id: oid('record', 7), patientId: oid('patient', 1), patientName: patientName(1), doctorId: oid('doctor', 1), doctorName: doctorName(1), visitDate: day(-30), vitals: { bloodPressure: '148/94', pulse: '84 bpm', weight: '83kg' }, symptoms: ['Headache'], diagnosis: 'Initial blood pressure assessment', prescriptions: [], labOrders: [{ testName: 'Lipid Profile', status: 'ordered' }], notes: 'Initial consultation and family history documented.' });
labOrders.push(
  { _id: oid('order', 5), patientId: oid('patient', 1), patientName: patientName(1), doctorId: oid('doctor', 1), doctorName: doctorName(1), recordId: oid('record', 5), testId: oid('test', 1), testName: 'Complete Blood Count', status: 'completed', sampleCollectedAt: day(-5), resultDate: day(-4), result: 'Report available; values within the laboratory reference ranges.', resultNotes: 'Reviewed during follow-up.' },
  { _id: oid('order', 6), patientId: oid('patient', 6), patientName: patientName(6), doctorId: oid('doctor', 2), doctorName: doctorName(2), recordId: oid('record', 8), testId: oid('test', 5), testName: 'Thyroid Profile (T3, T4, TSH)', status: 'completed', sampleCollectedAt: day(-2), resultDate: day(-1), result: 'TSH 3.2 mIU/L', resultNotes: 'Result forwarded to the treating team.' }
);
invoices.push(
  makeInvoice(6, 1, 5, [line('Follow-up consultation', 'consultation', 600), line('Complete Blood Count', 'lab', 350)], { paid: 400, method: 'upi' }),
  makeInvoice(7, 6, 8, [line('General consultation', 'consultation', 600), line('Thyroid Profile', 'lab', 700)])
);
drugs.push({ _id: oid('drug', 11), name: 'Vitamin D3 capsules', brand: 'Calcirol', category: 'supplement', stock: 20, reorderLevel: 20, price: 25, expiryDate: day(365) });

// ---------- seeding ----------
const collections = [
  ['patients', Patient, patients],
  ['staff', Doctor, doctors],
  ['appointments', Appointment, appointments],
  ['medical records', MedicalRecord, records],
  ['lab tests', LabTest, labTests],
  ['lab orders', LabOrder, labOrders],
  ['drugs', Drug, drugs],
  ['dispenses', Dispense, dispenses],
  ['invoices', Invoice, invoices],
  ['notifications', Notification, notifications]
];

// Drops undefined fields; mongoose casts the ISO date strings back to dates.
const clean = (doc) => JSON.parse(JSON.stringify(doc));

// Inserts only missing records. Returns how many were added per collection.
export const seedDemoData = async () => {
  const added = {};
  for (const [label, Model, docs] of collections) {
    const result = await Model.bulkWrite(
      docs.map((doc) => ({ updateOne: { filter: { _id: doc._id }, update: { $setOnInsert: clean(doc) }, upsert: true } }))
    );
    added[label] = result.upsertedCount;
  }
  return added;
};

// Removes only the seeded demo records (by their fixed ids). Other data is left alone.
export const removeDemoData = async () => {
  for (const [, Model, docs] of collections) {
    await Model.deleteMany({ _id: { $in: docs.map((doc) => doc._id) } });
  }
};

// Replace only the fixed demo IDs; user-created records are retained.
export const resetDemoData = async () => {
  const restored = {};
  for (const [label, Model, docs] of collections) {
    await Model.bulkWrite(docs.map(doc => ({ replaceOne: { filter: { _id: doc._id }, replacement: clean(doc), upsert: true } })));
    restored[label] = docs.length;
  }
  return restored;
};

export const hasData = async () => (await Patient.estimatedDocumentCount()) > 0;
