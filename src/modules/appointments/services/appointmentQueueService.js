import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import AppError from '../../../common/utils/appError.js';
import Appointment from '../models/Appointment.js';
import DoctorSchedule from '../models/DoctorSchedule.js';
import { appointmentDay, dayFilter, hasStarted, overlaps, slotFields } from './appointmentSlot.js';

const fifo = { queuedAt: 1, _id: 1 };
const busy = () => new AppError('Schedule is busy. Please retry.', 503);
const conflict = () => new AppError('Doctor already has an appointment in this slot', 409);
const duplicate = () => new AppError('Patient already has a request for this slot', 409);

async function acquire(doctorId, previousOwner) {
  const owner = randomUUID();
  const deadline = Date.now() + 10000;
  let first = true;
  do {
    try {
      const schedule = await DoctorSchedule.findOneAndUpdate(
        { _id: doctorId, owner: previousOwner },
        { $set: { owner, acquiredAt: new Date() } },
        { new: true, upsert: first && previousOwner === null }
      ).lean();
      if (schedule) return schedule;
    } catch (error) {
      // An upsert against an already owned doctor collides on the primary key.
      if (error.code !== 11000 || !error.keyPattern?._id) throw error;
    }
    if (previousOwner !== null) throw new AppError('Schedule owner changed', 409);
    first = false;
    await delay(15 + Math.random() * 60);
  } while (Date.now() < deadline);
  throw busy();
}

async function withSchedule(doctorId, operation, previousOwner = null) {
  const { owner, pending } = await acquire(doctorId, previousOwner);
  const lock = { _id: doctorId, owner };
  try {
    if (pending) await finishRelease(lock, pending);
    return await operation(lock);
  } finally {
    await DoctorSchedule.updateOne(lock, { $unset: { owner: 1, acquiredAt: 1 } });
  }
}

// Only the offline recovery command can take over an abandoned owner token.
export function recoverSchedule(doctorId, previousOwner = null) {
  return withSchedule(doctorId, () => {}, previousOwner);
}

async function withAppointment(id, operation) {
  const ref = await Appointment.findById(id).select('doctorId').lean();
  if (!ref) throw new AppError('Appointment not found', 404);
  return withSchedule(ref.doctorId, async lock => {
    const appointment = await Appointment.findOne({ _id: id, doctorId: ref.doctorId });
    if (!appointment) throw new AppError('Appointment not found', 404);
    return operation(appointment, lock);
  });
}

function activeVisits(doctorId, date) {
  return Appointment.find({
    doctorId, ...dayFilter(date), status: { $in: ['scheduled', 'waiting'] }
  }).select('patientId date startTime endTime status queuedAt').sort(fifo).lean();
}

async function promote(doctorId, date) {
  // The lock covers the full scan. Re-read if an out-of-band update won a race.
  for (let attempt = 0; attempt < 3; attempt++) {
    const visits = await activeVisits(doctorId, date);
    const occupied = visits.filter(row => row.status === 'scheduled');
    let retry = false;
    for (const row of visits) {
      if (row.status !== 'waiting' || hasStarted(row) || occupied.some(other => overlaps(other, row))) continue;
      const result = await Appointment.updateOne(
        { _id: row._id, doctorId, status: 'waiting', ...slotFields(row) },
        { $set: { status: 'scheduled' }, $unset: { queuedAt: 1 } }
      );
      if (!result.matchedCount) {
        retry = true;
        break;
      }
      row.status = 'scheduled';
      occupied.push(row);
    }
    if (!retry) return visits;
  }
  throw busy();
}

async function finishRelease(lock, pending) {
  // On standalone MongoDB the journal and the visit cannot be written atomically.
  // A crash before the visit changed must not be treated as a release.
  const visit = await Appointment.findOne({ _id: pending.appointmentId, doctorId: lock._id }).lean();
  if (!visit) throw new AppError('Missing appointment during release recovery', 500);
  const moved = visit.date.getTime() !== pending.date.getTime() ||
    visit.startTime !== pending.startTime || visit.endTime !== pending.endTime;
  const committed = pending.action === 'cancel' ? visit.status === 'cancelled' : moved && visit.status === 'scheduled';
  if (committed) await promote(lock._id, pending.date);
  await DoctorSchedule.updateOne(lock, { $unset: { pending: 1 } });
}

async function release(lock, visit, action, changes) {
  const pending = { appointmentId: visit._id, ...slotFields(visit), action };
  const saved = await DoctorSchedule.updateOne(lock, { $set: { pending } });
  if (!saved.matchedCount) throw busy();
  Object.assign(visit, changes);
  await visit.save();
  await finishRelease(lock, pending);
  return visit;
}

