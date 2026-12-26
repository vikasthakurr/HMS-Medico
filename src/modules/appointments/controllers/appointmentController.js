import Appointment from '../models/Appointment.js';
import { asyncHandler, AppError } from '../../../common/index.js';
import * as queue from '../services/appointmentQueueService.js';
import { dayFilter } from '../services/appointmentSlot.js';

export const bookAppointment = asyncHandler(async (req, res) => {
  const appointment = await queue.book(req.body, req.user.id);
  const message = appointment.status === 'waiting'
    ? 'Slot occupied. Added to the waiting queue at position ' + appointment.queuePosition + '.'
    : 'Appointment booked';
  res.status(201).json({ status: 'success', message, data: { appointment } });
});

// get appointments (filter by patient, doctor, status, date)
export const getAppointments = asyncHandler(async (req, res) => {
  const { patientId, doctorId, status, date, page = 1, limit = 10 } = req.query;

  const query = {};
  if (patientId) query.patientId = patientId;
  if (doctorId) query.doctorId = doctorId;
  if (status) query.status = status;

  if (date) Object.assign(query, dayFilter(date));

  const skip = (page - 1) * limit;
  const rows = await Appointment.find(query)
    .sort({ date: 1, startTime: 1, queuedAt: 1, _id: 1 })
    .skip(skip)
    .limit(Number(limit));

  const appointments = await queue.withPositions(rows);
  const total = await Appointment.countDocuments(query);

  res.json({
    status: 'success',
    results: appointments.length,
    total,
    page: Number(page),
    data: { appointments }
  });
});

// get single appointment
export const getAppointment = asyncHandler(async (req, res, next) => {
  const appointment = await Appointment.findById(req.params.id);
  if (!appointment) return next(new AppError('Appointment not found', 404));

  const [result] = await queue.withPositions([appointment]);
  res.json({ status: 'success', data: { appointment: result } });
});

export const rescheduleAppointment = asyncHandler(async (req, res) => {
  const appointment = await queue.reschedule(req.params.id, req.body);
  res.json({ status: 'success', message: 'Appointment rescheduled', data: { appointment } });
});

export const cancelAppointment = asyncHandler(async (req, res) => {
  await queue.cancel(req.params.id);
  res.json({ status: 'success', message: 'Appointment cancelled' });
});

export const updateStatus = asyncHandler(async (req, res) => {
  const appointment = await queue.updateVisitStatus(req.params.id, req.body);
  res.json({ status: 'success', message: 'Status updated', data: { appointment } });
});
