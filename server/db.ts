import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type DBInstance = Database.Database;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export function createDatabase(dbPath?: string): DBInstance {
  const targetPath = dbPath ?? process.env.DATABASE_PATH ?? path.join(process.cwd(), 'data', 'smart_quiz.db');
  if (targetPath !== ':memory:') {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  }
  const db = new Database(targetPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  initSchema(db);
  return db;
}

export function initSchema(db: DBInstance): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('student', 'tutor')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS quizzes (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      topic TEXT NOT NULL,
      exam_type TEXT NOT NULL,
      source_text TEXT NOT NULL,
      difficulty TEXT NOT NULL,
      time_limit_minutes INTEGER,
      negative_marking INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL CHECK(status IN ('draft', 'published')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS questions (
      id TEXT PRIMARY KEY,
      quiz_id TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      stem TEXT NOT NULL,
      options_json TEXT NOT NULL,
      correct_index INTEGER NOT NULL CHECK(correct_index BETWEEN 0 AND 3),
      explanation TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS attempts (
      id TEXT PRIMARY KEY,
      quiz_id TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      score REAL,
      max_score REAL,
      correct_count INTEGER NOT NULL DEFAULT 0,
      wrong_count INTEGER NOT NULL DEFAULT 0,
      skipped_count INTEGER NOT NULL DEFAULT 0,
      negative_marking INTEGER NOT NULL DEFAULT 0,
      total INTEGER NOT NULL,
      time_taken_seconds INTEGER NOT NULL DEFAULT 0,
      question_ids_json TEXT,
      started_at TEXT NOT NULL,
      submitted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS answers (
      id TEXT PRIMARY KEY,
      attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
      question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
      selected_index INTEGER
    );

    CREATE TABLE IF NOT EXISTS bookmarks (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, question_id)
    );

    CREATE INDEX IF NOT EXISTS idx_quizzes_owner ON quizzes(owner_id);
    CREATE INDEX IF NOT EXISTS idx_questions_quiz ON questions(quiz_id, position);
    CREATE INDEX IF NOT EXISTS idx_attempts_user ON attempts(user_id, submitted_at);
    CREATE INDEX IF NOT EXISTS idx_answers_attempt ON answers(attempt_id);
  `);
}

export function seedDatabase(db: DBInstance): { seeded: boolean; studentId: string; tutorId: string } {
  const existingUser = db.prepare('SELECT id FROM users LIMIT 1').get() as { id: string } | undefined;
  if (existingUser) {
    const student = db.prepare('SELECT id FROM users WHERE email = ?').get('student@smartquiz.edu') as { id: string } | undefined;
    const tutor = db.prepare('SELECT id FROM users WHERE email = ?').get('tutor@smartquiz.edu') as { id: string } | undefined;
    return {
      seeded: false,
      studentId: student?.id ?? existingUser.id,
      tutorId: tutor?.id ?? existingUser.id,
    };
  }

  const now = new Date();
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const twoDaysAgo = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000).toISOString();
  const nowIso = now.toISOString();

  const studentId = 'usr_demo_student';
  const tutorId = 'usr_demo_tutor';

  const insertUser = db.prepare(
    'INSERT INTO users (id, name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  );
  insertUser.run(studentId, 'Aarav Sharma', 'student@smartquiz.edu', hashPassword('StudentPrep2026!'), 'student', twoDaysAgo);
  insertUser.run(tutorId, 'Priya Nair', 'tutor@smartquiz.edu', hashPassword('TutorPrep2026!'), 'tutor', twoDaysAgo);

  const quiz1Id = 'quiz_upsc_polity_01';
  const quiz1Notes = `Fundamental Rights are enshrined in Part III of the Indian Constitution from Articles 12 to 35. They are inspired by the Bill of Rights of the United States Constitution. Originally, the Constitution provided seven Fundamental Rights, including the Right to Property under Article 31. However, the 44th Constitutional Amendment Act of 1978 removed the Right to Property from the list of Fundamental Rights and made it a legal right under Article 300A in Part XII. Article 14 guarantees equality before the law and equal protection of the laws within the territory of India. Article 21 protects life and personal liberty, and the Supreme Court in Maneka Gandhi v. Union of India (1978) expanded its scope to include due process and dignity. Under Article 32, Dr. B.R. Ambedkar called the Right to Constitutional Remedies the heart and soul of the Constitution, empowering the Supreme Court to issue five writs: Habeas Corpus, Mandamus, Prohibition, Certiorari, and Quo Warranto.`;

  const quiz2Id = 'quiz_neet_cell_02';
  const quiz2Notes = `Mitochondria are double-membrane-bound organelles often termed the powerhouses of eukaryotic cells because they generate most of the cell's supply of adenosine triphosphate (ATP) through oxidative phosphorylation. The inner mitochondrial membrane is deeply folded into cristae, increasing surface area for the electron transport chain and ATP synthase complexes. Mitochondria possess their own circular DNA (mtDNA) and 70S ribosomes, supporting the endosymbiotic theory proposed by Lynn Margulis. In contrast, the Golgi apparatus, discovered by Camillo Golgi, consists of flattened membrane-bound sacs called cisternae and serves as the primary site for packaging, modifying, and sorting proteins and lipids for secretion or delivery to lysosomes. Lysosomes contain hydrolytic enzymes active at acidic pH around 4.5 to 5.0 maintained by proton pumps. Ribosomes are non-membrane-bound ribonucleoprotein particles responsible for protein synthesis; eukaryotic cytosol contains 80S ribosomes composed of 60S and 40S subunits.`;

  const insertQuiz = db.prepare(
    `INSERT INTO quizzes (id, owner_id, topic, exam_type, source_text, difficulty, time_limit_minutes, negative_marking, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  insertQuiz.run(
    quiz1Id,
    studentId,
    'Indian Constitution: Fundamental Rights (Part III)',
    'UPSC',
    quiz1Notes,
    'Medium',
    10,
    1,
    'published',
    twoDaysAgo,
    twoDaysAgo
  );

  insertQuiz.run(
    quiz2Id,
    tutorId,
    'Cell Biology: Organelles & Bioenergetics',
    'NEET',
    quiz2Notes,
    'Medium',
    10,
    1,
    'published',
    yesterday,
    yesterday
  );

  const insertQuestion = db.prepare(
    `INSERT INTO questions (id, quiz_id, position, stem, options_json, correct_index, explanation)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );

  const quiz1Questions = [
    {
      id: 'q_upsc_1',
      stem: 'Which Constitutional Amendment removed the Right to Property from the list of Fundamental Rights?',
      options: [
        '42nd Amendment Act, 1976',
        '44th Amendment Act, 1978',
        '52nd Amendment Act, 1985',
        '86th Amendment Act, 2002',
      ],
      correct_index: 1,
      explanation: 'The 44th Constitutional Amendment Act of 1978 shifted the Right to Property from Article 31 (Part III) to Article 300A (Part XII) as a legal right.',
    },
    {
      id: 'q_upsc_2',
      stem: 'Under which Article is the Right to Property currently placed as a legal right?',
      options: ['Article 21A', 'Article 32', 'Article 300A', 'Article 31B'],
      correct_index: 2,
      explanation: 'Following the 44th Amendment Act, 1978, the Right to Property became a constitutional legal right under Article 300A in Part XII.',
    },
    {
      id: 'q_upsc_3',
      stem: 'Which landmark Supreme Court case expanded Article 21 to encompass due process and human dignity?',
      options: [
        'Kesavananda Bharati v. State of Kerala',
        'Maneka Gandhi v. Union of India (1978)',
        'Golaknath v. State of Punjab',
        'A.K. Gopalan v. State of Madras',
      ],
      correct_index: 1,
      explanation: 'In Maneka Gandhi v. Union of India (1978), the Supreme Court broadened Article 21 beyond procedure established by law to include fair, just, and reasonable due process.',
    },
    {
      id: 'q_upsc_4',
      stem: 'Which Article did Dr. B.R. Ambedkar describe as the "heart and soul" of the Indian Constitution?',
      options: ['Article 14', 'Article 19', 'Article 21', 'Article 32'],
      correct_index: 3,
      explanation: 'Article 32 guarantees the Right to Constitutional Remedies and empowers the Supreme Court to issue five writs for enforcing Fundamental Rights.',
    },
    {
      id: 'q_upsc_5',
      stem: 'Fundamental Rights in Part III (Articles 12 to 35) draw primary inspiration from which country’s constitutional document?',
      options: [
        'United States Bill of Rights',
        'Canadian Charter of Rights',
        'Irish Directive Principles',
        'Weimar Constitution of Germany',
      ],
      correct_index: 0,
      explanation: 'Part III of the Indian Constitution is inspired by the Bill of Rights of the United States Constitution.',
    },
  ];

  quiz1Questions.forEach((q, idx) => {
    insertQuestion.run(q.id, quiz1Id, idx, q.stem, JSON.stringify(q.options), q.correct_index, q.explanation);
  });

  const quiz2Questions = [
    {
      id: 'q_neet_1',
      stem: 'Which structural feature of the inner mitochondrial membrane increases surface area for ATP synthase?',
      options: ['Cisternae', 'Cristae', 'Thylakoids', 'Grana'],
      correct_index: 1,
      explanation: 'The inner mitochondrial membrane folds into cristae to maximize surface area for the electron transport chain and ATP synthase complexes.',
    },
    {
      id: 'q_neet_2',
      stem: 'Which type of ribosomes are present inside eukaryotic mitochondria?',
      options: ['80S ribosomes', '70S ribosomes', '60S ribosomes only', '50S ribosomes only'],
      correct_index: 1,
      explanation: 'Mitochondria contain 70S ribosomes and circular DNA, which supports the endosymbiotic theory proposed by Lynn Margulis.',
    },
    {
      id: 'q_neet_3',
      stem: 'Who discovered the Golgi apparatus responsible for packaging and sorting proteins and lipids?',
      options: ['Lynn Margulis', 'Camillo Golgi', 'Robert Hooke', 'Christian de Duve'],
      correct_index: 1,
      explanation: 'Camillo Golgi discovered the Golgi apparatus, composed of flattened membrane-bound cisternae.',
    },
    {
      id: 'q_neet_4',
      stem: 'At approximately what pH range do lysosomal hydrolytic enzymes show optimal activity?',
      options: ['pH 7.2 to 7.4', 'pH 8.5 to 9.0', 'pH 4.5 to 5.0', 'pH 1.0 to 1.5'],
      correct_index: 2,
      explanation: 'Lysosomes maintain an acidic lumen around pH 4.5 to 5.0 via proton pumps so hydrolytic enzymes remain active.',
    },
    {
      id: 'q_neet_5',
      stem: 'Which two subunits compose a complete eukaryotic cytosolic 80S ribosome?',
      options: ['50S and 30S', '60S and 40S', '60S and 20S', '70S and 10S'],
      correct_index: 1,
      explanation: 'Eukaryotic cytosolic 80S ribosomes are non-membrane-bound particles composed of 60S (large) and 40S (small) subunits.',
    },
  ];

  quiz2Questions.forEach((q, idx) => {
    insertQuestion.run(q.id, quiz2Id, idx, q.stem, JSON.stringify(q.options), q.correct_index, q.explanation);
  });

  // 1 sample completed attempt for the demo student on quiz1 (4 right, 1 wrong, negative marking +1 / -0.25 => 3.75 / 5)
  const attemptId = 'att_seed_01';
  db.prepare(
    `INSERT INTO attempts (id, quiz_id, user_id, score, max_score, correct_count, wrong_count, skipped_count, negative_marking, total, time_taken_seconds, question_ids_json, started_at, submitted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    attemptId,
    quiz1Id,
    studentId,
    3.75,
    5,
    4,
    1,
    0,
    1,
    5,
    185,
    JSON.stringify(quiz1Questions.map((q) => q.id)),
    yesterday,
    yesterday
  );

  const insertAnswer = db.prepare(
    'INSERT INTO answers (id, attempt_id, question_id, selected_index) VALUES (?, ?, ?, ?)'
  );
  // 4 correct, 1 wrong (q_upsc_3 answered 0 instead of 1)
  insertAnswer.run('ans_seed_1', attemptId, 'q_upsc_1', 1);
  insertAnswer.run('ans_seed_2', attemptId, 'q_upsc_2', 2);
  insertAnswer.run('ans_seed_3', attemptId, 'q_upsc_3', 0);
  insertAnswer.run('ans_seed_4', attemptId, 'q_upsc_4', 3);
  insertAnswer.run('ans_seed_5', attemptId, 'q_upsc_5', 0);

  // 1 sample bookmark for the student
  db.prepare(
    'INSERT INTO bookmarks (user_id, question_id, created_at) VALUES (?, ?, ?)'
  ).run(studentId, 'q_upsc_3', nowIso);

  return { seeded: true, studentId, tutorId };
}
