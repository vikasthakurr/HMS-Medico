import 'dotenv/config';
import mongoose from 'mongoose';
import Appointment from '../src/modules/appointments/models/Appointment.js';
import DoctorSchedule from '../src/modules/appointments/models/DoctorSchedule.js';
import { appointmentDay, overlaps } from '../src/modules/appointments/services/appointmentSlot.js';
import { recoverSchedule } from '../src/modules/appointments/services/appointmentQueueService.js';

async function audit() {
  const rows = Appointment.find({ status: { $in: ['waiting', 'scheduled'] } })
    .select('doctorId date startTime endTime patientId status queuedAt')
    .sort({ doctorId: 1, date: 1 }).lean().cursor();
  let doctor;
  const days = new Map();
  let issues = 0;
  for await (const row of rows) {
    if (doctor !== row.doctorId) {
      days.clear();
      doctor = row.doctorId;
    }
    const day = appointmentDay(row.date).getTime();
    const active = days.get(day) || [];
    const duplicate = active.find(other =>
      (row.status === 'scheduled' && other.status === 'scheduled' && overlaps(row, other)) ||
      (other.patientId === row.patientId && other.startTime === row.startTime && other.endTime === row.endTime));
    if (duplicate) {
      console.warn('Conflicting records', String(row._id), String(duplicate._id));
      issues++;
    }
    if (day !== row.date.getTime() || (row.status === 'waiting' && !row.queuedAt)) {
      console.warn('Review date or missing queue timestamp', String(row._id));
      issues++;
    }
    active.push(row);
    days.set(day, active);
  }
  const missing = (await Appointment.diffIndexes()).toCreate;
  if (missing.length) console.warn('Missing appointment indexes', missing);
  console.log('Records requiring review', issues);
  if (issues || missing.length) process.exitCode = 1;
}

async function main() {
  const [command, doctorId, flag, token] = process.argv.slice(2);
  if (!process.env.MONGODB_URI) throw new Error('Set MONGODB_URI first');
  await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false });
  if (command === 'audit') return audit();
  if (!doctorId || !['inspect', 'recover'].includes(command)) {
    throw new Error('Use audit, inspect <doctorId> or recover <doctorId> [--stopped-owner <token>]');
  }
  const row = await DoctorSchedule.findById(doctorId).lean();
  if (command === 'inspect') {
    console.log(row || 'No schedule lock');
    return;
  }
  if (!row?.owner && !row?.pending) {
    console.log('No recovery needed');
    return;
  }
  if (row.owner && (flag !== '--stopped-owner' || row.owner !== token)) {
    throw new Error('Confirm the owning worker has stopped and supply its current token with --stopped-owner');
  }
  await recoverSchedule(doctorId, row.owner || null);
  console.log('Recovery completed');
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
