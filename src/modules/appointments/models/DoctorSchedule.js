import mongoose from 'mongoose';

// One coordination record per doctor, including moves across calendar days.
// A release remains pending until all newly available visits have been assigned.
const doctorScheduleSchema = new mongoose.Schema({
  _id: String,
  owner: String,
  acquiredAt: Date,
  pending: {
    type: new mongoose.Schema({
      appointmentId: mongoose.Schema.Types.ObjectId,
      date: Date,
      startTime: String,
      endTime: String,
      action: { type: String, enum: ['cancel', 'reschedule'] }
    }, { _id: false })
  }
}, { versionKey: false });

export default mongoose.model('DoctorSchedule', doctorScheduleSchema);
