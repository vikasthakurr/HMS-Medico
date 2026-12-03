// Loads the hardcoded demo data into the database from MONGODB_URI.
//   npm run seed            add any missing demo records
//   npm run seed -- --remove  delete only the demo records
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDb } from '../src/config/db.js';
import { seedDemoData, removeDemoData } from '../src/seed/demoData.js';

try {
  await connectDb();
  console.log(`Connected to database "${mongoose.connection.name}"`);
  if (process.argv.includes('--remove')) {
    await removeDemoData();
    console.log('Demo records removed.');
  } else {
    const added = await seedDemoData();
    for (const [label, count] of Object.entries(added)) console.log(`${label}: ${count} added`);
    console.log('Demo data ready.');
  }
} catch (err) {
  console.error('Seeding failed:', err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
