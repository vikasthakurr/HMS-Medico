import mongoose from 'mongoose';
import app from '../../src/app.js';
import Appointment from '../../src/modules/appointments/models/Appointment.js';

await mongoose.connect(process.env.TEST_MONGODB_URI);
await Appointment.init();

// Interrupt only the test worker, exactly after a committed release.
const updateOne = Appointment.updateOne;
Appointment.updateOne = function (filter, ...args) {
  if (filter.status === 'waiting' && filter.doctorId === 'crash') process.exit(42);
  if (filter.status === 'waiting' && filter.doctorId === 'retry' && process.env.TEST_FAIL_PROMOTION === 'true') {
    throw new Error('Injected promotion failure');
  }
  return updateOne.call(this, filter, ...args);
};

const server = app.listen(0, '127.0.0.1', () => process.send(server.address().port));
process.on('disconnect', async () => {
  server.close();
  server.closeAllConnections();
  await mongoose.disconnect();
});