function sameTimes(a, b) {
  return a.startTime === b.startTime && a.endTime === b.endTime;
}

export function book(input, bookedBy) {
  const { doctorId, patientId } = input;
  const slot = { ...input, date: appointmentDay(input.date), bookedBy };
  return withSchedule(doctorId, async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      let visits = await activeVisits(doctorId, slot.date);
      if (visits.some(row => row.patientId === patientId && sameTimes(row, slot))) throw duplicate();
      const blocksSlot = row => row.status === 'scheduled' && overlaps(row, slot);
      // A staff closure can leave an eligible future waiter without a release event.
      if (!visits.some(blocksSlot) && visits.some(row => row.status === 'waiting' && overlaps(row, slot))) {
        visits = await promote(doctorId, slot.date);
      }
      const occupied = visits.some(blocksSlot);
      const waiting = visits.filter(row => row.status === 'waiting');
      if (occupied && process.env.APPOINTMENT_QUEUE_ENABLED === 'false') throw conflict();

      // Increment past the previous timestamp even if two workers' clocks tie.
      const last = waiting.at(-1)?.queuedAt.getTime() ?? 0;
      const queuedAt = occupied ? new Date(Math.max(Date.now(), last + 1)) : undefined;
      try {
        const visit = await Appointment.create({
          ...slot, status: occupied ? 'waiting' : 'scheduled', queuedAt
        });
        if (!occupied) return visit;
        const queuePosition = 1 + waiting.filter(row => sameTimes(row, slot)).length;
        return { ...visit.toJSON(), queuePosition };
      } catch (error) {
        if (error.code !== 11000) throw error;
        const keys = Object.keys(error.keyPattern || {}).join(',');
        if (keys === 'doctorId,date,startTime,endTime,patientId') throw duplicate();
        if (keys !== 'doctorId,date,startTime' || occupied) throw error;
        // A scheduled-index collision requires a fresh read before queueing.
      }
    }
    throw conflict();
  });
}

export function cancel(id) {
  return withAppointment(id, async (visit, lock) => {
    if (visit.status === 'cancelled') throw new AppError('Appointment is already cancelled', 400);
    if (visit.status === 'scheduled') return release(lock, visit, 'cancel', { status: 'cancelled' });
    visit.status = 'cancelled';
    visit.queuedAt = undefined;
    return visit.save();
  });
}

async function ensureAvailable(visit, destination) {
  const visits = await activeVisits(visit.doctorId, destination.date);
  const scheduled = visits.filter(row => row.status === 'scheduled');
  if (scheduled.some(row => !row._id.equals(visit._id) && overlaps(row, destination))) throw conflict();
  for (const row of visits) {
    if (row.status !== 'waiting' || !overlaps(row, destination)) continue;
    if (row.patientId === visit.patientId && sameTimes(row, destination)) throw duplicate();
    if (!hasStarted(row) && !scheduled.some(other => overlaps(other, row))) {
      throw new AppError('An earlier waiting request has priority', 409);
    }
  }
}

export function reschedule(id, input) {
  return withAppointment(id, async (visit, lock) => {
    if (visit.status !== 'scheduled') throw new AppError('Only scheduled appointments can be rescheduled', 400);
    const destination = { ...slotFields(input), date: appointmentDay(input.date) };
    await ensureAvailable(visit, destination);
    return release(lock, visit, 'reschedule', destination);
  });
}

export function updateVisitStatus(id, { status, notes }) {
  return withAppointment(id, async visit => {
    if (visit.status === 'waiting') throw new AppError('Waiting appointments can only be promoted by the queue', 400);
    if (status === 'scheduled' && visit.status !== 'scheduled') await ensureAvailable(visit, visit);
    visit.status = status;
    if (notes !== undefined) visit.notes = notes;
    return visit.save();
  });
}

// One extra query per page, including people omitted by pagination or patient filters.
export async function withPositions(visits) {
  const slots = new Map();
  const key = row => JSON.stringify([row.doctorId, appointmentDay(row.date), row.startTime, row.endTime]);
  for (const visit of visits) {
    if (visit.status === 'waiting') slots.set(key(visit), { doctorId: visit.doctorId, ...slotFields(visit) });
  }
  if (!slots.size) return visits;
  const waiting = await Appointment.find({ status: 'waiting', $or: [...slots.values()] })
    .select('doctorId date startTime endTime').sort(fifo).lean();
  const counts = new Map();
  const positions = new Map();
  for (const row of waiting) {
    const slot = key(row);
    const position = (counts.get(slot) || 0) + 1;
    counts.set(slot, position);
    positions.set(String(row._id), position);
  }
  return visits.map(visit => visit.status === 'waiting'
    ? { ...visit.toJSON(), queuePosition: positions.get(visit.id) }
    : visit);
}
