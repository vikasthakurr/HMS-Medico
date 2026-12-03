import mongoose from 'mongoose';
import { seedDemoData, hasData } from '../seed/demoData.js';

let pending = null;

// Connects once and reuses the connection (important for serverless hosts,
// where the same instance handles many requests).
export const connectDb = () => {
  if (mongoose.connection.readyState === 1) return Promise.resolve(mongoose);
  if (!process.env.MONGODB_URI) {
    return Promise.reject(new Error('MONGODB_URI is not set'));
  }
  pending ??= mongoose
    .connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 })
    .then(async (m) => {
      // SEED_DEMO=true loads the demo data when the database is empty.
      if (process.env.SEED_DEMO === 'true') {
        try {
          if (!(await hasData())) {
            await seedDemoData();
            console.log('Demo data seeded');
          }
        } catch (err) {
          console.error('Demo seeding failed:', err.message);
        }
      }
      return m;
    })
    .catch((err) => {
      pending = null;
      throw err;
    });
  return pending;
};

export const dbReady = () => mongoose.connection.readyState === 1;
