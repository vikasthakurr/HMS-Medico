import AppError from '../../../common/utils/appError.js';

// The form and demo data use UTC midnight to represent a calendar date.
// Preserve the server-local day for older records containing an actual time.
export function appointmentDay(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new AppError('Invalid appointment date', 400);
  if (date.getTime() % 86400000 === 0) return date;
  return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
}

function localStart(day) {
  return new Date(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate());
}

export function dayFilter(value) {
  const day = appointmentDay(value);
  const start = localStart(day);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  // In time zones west of UTC the next date-only value falls inside this range.
  if (start > day) {
    return { $or: [
      { date: day },
      { date: { $gte: start, $lt: end, $ne: new Date(day.getTime() + 86400000) } }
    ] };
  }
  return { date: { $gte: start, $lt: end } };
}

export function hasStarted(slot) {
  const start = localStart(appointmentDay(slot.date));
  const [hour, minute] = slot.startTime.split(':').map(Number);
  start.setHours(hour, minute);
  return start.getTime() <= Date.now();
}

export function overlaps(a, b) {
  // Preserve the existing rule that touching endpoints conflict.
  return a.startTime <= b.endTime && b.startTime <= a.endTime;
}

export function slotFields({ date, startTime, endTime }) {
  return { date, startTime, endTime };
}
