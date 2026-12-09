import 'dotenv/config';
import { createDatabase, seedDatabase } from '../server/db.ts';

const db = createDatabase();
const result = seedDatabase(db);

if (result.seeded) {
  console.log('Database seeded with 2 sample quizzes (5 questions each), 1 sample attempt, and demo accounts.');
} else {
  console.log('Database already contains data; seed skipped.');
}
db.close();
